"use client";

import { addDays, EMPLOYMENT_TYPES, employmentTypeLabel, isCalendarDate, jobDay, jobState, type EmploymentType, type JobState, type Locale } from "@mon/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import { FilterBar, FilterSelect, SearchField, matchesText } from "@/app/components/admin/FilterSelect";
import { Flash } from "@/app/components/admin/Flash";
import { useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { ICONS, Icon, card } from "../angebote/quote-shared";
import { Applications } from "./Applications";
import { JobEditor } from "./JobEditor";
import { TEXT, type Tx } from "./job-text";
import { applicationsKey, jobsKey, STATE_PILL, type Application, type Job, type JobsResponse } from "./job-types";

type Tab = "jobs" | "apps";
type AppsFilter = "all" | "new" | "any" | "none";

interface Route {
  tab: Tab;
  edit: string | null;
  job: string;
  application: string | null;
}

const UP = "M18 15l-6-6-6 6";
const DOWN = "M6 9l6 6 6-6";

function readRoute(): Route {
  const params = new URLSearchParams(window.location.search);
  const application = params.get("application");
  const job = params.get("job");
  return {
    tab: params.get("tab") === "apps" || application ? "apps" : "jobs",
    edit: params.get("edit"),
    job: job ?? "all",
    application,
  };
}

function hrefOf(route: Route): string {
  const params = new URLSearchParams();
  if (route.edit) params.set("edit", route.edit);
  else if (route.tab === "apps") {
    params.set("tab", "apps");
    if (route.job !== "all") params.set("job", route.job);
    if (route.application) params.set("application", route.application);
  }
  const query = params.toString();
  return query ? `?${query}` : window.location.pathname;
}

const orderBtn: CSSProperties = { width: 26, height: 22, display: "grid", placeItems: "center", padding: 0, border: "1px solid #e3e5de", borderRadius: 5, background: "#ffffff", color: "#4a514d" };

export default function JobsAdminPage() {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const client = useQueryClient();
  const rtl = LOCALE_META[locale].dir === "rtl";

  const [flash, setFlash] = useState<string | null>(null);
  const clearFlash = useCallback(() => setFlash(null), []);
  const [route, setRoute] = useState<Route>({ tab: "jobs", edit: null, job: "all", application: null });
  const [stateFilter, setStateFilter] = useState<"all" | JobState>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | EmploymentType>("all");
  const [placeFilter, setPlaceFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [appsFilter, setAppsFilter] = useState<AppsFilter>("all");
  const [query, setQuery] = useState("");
  const [pausing, setPausing] = useState<Job | null>(null);
  const [deleting, setDeleting] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sync = () => setRoute(readRoute());
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const go = (next: Partial<Route>, replace = false) => {
    const target: Route = { tab: "jobs", edit: null, job: "all", application: null, ...next };
    setRoute(target);
    if (replace) window.history.replaceState(null, "", hrefOf(target));
    else window.history.pushState(null, "", hrefOf(target));
    window.scrollTo({ top: 0 });
  };

  const jobs = useQuery({ queryKey: jobsKey, queryFn: () => sdk.http.get<JobsResponse>("/api/jobs/admin") });
  const apps = useQuery({ queryKey: applicationsKey, queryFn: () => sdk.http.get<{ items: Application[] }>("/api/jobs/admin/applications") });

  const allJobs = useMemo(() => jobs.data?.items ?? [], [jobs.data]);
  const allApps = useMemo(() => apps.data?.items ?? [], [apps.data]);
  const today = jobs.data?.today ?? "";
  const places = [...new Set(allJobs.map((job) => job.location.trim()).filter(Boolean))].sort();
  const categories = [...new Set(allJobs.map((job) => job.category.trim()).filter(Boolean))].sort();
  const filtered = stateFilter !== "all" || typeFilter !== "all" || placeFilter !== "all" || categoryFilter !== "all" || appsFilter !== "all" || query.trim() !== "";

  const matching = allJobs.filter(
    (job) =>
      (typeFilter === "all" || job.employmentType === typeFilter) &&
      (placeFilter === "all" || job.location.trim() === placeFilter) &&
      (categoryFilter === "all" || job.category.trim() === categoryFilter) &&
      (appsFilter === "all" || (appsFilter === "new" ? job.unread > 0 : appsFilter === "any" ? job.applications > 0 : job.applications === 0)) &&
      matchesText(query, job.title, job.summary, job.location, job.category),
  );
  const rows = matching.filter((job) => stateFilter === "all" || job.state === stateFilter);

  const kpis = [
    { label: tx("kOnline"), value: allJobs.filter((j) => j.state === "online").length },
    { label: tx("kPaused"), value: allJobs.filter((j) => j.state !== "online").length },
    { label: tx("kNew"), value: allApps.filter((a) => !a.readAt).length },
    { label: tx("kInterviews"), value: allApps.filter((a) => a.status === "interview").length },
  ];

  const refresh = () => client.invalidateQueries({ queryKey: jobsKey, exact: true });

  const place = (job: Job) =>
    client.setQueryData<JobsResponse>(jobsKey, (old) => {
      if (!old) return old;
      const known = old.items.find((j) => j.id === job.id);
      const merged: Job = { ...job, applications: known?.applications ?? 0, unread: known?.unread ?? 0, state: jobState(job, old.today) };
      const items = known ? old.items.map((j) => (j.id === job.id ? merged : j)) : [...old.items, merged].sort((a, b) => a.sortOrder - b.sortOrder);
      return { ...old, items };
    });

  const resume = async (job: Job) => {
    try {
      const { job: saved } = await sdk.http.patch<{ job: Job }>(`/api/jobs/admin/${job.id}`, { isActive: true });
      place(saved);
      setFlash(saved.applyBy && today && saved.applyBy < today ? tx("resumedExpired") : tx("resumed"));
    } catch {
      setFlash(tx("saveFailed"));
    }
  };

  const pause = async (job: Job, until: string | null) => {
    setBusy(true);
    try {
      const { job: saved } = await sdk.http.patch<{ job: Job }>(`/api/jobs/admin/${job.id}`, { isActive: false, pausedUntil: until });
      place(saved);
      setPausing(null);
      setFlash(tx("paused"));
    } catch {
      setFlash(tx("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async (job: Job) => {
    try {
      const { job: copy } = await sdk.http.post<{ job: Job }>(`/api/jobs/admin/${job.id}/duplicate`);
      await client.refetchQueries({ queryKey: jobsKey, exact: true });
      go({ edit: copy.id });
      setFlash(tx("duplicated"));
    } catch {
      setFlash(tx("saveFailed"));
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await sdk.http.delete(`/api/jobs/admin/${deleting.id}`);
      setDeleting(null);
      await refresh();
      if (route.edit) go({});
      setFlash(tx("deleted"));
    } catch {
      setFlash(tx("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const move = async (job: Job, step: -1 | 1) => {
    const ids = allJobs.map((j) => j.id);
    const from = ids.indexOf(job.id);
    const to = from + step;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to]!, ids[from]!];
    client.setQueryData<JobsResponse>(jobsKey, (old) =>
      old ? { ...old, items: ids.map((id, index) => ({ ...old.items.find((j) => j.id === id)!, sortOrder: index + 1 })) } : old,
    );
    try {
      await sdk.http.post("/api/jobs/admin/order", { ids });
    } catch {
      setFlash(tx("saveFailed"));
      await refresh();
    }
  };

  const dialogs = (
    <>
      {pausing ? <PauseDialog job={pausing} tx={tx} today={today} busy={busy} onCancel={() => setPausing(null)} onPause={(until) => void pause(pausing, until)} /> : null}
      {deleting ? (
        <div className="a-modal-bg" role="presentation" onClick={(event) => event.target === event.currentTarget && setDeleting(null)}>
          <div className="a-modal" role="dialog" aria-modal="true" aria-label={tx("del")}>
            <h2>{tx("del")}</h2>
            <p style={{ fontSize: 13.5, color: "#4a514d" }}>{tx("delAsk", { title: deleting.title })}</p>
            <div className="a-modal-foot">
              <button type="button" className="a-btn is-ghost" onClick={() => setDeleting(null)}>
                {tx("cancel")}
              </button>
              <button type="button" className="a-btn" disabled={busy} onClick={() => void remove()}>
                {tx("del")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );

  if (route.edit) {
    const current = route.edit === "new" ? null : allJobs.find((j) => j.id === route.edit) ?? null;
    return (
      <AdminShell view="jobs" wide>
        <Flash message={flash} onDone={clearFlash} />
        {route.edit === "new" || current ? (
          <JobEditor
            key={route.edit}
            job={current}
            tx={tx}
            categories={categories}
            onBack={(dirty) => {
              if (dirty && !window.confirm(tx("leaveQ"))) return;
              go({});
            }}
            onSaved={(saved, created) => {
              place(saved);
              setFlash(created ? tx("created") : tx("saved"));
              if (created) go({ edit: saved.id }, true);
            }}
            onDuplicate={(job) => void duplicate(job)}
            onDelete={setDeleting}
            onShowApplications={(job) => go({ tab: "apps", job: job.id })}
          />
        ) : jobs.isLoading ? (
          <div className="a-skel" style={{ height: 320, borderRadius: 10 }} />
        ) : (
          <div style={{ ...card, padding: 32, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
            <p style={{ color: "#686c65", fontSize: 13 }}>{tx("notFound")}</p>
            <button type="button" className="a-btn is-ghost" onClick={() => go({})}>
              {tx("back")}
            </button>
          </div>
        )}
        {dialogs}
      </AdminShell>
    );
  }

  return (
    <AdminShell view="jobs" wide>
      <Flash message={flash} onDone={clearFlash} />
      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div style={{ maxWidth: 720 }}>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: rtl ? 0 : "-0.9px", lineHeight: 1.2 }}>{tx("title")}</h1>
            <p style={{ color: "#686c65", fontSize: 13, marginTop: 6 }}>{tx("sub")}</p>
          </div>
          <button type="button" className="a-btn" style={{ flex: "none", borderRadius: 6, fontSize: 12 }} onClick={() => go({ edit: "new" })}>
            <Icon d={ICONS.plus} size={14} width={2.4} />
            {tx("add")}
          </button>
        </div>

        {jobs.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          {kpis.map((k) => (
            <div key={k.label} style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 6 }}>
              <small style={{ fontSize: 11.5, color: "#686c65" }}>{k.label}</small>
              <b style={{ fontSize: 24, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{jobs.isLoading || apps.isLoading ? "—" : k.value}</b>
            </div>
          ))}
        </div>

        <div className="a-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={route.tab === "jobs"} onClick={() => go({})}>
            {tx("tabJobs")} · {allJobs.length}
          </button>
          <button type="button" role="tab" aria-selected={route.tab === "apps"} onClick={() => go({ tab: "apps" })}>
            {tx("tabApps")} · {allApps.length}
            {kpis[2]!.value ? (
              <span className="a-pill is-new" style={{ marginInlineStart: 8 }}>
                {tx("newN", { n: kpis[2]!.value })}
              </span>
            ) : null}
          </button>
        </div>

        {route.tab === "apps" ? (
          <Applications
            tx={tx}
            jobs={allJobs}
            deleted={jobs.data?.deleted ?? []}
            items={allApps}
            loading={apps.isLoading}
            failed={apps.isError}
            jobFilter={route.job}
            setJobFilter={(job) => go({ tab: "apps", job }, true)}
            openApp={route.application}
            setOpenApp={(application) => go({ tab: "apps", job: route.job, application }, true)}
          />
        ) : (
          <>
            <FilterBar>
              <FilterSelect
                label={tx("lState")}
                value={stateFilter}
                onChange={setStateFilter}
                options={[
                  { value: "all", label: tx("lAll"), count: matching.length },
                  ...(["online", "paused", "expired"] as const).map((value) => ({ value, label: tx(`st_${value}`), count: matching.filter((job) => job.state === value).length })),
                ]}
              />
              <FilterSelect
                label={tx("lType")}
                value={typeFilter}
                onChange={setTypeFilter}
                options={[
                  { value: "all", label: tx("lAll") },
                  ...EMPLOYMENT_TYPES.filter((value) => allJobs.some((job) => job.employmentType === value)).map((value) => ({
                    value,
                    label: employmentTypeLabel(value, locale),
                    count: allJobs.filter((job) => job.employmentType === value).length,
                  })),
                ]}
              />
              <FilterSelect
                label={tx("lCategory")}
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[{ value: "all", label: tx("lAll") }, ...categories.map((value) => ({ value, label: value, count: allJobs.filter((job) => job.category.trim() === value).length }))]}
              />
              <FilterSelect
                label={tx("lPlace")}
                value={placeFilter}
                onChange={setPlaceFilter}
                options={[{ value: "all", label: tx("lAll") }, ...places.map((value) => ({ value, label: value, count: allJobs.filter((job) => job.location.trim() === value).length }))]}
              />
              <FilterSelect
                label={tx("lApps")}
                value={appsFilter}
                onChange={setAppsFilter}
                options={[
                  { value: "all", label: tx("lAll") },
                  { value: "new", label: tx("lWithNew"), count: allJobs.filter((job) => job.unread > 0).length },
                  { value: "any", label: tx("lWithAny"), count: allJobs.filter((job) => job.applications > 0).length },
                  { value: "none", label: tx("lWithout"), count: allJobs.filter((job) => job.applications === 0).length },
                ]}
              />
              <SearchField value={query} onChange={setQuery} placeholder={tx("lSearch")} />
            </FilterBar>

            <JobsTable
              tx={tx}
              rows={rows}
              all={allJobs}
              loading={jobs.isLoading}
              ordering={!filtered}
              locale={locale}
              onMove={(job, step) => void move(job, step)}
              onEdit={(job) => go({ edit: job.id })}
              onApps={(job) => go({ tab: "apps", job: job.id })}
              onDuplicate={(job) => void duplicate(job)}
              onDelete={setDeleting}
              onSwitch={(job, on) => (on ? setPausing(job) : void resume(job))}
            />
            {filtered && allJobs.length > 1 ? <small style={{ color: "#686c65", fontSize: 11.5 }}>{tx("orderHint")}</small> : null}
          </>
        )}
      </section>
      {dialogs}
    </AdminShell>
  );
}

function JobsTable({
  tx,
  rows,
  all,
  loading,
  ordering,
  locale,
  onMove,
  onEdit,
  onApps,
  onDuplicate,
  onDelete,
  onSwitch,
}: {
  tx: Tx;
  rows: Job[];
  all: Job[];
  loading: boolean;
  ordering: boolean;
  locale: Locale;
  onMove: (job: Job, step: -1 | 1) => void;
  onEdit: (job: Job) => void;
  onApps: (job: Job) => void;
  onDuplicate: (job: Job) => void;
  onDelete: (job: Job) => void;
  onSwitch: (job: Job, on: boolean) => void;
}) {
  return (
    <div className="a-card is-flush">
      <div className="a-table-wrap">
        <table className="a-table">
          <thead>
            <tr>
              {ordering ? <th style={{ width: 70 }}>{tx("colOrder")}</th> : null}
              <th>{tx("colJob")}</th>
              <th>{tx("colPlace")}</th>
              <th>{tx("colType")}</th>
              <th>{tx("colState")}</th>
              <th>{tx("colDeadline")}</th>
              <th>{tx("colApps")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {loading
              ? [0, 1, 2].map((i) => (
                  <tr key={i}>
                    <td colSpan={8}>
                      <div className="a-skel" style={{ height: 22, borderRadius: 6 }} />
                    </td>
                  </tr>
                ))
              : rows.map((job) => {
                  const on = job.state === "online" || (job.state === "expired" && job.isActive);
                  const index = all.findIndex((j) => j.id === job.id);
                  return (
                    <tr key={job.id}>
                      {ordering ? (
                        <td>
                          <div style={{ display: "flex", gap: 4 }}>
                            <button type="button" style={{ ...orderBtn, opacity: index === 0 ? 0.35 : 1 }} disabled={index === 0} aria-label={tx("moveUp")} onClick={() => onMove(job, -1)}>
                              <Icon d={UP} size={13} width={2.4} />
                            </button>
                            <button type="button" style={{ ...orderBtn, opacity: index === all.length - 1 ? 0.35 : 1 }} disabled={index === all.length - 1} aria-label={tx("moveDown")} onClick={() => onMove(job, 1)}>
                              <Icon d={DOWN} size={13} width={2.4} />
                            </button>
                          </div>
                        </td>
                      ) : null}
                      <td style={{ minWidth: 220 }}>
                        <button type="button" className="a-link-btn" style={{ fontWeight: 650, color: "#252b28", textAlign: "start" }} dir="auto" onClick={() => onEdit(job)}>
                          {job.title}
                        </button>
                        <small dir="auto" style={{ display: "block" }}>
                          {job.category ? <span className="a-pill is-grey" style={{ marginInlineEnd: 6 }}>{job.category}</span> : null}
                          {job.summary}
                        </small>
                      </td>
                      <td>{job.location || "—"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{employmentTypeLabel(job.employmentType, locale)}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <button type="button" role="switch" aria-checked={on} aria-label={on ? tx("pause") : tx("resume")} className="a-switch is-green" onClick={() => onSwitch(job, on)} />
                          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                            <span className={`a-pill ${STATE_PILL[job.state]}`}>{tx(`st_${job.state}`)}</span>
                            {job.state === "paused" && job.pausedUntil ? <small style={{ fontSize: 11 }}>{tx("untilDay", { day: jobDay(job.pausedUntil, locale) })}</small> : null}
                          </span>
                        </div>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{job.applyBy ? jobDay(job.applyBy, locale) : "—"}</td>
                      <td>
                        <button type="button" className="a-link-btn" onClick={() => onApps(job)}>
                          {job.applications}
                          {job.unread ? <span className="a-pill is-new" style={{ marginInlineStart: 6 }}>{tx("newN", { n: job.unread })}</span> : null}
                        </button>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", justifyContent: "flex-end", whiteSpace: "nowrap" }}>
                          {job.state === "online" ? (
                            <a className="a-link-btn" href={`/${locale}/jobs/${job.slug}`} target="_blank" rel="noreferrer">
                              {tx("view")}
                            </a>
                          ) : null}
                          <button type="button" className="a-link-btn" onClick={() => onEdit(job)}>
                            {tx("edit")}
                          </button>
                          <button type="button" className="a-link-btn" onClick={() => onDuplicate(job)}>
                            {tx("duplicate")}
                          </button>
                          <button type="button" className="a-link-btn" style={{ color: "#7a1020" }} onClick={() => onDelete(job)}>
                            {tx("del")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </div>
      {!loading && !rows.length ? <p className="a-empty" style={{ padding: 22 }}>{tx(all.length ? "lNone" : "none")}</p> : null}
    </div>
  );
}

function PauseDialog({ job, tx, today, busy, onCancel, onPause }: { job: Job; tx: Tx; today: string; busy: boolean; onCancel: () => void; onPause: (until: string | null) => void }) {
  const [mode, setMode] = useState<"open" | "until">("open");
  const [day, setDay] = useState("");
  const [tried, setTried] = useState(false);
  const missing = mode === "until" && (!day || (today !== "" && day <= today));

  return (
    <div className="a-modal-bg" role="presentation" onClick={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="a-modal" role="dialog" aria-modal="true" aria-label={tx("pauseTitle")}>
        <h2>{tx("pauseTitle")}</h2>
        <p style={{ fontSize: 13.5, color: "#4a514d" }}>{tx("pauseText", { title: job.title })}</p>
        <div role="radiogroup" style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input type="radio" name="pause-mode" checked={mode === "open"} onChange={() => setMode("open")} />
            {tx("pauseOpen")}
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input type="radio" name="pause-mode" checked={mode === "until"} onChange={() => setMode("until")} />
            {tx("pauseUntil")}
          </label>
          {mode === "until" ? (
            <input type="date" className="a-input" aria-label={tx("pauseUntil")} min={isCalendarDate(today) ? addDays(today, 1) : undefined} value={day} onChange={(e) => setDay(e.target.value)} style={{ maxWidth: 220, marginInlineStart: 24 }} />
          ) : null}
          {tried && missing ? (
            <div className="a-note is-error" role="alert">
              {tx("pauseDayMissing")}
            </div>
          ) : null}
        </div>
        <div className="a-modal-foot">
          <button type="button" className="a-btn is-ghost" onClick={onCancel}>
            {tx("cancel")}
          </button>
          <button
            type="button"
            className="a-btn"
            disabled={busy}
            onClick={() => {
              setTried(true);
              if (missing) return;
              onPause(mode === "until" ? day : null);
            }}
          >
            {tx("pauseConfirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
