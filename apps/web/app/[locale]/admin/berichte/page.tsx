"use client";

import { ORDER_STATUS_LABELS } from "@mon/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { FilterSelect } from "@/app/components/admin/FilterSelect";
import { ORDER_STATUSES, SERVICE_TEXT, STATUS_DOT, STATUS_TEXT, cityOf, dateTag, dayKey, money, moneyShort, type OrderStatus } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { ACCENT, BarList, ChartCard, ColumnChart, Empty, Heatmap, INK, Legend, LineChart, SegBar, StackedColumns, type BarRow, type Series } from "./charts";

/**
 * Statistics: the one page for how the business is doing. It holds what the
 * old overview showed (KPI cards with the change against the previous
 * period, the performance chart, what needs attention, the next seven days,
 * the latest bookings, top areas, busiest days and team workload), what the
 * reports showed (revenue by month and by service, crew and vehicle use,
 * orders by status, the export) and the trends, customer and timing charts
 * added with them.
 *
 * Every figure is computed here from the orders `/api/admin/overview` and
 * `/api/admin/reports` return, merged by id, with the admin prototype's own
 * formulas; one period choice scopes the whole page.
 */

const TEXT = defineText({
  title: { de: "Statistiken", en: "Statistics", ar: "الإحصائيات", tr: "İstatistikler" },
  sub: {
    de: "Alles auf einen Blick: Umsatz, Aufträge, Kunden, Teams und was als Nächstes ansteht.",
    en: "Everything at a glance: revenue, orders, customers, teams and what’s coming up.",
    ar: "كل شيء في مكان واحد: الإيرادات والطلبات والزبائن والفرق وما ينتظرك قريباً.",
    tr: "Her şey tek bakışta: ciro, siparişler, müşteriler, ekipler ve sırada ne olduğu.",
  },
  per_7d: { de: "7 Tage", en: "7 days", ar: "7 أيام", tr: "7 gün" },
  per_30d: { de: "30 Tage", en: "30 days", ar: "30 يوماً", tr: "30 gün" },
  per_90d: { de: "90 Tage", en: "90 days", ar: "90 يوماً", tr: "90 gün" },
  per_12m: { de: "12 Monate", en: "12 months", ar: "12 شهراً", tr: "12 ay" },
  per_custom: { de: "Eigener Zeitraum", en: "Custom", ar: "فترة مخصصة", tr: "Özel" },
  rangeFrom: { de: "Von", en: "From", ar: "من", tr: "Başlangıç" },
  rangeTo: { de: "Bis", en: "To", ar: "إلى", tr: "Bitiş" },
  showLabel: { de: "Anzeigen", en: "Show", ar: "العرض", tr: "Göster" },
  periodLabel: { de: "Zeitraum", en: "Period", ar: "الفترة", tr: "Dönem" },
  partial: {
    de: "Zu viele Aufträge für diesen Zeitraum: Die Zahlen beruhen nur auf den neuesten {n}. Wählen Sie einen kürzeren Zeitraum für vollständige Werte.",
    en: "Too many orders in this period: the figures use only the newest {n}. Choose a shorter period for complete figures.",
    ar: "عدد الطلبات في هذه الفترة كبير جداً: الأرقام مبنية على أحدث {n} طلب فقط. اختر فترة أقصر لتحصل على أرقام كاملة.",
    tr: "Bu dönemde çok fazla sipariş var: rakamlar yalnızca en yeni {n} siparişe dayanıyor. Tam rakamlar için daha kısa bir dönem seçin.",
  },
  loadFailed: { de: "Die Statistiken konnten nicht geladen werden.", en: "The statistics could not be loaded.", ar: "تعذّر تحميل الإحصائيات.", tr: "İstatistikler yüklenemedi." },

  // KPI cards
  k_rev: { de: "Gebuchter Umsatz", en: "Booked revenue", ar: "قيمة الحجوزات", tr: "Rezerve ciro" },
  k_orders: { de: "Aufträge", en: "Orders", ar: "الطلبات", tr: "Siparişler" },
  k_aov: { de: "Durchschnittlicher Auftrag", en: "Average order", ar: "متوسط الطلب", tr: "Ortalama sipariş" },
  k_conv: { de: "Bestätigungsquote", en: "Confirmed rate", ar: "نسبة التأكيد", tr: "Onay oranı" },
  k_done: { de: "Erledigungsquote", en: "Completion rate", ar: "نسبة الإنجاز", tr: "Tamamlanma oranı" },
  k_cancel: { de: "Stornoquote", en: "Cancellation rate", ar: "نسبة الإلغاء", tr: "İptal oranı" },
  vsPrev: { de: "ggü. dem Vorzeitraum", en: "vs the previous period", ar: "مقارنة بالفترة السابقة", tr: "önceki döneme göre" },
  dNew: { de: "Neu", en: "New", ar: "جديد", tr: "Yeni" },
  cancelledN: { de: "{n} storniert", en: "{n} cancelled", ar: "{n, plural, zero {0 ملغاة} one {واحد ملغى} two {اثنان ملغيان} few {# ملغاة} many {# ملغى} other {# ملغى}}", tr: "{n} iptal" },
  pricedN: { de: "Aus {n} bepreisten Aufträgen (ohne stornierte)", en: "Across {n} priced orders (not cancelled)", ar: "من {n, plural, zero {0 طلبات مسعّرة} one {طلب واحد مسعّر} two {طلبين مسعّرين} few {# طلبات مسعّرة} many {# طلباً مسعّراً} other {# طلب مسعّر}} (دون الملغاة)", tr: "{n} fiyatlı siparişten (iptaller hariç)" },
  convSub: { de: "Bestätigt oder erledigt, von allen Aufträgen", en: "Confirmed or completed, out of all orders", ar: "المؤكدة أو المكتملة من بين كل الطلبات", tr: "Tüm siparişler içinde onaylı veya tamamlanmış" },
  pp: { de: " Pp.", en: " pp", ar: " نقطة", tr: " puan" },
  doneSub: { de: "Abgeschlossen von allen Aufträgen", en: "Completed out of all orders", ar: "المكتملة من بين كل الطلبات", tr: "Tüm siparişler içinde tamamlananlar" },
  cancelSub: { de: "Storniert von allen Aufträgen", en: "Cancelled out of all orders", ar: "الملغاة من بين كل الطلبات", tr: "Tüm siparişler içinde iptal edilenler" },

  // Attention
  attnNew: { de: "{n} neue Aufträge zu prüfen", en: "{n} new orders to review", ar: "{n, plural, zero {0 طلبات جديدة} one {طلب جديد واحد} two {طلبان جديدان} few {# طلبات جديدة} many {# طلباً جديداً} other {# طلب جديد}} بانتظار المراجعة", tr: "İncelenecek {n} yeni sipariş" },
  attnTeam: { de: "{n} Einsätze diese Woche ohne Team", en: "{n} jobs this week without a team", ar: "{n, plural, zero {0 مهام} one {مهمة واحدة} two {مهمتان} few {# مهام} many {# مهمة} other {# مهمة}} هذا الأسبوع بدون فريق", tr: "Bu hafta ekipsiz {n} iş" },
  attnRq: { de: "{n} Terminänderungen warten", en: "{n} date change requests waiting", ar: "{n, plural, zero {0 طلبات} one {طلب واحد} two {طلبان} few {# طلبات} many {# طلباً} other {# طلب}} لتغيير الموعد بانتظار الرد", tr: "Bekleyen {n} tarih değişikliği talebi" },

  // Performance
  perfTitle: { de: "Aufträge und Umsatz im Verlauf", en: "Orders and revenue over time", ar: "الطلبات والإيرادات عبر الوقت", tr: "Zaman içinde siparişler ve ciro" },
  perfSub_day: { de: "Je Tag", en: "Per day", ar: "لكل يوم", tr: "Günlük" },
  perfSub_week: { de: "Je Woche", en: "Per week", ar: "لكل أسبوع", tr: "Haftalık" },
  perfSub_month: { de: "Je Monat", en: "Per month", ar: "لكل شهر", tr: "Aylık" },
  m_rev: { de: "Umsatz", en: "Revenue", ar: "الإيرادات", tr: "Ciro" },
  m_cnt: { de: "Aufträge", en: "Orders", ar: "الطلبات", tr: "Siparişler" },
  ordersShort: { de: "Aufträge", en: "orders", ar: "طلبات", tr: "sipariş" },

  // Service and status
  svcTitle: { de: "Umsatz nach Leistung", en: "Revenue by service", ar: "الإيرادات حسب الخدمة", tr: "Hizmete göre ciro" },
  svcSub: { de: "Anteil am gebuchten Umsatz · {v}", en: "Share of booked revenue · {v}", ar: "حصة كل خدمة من قيمة الحجوزات · {v}", tr: "Rezerve cirodaki pay · {v}" },
  statusTitle: { de: "Aufträge nach Status", en: "Orders by status", ar: "الطلبات حسب الحالة", tr: "Duruma göre siparişler" },

  // Lists
  upTitle: { de: "Nächste 7 Tage", en: "Next 7 days", ar: "الأيام السبعة القادمة", tr: "Önümüzdeki 7 gün" },
  viewCal: { de: "Kalender öffnen", en: "Open calendar", ar: "فتح التقويم", tr: "Takvimi aç" },
  upEmpty: { de: "Keine Einsätze in den nächsten 7 Tagen.", en: "No jobs in the next 7 days.", ar: "لا توجد مهام في الأيام السبعة القادمة.", tr: "Önümüzdeki 7 günde iş yok." },
  moreJobs: { de: "+{n} weitere diese Woche", en: "+{n} more this week", ar: "+{n} أخرى هذا الأسبوع", tr: "Bu hafta +{n} iş daha" },
  recentTitle: { de: "Neueste Buchungen", en: "Latest bookings", ar: "آخر الحجوزات", tr: "Son rezervasyonlar" },
  viewAll: { de: "Alle ansehen", en: "View all", ar: "عرض الكل", tr: "Tümünü gör" },
  toQuote: { de: "Zu bepreisen", en: "To quote", ar: "بانتظار التسعير", tr: "Fiyatlanacak" },
  justNow: { de: "Gerade eben", en: "Just now", ar: "الآن", tr: "Az önce" },
  ago_m: { de: "vor {n} Min.", en: "{n} min ago", ar: "قبل {n, plural, zero {لحظات} one {دقيقة} two {دقيقتين} few {# دقائق} many {# دقيقة} other {# دقيقة}}", tr: "{n} dk önce" },
  ago_h: { de: "vor {n} Std.", en: "{n} h ago", ar: "قبل {n, plural, zero {لحظات} one {ساعة} two {ساعتين} few {# ساعات} many {# ساعة} other {# ساعة}}", tr: "{n} sa önce" },
  ago_d: { de: "vor {n} T.", en: "{n} d ago", ar: "قبل {n, plural, zero {اليوم} one {يوم} two {يومين} few {# أيام} many {# يوماً} other {# يوم}}", tr: "{n} gün önce" },
  noData: { de: "Noch keine Buchungen in diesem Zeitraum.", en: "No bookings in this period yet.", ar: "لا توجد حجوزات في هذه الفترة بعد.", tr: "Bu dönemde henüz rezervasyon yok." },

  // Section headings
  secTrends: { de: "Entwicklung", en: "Trends", ar: "الاتجاهات", tr: "Eğilimler" },
  secCustomers: { de: "Kunden und Abschluss", en: "Customers and conversion", ar: "الزبائن وتحويل الطلبات", tr: "Müşteriler ve dönüşüm" },
  secWhen: { de: "Wann und wo", en: "When and where", ar: "متى وأين", tr: "Ne zaman ve nerede" },
  secTeams: { de: "Teams und Fahrzeuge", en: "Teams and vehicles", ar: "الفرق والسيارات", tr: "Ekipler ve araçlar" },

  // Trends
  svcTimeTitle: { de: "Umsatz nach Leistung im Verlauf", en: "Revenue by service over time", ar: "الإيرادات حسب الخدمة عبر الوقت", tr: "Zaman içinde hizmete göre ciro" },
  total: { de: "Gesamt", en: "Total", ar: "المجموع", tr: "Toplam" },
  aovTitle: { de: "Durchschnittlicher Auftragswert", en: "Average order value", ar: "متوسط قيمة الطلب", tr: "Ortalama sipariş tutarı" },
  aovSub: { de: "Bepreiste, nicht stornierte Aufträge · im Zeitraum {v}", en: "Priced orders that weren’t cancelled · {v} for the period", ar: "الطلبات المسعّرة غير الملغاة · {v} للفترة كاملة", tr: "İptal edilmemiş fiyatlı siparişler · dönem için {v}" },
  rateTitle: { de: "Bestätigungs- und Stornoquote", en: "Confirmed and cancellation rate", ar: "نسبة التأكيد ونسبة الإلغاء", tr: "Onay ve iptal oranı" },
  rateSub: { de: "Nach Eingang des Auftrags", en: "By when the order came in", ar: "حسب تاريخ وصول الطلب", tr: "Siparişin geldiği zamana göre" },
  byMonth: { de: "Umsatz nach Monat", en: "Revenue by month", ar: "الإيرادات حسب الشهر", tr: "Aylara göre ciro" },
  byMonthSub: { de: "Letzte {n} Monate · der laufende Monat in Rot", en: "Last {n} months · this month in red", ar: "آخر {n} أشهر · الشهر الحالي بالأحمر", tr: "Son {n} ay · bu ay kırmızıyla" },

  // Customers
  funnelTitle: { de: "Von neu bis erledigt", en: "From new to completed", ar: "من طلب جديد إلى مكتمل", tr: "Yeniden tamamlanmışa" },
  funnelSub: { de: "Aufträge des Zeitraums · {open} noch neu · {cancelled} storniert", en: "This period’s orders · {open} still new · {cancelled} cancelled", ar: "طلبات هذه الفترة · {open} ما زالت جديدة · {cancelled} ملغاة", tr: "Bu dönemin siparişleri · {open} hâlâ yeni · {cancelled} iptal" },
  f_in: { de: "Eingegangen", en: "Received", ar: "واردة", tr: "Gelen" },
  f_priced: { de: "Bepreist", en: "Priced", ar: "مسعّرة", tr: "Fiyatlandı" },
  f_conf: ORDER_STATUS_LABELS.confirmed,
  f_done: ORDER_STATUS_LABELS.completed,
  custTypeTitle: { de: "Privat- und Geschäftskunden", en: "Private and business customers", ar: "الزبائن الأفراد والشركات", tr: "Bireysel ve kurumsal müşteriler" },
  private: { de: "Privat", en: "Private", ar: "أفراد", tr: "Bireysel" },
  business: { de: "Geschäftlich", en: "Business", ar: "شركات", tr: "Kurumsal" },
  byOrders: { de: "Nach Aufträgen", en: "By orders", ar: "حسب عدد الطلبات", tr: "Sipariş sayısına göre" },
  byRevenue: { de: "Nach Umsatz", en: "By revenue", ar: "حسب الإيرادات", tr: "Ciroya göre" },
  avgOrder: { de: "Ø Auftrag", en: "Avg order", ar: "متوسط الطلب", tr: "Ort. sipariş" },
  topCustTitle: { de: "Top-Kunden nach Umsatz", en: "Top customers by revenue", ar: "أهم الزبائن حسب الإيرادات", tr: "Ciroya göre en iyi müşteriler" },
  topCustSub: { de: "Nicht stornierte Aufträge des Zeitraums", en: "This period’s orders that weren’t cancelled", ar: "طلبات هذه الفترة غير الملغاة", tr: "Bu dönemin iptal edilmemiş siparişleri" },
  ordersN: { de: "{n} Aufträge", en: "{n} orders", ar: "{n, plural, zero {0 طلبات} one {طلب واحد} two {طلبان} few {# طلبات} many {# طلباً} other {# طلب}}", tr: "{n} sipariş" },
  sizeTitle: { de: "Auftragsgrößen", en: "Order sizes", ar: "أحجام الطلبات", tr: "Sipariş büyüklükleri" },
  sizeSub: { de: "Bepreiste Aufträge je Preisspanne", en: "Priced orders per price range", ar: "عدد الطلبات المسعّرة في كل شريحة سعرية", tr: "Fiyat aralığına göre fiyatlı siparişler" },

  // When and where
  heatTitle: { de: "Wann es passiert", en: "When it happens", ar: "متى يحدث ذلك", tr: "Ne zaman oluyor" },
  heatBooked: { de: "Buchungseingang", en: "Bookings come in", ar: "وصول الحجوزات", tr: "Rezervasyon gelişi" },
  heatJobs: { de: "Einsatzbeginn", en: "Jobs start", ar: "بدء المهام", tr: "İş başlangıcı" },
  heatSubBooked: { de: "Aufträge des Zeitraums nach Wochentag und Uhrzeit des Eingangs", en: "This period’s orders by weekday and hour they came in", ar: "طلبات هذه الفترة حسب اليوم والساعة التي وصلت فيها", tr: "Bu dönemin siparişleri, geldikleri gün ve saate göre" },
  heatSubJobs: { de: "Einsätze der Aufträge des Zeitraums nach Wochentag und geplanter Startzeit", en: "Jobs of this period’s orders by weekday and planned start time", ar: "مهام طلبات هذه الفترة حسب اليوم ووقت البدء المخطط", tr: "Bu dönemin siparişlerindeki işler, gün ve planlanan başlangıç saatine göre" },
  heatHint: { de: "Für die Zahl über ein Feld fahren.", en: "Hover a cell to see its number.", ar: "مرّر المؤشر فوق أي خانة لرؤية العدد.", tr: "Sayıyı görmek için bir hücrenin üzerine gelin." },
  heatCell: { de: "{day}, {from}–{to} Uhr: {n}", en: "{day}, {from}–{to}: {n}", ar: "{day}، {from}–{to}: {n}", tr: "{day}, {from}–{to}: {n}" },
  fewer: { de: "weniger", en: "fewer", ar: "أقل", tr: "daha az" },
  more: { de: "mehr", en: "more", ar: "أكثر", tr: "daha çok" },
  areasTitle: { de: "Top-Gebiete", en: "Top areas", ar: "أكثر المناطق طلباً", tr: "En çok bölgeler" },
  areasSub: { de: "Zielort eines Umzugs, sonst die Adresse · Aufträge · Umsatz", en: "A move’s new address, otherwise the address · orders · revenue", ar: "العنوان الجديد في النقل، وإلا عنوان الطلب · الطلبات · الإيرادات", tr: "Taşınmada yeni adres, diğerlerinde adres · sipariş · ciro" },
  daysTitle: { de: "Stärkste Tage", en: "Busiest days", ar: "أكثر الأيام انشغالاً", tr: "En yoğun günler" },
  daysSub: { de: "Einsätze je Wochentag", en: "Jobs per weekday", ar: "المهام حسب أيام الأسبوع", tr: "Haftanın günlerine göre işler" },
  leadTitle: { de: "Vorlauf bis zum Einsatz", en: "Lead time to the job", ar: "المدة بين الحجز وموعد التنفيذ", tr: "İşe kalan süre" },
  leadSub: { de: "Tage zwischen Buchung und Einsatztag · Median {n} Tage", en: "Days between booking and job day · median {n} days", ar: "الأيام بين الحجز ويوم التنفيذ · الوسيط {n} يوم", tr: "Rezervasyon ile iş günü arasındaki gün · medyan {n} gün" },
  leadRange: { de: "{r} Tage Vorlauf", en: "{r} days ahead", ar: "قبل {r} يوم", tr: "{r} gün önceden" },

  // Teams and vehicles
  teamsTitle: { de: "Team-Auslastung", en: "Team workload", ar: "عبء عمل الفرق", tr: "Ekip iş yükü" },
  teamsSub: { de: "Nächste 14 Tage · Einsätze, Stunden und Anteil an 80 h je Team", en: "Next 14 days · jobs, hours and share of 80 h per crew", ar: "الأيام الـ14 القادمة · المهام والساعات ونسبتها من 80 ساعة لكل فريق", tr: "Önümüzdeki 14 gün · iş, saat ve ekip başına 80 saatteki pay" },
  jobsN: { de: "{n} Einsätze", en: "{n} jobs", ar: "{n, plural, zero {0 مهام} one {مهمة واحدة} two {مهمتان} few {# مهام} many {# مهمة} other {# مهمة}}", tr: "{n} iş" },
  unassigned: { de: "Nicht zugewiesen", en: "Not assigned", ar: "غير معيّن", tr: "Atanmadı" },
  noTeams: { de: "Keine aktiven Teams.", en: "No active teams.", ar: "لا توجد فرق نشطة.", tr: "Aktif ekip yok." },
  vehTitle: { de: "Fahrzeug-Auslastung", en: "Vehicle use", ar: "إشغال السيارات", tr: "Araç kullanımı" },
  vehSub: { de: "Nächste 14 Tage · Stunden und Anteil an 80 h je Fahrzeug", en: "Next 14 days · hours and share of 80 h per vehicle", ar: "الأيام الـ14 القادمة · الساعات ونسبتها من 80 ساعة لكل سيارة", tr: "Önümüzdeki 14 gün · araç başına saat ve 80 saatteki pay" },
  noVehicles: { de: "Keine aktiven Fahrzeuge.", en: "No active vehicles.", ar: "لا توجد سيارات نشطة.", tr: "Aktif araç yok." },
  teamRevTitle: { de: "Umsatz und Aufträge je Team", en: "Revenue and orders by team", ar: "الإيرادات والطلبات لكل فريق", tr: "Ekip başına ciro ve sipariş" },
  teamRevSub: { de: "Nicht stornierte Aufträge des Zeitraums", en: "This period’s orders that weren’t cancelled", ar: "طلبات هذه الفترة غير الملغاة", tr: "Bu dönemin iptal edilmemiş siparişleri" },

  // Tables
  showTable: { de: "Tabelle", en: "Table", ar: "جدول", tr: "Tablo" },
  showChart: { de: "Diagramm", en: "Chart", ar: "رسم بياني", tr: "Grafik" },
  colPeriod: { de: "Zeitraum", en: "Period", ar: "الفترة", tr: "Dönem" },
  colName: { de: "Name", en: "Name", ar: "الاسم", tr: "Ad" },
  colCount: { de: "Anzahl", en: "Count", ar: "العدد", tr: "Adet" },
  colShare: { de: "Anteil", en: "Share", ar: "الحصة", tr: "Pay" },
  colRange: { de: "Spanne", en: "Range", ar: "الشريحة", tr: "Aralık" },
  colHours: { de: "Stunden", en: "Hours", ar: "الساعات", tr: "Saat" },
  colDay: { de: "Wochentag", en: "Weekday", ar: "اليوم", tr: "Gün" },
});

interface OverviewOrder {
  id: string;
  reference: string;
  status: OrderStatus;
  serviceType: string;
  totalGross: string;
  contactName: string;
  originAddress: string;
  destinationAddress: string | null;
  scheduledDate: string | null;
  scheduledTime: string | null;
  scheduledSecondDate: string | null;
  teamId: string | null;
  createdAt: string;
}

interface Overview {
  orders: OverviewOrder[];
  /** True when the server stopped at its cap and older orders are missing. */
  truncated?: boolean;
  teams: { id: string; name: string; area: string | null }[];
  dateRequests: { count: number; firstOrderId: string | null };
}

interface ReportOrder {
  id: string;
  reference: string;
  status: OrderStatus;
  serviceType: string;
  customerType?: "private" | "business";
  totalGross: string;
  contactName: string;
  company: string | null;
  originAddress: string;
  destinationAddress: string | null;
  scheduledDate: string | null;
  scheduledSecondDate: string | null;
  estimatedHours: string | null;
  teamId: string | null;
  vehicleId: string | null;
  createdAt: string;
}

interface Report {
  orders: ReportOrder[];
  truncated?: boolean;
  teams: { id: string; name: string; area: string | null }[];
  vehicles: { id: string; name: string; plate: string | null }[];
}

/** An order as both endpoints know it, merged by id. */
interface StatOrder {
  id: string;
  reference: string;
  status: OrderStatus;
  serviceType: string;
  totalGross: string;
  contactName: string;
  originAddress: string;
  destinationAddress: string | null;
  scheduledDate: string | null;
  scheduledSecondDate: string | null;
  teamId: string | null;
  createdAt: string;
  scheduledTime?: string | null;
  customerType?: "private" | "business";
  company?: string | null;
  estimatedHours?: string | null;
  vehicleId?: string | null;
}

type Preset = "7d" | "30d" | "90d" | "12m";
type Period = Preset | "custom";
const PERIODS: Period[] = ["7d", "30d", "90d", "12m", "custom"];
/** What the overview reads: its 13 weeks and 12 calendar months reach that far back. */
const OVERVIEW_DAYS: Record<Preset, number> = { "7d": 7, "30d": 30, "90d": 91, "12m": 366 };
/** The period's days for the report and its export (7..400). */
const REPORT_DAYS: Record<Preset, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };

interface Span {
  from: Date;
  to: Date;
  days: number;
}

const dayDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

function spanOf(from: string, to: string): Span | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return null;
  const start = dayDate(from);
  const end = dayDate(to);
  return { from: start, to: end, days: Math.round((+end - +start) / DAY) + 1 };
}

const DAY = 864e5;
const UP = "M7 17 17 7M9 7h8v8";
const DOWN = "M7 7l10 10M17 9v8H9";
/** Ten working days of eight hours: what one crew or one vehicle has in two weeks. */
const CAPACITY_HOURS = 10 * 8;
/** A working day, for splitting a two-day job's hours. */
const DAY_HOURS = 8;
/** The prototype's job lengths when an order has no estimate of its own. */
const DEFAULT_HOURS: Record<string, number> = { moving: 6, cleaning: 4, disposal: 2, renovation: 6 };
/**
 * The service colours of this page's charts, in stacking order: the brand's
 * red, yellow and green stepped so the four tell apart for colour-blind
 * readers too (checked with the dataviz palette validator).
 */
const SERVICE_ORDER = ["moving", "cleaning", "renovation", "disposal"] as const;
const SERVICE_CHART: Record<string, string> = { moving: "#d71635", cleaning: "#d19a00", renovation: "#2f8a5b", disposal: "#3a6fb0" };
const OTHER_COLOUR = "#686c65";
const CUSTOMER_COLOURS = { private: "#d71635", business: "#3a6fb0" } as const;
/** The lead-time bins, in days before the job. */
const LEAD_BINS: { label: string; from: number; to: number }[] = [
  { label: "0–1", from: -Infinity, to: 1 },
  { label: "2–3", from: 2, to: 3 },
  { label: "4–7", from: 4, to: 7 },
  { label: "8–14", from: 8, to: 14 },
  { label: "15–30", from: 15, to: 30 },
  { label: "31–60", from: 31, to: 60 },
  { label: "60+", from: 61, to: Infinity },
];
/** The order-size bins, in euros. */
const SIZE_BINS: { label: string; from: number; to: number }[] = [
  { label: "<250", from: 0, to: 250 },
  { label: "250–500", from: 250, to: 500 },
  { label: "500–1k", from: 500, to: 1000 },
  { label: "1k–2k", from: 1000, to: 2000 },
  { label: "2k–5k", from: 2000, to: 5000 },
  { label: "5k+", from: 5000, to: Infinity },
];

const pctText = (x: number) => `${Math.round(x * 100)}%`;
const hoursText = (h: number) => `${Math.round(h * 10) / 10} h`;
const countText = (v: number) => String(Math.round(v));

export default function StatisticsPage() {
  return (
    <AdminShell view="reports">
      <Statistics />
    </AdminShell>
  );
}

function Statistics() {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const sx = useText(SERVICE_TEXT);
  const st = useText(STATUS_TEXT);
  const router = useRouter();
  const [period, setPeriod] = useState<Period>("30d");
  const [customFrom, setCustomFrom] = useState(() => dayKey(new Date(Date.now() - 29 * DAY)));
  const [customTo, setCustomTo] = useState(() => dayKey(new Date()));
  const [metric, setMetric] = useState<"rev" | "cnt">("rev");
  const [heatMode, setHeatMode] = useState<"booked" | "jobs">("booked");
  // Today's date follows the browser's clock and time zone, so it waits for
  // the browser: rendered on the server (UTC) it disagreed with it.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);

  const rtl = LOCALE_META[locale].dir === "rtl";
  const loc = dateTag(locale);
  const next = rtl ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6";
  const href = (path: string) => `/${locale}${path}`;
  const openOrder = (id: string) => router.push(href(`${ADMIN_PATHS.orders}/${id}`));
  const customSpan = useMemo(() => (period === "custom" ? spanOf(customFrom, customTo) : null), [period, customFrom, customTo]);
  const preset: Preset = period === "custom" ? "30d" : period;
  const days = customSpan ? Math.min(400, Math.max(7, customSpan.days)) : REPORT_DAYS[preset];
  const fetchFrom = customSpan
    ? dayKey(new Date(Math.min(+customSpan.from - customSpan.days * DAY, +new Date(customSpan.from.getFullYear(), customSpan.from.getMonth() - 1, 1))))
    : "";
  const fromQuery = fetchFrom ? `&from=${fetchFrom}` : "";

  const overview = useQuery({
    queryKey: ["admin", "overview", OVERVIEW_DAYS[preset], fetchFrom],
    queryFn: () => sdk.http.get<Overview>(`/api/admin/overview?days=${OVERVIEW_DAYS[preset]}${fromQuery}`),
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
  });
  const report = useQuery({
    queryKey: ["admin", "reports", days, fetchFrom],
    queryFn: () => sdk.http.get<Report>(`/api/admin/reports?days=${days}${fromQuery}`),
    refetchInterval: 60_000,
    placeholderData: (previous) => previous,
  });
  const counts = useQuery({
    queryKey: ["admin", "counts"],
    queryFn: () => sdk.http.get<{ newOrders: number; unreadInbox: number }>("/api/admin/counts"),
    refetchInterval: 30_000,
  });

  const view = useMemo(() => {
    const serviceName = (key: string) => (key in SERVICE_TEXT ? sx(key as keyof typeof SERVICE_TEXT) : key);
    const merged = new Map<string, StatOrder>();
    for (const o of report.data?.orders ?? []) merged.set(o.id, { ...o });
    for (const o of overview.data?.orders ?? []) merged.set(o.id, { ...merged.get(o.id), ...o });
    const orders = [...merged.values()].map((o) => ({ ...o, total: Number.parseFloat(o.totalGross) || 0, created: new Date(o.createdAt).getTime() }));
    type O = (typeof orders)[number];
    const teams = overview.data?.teams ?? report.data?.teams ?? [];
    const vehicles = report.data?.vehicles ?? [];
    const today = customSpan ? customSpan.to : new Date();
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    // The time buckets: days, weeks or months, as the prototype cuts them.
    const grain: "day" | "week" | "month" = customSpan
      ? customSpan.days > 180
        ? "month"
        : customSpan.days > 31
          ? "week"
          : "day"
      : period === "12m"
        ? "month"
        : period === "90d"
          ? "week"
          : "day";
    const buckets: { a: Date; b: Date; label: string; full: string }[] = [];
    if (customSpan) {
      const end = new Date(customSpan.to.getFullYear(), customSpan.to.getMonth(), customSpan.to.getDate() + 1);
      let a = customSpan.from;
      while (+a < +end) {
        const step =
          grain === "month"
            ? new Date(a.getFullYear(), a.getMonth() + 1, 1)
            : grain === "week"
              ? new Date(a.getFullYear(), a.getMonth(), a.getDate() + 7)
              : new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1);
        const b = +step < +end ? step : end;
        const last = new Date(b.getFullYear(), b.getMonth(), b.getDate() - 1);
        const short = a.toLocaleDateString(loc, grain === "month" ? { month: "short" } : { day: "numeric", month: "short" });
        const full =
          grain === "day"
            ? a.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" })
            : `${a.toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${last.toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}`;
        buckets.push({ a, b, label: grain === "day" && customSpan.days <= 7 ? a.toLocaleDateString(loc, { weekday: "short" }) : short, full });
        a = b;
      }
    } else if (grain === "month") {
      for (let i = 11; i >= 0; i -= 1) {
        const a = new Date(t0.getFullYear(), t0.getMonth() - i, 1);
        const b = new Date(t0.getFullYear(), t0.getMonth() - i + 1, 1);
        buckets.push({ a, b, label: a.toLocaleDateString(loc, { month: "short" }), full: a.toLocaleDateString(loc, { month: "long", year: "numeric" }) });
      }
    } else if (grain === "week") {
      for (let i = 12; i >= 0; i -= 1) {
        const b = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 1 - i * 7);
        const a = new Date(b.getFullYear(), b.getMonth(), b.getDate() - 7);
        const last = new Date(b.getFullYear(), b.getMonth(), b.getDate() - 1);
        buckets.push({
          a,
          b,
          label: a.toLocaleDateString(loc, { day: "numeric", month: "short" }),
          full: `${a.toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${last.toLocaleDateString(loc, { day: "numeric", month: "short" })}`,
        });
      }
    } else {
      const n = period === "7d" ? 7 : 30;
      for (let i = n - 1; i >= 0; i -= 1) {
        const a = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() - i);
        const b = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() - i + 1);
        buckets.push({ a, b, label: n === 7 ? a.toLocaleDateString(loc, { weekday: "short" }) : String(a.getDate()), full: a.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" }) });
      }
    }
    const axisBuckets = buckets.map((b) => ({ label: b.label, full: b.full }));

    const pA = +buckets[0]!.a;
    const pB = +buckets[buckets.length - 1]!.b;
    const span = pB - pA;
    const inRange = (o: O, a: number, b: number) => o.created >= a && o.created < b;
    const cur = orders.filter((o) => inRange(o, pA, pB));
    const prev = orders.filter((o) => inRange(o, pA - span, pA));
    const perBucket = buckets.map((b) => cur.filter((o) => inRange(o, +b.a, +b.b)));
    const live = (list: O[]) => list.filter((o) => o.status !== "cancelled");
    const rev = (list: O[]) => live(list).reduce((sum, o) => sum + o.total, 0);
    const priced = (list: O[]) => live(list).filter((o) => o.total > 0);
    const aov = (list: O[]) => (priced(list).length ? rev(list) / priced(list).length : 0);
    // Out of all orders, like the completed and cancelled rates and the
    // funnel: it used to leave new orders out (60 % here, 46 % in the funnel).
    const conv = (list: O[]) => (list.length ? list.filter((o) => o.status === "confirmed" || o.status === "completed").length / list.length : 0);
    const share = (list: O[], status: OrderStatus) => (list.length ? list.filter((o) => o.status === status).length / list.length : 0);
    const delta = (c: number, p: number) => (p ? ((c - p) / p) * 100 : null);
    // A rate's change is told in percentage points: 26 % → 8 % is "−18 pp",
    // not "−69 %".
    const points = (c: number, p: number, hadPrevious: boolean) => (hadPrevious ? (c - p) * 100 : null);
    const series = (f: (list: O[]) => number) => perBucket.map(f);
    const spark = (values: number[]) => {
      const max = Math.max(...values, 0) || 1;
      return values.map((v, i) => `${(values.length === 1 ? 50 : (i / (values.length - 1)) * 100).toFixed(2)},${(27 - (v / max) * 22).toFixed(2)}`).join(" ");
    };
    const pct = (d: number | null, unit = "%") => (d == null ? "" : `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d))}${unit}`);

    // ── KPI cards: one revenue card, the change against the previous period.
    const kpi = (label: string, value: string, d: number | null, sub: string, values: number[], hero: boolean, current: number, upIsGood = true, unit = "%") => ({
      fresh: d == null && current > 0,
      label,
      value,
      sub,
      hero,
      d,
      delta: pct(d, unit),
      up: d == null || d >= 0,
      // Green when the change goes the good way: up for revenue, down for cancellations.
      good: d == null || (d >= 0) === upIsGood,
      spark: spark(values),
    });
    const ppUnit = tx("pp");
    const kpis = [
      kpi(tx("k_rev"), money(rev(cur)), delta(rev(cur), rev(prev)), tx("vsPrev"), series(rev), true, rev(cur)),
      kpi(tx("k_orders"), String(cur.length), delta(cur.length, prev.length), tx("cancelledN", { n: cur.filter((o) => o.status === "cancelled").length }), series((l) => l.length), false, cur.length),
      kpi(tx("k_aov"), money(aov(cur)), delta(aov(cur), aov(prev)), tx("pricedN", { n: priced(cur).length }), series(aov), false, aov(cur)),
      kpi(tx("k_conv"), pctText(conv(cur)), points(conv(cur), conv(prev), prev.length > 0), tx("convSub"), series(conv), false, conv(cur), true, ppUnit),
      kpi(tx("k_done"), pctText(share(cur, "completed")), points(share(cur, "completed"), share(prev, "completed"), prev.length > 0), tx("doneSub"), series((l) => share(l, "completed")), false, share(cur, "completed"), true, ppUnit),
      kpi(tx("k_cancel"), pctText(share(cur, "cancelled")), points(share(cur, "cancelled"), share(prev, "cancelled"), prev.length > 0), tx("cancelSub"), series((l) => share(l, "cancelled")), false, share(cur, "cancelled"), false, ppUnit),
    ];

    // ── Performance: orders or revenue per bucket.
    const counting = metric === "cnt";
    const perf = buckets.map((b, i) => ({ label: b.label, full: b.full, value: counting ? (perBucket[i] ?? []).length : rev(perBucket[i] ?? []) }));
    const perfTable = {
      head: [tx("colPeriod"), tx("m_cnt"), tx("m_rev")],
      rows: buckets.map((b, i) => [b.full, (perBucket[i] ?? []).length, money(rev(perBucket[i] ?? []))]),
    };
    const perfDelta = counting ? delta(cur.length, prev.length) : delta(rev(cur), rev(prev));

    // ── Revenue by service: one card for the old service mix and the report's bars.
    const svcMap: Record<string, number> = {};
    live(cur).forEach((o) => {
      if (o.total > 0) svcMap[o.serviceType] = (svcMap[o.serviceType] ?? 0) + o.total;
    });
    const svcSum = Object.values(svcMap).reduce((a, b) => a + b, 0);
    const colourOf = (key: string) => SERVICE_CHART[key] ?? OTHER_COLOUR;
    const bySvc: BarRow[] = Object.entries(svcMap)
      .sort((a, b) => b[1] - a[1])
      .map(([key, v]) => ({ key, label: serviceName(key), value: v, display: `${money(v)} · ${pctText(v / (svcSum || 1))}`, colour: colourOf(key), swatch: colourOf(key) }));

    // ── Orders by status: the old pipeline and the report's status bar.
    const statusN = cur.length || 1;
    const status = ORDER_STATUSES.map((key) => {
      const n = cur.filter((o) => o.status === key).length;
      return { key, label: st(key), n, share: n / statusN };
    });

    // ── Revenue by service over time.
    const svcKeys = [...SERVICE_ORDER.filter((k) => cur.some((o) => o.serviceType === k)), ...[...new Set(cur.map((o) => o.serviceType))].filter((k) => !(SERVICE_ORDER as readonly string[]).includes(k))];
    const svcSeries: Series[] = svcKeys.map((key) => ({
      key,
      name: serviceName(key),
      colour: colourOf(key),
      values: perBucket.map((list) => rev(list.filter((o) => o.serviceType === key))),
    }));
    const svcTimeTable = {
      head: [tx("colPeriod"), ...svcSeries.map((s) => s.name), tx("total")],
      rows: buckets.map((b, i) => [b.full, ...svcSeries.map((s) => money(s.values[i] ?? 0)), money(rev(perBucket[i] ?? []))]),
    };

    // ── Average order value and the two rates per bucket.
    const aovSeries: Series[] = [{ key: "aov", name: tx("aovTitle"), colour: ACCENT, values: perBucket.map((l) => (priced(l).length ? aov(l) : null)) }];
    const rateSeries: Series[] = [
      { key: "conf", name: tx("k_conv"), colour: "#3a6fb0", values: perBucket.map((l) => (l.some((o) => o.status !== "quoted") ? conv(l) : null)) },
      { key: "cancel", name: tx("k_cancel"), colour: ACCENT, values: perBucket.map((l) => (l.length ? share(l, "cancelled") : null)) },
    ];
    const rateTop = Math.max(0, ...rateSeries.flatMap((s) => s.values.map((v) => v ?? 0)));
    const rateTable = {
      head: [tx("colPeriod"), tx("k_orders"), tx("k_conv"), tx("k_cancel")],
      rows: buckets.map((b, i) => [b.full, (perBucket[i] ?? []).length, rateSeries[0]!.values[i] == null ? "—" : pctText(rateSeries[0]!.values[i]!), rateSeries[1]!.values[i] == null ? "—" : pctText(rateSeries[1]!.values[i]!)]),
    };
    const aovTable = {
      head: [tx("colPeriod"), tx("f_priced"), tx("aovTitle")],
      rows: buckets.map((b, i) => [b.full, priced(perBucket[i] ?? []).length, aovSeries[0]!.values[i] == null ? "—" : money(aovSeries[0]!.values[i]!)]),
    };

    // ── Revenue by month (the report's chart): six months, twelve for a year.
    const NM = customSpan
      ? Math.min(12, Math.max(2, (customSpan.to.getFullYear() - customSpan.from.getFullYear()) * 12 + customSpan.to.getMonth() - customSpan.from.getMonth() + 1))
      : period === "12m"
        ? 12
        : 6;
    const months = Array.from({ length: NM }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth() - (NM - 1 - i), 1);
      const key = dayKey(d).slice(0, 7);
      const value = orders.filter((o) => o.status !== "cancelled" && dayKey(new Date(o.created)).slice(0, 7) === key).reduce((n, o) => n + o.total, 0);
      return { label: d.toLocaleDateString(loc, { month: "short" }), full: d.toLocaleDateString(loc, { month: "long", year: "numeric" }), value };
    });

    // ── Funnel: received → priced → confirmed → completed.
    const confirmedN = cur.filter((o) => o.status === "confirmed" || o.status === "completed").length;
    const funnelSteps = [
      { key: "in", label: tx("f_in"), n: cur.length },
      { key: "priced", label: tx("f_priced"), n: cur.filter((o) => o.total > 0).length },
      { key: "conf", label: tx("f_conf"), n: confirmedN },
      { key: "done", label: tx("f_done"), n: cur.filter((o) => o.status === "completed").length },
    ];
    const funnel: BarRow[] = funnelSteps.map((s) => ({ key: s.key, label: s.label, value: s.n, display: `${s.n} · ${pctText(s.n / (cur.length || 1))}`, colour: ACCENT }));

    // ── Private and business customers.
    const typed = cur.filter((o) => o.customerType);
    const custTypes = (["private", "business"] as const).map((key) => {
      const list = typed.filter((o) => o.customerType === key);
      // Counted as the average is: priced orders that were not cancelled
      // ("13 orders · 8,381.56 €" beside an average of 931.28 € did not add up).
      return { key, name: tx(key), colour: CUSTOMER_COLOURS[key], n: priced(list).length, revenue: rev(list), aov: aov(list) };
    });

    // ── Top customers by revenue: the company, or the contact's name.
    const customers = new Map<string, { name: string; revenue: number; n: number }>();
    live(cur).forEach((o) => {
      const name = (o.company?.trim() || o.contactName.trim()) || "—";
      const key = name.toLowerCase();
      const row = customers.get(key) ?? { name, revenue: 0, n: 0 };
      row.revenue += o.total;
      row.n += 1;
      customers.set(key, row);
    });
    const topCustomers: BarRow[] = [...customers.entries()]
      .filter(([, c]) => c.revenue > 0)
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 8)
      .map(([key, c]) => ({ key, label: c.name, value: c.revenue, display: money(c.revenue), sub: tx("ordersN", { n: c.n }) }));

    // ── Order sizes.
    const sizes = SIZE_BINS.map((bin) => ({ label: bin.label, full: `${bin.label} €`, value: priced(cur).filter((o) => o.total >= bin.from && o.total < bin.to).length }));

    // ── Lead time: days from booking to the (first) job day.
    const leads: number[] = [];
    live(cur).forEach((o) => {
      if (!o.scheduledDate) return;
      const booked = new Date(o.created);
      const bookedDay = new Date(booked.getFullYear(), booked.getMonth(), booked.getDate()).getTime();
      leads.push(Math.round((new Date(`${o.scheduledDate}T00:00:00`).getTime() - bookedDay) / DAY));
    });
    const leadBins = LEAD_BINS.map((bin) => ({ label: bin.label, full: tx("leadRange", { r: bin.label }), value: leads.filter((d) => d >= bin.from && d <= bin.to).length }));
    const sortedLeads = [...leads].sort((a, b) => a - b);
    const median = sortedLeads.length
      ? sortedLeads.length % 2
        ? sortedLeads[(sortedLeads.length - 1) / 2]!
        : Math.round((sortedLeads[sortedLeads.length / 2 - 1]! + sortedLeads[sortedLeads.length / 2]!) / 2)
      : 0;

    // ── Heatmaps: weekday × hour, Monday first.
    const monday = new Date(2024, 0, 1);
    const weekdays = Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * DAY));
    const weekdayShort = weekdays.map((d) => d.toLocaleDateString(loc, { weekday: "short" }));
    const weekdayLong = weekdays.map((d) => d.toLocaleDateString(loc, { weekday: "long" }));
    const grid = (points: { day: number; hour: number }[]) => {
      const hours = points.map((p) => p.hour);
      const from = Math.min(8, ...hours);
      const to = Math.max(18, ...hours);
      const cols = Array.from({ length: to - from + 1 }, (_, i) => from + i);
      const values = weekdays.map((_, d) => cols.map((h) => points.filter((p) => p.day === d && p.hour === h).length));
      return { cols, values, n: points.length };
    };
    const heatBooked = grid(cur.map((o) => ({ day: (new Date(o.created).getDay() + 6) % 7, hour: new Date(o.created).getHours() })));
    const heatJobs = grid(
      live(cur)
        .filter((o) => o.scheduledDate && o.scheduledTime)
        .map((o) => ({ day: (new Date(`${o.scheduledDate}T00:00:00`).getDay() + 6) % 7, hour: Math.min(23, Number.parseInt(o.scheduledTime!.slice(0, 2), 10) || 0) })),
    );

    // ── Jobs: every scheduled day of every live order.
    const k0 = dayKey(t0);
    const k7 = dayKey(new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 6));
    const k14 = dayKey(new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 13));
    const jobs: { o: O; date: string; time: string; hours: number }[] = [];
    orders.forEach((o) => {
      if (o.status === "cancelled") return;
      const totalHours = Number.parseFloat(o.estimatedHours ?? "") || DEFAULT_HOURS[o.serviceType] || 6;
      const first = o.scheduledSecondDate ? Math.min(totalHours, DAY_HOURS) : totalHours;
      if (o.scheduledDate) jobs.push({ o, date: o.scheduledDate, time: o.scheduledTime?.slice(0, 5) ?? "", hours: first });
      if (o.scheduledSecondDate) jobs.push({ o, date: o.scheduledSecondDate, time: "", hours: Math.max(totalHours - first, 0) });
    });
    const week = jobs.filter((j) => j.date >= k0 && j.date <= k7).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const teamName = (id: string | null) => {
      const team = teams.find((t) => t.id === id);
      return team ? [team.name, team.area].filter(Boolean).join(" · ") : "";
    };

    // ── Busiest days: jobs per weekday.
    const weekdayCount = [0, 0, 0, 0, 0, 0, 0];
    jobs.forEach((j) => {
      weekdayCount[(new Date(`${j.date}T00:00:00`).getDay() + 6) % 7]! += 1;
    });
    const busiest = weekdayCount.map((n, i) => ({ label: weekdayShort[i]!, full: weekdayLong[i]!, value: n }));
    const busiestMax = Math.max(...weekdayCount);

    // ── Top areas: where the work ends up.
    const cityMap: Record<string, { n: number; v: number }> = {};
    live(cur).forEach((o) => {
      const city = cityOf(o.destinationAddress || o.originAddress);
      if (!city) return;
      cityMap[city] ??= { n: 0, v: 0 };
      cityMap[city]!.n += 1;
      cityMap[city]!.v += o.total;
    });
    const areas: BarRow[] = Object.entries(cityMap)
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 6)
      .map(([label, c], i) => ({ key: label, label, value: c.n, display: `${c.n} · ${moneyShort(c.v)}`, colour: i === 0 ? ACCENT : INK }));

    // ── Team workload over the next 14 days: jobs, hours and the share of 80 h.
    const soon = jobs.filter((j) => j.date >= k0 && j.date <= k14);
    const teamLoad = teams.map((t) => {
      const mine = soon.filter((j) => j.o.teamId === t.id);
      const h = mine.reduce((n, j) => n + j.hours, 0);
      const p = Math.min(1, h / CAPACITY_HOURS);
      return { key: t.id, label: [t.name, t.area].filter(Boolean).join(" · "), value: p, display: `${tx("jobsN", { n: mine.length })} · ${hoursText(h)} · ${pctText(p)}`, colour: p > 0.85 ? ACCENT : INK, jobs: mine.length, hours: h };
    });
    const unassignedSoon = soon.filter((j) => !j.o.teamId).length;
    // Vehicles drive moves and clearances; cleaning and renovation crews come without one.
    const vehicleLoad: BarRow[] = vehicles.map((v) => {
      const h = soon.filter((j) => (j.o.serviceType === "moving" || j.o.serviceType === "disposal") && j.o.vehicleId === v.id).reduce((n, j) => n + j.hours, 0);
      const p = Math.min(1, h / CAPACITY_HOURS);
      return { key: v.id, label: v.name, value: p, display: `${hoursText(h)} · ${pctText(p)}`, colour: p > 0.85 ? ACCENT : INK };
    });

    // ── Revenue and orders by team over the period.
    const byTeamMap = new Map<string, { revenue: number; n: number }>();
    live(cur).forEach((o) => {
      const key = o.teamId ?? "";
      const row = byTeamMap.get(key) ?? { revenue: 0, n: 0 };
      row.revenue += o.total;
      row.n += 1;
      byTeamMap.set(key, row);
    });
    const teamRevenue: BarRow[] = [...byTeamMap.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue || b[1].n - a[1].n)
      .map(([key, r]) => ({ key: key || "none", label: key ? teamName(key) || "—" : tx("unassigned"), value: r.revenue, display: money(r.revenue), sub: tx("ordersN", { n: r.n }), colour: key ? INK : "#ffcb08" }));

    return {
      kpis,
      grain,
      axisBuckets,
      perf,
      perfTable,
      perfDelta,
      perfTotal: counting ? String(cur.length) : money(rev(cur)),
      pct,
      counting,
      bySvc,
      svcSum,
      status,
      svcSeries,
      svcTimeTable,
      aovSeries,
      aovTable,
      aovAll: aov(cur),
      rateSeries,
      rateTop,
      rateTable,
      months,
      funnel,
      funnelOpen: cur.filter((o) => o.status === "quoted").length,
      funnelCancelled: cur.filter((o) => o.status === "cancelled").length,
      custTypes,
      typedN: typed.length,
      topCustomers,
      sizes,
      leadBins,
      leadsN: leads.length,
      median,
      weekdayShort,
      weekdayLong,
      heatBooked,
      heatJobs,
      week,
      teamName,
      k0,
      recent: [...orders].sort((a, b) => b.created - a.created).slice(0, 6),
      busiest,
      busiestMax,
      areas,
      teamLoad,
      unassignedSoon,
      vehicleLoad,
      teamRevenue,
      unassignedWeek: week.filter((j) => !j.o.teamId).length,
      curN: cur.length,
    };
  }, [overview.data, report.data, period, customSpan, metric, loc, tx, sx, st]);

  const ago = (iso: string) => {
    const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (minutes < 1) return tx("justNow");
    if (minutes < 60) return tx("ago_m", { n: minutes });
    if (minutes < 1440) return tx("ago_h", { n: Math.round(minutes / 60) });
    return tx("ago_d", { n: Math.round(minutes / 1440) });
  };

  const newCount = counts.data?.newOrders ?? 0;
  const requests = overview.data?.dateRequests;
  const attention = [
    requests?.count && requests.firstOrderId ? { key: "rq", label: tx("attnRq", { n: requests.count }), dot: "#ffcb08", go: () => openOrder(requests.firstOrderId!) } : null,
    newCount ? { key: "new", label: tx("attnNew", { n: newCount }), dot: "#ffcb08", go: () => router.push(`${href(ADMIN_PATHS.orders)}?status=quoted`) } : null,
    view.unassignedWeek ? { key: "team", label: tx("attnTeam", { n: view.unassignedWeek }), dot: "#d71635", go: () => router.push(href(ADMIN_PATHS.calendar)) } : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  const loaded = Boolean(overview.data || report.data);
  const stale = overview.isPlaceholderData || report.isPlaceholderData;
  const toggle = { table: tx("showTable"), chart: tx("showChart") };
  const chevron = (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={next} />
    </svg>
  );
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))", gap: 14 } as const;
  const heading = (text: string) => (
    <h2 className="a-eyebrow" style={{ marginTop: 10 }}>
      <i />
      {text}
    </h2>
  );
  const heat = view[heatMode === "booked" ? "heatBooked" : "heatJobs"];
  const hourText = (h: number) => `${String(h).padStart(2, "0")}:00`;

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="a-page-head" style={{ paddingBottom: 4 }}>
        <div style={{ minWidth: 0 }}>
          <span className="a-eyebrow" style={{ textTransform: "none" }}>
            <i />
            {now ? now.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : " "}
          </span>
          <h1 style={{ marginTop: 10 }}>{tx("title")}</h1>
          <p>{tx("sub")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <FilterSelect label={tx("periodLabel")} value={period} onChange={setPeriod} options={PERIODS.map((p) => ({ value: p, label: tx(`per_${p}`) }))} />
          {period === "custom" ? (
            <>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
                {tx("rangeFrom")}
                <input type="date" value={customFrom} max={customTo || undefined} onChange={(event) => setCustomFrom(event.target.value)} style={{ height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12.5 }} />
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
                {tx("rangeTo")}
                <input type="date" value={customTo} min={customFrom || undefined} onChange={(event) => setCustomTo(event.target.value)} style={{ height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12.5 }} />
              </label>
            </>
          ) : null}
          {/* The period's orders; every export waits for the owner's approval (except the owner's). */}
          <ExportButton
            dataset="reports"
            filters={customSpan ? { from: customFrom, to: customTo } : { days }}
            title={`${tx("title")} · ${customSpan ? `${customFrom} – ${customTo}` : tx(`per_${period}`)}`}
            fileName={customSpan ? `report-${customFrom}-${customTo}` : `report-${days}d`}
            disabled={!report.data || (period === "custom" && !customSpan)}
          />
        </div>
      </div>

      {overview.isError || report.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}
      {overview.data?.truncated || report.data?.truncated ? (
        <div className="a-note is-warn" role="status">
          {tx("partial").replace("{n}", (50_000).toLocaleString(loc))}
        </div>
      ) : null}

      {attention.length ? (
        <div className="a-attn">
          {attention.map((item) => (
            <button key={item.key} type="button" onClick={item.go}>
              <i style={{ background: item.dot }} />
              {item.label}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#d71635" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={next} />
              </svg>
            </button>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 16, opacity: stale ? 0.55 : 1, transition: "opacity .2s" }}>
        {/* ── KPI cards ─────────────────────────────────────────────── */}
        {/* Six cards: three by two on a desktop, two by three on a tablet, one column on a phone. */}
        <div className="a-kpis" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))" }}>
          {view.kpis.map((k) => (
            <div key={k.label} className={`a-kpi${k.hero ? " is-red" : ""}`}>
              <div className="a-kpi-top">
                <span>{k.label}</span>
                {k.d != null ? (
                  <span className={`a-delta ${k.good ? "is-up" : "is-down"}`}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={k.up ? UP : DOWN} />
                    </svg>
                    <span dir="ltr">{k.delta}</span>
                  </span>
                ) : (
                  // Nothing in the previous period to compare with: "New" when
                  // there is something now, a dash when there is nothing at all.
                  <span className="a-delta is-flat">{k.fresh ? tx("dNew") : "—"}</span>
                )}
              </div>
              <b style={{ fontVariantNumeric: "normal" }}>
                <span dir="ltr">{loaded ? k.value : "—"}</span>
              </b>
              <small>{k.sub}</small>
              <svg className="a-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
                <polygon points={`${k.spark} 100,30 0,30`} fill={k.hero ? "rgba(255,255,255,.14)" : "rgba(215,22,53,.07)"} />
                <polyline points={k.spark} fill="none" stroke={k.hero ? "#ffcb08" : "#d71635"} strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
            </div>
          ))}
        </div>

        {/* ── Performance, revenue by service, orders by status ─────── */}
        <div className="a-grid a-ov-main">
          <ChartCard
            title={tx("perfTitle")}
            sub={
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {tx(`perfSub_${view.grain}`)} ·
                <b className="a-num" style={{ fontSize: 13, fontWeight: 650, color: INK }}>
                  <span dir="ltr">{view.perfTotal}</span>
                </b>
                {view.perfDelta != null ? (
                  <span className={`a-delta ${view.perfDelta < 0 ? "is-down" : "is-up"}`}>
                    <span dir="ltr">{view.pct(view.perfDelta)}</span>
                  </span>
                ) : (
                  <span className="a-delta is-flat">{view.curN ? tx("dNew") : "—"}</span>
                )}
                <span>{tx("vsPrev")}</span>
              </span>
            }
            aside={
              <FilterSelect label={tx("showLabel")} value={metric} onChange={setMetric} options={[{ value: "rev", label: tx("m_rev") }, { value: "cnt", label: tx("m_cnt") }]} />
            }
            table={view.perfTable}
            toggle={toggle}
          >
            <ColumnChart
              points={view.perf}
              format={view.counting ? (v) => `${countText(v)} ${tx("ordersShort")}` : money}
              axis={view.counting ? countText : moneyShort}
              integer={view.counting}
              height={220}
            />
          </ChartCard>

          <div className="a-card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <h2>{tx("svcTitle")}</h2>
              <p className="a-card-sub" style={{ marginTop: 3 }}>
                {tx("svcSub", { v: money(view.svcSum) })}
              </p>
            </div>
            {view.bySvc.length ? <BarList rows={view.bySvc} /> : <Empty>{tx("noData")}</Empty>}
            <div style={{ marginTop: "auto", paddingTop: 14, borderTop: "1px solid #eef0ea", display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="a-card-label">{tx("statusTitle")}</span>
              <div style={{ display: "flex", gap: 2, height: 8 }}>
                {view.curN ? (
                  view.status
                    .filter((s) => s.n > 0)
                    .map((s) => <div key={s.key} title={`${s.label}: ${s.n}`} style={{ flex: `${s.n} 0 0`, minWidth: 3, borderRadius: 4, background: STATUS_DOT[s.key] }} />)
                ) : (
                  <div style={{ flex: 1, borderRadius: 4, background: "#f1f1ea" }} />
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 16px" }}>
                {view.status.map((s) => (
                  <span key={s.key} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12 }}>
                    <i style={{ display: "block", width: 8, height: 8, borderRadius: "50%", background: STATUS_DOT[s.key], flex: "none" }} />
                    <span style={{ flex: 1 }}>{s.label}</span>
                    <b className="a-num" style={{ fontWeight: 650 }} dir="ltr">
                      {s.n} · {pctText(s.share)}
                    </b>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ── Next 7 days, latest bookings ──────────────────────────── */}
        <div className="a-grid a-ov-split">
          <div className="a-card is-tight">
            <div className="a-card-head">
              <h2>{tx("upTitle")}</h2>
              <button type="button" className="a-link-btn" onClick={() => router.push(href(ADMIN_PATHS.calendar))}>
                {tx("viewCal")}
                {chevron}
              </button>
            </div>
            {view.week.slice(0, 6).map((job, i) => {
              const day = new Date(`${job.date}T00:00:00`);
              const today = job.date === view.k0;
              const team = view.teamName(job.o.teamId);
              return (
                <button key={`${job.o.id}-${job.date}-${i}`} type="button" className="a-row-btn" style={{ gap: 14, padding: "11px 2px" }} onClick={() => openOrder(job.o.id)}>
                  <span style={{ width: 46, height: 50, borderRadius: 8, background: today ? "#d71635" : "#f5f5f0", color: today ? "#ffffff" : "#252b28", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flex: "none" }}>
                    <small style={{ fontSize: 10, fontWeight: 600 }}>{day.toLocaleDateString(loc, { weekday: "short" })}</small>
                    <b style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.1 }}>{day.getDate()}</b>
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                      <i style={{ display: "block", width: 8, height: 8, borderRadius: 2, background: SERVICE_CHART[job.o.serviceType] ?? OTHER_COLOUR, flex: "none" }} />
                      <b style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {job.o.serviceType in SERVICE_TEXT ? sx(job.o.serviceType as keyof typeof SERVICE_TEXT) : job.o.serviceType} · {job.o.contactName}
                      </b>
                    </span>
                    <small style={{ fontSize: 11.5, color: "#686c65" }}>{job.time || day.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" })}</small>
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: team ? "#686c65" : "#b7122b", whiteSpace: "nowrap" }}>{team || tx("unassigned")}</span>
                </button>
              );
            })}
            {view.week.length > 6 ? <p style={{ padding: "10px 2px 6px", borderTop: "1px solid #eef0ea", fontSize: 12, color: "#686c65" }}>{tx("moreJobs", { n: view.week.length - 6 })}</p> : null}
            {view.week.length === 0 ? <p className="a-empty">{tx("upEmpty")}</p> : null}
          </div>

          <div className="a-card is-tight">
            <div className="a-card-head">
              <h2>{tx("recentTitle")}</h2>
              <button type="button" className="a-link-btn" onClick={() => router.push(href(ADMIN_PATHS.orders))}>
                {tx("viewAll")}
                {chevron}
              </button>
            </div>
            {view.recent.map((o) => (
              <button key={o.id} type="button" className="a-row-btn" onClick={() => openOrder(o.id)}>
                <span style={{ position: "relative", width: 34, height: 34, borderRadius: "50%", background: "#fff6f6", color: "#d71635", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700, flex: "none" }}>
                  {o.contactName.trim().charAt(0).toUpperCase() || "?"}
                  <i style={{ position: "absolute", bottom: -1, insetInlineEnd: -1, display: "block", width: 11, height: 11, borderRadius: "50%", background: STATUS_DOT[o.status], border: "2px solid #ffffff" }} />
                </span>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <b style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.contactName}</b>
                  <small style={{ fontSize: 11.5, color: "#686c65", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {o.serviceType in SERVICE_TEXT ? sx(o.serviceType as keyof typeof SERVICE_TEXT) : o.serviceType} · {ago(o.createdAt)}
                  </small>
                </span>
                <b className="a-num" style={{ fontSize: 13, fontWeight: 650, whiteSpace: "nowrap" }}>
                  <span dir="ltr">{o.total > 0 ? money(o.total) : tx("toQuote")}</span>
                </b>
              </button>
            ))}
            {view.recent.length === 0 ? <p className="a-empty">{tx("noData")}</p> : null}
          </div>
        </div>

        {/* ── Trends ────────────────────────────────────────────────── */}
        {heading(tx("secTrends"))}
        <div style={grid}>
          <ChartCard title={tx("svcTimeTitle")} sub={tx(`perfSub_${view.grain}`)} table={view.svcTimeTable} toggle={toggle} wide>
            {view.svcSeries.length ? <StackedColumns buckets={view.axisBuckets} series={view.svcSeries} format={money} axis={moneyShort} totalLabel={tx("total")} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
          <ChartCard title={tx("aovTitle")} sub={tx("aovSub", { v: money(view.aovAll) })} table={view.aovTable} toggle={toggle}>
            {view.aovSeries[0]!.values.some((v) => v != null) ? <LineChart buckets={view.axisBuckets} series={view.aovSeries} format={money} axis={moneyShort} fallbackMax={400} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
          <ChartCard title={tx("rateTitle")} sub={tx("rateSub")} table={view.rateTable} toggle={toggle}>
            {view.curN ? (
              <LineChart buckets={view.axisBuckets} series={view.rateSeries} format={pctText} axis={pctText} fixedMax={view.rateTop > 0.5 ? 1 : view.rateTop > 0.25 ? 0.5 : 0.25} />
            ) : (
              <Empty>{tx("noData")}</Empty>
            )}
          </ChartCard>
          <ChartCard
            title={tx("byMonth")}
            sub={tx("byMonthSub", { n: view.months.length })}
            table={{ head: [tx("colPeriod"), tx("m_rev")], rows: view.months.map((m) => [m.full, money(m.value)]) }}
            toggle={toggle}
          >
            <ColumnChart points={view.months} format={money} axis={moneyShort} highlight={view.months.length - 1} height={190} />
          </ChartCard>
        </div>

        {/* ── Customers and conversion ──────────────────────────────── */}
        {heading(tx("secCustomers"))}
        <div style={grid}>
          <ChartCard title={tx("funnelTitle")} sub={tx("funnelSub", { open: view.funnelOpen, cancelled: view.funnelCancelled })}>
            {view.curN ? <BarList rows={view.funnel} colour={ACCENT} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
          <ChartCard
            title={tx("custTypeTitle")}
            table={{
              head: [tx("colName"), tx("k_orders"), tx("m_rev"), tx("avgOrder")],
              rows: view.custTypes.map((c) => [c.name, c.n, money(c.revenue), money(c.aov)]),
            }}
            toggle={toggle}
          >
            {view.typedN ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <Legend items={view.custTypes.map((c) => ({ key: c.key, name: c.name, colour: c.colour }))} />
                <SegBar caption={tx("byOrders")} parts={view.custTypes.map((c) => ({ key: c.key, name: c.name, value: c.n, colour: c.colour, display: tx("ordersN", { n: c.n }) }))} />
                <SegBar caption={tx("byRevenue")} parts={view.custTypes.map((c) => ({ key: c.key, name: c.name, value: c.revenue, colour: c.colour, display: money(c.revenue) }))} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  {view.custTypes.map((c) => (
                    <div key={c.key} style={{ display: "flex", flexDirection: "column", gap: 2, padding: "10px 12px", borderRadius: 8, background: "#fafaf7" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#686c65" }}>
                        <i style={{ display: "block", width: 8, height: 8, borderRadius: 2, background: c.colour }} />
                        {c.name} · {tx("avgOrder")}
                      </span>
                      <b style={{ fontSize: 16, fontWeight: 650 }}>
                        <span dir="ltr">{money(c.aov)}</span>
                      </b>
                      <small style={{ fontSize: 11, color: "#686c65" }}>
                        {tx("ordersN", { n: c.n })} · <span dir="ltr">{money(c.revenue)}</span>
                      </small>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <Empty>{tx("noData")}</Empty>
            )}
          </ChartCard>
          <ChartCard title={tx("topCustTitle")} sub={tx("topCustSub")}>
            {view.topCustomers.length ? <BarList rows={view.topCustomers.map((r, i) => ({ ...r, colour: i === 0 ? ACCENT : INK }))} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
          <ChartCard
            title={tx("sizeTitle")}
            sub={tx("sizeSub")}
            table={{ head: [tx("colRange"), tx("colCount")], rows: view.sizes.map((s) => [s.full, s.value]) }}
            toggle={toggle}
          >
            {view.sizes.some((s) => s.value > 0) ? <ColumnChart points={view.sizes} format={countText} axis={countText} integer height={170} every={1} colour={INK} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
        </div>

        {/* ── When and where ────────────────────────────────────────── */}
        {heading(tx("secWhen"))}
        <div style={grid}>
          <ChartCard
            wide
            title={tx("heatTitle")}
            sub={tx(heatMode === "booked" ? "heatSubBooked" : "heatSubJobs")}
            aside={
              <FilterSelect label={tx("showLabel")} value={heatMode} onChange={setHeatMode} options={[{ value: "booked", label: tx("heatBooked") }, { value: "jobs", label: tx("heatJobs") }]} />
            }
            table={{
              head: [tx("colDay"), ...heat.cols.map(hourText), tx("total")],
              rows: view.weekdayLong.map((d, r) => [d, ...(heat.values[r] ?? []), (heat.values[r] ?? []).reduce((a, b) => a + b, 0)]),
            }}
            toggle={toggle}
          >
            {heat.n ? (
              <Heatmap
                rows={view.weekdayShort}
                cols={heat.cols.map(String)}
                values={heat.values}
                describe={(r, c, n) => tx("heatCell", { day: view.weekdayLong[r] ?? "", from: hourText(heat.cols[c] ?? 0), to: hourText(((heat.cols[c] ?? 0) + 1) % 24), n })}
                hint={tx("heatHint")}
                totalLabel={tx("total")}
                low={tx("fewer")}
                high={tx("more")}
                every={heat.cols.length > 14 ? 3 : 2}
              />
            ) : (
              <Empty>{tx("noData")}</Empty>
            )}
          </ChartCard>
          <ChartCard title={tx("daysTitle")} sub={tx("daysSub")} table={{ head: [tx("colDay"), tx("colCount")], rows: view.busiest.map((b) => [b.full, b.value]) }} toggle={toggle}>
            {view.busiestMax > 0 ? (
              <ColumnChart points={view.busiest} format={(v) => tx("jobsN", { n: countText(v) })} axis={countText} integer height={160} every={1} highlight={view.busiest.findIndex((b) => b.value === view.busiestMax)} />
            ) : (
              <Empty>{tx("noData")}</Empty>
            )}
          </ChartCard>
          <ChartCard title={tx("areasTitle")} sub={tx("areasSub")}>
            {view.areas.length ? <BarList rows={view.areas} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
          <ChartCard
            title={tx("leadTitle")}
            sub={tx("leadSub", { n: view.median })}
            table={{ head: [tx("colRange"), tx("colCount")], rows: view.leadBins.map((b) => [b.full, b.value]) }}
            toggle={toggle}
          >
            {view.leadsN ? <ColumnChart points={view.leadBins} format={countText} axis={countText} integer height={170} every={1} colour={INK} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
        </div>

        {/* ── Teams and vehicles ────────────────────────────────────── */}
        {heading(tx("secTeams"))}
        <div style={grid}>
          <ChartCard
            title={tx("teamsTitle")}
            sub={tx("teamsSub")}
            table={{
              head: [tx("colName"), tx("k_orders"), tx("colHours"), tx("colShare")],
              rows: [...view.teamLoad.map((t) => [t.label, t.jobs, hoursText(t.hours), pctText(t.value)]), [tx("unassigned"), view.unassignedSoon, "—", "—"]],
            }}
            toggle={toggle}
          >
            {view.teamLoad.length ? <BarList rows={view.teamLoad} max={1} /> : <Empty>{tx("noTeams")}</Empty>}
            <button
              type="button"
              className="a-row-btn"
              style={{ justifyContent: "space-between", fontSize: 12.5 }}
              onClick={() => router.push(href(ADMIN_PATHS.calendar))}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                <i style={{ display: "block", width: 8, height: 8, borderRadius: "50%", background: view.unassignedSoon ? "#ffcb08" : "#d6d9d1" }} />
                {tx("unassigned")}
              </span>
              <b style={{ fontWeight: 650, color: view.unassignedSoon ? "#b7122b" : "#4a514d" }}>{tx("jobsN", { n: view.unassignedSoon })}</b>
            </button>
          </ChartCard>
          <ChartCard title={tx("teamRevTitle")} sub={tx("teamRevSub")}>
            {view.teamRevenue.length ? <BarList rows={view.teamRevenue} /> : <Empty>{tx("noData")}</Empty>}
          </ChartCard>
          <ChartCard title={tx("vehTitle")} sub={tx("vehSub")}>
            {view.vehicleLoad.length ? <BarList rows={view.vehicleLoad} max={1} /> : <Empty>{tx("noVehicles")}</Empty>}
          </ChartCard>
        </div>
      </div>
    </section>
  );
}
