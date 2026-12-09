import type { Cond, InsuranceField, InsuranceList, InsuranceListKey, InsuranceOption, InsurancePart, InsuranceProduct, InsuranceSection, PartType, Requirement, Words } from "./types.js";

const w = (de: string, en: string, ar: string, tr: string): Words => ({ de, en, ar, tr });

const o = (key: string, de: string, en: string, ar: string, tr: string, exclusive = false): InsuranceOption => ({ key, label: w(de, en, ar, tr), ...(exclusive ? { exclusive: true } : {}) });

const same = (key: string, label: string): InsuranceOption => ({ key, label: w(label, label, label, label) });

function f(key: string, type: InsuranceField["type"], label: Words, german: string, required: Requirement, extra: Partial<InsuranceField> = {}): InsuranceField {
  return { key, type, label, german, required, ...extra };
}

function p(key: string, type: PartType, label: Words, extra: Partial<InsurancePart> = {}): InsurancePart {
  return { key, type, label, ...extra };
}

const only = (...products: InsuranceProduct[]) => ({ products });
const when = (cond: Cond): Requirement => ({ when: cond });
const yes = (field: string): Cond => ({ field, yes: true });

const NAME = w("Name", "Name", "الاسم", "Ad");
const ADDRESS = w("Anschrift", "Address", "العنوان", "Adres");
const PHONE = w("Telefon", "Phone", "الهاتف", "Telefon");
const EMAIL = w("E-Mail", "Email", "البريد الإلكتروني", "E-posta");
const DETAILS = w("Angaben", "Details", "التفاصيل", "Ayrıntılar");
const DESCRIPTION = w("Beschreibung", "Description", "الوصف", "Açıklama");
const VALUE = w("Wert", "Value", "القيمة", "Değer");
const SUM = w("Summe", "Sum insured", "مبلغ التغطية", "Teminat tutarı");
const CURRENT = w("Aktuell", "Current", "الحالي", "Mevcut");
const DESIRED = w("Gewünscht", "Desired", "المطلوب", "İstenen");
const OTHER = (key = "other") => o(key, "Sonstige", "Other", "أخرى", "Diğer");
const NONE = (key = "none") => o(key, "Keine", "None", "لا شيء", "Hiçbiri", true);

export const PRODUCT_OPTIONS: readonly InsuranceOption[] = [
  o("liability", "Betriebshaftpflicht", "Business liability", "المسؤولية المدنية للشركة", "İşletme sorumluluk sigortası"),
  o("environmental", "Umwelthaftpflicht", "Environmental", "المسؤولية البيئية", "Çevre sorumluluk sigortası"),
  o("moving", "Möbelspedition / Verkehrshaftung", "Moving / carrier liability", "نقل الأثاث ومسؤولية الناقل", "Eşya taşımacılığı / taşıyıcı sorumluluğu"),
  o("warehouse", "Lager", "Warehouse", "المستودعات", "Depo"),
  o("vehicles", "Kfz / Fahrzeuge", "Vehicles", "المركبات", "Araçlar"),
  o("contents", "Inhalt / Betriebseinrichtung", "Contents", "المحتويات والمكاتب", "İçerik / işletme donanımı"),
];

export const SERVICE_OPTIONS: readonly InsuranceOption[] = [
  o("regular_cleaning", "Unterhaltsreinigung (Gebäude/Büro)", "Regular building/office cleaning", "تنظيف دوري للمباني والمكاتب", "Düzenli bina/ofis temizliği"),
  o("glass_facade", "Glas- und Fassadenreinigung", "Glass & facade cleaning", "تنظيف الزجاج والواجهات", "Cam ve cephe temizliği"),
  o("deep_sanitary", "Grund- und Sanitärreinigung", "Deep/sanitary cleaning", "تنظيف عميق وصحي", "Derin/sıhhi temizlik"),
  o("post_construction", "Bauendreinigung", "Post-construction cleaning", "تنظيف ما بعد البناء", "İnşaat sonrası temizlik"),
  o("industrial", "Industriereinigung", "Industrial cleaning", "التنظيف الصناعي", "Endüstriyel temizlik"),
  o("medical", "Reinigung medizinischer Einrichtungen", "Medical facility cleaning", "تنظيف المنشآت الطبية", "Sağlık tesisi temizliği"),
  o("disinfection_pest", "Desinfektion & Schädlingsbekämpfung", "Disinfection & pest control", "التعقيم ومكافحة الآفات", "Dezenfeksiyon ve haşere kontrolü"),
  o("caretaker", "Hausmeisterdienste", "Caretaker services (Hausmeister)", "خدمات صيانة المباني (هاوسمايستر)", "Bina bakım hizmetleri (Hausmeister)"),
  o("winter", "Winterdienst", "Winter service (Winterdienst)", "خدمة الشتاء وإزالة الثلج", "Kış hizmeti (Winterdienst)"),
  o("household_moving", "Privatumzüge", "Household moving", "نقل أثاث المنازل", "Ev taşımacılığı"),
  o("new_furniture", "Neumöbeltransport", "New-furniture transport", "نقل الأثاث الجديد", "Yeni mobilya taşıma"),
  o("assembly", "Möbel- und Küchenmontage", "Furniture/kitchen assembly", "تركيب الأثاث والمطابخ", "Mobilya/mutfak montajı"),
  o("storage", "Lagerung", "Storage", "التخزين", "Depolama"),
  o("renovation", "Renovierung", "Renovation", "الترميم", "Tadilat"),
  o("painting", "Malerarbeiten", "Painting", "الدهان", "Boya işleri"),
  o("flooring", "Bodenbeläge", "Flooring", "الأرضيات", "Zemin döşeme"),
  o("demolition", "Abbruch", "Demolition", "الهدم", "Yıkım"),
  OTHER(),
];

const SF_OPTIONS: readonly InsuranceOption[] = [
  same("sf_m", "M"),
  same("sf_s", "S"),
  same("sf_0", "SF 0"),
  same("sf_half", "SF ½"),
  ...Array.from({ length: 50 }, (_, i) => same(`sf_${i + 1}`, `SF ${i + 1}`)),
];

export const COUNTRY_CODES: readonly string[] = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ " +
  "DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ " +
  "OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
  "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

const REGISTERED_FORMS = ["ug", "gmbh", "gmbh_co_kg"] as const;

const BRANCH_FIELDS: readonly InsuranceField[] = [
  f("name", "text", NAME, "Name", "yes"),
  f("address", "text", ADDRESS, "Anschrift", "yes"),
  f("revenue", "eur", w("Umsatz", "Revenue", "الإيرادات", "Ciro"), "Umsatz", "yes"),
  f("activity", "text", w("Tätigkeit", "Activity", "النشاط", "Faaliyet"), "Tätigkeit", "yes"),
  f("insure_together", "yesno", w("Mitversichern?", "Insure together?", "تأمين مشترك معها؟", "Birlikte sigortalansın mı?"), "Mitversichern", "yes"),
];

const WAREHOUSE_FIELDS: readonly InsuranceField[] = [
  f("address", "text", w("Anschrift des Lagers", "Warehouse address", "عنوان المستودع", "Depo adresi"), "Anschrift des Lagers", "yes"),
  f("contact", "group", w("Ansprechpartner", "Contact person", "الشخص المسؤول", "İrtibat kişisi"), "Ansprechpartner", "optional", {
    parts: [p("name", "text", NAME, { optional: true }), p("phone", "phone", PHONE, { optional: true }), p("email", "email", EMAIL, { optional: true })],
  }),
  f("usage_share", "split", w("Nutzungsaufteilung", "Usage split", "توزيع الاستخدام", "Kullanım dağılımı"), "Umschlag · disponiert · Container · im Freien · Zolllager", "yes", {
    unit: "percent",
    total100: true,
    options: [
      o("handling", "Umschlag", "Handling", "مناولة", "Aktarma"),
      o("scheduled", "disponierte Lagerung", "Scheduled storage", "تخزين مُجدول", "Planlı depolama"),
      o("container", "Container", "Container", "حاويات", "Konteyner"),
      o("outdoor", "im Freien", "Outdoors", "في العراء", "Açık alan"),
      o("customs", "Zolllager", "Customs warehouse", "مستودع جمركي", "Gümrük deposu"),
    ],
  }),
  f("liability_basis", "multiselect", w("Haftungsgrundlage der Lagerung", "Storage liability basis", "أساس المسؤولية في التخزين", "Depolama sorumluluk esası"), "ALB · ADSp · VBGL · HGB · bis 40 SZR · keine", "yes", {
    options: [same("alb", "ALB"), same("adsp", "ADSp"), same("vbgl", "VBGL"), same("hgb", "HGB"), o("sdr40", "bis 40 SZR", "up to 40 SDR", "حتى 40 وحدة حقوق سحب خاصة", "40 SDR'ye kadar"), NONE()],
  }),
  f("other_goods", "yesno", w("Andere gelagerte Güter als Möbel?", "Stored goods other than furniture?", "بضائع مخزنة غير الأثاث؟", "Mobilya dışında depolanan mal var mı?"), "gelagerte Güter", "yes", {
    parts: [p("goods", "text", w("Welche Güter?", "Which goods?", "ما هي البضائع؟", "Hangi mallar?"))],
  }),
  f("inventory_frequency", "yesno", w("Inventuren", "Inventory checks", "الجرد", "Envanter sayımı"), "Inventuren", "yes", {
    parts: [
      p("frequency", "select", w("Häufigkeit", "Frequency", "المعدّل", "Sıklık"), {
        options: [
          o("yearly", "jährlich", "Yearly", "سنوياً", "Yıllık"),
          o("half_yearly", "halbjährlich", "Half-yearly", "كل ستة أشهر", "6 ayda bir"),
          o("quarterly", "vierteljährlich", "Quarterly", "كل ثلاثة أشهر", "3 ayda bir"),
          o("monthly", "monatlich", "Monthly", "شهرياً", "Aylık"),
        ],
      }),
    ],
  }),
  f("in_out_control", "group", w("Vollständige Eingangs- und Ausgangskontrollen", "Complete inbound/outbound checks", "فحص كامل للوارد والصادر", "Tam giriş/çıkış kontrolleri"), "Eingangs-/Ausgangskontrollen", "yes", {
    parts: [p("inbound", "yesno", w("Eingang", "Inbound", "الوارد", "Giriş")), p("outbound", "yesno", w("Ausgang", "Outbound", "الصادر", "Çıkış"))],
  }),
  f("no_receipt_handover", "yesno", w("Übergaben ohne Quittung?", "Any handover without receipt?", "هل يوجد تسليم بدون إيصال؟", "Makbuzsuz teslim var mı?"), "quittungsloser Verkehr", "yes"),
  f("self_loading", "yesno", w("Selbstverladung durch fremde Fahrer ohne Aufsicht?", "Self-loading by outside drivers without supervision?", "تحميل ذاتي من سائقين خارجيين دون إشراف؟", "Dış sürücülerin gözetimsiz kendi yüklemesi?"), "Selbstverladung", "yes"),
  f("area_type", "select", w("Lage", "Location type", "نوع الموقع", "Konum türü"), "Lage", "yes", {
    options: [o("industrial", "Industriegebiet", "Industrial", "صناعية", "Sanayi"), o("residential", "Wohngebiet", "Residential", "سكنية", "Konut"), o("mixed", "Mischgebiet", "Mixed", "مختلطة", "Karma")],
  }),
  f("shared", "group", w("Mitbenutzung durch andere Firmen", "Shared with other companies?", "مشاركة مع شركات أخرى؟", "Başka firmalarla paylaşılıyor mu?"), "mitbenutzt", "yes", {
    parts: [p("land", "yesno", w("Grundstück", "Land", "الأرض", "Arazi")), p("building", "yesno", w("Gebäude", "Building", "المبنى", "Bina"))],
  }),
  f("fenced", "yesno", w("Umfriedet und nach Feierabend verschlossen?", "Fenced and locked after hours?", "مسوّر ومقفل بعد الدوام؟", "Çevrili ve mesai sonrası kilitli mi?"), "umfriedet", "yes", {
    parts: [
      p("fence_type", "select", w("Art der Umfriedung", "Fence type", "نوع السور", "Çit türü"), {
        options: [o("fence", "Zaun", "Fence", "سياج", "Çit"), o("wall", "Mauer", "Wall", "جدار", "Duvar"), o("access_control", "Zugangskontrolle", "Access control", "تحكم بالدخول", "Giriş kontrolü")],
      }),
    ],
  }),
  f("build_year", "year", w("Baujahr", "Year built", "سنة البناء", "Yapım yılı"), "Baujahr", "yes"),
  f("area_m2", "number", w("Lagerfläche", "Total area", "المساحة الإجمالية", "Toplam alan"), "Lagerfläche", "yes", { suffix: "m²" }),
  f("construction", "group", w("Bauart", "Construction type", "نوع البناء", "Yapı tipi"), "Bauart", "yes", {
    parts: [
      p("type", "select", w("Bauart", "Type", "النوع", "Tip"), {
        options: [o("solid", "massiv mit harter Bedachung", "Solid with hard roof", "بناء صلب بسقف صلب", "Sert çatılı masif yapı"), OTHER()],
      }),
      p("details", "text", DESCRIPTION, { showWhen: { part: "type", eq: ["other"] } }),
    ],
  }),
  f("extinguishers", "text", w("Löscheinrichtungen", "Fire-fighting equipment", "معدات الإطفاء", "Yangın söndürme ekipmanı"), "Löscheinrichtungen", "yes"),
  f("fire_systems", "group", w("Aufgeschaltete Sprinkler- und Brandmeldeanlage", "Connected sprinklers / fire alarm", "رشاشات إطفاء وإنذار حريق موصولان", "Bağlı sprinkler / yangın alarmı"), "Sprinkler / Brandmeldeanlage", "yes", {
    parts: [p("sprinkler", "yesno", w("Sprinkler", "Sprinklers", "رشاشات الإطفاء", "Sprinkler")), p("fire_alarm", "yesno", w("Brandmeldeanlage", "Fire alarm", "إنذار الحريق", "Yangın alarmı"))],
  }),
  f("burglar_alarm", "yesno", w("Einbruchmeldeanlage", "Burglar alarm", "إنذار السرقة", "Hırsız alarmı"), "Alarmanlage; VdS A/B/C", "yes", {
    parts: [
      p("connected_to", "select", w("Aufgeschaltet bei", "Connected to", "موصول بـ", "Bağlı olduğu yer"), {
        options: [o("police", "Polizei", "Police", "الشرطة", "Polis"), o("security", "Wachdienst", "Security service", "شركة حراسة", "Güvenlik şirketi"), o("employee", "Mitarbeiter", "Employee", "موظف", "Çalışan")],
      }),
      p("vds_class", "select", w("VdS-Klasse", "VdS class", "فئة VdS", "VdS sınıfı"), { options: [same("a", "A"), same("b", "B"), same("c", "C")] }),
    ],
  }),
  f("cctv", "group", w("Videoanlage", "CCTV", "كاميرات المراقبة", "Kamera sistemi"), "Videoanlage", "yes", {
    parts: [
      p("placement", "select", w("Kameras", "Cameras", "الكاميرات", "Kameralar"), {
        options: [o("none", "keine", "None", "لا يوجد", "Yok"), o("outside", "außen", "Outside", "خارجية", "Dış"), o("inside", "innen", "Inside", "داخلية", "İç"), o("both", "außen und innen", "Outside and inside", "خارجية وداخلية", "Dış ve iç")],
      }),
      p("recording", "text", w("Aufzeichnung und Speicherdauer", "Recording and retention period", "التسجيل ومدة الحفظ", "Kayıt ve saklama süresi"), { showWhen: { part: "placement", not: ["none"] } }),
    ],
  }),
  f("night_patrol", "yesno", w("Nächtlicher Wachdienst", "Night security patrols", "دوريات حراسة ليلية", "Gece güvenlik devriyesi"), "Wachdienst", "yes"),
  f("max_value", "eur", w("Höchstwert der eingelagerten Güter", "Maximum value of stored goods", "أقصى قيمة للبضائع المخزنة", "Depolanan malların azami değeri"), "Lagermaxima", "yes"),
  f("floor_plan", "files", w("Grundriss und Sicherungsbeschreibung", "Floor plan and security description", "مخطط المستودع ووصف الحماية", "Kat planı ve güvenlik açıklaması"), "Grundriss/Sicherungsbeschreibung", "yes"),
];

const VEHICLE_FIELDS: readonly InsuranceField[] = [
  f("plate", "text", w("Kennzeichen", "License plate", "رقم اللوحة", "Plaka"), "Kennzeichen", "yes"),
  f("vin_first_reg", "group", w("FIN und Erstzulassung", "VIN and first registration", "رقم الهيكل وتاريخ أول تسجيل", "Şasi numarası ve ilk tescil"), "FIN, Erstzulassung", "yes", {
    parts: [p("vin", "text", w("FIN", "VIN", "رقم الهيكل", "Şasi numarası")), p("first_registration", "date", w("Erstzulassung", "First registration", "أول تسجيل", "İlk tescil"))],
  }),
  f("type", "select", w("Fahrzeugart", "Vehicle type", "نوع المركبة", "Araç tipi"), "Fahrzeugart", "yes", {
    options: [
      o("car", "Pkw", "Car", "سيارة", "Otomobil"),
      o("van", "Transporter", "Van", "فان", "Kamyonet"),
      o("truck", "Lkw", "Truck", "شاحنة", "Kamyon"),
      o("trailer", "Anhänger", "Trailer", "مقطورة", "Römork"),
      o("machine", "Arbeitsmaschine", "Work machine", "آلة عمل", "İş makinesi"),
    ],
  }),
  f("gvw_class", "select", w("Zulässiges Gesamtgewicht", "Gross vehicle weight", "الوزن الإجمالي المسموح", "Azami toplam ağırlık"), "zGG", "yes", {
    options: [o("le_3_5", "≤ 3,5 t", "≤ 3.5 t", "حتى 3.5 طن", "≤ 3,5 t"), o("le_7_5", "≤ 7,5 t", "≤ 7.5 t", "حتى 7.5 طن", "≤ 7,5 t"), o("gt_7_5", "> 7,5 t", "> 7.5 t", "أكثر من 7.5 طن", "> 7,5 t")],
  }),
  f("scope", "select", w("Geltungsbereich", "Area of operation", "نطاق التشغيل", "Kullanım alanı"), "Geltungsbereich", "yes", {
    options: [
      o("regional", "regional ≤ 150 km", "Regional ≤ 150 km", "إقليمي حتى 150 كم", "Bölgesel ≤ 150 km"),
      o("germany_neighbors", "Deutschland + Nachbarländer", "Germany + neighbors", "ألمانيا والدول المجاورة", "Almanya + komşu ülkeler"),
      o("europe_turkey", "Europa + Türkei", "Europe + Turkey", "أوروبا وتركيا", "Avrupa + Türkiye"),
      OTHER(),
    ],
  }),
  f("coverage", "group", w("Deckung aktuell / gewünscht", "Current / desired coverage", "التغطية الحالية والمطلوبة", "Mevcut / istenen teminat"), "KH · TK · VK", "yes", {
    parts: [
      p("current", "multiselect", CURRENT, { optional: true, options: [] }),
      p("desired", "multiselect", DESIRED, { options: [] }),
    ].map((part) => ({
      ...part,
      options: [
        o("kh", "Haftpflicht (KH)", "Liability (KH)", "المسؤولية الإلزامية (KH)", "Zorunlu trafik (KH)"),
        o("tk", "Teilkasko (TK)", "Partial cover (TK)", "تأمين جزئي (TK)", "Kısmi kasko (TK)"),
        o("vk", "Vollkasko (VK)", "Comprehensive (VK)", "تأمين شامل (VK)", "Tam kasko (VK)"),
      ],
    })),
  }),
  f("deductible", "group", w("Selbstbeteiligung TK / VK", "Deductible partial / comprehensive", "نسبة التحمل للتأمين الجزئي والشامل", "Kısmi / tam kasko muafiyeti"), "Selbstbeteiligung TK / VK", "yes", {
    parts: [p("partial", "eur", w("Teilkasko", "Partial cover", "الجزئي", "Kısmi kasko")), p("comprehensive", "eur", w("Vollkasko", "Comprehensive", "الشامل", "Tam kasko"))],
  }),
  f("sf_class", "select", w("Schadenfreiheitsklasse", "No-claims class (SF)", "فئة عدم المطالبة (SF)", "Hasarsızlık sınıfı (SF)"), "Schadenfreiheitsklasse", when({ field: "coverage", part: "desired", has: ["kh", "vk"] }), { options: SF_OPTIONS }),
  f("addons", "multiselect", w("Zusatzbausteine", "Add-ons", "إضافات", "Ek teminatlar"), "Schutzbrief · GAP · Fahrerschutz · KaskoSpezial", "optional", {
    options: [
      o("protection_letter", "Schutzbrief", "Breakdown cover (Schutzbrief)", "خدمة المساعدة على الطريق", "Yol yardımı (Schutzbrief)"),
      o("gap", "GAP-Deckung", "GAP cover", "تغطية الفجوة (GAP)", "GAP teminatı"),
      o("driver_protection", "Fahrerschutz", "Driver protection", "حماية السائق", "Sürücü koruma"),
      same("kasko_special", "KaskoSpezial"),
    ],
  }),
  f("special_equipment", "yesno", w("Sonderausstattung (Ladebordwand, Hebebühne)", "Special equipment (tail lift, lifting platform)", "تجهيزات خاصة (رافعة خلفية، منصة رفع)", "Özel donanım (asansörlü kapak, kaldırma platformu)"), "Sonderausstattung", "yes", {
    parts: [p("description", "text", DESCRIPTION), p("value", "eur", VALUE)],
  }),
  f("adr", "yesno", w("Gefahrgut", "Dangerous goods", "مواد خطرة", "Tehlikeli madde"), "Gefahrgut", "yes", {
    parts: [p("group", "text", w("ADR-Klasse / Gruppe", "ADR class / group", "فئة أو مجموعة ADR", "ADR sınıfı / grubu"))],
  }),
  f("different_holder", "yesno", w("Abweichender Halter?", "Registered keeper different from company?", "هل المالك المسجّل غير الشركة؟", "Ruhsat sahibi şirketten farklı mı?"), "abweichender Halter", "yes", {
    parts: [p("holder", "text", w("Halter", "Registered keeper", "المالك المسجّل", "Ruhsat sahibi"))],
  }),
  f("leased", "yesno", w("Leasingfahrzeug?", "Leased vehicle?", "مركبة بنظام التأجير التمويلي؟", "Leasing araç mı?"), "Leasing", "yes"),
];

const LOCATION_FIELDS: readonly InsuranceField[] = [
  f("address", "text", w("Versicherungsort", "Insured location address", "عنوان الموقع المؤمَّن", "Sigortalı yer adresi"), "Versicherungsort", "yes"),
  f("usage", "group", w("Betriebsart", "Usage", "الاستخدام", "Kullanım"), "Betriebsart", "yes", {
    parts: [
      p("type", "select", w("Nutzung", "Usage", "الاستخدام", "Kullanım"), {
        options: [o("office", "Büro", "Office", "مكتب", "Ofis"), o("tools", "Werkzeuglager", "Tool storage", "مخزن عدّة", "Alet deposu"), o("workshop", "Werkstatt", "Workshop", "ورشة", "Atölye"), o("mixed", "gemischt", "Mixed", "مختلط", "Karma")],
      }),
      p("details", "text", DETAILS, { optional: true }),
    ],
  }),
  f("equipment_value", "eur", w("Betriebseinrichtung (Technik und Büro)", "Value of technical & office equipment", "قيمة التجهيزات الفنية والمكتبية", "Teknik ve ofis donanımı değeri"), "Betriebseinrichtung", "yes"),
  f("stock_value", "eur", w("Waren und Vorräte", "Value of stock/supplies", "قيمة البضائع والمستلزمات", "Mal ve stok değeri"), "Waren und Vorräte", "yes"),
  f("third_party_value", "eur", w("Fremdes Eigentum / Mitarbeitereigentum", "Third-party / employee property", "ممتلكات الغير أو الموظفين", "Üçüncü kişi / çalışan malları"), "fremdes Eigentum", "optional"),
  f("value_basis", "select", w("Wertbasis", "Valuation basis", "أساس التقييم", "Değerleme esası"), "Neuwert / Zeitwert", "yes", {
    options: [o("replacement", "Neuwert", "Replacement value", "قيمة الاستبدال (جديد)", "Yeni değer"), o("current", "Zeitwert", "Current value", "القيمة الحالية", "Rayiç değer")],
  }),
  f("perils", "multiselect", w("Zu versichernde Gefahren", "Perils to cover", "المخاطر المطلوب تغطيتها", "Teminat altına alınacak riskler"), "Feuer · ED/Raub · Leitungswasser · Sturm/Hagel · Elementar · Vandalismus · Glas · ALLRI", "yes", {
    options: [
      o("fire", "Feuer", "Fire", "الحريق", "Yangın"),
      o("burglary", "Einbruchdiebstahl / Raub", "Burglary / robbery", "السرقة بالكسر والسطو", "Hırsızlık / soygun"),
      o("water", "Leitungswasser", "Mains water", "تسرب مياه الأنابيب", "Su tesisatı"),
      o("storm", "Sturm / Hagel", "Storm / hail", "العاصفة والبَرَد", "Fırtına / dolu"),
      o("natural", "Elementar", "Natural hazards", "الكوارث الطبيعية", "Doğal afetler"),
      o("vandalism", "Vandalismus", "Vandalism", "التخريب", "Vandalizm"),
      o("glass", "Glas", "Glass", "الزجاج", "Cam"),
      o("allrisk", "ALLRI (Allgefahren)", "All risks (ALLRI)", "كل المخاطر (ALLRI)", "Tüm riskler (ALLRI)"),
    ],
  }),
  f("business_interruption", "group", w("Betriebsunterbrechung", "Business interruption", "توقف العمل", "İş durması"), "Betriebsunterbrechung", "optional", {
    parts: [p("sum", "eur", w("Summe", "Sum", "المبلغ", "Tutar"), { optional: true }), p("months", "number", w("Haftzeit (Monate)", "Indemnity period (months)", "مدة التعويض (أشهر)", "Tazminat süresi (ay)"), { optional: true })],
  }),
  f("burglar_alarm", "yesno", w("Einbruchmeldeanlage, aufgeschaltet auf ständig besetzte Stelle", "Burglar alarm connected to a permanently staffed station", "إنذار سرقة موصول بمركز مأهول دائماً", "Sürekli izlenen merkeze bağlı hırsız alarmı"), "Einbruchmeldeanlage", "yes"),
  f("fire_alarm", "yesno", w("Automatische Brandmeldeanlage, aufgeschaltet", "Automatic fire alarm, connected", "إنذار حريق آلي موصول", "Bağlı otomatik yangın alarmı"), "Brandmeldeanlage", "yes"),
  f("guarding", "yesno", w("Bewachung außerhalb der Arbeitszeit", "Guarding outside working hours", "حراسة خارج أوقات العمل", "Mesai dışı koruma"), "Bewachung", "optional"),
  f("electrical_check", "yesno", w("Jährliche Prüfung der elektrischen Anlagen", "Annual electrical inspection", "فحص سنوي للتمديدات الكهربائية", "Yıllık elektrik tesisatı kontrolü"), "Prüfung elektr. Anlagen", "yes", {
    parts: [p("inspector", "text", w("Prüfer", "Inspector", "الجهة الفاحصة", "Kontrol eden"))],
  }),
  f("open_requirements", "yesno", w("Offene behördliche Auflagen", "Outstanding official requirements", "متطلبات رسمية غير منفذة", "Bekleyen resmi yükümlülükler"), "behördliche Auflagen", "yes", {
    parts: [p("details", "text", DETAILS)],
  }),
  f("natural_hazard_history", "yesno", w("Elementarschäden in den letzten 5 Jahren", "Natural-hazard damage in the last 5 years", "أضرار كوارث طبيعية خلال آخر 5 سنوات", "Son 5 yılda doğal afet hasarı"), "Elementarschäden", "yes", {
    parts: [p("details", "text", DETAILS)],
  }),
];

const exists: Cond = { field: "exists", yes: true };

const PRIOR_FIELDS: readonly InsuranceField[] = [
  f("product", "select", w("Versicherungsart", "Insurance type", "نوع التأمين", "Sigorta türü"), "Versicherungsart", "yes", { options: PRODUCT_OPTIONS }),
  f("exists", "yesno", w("Ähnliche Versicherung jetzt oder in den letzten 3 Jahren", "Similar insurance now or in the last 3 years", "تأمين مشابه حالياً أو خلال آخر 3 سنوات", "Şu an veya son 3 yılda benzer sigorta"), "Vorversicherung", "yes"),
  f("insurer", "text", w("Vorversicherer (Name und Anschrift)", "Previous insurer name and address", "شركة التأمين السابقة (الاسم والعنوان)", "Önceki sigortacı (ad ve adres)"), "Vorversicherer", when(exists), { show: exists }),
  f("policy_no", "text", w("Versicherungsschein-Nr.", "Policy number", "رقم الوثيقة", "Poliçe numarası"), "Versicherungsschein-Nr.", when(exists), { show: exists }),
  f("cancelled_by", "group", w("Gekündigt von und Grund", "Cancelled by whom and why", "من ألغى العقد ولماذا", "Kim tarafından ve neden feshedildi"), "gekündigt von; Grund", when(exists), {
    show: exists,
    parts: [
      p("by", "select", w("Gekündigt von", "Cancelled by", "ألغاه", "Fesheden"), {
        options: [o("us", "uns", "Us", "نحن", "Biz"), o("insurer", "Versicherer", "Insurer", "شركة التأمين", "Sigortacı"), OTHER(), o("active", "läuft noch", "Still active", "ما زال سارياً", "Hâlâ yürürlükte")],
      }),
      p("reason", "text", w("Grund", "Reason", "السبب", "Neden"), { optional: true }),
    ],
  }),
  f("period", "group", w("Beginn und Dauer", "Start date and duration", "تاريخ البدء والمدة", "Başlangıç ve süre"), "Beginn, Dauer", "optional", {
    show: exists,
    parts: [p("start", "date", w("Beginn", "Start", "البداية", "Başlangıç"), { optional: true }), p("years", "number", w("Dauer (Jahre)", "Duration (years)", "المدة (سنوات)", "Süre (yıl)"), { optional: true })],
  }),
];

const CLAIM_FIELDS: readonly InsuranceField[] = [
  f("year", "year", w("Jahr", "Year", "السنة", "Yıl"), "Jahr", "yes"),
  f("cause", "text", w("Ursache", "Cause", "السبب", "Neden"), "Ursache", "yes"),
  f("type", "text", w("Schadenart", "Type", "نوع الضرر", "Hasar türü"), "Schadenart", "yes"),
  f("description", "longtext", DESCRIPTION, "Beschreibung", "optional"),
  f("paid", "eur", w("Bezahlt", "Amount paid", "المبلغ المدفوع", "Ödenen tutar"), "Zahlung", "yes"),
  f("reserve", "eur", w("Reserve", "Reserve", "الاحتياطي", "Rezerv"), "Reserve", "optional"),
  f("open", "yesno", w("Noch offen?", "Still open?", "ما زال مفتوحاً؟", "Hâlâ açık mı?"), "offen", "yes"),
  f("insurance", "select", w("Versicherungsart", "Insurance type", "نوع التأمين", "Sigorta türü"), "Sparte", "yes", { options: PRODUCT_OPTIONS }),
];

export const INSURANCE_LIST_DEFS: Record<InsuranceListKey, InsuranceList> = {
  branches: { key: "branches", label: w("Betriebsstätte", "Branch", "فرع", "Şube"), german: "Betriebsstätte", fields: BRANCH_FIELDS, columns: ["name", "address", "revenue", "activity", "insure_together"], drawer: false, max: 30 },
  warehouses: { key: "warehouses", label: w("Lager", "Warehouse", "مستودع", "Depo"), german: "Lager", fields: WAREHOUSE_FIELDS, columns: ["address", "area_m2", "max_value"], drawer: true, max: 20 },
  vehicles: { key: "vehicles", label: w("Fahrzeug", "Vehicle", "مركبة", "Araç"), german: "Fahrzeug", fields: VEHICLE_FIELDS, columns: ["plate", "type", "gvw_class", "scope"], drawer: true, max: 100 },
  locations: { key: "locations", label: w("Versicherungsort", "Location", "موقع", "Yer"), german: "Versicherungsort", fields: LOCATION_FIELDS, columns: ["address", "usage", "equipment_value"], drawer: true, max: 20 },
  prior_insurance: { key: "prior_insurance", label: w("Vorversicherung", "Prior insurance", "تأمين سابق", "Önceki sigorta"), german: "Vorversicherung", fields: PRIOR_FIELDS, columns: ["product", "exists", "insurer", "policy_no"], drawer: true, byProduct: true, max: 6 },
  claims: { key: "claims", label: w("Schaden", "Claim", "ضرر", "Hasar"), german: "Schaden", fields: CLAIM_FIELDS, columns: ["year", "type", "paid", "open", "insurance"], drawer: true, max: 60 },
};

const SEC_01: readonly InsuranceField[] = [
  f("application_type", "select", w("Antragsart", "Application type", "نوع الطلب", "Başvuru türü"), "Antragsart", "yes", {
    options: [
      o("new", "Neuantrag", "New", "طلب جديد", "Yeni"),
      o("amendment", "Änderung eines bestehenden Vertrags", "Amendment of existing contract", "تعديل عقد قائم", "Mevcut sözleşmede değişiklik"),
      o("replacement", "Ersatz", "Replacement", "استبدال عقد", "Yenileme / ikame"),
    ],
  }),
  f("existing_policy_no", "text", w("Versicherungsschein-Nr. des bestehenden Vertrags", "Existing policy number", "رقم وثيقة التأمين الحالية", "Mevcut poliçe numarası"), "Versicherungsschein-Nr.", when({ field: "application_type", eq: ["amendment", "replacement"] }), {
    show: { field: "application_type", eq: ["amendment", "replacement"] },
  }),
  f("salutation", "select", w("Anrede", "Salutation", "صيغة المخاطبة", "Hitap"), "Anrede", "yes", {
    options: [o("mr", "Herr", "Mr", "السيد", "Bay"), o("ms", "Frau", "Ms", "السيدة", "Bayan"), o("company", "Firma", "Company", "شركة", "Firma")],
  }),
  f("company_legal_name", "text", w("Firmierung", "Company legal name", "الاسم القانوني للشركة", "Şirketin resmi unvanı"), "Firmierung", "yes"),
  f("legal_form", "select", w("Rechtsform", "Legal form", "الشكل القانوني", "Hukuki yapı"), "Rechtsform", "yes", {
    options: [
      o("sole", "Einzelunternehmen", "Sole proprietorship (Einzelunternehmen)", "مؤسسة فردية (Einzelunternehmen)", "Şahıs şirketi (Einzelunternehmen)"),
      same("gbr", "GbR"),
      same("ug", "UG (haftungsbeschränkt)"),
      same("gmbh", "GmbH"),
      same("gmbh_co_kg", "GmbH & Co. KG"),
      OTHER(),
    ],
  }),
  f("owner_name", "text", w("Inhaber / Geschäftsführer", "Owner / managing director name", "اسم المالك أو المدير العام", "Sahip / genel müdür adı"), "Inhaber / Geschäftsführer", "yes"),
  f("owners_count", "number", w("Anzahl Inhaber, Gesellschafter und Geschäftsführer", "Number of owners, partners and directors", "عدد المالكين والشركاء والمدراء", "Sahip, ortak ve yönetici sayısı"), "Anzahl Inhaber/GF", "yes", only("liability")),
  f("owner_birth_date", "date", w("Geburtsdatum des Inhabers", "Owner date of birth (sole proprietor)", "تاريخ ميلاد المالك (مؤسسة فردية)", "Sahibin doğum tarihi (şahıs şirketi)"), "Geburtsdatum", when({ field: "legal_form", eq: "sole" }), {
    show: { field: "legal_form", eq: "sole" },
  }),
  f("nationality", "country", w("Staatsangehörigkeit", "Nationality", "الجنسية", "Uyruk"), "Staatsangehörigkeit", "optional"),
  f("address_street", "text", w("Straße, Haus-Nr.", "Street and house number", "الشارع ورقم المبنى", "Sokak ve bina no."), "Straße, Haus-Nr.", "yes"),
  f("address_zip", "zip", w("PLZ", "Postcode", "الرمز البريدي", "Posta kodu"), "PLZ", "yes"),
  f("address_city", "text", w("Ort", "City", "المدينة", "Şehir"), "Ort", "yes"),
  f("address_extra", "text", w("Straßen-/Ortszusatz", "Address supplement", "إضافة للعنوان", "Adres eki"), "Straßen-/Ortszusatz", "optional"),
  f("risk_address", "yesno", w("Abweichende Risikoanschrift (Betriebsort)?", "Business location address, if different", "هل عنوان مكان العمل مختلف؟", "İşletme adresi farklı mı?"), "Risikoanschrift", "optional", {
    parts: [p("address", "text", w("Risikoanschrift", "Business location address", "عنوان مكان العمل", "İşletme adresi"))],
  }),
  f("phone", "phone", PHONE, "Telefon", "optional"),
  f("email", "email", EMAIL, "E-Mail", "optional"),
  f("website", "url", w("Homepage", "Website", "الموقع الإلكتروني", "Web sitesi"), "Homepage", "optional"),
  f("contact_person", "group", w("Ansprechpartner", "Contact person", "الشخص المسؤول للتواصل", "İrtibat kişisi"), "Ansprechpartner", "optional", {
    parts: [
      p("name", "text", NAME, { optional: true }),
      p("position", "text", w("Funktion", "Position", "المنصب", "Pozisyon"), { optional: true }),
      p("phone", "phone", PHONE, { optional: true }),
      p("email", "email", EMAIL, { optional: true }),
    ],
  }),
  f("founded_date", "date", w("Gründungsdatum", "Company founding date", "تاريخ تأسيس الشركة", "Kuruluş tarihi"), "Gründungsdatum", "yes"),
  f("trade_register", "yesno", w("Eintragung im Handelsregister", "Commercial register (number and court)", "القيد في السجل التجاري (الرقم والمحكمة)", "Ticaret sicili kaydı (numara ve mahkeme)"), "Handelsregister-Nr. / Amtsgericht", "yes", {
    ...only("moving"),
    parts: [p("number", "text", w("Registernummer", "Register number", "رقم القيد", "Sicil numarası")), p("court", "text", w("Amtsgericht", "Registry court", "محكمة التسجيل", "Sicil mahkemesi"))],
  }),
  f("is_existing_customer", "yesno", w("Bereits Kunde des Versicherers?", "Already a customer of the insurer?", "هل أنتم عملاء لدى شركة التأمين؟", "Sigortacının mevcut müşterisi misiniz?"), "Bereits Kunde", "optional"),
  f("association_membership", "yesno", w("Verbandsmitgliedschaft", "Trade association membership", "العضوية في اتحاد مهني", "Meslek birliği üyeliği"), "Verbandsmitgliedschaft", "optional", {
    ...only("moving"),
    parts: [p("association", "text", w("Verband", "Association", "اسم الاتحاد", "Birlik adı"))],
  }),
  f("cooperation_member", "yesno", w("Mitglied in Kooperationen / Netzwerken", "Member of cooperations/networks", "عضو في تعاونيات أو شبكات", "Kooperasyon / ağ üyeliği"), "Kooperationen", "optional", only("moving")),
  f("has_branches", "yesno", w("Gibt es Betriebsstätten, Niederlassungen oder Tochtergesellschaften?", "Any branches or subsidiaries?", "هل توجد فروع أو شركات تابعة؟", "Şube veya bağlı şirket var mı?"), "Betriebsstätten, Niederlassungen", "yes"),
  f("branches", "list", w("Betriebsstätten, Niederlassungen, Tochtergesellschaften", "Branches and subsidiaries", "الفروع والشركات التابعة", "Şubeler ve bağlı şirketler"), "Betriebsstätten, Niederlassungen, Tochtergesellschaften", when(yes("has_branches")), {
    list: "branches",
    show: yes("has_branches"),
  }),
  f("foreign_subsidiaries", "yesno", w("Niederlassungen oder Tochtergesellschaften im Ausland?", "Subsidiaries/branches outside Germany?", "فروع أو شركات تابعة خارج ألمانيا؟", "Almanya dışında şube / bağlı şirket?"), "Niederlassungen im Ausland", "yes", only("liability")),
  f("sanctions_relations", "yesno", w("Geschäftsbeziehungen zu sanktionierten Ländern (letzte 12 Monate)", "Business ties in the last 12 months with sanctioned countries", "علاقات تجارية خلال آخر 12 شهراً مع دول خاضعة للعقوبات", "Son 12 ayda yaptırımlı ülkelerle iş ilişkisi"), "Iran, Kuba, Nicaragua, Nordkorea, Russland, Syrien, Ukraine, Venezuela", "yes", {
    ...only("vehicles"),
    parts: [p("details", "text", w("Welche Länder und welche Art?", "Which countries and what kind?", "أي دول وما نوع العلاقة؟", "Hangi ülkeler, ne tür?"))],
  }),
  f("insolvency_filed", "yesno", w("Insolvenzverfahren gegen das Unternehmen beantragt?", "Insolvency proceedings filed against the company?", "هل قُدّم طلب إفلاس ضد الشركة؟", "Şirket hakkında iflas başvurusu yapıldı mı?"), "Insolvenzverfahren", "yes"),
  f("broker", "text", w("Vermittler / Vermittlernummer", "Broker and broker number", "الوسيط ورقم الوسيط", "Aracı ve aracı numarası"), "Vermittler / Vermittlernummer", "optional"),
];

const SEC_02: readonly InsuranceField[] = [
  f("activity_description", "longtext", w("Betriebsbeschreibung", "General business description", "وصف عام لنشاط الشركة", "Genel faaliyet tanımı"), "Betriebsbeschreibung", "yes"),
  f("services", "multiselect", w("Tätigkeiten", "Services offered", "الخدمات المقدمة", "Sunulan hizmetler"), "Tätigkeiten", "yes", { options: SERVICE_OPTIONS }),
  f("services_revenue_share", "split", w("Umsatzanteil je Tätigkeit", "Revenue share per service", "حصة الإيرادات لكل خدمة", "Hizmet başına ciro payı"), "Umsatzanteil je Tätigkeit", "yes", { optionsFrom: "services", unit: "percent", total100: true }),
  f("annual_revenue_net", "eur", w("Gesamtjahresumsatz ohne MwSt.", "Annual revenue (excl. VAT)", "الإيرادات السنوية (بدون ضريبة القيمة المضافة)", "Yıllık ciro (KDV hariç)"), "Gesamtjahresumsatz ohne MwSt.", "yes"),
  f("revenue_prev_year", "eur", w("Umsatzsumme Vorjahr", "Previous year revenue", "إيرادات السنة السابقة", "Önceki yıl cirosu"), "Umsatzsumme Vorjahr", "yes"),
  f("customer_mix", "split", w("Privatkunden / sonstige Kunden", "Private customers vs. business customers", "الزبائن الأفراد مقابل الشركات", "Bireysel ve kurumsal müşteri oranı"), "Privatkunden % / sonstige %", "yes", {
    ...only("moving", "warehouse"),
    unit: "percent",
    total100: true,
    options: [o("private", "Privatkunden", "Private customers", "أفراد", "Bireysel"), o("other", "sonstige Kunden", "Business customers", "شركات وغيرها", "Kurumsal / diğer")],
  }),
  f("work_abroad", "yesno", w("Auslandstätigkeit", "Work outside Germany", "العمل خارج ألمانيا", "Almanya dışında çalışma"), "Auslandstätigkeit", "yes", {
    ...only("liability"),
    parts: [p("details", "longtext", w("Länder, Art und Dauer", "Countries, type and duration", "الدول ونوع العمل والمدة", "Ülkeler, iş türü ve süre"))],
  }),
  f("height_work", "yesno", w("Fassaden- und Höhenarbeiten", "Facade / work at height", "أعمال الواجهات والعمل على ارتفاع", "Cephe / yüksekte çalışma"), "Fassaden-/Höhenarbeiten", when({ field: "services", has: ["glass_facade"] }), {
    ...only("liability"),
    parts: [p("share", "percent", w("Umsatzanteil", "Share of revenue", "النسبة من الإيرادات", "Ciro payı"))],
  }),
  f("demolition_asbestos", "yesno", w("Abbruch, Asbestsanierung, Mineralfaserdämmstoffe", "Demolition, asbestos removal, mineral-fiber insulation", "الهدم وإزالة الأسبستوس والعوازل الليفية المعدنية", "Yıkım, asbest sökümü, mineral elyaf yalıtım"), "Abbruch · Asbestsanierung · Mineralfasern", when({ field: "services", has: ["demolition", "renovation"] }), {
    ...only("liability"),
    parts: [
      p("demolition_revenue", "eur", w("Umsatz Abbruch", "Demolition revenue", "إيرادات الهدم", "Yıkım cirosu")),
      p("demolition_payroll", "eur", w("Lohnsumme Abbruch", "Demolition payroll", "رواتب الهدم", "Yıkım ücret toplamı")),
      p("asbestos_revenue", "eur", w("Umsatz Asbestsanierung", "Asbestos removal revenue", "إيرادات إزالة الأسبستوس", "Asbest sökümü cirosu")),
      p("asbestos_payroll", "eur", w("Lohnsumme Asbestsanierung", "Asbestos removal payroll", "رواتب إزالة الأسبستوس", "Asbest sökümü ücret toplamı")),
      p("fibers_revenue", "eur", w("Umsatz Mineralfasern", "Mineral-fiber revenue", "إيرادات العوازل الليفية", "Mineral elyaf cirosu")),
      p("fibers_payroll", "eur", w("Lohnsumme Mineralfasern", "Mineral-fiber payroll", "رواتب العوازل الليفية", "Mineral elyaf ücret toplamı")),
    ],
  }),
  f("hot_work", "yesno", w("Feuer- und Heißarbeiten (Schweißen)", "Hot work / welding", "أعمال النار واللحام", "Sıcak çalışma / kaynak"), "Feuer-/Heißarbeiten", when({ field: "services", has: ["renovation", "demolition"] }), only("liability")),
  f("pfas", "yesno", w("PFAS im Einsatz oder gelagert", "PFAS used or stored", "استخدام أو تخزين مواد PFAS", "PFAS kullanımı veya depolanması"), "PFAS im Einsatz / gelagert", "yes", {
    ...only("liability"),
    parts: [p("details", "text", w("Welche Stoffe und Mengen?", "Which substances and amounts?", "ما المواد والكميات؟", "Hangi maddeler ve miktarlar?"))],
  }),
  f("customer_keys", "yesno", w("Schlüssel oder Codekarten von Kunden", "Customer keys or access cards", "استلام مفاتيح أو بطاقات دخول من الزبائن", "Müşteri anahtarları veya erişim kartları"), "Schlüssel/Codekarten; Generalschlüssel", "yes", {
    ...only("liability"),
    parts: [p("count", "number", w("Anzahl Schlüssel / Karten", "Number of keys / cards", "عدد المفاتيح أو البطاقات", "Anahtar / kart sayısı")), p("master", "yesno", w("Generalschlüssel dabei?", "Any master keys?", "هل بينها مفاتيح رئيسية؟", "Ana anahtar var mı?"))],
  }),
];

const subcontractors = yes("uses_subcontractors");

const SEC_03: readonly InsuranceField[] = [
  f("employees_total", "number", w("Gesamtanzahl Mitarbeiter", "Total number of employees", "العدد الإجمالي للموظفين", "Toplam çalışan sayısı"), "Gesamtanzahl Mitarbeiter", "yes"),
  f("employees_fulltime_parttime", "group", w("Vollzeit / Teilzeit", "Full-time / part-time", "دوام كامل / دوام جزئي", "Tam zamanlı / yarı zamanlı"), "Vollzeit / Teilzeit", "yes", {
    ...only("liability"),
    parts: [p("fulltime", "number", w("Vollzeit", "Full-time", "دوام كامل", "Tam zamanlı")), p("parttime", "number", w("Teilzeit", "Part-time", "دوام جزئي", "Yarı zamanlı"))],
  }),
  f("employees_by_activity", "split", w("Beschäftigte je Tätigkeit", "Employees per activity", "عدد الموظفين لكل نشاط", "Faaliyet başına çalışan"), "Beschäftigte je Tätigkeit", "yes", { ...only("liability"), optionsFrom: "services", unit: "number" }),
  f("employees_on_call", "number", w("Mitarbeiter auf Abruf", "On-call employees", "موظفون عند الطلب", "Çağrı üzerine çalışanlar"), "auf Abruf", "yes", only("liability")),
  f("temp_workers", "number", w("Leiharbeitnehmer (AÜG)", "Agency/temporary workers (AÜG)", "عمالة مؤقتة عبر وكالات (AÜG)", "Geçici / kiralık işçiler (AÜG)"), "Leiharbeitnehmer", "yes", only("liability")),
  f("payroll_total", "eur", w("Gesamtjahreslohnsumme (brutto)", "Total annual gross payroll", "إجمالي الرواتب السنوية", "Yıllık brüt ücret toplamı"), "Gesamtjahreslohnsumme", "yes", only("liability")),
  f("payroll_by_activity", "split", w("Lohnsumme je Tätigkeit", "Payroll per activity", "الرواتب لكل نشاط", "Faaliyet başına ücret toplamı"), "Lohnsumme je Tätigkeit", "yes", { ...only("liability"), optionsFrom: "services", unit: "eur" }),
  f("payroll_office", "eur", w("Lohnsumme Büroangestellte", "Office staff payroll", "رواتب موظفي المكتب", "Ofis personeli ücret toplamı"), "Lohnsumme Büroangestellte", "yes", only("liability")),
  f("uses_subcontractors", "yesno", w("Einsatz von Subunternehmern?", "Uses subcontractors?", "هل تستعينون بمقاولين من الباطن؟", "Taşeron kullanılıyor mu?"), "Subunternehmer", "yes", only("liability", "moving")),
  f("subcontractor_share", "percent", w("Umsatzanteil über Subunternehmen", "Revenue share via subcontractors", "حصة الإيرادات عبر المقاولين من الباطن", "Taşeron üzerinden ciro payı"), "Umsatzanteil Subunternehmen", when(subcontractors), { ...only("liability"), show: subcontractors }),
  f("subcontracted_carriers_revenue", "group", w("An fremde Frachtführer vergebene Transporte nach Land", "Transport subcontracted to other carriers, by carrier country", "النقل المُسند لناقلين آخرين حسب بلد الناقل", "Başka taşıyıcılara verilen taşımalar (ülkeye göre)"), "fremde Frachtführer: DE / AT…IE / übriges Europa", when(subcontractors), {
    ...only("moving"),
    show: subcontractors,
    parts: [
      p("de", "eur", w("Deutschland", "Germany", "ألمانيا", "Almanya")),
      p("at_ie", "eur", w("AT/CH/LI/FR/Benelux/ES/PT/IT/GR/FI/NO/SE/DK/UK/IE", "AT/CH/LI/FR/Benelux/ES/PT/IT/GR/FI/NO/SE/DK/UK/IE", "النمسا حتى أيرلندا (AT…IE)", "AT/CH/LI/FR/Benelux/ES/PT/IT/GR/FI/NO/SE/DK/UK/IE")),
      p("other_europe", "eur", w("übriges Europa", "Other Europe", "باقي أوروبا", "Diğer Avrupa")),
    ],
  }),
  f("bg_membership", "text", w("Berufsgenossenschaft und Mitgliedsnummer", "Statutory accident insurer (BG) and member number", "هيئة التأمين ضد حوادث العمل (BG) ورقم العضوية", "Yasal kaza sigortası (BG) ve üye numarası"), "Berufsgenossenschaft", "yes"),
];

const otherSum: Cond = { field: "bhv_sum_total", part: "choice", eq: "other" };
const twoAmounts = [p("current", "eur", CURRENT, { optional: true }), p("desired", "eur", DESIRED)];

const SEC_04: readonly InsuranceField[] = [
  f("bhv_sum_total", "group", w("Versicherungssumme pauschal", "Total sum insured", "مبلغ التأمين الإجمالي", "Toplam sigorta bedeli"), "Versicherungssumme pauschal", "yes", {
    parts: [
      p("choice", "select", w("Summe", "Sum", "المبلغ", "Bedel"), {
        options: [o("3m", "3 Mio. €", "€3M", "3 ملايين يورو", "3 milyon €"), o("5m", "5 Mio. €", "€5M", "5 ملايين يورو", "5 milyon €"), o("other", "anderer Betrag", "Other amount", "مبلغ آخر", "Başka tutar")],
      }),
      p("amount", "eur", w("Betrag", "Amount", "القيمة", "Tutar"), { showWhen: { part: "choice", eq: ["other"] } }),
    ],
  }),
  f("bhv_personal_injury", "group", w("Personenschäden (aktuell / gewünscht)", "Bodily injury (current / desired)", "الأضرار الجسدية (الحالي / المطلوب)", "Bedeni zararlar (mevcut / istenen)"), "Personenschäden", when(otherSum), { parts: twoAmounts }),
  f("bhv_property_damage", "group", w("Sachschäden (aktuell / gewünscht)", "Property damage (current / desired)", "الأضرار المادية (الحالي / المطلوب)", "Maddi zararlar (mevcut / istenen)"), "Sachschäden", when(otherSum), { parts: twoAmounts }),
  f("bhv_financial_loss", "group", w("Vermögensschäden (aktuell / gewünscht)", "Financial loss (current / desired)", "الخسائر المالية (الحالي / المطلوب)", "Mali kayıplar (mevcut / istenen)"), "Vermögensschäden", when(otherSum), { parts: twoAmounts }),
  f("cover_lost_keys", "eur", w("Abhandenkommen fremder Schlüssel", "Loss of customer keys", "فقدان مفاتيح الزبائن", "Müşteri anahtarlarının kaybı"), "Abhandenkommen fremder Schlüssel", "yes"),
  f("cover_activity_damage", "eur", w("Tätigkeits- und Bearbeitungsschäden", "Damage to customer property during work", "أضرار ممتلكات الزبون أثناء العمل", "Çalışma sırasında müşteri malına zarar"), "Tätigkeits-/Bearbeitungsschäden", "yes"),
  f("cover_rented_premises", "yesno", w("Mietsachschäden an Gebäuden / Räumen", "Damage to rented premises", "أضرار المباني أو الغرف المستأجرة", "Kiralık bina / mekân hasarları"), "Mietsachschäden Gebäude/Räume", "yes", { parts: [p("amount", "eur", SUM)] }),
  f("cover_rented_movables", "eur", w("Mietsachschäden an beweglichen Sachen", "Damage to rented movable items", "أضرار المنقولات المستأجرة", "Kiralık taşınır eşya hasarları"), "Mietsachschäden bewegliche Sachen", "optional"),
  f("cover_rework_damage", "select", w("Nachbesserungsbegleitschäden", "Damage accompanying rework of defects", "الأضرار المصاحبة لإصلاح العيوب", "Kusur giderme sırasında oluşan zararlar"), "Nachbesserungsbegleitschäden", "optional", {
    options: [o("100k", "100.000 €", "€100,000", "100,000 يورو", "100.000 €"), o("300k", "300.000 €", "€300,000", "300,000 يورو", "300.000 €")],
  }),
  f("cover_extended_product", "yesno", w("Erweiterte Produkthaftpflicht", "Extended product liability", "مسؤولية المنتج الموسّعة", "Genişletilmiş ürün sorumluluğu"), "Erweiterte Produkthaftpflicht", "optional"),
  f("bhv_deductible", "select", w("Selbstbeteiligung", "Deductible", "نسبة التحمل", "Muafiyet"), "Selbstbeteiligung", "yes", {
    options: [o("none", "keine", "None", "بدون", "Yok"), o("250", "250 €", "€250", "250 يورو", "250 €"), o("500", "500 €", "€500", "500 يورو", "500 €"), o("1000", "1.000 €", "€1,000", "1,000 يورو", "1.000 €")],
  }),
  f("bhv_extensions", "longtext", w("Deckungserweiterungen / Besonderheiten", "Additional coverage / special notes", "تغطيات إضافية وملاحظات خاصة", "Ek teminatlar / özel notlar"), "Deckungserweiterungen", "optional"),
  f("owner_private_liability", "group", w("Privathaftpflicht für den Inhaber", "Owner's private liability add-on", "إضافة المسؤولية الشخصية للمالك", "Sahip için özel sorumluluk eki"), "Privathaftpflicht Inhaber", "optional", {
    parts: [
      p("choice", "select", w("Umfang", "Scope", "النطاق", "Kapsam"), {
        optional: true,
        options: [o("no", "nein", "No", "لا", "Hayır"), o("single", "Single", "Single", "فردي", "Bekar"), o("family", "Familie", "Family", "عائلي", "Aile")],
      }),
      p("name", "text", w("Name der versicherten Person", "Insured person's name", "اسم الشخص المؤمَّن", "Sigortalı kişinin adı"), { optional: true, showWhen: { part: "choice", eq: ["single", "family"] } }),
    ],
  }),
];

const describe = (label: Words) => [p("details", "text", label)];

const SEC_05: readonly InsuranceField[] = [
  f("site_area_type", "select", w("Gebiet des Betriebsgrundstücks", "Area type of business site", "نوع منطقة موقع العمل", "İşletme alanının bölge türü"), "Gebiet", "yes", {
    options: [
      o("residential", "Wohngebiet", "Residential", "سكنية", "Konut"),
      o("mixed", "Mischgebiet", "Mixed", "مختلطة", "Karma"),
      o("industrial", "Industrie- / Gewerbegebiet", "Industrial/commercial", "صناعية أو تجارية", "Sanayi / ticari"),
      o("agricultural", "landwirtschaftlich", "Agricultural", "زراعية", "Tarım"),
    ],
  }),
  f("site_distance_neighbor", "text", w("Entfernung zum nächsten Betrieb", "Distance to nearest other business", "المسافة لأقرب منشأة أخرى", "En yakın işletmeye uzaklık"), "Entfernung nächster Betrieb", "optional"),
  f("site_tanks", "yesno", w("Kraftstoff- / Heizöltanks", "Fuel/heating-oil tanks", "خزانات الوقود أو زيت التدفئة", "Yakıt / kalorifer yakıtı tankları"), "WHG-Anlagen", "yes", {
    parts: [
      p("placement", "select", w("Lage", "Placement", "الموقع", "Konum"), {
        options: [o("above", "oberirdisch", "Above ground", "فوق الأرض", "Yer üstü"), o("under", "unterirdisch", "Underground", "تحت الأرض", "Yer altı"), o("both", "beides", "Both", "كلاهما", "Her ikisi")],
      }),
      p("install_year", "year", w("Einbaujahr", "Installation year", "سنة التركيب", "Kurulum yılı")),
      p("capacity", "number", w("Fassungsvermögen (Liter)", "Capacity (liters)", "السعة (ليتر)", "Kapasite (litre)"), { unit: "l" }),
    ],
  }),
  f("site_wastewater", "yesno", w("Abwasseranlagen, Öl- / Fettabscheider", "Wastewater systems / oil-grease separators", "أنظمة الصرف وفواصل الزيت والشحوم", "Atık su sistemleri / yağ ayırıcılar"), "Abwasseranlagen, Abscheider", "yes", { parts: describe(DESCRIPTION) }),
  f("site_other_hazards", "yesno", w("Sonstige umweltgefährdende Anlagen", "Other environmentally hazardous installations", "منشآت أخرى خطرة على البيئة", "Diğer çevreye zararlı tesisler"), "sonstige umweltgefährdende Anlagen", "yes", { parts: describe(DESCRIPTION) }),
  f("hazardous_storage", "yesno", w("Lagerung größerer Mengen gefährlicher Stoffe", "Large quantities of hazardous substances stored", "تخزين كميات كبيرة من المواد الخطرة", "Büyük miktarda tehlikeli madde depolama"), "gefährliche Stoffe", "yes", {
    parts: describe(w("Stoffe und Mengen", "Substances and quantities", "المواد والكميات", "Maddeler ve miktarlar")),
  }),
  f("site_water_nearby", "yesno", w("Oberflächengewässer auf / nahe dem Grundstück", "Surface water on/near site", "مياه سطحية في الموقع أو قربه", "Arazide / yakınında yüzey suyu"), "Oberflächengewässer", "yes", {
    parts: [p("distance", "select", w("Entfernung", "Distance", "المسافة", "Mesafe"), { options: [same("lt_50", "< 50 m"), same("50_250", "50–250 m"), same("gt_250", "> 250 m")] })],
  }),
  f("site_protected_area", "yesno", w("Schutzgebiete in der Nähe", "Protected area nearby", "منطقة محمية قريبة", "Yakında koruma alanı"), "Schutzgebiete", "yes", {
    parts: [p("distance", "select", w("Entfernung", "Distance", "المسافة", "Mesafe"), { options: [same("lt_500", "< 500 m"), same("500_2000", "500–2000 m"), same("gt_2000", "> 2000 m")] })],
  }),
  f("site_protected_species", "yesno", w("Geschützte Arten auf dem Grundstück", "Protected species on site", "أنواع محمية في الموقع", "Arazide koruma altındaki türler"), "geschützte Arten", "optional", { parts: describe(DETAILS) }),
  f("site_contamination", "yesno", w("Bekannte Altlasten / Verdachtsflächen", "Known soil contamination", "تلوث معروف في التربة", "Bilinen toprak kirliliği"), "Altlasten / Verdachtsflächen", "yes"),
  f("site_previous_use", "text", w("Frühere Nutzung des Grundstücks", "Previous use of the land", "الاستخدام السابق للأرض", "Arazinin önceki kullanımı"), "frühere Nutzung", "optional"),
];

const SEC_06: readonly InsuranceField[] = [
  f("goods_transport_license", "yesno", w("Erlaubnis für den gewerblichen Güterkraftverkehr", "Commercial goods-transport license", "ترخيص النقل التجاري للبضائع", "Ticari yük taşıma izni"), "Erlaubnis Güterkraftverkehr", "yes", {
    parts: [p("number", "text", w("Nummer", "Number", "الرقم", "Numara")), p("expiry", "date", w("Gültig bis", "Expiry date", "تاريخ الانتهاء", "Geçerlilik sonu")), p("file", "files", w("Kopie der Erlaubnis", "Copy of the license", "نسخة من الترخيص", "İzin kopyası"))],
  }),
  f("terms_used", "group", w("Verwendete Geschäftsbedingungen", "Terms & conditions used", "الشروط والأحكام المستخدمة", "Kullanılan genel şartlar"), "ALB · AGB · ADSp · VBGL · sonstige", "yes", {
    parts: [
      p("terms", "multiselect", w("Bedingungen", "Terms", "الشروط", "Şartlar"), { options: [same("alb", "ALB"), same("agb", "AGB"), same("adsp", "ADSp"), same("vbgl", "VBGL"), OTHER()] }),
      p("file", "files", w("Bedingungen als Datei", "Terms file", "ملف الشروط", "Şartlar dosyası"), { optional: true }),
    ],
  }),
  f("liability_40_sdr", "yesno", w("Haftung auf bis zu 40 SZR/kg erhöht", "Liability raised up to 40 SDR/kg", "رفع حد المسؤولية حتى 40 وحدة حقوق سحب خاصة لكل كغ", "Sorumluluğun kg başına 40 SDR'ye yükseltilmesi"), "§ 449 HGB", "yes"),
  f("customer_info_451g", "files", w("Kundeninformation zur Haftung", "Customer liability notice form", "نموذج إشعار الزبون بالمسؤولية", "Müşteri sorumluluk bilgilendirme formu"), "§ 451g HGB", "yes"),
  f("transport_annual_fees", "eur", w("Jährliches Gesamtentgelt", "Total annual transport fees", "إجمالي أجور النقل السنوية", "Yıllık toplam taşıma ücreti"), "Jährliches Gesamtentgelt", "yes"),
  f("transport_types_share", "split", w("Aufteilung nach Transportart", "Transport type split", "توزيع أنواع النقل", "Taşıma türü dağılımı"), "Umzug · Neumöbel · sonstige Güter · Luftfracht · Seefracht", "yes", {
    unit: "percent",
    total100: true,
    options: [
      o("moving", "Umzug", "Household moves", "نقل أثاث", "Ev taşıma"),
      o("new_furniture", "Neumöbel", "New furniture", "أثاث جديد", "Yeni mobilya"),
      o("other_goods", "sonstige Güter", "Other goods", "بضائع أخرى", "Diğer mallar"),
      o("air", "Luftfracht", "Air freight", "شحن جوي", "Hava kargo"),
      o("sea", "Seefracht", "Sea freight", "شحن بحري", "Deniz kargo"),
    ],
  }),
  f("transport_regions_share", "split", w("Geografische Aufteilung", "Geographic split", "التوزيع الجغرافي", "Coğrafi dağılım"), "DE · AT/CH/LI/FR/Benelux/ES/PT/IT/GR/FI/NO/SE/DK/UK/IE · übriges Europa · Rest der Welt", "yes", {
    unit: "percent",
    total100: true,
    options: [
      o("de", "Deutschland", "Germany", "ألمانيا", "Almanya"),
      o("core_europe", "AT/CH/LI/FR/Benelux/ES/PT/IT/GR/FI/NO/SE/DK/UK/IE", "AT/CH/LI/FR/Benelux/ES/PT/IT/GR/FI/NO/SE/DK/UK/IE", "النمسا وسويسرا وفرنسا والبنلوكس وجنوب وشمال أوروبا وبريطانيا وأيرلندا", "AT/CH/LI/FR/Benelux/ES/PT/IT/GR/FI/NO/SE/DK/UK/IE"),
      o("other_europe", "übriges Europa", "Other Europe", "باقي أوروبا", "Diğer Avrupa"),
      o("world", "Rest der Welt", "Rest of world", "باقي العالم", "Dünyanın geri kalanı"),
    ],
  }),
  f("other_goods", "text", w("Hauptsächlich transportierte sonstige Güter", "Main goods other than household furniture", "البضائع الرئيسية غير الأثاث المنزلي", "Ev eşyası dışındaki başlıca mallar"), "sonstige Güter", when({ field: "transport_types_share", part: "other_goods", gt: 0 })),
  f("customs_work", "yesno", w("Zolltätigkeiten", "Customs work", "أعمال جمركية", "Gümrük işlemleri"), "Zolltätigkeiten", "yes", {
    parts: [p("t_forms", "number", w("Anzahl T1/T2-Dokumente pro Jahr", "Number of T1/T2 forms per year", "عدد نماذج T1/T2 سنوياً", "Yıllık T1/T2 belge sayısı"))],
  }),
  f("issues_transport_docs", "yesno", w("Ausstellung von FBL / TBL / HAWB / House B/L", "Issues FBL / TBL / HAWB / House B/L", "إصدار وثائق FBL / TBL / HAWB / House B/L", "FBL / TBL / HAWB / House B/L düzenleme"), "Dokumente", "yes"),
  f("special_activities", "multiselect", w("Genehmigungspflichtige Tätigkeiten", "Activities needing insurer approval", "أنشطة تحتاج موافقة شركة التأمين", "Sigortacı onayı gerektiren faaliyetler"), "Logistik/Projektverträge · Individualvereinbarungen · temperaturgeführt · Lebendvieh · Elektronik/EDV/Foto · Parfüm/Champagner · fremde Container · fremde Trailer", "yes", {
    options: [
      o("logistics_contracts", "Logistik- / Projektverträge", "Logistics / project contracts", "عقود لوجستية أو مشاريع", "Lojistik / proje sözleşmeleri"),
      o("individual_agreements", "Individualvereinbarungen", "Individual agreements", "اتفاقيات فردية", "Bireysel anlaşmalar"),
      o("temperature", "temperaturgeführt", "Temperature-controlled", "نقل بدرجة حرارة مضبوطة", "Sıcaklık kontrollü"),
      o("livestock", "Lebendvieh", "Live animals", "حيوانات حية", "Canlı hayvan"),
      o("electronics", "Elektronik / EDV / Foto", "Electronics / IT / photo", "إلكترونيات وحواسيب وكاميرات", "Elektronik / BT / fotoğraf"),
      o("perfume", "Parfüm / Champagner", "Perfume / champagne", "عطور وشمبانيا", "Parfüm / şampanya"),
      o("foreign_containers", "fremde Container", "Third-party containers", "حاويات الغير", "Üçüncü taraf konteynerler"),
      o("foreign_trailers", "fremde Trailer", "Third-party trailers", "مقطورات الغير", "Üçüncü taraf römorklar"),
      NONE(),
    ],
  }),
  f("special_risks", "group", w("Zusätzliche genehmigungspflichtige Risiken", "Additional risks needing approval", "مخاطر إضافية تحتاج موافقة", "Onay gerektiren ek riskler"), "Kabotage · GUS/außereuropäisch · Schwergut/Kran/Montage · Abschleppen · Zigaretten · Spirituosen · Mobiltelefone · Kfz", "yes", {
    parts: [
      p("risks", "multiselect", w("Risiken", "Risks", "المخاطر", "Riskler"), {
        options: [
          o("cabotage", "Kabotage", "Cabotage", "النقل الداخلي في بلد أجنبي (كابوتاج)", "Kabotaj"),
          o("cis", "GUS / außereuropäisch", "CIS / outside Europe", "رابطة الدول المستقلة أو خارج أوروبا", "BDT / Avrupa dışı"),
          o("heavy", "Schwergut / Kran / Montage", "Heavy goods / crane / assembly", "حمولات ثقيلة ورافعات وتركيب", "Ağır yük / vinç / montaj"),
          o("towing", "Abschleppen", "Towing", "القطر", "Çekme"),
          o("cigarettes", "Zigaretten", "Cigarettes", "السجائر", "Sigara"),
          o("spirits", "Spirituosen", "Spirits", "المشروبات الروحية", "Alkollü içkiler"),
          o("mobile_phones", "Mobiltelefone", "Mobile phones", "الهواتف المحمولة", "Cep telefonları"),
          o("motor_vehicles", "Kfz", "Motor vehicles", "السيارات", "Motorlu araçlar"),
          NONE(),
        ],
      }),
      p("countries", "text", w("Länder", "Countries", "الدول", "Ülkeler"), { showWhen: { part: "risks", has: ["cabotage", "cis"] } }),
    ],
  }),
  f("heavy_goods", "yesno", w("Schwergut / Heben mit Spezialgerät", "Heavy goods / lifting with special equipment", "حمولات ثقيلة أو رفع بمعدات خاصة", "Ağır yük / özel ekipmanla kaldırma"), "Schwergut", "yes", { parts: [p("value", "eur", VALUE)] }),
  f("transport_max_liability", "eur", w("Höchsthaftungssumme", "Maximum liability sum", "الحد الأقصى لمبلغ المسؤولية", "Azami sorumluluk tutarı"), "Höchsthaftungssumme", "yes", {
    hint: w(
      "Gesetzliches Minimum: 600.000 € je Schadenereignis für Fahrzeuge über 3,5 t.",
      "Legal minimum: €600,000 per event for vehicles over 3.5 t.",
      "الحد الأدنى القانوني: 600,000 يورو لكل حادثة للمركبات فوق 3.5 طن.",
      "Yasal asgari: 3,5 ton üzeri araçlar için olay başına 600.000 €.",
    ),
  }),
  f("customer_goods_insurance", "yesno", w("Umzugsgut-Transportversicherung für Kunden (auf Wunsch)", "Goods insurance for the customer (on request)", "تأمين نقل أغراض الزبون (عند الطلب)", "Müşteri için eşya taşıma sigortası (isteğe bağlı)"), "Umzugsgut-Transportversicherung", "optional"),
  f("has_storage", "yesno", w("Werden Lagerungen angeboten?", "Storage offered?", "هل تقدمون خدمة التخزين؟", "Depolama sunuluyor mu?"), "Lagerungen; Gesamtwert", "yes", {
    ...only("moving", "warehouse"),
    parts: [p("total_value", "eur", w("Gesamtwert der eingelagerten Güter", "Total value of stored goods", "القيمة الإجمالية للبضائع المخزنة", "Depolanan malların toplam değeri"))],
  }),
];

const SEC_07: readonly InsuranceField[] = [f("warehouses", "list", w("Lager", "Warehouses", "المستودعات", "Depolar"), "Lager", "yes", { list: "warehouses" })];

const SEC_08: readonly InsuranceField[] = [
  f("vehicles", "list", w("Fahrzeuge", "Vehicles", "المركبات", "Araçlar"), "Fahrzeuge", "yes", { list: "vehicles" }),
  f("fleet.fixed_drivers", "yesno", w("Feste Fahrer je Fahrzeug?", "Fixed driver per vehicle?", "سائق ثابت لكل مركبة؟", "Araç başına sabit sürücü?"), "feste Fahrer", "optional"),
  f("fleet.towing_count", "number", w("Anzahl ziehender (motorisierter) Fahrzeuge", "Number of towing (motorized) vehicles", "عدد المركبات القاطرة (ذات المحرك)", "Çekici (motorlu) araç sayısı"), "ziehende Fahrzeuge", "yes"),
  f("fleet.history", "group", w("Flottenentwicklung und E-Anteil", "Fleet size history and EV share", "تطور حجم الأسطول ونسبة المركبات الكهربائية", "Filo gelişimi ve elektrikli araç payı"), "Flottenentwicklung", when({ list: "vehicles", gte: 5 }), {
    parts: [
      p("current", "number", w("aktuell", "Current", "الحالي", "Mevcut")),
      p("year_1", "number", w("Vorjahr", "Last year", "السنة الماضية", "Geçen yıl")),
      p("year_2", "number", w("vor 2 Jahren", "2 years ago", "قبل سنتين", "2 yıl önce")),
      p("year_3", "number", w("vor 3 Jahren", "3 years ago", "قبل 3 سنوات", "3 yıl önce")),
      p("ev_share", "percent", w("E-Anteil", "EV share", "نسبة الكهربائية", "Elektrikli payı")),
    ],
  }),
];

const SEC_09: readonly InsuranceField[] = [
  f("locations", "list", w("Versicherungsorte", "Insured locations", "المواقع المؤمَّنة", "Sigortalı yerler"), "Versicherungsorte", "yes", { list: "locations" }),
  f("tools_in_vehicles", "yesno", w("Werkzeuge / Inhalt in Firmenfahrzeugen", "Tools/equipment kept in company vehicles", "أدوات ومعدات محفوظة في مركبات الشركة", "Şirket araçlarında tutulan alet / ekipman"), "Inhalt in Fahrzeugen", "optional", { parts: [p("value", "eur", VALUE)] }),
];

const SEC_10: readonly InsuranceField[] = [
  f("prior_insurance", "list", w("Vorversicherungen je Versicherungsart", "Prior insurance per insurance type", "التأمين السابق لكل نوع تأمين", "Sigorta türüne göre önceki sigortalar"), "Vorversicherung", "yes", { list: "prior_insurance" }),
  f("application_declined", "yesno", w("Wurde jemals ein Versicherungsantrag abgelehnt?", "Any insurance application ever declined?", "هل رُفض طلب تأمين سابقاً؟", "Daha önce bir sigorta başvurusu reddedildi mi?"), "Antrag abgelehnt", "yes", { parts: describe(DETAILS) }),
  f("had_claims", "yesno", w("Schäden in den letzten 5 Jahren?", "Claims in the last 5 years?", "أضرار خلال آخر 5 سنوات؟", "Son 5 yılda hasar?"), "Schäden letzte 5 Jahre", "yes"),
  f("claims", "list", w("Einzelschadenaufstellung", "Claims table", "جدول الأضرار", "Hasar listesi"), "Einzelschadenaufstellung", when(yes("had_claims")), { list: "claims", show: yes("had_claims") }),
  f("claims_summary_by_year", "summary", w("Jahresübersicht (Anzahl, Zahlungen, Reserven)", "Yearly summary (count, paid, reserves)", "ملخص سنوي (العدد والمدفوع والاحتياطي)", "Yıllık özet (adet, ödenen, rezerv)"), "Vertragsverlauf", "optional", { show: yes("had_claims") }),
  f("claims_trend", "select", w("Schadenfrequenz", "Claims frequency trend", "اتجاه تكرار الأضرار", "Hasar sıklığı eğilimi"), "Schadenfrequenz", "optional", {
    options: [o("falling", "fallend", "Falling", "متراجع", "Azalan"), o("stable", "stabil", "Stable", "مستقر", "Sabit"), o("rising", "steigend", "Rising", "متزايد", "Artan")],
  }),
  f("consent_prior_insurer_query", "checkbox", w("Einwilligung zur Anfrage des Schadenverlaufs beim Vorversicherer", "Consent to request claims history from prior insurer", "الموافقة على طلب سجل الأضرار من شركة التأمين السابقة", "Önceki sigortacıdan hasar geçmişi talebine onay"), "Einwilligung", when({ list: "prior_insurance", anyYes: "exists" })),
];

const debit: Cond = { field: "sepa_type", eq: ["recurring", "one_off"] };

const SEC_11: readonly InsuranceField[] = [
  f("start_date", "date", w("Versicherungsbeginn", "Insurance start date", "تاريخ بدء التأمين", "Sigorta başlangıç tarihi"), "Versicherungsbeginn", "yes"),
  f("term", "select", w("Laufzeit", "Contract term", "مدة العقد", "Sözleşme süresi"), "Laufzeit", "yes", {
    options: [o("1y", "1 Jahr", "1 year", "سنة واحدة", "1 yıl"), o("3y", "3 Jahre", "3 years", "3 سنوات", "3 yıl")],
  }),
  f("payment_frequency", "select", w("Zahlungsweise", "Payment frequency", "دورية الدفع", "Ödeme sıklığı"), "Zahlungsweise", "yes", {
    options: [
      o("yearly", "jährlich", "Yearly", "سنوياً", "Yıllık"),
      o("half_yearly", "halbjährlich", "Half-yearly", "كل ستة أشهر", "6 ayda bir"),
      o("quarterly", "vierteljährlich", "Quarterly", "كل ثلاثة أشهر", "3 ayda bir"),
      o("monthly", "monatlich", "Monthly", "شهرياً", "Aylık"),
    ],
  }),
  f("target_premium", "eur", w("Zielprämie", "Target premium", "القسط المستهدف", "Hedef prim"), "Zielprämie", "optional"),
  f("sepa_type", "select", w("Zahlungsart", "Payment method", "طريقة الدفع", "Ödeme yöntemi"), "SEPA-Mandat", "yes", {
    options: [
      o("recurring", "SEPA-Lastschrift (wiederkehrend)", "Recurring direct debit", "خصم مباشر متكرر", "Düzenli otomatik ödeme"),
      o("one_off", "SEPA-Lastschrift (einmalig)", "One-off direct debit", "خصم مباشر لمرة واحدة", "Tek seferlik otomatik ödeme"),
      o("invoice", "Rechnung", "Invoice", "فاتورة", "Fatura"),
    ],
  }),
  f("iban", "iban", w("IBAN", "IBAN", "رقم الحساب الدولي (IBAN)", "IBAN"), "IBAN", when(debit), { show: debit }),
  f("bic_bank", "text", w("BIC und Kreditinstitut", "BIC and bank name", "رمز BIC واسم البنك", "BIC ve banka adı"), "BIC, Kreditinstitut", when(debit), { show: debit }),
  f("account_holder", "yesno", w("Abweichender Kontoinhaber?", "Account holder different?", "هل صاحب الحساب شخص آخر؟", "Hesap sahibi farklı mı?"), "abweichender Kontoinhaber", "optional", {
    show: debit,
    parts: [p("name", "text", NAME), p("address", "text", ADDRESS)],
  }),
];

const SEC_12: readonly InsuranceField[] = [
  f("ack_disclosure_duty", "checkbox", w("Mitteilung zur vorvertraglichen Anzeigepflicht erhalten", "Acknowledged the pre-contract disclosure duty notice", "أقرّ باستلام إشعار واجب الإفصاح قبل التعاقد", "Sözleşme öncesi bildirim yükümlülüğü bilgilendirmesini aldım"), "§ 19 Abs. 5 VVG", "yes"),
  f("ack_withdrawal", "checkbox", w("Widerrufsbelehrung erhalten", "Received withdrawal-right instructions", "استلمت تعليمات حق الانسحاب", "Cayma hakkı bilgilendirmesini aldım"), "Widerrufsbelehrung", "yes"),
  f("consent_early_start", "checkbox", w("Zustimmung zum Beginn vor Ende der Widerrufsfrist", "Consent to cover starting before the withdrawal period ends", "الموافقة على بدء التغطية قبل انتهاء مهلة الانسحاب", "Cayma süresi bitmeden teminatın başlamasına onay"), "Zustimmung vor Ende Widerrufsfrist", "optional"),
  f("ack_terms_privacy", "checkbox", w("Bedingungen, Kundeninformation und Datenschutzhinweise erhalten", "Received terms, customer info and privacy notice", "استلمت الشروط ومعلومات العميل وإشعار الخصوصية", "Şartları, müşteri bilgisini ve gizlilik bildirimini aldım"), "Bedingungen, Datenschutz", "yes"),
  f("advice_protocol", "group", w("Beratungsprotokoll oder Verzicht", "Advice record or waiver", "محضر الاستشارة أو التنازل عنه", "Danışmanlık tutanağı veya feragat"), "Beratungsprotokoll / Verzicht", "yes", {
    oneOf: true,
    parts: [p("file", "files", w("Beratungsprotokoll", "Advice record", "محضر الاستشارة", "Danışmanlık tutanağı"), { optional: true }), p("waiver", "checkbox", w("Verzicht auf Beratung", "Waive advice", "التنازل عن الاستشارة", "Danışmanlıktan feragat"), { optional: true })],
  }),
  f("confirm_accuracy", "checkbox", w("Angaben sind vollständig und richtig", "Data is complete and correct", "أؤكد أن البيانات كاملة وصحيحة", "Bilgilerin eksiksiz ve doğru olduğunu onaylıyorum"), "Vollständigkeit / Richtigkeit", "yes"),
  f("signature", "signature", w("Ort, Datum, Unterschrift und Firmenstempel", "Place, date, signature and company stamp", "المكان والتاريخ والتوقيع وختم الشركة", "Yer, tarih, imza ve şirket kaşesi"), "Ort, Datum, Unterschrift", "yes", {
    parts: [
      p("place", "text", w("Ort", "Place", "المكان", "Yer")),
      p("date", "date", w("Datum", "Date", "التاريخ", "Tarih")),
      p("drawn", "files", w("Unterschrift", "Signature", "التوقيع", "İmza")),
      p("stamp", "files", w("Firmenstempel", "Company stamp", "ختم الشركة", "Şirket kaşesi"), { optional: true }),
    ],
  }),
];

const SEC_13: readonly InsuranceField[] = [
  f("doc_trade_registration", "files", w("Gewerbeanmeldung", "Business registration", "تسجيل النشاط التجاري", "İşletme kaydı"), "Gewerbeanmeldung", "yes"),
  f("doc_trade_register", "files", w("Handelsregisterauszug", "Commercial register extract", "مستخرج السجل التجاري", "Ticaret sicili özeti"), "Handelsregisterauszug", when({ field: "legal_form", eq: REGISTERED_FORMS })),
  f("doc_transport_license", "files", w("Erlaubnis / EU-Lizenz", "Goods-transport license", "ترخيص النقل أو الرخصة الأوروبية", "Taşıma izni / AB lisansı"), "Erlaubnis / EU-Lizenz", "yes", only("moving")),
  f("doc_terms", "files", w("AGB / ALB / ADSp / VBGL", "Terms & conditions", "الشروط والأحكام", "Genel şartlar"), "AGB / ALB / ADSp / VBGL", "yes", only("moving")),
  f("doc_451g", "files", w("Kundeninformation § 451g HGB", "Customer liability notice", "إشعار الزبون بالمسؤولية", "Müşteri sorumluluk bildirimi"), "Kundeninformation § 451g HGB", "yes", only("moving")),
  f("doc_vehicle_list", "generated", w("Fahrzeugliste", "Vehicle list", "قائمة المركبات", "Araç listesi"), "Fahrzeugliste", "optional", {
    ...only("vehicles"),
    hint: w("Wird automatisch aus Abschnitt 08 erstellt.", "Generated automatically from section 08.", "تُنشأ تلقائياً من القسم 08.", "Bölüm 08'den otomatik oluşturulur."),
  }),
  f("doc_claims_history", "files", w("Schadenverlauf vom Vorversicherer", "Claims history from prior insurer", "سجل الأضرار من شركة التأمين السابقة", "Önceki sigortacıdan hasar geçmişi"), "Schadenverlauf", when({ list: "prior_insurance", anyYes: "exists" })),
  f("doc_prior_contract", "files", w("Kopie des Vorvertrags", "Copy of prior contract", "نسخة من العقد السابق", "Önceki sözleşmenin kopyası"), "Vorvertrag", "optional"),
  f("doc_logistics_contracts", "files", w("Logistik- / Projektverträge", "Logistics / project contracts", "عقود لوجستية أو مشاريع", "Lojistik / proje sözleşmeleri"), "Projektverträge", when({ field: "special_activities", has: ["logistics_contracts"] }), only("moving")),
  f("doc_brochures", "files", w("Prospekte, Ablaufbeschreibungen", "Brochures / workflow descriptions", "كتيبات ووصف سير العمل", "Broşürler / iş akışı açıklamaları"), "Prospekte, Ablaufbeschreibungen", "optional", only("liability")),
];

const SEC_00: readonly InsuranceField[] = [
  f("products", "multiselect", w("Gewünschte Versicherungsarten", "Requested insurance types", "أنواع التأمين المطلوبة", "Talep edilen sigorta türleri"), "Produktauswahl", "yes", { options: PRODUCT_OPTIONS }),
];

export const INSURANCE_SECTIONS: readonly InsuranceSection[] = [
  { id: "00", title: w("Versicherungsarten", "Insurance types", "أنواع التأمين", "Sigorta türleri"), german: "Produktauswahl", fields: SEC_00 },
  { id: "01", title: w("Angaben zum Unternehmen", "Company details", "بيانات الشركة", "Şirket bilgileri"), german: "Angaben zum Unternehmen", fields: SEC_01 },
  { id: "02", title: w("Tätigkeit und Umsatz", "Activity and revenue", "النشاط والإيرادات", "Faaliyet ve ciro"), german: "Tätigkeit und Umsatz", fields: SEC_02 },
  { id: "03", title: w("Mitarbeiter und Subunternehmer", "Employees and subcontractors", "الموظفون والمقاولون من الباطن", "Çalışanlar ve taşeronlar"), german: "Mitarbeiter und Subunternehmer", fields: SEC_03 },
  { id: "04", title: w("Betriebshaftpflicht – Deckung", "Liability coverage", "تغطية المسؤولية المدنية", "Sorumluluk teminatı"), german: "Betriebshaftpflicht", show: { product: ["liability"] }, fields: SEC_04 },
  { id: "05", title: w("Umweltrisiken", "Environmental risks", "المخاطر البيئية", "Çevresel riskler"), german: "Umwelt", show: { product: ["environmental"] }, fields: SEC_05 },
  { id: "06", title: w("Möbelspedition / Verkehrshaftung", "Furniture moving / carrier liability", "نقل الأثاث ومسؤولية الناقل", "Eşya taşımacılığı / taşıyıcı sorumluluğu"), german: "Möbelspedition / Verkehrshaftung", show: { product: ["moving"] }, fields: SEC_06 },
  { id: "07", title: w("Lager", "Warehouse", "المستودعات", "Depo"), german: "Lager", show: { any: [{ product: ["warehouse"] }, { all: [{ product: ["moving"] }, yes("has_storage")] }] }, fields: SEC_07 },
  { id: "08", title: w("Fahrzeuge", "Vehicles", "المركبات", "Araçlar"), german: "Kfz", show: { product: ["vehicles"] }, fields: SEC_08 },
  { id: "09", title: w("Inhalt und Büros", "Contents and offices", "المحتويات والمكاتب", "İçerik ve ofisler"), german: "Inhalt", show: { product: ["contents"] }, fields: SEC_09 },
  { id: "10", title: w("Vorversicherung und Schäden", "Prior insurance and claims", "التأمين السابق والأضرار", "Önceki sigorta ve hasarlar"), german: "Vorversicherung und Schäden", fields: SEC_10 },
  { id: "11", title: w("Vertrag und Zahlung", "Contract and payment", "العقد والدفع", "Sözleşme ve ödeme"), german: "Vertrag und Zahlung", fields: SEC_11 },
  { id: "12", title: w("Erklärungen und Unterschrift", "Declarations and signature", "الإقرارات والتوقيع", "Beyanlar ve imza"), german: "Erklärungen und Unterschrift", fields: SEC_12 },
  { id: "13", title: w("Anlagen", "Attachments", "المرفقات", "Ekler"), german: "Anlagen", fields: SEC_13 },
];
