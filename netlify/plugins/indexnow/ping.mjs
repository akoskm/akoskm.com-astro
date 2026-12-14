import { execFile as execFileCb } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  PUBLISH_MARGIN_MS,
  parseFrontmatter,
} from "../../../src/utils/sitemapPolicy.mjs";

export const SITE_ORIGIN = "https://akoskm.com";
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
/** Used only when this deploy's changed files cannot be determined. */
export const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_URLS = 10000;

const execFile = promisify(execFileCb);

export function findIndexNowKey(publicDir, fs = { readdirSync, readFileSync }) {
  let names = [];
  try {
    names = fs.readdirSync(publicDir);
  } catch {
    return null;
  }
  for (const name of names) {
    const match = name.match(/^([a-zA-Z0-9-]{8,128})\.txt$/);
    if (!match) continue;
    let content = "";
    try {
      content = fs.readFileSync(join(publicDir, name), "utf8").trim();
    } catch {
      continue;
    }
    if (content === match[1]) return match[1];
  }
  return null;
}

export function urlForRepoFile(file, origin = SITE_ORIGIN) {
  const normalized = String(file)
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
  const base = origin.replace(/\/$/, "");

  const blog = normalized.match(/^src\/content\/blog\/([^/]+)\.mdx?$/);
  if (blog) return `${base}/${blog[1]}/`;

  const page = normalized.match(/^src\/pages\/([^/]+)\.md$/);
  if (page) return `${base}/${page[1]}/`;

  const astro = normalized.match(/^src\/pages\/(.+)\.astro$/);
  if (!astro || astro[1].includes("[")) return null;
  let route = astro[1];
  if (route.endsWith("/index")) route = route.slice(0, -"/index".length);
  if (route === "index") return `${base}/`;
  if (route === "404" || route === "success") return null;
  return `${base}/${route}/`;
}

export function filesFromHookBody(body) {
  if (!body) return null;
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return null;
  }
  if (!payload || !Array.isArray(payload.commits)) return null;
  const files = [];
  for (const commit of payload.commits) {
    if (!commit || typeof commit !== "object") continue;
    for (const key of ["added", "modified"]) {
      const list = commit[key];
      if (!Array.isArray(list)) continue;
      for (const file of list) {
        if (typeof file === "string") files.push(file);
      }
    }
  }
  return files;
}

function isAnnounceable(frontmatter, now) {
  if (frontmatter.draft === "true") return false;
  if (!frontmatter.publishedAt) return true;
  const published = Date.parse(frontmatter.publishedAt);
  if (Number.isNaN(published)) return true;
  return now > published - PUBLISH_MARGIN_MS;
}

export function urlsForChangedPaths(paths, readText, { now = Date.now(), origin = SITE_ORIGIN } = {}) {
  const urls = [];
  for (const file of paths) {
    const url = urlForRepoFile(file, origin);
    if (!url) continue;
    const normalized = String(file).replace(/\\/g, "/");
    if (normalized.endsWith(".md") || normalized.endsWith(".mdx")) {
      let text;
      try {
        text = readText(file);
      } catch {
        continue;
      }
      if (!isAnnounceable(parseFrontmatter(text), now)) continue;
    }
    urls.push(url);
  }
  return [...new Set(urls)].slice(0, MAX_URLS);
}

export function recentContentUrls(entries, { now = Date.now(), windowMs = RECENT_WINDOW_MS, origin = SITE_ORIGIN } = {}) {
  const urls = [];
  for (const entry of entries) {
    const url = urlForRepoFile(entry.path, origin);
    if (!url) continue;
    const frontmatter = parseFrontmatter(entry.text);
    if (!isAnnounceable(frontmatter, now)) continue;
    const stamp = Date.parse(frontmatter.updatedAt || frontmatter.publishedAt || "");
    if (Number.isNaN(stamp)) continue;
    if (stamp > now || now - stamp > windowMs) continue;
    urls.push(url);
  }
  return [...new Set(urls)].slice(0, MAX_URLS);
}

export function readContentEntries(root, fs = { readdirSync, readFileSync }) {
  const entries = [];
  for (const dir of ["src/content/blog", "src/pages"]) {
    const absolute = join(root, dir);
    let names = [];
    try {
      names = fs.readdirSync(absolute);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".md") && !name.endsWith(".mdx")) continue;
      if (dir === "src/pages" && name.includes("/")) continue;
      const path = `${dir}/${name}`;
      try {
        entries.push({
          path,
          text: fs.readFileSync(join(root, path), "utf8"),
        });
      } catch {
        // deleted between readdir and read
      }
    }
  }
  return entries;
}

async function diffNames(from, to, cwd, run) {
  try {
    try {
      await run("git", ["cat-file", "-e", `${from}^{commit}`], {
        cwd,
        timeout: 15000,
      });
    } catch {
      await run("git", ["fetch", "--depth=1", "origin", from], {
        cwd,
        timeout: 20000,
      });
    }
    const { stdout } = await run(
      "git",
      ["diff", "--name-only", "--diff-filter=ACMR", from, to],
      { cwd, timeout: 15000 }
    );
    return String(stdout)
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

/**
 * [] when this deploy changed nothing.
 * null when the changed set cannot be known (caller may use recent dates).
 */
export async function changedPathsForDeploy({
  env,
  cwd,
  execFile: run = execFile,
}) {
  const cached = env.CACHED_COMMIT_REF || "";
  const commit = env.COMMIT_REF || "";
  if (cached && commit && cached === commit) return [];
  if (cached && commit) {
    const files = await diffNames(cached, commit, cwd, run);
    if (files) return files;
  }
  const fromHook = filesFromHookBody(env.INCOMING_HOOK_BODY);
  if (fromHook) return fromHook;
  return null;
}

export async function resolveIndexNowUrls({
  env = process.env,
  cwd = process.cwd(),
  now = Date.now(),
  origin = SITE_ORIGIN,
  execFile: run = execFile,
  readText = file => readFileSync(join(cwd, file), "utf8"),
  entries,
} = {}) {
  const changed = await changedPathsForDeploy({ env, cwd, execFile: run });
  if (changed) {
    return urlsForChangedPaths(changed, readText, { now, origin });
  }
  const content = entries || readContentEntries(cwd);
  return recentContentUrls(content, { now, origin });
}

async function pause(ms, sleep) {
  if (ms <= 0) return;
  await sleep(ms);
}

export async function submitIndexNow({
  key,
  urls,
  origin = SITE_ORIGIN,
  fetch: fetchImpl = globalThis.fetch,
  log = () => {},
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
}) {
  if (!urls.length) {
    log("IndexNow: no URLs to submit");
    return { ok: true, skipped: true, urls };
  }
  const host = new URL(origin).host;
  const body = JSON.stringify({
    host,
    key,
    keyLocation: `${origin.replace(/\/$/, "")}/${key}.txt`,
    urlList: urls.slice(0, MAX_URLS),
  });
  let lastError = "unknown error";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetchImpl(INDEXNOW_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body,
      });
      if (response.ok) {
        log(`IndexNow: submitted ${urls.length} URL(s), status ${response.status}`);
        return { ok: true, status: response.status, urls };
      }
      lastError = `status ${response.status}`;
      log(`IndexNow: attempt ${attempt} ${lastError}`);
      const retry =
        response.status === 403 ||
        response.status === 429 ||
        response.status >= 500;
      if (!retry) break;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      log(`IndexNow: attempt ${attempt} failed: ${lastError}`);
    }
    if (attempt < 3) await pause(1000 * attempt, sleep);
  }
  log(`IndexNow: giving up (${lastError}). Deploy continues.`);
  return { ok: false, error: lastError, urls };
}

export async function pingIndexNow({
  env = process.env,
  cwd = process.cwd(),
  now = Date.now(),
  origin = SITE_ORIGIN,
  fetch: fetchImpl = globalThis.fetch,
  log = message => console.log(message),
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  execFile: run = execFile,
  key,
  urls,
} = {}) {
  try {
    if (env.CONTEXT !== "production") {
      log(`IndexNow: skip (context ${env.CONTEXT || "local"})`);
      return { ok: true, skipped: true, urls: [] };
    }
    const resolvedKey =
      key || findIndexNowKey(join(cwd, "public"));
    if (!resolvedKey) {
      log("IndexNow: key file missing. Deploy continues.");
      return { ok: false, skipped: true, urls: [] };
    }
    const resolvedUrls =
      urls ||
      (await resolveIndexNowUrls({
        env,
        cwd,
        now,
        origin,
        execFile: run,
      }));
    return await submitIndexNow({
      key: resolvedKey,
      urls: resolvedUrls,
      origin,
      fetch: fetchImpl,
      log,
      sleep,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`IndexNow: ${message}`);
    return { ok: false, error: message, urls: [] };
  }
}
