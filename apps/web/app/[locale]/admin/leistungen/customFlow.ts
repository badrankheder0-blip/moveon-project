/**
 * A custom service's booking steps, as the Services screen edits them.
 *
 * Each flow entry is one step of the booking planner (lib/booking/catalog.ts,
 * `customStepId`): its blocks first — "address", where the service happens,
 * and "access", floor, lift, parking and notes there — then its questions.
 * The rules below are the ones the API's publisher enforces
 * (apps/api/src/modules/services/services.publisher.ts, `checkFlow`), drawn
 * here so the office sees them before it presses "Save & publish".
 */

export type StepBlock = "address" | "access";

export const STEP_BLOCKS: StepBlock[] = ["address", "access"];

interface StepLike {
  id: string;
  blocks?: StepBlock[];
  questions?: unknown[];
}

/** A new step's id: "s" and eight random letters or digits, as the publisher expects. */
export function newStepId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "")
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `s${random.slice(0, 8)}`;
}

export const hasBlock = (step: StepLike, block: StepBlock) => step.blocks?.includes(block) ?? false;

/**
 * Turns a block on or off for one step. A service asks for its place and its
 * access once, so turning a block on takes it off every other step.
 */
export function toggleBlock<S extends StepLike>(flow: S[], id: string, block: StepBlock): S[] {
  const on = !flow.some((step) => step.id === id && hasBlock(step, block));
  return flow.map((step) => {
    const others = (step.blocks ?? []).filter((entry) => entry !== block);
    const blocks = step.id === id && on ? STEP_BLOCKS.filter((entry) => entry === block || others.includes(entry)) : others;
    const next = { ...step };
    if (blocks.length) next.blocks = blocks;
    else delete next.blocks;
    return next;
  });
}

export interface FlowProblems {
  /** Steps with no block and no question: a blank screen for the customer. */
  empty: Set<string>;
  /** The step whose access block comes before the address block, if one does. */
  accessFirst: string | null;
}

export function flowProblems(flow: StepLike[]): FlowProblems {
  const empty = new Set(flow.filter((step) => !step.blocks?.length && !step.questions?.length).map((step) => step.id));
  const address = flow.findIndex((step) => hasBlock(step, "address"));
  const access = flow.findIndex((step) => hasBlock(step, "access"));
  return { empty, accessFirst: address >= 0 && access >= 0 && access < address ? flow[access]!.id : null };
}
