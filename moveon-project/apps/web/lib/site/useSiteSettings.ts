"use client";

import { useQuery } from "@tanstack/react-query";

import { DEFAULT_CONFIRM_WITHIN_HOURS } from "@mon/core";

import { useApi } from "@/lib/api";
import { DEFAULT_THEME, logoSrc, markSrc, type SiteTheme } from "./defaults";
import { REFERENCE_POLL_MS } from "@/lib/live/config";

/**
 * Brand and contact details, from the settings an admin edits.
 *
 * Client-side counterpart to the server-side `fetchSiteTheme` the layout uses.
 * Components that show a phone number or the company name read it from here
 * rather than hardcoding it, so changing it in the dashboard changes it
 * everywhere — which is the whole point of having the setting.
 *
 * Cached hard: this changes a few times a year, not a few times a minute.
 */
export function useSiteSettings() {
  const { sdk } = useApi();

  const { data } = useQuery({
    queryKey: ["site-settings"],
    queryFn: () => sdk.http.get<SiteTheme>("/api/site/theme"),
    staleTime: REFERENCE_POLL_MS,
    // A failed fetch must not blank out the header, so the defaults stand in.
    placeholderData: DEFAULT_THEME,
  });

  const settings = data ?? DEFAULT_THEME;

  return {
    brandName: settings.brand["brand.name"] ?? "m.on",
    legalName: settings.brand["brand.legalName"] ?? "m.on GmbH",
    logo: logoSrc(settings.brand["brand.logo"]),
    /** The mark without the wordmark, for the small slots; see `brand.mark`. */
    mark: markSrc(settings.brand["brand.mark"]),
    tagline: settings.brand["brand.tagline"] ?? "",
    // m.on offers no phone contact: no number is shown anywhere on the
    // public site, whatever Settings → Company holds (invoices still use it).
    phone: "",
    email: settings.contact["contact.email"] ?? "",
    address: settings.contact["contact.address"] ?? "",
    hours: settings.contact["contact.hours"] ?? "",
    /** "Köln, Düsseldorf, …" — the service areas as the office lists them. */
    serviceAreas: settings.booking?.serviceAreas ?? "",
    /**
     * The booking planner refuses an address outside every active service
     * zone — always. Not a setting any more: the API refuses such an order
     * too, so the planner says so before the customer gets that far.
     */
    onlyInsideAreas: true,
    /** Settings → Company: free cancellation up to this many hours before, then this fee. */
    cancellation: settings.booking?.cancellation ?? { freeHours: 48, fee: "50.00" },
    /** Settings → Company: hours within which the office confirms (see `confirmDeadline`). */
    confirmWithinHours: settings.booking?.confirmWithinHours ?? DEFAULT_CONFIRM_WITHIN_HOURS,
  };
}

/** Strips a phone number down to what `tel:` accepts. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
