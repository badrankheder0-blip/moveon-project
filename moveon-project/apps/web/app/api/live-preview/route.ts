import { cookies, draftMode } from "next/headers";

import { PREVIEW_COOKIE, previewTokenExpiry } from "@/lib/site/preview";

export const dynamic = "force-dynamic";

function safePath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

const go = (path: string) => new Response(null, { status: 307, headers: { Location: path, "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const url = new URL(request.url);
  const path = safePath(url.searchParams.get("path"));

  if (url.searchParams.get("exit") === "1") {
    (await draftMode()).disable();
    (await cookies()).delete(PREVIEW_COOKIE);
    return url.searchParams.get("quiet") === "1" ? new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } }) : go(path);
  }

  const token = url.searchParams.get("token") ?? "";
  const exp = previewTokenExpiry(token);
  if (!exp) return new Response("This preview link has expired. Open the live editor again.", { status: 401, headers: { "Cache-Control": "no-store" } });

  (await draftMode()).enable();
  (await cookies()).set(PREVIEW_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(exp * 1000),
  });
  return go(path);
}
