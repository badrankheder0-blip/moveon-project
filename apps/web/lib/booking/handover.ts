import {
  allCommonQuestions,
  answerText,
  customBlockStep,
  findService,
  selectedCatalogServices,
  serviceQuestions,
  textAny,
  type BookingCatalog,
  type CatalogService,
  type CommonFlow,
} from "./catalog";
import {
  CLEAN_WINDOWS,
  PRICED_WINDOWS,
  QUOTED_WINDOWS,
  DISPOSAL_TYPES,
  customLocationKeys,
  customTaskId,
  cleaningPriceable,
  disposalPriceable,
  isBusiness,
  pendingScope,
  jobsFor,
  scheduleTasks,
  selectedServices,
  windowLabel,
  type Access,
  type CleanWindow,
  type Plan,
  type PlanAddress,
} from "./plan";
import { joinName } from "@/lib/name";

/**
 * What the planner hands to the office, as text.
 *
 * Orders have a `notes` column and requests are emails, and both are read by
 * the office in German whatever language the customer booked in — the same
 * reason the request mail's team copy is German. So these sentences are
 * deliberately not translated: they are the plan's answers that no column
 * holds (rooms, parking, access notes, special items), written once for the
 * people who plan the crew.
 */

const FLOOR = (floor: number | null) =>
  floor === null ? "Etage offen" : floor < 0 ? "Keller" : floor === 0 ? "Erdgeschoss" : floor >= 10 ? "10. OG oder höher" : `${floor}. OG`;

const PARKING: Record<string, string> = {
  driveway: "Einfahrt",
  streetClose: "Straße, kurzer Weg",
  streetMedium: "Straße, mittlerer Weg",
  lotClose: "Parkplatz/Laderampe, kurzer Weg",
  lotMedium: "Parkplatz/Laderampe, mittlerer Weg",
  lotFar: "Parkplatz/Laderampe, weiter Weg",
};

const FIT: Record<string, string> = {
  all: "alle Möbel passen in den Aufzug",
  small: "nur kleine Teile passen in den Aufzug",
  unsure: "Aufzuggröße unklar",
};

const PREP: Record<string, string> = {
  ready: "transportbereit",
  dis: "Abbau durch Team",
  re: "Aufbau durch Team",
  both: "Ab- und Aufbau durch Team",
  unanswered: "Vorbereitung offen",
};

const SPECIAL: Record<string, string> = {
  piano: "Klavier/Flügel",
  safe: "Tresor",
  aquarium: "Aquarium/Terrarium",
  gym: "Fitnessgerät",
  heavy: "sehr schwerer Gegenstand (>100 kg)",
  artwork: "Kunstwerk/Spiegel",
};

const DISPOSAL: Record<string, string> = {
  largeFurniture: "große Möbel",
  smallFurniture: "kleine Möbel",
  largeElectronics: "Großgeräte/Elektronik",
  smallElectronics: "Kleinelektronik",
};

/** The planner's words for each kind of window; the dashboard reads them back (admin/orders/booking.ts). */
const WINDOWS: Record<CleanWindow, string> = {
  small: "kleines Fenster",
  single: "Fenster einflügelig",
  standard: "Fenster zweiflügelig",
  triple: "Fenster dreiflügelig",
  muntin: "Sprossenfenster",
  floor: "bodentiefes Fenster",
  patio: "Balkon-/Terrassentür",
  glassDoor: "Tür mit Glas",
  large: "große Glasfläche",
  roof: "Dachfenster",
  special: "Sonderform-Fenster",
  shop: "Schaufenster",
  conservatory: "Wintergarten/Glasdach",
};

const WORK: Record<string, string> = {
  painting: "Malerarbeiten",
  flooring: "Parkett & Boden",
  repairs: "Löcher & Wandreparaturen",
};

/** "Zahlungswunsch" in the notes: the server reads it back (payment-details.ts, payments/online.ts). */
const PAY: Record<string, string> = {
  card: "Online-Zahlung (Karte)",
  paypal: "Online-Zahlung (PayPal)",
  apple_pay: "Online-Zahlung (Apple Pay)",
  google_pay: "Online-Zahlung (Google Pay)",
  sepa: "Online-Zahlung (SEPA-Lastschrift)",
  klarna: "Online-Zahlung (Klarna)",
};

function accessLine(label: string, address: string | undefined, access: Access | undefined): string {
  if (!access) return `${label}: ${address ?? "—"}`;

  const parts = [
    FLOOR(access.floor),
    access.floor !== null && access.floor !== 0 ? (access.lift ? `Aufzug${access.fit ? `, ${FIT[access.fit]}` : ""}` : "kein Aufzug") : "",
    access.parking ? `Parken: ${PARKING[access.parking]}` : "",
    access.notes.trim() ? `Hinweis: ${access.notes.trim()}` : "",
  ].filter(Boolean);

  return `${label}: ${address ?? "—"} (${parts.join(", ")})`;
}

/** Bounded to what the orders schema accepts, cutting the least important end. */
function clip(lines: string[], max = 1990): string {
  const text = lines.filter(Boolean).join("\n");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The notes on the moving order: inventory, access, specials, preferences. */
/** Which home an address is, for a service wanted at more than one. */
function homeRole(place: string): string {
  return place === "from" ? "Alte Wohnung" : place === "to" ? "Neue Wohnung" : "";
}

export function movingNotes(plan: Plan, customName: (room: Plan["moving"]["rooms"][number]) => string): string {
  const m = plan.moving;
  const lines = ["Buchungsplaner — Umzug"];

  lines.push(accessLine("Auszug", plan.addresses.from?.text, plan.access.from));
  lines.push(accessLine("Einzug", plan.addresses.to?.text, plan.access.to));

  if (m.method === "area") {
    lines.push(`Berechnet nach Wohnfläche: ${m.areaSqm} m²`);
    if (m.areaAssembly === "yes") {
      for (const item of m.areaAssemblyItems) lines.push(`- ${item.name} × ${item.count}: ${PREP[item.prep]}`);
    }
  } else {
    for (const room of m.rooms) {
      if (room.items.length === 0) continue;
      lines.push(`${customName(room)}:`);
      for (const item of room.items) {
        const custom = item.catalogId ? "" : " [eigener Eintrag, nicht im Preis]";
        const notes = item.notes.trim() ? ` — ${item.notes.trim()}` : "";
        lines.push(`- ${item.name} × ${item.count} (${PREP[item.prep]})${custom}${notes}`);
      }
    }
  }

  if (m.specials.length > 0) {
    lines.push("Sondergegenstände (im Preis, Aufwand bitte prüfen):");
    for (const special of m.specials) {
      // Each figure under its own name, so "5-3-7" never has to be guessed at.
      const weight = special.weightKg?.trim() ? `Gewicht ca. ${special.weightKg.trim()} kg` : "";
      const size = [special.lengthCm, special.widthCm, special.heightCm].map((value) => value?.trim() || "?");
      const sized = size.some((value) => value !== "?") ? `Maße (L × B × H) ${size.join(" × ")} cm` : "";
      const details = [weight, sized, special.notes.trim()].filter(Boolean).join(" · ");
      lines.push(`- ${SPECIAL[special.kind] ?? special.kind} × ${special.count}${details ? ` — ${details}` : ""}`);
    }
  }

  if (m.notes.trim()) lines.push(`Hinweise an das Team: ${m.notes.trim()}`);

  return clip([...lines, ...commonLines(plan)]);
}

/** The notes on a cleaning order. */
export function cleaningNotes(plan: Plan, jobId: string): string {
  const job = jobsFor(plan, "cleaning").find((entry) => entry.id === jobId);
  if (!job) return clip(commonLines(plan));

  const role =
    job.addressKey === "from" ? "Alte Wohnung — Reinigung nach dem Auszug (Übergabe an den Vermieter)" : job.addressKey === "to" ? "Neue Wohnung — Reinigung vor dem Einzug" : "";
  const lines = ["Buchungsplaner — Reinigung", ...(role ? [role] : []), accessLine("Adresse", job.address?.text, plan.access[job.addressKey])];
  const included = job.details.moveClean && Number(job.details.areaSqm) > 0;
  if (job.details.moveClean) lines.push(`Umzugsreinigung: ${job.details.areaSqm} m² (inkl. Fenster)`);
  if (job.details.windows) {
    const list = (keys: readonly CleanWindow[]) =>
      keys.filter((key) => job.details.windowCounts[key]).map((key) => `${job.details.windowCounts[key]} × ${WINDOWS[key]}`).join(", ");
    if (included) {
      lines.push(`Fenster (in der Umzugsreinigung enthalten): ${list(CLEAN_WINDOWS)}`);
    } else {
      // Windows with a price per piece are in this price; the others are quoted apart.
      const priced = list(PRICED_WINDOWS);
      const special = list(QUOTED_WINDOWS);
      if (priced) lines.push(`Fenster (im Preis enthalten): ${priced}`);
      if (special) lines.push(`Fenster auf Anfrage (separat bepreist): ${special}`);
    }
  }

  return clip([...lines, ...commonLines(plan)]);
}

/**
 * The notes on a clearance booked at its price: what to take away, written
 * as the dashboard reads it into the order's fields ("  – große Möbel × 2").
 */
export function disposalNotes(plan: Plan, jobId: string): string {
  const job = jobsFor(plan, "disposal").find((entry) => entry.id === jobId);
  if (!job) return clip(commonLines(plan));

  const counted = DISPOSAL_TYPES.filter((key) => job.details.counts[key])
    .map((key) => `${DISPOSAL[key]} × ${job.details.counts[key]}`)
    .join(", ");
  const role = job.addressKey === "from" ? "Alte Wohnung" : job.addressKey === "to" ? "Neue Wohnung" : "";
  const lines = ["Buchungsplaner — Entrümpelung (Pauschalpreis je Stück)", ...(role ? [role] : []), accessLine("Adresse", job.address?.text, plan.access[job.addressKey])];
  if (counted) lines.push(`  – ${counted}`);
  if (job.details.notes.trim()) lines.push(`Außerdem: ${job.details.notes.trim()}`);

  return clip([...lines, ...commonLines(plan)]);
}

function commonLines(plan: Plan): string[] {
  const lines: string[] = [];

  if (plan.photoNames.length > 0) {
    lines.push(`Fotos vom Kunden: ${plan.photoNames.length} — unter „Dateien“`);
  }
  if (plan.scheduleNotes.trim()) lines.push(`Terminwunsch: ${plan.scheduleNotes.trim()}`);
  lines.push(`Zahlungswunsch: ${PAY[plan.payMethod]}`);

  if (plan.billTo === "other") {
    lines.push(
      `Rechnung an: ${joinName(plan.other.firstName, plan.other.lastName)}, ${plan.other.email.trim()}${plan.other.phone.trim() ? `, ${plan.other.phone.trim()}` : ""}, ${plan.other.address.trim()}`,
    );
  }

  return lines;
}

// ── The office's own questions ──────────────────────────────────────────

/**
 * "Label: answer" for every question of a service the customer answered,
 * labelled in German from the published flow, as the rest of the handover.
 */
export function answerLines(plan: Plan, service: CatalogService | undefined): string[] {
  if (!service) return [];
  return serviceQuestions(service)
    .map(({ key, question }) => {
      const text = answerText(question, plan.answers[key]);
      return text ? `${textAny(question.label, "de") || question.id}: ${text}` : "";
    })
    .filter(Boolean);
}

/** "Label: answer" for the questions every customer is asked (Booking site → Common steps). */
export function commonAnswerLines(plan: Plan, common: CommonFlow | null | undefined): string[] {
  return allCommonQuestions(common)
    .map(({ key, question }) => {
      const text = answerText(question, plan.answers[key]);
      return text ? `${textAny(question.label, "de") || question.id}: ${text}` : "";
    })
    .filter(Boolean);
}

/**
 * The answers an order carries in `orders.answers`: the questions of the
 * booked service and those every customer is asked, stored as the order
 * page's controls read them ("yes"/"no", a number, the option's German
 * wording).
 */
export function orderAnswers(plan: Plan, catalog: BookingCatalog, serviceKey: string, common?: CommonFlow | null): Record<string, string> {
  const service = findService(catalog, serviceKey);
  const out: Record<string, string> = {};
  const asked = [...allCommonQuestions(common), ...(service ? serviceQuestions(service) : [])];
  for (const { key, question } of asked) {
    const raw = plan.answers[key];
    const value = question.type === "photos" ? answerText(question, raw) : (raw ?? "").trim();
    if (value && !(question.type === "counter" && value === "0")) out[key] = value.slice(0, 2000);
  }
  return out;
}

/** One request line per job the team prices by hand. */
export interface RequestJob {
  /** A built-in job, or a custom service's key. */
  service: string;
  address: string;
  date?: string;
  window?: string;
  summary: string;
  /** A business visit: every service it covers (built-in keys and custom service keys). */
  services?: string[];
  /** The address in its parts, for the office's quote page. */
  place?: { streetName?: string; houseNumber?: string; postcode?: string; city?: string; lat?: number; lng?: number };
  /** Floor, lift, parking and notes there, as the customer answered them. */
  access?: Access;
}

/** The parts of an address the lookup found, without empty ones. */
function placeOf(address: PlanAddress | undefined): RequestJob["place"] | undefined {
  if (!address) return undefined;
  const place: NonNullable<RequestJob["place"]> = {};
  if (address.streetName?.trim()) place.streetName = address.streetName.trim();
  if (address.houseNumber?.trim()) place.houseNumber = address.houseNumber.trim();
  if (address.postcode?.trim()) place.postcode = address.postcode.trim();
  if (address.city?.trim()) place.city = address.city.trim();
  if (typeof address.lat === "number" && typeof address.lng === "number") {
    place.lat = address.lat;
    place.lng = address.lng;
  }
  return Object.keys(place).length ? place : undefined;
}

/** The place and its access answers, for one request line. */
function whereOf(plan: Plan, key: string): Pick<RequestJob, "place" | "access"> {
  const place = placeOf(plan.addresses[key]);
  const access = plan.access[key];
  const answered = access && (access.floor !== null || access.parking || access.notes.trim());
  return {
    ...(place ? { place } : {}),
    ...(answered ? { access: { ...access, notes: access.notes.trim().slice(0, 600) } } : {}),
  };
}

/** A job line and its answers, bounded to what the requests endpoint accepts. */
const withAnswers = (summary: string, lines: string[]) => clip([[summary, ...lines].filter(Boolean).join(" · ")], 2990);

export function requestJobs(plan: Plan, catalog: BookingCatalog = null): RequestJob[] {
  const tasks = scheduleTasks(plan);
  const taskFor = (id: string) => tasks.find((task) => task.id === id);
  const jobs: RequestJob[] = [];

  const when = (id: string) => {
    const task = taskFor(id);
    return {
      ...(task?.slot.date ? { date: task.slot.date } : {}),
      ...(task && task.slot.window !== null ? { window: windowLabel(task.slot.window) } : {}),
    };
  };

  if (isBusiness(plan)) {
    const names: Record<string, string> = {
      moving: "Umzug",
      renovation: "Renovierung",
      cleaning: "Reinigung",
      disposal: "Entrümpelung",
    };

    const customNames = plan.customServices.map((key) => textAny(findService(catalog, key)?.name, "de") || key);

    jobs.push({
      service: "visit",
      address: plan.addresses.service?.text ?? "",
      ...whereOf(plan, "service"),
      ...when("visit"),
      services: [...selectedServices(plan), ...plan.customServices],
      summary: withAnswers(
        [
          `Leistungen: ${[...selectedServices(plan).map((key) => names[key]), ...customNames].join(", ")}`,
          plan.access.service ? accessLine("Zugang", undefined, plan.access.service).replace(/^Zugang: — /, "Zugang ") : "",
          plan.scheduleNotes.trim() ? `Terminwunsch: ${plan.scheduleNotes.trim()}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        // A visit covers every service chosen, so it carries all their answers.
        selectedCatalogServices(plan, catalog).flatMap((service) => answerLines(plan, service)),
      ),
    });

    return jobs;
  }

  // The office's questions ride on a service's first request line.
  const answersOnce = (() => {
    const done = new Set<string>();
    return (key: string) => {
      if (done.has(key)) return [];
      done.add(key);
      return answerLines(plan, findService(catalog, key));
    };
  })();

  for (const job of jobsFor(plan, "renovation")) {
    jobs.push({
      service: "renovation",
      address: job.address?.text ?? "",
      ...whereOf(plan, job.addressKey),
      ...when(job.id),
      // Old home: before it goes back to the landlord; new home: before moving in.
      summary: withAnswers(
        [
          job.addressKey === "from" ? "Alte Wohnung — Renovierung vor der Übergabe an den Vermieter" : job.addressKey === "to" ? "Neue Wohnung — Renovierung vor dem Einzug" : "",
          job.details.work.map((work) => `${WORK[work]} ca. ${job.details.areas[work] ?? "?"} m²`).join("; "),
        ]
          .filter(Boolean)
          .join(" · "),
        // Each address is its own quote, so each carries the answers.
        answerLines(plan, findService(catalog, "renovation")),
      ),
    });
  }

  // Only what the team still prices: a booked cleaning or clearance is an order.
  const pendingIds = new Set(pendingScope(plan).map((scope) => scope.id));

  for (const job of jobsFor(plan, "cleaning")) {
    // Area cleaning and ordinary windows are booked as an order; special glass comes here.
    if (!job.details.windows || !pendingIds.has(job.id)) continue;
    jobs.push({
      service: "cleaning",
      address: job.address?.text ?? "",
      ...whereOf(plan, job.addressKey),
      ...when(job.id),
      // When the ordinary windows are booked as an order, only the special glass is left to quote.
      summary: withAnswers(
        cleaningPriceable(job.details)
          ? `Fensterreinigung (nur Fenster auf Anfrage; die übrigen Fenster sind bereits als Auftrag gebucht): ${QUOTED_WINDOWS
              .filter((key) => job.details.windowCounts[key])
              .map((key) => `${job.details.windowCounts[key]} × ${WINDOWS[key]}`)
              .join(", ")}`
          : `Fensterreinigung: ${CLEAN_WINDOWS.filter((key) => job.details.windowCounts[key])
              .map((key) => `${job.details.windowCounts[key]} × ${WINDOWS[key]}`)
              .join(", ")}`,
        answersOnce("cleaning"),
      ),
    });
  }

  for (const job of jobsFor(plan, "disposal")) {
    if (disposalPriceable(job.details)) continue;
    jobs.push({
      service: "disposal",
      address: job.address?.text ?? "",
      ...whereOf(plan, job.addressKey),
      ...when(job.id),
      summary: withAnswers(
        [
          DISPOSAL_TYPES.filter((key) => job.details.counts[key])
            .map((key) => `${DISPOSAL[key]} × ${job.details.counts[key]}`)
            .join(", "),
          accessLine("Zugang", undefined, plan.access[job.addressKey]).replace(/^Zugang: — /, ""),
          job.details.notes.trim(),
        ]
          .filter(Boolean)
          .join(" · "),
        answersOnce("disposal"),
      ),
    });
  }

  // Services the office added: always a request, answered with its own
  // questions, and with the access at its place when it asks for that. The
  // place stays the job's address, which the server checks against the zones.
  // Several places are several requests, each saying which home it is.
  for (const key of plan.customServices) {
    const places = customLocationKeys(plan, key);
    for (const place of places) {
      const access = customBlockStep(catalog, key, "access") ? plan.access[place] : undefined;
      const role = places.length > 1 ? homeRole(place) : "";
      jobs.push({
        service: key,
        address: plan.addresses[place]?.text ?? "",
        ...whereOf(plan, place),
        ...when(customTaskId(key, place)),
        summary: withAnswers(
          [role, access ? accessLine("Zugang", undefined, access).replace(/^Zugang: — /, "Zugang ") : ""].filter(Boolean).join(" · "),
          answerLines(plan, findService(catalog, key)),
        ),
      });
    }
  }

  return jobs;
}
