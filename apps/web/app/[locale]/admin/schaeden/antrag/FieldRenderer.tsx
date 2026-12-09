"use client";

import { insurance } from "@mon/core";
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { fetchSigned, saveBlob } from "@/app/components/admin/office-files";
import { useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";

import { issueKey, newRowId, type ListKey } from "./antrag-types";
import { TEXT, type Tx } from "./antrag-text";
import { CheckboxControl, CountryControl, DateControl, DecimalControl, FieldShell, LongTextControl, MoneyControl, MultiSelectControl, NumberControl, SelectControl, TextControl, YesNoControl } from "./controls";
import { fieldText } from "./display";
import { FileControl, SignaturePad } from "./FileControl";
import { useWizard } from "./wizard-context";

type Field = insurance.InsuranceField;
type Part = insurance.InsurancePart;
type Value = insurance.FieldValue | undefined;

export interface Scope {
  list: ListKey;
  rowId: string;
}

const FORMAT_TEXT: Partial<Record<string, keyof typeof TEXT>> = {
  eur: "f_eur",
  percent: "f_percent",
  date: "f_date",
  zip: "f_zip",
  iban: "f_iban",
  email: "f_email",
  url: "f_url",
  phone: "f_phone",
  number: "f_number",
  year: "f_year",
  multiselect: "f_exclusive",
};

export function issueText(tx: Tx, issue: insurance.InsuranceIssue, type: string): string {
  if (issue.code === "required") return tx("required");
  if (issue.code === "rows") return tx("rowsRequired");
  if (issue.code === "total") return tx("totalWrong");
  return tx(FORMAT_TEXT[type] ?? "f_other");
}

const WIDE_TYPES = new Set<insurance.FieldType>(["longtext", "multiselect", "files", "group", "split", "list", "summary", "generated", "signature"]);

export function isWide(field: Field): boolean {
  if (WIDE_TYPES.has(field.type)) return field.type !== "group" || (field.parts?.length ?? 0) > 1;
  if (field.type === "select") return (field.options?.length ?? 0) > 2 && (field.options?.length ?? 0) <= 4;
  return field.type === "yesno" && (field.parts?.length ?? 0) > 0;
}

function ProductTag({ products, active }: { products: readonly insurance.InsuranceProduct[]; active: boolean }) {
  const tx = useText(TEXT);
  const w = useWizard();
  const names = products.map((product) => insurance.PRODUCT_OPTIONS.find((option) => option.key === product)?.label[w.locale] ?? product).join(" · ");
  return (
    <span style={{ padding: "2px 8px", borderRadius: 999, background: active ? "#fff4d6" : "#f1f2ee", color: active ? "#7a5a00" : "#737870", fontSize: 10.5, fontWeight: 650 }}>
      {tx("onlyFor", { products: names })}
    </span>
  );
}

function useRowContext(scope: Scope | undefined) {
  const w = useWizard();
  const base = insurance.contextOf(w.state);
  if (!scope) return { ctx: base, row: undefined };
  const row = w.draft.lists[scope.list].find((item) => item.id === scope.rowId);
  return { ctx: row ? insurance.rowContext(base, insurance.listDef(scope.list), row) : base, row };
}

export function FieldRenderer({ field, scope, compact }: { field: Field; scope?: Scope; compact?: boolean }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const id = useId();
  const locale = w.locale;
  const { ctx, row } = useRowContext(scope);
  if (!insurance.fieldVisible(field, ctx)) return null;

  const value: Value = scope ? row?.data[field.key] : w.draft.answers[field.key];
  const set = (next: insurance.FieldValue) => (scope ? w.setRowValue(scope.list, scope.rowId, field.key, next) : w.setAnswer(field.key, next));
  const required = insurance.fieldRequired(field, ctx);
  const disabled = w.readOnly;
  const issues = w.showErrors ? (w.issues.get(issueKey(scope?.list, scope?.rowId, field.key)) ?? []) : [];
  const own = issues.find((issue) => !issue.part);
  const typeForIssue = field.type === "split" ? (field.unit ?? "percent") : field.type;
  const error = own ? issueText(tx, own, typeForIssue) : null;
  const partError = (part: Part) => {
    const found = issues.find((issue) => issue.part === part.key);
    return found ? issueText(tx, found, part.type) : null;
  };
  const sectionId = scope ? undefined : insurance.sectionOfField(field.key);
  const section = sectionId ? insurance.INSURANCE_SECTIONS.find((item) => item.id === sectionId) : undefined;
  const tag = field.products && section && !section.show && !compact ? <ProductTag products={field.products} active={insurance.productApplies(field, ctx)} /> : null;
  const german = compact || (locale === "de" && field.german === field.label.de) ? undefined : field.german;
  const shell = (children: ReactNode, wide = isWide(field), htmlFor?: string) => (
    <FieldShell label={field.label[locale]} german={german} required={required} error={error} hint={field.hint?.[locale]} tag={tag} htmlFor={htmlFor} wide={wide && !compact} bare={compact}>
      {children}
    </FieldShell>
  );
  const text = insurance.textOf(value as insurance.PartValue);

  switch (field.type) {
    case "list":
      return shell(<RepeatableTable field={field} />, true);
    case "split":
      return shell(<SplitField field={field} value={value} set={set} scope={scope} partError={(key) => partError({ key, type: field.unit ?? "percent", label: field.label })} />, true);
    case "summary":
      return shell(<ClaimsSummary />, true);
    case "generated":
      return shell(<VehicleListDownload />, true);
    case "signature":
      return shell(<SignatureField field={field} value={value} set={set} partError={partError} />, true);
    case "checkbox":
      return (
        <FieldShell label={field.label[locale]} error={error} wide={!compact} bare>
          <CheckboxControl
            id={id}
            value={value === true}
            onChange={set}
            disabled={disabled}
            invalid={!!error}
            label={
              <>
                {field.label[locale]}
                {required ? <span aria-hidden="true" style={{ color: "#d71635", marginInlineStart: 3 }}>*</span> : null}
              </>
            }
            german={german}
          />
        </FieldShell>
      );
    case "yesno": {
      const answer = insurance.answerOf(value as insurance.FieldValue);
      const group = insurance.isGroup(value as insurance.FieldValue) ? (value as insurance.GroupValue) : {};
      const details = answer === "yes" ? (field.parts ?? []).filter((part) => insurance.partVisible(part, value as insurance.FieldValue)) : [];
      return shell(
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <YesNoControl id={id} value={answer} onChange={(next) => set({ ...group, answer: next })} disabled={disabled} invalid={!!error} yes={tx("yes")} no={tx("no")} />
          {details.length ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))", gap: 12, padding: "12px 14px", borderInlineStart: "3px solid #252b28", borderRadius: 6, background: "#f7f8f5" }}>
              {details.map((part) => (
                <PartRenderer key={part.key} field={field} part={part} value={value} set={set} scope={scope} required={!part.optional} error={partError(part)} />
              ))}
            </div>
          ) : null}
        </div>,
        isWide(field),
        id,
      );
    }
    case "group": {
      const parts = (field.parts ?? []).filter((part) => insurance.partVisible(part, value as insurance.FieldValue));
      return shell(
        <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${parts.length > 3 ? 170 : 220}px), 1fr))`, gap: 12 }}>
          {parts.map((part) => (
            <PartRenderer key={part.key} field={field} part={part} value={value} set={set} scope={scope} required={required && !part.optional && !field.oneOf} error={partError(part)} />
          ))}
        </div>,
      );
    }
    case "files":
      return shell(<FileControl field={field.key} list={scope?.list} row={scope?.rowId} invalid={!!error} />);
    case "multiselect":
      return shell(<MultiSelectControl id={id} value={insurance.listOf(value as insurance.PartValue)} onChange={(next) => set([...next])} disabled={disabled} invalid={!!error} options={field.options ?? []} locale={locale} />);
    default:
      return shell(<ScalarInput id={id} type={field.type} value={text} onChange={set} disabled={disabled} invalid={!!error} options={field.options} suffix={field.suffix} />, isWide(field), id);
  }
}

function ScalarInput({
  id,
  type,
  value,
  onChange,
  disabled,
  invalid,
  options,
  suffix,
}: {
  id: string;
  type: insurance.PartType | insurance.FieldType;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  invalid: boolean;
  options?: readonly insurance.InsuranceOption[] | undefined;
  suffix?: string | undefined;
}) {
  const w = useWizard();
  const tx = useText(TEXT);
  const common = { id, value, onChange, disabled, invalid };
  switch (type) {
    case "longtext":
      return <LongTextControl {...common} />;
    case "number":
      return <NumberControl {...common} suffix={suffix} />;
    case "year":
      return <NumberControl {...common} maxLength={4} />;
    case "zip":
      return <NumberControl {...common} maxLength={5} />;
    case "eur":
      return <MoneyControl {...common} />;
    case "percent":
      return <DecimalControl {...common} />;
    case "date":
      return <DateControl {...common} locale={w.locale} />;
    case "email":
      return <TextControl {...common} type="email" ltr />;
    case "phone":
      return <TextControl {...common} type="tel" ltr />;
    case "url":
      return <TextControl {...common} type="url" ltr placeholder="https://" />;
    case "iban":
      return <TextControl {...common} onChange={(next) => onChange(next.toUpperCase())} ltr placeholder="DE00 0000 0000 0000 0000 00" />;
    case "country":
      return <CountryControl {...common} locale={w.locale} placeholder={tx("choose")} />;
    case "select":
      return <SelectControl {...common} options={options ?? []} locale={w.locale} placeholder={tx("choose")} />;
    case "yesno":
      return <YesNoControl {...common} yes={tx("yes")} no={tx("no")} />;
    default:
      return <TextControl {...common} />;
  }
}

function PartRenderer({ field, part, value, set, scope, required, error }: { field: Field; part: Part; value: Value; set: (value: insurance.FieldValue) => void; scope?: Scope | undefined; required: boolean; error: string | null }) {
  const w = useWizard();
  const id = useId();
  const group = insurance.isGroup(value as insurance.FieldValue) ? (value as insurance.GroupValue) : {};
  const partValue = group[part.key];
  const setPart = (next: insurance.PartValue) => set({ ...group, [part.key]: next });
  const label = part.label[w.locale];

  if (part.type === "checkbox") {
    return (
      <FieldShell label={label} error={error} bare>
        <CheckboxControl id={id} value={partValue === true} onChange={setPart} disabled={w.readOnly} invalid={!!error} label={label} />
      </FieldShell>
    );
  }
  let control: ReactNode;
  if (part.type === "files") control = <FileControl field={insurance.fileKey(field.key, part.key)} list={scope?.list} row={scope?.rowId} invalid={!!error} />;
  else if (part.type === "multiselect") control = <MultiSelectControl id={id} value={insurance.listOf(partValue)} onChange={(next) => setPart([...next])} disabled={w.readOnly} invalid={!!error} options={part.options ?? []} locale={w.locale} />;
  else control = <ScalarInput id={id} type={part.type} value={insurance.textOf(partValue)} onChange={setPart} disabled={w.readOnly} invalid={!!error} options={part.options} suffix={part.unit} />;
  const wide = part.type === "files" || part.type === "multiselect" || part.type === "longtext";
  return (
    <FieldShell label={label} required={required} error={error} htmlFor={id} wide={wide}>
      {control}
    </FieldShell>
  );
}

function SplitField({ field, value, set, scope, partError }: { field: Field; value: Value; set: (value: insurance.FieldValue) => void; scope?: Scope | undefined; partError: (key: string) => string | null }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const { ctx } = useRowContext(scope);
  const options = insurance.splitOptions(field, ctx);
  const group = insurance.isGroup(value as insurance.FieldValue) ? (value as insurance.GroupValue) : {};
  const unit = field.unit ?? "percent";
  if (!options.length) return <span style={{ fontSize: 12.5, color: "#737870" }}>{tx("servicesFirst")}</span>;
  const total = options.reduce((sum, option) => sum + (Number.parseFloat(insurance.textOf(group[option.key])) || 0), 0);
  const rounded = Math.round(total * 100) / 100;
  const diff = Math.round((100 - rounded) * 100) / 100;
  const ok = !field.total100 || Math.abs(diff) < 0.001;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))", gap: "8px 16px" }}>
        {options.map((option) => {
          const error = partError(option.key);
          const props = { value: insurance.textOf(group[option.key]), onChange: (next: string) => set({ ...group, [option.key]: next }), disabled: w.readOnly, invalid: !!error };
          return (
            <label key={option.key} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 130px", alignItems: "center", gap: 10, padding: "6px 10px", border: `1px solid ${error ? "#d71635" : "#eef0ea"}`, borderRadius: 8, background: "#ffffff" }}>
              <span style={{ fontSize: 12.5, color: "#252b28", lineHeight: 1.35 }}>{option.label[w.locale]}</span>
              {unit === "eur" ? <MoneyControl {...props} /> : unit === "number" ? <NumberControl {...props} /> : <DecimalControl {...props} />}
            </label>
          );
        })}
      </div>
      {unit === "percent" ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, height: 8, borderRadius: 999, background: "#eef0ea", overflow: "hidden" }}>
            <div style={{ width: `${Math.min(100, Math.max(0, rounded))}%`, height: "100%", background: ok ? "#2f7a4f" : rounded > 100 ? "#d71635" : "#e0b100", transition: "width .2s" }} />
          </div>
          <b style={{ fontSize: 12.5, color: ok ? "#2f7a4f" : "#b7122b", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            {tx("total", { n: insurance.formatDecimal(String(rounded)) })}
            {field.total100 && !ok ? ` · ${diff > 0 ? tx("totalLeft", { n: insurance.formatDecimal(String(diff)) }) : tx("totalOver", { n: insurance.formatDecimal(String(-diff)) })}` : ""}
          </b>
        </div>
      ) : (
        <small style={{ fontSize: 12, color: "#4a514d", fontWeight: 600 }}>{tx("sum", { n: unit === "eur" ? insurance.formatEuro(total) : String(rounded) })}</small>
      )}
    </div>
  );
}

function SignatureField({ field, value, set, partError }: { field: Field; value: Value; set: (value: insurance.FieldValue) => void; partError: (part: Part) => string | null }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const parts = field.parts ?? [];
  const textParts = parts.filter((part) => part.type !== "files");
  const drawn = parts.find((part) => part.key === "drawn");
  const stamp = parts.find((part) => part.key === "stamp");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
        {textParts.map((part) => (
          <PartRenderer key={part.key} field={field} part={part} value={value} set={set} required={!part.optional} error={partError(part)} />
        ))}
      </div>
      {drawn ? (
        <FieldShell label={drawn.label[w.locale]} required error={partError(drawn)}>
          <SignaturePad field={insurance.fileKey(field.key, drawn.key)} />
        </FieldShell>
      ) : null}
      {stamp ? (
        <FieldShell label={stamp.label[w.locale]} hint={tx("stampHint")}>
          <FileControl field={insurance.fileKey(field.key, stamp.key)} accept=".jpg,.jpeg,.png,image/jpeg,image/png" />
        </FieldShell>
      ) : null}
    </div>
  );
}

function ClaimsSummary() {
  const w = useWizard();
  const tx = useText(TEXT);
  const years = insurance.claimsSummary(w.draft.lists.claims);
  if (!years.length) return <span style={{ fontSize: 12.5, color: "#737870" }}>{tx("summaryEmpty")}</span>;
  const cell: CSSProperties = { padding: "8px 12px", fontSize: 12.5, borderBottom: "1px solid #eef0ea", textAlign: "start", fontVariantNumeric: "tabular-nums" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <table style={{ width: "100%", maxWidth: 560, borderCollapse: "collapse", border: "1px solid #e3e5de", borderRadius: 8, overflow: "hidden", background: "#ffffff" }}>
        <thead>
          <tr style={{ background: "#fafbf8" }}>
            {(["summaryYear", "summaryCount", "summaryPaid", "summaryReserve"] as const).map((key) => (
              <th key={key} style={{ ...cell, fontSize: 11, color: "#737870", fontWeight: 650 }}>
                {tx(key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {years.map((year) => (
            <tr key={year.year}>
              <td style={cell}>{year.year}</td>
              <td style={cell}>{year.count}</td>
              <td style={cell}>{insurance.formatEuro(year.paid)}</td>
              <td style={cell}>{insurance.formatEuro(year.reserve)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small style={{ fontSize: 11.5, color: "#737870" }}>{tx("summaryAuto")}</small>
    </div>
  );
}

function VehicleListDownload() {
  const w = useWizard();
  const tx = useText(TEXT);
  const toast = useToast();
  const { sdk } = useApi();
  const [busy, setBusy] = useState(false);
  const count = w.draft.lists.vehicles.length;
  if (!count) return <span style={{ fontSize: 12.5, color: "#737870" }}>{tx("vehicleListEmpty")}</span>;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const id = await w.ensureSaved();
            saveBlob(await fetchSigned(sdk, `/api/insurance-applications/${id}/vehicle-list`), "Fahrzeugliste.xlsx");
          } catch {
            toast(tx("openFailed"));
          } finally {
            setBusy(false);
          }
        }}
        style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 38, padding: "0 14px", border: "1px solid #2f7a4f", borderRadius: 8, background: "#edf5ed", color: "#2f7a4f", fontSize: 12.5, fontWeight: 650 }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
        </svg>
        {tx("vehicleList")}
      </button>
      <small style={{ fontSize: 12, color: "#737870" }}>{tx("vehicleCount", { n: count })}</small>
    </div>
  );
}

const iconButton: CSSProperties = { width: 30, height: 30, display: "grid", placeItems: "center", padding: 0, border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", color: "#4a514d", flex: "none" };

function Glyph({ d }: { d: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function RepeatableTable({ field }: { field: Field }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const [open, setOpen] = useState<string | null>(null);
  if (!field.list) return null;
  const def = insurance.listDef(field.list);
  const key = def.key;
  const products = insurance.selectedProducts(w.draft.answers);
  const rows = def.byProduct ? w.draft.lists[key].filter((row) => products.some((product) => product === insurance.textOf(row.data.product))) : w.draft.lists[key];
  const columns = def.columns.map((name) => def.fields.find((item) => item.key === name)).filter((item): item is Field => !!item);
  const rowHasIssue = (rowId: string) => w.showErrors && [...w.issues.values()].some((list) => list.some((issue) => issue.list === key && issue.row === rowId));
  const all = w.draft.lists[key];

  const add = () => {
    if (all.length >= def.max) return;
    const id = newRowId();
    w.setRows(key, [...all, { id, data: {} }]);
    if (def.drawer) setOpen(id);
  };
  const remove = (id: string) => {
    if (!window.confirm(tx("removeRowAsk"))) return;
    w.setRows(key, all.filter((row) => row.id !== id));
    if (open === id) setOpen(null);
  };
  const move = (id: string, delta: number) => {
    const index = all.findIndex((row) => row.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= all.length) return;
    const next = [...all];
    [next[index], next[target]] = [next[target]!, next[index]!];
    w.setRows(key, next);
  };

  const th: CSSProperties = { padding: "9px 12px", fontSize: 11, fontWeight: 650, color: "#737870", textAlign: "start", whiteSpace: "nowrap", borderBottom: "1px solid #e3e5de", background: "#fafbf8" };
  const td: CSSProperties = { padding: def.drawer ? "10px 12px" : "8px 10px", fontSize: 12.5, color: "#252b28", borderBottom: "1px solid #f0f1ec", verticalAlign: def.drawer ? "middle" : "top", minWidth: def.drawer ? undefined : 150 };
  const openRow = rows.find((row) => row.id === open);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ border: "1px solid #e3e5de", borderRadius: 10, overflow: "hidden", background: "#ffffff" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: def.drawer ? 560 : 860 }}>
            <thead>
              <tr>
                <th style={{ ...th, width: 36 }}>#</th>
                {columns.map((column) => (
                  <th key={column.key} style={th}>
                    {column.label[w.locale]}
                  </th>
                ))}
                <th style={{ ...th, textAlign: "end" }}>{tx("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length + 2} style={{ ...td, color: "#737870", textAlign: "center", padding: 20 }}>
                    {tx("noRows")}
                  </td>
                </tr>
              ) : null}
              {rows.map((row, index) => {
                const bad = rowHasIssue(row.id);
                return (
                  <tr key={row.id} style={{ background: bad ? "#fff6f7" : undefined, cursor: def.drawer ? "pointer" : undefined }} onClick={def.drawer ? () => setOpen(row.id) : undefined}>
                    <td style={{ ...td, color: "#737870", fontVariantNumeric: "tabular-nums" }}>
                      {index + 1}
                      {bad ? <span title={tx("rowIncomplete")} style={{ display: "block", width: 7, height: 7, borderRadius: "50%", background: "#d71635", marginTop: 4 }} /> : null}
                    </td>
                    {columns.map((column) => (
                      <td key={column.key} style={td}>
                        {def.drawer ? (
                          <span style={{ display: "block", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <bdi>{fieldText(column, row.data[column.key], w.locale, tx, w.files, row.id) || "—"}</bdi>
                          </span>
                        ) : (
                          <FieldRenderer field={column} scope={{ list: key, rowId: row.id }} compact />
                        )}
                      </td>
                    ))}
                    <td style={{ ...td, textAlign: "end" }} onClick={(event) => event.stopPropagation()}>
                      <span style={{ display: "inline-flex", gap: 4 }}>
                        {def.drawer ? (
                          <button type="button" style={{ ...iconButton, width: "auto", padding: "0 10px", fontSize: 11.5, fontWeight: 600 }} onClick={() => setOpen(row.id)}>
                            {w.readOnly ? tx("view") : tx("edit")}
                          </button>
                        ) : null}
                        {def.byProduct || w.readOnly ? null : (
                          <>
                            <button type="button" style={iconButton} aria-label={tx("moveUp")} title={tx("moveUp")} disabled={index === 0} onClick={() => move(row.id, -1)}>
                              <Glyph d="M12 19V5M5 12l7-7 7 7" />
                            </button>
                            <button type="button" style={iconButton} aria-label={tx("moveDown")} title={tx("moveDown")} disabled={index === rows.length - 1} onClick={() => move(row.id, 1)}>
                              <Glyph d="M12 5v14M19 12l-7 7-7-7" />
                            </button>
                            <button type="button" style={{ ...iconButton, color: "#b7122b" }} aria-label={tx("removeRow")} title={tx("removeRow")} onClick={() => remove(row.id)}>
                              <Glyph d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                            </button>
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {def.byProduct || w.readOnly ? null : (
        <button
          type="button"
          onClick={add}
          disabled={all.length >= def.max}
          style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 7, minHeight: 38, padding: "0 14px", border: "1px dashed #aeb3a9", borderRadius: 8, background: "#fafbf8", color: "#252b28", fontSize: 12.5, fontWeight: 600 }}
        >
          <Glyph d="M12 5v14M5 12h14" />
          {tx("addRow")}
        </button>
      )}
      {openRow ? <RowDrawer def={def} row={openRow} index={rows.indexOf(openRow) + 1} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function RowDrawer({ def, row, index, onClose }: { def: insurance.InsuranceList; row: insurance.ListRow; index: number; onClose: () => void }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const product = def.byProduct ? insurance.PRODUCT_OPTIONS.find((option) => option.key === insurance.textOf(row.data.product))?.label[w.locale] : null;
  const fields = def.fields.filter((item) => !(def.byProduct && item.key === "product"));
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" data-drawer="true" aria-modal="true" aria-label={def.label[w.locale]} style={{ position: "fixed", inset: 0, zIndex: 170, display: "flex", justifyContent: "flex-end", background: "#1d222040" }} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div style={{ width: "min(620px, 100%)", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff", boxShadow: "0 0 50px #1d22202e" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "16px 20px", borderBottom: "1px solid #eef0ea" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <b style={{ fontSize: 16, fontWeight: 650 }}>{product ?? tx("rowTitle", { label: def.label[w.locale], n: index })}</b>
            <small lang="de" style={{ fontSize: 11, color: "#8a8f86", fontStyle: "italic", textAlign: "start" }}>
              <bdi>{def.german}</bdi>
            </small>
          </div>
          <button type="button" onClick={onClose} className="a-btn" style={{ borderRadius: 7, fontSize: 12.5 }}>
            {tx("done")}
          </button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 20, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 250px), 1fr))", gap: 18, alignContent: "start" }}>
          {fields.map((item) => (
            <FieldRenderer key={item.key} field={item} scope={{ list: def.key, rowId: row.id }} />
          ))}
        </div>
      </div>
    </div>
  );
}
