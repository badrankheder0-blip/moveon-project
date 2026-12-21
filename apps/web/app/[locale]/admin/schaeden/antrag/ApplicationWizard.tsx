"use client";

import { insurance } from "@mon/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { STATUS_COLOURS, applicationKey, applicationsKey, draftOf, emptyDraft, issueKey, syncPriorRows, type AppStatus, type Application, type Draft, type FileRef, type ListKey } from "./antrag-types";
import { TEXT } from "./antrag-text";
import { FieldRenderer } from "./FieldRenderer";
import { ReviewStep } from "./ReviewStep";
import { WizardContext, type WizardApi } from "./wizard-context";

type Step = insurance.InsuranceSectionId | "review";

interface Meta {
  id: string | null;
  number: string | null;
  status: AppStatus;
  companyName: string;
}

const AUTOSAVE_MS = 30_000;

const footerButton: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, minHeight: 40, padding: "0 16px", border: "1px solid #cfd3cb", borderRadius: 8, background: "#ffffff", color: "#252b28", fontSize: 13, fontWeight: 600 };

export function ApplicationWizard({ applicationId, onClose, onCreated }: { applicationId: string | null; onClose: () => void; onCreated: (id: string) => void }) {
  const { sdk } = useApi();
  const client = useQueryClient();
  const tx = useText(TEXT);
  const toast = useToast();
  const { locale } = useI18n();
  const rtl = LOCALE_META[locale].dir === "rtl";

  const existing = useQuery({
    queryKey: applicationKey(applicationId ?? "new"),
    queryFn: () => sdk.http.get<{ application: Application }>(`/api/insurance-applications/${applicationId}`),
    enabled: !!applicationId,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const initial = useMemo(() => syncPriorRows(emptyDraft()), []);
  const [ready, setReady] = useState(!applicationId);
  const [draft, setDraft] = useState<Draft>(initial);
  const [files, setFiles] = useState<FileRef[]>([]);
  const [meta, setMeta] = useState<Meta>({ id: applicationId, number: null, status: "draft", companyName: "" });
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial));
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [step, setStep] = useState<Step>("00");
  const [asking, setAsking] = useState(false);
  const content = useRef<HTMLDivElement>(null);

  const draftRef = useRef(draft);
  const metaRef = useRef(meta);
  const baselineRef = useRef(baseline);
  const pending = useRef<Promise<string> | null>(null);
  useEffect(() => {
    draftRef.current = draft;
    metaRef.current = meta;
    baselineRef.current = baseline;
  });

  const apply = useCallback((application: Application) => {
    setMeta({ id: application.id, number: application.number, status: application.status, companyName: application.companyName });
    setFiles(application.files);
  }, []);

  useEffect(() => {
    const application = existing.data?.application;
    if (!application || ready) return;
    const loaded = draftOf(application);
    setDraft(application.status === "draft" ? syncPriorRows(loaded) : loaded);
    setBaseline(JSON.stringify(loaded));
    apply(application);
    setStep(application.status === "draft" ? "00" : "review");
    setReady(true);
  }, [existing.data, ready, apply]);

  const readOnly = meta.status !== "draft";
  const json = useMemo(() => JSON.stringify(draft), [draft]);
  const dirty = !readOnly && json !== baseline;

  const state = useMemo<insurance.ApplicationState>(() => ({ answers: draft.answers, lists: draft.lists, files: files.map((file) => ({ field: file.field, row: file.row })) }), [draft, files]);
  const assessment = useMemo(() => insurance.assess(state), [state]);
  const issues = useMemo(() => {
    const map = new Map<string, insurance.InsuranceIssue[]>();
    for (const issue of assessment.issues) {
      const key = issueKey(issue.list, issue.row, issue.field);
      const list = map.get(key);
      if (list) list.push(issue);
      else map.set(key, [issue]);
    }
    return map;
  }, [assessment]);
  const sections = useMemo(() => {
    const ctx = insurance.contextOf(state);
    return insurance.INSURANCE_SECTIONS.filter((section) => insurance.sectionVisible(section, ctx));
  }, [state]);
  const steps = useMemo<Step[]>(() => [...sections.map((section) => section.id), "review"], [sections]);

  useEffect(() => {
    if (steps.includes(step)) return;
    const order: Step[] = [...insurance.INSURANCE_SECTION_IDS, "review"];
    const at = order.indexOf(step);
    setStep(steps.find((candidate) => order.indexOf(candidate) > at) ?? "review");
  }, [steps, step]);

  const save = useCallback(async (): Promise<string> => {
    if (pending.current) await pending.current.catch(() => undefined);
    const snapshot = draftRef.current;
    const snapshotJson = JSON.stringify(snapshot);
    const known = metaRef.current.id;
    if (known && snapshotJson === baselineRef.current) return known;
    const run = (async () => {
      const body = { answers: snapshot.answers, lists: snapshot.lists };
      const { application } = known
        ? await sdk.http.patch<{ application: Application }>(`/api/insurance-applications/${known}`, body)
        : await sdk.http.post<{ application: Application }>("/api/insurance-applications", body);
      baselineRef.current = snapshotJson;
      setBaseline(snapshotJson);
      apply(application);
      metaRef.current = { id: application.id, number: application.number, status: application.status, companyName: application.companyName };
      setSavedAt(new Date());
      if (!known) onCreated(application.id);
      void client.invalidateQueries({ queryKey: applicationsKey, exact: true });
      return application.id;
    })();
    pending.current = run;
    setSaving(true);
    try {
      return await run;
    } finally {
      pending.current = null;
      setSaving(false);
    }
  }, [sdk, client, apply, onCreated]);

  const quietSave = useCallback(() => {
    if (metaRef.current.status !== "draft" || JSON.stringify(draftRef.current) === baselineRef.current) return;
    save().catch(() => toast(tx("saveFailed")));
  }, [save, toast, tx]);

  useEffect(() => {
    const timer = window.setInterval(quietSave, AUTOSAVE_MS);
    return () => window.clearInterval(timer);
  }, [quietSave]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const requestClose = useCallback(() => {
    if (dirty) setAsking(true);
    else onClose();
  }, [dirty, onClose]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector('[role="dialog"][data-drawer]')) return;
      if (asking) setAsking(false);
      else requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asking, requestClose]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const go = useCallback(
    (next: Step) => {
      quietSave();
      setStep(next);
      content.current?.scrollTo({ top: 0 });
    },
    [quietSave],
  );

  const ensureSaved = useCallback(async () => {
    const known = metaRef.current.id;
    if (known && JSON.stringify(draftRef.current) === baselineRef.current) return known;
    try {
      return await save();
    } catch (error) {
      toast(tx("saveFailed"));
      throw error;
    }
  }, [save, toast, tx]);

  const setAnswer = useCallback((key: string, value: insurance.FieldValue) => {
    setDraft((prev) => syncPriorRows({ ...prev, answers: { ...prev.answers, [key]: value } }));
  }, []);

  const setRowValue = useCallback((list: ListKey, rowId: string, key: string, value: insurance.FieldValue) => {
    setDraft((prev) => ({ ...prev, lists: { ...prev.lists, [list]: prev.lists[list].map((row) => (row.id === rowId ? { ...row, data: { ...row.data, [key]: value } } : row)) } }));
  }, []);

  const setRows = useCallback((list: ListKey, rows: insurance.ListRow[]) => {
    const next = { ...draftRef.current.lists, [list]: rows };
    const alive = new Set(insurance.INSURANCE_LISTS.flatMap((key) => next[key].map((row) => row.id)));
    setDraft((prev) => ({ ...prev, lists: { ...prev.lists, [list]: rows } }));
    setFiles((prev) => prev.filter((file) => !file.row || alive.has(file.row)));
  }, []);

  const api = useMemo<WizardApi>(
    () => ({
      locale,
      readOnly,
      showErrors,
      draft,
      state,
      files,
      issues,
      appId: meta.id,
      setAnswer,
      setRowValue,
      setRows,
      ensureSaved,
      addFile: (file) => setFiles((prev) => [...prev, file]),
      removeFile: (id) => setFiles((prev) => prev.filter((file) => file.id !== id)),
      goTo: (section) => go(section),
    }),
    [locale, readOnly, showErrors, draft, state, files, issues, meta.id, setAnswer, setRowValue, setRows, ensureSaved, go],
  );

  const saveDraft = async () => {
    try {
      await save();
      toast(tx("draftSaved"));
    } catch {
      toast(tx("saveFailed"));
    }
  };

  const jumpToFirstIssue = (list: readonly insurance.InsuranceIssue[]) => {
    setShowErrors(true);
    const first = list[0];
    if (first) go(first.section);
    window.setTimeout(() => content.current?.querySelector('[data-field-error="true"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 120);
  };

  const submit = async () => {
    if (assessment.issues.length) {
      toast(tx("submitBlocked"));
      jumpToFirstIssue(assessment.issues);
      return;
    }
    setBusy(true);
    try {
      const id = await save();
      const { application } = await sdk.http.post<{ application: Application }>(`/api/insurance-applications/${id}/submit`);
      apply(application);
      setShowErrors(false);
      toast(tx("submitDone"));
      void client.invalidateQueries({ queryKey: applicationsKey, exact: true });
    } catch (error) {
      const details = error instanceof ApiError ? (error.details as { issues?: insurance.InsuranceIssue[] } | undefined) : undefined;
      if (details?.issues?.length) {
        toast(tx("submitBlocked"));
        jumpToFirstIssue(details.issues);
      } else toast(tx("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (status: AppStatus) => {
    if (!meta.id) return;
    setBusy(true);
    try {
      const { application } = await sdk.http.post<{ application: Application }>(`/api/insurance-applications/${meta.id}/status`, { status });
      apply(application);
      toast(tx("statusChanged"));
      void client.invalidateQueries({ queryKey: applicationsKey, exact: true });
    } catch {
      toast(tx("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!meta.id || !window.confirm(tx("deleteAsk"))) return;
    setBusy(true);
    try {
      await sdk.http.delete(`/api/insurance-applications/${meta.id}`);
      toast(tx("deleted"));
      void client.invalidateQueries({ queryKey: applicationsKey, exact: true });
      onClose();
    } catch {
      toast(tx("saveFailed"));
      setBusy(false);
    }
  };

  const index = steps.indexOf(step);
  const section = sections.find((item) => item.id === step);
  const done = assessment.required - assessment.missing;
  const share = assessment.required ? done / assessment.required : 0;
  const company = insurance.textOf(draft.answers.company_legal_name).trim() || meta.companyName;
  const [statusBg, statusFg] = STATUS_COLOURS[meta.status];
  const saveState = saving ? tx("saving") : dirty ? (meta.id ? tx("unsaved") : tx("notSavedYet")) : savedAt ? tx("savedAt", { time: savedAt.toLocaleTimeString(LOCALE_META[locale].tag, { hour: "2-digit", minute: "2-digit" }) }) : "";
  const arrow = (back: boolean) => (rtl !== back ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6");

  return (
    <div role="dialog" aria-modal="true" aria-label={meta.number ?? tx("newTitle")} className="ins-wizard-bg" style={{ position: "fixed", inset: 0, zIndex: 150, display: "grid", placeItems: "center", background: "#0f1211a6" }}>
      <style>{`
        .ins-wizard { width: 95vw; height: 95vh; }
        .ins-body { grid-template-columns: 280px minmax(0, 1fr); }
        .ins-nav { border-inline-end: 1px solid #e3e5de; overflow-y: auto; }
        @media (max-width: 899px) {
          .ins-wizard { width: 100vw; height: 100dvh; border-radius: 0 !important; }
          .ins-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
          .ins-nav { border-inline-end: 0; border-bottom: 1px solid #e3e5de; overflow-x: auto; overflow-y: hidden; }
          .ins-nav ol { flex-direction: row !important; }
          .ins-nav-title, .ins-nav-meta { display: none !important; }
        }
      `}</style>
      <div className="ins-wizard" style={{ display: "flex", flexDirection: "column", background: "#f7f8f5", borderRadius: 16, overflow: "hidden", boxShadow: "0 30px 80px #0000004d" }}>
        <header style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 20px", background: "#ffffff", borderBottom: "1px solid #e3e5de" }}>
          <span style={{ width: 38, height: 38, display: "grid", placeItems: "center", borderRadius: 10, background: "#fff1f3", color: "#d71635", flex: "none" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6zM9 12l2 2 4-4" />
            </svg>
          </span>
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <b style={{ fontSize: 17, fontWeight: 650 }}>
                <bdi>{meta.number ?? tx("newTitle")}</bdi>
              </b>
              <span style={{ padding: "3px 10px", borderRadius: 999, background: statusBg, color: statusFg, fontSize: 11, fontWeight: 650 }}>{tx(`st_${meta.status}`)}</span>
            </span>
            <small style={{ fontSize: 12, color: "#686c65", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              <bdi>{company || tx("noCompany")}</bdi>
              {saveState ? ` · ${saveState}` : ""}
            </small>
          </div>
          <button type="button" onClick={requestClose} aria-label={tx("close")} title={tx("close")} style={{ width: 40, height: 40, display: "grid", placeItems: "center", padding: 0, border: "1px solid #e3e5de", borderRadius: 9, background: "#ffffff", color: "#252b28" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        {!ready ? (
          <div style={{ flex: 1, display: "grid", placeItems: "center", color: "#686c65", fontSize: 13 }}>{existing.isError ? tx("loadFailed") : <span className="a-skel" style={{ width: 240, height: 18 }} />}</div>
        ) : (
          <WizardContext.Provider value={api}>
            <div className="ins-body" style={{ flex: 1, minHeight: 0, display: "grid" }}>
              <nav className="ins-nav" aria-label={tx("progress", { done, total: assessment.required })} style={{ background: "#ffffff", padding: "16px 12px" }}>
                <div className="ins-nav-meta" style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 6px 14px" }}>
                  <div style={{ height: 8, borderRadius: 999, background: "#eef0ea", overflow: "hidden" }}>
                    <div style={{ width: `${Math.round(share * 100)}%`, height: "100%", background: share >= 1 ? "#2f7a4f" : "#d71635", transition: "width .25s" }} />
                  </div>
                  <small style={{ fontSize: 11.5, color: "#4a514d", fontWeight: 600 }}>
                    {Math.round(share * 100)}% · {tx("progress", { done, total: assessment.required })}
                  </small>
                  {readOnly ? null : <small style={{ fontSize: 11, color: "#8a8f86" }}>{tx("autosave")}</small>}
                </div>
                <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  {steps.map((id) => {
                    const item = sections.find((entry) => entry.id === id);
                    const progress = item ? assessment.sections[item.id] : null;
                    const ok = progress ? progress.issues === 0 : assessment.issues.length === 0;
                    const current = id === step;
                    return (
                      <li key={id} style={{ flex: "none" }}>
                        <button
                          type="button"
                          aria-current={current ? "step" : undefined}
                          onClick={() => go(id)}
                          style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 8px", border: 0, borderRadius: 9, background: current ? "#252b28" : "transparent", color: current ? "#ffffff" : "#252b28", textAlign: "start", whiteSpace: "nowrap" }}
                        >
                          <span style={{ width: 26, height: 26, display: "grid", placeItems: "center", borderRadius: "50%", border: `1px solid ${current ? "#ffffff66" : "#d71635"}`, fontSize: 10, fontWeight: 700, flex: "none", color: current ? "#ffffff" : "#686c65" }}>{id === "review" ? "✓" : id}</span>
                          <span className="ins-nav-title" style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>
                            {item ? item.title[locale] : tx("review")}
                          </span>
                          <span
                            title={ok ? tx("complete") : tx("incomplete")}
                            aria-label={ok ? tx("complete") : tx("incomplete")}
                            style={{ width: 18, height: 18, display: "grid", placeItems: "center", borderRadius: "50%", background: ok ? "#2f7a4f" : "transparent", border: ok ? 0 : `2px solid ${current ? "#ffffffaa" : "#e0b100"}`, color: "#ffffff", fontSize: 10, flex: "none" }}
                          >
                            {ok ? "✓" : ""}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </nav>

              <div ref={content} style={{ minWidth: 0, overflowY: "auto", padding: "24px clamp(16px, 3vw, 40px) 40px" }}>
                {readOnly ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 18, padding: "12px 14px", borderRadius: 10, background: "#eef2fb", border: "1px solid #d5def3" }}>
                    <span style={{ flex: "1 1 260px", fontSize: 12.5, color: "#3d5a99", fontWeight: 600 }}>{tx("readOnly")}</span>
                    {meta.status === "submitted" ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => void changeStatus("accepted")} style={{ ...footerButton, minHeight: 34, borderColor: "#2f7a4f", color: "#2f7a4f" }}>
                          {tx("markAccepted")}
                        </button>
                        <button type="button" disabled={busy} onClick={() => void changeStatus("declined")} style={{ ...footerButton, minHeight: 34, borderColor: "#b7122b", color: "#b7122b" }}>
                          {tx("markDeclined")}
                        </button>
                        <button type="button" disabled={busy} onClick={() => void changeStatus("draft")} style={{ ...footerButton, minHeight: 34 }}>
                          {tx("reopen")}
                        </button>
                      </>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => void changeStatus("submitted")} style={{ ...footerButton, minHeight: 34 }}>
                        {tx("backToSubmitted")}
                      </button>
                    )}
                  </div>
                ) : null}

                {step === "review" ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1180 }}>
                    <div>
                      <h2 style={{ margin: 0, fontSize: 24, fontWeight: 650 }}>{tx("review")}</h2>
                      <p style={{ margin: "4px 0 0", fontSize: 13, color: "#686c65" }}>{tx("reviewSub")}</p>
                    </div>
                    <ReviewStep sections={sections} assessment={assessment} />
                  </div>
                ) : section ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 1180 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
                      <span style={{ width: 42, height: 42, display: "grid", placeItems: "center", borderRadius: "50%", border: "1px solid #d71635", fontSize: 13, fontWeight: 700, color: "#686c65", flex: "none", background: "#ffffff" }}>{section.id}</span>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <h2 style={{ margin: 0, fontSize: 24, fontWeight: 650, lineHeight: 1.25 }}>{section.title[locale]}</h2>
                        {locale === "de" && section.german === section.title.de ? null : (
                          <small lang="de" style={{ fontSize: 12, color: "#8a8f86", fontStyle: "italic", textAlign: "start" }}>
                            <bdi>{section.german}</bdi>
                          </small>
                        )}
                      </div>
                    </div>
                    {section.id === "12" ? <p style={{ margin: 0, padding: "12px 14px", borderRadius: 9, background: "#fff6f6", border: "1px solid #f6d3d9", color: "#7d1022", fontSize: 12.5, lineHeight: 1.5 }}>{tx("legal")}</p> : null}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))", gap: "22px 24px", padding: "22px clamp(16px, 2vw, 26px)", background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 14 }}>
                      {section.fields.map((field) => (
                        <FieldRenderer key={field.key} field={field} />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <footer style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 20px", background: "#ffffff", borderTop: "1px solid #e3e5de", flexWrap: "wrap" }}>
              <button type="button" disabled={index <= 0} onClick={() => go(steps[index - 1]!)} style={{ ...footerButton, opacity: index <= 0 ? 0.5 : 1 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={arrow(true)} />
                </svg>
                {tx("back")}
              </button>
              <span style={{ flex: 1 }} />
              {readOnly ? (
                meta.status === "draft" ? null : (
                  <button type="button" disabled={busy} onClick={() => void remove()} style={{ ...footerButton, color: "#b7122b" }}>
                    {tx("deleteApp")}
                  </button>
                )
              ) : (
                <>
                  {meta.id ? (
                    <button type="button" disabled={busy} onClick={() => void remove()} style={{ ...footerButton, border: 0, color: "#b7122b" }}>
                      {tx("deleteApp")}
                    </button>
                  ) : null}
                  <button type="button" disabled={saving || busy} onClick={() => void saveDraft()} style={footerButton}>
                    {saving ? tx("saving") : tx("saveDraft")}
                  </button>
                </>
              )}
              {step === "review" ? (
                readOnly ? null : (
                  <button type="button" className="a-btn" disabled={busy || saving} onClick={() => void submit()} style={{ minHeight: 40, borderRadius: 8, fontSize: 13 }}>
                    {tx("submit")}
                  </button>
                )
              ) : (
                <button type="button" className="a-btn" onClick={() => go(steps[index + 1] ?? "review")} style={{ minHeight: 40, borderRadius: 8, fontSize: 13 }}>
                  {tx("next")}
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={arrow(false)} />
                  </svg>
                </button>
              )}
            </footer>
          </WizardContext.Provider>
        )}
      </div>

      {asking ? (
        <div role="alertdialog" aria-modal="true" aria-label={tx("closeAskTitle")} style={{ position: "fixed", inset: 0, zIndex: 180, display: "grid", placeItems: "center", background: "#0f121166", padding: 20 }}>
          <div style={{ width: "min(440px, 100%)", display: "flex", flexDirection: "column", gap: 12, padding: 22, borderRadius: 14, background: "#ffffff", boxShadow: "0 24px 60px #00000040" }}>
            <b style={{ fontSize: 17, fontWeight: 650 }}>{tx("closeAskTitle")}</b>
            <p style={{ margin: 0, fontSize: 13, color: "#4a514d" }}>{tx("closeAskText")}</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end", marginTop: 6 }}>
              <button type="button" onClick={() => setAsking(false)} style={footerButton}>
                {tx("cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsking(false);
                  onClose();
                }}
                style={{ ...footerButton, color: "#b7122b" }}
              >
                {tx("discardClose")}
              </button>
              <button
                type="button"
                className="a-btn"
                disabled={saving}
                onClick={async () => {
                  try {
                    await save();
                    setAsking(false);
                    onClose();
                  } catch {
                    toast(tx("saveFailed"));
                  }
                }}
                style={{ minHeight: 40, borderRadius: 8, fontSize: 13 }}
              >
                {tx("saveAndClose")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
