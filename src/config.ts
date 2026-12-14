import type { Site, SocialObjects } from "./types";
import { BITSY_TAGLINE } from "./data/promos";

/** JPEG of the X profile photo. Pages display an optimized copy; this URL is for JSON-LD. */
export const AUTHOR_IMAGE = "/assets/akoskm.jpg";

export const SITE: Site = {
  website: "https://akoskm.com/",
  author: "Ákos Kőműves",
  profile: "https://akoskm.com/",
  desc: `Ákos Kőműves writes ${BITSY_TAGLINE.replace(/^For/, "for")}`,
  title: "Ákos Kőműves",
  ogImage: "og.png",
  lightAndDarkMode: true,
  postPerIndex: 3,
  postPerPage: 6,
  scheduledPostMargin: 15 * 60 * 1000, // 15 minutes
};

export const LOCALE = {
  lang: "en", // html lang code. Set this empty and default will be "en"
  langTag: ["en-EN"], // BCP 47 Language Tags. Set this empty [] to use the environment default
} as const;

/** @id for the sitewide Person node. App pages reference this. */
export const PERSON_ID = "https://akoskm.com/#person";

/** Profiles linked from Person structured data. */
export const SAME_AS = [
  "https://x.com/akoskm",
  "https://github.com/akoskm",
  "https://www.linkedin.com/in/akoskm/",
  "https://www.youtube.com/@akoskm",
  "https://akoskm.substack.com",
];

/**
 * A tag page with a single post repeats that article.
 * noindex, follow keeps the post linked without indexing the duplicate.
 * The sitemap uses a separate cutoff (SITEMAP_MIN_TAG_POSTS): tags with
 * fewer than 3 posts are omitted there, and those pages stay indexable
 * when they list two posts.
 */
export const MIN_TAG_POSTS_TO_INDEX = 2;

export const LOGO_IMAGE = {
  enable: false,
  svg: true,
  width: 216,
  height: 46,
};

export const SOCIALS: SocialObjects = [
  {
    name: "Twitter",
    href: "https://x.com/intent/follow?screen_name=akoskm",
    linkTitle: `${SITE.title} on X`,
    active: true,
  },
  {
    name: "Mail",
    href: "mailto:hello@akoskm.com",
    linkTitle: `Send an email to ${SITE.title}`,
    active: true,
  },
  {
    name: "Github",
    href: "https://github.com/akoskm",
    linkTitle: ` ${SITE.title} on Github`,
    active: true,
  },
  {
    name: "LinkedIn",
    href: "https://www.linkedin.com/in/akoskm/",
    linkTitle: `${SITE.title} on LinkedIn`,
    active: true,
  },
  {
    name: "YouTube",
    href: "https://www.youtube.com/@akoskm",
    linkTitle: `${SITE.title} on YouTube`,
    active: true,
  },
];
