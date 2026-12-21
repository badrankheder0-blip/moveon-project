"use client";

import { DAMAGE_LIABILITY_PER_M3, assessDamageCase, damageItemAmount, type DamageDocument } from "@mon/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { approvalsKey, downloadFrom, type Approval, type ApprovalAnswer } from "@/lib/admin/approvals";
import { formatDate, money } from "@/lib/admin/format";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

import { ICONS, Icon, Section, button, card, fieldLabel, input, selectStyle, textArea } from "../angebote/quote-shared";
import { CaseDocuments } from "./case-documents";
import type { Tx } from "./case-text";
import {
  INSURANCE_TYPES,
  KINDS,
  LIABILITY_BASES,
  NOTICE_FORMS,
  PHASES,
  SOLUTIONS,
  STATUSES,
  STATUS_COLOURS,
  type CaseFile,
  type CaseItem,
  type Claim,
  type OrderHit,
  type Solution,
  type Status,
} from "./case-types";
import { OrderPicker, SourceTag } from "./case-parts";

interface Draft {
  item: string;
  description: string;
  status: Status;
  solution: Solution;
  orderId: string | null;
  claimedAmount: number | null;
  approvedAmount: number | null;
  file: CaseFile;
}

const SHIELD = "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z";
const CLOCK = "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2";
const TRUCK = "M1 3h15v13H1zM16 8h4l3 3v5h-7zM5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z";
const ALERT = "M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01";
const POLICE = "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6zM9 12l2 2 4-4";
const BOX = "M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16zM3.3 7L12 12l8.7-5M12 22V12";
const NOTE = "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z";
const TRASH = "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6";
const DOWNLOAD = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3";

const toNumber = (value: string | null) => {
  if (value === null || value === "") return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
};

function fromClaim(claim: Claim): Draft {
  return {
    item: claim.item,
    description: claim.description ?? "",
    status: claim.status,
    solution: claim.solution ?? "none",
    orderId: claim.orderId,
    claimedAmount: toNumber(claim.claimedAmount),
    approvedAmount: toNumber(claim.approvedAmount),
    file: JSON.parse(JSON.stringify(claim.caseFile ?? {})) as CaseFile,
  };
}

function tidy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(tidy);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      const clean = tidy(entry);
      if (clean !== undefined) out[key] = clean;
    }
    return Object.keys(out).length ? out : undefined;
  }
  if (typeof value === "string") return value.trim() || undefined;
  if (value === null || value === undefined) return undefined;
  return value;
}

const same = (a: unknown, b: unknown) => JSON.stringify(tidy(a) ?? null) === JSON.stringify(tidy(b) ?? null);

function outgoing(file: CaseFile): CaseFile {
  const witnesses = (file.witnesses ?? []).filter((w) => w.name.trim());
  return JSON.parse(JSON.stringify({ ...file, witnesses })) as CaseFile;
}

function parseAmount(text: string): number | null | "bad" {
  const s = text.trim().replace(/\s|€/g, "");
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) return Number.parseFloat(s.replace(/\./g, "").replace(",", "."));
  if (/^\d+([.,]\d{1,2})?$/.test(s)) return Number.parseFloat(s.replace(",", "."));
  return "bad";
}

const shown = (n: number | null | undefined) => (typeof n === "number" ? String(n) : "");

let itemSeq = 0;
const newItemId = () => `i${Date.now().toString(36)}${(itemSeq++).toString(36)}`;

export function useClaimReport(tx: Tx) {
  const { sdk, user } = useApi();
  const cache = useQueryClient();
  const toast = useToast();
  return async (claim: Pick<Claim, "id" | "caseNumber">) => {
    const name = `Schadenanzeige_${claim.caseNumber ?? claim.id.slice(0, 8)}.pdf`;
    const path = `/api/claims/${claim.id}/report`;
    try {
      if (user?.role !== "super_admin") {
        const { items } = await sdk.http.get<{ items: Approval[] }>("/api/approvals", { scope: "mine" });
        const ready = items.find((item) => item.kind === "export.document" && item.status === "approved" && !item.consumedAt && item.payload.document === "claim" && item.payload.id === claim.id);
        if (ready) {
          const done = await downloadFrom(sdk, `${path}?approvalId=${ready.id}`, name);
          void cache.invalidateQueries({ queryKey: approvalsKey });
          if (done.ok) return;
        }
      }
      const answer = await sdk.http.post<{ required: boolean } & ApprovalAnswer>("/api/approvals/exports", { kind: "export.document", params: { document: "claim", id: claim.id } });
      void cache.invalidateQueries({ queryKey: approvalsKey });
      if (answer.required) {
        toast(tx("reportPending"));
        return;
      }
      const done = await downloadFrom(sdk, path, name);
      if (!done.ok) throw new Error(String(done.status));
    } catch {
      toast(tx("reportFailed"));
    }
  };
}

function Field({ label, full, children, hint }: { label: string; full?: boolean; hint?: ReactNode; children: ReactNode }) {
  return (
    <label style={{ ...fieldLabel, minWidth: 0, ...(full ? { gridColumn: "1 / -1" } : {}) }}>
      {label}
      {children}
      {hint ? <small style={{ fontSize: 11, color: "#686c65", lineHeight: 1.45 }}>{hint}</small> : null}
    </label>
  );
}

const grid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))", gap: 12 };

function Text({ value, onChange, disabled, ltr, placeholder, label }: { value: string | undefined; onChange: (value: string) => void; disabled: boolean; ltr?: boolean; placeholder?: string; label?: string }) {
  return <input dir={ltr ? "ltr" : "auto"} value={value ?? ""} disabled={disabled} placeholder={placeholder} aria-label={label} onChange={(event) => onChange(event.target.value)} style={{ ...input, width: "100%", ...(ltr ? { textAlign: "start" } : {}) }} />;
}

function Day({ value, onChange, disabled }: { value: string | undefined; onChange: (value: string) => void; disabled: boolean }) {
  return <input type="date" value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value)} style={{ ...input, width: "100%" }} />;
}

function Amount({ value, onChange, disabled, placeholder, label, onBad }: { value: number | null | undefined; onChange: (value: number | null) => void; disabled: boolean; placeholder?: string | undefined; label?: string; onBad: (bad: boolean) => void }) {
  const [textValue, setText] = useState(shown(value));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    const parsed = parseAmount(textValue);
    if (parsed === "bad" || parsed !== (value ?? null)) setText(shown(value));
    // Only a new value from outside resets the box; what is being typed must stay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      dir="ltr"
      inputMode="decimal"
      value={textValue}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={bad}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const parsed = parseAmount(next);
        const isBad = parsed === "bad";
        setBad(isBad);
        onBad(isBad);
        if (!isBad) onChange(parsed);
      }}
      style={{ ...input, width: "100%", textAlign: "end", fontVariantNumeric: "tabular-nums", ...(bad ? { borderColor: "#d71635", background: "#fff6f6" } : {}) }}
    />
  );
}

function Choice<V extends string>({ value, options, onChange, disabled, empty, label }: { value: V | undefined; options: readonly { value: V; label: string }[]; onChange: (value: V | undefined) => void; disabled: boolean; empty?: string; label?: string }) {
  return (
    <select
      value={value ?? ""}
      disabled={disabled}
      aria-label={label}
      onChange={(event) => onChange(options.find((option) => option.value === event.target.value)?.value)}
      style={{ ...selectStyle, width: "100%" }}
    >
      {empty !== undefined ? <option value="">{empty}</option> : null}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function YesNo({ value, onChange, disabled, tx, label }: { value: boolean | null | undefined; onChange: (value: boolean | null) => void; disabled: boolean; tx: Tx; label?: string }) {
  return (
    <select
      value={value === true ? "yes" : value === false ? "no" : ""}
      disabled={disabled}
      aria-label={label}
      onChange={(event) => onChange(event.target.value === "yes" ? true : event.target.value === "no" ? false : null)}
      style={{ ...selectStyle, width: "100%" }}
    >
      <option value="">{tx("unknown")}</option>
      <option value="yes">{tx("yes")}</option>
      <option value="no">{tx("no")}</option>
    </select>
  );
}

function Callout({ tone, icon, title, children }: { tone: "ok" | "warn" | "bad" | "info"; icon: string; title: ReactNode; children?: ReactNode }) {
  const [bg, border, fg] = { ok: ["#f1f8f2", "#cfe5d4", "#2f7a4f"], warn: ["#fdf8ec", "#efdcae", "#7a5a00"], bad: ["#fff4f5", "#f3c9d0", "#b7122b"], info: ["#f4f6f9", "#dde3ec", "#3d4f66"] }[tone];
  return (
    <div style={{ display: "flex", gap: 12, padding: "12px 14px", border: `1px solid ${border}`, borderRadius: 10, background: bg }}>
      <span style={{ color: fg, flex: "none", paddingTop: 1 }}>
        <Icon d={icon} size={18} width={2} />
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <b style={{ fontSize: 13, fontWeight: 650, color: fg }}>{title}</b>
        {children ? <div style={{ fontSize: 12, color: "#4a514d", lineHeight: 1.5 }}>{children}</div> : null}
      </div>
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: ReactNode; strong?: boolean; tone?: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, fontSize: strong ? 14 : 12.5, fontWeight: strong ? 700 : 500, color: tone ?? (strong ? "#252b28" : "#4a514d") }}>
      <span>{label}</span>
      <span style={{ fontVariantNumeric: "tabular-nums", textAlign: "end" }}>{value}</span>
    </div>
  );
}

export function CaseFileView({
  claim,
  tx,
  loc,
  canWrite,
  onClaim,
  onBack,
  onDeleted,
  onOpenOrder,
}: {
  claim: Claim;
  tx: Tx;
  loc: string;
  canWrite: boolean;
  onClaim: (claim: Claim) => void;
  onBack: (dirty: boolean) => void;
  onDeleted: (claim: Claim) => void;
  onOpenOrder: (orderId: string) => void;
}) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const toast = useToast();
  const report = useClaimReport(tx);
  const [base, setBase] = useState<Draft>(() => fromClaim(claim));
  const [draft, setDraft] = useState<Draft>(() => fromClaim(claim));
  const [badFields, setBadFields] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState("");
  const [noting, setNoting] = useState(false);
  const [round, setRound] = useState(0);
  const [pickedOrder, setPickedOrder] = useState<OrderHit | null>(null);
  const ro = !canWrite;

  const file = draft.file;
  const items = file.items ?? [];
  const categories = useMemo(() => [...claim.files.map((f) => f.category), ...(claim.photos.length ? ["photos"] : [])], [claim.files, claim.photos]);
  const assessment = useMemo(() => assessDamageCase(file, categories), [file, categories]);
  const dirty = draft.item !== base.item || draft.description !== base.description || draft.status !== base.status || draft.solution !== base.solution || draft.orderId !== base.orderId || draft.claimedAmount !== base.claimedAmount || draft.approvedAmount !== base.approvedAmount || !same(draft.file, base.file);
  const claimedTotal = items.length ? assessment.itemsTotal : draft.claimedAmount ?? 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setFile = (patch: Partial<CaseFile>) => setDraft((d) => ({ ...d, file: { ...d.file, ...patch } }));
  function sub<K extends "insurer" | "contract" | "incident" | "police" | "claimant" | "crew" | "payout">(key: K, patch: NonNullable<CaseFile[K]>) {
    setDraft((d) => ({ ...d, file: { ...d.file, [key]: { ...(d.file[key] ?? {}), ...patch } } }));
  }
  const markBad = (key: string) => (bad: boolean) =>
    setBadFields((current) => {
      if (bad === current.has(key)) return current;
      const next = new Set(current);
      if (bad) next.add(key);
      else next.delete(key);
      return next;
    });
  const setItem = (id: string, patch: Partial<CaseItem>) => setFile({ items: items.map((item) => (item.id === id ? { ...item, ...patch } : item)) });

  const save = async () => {
    if (badFields.size) return toast(tx("badAmount"));
    if (!draft.item.trim()) return toast(tx("needItem"));
    if (items.some((item) => !item.name.trim())) return toast(tx("needItemNames"));
    const body: Record<string, unknown> = {};
    if (draft.item.trim() !== base.item) body.item = draft.item.trim();
    if (draft.description.trim() !== base.description.trim()) body.description = draft.description.trim();
    if (draft.status !== base.status) body.status = draft.status;
    if (draft.solution !== base.solution) body.solution = draft.solution;
    if (draft.orderId !== base.orderId) body.orderId = draft.orderId;
    if (draft.approvedAmount !== base.approvedAmount) body.approvedAmount = draft.approvedAmount === null ? null : draft.approvedAmount.toFixed(2);
    if (!items.length && draft.claimedAmount !== base.claimedAmount) body.claimedAmount = draft.claimedAmount === null ? null : draft.claimedAmount.toFixed(2);
    if (!same(draft.file, base.file)) body.caseFile = outgoing(draft.file);
    setSaving(true);
    try {
      const { claim: next } = await sdk.http.patch<{ claim: Claim }>(`/api/claims/${claim.id}`, body);
      onClaim(next);
      const fresh = fromClaim(next);
      setBase(fresh);
      setDraft(fresh);
      setPickedOrder(null);
      setRound((n) => n + 1);
      toast(tx("saved"));
    } catch {
      toast(tx("saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDraft(base);
    setBadFields(new Set());
    setPickedOrder(null);
    setRound((n) => n + 1);
  };

  const addNote = async () => {
    const text = note.trim();
    if (!text) return;
    setNoting(true);
    try {
      const { claim: next } = await sdk.http.patch<{ claim: Claim }>(`/api/claims/${claim.id}`, { addNote: text });
      onClaim(next);
      setNote("");
    } catch {
      toast(tx("saveFailed"));
    } finally {
      setNoting(false);
    }
  };

  const removePhoto = async (url: string) => {
    if (!window.confirm(tx("removeFileQ"))) return;
    try {
      const { claim: next } = await sdk.http.patch<{ claim: Claim }>(`/api/claims/${claim.id}`, { photos: claim.photos.filter((photo) => photo !== url) });
      onClaim(next);
    } catch {
      toast(tx("saveFailed"));
    }
  };

  const remove = async () => {
    if (!window.confirm(tx("deleteQ"))) return;
    setDeleting(true);
    try {
      await sdk.http.delete(`/api/claims/${claim.id}`);
      onDeleted(claim);
    } catch {
      toast(tx("deleteFailed"));
      setDeleting(false);
    }
  };

  const download = async () => {
    setDownloading(true);
    await report(claim);
    setDownloading(false);
  };

  const day = (value: string | null | undefined) => (value ? formatDate(value, locale, { day: "numeric", month: "short", year: "numeric" }) : "—");
  const contract = file.contract ?? {};
  const incident = file.incident ?? {};
  const insurer = file.insurer ?? {};
  const police = file.police ?? {};
  const claimant = file.claimant ?? {};
  const crew = file.crew ?? {};
  const payout = file.payout ?? {};
  const witnesses = file.witnesses ?? [];
  const basis = contract.liabilityBasis ?? "hgb";
  const over = assessment.liabilityLimit !== null && assessment.itemsTotal > assessment.liabilityLimit ? assessment.itemsTotal - assessment.liabilityLimit : 0;
  const [statusBg, statusFg] = STATUS_COLOURS[draft.status];
  const noticeTone = { on_time: "ok", late: "bad", missing: "warn", unknown: "info" } as const;
  const requiredDone = assessment.required.length - assessment.missing.length;

  const sections: { id: string; label: string }[] = [
    { id: "c-overview", label: tx("secOverview") },
    { id: "c-insurer", label: tx("secInsurer") },
    { id: "c-contract", label: tx("secContract") },
    { id: "c-incident", label: tx("secIncident") },
    { id: "c-police", label: tx("secPolice") },
    { id: "c-persons", label: tx("secPersons") },
    { id: "c-items", label: tx("secItems") },
    { id: "c-docs", label: tx("secDocs") },
    { id: "c-payout", label: tx("secPayout") },
    { id: "c-notes", label: tx("secNotes") },
  ];

  return (
    <section data-screen-label="Damage case" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <button type="button" onClick={() => onBack(dirty)} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: 0, border: 0, background: "transparent", color: "#686c65", fontSize: 12.5, fontWeight: 600 }}>
          <span className="c-flip" style={{ display: "grid" }}>
            <Icon d={ICONS.back} size={14} width={2.2} />
          </span>
          {tx("back")}
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h1 style={{ fontSize: 28, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2, margin: 0 }}>
            {claim.caseNumber ? <bdi>{claim.caseNumber}</bdi> : null}
            <span style={{ color: "#686c65", fontWeight: 500 }}> · </span>
            <span dir="auto">{claim.item}</span>
          </h1>
          <span style={{ padding: "4px 10px", borderRadius: 999, background: statusBg, color: statusFg, fontSize: 11.5, fontWeight: 650 }}>{tx(`st_${draft.status}`)}</span>
          <SourceTag source={claim.source} tx={tx} big />
        </div>
        <p style={{ color: "#686c65", fontSize: 12.5 }}>
          {tx("openedOn", { d: day(claim.createdAt) })}
          {claim.orderReference ? (
            <>
              {" · "}
              {tx("order")} <bdi>{claim.orderReference}</bdi>
              {claim.customerName ? ` · ${claim.customerName}` : ""}
            </>
          ) : null}
        </p>
        <nav aria-label={tx("jump")} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`} style={{ padding: "5px 10px", border: "1px solid #e3e5de", borderRadius: 999, background: "#ffffff", color: "#4a514d", fontSize: 11.5, fontWeight: 600, textDecoration: "none" }}>
              {s.label}
            </a>
          ))}
        </nav>
      </div>

      <div className="c-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) min(340px,100%)", gap: 20, alignItems: "start" }}>
        <style>{`@media (max-width:1100px){.c-grid{grid-template-columns:minmax(0,1fr)!important}.c-aside{position:static!important}}[dir=rtl] .c-flip{transform:scaleX(-1)}`}</style>
        <div key={round} style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <Section id="c-overview" icon={SHIELD} title={tx("secOverview")}>
            <div style={grid}>
              <Field label={tx("item")} full>
                <Text value={draft.item} onChange={(v) => set({ item: v })} disabled={ro} />
              </Field>
              <Field label={tx("kind")}>
                <Choice value={file.kind ?? "cargo"} options={KINDS.map((k) => ({ value: k, label: tx(`k_${k}`) }))} onChange={(v) => setFile({ kind: v ?? "cargo" })} disabled={ro} />
              </Field>
              <Field label={tx("status")}>
                <Choice value={draft.status} options={STATUSES.map((s) => ({ value: s, label: tx(`st_${s}`) }))} onChange={(v) => v && set({ status: v })} disabled={ro} />
              </Field>
              <Field label={tx("solution")}>
                <Choice value={draft.solution} options={SOLUTIONS.map((s) => ({ value: s, label: tx(`so_${s}`) }))} onChange={(v) => v && set({ solution: v })} disabled={ro} />
              </Field>
              <Field label={tx("source")}>
                <input value={tx(`src_${claim.source}`)} disabled style={{ ...input, width: "100%", background: "#f7f8f5" }} />
              </Field>
              <div style={{ ...fieldLabel, gridColumn: "1 / -1" }}>
                {tx("order")}
                {draft.orderId && draft.orderId === claim.orderId ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ ...input, display: "flex", alignItems: "center", flex: "1 1 220px", background: "#f7f8f5" }}>
                      <span>
                        <bdi>{claim.orderReference}</bdi>
                        {claim.customerName ? ` · ${claim.customerName}` : ""}
                      </span>
                    </span>
                    <button type="button" onClick={() => claim.orderId && onOpenOrder(claim.orderId)} style={button}>
                      {tx("openOrder")}
                    </button>
                    {canWrite ? (
                      <button type="button" onClick={() => set({ orderId: null })} style={{ ...button, color: "#686c65" }}>
                        {tx("remove")}
                      </button>
                    ) : null}
                  </div>
                ) : canWrite ? (
                  <OrderPicker
                    tx={tx}
                    value={draft.orderId ? pickedOrder : null}
                    onPick={(o) => {
                      setPickedOrder(o);
                      set({ orderId: o?.id ?? null });
                    }}
                  />
                ) : (
                  <span style={{ color: "#686c65", fontSize: 12.5 }}>{tx("noOrder")}</span>
                )}
              </div>
              <Field label={tx("desc")} full>
                <textarea dir="auto" value={draft.description} disabled={ro} rows={3} onChange={(event) => set({ description: event.target.value })} style={{ ...textArea, width: "100%", lineHeight: 1.5 }} />
              </Field>
            </div>
          </Section>

          <Section id="c-insurer" icon={SHIELD} title={tx("secInsurer")}>
            <div style={grid}>
              <Field label={tx("insName")}>
                <Text value={insurer.name} onChange={(v) => sub("insurer", { name: v })} disabled={ro} />
              </Field>
              <Field label={tx("insType")}>
                <Choice value={insurer.insuranceType} empty={tx("choose")} options={INSURANCE_TYPES.map((k) => ({ value: k, label: tx(`it_${k}`) }))} onChange={(v) => setDraft((d) => ({ ...d, file: { ...d.file, insurer: v ? { ...(d.file.insurer ?? {}), insuranceType: v } : omit(d.file.insurer, "insuranceType") } }))} disabled={ro} />
              </Field>
              <Field label={tx("insPolicy")}>
                <Text value={insurer.policyNumber} onChange={(v) => sub("insurer", { policyNumber: v })} disabled={ro} ltr />
              </Field>
              <Field label={tx("insClaim")}>
                <Text value={insurer.claimNumber} onChange={(v) => sub("insurer", { claimNumber: v })} disabled={ro} ltr />
              </Field>
              <Field label={tx("insBroker")}>
                <Text value={insurer.broker} onChange={(v) => sub("insurer", { broker: v })} disabled={ro} />
              </Field>
              <Field label={tx("insContact")}>
                <Text value={insurer.contact} onChange={(v) => sub("insurer", { contact: v })} disabled={ro} />
              </Field>
              <Field label={tx("insEmail")}>
                <Text value={insurer.email} onChange={(v) => sub("insurer", { email: v })} disabled={ro} ltr />
              </Field>
              <Field label={tx("insPhone")}>
                <Text value={insurer.phone} onChange={(v) => sub("insurer", { phone: v })} disabled={ro} ltr />
              </Field>
              <Field label={tx("insReported")}>
                <Day value={insurer.reportedOn} onChange={(v) => sub("insurer", { reportedOn: v })} disabled={ro} />
              </Field>
            </div>
            <Callout tone="info" icon={CLOCK} title={tx("insReported")}>
              {tx("insHint")}
            </Callout>
          </Section>

          <Section
            id="c-contract"
            icon={TRUCK}
            title={tx("secContract")}
            aside={
              canWrite && claim.orderId ? (
                <button
                  type="button"
                  style={{ ...button, minHeight: 32, fontSize: 11.5 }}
                  onClick={() =>
                    sub("contract", {
                      ...(claim.orderDate ? { moveDate: claim.orderDate, deliveredOn: contract.deliveredOn || claim.orderDate } : {}),
                      ...(claim.orderOrigin ? { loadingAddress: claim.orderOrigin } : {}),
                      ...(claim.orderDestination ? { unloadingAddress: claim.orderDestination } : {}),
                    })
                  }
                >
                  {tx("fromOrder")}
                </button>
              ) : undefined
            }
          >
            <div style={grid}>
              <Field label={tx("volume")}>
                <Amount value={contract.volumeM3} onChange={(v) => sub("contract", { volumeM3: v })} disabled={ro} onBad={markBad("volume")} />
              </Field>
              <Field label={tx("basis")}>
                <Choice value={basis} options={LIABILITY_BASES.map((k) => ({ value: k, label: tx(`lb_${k}`) }))} onChange={(v) => sub("contract", { liabilityBasis: v ?? "hgb" })} disabled={ro} />
              </Field>
              {basis === "extended" ? (
                <Field label={tx("extendedSum")}>
                  <Amount value={contract.extendedSum} onChange={(v) => sub("contract", { extendedSum: v })} disabled={ro} onBad={markBad("extended")} />
                </Field>
              ) : null}
              <Field label={tx("moveDate")}>
                <Day value={contract.moveDate} onChange={(v) => sub("contract", { moveDate: v })} disabled={ro} />
              </Field>
              <Field label={tx("deliveredOn")}>
                <Day value={contract.deliveredOn} onChange={(v) => sub("contract", { deliveredOn: v })} disabled={ro} />
              </Field>
              <Field label={tx("loading")} full>
                <Text value={contract.loadingAddress} onChange={(v) => sub("contract", { loadingAddress: v })} disabled={ro} />
              </Field>
              <Field label={tx("unloading")} full>
                <Text value={contract.unloadingAddress} onChange={(v) => sub("contract", { unloadingAddress: v })} disabled={ro} />
              </Field>
            </div>
            {basis === "hgb" ? (
              assessment.liabilityLimit !== null && (contract.volumeM3 ?? 0) > 0 ? (
                <Callout tone={over ? "warn" : "ok"} icon={SHIELD} title={`${tx("limitTitle")}: ${money(assessment.liabilityLimit)}`}>
                  <bdi>{tx("limitCalc", { v: String(contract.volumeM3 ?? 0), sum: money((contract.volumeM3 ?? 0) * DAMAGE_LIABILITY_PER_M3) })}</bdi>
                  {over ? <div>{tx("limitOver", { sum: money(over) })}</div> : null}
                </Callout>
              ) : (
                <Callout tone="info" icon={SHIELD} title={tx("limitTitle")}>
                  {tx("limitNeedsVolume")}
                </Callout>
              )
            ) : basis === "extended" ? (
              <Callout tone={over ? "warn" : "ok"} icon={SHIELD} title={`${tx("limitTitle")}: ${assessment.liabilityLimit !== null ? money(assessment.liabilityLimit) : "—"}`}>
                {tx("limitExtended")}
                {over ? <div>{tx("limitOver", { sum: money(over) })}</div> : null}
              </Callout>
            ) : (
              <Callout tone="info" icon={SHIELD} title={tx("limitTitle")}>
                {tx("limitOther")}
              </Callout>
            )}
          </Section>

          <Section id="c-incident" icon={ALERT} title={tx("secIncident")}>
            <div style={grid}>
              <Field label={tx("incDate")}>
                <Day value={incident.date} onChange={(v) => sub("incident", { date: v })} disabled={ro} />
              </Field>
              <Field label={tx("incTime")}>
                <input type="time" value={incident.time ?? ""} disabled={ro} onChange={(event) => sub("incident", { time: event.target.value })} style={{ ...input, width: "100%" }} />
              </Field>
              <Field label={tx("incPhase")}>
                <Choice value={incident.phase} empty={tx("choose")} options={PHASES.map((k) => ({ value: k, label: tx(`ph_${k}`) }))} onChange={(v) => setDraft((d) => ({ ...d, file: { ...d.file, incident: v ? { ...(d.file.incident ?? {}), phase: v } : omit(d.file.incident, "phase") } }))} disabled={ro} />
              </Field>
              <Field label={tx("incPlace")} full>
                <Text value={incident.place} onChange={(v) => sub("incident", { place: v })} disabled={ro} />
              </Field>
              <Field label={tx("incHow")} full>
                <textarea dir="auto" value={incident.howItHappened ?? ""} disabled={ro} rows={4} onChange={(event) => sub("incident", { howItHappened: event.target.value })} style={{ ...textArea, width: "100%", lineHeight: 1.5 }} />
              </Field>
              <Field label={tx("incDiscovered")}>
                <Day value={incident.discoveredOn} onChange={(v) => sub("incident", { discoveredOn: v })} disabled={ro} />
              </Field>
              <Field label={tx("incVisible")}>
                <YesNo value={incident.visible} onChange={(v) => sub("incident", { visible: v })} disabled={ro} tx={tx} />
              </Field>
              <Field label={tx("incNoticeOn")}>
                <Day value={incident.noticeOn} onChange={(v) => sub("incident", { noticeOn: v })} disabled={ro} />
              </Field>
              <Field label={tx("incNoticeForm")}>
                <Choice value={incident.noticeForm} empty={tx("choose")} options={NOTICE_FORMS.map((k) => ({ value: k, label: tx(`nf_${k}`) }))} onChange={(v) => setDraft((d) => ({ ...d, file: { ...d.file, incident: v ? { ...(d.file.incident ?? {}), noticeForm: v } : omit(d.file.incident, "noticeForm") } }))} disabled={ro} />
              </Field>
              <Field label={tx("incReservation")}>
                <YesNo value={incident.reservationOnReceipt} onChange={(v) => sub("incident", { reservationOnReceipt: v })} disabled={ro} tx={tx} />
              </Field>
              {incident.reservationOnReceipt ? (
                <Field label={tx("incReservationText")} full>
                  <Text value={incident.reservationText} onChange={(v) => sub("incident", { reservationText: v })} disabled={ro} />
                </Field>
              ) : null}
            </div>
            <Callout
              tone={noticeTone[assessment.noticeStatus]}
              icon={CLOCK}
              title={
                <>
                  {tx("deadlineTitle")}: {tx(`ns_${assessment.noticeStatus}`)}
                  {assessment.noticeDeadline ? ` · ${tx("deadlineBy", { d: day(assessment.noticeDeadline) })}` : ""}
                </>
              }
            >
              {assessment.noticeStatus === "unknown" ? tx("deadlineNeeds") : tx("deadlineRule")}
            </Callout>
          </Section>

          <Section id="c-police" icon={POLICE} title={tx("secPolice")}>
            <div style={grid}>
              <Field label={tx("policeInvolved")}>
                <YesNo value={police.involved} onChange={(v) => sub("police", { involved: v })} disabled={ro} tx={tx} />
              </Field>
              {police.involved ? (
                <>
                  <Field label={tx("policeStation")}>
                    <Text value={police.station} onChange={(v) => sub("police", { station: v })} disabled={ro} />
                  </Field>
                  <Field label={tx("policeFile")}>
                    <Text value={police.fileNumber} onChange={(v) => sub("police", { fileNumber: v })} disabled={ro} ltr />
                  </Field>
                </>
              ) : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <b style={{ fontSize: 12.5, fontWeight: 650 }}>{tx("witnesses")}</b>
              {witnesses.length === 0 ? <p style={{ fontSize: 12, color: "#686c65" }}>{tx("noWitnesses")}</p> : null}
              {witnesses.map((w, index) => (
                <div key={index} data-witness={index} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1.3fr) auto", gap: 8, alignItems: "center" }}>
                  <Text label={tx("witnessName")} placeholder={tx("witnessName")} value={w.name} onChange={(v) => setFile({ witnesses: witnesses.map((x, j) => (j === index ? { ...x, name: v } : x)) })} disabled={ro} />
                  <Text label={tx("witnessContact")} placeholder={tx("witnessContact")} value={w.contact} onChange={(v) => setFile({ witnesses: witnesses.map((x, j) => (j === index ? { ...x, contact: v } : x)) })} disabled={ro} />
                  {canWrite ? (
                    <button type="button" aria-label={tx("remove")} onClick={() => setFile({ witnesses: witnesses.filter((_, j) => j !== index) })} style={{ width: 34, height: 34, border: 0, borderRadius: 6, background: "transparent", color: "#686c65", display: "grid", placeItems: "center" }}>
                      <Icon d={ICONS.close} size={14} width={2} />
                    </button>
                  ) : null}
                </div>
              ))}
              {canWrite && witnesses.length < 10 ? (
                <button type="button" onClick={() => setFile({ witnesses: [...witnesses, { name: "" }] })} style={{ ...button, alignSelf: "flex-start", minHeight: 34 }}>
                  <Icon d={ICONS.plus} size={13} width={2.2} />
                  {tx("addWitness")}
                </button>
              ) : null}
            </div>
          </Section>

          <Section
            id="c-persons"
            icon={ICONS.customer}
            title={tx("secPersons")}
            aside={
              canWrite && claim.orderId ? (
                <button
                  type="button"
                  style={{ ...button, minHeight: 32, fontSize: 11.5 }}
                  onClick={() =>
                    sub("claimant", {
                      ...(claim.customerName ? { name: claim.customerName } : {}),
                      ...(claim.customerEmail ? { email: claim.customerEmail } : {}),
                      ...(claim.customerPhone ? { phone: claim.customerPhone } : {}),
                      ...(claim.orderDestination && !claimant.address ? { address: claim.orderDestination } : {}),
                    })
                  }
                >
                  {tx("fillFromOrder")}
                </button>
              ) : undefined
            }
          >
            <b style={{ fontSize: 12.5, fontWeight: 650 }}>{tx("claimant")}</b>
            <div style={grid}>
              <Field label={tx("claimantName")}>
                <Text value={claimant.name} onChange={(v) => sub("claimant", { name: v })} disabled={ro} />
              </Field>
              <Field label={tx("phone")}>
                <Text value={claimant.phone} onChange={(v) => sub("claimant", { phone: v })} disabled={ro} ltr />
              </Field>
              <Field label={tx("email")}>
                <Text value={claimant.email} onChange={(v) => sub("claimant", { email: v })} disabled={ro} ltr />
              </Field>
              <Field label={tx("address")} full>
                <Text value={claimant.address} onChange={(v) => sub("claimant", { address: v })} disabled={ro} />
              </Field>
              <Field label={tx("iban")}>
                <Text value={claimant.iban} onChange={(v) => sub("claimant", { iban: v.toUpperCase() })} disabled={ro} ltr />
              </Field>
              <Field label={tx("accountHolder")}>
                <Text value={claimant.accountHolder} onChange={(v) => sub("claimant", { accountHolder: v })} disabled={ro} />
              </Field>
              <Field label={tx("vat")} hint={tx("vatHint")}>
                <YesNo value={claimant.vatDeductible} onChange={(v) => sub("claimant", { vatDeductible: v })} disabled={ro} tx={tx} />
              </Field>
            </div>
            <b style={{ fontSize: 12.5, fontWeight: 650, marginTop: 6 }}>{tx("crew")}</b>
            <div style={grid}>
              <Field label={tx("crewNames")} full>
                <Text value={crew.names} onChange={(v) => sub("crew", { names: v })} disabled={ro} />
              </Field>
              <Field label={tx("teamLead")}>
                <Text value={crew.teamLead} onChange={(v) => sub("crew", { teamLead: v })} disabled={ro} />
              </Field>
              <Field label={tx("causedBy")}>
                <Text value={crew.causedBy} onChange={(v) => sub("crew", { causedBy: v })} disabled={ro} />
              </Field>
              <Field label={tx("plate")}>
                <Text value={crew.vehiclePlate} onChange={(v) => sub("crew", { vehiclePlate: v.toUpperCase() })} disabled={ro} ltr />
              </Field>
            </div>
          </Section>

          <Section id="c-items" icon={BOX} title={tx("secItems")}>
            <p style={{ fontSize: 12, color: "#686c65", lineHeight: 1.5 }}>{tx("itRule")}</p>
            {items.length === 0 ? <p style={{ fontSize: 12.5, color: "#686c65", padding: "6px 0" }}>{tx("itNone")}</p> : null}
            {items.map((it, index) => (
              <div key={it.id} data-item={index} style={{ border: "1px solid #e8eae4", borderRadius: 10, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ width: 26, height: 26, borderRadius: 7, background: "#f3f4f1", color: "#4a514d", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700, flex: "none" }}>{index + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text label={tx("itName")} placeholder={tx("itName")} value={it.name} onChange={(v) => setItem(it.id, { name: v })} disabled={ro} />
                  </div>
                  <b style={{ fontSize: 13.5, fontWeight: 700, fontVariantNumeric: "tabular-nums", minWidth: 90, textAlign: "end" }}>
                    <bdi>{money(damageItemAmount(it))}</bdi>
                  </b>
                  {canWrite ? (
                    <button type="button" aria-label={tx("remove")} onClick={() => setFile({ items: items.filter((x) => x.id !== it.id) })} style={{ width: 32, height: 32, border: 0, borderRadius: 6, background: "transparent", color: "#686c65", display: "grid", placeItems: "center", flex: "none" }}>
                      <Icon d={TRASH} size={15} width={2} />
                    </button>
                  ) : null}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", gap: 10 }}>
                  <Field label={tx("itMake")}>
                    <Text value={it.makeModel} onChange={(v) => setItem(it.id, { makeModel: v })} disabled={ro} />
                  </Field>
                  <Field label={tx("itYear")}>
                    <Text value={it.purchaseYear} onChange={(v) => setItem(it.id, { purchaseYear: v.slice(0, 10) })} disabled={ro} ltr />
                  </Field>
                  <Field label={tx("itPrice")}>
                    <Amount value={it.purchasePrice} onChange={(v) => setItem(it.id, { purchasePrice: v })} disabled={ro} onBad={markBad(`${it.id}-price`)} />
                  </Field>
                  <Field label={tx("itRepairable")}>
                    <YesNo value={it.repairable} onChange={(v) => setItem(it.id, { repairable: v })} disabled={ro} tx={tx} />
                  </Field>
                  <Field label={tx("itRepair")}>
                    <Amount value={it.repairCost} onChange={(v) => setItem(it.id, { repairCost: v })} disabled={ro} onBad={markBad(`${it.id}-repair`)} />
                  </Field>
                  <Field label={tx("itReplace")}>
                    <Amount value={it.replacementValue} onChange={(v) => setItem(it.id, { replacementValue: v })} disabled={ro} onBad={markBad(`${it.id}-replace`)} />
                  </Field>
                  <Field label={tx("itCurrent")}>
                    <Amount value={it.currentValue} onChange={(v) => setItem(it.id, { currentValue: v })} disabled={ro} onBad={markBad(`${it.id}-current`)} />
                  </Field>
                  <Field label={tx("itClaimed")}>
                    <Amount value={it.claimed} placeholder={tx("itClaimedAuto", { sum: money(damageItemAmount({ ...it, claimed: null })) })} onChange={(v) => setItem(it.id, { claimed: v })} disabled={ro} onBad={markBad(`${it.id}-claimed`)} />
                  </Field>
                  <Field label={tx("itDamage")} full>
                    <Text value={it.damage} onChange={(v) => setItem(it.id, { damage: v })} disabled={ro} />
                  </Field>
                </div>
              </div>
            ))}
            {canWrite && items.length < 100 ? (
              <button type="button" onClick={() => setFile({ items: [...items, { id: newItemId(), name: "" }] })} style={{ ...button, alignSelf: "flex-start" }}>
                <Icon d={ICONS.plus} size={13} width={2.2} />
                {tx("itAdd")}
              </button>
            ) : null}
            {items.length ? (
              <div style={{ borderTop: "1px solid #eef0ea", paddingTop: 12, display: "flex", flexDirection: "column", gap: 6, maxWidth: 420, marginInlineStart: "auto", width: "100%" }}>
                <Row label={tx("itTotal")} value={<bdi>{money(assessment.itemsTotal)}</bdi>} strong />
                {assessment.liabilityLimit !== null ? <Row label={tx("limitTitle")} value={<bdi>{money(assessment.liabilityLimit)}</bdi>} /> : null}
                {assessment.claimable !== null ? <Row label={tx("itClaimable")} value={<bdi>{money(assessment.claimable)}</bdi>} strong tone={over ? "#7a5a00" : "#2f7a4f"} /> : null}
              </div>
            ) : null}
          </Section>

          <Section id="c-docs" icon={ICONS.files} title={tx("secDocs")} aside={<span style={{ fontSize: 12, fontWeight: 650, color: assessment.missing.length ? "#b7122b" : "#2f7a4f" }}>{tx("docsOf", { n: requiredDone, m: assessment.required.length })}</span>}>
            <CaseDocuments
              claim={claim}
              required={assessment.required}
              onFile={file.documents ?? {}}
              canWrite={canWrite}
              tx={tx}
              loc={loc}
              onToggle={(key: DamageDocument, value) => setFile({ documents: { ...(file.documents ?? {}), [key]: value } })}
              onClaim={onClaim}
              onRemovePhoto={(url) => void removePhoto(url)}
            />
          </Section>

          <Section id="c-payout" icon={ICONS.price} title={tx("secPayout")}>
            <div style={grid}>
              <Field label={tx("claimedAmt")} hint={items.length ? tx("claimedAuto", { sum: money(assessment.itemsTotal) }) : undefined}>
                {items.length ? (
                  <input dir="ltr" value={shown(assessment.itemsTotal)} disabled style={{ ...input, width: "100%", textAlign: "end", background: "#f7f8f5" }} />
                ) : (
                  <Amount value={draft.claimedAmount} onChange={(v) => set({ claimedAmount: v })} disabled={ro} onBad={markBad("claimed")} />
                )}
              </Field>
              <Field label={tx("approvedAmt")}>
                <Amount value={draft.approvedAmount} onChange={(v) => set({ approvedAmount: v })} disabled={ro} onBad={markBad("approved")} />
              </Field>
              <Field label={tx("deductible")}>
                <Amount value={payout.deductible} onChange={(v) => sub("payout", { deductible: v })} disabled={ro} onBad={markBad("deductible")} />
              </Field>
              <Field label={tx("insurerPaid")}>
                <Amount value={payout.insurerPaid} onChange={(v) => sub("payout", { insurerPaid: v })} disabled={ro} onBad={markBad("insurerPaid")} />
              </Field>
              <Field label={tx("insurerPaidOn")}>
                <Day value={payout.insurerPaidOn} onChange={(v) => sub("payout", { insurerPaidOn: v })} disabled={ro} />
              </Field>
              <Field label={tx("companyPaid")}>
                <Amount value={payout.companyPaid} onChange={(v) => sub("payout", { companyPaid: v })} disabled={ro} onBad={markBad("companyPaid")} />
              </Field>
              <Field label={tx("customerPaidOn")}>
                <Day value={payout.customerPaidOn} onChange={(v) => sub("payout", { customerPaidOn: v })} disabled={ro} />
              </Field>
              <Field label={tx("payMethod")}>
                <Text value={payout.method} onChange={(v) => sub("payout", { method: v })} disabled={ro} />
              </Field>
            </div>
          </Section>

          <Section id="c-notes" icon={NOTE} title={tx("secNotes")}>
            {canWrite ? (
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  dir="auto"
                  value={note}
                  disabled={noting}
                  placeholder={tx("notePh")}
                  onChange={(event) => setNote(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void addNote();
                  }}
                  style={{ ...input, flex: 1 }}
                />
                <button type="button" disabled={noting || !note.trim()} onClick={() => void addNote()} style={button}>
                  <Icon d={ICONS.plus} size={13} width={2.2} />
                </button>
              </div>
            ) : null}
            {claim.notes.length === 0 ? <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx("noNotes")}</p> : null}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[...claim.notes].reverse().map((n, i) => (
                <div key={`${n.at}-${i}`} style={{ display: "flex", gap: 12, fontSize: 12.5, lineHeight: 1.5, paddingBottom: 10, borderBottom: "1px solid #f1f2ee" }}>
                  <small style={{ flex: "none", width: 96, color: "#686c65", fontSize: 11, paddingTop: 2 }}>
                    {new Date(n.at).toLocaleString(loc, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    {n.by ? <div>{n.by}</div> : null}
                  </small>
                  <div dir="auto" style={{ color: "#252b28", whiteSpace: "pre-wrap", minWidth: 0, overflowWrap: "anywhere", textAlign: "start" }}>
                    {n.text}
                  </div>
                </div>
              ))}
            </div>
          </Section>
        </div>

        <aside className="c-aside" style={{ position: "sticky", top: 88, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
            <b style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("summary")}</b>
            <Row label={tx("sumClaimed")} value={<bdi>{money(claimedTotal)}</bdi>} strong />
            {assessment.liabilityLimit !== null ? <Row label={tx("sumLimit")} value={<bdi>{money(assessment.liabilityLimit)}</bdi>} /> : null}
            {assessment.claimable !== null && items.length ? <Row label={tx("sumClaimable")} value={<bdi>{money(assessment.claimable)}</bdi>} tone={over ? "#7a5a00" : "#2f7a4f"} /> : null}
            {draft.approvedAmount !== null ? <Row label={tx("approved")} value={<bdi>{money(draft.approvedAmount)}</bdi>} /> : null}
            {assessment.paidTotal > 0 ? <Row label={tx("sumPaid")} value={<bdi>{money(assessment.paidTotal)}</bdi>} /> : null}
            <div style={{ borderTop: "1px solid #eef0ea", margin: "2px 0" }} />
            <Row
              label={tx("sumDeadline")}
              value={
                <span style={{ color: { ok: "#2f7a4f", bad: "#b7122b", warn: "#7a5a00", info: "#686c65" }[noticeTone[assessment.noticeStatus]], fontWeight: 650 }}>
                  {tx(`ns_${assessment.noticeStatus}`)}
                  {assessment.noticeDeadline ? <div style={{ fontSize: 11, fontWeight: 500, color: "#686c65" }}>{tx("deadlineBy", { d: day(assessment.noticeDeadline) })}</div> : null}
                </span>
              }
            />
            <Row label={tx("sumDocs")} value={<span style={{ color: assessment.missing.length ? "#b7122b" : "#2f7a4f", fontWeight: 650 }}>{tx("docsOf", { n: requiredDone, m: assessment.required.length })}</span>} />
            {assessment.missing.length ? (
              <div data-missing style={{ fontSize: 11.5, color: "#686c65", lineHeight: 1.6 }}>
                {tx("stillMissing")}
                <ul style={{ margin: "4px 0 0", paddingInlineStart: 18, color: "#b7122b" }}>
                  {assessment.missing.map((key) => (
                    <li key={key}>
                      <a href="#c-docs" style={{ color: "inherit" }}>
                        {tx(`doc_${key}`)}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: "#2f7a4f" }}>{tx("allDocs")}</div>
            )}
          </div>

          {canWrite ? (
            <div style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 600, color: dirty ? "#7a5a00" : "#2f7a4f" }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: dirty ? "#e0a800" : "#3f9a68" }} />
                {dirty ? tx("unsaved") : tx("allSaved")}
              </span>
              <button type="button" className="a-btn" disabled={!dirty || saving} onClick={() => void save()} style={{ justifyContent: "center", minHeight: 42, borderRadius: 8 }}>
                {saving ? tx("saving") : tx("save")}
              </button>
              {dirty ? (
                <button type="button" onClick={discard} style={{ ...button, justifyContent: "center", color: "#686c65" }}>
                  {tx("discard")}
                </button>
              ) : null}
            </div>
          ) : null}

          <div style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
            <button type="button" disabled={dirty || downloading} onClick={() => void download()} style={{ ...button, justifyContent: "center", minHeight: 42 }}>
              {downloading ? <span className="a-spin" style={{ borderColor: "#cfd3cb", borderTopColor: "#686c65" }} /> : <Icon d={DOWNLOAD} size={15} width={2} />}
              {tx("report")}
            </button>
            <small style={{ fontSize: 11, color: dirty ? "#7a5a00" : "#686c65", lineHeight: 1.5 }}>{dirty ? tx("reportSaveFirst") : tx("reportHint")}</small>
            {canWrite ? (
              <button type="button" disabled={deleting} onClick={() => void remove()} style={{ ...button, justifyContent: "center", color: "#b7122b", borderColor: "#f0c4cc", marginTop: 4 }}>
                <Icon d={TRASH} size={14} width={2} />
                {tx("deleteCase")}
              </button>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  );
}

function omit<T extends object, K extends keyof T>(value: T | undefined, key: K): Omit<T, K> {
  const copy = { ...(value ?? ({} as T)) };
  delete copy[key];
  return copy;
}
