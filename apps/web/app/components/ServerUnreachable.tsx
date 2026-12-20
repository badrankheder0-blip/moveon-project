"use client";

import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";

/**
 * Shown by the dashboard and the account while the server cannot be reached
 * during the session check (a deploy, an outage, no network). The session is
 * not given up: the check keeps retrying, and this card offers to try now.
 */
const TEXT = defineText({
  title: { de: "Der Server ist gerade nicht erreichbar", en: "The server can't be reached right now", ar: "الخادم غير متاح حالياً", tr: "Sunucuya şu anda ulaşılamıyor" },
  body: {
    de: "Sie bleiben angemeldet. Wir versuchen es automatisch weiter – meist dauert das nur einen Moment.",
    en: "You stay signed in. We keep trying automatically – it usually only takes a moment.",
    ar: "ما زلت مسجّلاً الدخول. نعيد المحاولة تلقائياً، وعادةً لا يستغرق ذلك سوى لحظات.",
    tr: "Oturumunuz açık kalıyor. Otomatik olarak yeniden deniyoruz – genellikle yalnızca bir an sürer.",
  },
  retry: { de: "Jetzt erneut versuchen", en: "Try again now", ar: "أعد المحاولة الآن", tr: "Şimdi yeniden dene" },
});

export function ServerUnreachable() {
  const tx = useText(TEXT);
  const { refreshUser } = useApi();
  return (
    <section tabIndex={-1} style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div role="alert" style={{ maxWidth: 440, background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 14, padding: "26px 28px", boxShadow: "0 12px 36px #202a230d", display: "flex", flexDirection: "column", gap: 12 }}>
        <b style={{ fontSize: 17, fontWeight: 650, color: "#252b28" }}>{tx("title")}</b>
        <p style={{ fontSize: 14, lineHeight: 1.6, color: "#5b605a" }}>{tx("body")}</p>
        <button
          type="button"
          onClick={() => void refreshUser()}
          style={{ alignSelf: "flex-start", height: 40, padding: "0 18px", border: 0, borderRadius: 8, background: "#d71635", color: "#ffffff", fontSize: 14, fontWeight: 600 }}
        >
          {tx("retry")}
        </button>
      </div>
    </section>
  );
}
