import { percentOf } from "@mon/core";
import type { CSSProperties, ReactNode } from "react";

export type Status = "request" | "visit" | "sent" | "accepted" | "declined";
export type Source = "website" | "phone" | "team";
export type CustomerType = "private" | "business";
export type FileKind = "company" | "attachment";
/** As stored: "photo" is the customer's own, shown on its own, never sent back. */
export type StoredFileKind = FileKind | "photo";

export interface QuoteFile {
  id: string;
  kind: FileKind;
  name: string;
  contentType: string;
  bytes: number;
  createdAt: string;
}

export interface Line {
  description: string;
  qty: number;
  unitNet: number;
  service?: string | null;
}

export interface Quote {
  id: string;
  number: string;
  status: Status;
  source: Source;
  customerType: CustomerType;
  customerName: string;
  customerFirstName?: string | null;
  customerLastName?: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  company: string | null;
  address: string | null;
  service: string | null;
  /** The customer's number for a website request (ANF-…), shared by its jobs. */
  requestReference?: string | null;
  needs: string | null;
  booking: Record<string, unknown> | null;
  visitDate: string | null;
  visitTime: string | null;
  visitBy: string | null;
  visitNote: string | null;
  lines: Line[];
  legacyVat: boolean;
  vatRate: string;
  validUntil: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  /** The customer cancelled the request in their account (status "declined"). */
  withdrawnAt?: string | null;
  withdrawReason?: string | null;
  orderId: string | null;
  leadId: string | null;
  createdAt: string;
  order: { id: string; reference: string } | null;
  lead: { id: string; kind: string } | null;
  files: QuoteFile[];
}

export interface Company {
  name: string;
  legalForm: string;
  address: string;
  email: string;
  phone: string;
  website: string;
  register: string;
  vatId: string;
  taxNumber: string;
  managingDirector: string;
  iban: string;
  bic: string;
  bank: string;
  logo: string;
}

export type LineDraft = { description: string; price: string; service: string | null };

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const netOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.qty * line.unitNet, 0);
export function grossFromNet(net: number, vat: number, legacy = false): number {
  if (legacy) return r2(r2(net) * (1 + vat / 100));
  const netC = Math.round(net * 100);
  return (netC + percentOf(netC, vat)) / 100;
}
export const grossOf = (lines: Line[], vat: number, legacy = false) => grossFromNet(netOf(lines), vat, legacy);
export const vatOf = (q: Quote) => Number.parseFloat(q.vatRate) || 0;

export function parseNum(value: string): number {
  // Copied dashboard totals can include direction isolates, a minus sign,
  // and both grouping and decimal separators. Keep ungrouped quantities precise.
  let s = value.replace(/[\s€\u061c\u200e\u200f\u2066-\u2069]/g, "").replace(/^−/, "-");
  if (s.includes(",")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  }
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

export const linesOf = (q: Quote): LineDraft[] => q.lines.map((l) => ({ description: l.description, price: String(r2(l.qty * l.unitNet)), service: l.service ?? null }));
export const parseLines = (lines: LineDraft[], saved: Line[] = []): Line[] =>
  lines.map((line, i) => {
    // Older offers can carry a quantity and a unit price. Merely opening
    // the editor or changing a label must not flatten them to a rounded sum.
    const original = saved[i];
    const description = line.description.trim();
    if (original && (original.service ?? null) === line.service && line.price === String(r2(original.qty * original.unitNet))) {
      return { ...original, description };
    }
    return { description, qty: 1, unitNet: parseNum(line.price), service: line.service };
  });

export const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, boxShadow: "0 12px 36px #202a2308" };
export const fieldLabel: CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65" };
export const input: CSSProperties = { height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28", minWidth: 0 };
export const selectStyle: CSSProperties = { height: 38, padding: "0 8px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28", minWidth: 0 };
export const button: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 14px", whiteSpace: "nowrap", flex: "none", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600 };
export const textArea: CSSProperties = { padding: "10px 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28", resize: "vertical", fontFamily: "inherit" };

export function Icon({ d, size, width }: { d: string; size: number; width: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function Sum({ label, value, strong }: { label: ReactNode; value: string; strong?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, ...(strong ? { fontSize: 15, fontWeight: 700, color: "#252b28" } : { color: "#4a514d" }) }}>
      <span>{label}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>
        <bdi>{value}</bdi>
      </span>
    </div>
  );
}

export function Section({ id, icon, title, aside, children }: { id: string; icon: string; title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} style={{ ...card, padding: 0, scrollMarginTop: 90 }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "16px 22px", borderBottom: "1px solid #eef0ea", flexWrap: "wrap" }}>
        <h2 style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, fontWeight: 650, margin: 0 }}>
          <span style={{ width: 30, height: 30, borderRadius: 8, background: "#fff1f3", color: "#d71635", display: "grid", placeItems: "center", flex: "none" }}>
            <Icon d={icon} size={16} width={2} />
          </span>
          {title}
        </h2>
        {aside}
      </header>
      <div style={{ padding: "18px 22px 22px", display: "flex", flexDirection: "column", gap: 14 }}>{children}</div>
    </section>
  );
}

export const ICONS = {
  customer: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  company: "M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1",
  pin: "M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  services: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  visit: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  price: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  files: "M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48",
  doc: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13h6M9 17h4",
  sheet: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8M12 11v8",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  back: "M15 18l-6-6 6-6",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35",
  map: "M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4zM8 2v16M16 6v16",
} as const;
