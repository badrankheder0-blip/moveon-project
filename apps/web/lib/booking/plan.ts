import { movingCrewSize, PRICED_WINDOW_TYPES, QUOTED_WINDOW_TYPES, WINDOW_TYPES, publicHolidayOn, type QuoteInput } from "@mon/core";

import {
  answerProblem,
  commonHidden,
  commonQuestions,
  customBlockStep,
  customEntries,
  customKeyOf,
  customStepId,
  customStepInfo,
  fieldRequired,
  findService,
  hasBlock,
  stepQuestions,
  type BookingCatalog,
  type CommonFlow,
} from "./catalog";
import { splitName } from "@/lib/name";

/**
 * The booking planner's state.
 *
 * The planner replaces the ten-step calculator with the flow the designer
 * built as a prototype: one plan that can hold a move, a renovation, a
 * cleaning and a junk removal at once, each at its own address and on its own
 * day, with the home listed room by room.
 *
 * The prototype priced everything in the browser from demo rates. That is the
 * one part not carried over. Here the plan is only answers; every price comes
 * from `POST /api/quotes`, one quote per job the pricing engine can price (a
 * move, a cleaning by floor area). What the engine cannot price — a renovation,
 * counted junk removal, special glass, a business visit — goes to the team as a
 * request, exactly as the prototype's own copy promises ("Price after the site
 * visit", "Collection quote confirmed by the team").
 *
 * As in the calculator, the answers live in one object, every change goes
 * through one reducer, and each step declares when it applies and what it
 * still needs. Validation returns translation keys, never sentences.
 */

// ── Vocabulary ──────────────────────────────────────────────────────────

export const SERVICE_KEYS = ["moving", "renovation", "cleaning", "disposal"] as const;
export type ServiceKey = (typeof SERVICE_KEYS)[number];

/** The services that are configured per location. Moving is always A → B. */
export const LOCATED_SERVICES = ["renovation", "cleaning", "disposal"] as const;
export type LocatedService = (typeof LOCATED_SERVICES)[number];

export type CustomerType = "private" | "business";

/** Basement is −1; 10 means "10th floor or higher", as the prototype lists it. */
export const FLOORS = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const PARKING = [
  "driveway",
  "streetClose",
  "streetMedium",
  "lotClose",
  "lotMedium",
  "lotFar",
] as const;
export type Parking = (typeof PARKING)[number];

export const LIFT_FIT = ["all", "small", "unsure"] as const;
export type LiftFit = (typeof LIFT_FIT)[number];

/** Two-hour arrival windows, by start time. The order uses the start. */
export const WINDOWS = ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00"] as const;

export const windowLabel = (index: number): string => {
  const start = WINDOWS[index] ?? WINDOWS[0];
  const hour = Number.parseInt(start, 10) + 2;
  return `${start}–${String(hour).padStart(2, "0")}:00`;
};

export const RENOVATION_WORK = ["painting", "flooring", "repairs"] as const;
export type RenovationWork = (typeof RENOVATION_WORK)[number];

/** Every kind of window the cleaning counts (packages/core), in the order the planner shows them. */
export const CLEAN_WINDOWS = WINDOW_TYPES;
export type CleanWindow = (typeof CLEAN_WINDOWS)[number];
/** Priced per piece in the calculator. */
export const PRICED_WINDOWS: readonly CleanWindow[] = PRICED_WINDOW_TYPES;
/** Priced by the team after a look. */
export const QUOTED_WINDOWS: readonly CleanWindow[] = QUOTED_WINDOW_TYPES;
const noWindows = (): Record<CleanWindow, number> => Object.fromEntries(CLEAN_WINDOWS.map((key) => [key, 0])) as Record<CleanWindow, number>;

export const DISPOSAL_TYPES = [
  "largeFurniture",
  "smallFurniture",
  "largeElectronics",
  "smallElectronics",
] as const;
export type DisposalType = (typeof DISPOSAL_TYPES)[number];

/**
 * A special item's code, as the catalogue spells it.
 *
 * Was a fixed six; they are catalogue rows now (kind "special"), so the set is
 * whatever the office has added and this is just the code string.
 */
export type SpecialKind = string;

/**
 * Rooms, and the catalog category whose items each one suggests first.
 *
 * The categories are the catalog's own (`catalog_items.category`), which the
 * dashboard edits. A room with no matching category still shows every item;
 * it only loses the head start.
 */
export const ROOM_TYPES = [
  // The rooms of a German home, in the order one walks through them.
  { type: "living", category: "Wohnzimmer", icon: "sofa" },
  { type: "bedroom", category: "Schlafzimmer", icon: "bed" },
  { type: "kids", category: "Kinderzimmer", icon: "child" },
  { type: "guest", category: "Schlafzimmer", icon: "bed" },
  { type: "office", category: "Büro", icon: "desk" },
  { type: "kitchen", category: "Küche", icon: "kitchen" },
  { type: "dining", category: "Küche", icon: "table" },
  { type: "bathroom", category: "Bad", icon: "bath" },
  { type: "wc", category: "Bad", icon: "bath" },
  { type: "hallway", category: "Flur", icon: "stairs" },
  { type: "dressing", category: "Schlafzimmer", icon: "layers" },
  { type: "storage", category: "Hauswirtschaft", icon: "box" },
  { type: "utility", category: "Hauswirtschaft", icon: "washer" },
  { type: "cellar", category: "Keller & Garage", icon: "box" },
  { type: "attic", category: "Keller & Garage", icon: "home" },
  { type: "hobby", category: "Hobby & Sport", icon: "dumbbell" },
  { type: "balcony", category: "Balkon & Garten", icon: "plant" },
  { type: "garden", category: "Balkon & Garten", icon: "leaf" },
  { type: "garage", category: "Keller & Garage", icon: "garage" },
  { type: "other", category: "Sonstiges", icon: "box" },
] as const;
export type RoomType = (typeof ROOM_TYPES)[number]["type"];

/**
 * How an item travels.
 *
 * `dis` and `re` are separate because the engine prices them separately
 * (`disassemblyItems`, `assemblyItems`): a bed taken apart at the old home is
 * not necessarily rebuilt by the crew at the new one.
 */
export const PREPARATION = ["ready", "dis", "re", "both"] as const;
export type Preparation = (typeof PREPARATION)[number] | "unanswered";

/**
 * The ways to pay the booking page offers. Card and PayPal were offered too,
 * with a promised payment link, but no payment provider is connected and
 * nothing ever sent one; they return once one is.
 */
/** "online" (Stripe Checkout) is offered only when the API says it is set up. */
/**
 * How a customer pays from the planner: online, through Stripe (card, PayPal,
 * Apple and Google Pay, SEPA direct debit, Klarna — whatever the Stripe account
 * has switched on). Transfer and cash were taken off the booking page; the
 * office can still record them on an order.
 */
export const PAY_METHODS = ["card", "paypal", "apple_pay", "google_pay", "sepa", "klarna"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

// ── Records ─────────────────────────────────────────────────────────────

export interface PlanAddress {
  text: string;
  line1?: string;
  line2?: string;
  streetName?: string;
  houseNumber?: string;
  postcode?: string;
  city?: string;
  lat?: number;
  lng?: number;
  /** Inside a service area, as the server decided. */
  served: boolean;
  /**
   * Typed and kept without a lookup match. Accepted — the prototype accepts it
   * too — and the quote's own geocoding is what finally decides.
   */
  manual?: boolean;
  /**
   * Whether the address lies in one of the office's service zones
   * (`GET /api/zones/match`), checked when the office accepts addresses only
   * inside them. Absent until checked; "error" when the check itself failed,
   * which never holds a customer back.
   */
  area?: AreaCheck;
}

export type AreaCheck = "inside" | "outside" | "nopostcode" | "error";

export interface Access {
  floor: number | null;
  lift: boolean;
  fit: LiftFit | "";
  parking: Parking | "";
  notes: string;
}

export interface InventoryItem {
  id: string;
  /** A catalog item the engine can price, or null for a custom entry. */
  catalogId: string | null;
  name: string;
  count: number;
  /** Per piece. Copied from the catalog so the plan survives a refresh. */
  volumeM3: number;
  /** Whether the catalog prices taking it apart or putting it together. */
  canAssemble: boolean;
  prep: Preparation;
  notes: string;
}

export interface Room {
  id: string;
  type: RoomType;
  /** Empty means "use the type's name", so a language switch renames it too. */
  name: string;
  items: InventoryItem[];
  checked: boolean;
}

export interface SpecialItem {
  id: string;
  kind: SpecialKind;
  count: number;
  notes: string;
  /** Rough weight per piece in kg, as the customer guesses it; optional. */
  weightKg?: string;
  /** Size per piece in cm; optional, each on its own so nobody has to guess the order. */
  lengthCm?: string;
  widthCm?: string;
  heightCm?: string;
}

export interface Slot {
  date: string;
  window: number | null;
}

export interface RenovationDetails {
  work: RenovationWork[];
  areas: Partial<Record<RenovationWork, string>>;
}

export interface CleaningDetails {
  moveClean: boolean;
  windows: boolean;
  areaSqm: string;
  windowCounts: Record<CleanWindow, number>;
}

export interface DisposalDetails {
  counts: Record<DisposalType, number>;
  notes: string;
}

export interface JobDetailsMap {
  renovation: RenovationDetails;
  cleaning: CleaningDetails;
  disposal: DisposalDetails;
}

export interface Job<S extends LocatedService = LocatedService> {
  details: JobDetailsMap[S];
  slot: Slot;
}

export interface Plan {
  customerType: CustomerType | "";
  services: Record<ServiceKey, boolean>;

  company: string;

  /** "from" and "to" for a move, "service" otherwise, `loc-…` for the rest. */
  addresses: Record<string, PlanAddress>;
  access: Record<string, Access>;

  /** Where each located service happens, by address key. */
  locations: Record<LocatedService, string[]>;
  /** One job per service and address: `renovation:to`, `cleaning:loc-2`… */
  jobs: Record<string, Job>;

  moving: {
    method: "" | "items" | "area";
    areaSqm: string;
    rooms: Room[];
    activeRoomId: string | null;
    /** Area mode: does anything need dismantling? */
    areaAssembly: "" | "yes" | "no";
    areaAssemblyItems: InventoryItem[];
    specials: SpecialItem[];
    /** "Items not listed are charged extra on the day", ticked. */
    acceptedExtra: boolean;
    packing: boolean;
    insurance: boolean;
    parkingZone: boolean;
    crewSize: 2 | 3;
    secondVan: boolean;
    notes: string;
    slot: Slot;
  };

  /** The business customer's single site visit. */
  visit: Slot;

  /**
   * Services the office added under Dashboard → Services, by key. The team
   * prices them, so each is a request: one place, a preferred date and the
   * office's own questions.
   */
  customServices: string[];
  /** The address keys each custom service happens at, in the order chosen. */
  customLocations: Record<string, string[]>;
  customSlots: Record<string, Slot>;

  /** Answers to the office's questions, `extra.<step>.<question id>` → value. */
  answers: Record<string, string>;

  photoNames: string[];
  scheduleNotes: string;

  discountCode: string;

  contact: { firstName: string; lastName: string; email: string; phone: string };
  billTo: "me" | "other";
  /** The customer's own billing address, when they pay themselves (printed on the invoice). */
  billingAddress: string;
  other: { firstName: string; lastName: string; email: string; phone: string; address: string };
  payMethod: PayMethod;
  terms: boolean;
  requestConsent: boolean;
}

export const emptyAccess = (): Access => ({ floor: null, lift: false, fit: "", parking: "", notes: "" });

export const emptySlot = (): Slot => ({ date: "", window: null });

export function initialDetails<S extends LocatedService>(service: S): JobDetailsMap[S] {
  const details: JobDetailsMap = {
    renovation: { work: [], areas: {} },
    cleaning: {
      moveClean: false,
      windows: false,
      areaSqm: "",
      windowCounts: noWindows(),
    },
    disposal: {
      counts: { largeFurniture: 0, smallFurniture: 0, largeElectronics: 0, smallElectronics: 0 },
      notes: "",
    },
  };

  return details[service];
}

/**
 * A plan saved before first and last name were asked apart carries `name`;
 * it is split once so the customer does not retype it.
 */
function withNameParts<T extends { firstName: string; lastName: string }>(value: T & { name?: unknown }): T {
  const { name, ...rest } = value;
  if (typeof name === "string" && name.trim() && !rest.firstName && !rest.lastName) {
    const parts = splitName(name);
    return { ...(rest as unknown as T), firstName: parts.first, lastName: parts.last };
  }
  return rest as unknown as T;
}

export const INITIAL_PLAN: Plan = {
  customerType: "",
  services: { moving: false, renovation: false, cleaning: false, disposal: false },
  company: "",
  addresses: {},
  access: {},
  locations: { renovation: [], cleaning: [], disposal: [] },
  jobs: {},
  moving: {
    method: "",
    areaSqm: "",
    rooms: [],
    activeRoomId: null,
    areaAssembly: "",
    areaAssemblyItems: [],
    specials: [],
    acceptedExtra: false,
    packing: false,
    insurance: false,
    parkingZone: false,
    crewSize: 2,
    secondVan: false,
    notes: "",
    slot: emptySlot(),
  },
  visit: emptySlot(),
  customServices: [],
  customLocations: {},
  customSlots: {},
  answers: {},
  photoNames: [],
  scheduleNotes: "",
  discountCode: "",
  contact: { firstName: "", lastName: "", email: "", phone: "" },
  billTo: "me",
  other: { firstName: "", lastName: "", email: "", phone: "", address: "" },
  billingAddress: "",
  payMethod: "card",
  terms: false,
  requestConsent: false,
};

// ── Reducer ─────────────────────────────────────────────────────────────

export type PlanAction =
  | { type: "patch"; patch: Partial<Plan> | ((plan: Plan) => Partial<Plan>) }
  | { type: "moving"; patch: Partial<Plan["moving"]> | ((moving: Plan["moving"]) => Partial<Plan["moving"]>) }
  | { type: "restore"; plan: Plan }
  | { type: "reset" };

export function planReducer(plan: Plan, action: PlanAction): Plan {
  switch (action.type) {
    case "patch": {
      const patch = typeof action.patch === "function" ? action.patch(plan) : action.patch;
      // Nothing to change keeps the same plan, so an effect that tidies up re-renders nothing.
      return Object.keys(patch).length === 0 ? plan : { ...plan, ...patch };
    }

    case "moving":
      return {
        ...plan,
        moving: {
          ...plan.moving,
          ...(typeof action.patch === "function" ? action.patch(plan.moving) : action.patch),
        },
      };

    case "restore":
      return action.plan;

    case "reset":
      return INITIAL_PLAN;
  }
}

/**
 * Reads a stored plan back, keeping only fields this version knows.
 *
 * Session storage outlives a deploy, so a plan saved by an older shape must
 * not be trusted to have every field; missing ones take their defaults.
 */
export function restorePlan(saved: unknown): Plan {
  if (!saved || typeof saved !== "object") return INITIAL_PLAN;

  const raw = saved as Partial<Plan>;

  return {
    ...INITIAL_PLAN,
    ...raw,
    services: { ...INITIAL_PLAN.services, ...raw.services },
    locations: { ...INITIAL_PLAN.locations, ...raw.locations },
    moving: { ...INITIAL_PLAN.moving, ...raw.moving },
    contact: withNameParts({ ...INITIAL_PLAN.contact, ...raw.contact }),
    other: withNameParts({ ...INITIAL_PLAN.other, ...raw.other }),
    visit: { ...INITIAL_PLAN.visit, ...raw.visit },
    customServices: Array.isArray(raw.customServices) ? raw.customServices.filter((key) => typeof key === "string") : [],
    // A draft from before several places: one key, not a list.
    customLocations: Object.fromEntries(
      Object.entries((raw.customLocations ?? {}) as Record<string, unknown>).map(([key, value]) => [
        key,
        Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : typeof value === "string" ? [value] : [],
      ]),
    ),
    // A cleaning saved before the newer window kinds: those count as none.
    jobs: Object.fromEntries(
      Object.entries((raw.jobs ?? {}) as Record<string, Job>).map(([id, job]) => [
        id,
        job?.details && "windowCounts" in job.details
          ? { ...job, details: { ...job.details, windowCounts: { ...noWindows(), ...(job.details as CleaningDetails).windowCounts } } }
          : job,
      ]),
    ),
    customSlots: { ...raw.customSlots },
    answers: { ...raw.answers },
    // A draft saved while card or PayPal were still offered.
    payMethod: (PAY_METHODS as readonly string[]).includes(raw.payMethod as string) ? (raw.payMethod as PayMethod) : INITIAL_PLAN.payMethod,
  };
}

export const uid = (prefix = "id"): string =>
  `${prefix}-${
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  }`;

// ── Basic questions ─────────────────────────────────────────────────────

export const isBusiness = (plan: Plan) => plan.customerType === "business";

export const selectedServices = (plan: Plan): ServiceKey[] =>
  SERVICE_KEYS.filter((key) => plan.services[key]);

export const movingSelected = (plan: Plan) => plan.services.moving && !isBusiness(plan);

/** Anything chosen at all: a built-in service or one the office added. */
export const anyServiceSelected = (plan: Plan) => selectedServices(plan).length > 0 || plan.customServices.length > 0;

/**
 * Every place a custom service happens, in the order chosen — like every
 * other service, it can be wanted at the old and the new home. Each place
 * is its own request and its own date.
 */
export function customLocationKeys(plan: Plan, key: string): string[] {
  const chosen = plan.customLocations[key] ?? [];
  return selectedPlaces(plan, chosen, movingSelected(plan) ? "from" : "service");
}

/** The first place of a custom service. */
export function customLocation(plan: Plan, key: string): string {
  return customLocationKeys(plan, key)[0]!;
}

/** Adds or removes one place of a custom service; the last one stays. */
export function toggleCustomLocation(plan: Plan, key: string, place: string, on: boolean): Partial<Plan> {
  const current = customLocationKeys(plan, key).filter((entry) => validAddress(plan.addresses[entry]));
  const next = on ? [...new Set([...current, place])] : current.filter((entry) => entry !== place);
  if (next.length === 0) return {};
  const customSlots = { ...plan.customSlots };
  if (!on) delete customSlots[customSlotKey(key, place)];
  return { customLocations: { ...plan.customLocations, [key]: next }, customSlots };
}

/** Where a custom service's date at one place is kept. */
export const customSlotKey = (key: string, place: string) => `${key}@${place}`;

/** A custom service's date at one place (a draft from before several places kept one date per service). */
export function customSlotOf(plan: Plan, key: string, place: string): Slot {
  return plan.customSlots[customSlotKey(key, place)] ?? (place === customLocation(plan, key) ? plan.customSlots[key] : undefined) ?? emptySlot();
}

/**
 * The address whose access a custom service's access block describes: its
 * own place, or for a business the company's service address, which the
 * site visit covers.
 */
export function customAccessKey(plan: Plan, key: string): string {
  return isBusiness(plan) ? "service" : customLocation(plan, key);
}

/** Every address whose access a custom service's access block asks for: one per place. */
export function customAccessKeys(plan: Plan, key: string): string[] {
  return isBusiness(plan) ? ["service"] : customLocationKeys(plan, key);
}

/**
 * The custom services whose place is asked in a step of their own (an
 * address block, Dashboard → Services) rather than on the Address step. A
 * business names one service address for everything, so never there.
 */
export function ownAddressServices(plan: Plan, catalog: BookingCatalog | undefined): string[] {
  if (isBusiness(plan)) return [];
  return plan.customServices.filter((key) => customBlockStep(catalog ?? null, key, "address") !== null);
}

/** Every address the plan actually uses, by key. */
export function usedAddressKeys(plan: Plan): string[] {
  const keys = new Set<string>();
  if (movingSelected(plan)) {
    keys.add("from");
    keys.add("to");
  }
  if (isBusiness(plan)) keys.add("service");
  else {
    for (const service of LOCATED_SERVICES) {
      if (plan.services[service]) for (const key of locationKeys(plan, service)) keys.add(key);
    }
    for (const key of plan.customServices) for (const place of customLocationKeys(plan, key)) keys.add(place);
  }
  return [...keys];
}

/** A located address that can be planned around: typed, or matched inside a service area. */
/**
 * A crew needs a street and house number, not a town alone ("Hagen"). The
 * API refuses a quote without one (a postcode alone, "58095 Hagen", is no
 * house number), so the planner must
 * never let one through: not typed, not picked from a town suggestion, not
 * restored from an older draft.
 */
export const hasHouseNumber = (text: string | undefined) => Boolean(text && /\d/.test(text.replace(/\b\d{5}\b/g, "")));

/** An address as one writes it on a letter: text pasted along with links or markup is not. */
export const plainAddress = (text: string) => !/https?:|www\.|[*[\]<>{}|]/i.test(text);

export function validAddress(address: PlanAddress | undefined): address is PlanAddress {
  return Boolean(address && address.text.trim().length >= 5 && hasHouseNumber(address.text) && plainAddress(address.text) && (address.manual || address.served || ("nrw" in address && address.nrw === true)));
}

/** Why an address is not usable: the house number is missing, or there is none. */
function addressError(address: PlanAddress | undefined, fallback: string): string {
  if (!address?.text.trim()) return fallback;
  if (!plainAddress(address.text)) return "plan.address.plainOnly";
  return hasHouseNumber(address.text) ? fallback : "plan.address.needsNumber";
}

/** The address keys a located service starts at, before the customer chooses. */
function defaultLocation(plan: Plan, service: LocatedService): string {
  if (!movingSelected(plan)) return "service";
  // Renovating the new home and clearing the old one is the usual pairing.
  return service === "renovation" ? "to" : "from";
}

/**
 * Services that can happen at several addresses at once: a move clean is
 * often wanted at the old home (handing it back) and the new one (before
 * moving in). Each address is its own job, date and order.
 */
export const MULTI_LOCATION: readonly LocatedService[] = ["renovation", "cleaning", "disposal"];
export const multiLocation = (service: LocatedService) => MULTI_LOCATION.includes(service);

/**
 * Where a located service happens: every address chosen, in the order
 * chosen (a service may be wanted at the old and the new home).
 */
export function locationKeys(plan: Plan, service: LocatedService): string[] {
  const keys = selectedPlaces(plan, plan.locations[service], defaultLocation(plan, service));
  return multiLocation(service) ? keys : keys.slice(0, 1);
}

// A default is only a placeholder until it has an address. Older drafts
// can contain that empty key alongside a real location. Keep a placeholder
// only while nothing is selected so a missing address still blocks Continue.
function selectedPlaces(plan: Plan, chosen: string[], fallback: string): string[] {
  const valid = [...new Set(chosen)].filter((key) => validAddress(plan.addresses[key]));
  return valid.length ? homesFirst(valid) : [chosen[0] ?? fallback];
}

/** The old home before the new one, then the other places as chosen — the order the work happens in. */
function homesFirst(keys: string[]): string[] {
  const rank = (key: string) => (key === "from" ? 0 : key === "to" ? 1 : 2);
  return keys.map((key, index) => ({ key, index })).sort((a, b) => rank(a.key) - rank(b.key) || a.index - b.index).map(({ key }) => key);
}

/**
 * Adds or removes one address of a service that can have several. The last
 * one stays: a chosen service always has somewhere to happen.
 */
export function toggleServiceLocation(plan: Plan, service: LocatedService, key: string, on: boolean): Partial<Plan> {
  const current = locationKeys(plan, service).filter((entry) => validAddress(plan.addresses[entry]));
  const next = on ? [...new Set([...current, key])] : current.filter((entry) => entry !== key);
  if (next.length === 0) return {};
  const jobs = { ...plan.jobs };
  if (!on) delete jobs[jobId(service, key)];
  return { locations: { ...plan.locations, [service]: next }, jobs };
}

export const jobId = (service: LocatedService, key: string) => `${service}:${key}`;

/**
 * Puts a located service at another address. The job is keyed by its address,
 * so its answers and date move with it rather than being left behind.
 */
export function setServiceLocation(plan: Plan, service: LocatedService, key: string): Partial<Plan> {
  const [previous] = locationKeys(plan, service);
  const locations = { ...plan.locations, [service]: [key] };
  if (!previous || previous === key) return { locations };

  const jobs = { ...plan.jobs };
  const current = jobs[jobId(service, previous)];
  delete jobs[jobId(service, previous)];
  if (current) jobs[jobId(service, key)] = current;

  return { locations, jobs };
}

export interface JobRef<S extends LocatedService = LocatedService> {
  id: string;
  service: S;
  addressKey: string;
  address: PlanAddress | undefined;
  details: JobDetailsMap[S];
  slot: Slot;
}

export function jobsFor<S extends LocatedService>(plan: Plan, service: S): JobRef<S>[] {
  if (!plan.services[service] || isBusiness(plan)) return [];

  return locationKeys(plan, service).map((key) => {
    const id = jobId(service, key);
    const saved = plan.jobs[id] as Job<S> | undefined;

    return {
      id,
      service,
      addressKey: key,
      address: plan.addresses[key],
      details: saved?.details ?? initialDetails(service),
      slot: saved?.slot ?? emptySlot(),
    };
  });
}

/** Patches one job, creating it from the defaults the first time. */
export function updateJob<S extends LocatedService>(
  plan: Plan,
  id: string,
  patch: { details?: Partial<JobDetailsMap[S]>; slot?: Partial<Slot> },
): Partial<Plan> {
  const service = id.split(":")[0] as S;
  const current = (plan.jobs[id] as Job<S> | undefined) ?? {
    details: initialDetails(service),
    slot: emptySlot(),
  };

  return {
    jobs: {
      ...plan.jobs,
      [id]: {
        details: { ...current.details, ...patch.details },
        slot: { ...current.slot, ...patch.slot },
      } as Job,
    },
  };
}

/** Everything that gets a date, in the order the schedule lists it. */
export interface ScheduleTask {
  id: string;
  service: ServiceKey | "visit" | "custom";
  /** The custom service's key, for `service: "custom"`. */
  customKey?: string;
  addressKey: string;
  slot: Slot;
}

/** `custom:<key>@<place>` — a custom service's schedule task at one place. */
export const customTaskId = (key: string, place: string) => `custom:${customSlotKey(key, place)}`;

export function scheduleTasks(plan: Plan): ScheduleTask[] {
  if (isBusiness(plan)) {
    return [{ id: "visit", service: "visit", addressKey: "service", slot: plan.visit }];
  }

  const tasks: ScheduleTask[] = [];

  if (plan.services.moving) {
    tasks.push({ id: "moving", service: "moving", addressKey: "from", slot: plan.moving.slot });
  }

  for (const service of LOCATED_SERVICES) {
    for (const job of jobsFor(plan, service)) {
      tasks.push({ id: job.id, service, addressKey: job.addressKey, slot: job.slot });
    }
  }

  for (const key of plan.customServices) {
    for (const place of customLocationKeys(plan, key)) {
      tasks.push({ id: customTaskId(key, place), service: "custom", customKey: key, addressKey: place, slot: customSlotOf(plan, key, place) });
    }
  }

  return tasks;
}

export function setSlot(plan: Plan, taskId: string, slot: Partial<Slot>): Partial<Plan> {
  if (taskId === "visit") return { visit: { ...plan.visit, ...slot } };
  if (taskId === "moving") return { moving: { ...plan.moving, slot: { ...plan.moving.slot, ...slot } } };
  if (taskId.startsWith("custom:")) {
    const slotKey = taskId.slice("custom:".length);
    const [key = "", place = ""] = slotKey.split("@");
    return { customSlots: { ...plan.customSlots, [slotKey]: { ...customSlotOf(plan, key, place), ...slot } } };
  }
  return updateJob(plan, taskId, { slot });
}

/** The addresses whose access matters: both ends of a move, and collections. */
export function propertyKeys(plan: Plan): string[] {
  const keys = new Set<string>();

  if (movingSelected(plan)) {
    keys.add("from");
    keys.add("to");
  }

  if (plan.services.disposal && !isBusiness(plan)) {
    for (const key of locationKeys(plan, "disposal")) keys.add(key);
  }

  // Where the team works on site: how to get in, the floor, where to park.
  for (const service of ["renovation", "cleaning"] as const) {
    if (plan.services[service] && !isBusiness(plan)) for (const key of locationKeys(plan, service)) keys.add(key);
  }

  return [...keys];
}

// ── Inventory arithmetic ────────────────────────────────────────────────

const round1 = (value: number) => Math.round(value * 10) / 10;

export const roomCount = (room: Room) => room.items.reduce((sum, item) => sum + item.count, 0);

export const roomVolume = (room: Room) =>
  round1(room.items.reduce((sum, item) => sum + item.count * item.volumeM3, 0));

export function inventoryCount(plan: Plan): number {
  return plan.moving.rooms.reduce((sum, room) => sum + roomCount(room), 0);
}

/** Cargo volume, for the crew and vehicle advice. Never a price input. */
export function inventoryVolume(plan: Plan): number {
  if (plan.moving.method === "area") {
    // Match the whole-square-metre quantity sent by pricedJobs().
    const area = Math.round(decimal(plan.moving.areaSqm));
    // The prototype's middle density: 0.3 m³ of belongings per m² of home.
    return Number.isFinite(area) && area > 0 ? round1(area * 0.3) : 0;
  }

  // Sum first, then round once, as the server does at crew thresholds.
  return round1(plan.moving.rooms.flatMap((room) => room.items)
    .reduce((sum, item) => sum + item.count * item.volumeM3, 0));
}

/** Use the engine's minimum for the inventory, independent of optional upgrades. */
export const recommendedCrew = (volume: number) => movingCrewSize(volume);

/** The crew the price is based on, as the engine counts it. */
export const plannedCrew = (plan: Plan): number => movingCrewSize(inventoryVolume(plan), plan.moving.crewSize);

/**
 * More than the biggest van holds: the fleet's largest active vehicle
 * (Dashboard → Fleet), or about 19 m³ when no vehicle has a capacity set.
 */
export const recommendsSecondVan = (volume: number, largestVanM3?: number | null) => volume > (largestVanM3 && largestVanM3 > 0 ? largestVanM3 : 19);

export function roomDisplayName(room: Room, typeName: (type: RoomType) => string): string {
  return room.name.trim() || typeName(room.type);
}

// ── Detail rules ────────────────────────────────────────────────────────

const decimal = (value: string | undefined) =>
  value === undefined || value.trim() === "" ? Number.NaN : Number(value.replace(",", "."));

export const windowCount = (details: CleaningDetails) =>
  CLEAN_WINDOWS.reduce((sum, key) => sum + (details.windowCounts[key] || 0), 0);

export const disposalCount = (details: DisposalDetails) =>
  DISPOSAL_TYPES.reduce((sum, key) => sum + (details.counts?.[key] || 0), 0);

export type Errors = Record<string, string>;

export function renovationErrors(details: RenovationDetails): Errors {
  const errors: Errors = {};

  if (details.work.length === 0) errors.work = "plan.error.renovationWork";

  for (const work of details.work) {
    const area = decimal(details.areas[work]);
    if (!(area > 0 && area <= 10000)) errors[`area.${work}`] = "plan.error.renovationArea";
  }

  return errors;
}

export function cleaningErrors(details: CleaningDetails): Errors {
  const errors: Errors = {};

  if (!details.moveClean && !details.windows) {
    errors.type = "plan.error.cleaningType";
    return errors;
  }

  const area = decimal(details.areaSqm);
  if (details.moveClean && !(area > 0 && area <= 2000)) errors.area = "plan.error.cleaningArea";
  if (details.windows && windowCount(details) < 1) errors.windows = "plan.error.cleaningWindows";

  return errors;
}

export function disposalErrors(details: DisposalDetails): Errors {
  return disposalCount(details) > 0 ? {} : { counts: "plan.error.disposalCounts" };
}

export function jobErrors(job: JobRef): Errors {
  switch (job.service) {
    case "renovation":
      return renovationErrors(job.details as RenovationDetails);
    case "cleaning":
      return cleaningErrors(job.details as CleaningDetails);
    case "disposal":
      return disposalErrors(job.details as DisposalDetails);
  }
}

// ── What gets priced, and what goes to the team ─────────────────────────

/**
 * A job the engine can price: a move, or a cleaning with a floor area or
 * windows.
 *
 * Moving by items needs at least one catalog item; custom entries ride along
 * as notes. Since pricing version 2 the engine prices windows by type, so a
 * windows-only cleaning is priced too; large glass and roof windows still go
 * to the team to confirm size and access, as in the booking prototype.
 */
export function movingPriceable(plan: Plan): boolean {
  if (!movingSelected(plan)) return false;

  if (plan.moving.method === "area") return decimal(plan.moving.areaSqm) > 0;

  return plan.moving.rooms.some((room) => room.items.some((item) => item.catalogId && item.count > 0));
}

/** A clearance priced at once: pieces counted by kind (all-inclusive rates). */
export const disposalPriceable = (details: DisposalDetails) => disposalCount(details) > 0;

export const cleaningPriceable = (details: CleaningDetails) =>
  (details.moveClean && decimal(details.areaSqm) > 0) ||
  (details.windows && PRICED_WINDOWS.some((key) => (details.windowCounts[key] || 0) > 0));

/**
 * Windows that need a person to look at them before a price: special glass.
 * Not with a moving clean, which includes every window of the home.
 */
const specialGlass = (details: CleaningDetails) =>
  details.windows && !(details.moveClean && decimal(details.areaSqm) > 0) && QUOTED_WINDOWS.some((key) => (details.windowCounts[key] || 0) > 0);

/**
 * Whether this plan ends in a booking or in a request.
 *
 * A business customer always gets a site visit and a tailored quote, and a
 * plan with nothing the engine prices has nothing to book — both end with
 * "Request site visit" instead of payment, as the prototype's visit-only flow
 * does.
 */
/**
 * Whether the date the customer picks is for a site visit.
 *
 * A business customer and a renovation are assessed on site first, so their
 * day is a visit. Every other request — a service the office made under
 * Dashboard → Services, windows, a counted clearance — is priced after review
 * but done on the day picked, and that day becomes the job's own when the
 * quote is accepted. Calling it a visit there told the customer someone would
 * come to look, when the team comes to do the work.
 */
export function asksForVisit(plan: Plan): boolean {
  if (isBusiness(plan)) return true;
  if (!isRequestOnly(plan)) return false;
  return plan.services.renovation && !plan.services.cleaning && !plan.services.disposal && plan.customServices.length === 0;
}

export function isRequestOnly(plan: Plan): boolean {
  if (isBusiness(plan)) return true;
  if (plan.services.moving) return false;
  return !jobsFor(plan, "cleaning").some((job) => cleaningPriceable(job.details)) && !jobsFor(plan, "disposal").some((job) => disposalPriceable(job.details));
}

export interface PricedJob {
  /** The move or a located service job, matching its schedule task id. */
  id: string;
  service: QuoteInput["serviceType"];
  input: QuoteInput;
}

const serverFloor = (floor: number | null) => (floor === null ? 0 : floor < 0 ? 1 : floor);

function accessFor(plan: Plan, key: string): Access {
  return plan.access[key] ?? emptyAccess();
}

function addItems(target: Record<string, number>, catalogId: string, count: number) {
  target[catalogId] = (target[catalogId] ?? 0) + count;
}

function assemblyMaps(items: InventoryItem[]) {
  const assembly: Record<string, number> = {};
  const disassembly: Record<string, number> = {};

  for (const item of items) {
    if (!item.catalogId || item.count <= 0) continue;
    if (item.prep === "dis" || item.prep === "both") addItems(disassembly, item.catalogId, item.count);
    if (item.prep === "re" || item.prep === "both") addItems(assembly, item.catalogId, item.count);
  }

  return { assembly, disassembly };
}

export function pricedJobs(plan: Plan): PricedJob[] {
  if (isBusiness(plan)) return [];

  const jobs: PricedJob[] = [];
  const discountCode = plan.discountCode.trim();

  if (movingPriceable(plan)) {
    const m = plan.moving;
    const from = accessFor(plan, "from");
    const to = accessFor(plan, "to");

    const items = m.method === "items" ? m.rooms.flatMap((room) => room.items) : m.areaAssemblyItems;
    const selectedItems: Record<string, number> = {};
    if (m.method === "items") {
      for (const item of items) if (item.catalogId && item.count > 0) addItems(selectedItems, item.catalogId, item.count);
    }

    const { assembly, disassembly } = assemblyMaps(
      m.method === "area" && m.areaAssembly !== "yes" ? [] : items,
    );

    jobs.push({
      id: "moving",
      service: "moving",
      input: {
        serviceType: "moving",
        customerType: "private",
        originAddress: plan.addresses.from?.text.trim() ?? "",
        destinationAddress: plan.addresses.to?.text.trim() ?? "",
        originFloor: serverFloor(from.floor),
        destinationFloor: serverFloor(to.floor),
        originHasElevator: from.lift,
        destinationHasElevator: to.lift,
        calculationMethod: m.method === "area" ? "area" : "items",
        ...(m.method === "area"
          ? { areaSqm: Math.max(1, Math.round(decimal(m.areaSqm))) }
          : { selectedItems }),
        extras: {
          packingService: m.packing,
          parkingZone: m.parkingZone,
          transportInsurance: m.insurance,
          ...(Object.keys(assembly).length ? { assemblyItems: assembly } : {}),
          ...(Object.keys(disassembly).length ? { disassemblyItems: disassembly } : {}),
        },
        crewSize: m.crewSize,
        secondVan: m.secondVan,
        // Special items are priced per item from the rate card.
        ...(m.specials.length
          ? {
              specialItems: m.specials.reduce<Record<string, number>>((counts, special) => {
                counts[special.kind] = (counts[special.kind] ?? 0) + Math.max(0, special.count);
                return counts;
              }, {}),
            }
          : {}),
        ...(m.slot.date ? { scheduledDate: m.slot.date } : {}),
        // A code is redeemed once per order, so it rides on one job only.
        ...(discountCode ? { discountCode } : {}),
      },
    });
  }

  for (const job of jobsFor(plan, "cleaning")) {
    if (!cleaningPriceable(job.details) || !validAddress(job.address)) continue;

    const access = accessFor(plan, job.addressKey);

    jobs.push({
      id: job.id,
      service: "cleaning",
      input: {
        serviceType: "cleaning",
        customerType: "private",
        originAddress: job.address.text.trim(),
        originFloor: serverFloor(access.floor),
        destinationFloor: 0,
        originHasElevator: access.lift,
        destinationHasElevator: false,
        calculationMethod: "area",
        ...(job.details.moveClean && decimal(job.details.areaSqm) > 0
          ? { areaSqm: Math.max(1, Math.round(decimal(job.details.areaSqm))) }
          : {}),
        ...(job.details.windows ? { windows: { ...job.details.windowCounts } } : {}),
        extras: { packingService: false, parkingZone: false, transportInsurance: false },
        crewSize: 2,
        secondVan: false,
        ...(job.slot.date ? { scheduledDate: job.slot.date } : {}),
        ...(discountCode && jobs.length === 0 ? { discountCode } : {}),
      },
    });
  }

  for (const job of jobsFor(plan, "disposal")) {
    if (!disposalPriceable(job.details) || !validAddress(job.address)) continue;

    const access = accessFor(plan, job.addressKey);
    const disposalCounts = Object.fromEntries(DISPOSAL_TYPES.filter((key) => (job.details.counts[key] || 0) > 0).map((key) => [key, job.details.counts[key]]));

    jobs.push({
      id: job.id,
      service: "disposal",
      input: {
        serviceType: "disposal",
        customerType: "private",
        originAddress: job.address.text.trim(),
        originFloor: serverFloor(access.floor),
        destinationFloor: 0,
        originHasElevator: access.lift,
        destinationHasElevator: false,
        calculationMethod: "items",
        disposalCounts,
        extras: { packingService: false, parkingZone: false, transportInsurance: false },
        crewSize: 2,
        secondVan: false,
        ...(job.slot.date ? { scheduledDate: job.slot.date } : {}),
        ...(discountCode && jobs.length === 0 ? { discountCode } : {}),
      },
    });
  }

  return jobs;
}

/** Work the team prices by hand, one line per job, for the review and the request. */
export interface PendingScope {
  id: string;
  service: ServiceKey | "visit" | "custom";
  addressKey: string;
  kind: "renovation" | "disposal" | "windows" | "specials" | "custom" | "visit" | "request";
}

export function pendingScope(plan: Plan): PendingScope[] {
  if (isBusiness(plan)) {
    return [{ id: "visit", service: "visit", addressKey: "service", kind: "visit" }];
  }

  const pending: PendingScope[] = [];

  for (const job of jobsFor(plan, "renovation")) {
    pending.push({ id: job.id, service: "renovation", addressKey: job.addressKey, kind: "renovation" });
  }

  for (const job of jobsFor(plan, "cleaning")) {
    if (specialGlass(job.details)) {
      pending.push({ id: job.id, service: "cleaning", addressKey: job.addressKey, kind: "windows" });
    }
  }

  for (const job of jobsFor(plan, "disposal")) {
    // Counted pieces are priced at once; only "other things" in words go to the team.
    if (!disposalPriceable(job.details)) pending.push({ id: job.id, service: "disposal", addressKey: job.addressKey, kind: "disposal" });
  }

  if (movingSelected(plan)) {
    // Special items are priced per item now; only custom entries need the team.
    const custom = plan.moving.method === "items" &&
      plan.moving.rooms.some((room) => room.items.some((item) => !item.catalogId));
    if (custom) pending.push({ id: "moving:custom", service: "moving", addressKey: "from", kind: "custom" });
  }

  // A service the office added is always priced by the team.
  for (const key of plan.customServices) {
    for (const place of customLocationKeys(plan, key)) {
      pending.push({ id: customTaskId(key, place), service: "custom", addressKey: place, kind: "request" });
    }
  }

  return pending;
}

// ── The flow ────────────────────────────────────────────────────────────

export type BuiltinStepId =
  | "services"
  | "account"
  | "address"
  | "property"
  | "home"
  | "extras"
  | "renovation"
  | "cleaning"
  | "disposal"
  | "photos"
  | "schedule"
  | "review"
  | "payment";

/** A custom service's own step: its questions (`svc-<service key>`). */
export type CustomStepId = `svc-${string}`;

export type StepId = BuiltinStepId | CustomStepId;

export const isCustomStep = (step: string): step is CustomStepId => step.startsWith("svc-");

/** The four phases across the top of the planner, as the prototype groups them. */
export const PHASES: Array<{ key: string; steps: StepId[] }> = [
  { key: "plan.phase.plan", steps: ["services", "account", "address", "property"] },
  { key: "plan.phase.details", steps: ["home", "extras", "renovation", "cleaning", "disposal", "photos"] },
  { key: "plan.phase.schedule", steps: ["schedule"] },
  { key: "plan.phase.review", steps: ["review", "payment"] },
];

/** The phase a step sits in; a custom service's questions are details. */
export const phaseOf = (step: StepId) => (isCustomStep(step) ? 1 : PHASES.findIndex((entry) => entry.steps.includes(step)));

/**
 * Booking site → Common steps: the office hid the photos and asks nothing
 * else there, so the step goes. Required wins over hidden.
 */
export const photosStepHidden = (common: CommonFlow | null | undefined) =>
  commonHidden(common, "photos.photos") && !fieldRequired(INITIAL_PLAN, null, "photos.photos", common) && commonQuestions(common, "photos").length === 0;

/**
 * Whether a private plan's Address step has anything to ask: both ends of a
 * move, the places of the located services, a custom service without an
 * address block of its own, or a question the office asks everyone there.
 * A plan of custom services that each ask their place themselves skips it.
 */
function addressStepNeeded(plan: Plan, context?: Pick<ValidationContext, "common" | "catalog">): boolean {
  if (!anyServiceSelected(plan) || movingSelected(plan)) return true;
  if (LOCATED_SERVICES.some((service) => plan.services[service])) return true;
  const own = ownAddressServices(plan, context?.catalog);
  if (plan.customServices.some((key) => !own.includes(key))) return true;
  return commonQuestions(context?.common, "address").length > 0;
}

/**
 * A custom service's own steps, in the order the office set (Dashboard →
 * Services). A business names its service address on the Address step, so a
 * step that only asks for the place has nothing to show one and is left out.
 */
function customFlowSteps(plan: Plan, catalog: BookingCatalog | undefined, key: string): StepId[] {
  const entries = customEntries(findService(catalog ?? null, key));
  const shown = isBusiness(plan)
    ? entries.filter((entry) => (entry.questions?.length ?? 0) > 0 || hasBlock(entry, "access"))
    : entries;
  return (shown.length > 0 ? shown : entries.slice(0, 1)).map((entry) => customStepId(key, entry.id));
}

/** Where a custom service's step sits among that service's steps in this plan's flow. */
export function customPosition(
  plan: Plan,
  context: Pick<ValidationContext, "common" | "catalog">,
  step: StepId,
): { index: number; count: number } {
  const key = customKeyOf(step);
  const own = key ? customFlowSteps(plan, context.catalog, key) : [];
  return { index: Math.max(0, own.indexOf(step)), count: own.length };
}

export function flow(plan: Plan, context?: Pick<ValidationContext, "common" | "catalog">): StepId[] {
  const custom = plan.customServices.flatMap((key) => customFlowSteps(plan, context?.catalog, key));

  if (isBusiness(plan)) return ["services", "account", "address", ...custom, "schedule", "review"];

  const steps: StepId[] = ["services"];
  const any = anyServiceSelected(plan);

  if (addressStepNeeded(plan, context)) steps.push("address");

  if (propertyKeys(plan).length > 0) steps.push("property");
  if (plan.services.moving) steps.push("home", "extras");
  if (plan.services.renovation) steps.push("renovation");
  if (plan.services.cleaning) steps.push("cleaning");
  if (plan.services.disposal) steps.push("disposal");
  steps.push(...custom);

  // Photos help a booking and a request alike: the office sees them on the
  // order or the quote. Payment belongs to a booking only.
  if (!photosStepHidden(context?.common)) steps.push("photos");
  steps.push("schedule", "review");
  if (!isRequestOnly(plan) || !any) steps.push("payment");

  return steps;
}

export interface ValidationContext {
  signedIn: boolean;
  /** What the office configured (Dashboard → Services): required answers and its questions. */
  catalog?: BookingCatalog;
  /** Settings → Company: refuse addresses outside every service zone. */
  onlyInsideAreas?: boolean;
  /** Booking site → Common steps: labels, Required and Shown, and questions for everyone. */
  common?: CommonFlow;
}

/** "Bill someone else" offered: the office may take it off the payment step. */
/** A postal address an invoice can carry: a street with a number and a five-digit postcode. */
export const fullAddress = (text: string) => text.trim().length >= 8 && /\b\d{5}\b/.test(text) && /\d/.test(text.replace(/\b\d{5}\b/, ""));

export const billToOther = (plan: Plan, common: CommonFlow | null | undefined) => plan.billTo === "other" && !commonHidden(common, "payment.billTo");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Why an address may not be used under "only inside the service areas", or null. */
export function areaProblem(address: PlanAddress | undefined, onlyInsideAreas: boolean | undefined): string | null {
  if (!onlyInsideAreas || !validAddress(address)) return null;
  switch (address.area) {
    case undefined:
      return "plan.error.areaPending";
    case "outside":
      return "plan.error.outsideArea";
    case "nopostcode":
      return "plan.error.areaPostcode";
    case "error":
      return "plan.error.areaUnavailable";
    default:
      return null;
  }
}

/**
 * What one place's access answers still lack, as `property.<key>.<field>`:
 * the floor and the parking always, the lift's size above the ground floor.
 */
export function accessErrors(plan: Plan, key: string, notesRequired: boolean): Errors {
  const errors: Errors = {};
  const access = accessFor(plan, key);
  if (access.floor === null) errors[`property.${key}.floor`] = "plan.error.floor";
  if (access.floor !== null && access.floor !== 0 && access.lift && !access.fit) {
    errors[`property.${key}.fit`] = "plan.error.liftFit";
  }
  if (!access.parking) errors[`property.${key}.parking`] = "plan.error.parking";
  if (notesRequired && !access.notes.trim()) errors[`property.${key}.notes`] = "plan.error.required";
  return errors;
}

export function validateStep(plan: Plan, step: StepId, context: ValidationContext): Errors {
  const errors: Errors = {};
  const required = (fieldId: string) => fieldRequired(plan, context.catalog ?? null, fieldId, context.common);

  switch (step) {
    case "services":
      if (!anyServiceSelected(plan)) errors.services = "plan.error.services";
      // The questions of the start screen (who is booking), asked of everyone.
      for (const asked of commonQuestions(context.common, "type")) {
        const problem = answerProblem(asked.question, plan.answers[asked.key]);
        if (problem) errors[`q.${asked.key}`] = problem;
      }
      break;

    case "account":
      // Signed out, the company and contact fields are not shown yet (they fill
      // from the account once signed in), so signing in is the one thing asked.
      if (!context.signedIn) {
        errors.auth = "plan.error.businessSignIn";
        break;
      }
      if (!plan.company.trim()) errors.company = "plan.error.company";
      if (!plan.contact.firstName.trim()) errors.firstName = "plan.error.firstName";
      if (!plan.contact.lastName.trim()) errors.lastName = "plan.error.lastName";
      if (!EMAIL.test(plan.contact.email.trim())) errors.email = "plan.error.email";
      if (required("account.phone") && plan.contact.phone.replace(/\D/g, "").length < 6) errors.companyPhone = "plan.error.phone";
      break;

    case "address": {
      const primary = movingSelected(plan) ? ["from", "to"] : ["service"];
      const needsPrimary = movingSelected(plan) || isBusiness(plan);

      if (needsPrimary) {
        for (const key of primary) {
          if (!validAddress(plan.addresses[key])) errors[`address.${key}`] = addressError(plan.addresses[key], "plan.error.address");
        }
      }

      if (!isBusiness(plan)) {
        for (const service of LOCATED_SERVICES) {
          if (!plan.services[service]) continue;
          const keys = locationKeys(plan, service);
          const bad = keys.find((key) => !validAddress(plan.addresses[key]));
          if (keys.length === 0 || bad !== undefined) {
            errors[`locations.${service}`] = bad !== undefined ? addressError(plan.addresses[bad], "plan.error.locations") : "plan.error.locations";
          }
        }
      }

      // A custom service with an address block is asked, and checked, on its own step.
      const ownStep = ownAddressServices(plan, context.catalog);
      const here = ownStep.length > 0 ? { ...plan, customServices: plan.customServices.filter((key) => !ownStep.includes(key)) } : plan;

      if (!isBusiness(plan)) {
        for (const key of here.customServices) {
          if (customLocationKeys(plan, key).some((place) => !validAddress(plan.addresses[place]))) errors[`locations.custom:${key}`] = "plan.error.customLocation";
        }
      }

      // Settings → Company: "Only accept addresses in the service areas".
      for (const key of usedAddressKeys(here)) {
        const problem = areaProblem(plan.addresses[key], context.onlyInsideAreas);
        if (problem) errors[`area.${key}`] = problem;
      }

      const a = plan.addresses.from;
      const b = plan.addresses.to;
      if (movingSelected(plan) && a && b && a.text.trim().toLowerCase() === b.text.trim().toLowerCase()) {
        const fromFloor = plan.access.from?.floor ?? null;
        const toFloor = plan.access.to?.floor ?? null;
        if (fromFloor === toFloor) errors.same = "plan.error.sameAddress";
      }
      break;
    }

    case "property":
      for (const key of propertyKeys(plan)) {
        if (!validAddress(plan.addresses[key])) errors[`property.${key}.address`] = addressError(plan.addresses[key], "plan.error.address");
        Object.assign(errors, accessErrors(plan, key, required("property.notes")));
      }
      if (movingSelected(plan) && !plan.moving.method) errors.method = "plan.error.method";
      break;

    case "home": {
      const m = plan.moving;
      if (m.method === "area") {
        const area = decimal(m.areaSqm);
        if (!(area >= 10 && area <= 2000)) errors.area = "plan.error.livingArea";
        if (!m.areaAssembly) errors.areaAssembly = "plan.error.areaAssembly";
        if (m.areaAssembly === "yes" && m.areaAssemblyItems.length === 0) {
          errors.areaAssemblyItems = "plan.error.areaAssemblyItems";
        }
        if (m.areaAssembly === "yes" && m.areaAssemblyItems.some((item) => item.prep === "unanswered" || item.prep === "ready")) {
          errors.areaAssemblyItems = "plan.error.assemblyMode";
        }
      } else {
        if (inventoryCount(plan) === 0) errors.items = "plan.error.inventoryEmpty";
        const unanswered = m.rooms.flatMap((room) => room.items).filter((item) => item.prep === "unanswered");
        if (unanswered.length > 0) errors.preparation = "plan.error.preparation";
        if (inventoryCount(plan) > 0 && !m.acceptedExtra) errors.acceptedExtra = "plan.error.acceptExtra";
      }
      if (required("home.specials") && m.specials.length === 0) errors.specials = "plan.error.specialsRequired";
      break;
    }

    case "renovation":
    case "cleaning":
    case "disposal": {
      const jobs = jobsFor(plan, step);
      if (jobs.length === 0) errors.locations = "plan.error.locations";
      for (const job of jobs) {
        for (const [key, message] of Object.entries(jobErrors(job))) errors[`${job.id}.${key}`] = message;
        if (step === "disposal" && required("disposal.notes") && !(job.details as DisposalDetails).notes.trim()) {
          errors[`${job.id}.notes`] = "plan.error.required";
        }
      }
      break;
    }

    case "schedule": {
      const today = todayIso();
      for (const task of scheduleTasks(plan)) {
        if (!task.slot.date || task.slot.date <= today) errors[`date.${task.id}`] = "plan.error.date";
        else if (publicHolidayOn(task.slot.date)) errors[`date.${task.id}`] = "plan.error.publicHoliday";
        else if (task.slot.window === null) errors[`window.${task.id}`] = "plan.error.window";
      }

      // A move-out clean at the old home cannot come before the furniture leaves.
      const moveDay = plan.moving.slot.date;
      if (plan.services.moving && moveDay) {
        for (const job of jobsFor(plan, "cleaning")) {
          if (job.addressKey === "from" && job.details.moveClean && job.slot.date && job.slot.date < moveDay) {
            errors[`date.${job.id}`] = "plan.error.cleanAfterMove";
          }
        }
      }
      if (required("schedule.notes") && !plan.scheduleNotes.trim()) errors.scheduleNotes = "plan.error.required";
      break;
    }

    case "review":
      if (isRequestOnly(plan)) {
        if (!plan.contact.firstName.trim()) errors.firstName = "plan.error.firstName";
        if (!plan.contact.lastName.trim()) errors.lastName = "plan.error.lastName";
        if (!EMAIL.test(plan.contact.email.trim())) errors.email = "plan.error.email";
        if (plan.contact.phone.replace(/\D/g, "").length < 6) errors.phone = "plan.error.phone";
        if (!plan.requestConsent) errors.consent = "plan.error.requestConsent";
      }
      break;

    case "payment":
      if (!context.signedIn) errors.auth = "plan.error.signIn";
      if (!plan.contact.firstName.trim()) errors.firstName = "plan.error.firstName";
      if (!plan.contact.lastName.trim()) errors.lastName = "plan.error.lastName";
      if (plan.contact.phone.replace(/\D/g, "").length < 6) errors.phone = "plan.error.phone";
      if (billToOther(plan, context.common)) {
        if (!plan.other.firstName.trim()) errors.otherFirstName = "plan.error.firstName";
        if (!plan.other.lastName.trim()) errors.otherLastName = "plan.error.lastName";
        if (!EMAIL.test(plan.other.email.trim())) errors.otherEmail = "plan.error.email";
        if (plan.other.address.trim().length < 8) errors.otherAddress = "plan.error.billingAddress";
        else if (!plainAddress(plan.other.address)) errors.otherAddress = "plan.address.plainOnly";
      } else if (!plan.billingAddress.trim()) {
        errors.billingAddress = "plan.error.billingAddress";
      } else if (!plainAddress(plan.billingAddress)) {
        errors.billingAddress = "plan.address.plainOnly";
      } else if (!fullAddress(plan.billingAddress)) {
        errors.billingAddress = "plan.error.billingAddressFull";
      }
      if (!plan.terms) errors.terms = "plan.error.terms";
      break;

    case "extras":
      if (required("extras.notes") && !plan.moving.notes.trim()) errors.extrasNotes = "plan.error.required";
      break;

    case "photos":
      if (required("photos.photos") && plan.photoNames.length === 0) errors.photos = "plan.error.photosRequired";
      break;

    default: {
      // A custom service's own step: its blocks here, its questions below.
      const info = customStepInfo(context.catalog ?? null, step);
      if (!info) break;

      // The address block: where the service happens, inside the service
      // areas — the same checks the Address step makes for the others. A
      // business names its service address there, so it has no such block.
      if (hasBlock(info.entry, "address") && !isBusiness(plan)) {
        for (const key of customLocationKeys(plan, info.key)) {
          if (!validAddress(plan.addresses[key])) errors[`locations.custom:${info.key}`] = "plan.error.customLocation";
          const problem = areaProblem(plan.addresses[key], context.onlyInsideAreas);
          if (problem) errors[`area.${key}`] = problem;
        }
      }

      // The access block: the Property step's rules, at every place; its notes stay optional.
      if (hasBlock(info.entry, "access")) {
        for (const key of customAccessKeys(plan, info.key)) Object.assign(errors, accessErrors(plan, key, false));
      }
      break;
    }
  }

  // The questions the office added to this step (Booking site, Services).
  for (const asked of stepQuestions(plan, context.catalog ?? null, step, context.common)) {
    const problem = answerProblem(asked.question, plan.answers[asked.key]);
    if (problem) errors[`q.${asked.key}`] = problem;
  }

  return errors;
}

/** The first step, in flow order, that still needs an answer. */
export function firstIncomplete(plan: Plan, context: ValidationContext, before?: StepId): StepId | null {
  const steps = flow(plan, context);
  const limit = before ? steps.indexOf(before) : steps.length;

  for (const step of steps.slice(0, limit < 0 ? steps.length : limit)) {
    if (Object.keys(validateStep(plan, step, context)).length > 0) return step;
  }

  return null;
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
