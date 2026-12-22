"use client";

import { publicHolidayOn } from "@mon/core";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";

import { ApiError, useApi } from "@/lib/api";
import { PLAN_PLACED_KEY, PLAN_STEP_KEY, PLAN_STORAGE_KEY, draftGet, draftRemove, draftSet } from "@/lib/booking/draft";
import { serverErrorText } from "@/lib/booking/server-error";
import { useI18n } from "@/lib/i18n/provider";
import { useSiteSettings } from "@/lib/site/useSiteSettings";
import { LanguageMenu } from "@/app/components/site/ChromeControls";
import {
  answerProblem,
  commonHidden,
  commonLabel,
  commonQuestions,
  customStepInfo,
  fieldRequired,
  findService,
  hasBlock,
  photoNames,
  stepOverride,
  textAny,
  textIn,
  type BookingCatalog,
  type CatalogService,
  type CommonFlow,
  type FlowStepConfig,
} from "@/lib/booking/catalog";
import { cleaningNotes, commonAnswerLines, disposalNotes, movingNotes, orderAnswers, requestJobs } from "@/lib/booking/handover";
import { uploadPlannerPhotos, type PhotoTarget } from "@/lib/booking/photo-upload";
import {
  INITIAL_PLAN,
  PHASES,
  SERVICE_KEYS,
  WINDOWS,
  customPosition,
  firstIncomplete,
  flow,
  inventoryCount,
  isBusiness,
  isCustomStep,
  asksForVisit,
  billToOther,
  isRequestOnly,
  jobsFor,
  pendingScope,
  phaseOf,
  planReducer,
  pricedJobs,
  restorePlan,
  roomDisplayName,
  setSlot,
  validateStep,
  type CustomerType,
  type Plan,
  type RoomType,
  type ServiceKey,
  type StepId,
  type ValidationContext,
} from "@/lib/booking/plan";
import { usePlanQuotes } from "@/lib/booking/useQuotes";
import { discountErrorText } from "@/lib/booking/discount-errors";
import { useAreaChecks } from "@/lib/booking/useAreaChecks";
import { useServiceAreaLabel } from "@/lib/booking/lookups";
import { PlannerContext, plannerCopy, usePlanner, type PlannerContextValue } from "./context";
import { PlanSummary } from "./PlanSummary";
import { hiddenExtras } from "@/lib/booking/extras";
import { CustomServiceStep, StepQuestions } from "./steps/Questions";
import { CustomerTypeCards, ServicesStep } from "./steps/Start";
import { BackIcon, Dialog, ErrorText, ForwardIcon, Icon, focusRing, primaryButton, secondaryButton, textButton } from "./ui";
import { joinName, splitName } from "@/lib/name";
import { PhotoMap, clearPhotos, loadPhotos } from "@/lib/booking/photo-store";
import { useConfirmDeadline } from "@/lib/booking/useConfirmDeadline";

/**
 * The steps after the first, loaded when the planner reaches them. The
 * opening step is what a visitor sees first; the map, the calendar, photo
 * upload and the review were all downloaded and parsed before it could be
 * used, which on a phone was most of the planner's wait.
 */
const StepLoading = () => <div className="h-64 animate-pulse rounded-xl bg-surface-page" aria-hidden="true" />;
const AddressStep = dynamic(() => import("./steps/Address").then((m) => m.AddressStep), { loading: StepLoading });
const PropertyStep = dynamic(() => import("./steps/Property").then((m) => m.PropertyStep), { loading: StepLoading });
const HomeStep = dynamic(() => import("./steps/Home").then((m) => m.HomeStep), { loading: StepLoading });
const ExtrasStep = dynamic(() => import("./steps/Extras").then((m) => m.ExtrasStep), { loading: StepLoading });
const RenovationStep = dynamic(() => import("./steps/Jobs").then((m) => m.RenovationStep), { loading: StepLoading });
const CleaningStep = dynamic(() => import("./steps/Jobs").then((m) => m.CleaningStep), { loading: StepLoading });
const DisposalStep = dynamic(() => import("./steps/Jobs").then((m) => m.DisposalStep), { loading: StepLoading });
const PhotosStep = dynamic(() => import("./steps/Photos").then((m) => m.PhotosStep), { loading: StepLoading });
const ScheduleStep = dynamic(() => import("./steps/Schedule").then((m) => m.ScheduleStep), { loading: StepLoading });
const ReviewStep = dynamic(() => import("./steps/Review").then((m) => m.ReviewStep), { loading: StepLoading });
const BusinessAccountStep = dynamic(() => import("./steps/Account").then((m) => m.BusinessAccountStep), { loading: StepLoading });
const PaymentStep = dynamic(() => import("./steps/Account").then((m) => m.PaymentStep), { loading: StepLoading });

/**
 * The booking planner.
 *
 * Three things carried over from the calculator it replaces, because they
 * were right there too:
 *
 *   1. The step lives in the URL (`?step=address`), so refresh, sharing and
 *      the browser's back button all work.
 *   2. The answers are kept in session storage, so following a link away and
 *      back does not lose a half-listed home.
 *   3. No price is ever computed here. The review asks the server for one
 *      quote per job it can price, and payment books orders from those rows.
 */

const STORAGE_KEY = PLAN_STORAGE_KEY;
/** Orders of an unfinished booking, kept until the booking is done. */
const PLACED_KEY = PLAN_PLACED_KEY;
interface SavedPlaced {
  placed: [string, string][];
  ids: [string, string][];
  bundle: string | null;
}

interface Booked {
  orders: Array<{ service: ReturnType<typeof pricedJobs>[number]["service"]; reference: string; date: string }>;
  request: string | null;
  /** Whether the request asks for a site visit (else the team quotes, then comes on the day picked). */
  visit?: boolean;
  /** Photos that reached the office, and how many were chosen. */
  photos?: { sent: number; chosen: number };
  /** The services the request is for, by name, e.g. "Renovierung". */
  requestServices?: string[];
}

/**
 * The offered services, as the server render read them and then fresh from
 * the API: an office that just hid a service sees it gone without waiting
 * out the page cache. Null when neither read worked — the planner then
 * offers its own four, as it did before the catalogue existed.
 */
function useCatalog(initial: BookingConfig | null): { catalog: BookingCatalog; common: CommonFlow } {
  const { sdk } = useApi();
  const { data } = useQuery({
    queryKey: ["booking", "services"],
    queryFn: () => sdk.http.get<BookingConfig>("/api/services"),
    ...(initial ? { initialData: initial, initialDataUpdatedAt: 0 } : {}),
    staleTime: 0,
    retry: 1,
  });
  const config = data ?? initial;
  // A stable empty list: effects keyed on `common` must not re-run every render.
  return { catalog: config?.services ?? null, common: config?.common ?? NO_COMMON };
}

const NO_COMMON: CommonFlow = [];

/** `GET /api/services`: the services on offer and the common steps' settings. */
export interface BookingConfig {
  services: CatalogService[];
  common?: CommonFlow;
}

/** The website's service ids (CMS, service pages) → the planner's service keys. */
const SITE_SERVICE_KEYS: Record<string, ServiceKey> = {
  moving: "moving",
  painting: "renovation",
  renovation: "renovation",
  cleaning: "cleaning",
  clearance: "disposal",
  disposal: "disposal",
};

export function Planner({
  images,
  services,
  footer,
}: {
  images: Record<string, string>;
  /** `GET /api/services` as the server read it, or null. */
  services: BookingConfig | null;
  footer: ReactNode;
}) {
  const { t, locale, formatCurrency, formatDate } = useI18n();
  const { sdk, user, loading: sessionLoading } = useApi();
  const accountType = user?.role === "customer" ? user.customerType : undefined;
  const { onlyInsideAreas } = useSiteSettings();
  const areaLabel = useServiceAreaLabel();
  const { catalog, common } = useCatalog(services);
  const router = useRouter();
  const params = useSearchParams();

  const [plan, dispatch] = useReducer(planReducer, INITIAL_PLAN);
  const [restored, setRestored] = useState(false);
  const [attempted, setAttempted] = useState<Partial<Record<StepId, boolean>>>({});
  const [typeAttempted, setTypeAttempted] = useState(false);
  const [notice, setNotice] = useState("");
  const [help, setHelp] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  /** The booking whose day was refused at the end, so the customer can go straight to its date. */
  const [slotFix, setSlotFix] = useState<{ id: string; name: string } | null>(null);
  const [booked, setBooked] = useState<Booked | null>(null);
  // Online payment opens once the office has confirmed: the account offers it then.
  const [onlinePay, setOnlinePay] = useState<"idle" | "later">("idle");
  // Orders already placed in this attempt, so a retry never books a job twice.
  const placed = useRef(new Map<string, string>());
  /** The created orders' ids by job, for adding the customer's photos. */
  const placedIds = useRef(new Map<string, string>());
  /** The bundle the services of this booking share, once opened. */
  const bundleId = useRef<string | null>(null);
  const photoFiles = useRef<Map<string, File>>(new PhotoMap());
  const [, setPhotosBack] = useState(0);
  // The photos chosen before leaving the booking come back with it; with no
  // plan to come back to (expired, signed out) they are dropped instead.
  useEffect(() => {
    if (!draftGet(STORAGE_KEY)) {
      void clearPhotos();
      return;
    }
    void loadPhotos().then((saved) => {
      if (!saved.size) return;
      (photoFiles.current as PhotoMap).adopt(saved);
      setPhotosBack((n) => n + 1);
    });
  }, []);

  // What is already booked survives a reload of the page, so trying again
  // after an error never books the same job twice.
  useEffect(() => {
    try {
      const saved = JSON.parse(draftGet(PLACED_KEY) ?? "null") as SavedPlaced | null;
      if (!saved) return;
      placed.current = new Map(saved.placed);
      placedIds.current = new Map(saved.ids);
      bundleId.current = saved.bundle;
    } catch {
      // No storage: the memory of this page is all there is.
    }
  }, []);
  /**
   * Forgets this attempt: jobs already placed, the shared bundle and the photos.
   * For a plan that starts over (another customer type, a sign-out), so a new
   * booking never reuses an old order or carries photos the customer no longer sees.
   */
  const forgetAttempt = () => {
    placed.current.clear();
    placedIds.current.clear();
    bundleId.current = null;
    photoFiles.current.clear();
    draftRemove(PLACED_KEY);
  };
  // Signing out (from the planner's header or another tab) ends this plan here
  // too: a shared computer must not show the next person someone else's booking.
  const signedInBefore = useRef(false);
  useEffect(() => {
    if (sessionLoading) return;
    if (signedInBefore.current && !user) {
      forgetAttempt();
      dispatch({ type: "reset" });
      setAttempted({});
      router.replace(`/${locale}/rechner?step=type`, { scroll: false });
    }
    signedInBefore.current = Boolean(user);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, sessionLoading]);
  const rememberPlaced = () => {
    try {
      const saved: SavedPlaced = { placed: [...placed.current], ids: [...placedIds.current], bundle: bundleId.current };
      draftSet(PLACED_KEY, JSON.stringify(saved));
    } catch {
      // As above.
    }
  };

  useEffect(() => {
    try {
      const saved = draftGet(STORAGE_KEY);
      if (saved) dispatch({ type: "restore", plan: restorePlan(JSON.parse(saved)) });
    } catch {
      // A blocked or corrupt store is not a reason to fail the page.
    }
    setRestored(true);
  }, []);

  // A link from a service page names the customer type and the service
  // (/rechner?type=business&services=renovation): the start screen is
  // answered for the visitor and they land on "Wobei dürfen wir helfen?"
  // with that service chosen. The site's own ids are accepted as well.
  // A link with the type only (/rechner?type=business, e.g. "Angebot
  // anfordern" on Geschäftskunden) lands there with nothing chosen, so the
  // visitor picks the services themselves.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!restored || sessionLoading || deepLinked.current) return;
    deepLinked.current = true;
    const type = params.get("type");
    if (type !== "private" && type !== "business") return;
    if (accountType && type !== accountType) {
      setNotice(t("plan.error.accountTypeMismatch"));
      router.replace(`/${locale}/rechner?step=type`, { scroll: false });
      return;
    }
    const ids = (params.get("services") ?? "").split(",").map((id) => SITE_SERVICE_KEYS[id.trim()] ?? id.trim());
    const wanted = ids.filter((key): key is ServiceKey => (SERVICE_KEYS as readonly string[]).includes(key));
    const wantedCustom = ids.filter((key, index) => ids.indexOf(key) === index && catalog?.some((service) => service.key === key && !service.isBuiltin));
    const base = plan.customerType === type ? plan : { ...INITIAL_PLAN, answers: plan.answers };
    if (base !== plan) forgetAttempt();
    dispatch({
      type: "restore",
      plan: {
        ...base,
        customerType: type,
        // A plan already under way keeps what it has: the link adds its service.
        services: { ...(base === plan ? plan.services : INITIAL_PLAN.services), ...Object.fromEntries(wanted.map((key) => [key, true])) },
        customServices: base === plan ? [...new Set([...plan.customServices, ...wantedCustom])] : wantedCustom,
      },
    });
    router.replace(`/${locale}/rechner?step=services`, { scroll: false });
    // Once, on arriving with the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, sessionLoading]);

  // Back on /rechner without a step (the header's "book now", a bookmark, a
  // new tab): a plan under way opens where the visitor left it, not at the
  // start screen. The start screen itself is still ?step=type.
  const resumed = useRef(false);
  useEffect(() => {
    if (!restored || sessionLoading || resumed.current) return;
    resumed.current = true;
    if (params.get("step") || params.get("type") || !plan.customerType) return;
    const saved = draftGet(PLAN_STEP_KEY);
    if (saved && saved !== "type") router.replace(`/${locale}/rechner?step=${encodeURIComponent(saved)}`, { scroll: false });
    // Once, on arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, sessionLoading]);

  useEffect(() => {
    if (!restored) return;
    try {
      // A booked plan is done: saving it again would bring the same move
      // back the next time the planner opens, ready to be booked twice.
      if (booked) {
        draftRemove(STORAGE_KEY);
        draftRemove(PLAN_STEP_KEY);
      }
      else draftSet(STORAGE_KEY, JSON.stringify(plan));
    } catch {
      // Private browsing: the planner still works, it just will not survive.
    }
  }, [plan, restored, booked]);

  // What the office changed since this plan was started: a service it hid
  // is no longer chosen, a custom service it removed drops out, and an
  // add-on it took off the extras screen is no longer priced.
  useEffect(() => {
    if (!restored) return;
    const hidden = hiddenExtras(images);
    dispatch({
      type: "patch",
      patch: (current) => {
        const patch: Partial<Plan> = {};
        if (catalog) {
          const offered = new Set(catalog.map((service) => service.key));
          const services = { ...current.services };
          let changed = false;
          for (const key of Object.keys(services) as ServiceKey[]) {
            if (services[key] && !offered.has(key)) {
              services[key] = false;
              changed = true;
            }
          }
          if (changed) patch.services = services;
          const custom = current.customServices.filter((key) => catalog.some((service) => service.key === key && !service.isBuiltin));
          if (custom.length !== current.customServices.length) patch.customServices = custom;
        }
        const extras = Object.fromEntries(hidden.filter((flag) => current.moving[flag]).map((flag) => [flag, false]));
        if (Object.keys(extras).length) patch.moving = { ...current.moving, ...extras };
        // Booking site → Common steps: an answer the office took off the screen is not sent.
        if (commonHidden(common, "payment.billTo") && current.billTo !== "me") patch.billTo = "me";
        if (commonHidden(common, "review.discount") && current.discountCode) patch.discountCode = "";
        if (commonHidden(common, "payment.method") && current.payMethod !== INITIAL_PLAN.payMethod) patch.payMethod = INITIAL_PLAN.payMethod;
        return patch;
      },
    });
  }, [catalog, common, images, restored]);

  // Settings → Company: whether each address is inside a service zone.
  useAreaChecks(plan, dispatch, onlyInsideAreas && restored);

  const context = useMemo<ValidationContext>(() => ({ signedIn: Boolean(user), catalog, onlyInsideAreas, common }), [user, catalog, onlyInsideAreas, common]);
  const steps = flow(plan, context);
  const totalKnown = Object.values(plan.services).some(Boolean) || isBusiness(plan);
  const requested = params.get("step") as StepId | null;
  const mismatchedAccount = Boolean(accountType && plan.customerType && plan.customerType !== accountType);
  const welcome = mismatchedAccount || !plan.customerType || !requested || requested === ("type" as StepId);
  const step: StepId = requested && steps.includes(requested) ? requested : steps[0]!;
  const index = steps.indexOf(step);
  const requestOnly = isRequestOnly(plan);
  // A request's day is a site visit only for a renovation or a business
  // customer; otherwise it is the day of the work itself.
  const visit = asksForVisit(plan);

  const errors = attempted[step] ? validateStep(plan, step, context) : {};

  // Where the visitor is, for the site header's basket: it takes them back
  // to this step from any page while the plan is not sent.
  useEffect(() => {
    if (!restored || welcome) return;
    try {
      draftSet(PLAN_STEP_KEY, step);
    } catch {
      // Without storage the basket simply opens the planner at its start.
    }
  }, [step, restored, welcome]);

  const priced = useMemo(() => pricedJobs(plan), [plan]);
  const quotes = usePlanQuotes(priced, !welcome && (step === "review" || step === "payment"));

  const customName = useCallback(
    (key: string) => textAny(findService(catalog, key)?.name, locale) || key,
    [catalog, locale],
  );

  const stepLabel = useCallback(
    (id: StepId) => {
      const custom = customStepInfo(catalog, id);
      if (custom) {
        // The step's own title (Dashboard → Services), else the service, numbered when it has several.
        const own = textIn(custom.entry.title, locale);
        if (own) return own;
        const { index, count } = customPosition(plan, context, id);
        return count > 1 ? `${customName(custom.key)} (${index + 1}/${count})` : customName(custom.key);
      }
      if (id === "schedule" && requestOnly) return t(visit ? "plan.step.visit" : "plan.step.schedule");
      if (id === "review" && requestOnly) return t("plan.step.reviewRequest");
      return t(`plan.step.${id}`);
    },
    [t, requestOnly, visit, customName, catalog, locale, plan, context],
  );

  const navigate = useCallback(
    (target: StepId | "type") => {
      // Only the ?step= of this same page changes. The browser's own history
      // call does that at once, and Next's useSearchParams follows it; a
      // router.push made in the first moment after the page loads was now and
      // then dropped, and the visitor's click on "Privatkunde" did nothing.
      window.history.pushState(null, "", `/${locale}/rechner?step=${target}`);
      setStepsOpen(false);
      setPlanOpen(false);
      window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    },
    [locale],
  );

  /** Goes to a step, unless the price screens are asked for with gaps before them. */
  const go = useCallback(
    (target: StepId) => {
      if (target === "review" || target === "payment") {
        const missing = firstIncomplete(plan, context, target);
        if (missing) {
          setAttempted((current) => ({ ...current, [missing]: true }));
          setNotice(t("plan.notice.complete", { values: { step: stepLabel(missing) } }));
          return navigate(missing);
        }
      }
      setNotice("");
      navigate(target);
    },
    [plan, context, navigate, stepLabel, t],
  );

  // A shared or bookmarked link straight to the price screens gets the same
  // check as the Continue button: the first unanswered step comes first.
  useEffect(() => {
    if (!restored || sessionLoading || welcome || booked || (step !== "review" && step !== "payment")) return;
    const missing = firstIncomplete(plan, context, step);
    if (!missing) return;
    setAttempted((current) => ({ ...current, [missing]: true }));
    setNotice(t("plan.notice.complete", { values: { step: stepLabel(missing) } }));
    navigate(missing);
    // Only on arriving at a step; edits on the step itself must not bounce away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, sessionLoading, step, welcome]);

  // The message sits under the form; the button that caused it is beside it.
  useEffect(() => {
    if (submitError) document.querySelector("[data-submit-error]")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [submitError]);

  // Nobody is asked to pay for something without a price: a price that fails
  // on the payment step leads back to the review, which says what is wrong.
  useEffect(() => {
    if (step !== "payment" || welcome || booked || submitting || !quotes.failed) return;
    setNotice(t("plan.notice.priceMissing"));
    navigate("review");
  }, [step, welcome, booked, submitting, quotes.failed, navigate, t]);

  function pickCustomer(type: CustomerType) {
    if (accountType && type !== accountType) return;
    // The start screen's own questions (Booking site → Customer type) come first.
    const unanswered = commonQuestions(common, "type").some((asked) => answerProblem(asked.question, plan.answers[asked.key]));
    if (unanswered) {
      setTypeAttempted(true);
      setTimeout(() => document.querySelector('[aria-invalid="true"], [role="alert"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
      return;
    }
    if (plan.customerType && plan.customerType !== type) {
      // A business plan and a home plan share nothing but the services.
      forgetAttempt();
      dispatch({
        type: "restore",
        plan: {
          ...INITIAL_PLAN,
          customerType: type,
          services: plan.services,
          // The start screen's answers were just given; they stay.
          answers: Object.fromEntries(Object.entries(plan.answers).filter(([key]) => key.startsWith("extra.type."))),
        },
      });
    } else {
      dispatch({ type: "patch", patch: { customerType: type } });
    }
    setAttempted({});
    setNotice("");
    navigate("services");
  }

  function scrollToError() {
    // To the first field that needs something, not to the summary above it.
    setTimeout(() => {
      const target =
        document.querySelector('[data-step-body] [aria-invalid="true"], [data-step-body] [role="alert"]') ??
        document.querySelector('[aria-invalid="true"], [role="alert"]');
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 50);
  }

  async function next() {
    const found = validateStep(plan, step, context);

    if (Object.keys(found).length > 0) {
      setAttempted((current) => ({ ...current, [step]: true }));
      scrollToError();
      return;
    }

    if (step === "review" && requestOnly) return void guardedRequest();
    if (step === "review" && quotes.failed) {
      setNotice(t("plan.notice.priceMissing"));
      scrollToError();
      return;
    }
    if (step === "payment") return void submitBooking();

    const following = steps[index + 1];
    if (following) go(following);
  }

  /** A booked job as the customer knows it: the service, and which home for the same service at two. */
  function jobName(job: { id: string; service: (typeof priced)[number]["service"] }): string {
    const key = job.id.split(":")[1];
    const home = key === "from" ? ` · ${t("plan.cleaning.oldHome")}` : key === "to" ? ` · ${t("plan.cleaning.newHome")}` : "";
    const name = textIn(findService(catalog, job.service)?.name, locale) || t(`plan.service.${job.service}`);
    return `${name}${job.service === "moving" ? "" : home}`;
  }

  /** "„Umzug“ am Sa., 19.12.: the job takes two days and Sunday is closed …" */
  function slotTakenText(job: { id: string; service: (typeof priced)[number]["service"]; date: string }, details: unknown): string {
    const info = (details ?? {}) as { day?: string; reason?: string };
    const day = typeof info.day === "string" ? info.day : job.date;
    const reason =
      day !== job.date
        ? t("plan.submit.reason.secondDay", { values: { next: formatDate(day) } })
        : info.reason === "too_soon"
          ? t("plan.submit.reason.tooSoon")
          : info.reason === "beyond_horizon"
          ? t("plan.submit.reason.tooFar")
          : info.reason === "closed"
          ? t("plan.submit.reason.closed")
          : publicHolidayOn(day)
            ? t("plan.submit.reason.holiday")
            : t("plan.submit.reason.blocked");
    return t("plan.submit.slotTakenJob", { values: { name: jobName(job), date: formatDate(job.date), reason } });
  }

  /** Maps the failures booking can provoke onto something the customer can act on. */
  function describe(caught: unknown): string {
    if (!(caught instanceof ApiError)) return t("error.generic");
    switch (caught.code) {
      case "ACCOUNT_TYPE_MISMATCH":
        return t("plan.error.accountTypeMismatch");
      case "SLOT_TAKEN":
        return t("plan.submit.slotTaken");
      // The server's own service-area check: an address outside every zone.
      case "OUTSIDE_SERVICE_AREA":
        return t("plan.error.outsideArea");
      case "QUOTE_EXPIRED":
      case "QUOTE_ALREADY_USED":
        return t("plan.submit.quoteStale");
      case "RATE_LIMITED":
        return t("error.rateLimited");
      case "NETWORK_ERROR":
        return t("error.network");
      default:
        // Never the server's own English wording on a customer's screen.
        return discountErrorText(caught.message, caught.details, t, formatCurrency, caught.code) ?? serverErrorText(caught, t);
    }
  }

  async function submitRequest(extra: Booked["orders"] = []) {
    const jobs = requestJobs(plan, catalog);

    if (jobs.length === 0) {
      finish({ orders: extra, request: null, ...(await sendPhotos([])) });
      return;
    }

    const contact = plan.contact;
    // Answers to the questions every customer is asked travel as notes.
    const everyone = commonAnswerLines(plan, common);
    const notes = [plan.scheduleNotes.trim() ? plan.scheduleNotes.trim() : "", everyone.length ? `Weitere Angaben:\n${everyone.join("\n")}` : ""]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 3990);
    const response = await sdk.http.post<{ reference: string; quotes?: Array<{ id: string }>; photoKey?: string | null }>("/api/requests", {
      customerType: isBusiness(plan) ? "business" : "private",
      ...(plan.company.trim() ? { company: plan.company.trim() } : {}),
      ...(() => {
        const fallback = splitName(user?.fullName);
        const firstName = contact.firstName.trim() || fallback.first;
        const lastName = contact.lastName.trim() || fallback.last;
        return {
          contactName: joinName(firstName, lastName),
          ...(firstName ? { contactFirstName: firstName } : {}),
          ...(lastName ? { contactLastName: lastName } : {}),
        };
      })(),
      contactEmail: contact.email.trim() || user?.email || "",
      contactPhone: contact.phone.trim(),
      locale,
      jobs,
      ...(notes ? { notes } : {}),
    });

    const quoteTargets = (response.quotes ?? []).map((quote) => ({
      path: `/api/requests/mine/${quote.id}/photos`,
      ...(response.photoKey ? { headers: { "X-Photo-Key": response.photoKey } } : {}),
    }));
    // The request's own jobs decide: a renovation sent beside booked jobs is
    // still a site visit, however the rest of the plan was priced.
    const visit = asksForVisit(plan) || isBusiness(plan) || jobs.every((job) => job.service === "renovation");
    // What the request is for, by name: a business visit covers every service chosen.
    const nameOf = (key: string) =>
      (SERVICE_KEYS as readonly string[]).includes(key) ? textIn(findService(catalog, key)?.name, locale) || t(`plan.service.${key}`) : customName(key);
    const requestServices = [
      ...new Set(
        jobs.flatMap((job) =>
          job.service === "visit" ? [...SERVICE_KEYS.filter((key) => plan.services[key]), ...plan.customServices].map(nameOf) : [nameOf(job.service)],
        ),
      ),
    ];
    finish({ orders: extra, request: response.reference, visit, requestServices, ...(await sendPhotos(quoteTargets)) });
  }

  /**
   * The photos chosen in the planner go to every booking and request just
   * made, where the office and the team see them.
   */
  async function sendPhotos(quoteTargets: PhotoTarget[]): Promise<Pick<Booked, "photos">> {
    // Only the photos the plan still shows (the step's own and each photo question's).
    const shown = new Set([...plan.photoNames, ...Object.entries(plan.answers).flatMap(([key, value]) => photoNames(value).map((name) => `${key}/${name}`))]);
    const files = [...photoFiles.current.entries()].filter(([key]) => shown.has(key)).map(([, file]) => file);
    if (files.length === 0) return {};
    const targets: PhotoTarget[] = [...[...placedIds.current.values()].map((id) => ({ path: `/api/orders/${id}/photos` })), ...quoteTargets];
    if (targets.length === 0) return {};
    const counts = await uploadPlannerPhotos((path, body, options) => sdk.http.post(path, body, options), files, targets);
    return { photos: { sent: Math.min(...counts), chosen: files.length } };
  }

  /** The first job, not yet booked, whose day the calendar no longer offers. */
  async function firstShutDay() {
    for (const job of priced) {
      if (placed.current.has(job.id)) continue;
      const slot = job.service === "moving" ? plan.moving.slot : jobsFor(plan, job.service).find((entry) => entry.id === job.id)?.slot;
      if (!slot?.date) continue;
      const [year, month] = slot.date.split("-").map(Number);
      try {
        const { days } = await sdk.availability.month(year!, month!);
        const status = days.find((day) => String(day.date) === slot.date)?.status;
        if (status && status !== "free") return { id: job.id, service: job.service, date: slot.date, day: slot.date, reason: status };
      } catch {
        // The server checks every day again when it books.
        return null;
      }
    }
    return null;
  }

  async function submitBooking() {
    const missing = firstIncomplete(plan, context, "payment");
    if (missing) return go(missing);

    if (!quotes.ready) {
      setSubmitError(t("plan.submit.waitForPrice"));
      return;
    }

    setSubmitting(true);
    setSubmitError("");
    setSlotFix(null);

    // All days first, then the bookings: a day that has become impossible
    // since it was chosen must not leave half of the services booked.
    const refused = await firstShutDay();
    if (refused) {
      setSlotFix({ id: refused.id, name: jobName(refused) });
      setSubmitError(slotTakenText(refused, refused));
      setSubmitting(false);
      return;
    }

    const orders: Booked["orders"] = [];
    // The job being booked when something fails, to say which one.
    let current: { id: string; service: (typeof priced)[number]["service"]; date: string } | null = null;

    try {
      // Several services booked at once share one overview email and one
      // deposit. Opened once; a retry after a partial failure keeps it.
      if (priced.length > 1 && !bundleId.current) {
        bundleId.current = (await sdk.orders.bundles.create()).id;
        rememberPlaced();
      }

      for (const job of priced) {
        const state = quotes.stateOf(job.id);
        if (state?.status !== "ready") throw new Error("unpriced");

        const slot = job.service === "moving" ? plan.moving.slot : jobsFor(plan, job.service).find((entry) => entry.id === job.id)?.slot;
        if (!slot?.date || slot.window === null) throw new Error("unscheduled");
        current = { id: job.id, service: job.service, date: slot.date };

        // The office's own questions — this service's and everyone's — land in `orders.answers`.
        const answers = orderAnswers(plan, catalog, job.service, common);

        const created = placed.current.has(job.id)
          ? null
          : await sdk.orders.create({
              quoteId: state.quote.id,
              contactName: joinName(plan.contact.firstName, plan.contact.lastName),
              contactFirstName: plan.contact.firstName.trim(),
              contactLastName: plan.contact.lastName.trim(),
              contactEmail: (user?.email ?? plan.contact.email).trim(),
              contactPhone: plan.contact.phone.trim(),
              scheduledDate: slot.date,
              scheduledTime: WINDOWS[slot.window] ?? WINDOWS[0],
              locale,
              notes:
                job.service === "moving"
                  ? movingNotes(plan, (room) => roomDisplayName(room, (type) => t(`plan.room.${type}`)))
                  : job.service === "disposal"
                    ? disposalNotes(plan, job.id)
                    : cleaningNotes(plan, job.id),
              ...(Object.keys(answers).length ? { answers } : {}),
              ...(bundleId.current ? { bundleId: bundleId.current } : {}),
              billing: billToOther(plan, common)
                ? {
                    payer: "other",
                    name: joinName(plan.other.firstName, plan.other.lastName),
                    address: plan.other.address.trim(),
                    ...(plan.other.email.trim() ? { email: plan.other.email.trim() } : {}),
                    ...(plan.other.phone.trim() ? { phone: plan.other.phone.trim() } : {}),
                  }
                : { payer: "self", name: joinName(plan.contact.firstName, plan.contact.lastName), address: plan.billingAddress.trim() },
            });
        const reference = placed.current.get(job.id) ?? created!.reference;
        if (created) placedIds.current.set(job.id, created.id);

        placed.current.set(job.id, reference);
        rememberPlaced();
        orders.push({ service: job.service, reference, date: slot.date });
      }

      // Every service is booked: the one email that gathers them.
      if (bundleId.current) {
        const bundle = bundleId.current;
        await sdk.orders.bundles.send(bundle).catch(() => {
          // The server sends it on its own a few minutes later.
        });
      }

      await submitRequest(orders);
    } catch (caught) {
      if (caught instanceof ApiError && (caught.code === "QUOTE_EXPIRED" || caught.code === "QUOTE_ALREADY_USED")) {
        for (const job of priced) if (!placed.current.has(job.id)) quotes.invalidate(job.id);
      }
      // A refused day names the booking, the day and why, with a way to change it.
      const failed = current as { id: string; service: (typeof priced)[number]["service"]; date: string } | null;
      const slotText =
        caught instanceof ApiError && caught.code === "SLOT_TAKEN" && failed ? slotTakenText(failed, caught.details) : null;
      if (slotText && failed) setSlotFix({ id: failed.id, name: jobName(failed) });
      const reason = slotText ?? describe(caught);
      setSubmitError(
        orders.length > 0 || placed.current.size > 0
          ? `${t("plan.submit.partly", { values: { references: [...placed.current.values()].join(", ") } })} ${reason}`
          : reason,
      );
    } finally {
      setSubmitting(false);
    }
  }

  function finish(result: Booked) {
    // Every booking from the planner is paid online, after the office confirms.
    const payOnline = [...placedIds.current.values()];
    placed.current.clear();
    placedIds.current.clear();
    bundleId.current = null;
    photoFiles.current.clear();
    try {
      draftRemove(PLACED_KEY);
      draftRemove(STORAGE_KEY);
      draftRemove(PLAN_STEP_KEY);
    } catch {
      // Nothing to clean up if the store was never writable.
    }
    setBooked(result);
    window.scrollTo({ top: 0 });
    if (payOnline.length) setOnlinePay("later");
  }

  async function guardedRequest() {
    setSubmitting(true);
    setSubmitError("");
    try {
      await submitRequest();
    } catch (caught) {
      setSubmitError(describe(caught));
    } finally {
      setSubmitting(false);
    }
  }

  const value: PlannerContextValue = {
    plan,
    dispatch,
    errors,
    go,
    images,
    catalog,
    photoFiles,
    serviceName: (service: ServiceKey | "visit") =>
      service === "visit"
        ? t("plan.overview.businessVisit")
        : textIn(findService(catalog, service)?.name, locale) || t(`plan.service.${service}`),
    customName,
    customService: (key: string) => findService(catalog, key),
    common,
    fieldRequired: (fieldId: string) => fieldRequired(plan, catalog, fieldId, common),
    // Hidden by the office, unless a service still needs the answer.
    fieldShown: (fieldId: string) => !commonHidden(common, fieldId) || fieldRequired(plan, catalog, fieldId, common),
    fieldLabel: (fieldId: string, fallback: string) => commonLabel(common, fieldId, locale) || fallback,
    roomTypeName: (type: RoomType) => t(`plan.room.${type}`),
    addressLabel: (key: string) => (key === "to" ? "B" : key === "from" || key === "service" ? "A" : "•"),
  };

  if (!restored || sessionLoading) return <div className="min-h-screen bg-surface-page" aria-busy="true" />;

  if (welcome) {
    return (
      <PlannerContext.Provider value={value}>
        <Shell footer={footer} onHelp={() => setHelp(true)} plan={plan} onCustomer={() => navigate("type")} lockedType={accountType} welcome>
          <main id="planner-main" tabIndex={-1} className="mx-auto flex w-full max-w-[1040px] flex-col gap-8 px-4 py-10 md:px-6 lg:py-14">
            <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <div className="flex flex-col gap-3">
                <span className="flex items-center gap-2 text-[11px] font-bold tracking-[0.16em] text-text-heading uppercase">
                  <span className="size-1.5 rounded-full bg-brand-red" />
                  {t("plan.welcome.eyebrow")}
                </span>
                <h1 className="font-display text-[2.25rem] leading-tight font-bold text-text-heading">
                  {cmsHeadline(images, "type") || t("plan.welcome.title")}
                </h1>
              </div>
              <p className="max-w-xs text-body-sm text-text-heading">{plannerCopy(images, "steps.type.lead", t("plan.welcome.lead"))}</p>
            </div>

            <ErrorText>{mismatchedAccount ? t("plan.error.accountTypeMismatch") : notice}</ErrorText>
            <CustomerTypeCards allowedType={accountType} onPick={pickCustomer} />

            {/* Booking site → Customer type: questions asked before anything else. */}
            <StepQuestions
              step="type"
              errors={
                typeAttempted
                  ? Object.fromEntries(
                      commonQuestions(common, "type").flatMap((asked) => {
                        const problem = answerProblem(asked.question, plan.answers[asked.key]);
                        return problem ? [[`q.${asked.key}`, problem]] : [];
                      }),
                    )
                  : {}
              }
            />

            <div className="flex flex-wrap items-start justify-between gap-4">
              <p className="flex items-start gap-3 text-body-sm text-text-heading">
                <Icon name="layers" size={22} />
                <span>
                  <b>{t("plan.welcome.footTitle")}</b>
                  <br />
                  <span className="text-caption">{t("plan.welcome.footServices")}</span>
                </span>
              </p>
              {areaLabel ? (
                <span className="flex items-center gap-2 text-caption text-text-default">
                  <span className="size-1.5 shrink-0 rounded-full bg-brand-red" />
                  {areaLabel}
                </span>
              ) : null}
            </div>
          </main>
          {help ? <HelpDialog onClose={() => setHelp(false)} welcome /> : null}
        </Shell>
      </PlannerContext.Provider>
    );
  }

  const phase = phaseOf(step);
  const nextStep = steps[index + 1];
  const continueLabel =
    step === "payment"
      ? t("plan.cta.confirm")
      : step === "review"
        ? requestOnly
          ? t(visit ? "plan.cta.request" : "plan.cta.sendRequest")
          : t("plan.cta.toPayment")
        : step === "schedule"
          ? stepLabel("review")
          : t("plan.cta.continue");

  const primary = (
    <button
      type="button"
      className={`${primaryButton} w-full justify-between`}
      onClick={() => void next()}
      disabled={submitting || (step === "payment" && !quotes.ready)}
      data-loading={submitting ? "true" : undefined}
    >
      {submitting ? t("plan.cta.sending") : continueLabel}
      <ForwardIcon size={18} />
    </button>
  );

  const total =
    (step === "review" || step === "payment") && priced.length > 0 ? (
      <div className="flex items-end justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-body-sm font-semibold text-text-heading">
            {pendingScope(plan).length > 0 ? t("plan.review.pricedSubtotal") : t("plan.review.total")}
          </span>
          <span className="text-[11px] text-text-default">{t("plan.summary.inclVat")}</span>
        </span>
        <span className="font-display text-h3 font-bold text-text-heading tabular-nums">
          {quotes.ready ? formatCurrency(quotes.total) : quotes.failed ? "—" : "…"}
        </span>
      </div>
    ) : undefined;

  const customHere = customStepInfo(catalog, step);
  const customFirst = customHere ? customPosition(plan, context, step).index === 0 : false;

  const copyKey =
    // A business request asks one address, for the visit: no route, no price yet.
    step === "address" && (!plan.services.moving || isBusiness(plan))
      ? "addressAlt"
      : step === "schedule" && requestOnly
        ? visit
          ? "visit"
          : "requestDate"
        : step === "review" && requestOnly
          ? visit
            ? "reviewRequest"
            : "reviewQuote"
          : customHere
            ? customCopyKey(customHere.entry, customFirst, isBusiness(plan))
            : isCustomStep(step)
              ? "custom"
              : // "Room by room" is wrong when the customer gave a floor area.
                step === "home" && plan.moving.method === "area"
                ? "homeArea"
                : step;

  // The headline: what a selected service's flow says for this step
  // (Dashboard → Services), else the Booking site copy for the steps every
  // customer sees, else the planner's own wording. A custom service's first
  // step introduces it with its description.
  const override = stepOverride(plan, catalog, step, locale);
  const title =
    override.title ||
    (BOOKING_SITE_STEPS.has(copyKey) ? cmsHeadline(images, copyKey) : "") ||
    t(`plan.copy.${copyKey}.title`);
  const lead =
    override.hint ||
    (BOOKING_SITE_STEPS.has(copyKey) ? images[`steps.${copyKey}.lead`]?.trim() ?? "" : "") ||
    (customHere && customFirst ? textAny(customHere.service?.description, locale) : "") ||
    t(`plan.copy.${copyKey}.lead`);

  return (
    <PlannerContext.Provider value={value}>
      <Shell footer={footer} onHelp={() => setHelp(true)} plan={plan} onCustomer={(type) => (type === plan.customerType ? undefined : pickCustomer(type))} lockedType={accountType}>
        <div className="mx-auto grid w-full max-w-[1440px] lg:grid-cols-[210px_minmax(0,1fr)]">
          <Sidebar steps={steps} current={step} label={stepLabel} plan={plan} onGo={go} open={stepsOpen} onClose={() => setStepsOpen(false)} />

          <div className="flex min-w-0 flex-col">
            <PhaseBar phase={phase} business={isBusiness(plan)} onSteps={() => setStepsOpen(true)} />

            {booked ? (
              <Confirmation booked={booked} onlinePay={onlinePay} onRestart={() => {
                forgetAttempt();
                dispatch({ type: "reset" });
                setBooked(null);
                setAttempted({});
                navigate("type");
              }} />
            ) : (
              <div className="grid gap-6 px-4 py-6 md:px-6 xl:grid-cols-[minmax(0,1fr)_300px] xl:py-8">
                <main id="planner-main" tabIndex={-1} className="flex min-w-0 flex-col gap-6">
                  <header className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3 text-[11px] font-bold tracking-[0.14em] text-text-heading uppercase">
                      <span>
                        {String(index + 1).padStart(2, "0")} / {stepLabel(step)}
                      </span>
                      {/* The number of steps depends on the services, so it is
                          only given once one is chosen ("1 of 6", then "2 of 9"). */}
                      <span>
                        {totalKnown
                          ? t("plan.stepOf", { values: { current: index + 1, total: steps.length } })
                          : t("plan.stepOnly", { values: { current: index + 1 } })}
                      </span>
                    </div>
                    <h1 id="planner-title" tabIndex={-1} className="font-display text-[1.75rem] leading-tight font-bold text-text-heading md:text-[2rem]">
                      {title}
                    </h1>
                    <p className="text-body text-text-heading">{lead}</p>
                  </header>

                  {notice ? (
                    <p role="status" className="flex items-center gap-2 rounded-md border border-brand-yellow bg-yellow-tint px-3 py-2.5 text-body-sm text-text-heading">
                      <Icon name="info" size={15} />
                      <span className="flex-1">{notice}</span>
                      <button type="button" aria-label={t("plan.close")} onClick={() => setNotice("")} className={focusRing}>
                        <Icon name="close" size={14} />
                      </button>
                    </p>
                  ) : null}

                  {Object.keys(errors).length > 0 ? <ErrorSummary errors={errors} /> : null}

                  <div data-step-body className="contents">
                    <StepView step={step} quotes={quotes} priced={priced} />
                  </div>

                  {submitError ? (
                    <div role="alert" data-submit-error className="flex flex-col items-start gap-2.5 rounded-md border border-danger bg-danger-soft px-3 py-2.5 text-body-sm text-danger-text">
                      <p>{submitError}</p>
                      {slotFix ? (
                        <button
                          type="button"
                          className={secondaryButton}
                          onClick={() => {
                            const fix = slotFix;
                            // The refused day is let go, so the schedule opens on this booking.
                            dispatch({ type: "patch", patch: (current) => setSlot(current, fix.id, { date: "" }) });
                            setSlotFix(null);
                            setSubmitError("");
                            go("schedule");
                          }}
                        >
                          <Icon name="calendar" size={15} />
                          {t("plan.submit.changeDate", { values: { name: slotFix.name } })}
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-5">
                    {index > 0 ? (
                      <button type="button" className={textButton} onClick={() => go(steps[index - 1]!)}>
                        <BackIcon />
                        {t("plan.previous")}
                      </button>
                    ) : (
                      <span className="text-caption text-text-default">{t("plan.madeForYou")}</span>
                    )}
                    <div className="flex items-center gap-4">
                      <span className="text-caption text-text-default">
                        <b className="text-text-heading">{index + 1}</b>
                        {totalKnown ? <> / {steps.length}</> : null}
                      </span>
                      {/* No second "Continue" here: below xl the sticky bar
                          has one, and above it the summary column does. */}
                    </div>
                  </div>
                </main>

                <aside className="hidden xl:block" aria-label={t("plan.summary.label")}>
                  <div className="sticky top-4">
                    <PlanSummary
                      movingCrew={quotes.movingCrew}
                      total={total}
                      action={primary}
                      next={nextStep ? t("plan.summary.next", { values: { step: stepLabel(nextStep) } }) : undefined}
                    />
                  </div>
                </aside>
              </div>
            )}
          </div>
        </div>

        {!booked ? (
          <div className="sticky bottom-0 z-30 flex items-center gap-3 border-t border-border-subtle bg-surface-card px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] xl:hidden">
            <button type="button" onClick={() => setPlanOpen(true)} className={`flex min-w-0 flex-1 flex-col text-start ${focusRing}`} aria-haspopup="dialog">
              <span className="flex items-center gap-1 text-[11px] text-text-default">
                {t("plan.summary.title")}
                <Icon name="down" size={12} />
              </span>
              <b className="truncate text-body-sm text-text-heading">
                {(step === "review" || step === "payment") && quotes.ready && priced.length > 0
                  ? formatCurrency(quotes.total)
                  : plan.services.moving && inventoryCount(plan) > 0
                    ? t("plan.home.itemsCount", { count: inventoryCount(plan) })
                    : t("plan.summary.view")}
              </b>
            </button>
            <button type="button" className={primaryButton} onClick={() => void next()} disabled={submitting}>
              {submitting ? t("plan.cta.sending") : continueLabel}
              <ForwardIcon />
            </button>
          </div>
        ) : null}

        {planOpen ? (
          <Dialog title={t("plan.summary.title")} onClose={() => setPlanOpen(false)} closeLabel={t("plan.close")}>
            <PlanSummary total={total} action={primary} movingCrew={quotes.movingCrew} />
          </Dialog>
        ) : null}

        {help ? <HelpDialog onClose={() => setHelp(false)} /> : null}

      </Shell>
    </PlannerContext.Provider>
  );

}

/**
 * The planner's own headline for a custom service's step the office gave no
 * title: its first step introduces the service; a later one says what it asks.
 */
function customCopyKey(entry: FlowStepConfig, first: boolean, business: boolean): string {
  if (first) return "custom";
  if ((entry.questions?.length ?? 0) > 0) return "customMore";
  const address = hasBlock(entry, "address") && !business;
  const access = hasBlock(entry, "access");
  return address && access ? "customPlace" : address ? "customAddress" : access ? "customAccess" : "customMore";
}

/** The steps whose copy the Booking site screen edits (`planner` section, `steps.<id>.*`). */
const BOOKING_SITE_STEPS = new Set(["services", "account", "address", "schedule", "photos", "review", "payment"]);

/** "title1 title2" of a Booking site headline, or "" when the office left both empty. */
function cmsHeadline(images: Record<string, string>, id: string): string {
  return [images[`steps.${id}.title1`], images[`steps.${id}.title2`]]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}

function StepView({
  step,
  quotes,
  priced,
}: {
  step: StepId;
  quotes: ReturnType<typeof usePlanQuotes>;
  priced: ReturnType<typeof pricedJobs>;
}) {
  if (isCustomStep(step)) return <CustomServiceStep step={step} />;

  // The questions the office added to a built-in step follow its own. The
  // start screen's are asked there; they show here only when one was
  // skipped (a shared link straight to this step).
  return (
    <>
      <BuiltinStepView step={step} quotes={quotes} priced={priced} />
      {step === "services" ? <SkippedStartQuestions /> : null}
      <StepQuestions step={step} />
    </>
  );
}

function SkippedStartQuestions() {
  const { errors } = usePlanner();
  return Object.keys(errors).some((key) => key.startsWith("q.extra.type.")) ? <StepQuestions step="type" /> : null;
}

function BuiltinStepView({
  step,
  quotes,
  priced,
}: {
  step: StepId;
  quotes: ReturnType<typeof usePlanQuotes>;
  priced: ReturnType<typeof pricedJobs>;
}) {
  switch (step) {
    case "services":
      return <ServicesStep />;
    case "account":
      return <BusinessAccountStep />;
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
    case "photos":
      return <PhotosStep />;
    case "schedule":
      return <ScheduleStep />;
    case "review":
      return <ReviewStep quotes={quotes} priced={priced} />;
    case "payment":
      return <PaymentStep />;
    default:
      return null;
  }
}

// ── Chrome ──────────────────────────────────────────────────────────────

/**
 * The customer type in the header. It used to send the customer back to the
 * start screen; now it opens a small menu and stays on the page. Switching
 * to the other type asks first, because a business plan starts afresh.
 */
function CustomerSwitch({ current, locked, onSwitch }: { current: CustomerType; locked: CustomerType | undefined; onSwitch: (type: CustomerType) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const options: { type: CustomerType; icon: string; label: string }[] = [
    { type: "private", icon: "home", label: t("plan.header.private") },
    { type: "business", icon: "business", label: t("plan.header.business") },
  ];

  return (
    <div ref={box} className="relative hidden md:block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("plan.header.switchTo")}
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-caption font-semibold text-text-heading hover:bg-surface-sunken ${focusRing}`}
      >
        <Icon name={current === "business" ? "business" : "home"} size={14} />
        {t(current === "business" ? "plan.header.business" : "plan.header.private")}
        <Icon name="down" size={12} />
      </button>
      {open ? (
        <div role="menu" className="absolute start-0 top-full z-30 mt-1 flex min-w-[190px] flex-col rounded-md border border-border-default bg-surface-card p-1 shadow-lg">
          {options.map((option) => {
            const disabled = Boolean(locked && option.type !== locked);
            return (
              <button
                key={option.type}
                type="button"
                role="menuitemradio"
                aria-checked={option.type === current}
                disabled={disabled}
                onClick={() => {
                  setOpen(false);
                  if (option.type === current) return;
                  if (!window.confirm(t("plan.header.switchConfirm"))) return;
                  onSwitch(option.type);
                }}
                className={`flex items-center gap-2 rounded-sm px-3 py-2 text-start text-caption font-semibold hover:bg-surface-sunken disabled:opacity-40 ${focusRing} ${
                  option.type === current ? "text-brand-red" : "text-text-heading"
                }`}
              >
                <Icon name={option.icon} size={14} />
                <span className="flex-1">{option.label}</span>
                {option.type === current ? <Icon name="check" size={13} /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function Shell({
  children,
  footer,
  onHelp,
  onCustomer,
  lockedType,
  plan,
  welcome = false,
}: {
  children: ReactNode;
  footer: ReactNode;
  onHelp: () => void;
  /** Switches the customer type in place; the page stays where it is. */
  onCustomer: (type: CustomerType) => void;
  /** A signed-in customer's account decides the type. */
  lockedType?: CustomerType | undefined;
  plan: Plan;
  welcome?: boolean;
}) {
  const { t, locale } = useI18n();
  const { user, signOut } = useApi();
  const { logo, brandName } = useSiteSettings();

  // On a phone each control shows a short word under its icon; an icon alone
  // left people guessing which one was help and which one signs in.
  const pill = `inline-flex flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[11px] leading-tight font-semibold text-text-heading hover:text-brand-red md:flex-row md:gap-2 md:rounded-full md:px-3 md:py-2 md:text-body-sm ${focusRing}`;

  return (
    <div className="relative flex min-h-screen flex-col bg-surface-card">
      <a href="#planner-main" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface-card focus:px-4 focus:py-2">
        {t("plan.skip")}
      </a>

      {/* The designer's network backdrop, faint, behind the white space. */}
      <img
        src="/images/brand/network-backdrop-still.webp"
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-0 size-full object-cover opacity-[0.07] motion-reduce:hidden"
      />

      <header className="relative z-10 flex h-16 items-center justify-between gap-3 border-b border-border-default bg-surface-card px-4 md:h-[72px] md:px-6">
        <div className="flex items-center gap-5">
          <Link href={`/${locale}`} className={`rounded-sm ${focusRing}`} aria-label={t("plan.homeLink")}>
            <img src={logo} alt={brandName} className="h-9 w-auto md:h-11" />
          </Link>
          {welcome ? null : (
            <>
              <span className="hidden h-[72px] items-center border-b-2 border-brand-red text-body-sm font-semibold text-text-heading md:flex">
                {t("plan.header.booking")}
              </span>
              <CustomerSwitch current={plan.customerType === "business" ? "business" : "private"} locked={lockedType} onSwitch={onCustomer} />
            </>
          )}
        </div>

        <nav aria-label={t("plan.header.site")} className="flex items-center gap-1 rounded-full bg-surface-page p-1 md:px-2">
          <Link href={`/${locale}`} className={pill}>
            <span className="text-brand-red">
              <Icon name="home" size={17} />
            </span>
            <span className="md:hidden">{t("plan.header.homeShort")}</span>
            <span className="hidden md:inline">{t("plan.header.home")}</span>
          </Link>
          <span aria-hidden="true" className="hidden h-5 w-px bg-border-default md:block" />
          {/* The language, in the bar: switching keeps the step and everything filled in. */}
          <LanguageMenu variant="pill" className={pill} />
          <button type="button" onClick={onHelp} className={pill}>
            <Icon name="headphones" size={17} />
            <span className="md:hidden">{t("plan.header.helpShort")}</span>
            <span className="hidden md:inline">{welcome ? t("plan.header.guide") : t("plan.header.help")}</span>
          </button>
          {welcome ? null : user ? (
            <button type="button" onClick={() => void signOut()} className={pill}>
              <Icon name="user" size={17} />
              <span>{t("plan.header.signOut")}</span>
            </button>
          ) : (
            <Link href={`/${locale}/login?next=${encodeURIComponent(`/${locale}/rechner`)}`} className={pill}>
              <Icon name="user" size={17} />
              <span>{t("plan.header.signIn")}</span>
            </Link>
          )}
        </nav>
      </header>

      <div className="relative z-[1] flex flex-1 flex-col">{children}</div>

      <div className="relative z-[1]">{footer}</div>
    </div>
  );
}

function Sidebar({
  steps,
  current,
  label,
  plan,
  onGo,
  open,
  onClose,
}: {
  steps: StepId[];
  current: StepId;
  label: (step: StepId) => string;
  plan: Plan;
  onGo: (step: StepId) => void;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { user } = useApi();
  const { onlyInsideAreas } = useSiteSettings();
  const areaLabel = useServiceAreaLabel();
  const { catalog, common } = usePlanner();
  const index = steps.indexOf(current);

  const list = (
    <nav aria-label={t("plan.sidebar.steps")}>
      <ol className="flex flex-col gap-1">
        {steps.map((step, position) => {
          const active = step === current;
          const done = position < index && Object.keys(validateStep(plan, step, { signedIn: Boolean(user), catalog, onlyInsideAreas, common })).length === 0;
          return (
            <li key={step}>
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                onClick={() => onGo(step)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start text-body-sm ${focusRing} ${
                  active ? "bg-red-50 font-bold text-text-heading" : "text-text-heading hover:bg-surface-sunken"
                }`}
              >
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                    active
                      ? "bg-brand-red text-text-on-brand"
                      : done
                        ? "bg-yellow-tint text-text-heading ring-1 ring-brand-yellow"
                        : "border border-border-strong text-text-default"
                  }`}
                >
                  {done && !active ? <Icon name="check" size={13} /> : String(position + 1).padStart(2, "0")}
                </span>
                {label(step)}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );

  return (
    <>
      <aside className="hidden border-e border-border-default bg-surface-card/80 lg:flex lg:flex-col lg:justify-between lg:gap-8 lg:px-3 lg:py-8">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3 px-3">
            <span className="text-[11px] font-bold tracking-[0.14em] text-text-heading uppercase">{t("plan.sidebar.eyebrow")}</span>
            <p className="text-body-sm text-text-heading">{t("plan.sidebar.title")}</p>
          </div>
          {list}
        </div>
        <div className="flex flex-col gap-3 px-3">
          <Icon name="box" size={24} />
          <p className="text-body text-text-heading">{t("plan.sidebar.motto")}</p>
          {areaLabel ? (
            <span className="flex items-center gap-2 text-[11px] text-text-default">
              <span className="size-1.5 shrink-0 rounded-full bg-brand-red" />
              {areaLabel}
            </span>
          ) : null}
        </div>
      </aside>

      {open ? (
        <Dialog title={t("plan.sidebar.steps")} kicker={t("plan.sidebar.eyebrow")} onClose={onClose} closeLabel={t("plan.close")}>
          {list}
        </Dialog>
      ) : null}
    </>
  );
}

function PhaseBar({ phase, onSteps, business = false }: { phase: number; onSteps: () => void; business?: boolean }) {
  const { t } = useI18n();
  // A business request has no details to fill and books nothing yet: plan,
  // visit, check the request — the same three stages its step list shows.
  const phases = business
    ? [{ key: "plan.phase.plan" }, { key: "plan.step.visit" }, { key: "plan.step.reviewRequest" }]
    : PHASES;
  const at = business ? (phase >= 3 ? 2 : phase >= 1 ? 1 : 0) : phase;

  return (
    <div className="flex items-center gap-3 overflow-x-auto border-b border-border-default bg-surface-card/90 px-4 py-3 md:px-6">
      <button type="button" onClick={onSteps} className={`${secondaryButton} shrink-0 px-3 py-1.5 lg:hidden`}>
        <Icon name="list" size={16} />
        {t("plan.sidebar.stepsShort")}
      </button>
      <ol className="flex flex-1 items-center gap-3">
        {phases.map((entry, position) => {
          const active = position === at;
          const passed = position < at;
          return (
            <li key={entry.key} className={`flex items-center gap-2 ${active ? "" : "hidden md:flex"} md:flex-1`}>
              <span
                className={`grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                  active ? "bg-brand-red text-text-on-brand" : passed ? "bg-yellow-tint text-text-heading ring-1 ring-brand-yellow" : "border border-text-heading text-text-heading"
                }`}
              >
                {passed ? <Icon name="check" size={12} /> : position + 1}
              </span>
              <span className={`text-body-sm whitespace-nowrap text-text-heading ${active ? "font-bold" : ""}`}>{t(entry.key)}</span>
              {position < phases.length - 1 ? <span aria-hidden="true" className="hidden h-px flex-1 bg-border-default md:block" /> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Confirmation({ booked, onlinePay = "idle", onRestart }: { booked: Booked; onlinePay?: "idle" | "later"; onRestart: () => void }) {
  const deadline = useConfirmDeadline();
  const { t, locale, formatDate } = useI18n();
  const { user } = useApi();
  const { serviceName } = usePlanner();
  const first = splitName(user?.fullName).first;

  return (
    <main id="planner-main" tabIndex={-1} className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 py-10 md:px-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="grid size-16 place-items-center rounded-full bg-success-soft text-success">
          <Icon name="check" size={30} strokeWidth={2.4} />
        </span>
        <h1 className="font-display text-h2 font-bold text-text-heading">
          {booked.orders.length > 0
            ? first
              ? t("plan.done.titleNamed", { values: { name: first } })
              : t("plan.done.title")
            : first
              ? t("plan.done.requestTitleNamed", { values: { name: first } })
              : t("plan.done.requestTitle")}
        </h1>
        <p className="max-w-lg text-body text-text-default">
          {booked.orders.length > 0
            ? `${t("plan.done.ordersLead")} ${t("plan.done.confirmBy", { values: { deadline } })}`
            : t("plan.done.requestLead", { values: { deadline } })}
        </p>
        {onlinePay !== "idle" ? (
          <p role="status" className="max-w-lg rounded-lg bg-surface-page px-4 py-3 text-body-sm font-semibold text-text-heading">
            {t("plan.done.payLater")}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col divide-y divide-border-subtle rounded-xl border-2 border-border-subtle bg-surface-card">
        {booked.orders.map((order) => (
          <div key={order.reference} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span className="flex flex-col">
              <span className="text-body-sm font-bold text-text-heading">{serviceName(order.service)}</span>
              <span className="text-caption text-text-default">{formatDate(order.date)}</span>
            </span>
            <span className="rounded-md bg-surface-page px-3 py-1.5 font-mono text-body-sm font-bold text-text-heading">{order.reference}</span>
          </div>
        ))}
        {booked.photos ? (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span className="text-body-sm text-text-default">
              {booked.photos.sent === booked.photos.chosen
                ? t("plan.done.photosSent", { values: { count: booked.photos.sent } })
                : t("plan.done.photosPartly", { values: { sent: booked.photos.sent, chosen: booked.photos.chosen } })}
            </span>
          </div>
        ) : null}
        {booked.request ? (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span className="flex flex-col">
              <span className="text-body-sm font-bold text-text-heading">
                {booked.requestServices?.length ? booked.requestServices.join(" · ") : t("plan.done.request")}
              </span>
              <span className="text-caption font-normal text-text-muted">
                {booked.requestServices?.length ? `${t("plan.done.request")} · ` : ""}
                {t(booked.visit === false ? "plan.done.requestQuoteHint" : "plan.done.requestHint")}
              </span>
            </span>
            <span className="rounded-md bg-surface-page px-3 py-1.5 font-mono text-body-sm font-bold text-text-heading">{booked.request}</span>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap justify-center gap-3">
        {user && (booked.orders.length > 0 || booked.request) ? (
          <Link href={`/${locale}/konto/auftraege`} className={primaryButton}>
            {t("plan.done.myOrders")}
            <ForwardIcon />
          </Link>
        ) : null}
        <button type="button" className={secondaryButton} onClick={onRestart}>
          {t("plan.done.restart")}
        </button>
      </div>
    </main>
  );
}

function HelpDialog({ onClose, welcome = false }: { onClose: () => void; welcome?: boolean }) {
  const { t } = useI18n();
  const { phone } = useSiteSettings();
  const topics = welcome ? ["start"] : ["inventory", "missing", "assembly", "price", "photos", "contact"];

  return (
    <Dialog
      title={welcome ? t("plan.help.welcomeTitle") : t("plan.help.title")}
      kicker={t("plan.help.kicker")}
      onClose={onClose}
      closeLabel={t("plan.close")}
      footer={
        <button type="button" className={primaryButton} onClick={onClose}>
          {welcome ? t("plan.help.start") : t("plan.help.back")}
        </button>
      }
    >
      {topics.map((topic, position) => (
        <details key={topic} open={position === 0} className="rounded-md border border-border-subtle p-3">
          <summary className="cursor-pointer text-body-sm font-bold text-text-heading">{t(`plan.help.${topic}.q`)}</summary>
          <p className="mt-2 text-body-sm text-text-default">
            {t(`plan.help.${topic}.a`, { values: { phone: phone || "—" } })}
          </p>
        </details>
      ))}
    </Dialog>
  );
}

/**
 * What is still missing on this step, by name — not just "fix the marked
 * fields". Each line takes the customer to its field.
 */
function ErrorSummary({ errors }: { errors: Record<string, string> }) {
  const { t } = useI18n();
  const items: Array<{ key: string; text: string }> = [];
  for (const [key, message] of Object.entries(errors)) {
    const text = t(message);
    if (!items.some((item) => item.text === text)) items.push({ key, text });
  }

  const goTo = (key: string, text: string) => {
    const body = document.querySelector("[data-step-body]") ?? document;
    const byId = body.querySelector<HTMLElement>(`[id="${CSS.escape(key)}"]`);
    const alert = [...body.querySelectorAll<HTMLElement>('[role="alert"]')].find((element) => element.textContent?.trim() === text);
    const target = byId ?? alert ?? body.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    // The field itself, or the first one beside its message.
    const field =
      target.matches("input, select, textarea, button")
        ? target
        : (target.closest("label, fieldset, section, div")?.querySelector<HTMLElement>("input, select, textarea") ?? null);
    field?.focus({ preventScroll: true });
  };

  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md border-2 border-danger bg-danger-soft px-4 py-3 text-danger-text">
      <p className="flex items-center gap-2 text-body-sm font-bold">
        <Icon name="info" size={16} />
        {t("plan.fixList", { count: items.length })}
      </p>
      <ul className="flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              onClick={() => goTo(item.key, item.text)}
              className="text-start text-body-sm font-semibold underline decoration-danger/40 underline-offset-2 hover:decoration-danger"
            >
              • {item.text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
