"use client";

import { confirmDeadline, formatDeadline, type Locale } from "@mon/core";
import { useMemo } from "react";

import { useI18n } from "@/lib/i18n/provider";
import { useSiteSettings } from "@/lib/site/useSiteSettings";

/**
 * "Mo., 21.12.2026, 14:00 Uhr": by when the office has promised to confirm a
 * booking or answer a request made at `from` (now, when left out). The hours
 * come from Settings → Company; Sundays and public holidays are skipped, as
 * in the email the customer receives.
 */
export function useConfirmDeadline(from?: string | Date | null): string {
  const { confirmWithinHours } = useSiteSettings();
  const { locale } = useI18n();
  const start = from ? new Date(from).getTime() : null;
  return useMemo(
    () => formatDeadline(confirmDeadline(start === null ? new Date() : new Date(start), confirmWithinHours), locale as Locale),
    [start, confirmWithinHours, locale],
  );
}
