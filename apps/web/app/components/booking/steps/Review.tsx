"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import { isBusiness, isRequestOnly, pendingScope, selectedServices, type PricedJob } from "@/lib/booking/plan";
import type { QuoteResult, usePlanQuotes } from "@/lib/booking/useQuotes";
import { usePlanner } from "../context";
import { overview, type OverviewBlock } from "../overview";
import { useProfileContact } from "./Account";
import { SERVICE_ICON } from "./Start";
import { Checkbox, ErrorText, Field, Icon, Note, describedBy, focusRing, inputClass, secondaryButton, textButton } from "../ui";
import { splitName } from "@/lib/name";
import { discountErrorText, isDiscountRefusal } from "@/lib/booking/discount-errors";
import { lineParams } from "@/lib/booking/line-params";
import { usePlanPdf } from "@/lib/booking/plan-pdf";
import { localName, useSpecialCatalog } from "@/lib/booking/lookups";
import { useConfirmDeadline } from "@/lib/booking/useConfirmDeadline";

type Quotes = ReturnType<typeof usePlanQuotes>;

/**
 * "Your plan. Ready to review." — every answer, and the server's price.
 *
 * A job the engine priced shows its own breakdown, line by line, from the
 * stored quote. Everything else says plainly who prices it and when: after
 * the site visit, after the team has checked. No figure here is computed in
 * the browser; the subtotal is the sum of the server's totals.
 */
export function ReviewStep({ quotes, priced }: { quotes: Quotes; priced: PricedJob[] }) {
  const { t, locale, formatDate, formatCurrency } = useI18n();
  const { plan, go, catalog, fieldShown } = usePlanner();
  const specials = useSpecialCatalog();
  const specialName = (code: string) => {
    const entry = specials.data?.find((item) => item.code === code);
    return entry ? localName(entry, locale) : undefined;
  };
  const blocks = overview(plan, t, formatDate, locale, catalog, specialName, quotes.movingCrew);
  const pending = pendingScope(plan);
  const requestOnly = isRequestOnly(plan);
  // The code rides on the first priced job; its line says what it took off.
  const discount = discountOf(quotes, priced[0]?.id);
  const firstName = blocks.find((block) => block.id === priced[0]?.id)?.title ?? "";

  return (
    <div className="flex flex-col gap-5">
      <article className="flex flex-col gap-0 rounded-xl border-2 border-border-subtle bg-surface-card p-5 text-start md:p-7">
        <header className="flex flex-col items-start gap-4 border-b border-border-subtle pb-5">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-full bg-red-50 text-brand-red">
              <Icon name="doc" size={22} />
            </span>
            <span className="text-[11px] font-bold tracking-[0.12em] text-text-heading uppercase">{t(isBusiness(plan) ? "plan.review.kickerBusiness" : "plan.review.kicker")}</span>
          </div>
          <div className="flex flex-col items-start gap-1 text-start">
            <span className="text-[11px] font-bold tracking-[0.12em] text-brand-red uppercase">
              {requestOnly ? t("plan.review.requestEyebrow") : t("plan.review.estimateEyebrow")}
            </span>
            <h2 className="font-display text-h4 font-bold text-text-heading">{t("plan.review.title")}</h2>
            <p className="text-caption text-text-default">{t("plan.review.sub")}</p>
          </div>
        </header>

        <p className="flex items-center justify-between border-b border-border-subtle py-3 text-caption font-bold tracking-[0.1em] text-text-heading uppercase">
          {t("plan.review.preview")}
          <span className="font-normal tracking-normal text-text-default normal-case">
            {t("plan.review.serviceCount", { count: isBusiness(plan) ? selectedServices(plan).length + plan.customServices.length : blocks.length })}
          </span>
        </p>

        {blocks.map((block) => (
          <ServiceBlock
            key={block.id}
            block={block}
            onEdit={() => go(block.editStep)}
            priced={priced.find((job) => job.id === block.id)}
            quotes={quotes}
            pendingText={pendingFor(block, pending, t)}
          />
        ))}

        {priced.length > 0 ? (
          <>
            <div className="flex flex-col gap-2 border-t border-border-subtle py-5">
              {quotes.ready && discount ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-body-sm text-text-default">
                    <span>{t("plan.review.beforeDiscount")}</span>
                    <span className="tabular-nums line-through">{formatCurrency(quotes.total + discount.amount)}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-body-sm font-semibold text-success-text">
                    <span>{discountLabel(discount, firstName, t)}</span>
                    <bdi dir="ltr" className="tabular-nums">−{formatCurrency(discount.amount)}</bdi>
                  </div>
                </>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-body font-bold text-text-heading">
                  {pending.length > 0 ? t("plan.review.pricedSubtotal") : t("plan.review.total")}
                </span>
                <span className="font-display text-h3 font-extrabold text-text-heading tabular-nums">
                  {quotes.ready ? formatCurrency(quotes.total) : quotes.loading ? t("plan.review.pricing") : "—"}
                </span>
              </div>
            </div>
            {fieldShown("review.discount") ? (
              <DiscountField quotes={quotes} firstJob={priced[0]?.id} firstName={firstName} />
            ) : null}
          </>
        ) : null}

        {pending.length > 0 ? (
          <p className="border-t border-border-subtle pt-4 text-caption text-text-default">
            {priced.length > 0 ? t("plan.review.pendingExcluded") : t("plan.review.allPending")}
          </p>
        ) : null}
      </article>

      {requestOnly ? <RequestContact /> : null}

      {!requestOnly && !plan.services.moving && plan.services.cleaning && priced.length === 0 ? (
        <Note tone="warm">{t("plan.review.nothingPriced")}</Note>
      ) : null}

      <PlanDocument blocks={blocks} priced={priced} quotes={quotes} pending={pending} discount={discount} firstName={firstName} />

      <span className="sr-only" aria-live="polite">
        {quotes.loading ? t("plan.review.pricing") : ""}
      </span>
    </div>
  );
}

function pendingFor(
  block: OverviewBlock,
  pending: ReturnType<typeof pendingScope>,
  t: (key: string) => string,
): string[] {
  return pending
    .filter((entry) => entry.id === block.id || (block.id === "moving" && entry.service === "moving"))
    .map((entry) => t(`plan.review.pending.${entry.kind}`));
}

function ServiceBlock({
  block,
  onEdit,
  priced,
  quotes,
  pendingText,
}: {
  block: OverviewBlock;
  onEdit: () => void;
  priced: PricedJob | undefined;
  quotes: Quotes;
  pendingText: string[];
}) {
  const { t, formatCurrency, dir } = useI18n();
  // Open from the start: with only the distance line in view, the total
  // looked as if it came from that one line.
  const [open, setOpen] = useState(true);
  const state = priced ? quotes.stateOf(priced.id) : undefined;

  return (
    <section className="flex flex-col gap-3 border-b border-border-subtle py-5" aria-label={block.title}>
      <header className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-body-lg font-bold text-text-heading">
          <span className="text-brand-red">
            <Icon name={block.icon ?? SERVICE_ICON[block.service as keyof typeof SERVICE_ICON]} size={18} />
          </span>
          {block.title}
        </h3>
        <button type="button" onClick={onEdit} aria-label={t("plan.review.edit", { values: { name: block.title } })} className={`grid size-8 place-items-center rounded-md text-text-default hover:bg-surface-sunken ${focusRing}`}>
          <Icon name="edit" size={15} />
        </button>
      </header>

      <dl className="flex flex-col gap-2">
        {block.rows.map((row) => (
          <div key={row.label} className="grid grid-cols-1 gap-x-6 gap-y-0.5 text-start text-body-sm md:grid-cols-[minmax(8rem,1fr)_minmax(0,3fr)]">
            <dt className="text-text-default">{row.label}</dt>
            <dd className="min-w-0 text-start font-semibold break-words text-text-heading"><bdi dir={dir}>{row.value}</bdi></dd>
          </div>
        ))}
      </dl>

      {priced ? (
        <div className="flex flex-col gap-2 border-t border-dashed border-border-default pt-3">
          {state?.status === "ready" ? (
            <>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className={`flex items-center justify-between gap-3 text-body-sm ${focusRing}`}
              >
                <span className="flex items-center gap-1.5 font-semibold text-text-heading">
                  {t("plan.review.breakdown")}
                  <Icon name="down" size={14} className={open ? "rotate-180" : ""} />
                </span>
                <span className="font-bold text-text-heading tabular-nums">{formatCurrency(state.quote.breakdown.totalGross)}</span>
              </button>
              {open ? <Breakdown quote={state.quote} /> : <TravelSummary quote={state.quote} />}
            </>
          ) : state?.status === "error" ? (
            <div className="flex flex-col gap-1.5">
              <ErrorText>
                {addressRefused(state.details)
                  ? t("plan.address.needsNumber")
                  : (discountErrorText(state.message, state.details, t, formatCurrency, state.code) ?? t("plan.review.priceFailed"))}
              </ErrorText>
              {addressRefused(state.details) ? (
                // Trying again cannot help: the address itself must change.
                <button type="button" className={`${textButton} self-start text-brand-red`} onClick={onEdit}>
                  {t("plan.review.fixAddress")}
                </button>
              ) : (
                <button type="button" className={`${textButton} self-start text-brand-red`} onClick={quotes.retry}>
                  {t("plan.review.retry")}
                </button>
              )}
            </div>
          ) : (
            <p role="status" className="text-body-sm text-text-muted">
              {t("plan.review.pricing")}
            </p>
          )}
        </div>
      ) : null}

      {pendingText.length > 0 ? (
        <div className="flex flex-col gap-1 rounded-md bg-yellow-tint px-3 py-2.5">
          <p className="text-body-sm font-bold text-text-heading">{priced ? t("plan.review.someToQuote") : t("plan.review.toQuote")}</p>
          {pendingText.map((text) => (
            <p key={text} className="text-caption text-text-default">
              {text}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** The server's own lines, in its order, with VAT and the deposit. */
type PriceLine = QuoteResult["breakdown"]["lines"][number];

const TRAVEL_LINES = new Set(["line.travel", "line.travel_long_distance"]);

/**
 * "42 km × €1.20 = €50.40" — the travel line as the server computed it.
 *
 * Both figures come from the line's own params (the road distance and the
 * per-km rate set under Dashboard → Preise), so the sentence can never
 * disagree with the amount beside it.
 */
function useTravelText() {
  const { t, locale, formatCurrency } = useI18n();

  return (line: PriceLine): string | null => {
    if (!TRAVEL_LINES.has(line.key)) return null;
    const km = Number.parseFloat(String(line.params?.km ?? ""));
    const rate = String(line.params?.rate ?? "");
    if (!Number.isFinite(km) || !rate) return null;

    return t("plan.review.travelCalc", {
      values: {
        km: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(km),
        rate: formatCurrency(rate),
        amount: formatCurrency(line.amount),
      },
    });
  };
}

/** The distance line, shown without opening the breakdown: it is what customers ask about. */
function TravelSummary({ quote }: { quote: QuoteResult }) {
  const { t } = useI18n();
  const travel = useTravelText();
  const line = quote.breakdown.lines.find((entry) => TRAVEL_LINES.has(entry.key));
  const text = line ? travel(line) : null;

  if (!text) return null;

  return (
    <p className="flex items-center gap-2 text-caption text-text-default">
      <Icon name="truck" size={14} />
      <span>
        {t("plan.review.distance")}: <b className="text-text-heading">{text}</b>
      </span>
    </p>
  );
}

/** The server's own lines, each with what it was worked out from. */
function Breakdown({ quote }: { quote: QuoteResult }) {
  const { t, locale, formatCurrency } = useI18n();
  const travel = useTravelText();

  const caption = (line: PriceLine) => {
    const own = travel(line);
    if (own) return own;
    const key = `${line.key}.caption`;
    const text = t(key, { values: lineParams(line.params, locale) });
    // No caption for this line, or a value it needs is missing: show none.
    return text === key || /\{\w+\}/.test(text) ? "" : text;
  };

  return (
    <dl className="flex flex-col gap-1.5 rounded-md bg-surface-page p-3 text-caption">
      {quote.breakdown.lines.map((line, index) => (
        <div key={`${line.key}-${index}`} className="flex justify-between gap-4">
          <dt className="flex flex-col text-text-default">
            {t(line.key, { values: lineParams(line.params, locale) })}
            <span className="text-[11px] text-text-muted">{caption(line)}</span>
          </dt>
          <dd className="font-semibold text-text-heading tabular-nums">{formatCurrency(line.amount)}</dd>
        </div>
      ))}
      {/* The lines above are gross and add up to the total: net and VAT
          are what that total contains, not a subtotal the lines lead to. */}
      <div className="mt-1 flex justify-between gap-4 border-t border-border-subtle pt-1.5">
        <dt className="font-bold text-text-heading">{t("plan.review.jobTotal")}</dt>
        <dd className="font-bold text-text-heading tabular-nums">{formatCurrency(quote.breakdown.totalGross)}</dd>
      </div>
      <p className="text-[11px] text-text-muted">
        {t("plan.review.vatIncluded", {
          values: {
            net: formatCurrency(quote.breakdown.netAmount),
            rate: Number.parseFloat(quote.breakdown.vatRate),
            vat: formatCurrency(quote.breakdown.vatAmount),
          },
        })}
      </p>
      {Number.parseFloat(quote.breakdown.depositAmount) > 0 ? (
        <p className="pt-1 text-text-muted">
          {t("plan.review.deposit", { values: { amount: formatCurrency(quote.breakdown.depositAmount) } })}
        </p>
      ) : null}
    </dl>
  );
}

/**
 * The plan as a document: "Download PDF" saves the offer, "Print" prints it.
 * Both are the server's PDF on the letterhead, never the web page itself.
 */
function PlanDocument({
  blocks,
  priced,
  quotes,
  pending,
  discount,
  firstName,
}: {
  blocks: OverviewBlock[];
  priced: PricedJob[];
  quotes: Quotes;
  pending: ReturnType<typeof pendingScope>;
  discount: AppliedDiscount | null;
  firstName: string;
}) {
  const { t, locale } = useI18n();
  const { plan } = usePlanner();
  const { user } = useApi();
  const pdf = usePlanPdf();

  // Download and print the same translated rows the customer just reviewed.
  const request = () => {
    const name = [plan.contact.firstName, plan.contact.lastName].join(" ").trim() || user?.fullName || "";
    const email = plan.contact.email.trim() || user?.email || "";
    return {
      locale,
      ...(name || email ? { customer: { ...(name ? { name } : {}), ...(email ? { email } : {}) } } : {}),
      text: {
        title: t("plan.pdf.title"),
        intro: t("plan.pdf.intro"),
        number: t("plan.pdf.number"),
        date: t("plan.pdf.date"),
        customer: t("plan.pdf.customer"),
        price: t("plan.pdf.price"),
        total: t("plan.pdf.total"),
        beforeDiscount: t("plan.review.beforeDiscount"),
        discount: discount ? discountLabel(discount, firstName, t) : "",
        vatNote: t("plan.pdf.vatNote"),
        pendingNote: t("plan.pdf.pendingNote"),
        closing: t("plan.pdf.closing"),
        servicesTitle: t("plan.pdf.servicesTitle"),
      },
      blocks: blocks.flatMap((block) => {
        const job = priced.find((entry) => entry.id === block.id);
        const state = job ? quotes.stateOf(job.id) : undefined;
        // A price that could not be calculated is said on the paper too.
        const pendingText = [...pendingFor(block, pending, t), ...(state?.status === "error" ? [t("plan.pdf.priceOpen")] : [])];
        // planPdfSchema allows 24 rows per block, with 80 characters for
        // the label. A step can contain 40 longer custom questions.
        const rows: [string, string][] = [];
        for (const row of block.rows) {
          const long = row.label.length > 80;
          let label = long ? "" : row.label;
          let value = long ? `${row.label}\n${row.value}` : row.value;
          while (value.length > 800) {
            // Preserve a surrogate pair across the 800-unit boundary.
            const split = /[\uD800-\uDBFF]/.test(value.charAt(799)) ? 799 : 800;
            rows.push([label, value.slice(0, split)]);
            label = "";
            value = value.slice(split);
          }
          rows.push([label, value]);
        }
        const count = Math.max(1, Math.ceil(rows.length / 24));
        return Array.from({ length: count }, (_, index) => ({
          title: block.title,
          rows: rows.slice(index * 24, (index + 1) * 24),
          ...(index === 0 && state?.status === "ready" ? { quoteId: state.quote.id } : {}),
          ...(index === count - 1 && pendingText.length ? { pending: pendingText } : {}),
        }));
      }),
    };
  };
  const fileName = `m.on-${t("plan.pdf.fileName")}-${new Date().toISOString().slice(0, 10)}.pdf`;
  // A priced service is printed with its price: wait while one is on its way.
  // One failed price must not take the document away for all the others.
  const waiting = priced.length > 0 && !quotes.ready && !quotes.failed;

  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap gap-3">
        <button type="button" className={secondaryButton} disabled={waiting || pdf.busy !== ""} onClick={() => void pdf.save(request(), fileName)}>
          <Icon name="down" size={16} />
          {pdf.busy === "save" ? t("plan.pdf.preparing") : t("plan.pdf.download")}
        </button>
        <button type="button" className={secondaryButton} disabled={waiting || pdf.busy !== ""} onClick={() => void pdf.print(request(), fileName)}>
          <Icon name="doc" size={16} />
          {pdf.busy === "print" ? t("plan.pdf.preparing") : t("plan.pdf.print")}
        </button>
      </p>
      {pdf.failed ? <ErrorText>{t("plan.pdf.failed")}</ErrorText> : null}
    </div>
  );
}

/**
 * The code is applied by the server, on the first priced job: a code is
 * redeemed once per order, so spreading it across several would spend it
 * several times.
 */
function DiscountField({ quotes, firstJob, firstName }: { quotes: Quotes; firstJob: string | undefined; firstName: string }) {
  const { t, formatCurrency } = useI18n();
  const { plan, dispatch, fieldLabel } = usePlanner();
  const [draft, setDraft] = useState(plan.discountCode);
  // A code the server refused: shown here, and taken off the plan so the
  // price comes back without it instead of the whole quote failing.
  const [refused, setRefused] = useState<{ code: string; text: string } | null>(null);
  const state = firstJob ? quotes.stateOf(firstJob) : undefined;

  useEffect(() => {
    if (state?.status !== "error" || !plan.discountCode || !isDiscountRefusal(state.message, state.details)) return;
    setRefused({ code: plan.discountCode, text: discountErrorText(state.message, state.details, t, formatCurrency, state.code) ?? t("plan.review.discountInvalid") });
    dispatch({ type: "patch", patch: { discountCode: "" } });
  }, [state, plan.discountCode, dispatch, t, formatCurrency]);

  const code = draft.trim();
  const discount = discountOf(quotes, firstJob);
  const applied = Boolean(plan.discountCode) && plan.discountCode === code && discount !== null;
  // Kept, but there is no price yet to take it off: say so instead of nothing.
  const onHold = Boolean(code) && plan.discountCode === code && state?.status === "error" && !isDiscountRefusal(state.message, state.details);
  const apply = () => {
    setRefused(null);
    dispatch({ type: "patch", patch: { discountCode: code } });
  };
  // Taking the code off takes the discount off: the price is asked again without it.
  const remove = () => {
    setRefused(null);
    setDraft("");
    dispatch({ type: "patch", patch: { discountCode: "" } });
  };

  return (
    <div className="flex flex-col gap-2 border-t border-border-subtle py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor="discount-code" className="text-body-sm font-bold text-text-heading">
          {fieldLabel("review.discount", t("plan.review.discount"))}
        </label>
        <div className="flex gap-2">
          <input
            id="discount-code"
            className={`${inputClass} w-44`}
            value={draft}
            maxLength={40}
            placeholder={t("plan.review.discountPlaceholder")}
            aria-invalid={refused?.code === code || undefined}
            aria-describedby={refused?.code === code ? "discount-refused" : applied ? "discount-applied" : undefined}
            onChange={(event) => {
              const next = event.target.value.toUpperCase();
              setDraft(next);
              // An emptied field means no code: the price goes back at once.
              if (!next.trim() && plan.discountCode) dispatch({ type: "patch", patch: { discountCode: "" } });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && code && !applied) apply();
            }}
          />
          {applied ? (
            <button type="button" className={secondaryButton} onClick={remove}>
              {t("plan.review.discountRemove")}
            </button>
          ) : (
            <button type="button" className={secondaryButton} disabled={!code || (plan.discountCode === code && state?.status === "loading")} onClick={apply}>
              {t("plan.review.discountApply")}
            </button>
          )}
        </div>
      </div>
      {applied && discount ? (
        <p id="discount-applied" role="status" className="flex items-center gap-2 rounded-md bg-success-soft px-3 py-2 text-body-sm font-semibold text-success-text">
          <Icon name="check" size={15} />
          <span className="flex-1">{discountLabel(discount, firstName, t)}</span>
          <bdi dir="ltr" className="tabular-nums">−{formatCurrency(discount.amount)}</bdi>
        </p>
      ) : null}
      {refused && refused.code === code ? (
        <ErrorText id="discount-refused">{refused.text}</ErrorText>
      ) : null}
      {onHold ? (
        <p role="status" className="text-body-sm font-semibold text-text-heading">
          {t("plan.review.discountOnHold", { values: { code, service: firstName } })}
        </p>
      ) : null}
      <p className="text-caption text-text-muted">{t("plan.review.discountNote", { values: { service: firstName } })}</p>
    </div>
  );
}

interface AppliedDiscount {
  code: string;
  /** What the code took off, as a positive amount. */
  amount: number;
  percent: number | null;
}

/** The discount line on the job that carries the code, if the server applied one. */
function discountOf(quotes: Quotes, jobId: string | undefined): AppliedDiscount | null {
  const state = jobId ? quotes.stateOf(jobId) : undefined;
  if (state?.status !== "ready") return null;
  const line = state.quote.breakdown.lines.find((entry) => entry.key === "line.discount_code");
  if (!line) return null;
  const percent = Number(line.params?.percent);
  return {
    code: String(line.params?.code ?? ""),
    amount: Math.abs(Number.parseFloat(line.amount)),
    percent: Number.isFinite(percent) && percent > 0 ? percent : null,
  };
}

/** "WILLKOMMEN10: 10 % off the move" — or without the share for a fixed amount. */
function discountLabel(discount: AppliedDiscount, service: string, t: (key: string, options?: { values?: Record<string, string | number> }) => string) {
  return discount.percent !== null
    ? t("plan.review.discountPercent", { values: { code: discount.code, percent: discount.percent, service } })
    : t("plan.review.discountFixed", { values: { code: discount.code, service } });
}

/** Who the team calls about a site-visit request. */
function RequestContact() {
  const deadline = useConfirmDeadline();
  const { t, locale } = useI18n();
  const { plan, dispatch, errors, fieldLabel } = usePlanner();
  const { user } = useApi();
  useProfileContact();
  // A business contact without a usable phone (optional or hidden on the
  // account step) gives it here. A profile that loads later can supply it
  // too. Keep the input open once the customer starts editing.
  const [editingPhone, setEditingPhone] = useState(false);
  const askPhone = editingPhone || Boolean(errors.phone) || plan.contact.phone.replace(/\D/g, "").length < 6;

  useEffect(() => {
    if (!user) return;
    dispatch({
      type: "patch",
      patch: (current) => ({
        contact: {
          ...(current.contact.firstName.trim() || current.contact.lastName.trim()
            ? { firstName: current.contact.firstName, lastName: current.contact.lastName }
            : { firstName: splitName(user.fullName).first, lastName: splitName(user.fullName).last }),
          email: current.contact.email || user.email,
          phone: current.contact.phone,
        },
      }),
    });
  }, [user, dispatch]);

  const error = (key: string) => (errors[key] ? t(errors[key]!) : undefined);
  const set = (patch: Partial<typeof plan.contact>) =>
    dispatch({ type: "patch", patch: (current) => ({ contact: { ...current.contact, ...patch } }) });

  return (
    <section className="flex flex-col gap-4 rounded-lg border-2 border-border-subtle bg-surface-card p-4 md:p-5">
      <header>
        <h2 className="font-display text-body-lg font-bold text-text-heading">{t("plan.request.title")}</h2>
        <p className="text-body-sm text-text-default">{t("plan.request.sub")}</p>
      </header>
      {isBusiness(plan) ? (
        // The contact person was given on the account step: shown, not asked again.
        <p className="text-body-sm text-text-default">
          <b className="text-text-heading">{t("plan.business.contactTitle")}:</b>{" "}
          <bdi>{[`${plan.contact.firstName} ${plan.contact.lastName}`.trim(), plan.contact.email, askPhone ? "" : plan.contact.phone].filter(Boolean).join(" · ")}</bdi>
        </p>
      ) : null}
      {isBusiness(plan) && askPhone ? (
        <Field id="request-phone" label={fieldLabel("payment.phone", t("plan.contact.phone"))} required error={error("phone")}>
          <input id="request-phone" type="tel" autoComplete="tel" dir="ltr" className={inputClass} value={plan.contact.phone} onChange={(event) => {
            setEditingPhone(true);
            set({ phone: event.target.value });
          }} placeholder="+49 176 1234567" {...describedBy("request-phone", error("phone"))} />
        </Field>
      ) : null}
      {isBusiness(plan) ? null : (
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="request-first-name" label={fieldLabel("payment.firstName", t("plan.contact.firstName"))} required error={error("firstName")}>
          <input id="request-first-name" autoComplete="given-name" className={inputClass} value={plan.contact.firstName} onChange={(event) => set({ firstName: event.target.value })} {...describedBy("request-first-name", error("firstName"))} />
        </Field>
        <Field id="request-last-name" label={fieldLabel("payment.lastName", t("plan.contact.lastName"))} required error={error("lastName")}>
          <input id="request-last-name" autoComplete="family-name" className={inputClass} value={plan.contact.lastName} onChange={(event) => set({ lastName: event.target.value })} {...describedBy("request-last-name", error("lastName"))} />
        </Field>
        <Field id="request-phone" label={fieldLabel("payment.phone", t("plan.contact.phone"))} required error={error("phone")}>
          <input id="request-phone" type="tel" autoComplete="tel" dir="ltr" className={inputClass} value={plan.contact.phone} onChange={(event) => set({ phone: event.target.value })} placeholder="+49 176 1234567" {...describedBy("request-phone", error("phone"))} />
        </Field>
        <div>
          <Field id="request-email" label={fieldLabel("payment.email", t("plan.contact.email"))} required error={error("email")}>
            <input id="request-email" type="email" autoComplete="email" dir="ltr" className={inputClass} value={plan.contact.email} onChange={(event) => set({ email: event.target.value })} {...describedBy("request-email", error("email"))} />
          </Field>
        </div>
      </div>
      )}
      <Checkbox id="request-consent" checked={plan.requestConsent} onChange={(requestConsent) => dispatch({ type: "patch", patch: { requestConsent } })} error={error("consent")}>
        {t("plan.request.consent")}{" "}
        <Link href={`/${locale}/datenschutz`} target="_blank" rel="noopener" onClick={(event) => event.stopPropagation()} className="font-semibold text-brand-red underline">
          {t("plan.request.privacy")}
        </Link>
      </Checkbox>
      <p className="flex items-center gap-2 text-body-sm text-text-default">
        <Icon name="clock" size={16} />
        {t("plan.request.response", { values: { deadline } })}
      </p>
    </section>
  );
}

/** The API refused an address (a town without street and house number). */
function addressRefused(details: unknown): boolean {
  const issues = (details as { issues?: { path?: string }[] } | undefined)?.issues;
  return Array.isArray(issues) && issues.some((issue) => /Address$/.test(issue.path ?? ""));
}
