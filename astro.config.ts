import { defineConfig } from "astro/config";
import tailwind from "@astrojs/tailwind";
import react from "@astrojs/react";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import sitemap from "@astrojs/sitemap";
import { remarkHeadingId } from "./src/lib/remarkHeadingId";
import { remarkLiteralText } from "./src/lib/remarkLiteralText";
import { remarkNoAutolink } from "./src/lib/remarkNoAutolink";
import { rehypeTrimBreak } from "./src/lib/rehypeTrimBreak";
import { SITE } from "./src/config";
import { createSitemapPolicy } from "./src/utils/sitemapPolicy.mjs";

const sitemapPolicy = createSitemapPolicy({
  root: process.cwd(),
  dev: process.env.NODE_ENV !== "production",
});

// https://astro.build/config
export default defineConfig({
  site: SITE.website,
  integrations: [
    tailwind({
      applyBaseStyles: false,
    }),
    react(),
    sitemap({
      filter: page => sitemapPolicy.include(page),
      serialize(item) {
        const lastmod = sitemapPolicy.lastmod(item.url);
        if (!lastmod) return item;
        return { ...item, lastmod };
      },
    }),
  ],
  markdown: {
    remarkPlugins: [
      remarkLiteralText,
      remarkNoAutolink,
      remarkHeadingId,
      [remarkToc, { heading: "table of contents" }],
      [
        remarkCollapse,
        {
          test: "Table of contents",
        },
      ],
    ],
    rehypePlugins: [rehypeTrimBreak],
    shikiConfig: {
      // For more themes, visit https://shiki.style/themes
      themes: { light: "github-light", dark: "github-dark-default" },
      wrap: true,
    },
  },
  vite: {
    optimizeDeps: {
      exclude: ["@resvg/resvg-js"],
    },
  },
  scopedStyleStrategy: "where",
  experimental: {
    contentLayer: true,
  },
});
