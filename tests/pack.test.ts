import { describe, expect, it } from "vitest";
import { daysLeft, lookupRule, runTool, toolsFor } from "@/core/pack";
import { PACKS } from "@/packs";
import { fssaiPack } from "@/packs/fssai";
import { tierFor } from "@/packs/fssai/rules";

const c = fssaiPack.cases[0];
const tool = (name: string, args: Record<string, string> = {}) => runTool(fssaiPack, c, { tool: name, args });

describe("shared tools", () => {
  it("reads a document and names the available ones when the id is wrong", () => {
    expect(tool("read_document", { doc_id: "rent" })).toContain("Ramesh Kumar");
    expect(tool("read_document", { doc_id: "nope" })).toContain("Available: aadhaar");
  });
  it("finds the address mismatch and says which parts differ", () => {
    const r = tool("check_match", { field: "Premises address", doc_id: "rent" });
    expect(r.startsWith("MISMATCH")).toBe(true);
    expect(r).toContain("14");
    expect(r).toContain("452001");
  });
  it("confirms a match", () => {
    expect(tool("check_match", { field: "Applicant name", doc_id: "aadhaar" }).startsWith("MATCH")).toBe(true);
  });
  it("does not crash on unknown tools or fields", () => {
    expect(tool("delete_everything")).toContain("Unknown tool");
    expect(tool("check_match", { field: "Nope", doc_id: "rent" })).toContain("No application field");
  });
});

describe("rules lookup", () => {
  it("returns the rule with its id, basis and source", () => {
    const r = lookupRule(fssaiPack, "kind of business manufacturer or retailer");
    expect(r).toContain("[R3, official]");
    expect(r).toContain("Source:");
  });
  it("says so when no rule matches, instead of guessing", () => {
    expect(lookupRule(fssaiPack, "zebra import quotas")).toContain("Do not invent one");
  });
});

describe("FSSAI tier arithmetic", () => {
  it.each([
    [4_00_000, 15, "Registration"],
    [12_00_000, 100, "Registration"],
    [12_00_001, 15, "State Licence"],
    [4_00_000, 101, "State Licence"],
    [25_00_00_000, 50, "Central Licence"],
    [4_00_000, 2500, "Central Licence"],
  ])("turnover %i, %i kg/day -> %s", (turnover, kg, tier) => {
    expect(tierFor(turnover, kg)).toContain(tier);
  });
  it("check_tier reads the application", () => {
    expect(tool("check_tier")).toContain("Registration (Form A)");
  });
});

describe("deadline", () => {
  it("counts down from the pack's reply window", () => {
    expect(daysLeft(fssaiPack, "2026-12-01", new Date("2026-12-11T00:00:00Z"))).toBe(20);
    expect(daysLeft(fssaiPack, "2026-12-01", new Date("2027-01-05T00:00:00Z"))).toBeLessThan(0);
  });
});

describe("every pack is well-formed", () => {
  it.each(PACKS.map((p) => [p.id, p] as const))("%s", (_id, p) => {
    expect(new Set(p.rules.map((r) => r.id)).size).toBe(p.rules.length);
    expect(new Set(toolsFor(p).map((t) => t.name)).size).toBe(toolsFor(p).length);
    for (const r of p.rules) expect(r.source.length).toBeGreaterThan(5);
    for (const cf of p.cases) {
      expect(cf.packId).toBe(p.id);
      const script = p.scripts[cf.id];
      if (!script) continue;
      // A saved run may only use tools and documents that exist.
      const docIds = new Set([...cf.documents, ...(cf.hints || []).flatMap((h) => (h.addDoc ? [h.addDoc] : []))].map((d) => d.id));
      for (const play of Object.values(script.plays))
        for (const t of play.turns) {
          if ("actions" in t) for (const a of t.actions) expect(toolsFor(p).some((x) => x.name === a.tool)).toBe(true);
          if ("final" in t) for (const id of t.final.attach) expect(docIds.has(id)).toBe(true);
        }
    }
  });
});
