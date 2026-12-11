import { DATASETS, type Lang } from "../exports/datasets.js";
import { renderTableXlsx } from "../exports/workbook.js";
import { stateOf, type CustomerSnapshot, type InvoiceRow } from "./invoices.service.js";

const WORDS = {
  de: { title: "Rechnungen für den Steuerberater", sheet: "Rechnungen", note: "Für den DATEV-Import verwenden Sie die separate DATEV-CSV-Datei.", draft: "Entwurf", sent: "Versendet", paid: "Bezahlt", overdue: "Überfällig", cancelled: "Storniert" },
  en: { title: "Invoices for the accountant", sheet: "Invoices", note: "Use the separate DATEV CSV file to import into DATEV.", draft: "Draft", sent: "Sent", paid: "Paid", overdue: "Overdue", cancelled: "Cancelled" },
  ar: { title: "الفواتير للمحاسب", sheet: "الفواتير", note: "للاستيراد إلى DATEV، استخدم ملف DATEV بصيغة CSV المنفصل.", draft: "مسودة", sent: "مُرسلة", paid: "مدفوعة", overdue: "متأخرة", cancelled: "ملغاة" },
  tr: { title: "Muhasebeci için faturalar", sheet: "Faturalar", note: "DATEV'e aktarmak için ayrı DATEV CSV dosyasını kullanın.", draft: "Taslak", sent: "Gönderildi", paid: "Ödendi", overdue: "Gecikmiş", cancelled: "İptal edildi" },
};

export function renderAccountantXlsx(invoices: InvoiceRow[], month: string, lang: Lang, companyName: string): Promise<Buffer> {
  const words = WORDS[lang];
  const locale = { de: "de-DE", en: "en-GB", ar: "ar-DE", tr: "tr-TR" }[lang];
  const period = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  return renderTableXlsx({
    title: words.title,
    sheetName: words.sheet,
    subtitle: `${companyName} / ${period}`,
    note: words.note,
    creator: companyName,
    lang,
    totals: true,
    columns: DATASETS.invoices.columns.map((column) => ({ ...column, label: column.label[lang] })),
    rows: [...invoices].sort((first, second) => first.number.localeCompare(second.number)).map((invoice) => ({
      number: invoice.number,
      order: (invoice.customer as CustomerSnapshot).reference ?? null,
      status: words[stateOf(invoice)],
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      customer: invoice.customer.name,
      company: invoice.customer.company ?? null,
      net: Number(invoice.netAmount),
      vat: Number(invoice.vatAmount),
      gross: Number(invoice.totalGross),
      paidAt: invoice.paidAt?.toISOString() ?? null,
    })),
  });
}
