"use client";

import { type ReactNode } from "react";

import { useI18n } from "@/lib/i18n/provider";
import {
  CLEAN_WINDOWS,
  DISPOSAL_TYPES,
  QUOTED_WINDOWS,
  RENOVATION_WORK,
  disposalCount,
  jobsFor,
  multiLocation,
  updateJob,
  windowCount,
  type CleaningDetails,
  type DisposalDetails,
  type JobRef,
  type LocatedService,
  type RenovationDetails,
} from "@/lib/booking/plan";
import { usePlanner } from "../context";
import { WindowArt } from "../WindowArt";
import { ServiceLocationChoice } from "./Address";
import {
  CheckCard,
  Counter,
  ErrorText,
  Field,
  Icon,
  Note,
  Section,
  UnitInput,
  describedBy,
  inputClass,
} from "../ui";

/**
 * Renovation, cleaning and junk removal: one place each.
 *
 * The place is chosen right here, above the form: any address the customer
 * already gave, or a new one. Changing it carries the answers along.
 */
function JobShell<S extends LocatedService>({
  service,
  intro,
  children,
}: {
  service: S;
  /** Shown above the address choice (what the service is). */
  intro?: ReactNode;
  children: (job: JobRef<S>) => ReactNode;
}) {
  const { t } = useI18n();
  const { plan } = usePlanner();
  const jobs = jobsFor(plan, service);
  const many = multiLocation(service);

  if (jobs.length === 0) return null;

  return (
    <div className="flex flex-col gap-4">
      {intro}
      <div className="flex flex-col gap-2.5 rounded-lg border-2 border-border-subtle bg-surface-card p-4">
        <span className="flex items-center gap-2 text-body-sm font-semibold text-text-heading">
          <Icon name="pin" size={15} />
          {many ? t(`plan.${service}.whereTitle` as never) : t("plan.jobs.location")}
        </span>
        <p className="text-caption text-text-default">{many ? t(`plan.${service}.whereHint` as never) : t("plan.jobs.locationHint")}</p>
        <ServiceLocationChoice service={service} />
      </div>

      {many
        ? jobs.map((job) => (
            // One block per address: its own answers (and later its own date and order).
            <section key={job.id} className="flex flex-col gap-3">
              <JobPlace service={service} job={job} />
              {children(job)}
            </section>
          ))
        : jobs.map((job) => <div key={job.id}>{children(job)}</div>)}
    </div>
  );
}

/** Which address a block is about, and what the service there means. */
function JobPlace({ service, job }: { service: LocatedService; job: JobRef }) {
  const { t } = useI18n();
  const role = job.addressKey === "from" ? "old" : job.addressKey === "to" ? "new" : null;
  return (
    <header className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border-2 border-brand-red bg-red-50 px-4 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-card text-brand-red">
        <Icon name={role === "new" ? "home" : role === "old" ? "truck" : "pin"} size={17} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-2 text-body-sm font-bold text-text-heading">
          {role ? t(role === "old" ? "plan.cleaning.oldHome" : "plan.cleaning.newHome") : null}
          <span dir="auto" className="truncate font-semibold text-text-default">{job.address?.text}</span>
        </span>
        <span className="text-caption text-text-default">
          {t(`plan.${service}.${role === "old" ? "oldHomeHint" : role === "new" ? "newHomeHint" : "otherHint"}` as never)}
        </span>
      </span>
    </header>
  );
}

function useJobError(job: JobRef) {
  const { t } = useI18n();
  const { errors } = usePlanner();
  return (field: string) => {
    const message = errors[`${job.id}.${field}`];
    return message ? t(message) : undefined;
  };
}

// ── Renovation ──────────────────────────────────────────────────────────

const WORK_ICON = { painting: "paint", flooring: "layers", repairs: "tool" } as const;

export function RenovationStep() {
  return <JobShell service="renovation">{(job) => <RenovationForm job={job} />}</JobShell>;
}

function RenovationForm({ job }: { job: JobRef<"renovation"> }) {
  const { t } = useI18n();
  const { dispatch } = usePlanner();
  const error = useJobError(job);
  const details = job.details;

  const patch = (change: Partial<RenovationDetails>) =>
    dispatch({ type: "patch", patch: (current) => updateJob<"renovation">(current, job.id, { details: change }) });

  return (
    <Section title={t("plan.renovation.title")} sub={t("plan.renovation.sub")}>
      {RENOVATION_WORK.map((work) => (
        <CheckCard
          key={work}
          id={`${job.id}-${work}`}
          icon={WORK_ICON[work]}
          title={t(`plan.renovation.${work}`)}
          checked={details.work.includes(work)}
          onChange={(checked) =>
            patch({ work: checked ? [...details.work, work] : details.work.filter((entry) => entry !== work) })
          }
        >
          <Field
            id={`${job.id}-${work}-area`}
            label={t(`plan.renovation.${work}Area`)}
            required
            hint={t(`plan.renovation.${work}Hint`)}
            error={error(`area.${work}`)}
          >
            <UnitInput
              id={`${job.id}-${work}-area`}
              value={details.areas[work] ?? ""}
              onChange={(value) => patch({ areas: { ...details.areas, [work]: value } })}
              unit="m²"
              max={10000}
              error={error(`area.${work}`)}
            />
          </Field>
        </CheckCard>
      ))}
      <ErrorText>{error("work")}</ErrorText>
      <Note icon="calendar">{t("plan.renovation.next")}</Note>
    </Section>
  );
}

// ── Cleaning ────────────────────────────────────────────────────────────

export function CleaningStep() {
  return (
    <JobShell service="cleaning" intro={<CleaningExplained />}>
      {(job) => <CleaningForm job={job} />}
    </JobShell>
  );
}

/** What a move clean is, before anything is asked. */
function CleaningExplained() {
  const { t } = useI18n();
  const included = ["rooms", "kitchen", "bath", "details", "windows"] as const;
  return (
    <section className="flex flex-col gap-3 rounded-lg border-2 border-brand-yellow bg-yellow-tint p-4">
      <span className="flex items-center gap-2 text-body font-bold text-text-heading">
        <span className="text-brand-red">
          <Icon name="clean" size={18} />
        </span>
        {t("plan.cleaning.explainTitle")}
      </span>
      <p className="text-body-sm text-text-heading">{t("plan.cleaning.explainText")}</p>
      <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {included.map((key) => (
          <li key={key} className="flex items-start gap-2 text-caption text-text-heading">
            <span className="mt-0.5 text-brand-red">
              <Icon name="check" size={13} />
            </span>
            {t(`plan.cleaning.inc.${key}`)}
          </li>
        ))}
      </ul>
      <p className="text-caption text-text-default">{t("plan.cleaning.notIncluded")}</p>
      <p className="flex items-start gap-1.5 border-t border-brand-yellow/60 pt-2 text-caption text-text-heading">
        <span className="mt-0.5 text-brand-red">
          <Icon name="info" size={13} />
        </span>
        {t("plan.cleaning.besenrein")}
      </p>
    </section>
  );
}

function CleaningForm({ job }: { job: JobRef<"cleaning"> }) {
  const { t } = useI18n();
  const { dispatch } = usePlanner();
  const error = useJobError(job);
  const details = job.details;

  const patch = (change: Partial<CleaningDetails>) =>
    dispatch({ type: "patch", patch: (current) => updateJob<"cleaning">(current, job.id, { details: change }) });

  return (
    <div className="flex flex-col gap-4">
      <Section title={t("plan.cleaning.title")} sub={t("plan.cleaning.sub")}>
        <div className="grid gap-3 md:grid-cols-2">
          <CheckCard
            id={`${job.id}-move`}
            icon="home"
            title={t("plan.cleaning.moveClean")}
            description={t("plan.cleaning.moveCleanHint")}
            checked={details.moveClean}
            onChange={(moveClean) => patch({ moveClean })}
          />
          <CheckCard
            id={`${job.id}-windows`}
            icon="grid"
            title={t("plan.cleaning.windows")}
            // The moving clean includes them: counting them helps the team, it costs nothing.
            description={details.moveClean ? t("plan.cleaning.windowsIncluded") : t("plan.cleaning.windowsHint")}
            checked={details.windows}
            onChange={(windows) => patch({ windows })}
          />
        </div>
        <ErrorText>{error("type")}</ErrorText>
      </Section>

      {details.moveClean ? (
        <Section title={t("plan.cleaning.spaceTitle")}>
          <Field id={`${job.id}-area`} label={t("plan.cleaning.area")} required hint={t("plan.cleaning.areaHint")} error={error("area")}>
            <UnitInput id={`${job.id}-area`} value={details.areaSqm} onChange={(areaSqm) => patch({ areaSqm })} unit="m²" max={2000} error={error("area")} />
          </Field>
          <Note>{details.windows ? t("plan.cleaning.includedWithWindows") : t("plan.cleaning.included")}</Note>
        </Section>
      ) : null}

      {details.windows ? (
        <Section
          title={t("plan.cleaning.windowsTitle")}
          sub={t("plan.cleaning.windowsSub")}
          actions={<span className="text-body-sm font-bold text-text-heading">{t("plan.cleaning.windowCount", { count: windowCount(details) })}</span>}
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {CLEAN_WINDOWS.map((kind) => {
              const count = details.windowCounts[kind] || 0;
              const name = t(`plan.cleaning.window.${kind}`);
              // With the moving clean every window is included, so nothing is "on request".
              const onRequest = QUOTED_WINDOWS.includes(kind) && !(details.moveClean && Number(String(details.areaSqm).replace(",", ".")) > 0);
              return (
                <div
                  key={kind}
                  className={`flex flex-col gap-3 rounded-lg border p-3 transition-colors ${count > 0 ? "border-brand-red bg-red-50" : "border-border-default bg-surface-card"}`}
                >
                  <span className="relative block">
                    <WindowArt kind={kind} className="aspect-[3/2] w-full rounded-md object-cover" />
                    {onRequest ? (
                      <span className="absolute start-2 top-2 rounded-full bg-surface-card/95 px-2 py-0.5 text-[11px] font-semibold text-text-heading shadow-sm">
                        {t("plan.cleaning.windowOnRequest")}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-1 flex-col gap-1">
                    <span className={`text-body-sm font-bold ${count > 0 ? "text-brand-red" : "text-text-heading"}`}>{name}</span>
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-md border border-border-default bg-surface-default px-2 py-0.5 text-caption text-text-heading">
                      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" className="shrink-0 text-brand-red">
                        <path d="M1.5 5.5h13v5h-13z M4 5.5v2.2 M6.5 5.5v1.4 M9 5.5v2.2 M11.5 5.5v1.4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                      </svg>
                      <span>
                        <span className="font-semibold">{t("plan.cleaning.windowSizeLabel")}:</span>{" "}
                        <bdi>{t(`plan.cleaning.windowSize.${kind}`)}</bdi>
                      </span>
                    </span>
                    <span className="text-caption text-text-default">{t(`plan.cleaning.windowHint.${kind}`)}</span>
                  </span>
                  <Counter
                    value={count}
                    max={150}
                    label={name}
                    decreaseLabel={t("plan.decrease", { values: { name } })}
                    increaseLabel={t("plan.increase", { values: { name } })}
                    onChange={(value) => patch({ windowCounts: { ...details.windowCounts, [kind]: value } })}
                  />
                </div>
              );
            })}
          </div>
          <ErrorText>{error("windows")}</ErrorText>
          {details.moveClean && Number(String(details.areaSqm).replace(",", ".")) > 0 ? null : <Note tone="warm">{t("plan.cleaning.windowsQuote")}</Note>}
        </Section>
      ) : null}
    </div>
  );
}

// ── Junk removal ────────────────────────────────────────────────────────

const DISPOSAL_ICON = {
  largeFurniture: "sofa",
  smallFurniture: "chair",
  largeElectronics: "washer",
  smallElectronics: "tv",
} as const;

export function DisposalStep() {
  return <JobShell service="disposal">{(job) => <DisposalForm job={job} />}</JobShell>;
}

function DisposalForm({ job }: { job: JobRef<"disposal"> }) {
  const { t } = useI18n();
  const { dispatch, fieldRequired } = usePlanner();
  const error = useJobError(job);
  const details = job.details;
  const notesRequired = fieldRequired("disposal.notes");

  const patch = (change: Partial<DisposalDetails>) =>
    dispatch({ type: "patch", patch: (current) => updateJob<"disposal">(current, job.id, { details: change }) });

  return (
    <Section title={t("plan.disposal.title")} sub={t("plan.disposal.sub")}>
      {DISPOSAL_TYPES.map((kind) => {
        const count = details.counts[kind];
        return (
          <div
            key={kind}
            className={`flex items-center gap-3 rounded-lg border p-3 ${count > 0 ? "border-brand-red bg-red-50" : "border-border-default"}`}
          >
            <span className="text-brand-red">
              <Icon name={DISPOSAL_ICON[kind]} size={19} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-body-sm font-bold text-text-heading">{t(`plan.disposal.${kind}`)}</span>
              <span className="text-caption text-text-default">{t(`plan.disposal.${kind}Hint`)}</span>
            </span>
            <Counter
              value={count}
              max={200}
              label={t(`plan.disposal.${kind}`)}
              decreaseLabel={t("plan.decrease", { values: { name: t(`plan.disposal.${kind}`) } })}
              increaseLabel={t("plan.increase", { values: { name: t(`plan.disposal.${kind}`) } })}
              onChange={(value) => patch({ counts: { ...details.counts, [kind]: value } })}
            />
          </div>
        );
      })}
      <ErrorText>{error("counts")}</ErrorText>

      <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
        <b className="text-text-heading">{t("plan.disposal.total", { count: disposalCount(details) })}</b>
        <span className="text-caption text-text-default">{t("plan.disposal.quoteNote")}</span>
      </div>

      <Field
        id={`${job.id}-notes`}
        label={t("plan.disposal.notes")}
        required={notesRequired}
        {...(notesRequired ? {} : { optionalLabel: t("plan.optional") })}
        error={error("notes")}
      >
        <textarea
          id={`${job.id}-notes`}
          rows={2}
          maxLength={600}
          className={inputClass}
          placeholder={t("plan.disposal.notesPlaceholder")}
          value={details.notes}
          onChange={(event) => patch({ notes: event.target.value })}
          {...describedBy(`${job.id}-notes`, error("notes"))}
        />
      </Field>
    </Section>
  );
}
