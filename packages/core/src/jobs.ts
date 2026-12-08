import type { Locale } from "./locale.js";

export const EMPLOYMENT_TYPES = ["full_time", "part_time", "mini_job", "working_student", "apprenticeship", "internship", "freelance"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const SALARY_UNITS = ["hour", "month", "year"] as const;
export type SalaryUnit = (typeof SALARY_UNITS)[number];

export const CONTRACT_KINDS = ["permanent", "fixed_term"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];

export const JOB_LICENCES = ["B", "BE", "C1", "C1E", "C", "CE", "forklift"] as const;
export type JobLicence = (typeof JOB_LICENCES)[number];

export const JOB_LANGUAGE_CODES = ["de", "en", "ar", "tr", "pl", "ro", "ru", "uk", "bg", "fa", "ku", "fr", "it", "es"] as const;
export type JobLanguageCode = (typeof JOB_LANGUAGE_CODES)[number];

export const LANGUAGE_LEVELS = ["basic", "good", "fluent", "native"] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

export interface JobLanguage {
  code: JobLanguageCode;
  level: LanguageLevel;
}

export const JOB_BENEFITS = [
  "punctual_pay",
  "overtime_paid",
  "tips",
  "allowances",
  "work_clothes",
  "training",
  "steady_team",
  "flexible_hours",
  "job_ticket",
  "bonus",
  "pension",
] as const;
export type JobBenefit = (typeof JOB_BENEFITS)[number];

export const APPLICATION_STATUSES = ["received", "reviewing", "interview", "offer", "hired", "rejected"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface ApplicationNote {
  id: string;
  text: string;
  at: string;
  byId: string;
  byName: string;
}

type Words = Record<Locale, string>;

const w = (de: string, en: string, ar: string, tr: string): Words => ({ de, en, ar, tr });

const EMPLOYMENT_WORDS: Record<EmploymentType, Words> = {
  full_time: w("Vollzeit", "Full-time", "دوام كامل", "Tam zamanlı"),
  part_time: w("Teilzeit", "Part-time", "دوام جزئي", "Yarı zamanlı"),
  mini_job: w("Minijob", "Mini-job", "ميني جوب", "Mini iş"),
  working_student: w("Werkstudent", "Working student", "طالب عامل", "Çalışan öğrenci"),
  apprenticeship: w("Ausbildung", "Apprenticeship", "تدريب مهني", "Mesleki eğitim"),
  internship: w("Praktikum", "Internship", "تدريب عملي", "Staj"),
  freelance: w("Freiberuflich", "Freelance", "عمل حر", "Serbest"),
};

const SALARY_UNIT_WORDS: Record<SalaryUnit, Words> = {
  hour: w("pro Stunde", "per hour", "بالساعة", "saatlik"),
  month: w("pro Monat", "per month", "بالشهر", "aylık"),
  year: w("pro Jahr", "per year", "بالسنة", "yıllık"),
};

const SALARY_UNIT_SHORT: Record<SalaryUnit, Words> = {
  hour: w("Std.", "hr", "ساعة", "saat"),
  month: w("Monat", "month", "شهر", "ay"),
  year: w("Jahr", "year", "سنة", "yıl"),
};

const CONTRACT_WORDS: Record<ContractKind, Words> = {
  permanent: w("Unbefristet", "Permanent", "عقد دائم", "Süresiz"),
  fixed_term: w("Befristet", "Fixed-term", "عقد محدد المدة", "Belirli süreli"),
};

const LICENCE_WORDS: Record<JobLicence, Words> = {
  B: w("Führerschein B", "Driving licence B", "رخصة قيادة B", "B sınıfı ehliyet"),
  BE: w("Führerschein BE", "Driving licence BE", "رخصة قيادة BE", "BE sınıfı ehliyet"),
  C1: w("Führerschein C1", "Driving licence C1", "رخصة قيادة C1", "C1 sınıfı ehliyet"),
  C1E: w("Führerschein C1E", "Driving licence C1E", "رخصة قيادة C1E", "C1E sınıfı ehliyet"),
  C: w("Führerschein C", "Driving licence C", "رخصة قيادة C", "C sınıfı ehliyet"),
  CE: w("Führerschein CE", "Driving licence CE", "رخصة قيادة CE", "CE sınıfı ehliyet"),
  forklift: w("Staplerschein", "Forklift licence", "رخصة رافعة شوكية", "Forklift belgesi"),
};

const LEVEL_WORDS: Record<LanguageLevel, Words> = {
  basic: w("Grundkenntnisse", "Basic", "معرفة أساسية", "Temel"),
  good: w("Gute Kenntnisse", "Good", "معرفة جيدة", "İyi"),
  fluent: w("Fließend", "Fluent", "بطلاقة", "Akıcı"),
  native: w("Muttersprache", "Native", "لغة أم", "Ana dil"),
};

const BENEFIT_WORDS: Record<JobBenefit, Words> = {
  punctual_pay: w("Pünktliche Bezahlung", "Pay on time", "راتب في موعده", "Zamanında ödeme"),
  overtime_paid: w("Bezahlte Überstunden", "Paid overtime", "ساعات إضافية مدفوعة", "Ücretli fazla mesai"),
  tips: w("Trinkgeld", "Tips", "إكراميات", "Bahşiş"),
  allowances: w("Spesen bei Fernumzügen", "Allowances on long-distance moves", "بدلات في الرحلات البعيدة", "Uzun mesafede harcırah"),
  work_clothes: w("Arbeitskleidung", "Work clothes", "ملابس عمل", "İş kıyafeti"),
  training: w("Einarbeitung & Schulungen", "Onboarding & training", "تأهيل وتدريب", "Oryantasyon ve eğitim"),
  steady_team: w("Festes Team", "Steady team", "فريق ثابت", "Sabit ekip"),
  flexible_hours: w("Flexible Arbeitszeiten", "Flexible hours", "ساعات عمل مرنة", "Esnek çalışma saatleri"),
  job_ticket: w("Jobticket", "Job ticket", "تذكرة مواصلات", "Toplu taşıma bileti"),
  bonus: w("Prämien", "Bonuses", "مكافآت", "Primler"),
  pension: w("Betriebliche Altersvorsorge", "Company pension", "معاش تقاعدي من الشركة", "Şirket emeklilik planı"),
};

const STATUS_WORDS: Record<ApplicationStatus, Words> = {
  received: w("Eingegangen", "Received", "وصل", "Alındı"),
  reviewing: w("In Prüfung", "Reviewing", "قيد المراجعة", "İnceleniyor"),
  interview: w("Gespräch", "Interview", "مقابلة", "Görüşme"),
  offer: w("Angebot", "Offer", "عرض عمل", "Teklif"),
  hired: w("Eingestellt", "Hired", "تم التوظيف", "İşe alındı"),
  rejected: w("Abgesagt", "Rejected", "مرفوض", "Reddedildi"),
};

export const employmentTypeLabel = (type: EmploymentType, locale: Locale) => EMPLOYMENT_WORDS[type][locale];
export const salaryUnitLabel = (unit: SalaryUnit, locale: Locale) => SALARY_UNIT_WORDS[unit][locale];
export const salaryUnitShort = (unit: SalaryUnit, locale: Locale) => SALARY_UNIT_SHORT[unit][locale];
export const contractKindLabel = (kind: ContractKind, locale: Locale) => CONTRACT_WORDS[kind][locale];
export const licenceLabel = (licence: JobLicence, locale: Locale) => LICENCE_WORDS[licence][locale];
export const languageLevelLabel = (level: LanguageLevel, locale: Locale) => LEVEL_WORDS[level][locale];
export const benefitLabel = (benefit: JobBenefit, locale: Locale) => BENEFIT_WORDS[benefit][locale];
export const applicationStatusLabel = (status: ApplicationStatus, locale: Locale) => STATUS_WORDS[status][locale];

export function jobLanguageName(code: JobLanguageCode, locale: Locale): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export const isEmploymentType = (value: string): value is EmploymentType => (EMPLOYMENT_TYPES as readonly string[]).includes(value);
export const isApplicationStatus = (value: string): value is ApplicationStatus => (APPLICATION_STATUSES as readonly string[]).includes(value);

export function berlinToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export type JobState = "online" | "paused" | "expired";

export function jobState(job: { isActive: boolean; pausedUntil: string | null; applyBy: string | null }, today: string = berlinToday()): JobState {
  if (job.applyBy && job.applyBy < today) return "expired";
  if (job.isActive) return "online";
  if (job.pausedUntil && job.pausedUntil <= today) return "online";
  return "paused";
}

const FACT_WORDS = {
  location: w("Standort", "Location", "المكان", "Konum"),
  type: w("Anstellungsart", "Employment type", "نوع الدوام", "Çalışma şekli"),
  contract: w("Vertrag", "Contract", "العقد", "Sözleşme"),
  hours: w("Wochenstunden", "Hours per week", "ساعات أسبوعياً", "Haftalık saat"),
  times: w("Arbeitszeiten", "Working times", "أوقات العمل", "Çalışma saatleri"),
  start: w("Beginn", "Start", "البداية", "Başlangıç"),
  salary: w("Vergütung", "Pay", "الأجر", "Ücret"),
  openings: w("Offene Stellen", "Openings", "عدد الشواغر", "Açık pozisyon"),
  applyBy: w("Bewerbung bis", "Apply by", "التقديم حتى", "Son başvuru"),
  startNow: w("Ab sofort", "Immediately", "فوراً", "Hemen"),
  months: w("{n} Monate", "{n} months", "{n} شهراً", "{n} ay"),
  from: w("ab {v}", "from {v}", "من {v}", "{v} itibaren"),
  upTo: w("bis {v}", "up to {v}", "حتى {v}", "{v} kadar"),
  noExperience: w("Keine Erfahrung nötig", "No experience needed", "لا تلزم خبرة", "Deneyim gerekmez"),
  experience: w("{n}+ Jahre Erfahrung", "{n}+ years of experience", "خبرة {n}+ سنوات", "{n}+ yıl deneyim"),
} as const;

export type JobFactKey = "location" | "type" | "contract" | "hours" | "times" | "start" | "salary" | "openings" | "applyBy";

export interface JobFactsInput {
  location: string;
  employmentType: EmploymentType;
  contractKind?: ContractKind | null;
  contractMonths?: number | null;
  weeklyHours: string;
  workingTimes?: string;
  startNow: boolean;
  startDate: string | null;
  salaryMin: number | string | null;
  salaryMax: number | string | null;
  salaryUnit: SalaryUnit;
  openings?: number | null;
  applyBy: string | null;
}

const DATE_TAGS: Record<Locale, string> = { de: "de-DE", en: "en-GB", ar: "ar-u-nu-latn", tr: "tr-TR" };

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");

export function jobDay(date: string, locale: Locale): string {
  return new Intl.DateTimeFormat(DATE_TAGS[locale], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

export function jobSalaryText(job: Pick<JobFactsInput, "salaryMin" | "salaryMax" | "salaryUnit">, locale: Locale, short = false): string {
  const min = job.salaryMin === null ? null : Number(job.salaryMin);
  const max = job.salaryMax === null ? null : Number(job.salaryMax);
  if (min === null && max === null) return "";
  const euros = (n: number) =>
    new Intl.NumberFormat(DATE_TAGS[locale], { style: "currency", currency: "EUR", maximumFractionDigits: Number.isInteger(n) ? 0 : 2, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
  const range =
    min !== null && max !== null && max !== min
      ? `${euros(min)} – ${euros(max)}`
      : min !== null && max === null
        ? fill(FACT_WORDS.from[locale], { v: euros(min) })
        : min === null && max !== null
          ? fill(FACT_WORDS.upTo[locale], { v: euros(max) })
          : euros(min ?? max ?? 0);
  return short ? `${range} / ${salaryUnitShort(job.salaryUnit, locale)}` : `${range} ${salaryUnitLabel(job.salaryUnit, locale)}`;
}

export function jobExperienceText(years: number | null, locale: Locale): string {
  if (years === null) return "";
  return years === 0 ? FACT_WORDS.noExperience[locale] : fill(FACT_WORDS.experience[locale], { n: String(years) });
}

export function jobFacts(job: JobFactsInput, locale: Locale): { key: JobFactKey; label: string; value: string }[] {
  const facts: { key: JobFactKey; value: string }[] = [
    { key: "location", value: job.location.trim() },
    { key: "type", value: employmentTypeLabel(job.employmentType, locale) },
    {
      key: "contract",
      value: job.contractKind
        ? job.contractKind === "fixed_term" && job.contractMonths
          ? `${contractKindLabel(job.contractKind, locale)} · ${fill(FACT_WORDS.months[locale], { n: String(job.contractMonths) })}`
          : contractKindLabel(job.contractKind, locale)
        : "",
    },
    { key: "hours", value: job.weeklyHours.trim() },
    { key: "times", value: (job.workingTimes ?? "").trim() },
    { key: "start", value: job.startNow ? FACT_WORDS.startNow[locale] : job.startDate ? jobDay(job.startDate, locale) : "" },
    { key: "salary", value: jobSalaryText(job, locale) },
    { key: "openings", value: job.openings ? String(job.openings) : "" },
    { key: "applyBy", value: job.applyBy ? jobDay(job.applyBy, locale) : "" },
  ];
  return facts.filter((fact) => fact.value).map((fact) => ({ ...fact, label: FACT_WORDS[fact.key][locale] }));
}

export const jobStartNowLabel = (locale: Locale) => FACT_WORDS.startNow[locale];
