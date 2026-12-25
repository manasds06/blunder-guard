import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ALERT_LOGIT } from "@/lib/coach/risk";
import { duskOf, lightOf } from "./light";

describe("daylight", () => {
  it("never brightens as the risk rises", () => {
    let last = 0;
    for (let z = -9; z < 3; z += 0.05) {
      assert.ok(duskOf(z) >= last && duskOf(z) <= 1);
      last = duskOf(z);
    }
  });
  it("is low exactly when the app warns about the turn", () => {
    for (const [z, low] of [[ALERT_LOGIT, false], [ALERT_LOGIT + 0.002, true], [-9, false], [3, true]] as const) {
      assert.equal(lightOf(z) === "low", low);
      assert.equal(duskOf(z) > 0.8, low);
    }
  });
});
