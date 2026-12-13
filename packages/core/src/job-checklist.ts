import type { Locale } from "./locale.js";

/**
 * What the team ticks off on the job day, by service, on the crew page; the
 * office sees the same list on the order. Keys are stored, labels are not,
 * so a label can be reworded without touching recorded days.
 */
type Label = Record<Locale, string>;

const ARRIVE: [string, Label] = ["arrive", { de: "Angekommen, Ablauf mit dem Kunden besprochen", en: "Arrived, plan agreed with the customer", ar: "الوصول ومناقشة الخطة مع الزبون", tr: "Varıldı, plan müşteriyle konuşuldu" }];
const HANDOVER: [string, Label] = ["handover", { de: "Abnahme mit dem Kunden gemacht", en: "Walk-through with the customer done", ar: "تمت المعاينة النهائية مع الزبون", tr: "Müşteriyle teslim kontrolü yapıldı" }];

const LISTS: Record<string, Array<[string, Label]>> = {
  moving: [
    ARRIVE,
    ["protect", { de: "Böden, Türen und Treppenhaus geschützt", en: "Floors, doors and stairwell protected", ar: "حماية الأرضيات والأبواب والدرج", tr: "Zemin, kapılar ve merdiven korundu" }],
    ["dismantle", { de: "Möbel abgebaut und verpackt", en: "Furniture dismantled and wrapped", ar: "فك الأثاث وتغليفه", tr: "Mobilyalar söküldü ve paketlendi" }],
    ["loaded", { de: "Alles verladen, Räume kontrolliert", en: "Everything loaded, rooms checked", ar: "تحميل كل شيء وتفقد الغرف", tr: "Her şey yüklendi, odalar kontrol edildi" }],
    ["unloaded", { de: "Alles entladen und an Ort und Stelle", en: "Everything unloaded and in place", ar: "تفريغ كل شيء ووضعه بمكانه", tr: "Her şey boşaltıldı ve yerleştirildi" }],
    ["assembled", { de: "Möbel aufgebaut", en: "Furniture reassembled", ar: "تركيب الأثاث", tr: "Mobilyalar kuruldu" }],
    HANDOVER,
  ],
  cleaning: [
    ARRIVE,
    ["kitchen", { de: "Küche gereinigt", en: "Kitchen cleaned", ar: "تنظيف المطبخ", tr: "Mutfak temizlendi" }],
    ["bath", { de: "Bad und WC gereinigt", en: "Bathroom and WC cleaned", ar: "تنظيف الحمام والمرحاض", tr: "Banyo ve WC temizlendi" }],
    ["rooms", { de: "Räume und Böden gereinigt", en: "Rooms and floors cleaned", ar: "تنظيف الغرف والأرضيات", tr: "Odalar ve zeminler temizlendi" }],
    ["windows", { de: "Fenster gereinigt", en: "Windows cleaned", ar: "تنظيف النوافذ", tr: "Pencereler temizlendi" }],
    HANDOVER,
  ],
  disposal: [
    ARRIVE,
    ["collected", { de: "Alle Teile abgeholt", en: "Every piece collected", ar: "استلام كل القطع", tr: "Tüm parçalar alındı" }],
    ["swept", { de: "Räume besenrein hinterlassen", en: "Rooms left broom-clean", ar: "ترك الغرف نظيفة", tr: "Odalar süpürülmüş bırakıldı" }],
    ["disposed", { de: "Ordnungsgemäß entsorgt", en: "Disposed of properly", ar: "التخلص منها بشكل نظامي", tr: "Usulüne uygun imha edildi" }],
    HANDOVER,
  ],
  renovation: [
    ARRIVE,
    ["protect", { de: "Abgedeckt und geschützt", en: "Covered and protected", ar: "التغطية والحماية", tr: "Örtüldü ve korundu" }],
    ["work", { de: "Arbeiten ausgeführt", en: "Work carried out", ar: "تنفيذ الأعمال", tr: "İşler yapıldı" }],
    ["cleanup", { de: "Baustelle gereinigt", en: "Site cleaned up", ar: "تنظيف موقع العمل", tr: "Çalışma alanı temizlendi" }],
    HANDOVER,
  ],
};

export interface ChecklistStep {
  key: string;
  label: string;
}

/** The steps for a service (an office-added service gets the general ones). */
export function jobChecklist(serviceType: string, locale: Locale): ChecklistStep[] {
  return (LISTS[serviceType] ?? [ARRIVE, ["work", LISTS.renovation![2]![1]], HANDOVER]).map(([key, label]) => ({ key, label: label[locale] ?? label.de }));
}

export function jobChecklistKeys(serviceType: string): string[] {
  return jobChecklist(serviceType, "de").map((step) => step.key);
}
