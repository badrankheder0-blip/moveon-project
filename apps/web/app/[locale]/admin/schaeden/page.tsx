"use client";

import { insurance, type DamageNoticeStatus } from "@mon/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import { Flash } from "@/app/components/admin/Flash";
import { DateRangePicker, inDayRange, type DayRange } from "@/app/components/admin/DateRange";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { FilterBar, FilterSelect, SearchField, matchesText } from "@/app/components/admin/FilterSelect";
import { dateTag, formatDate, money } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { ICONS, Icon, button, card, fieldLabel, input, selectStyle, textArea } from "../angebote/quote-shared";
import { ApplicationWizard } from "./antrag/ApplicationWizard";
import { TEXT as APP_TEXT } from "./antrag/antrag-text";
import { STATUS_COLOURS as APP_COLOURS, applicationsKey, type ApplicationSummary } from "./antrag/antrag-types";
import { NewCaseChooser } from "./antrag/NewCaseChooser";
import { CaseFileView } from "./CaseFile";
import { OrderPicker, SourceTag } from "./case-parts";
import { TEXT, type Tx } from "./case-text";
import { KINDS, SOLUTIONS, SOURCES, STATUSES, STATUS_COLOURS, claimsKey, type Claim, type Kind, type OrderHit, type Solution, type Source, type Status } from "./case-types";

type DocsFilter = "all" | "complete" | "missing";
type CaseType = "all" | "damage" | "applications";
type Entry = { type: "claim"; claim: Claim; at: string } | { type: "application"; application: ApplicationSummary; at: string };
const NOTICE: DamageNoticeStatus[] = ["on_time", "late", "missing", "unknown"];
const NOTICE_COLOURS: Record<DamageNoticeStatus, [string, string]> = {
  on_time: ["#edf5ed", "#2f7a4f"],
  late: ["#fff1f3", "#b7122b"],
  missing: ["#fbf4e4", "#7a5a00"],
  unknown: ["#f3f4f1", "#686c65"],
};

const th: CSSProperties = { padding: "10px 14px", fontSize: 11, fontWeight: 650, color: "#686c65", textAlign: "start", whiteSpace: "nowrap", borderBottom: "1px solid #e3e5de", background: "#fafbf8" };
const td: CSSProperties = { padding: "12px 14px", fontSize: 12.5, color: "#252b28", borderBottom: "1px solid #f0f1ec", verticalAlign: "middle" };
const pill = ([bg, fg]: [string, string]): CSSProperties => ({ display: "inline-block", padding: "3px 9px", borderRadius: 999, background: bg, color: fg, fontSize: 11, fontWeight: 650, whiteSpace: "nowrap" });

const toNumber = (value: string | null) => Number.parseFloat(value ?? "") || 0;
const kindOf = (c: Claim): Kind => c.caseFile.kind ?? "cargo";

export default function DamageCasesPage() {
  const { sdk, can } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const [flash, setFlash] = useState<string | null>(null);
  const toast = setFlash;
  const clearFlash = useCallback(() => setFlash(null), []);
  const router = useRouter();
  const client = useQueryClient();
  const rtl = LOCALE_META[locale].dir === "rtl";
  const loc = dateTag(locale);
  const canWrite = can("complaints.write");

  const [status, setStatus] = useState<"all" | Status>("all");
  const [source, setSource] = useState<"all" | Source>("all");
  const [solution, setSolution] = useState<"all" | Solution>("all");
  const [kind, setKind] = useState<"all" | Kind>("all");
  const [docs, setDocs] = useState<DocsFilter>("all");
  const [notice, setNotice] = useState<"all" | DamageNoticeStatus>("all");
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<DayRange>({ from: "", to: "" });
  const [selId, setSelId] = useState<string | null>(null);
  const [caseType, setCaseType] = useState<CaseType>("all");
  const [chooser, setChooser] = useState(false);
  const [appOpen, setAppOpen] = useState<string | null>(null);
  const [wizardKey, setWizardKey] = useState(0);
  const ax = useText(APP_TEXT);

  useEffect(() => {
    const sync = () => {
      const params = new URLSearchParams(window.location.search);
      setSelId(params.get("id"));
      setAppOpen(params.get("application"));
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const select = (id: string | null) => {
    setSelId(id);
    window.history.pushState(null, "", id ? `?id=${id}` : window.location.pathname);
    window.scrollTo({ top: 0 });
  };

  const openApplication = (id: string) => {
    setWizardKey((n) => n + 1);
    setAppOpen(id);
    window.history.pushState(null, "", `?application=${id}`);
  };
  const closeApplication = useCallback(() => {
    setAppOpen(null);
    window.history.pushState(null, "", window.location.pathname);
  }, []);
  const appCreated = useCallback((id: string) => window.history.replaceState(null, "", `?application=${id}`), []);

  const claims = useQuery({
    queryKey: claimsKey,
    queryFn: () => sdk.http.get<{ claims: Claim[] }>("/api/claims"),
  });
  const list = useMemo(() => claims.data?.claims ?? [], [claims.data]);
  const applications = useQuery({
    queryKey: applicationsKey,
    queryFn: () => sdk.http.get<{ applications: ApplicationSummary[] }>("/api/insurance-applications"),
  });
  const appList = useMemo(() => applications.data?.applications ?? [], [applications.data]);

  const adopt = (claim: Claim) =>
    client.setQueryData<{ claims: Claim[] }>(claimsKey, (old) => {
      const rest = (old?.claims ?? []).filter((c) => c.id !== claim.id);
      return { claims: [claim, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
    });

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => sdk.http.post<{ claim: Claim }>("/api/claims", body),
    onSuccess: ({ claim }) => {
      adopt(claim);
      select(claim.id);
      toast(tx("created", { n: claim.caseNumber ?? "" }));
    },
    onError: () => toast(tx("saveFailed")),
  });

  const view = useMemo(() => {
    const open = list.filter((c) => c.status !== "resolved" && c.status !== "rejected");
    const kpis = [
      { label: tx("openN"), value: String(open.length) },
      { label: tx("claimed"), value: money(list.reduce((n, c) => n + toNumber(c.claimedAmount), 0)) },
      { label: tx("approved"), value: money(list.reduce((n, c) => n + toNumber(c.approvedAmount), 0)) },
      { label: tx("missingDocsN"), value: String(open.filter((c) => c.assessment.missing.length > 0).length) },
    ];
    const rows = list.filter(
      (c) =>
        (status === "all" || c.status === status) &&
        (source === "all" || c.source === source) &&
        (solution === "all" || (c.solution ?? "none") === solution) &&
        (kind === "all" || kindOf(c) === kind) &&
        (docs === "all" || (docs === "complete" ? c.assessment.missing.length === 0 : c.assessment.missing.length > 0)) &&
        (notice === "all" || c.assessment.noticeStatus === notice) &&
        inDayRange(c.createdAt, range) &&
        matchesText(query, c.caseNumber, c.item, c.customerName, c.orderReference, c.description, c.caseFile.insurer?.claimNumber, c.caseFile.insurer?.name),
    );
    const count = <V extends string>(pick: (c: Claim) => V, value: V) => list.filter((c) => pick(c) === value).length;
    const damageOnly = status !== "all" || source !== "all" || solution !== "all" || kind !== "all" || docs !== "all" || notice !== "all";
    const apps =
      caseType === "damage" || damageOnly
        ? []
        : appList.filter((a) => inDayRange(a.createdAt, range) && matchesText(query, a.number, a.companyName, a.createdByName));
    const entries: Entry[] = [
      ...(caseType === "applications" ? [] : rows.map((claim): Entry => ({ type: "claim", claim, at: claim.createdAt }))),
      ...apps.map((application): Entry => ({ type: "application", application, at: application.createdAt })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    return { kpis, rows, count, entries };
  }, [list, appList, caseType, status, source, solution, kind, docs, notice, query, range, tx]);

  const current = selId && selId !== "new" ? list.find((c) => c.id === selId) ?? null : null;
  const day = (iso: string) => formatDate(iso, locale, { day: "numeric", month: "short", year: "numeric" });

  if (selId === "new") {
    return (
      <AdminShell view="claims" wide>
        <Flash message={flash} onDone={clearFlash} />
        <NewCase tx={tx} busy={create.isPending} rtl={rtl} onCancel={() => select(null)} onCreate={(body) => create.mutate(body)} />
      </AdminShell>
    );
  }

  if (selId) {
    return (
      <AdminShell view="claims" wide>
        <Flash message={flash} onDone={clearFlash} />
        {current ? (
          <CaseFileView
            key={current.id}
            claim={current}
            tx={tx}
            loc={loc}
            canWrite={canWrite}
            onClaim={adopt}
            onBack={(dirty) => {
              if (dirty && !window.confirm(tx("leaveQ"))) return;
              select(null);
            }}
            onDeleted={(gone) => {
              client.setQueryData<{ claims: Claim[] }>(claimsKey, (old) => ({ claims: (old?.claims ?? []).filter((c) => c.id !== gone.id) }));
              select(null);
              toast(tx("deleted"));
            }}
            onOpenOrder={(orderId) => router.push(`/${locale}${ADMIN_PATHS.orders}/${orderId}`)}
          />
        ) : claims.isLoading ? (
          <div className="a-skel" style={{ height: 320, borderRadius: 10 }} />
        ) : (
          <div style={{ ...card, padding: 32, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
            <p style={{ color: "#686c65", fontSize: 13 }}>{tx("notFound")}</p>
            <button type="button" style={button} onClick={() => select(null)}>
              {tx("back")}
            </button>
          </div>
        )}
      </AdminShell>
    );
  }

  return (
    <AdminShell view="claims" wide>
      <Flash message={flash} onDone={clearFlash} />
      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div style={{ maxWidth: 720 }}>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: rtl ? 0 : "-0.9px", lineHeight: 1.2 }}>{tx("title")}</h1>
            <p style={{ color: "#686c65", fontSize: 13, marginTop: 6, textWrap: "pretty" } as CSSProperties}>{tx("sub")}</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <ExportButton dataset="claims" filters={status === "all" ? {} : { status }} title={tx("title")} fileName="claims" />
            {canWrite ? (
              <button type="button" className="a-btn" style={{ flex: "none", borderRadius: 6, fontSize: 12 }} onClick={() => setChooser(true)}>
                <Icon d={ICONS.plus} size={14} width={2.4} />
                {tx("newCase")}
              </button>
            ) : null}
          </div>
        </div>

        {claims.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
          {view.kpis.map((k) => (
            <div key={k.label} style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 6 }}>
              <small style={{ fontSize: 11.5, color: "#686c65" }}>{k.label}</small>
              <b style={{ fontSize: 24, fontWeight: 650, letterSpacing: rtl ? 0 : "-0.5px", fontVariantNumeric: "tabular-nums" }}>
                <bdi>{claims.isLoading ? "—" : k.value}</bdi>
              </b>
            </div>
          ))}
        </div>

        <FilterBar>
          <FilterSelect
            label={ax("fType")}
            value={caseType}
            onChange={setCaseType}
            options={[
              { value: "all", label: ax("fTypeAll"), count: list.length + appList.length },
              { value: "damage", label: ax("fTypeDamage"), count: list.length },
              { value: "applications", label: ax("fTypeApps"), count: appList.length },
            ]}
          />
          <FilterSelect label={tx("fStatus")} value={status} onChange={setStatus} options={[{ value: "all", label: tx("fAll"), count: list.length }, ...STATUSES.map((value) => ({ value, label: tx(`st_${value}`), count: view.count((c) => c.status, value) }))]} />
          <FilterSelect label={tx("fKind")} value={kind} onChange={setKind} options={[{ value: "all", label: tx("fAllKinds") }, ...KINDS.map((value) => ({ value, label: tx(`k_${value}`), count: view.count(kindOf, value) }))]} />
          <FilterSelect label={tx("fSource")} value={source} onChange={setSource} options={[{ value: "all", label: tx("fAllSources") }, ...SOURCES.map((value) => ({ value, label: tx(`src_${value}`), count: view.count((c) => c.source, value) }))]} />
          <FilterSelect label={tx("fSolution")} value={solution} onChange={setSolution} options={[{ value: "all", label: tx("fAllSolutions") }, ...SOLUTIONS.map((value) => ({ value, label: tx(`so_${value}`), count: view.count((c) => c.solution ?? "none", value) }))]} />
          <FilterSelect
            label={tx("fDocs")}
            value={docs}
            onChange={setDocs}
            options={[
              { value: "all", label: tx("fAll") },
              { value: "complete", label: tx("fDocsComplete"), count: list.filter((c) => c.assessment.missing.length === 0).length },
              { value: "missing", label: tx("fDocsMissing"), count: list.filter((c) => c.assessment.missing.length > 0).length },
            ]}
          />
          <FilterSelect label={tx("fDeadline")} value={notice} onChange={setNotice} options={[{ value: "all", label: tx("fAll") }, ...NOTICE.map((value) => ({ value, label: tx(`ns_${value}`), count: view.count((c) => c.assessment.noticeStatus, value) }))]} />
          <SearchField value={query} onChange={setQuery} placeholder={tx("fSearch")} />
          <DateRangePicker value={range} onChange={setRange} />
        </FilterBar>

        <div style={{ ...card, padding: 0, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 880 }}>
              <thead>
                <tr>
                  <th style={th}>{tx("colCase")}</th>
                  <th style={th}>{tx("colOrder")}</th>
                  <th style={th}>{tx("colDocs")}</th>
                  <th style={th}>{tx("colDeadline")}</th>
                  <th style={{ ...th, textAlign: "end" }}>{tx("colAmount")}</th>
                  <th style={th}>{tx("colStatus")}</th>
                </tr>
              </thead>
              <tbody>
                {claims.isLoading
                  ? [0, 1, 2].map((i) => (
                      <tr key={i}>
                        <td colSpan={6} style={td}>
                          <div className="a-skel" style={{ height: 34, borderRadius: 6 }} />
                        </td>
                      </tr>
                    ))
                  : view.entries.map((entry) => {
                      if (entry.type === "application") {
                        const a = entry.application;
                        return <ApplicationRow key={a.id} a={a} day={day} ax={ax} locale={locale} onOpen={() => openApplication(a.id)} />;
                      }
                      const c = entry.claim;
                      const done = c.assessment.required.length - c.assessment.missing.length;
                      const share = c.assessment.required.length ? done / c.assessment.required.length : 1;
                      return (
                        <tr key={c.id} data-claim={c.caseNumber ?? c.id} onClick={() => select(c.id)} style={{ cursor: "pointer" }} className="c-row">
                          <td style={td}>
                            <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <button type="button" onClick={() => select(c.id)} style={{ padding: 0, border: 0, background: "transparent", fontWeight: 700, color: "#d71635", fontSize: 12.5 }}>
                                  <bdi>{c.caseNumber ?? "—"}</bdi>
                                </button>
                                <SourceTag source={c.source} tx={tx} />
                              </span>
                              <span dir="auto" style={{ fontWeight: 600, maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "start" }}>
                                {c.item}
                              </span>
                              <small style={{ color: "#686c65", fontSize: 11 }}>
                                {tx(`k_${kindOf(c)}`)} · {day(c.createdAt)}
                              </small>
                            </div>
                          </td>
                          <td style={td}>
                            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                              <bdi style={{ fontWeight: 600 }}>{c.orderReference ?? "—"}</bdi>
                              <small style={{ color: "#686c65", fontSize: 11.5 }}>{c.customerName ?? ""}</small>
                            </div>
                          </td>
                          <td style={td}>
                            <div style={{ display: "flex", flexDirection: "column", gap: 5, width: 110 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 650, color: c.assessment.missing.length ? "#b7122b" : "#2f7a4f" }}>{tx("docsOf", { n: done, m: c.assessment.required.length })}</span>
                              <span style={{ height: 5, borderRadius: 3, background: "#eef0ea", overflow: "hidden" }}>
                                <span style={{ display: "block", height: "100%", width: `${Math.round(share * 100)}%`, background: share === 1 ? "#3f9a68" : "#d71635" }} />
                              </span>
                            </div>
                          </td>
                          <td style={td}>
                            <span style={pill(NOTICE_COLOURS[c.assessment.noticeStatus])}>{tx(`ns_${c.assessment.noticeStatus}`)}</span>
                          </td>
                          <td style={{ ...td, textAlign: "end", fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
                            <bdi>{money(c.claimedAmount)}</bdi>
                            {c.approvedAmount ? (
                              <div style={{ fontSize: 11, fontWeight: 500, color: "#2f7a4f" }}>
                                {tx("approved")} <bdi>{money(c.approvedAmount)}</bdi>
                              </div>
                            ) : null}
                          </td>
                          <td style={td}>
                            <span style={pill(STATUS_COLOURS[c.status])}>{tx(`st_${c.status}`)}</span>
                          </td>
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          </div>
          {!claims.isLoading && view.entries.length === 0 ? <p style={{ padding: "36px 12px", textAlign: "center", color: "#686c65", fontSize: 13 }}>{tx(list.length + appList.length > 0 ? "fNone" : "none")}</p> : null}
          <style>{`.c-row:hover td{background:#fcfcfa}`}</style>
        </div>
      </section>
      {chooser ? (
        <NewCaseChooser
          onCancel={() => setChooser(false)}
          onPick={(picked) => {
            setChooser(false);
            if (picked === "damage") select("new");
            else openApplication("new");
          }}
        />
      ) : null}
      {appOpen ? <ApplicationWizard key={wizardKey} applicationId={appOpen === "new" ? null : appOpen} onClose={closeApplication} onCreated={appCreated} /> : null}
    </AdminShell>
  );
}

function ApplicationRow({ a, day, ax, locale, onOpen }: { a: ApplicationSummary; day: (iso: string) => string; ax: ReturnType<typeof useText<typeof APP_TEXT>>; locale: keyof typeof LOCALE_META; onOpen: () => void }) {
  const done = a.progress.required - a.progress.missing;
  const share = a.progress.required ? done / a.progress.required : 0;
  const products = a.products.map((product) => insurance.PRODUCT_OPTIONS.find((option) => option.key === product)?.label[locale] ?? product);
  return (
    <tr data-application={a.number} onClick={onOpen} style={{ cursor: "pointer" }} className="c-row">
      <td style={td}>
        <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" onClick={onOpen} style={{ padding: 0, border: 0, background: "transparent", fontWeight: 700, color: "#d71635", fontSize: 12.5 }}>
              <bdi>{a.number}</bdi>
            </button>
            <span style={pill(["#fff1f3", "#d71635"])}>{ax("typeTag")}</span>
          </span>
          <span dir="auto" style={{ fontWeight: 600, maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "start" }}>
            {a.companyName || ax("noCompany")}
          </span>
          <small style={{ color: "#686c65", fontSize: 11 }}>
            {day(a.createdAt)}
            {a.createdByName ? ` · ${a.createdByName}` : ""}
          </small>
        </div>
      </td>
      <td style={td}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, maxWidth: 260 }}>
          {products.length ? products.map((name) => <span key={name} style={pill(["#f3f4f1", "#4a514d"])}>{name}</span>) : <span style={{ color: "#686c65" }}>—</span>}
        </div>
      </td>
      <td style={td}>
        <div style={{ display: "flex", flexDirection: "column", gap: 5, width: 110 }}>
          <span style={{ fontSize: 11.5, fontWeight: 650, color: a.progress.missing ? "#b7122b" : "#2f7a4f" }}>
            <bdi>{done}/{a.progress.required}</bdi>
          </span>
          <span style={{ height: 5, borderRadius: 3, background: "#eef0ea", overflow: "hidden" }}>
            <span style={{ display: "block", height: "100%", width: `${Math.round(share * 100)}%`, background: share === 1 ? "#3f9a68" : "#d71635" }} />
          </span>
        </div>
      </td>
      <td style={td}>{a.startDate ? <bdi>{ax("startsOn", { date: insurance.formatDateDE(a.startDate) })}</bdi> : <span style={{ color: "#686c65" }}>—</span>}</td>
      <td style={{ ...td, textAlign: "end", color: "#686c65" }}>—</td>
      <td style={td}>
        <span style={pill(APP_COLOURS[a.status])}>{ax(`st_${a.status}`)}</span>
      </td>
    </tr>
  );
}

function NewCase({ tx, busy, rtl, onCancel, onCreate }: { tx: Tx; busy: boolean; rtl: boolean; onCancel: () => void; onCreate: (body: Record<string, unknown>) => void }) {
  const [order, setOrder] = useState<OrderHit | null>(null);
  const [source, setSource] = useState<Source>("team");
  const [kind, setKind] = useState<Kind>("cargo");
  const [item, setItem] = useState("");
  const [desc, setDesc] = useState("");

  return (
    <section data-screen-label="New damage case" style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 760 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <button type="button" onClick={onCancel} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: 0, border: 0, background: "transparent", color: "#686c65", fontSize: 12.5, fontWeight: 600 }}>
          <span style={{ display: "grid", transform: rtl ? "scaleX(-1)" : undefined }}>
            <Icon d={ICONS.back} size={14} width={2.2} />
          </span>
          {tx("back")}
        </button>
        <h1 style={{ fontSize: 28, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("newTitle")}</h1>
        <p style={{ color: "#686c65", fontSize: 13 }}>{tx("newSub")}</p>
      </div>
      <div style={{ ...card, padding: "20px 22px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 14 }}>
        <div style={{ ...fieldLabel, gridColumn: "1 / -1" }}>
          {tx("order")}
          <OrderPicker tx={tx} value={order} onPick={setOrder} />
        </div>
        <label style={fieldLabel}>
          {tx("kind")}
          <select value={kind} onChange={(event) => setKind(KINDS.find((k) => k === event.target.value) ?? "cargo")} style={selectStyle}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {tx(`k_${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label style={fieldLabel}>
          {tx("source")}
          <select value={source} onChange={(event) => setSource(SOURCES.find((s) => s === event.target.value) ?? "team")} style={selectStyle}>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {tx(`src_${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label style={{ ...fieldLabel, gridColumn: "1 / -1" }}>
          {tx("item")}
          <input dir="auto" value={item} onChange={(event) => setItem(event.target.value)} style={input} />
        </label>
        <label style={{ ...fieldLabel, gridColumn: "1 / -1" }}>
          {tx("desc")}
          <textarea dir="auto" value={desc} onChange={(event) => setDesc(event.target.value)} rows={4} style={{ ...textArea, lineHeight: 1.5 }} />
        </label>
        <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" onClick={onCancel} style={button}>
            {tx("cancel")}
          </button>
          <button
            type="button"
            className="a-btn"
            disabled={busy || !item.trim()}
            onClick={() => onCreate({ orderId: order?.id ?? null, source, item: item.trim(), ...(desc.trim() ? { description: desc.trim() } : {}), caseFile: { kind } })}
            style={{ borderRadius: 6, minHeight: 40 }}
          >
            {tx("create")}
          </button>
        </div>
      </div>
    </section>
  );
}
