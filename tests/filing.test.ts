import { beforeAll, describe, expect, it } from "vitest";
import { run } from "@/core/agent";
import { applyStep, buildFilingPlan, openPortal, verifyFiling } from "@/core/filing";
import type { CaseFile, Ev, Objection, Resolved } from "@/core/types";
import { fssaiPack } from "@/packs/fssai";
import { replayBrain } from "@/providers/replay-brain";

let c: CaseFile;
let objections: Objection[];
let resolved: Resolved[];

// Resolve the sample case through the real loop, so the plan is built from real agent output.
beforeAll(async () => {
  c = structuredClone(fssaiPack.cases[0]);
  const hint = c.hints![0];
  c.documents.push(hint.addDoc!);
  const events: Ev[] = [];
  await run(replayBrain(fssaiPack.scripts[c.id], 0), fssaiPack, { caseFile: c, answers: [{ objectionId: "O2", question: "q", answer: hint.answer }] }, (e) => events.push(e));
  objections = events.flatMap((e) => (e.type === "objections" ? e.items : []));
  resolved = events.flatMap((e) => (e.type === "resolved" ? [{ objectionId: e.objectionId, draft: e.draft, rounds: e.rounds }] : []));
  expect(resolved).toHaveLength(3);
});

describe("filing plan", () => {
  it("corrects fields first, then answers each query in order with its documents", () => {
    const plan = buildFilingPlan(c, objections, resolved);
    expect(plan.filter((s) => s.kind === "field").map((s) => s.kind === "field" && s.field)).toEqual(["Kind of Business", "Premises address"]);
    const firstReply = plan.findIndex((s) => s.kind === "reply");
    expect(plan.slice(0, firstReply).every((s) => s.kind === "field")).toBe(true);
    expect(plan.filter((s) => s.kind === "reply").map((s) => s.kind === "reply" && s.objectionId)).toEqual(["O1", "O2", "O3"]);
    expect(plan.filter((s) => s.kind === "attach" && s.objectionId === "O2").map((s) => s.kind === "attach" && s.docId)).toEqual(["rent", "noc", "aadhaar"]);
  });

  it("refuses to file while any objection is unresolved", () => {
    expect(() => buildFilingPlan(c, objections, resolved.slice(0, 2))).toThrow(/not resolved/);
  });
});

describe("read-back check", () => {
  const filled = () => buildFilingPlan(c, objections, resolved).reduce(applyStep, openPortal(c, objections));

  it("passes when the portal holds exactly what was accepted", () => {
    expect(verifyFiling(c, objections, resolved, filled())).toEqual([]);
  });
  it("fails on an untouched portal", () => {
    expect(verifyFiling(c, objections, resolved, openPortal(c, objections)).length).toBeGreaterThan(3);
  });
  it("catches an edited answer, a wrong field, and a missing or extra document", () => {
    const s = filled();
    s.replies.O1 += " Please approve quickly.";
    s.fields["Premises address"] = "House No. 14";
    s.attachments.O2 = ["rent"];
    s.attachments.O3 = [...s.attachments.O3, "declaration"];
    const problems = verifyFiling(c, objections, resolved, s).join(" | ");
    expect(problems).toMatch(/answer to O1/);
    expect(problems).toMatch(/Premises address/);
    expect(problems).toMatch(/O2 is missing: noc, aadhaar/);
    expect(problems).toMatch(/O3 has documents that were not accepted: declaration/);
  });
  it("attaching the same document twice changes nothing", () => {
    const s = filled();
    expect(applyStep(s, { kind: "attach", objectionId: "O1", docId: "declaration" })).toBe(s);
  });
});
