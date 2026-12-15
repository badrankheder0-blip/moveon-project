"use client";

import { useEffect, useRef } from "react";

import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The account speaks the language the site is used in.
 *
 * The language is chosen at the top of the page (the flag) and nowhere else.
 * When someone signed in uses the site in another language than their
 * account has, the account follows — so emails and documents come in that
 * language too, and saving the profile never switches the site back.
 */
export function LocaleSync() {
  const { sdk, user, refreshUser } = useApi();
  const { locale } = useI18n();
  const sent = useRef("");

  useEffect(() => {
    if (!user || user.locale === locale) return;
    const key = `${user.id}:${locale}`;
    if (sent.current === key) return;
    sent.current = key;
    sdk.http
      .patch("/api/users/me", { locale })
      .then(() => refreshUser())
      .catch(() => {
        // Not worth bothering anyone: the next page view tries again.
        sent.current = "";
      });
  }, [user, locale, sdk, refreshUser]);

  return null;
}
