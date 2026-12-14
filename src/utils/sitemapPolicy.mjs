import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/**
 * Tag archives with fewer posts than this stay on the site and stay
 * crawlable, but they are not sitemap URLs. One or two posts is a thin
 * list: those articles are already in the sitemap on their own URLs.
 * Single-post tags are also noindexed (see MIN_TAG_POSTS_TO_INDEX).
 */
export const SITEMAP_MIN_TAG_POSTS = 3;

/** Same window as SITE.scheduledPostMargin. */
export const PUBLISH_MARGIN_MS = 15 * 60 * 1000;

export function frontmatterBlock(text) {
  const match = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return match ? match[1] : "";
}

export function tagSlugs(block) {
  const start = block.search(/^tags:[ \t]*\r?\n/m);
  if (start < 0) return [];
  const newline = block.indexOf("\n", start);
  const after = newline < 0 ? "" : block.slice(newline + 1);
  const next = after.search(/^[A-Za-z]/m);
  const section = next < 0 ? after : after.slice(0, next);
  return [...section.matchAll(/^[ \t]+slug:[ \t]*["']([^"']+)["']/gm)].map(
    match => match[1]
  );
}

export function parseFrontmatter(text) {
  const block = frontmatterBlock(text);
  const data = {};
  for (const line of block.split("\n")) {
    const match = line.match(/^([A-Za-z][A-Za-z0-9_]*):\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    data[match[1]] = value;
  }
  data.tags = tagSlugs(block);
  return data;
}

/** Same instant as the JSON-LD dateModified (updated frontmatter, else published). */
export function toIso(value) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

export function isListedPost(frontmatter, { now, dev, marginMs }) {
  if (frontmatter.draft === "true") return false;
  if (dev) return true;
  const published = Date.parse(frontmatter.publishedAt || "");
  if (Number.isNaN(published)) return false;
  return now > published - marginMs;
}

export function normalizePathname(url) {
  const pathname = new URL(url, "https://akoskm.com").pathname;
  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

export function isPaginationPath(pathname) {
  return (
    /^\/posts\/\d+\/$/.test(pathname) ||
    /^\/tags\/[^/]+\/\d+\/$/.test(pathname) ||
    /^\/series\/[^/]+\/\d+\/$/.test(pathname)
  );
}

export function tagSlugFromPath(pathname) {
  const match = pathname.match(/^\/tags\/([^/]+)\/$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function listMarkdown(dir) {
  try {
    return readdirSync(dir)
      .filter(name => name.endsWith(".md") || name.endsWith(".mdx"))
      .map(name => join(dir, name));
  } catch {
    return [];
  }
}

function slugFromFile(file) {
  return basename(file).replace(/\.mdx?$/, "");
}

export function createSitemapPolicy({
  root,
  now = Date.now(),
  dev = false,
  minTagPosts = SITEMAP_MIN_TAG_POSTS,
  marginMs = PUBLISH_MARGIN_MS,
} = {}) {
  const posts = new Map();
  const pages = new Map();
  const tagCounts = new Map();

  for (const file of listMarkdown(join(root, "src/content/blog"))) {
    const frontmatter = parseFrontmatter(readFileSync(file, "utf8"));
    const lastmod = toIso(frontmatter.updatedAt || frontmatter.publishedAt);
    if (lastmod) posts.set(slugFromFile(file), lastmod);
    if (!isListedPost(frontmatter, { now, dev, marginMs })) continue;
    for (const tag of frontmatter.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }

  for (const file of listMarkdown(join(root, "src/pages"))) {
    const frontmatter = parseFrontmatter(readFileSync(file, "utf8"));
    const lastmod = toIso(frontmatter.updatedAt || frontmatter.publishedAt);
    if (lastmod) pages.set(slugFromFile(file), lastmod);
  }

  function include(url) {
    try {
      const pathname = normalizePathname(url);
      if (isPaginationPath(pathname)) return false;
      if (posts.size === 0) return true;
      const tag = tagSlugFromPath(pathname);
      if (!tag) return true;
      return (tagCounts.get(tag) || 0) >= minTagPosts;
    } catch {
      return true;
    }
  }

  function lastmod(url) {
    try {
      const pathname = normalizePathname(url);
      const match = pathname.match(/^\/([^/]+)\/$/);
      if (!match) return undefined;
      let slug = match[1];
      try {
        slug = decodeURIComponent(slug);
      } catch {
        // keep the raw segment
      }
      return posts.get(slug) || pages.get(slug);
    } catch {
      return undefined;
    }
  }

  return { include, lastmod, posts, pages, tagCounts };
}
