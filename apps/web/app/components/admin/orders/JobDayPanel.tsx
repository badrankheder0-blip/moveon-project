"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { fetchSigned } from "@/app/components/admin/office-files";
import { dateTag } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The job day as the team recorded it on the crew page: the checklist and
 * the customer's signature on handover. Photos are under the order's files;
 * damage the team reports opens a case under Schadensfälle.
 */
const TEXT = defineText({
  title: { de: "Einsatztag (Team-Portal)", en: "Job day (crew portal)", ar: "يوم التنفيذ (بوابة الفريق)", tr: "İş günü (ekip portalı)" },
  progress: { de: "{done} von {all} Schritten erledigt", en: "{done} of {all} steps done", ar: "أُنجز {done} من {all} خطوات", tr: "{all} adımdan {done} tamam" },
  nothing: { de: "Das Team hat noch nichts erfasst.", en: "The team has recorded nothing yet.", ar: "لم يسجّل الفريق شيئاً بعد.", tr: "Ekip henüz bir şey kaydetmedi." },
  signed: { de: "Abgenommen und unterschrieben von {name}", en: "Accepted and signed by {name}", ar: "استلم ووقّع {name}", tr: "{name} tarafından teslim alındı ve imzalandı" },
  signedMeta: { de: "{at} · aufgenommen von {by}", en: "{at} · taken by {by}", ar: "{at} · سجّله {by}", tr: "{at} · alan: {by}" },
  unsigned: { de: "Noch keine Unterschrift des Kunden.", en: "No customer signature yet.", ar: "لا يوجد توقيع للزبون بعد.", tr: "Henüz müşteri imzası yok." },
});

interface JobDayData {
  checklist: Array<{ key: string; label: string; done: boolean; at: string | null; by: string | null }>;
  signature: { name: string | null; at: string; by: string | null } | null;
}

export function JobDayPanel({ orderId }: { orderId: string }) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const loc = dateTag(locale);
  const day = useQuery({
    queryKey: ["admin", "orders", "job-day", orderId],
    queryFn: () => sdk.http.get<JobDayData>(`/api/orders/${orderId}/job-day`),
    // The team works on the day; keep the view current without a reload.
    refetchInterval: 30_000,
  });
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const signedAt = day.data?.signature?.at ?? null;

  useEffect(() => {
    if (!signedAt) return;
    let alive = true;
    let made = "";
    void fetchSigned(sdk, `/api/orders/${orderId}/signature`)
      .then((blob) => {
        made = URL.createObjectURL(blob);
        if (alive) setSignatureUrl(made);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [sdk, orderId, signedAt]);

  const data = day.data;
  if (!data) return null;
  const done = data.checklist.filter((step) => step.done).length;
  const when = (iso: string) => new Date(iso).toLocaleString(loc, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div style={{ background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, boxShadow: "0 12px 36px #202a2308", padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
      <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("title")}</h3>
      {done === 0 && !data.signature ? <p style={{ fontSize: 12, color: "#686c65" }}>{tx("nothing")}</p> : null}
      <small style={{ fontSize: 12, color: "#4a514d", fontWeight: 600 }}>{tx("progress", { done: String(done), all: String(data.checklist.length) })}</small>
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
        {data.checklist.map((step) => (
          <li key={step.key} style={{ display: "flex", gap: 8, fontSize: 12.5, color: step.done ? "#252b28" : "#686c65" }}>
            <span aria-hidden="true" style={{ color: step.done ? "#3f705a" : "#cfd3cb", fontWeight: 700 }}>
              {step.done ? "✓" : "○"}
            </span>
            <span>
              {step.label}
              {step.done && step.at ? <small style={{ display: "block", fontSize: 11, color: "#686c65" }}>{[when(step.at), step.by].filter(Boolean).join(" · ")}</small> : null}
            </span>
          </li>
        ))}
      </ul>
      <div style={{ borderTop: "1px solid #eef0ea", paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
        {data.signature ? (
          <>
            <b style={{ fontSize: 12.5, color: "#2f5e47" }}>{tx("signed", { name: data.signature.name ?? "" })}</b>
            <small style={{ fontSize: 11, color: "#686c65" }}>{tx("signedMeta", { at: when(data.signature.at), by: data.signature.by ?? "—" })}</small>
            {signatureUrl ? <img src={signatureUrl} alt={tx("signed", { name: data.signature.name ?? "" })} style={{ width: "100%", maxWidth: 320, border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff" }} /> : null}
          </>
        ) : (
          <small style={{ fontSize: 12, color: "#686c65" }}>{tx("unsigned")}</small>
        )}
      </div>
    </div>
  );
}
