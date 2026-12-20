"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { PlannerContext, type PlannerContextValue } from "@/app/components/booking/context";
import { AddressStep } from "@/app/components/booking/steps/Address";
import { ExtrasStep } from "@/app/components/booking/steps/Extras";
import { HomeStep } from "@/app/components/booking/steps/Home";
import { CleaningStep, DisposalStep, RenovationStep } from "@/app/components/booking/steps/Jobs";
import { PropertyStep } from "@/app/components/booking/steps/Property";
import { CustomServiceStep, StepQuestions } from "@/app/components/booking/steps/Questions";
import { ScheduleStep } from "@/app/components/booking/steps/Schedule";
import { ServicesStep } from "@/app/components/booking/steps/Start";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import {
  commonHidden,
  commonLabel,
  customStepInfo,
  fieldRequired,
  findService,
  textAny,
  textIn,
  type BookingCatalog,
  type CatalogService,
  type CommonFlow,
} from "@/lib/booking/catalog";
import {
  INITIAL_PLAN,
  SERVICE_KEYS,
  customPosition,
  flow,
  isCustomStep,
  planReducer,
  restorePlan,
  type Plan,
  type RoomType,
  type ServiceKey,
  type StepId,
} from "@/lib/booking/plan";
import { useI18n } from "@/lib/i18n/provider";

import css from "./page.module.css";

const TEXT = defineText({
  title: { de: "Buchungsdetails", en: "Booking details", ar: "تفاصيل الحجز", tr: "Rezervasyon detayları" },
  hint: {
    de: "Dieselben Fragen wie bei der Buchung auf der Website. Jede Änderung wird sofort gespeichert.",
    en: "The same questions as the booking on the website. Every change is saved at once.",
    ar: "نفس أسئلة الحجز في الموقع. كل تعديل يُحفظ مباشرة.",
    tr: "Web sitesindeki rezervasyonla aynı sorular. Her değişiklik hemen kaydedilir.",
  },
  services: { de: "Leistungen", en: "Services", ar: "الخدمات", tr: "Hizmetler" },
  none: { de: "Noch keine Leistung gewählt.", en: "No service chosen yet.", ar: "لم تُختر أي خدمة بعد.", tr: "Henüz hizmet seçilmedi." },
  edit: { de: "Leistungen und Details ausfüllen", en: "Fill in services and details", ar: "تعبئة الخدمات وتفاصيل الحجز", tr: "Hizmetleri ve detayları doldur" },
  view: { de: "Details ansehen", en: "View details", ar: "عرض التفاصيل", tr: "Detayları gör" },
  close: { de: "Schließen", en: "Close", ar: "إغلاق", tr: "Kapat" },
  saving: { de: "Wird gespeichert …", en: "Saving…", ar: "جارٍ الحفظ…", tr: "Kaydediliyor…" },
  saved: { de: "Gespeichert", en: "Saved", ar: "تم الحفظ", tr: "Kaydedildi" },
  previous: { de: "Zurück", en: "Back", ar: "السابق", tr: "Geri" },
  next: { de: "Weiter", en: "Next", ar: "التالي", tr: "İleri" },
  steps: { de: "Schritte", en: "Steps", ar: "الخطوات", tr: "Adımlar" },
});

const EDITED_STEPS: ReadonlySet<StepId> = new Set<StepId>(["services", "address", "property", "home", "extras", "renovation", "cleaning", "disposal", "schedule"]);

const NO_COMMON: CommonFlow = [];
const NO_IMAGES: Record<string, string> = {};

interface BookingConfig {
  services: CatalogService[];
  common?: CommonFlow;
}

export interface BookingSetup {
  catalog: BookingCatalog;
  common: CommonFlow;
  images: Record<string, string>;
}

export function useBookingSetup(): BookingSetup {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const config = useQuery({
    queryKey: ["admin", "booking", "services"],
    queryFn: () => sdk.http.get<BookingConfig>("/api/services"),
    staleTime: 60_000,
  });
  const copy = useQuery({
    queryKey: ["admin", "booking", "planner-copy", locale],
    queryFn: () => sdk.http.get<{ sections: Record<string, Record<string, string>> }>("/api/site/content", { locale, section: "planner" }),
    staleTime: 300_000,
  });
  return {
    catalog: config.data?.services ?? null,
    common: config.data?.common ?? NO_COMMON,
    images: copy.data?.sections.planner ?? NO_IMAGES,
  };
}

export function bookingPlan(saved: Record<string, unknown> | null, service: string | null): Plan {
  if (saved) return { ...restorePlan(saved), customerType: "private" };
  const plan: Plan = { ...INITIAL_PLAN, customerType: "private" };
  if (!service) return plan;
  if ((SERVICE_KEYS as readonly string[]).includes(service)) return { ...plan, services: { ...plan.services, [service]: true } };
  return { ...plan, customServices: [service] };
}

export const chosenServices = (plan: Plan): string[] => [...SERVICE_KEYS.filter((key) => plan.services[key]), ...plan.customServices];

export const mainService = (plan: Plan): string | null => SERVICE_KEYS.find((key) => plan.services[key]) ?? plan.customServices[0] ?? null;

const button: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 8, minHeight: 38, padding: "0 14px", whiteSpace: "nowrap", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12.5, fontWeight: 600 };

export function BookingServices({
  plan,
  serviceName,
  canEdit,
  onOpen,
}: {
  plan: Plan;
  serviceName: (key: string) => string;
  canEdit: boolean;
  onOpen: () => void;
}) {
  const tx = useText(TEXT);
  const keys = chosenServices(plan);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <b style={{ fontSize: 13, fontWeight: 650 }}>{tx("services")}</b>
      {keys.length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {keys.map((key) => (
            <span key={key} style={{ padding: "5px 10px", borderRadius: 999, background: "#f5f5f0", fontSize: 12, fontWeight: 600 }}>
              {serviceName(key)}
            </span>
          ))}
        </div>
      ) : (
        <p style={{ padding: 12, border: "1px dashed #cfd3cb", borderRadius: 8, textAlign: "center", color: "#92958e", fontSize: 12 }}>{tx("none")}</p>
      )}
      <button type="button" className={css.line} onClick={onOpen} style={{ ...button, alignSelf: "flex-start" }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
        {canEdit ? tx("edit") : tx("view")}
      </button>
    </div>
  );
}

export function BookingEditor({
  initial,
  setup,
  number,
  canEdit,
  onSave,
  onClose,
}: {
  initial: Plan;
  setup: BookingSetup;
  number: string;
  canEdit: boolean;
  onSave: (plan: Plan) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const tx = useText(TEXT);
  const { catalog, common, images } = setup;
  const [plan, dispatch] = useReducer(planReducer, initial);
  const [requested, setRequested] = useState<StepId>("services");
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const photoFiles = useRef(new Map<string, File>());
  const savedJson = useRef(JSON.stringify(initial));
  const latest = useRef(plan);
  const main = useRef<HTMLDivElement>(null);

  const steps = flow(plan, { catalog, common }).filter((step) => EDITED_STEPS.has(step) || isCustomStep(step));
  const step = steps.includes(requested) ? requested : steps[0]!;
  const index = steps.indexOf(step);

  const persist = (next: Plan) => {
    if (!canEdit) return;
    const json = JSON.stringify(next);
    if (json === savedJson.current) return;
    savedJson.current = json;
    setSaving("saving");
    void onSave(next).finally(() => setSaving("saved"));
  };

  // The newest persist/close, so the timers and the Escape key never use an old one.
  const persistRef = useRef(persist);
  persistRef.current = persist;
  useEffect(() => {
    latest.current = plan;
    const timer = setTimeout(() => persistRef.current(plan), 700);
    return () => clearTimeout(timer);
  }, [plan]);

  const close = () => {
    persist(latest.current);
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", escape);
    };
  }, []);

  const goTo = (target: StepId) => {
    setRequested(target);
    main.current?.scrollTo({ top: 0 });
  };

  const customName = (key: string) => textAny(findService(catalog, key)?.name, locale) || key;

  const stepLabel = (id: StepId) => {
    const custom = customStepInfo(catalog, id);
    if (custom) {
      const own = textIn(custom.entry.title, locale);
      if (own) return own;
      const { index: position, count } = customPosition(plan, { catalog, common }, id);
      return count > 1 ? `${customName(custom.key)} (${position + 1}/${count})` : customName(custom.key);
    }
    return t(`plan.step.${id}`);
  };

  const value: PlannerContextValue = {
    plan,
    dispatch,
    errors: {},
    go: goTo,
    images,
    catalog,
    photoFiles,
    serviceName: (service: ServiceKey | "visit") =>
      service === "visit" ? t("plan.overview.businessVisit") : textIn(findService(catalog, service)?.name, locale) || t(`plan.service.${service}`),
    customName,
    customService: (key: string) => findService(catalog, key),
    common,
    fieldRequired: (fieldId: string) => fieldRequired(plan, catalog, fieldId, common),
    fieldShown: (fieldId: string) => !commonHidden(common, fieldId) || fieldRequired(plan, catalog, fieldId, common),
    fieldLabel: (fieldId: string, fallback: string) => commonLabel(common, fieldId, locale) || fallback,
    roomTypeName: (type: RoomType) => t(`plan.room.${type}`),
    addressLabel: (key: string) => (key === "to" ? "B" : key === "from" || key === "service" ? "A" : "•"),
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={tx("title")} className={css.editorBackdrop}>
      <div className={css.editor}>
        <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 20px", borderBottom: "1px solid #e3e5de" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            <b style={{ fontSize: 16, fontWeight: 650 }}>
              {tx("title")} · <bdi>{number}</bdi>
            </b>
            <small style={{ fontSize: 11.5, color: "#737870" }}>{tx("hint")}</small>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flex: "none" }}>
            {saving !== "idle" ? (
              <small role="status" style={{ fontSize: 11.5, color: saving === "saved" ? "#3f705a" : "#737870", fontWeight: 600 }}>
                {saving === "saved" ? tx("saved") : tx("saving")}
              </small>
            ) : null}
            <button type="button" className={css.line} onClick={close} style={button}>
              {tx("close")}
            </button>
          </div>
        </header>

        <PlannerContext.Provider value={value}>
          <div className={css.editorBody}>
            <nav aria-label={tx("steps")} className={css.editorNav}>
              {steps.map((id, i) => {
                const on = id === step;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={on ? "step" : undefined}
                    onClick={() => goTo(id)}
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", border: 0, borderRadius: 8, background: on ? "#fff6f6" : "transparent", color: on ? "#b7122b" : "#4a514d", fontSize: 12.5, fontWeight: on ? 650 : 550, textAlign: "start", whiteSpace: "nowrap" }}
                  >
                    <span style={{ width: 22, height: 22, borderRadius: "50%", display: "grid", placeItems: "center", flex: "none", fontSize: 11, fontWeight: 700, background: on ? "#d71635" : "#f1f3f5", color: on ? "#ffffff" : "#4a514d" }}>{i + 1}</span>
                    {stepLabel(id)}
                  </button>
                );
              })}
            </nav>

            <div ref={main} style={{ overflow: "auto", minHeight: 0, padding: "22px 24px 28px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 860 }}>
                <h2 className="font-display text-h4 font-bold text-text-heading">{stepLabel(step)}</h2>
                <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                  <div className="flex flex-col gap-6">
                    {isCustomStep(step) ? (
                      <CustomServiceStep step={step} />
                    ) : (
                      <>
                        <BuiltinStep step={step} />
                        <StepQuestions step={step} />
                      </>
                    )}
                  </div>
                </fieldset>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, paddingTop: 16, borderTop: "1px solid #eceee9" }}>
                  {index > 0 ? (
                    <button type="button" className={css.line} onClick={() => goTo(steps[index - 1]!)} style={button}>
                      {tx("previous")}
                    </button>
                  ) : (
                    <span />
                  )}
                  {index < steps.length - 1 ? (
                    <button type="button" className={css.red} onClick={() => goTo(steps[index + 1]!)} style={{ ...button, border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
                      {tx("next")} · {stepLabel(steps[index + 1]!)}
                    </button>
                  ) : (
                    <button type="button" className={css.red} onClick={close} style={{ ...button, border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
                      {tx("close")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </PlannerContext.Provider>
      </div>
    </div>,
    document.body,
  );
}

function BuiltinStep({ step }: { step: StepId }) {
  switch (step) {
    case "services":
      return <ServicesStep />;
    case "address":
      return <AddressStep />;
    case "property":
      return <PropertyStep />;
    case "home":
      return <HomeStep />;
    case "extras":
      return <ExtrasStep />;
    case "renovation":
      return <RenovationStep />;
    case "cleaning":
      return <CleaningStep />;
    case "disposal":
      return <DisposalStep />;
    case "schedule":
      return <ScheduleStep />;
    default:
      return null;
  }
}
