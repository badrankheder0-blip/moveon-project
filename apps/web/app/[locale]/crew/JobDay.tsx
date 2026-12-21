"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { smaller } from "@/lib/booking/photo-upload";
import { defineText, useText } from "@/lib/admin/text";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The job day on the crew page: the checklist, photos from the phone's
 * camera, the customer's signature on handover, and a damage report. All of
 * it reaches the office's view of the order at once.
 */
const TEXT = defineText({
  open: { de: "Einsatz öffnen", en: "Open the job", ar: "فتح المهمة", tr: "İşi aç" },
  close: { de: "Einsatz schließen", en: "Close the job", ar: "إغلاق المهمة", tr: "İşi kapat" },
  checklist: { de: "Checkliste", en: "Checklist", ar: "قائمة المهام", tr: "Kontrol listesi" },
  photos: { de: "Fotos", en: "Photos", ar: "الصور", tr: "Fotoğraflar" },
  takePhoto: { de: "Foto aufnehmen", en: "Take a photo", ar: "التقاط صورة", tr: "Fotoğraf çek" },
  uploading: { de: "Wird gesendet …", en: "Sending …", ar: "جارٍ الإرسال …", tr: "Gönderiliyor …" },
  noPhotos: { de: "Noch keine Fotos.", en: "No photos yet.", ar: "لا توجد صور بعد.", tr: "Henüz fotoğraf yok." },
  signature: { de: "Unterschrift des Kunden", en: "Customer's signature", ar: "توقيع الزبون", tr: "Müşterinin imzası" },
  signHint: { de: "Der Kunde bestätigt mit seiner Unterschrift, dass die Arbeiten ausgeführt wurden.", en: "With their signature the customer confirms the work was done.", ar: "يؤكد الزبون بتوقيعه أن العمل قد تم.", tr: "Müşteri imzasıyla işin yapıldığını onaylar." },
  signName: { de: "Name des Kunden", en: "Customer's name", ar: "اسم الزبون", tr: "Müşterinin adı" },
  signHere: { de: "Hier unterschreiben", en: "Sign here", ar: "وقّع هنا", tr: "Buraya imzalayın" },
  clear: { de: "Löschen", en: "Clear", ar: "مسح", tr: "Temizle" },
  saveSign: { de: "Unterschrift speichern", en: "Save signature", ar: "حفظ التوقيع", tr: "İmzayı kaydet" },
  signed: { de: "Unterschrieben von {name} am {at}", en: "Signed by {name} on {at}", ar: "وقّع {name} في {at}", tr: "{name} tarafından {at} tarihinde imzalandı" },
  signAgain: { de: "Neu unterschreiben", en: "Sign again", ar: "إعادة التوقيع", tr: "Yeniden imzala" },
  signMissing: { de: "Bitte Namen eintragen und unterschreiben.", en: "Enter the name and sign.", ar: "أدخل الاسم ووقّع.", tr: "Adı girin ve imzalayın." },
  damage: { de: "Schaden melden", en: "Report damage", ar: "الإبلاغ عن ضرر", tr: "Hasar bildir" },
  damageItem: { de: "Was ist beschädigt?", en: "What is damaged?", ar: "ما الشيء المتضرر؟", tr: "Ne hasar gördü?" },
  damageText: { de: "Wie ist es passiert?", en: "How did it happen?", ar: "كيف حدث ذلك؟", tr: "Nasıl oldu?" },
  damageSend: { de: "Schaden melden", en: "Report damage", ar: "إرسال البلاغ", tr: "Bildir" },
  damageDone: { de: "Gemeldet. Bitte den Schaden oben fotografieren.", en: "Reported. Please photograph the damage above.", ar: "تم الإبلاغ. يرجى تصوير الضرر في الأعلى.", tr: "Bildirildi. Lütfen hasarın fotoğrafını yukarıdan çekin." },
  failed: { de: "Das hat nicht geklappt. Bitte erneut versuchen.", en: "That didn't work. Please try again.", ar: "لم تنجح العملية. حاول مجدداً.", tr: "İşlem başarısız. Tekrar deneyin." },
  progress: { de: "{done} von {all} erledigt", en: "{done} of {all} done", ar: "أُنجز {done} من {all}", tr: "{all} adımdan {done} tamam" },
});

interface Step {
  key: string;
  label: string;
  done: boolean;
  at: string | null;
  by: string | null;
}

interface Day {
  checklist: Step[];
  signature: { name: string | null; at: string; by: string | null } | null;
  photos: Array<{ id: string; name: string; uploaderName: string }>;
}

const box = { border: "1px solid #e3e5de", borderRadius: 10, padding: 14, display: "grid", gap: 10 } as const;
const field = { border: "1px solid #cfd3cb", borderRadius: 8, padding: "10px 12px", font: "inherit", width: "100%" } as const;

export function JobDay({ api, jobId, token }: { api: string; jobId: string; token: string }) {
  const tx = useText(TEXT);
  const { locale } = useI18n();
  const dateTag = locale === "ar" ? "ar-u-nu-latn" : locale === "de" ? "de-DE" : locale === "tr" ? "tr-TR" : "en-GB";
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<Day | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [resign, setResign] = useState(false);
  const [name, setName] = useState("");
  const [damageDone, setDamageDone] = useState(false);
  const [signMissing, setSignMissing] = useState(false);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const inked = useRef(false);
  const camera = useRef<HTMLInputElement | null>(null);

  const headers = useCallback((json = true) => ({ authorization: `Bearer ${token}`, "accept-language": locale, ...(json ? { "content-type": "application/json" } : {}) }), [token, locale]);

  const call = useCallback(
    async (path: string, init: RequestInit = {}) => {
      setBusy(true);
      setError(false);
      try {
        const response = await fetch(`${api}/api/crew/jobs/${jobId}${path}`, { ...init, headers: { ...headers(!(init.body instanceof FormData)), ...(init.headers ?? {}) } });
        if (!response.ok) throw Error(String(response.status));
        const body = (await response.json()) as Day & { claimId?: string };
        if ("checklist" in body) setDay(body);
        return body;
      } catch {
        setError(true);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [api, jobId, headers],
  );

  useEffect(() => {
    if (open) void call("/day");
  }, [open, call]);

  // Photos come with the crew session, so they are fetched, not linked.
  useEffect(() => {
    const missing = (day?.photos ?? []).filter((photo) => !urls[photo.id]);
    if (missing.length === 0) return;
    void Promise.all(
      missing.map(async (photo) => {
        try {
          const response = await fetch(`${api}/api/crew/jobs/${jobId}/photos/${photo.id}`, { headers: headers(false) });
          if (!response.ok) return;
          const url = URL.createObjectURL(await response.blob());
          setUrls((current) => ({ ...current, [photo.id]: url }));
        } catch {
          // An unloaded photo keeps its empty tile.
        }
      }),
    );
  }, [day, urls, api, jobId, headers]);

  async function addPhotos(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      const form = new FormData();
      form.append("file", await smaller(file), `${file.name.replace(/\.[^.]+$/, "") || "foto"}.jpg`);
      await call("/photos", { method: "POST", body: form });
    }
  }

  function point(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * event.currentTarget.width, y: ((event.clientY - rect.top) / rect.height) * event.currentTarget.height };
  }

  function clearPad() {
    const pad = canvas.current;
    pad?.getContext("2d")?.clearRect(0, 0, pad.width, pad.height);
    inked.current = false;
  }

  async function saveSignature() {
    const pad = canvas.current;
    if (!pad || !inked.current || name.trim().length < 2) {
      setSignMissing(true);
      return;
    }
    setSignMissing(false);
    // White behind the ink, so the PNG reads on any background.
    const flat = document.createElement("canvas");
    flat.width = pad.width;
    flat.height = pad.height;
    const ctx = flat.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(pad, 0, 0);
    const saved = await call("/signature", { method: "POST", body: JSON.stringify({ name: name.trim(), image: flat.toDataURL("image/png") }) });
    if (saved) {
      setResign(false);
      clearPad();
    }
  }

  async function reportDamage(form: HTMLFormElement) {
    const data = new FormData(form);
    const sent = await call("/damage", { method: "POST", body: JSON.stringify({ item: String(data.get("item") ?? ""), description: String(data.get("description") ?? "") }) });
    if (sent) {
      setDamageDone(true);
      form.reset();
    }
  }

  if (!open) {
    return (
      <button type="button" className="mp-btn" style={{ marginTop: 14 }} onClick={() => setOpen(true)}>
        {tx("open")}
      </button>
    );
  }

  const done = day?.checklist.filter((step) => step.done).length ?? 0;
  const when = (iso: string) => new Date(iso).toLocaleString(dateTag, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div style={{ display: "grid", gap: 14, marginTop: 14 }}>
      {error ? <p role="alert" style={{ color: "#b7122b" }}>{tx("failed")}</p> : null}

      <section style={box} aria-label={tx("checklist")}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <strong>{tx("checklist")}</strong>
          {day ? <small>{tx("progress", { done: String(done), all: String(day.checklist.length) })}</small> : null}
        </div>
        {(day?.checklist ?? []).map((step) => (
          <label key={step.key} style={{ display: "flex", gap: 10, alignItems: "flex-start", minHeight: 36 }}>
            <input type="checkbox" checked={step.done} disabled={busy} style={{ width: 22, height: 22, flex: "none", marginTop: 1 }} onChange={(event) => void call("/checklist", { method: "POST", body: JSON.stringify({ key: step.key, done: event.target.checked }) })} />
            <span>
              {step.label}
              {step.done && step.at ? (
                <small style={{ display: "block", color: "#686c65" }}>
                  {when(step.at)}
                  {step.by ? ` · ${step.by}` : ""}
                </small>
              ) : null}
            </span>
          </label>
        ))}
      </section>

      <section style={box} aria-label={tx("photos")}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
          <strong>{tx("photos")}</strong>
          <input ref={camera} type="file" accept="image/*" capture="environment" multiple hidden onChange={(event) => { void addPhotos(event.target.files); event.target.value = ""; }} />
          <button type="button" className="mp-btn outline" disabled={busy} onClick={() => camera.current?.click()}>
            {busy ? tx("uploading") : tx("takePhoto")}
          </button>
        </div>
        {day && day.photos.length === 0 ? <small style={{ color: "#686c65" }}>{tx("noPhotos")}</small> : null}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 8 }}>
          {(day?.photos ?? []).map((photo) => (
            <a key={photo.id} href={urls[photo.id]} target="_blank" rel="noopener noreferrer" title={`${photo.name} · ${photo.uploaderName}`} style={{ aspectRatio: "1", borderRadius: 8, overflow: "hidden", background: "#f1f3f0", display: "block" }}>
              {urls[photo.id] ? <img src={urls[photo.id]} alt={photo.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : null}
            </a>
          ))}
        </div>
      </section>

      <section style={box} aria-label={tx("signature")}>
        <strong>{tx("signature")}</strong>
        {day?.signature && !resign ? (
          <>
            <p style={{ color: "#2f5e47", fontWeight: 600 }}>{tx("signed", { name: day.signature.name ?? "", at: when(day.signature.at) })}</p>
            <button type="button" className="mp-btn outline" onClick={() => setResign(true)}>
              {tx("signAgain")}
            </button>
          </>
        ) : (
          <>
            <small style={{ color: "#4a514d" }}>{tx("signHint")}</small>
            <label style={{ display: "grid", gap: 4 }}>
              {tx("signName")}
              <input style={field} value={name} autoComplete="off" onChange={(event) => setName(event.target.value)} />
            </label>
            <canvas
              ref={canvas}
              width={600}
              height={220}
              aria-label={tx("signHere")}
              style={{ width: "100%", height: 180, border: "1px dashed #a0a49c", borderRadius: 8, background: "#ffffff", touchAction: "none" }}
              onPointerDown={(event) => {
                drawing.current = true;
                event.currentTarget.setPointerCapture(event.pointerId);
                const ctx = event.currentTarget.getContext("2d")!;
                const { x, y } = point(event);
                ctx.lineWidth = 3;
                ctx.lineCap = "round";
                ctx.strokeStyle = "#1d2220";
                ctx.beginPath();
                ctx.moveTo(x, y);
              }}
              onPointerMove={(event) => {
                if (!drawing.current) return;
                const ctx = event.currentTarget.getContext("2d")!;
                const { x, y } = point(event);
                ctx.lineTo(x, y);
                ctx.stroke();
                inked.current = true;
              }}
              onPointerUp={() => {
                drawing.current = false;
              }}
            />
            {signMissing ? <p role="alert" style={{ color: "#b7122b" }}>{tx("signMissing")}</p> : null}
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="mp-btn" disabled={busy} onClick={() => void saveSignature()}>
                {tx("saveSign")}
              </button>
              <button type="button" className="mp-btn outline" onClick={clearPad}>
                {tx("clear")}
              </button>
            </div>
          </>
        )}
      </section>

      <details style={box}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>{tx("damage")}</summary>
        {damageDone ? <p role="status" style={{ color: "#2f5e47", fontWeight: 600 }}>{tx("damageDone")}</p> : null}
        <form
          style={{ display: "grid", gap: 8 }}
          onSubmit={(event) => {
            event.preventDefault();
            void reportDamage(event.currentTarget);
          }}
        >
          <label style={{ display: "grid", gap: 4 }}>
            {tx("damageItem")}
            <input name="item" required minLength={2} maxLength={200} style={field} />
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            {tx("damageText")}
            <textarea name="description" rows={3} maxLength={4000} style={field} />
          </label>
          <button type="submit" className="mp-btn outline" disabled={busy}>
            {tx("damageSend")}
          </button>
        </form>
      </details>

      <button type="button" className="mp-btn outline" onClick={() => setOpen(false)}>
        {tx("close")}
      </button>
    </div>
  );
}
