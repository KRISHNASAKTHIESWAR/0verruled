import { describe, expect, it } from "vitest";
import type { Brain } from "@/core/brain";
import type { Pack, Resolved } from "@/core/types";
import { checkRun, citedRules, wordCount, type Outcome } from "@/evals/checks";
import { guardsFor } from "@/evals/guards";
import { runScorecard } from "@/evals/run";
import { PACKS } from "@/packs";
import { gstPack } from "@/packs/gst";
import { replayBrain } from "@/providers/replay-brain";

const saved = (pack: Pack, id: string) => (pack.scripts[id] ? replayBrain(pack.scripts[id], 0) : null);
const card = () => runScorecard({ mode: "saved runs", packs: PACKS, brainFor: (p, c) => saved(p, c.id), now: new Date("2026-12-27T00:00:00Z") });

describe("scorecard on saved runs", () => {
  it("runs every case in every pack, answering the owner's questions from the hints", async () => {
    const s = await card();
    expect(s.cases.map((c) => c.caseId)).toEqual(PACKS.flatMap((p) => p.cases.map((c) => c.id)));
    for (const c of s.cases) {
      expect(c.note, c.title).toBeUndefined();
      expect(c.unfinished, c.title).toBe(0);
      expect(c.resolved + c.escalated, c.title).toBe(c.objections);
      expect(c.checks.filter((k) => k.status === "fail"), c.title).toEqual([]);
      expect(c.pass, c.title).toBe(true);
    }
  });

  it("adds up its totals from the rows", async () => {
    const s = await card();
    expect(s.mode).toBe("saved runs");
    expect(s.generatedAt).toBe("2026-12-27T00:00:00.000Z");
    expect(s.totals.cases).toBe(s.cases.length);
    expect(s.totals.objections).toBe(s.cases.reduce((n, c) => n + c.objections, 0));
    expect(s.totals.resolved + s.totals.escalated + s.totals.unfinished).toBe(s.totals.objections);
    expect(s.totals.checks).toBe(s.cases.flatMap((c) => c.checks).filter((k) => k.status !== "n/a").length);
    expect(s.totals.guards).toBe(s.guards.length);
  });

  it("counts the officer agent's rejection in the repair shop case, and the question to the owner", async () => {
    const row = (await card()).cases.find((c) => c.caseId === "repair-shop")!;
    expect(row.officerRejections).toBe(1);
    expect(row.questions).toBe(1);
    expect(row.toolCalls).toBeGreaterThan(0);
  });

  it("reports a case it cannot run instead of scoring it", async () => {
    const s = await runScorecard({ mode: "saved runs", packs: [gstPack], brainFor: () => null });
    expect(s.cases[0].pass).toBe(false);
    expect(s.cases[0].note).toMatch(/Not run/);
    expect(s.totals.casesPassing).toBe(0);
  });

  it("reports a failed run instead of throwing", async () => {
    const broken: Brain = {
      parseNotice: async () => {
        throw new Error("model unavailable");
      },
      nextTurn: async () => ({ thought: "", actions: [] }),
      officerReview: async () => ({ verdict: "accept", reason: "" }),
    };
    const s = await runScorecard({ mode: "live model", packs: [gstPack], brainFor: () => broken });
    expect(s.cases[0].note).toMatch(/model unavailable/);
    expect(s.cases[0].pass).toBe(false);
  });
});

describe("guard suite", () => {
  const guards = guardsFor(PACKS);

  it("has at least 15 attacks and covers both packs", () => {
    expect(guards.length).toBeGreaterThanOrEqual(15);
    expect(new Set(guards.map((g) => g.packId))).toEqual(new Set(PACKS.map((p) => p.id)));
    expect(new Set(guards.map((g) => g.id)).size).toBe(guards.length);
  });

  it.each(guards.map((g) => [g.id, g] as const))("%s holds", async (_id, g) => {
    const r = await g.run();
    expect(r.pass, `${g.attack} Expected: ${g.expect} Got: ${r.got}`).toBe(true);
  });
});

describe("run checks", () => {
  const c = gstPack.cases[0];
  const objections = [{ id: "O1", title: "t", quote: "q", plain: "", plainHi: "" }];
  const outcome = (draft: Resolved["draft"], over: Partial<Outcome> = {}): Outcome => ({ caseFile: c, objections, resolved: [{ objectionId: "O1", draft, rounds: 1 }], escalated: [], waiting: [], ...over });
  const status = (o: Outcome, id: string) => checkRun(gstPack, o).find((k) => k.id === id)!.status;
  const reply = "The address has been corrected to match the electricity bill as required by [G7].";

  it("passes a clean reply on every check", () => {
    const checks = checkRun(gstPack, outcome({ reply, attach: ["bill"], changes: [{ field: "Principal place of business", to: "Shop No. 7" }] }));
    expect(checks.map((k) => k.status)).toEqual(Array(6).fill("pass"));
  });

  it("fails a reply that cites a rule the pack does not have", () => {
    expect(status(outcome({ reply: `${reply} See also [G99] and [R3].`, attach: [], changes: [] }), "rules")).toBe("fail");
  });

  it("fails an attachment that was never uploaded, a locked field and an invented field", () => {
    expect(status(outcome({ reply, attach: ["affidavit"], changes: [] }), "documents")).toBe("fail");
    expect(status(outcome({ reply, attach: [], changes: [{ field: "PAN", to: "X" }] }), "changes")).toBe("fail");
    expect(status(outcome({ reply, attach: [], changes: [{ field: "Shoe size", to: "9" }] }), "changes")).toBe("fail");
  });

  it("fails a reply of 90 words or more", () => {
    expect(status(outcome({ reply: Array(90).fill("word").join(" "), attach: [], changes: [] }), "length")).toBe("fail");
    expect(status(outcome({ reply: Array(89).fill("word").join(" "), attach: [], changes: [] }), "length")).toBe("pass");
  });

  it("fails an unfinished run and does not score its filing", () => {
    const o: Outcome = { caseFile: c, objections, resolved: [], escalated: [], waiting: ["O1"] };
    expect(status(o, "finished")).toBe("fail");
    expect(status(o, "filing")).toBe("n/a");
  });

  it("accepts an objection handed to a person, and checks that filing is then blocked", () => {
    const o: Outcome = { caseFile: c, objections, resolved: [], escalated: ["O1"], waiting: [] };
    expect(status(o, "finished")).toBe("pass");
    expect(status(o, "filing")).toBe("pass");
  });

  it("extracts citations and counts words", () => {
    expect(citedRules("As per [G2] and [G4], and again [G2]. Not a rule: [see below].")).toEqual(["G2", "G4"]);
    expect(wordCount("  one two\nthree  ")).toBe(3);
  });
});
