"use client";

import { insurance } from "@mon/core";
import type { CSSProperties } from "react";

import { useText } from "@/lib/admin/text";

import { TEXT } from "./antrag-text";
import { fieldText } from "./display";
import { useWizard } from "./wizard-context";

export function ReviewStep({ sections, assessment }: { sections: readonly insurance.InsuranceSection[]; assessment: insurance.Assessment }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const ctx = insurance.contextOf(w.state);
  const dt: CSSProperties = { fontSize: 12, color: "#686c65", lineHeight: 1.45 };
  const dd: CSSProperties = { margin: 0, fontSize: 13, color: "#1d2220", lineHeight: 1.45, overflowWrap: "anywhere" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <p style={{ margin: 0, padding: "12px 14px", borderRadius: 9, background: "#fff6f6", border: "1px solid #f6d3d9", color: "#7d1022", fontSize: 12.5, lineHeight: 1.5 }}>{tx("legal")}</p>
      {sections.map((section) => {
        const progress = assessment.sections[section.id];
        const fields = section.fields.filter((field) => insurance.fieldVisible(field, ctx));
        return (
          <section key={section.id} style={{ border: "1px solid #e3e5de", borderRadius: 12, background: "#ffffff", overflow: "hidden" }}>
            <header style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", background: "#fafbf8", borderBottom: "1px solid #eef0ea" }}>
              <span style={{ width: 28, height: 28, display: "grid", placeItems: "center", borderRadius: "50%", border: "1px solid #d71635", fontSize: 10.5, fontWeight: 700, color: "#686c65", flex: "none" }}>{section.id}</span>
              <b style={{ fontSize: 14, fontWeight: 650, flex: 1 }}>{section.title[w.locale]}</b>
              {progress.issues ? (
                <span style={{ padding: "3px 9px", borderRadius: 999, background: "#fff1f3", color: "#b7122b", fontSize: 11, fontWeight: 650 }}>{tx("missingIn", { n: progress.issues })}</span>
              ) : (
                <span style={{ padding: "3px 9px", borderRadius: 999, background: "#edf5ed", color: "#2f7a4f", fontSize: 11, fontWeight: 650 }}>{tx("complete")}</span>
              )}
              <button type="button" onClick={() => w.goTo(section.id)} style={{ minHeight: 32, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 7, background: "#ffffff", fontSize: 12, fontWeight: 600 }}>
                {tx("edit")}
              </button>
            </header>
            <dl style={{ margin: 0, padding: "14px 16px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", gap: "12px 24px" }}>
              {fields.map((field) => {
                if (field.type === "list" && field.list) {
                  const def = insurance.listDef(field.list);
                  const rows = insurance.rowsOf(w.state, field.list);
                  return (
                    <div key={field.key} style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 6 }}>
                      <dt style={dt}>
                        {field.label[w.locale]} · {rows.length}
                      </dt>
                      {rows.map((row, index) => (
                        <dd key={row.id} style={{ ...dd, padding: "6px 10px", borderRadius: 7, background: "#f7f8f5" }}>
                          <b style={{ fontWeight: 650 }}>{index + 1}.</b>{" "}
                          {def.columns
                            .map((name) => def.fields.find((item) => item.key === name))
                            .map((column) => (column ? fieldText(column, row.data[column.key], w.locale, tx, w.files, row.id) : ""))
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </dd>
                      ))}
                    </div>
                  );
                }
                if (field.type === "summary") return null;
                const value = field.type === "generated" ? tx("vehicleCount", { n: w.draft.lists.vehicles.length }) : fieldText(field, w.draft.answers[field.key], w.locale, tx, w.files, null, insurance.splitOptions(field, ctx));
                const wide = field.type === "longtext" || field.type === "split" || field.type === "group";
                return (
                  <div key={field.key} style={{ display: "flex", flexDirection: "column", gap: 3, gridColumn: wide ? "1 / -1" : undefined }}>
                    <dt style={dt}>{field.label[w.locale]}</dt>
                    <dd style={{ ...dd, color: value ? "#1d2220" : "#aeb3a9" }}>
                      <bdi>{value || "—"}</bdi>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        );
      })}
    </div>
  );
}
