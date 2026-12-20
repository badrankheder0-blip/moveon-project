import { ApiError } from "@mon/client";

import type { Locale } from "@/lib/i18n/config";

/**
 * The API answers error messages in the page's language (the SDK sends it as
 * Accept-Language; the table is apps/api/src/lib/error-i18n.ts). These helpers
 * only decide when a server message is shown at all.
 */
export function translateApiMessage(message: string, _locale?: Locale): string {
  return message;
}

/** For a caught error: a 4xx refusal as the API worded it, otherwise the fallback. */
export function apiMessage(error: unknown, _locale: Locale, fallback: string): string {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.message) return error.message;
  return fallback;
}
