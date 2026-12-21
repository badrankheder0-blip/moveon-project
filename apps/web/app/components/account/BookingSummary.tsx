"use client";

import { DISPOSAL_KINDS, SERVICE_LABELS, WINDOW_TYPES } from "@mon/core";
import { useQuery } from "@tanstack/react-query";

import { BOOKING_TEXT, floorOpts, parseNotes } from "@/app/components/admin/orders/booking";
import { useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { allCommonQuestions, optionValue, serviceQuestions, textAny, type CatalogService, type CommonFlow } from "@/lib/booking/catalog";
import { useI18n } from "@/lib/i18n/provider";

import type { AccountOrder } from "./model";

type Booking = AccountOrder & {
  company?: string | null;
  customerType?: "private" | "business";
  quoteId?: string | null;
};

type Row = [label: string, value: string];
const count = (value: unknown) => Number.isInteger(Number(value)) && Number(value) > 0 ? String(Number(value)) : "";

/** Only customer-facing fields. Never print the handover, free-form staff notes or unknown answer keys. */
export function BookingSummary({ order }: { order: Booking }) {
  const { sdk } = useApi();
  const { locale, t } = useI18n();
  const bx = useText(BOOKING_TEXT);
  const answers = order.answers ?? {};
  const notes = parseNotes(order.notes);
  const answer = (key: string, fallback = "") => answers[key]?.value?.trim() ?? fallback;
  const comment = (key: string, original?: string | null) =>
    answers[key]?.byTeam ? "" : answer(key, notes.planner ? original ?? "" : "");
  const services = Array.from(new Set(answer("services", [order.serviceType, ...notes.requestedServices].join(",")).split(",").map((s) => s.trim()).filter(Boolean)));
  const { data } = useQuery({
    queryKey: ["booking", "services"],
    queryFn: () => sdk.http.get<{ services: CatalogService[]; common?: CommonFlow }>("/api/services"),
    enabled: services.some((s) => !(s in SERVICE_LABELS)) || Object.keys(answers).some((key) => key.startsWith("extra.")),
    staleTime: 60_000,
    retry: 1,
  });
  const selected = (data?.services ?? []).filter((service) => services.includes(service.key));
  const serviceNames = services.map((key) =>
    textAny(selected.find((service) => service.key === key)?.name, locale) || SERVICE_LABELS[key as keyof typeof SERVICE_LABELS]?.[locale],
  ).filter(Boolean);
  const rows: Row[] = [];
  const add = (label: string, value?: string | null) => {
    if (value?.trim()) rows.push([label, value]);
  };
  const join = (parts: string[]) => parts.filter(Boolean).join(" · ");
  if (answer("customerType", order.customerType) === "business") add(bx("f_company"), answer("company", order.company ?? ""));
  add(bx("s_services"), join(serviceNames));

  const access = (place: "from" | "to" | "service") => {
    const to = place === "to";
    const saved = notes.access[place];
    const stored = to ? order.destinationFloor : order.originFloor;
    const prefix = `prop.${place}.`;
    // Zero is also the database default for manual offers with no access data.
    const floor = answer(prefix + "floor", saved?.floor === "-1" || !stored ? saved?.floor ?? (order.quoteId && !saved && stored === 0 ? "0" : "") : String(stored));
    const lift = answer(prefix + "lift", (to ? order.destinationHasElevator : order.originHasElevator) ? "yes" : saved?.lift ?? (floor && floor !== "0" ? "no" : ""));
    const fit = answer(prefix + "fit", saved?.fit ?? "");
    const parking = answer(prefix + "parking", saved?.parking ?? "");
    const parts = [floorOpts(bx).find(([id]) => id === floor)?.[1] ?? ""];
    if (floor !== "0" && (lift === "yes" || lift === "no")) {
      parts.push(t(lift === "yes" ? "plan.overview.lift" : "plan.overview.noLift"));
      if (lift === "yes" && ["all", "small", "unsure"].includes(fit)) parts.push(bx(`o_fit_${fit}` as keyof typeof BOOKING_TEXT));
    }
    const parkKey = `o_park_${parking}` as keyof typeof BOOKING_TEXT;
    if (parkKey in BOOKING_TEXT) parts.push(bx(parkKey));
    parts.push(comment(prefix + "notes", saved?.notes));
    add(place === "from" ? bx("g_pickup") : to ? bx("g_delivery") : t("plan.overview.access"), join(parts));
  };
  if (order.destinationAddress) {
    access("from");
    access("to");
  } else access(order.serviceType === "moving" ? "from" : "service");

  if (services.includes("moving")) {
    const extras = order.extraServices ?? {};
    const lines = order.price?.lines ?? order.priceBreakdown?.lines ?? [];
    const crew = lines.find((line) => line.key === "line.crew")?.params?.movers;
    add(bx("f_helpers"), count(answer("workers.helpers", count(crew ?? (order.quoteId ? order.crewSize : null)))));
    const booked: string[] = [];
    for (const [key, prop, label] of [
      ["packing", "packingService", "f_packing"],
      ["insurance", "transportInsurance", "f_insurance"],
      ["parkingZone", "parkingZone", "f_parkingZone"],
      ["secondVan", "secondVan", "f_secondVan"],
    ] as const) {
      const enabled = extras[prop] ?? (key === "secondVan" && lines.some((line) => line.key === "line.second_van"));
      if (answer(`addons.${key}`, enabled === true ? "yes" : "") === "yes") booked.push(bx(label));
    }
    add(t("plan.overview.extras"), join(booked));
    for (const kind of ["dismantling", "reassembly", "assembly_both"] as const) {
      const qty = count(lines.find((line) => line.key === `line.${kind}`)?.params?.count);
      if (qty) add(t(`line.${kind}`), `× ${qty}`);
    }
    for (const special of notes.specials) {
      const key = `sp_${special.kind}` as keyof typeof BOOKING_TEXT;
      if (key in BOOKING_TEXT && count(special.count)) add(bx(key), `× ${special.count}`);
    }
    add(bx("f_teamNotes"), comment("workers.notes", notes.teamNotes));
  }

  if (services.includes("cleaning")) {
    const area = answer("cleaning.area", order.serviceType === "cleaning" && order.areaSqm ? String(order.areaSqm) : "");
    const kind = answer("cleaning.type", notes.moveClean || area ? "handover" : "");
    if (kind === "handover" && Number(area) > 0) add(bx("o_handover"), `${area} m²`);
    if (kind === "windows" || answer("cleaning.windowsEnabled") !== "no") {
      for (const key of WINDOW_TYPES) {
        const qty = count(answer(`cleaning.windowCounts.${key}`, count(notes.windows[key])));
        if (!qty) continue;
        const scope = notes.windowScope[key];
        add(bx(`w_${key}`), join([`× ${qty}`, scope ? bx(scope) : ""]));
      }
    }
  }
  if (services.includes("disposal")) {
    for (const key of DISPOSAL_KINDS) {
      const qty = count(answer(`disposal.counts.${key}`, count(notes.disposal[key])));
      if (qty) add(bx(`d_${key}`), `× ${qty}`);
    }
    add(bx("f_notes"), comment("disposal.notes", notes.disposalNotes));
  }

  // Only questions published to the booking site, never staff-only or retired fields.
  const shown = new Set<string>();
  for (const { key, question } of [...allCommonQuestions(data?.common), ...selected.flatMap(serviceQuestions)]) {
    let value = answer(key);
    if (!value || shown.has(key) || answers[key]?.byTeam || question.type === "photos") continue;
    const label = textAny(question.label, locale);
    if (!label) continue;
    if (question.type === "select") value = textAny(question.options?.find((option) => optionValue(option) === value), locale);
    if (question.type === "yesno") value = /^(yes|ja)$/i.test(value) ? t("plan.yes") : /^(no|nein)$/i.test(value) ? t("plan.no") : "";
    if (question.type === "area") value = `${value} m²`;
    if (question.type === "counter") value = count(value);
    add(label, value);
    shown.add(key);
  }

  if (!rows.length) return null;
  return (
    <section className="ac-card" style={{ gap: 8 }} aria-label={t("plan.summary.label")}>
      <b className="ac-label">{t("plan.summary.label")}</b>
      <dl style={{ margin: 0, fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}>
        {rows.map(([label, value], i) => (
          <div key={i} className="ac-line-item" style={{ gap: "2px 12px", flexWrap: "wrap" }}>
            <dt style={{ flex: "1 1 130px", color: "#5b625e" }}>{label}</dt>
            <dd style={{ flex: "1 1 160px", margin: 0, fontWeight: 600 }}><bdi>{value}</bdi></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
