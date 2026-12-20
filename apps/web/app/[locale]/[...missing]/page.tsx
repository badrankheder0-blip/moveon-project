import { notFound } from "next/navigation";

/**
 * Any address under a language that no page answers: shown as the site's own
 * "page not found" (../not-found.tsx), in that language and inside the site's
 * layout, instead of Next.js's bare English 404.
 */
export default function Missing() {
  notFound();
}
