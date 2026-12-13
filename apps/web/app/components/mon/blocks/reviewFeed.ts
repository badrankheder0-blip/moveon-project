import { formatDate, servicesOf, type PageCopy } from "./content";
import type { ReviewItem } from "./Reviews";

/**
 * The review cards the inner pages show.
 *
 * Customers' own words once moderation has published reviews that say
 * something (`GET /api/reviews`); until then — or if the feed is down — the
 * quotes on the Reviews page in the CMS (`page-reviews`, `reviews.N.*`).
 * The two are never mixed, as on the homepage. The public feed carries no
 * name and no service, so a published review shows the page's "m.on
 * customer" line and belongs to no filter chip.
 */

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface PublishedReview {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  serviceType: string;
}

export async function fetchPublishedReviews(): Promise<PublishedReview[]> {
  const url = `${API}/api/reviews?limit=50`;
  try {
    const response = await fetch(url, { next: { revalidate: 60, tags: ["cms"] } });
    if (!response.ok) {
      console.error(`[reviews-feed] "reviews" could not be loaded from ${url} — HTTP ${response.status}`);
      return [];
    }
    const payload = (await response.json()) as { items?: PublishedReview[] };
    return payload.items ?? [];
  } catch (error) {
    console.error(`[reviews-feed] "reviews" could not be loaded from ${url} — ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

/** The CMS quotes, optionally only one service's. */
/**
 * The reviews a page shows: customers' own, as moderation published them,
 * never the sample quotes the CMS was seeded with. Invented quotes shown as
 * customers' reviews are prohibited outright (UWG, Annex No. 23c), so a page
 * with no published review simply shows none.
 *
 * `service` narrows to one service's orders (a service page). `selection`
 * keeps four and five stars only — the cards carry no stars — and the block
 * says so (see reviewNote.ts).
 */
export function siteReviews(page: PageCopy, published: PublishedReview[], options: { service?: string; selection?: boolean } = {}): ReviewItem[] {
  const name = page.sections["page-reviews"]?.["feed.customerName"]?.trim() ?? "";
  const names = new Map(servicesOf(page).map((s) => [s.id, s.name]));
  return published
    .filter((review) => review.comment?.trim())
    .filter((review) => !options.service || review.serviceType === options.service)
    .filter((review) => !options.selection || review.rating >= 4)
    .map((review) => {
      const group = names.get(review.serviceType) ?? "";
      return { text: review.comment?.trim() ?? "", name, meta: [formatDate(review.createdAt, page.locale), group].filter(Boolean).join(" · "), group };
    });
}
