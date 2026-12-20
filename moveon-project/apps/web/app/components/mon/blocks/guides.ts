import { imageSrc } from "@/lib/site/image";

import { readItems } from "../links";
import type { PageCopy } from "./content";

/**
 * The guides, from the Guides page's CMS section (`page-blog`).
 *
 * Two sets, as in the prototype: the guides the Guides page lists
 * (`guides.N.*`, sections `guideN.M.*`) and the shorter service guides the
 * homepage and the service pages link to (`svc.N.*`, sections
 * `svcguideN.M.*`), each read with its service beside it. Both live at
 * /ratgeber/<slug>; a slug in the first set wins.
 */

export interface Guide {
  slug: string;
  cat: string;
  minutes: string;
  title: string;
  excerpt: string;
  img: string;
  tip: string;
  secs: { h: string; p: string }[];
}

export interface ServiceGuide extends Omit<Guide, "cat"> {
  service: string;
  icon: string;
}

const blog = (page: PageCopy) => page.sections["page-blog"] ?? {};

export function guidesOf(page: PageCopy): Guide[] {
  const copy = blog(page);
  return readItems(copy, "guides", ["slug", "cat", "minutes", "title", "excerpt", "tip"])
    .map((guide, i) => ({
      ...guide,
      img: imageSrc(copy, `guides.${i + 1}.img`) ?? "",
      secs: readItems(copy, `guide${i + 1}`, ["h", "p"]),
    }))
    .filter((guide) => guide.slug && guide.title);
}

export function serviceGuidesOf(page: PageCopy): ServiceGuide[] {
  const copy = blog(page);
  return readItems(copy, "svc", ["slug", "service", "icon", "minutes", "title", "excerpt", "tip"])
    .map((guide, i) => ({
      ...guide,
      img: imageSrc(copy, `svc.${i + 1}.img`) ?? "",
      secs: readItems(copy, `svcguide${i + 1}`, ["h", "p"]),
    }))
    .filter((guide) => guide.slug && guide.title);
}

/** A slot of the Guides page's section. */
export function blogText(page: PageCopy, slot: string): string {
  return blog(page)[slot]?.trim() ?? "";
}

/**
 * The guides that are online, as homepage cards: a card whose /ratgeber/ page
 * was taken offline (its slug emptied in the CMS) must not stay as a dead link.
 * Cards pointing at a live guide are kept as written; if none is left, the
 * first live guides stand in for them.
 */
export function liveGuideCards(
  sections: Record<string, Record<string, string>>,
  cards: { title: string; excerpt: string; minutes: string; img: string; icon: string; href: string }[],
): { title: string; excerpt: string; minutes: string; img: string; icon: string; href: string }[] {
  const page = { sections } as unknown as PageCopy;
  const live = [...guidesOf(page), ...serviceGuidesOf(page)];
  const slugs = new Set(live.map((guide) => guide.slug));
  const kept = cards.filter((card) => {
    const slug = card.href.match(/\/ratgeber\/([^/?#]+)/)?.[1];
    return slug ? slugs.has(decodeURIComponent(slug)) : true;
  });
  if (kept.length > 0) return kept;
  return live.slice(0, 3).map((guide) => ({
    title: guide.title,
    excerpt: guide.excerpt,
    minutes: guide.minutes,
    img: guide.img,
    icon: "icon" in guide ? (guide as ServiceGuide).icon : "",
    href: `/ratgeber/${guide.slug}`,
  }));
}
