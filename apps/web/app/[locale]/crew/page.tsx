"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { defineText, useText } from "@/lib/admin/text";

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
});

type Job = {
  id: string;
  reference: string;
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
  const [pin, setPin] = useState("");
  const [token, setToken] = useState("");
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
  }, []);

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
    <main style={{ width: "min(680px, 100% - 32px)", margin: "48px auto", color: "#252b28" }}>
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
                  <p><bdi>{[job.area, job.scheduledDate || tx("unscheduled"), job.scheduledTime?.slice(0, 5)].filter(Boolean).join(" · ")}</bdi></p>
                  <p><bdi>{[job.originAddress, job.destinationAddress].filter(Boolean).join(" → ")}</bdi></p>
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
    </main>
  );
}
