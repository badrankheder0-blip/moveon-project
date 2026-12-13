/**
 * The plan a visitor has started in the planner and not yet sent, as the
 * site header sees it: whether there is one, how many services it holds and
 * where to pick it up again.
 *
 * The planner keeps the plan in sessionStorage (STORAGE_KEY) and, beside it,
 * the step the visitor was on, so the header's basket can take them straight
 * back there — and shows no basket at all while nothing has been started.
 */
export const PLAN_STORAGE_KEY = "mon.planner.v1";
export const PLAN_STEP_KEY = "mon.planner.step";

export interface PlanDraft {
  /** Services chosen so far (built-in and the office's own). */
  services: number;
  /** The planner step to reopen, e.g. "schedule". */
  step: string;
}

export function readPlanDraft(): PlanDraft | null {
  try {
    const raw = sessionStorage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return null;
    const plan = JSON.parse(raw) as { services?: Record<string, unknown>; customServices?: unknown[] };
    const builtIn = Object.values(plan.services ?? {}).filter((chosen) => chosen === true).length;
    const custom = Array.isArray(plan.customServices) ? plan.customServices.length : 0;
    const services = builtIn + custom;
    if (services === 0) return null;
    const step = sessionStorage.getItem(PLAN_STEP_KEY) || "services";
    return { services, step };
  } catch {
    return null;
  }
}
