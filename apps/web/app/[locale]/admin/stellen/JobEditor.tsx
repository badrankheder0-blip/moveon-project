"use client";

import {
  benefitLabel,
  CONTRACT_KINDS,
  contractKindLabel,
  EMPLOYMENT_TYPES,
  employmentTypeLabel,
  JOB_BENEFITS,
  JOB_LANGUAGE_CODES,
  JOB_LICENCES,
  jobExperienceText,
  jobFacts,
  jobLanguageName,
  LANGUAGE_LEVELS,
  languageLevelLabel,
  licenceLabel,
  SALARY_UNITS,
  salaryUnitLabel,
  type ContractKind,
  type EmploymentType,
  type JobLanguageCode,
  type LanguageLevel,
  type SalaryUnit,
} from "@mon/core";
import { useState, type CSSProperties, type ReactNode } from "react";

import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

import { ICONS, Icon, Section, button, card, fieldLabel, input, selectStyle } from "../angebote/quote-shared";
import type { Tx } from "./job-text";
import { bodyOf, draftOf, draftProblem, EMPTY_DRAFT, sameDraft, STATE_PILL, type Draft, type Job, type StartMode } from "./job-types";
import { RichTextEditor } from "./RichTextEditor";

const grid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))", gap: 12 };
const hint: CSSProperties = { fontSize: 11.5, color: "#686c65", lineHeight: 1.5 };
const chip = (on: boolean): CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  minHeight: 32,
  padding: "0 12px",
  borderRadius: 999,
  border: `1px solid ${on ? "#d71635" : "#cfd3cb"}`,
  background: on ? "#fff1f3" : "#ffffff",
  color: on ? "#a0102a" : "#4a514d",
  fontSize: 12,
  fontWeight: 600,
});
const tag: CSSProperties = { display: "inline-flex", padding: "3px 9px", borderRadius: 999, background: "#f4f5f2", color: "#4a514d", fontSize: 11.5, fontWeight: 600 };

const TICK = "M20 6L9 17l-5-5";
const STAR = "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2 1.2-6.8-5-4.9 6.9-1z";
const SEND = "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z";
const safe = (n: number | null) => (n === null || Number.isNaN(n) ? null : n);

function Field({ label, children, full, note }: { label: string; children: ReactNode; full?: boolean; note?: string }) {
  return (
    <label style={{ ...fieldLabel, minWidth: 0, ...(full ? { gridColumn: "1 / -1" } : {}) }}>
      <span style={{ fontWeight: 600, color: "#4a514d" }}>{label}</span>
      {children}
      {note ? <small style={hint}>{note}</small> : null}
    </label>
  );
}

export function JobEditor({
  job,
  tx,
  categories,
  onBack,
  onSaved,
  onDuplicate,
  onDelete,
  onShowApplications,
}: {
  job: Job | null;
  tx: Tx;
  categories: string[];
  onBack: (dirty: boolean) => void;
  onSaved: (job: Job, created: boolean) => void;
  onDuplicate: (job: Job) => void;
  onDelete: (job: Job) => void;
  onShowApplications: (job: Job) => void;
}) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const [base, setBase] = useState<Draft>(() => (job ? draftOf(job) : { ...EMPTY_DRAFT }));
  const [draft, setDraft] = useState<Draft>(base);
  const [round, setRound] = useState(0);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const dirty = !sameDraft(base, draft);
  const problem = draftProblem(draft);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setFailed(false);
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const toggle = <V extends string>(list: V[], value: V) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const linkPrompt = () => window.prompt(tx("linkAsk"), "https://");

  const save = async () => {
    setTried(true);
    if (problem || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const body = bodyOf(draft);
      const { job: saved } = job
        ? await sdk.http.patch<{ job: Job }>(`/api/jobs/admin/${job.id}`, body)
        : await sdk.http.post<{ job: Job }>("/api/jobs/admin", body);
      const next = draftOf(saved);
      setBase(next);
      setDraft(next);
      setTried(false);
      setRound((n) => n + 1);
      onSaved(saved, !job);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const discard = () => {
    setDraft(base);
    setTried(false);
    setFailed(false);
    setRound((n) => n + 1);
  };

  const body = bodyOf(draft);
  const preview = jobFacts(
    {
      ...body,
      salaryMin: safe(body.salaryMin),
      salaryMax: safe(body.salaryMax),
      contractMonths: safe(body.contractMonths),
      openings: safe(body.openings),
    },
    locale,
  );
  const experience = jobExperienceText(safe(body.experienceYears), locale);
  const needs = [
    ...(experience ? [experience] : []),
    ...draft.licences.map((l) => licenceLabel(l, locale)),
    ...draft.languages.map((l) => `${jobLanguageName(l.code, locale)} · ${languageLevelLabel(l.level, locale)}`),
  ];
  const freeLanguages = JOB_LANGUAGE_CODES.filter((code) => !draft.languages.some((l) => l.code === code));
  const sections = [
    { id: "j-basics", label: tx("sBasics") },
    { id: "j-terms", label: tx("sTerms") },
    { id: "j-needs", label: tx("sNeeds") },
    { id: "j-benefits", label: tx("sBenefits") },
    { id: "j-apply", label: tx("sApply") },
    { id: "j-texts", label: tx("sTexts") },
  ];

  return (
    <section data-screen-label="Job editor" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <button type="button" onClick={() => onBack(dirty)} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: 0, border: 0, background: "transparent", color: "#686c65", fontSize: 12.5, fontWeight: 600 }}>
          <span className="j-flip" style={{ display: "grid" }}>
            <Icon d={ICONS.back} size={14} width={2.2} />
          </span>
          {tx("back")}
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h1 dir="auto" style={{ fontSize: 28, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2, margin: 0 }}>
            {draft.title.trim() || (job ? tx("editTitle") : tx("newTitle"))}
          </h1>
          {job ? <span className={`a-pill ${STATE_PILL[job.state]}`}>{tx(`st_${job.state}`)}</span> : null}
        </div>
        <p style={{ color: "#686c65", fontSize: 12.5 }}>{tx("optional")}</p>
        <nav aria-label={tx("sBasics")} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`} style={{ padding: "5px 10px", border: "1px solid #e3e5de", borderRadius: 999, background: "#ffffff", color: "#4a514d", fontSize: 11.5, fontWeight: 600, textDecoration: "none" }}>
              {s.label}
            </a>
          ))}
        </nav>
      </div>

      <div className="j-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) min(340px,100%)", gap: 20, alignItems: "start" }}>
        <style>{`@media (max-width:1100px){.j-grid{grid-template-columns:minmax(0,1fr)!important}.j-aside{position:static!important}}[dir=rtl] .j-flip{transform:scaleX(-1)}`}</style>
        <div key={round} style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <Section id="j-basics" icon={ICONS.doc} title={tx("sBasics")}>
            <div style={grid}>
              <Field label={`${tx("fTitle")} *`} full>
                <input style={{ ...input, ...(tried && problem === "title" ? { border: "1px solid #d71635" } : {}) }} dir="auto" value={draft.title} placeholder={tx("fTitlePh")} maxLength={160} onChange={(e) => set("title", e.target.value)} />
              </Field>
              <Field label={tx("fSummary")} full note={tx("fSummaryHint")}>
                <input style={input} dir="auto" value={draft.summary} maxLength={400} onChange={(e) => set("summary", e.target.value)} />
              </Field>
              <Field label={tx("fCategory")}>
                <input style={input} dir="auto" list="job-categories" value={draft.category} placeholder={tx("fCategoryPh")} maxLength={60} onChange={(e) => set("category", e.target.value)} />
                <datalist id="job-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label={tx("fPlace")}>
                <input style={input} dir="auto" value={draft.location} maxLength={120} onChange={(e) => set("location", e.target.value)} />
              </Field>
              <Field label={tx("fType")}>
                <select style={selectStyle} value={draft.employmentType} onChange={(e) => set("employmentType", e.target.value as EmploymentType)}>
                  {EMPLOYMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {employmentTypeLabel(type, locale)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Section>

          <Section id="j-terms" icon={ICONS.price} title={tx("sTerms")}>
            <div style={grid}>
              <Field label={tx("fContract")}>
                <select style={selectStyle} value={draft.contractKind} onChange={(e) => set("contractKind", e.target.value as ContractKind | "none")}>
                  <option value="none">{tx("fNotShown")}</option>
                  {CONTRACT_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {contractKindLabel(kind, locale)}
                    </option>
                  ))}
                </select>
              </Field>
              {draft.contractKind === "fixed_term" ? (
                <Field label={tx("fMonths")}>
                  <input style={{ ...input, ...(tried && problem === "months" ? { border: "1px solid #d71635" } : {}) }} inputMode="numeric" value={draft.contractMonths} onChange={(e) => set("contractMonths", e.target.value)} />
                </Field>
              ) : null}
              <Field label={tx("fHours")}>
                <input style={input} dir="auto" value={draft.weeklyHours} placeholder={tx("fHoursPh")} maxLength={20} onChange={(e) => set("weeklyHours", e.target.value)} />
              </Field>
              <Field label={tx("fOpenings")}>
                <input style={{ ...input, ...(tried && problem === "openings" ? { border: "1px solid #d71635" } : {}) }} inputMode="numeric" value={draft.openings} onChange={(e) => set("openings", e.target.value)} />
              </Field>
              <Field label={tx("fTimes")} full>
                <input style={input} dir="auto" value={draft.workingTimes} placeholder={tx("fTimesPh")} maxLength={160} onChange={(e) => set("workingTimes", e.target.value)} />
              </Field>
              <Field label={tx("fStart")}>
                <select style={selectStyle} value={draft.startMode} onChange={(e) => set("startMode", e.target.value as StartMode)}>
                  <option value="none">{tx("fNotShown")}</option>
                  <option value="now">{tx("fStartNow")}</option>
                  <option value="date">{tx("fStartDate")}</option>
                </select>
              </Field>
              {draft.startMode === "date" ? (
                <Field label={tx("fStartDate")}>
                  <input type="date" style={{ ...input, ...(tried && problem === "startDate" ? { border: "1px solid #d71635" } : {}) }} value={draft.startDate} onChange={(e) => set("startDate", e.target.value)} />
                </Field>
              ) : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 4, borderTop: "1px solid #eef0ea" }}>
              <b style={{ fontSize: 12.5, fontWeight: 650, color: "#4a514d", paddingTop: 10 }}>{tx("fSalary")}</b>
              <div style={grid}>
                <Field label={tx("fFrom")}>
                  <input style={{ ...input, ...(tried && (problem === "salary" || problem === "salaryRange") ? { border: "1px solid #d71635" } : {}) }} inputMode="decimal" value={draft.salaryMin} onChange={(e) => set("salaryMin", e.target.value)} />
                </Field>
                <Field label={tx("fTo")}>
                  <input style={{ ...input, ...(tried && (problem === "salary" || problem === "salaryRange") ? { border: "1px solid #d71635" } : {}) }} inputMode="decimal" value={draft.salaryMax} onChange={(e) => set("salaryMax", e.target.value)} />
                </Field>
                <Field label={tx("fUnit")}>
                  <select style={selectStyle} value={draft.salaryUnit} onChange={(e) => set("salaryUnit", e.target.value as SalaryUnit)}>
                    {SALARY_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {salaryUnitLabel(unit, locale)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <small style={hint}>{tx("fSalaryHint")}</small>
            </div>
          </Section>

          <Section id="j-needs" icon={ICONS.services} title={tx("sNeeds")}>
            <div style={grid}>
              <Field label={tx("fExperience")}>
                <select style={selectStyle} value={draft.experienceYears} onChange={(e) => set("experienceYears", e.target.value)}>
                  <option value="">{tx("fNotShown")}</option>
                  <option value="0">{tx("fExpNone")}</option>
                  {[1, 2, 3, 5].map((n) => (
                    <option key={n} value={String(n)}>
                      {tx("fExpYears", { n })}
                    </option>
                  ))}
                  {draft.experienceYears && !["0", "1", "2", "3", "5"].includes(draft.experienceYears) ? <option value={draft.experienceYears}>{tx("fExpYears", { n: draft.experienceYears })}</option> : null}
                </select>
              </Field>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ ...fieldLabel, fontWeight: 600, color: "#4a514d" }}>{tx("fLicences")}</span>
              <div role="group" aria-label={tx("fLicences")} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {JOB_LICENCES.map((licence) => {
                  const on = draft.licences.includes(licence);
                  return (
                    <button key={licence} type="button" aria-pressed={on} style={chip(on)} onClick={() => set("licences", toggle(draft.licences, licence))}>
                      {on ? <Icon d={TICK} size={12} width={2.6} /> : null}
                      {licenceLabel(licence, locale)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ ...fieldLabel, fontWeight: 600, color: "#4a514d" }}>{tx("fLanguages")}</span>
              {draft.languages.map((language, index) => (
                <div key={language.code} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <select
                    aria-label={tx("fLanguages")}
                    style={{ ...selectStyle, flex: "1 1 160px" }}
                    value={language.code}
                    onChange={(e) => set("languages", draft.languages.map((l, i) => (i === index ? { ...l, code: e.target.value as JobLanguageCode } : l)))}
                  >
                    {[language.code, ...freeLanguages].map((code) => (
                      <option key={code} value={code}>
                        {jobLanguageName(code, locale)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={tx("fLanguages")}
                    style={{ ...selectStyle, flex: "1 1 160px" }}
                    value={language.level}
                    onChange={(e) => set("languages", draft.languages.map((l, i) => (i === index ? { ...l, level: e.target.value as LanguageLevel } : l)))}
                  >
                    {LANGUAGE_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {languageLevelLabel(level, locale)}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="a-link-btn" style={{ color: "#7a1020" }} onClick={() => set("languages", draft.languages.filter((_, i) => i !== index))}>
                    {tx("fRemove")}
                  </button>
                </div>
              ))}
              {freeLanguages.length ? (
                <button
                  type="button"
                  style={{ ...button, alignSelf: "flex-start", minHeight: 34 }}
                  onClick={() => set("languages", [...draft.languages, { code: freeLanguages[0]!, level: "good" }])}
                >
                  <Icon d={ICONS.plus} size={13} width={2.4} />
                  {tx("fAddLanguage")}
                </button>
              ) : null}
            </div>
          </Section>

          <Section id="j-benefits" icon={STAR} title={tx("sBenefits")}>
            <div role="group" aria-label={tx("sBenefits")} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {JOB_BENEFITS.map((benefit) => {
                const on = draft.benefits.includes(benefit);
                return (
                  <button key={benefit} type="button" aria-pressed={on} style={chip(on)} onClick={() => set("benefits", toggle(draft.benefits, benefit))}>
                    {on ? <Icon d={TICK} size={12} width={2.6} /> : null}
                    {benefitLabel(benefit, locale)}
                  </button>
                );
              })}
            </div>
            <small style={hint}>{tx("fBenefitsHint")}</small>
          </Section>

          <Section id="j-apply" icon={SEND} title={tx("sApply")}>
            <div style={grid}>
              <Field label={tx("fApplyBy")} note={tx("fApplyByHint")}>
                <input type="date" style={input} value={draft.applyBy} onChange={(e) => set("applyBy", e.target.value)} />
              </Field>
              <div style={{ ...fieldLabel, justifyContent: "flex-start" }}>
                <span style={{ fontWeight: 600, color: "#4a514d" }}>{tx("fCv")}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 38 }}>
                  <button type="button" role="switch" aria-checked={draft.cvRequired} aria-label={tx("fCv")} className="a-switch is-green" onClick={() => set("cvRequired", !draft.cvRequired)} />
                </div>
                <small style={hint}>{tx("fCvHint")}</small>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid #eef0ea", paddingTop: 12 }}>
              <b style={{ fontSize: 12.5, fontWeight: 650, color: "#4a514d" }}>{tx("fContact")}</b>
              <div style={grid}>
                <Field label={tx("fContactName")}>
                  <input style={input} dir="auto" value={draft.contactName} maxLength={120} onChange={(e) => set("contactName", e.target.value)} />
                </Field>
                <Field label={tx("fContactPhone")}>
                  <input style={input} dir="ltr" type="tel" value={draft.contactPhone} maxLength={40} onChange={(e) => set("contactPhone", e.target.value)} />
                </Field>
                <Field label={tx("fContactEmail")}>
                  <input style={{ ...input, ...(tried && problem === "email" ? { border: "1px solid #d71635" } : {}) }} dir="ltr" type="email" value={draft.contactEmail} maxLength={200} onChange={(e) => set("contactEmail", e.target.value)} />
                </Field>
              </div>
            </div>
          </Section>

          <Section id="j-texts" icon={ICONS.doc} title={tx("sTexts")}>
            <small style={hint}>{tx("fDetailsHint")}</small>
            <RichTextEditor label={tx("sDescription")} value={draft.description} onChange={(html) => set("description", html)} linkPrompt={linkPrompt} />
            <RichTextEditor label={tx("sTasks")} value={draft.tasks} onChange={(html) => set("tasks", html)} linkPrompt={linkPrompt} />
            <RichTextEditor label={tx("sRequirements")} value={draft.requirements} onChange={(html) => set("requirements", html)} linkPrompt={linkPrompt} />
            <RichTextEditor label={tx("sOffer")} value={draft.offer} onChange={(html) => set("offer", html)} linkPrompt={linkPrompt} />
          </Section>
        </div>

        <aside className="j-aside" style={{ position: "sticky", top: 84, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...card, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, fontWeight: 600 }}>
              <button type="button" role="switch" aria-checked={draft.isActive} aria-label={tx("fActive")} className="a-switch is-green" onClick={() => set("isActive", !draft.isActive)} />
              {tx("fActive")}
            </div>
            <small style={{ ...hint, color: dirty ? "#7a5d00" : "#686c65", fontWeight: 600 }}>{dirty ? tx("unsaved") : tx("allSaved")}</small>
            {tried && problem ? (
              <div className="a-note is-error" role="alert" style={{ fontSize: 12 }}>
                {tx(`p_${problem}`)}
              </div>
            ) : null}
            {failed ? (
              <div className="a-note is-error" role="alert" style={{ fontSize: 12 }}>
                {tx("saveFailed")}
              </div>
            ) : null}
            <button type="button" className="a-btn" disabled={busy || (!dirty && Boolean(job))} onClick={() => void save()} style={{ justifyContent: "center" }}>
              {busy ? tx("saving") : job ? tx("save") : tx("create")}
            </button>
            {dirty && job ? (
              <button type="button" style={{ ...button, justifyContent: "center" }} onClick={discard}>
                {tx("discard")}
              </button>
            ) : null}
          </div>

          <div style={{ ...card, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
            <b style={{ fontSize: 13, fontWeight: 650 }}>{tx("preview")}</b>
            <dl style={{ display: "flex", flexDirection: "column", gap: 8, margin: 0 }}>
              {preview.map((fact) => (
                <div key={fact.key} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12.5 }}>
                  <dt style={{ color: "#686c65" }}>{fact.label}</dt>
                  <dd dir="auto" style={{ margin: 0, fontWeight: 650, textAlign: "end" }}>
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
            {needs.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid #eef0ea" }}>
                <small style={{ ...hint, fontWeight: 600 }}>{tx("previewNeeds")}</small>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                  {needs.map((n) => (
                    <span key={n} style={tag}>
                      {n}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            {draft.benefits.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid #eef0ea" }}>
                <small style={{ ...hint, fontWeight: 600 }}>{tx("sBenefits")}</small>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                  {draft.benefits.map((b) => (
                    <span key={b} style={{ ...tag, background: "#fff1f3", color: "#a0102a" }}>
                      {benefitLabel(b, locale)}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {job ? (
            <div style={{ ...card, padding: 14, display: "flex", flexDirection: "column", gap: 4 }}>
              {job.state === "online" ? (
                <a className="a-link-btn" href={`/${locale}/jobs/${job.slug}`} target="_blank" rel="noreferrer" style={{ padding: "6px 4px" }}>
                  {tx("openOnSite")}
                </a>
              ) : null}
              <button type="button" className="a-link-btn" style={{ padding: "6px 4px", textAlign: "start" }} onClick={() => onShowApplications(job)}>
                {tx("appsOfJob", { n: job.applications })}
              </button>
              <button type="button" className="a-link-btn" style={{ padding: "6px 4px", textAlign: "start" }} onClick={() => onDuplicate(job)}>
                {tx("duplicate")}
              </button>
              <button type="button" className="a-link-btn" style={{ padding: "6px 4px", textAlign: "start", color: "#7a1020" }} onClick={() => onDelete(job)}>
                {tx("del")}
              </button>
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
