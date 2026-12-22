import { BUILD } from "@/lib/build";

/**
 * Which release this server runs, for pages still open from an earlier one
 * (app/components/update/UpdateWatcher.tsx). Outside /api, which the live
 * server's proxy hands to the API; never cached anywhere.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ build: BUILD }, { headers: { "Cache-Control": "no-store" } });
}
