"use client";

import { APPLICATION_STATUSES, applicationStatusLabel, type ApplicationStatus } from "@mon/core";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { DateRangePicker, inDayRange, type DayRange } from "@/app/components/admin/DateRange";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { FilterBar, FilterSelect, SearchField, matchesText } from "@/app/components/admin/FilterSelect";
import { dateTag } from "@/lib/admin/format";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

import { button, card, fieldLabel, input, selectStyle, textArea } from "../angebote/quote-shared";
import type { Tx } from "./job-text";
import { applicationsKey, jobsKey, sizeText, STATUS_PILL, type Application, type Job } from "./job-types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const muted: CSSProperties = { color: "#737870", fontSize: 11.5, fontWeight: 600 };

const pad = (n: number) => String(n).padStart(2, "0");
const localInput = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

type ReadFilter = "all" | "unread" | "read";

export function Applications({
  tx,
  jobs,
  deleted,
  items,
  loading,
  failed,
  jobFilter,
  setJobFilter,
  openApp,
  setOpenApp,
}: {
  tx: Tx;
  jobs: Job[];
  deleted: { id: string; title: string; total: number }[];
  items: Application[];
  loading: boolean;
  failed: boolean;
  jobFilter: string;
  setJobFilter: (id: string) => void;
  openApp: string | null;
  setOpenApp: (id: string | null) => void;
}) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const loc = dateTag(locale);

  const [status, setStatus] = useState<"all" | ApplicationStatus>("all");
  const [read, setRead] = useState<ReadFilter>("all");
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<DayRange>({ from: "", to: "" });
  const [removing, setRemoving] = useState<Application | null>(null);
  const [busy, setBusy] = useState(false);

  const adopt = (app: Application) =>
    client.setQueryData<{ items: Application[] }>(applicationsKey, (old) => ({ items: (old?.items ?? []).map((a) => (a.id === app.id ? app : a)) }));

  const marked = useRef(new Set<string>());
  useEffect(() => {
    const app = items.find((a) => a.id === openApp);
    if (!app || app.readAt || marked.current.has(app.id)) return;
    marked.current.add(app.id);
    void sdk.http
      .post(`/api/jobs/admin/applications/${app.id}/read`)
      .then(() => {
        const readAt = new Date().toISOString();
        client.setQueryData<{ items: Application[] }>(applicationsKey, (old) => ({ items: (old?.items ?? []).map((a) => (a.id === app.id ? { ...a, readAt } : a)) }));
        void client.invalidateQueries({ queryKey: jobsKey, exact: true });
      })
      .catch(() => marked.current.delete(app.id));
  }, [openApp, items, sdk, client]);

  const jobOptions = useMemo(() => {
    const count = (id: string) => items.filter((a) => a.jobId === id).length;
    return [
      { value: "all", label: tx("lAll"), count: items.length },
      ...jobs.map((job) => ({ value: job.id, label: job.title, count: count(job.id) })),
      ...deleted.map((job) => ({ value: job.id, label: tx("aDeletedJob", { title: job.title }), count: count(job.id) })),
    ];
  }, [items, jobs, deleted, tx]);

  const byJob = items.filter((a) => jobFilter === "all" || a.jobId === jobFilter);
  const rows = byJob.filter(
    (a) =>
      (status === "all" || a.status === status) &&
      (read === "all" || (read === "unread" ? !a.readAt : Boolean(a.readAt))) &&
      inDayRange(a.createdAt, range) &&
      matchesText(query, `${a.firstName} ${a.lastName}`, a.email, a.phone, a.jobTitle),
  );
  const jobTitle = jobOptions.find((o) => o.value === jobFilter)?.label ?? "";

  const patch = async (app: Application, body: { status?: ApplicationStatus; interviewAt?: string | null }) => {
    try {
      const { application } = await sdk.http.patch<{ application: Application }>(`/api/jobs/admin/applications/${app.id}`, body);
      adopt(application);
    } catch {
      toast(tx("saveFailed"));
    }
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await sdk.http.delete(`/api/jobs/admin/applications/${removing.id}`);
      client.setQueryData<{ items: Application[] }>(applicationsKey, (old) => ({ items: (old?.items ?? []).filter((a) => a.id !== removing.id) }));
      void client.invalidateQueries({ queryKey: jobsKey, exact: true });
      setRemoving(null);
      setOpenApp(null);
      toast(tx("appDeleted"));
    } catch {
      toast(tx("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const download = async (app: Application, index: number, name: string) => {
    try {
      const path = `/api/jobs/admin/applications/${app.id}/files/${index}`;
      const get = (token: string) => fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
      let response = await get(sdk.http.getAccessToken());
      if (response.status === 401) {
        const renewed = await sdk.http.renewAccessToken();
        if (renewed) response = await get(renewed);
      }
      if (!response.ok) throw new Error(String(response.status));
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
        link.remove();
      }, 500);
    } catch {
      toast(tx("dlFailed"));
    }
  };

  const when = (iso: string) => new Date(iso).toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <FilterBar>
        <FilterSelect label={tx("aJob")} value={jobFilter} onChange={setJobFilter} options={jobOptions} />
        <FilterSelect
          label={tx("aStatus")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: tx("lAll"), count: byJob.length },
            ...APPLICATION_STATUSES.map((value) => ({ value, label: applicationStatusLabel(value, locale), count: byJob.filter((a) => a.status === value).length })),
          ]}
        />
        <FilterSelect
          label={tx("aRead")}
          value={read}
          onChange={setRead}
          options={[
            { value: "all", label: tx("lAll") },
            { value: "unread", label: tx("aUnread"), count: byJob.filter((a) => !a.readAt).length },
            { value: "read", label: tx("aWasRead"), count: byJob.filter((a) => a.readAt).length },
          ]}
        />
        <DateRangePicker value={range} onChange={setRange} />
        <SearchField value={query} onChange={setQuery} placeholder={tx("aSearch")} />
        <ExportButton
          dataset="applications"
          filters={{ ...(jobFilter !== "all" ? { jobId: jobFilter } : {}), ...(status !== "all" ? { status } : {}) }}
          title={jobFilter !== "all" ? `${tx("colApps")}: ${jobTitle}` : tx("colApps")}
          fileName="applications"
        />
      </FilterBar>

      {failed ? <div role="alert" className="a-note is-error">{tx("appsLoadFailed")}</div> : null}

      <div className="a-card is-flush">
        <div className="a-table-wrap">
          <table className="a-table">
            <thead>
              <tr>
                <th>{tx("fContactName")}</th>
                <th>{tx("aJob")}</th>
                <th>{tx("received")}</th>
                <th>{tx("aStatus")}</th>
                <th>{tx("files")}</th>
              </tr>
            </thead>
            <tbody>
              {loading
                ? [0, 1, 2].map((i) => (
                    <tr key={i}>
                      <td colSpan={5}>
                        <div className="a-skel" style={{ height: 22, borderRadius: 6 }} />
                      </td>
                    </tr>
                  ))
                : rows.map((app) => {
                    const open = openApp === app.id;
                    return (
                      <Fragment key={app.id}>
                        <tr
                          className="j-app-row"
                          aria-expanded={open}
                          tabIndex={0}
                          onClick={() => setOpenApp(open ? null : app.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setOpenApp(open ? null : app.id);
                            }
                          }}
                          style={{ cursor: "pointer", ...(open ? { background: "#fbfbf8" } : {}) }}
                        >
                          <td style={{ minWidth: 200 }}>
                            <b dir="auto" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                              {app.firstName} {app.lastName}
                              {!app.readAt ? <span className="a-pill is-new">{tx("isNew")}</span> : null}
                            </b>
                            <small dir="ltr" style={{ display: "block", textAlign: "start" }}>
                              {app.email}
                            </small>
                          </td>
                          <td dir="auto">{app.jobTitle}</td>
                          <td style={{ whiteSpace: "nowrap" }}>{when(app.createdAt)}</td>
                          <td>
                            <span className={`a-pill ${STATUS_PILL[app.status]}`}>{applicationStatusLabel(app.status, locale)}</span>
                            {app.status === "interview" && app.interviewAt ? <small style={{ display: "block", marginTop: 4 }}>{when(app.interviewAt)}</small> : null}
                          </td>
                          <td>{app.files.length}</td>
                        </tr>
                        {open ? (
                          <tr>
                            <td colSpan={5} style={{ background: "#fbfbf8", padding: 0 }}>
                              <Detail
                                app={app}
                                tx={tx}
                                when={when}
                                onStatus={(value) => void patch(app, { status: value })}
                                onInterview={(value) => void patch(app, { interviewAt: value })}
                                onAdopt={adopt}
                                onDownload={(index, name) => void download(app, index, name)}
                                onDelete={() => setRemoving(app)}
                              />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
            </tbody>
          </table>
          <style>{`.j-app-row:hover td{background:#fcfcfa}.j-app-row:focus-visible{outline:2px solid #d71635;outline-offset:-2px}`}</style>
        </div>
        {!loading && !rows.length ? <p className="a-empty" style={{ padding: 22 }}>{tx(items.length ? "appsNoMatch" : "appsNone")}</p> : null}
      </div>

      {removing ? (
        <div className="a-modal-bg" role="presentation" onClick={(event) => event.target === event.currentTarget && setRemoving(null)}>
          <div className="a-modal" role="dialog" aria-modal="true" aria-label={tx("delApp")}>
            <h2>{tx("delApp")}</h2>
            <p style={{ fontSize: 13.5, color: "#4a514d" }}>{tx("delAppAsk", { name: `${removing.firstName} ${removing.lastName}` })}</p>
            <small style={{ fontSize: 12, color: "#737870" }}>{tx("delAppHint")}</small>
            <div className="a-modal-foot">
              <button type="button" className="a-btn is-ghost" onClick={() => setRemoving(null)}>
                {tx("cancel")}
              </button>
              <button type="button" className="a-btn" disabled={busy} onClick={() => void remove()}>
                {tx("delApp")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Detail({
  app,
  tx,
  when,
  onStatus,
  onInterview,
  onAdopt,
  onDownload,
  onDelete,
}: {
  app: Application;
  tx: Tx;
  when: (iso: string) => string;
  onStatus: (status: ApplicationStatus) => void;
  onInterview: (iso: string | null) => void;
  onAdopt: (app: Application) => void;
  onDownload: (index: number, name: string) => void;
  onDelete: () => void;
}) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const addNote = async () => {
    const text = note.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      const { application } = await sdk.http.post<{ application: Application }>(`/api/jobs/admin/applications/${app.id}/notes`, { text });
      onAdopt(application);
      setNote("");
    } catch {
      toast(tx("saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const deleteNote = async (noteId: string) => {
    try {
      const { application } = await sdk.http.delete<{ application: Application }>(`/api/jobs/admin/applications/${app.id}/notes/${noteId}`);
      onAdopt(application);
    } catch {
      toast(tx("saveFailed"));
    }
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 18, padding: "16px 18px 20px", fontSize: 13 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
        <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 16px", margin: 0 }}>
          <dt style={muted}>{tx("phone")}</dt>
          <dd dir="ltr" style={{ textAlign: "start", margin: 0 }}>
            <a href={`tel:${app.phone}`}>{app.phone}</a>
          </dd>
          <dt style={muted}>{tx("email")}</dt>
          <dd dir="ltr" style={{ textAlign: "start", margin: 0, overflowWrap: "anywhere" }}>
            <a href={`mailto:${app.email}`}>{app.email}</a>
          </dd>
          {app.address ? (
            <>
              <dt style={muted}>{tx("address")}</dt>
              <dd dir="auto" style={{ margin: 0 }}>
                {app.address}
              </dd>
            </>
          ) : null}
          <dt style={muted}>{tx("lang")}</dt>
          <dd style={{ margin: 0 }}>{app.locale.toUpperCase()}</dd>
          <dt style={muted}>{tx("received")}</dt>
          <dd style={{ margin: 0 }}>{when(app.createdAt)}</dd>
        </dl>
        {app.message ? (
          <div>
            <small style={muted}>{tx("message")}</small>
            <p dir="auto" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.55, marginTop: 4 }}>
              {app.message}
            </p>
          </div>
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <small style={muted}>{tx("files")}</small>
          {app.files.length ? (
            app.files.map((file) => (
              <div key={file.index} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff" }}>
                <span className={`a-pill ${file.kind === "cv" ? "is-red" : "is-grey"}`}>{tx(file.kind === "cv" ? "cv" : "attachment")}</span>
                <span dir="auto" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {file.name}
                </span>
                <small style={{ color: "#737870" }}>{sizeText(file.bytes)}</small>
                <button type="button" className="a-link-btn" onClick={() => onDownload(file.index, file.name)}>
                  {tx("download")}
                </button>
              </div>
            ))
          ) : (
            <small style={{ color: "#737870" }}>{tx("noFiles")}</small>
          )}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))", gap: 12 }}>
          <label style={fieldLabel}>
            <span style={{ fontWeight: 600, color: "#4a514d" }}>{tx("stage")}</span>
            <select style={selectStyle} value={app.status} onChange={(e) => onStatus(e.target.value as ApplicationStatus)}>
              {APPLICATION_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {applicationStatusLabel(value, locale)}
                </option>
              ))}
            </select>
          </label>
          {app.status === "interview" || app.interviewAt ? (
            <label style={fieldLabel}>
              <span style={{ fontWeight: 600, color: "#4a514d" }}>{tx("interviewAt")}</span>
              <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  key={app.interviewAt ?? "none"}
                  type="datetime-local"
                  style={{ ...input, flex: 1 }}
                  defaultValue={app.interviewAt ? localInput(app.interviewAt) : ""}
                  onBlur={(e) => {
                    const value = e.target.value;
                    const next = value ? new Date(value).toISOString() : null;
                    if (next !== app.interviewAt && (next === null || !Number.isNaN(new Date(value).getTime()))) onInterview(next);
                  }}
                />
                {app.interviewAt ? (
                  <button type="button" className="a-link-btn" onClick={() => onInterview(null)}>
                    {tx("clear")}
                  </button>
                ) : null}
              </span>
            </label>
          ) : null}
        </div>

        <div style={{ ...card, padding: 14, display: "flex", flexDirection: "column", gap: 10, boxShadow: "none" }}>
          <div>
            <b style={{ fontSize: 13, fontWeight: 650 }}>{tx("notes")}</b>
            <small style={{ display: "block", ...muted, fontWeight: 500 }}>{tx("notesHint")}</small>
          </div>
          {app.notes.length ? (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {app.notes.map((n) => (
                <li key={n.id} style={{ padding: "8px 10px", borderRadius: 8, background: "#f6f7f3" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                    <small style={muted}>
                      <bdi>{n.byName}</bdi> · {when(n.at)}
                    </small>
                    <button type="button" className="a-link-btn" aria-label={tx("delNote")} style={{ color: "#7a1020", fontSize: 11.5 }} onClick={() => void deleteNote(n.id)}>
                      {tx("del")}
                    </button>
                  </div>
                  <p dir="auto" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "4px 0 0", lineHeight: 1.5 }}>
                    {n.text}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <small style={{ color: "#737870" }}>{tx("noNotes")}</small>
          )}
          <textarea style={{ ...textArea, minHeight: 70 }} dir="auto" value={note} placeholder={tx("notePh")} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          <button type="button" style={{ ...button, alignSelf: "flex-start" }} disabled={!note.trim() || saving} onClick={() => void addNote()}>
            {tx("addNote")}
          </button>
        </div>

        <button type="button" className="a-link-btn" style={{ alignSelf: "flex-start", color: "#7a1020" }} onClick={onDelete}>
          {tx("delApp")}
        </button>
      </div>
    </div>
  );
}
