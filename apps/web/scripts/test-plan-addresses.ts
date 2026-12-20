// From apps/api: TSX_TSCONFIG_PATH=../web/tsconfig.json node --import tsx ../web/scripts/test-plan-addresses.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  INITIAL_PLAN, LOCATED_SERVICES, customLocationKeys, jobsFor, planReducer, restorePlan,
  scheduleTasks, toggleCustomLocation, toggleServiceLocation, validateStep,
} from "../lib/booking/plan";

const privatePlan = planReducer(INITIAL_PLAN, { type: "patch", patch: { customerType: "private" } });
const addresses = {
  first: { text: "QA Weg 1, 50667 Köln", manual: true, served: false },
  second: { text: "QA Weg 2, 50667 Köln", served: true },
};

for (const service of LOCATED_SERVICES) {
  test(`${service} replaces an empty default with the first real address`, () => {
    const plan = { ...privatePlan, services: { ...privatePlan.services, [service]: true }, addresses };
    const error = (p: typeof privatePlan) => validateStep(p, "address", { signedIn: false })[`locations.${service}`];
    assert.equal(error(plan), "plan.error.locations");
    const select = (p: typeof privatePlan, key: string, on = true) =>
      planReducer(p, { type: "patch", patch: toggleServiceLocation(p, service, key, on) });
    const first = select(plan, "first");
    assert.deepEqual(first.locations[service], ["first"]);
    assert.equal(error(first), undefined);
    assert.deepEqual(jobsFor(first, service).map((job) => job.addressKey), ["first"]);
    assert.deepEqual(select(first, "first", false).locations[service], ["first"]);
    assert.deepEqual(scheduleTasks(select(first, "second")).map((task) => task.addressKey), ["first", "second"]);
    const restored = restorePlan({ ...plan, locations: { [service]: ["service", "first"] } });
    assert.equal(error(restored), undefined);
    assert.deepEqual(scheduleTasks(restored).map((task) => task.addressKey), ["first"]);
  });
}

test("a custom service can select an existing address without retaining the empty default", () => {
  const plan = { ...privatePlan, customServices: ["qa"], addresses };
  const selected = planReducer(plan, { type: "patch", patch: toggleCustomLocation(plan, "qa", "first", true) });
  assert.deepEqual(selected.customLocations.qa, ["first"]);
  assert.deepEqual(customLocationKeys(selected, "qa"), ["first"]);
  assert.deepEqual(validateStep(selected, "address", { signedIn: false }), {});
});
