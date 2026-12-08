import type {
  ApplicationNote,
  ApplicationStatus,
  ContractKind,
  EmploymentType,
  JobBenefit,
  JobLanguage,
  JobLicence,
  JobState,
  SalaryUnit,
} from "@mon/core";

export interface Job {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  tasks: string;
  requirements: string;
  offer: string;
  location: string;
  employmentType: EmploymentType;
  category: string;
  startNow: boolean;
  startDate: string | null;
  weeklyHours: string;
  workingTimes: string;
  salaryMin: string | null;
  salaryMax: string | null;
  salaryUnit: SalaryUnit;
  contractKind: ContractKind | null;
  contractMonths: number | null;
  openings: number | null;
  experienceYears: number | null;
  licences: JobLicence[];
  languages: JobLanguage[];
  benefits: JobBenefit[];
  applyBy: string | null;
  cvRequired: boolean;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  isActive: boolean;
  pausedUntil: string | null;
  sortOrder: number;
  state: JobState;
  applications: number;
  unread: number;
  createdAt: string;
  updatedAt: string;
}

export interface JobsResponse {
  today: string;
  items: Job[];
  deleted: { id: string; title: string; total: number }[];
}

export interface ApplicationFile {
  index: number;
  kind: "cv" | "attachment";
  name: string;
  bytes: number;
}

export interface Application {
  id: string;
  jobId: string;
  jobTitle: string;
  firstName: string;
  lastName: string;
  address: string | null;
  phone: string;
  email: string;
  message: string | null;
  locale: string;
  readAt: string | null;
  createdAt: string;
  status: ApplicationStatus;
  interviewAt: string | null;
  notes: ApplicationNote[];
  files: ApplicationFile[];
}

export type StartMode = "none" | "now" | "date";

export interface Draft {
  title: string;
  summary: string;
  description: string;
  tasks: string;
  requirements: string;
  offer: string;
  location: string;
  employmentType: EmploymentType;
  category: string;
  startMode: StartMode;
  startDate: string;
  weeklyHours: string;
  workingTimes: string;
  salaryMin: string;
  salaryMax: string;
  salaryUnit: SalaryUnit;
  contractKind: ContractKind | "none";
  contractMonths: string;
  openings: string;
  experienceYears: string;
  licences: JobLicence[];
  languages: JobLanguage[];
  benefits: JobBenefit[];
  applyBy: string;
  cvRequired: boolean;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  isActive: boolean;
}

export const EMPTY_DRAFT: Draft = {
  title: "",
  summary: "",
  description: "",
  tasks: "",
  requirements: "",
  offer: "",
  location: "",
  employmentType: "full_time",
  category: "",
  startMode: "none",
  startDate: "",
  weeklyHours: "",
  workingTimes: "",
  salaryMin: "",
  salaryMax: "",
  salaryUnit: "hour",
  contractKind: "none",
  contractMonths: "",
  openings: "",
  experienceYears: "",
  licences: [],
  languages: [],
  benefits: [],
  applyBy: "",
  cvRequired: true,
  contactName: "",
  contactPhone: "",
  contactEmail: "",
  isActive: true,
};

const text = (value: number | string | null) => (value === null ? "" : String(Number(value)));

export function draftOf(job: Job): Draft {
  return {
    title: job.title,
    summary: job.summary,
    description: job.description,
    tasks: job.tasks,
    requirements: job.requirements,
    offer: job.offer,
    location: job.location,
    employmentType: job.employmentType,
    category: job.category,
    startMode: job.startNow ? "now" : job.startDate ? "date" : "none",
    startDate: job.startDate ?? "",
    weeklyHours: job.weeklyHours,
    workingTimes: job.workingTimes,
    salaryMin: text(job.salaryMin),
    salaryMax: text(job.salaryMax),
    salaryUnit: job.salaryUnit,
    contractKind: job.contractKind ?? "none",
    contractMonths: text(job.contractMonths),
    openings: text(job.openings),
    experienceYears: text(job.experienceYears),
    licences: job.licences,
    languages: job.languages,
    benefits: job.benefits,
    applyBy: job.applyBy ?? "",
    cvRequired: job.cvRequired,
    contactName: job.contactName,
    contactPhone: job.contactPhone,
    contactEmail: job.contactEmail,
    isActive: job.isActive,
  };
}

export const parseAmount = (value: string): number | null => {
  const cleaned = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : Number.NaN;
};

export const parseCount = (value: string): number | null => {
  const cleaned = value.trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isInteger(n) ? n : Number.NaN;
};

export type DraftProblem = "title" | "salary" | "salaryRange" | "months" | "openings" | "experience" | "email" | "startDate";

export function draftProblem(draft: Draft): DraftProblem | null {
  if (draft.title.trim().length < 2) return "title";
  const min = parseAmount(draft.salaryMin);
  const max = parseAmount(draft.salaryMax);
  if (Number.isNaN(min) || Number.isNaN(max)) return "salary";
  if (min !== null && max !== null && max < min) return "salaryRange";
  const months = parseCount(draft.contractMonths);
  if (draft.contractKind === "fixed_term" && (Number.isNaN(months) || (months !== null && (months < 1 || months > 60)))) return "months";
  const openings = parseCount(draft.openings);
  if (Number.isNaN(openings) || (openings !== null && (openings < 1 || openings > 99))) return "openings";
  const years = parseCount(draft.experienceYears);
  if (Number.isNaN(years) || (years !== null && (years < 0 || years > 20))) return "experience";
  if (draft.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.contactEmail.trim())) return "email";
  if (draft.startMode === "date" && !draft.startDate) return "startDate";
  return null;
}

export function bodyOf(draft: Draft) {
  return {
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    description: draft.description,
    tasks: draft.tasks,
    requirements: draft.requirements,
    offer: draft.offer,
    location: draft.location.trim(),
    employmentType: draft.employmentType,
    category: draft.category.trim(),
    startNow: draft.startMode === "now",
    startDate: draft.startMode === "date" && draft.startDate ? draft.startDate : null,
    weeklyHours: draft.weeklyHours.trim(),
    workingTimes: draft.workingTimes.trim(),
    salaryMin: parseAmount(draft.salaryMin),
    salaryMax: parseAmount(draft.salaryMax),
    salaryUnit: draft.salaryUnit,
    contractKind: draft.contractKind === "none" ? null : draft.contractKind,
    contractMonths: draft.contractKind === "fixed_term" ? parseCount(draft.contractMonths) : null,
    openings: parseCount(draft.openings),
    experienceYears: parseCount(draft.experienceYears),
    licences: draft.licences,
    languages: draft.languages,
    benefits: draft.benefits,
    applyBy: draft.applyBy || null,
    cvRequired: draft.cvRequired,
    contactName: draft.contactName.trim(),
    contactPhone: draft.contactPhone.trim(),
    contactEmail: draft.contactEmail.trim(),
    isActive: draft.isActive,
  };
}

export const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

export const STATE_PILL: Record<JobState, string> = { online: "is-ok", paused: "is-grey", expired: "is-new" };

export const STATUS_PILL: Record<ApplicationStatus, string> = {
  received: "is-grey",
  reviewing: "is-info",
  interview: "is-purple",
  offer: "is-new",
  hired: "is-ok",
  rejected: "is-red",
};

export const jobsKey = ["admin", "jobs"] as const;
export const applicationsKey = ["admin", "jobs", "applications"] as const;

export const sizeText = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
