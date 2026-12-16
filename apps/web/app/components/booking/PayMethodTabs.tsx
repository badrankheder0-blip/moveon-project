"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n/provider";
import { PAY_METHODS, type PayMethod } from "@/lib/booking/plan";
import { Icon, focusRing } from "./ui";

/**
 * The payment methods as tabs, one method per tab, the way large shops show
 * them: card, PayPal, Apple Pay, Google Pay, SEPA direct debit and Klarna.
 * The panel under the tabs says how the chosen method works. Nothing is paid
 * here: after the office confirms, the customer pays on Stripe's own page,
 * which opens on the method chosen here.
 *
 * The glyphs are plain drawings of what each method is (a card, a phone, a
 * bank, a calendar…), not the brands' logos.
 */

const GLYPH: Record<PayMethod, ReactNode> = {
  card: (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 9.5h19M6 15h4" strokeLinecap="round" />
    </svg>
  ),
  paypal: (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H18a2 2 0 0 1 2 2v1" />
      <rect x="3.5" y="8.5" width="17" height="11" rx="2.5" />
      <path d="M16 13.5h4.5v3H16a1.5 1.5 0 0 1 0-3Z" />
    </svg>
  ),
  apple_pay: (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" strokeLinecap="round" />
      <path d="M9.5 10.5l2 2 3.5-4" strokeLinecap="round" />
    </svg>
  ),
  google_pay: (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" strokeLinecap="round" />
      <path d="M10 9.5a2.8 2.8 0 1 1 0 3.2M12 11h3" strokeLinecap="round" />
    </svg>
  ),
  sepa: (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9.5 12 4l9 5.5M4.5 20h15M6 10v8M10 10v8M14 10v8M18 10v8" strokeLinecap="round" />
    </svg>
  ),
  klarna: (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="15" rx="2.5" />
      <path d="M3 9.5h18M8 3v4M16 3v4" strokeLinecap="round" />
      <path d="M8 14h2M12 14h2M16 14h0M8 17h2M12 17h2" strokeLinecap="round" />
    </svg>
  ),
};

export function PayMethodTabs({ value, onChange }: { value: PayMethod; onChange: (method: PayMethod) => void }) {
  const { t } = useI18n();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);

  // Arrow keys move between tabs, as a tab list should.
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = document.documentElement.dir === "rtl";
    const step = event.key === "ArrowRight" ? (rtl ? -1 : 1) : event.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0;
    if (!step && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? PAY_METHODS.length - 1 : (index + step + PAY_METHODS.length) % PAY_METHODS.length;
    onChange(PAY_METHODS[next]!);
    tabs.current[next]?.focus();
  };

  return (
    <div className="flex flex-col gap-0">
      <div role="tablist" aria-label={t("plan.pay.brands")} className="grid grid-cols-3 gap-2 md:grid-cols-6">
        {PAY_METHODS.map((method, index) => {
          const selected = method === value;
          return (
            <button
              key={method}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`pay-tab-${method}`}
              aria-selected={selected}
              aria-controls="pay-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(method)}
              onKeyDown={(event) => onKey(event, index)}
              className={`relative flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-lg border-2 px-2 py-2.5 text-center transition-colors ${focusRing} ${
                selected
                  ? "border-brand-red bg-red-50 text-brand-red"
                  : "border-border-default bg-surface-card text-text-heading hover:border-border-strong"
              }`}
            >
              {selected ? (
                <span aria-hidden="true" className="absolute end-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-brand-red text-white">
                  <Icon name="check" size={10} strokeWidth={3} />
                </span>
              ) : null}
              {GLYPH[method]}
              <span className="text-caption font-bold leading-tight">{t(`plan.pay.${method}`)}</span>
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="pay-panel"
        aria-labelledby={`pay-tab-${value}`}
        className="mt-3 flex flex-col gap-3 rounded-lg border-2 border-brand-red bg-surface-card p-4"
      >
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-red-50 text-brand-red">{GLYPH[value]}</span>
          <span className="flex flex-col gap-1">
            <span className="text-body font-bold text-text-heading">{t(`plan.pay.${value}Title`)}</span>
            <span className="text-body-sm text-text-default">{t(`plan.pay.${value}Hint`)}</span>
          </span>
        </div>
        <ol className="grid gap-2 md:grid-cols-3">
          {(["step1", "step2", "step3"] as const).map((step, index) => (
            <li key={step} className="flex items-start gap-2 rounded-md bg-surface-page px-3 py-2 text-caption text-text-heading">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-red text-[11px] font-bold text-white">{index + 1}</span>
              <span>{t(step === "step3" ? `plan.pay.${value}Step` : `plan.pay.${step}`)}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border-subtle pt-3 text-caption text-text-default">
          <span className="inline-flex items-center gap-1.5 font-semibold text-success">
            <Icon name="shield" size={14} />
            {t("plan.pay.secureStripe")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Icon name="key" size={14} />
            {t("plan.pay.noData")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Icon name="clock" size={14} />
            {t("plan.pay.afterConfirm")}
          </span>
        </div>
      </div>
    </div>
  );
}
