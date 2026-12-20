"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { SERVICE_TEXT } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { useI18n } from "@/lib/i18n/provider";

import { JobDay } from "./JobDay";

/** The crew session survives a reload of the page (it ends after two hours on the server). */
const SESSION_KEY = "mon.crew.session";

const TEXT = defineText({
  title: { de: "Team-Portal", en: "Crew portal", ar: "بوابة الفريق", tr: "Ekip portalı" },
  signIn: { de: "Anmelden", en: "Sign in", ar: "تسجيل الدخول", tr: "Giriş yap" },
  signOut: { de: "Abmelden", en: "Sign out", ar: "تسجيل الخروج", tr: "Çıkış yap" },
  pin: { de: "Team-PIN", en: "Crew PIN", ar: "رمز دخول الفريق", tr: "Ekip PIN'i" },
  empty: { de: "Keine Aufträge für Ihr Team.", en: "Your team has no jobs.", ar: "لا توجد طلبات مسندة إلى فريقك حالياً.", tr: "Ekibinizin işi yok." },
  failed: { de: "Das hat nicht geklappt. Versuchen Sie es erneut.", en: "That didn't work. Try again.", ar: "تعذّر إكمال العملية. حاول مجدداً.", tr: "İşlem başarısız. Tekrar deneyin." },
  accept: { de: "Annehmen", en: "Accept", ar: "قبول الطلب", tr: "Kabul et" },
  reject: { de: "Ablehnen", en: "Reject", ar: "رفض الطلب", tr: "Reddet" },
  pending: { de: "Neues Angebot", en: "New offer", ar: "طلب بانتظار رد الفريق", tr: "Yeni teklif" },
  accepted: { de: "Angenommen", en: "Accepted", ar: "مقبول", tr: "Kabul edildi" },
  rejected: { de: "Abgelehnt", en: "Rejected", ar: "مرفوض", tr: "Reddedildi" },
  unscheduled: { de: "Termin folgt", en: "Date to be arranged", ar: "الموعد قيد التحديد", tr: "Tarih belirlenecek" },
  customer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  details: { de: "Details zum Auftrag", en: "Job details", ar: "تفاصيل الطلب", tr: "İş detayları" },
  floor: { de: "{f}. OG", en: "Floor {f}", ar: "الطابق {f}", tr: "{f}. kat" },
  basement: { de: "Keller", en: "Basement", ar: "القبو", tr: "Bodrum" },
});

type Job = {
  id: string;
  reference: string;
  serviceType?: string;
  contactName?: string;
  contactPhone?: string;
  notes?: string | null;
  originFloor?: number | null;
  scheduledDate: string | null;
  scheduledTime: string | null;
  originAddress: string;
  destinationAddress: string | null;
  offer: "pending" | "accepted" | "rejected" | null;
  area: string | null;
};
type CrewData = { employee: { fullName: string; team: { name: string } | null }; jobs: Job[] };
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export default function CrewPage() {
  const tx = useText(TEXT);
  const sx = useText(SERVICE_TEXT);
  const { locale } = useI18n();
  // Latin digits in Arabic, as the rest of the site writes dates.
  const dateTag = locale === "ar" ? "ar-u-nu-latn" : locale === "de" ? "de-DE" : locale === "tr" ? "tr-TR" : "en-GB";
  const [pin, setPin] = useState("");
  const [token, setTokenState] = useState("");
  const setToken = useCallback((value: string) => {
    setTokenState(value);
    try {
      if (value) sessionStorage.setItem(SESSION_KEY, value);
      else sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Private browsing: the session lasts until the page is reloaded.
    }
  }, []);
  const [crew, setCrew] = useState<CrewData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const refresh = useCallback(async (session: string) => {
    const response = await fetch(`${API}/api/crew/jobs`, { headers: { authorization: `Bearer ${session}` }, cache: "no-store" });
    if (response.status === 401) {
      setToken("");
      setCrew(null);
      return;
    }
    if (!response.ok) throw Error("Crew jobs");
    setCrew(await response.json() as CrewData);
  }, [setToken]);

  // Back after a reload: the session the page kept.
  useEffect(() => {
    let kept = "";
    try {
      kept = sessionStorage.getItem(SESSION_KEY) ?? "";
    } catch {
      kept = "";
    }
    if (!kept) return;
    setTokenState(kept);
    void refresh(kept).catch(() => setError(true));
  }, [refresh]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => { void refresh(token).catch(() => setError(true)); }, 15_000);
    return () => window.clearInterval(timer);
  }, [token, refresh]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`${API}/api/crew/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      if (!response.ok) throw Error("Crew sign-in");
      const result = await response.json() as CrewData & { crewToken: string };
      setCrew(result);
      setToken(result.crewToken);
      setPin("");
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, decision: "accepted" | "rejected") {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`${API}/api/crew/jobs/${id}/decision`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      await refresh(token);
      if (!response.ok) setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    void fetch(`${API}/api/crew/session`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
    setToken("");
    setCrew(null);
    setError(false);
  }

  return (
    <section style={{ width: "min(680px, 100% - 32px)", margin: "48px auto", color: "#252b28" }}>
      <h1 style={{ fontSize: 30, fontWeight: 650 }}>{tx("title")}</h1>
      {error ? <p role="alert" style={{ color: "#b7122b", marginBlock: 12 }}>{tx("failed")}</p> : null}
      {crew ? (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBlock: 20 }}>
            <bdi>{[crew.employee.fullName, crew.employee.team?.name].filter(Boolean).join(" · ")}</bdi>
            <button type="button" className="mp-btn outline" onClick={signOut}>{tx("signOut")}</button>
          </div>
          {crew.jobs.length ? (
            <ul style={{ display: "grid", gap: 12, listStyle: "none", padding: 0 }}>
              {crew.jobs.map((job) => (
                <li key={job.id} style={{ padding: 18, border: "1px solid #e3e5de", borderRadius: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <strong dir="ltr">{job.reference}</strong>
                    {job.offer ? <strong>{tx(job.offer)}</strong> : null}
                  </div>
                  {job.serviceType ? <p style={{ fontWeight: 700 }}>{job.serviceType in SERVICE_TEXT ? sx(job.serviceType as keyof typeof SERVICE_TEXT) : job.serviceType}</p> : null}
                  <p><bdi>{[job.area, job.scheduledDate ? new Date(`${job.scheduledDate}T12:00:00`).toLocaleDateString(dateTag, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : tx("unscheduled"), job.scheduledTime?.slice(0, 5)].filter(Boolean).join(" · ")}</bdi></p>
                  <p><bdi>{[job.originAddress, job.destinationAddress].filter(Boolean).join(" → ")}</bdi>{job.originFloor != null && job.originFloor !== 0 ? ` · ${job.originFloor < 0 ? tx("basement") : tx("floor", { f: String(job.originFloor) })}` : ""}</p>
                  {/* Who to call on the day, once the team has taken the job. */}
                  {job.offer === "accepted" && job.contactName ? (
                    <p>
                      {tx("customer")}: <bdi>{job.contactName}</bdi>
                      {job.contactPhone ? <> · <a href={`tel:${job.contactPhone.replace(/\s+/g, "")}`} dir="ltr">{job.contactPhone}</a></> : null}
                    </p>
                  ) : null}
                  {job.notes ? (
                    <details>
                      <summary style={{ cursor: "pointer" }}>{tx("details")}</summary>
                      <pre style={{ whiteSpace: "pre-wrap", font: "inherit", fontSize: 13, marginTop: 6 }}>{job.notes}</pre>
                    </details>
                  ) : null}
                  {job.offer === "accepted" || job.offer === null ? <JobDay api={API} jobId={job.id} token={token} /> : null}
                  {job.offer === "pending" ? (
                    <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                      <button type="button" className="mp-btn" disabled={busy} onClick={() => void decide(job.id, "accepted")}>{tx("accept")}</button>
                      <button type="button" className="mp-btn outline" disabled={busy} onClick={() => void decide(job.id, "rejected")}>{tx("reject")}</button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : <p>{tx("empty")}</p>}
        </>
      ) : (
        <form onSubmit={(event) => void signIn(event)} style={{ display: "grid", gap: 10, marginTop: 20, maxWidth: 320 }}>
          <label htmlFor="crew-pin">{tx("pin")}</label>
          <input id="crew-pin" type="password" inputMode="numeric" autoComplete="off" minLength={4} maxLength={6} required value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            style={{ border: "1px solid #cfd3cb", borderRadius: 8, padding: "10px 12px" }} />
          <button type="submit" className="mp-btn" disabled={busy || pin.length < 4}>{tx("signIn")}</button>
        </form>
      )}
    </section>
  );
}
