"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { OrderBundle } from "@/app/components/admin/orders/BundlePanel";
import { SERVICE_TEXT, STATUS_TEXT, dateTag, money } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Every change of an order's stage goes through two steps: first what will
 * happen (with the amount, method or fee to edit), then one last look before
 * it is saved. Money and cancellations cannot be taken back with a click, so
 * nothing is booked by choosing an entry in the select alone.
 */
const TEXT = defineText({
  t_confirmed: { de: "Auftrag bestätigen", en: "Confirm order", ar: "تأكيد الطلب", tr: "Siparişi onayla" },
  t_deposit: { de: "Anzahlung verbuchen", en: "Book the deposit", ar: "تسجيل الدفعة الأولى", tr: "Ön ödemeyi kaydet" },
  t_paid: { de: "Zahlung verbuchen", en: "Book a payment", ar: "تسجيل دفعة", tr: "Ödeme kaydet" },
  t_completed: { de: "Auftrag abschließen", en: "Complete order", ar: "إنهاء الطلب", tr: "Siparişi tamamla" },
  t_cancelled: { de: "Auftrag stornieren", en: "Cancel order", ar: "إلغاء الطلب", tr: "Siparişi iptal et" },
  step1: { de: "Schritt 1 von 2 · Angaben prüfen", en: "Step 1 of 2 · Check the details", ar: "الخطوة 1 من 2 · راجع البيانات", tr: "Adım 1/2 · Bilgileri kontrol edin" },
  step2: { de: "Schritt 2 von 2 · Endgültig speichern", en: "Step 2 of 2 · Save for good", ar: "الخطوة 2 من 2 · الحفظ النهائي", tr: "Adım 2/2 · Kesin olarak kaydet" },
  total: { de: "Gesamtpreis", en: "Total", ar: "السعر الإجمالي", tr: "Toplam" },
  systemDeposit: { de: "Anzahlung laut System", en: "Deposit set by the system", ar: "الدفعة الأولى حسب النظام", tr: "Sisteme göre ön ödeme" },
  paidSoFar: { de: "Bereits bezahlt", en: "Paid so far", ar: "المدفوع حتى الآن", tr: "Şimdiye kadar ödenen" },
  open: { de: "Noch offen", en: "Still open", ar: "المتبقي", tr: "Kalan" },
  amount: { de: "Erhaltener Betrag (€)", en: "Amount received (€)", ar: "المبلغ المستلم (€)", tr: "Alınan tutar (€)" },
  amountHint: {
    de: "Vorgeschlagen ist die Anzahlung laut System. Kam ein anderer Betrag an, tragen Sie ihn hier ein.",
    en: "The system's deposit is suggested. If a different amount arrived, enter it here.",
    ar: "المقترح هو الدفعة الأولى حسب النظام. إذا وصل مبلغ مختلف، أدخله هنا.",
    tr: "Sistemin ön ödemesi önerilir. Farklı bir tutar geldiyse buraya girin.",
  },
  amountHintPaid: {
    de: "Vorgeschlagen ist der ganze offene Betrag. Kam nur ein Teil an, tragen Sie diesen ein.",
    en: "The whole open amount is suggested. If only part of it arrived, enter that.",
    ar: "المقترح هو كامل المبلغ المتبقي. إذا وصل جزء منه فقط، أدخل ذلك الجزء.",
    tr: "Kalan tutarın tamamı önerilir. Yalnızca bir kısmı geldiyse onu girin.",
  },
  method: { de: "Zahlungsart", en: "Payment method", ar: "طريقة الدفع", tr: "Ödeme yöntemi" },
  m_bank_transfer: { de: "Überweisung", en: "Bank transfer", ar: "تحويل بنكي", tr: "Banka havalesi" },
  m_card: { de: "Online / Karte", en: "Online / card", ar: "دفع إلكتروني / بطاقة", tr: "Çevrimiçi / kart" },
  m_cash: { de: "Bar", en: "Cash", ar: "نقداً", tr: "Nakit" },
  bundleTitle: { de: "Sammelbuchung {r}", en: "Combined booking {r}", ar: "الحجز المجمّع {r}", tr: "Toplu rezervasyon {r}" },
  bundleIntro: {
    de: "Die Anzahlung gilt für die bestätigten Leistungen. Leistungen in Prüfung bekommen nichts davon, bis sie bestätigt sind.",
    en: "The deposit covers the confirmed services. Services still under review get no share until they are confirmed.",
    ar: "الدفعة الأولى تخص الخدمات المؤكدة. الخدمات التي ما زالت قيد المراجعة لا يُحتسب لها شيء حتى تُؤكَّد.",
    tr: "Ön ödeme onaylı hizmetler içindir. İncelenen hizmetler onaylanana kadar pay almaz.",
  },
  alsoConfirm: { de: "jetzt mitbestätigen", en: "confirm it now too", ar: "أكّدها الآن أيضاً", tr: "şimdi onu da onayla" },
  thisOrder: { de: "dieser Auftrag", en: "this order", ar: "هذا الطلب", tr: "bu sipariş" },
  fee: { de: "Stornogebühr (€)", en: "Cancellation fee (€)", ar: "رسوم الإلغاء (€)", tr: "İptal ücreti (€)" },
  feeHint: {
    de: "Vorschlag nach Ihren Stornobedingungen. 0 = kostenlos.",
    en: "Suggested by your cancellation terms. 0 = free of charge.",
    ar: "مقترح حسب شروط الإلغاء لديك. 0 = بدون رسوم.",
    tr: "İptal koşullarınıza göre önerilir. 0 = ücretsiz.",
  },
  confirmText: {
    de: "Der Kunde bekommt die Auftragsbestätigung per E-Mail und sieht den Auftrag in seinem Konto als bestätigt.",
    en: "The customer gets the order confirmation by email and sees the order as confirmed in their account.",
    ar: "سيصل إلى الزبون تأكيد الطلب بالبريد الإلكتروني، وسيظهر الطلب في حسابه كمؤكد.",
    tr: "Müşteri sipariş onayını e-postayla alır ve hesabında siparişi onaylı görür.",
  },
  completeText: {
    de: "Abgeschlossen ist endgültig: Der Kunde sieht den Auftrag als erledigt. Die Rechnung wird als Entwurf angelegt; Sie prüfen und versenden sie unter Rechnungen.",
    en: "Completed is final: the customer sees the order as done. The invoice is created as a draft; you check and send it under Invoices.",
    ar: "الإنهاء نهائي: سيرى الزبون الطلب كمكتمل. تُنشأ الفاتورة كمسودة، وتراجعها وترسلها من صفحة الفواتير.",
    tr: "Tamamlandı kesindir: Müşteri siparişi bitmiş görür. Fatura taslak olarak oluşturulur; Faturalar bölümünde kontrol edip gönderirsiniz.",
  },
  doneOn: { de: "Tatsächlich ausgeführt am", en: "Actually carried out on", ar: "تاريخ التنفيذ الفعلي", tr: "Gerçekleştirildiği gün" },
  doneOnHint: {
    de: "Der gebuchte Tag ({d}) liegt noch in der Zukunft. Dieses Datum wird der Termin des Auftrags und das Leistungsdatum der Rechnung.",
    en: "The booked day ({d}) is still ahead. This date becomes the order's date and the invoice's date of service.",
    ar: "اليوم المحجوز ({d}) لم يأتِ بعد. سيصبح هذا التاريخ موعد الطلب وتاريخ الخدمة في الفاتورة.",
    tr: "Rezerve edilen gün ({d}) henüz gelmedi. Bu tarih siparişin tarihi ve faturadaki hizmet tarihi olur.",
  },
  badDoneOn: { de: "Bitte ein Datum bis heute wählen.", en: "Choose a date up to today.", ar: "اختر تاريخاً حتى اليوم.", tr: "Bugüne kadar bir tarih seçin." },
  sumDoneOn: { de: "Ausgeführt am {d}.", en: "Carried out on {d}.", ar: "نُفِّذ في {d}.", tr: "{d} tarihinde gerçekleştirildi." },
  warnTitle: { de: "Bitte beachten", en: "Please note", ar: "يُرجى الانتباه", tr: "Lütfen dikkat" },
  sumPay: {
    de: "{v} per {m} als erhalten verbuchen. Der Kunde bekommt eine Zahlungsbestätigung per E-Mail und sieht die Zahlung in seinem Konto.",
    en: "Book {v} by {m} as received. The customer gets a payment receipt by email and sees the payment in their account.",
    ar: "تسجيل {v} عن طريق {m} كمبلغ مستلم. سيصل إلى الزبون إيصال دفع بالبريد الإلكتروني وسيرى الدفعة في حسابه.",
    tr: "{v} tutarı {m} ile alındı olarak kaydedilecek. Müşteri e-postayla makbuz alır ve ödemeyi hesabında görür.",
  },
  sumAfter: { de: "Danach offen: {v}", en: "Open afterwards: {v}", ar: "المتبقي بعد ذلك: {v}", tr: "Sonrasında kalan: {v}" },
  sumConfirmAlso: { de: "Zuerst werden bestätigt: {list}", en: "Confirmed first: {list}", ar: "سيتم أولاً تأكيد: {list}", tr: "Önce onaylanacak: {list}" },
  sumCancel: {
    de: "Auftrag {r} stornieren, Stornogebühr {v}. Der Kunde wird per E-Mail informiert.",
    en: "Cancel order {r} with a cancellation fee of {v}. The customer is told by email.",
    ar: "إلغاء الطلب {r} برسوم إلغاء {v}. سيُبلَّغ الزبون بالبريد الإلكتروني.",
    tr: "{r} siparişi {v} iptal ücretiyle iptal edilecek. Müşteri e-postayla bilgilendirilir.",
  },
  sumCancelFree: {
    de: "Auftrag {r} kostenlos stornieren. Der Kunde wird per E-Mail informiert.",
    en: "Cancel order {r} free of charge. The customer is told by email.",
    ar: "إلغاء الطلب {r} بدون رسوم. سيُبلَّغ الزبون بالبريد الإلكتروني.",
    tr: "{r} siparişi ücretsiz iptal edilecek. Müşteri e-postayla bilgilendirilir.",
  },
  badAmount: { de: "Bitte einen Betrag über 0 eingeben, z. B. 125,01.", en: "Enter an amount above 0, e.g. 125.01.", ar: "أدخل مبلغاً أكبر من 0، مثل 125.01.", tr: "0'dan büyük bir tutar girin, ör. 125,01." },
  tooMuch: { de: "Höchstens {v} sind offen.", en: "At most {v} is open.", ar: "المبلغ المتبقي {v} كحد أقصى.", tr: "En fazla {v} açık." },
  feeTooHigh: { de: "Die Gebühr kann nicht höher sein als die Auftragssumme ({v}).", en: "The fee cannot be higher than the order total ({v}).", ar: "لا يمكن أن تتجاوز الرسوم مبلغ الطلب ({v}).", tr: "Ücret sipariş tutarından ({v}) yüksek olamaz." },
  badFee: { de: "Bitte eine gültige Gebühr eingeben (0 oder mehr).", en: "Enter a valid fee (0 or more).", ar: "أدخل رسوماً صحيحة (0 أو أكثر).", tr: "Geçerli bir ücret girin (0 veya üzeri)." },
  back: { de: "Zurück", en: "Back", ar: "رجوع", tr: "Geri" },
  close: { de: "Abbrechen", en: "Cancel", ar: "إلغاء الأمر", tr: "Vazgeç" },
  next: { de: "Weiter", en: "Continue", ar: "متابعة", tr: "Devam" },
  save: { de: "Bestätigen und speichern", en: "Confirm and save", ar: "تأكيد وحفظ", tr: "Onayla ve kaydet" },
});

export type StageKind = "confirmed" | "deposit" | "paid" | "completed" | "cancelled";
export type PayMethod = "bank_transfer" | "card" | "cash";

export type StageResult =
  | { kind: "confirmed" }
  | { kind: "completed"; completedOn?: string }
  | { kind: "deposit" | "paid"; amount: string; method: PayMethod; confirmFirst: string[] }
  | { kind: "cancelled"; fee: string };

interface Props {
  kind: StageKind;
  reference: string;
  orderId: string;
  totalGross: string;
  depositAmount: string;
  paidAmount: string;
  bundle: OrderBundle | null | undefined;
  method: PayMethod;
  suggestedFee: string;
  /** Completing: the last booked day when it is still ahead ("2027-01-12"), else null. */
  earlyFrom?: string | null;
  /** Today in Berlin, "2026-12-17". */
  today?: string;
  warnings: string[];
  busy: boolean;
  onClose: () => void;
  onSave: (result: StageResult) => void;
}

const field = { height: 40, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 13, width: "100%" } as const;
const label = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, fontWeight: 600, color: "#4a514d" } as const;
const cents = (value: string | number | null | undefined) => Math.round((Number(value) || 0) * 100);
const euros = (c: number) => money((c / 100).toFixed(2));
/** An amount typed the way the dashboard language writes it (12,50 or 12.50). */
const amountText = (c: number, locale: string) => (c / 100).toFixed(2).replace(".", locale === "de" || locale === "tr" ? "," : ".");

/** "125,01" or "125.01" → cents; null when it is not a valid amount. */
function parseCents(raw: string, allowZero = false): number | null {
  const text = raw.trim().replace(/\s/g, "").replace(/€/g, "");
  if (!text) return allowZero ? 0 : null;
  const normal = /,\d{1,2}$/.test(text) ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(normal)) return null;
  const c = Math.round(Number(normal) * 100);
  return c > 0 || (allowZero && c === 0) ? c : null;
}

export function StageDialog(props: Props) {
  const { kind, reference, bundle, busy, onClose, onSave } = props;
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const sx = useText(SERVICE_TEXT);
  const st = useText(STATUS_TEXT);
  const [step, setStep] = useState<1 | 2>(1);
  const [method, setMethod] = useState<PayMethod>(props.method);
  const [also, setAlso] = useState<string[]>([]);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);

  // A deposit of a combined booking is one transfer for its confirmed services.
  const asBundle = kind === "deposit" && Boolean(bundle);
  const counted = asBundle ? bundle!.orders.filter((entry) => entry.status === "confirmed" || entry.status === "completed" || also.includes(entry.id)) : [];

  const figures = useMemo(() => {
    if (asBundle) {
      const deposit = counted.reduce((sum, entry) => sum + cents(entry.depositAmount), 0);
      const paid = counted.reduce((sum, entry) => sum + cents(entry.paidAmount), 0);
      const paidToDeposit = counted.reduce((sum, entry) => sum + Math.min(cents(entry.paidAmount), cents(entry.depositAmount)), 0);
      const total = counted.reduce((sum, entry) => sum + cents(entry.totalGross), 0);
      return { total, deposit, paid, open: Math.max(total - paid, 0), suggest: Math.max(deposit - paidToDeposit, 0) };
    }
    const total = cents(props.totalGross);
    const deposit = cents(props.depositAmount);
    const paid = cents(props.paidAmount);
    const open = Math.max(total - paid, 0);
    const suggest = kind === "deposit" ? Math.min(Math.max(deposit - paid, 0), open) : open;
    return { total, deposit, paid, open, suggest };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asBundle, bundle?.orders, also.join(","), kind, props.totalGross, props.depositAmount, props.paidAmount]);

  const show = (c: number) => amountText(c, locale);
  const [amount, setAmount] = useState(show(figures.suggest));
  // The suggested fee never exceeds what the order costs (the API refuses more).
  const feeCap = cents(props.totalGross);
  const [fee, setFee] = useState(show(Math.min(Math.round((Number(props.suggestedFee) || 0) * 100), feeCap)));
  const [doneOn, setDoneOn] = useState(props.today ?? "");
  const early = kind === "completed" && Boolean(props.earlyFrom);
  const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(dateTag(locale), { day: "2-digit", month: "2-digit", year: "numeric" });
  // Confirming another service changes what the deposit should be.
  useEffect(() => setAmount(amountText(figures.suggest, locale)), [figures.suggest, locale]);
  useEffect(() => box.current?.focus(), [step]);

  const title = tx(`t_${kind}` as "t_deposit");
  const paying = kind === "deposit" || kind === "paid";

  // Pure: what the form says now, or why it cannot be saved.
  const evaluate = (): { result: StageResult | null; error: string } => {
    if (paying) {
      const c = parseCents(amount);
      if (c === null) return { result: null, error: tx("badAmount") };
      if (c > figures.open) return { result: null, error: tx("tooMuch", { v: euros(figures.open) }) };
      return { result: { kind, amount: (c / 100).toFixed(2), method, confirmFirst: also }, error: "" };
    }
    if (kind === "cancelled") {
      const c = parseCents(fee, true);
      if (c === null) return { result: null, error: tx("badFee") };
      if (c > feeCap) return { result: null, error: tx("feeTooHigh", { v: euros(feeCap) }) };
      return { result: { kind, fee: (c / 100).toFixed(2) }, error: "" };
    }
    if (kind === "completed") {
      if (!early) return { result: { kind }, error: "" };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(doneOn) || (props.today && doneOn > props.today)) return { result: null, error: tx("badDoneOn") };
      return { result: { kind, completedOn: doneOn }, error: "" };
    }
    return { result: { kind }, error: "" };
  };
  const check = (): StageResult | null => {
    const { result, error: why } = evaluate();
    setError(why);
    return result;
  };

  const result = step === 2 ? evaluate().result : null;
  const summary = (() => {
    if (!result) return "";
    if (result.kind === "deposit" || result.kind === "paid") return tx("sumPay", { v: euros(cents(result.amount)), m: tx(`m_${result.method}` as "m_cash") });
    if (result.kind === "cancelled") return cents(result.fee) > 0 ? tx("sumCancel", { r: reference, v: euros(cents(result.fee)) }) : tx("sumCancelFree", { r: reference });
    if (result.kind === "completed" && result.completedOn) return `${tx("sumDoneOn", { d: day(result.completedOn) })} ${tx("completeText")}`;
    return result.kind === "confirmed" ? tx("confirmText") : tx("completeText");
  })();

  const row = (name: string, value: string, strong = false) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13, fontWeight: strong ? 650 : 450 }}>
      <span style={{ color: strong ? "#252b28" : "#5b625e" }}>{name}</span>
      <b dir="ltr" style={{ fontWeight: strong ? 700 : 600 }}>{value}</b>
    </div>
  );

  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      style={{ position: "fixed", inset: 0, zIndex: 2000, display: "grid", placeItems: "center", padding: 16, background: "#1d222066" }}
    >
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="stage-dialog"
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          // Esc belongs to the dialog: it must not also close the order page behind it.
          event.stopPropagation();
          if (!busy) onClose();
        }}
        style={{ width: "min(520px, 100%)", maxHeight: "88vh", overflow: "auto", display: "flex", flexDirection: "column", gap: 14, padding: "22px 24px", borderRadius: 12, background: "#ffffff", boxShadow: "0 24px 60px #1d222033", outline: "none" }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <small style={{ fontSize: 11, fontWeight: 650, color: "#d71635" }}>{step === 1 ? tx("step1") : tx("step2")}</small>
          <h2 style={{ fontSize: 18, fontWeight: 650 }}>
            {title} · <bdi dir="ltr">{asBundle ? bundle!.reference : reference}</bdi>
          </h2>
        </div>

        {paying ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 7, padding: "12px 14px", border: "1px solid #e3e5de", borderRadius: 8, background: "#fafaf7" }}>
            {row(tx("total"), euros(figures.total))}
            {figures.deposit > 0 ? row(tx("systemDeposit"), euros(figures.deposit)) : null}
            {row(tx("paidSoFar"), euros(figures.paid))}
            {row(tx("open"), euros(figures.open), true)}
          </div>
        ) : null}

        {asBundle ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <b style={{ fontSize: 13 }}>{tx("bundleTitle", { r: bundle!.reference })}</b>
            <p style={{ fontSize: 12, color: "#5b625e", lineHeight: 1.5 }}>{tx("bundleIntro")}</p>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
              {bundle!.orders.filter((entry) => entry.status !== "cancelled").map((entry) => {
                const quoted = entry.status === "quoted";
                return (
                  <li key={entry.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 10px", border: "1px solid #e3e5de", borderRadius: 6, fontSize: 12.5 }}>
                    <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                      <b style={{ fontWeight: 600 }}>
                        {entry.serviceType in SERVICE_TEXT ? sx(entry.serviceType as keyof typeof SERVICE_TEXT) : entry.serviceType} · <bdi dir="ltr">{entry.reference}</bdi>
                        {entry.id === props.orderId ? <small style={{ color: "#737870", fontWeight: 450 }}> ({tx("thisOrder")})</small> : null}
                      </b>
                      <small style={{ color: "#737870" }}>
                        {st(entry.status as keyof typeof STATUS_TEXT)} · <span dir="ltr">{money(entry.totalGross)}</span>
                      </small>
                    </span>
                    {quoted ? (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, whiteSpace: "nowrap", cursor: step === 1 ? "pointer" : "default" }}>
                        <input
                          type="checkbox"
                          disabled={step === 2}
                          checked={also.includes(entry.id)}
                          onChange={(event) => setAlso((list) => (event.target.checked ? [...list, entry.id] : list.filter((id) => id !== entry.id)))}
                        />
                        {tx("alsoConfirm")}
                      </label>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {step === 1 && paying ? (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={label}>
              {tx("amount")}
              <input style={field} dir="ltr" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-invalid={error ? true : undefined} />
            </label>
            <label style={label}>
              {tx("method")}
              <select style={field} value={method} onChange={(event) => setMethod(event.target.value as PayMethod)}>
                <option value="bank_transfer">{tx("m_bank_transfer")}</option>
                <option value="card">{tx("m_card")}</option>
                <option value="cash">{tx("m_cash")}</option>
              </select>
            </label>
            <small style={{ gridColumn: "1 / -1", fontSize: 11.5, color: "#737870", lineHeight: 1.45 }}>{tx(kind === "paid" ? "amountHintPaid" : "amountHint")}</small>
          </div>
        ) : null}

        {step === 1 && kind === "cancelled" ? (
          <label style={label}>
            {tx("fee")}
            <input style={field} dir="ltr" inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} aria-invalid={error ? true : undefined} />
            <small style={{ fontSize: 11.5, fontWeight: 450, color: "#737870" }}>{tx("feeHint")}</small>
          </label>
        ) : null}

        {step === 1 && kind === "confirmed" ? <p style={{ fontSize: 13, lineHeight: 1.55 }}>{tx("confirmText")}</p> : null}
        {step === 1 && kind === "completed" ? <p style={{ fontSize: 13, lineHeight: 1.55 }}>{tx("completeText")}</p> : null}

        {step === 1 && early ? (
          <label style={label}>
            {tx("doneOn")}
            <input style={field} type="date" dir="ltr" max={props.today} value={doneOn} onChange={(event) => setDoneOn(event.target.value)} aria-invalid={error ? true : undefined} />
            <small style={{ fontSize: 11.5, fontWeight: 450, color: "#737870", lineHeight: 1.45 }}>{tx("doneOnHint", { d: day(props.earlyFrom!) })}</small>
          </label>
        ) : null}

        {kind === "completed" && props.warnings.length > 0 ? (
          <div style={{ padding: "10px 12px", border: "1px solid #f0d78a", borderRadius: 8, background: "#fbf4e4", fontSize: 12.5, color: "#5c4a00" }}>
            <b>{tx("warnTitle")}</b>
            <ul style={{ margin: "6px 0 0", paddingInlineStart: 18, display: "flex", flexDirection: "column", gap: 3 }}>
              {props.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {step === 2 && result ? (
          <div role="status" style={{ display: "flex", flexDirection: "column", gap: 6, padding: "12px 14px", border: "1px solid #d71635", borderRadius: 8, background: "#fff6f7", fontSize: 13, lineHeight: 1.55 }}>
            <span>{summary}</span>
            {(result.kind === "deposit" || result.kind === "paid") && result.confirmFirst.length ? (
              <span>{tx("sumConfirmAlso", { list: bundle!.orders.filter((entry) => result.confirmFirst.includes(entry.id)).map((entry) => entry.reference).join(", ") })}</span>
            ) : null}
            {result.kind === "deposit" || result.kind === "paid" ? <b>{tx("sumAfter", { v: euros(Math.max(figures.open - cents(result.amount), 0)) })}</b> : null}
          </div>
        ) : null}

        {error ? <p role="alert" style={{ fontSize: 12.5, color: "#b7122b" }}>{error}</p> : null}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          {step === 1 ? (
            <>
              <button type="button" className="a-btn is-ghost" onClick={onClose}>{tx("close")}</button>
              <button type="button" className="a-btn" data-testid="stage-next" onClick={() => (check() ? setStep(2) : undefined)}>{tx("next")}</button>
            </>
          ) : (
            <>
              <button type="button" className="a-btn is-ghost" disabled={busy} onClick={() => setStep(1)}>{tx("back")}</button>
              <button type="button" className="a-btn" data-testid="stage-save" disabled={busy || !result} onClick={() => result && onSave(result)}>
                {busy ? <span className="a-spin" /> : null}
                {tx("save")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
