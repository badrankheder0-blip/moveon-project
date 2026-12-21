"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { FileRow } from "@/app/components/admin/office-files";
import { useMyApprovals, type ApprovalAnswer } from "@/lib/admin/approvals";
import { money } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { ICONS, Icon, Section, Sum, button, card, fieldLabel, input, parseNum, r2, selectStyle, textArea } from "../../angebote/quote-shared";
import { useInvoiceFiles } from "../invoice-actions";
import type { Invoice } from "../invoice-types";

const TEXT = defineText({
  title: { de: "Neue Rechnung", en: "New invoice", ar: "فاتورة جديدة", tr: "Yeni fatura" },
  sub: { de: "Wählen Sie den Auftrag. Alles wird aus Auftrag und Angebot übernommen und kann vor dem Erstellen geändert werden.", en: "Choose the order. Everything is taken from the order and its quote and can be changed before the invoice is created.", ar: "اختر الطلب، وستُملأ كل البيانات من الطلب وعرض السعر المرتبط به، ويمكنك تعديلها قبل إنشاء الفاتورة.", tr: "Siparişi seçin. Her şey siparişten ve teklifinden alınır, fatura oluşturulmadan önce değiştirilebilir." },
  back: { de: "Rechnungen", en: "Invoices", ar: "الفواتير", tr: "Faturalar" },
  secOrder: { de: "Auftrag", en: "Order", ar: "الطلب", tr: "Sipariş" },
  chooseOrder: { de: "Auftrag wählen …", en: "Choose an order…", ar: "اختر الطلب…", tr: "Bir sipariş seçin…" },
  noOrders: { de: "Kein erledigter oder angezahlter Auftrag ohne Rechnung.", en: "No completed or part-paid order without an invoice.", ar: "لا يوجد طلب منجز أو مدفوع جزئياً بدون فاتورة.", tr: "Faturası olmayan tamamlanmış veya kısmen ödenmiş sipariş yok." },
  orderHint: { de: "Nur erledigte Aufträge oder Aufträge mit erfasster Zahlung, die noch keine Rechnung haben.", en: "Only completed orders, or orders with a recorded payment, that have no invoice yet.", ar: "تظهر فقط الطلبات المنجزة أو التي سُجّلت عليها دفعة وليس لها فاتورة.", tr: "Yalnızca tamamlanmış veya ödeme kaydedilmiş, faturası olmayan siparişler." },
  notYet: { de: "Für diesen Auftrag kann noch keine Rechnung erstellt werden: Die Leistung ist nicht erledigt und es ist keine Zahlung erfasst.", en: "This order cannot be invoiced yet: the work is not completed and no payment has been recorded.", ar: "لا يمكن إنشاء فاتورة لهذا الطلب بعد: العمل لم يُنجز ولم تُسجَّل أي دفعة.", tr: "Bu sipariş henüz faturalanamaz: iş tamamlanmadı ve ödeme kaydedilmedi." },
  fromQuote: { de: "Aus Angebot {n}", en: "From quote {n}", ar: "من عرض السعر {n}", tr: "{n} teklifinden" },
  orderTotal: { de: "Auftragssumme {sum}", en: "Order total {sum}", ar: "قيمة الطلب {sum}", tr: "Sipariş toplamı {sum}" },
  loading: { de: "Wird geladen …", en: "Loading…", ar: "جارٍ التحميل…", tr: "Yükleniyor…" },
  secCustomer: { de: "Rechnungsempfänger", en: "Bill to", ar: "صاحب الفاتورة", tr: "Fatura alıcısı" },
  type: { de: "Kundenart", en: "Customer type", ar: "نوع الزبون", tr: "Müşteri türü" },
  t_private: { de: "Privat", en: "Individual", ar: "فردي", tr: "Bireysel" },
  t_business: { de: "Firma", en: "Company", ar: "شركة", tr: "Şirket" },
  name: { de: "Name", en: "Name", ar: "الاسم", tr: "Ad" },
  company: { de: "Firma", en: "Company", ar: "الشركة", tr: "Şirket" },
  email: { de: "E-Mail", en: "Email", ar: "البريد الإلكتروني", tr: "E-posta" },
  phone: { de: "Telefon", en: "Phone", ar: "الهاتف", tr: "Telefon" },
  address: { de: "Rechnungsadresse", en: "Billing address", ar: "عنوان الفاتورة", tr: "Fatura adresi" },
  vatId: { de: "USt-IdNr. des Kunden", en: "Customer VAT ID", ar: "رقم ضريبة القيمة المضافة للزبون", tr: "Müşteri KDV numarası" },
  secService: { de: "Leistung", en: "Service", ar: "تفاصيل الخدمة", tr: "Hizmet" },
  services: { de: "Leistungen", en: "Services", ar: "الخدمات", tr: "Hizmetler" },
  addService: { de: "Leistung hinzufügen", en: "Add a service", ar: "إضافة خدمة", tr: "Hizmet ekle" },
  removeService: { de: "Leistung entfernen", en: "Remove service", ar: "حذف الخدمة", tr: "Hizmeti kaldır" },
  serviceFrom: { de: "Leistungsdatum (von)", en: "Service date (from)", ar: "تاريخ الخدمة (من)", tr: "Hizmet tarihi (başlangıç)" },
  serviceTo: { de: "Leistungsdatum (bis)", en: "Service date (to)", ar: "تاريخ الخدمة (إلى)", tr: "Hizmet tarihi (bitiş)" },
  fromAddress: { de: "Von / Leistungsort", en: "From / place of service", ar: "من / مكان الخدمة", tr: "Nereden / hizmet yeri" },
  toAddress: { de: "Nach", en: "To", ar: "إلى", tr: "Nereye" },
  description: { de: "Leistungsbeschreibung", en: "Description of the work", ar: "وصف العمل المنجز", tr: "Yapılan işin açıklaması" },
  descriptionHint: { de: "Was genau gemacht wurde, z. B. Umzug 3-Zimmer-Wohnung inkl. Küchenab- und -aufbau.", en: "What exactly was done, e.g. a 3-room move incl. taking the kitchen apart and putting it back.", ar: "ما الذي أُنجز بالضبط، مثلاً: نقل شقة من ثلاث غرف مع فك المطبخ وتركيبه.", tr: "Tam olarak ne yapıldı, ör. mutfak söküm ve montajı dahil 3 odalı taşınma." },
  secLines: { de: "Positionen", en: "Line items", ar: "بنود الفاتورة", tr: "Kalemler" },
  lLabel: { de: "Leistung", en: "Item", ar: "البند", tr: "Kalem" },
  lDetail: { de: "Details (optional)", en: "Details (optional)", ar: "تفاصيل (اختياري)", tr: "Detaylar (isteğe bağlı)" },
  lQty: { de: "Menge", en: "Qty", ar: "الكمية", tr: "Miktar" },
  lUnit: { de: "Einheit", en: "Unit", ar: "الوحدة", tr: "Birim" },
  lPrice: { de: "Einzelpreis netto", en: "Unit price (net)", ar: "سعر الوحدة (صافٍ)", tr: "Birim fiyat (net)" },
  lTotal: { de: "Summe netto", en: "Net total", ar: "المجموع الصافي", tr: "Net toplam" },
  addLine: { de: "Position hinzufügen", en: "Add line", ar: "إضافة بند", tr: "Kalem ekle" },
  removeLine: { de: "Position entfernen", en: "Remove line", ar: "حذف البند", tr: "Kalemi kaldır" },
  vatRate: { de: "Umsatzsteuer", en: "VAT", ar: "ضريبة القيمة المضافة", tr: "KDV" },
  net: { de: "Netto", en: "Net", ar: "المبلغ الصافي", tr: "Net" },
  vat: { de: "USt. {n} %", en: "VAT {n} %", ar: "ضريبة القيمة المضافة {n}%", tr: "KDV %{n}" },
  gross: { de: "Rechnungsbetrag", en: "Invoice total", ar: "إجمالي الفاتورة", tr: "Fatura toplamı" },
  secPayment: { de: "Zahlung & Hinweise", en: "Payment & notes", ar: "الدفع والملاحظات", tr: "Ödeme ve notlar" },
  issueDate: { de: "Rechnungsdatum", en: "Invoice date", ar: "تاريخ الفاتورة", tr: "Fatura tarihi" },
  issueToday: { de: "Heute, beim Erstellen", en: "Today, when created", ar: "اليوم، عند الإنشاء", tr: "Bugün, oluşturulduğunda" },
  dueDate: { de: "Fällig am", en: "Due on", ar: "تاريخ الاستحقاق", tr: "Vade tarihi" },
  notes: { de: "Bemerkungen auf der Rechnung", en: "Remarks on the invoice", ar: "ملاحظات تظهر على الفاتورة", tr: "Faturadaki notlar" },
  secFiles: { de: "Dateien", en: "Files", ar: "الملفات", tr: "Dosyalar" },
  filesHint: { de: "PDF- oder Excel-Dateien, die nach dem Erstellen an die Rechnung gehängt werden.", en: "PDF or Excel files that are added to the invoice once it is created.", ar: "ملفات PDF أو Excel تُضاف إلى الفاتورة بعد إنشائها.", tr: "Fatura oluşturulduktan sonra eklenecek PDF veya Excel dosyaları." },
  skipped: { de: "Nur PDF- oder Excel-Dateien bis 10 MB. Übersprungen: {names}", en: "Only PDF or Excel files up to 10 MB. Skipped: {names}", ar: "يُقبل فقط ملف PDF أو Excel حتى 10 ميغابايت. تم تجاهل: {names}", tr: "Yalnızca 10 MB'a kadar PDF veya Excel dosyaları. Atlananlar: {names}" },
  pick: { de: "Dateien wählen", en: "Choose files", ar: "اختيار ملفات", tr: "Dosya seç" },
  quoteFiles: { de: "Die Dateien aus Angebot {n} werden beim Senden zum Mitschicken angeboten:", en: "The files of quote {n} are offered as attachments when sending:", ar: "ملفات عرض السعر {n} ستُعرض للإرفاق عند الإرسال:", tr: "{n} teklifinin dosyaları gönderirken ek olarak sunulur:" },
  summary: { de: "Übersicht", en: "Summary", ar: "الملخص", tr: "Özet" },
  create: { de: "Rechnung erstellen", en: "Create invoice", ar: "إنشاء الفاتورة", tr: "Faturayı oluştur" },
  creating: { de: "Wird erstellt …", en: "Creating…", ar: "جارٍ الإنشاء…", tr: "Oluşturuluyor…" },
  draftNote: { de: "Die Rechnung wird als Entwurf erstellt und kann danach geprüft und gesendet werden.", en: "The invoice is created as a draft; check it, then send it.", ar: "تُنشأ الفاتورة كمسودة، وبعدها تراجعها وترسلها.", tr: "Fatura taslak olarak oluşturulur; kontrol edip sonra gönderin." },
  needOrder: { de: "Wählen Sie zuerst einen Auftrag.", en: "Choose an order first.", ar: "اختر الطلب أولاً.", tr: "Önce bir sipariş seçin." },
  needAddress: {
    de: "Die Rechnungsadresse fehlt. Der Kunde hat keine Adresse im Profil – bitte hier eintragen.",
    en: "The billing address is missing. The customer has no address in their profile – please enter it here.",
    ar: "عنوان الفاتورة ناقص: لا يوجد عنوان في ملف الزبون الشخصي، يُرجى كتابته هنا.",
    tr: "Fatura adresi eksik. Müşterinin profilinde adres yok – lütfen buraya girin.",
  },
  addressHint: {
    de: "Aus dem Kundenprofil. Die Adressen des Auftrags (von / nach) sind keine Rechnungsadresse.",
    en: "From the customer's profile. The order's addresses (from / to) are not a billing address.",
    ar: "من الملف الشخصي للزبون. لا تصلح عناوين الطلب (من / إلى) عنواناً للفاتورة.",
    tr: "Müşteri profilinden. Siparişin adresleri (nereden / nereye) fatura adresi değildir.",
  },
  needName: { de: "Der Name des Rechnungsempfängers fehlt.", en: "The name of the person billed is missing.", ar: "اسم صاحب الفاتورة مفقود.", tr: "Fatura alıcısının adı eksik." },
  needLines: { de: "Jede Position braucht eine Bezeichnung und eine Menge über 0.", en: "Every line needs a name and a quantity above 0.", ar: "كل بند يحتاج اسماً وكمية أكبر من صفر.", tr: "Her kalemin bir adı ve 0'dan büyük bir miktarı olmalı." },
  needTotal: { de: "Der Rechnungsbetrag muss über 0 liegen.", en: "The invoice total must be above 0.", ar: "يجب أن يكون إجمالي الفاتورة أكبر من صفر.", tr: "Fatura toplamı 0'dan büyük olmalı." },
  badEmail: { de: "Die E-Mail-Adresse ist ungültig.", en: "The email address is not valid.", ar: "البريد الإلكتروني غير صالح.", tr: "E-posta adresi geçersiz." },
  badDue: { de: "Das Fälligkeitsdatum darf nicht vor heute liegen.", en: "The due date cannot be before today.", ar: "لا يمكن أن يكون تاريخ الاستحقاق قبل اليوم.", tr: "Vade tarihi bugünden önce olamaz." },
  exists: { de: "Für diesen Auftrag gibt es schon eine Rechnung.", en: "This order already has an invoice.", ar: "يوجد لهذا الطلب فاتورة بالفعل.", tr: "Bu siparişin zaten bir faturası var." },
  failed: { de: "Das hat nicht geklappt. Bitte erneut versuchen.", en: "That didn’t work. Please try again.", ar: "لم تنجح العملية. حاول مرة أخرى.", tr: "Bu işe yaramadı. Lütfen tekrar deneyin." },
  noAccess: { de: "Rechnungen erstellen dürfen nur Konten mit Zahlungsrechten.", en: "Only accounts that manage payments can create invoices.", ar: "إنشاء الفواتير متاح فقط للحسابات التي تدير المدفوعات.", tr: "Fatura yalnızca ödemeleri yöneten hesaplarca oluşturulabilir." },
});

const UNITS = ["Std.", "Stk.", "pauschal", "Tag", "m³", "m²", "km", "Etage"];
const VAT_RATES = ["19", "7", "0"];
const FILE_MAX_BYTES = 10 * 1024 * 1024;

interface ReadyOrder {
  id: string;
  reference: string;
  contactName: string;
  company: string | null;
  totalGross: string;
}

interface Prefill {
  orderId: string;
  orderReference: string;
  orderTotal: string;
  quote: { id: string; number: string; files: { id: string; name: string; contentType: string; bytes: number }[] } | null;
  customer: { name: string; company: string; email: string; phone: string; address: string; vatId: string };
  details: { customerType: "private" | "business"; services: string[]; serviceFrom: string; serviceTo: string; fromAddress: string; toAddress: string; description: string; notes: string };
  lines: { label: string; detail?: string; qty: number; unit?: string; unitNet: number }[];
  vatRate: number;
  issueDate: string;
  dueDate: string;
}

interface LineDraft {
  label: string;
  detail: string;
  qty: string;
  unit: string;
  unitNet: string;
}

interface Form {
  prefill: Prefill;
  customer: Prefill["customer"];
  details: Prefill["details"];
  lines: LineDraft[];
  vatRate: string;
  dueDate: string;
}

const formOf = (prefill: Prefill): Form => ({
  prefill,
  customer: { ...prefill.customer },
  details: { ...prefill.details, services: [...prefill.details.services] },
  lines: prefill.lines.map((line) => ({ label: line.label, detail: line.detail ?? "", qty: String(line.qty).replace(".", ","), unit: line.unit ?? "", unitNet: String(line.unitNet).replace(".", ",") })),
  vatRate: String(prefill.vatRate),
  dueDate: prefill.dueDate,
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function NewInvoicePage() {
  return (
    <AdminShell view="invoices" wide>
      <NewInvoice />
    </AdminShell>
  );
}

function NewInvoice() {
  const { sdk, can } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const router = useRouter();
  const mine = useMyApprovals();
  const files = useInvoiceFiles();
  const rtl = LOCALE_META[locale].dir === "rtl";
  const mayWrite = can("payments.write");

  const [orderId, setOrderId] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picked, setPicked] = useState<File[]>([]);
  const [newService, setNewService] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const ready = useQuery({
    queryKey: ["invoices", "ready"],
    queryFn: () => sdk.http.get<{ orders: ReadyOrder[] }>("/api/invoices/ready"),
  });

  // An order change also invalidates any prefill still in flight and its attachments.
  const selection = useRef(0);
  const choose = async (id: string) => {
    const current = ++selection.current;
    setOrderId(id);
    setForm(null);
    setPicked([]);
    setLoading(Boolean(id));
    if (!id) return;
    try {
      const { draft } = await sdk.http.get<{ draft: Prefill }>("/api/invoices/prefill", { orderId: id });
      if (current === selection.current) setForm(formOf(draft));
    } catch {
      if (current === selection.current) toast(tx("failed"));
    } finally {
      if (current === selection.current) setLoading(false);
    }
  };

  // Opened from an order ("?orderId="): pick it once, on arrival.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("orderId");
    if (id) void choose(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setCustomer = (key: keyof Form["customer"], value: string) => setForm((current) => (current ? { ...current, customer: { ...current.customer, [key]: value } } : current));
  const setDetails = <K extends keyof Form["details"]>(key: K, value: Form["details"][K]) => setForm((current) => (current ? { ...current, details: { ...current.details, [key]: value } } : current));
  const setLine = (index: number, key: keyof LineDraft, value: string) => setForm((current) => (current ? { ...current, lines: current.lines.map((line, i) => (i === index ? { ...line, [key]: value } : line)) } : current));

  const vat = form ? parseNum(form.vatRate) : 0;
  const lineNet = (line: LineDraft) => r2(parseNum(line.qty) * parseNum(line.unitNet));
  const net = form ? r2(form.lines.reduce((sum, line) => sum + lineNet(line), 0)) : 0;
  const vatAmount = r2((net * vat) / 100);
  const gross = r2(net + vatAmount);
  const today = new Date().toISOString().slice(0, 10);

  const submit = async () => {
    if (!form || form.prefill.orderId !== orderId) return toast(tx("needOrder"));
    if (!form.customer.name.trim()) return toast(tx("needName"));
    if (!form.customer.address.trim()) return toast(tx("needAddress"));
    if (form.customer.email.trim() && !EMAIL.test(form.customer.email.trim())) return toast(tx("badEmail"));
    if (form.lines.length === 0 || form.lines.some((line) => !line.label.trim() || !(parseNum(line.qty) > 0))) return toast(tx("needLines"));
    if (!(gross > 0)) return toast(tx("needTotal"));
    if (form.dueDate && form.dueDate < today) return toast(tx("badDue"));

    const draft = {
      customer: {
        name: form.customer.name.trim(),
        company: form.customer.company.trim(),
        email: form.customer.email.trim(),
        phone: form.customer.phone.trim(),
        address: form.customer.address.trim(),
        vatId: form.customer.vatId.trim(),
      },
      details: form.details,
      lines: form.lines.map((line) => ({ label: line.label.trim(), detail: line.detail.trim(), qty: parseNum(line.qty), unit: line.unit.trim(), unitNet: parseNum(line.unitNet) })),
      vatRate: vat,
      ...(form.dueDate ? { dueDate: form.dueDate } : {}),
      quoteId: form.prefill.quote?.id ?? null,
    };

    setSaving(true);
    try {
      const answer = await sdk.http.post<{ invoice?: Invoice } & ApprovalAnswer>("/api/invoices", { orderId: form.prefill.orderId, draft });
      void mine.refetch();
      if (answer.invoice) {
        let failed = 0;
        for (const file of picked) if (!(await files.upload(answer.invoice.id, file))) failed += 1;
        router.push(`/${locale}${ADMIN_PATHS.invoices}?created=${encodeURIComponent(answer.invoice.number)}${failed ? `&failedFiles=${failed}` : ""}`);
      } else {
        router.push(`/${locale}${ADMIN_PATHS.invoices}?pending=${picked.length ? "files" : "1"}`);
      }
    } catch (error) {
      toast(error instanceof ApiError && error.code === "CONFLICT" ? tx("exists") : error instanceof ApiError && error.status === 422 && (error.details as { reason?: string } | undefined)?.reason === "ORDER_NOT_INVOICEABLE" ? tx("notYet") : error instanceof ApiError && error.status === 422 && error.message ? error.message : tx("failed"));
    } finally {
      setSaving(false);
    }
  };

  const field = (label: string, value: string, onChange: (value: string) => void, extra?: { type?: string; placeholder?: string; full?: boolean }) => (
    <label style={{ ...fieldLabel, ...(extra?.full ? { gridColumn: "1 / -1" } : {}) }}>
      {label}
      <input dir="auto" type={extra?.type ?? "text"} value={value} placeholder={extra?.placeholder} onChange={(event) => onChange(event.target.value)} style={input} />
    </label>
  );

  const orders = ready.data?.orders ?? [];
  const cell: CSSProperties = { ...input, height: 36, fontSize: 12.5, fontVariantNumeric: "tabular-nums" };

  if (!mayWrite) return <div role="alert" className="a-note is-error">{tx("noAccess")}</div>;

  return (
    <section data-screen-label="New invoice" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <button type="button" onClick={() => router.push(`/${locale}${ADMIN_PATHS.invoices}`)} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: 0, border: 0, background: "transparent", color: "#686c65", fontSize: 12.5, fontWeight: 600 }}>
          <span style={{ display: "grid", transform: rtl ? "scaleX(-1)" : undefined }}>
            <Icon d={ICONS.back} size={14} width={2.2} />
          </span>
          {tx("back")}
        </button>
        <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("title")}</h1>
        <p style={{ color: "#686c65", fontSize: 13, maxWidth: 720 }}>{tx("sub")}</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) min(340px,100%)", gap: 20, alignItems: "start" }} className="inv-grid">
        <style>{`@media (max-width:1100px){.inv-grid{grid-template-columns:minmax(0,1fr)!important}.inv-aside{position:static!important}}`}</style>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <Section id="i-order" icon={ICONS.doc} title={tx("secOrder")}>
            <label style={fieldLabel}>
              {tx("orderHint")}
              <select value={orderId} disabled={saving} onChange={(event) => void choose(event.target.value)} style={{ ...selectStyle, height: 42 }}>
                <option value="">{orders.length || ready.isLoading ? tx("chooseOrder") : tx("noOrders")}</option>
                {orders.map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.reference} · {order.company || order.contactName} · {money(order.totalGross)}
                  </option>
                ))}
                {orderId && !orders.some((order) => order.id === orderId) && form ? <option value={orderId}>{form.prefill.orderReference}</option> : null}
              </select>
            </label>
            {loading ? <p style={{ color: "#686c65", fontSize: 12.5 }}>{tx("loading")}</p> : null}
            {form ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span style={{ padding: "4px 10px", borderRadius: 999, background: "#f5f5f0", fontSize: 12, fontWeight: 600 }}>
                  <bdi>{form.prefill.orderReference}</bdi> · {tx("orderTotal", { sum: money(form.prefill.orderTotal) })}
                </span>
                {form.prefill.quote ? (
                  <span style={{ padding: "4px 10px", borderRadius: 999, background: "#eef2fb", color: "#3d5a99", fontSize: 12, fontWeight: 600 }}>{tx("fromQuote", { n: form.prefill.quote.number })}</span>
                ) : null}
              </div>
            ) : null}
          </Section>

          {form ? (
            <>
              <Section id="i-customer" icon={ICONS.customer} title={tx("secCustomer")}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))", gap: 12 }}>
                  <label style={fieldLabel}>
                    {tx("type")}
                    <select value={form.details.customerType} onChange={(event) => setDetails("customerType", event.target.value === "business" ? "business" : "private")} style={selectStyle}>
                      <option value="private">{tx("t_private")}</option>
                      <option value="business">{tx("t_business")}</option>
                    </select>
                  </label>
                  {form.details.customerType === "business" ? field(tx("company"), form.customer.company, (value) => setCustomer("company", value)) : null}
                  {field(tx("name"), form.customer.name, (value) => setCustomer("name", value))}
                  {field(tx("email"), form.customer.email, (value) => setCustomer("email", value), { type: "email" })}
                  {field(tx("phone"), form.customer.phone, (value) => setCustomer("phone", value), { type: "tel" })}
                  {form.details.customerType === "business" ? field(tx("vatId"), form.customer.vatId, (value) => setCustomer("vatId", value), { placeholder: "DE123456789" }) : null}
                  {field(tx("address"), form.customer.address, (value) => setCustomer("address", value), { full: true, placeholder: "Musterstraße 1, 40212 Düsseldorf" })}
                  <p style={{ gridColumn: "1 / -1", margin: "-4px 0 0", fontSize: 11.5, color: form.customer.address.trim() ? "#686c65" : "#b7122b" }}>
                    {form.customer.address.trim() ? tx("addressHint") : tx("needAddress")}
                  </p>
                </div>
              </Section>

              <Section id="i-service" icon={ICONS.services} title={tx("secService")}>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span style={{ fontSize: 11.5, color: "#686c65" }}>{tx("services")}</span>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    {form.details.services.map((name, i) => (
                      <span key={`${name}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 6px 4px 10px", borderRadius: 999, background: "#f5f5f0", fontSize: 12, fontWeight: 600 }}>
                        <bdi>{name}</bdi>
                        <button type="button" aria-label={tx("removeService")} onClick={() => setDetails("services", form.details.services.filter((_, j) => j !== i))} style={{ width: 20, height: 20, display: "grid", placeItems: "center", border: 0, borderRadius: "50%", background: "transparent", color: "#686c65", padding: 0 }}>
                          <Icon d={ICONS.close} size={11} width={2.4} />
                        </button>
                      </span>
                    ))}
                    <input
                      dir="auto"
                      value={newService}
                      placeholder={tx("addService")}
                      aria-label={tx("addService")}
                      onChange={(event) => setNewService(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && newService.trim()) {
                          event.preventDefault();
                          setDetails("services", [...form.details.services, newService.trim()]);
                          setNewService("");
                        }
                      }}
                      onBlur={() => {
                        if (!newService.trim()) return;
                        setDetails("services", [...form.details.services, newService.trim()]);
                        setNewService("");
                      }}
                      style={{ ...input, height: 32, width: 200, fontSize: 12.5 }}
                    />
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))", gap: 12 }}>
                  {field(tx("serviceFrom"), form.details.serviceFrom, (value) => setDetails("serviceFrom", value), { type: "date" })}
                  {field(tx("serviceTo"), form.details.serviceTo, (value) => setDetails("serviceTo", value), { type: "date" })}
                  {field(tx("fromAddress"), form.details.fromAddress, (value) => setDetails("fromAddress", value), { full: true })}
                  {field(tx("toAddress"), form.details.toAddress, (value) => setDetails("toAddress", value), { full: true })}
                </div>
                <label style={fieldLabel}>
                  {tx("description")}
                  <textarea dir="auto" rows={3} value={form.details.description} placeholder={tx("descriptionHint")} onChange={(event) => setDetails("description", event.target.value)} style={textArea} />
                </label>
              </Section>

              <Section id="i-lines" icon={ICONS.price} title={tx("secLines")}>
                <datalist id="invoice-units">
                  {UNITS.map((unit) => (
                    <option key={unit} value={unit} />
                  ))}
                </datalist>
                <div style={{ overflowX: "auto" }}>
                  <div style={{ minWidth: 570, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "grid", gridTemplateColumns: "minmax(150px,1fr) 64px 84px 104px 100px 28px", gap: 8, fontSize: 11, color: "#686c65" }}>
                      <span>{tx("lLabel")}</span>
                      <span>{tx("lQty")}</span>
                      <span>{tx("lUnit")}</span>
                      <span>{tx("lPrice")}</span>
                      <span style={{ textAlign: "end" }}>{tx("lTotal")}</span>
                      <span />
                    </div>
                    {form.lines.map((line, i) => (
                      <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(150px,1fr) 64px 84px 104px 100px 28px", gap: 8, alignItems: "start", paddingBottom: 8, borderBottom: "1px solid #f1f2ee" }}>
                        <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <input dir="auto" aria-label={tx("lLabel")} value={line.label} onChange={(event) => setLine(i, "label", event.target.value)} style={cell} />
                          <input dir="auto" aria-label={tx("lDetail")} placeholder={tx("lDetail")} value={line.detail} onChange={(event) => setLine(i, "detail", event.target.value)} style={{ ...cell, height: 30, fontSize: 12, color: "#4a514d" }} />
                        </span>
                        <input dir="auto" inputMode="decimal" aria-label={tx("lQty")} value={line.qty} onChange={(event) => setLine(i, "qty", event.target.value)} style={cell} />
                        <input dir="auto" list="invoice-units" aria-label={tx("lUnit")} value={line.unit} onChange={(event) => setLine(i, "unit", event.target.value)} style={cell} />
                        <input dir="auto" inputMode="decimal" aria-label={tx("lPrice")} value={line.unitNet} onChange={(event) => setLine(i, "unitNet", event.target.value)} style={cell} />
                        <b style={{ height: 36, display: "flex", alignItems: "center", justifyContent: "flex-end", fontSize: 13, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
                          <bdi>{money(lineNet(line))}</bdi>
                        </b>
                        <button type="button" aria-label={tx("removeLine")} onClick={() => setForm((current) => (current ? { ...current, lines: current.lines.filter((_, j) => j !== i) } : current))} style={{ width: 28, height: 36, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#686c65", padding: 0 }}>
                          <Icon d={ICONS.close} size={14} width={2.2} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                  <button type="button" onClick={() => setForm((current) => (current ? { ...current, lines: [...current.lines, { label: "", detail: "", qty: "1", unit: "", unitNet: "0" }] } : current))} style={{ ...button, minHeight: 36 }}>
                    <Icon d={ICONS.plus} size={12} width={2.6} />
                    {tx("addLine")}
                  </button>
                  <label style={{ ...fieldLabel, width: 160 }}>
                    {tx("vatRate")}
                    <select value={form.vatRate} onChange={(event) => setForm((current) => (current ? { ...current, vatRate: event.target.value } : current))} style={selectStyle}>
                      {[...new Set([...VAT_RATES, form.vatRate])].map((rate) => (
                        <option key={rate} value={rate}>
                          {rate} %
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "12px 16px", border: "1px solid #e3e5de", borderRadius: 10, background: "#fcfcfa", fontSize: 13 }}>
                  <Sum label={tx("net")} value={money(net)} />
                  <Sum label={tx("vat", { n: form.vatRate })} value={money(vatAmount)} />
                  <Sum label={tx("gross")} value={money(gross)} strong />
                </div>
              </Section>

              <Section id="i-payment" icon={ICONS.visit} title={tx("secPayment")}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))", gap: 12 }}>
                  <label style={fieldLabel}>
                    {tx("issueDate")}
                    <input value={tx("issueToday")} readOnly style={{ ...input, background: "#fafaf7", color: "#686c65" }} />
                  </label>
                  {field(tx("dueDate"), form.dueDate, (value) => setForm((current) => (current ? { ...current, dueDate: value } : current)), { type: "date" })}
                </div>
                <label style={fieldLabel}>
                  {tx("notes")}
                  <textarea dir="auto" rows={3} value={form.details.notes} onChange={(event) => setDetails("notes", event.target.value)} style={textArea} />
                </label>
              </Section>

              <Section id="i-files" icon={ICONS.files} title={tx("secFiles")}>
                <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx("filesHint")}</p>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  hidden
                  accept="application/pdf,.pdf,.xlsx,.xls,.csv"
                  onChange={(event) => {
                    const chosen = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    const fits = (file: File) => /\.(pdf|xlsx|xls|csv)$/i.test(file.name) && file.size <= FILE_MAX_BYTES;
                    const skipped = chosen.filter((file) => !fits(file));
                    if (skipped.length) toast(tx("skipped", { names: skipped.map((file) => file.name).join(", ") }));
                    setPicked((current) => [...current, ...chosen.filter(fits)]);
                  }}
                />
                <button type="button" onClick={() => fileInput.current?.click()} style={{ ...button, alignSelf: "flex-start", minHeight: 36 }}>
                  <Icon d="M12 16V4M7 9l5-5 5 5M4 20h16" size={13} width={2.2} />
                  {tx("pick")}
                </button>
                {picked.length ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {picked.map((file, i) => (
                      <FileRow key={`${file.name}-${i}`} file={{ name: file.name, contentType: file.type, bytes: file.size }} onRemove={() => setPicked((current) => current.filter((_, j) => j !== i))} />
                    ))}
                  </div>
                ) : null}
                {form.prefill.quote && form.prefill.quote.files.length ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 6 }}>
                    <small style={{ fontSize: 12, color: "#4a514d", fontWeight: 600 }}>{tx("quoteFiles", { n: form.prefill.quote.number })}</small>
                    {form.prefill.quote.files.map((file) => (
                      <FileRow key={file.id} file={file} />
                    ))}
                  </div>
                ) : null}
              </Section>
            </>
          ) : null}
        </div>

        <aside className="inv-aside" style={{ position: "sticky", top: 88, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
            <b style={{ fontSize: 14, fontWeight: 650 }}>{tx("summary")}</b>
            {form ? (
              <>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 12.5 }}>
                  <b style={{ fontSize: 13.5 }}>{form.customer.company || form.customer.name || "—"}</b>
                  {form.customer.company ? <span style={{ color: "#4a514d" }}>{form.customer.name}</span> : null}
                  {form.customer.address ? (
                    <span style={{ color: "#4a514d" }}>
                      <bdi>{form.customer.address}</bdi>
                    </span>
                  ) : null}
                  <span style={{ color: "#686c65" }}>
                    <bdi>{form.prefill.orderReference}</bdi>
                  </span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 10, borderTop: "1px solid #eceee9", fontSize: 12.5 }}>
                  <Sum label={tx("net")} value={money(net)} />
                  <Sum label={tx("vat", { n: form.vatRate })} value={money(vatAmount)} />
                  <Sum label={tx("gross")} value={money(gross)} strong />
                </div>
              </>
            ) : (
              <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx("needOrder")}</p>
            )}
            <button type="button" disabled={!form || saving} onClick={() => void submit()} style={{ ...button, justifyContent: "center", border: "1px solid #d71635", background: "#d71635", color: "#ffffff", opacity: !form ? 0.5 : 1 }}>
              {saving ? tx("creating") : tx("create")}
            </button>
            <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("draftNote")}</small>
          </div>
        </aside>
      </div>
    </section>
  );
}
