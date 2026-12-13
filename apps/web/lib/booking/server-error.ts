import { ApiError } from "@/lib/api";

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

/**
 * What a customer reads when the server failed in a way the screen has no
 * words of its own for.
 *
 * The API's messages are written for developers, in English ("An unexpected
 * error occurred."), and a German, Arabic or Turkish page must not show them.
 * A server fault (5xx) also carries a short code: the first part of the
 * request id, which is in the API's log line for that request, so the office
 * can find out what went wrong when the customer passes it on.
 */
export function serverErrorText(caught: unknown, t: Translate, fallbackKey = "error.generic"): string {
  if (caught instanceof ApiError && caught.status >= 500 && caught.requestId) {
    return t("error.withReference", { values: { ref: caught.requestId.slice(0, 8) } });
  }
  return t(fallbackKey);
}
