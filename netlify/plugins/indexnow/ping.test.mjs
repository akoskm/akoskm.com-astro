import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  RECENT_WINDOW_MS,
  changedPathsForDeploy,
  filesFromHookBody,
  findIndexNowKey,
  pingIndexNow,
  recentContentUrls,
  resolveIndexNowUrls,
  urlForRepoFile,
  urlsForChangedPaths,
} from "./ping.mjs";

const NOW = Date.parse("2026-12-14T12:00:00.000Z");
const ORIGIN = "https://akoskm.com";

describe("IndexNow URL selection", () => {
  it("maps content files and skips templates, drafts, and noise", () => {
    assert.equal(
      urlForRepoFile("src/content/blog/lets-talk-about-bind.md"),
      "https://akoskm.com/lets-talk-about-bind/"
    );
    assert.equal(
      urlForRepoFile("src/pages/pwa-example.md"),
      "https://akoskm.com/pwa-example/"
    );
    assert.equal(urlForRepoFile("src/pages/about.astro"), "https://akoskm.com/about/");
    assert.equal(urlForRepoFile("src/pages/index.astro"), "https://akoskm.com/");
    assert.equal(urlForRepoFile("src/pages/apps/index.astro"), "https://akoskm.com/apps/");
    assert.equal(urlForRepoFile("src/pages/[slug].astro"), null);
    assert.equal(urlForRepoFile("src/pages/posts/[slug]/index.astro"), null);
    assert.equal(urlForRepoFile("src/layouts/Layout.astro"), null);
    assert.equal(urlForRepoFile("src/pages/success.astro"), null);

    const readText = file => {
      if (file.endsWith("draft.md")) {
        return `---\npublishedAt: "2026-12-01T00:00:00.000Z"\ndraft: true\n---\n`;
      }
      if (file.endsWith("future.md")) {
        return `---\npublishedAt: "2026-12-20T00:00:00.000Z"\n---\n`;
      }
      return `---\npublishedAt: "2024-01-01T00:00:00.000Z"\n---\n`;
    };
    const urls = urlsForChangedPaths(
      [
        "src/content/blog/live.md",
        "src/content/blog/draft.md",
        "src/content/blog/future.md",
        "src/pages/pwa-example.md",
        "src/styles/base.css",
      ],
      readText,
      { now: NOW }
    );
    assert.deepEqual(urls, [
      "https://akoskm.com/live/",
      "https://akoskm.com/pwa-example/",
    ]);
  });

  it("uses recent dates only when the diff is unknown", () => {
    const fresh = `---
publishedAt: "2020-01-01T00:00:00.000Z"
updatedAt: "2026-12-10T00:00:00.000Z"
---
`;
    const stale = `---
publishedAt: "2020-01-01T00:00:00.000Z"
updatedAt: "2026-10-23T00:00:00.000Z"
---
`;
    const urls = recentContentUrls(
      [
        { path: "src/content/blog/fresh.md", text: fresh },
        { path: "src/content/blog/stale.md", text: stale },
        { path: "src/pages/projects.md", text: "---\ntitle: Projects\n---\n" },
      ],
      { now: NOW, windowMs: RECENT_WINDOW_MS, origin: ORIGIN }
    );
    assert.deepEqual(urls, ["https://akoskm.com/fresh/"]);
  });

  it("treats an unchanged production commit as an empty diff", async () => {
    const changed = await changedPathsForDeploy({
      env: { CACHED_COMMIT_REF: "abc", COMMIT_REF: "abc" },
      cwd: "/",
      execFile: async () => {
        throw new Error("git should not run");
      },
    });
    assert.deepEqual(changed, []);

    const urls = await resolveIndexNowUrls({
      env: {
        CACHED_COMMIT_REF: "abc",
        COMMIT_REF: "def",
        INCOMING_HOOK_BODY: JSON.stringify({
          commits: [
            {
              added: ["src/pages/gen-ai.md"],
              modified: ["src/content/blog/live.md"],
              removed: ["src/content/blog/gone.md"],
            },
          ],
        }),
      },
      cwd: "/",
      now: NOW,
      execFile: async () => {
        throw new Error("offline");
      },
      readText: () => `---\npublishedAt: "2024-01-01T00:00:00.000Z"\n---\n`,
    });
    assert.deepEqual(urls, [
      "https://akoskm.com/gen-ai/",
      "https://akoskm.com/live/",
    ]);
    assert.equal(filesFromHookBody("not-json"), null);
  });
});

describe("IndexNow ping", () => {
  it("skips previews and does not fail the deploy", async () => {
    let called = false;
    const skipped = await pingIndexNow({
      env: { CONTEXT: "deploy-preview" },
      fetch: async () => {
        called = true;
        return { ok: true, status: 200 };
      },
      log: () => {},
      sleep: async () => {},
    });
    assert.equal(skipped.skipped, true);
    assert.equal(called, false);

    const failed = await pingIndexNow({
      env: { CONTEXT: "production" },
      key: "abc12345",
      urls: ["https://akoskm.com/live/"],
      fetch: async () => {
        throw new Error("network down");
      },
      log: () => {},
      sleep: async () => {},
    });
    assert.equal(failed.ok, false);
    assert.match(failed.error, /network down/);
  });

  it("retries a 403 and then accepts 200", async () => {
    const statuses = [403, 200];
    const result = await pingIndexNow({
      env: { CONTEXT: "production" },
      key: "abc12345",
      urls: ["https://akoskm.com/live/"],
      fetch: async (_url, init) => {
        const body = JSON.parse(init.body);
        assert.equal(body.host, "akoskm.com");
        assert.equal(body.keyLocation, "https://akoskm.com/abc12345.txt");
        assert.deepEqual(body.urlList, ["https://akoskm.com/live/"]);
        const status = statuses.shift();
        return { ok: status === 200, status };
      },
      log: () => {},
      sleep: async () => {},
    });
    assert.equal(result.ok, true);
    assert.equal(result.status, 200);
  });

  it("reads the public key file", () => {
    const dir = mkdtempSync(join(tmpdir(), "indexnow-"));
    writeFileSync(join(dir, "notes.txt"), "hello\n");
    writeFileSync(join(dir, "83a8d41cd55206d16038645f95bb4346.txt"), "83a8d41cd55206d16038645f95bb4346\n");
    assert.equal(
      findIndexNowKey(dir),
      "83a8d41cd55206d16038645f95bb4346"
    );
    const repoKey = findIndexNowKey(
      join(new URL("../../..", import.meta.url).pathname, "public")
    );
    assert.match(repoKey, /^[a-f0-9]{32}$/);
  });
});
