import { describe, expect, it } from "vitest";
import { describePoolError } from "./vless-status";

describe("VLESS pool status messages", () => {
  it("explains an empty authorized input set even when the snapshot is stale", () => {
    expect(describePoolError("no_eligible_inputs", true)).toBe(
      "No server source with the required operator authorization is configured. The SemkaVPN subscription is empty.",
    );
  });

  it("distinguishes a failed verification quality gate", () => {
    expect(describePoolError("verification_quality_gate_failed", false)).toContain(
      "minimum real Xray verification threshold",
    );
  });

  it("distinguishes a failed retention gate", () => {
    expect(describePoolError("previous_pool_retention_gate_failed", false)).toContain(
      "safe pool-retention threshold",
    );
  });

  it("reports a refresh failure", () => {
    expect(describePoolError("refresh_failed", false)).toContain("latest pool refresh failed");
  });

  it("uses the stale snapshot message when no more specific error exists", () => {
    expect(describePoolError(null, true)).toContain("snapshot is not current");
  });

  it("uses a generic message for unknown error codes", () => {
    expect(describePoolError("unexpected_code", false)).toBe("The pool reported a refresh issue.");
  });

  it("does not display an error for a healthy empty status", () => {
    expect(describePoolError(null, false)).toBeNull();
  });
});
