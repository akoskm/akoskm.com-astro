import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  SITEMAP_MIN_TAG_POSTS,
  createSitemapPolicy,
  isPaginationPath,
  parseFrontmatter,
  tagSlugs,
} from "./sitemapPolicy.mjs";

const NOW = Date.parse("2026-12-14T12:00:00.000Z");
const REPO = new URL("../..", import.meta.url).pathname;

function writePost(dir, name, body) {
  writeFileSync(join(dir, name), body);
}

describe("sitemap policy", () => {
  it("reads updatedAt, else publishedAt, and ignores series slugs", () => {
    const frontmatter = parseFrontmatter(`---
title: "Example"
publishedAt: "2024-01-02T03:04:05.000Z"
tags:
  - name: "React"
    slug: "reactjs"
series:
  name: "Remix"
  slug: "remix"
draft: false
---
Body
`);
    assert.deepEqual(frontmatter.tags, ["reactjs"]);
    assert.deepEqual(tagSlugs(`tags: []\nseries:\n  slug: "nope"\n`), []);
  });

  it("drops pagination and tags with fewer than 3 posts", () => {
    const root = mkdtempSync(join(tmpdir(), "sitemap-"));
    const blog = join(root, "src/content/blog");
    const pages = join(root, "src/pages");
    mkdirSync(blog, { recursive: true });
    mkdirSync(pages, { recursive: true });
    const post = (slug, tags, { updatedAt = "", draft = false } = {}) => `---
title: "${slug}"
publishedAt: "2024-05-01T00:00:00.000Z"
${updatedAt ? `updatedAt: "${updatedAt}"\n` : ""}tags:
${tags.map(tag => `  - name: "${tag}"\n    slug: "${tag}"`).join("\n")}
draft: ${draft}
---
`;
    writePost(blog, "one.md", post("one", ["solo"]));
    writePost(blog, "two-a.md", post("two-a", ["pair"]));
    writePost(blog, "two-b.md", post("two-b", ["pair"]));
    writePost(
      blog,
      "hub-a.md",
      post("hub-a", ["hub"], { updatedAt: "2026-10-23T20:30:00.000Z" })
    );
    writePost(blog, "hub-b.md", post("hub-b", ["hub"]));
    writePost(blog, "hub-c.md", post("hub-c", ["hub"]));
    writePost(
      blog,
      "dated.md",
      `---
title: "Dated"
publishedAt: "2016-09-16T00:00:01.000Z"
tags: []
draft: false
---
`
    );
    writePost(blog, "draft.md", post("draft", ["hub"], { draft: true }));
    writePost(
      pages,
      "pwa-example.md",
      `---
title: "PWA"
publishedAt: "2024-09-18T19:47:18.000Z"
updatedAt: "2026-10-23T14:20:58.000Z"
---
`
    );
    writePost(
      pages,
      "projects.md",
      `---
title: "Projects"
---
`
    );

    const policy = createSitemapPolicy({ root, now: NOW, dev: false });
    assert.equal(policy.include("https://akoskm.com/posts/2/"), false);
    assert.equal(policy.include("https://akoskm.com/posts/"), true);
    assert.equal(policy.include("https://akoskm.com/tags/solo/"), false);
    assert.equal(policy.include("https://akoskm.com/tags/pair/"), false);
    assert.equal(policy.include("https://akoskm.com/tags/hub/"), true);
    assert.equal(policy.include("https://akoskm.com/tags/hub/2/"), false);
    assert.equal(policy.include("https://akoskm.com/series/remix/2/"), false);
    assert.equal(policy.include("https://akoskm.com/series/remix/"), true);
    assert.equal(
      policy.lastmod("https://akoskm.com/hub-a/"),
      "2026-10-23T20:30:00.000Z"
    );
    assert.equal(
      policy.lastmod("https://akoskm.com/dated/"),
      "2016-09-16T00:00:01.000Z"
    );
    assert.equal(
      policy.lastmod("https://akoskm.com/pwa-example/"),
      "2026-10-23T14:20:58.000Z"
    );
    assert.equal(policy.lastmod("https://akoskm.com/projects/"), undefined);
    assert.equal(policy.lastmod("https://akoskm.com/about/"), undefined);
    assert.equal(policy.lastmod("https://akoskm.com/posts/"), undefined);
    assert.equal(SITEMAP_MIN_TAG_POSTS, 3);
    assert.equal(isPaginationPath("/posts/18/"), true);
    assert.equal(policy.tagCounts.get("hub"), 3);
  });

  it("matches live post dates and keeps only substantial tags", () => {
    const policy = createSitemapPolicy({
      root: REPO,
      now: NOW,
      dev: false,
    });
    const typescript =
      "https://akoskm.com/how-to-solve-variable-is-possibly-undefined-in-typescript-even-when-its-defined/";
    assert.equal(policy.lastmod(typescript), "2026-10-23T20:30:00.000Z");
    assert.equal(
      policy.lastmod("https://akoskm.com/lets-talk-about-bind/"),
      "2016-09-16T00:00:01.000Z"
    );
    assert.equal(
      policy.lastmod("https://akoskm.com/hashnode-local-astro-hybrid-setup/"),
      "2026-02-01T00:00:00.000Z"
    );
    assert.equal(
      policy.lastmod("https://akoskm.com/pwa-example/"),
      "2026-10-23T14:20:58.000Z"
    );
    assert.equal(
      policy.lastmod("https://akoskm.com/gen-ai/"),
      "2026-10-23T14:20:58.000Z"
    );
    assert.equal(
      policy.lastmod("https://akoskm.com/rtl-crash-course/"),
      "2026-10-23T05:05:30.000Z"
    );
    assert.equal(
      policy.lastmod("https://akoskm.com/custom-react-hooks/"),
      "2026-10-23T14:20:58.000Z"
    );
    assert.equal(policy.lastmod("https://akoskm.com/projects/"), undefined);
    assert.equal(policy.tagCounts.has("cross-browser-extension"), false);
    assert.equal(policy.include("https://akoskm.com/posts/2/"), false);
    assert.equal(policy.include("https://akoskm.com/tags/codex/"), false);
    const thin = [...policy.tagCounts.values()].filter(count => count < 3);
    const kept = [...policy.tagCounts.values()].filter(count => count >= 3);
    assert.ok(thin.length > 0);
    assert.ok(kept.length > 0);
    for (const [tag, count] of policy.tagCounts) {
      assert.equal(
        policy.include(`https://akoskm.com/tags/${tag}/`),
        count >= 3
      );
    }
    assert.equal(policy.posts.size, 108);
  });
});
