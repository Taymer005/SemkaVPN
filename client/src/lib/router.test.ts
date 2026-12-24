import { describe, expect, it } from "vitest";
import { getRouterBase } from "./router";

describe("GitHub Pages router base", () => {
  it("removes the trailing slash required by wouter route matching", () => {
    expect(getRouterBase("/SemkaVPN/")).toBe("/SemkaVPN");
    expect(getRouterBase("/SemkaVPN")).toBe("/SemkaVPN");
  });

  it("keeps the root deployment unchanged", () => {
    expect(getRouterBase("/")).toBe("");
    expect(getRouterBase("")).toBe("");
  });
});
