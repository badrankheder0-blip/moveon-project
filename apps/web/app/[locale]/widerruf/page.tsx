"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { AuError, AuField, AuSubmit, FIELD_ICON } from "@/app/components/account/AuthCard";
import { IC } from "@/app/components/account/model";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

import "@/app/components/account/account.css";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The withdrawal function (§ 356a BGB, in force since 19 June 2026).
 *
 * Two steps, labelled as the law labels them: "Vertrag widerrufen" opens the
 * declaration, "Widerruf bestätigen" sends it. It asks only for what the law
 * allows — a name, the contract, an email for the confirmation — never for a
 * reason and never for a sign-in, and it is linked from every page's footer
 * and from each booking in the account. The confirmation of receipt goes out
 * by email with the declaration and the date and time it arrived.
 */
const TEXT = defineText({
  title: { de: "Vertrag widerrufen", en: "Withdraw from a contract", ar: "إلغاء العقد", tr: "Sözleşmeden cayma" },
  sub: {
    de: "Hier widerrufen Sie einen Vertrag, den Sie online mit uns geschlossen haben. Wir bestätigen den Eingang sofort per E-Mail.",
    en: "Withdraw here from a contract you concluded with us online. We confirm receipt by email straight away.",
    ar: "من هنا يمكنك إلغاء عقد أبرمته معنا عبر الإنترنت. نؤكد الاستلام فوراً عبر البريد الإلكتروني.",
    tr: "Bizimle çevrimiçi yaptığınız bir sözleşmeden buradan cayabilirsiniz. Alındığını hemen e-postayla onaylarız.",
  },
  name: { de: "Ihr Name", en: "Your name", ar: "اسمك", tr: "Adınız" },
  contract: { de: "Buchungs- oder Anfragenummer", en: "Booking or request number", ar: "رقم الحجز أو الطلب", tr: "Rezervasyon veya talep numarası" },
  contractHint: { de: "z. B. UP-2026-000123 — steht in Ihrer Bestätigungs-E-Mail", en: "e.g. UP-2026-000123 — it is in your confirmation email", ar: "مثلاً UP-2026-000123 — موجود في رسالة التأكيد", tr: "örn. UP-2026-000123 — onay e-postanızda yazar" },
  email: { de: "E-Mail für die Eingangsbestätigung", en: "Email for the confirmation of receipt", ar: "البريد الإلكتروني لتأكيد الاستلام", tr: "Alındı onayı için e-posta" },
  step1: { de: "Vertrag widerrufen", en: "Withdraw from contract", ar: "إلغاء العقد", tr: "Sözleşmeden cay" },
  confirmTitle: { de: "Widerruf bestätigen", en: "Confirm withdrawal", ar: "تأكيد إلغاء العقد", tr: "Caymayı onayla" },
  confirmSub: { de: "Bitte prüfen Sie Ihre Erklärung. Mit dem Klick unten wird sie an uns gesendet.", en: "Please check your declaration. The button below sends it to us.", ar: "يرجى مراجعة إعلانك. الزر أدناه يرسله إلينا.", tr: "Lütfen beyanınızı kontrol edin. Aşağıdaki düğme onu bize gönderir." },
  declaration: { de: "„Hiermit widerrufe ich den Vertrag {c}.“", en: "“I hereby withdraw from the contract {c}.”", ar: "«أُلغي بموجب هذا العقد {c}.»", tr: "“{c} numaralı sözleşmeden cayıyorum.”" },
  step2: { de: "Widerruf bestätigen", en: "Confirm withdrawal", ar: "تأكيد الإلغاء", tr: "Caymayı onayla" },
  back: { de: "Angaben ändern", en: "Change details", ar: "تعديل البيانات", tr: "Bilgileri değiştir" },
  doneTitle: { de: "Ihr Widerruf ist eingegangen", en: "Your withdrawal has been received", ar: "وصلنا طلب إلغاء العقد", tr: "Cayma beyanınız alındı" },
  doneSub: { de: "Eingegangen am {at}. Die Eingangsbestätigung ist an {email} unterwegs.", en: "Received on {at}. The confirmation of receipt is on its way to {email}.", ar: "تاريخ الاستلام: {at}. تأكيد الاستلام في طريقه إلى {email}.", tr: "Alınma: {at}. Alındı onayı {email} adresine gönderiliyor." },
  doneNote: { de: "Wir bearbeiten Ihren Widerruf und melden uns bei Ihnen.", en: "We will process your withdrawal and get back to you.", ar: "سنعالج طلبك ونتواصل معك.", tr: "Caymanızı işleme alıp size dönüş yapacağız." },
  home: { de: "Zur Startseite", en: "Back to the home page", ar: "العودة للصفحة الرئيسية", tr: "Ana sayfaya dön" },
  errFill: { de: "Bitte füllen Sie alle Felder aus.", en: "Please fill in every field.", ar: "يرجى تعبئة كل الحقول.", tr: "Lütfen tüm alanları doldurun." },
  errEmail: { de: "Bitte geben Sie eine gültige E-Mail-Adresse ein.", en: "Please enter a valid email address.", ar: "يرجى إدخال بريد إلكتروني صحيح.", tr: "Lütfen geçerli bir e-posta adresi girin." },
  errRate: { de: "Zu viele Versuche. Bitte warten Sie kurz.", en: "Too many attempts. Please wait a moment.", ar: "محاولات كثيرة. يرجى الانتظار قليلاً.", tr: "Çok fazla deneme. Lütfen biraz bekleyin." },
  errSend: { de: "Der Widerruf konnte nicht gesendet werden. Bitte versuchen Sie es erneut oder schreiben Sie uns eine E-Mail.", en: "The withdrawal could not be sent. Please try again or email us.", ar: "تعذّر الإرسال. حاول مرة أخرى أو راسلنا بالبريد الإلكتروني.", tr: "Gönderilemedi. Lütfen tekrar deneyin veya bize e-posta gönderin." },
});

type Step = "form" | "confirm" | "done";

export default function WithdrawalPage() {
  const { sdk, user } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);

  const [step, setStep] = useState<Step>("form");
  const [name, setName] = useState("");
  const [contract, setContract] = useState("");
  const [email, setEmail] = useState("");
  const [received, setReceived] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // A link from a booking carries its number; a signed-in customer's own
  // name and address are filled in. Every field stays editable.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) setContract((current) => current || ref);
  }, []);
  useEffect(() => {
    if (!user) return;
    setName((current) => current || user.fullName || "");
    setEmail((current) => current || user.email || "");
  }, [user]);

  function first(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!name.trim() || !contract.trim() || !email.trim()) return setError(tx("errFill"));
    if (!EMAIL.test(email.trim())) return setError(tx("errEmail"));
    setStep("confirm");
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await sdk.http.post<{ received: string }>("/api/leads/withdrawal", {
        name: name.trim(),
        contract: contract.trim(),
        email: email.trim(),
        locale,
      });
      setReceived(result.received);
      setStep("done");
    } catch (caught) {
      setError(caught instanceof ApiError && caught.code === "RATE_LIMITED" ? tx("errRate") : tx("errSend"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="au-sec">
      <div className="au-card" style={{ minHeight: 0 }}>
        <div className="au-side">
          {step === "form" ? (
            <form className="au-form" noValidate onSubmit={first}>
              <div className="au-title">
                <h1>{tx("title")}</h1>
                <p>{tx("sub")}</p>
              </div>
              <AuField label={tx("name")} icon={FIELD_ICON.name} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
              <AuField label={tx("contract")} icon={IC.doc} dir="ltr" placeholder="UP-2026-000123" value={contract} onChange={(event) => setContract(event.target.value)} />
              <p className="au-note" style={{ marginTop: -8 }}>{tx("contractHint")}</p>
              <AuField label={tx("email")} icon={FIELD_ICON.email} type="email" dir="ltr" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              <AuError text={error} />
              <AuSubmit label={tx("step1")} />
            </form>
          ) : null}

          {step === "confirm" ? (
            <form className="au-form" noValidate onSubmit={(event) => void send(event)} aria-busy={busy || undefined}>
              <div className="au-title">
                <h1>{tx("confirmTitle")}</h1>
                <p>{tx("confirmSub")}</p>
              </div>
              <div className="au-note" style={{ display: "grid", gap: 6, padding: 16, borderRadius: 14, background: "#f6f7f4" }}>
                <b dir="auto">{tx("declaration", { c: contract.trim() })}</b>
                <span dir="auto">{name.trim()}</span>
                <span dir="ltr" style={{ textAlign: "start" }}>{email.trim()}</span>
              </div>
              <AuError text={error} />
              <AuSubmit label={tx("step2")} busy={busy} />
              <p className="au-switch">
                <button type="button" className="ac-link-btn" style={{ border: 0, background: "none", color: "var(--m-red)", fontWeight: 700, cursor: "pointer" }} onClick={() => setStep("form")}>
                  {tx("back")}
                </button>
              </p>
            </form>
          ) : null}

          {step === "done" ? (
            <div className="au-form" role="status">
              <div className="au-title">
                <h1>{tx("doneTitle")}</h1>
                <p>{tx("doneSub", { at: received, email: email.trim() })}</p>
              </div>
              <p className="au-note">{tx("doneNote")}</p>
              <p className="au-switch">
                <Link href={`/${locale}`}>{tx("home")}</Link>
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
