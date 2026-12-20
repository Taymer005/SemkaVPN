import { describe, expect, it } from "vitest";
import { validateTonAddress } from "./ton";

const wallet = "UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx";

describe("TON wallet address validation", () => {
  it("accepts the supplied mainnet non-bounceable UQ address", () => {
    expect(validateTonAddress(wallet)).toEqual({ valid: true, network: "mainnet", bounceable: false });
  });
  it("rejects a checksum mutation", () => {
    const mutated = `${wallet.slice(0, -1)}${wallet.endsWith("x") ? "y" : "x"}`;
    expect(validateTonAddress(mutated).valid).toBe(false);
  });
});
