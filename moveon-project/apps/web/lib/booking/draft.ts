/**
 * The plan a visitor has started in the planner and not yet sent, as the
 * site header sees it: whether there is one, how many services it holds and
 * where to pick it up again.
 *
 * The plan, the step the visitor was on and the jobs already placed are kept
 * in localStorage, so the visitor finds the booking where they left it —
 * after another page, a reload, a new tab or the next day. A draft untouched
 * for DRAFT_DAYS is dropped, and signing out clears it (a shared computer
 * must not show the next person someone else's addresses).
 */
import { clearPhotos } from "./photo-store";

export const PLAN_STORAGE_KEY = "mon.planner.v1";
export const PLAN_STEP_KEY = "mon.planner.step";
export const PLAN_PLACED_KEY = "mon.planner.placed";
const SAVED_AT_KEY = "mon.planner.savedAt";
const DRAFT_DAYS = 30;
const KEYS = [PLAN_STORAGE_KEY, PLAN_STEP_KEY, PLAN_PLACED_KEY, SAVED_AT_KEY];

function store(): Storage | null {
  try {
    const probe = "mon.planner.probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  }
}

let migrated = false;
/** Drafts from before this change lived in sessionStorage: carried over once. */
function migrate(target: Storage) {
  if (migrated) return;
  migrated = true;
  try {
    if (target === window.sessionStorage) return;
    for (const key of KEYS) {
      const old = window.sessionStorage.getItem(key);
      if (old !== null && target.getItem(key) === null) target.setItem(key, old);
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Nothing to carry over.
  }
}

export function draftGet(key: string): string | null {
  const target = store();
  if (!target) return null;
  migrate(target);
  const savedAt = Number(target.getItem(SAVED_AT_KEY) ?? 0);
  if (savedAt && Date.now() - savedAt > DRAFT_DAYS * 86_400_000) {
    clearPlanDraft();
    return null;
  }
  return target.getItem(key);
}

export function draftSet(key: string, value: string) {
  const target = store();
  if (!target) return;
  try {
    target.setItem(key, value);
    target.setItem(SAVED_AT_KEY, String(Date.now()));
  } catch {
    // A full or blocked store: the planner still works, it just will not survive.
  }
}

export function draftRemove(key: string) {
  try {
    const target = store();
    target?.removeItem(key);
    // No plan left: its timestamp goes with it.
    if (target && ![PLAN_STORAGE_KEY, PLAN_STEP_KEY, PLAN_PLACED_KEY].some((entry) => target.getItem(entry) !== null)) {
      target.removeItem(SAVED_AT_KEY);
    }
  } catch {
    // As above.
  }
}

export function clearPlanDraft() {
  void clearPhotos();
  for (const key of KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

export interface PlanDraft {
  /** Services chosen so far (built-in and the office's own). */
  services: number;
  /** The planner step to reopen, e.g. "schedule". */
  step: string;
}

export function readPlanDraft(): PlanDraft | null {
  try {
    const raw = draftGet(PLAN_STORAGE_KEY);
    if (!raw) return null;
    const plan = JSON.parse(raw) as { services?: Record<string, unknown>; customServices?: unknown[] };
    const builtIn = Object.values(plan.services ?? {}).filter((chosen) => chosen === true).length;
    const custom = Array.isArray(plan.customServices) ? plan.customServices.length : 0;
    const services = builtIn + custom;
    if (services === 0) return null;
    const step = draftGet(PLAN_STEP_KEY) || "services";
    return { services, step };
  } catch {
    return null;
  }
}
