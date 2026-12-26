import { describe, expect, it } from "vitest";
import { ruleCheck, run } from "@/core/agent";
import { buildFilingPlan } from "@/core/filing";
import { daysLeft, lookupRule, runTool } from "@/core/pack";
import type { CaseFile, Ev, Resolved } from "@/core/types";
import { getPack } from "@/packs";
import { gstPack } from "@/packs/gst";
import { replayBrain } from "@/providers/replay-brain";

const shop = () => structuredClone(gstPack.cases[0]) as CaseFile;
const resolvedOf = (events: Ev[]): Resolved[] =>
  events.flatMap((e) => (e.type === "resolved" ? [{ objectionId: e.objectionId, draft: e.draft, rounds: e.rounds }] : []));

describe("GST pack", () => {
  it("is registered", () => {
    expect(getPack("gst")).toBe(gstPack);
  });

  it("resolves the repair shop case, including the officer's rejection and the owner's answer", async () => {
    const c = shop();
    const script = gstPack.scripts[c.id];
    const first: Ev[] = [];
    await run(replayBrain(script, 0), gstPack, { caseFile: c }, (e) => first.push(e));
    const objections = first.flatMap((e) => (e.type === "objections" ? e.items : []));
    const question = first.find((e) => e.type === "question") as Extract<Ev, { type: "question" }>;
    expect(question.objectionId).toBe("O2");
    expect(resolvedOf(first).map((r) => r.objectionId)).toEqual(["O1", "O3"]);

    const hint = c.hints![0];
    c.documents.push(hint.addDoc!);
    const second: Ev[] = [];
    await run(
      replayBrain(script, 0),
      gstPack,
      { caseFile: c, objections, resolved: resolvedOf(first), answers: [{ objectionId: "O2", question: question.question, answer: hint.answer }] },
      (e) => second.push(e),
    );
    const o2 = resolvedOf(second)[0];
    expect(o2.rounds).toBe(2); // rejected once for the missing identity proof
    expect(o2.draft.attach).toEqual(["consent", "abdul_id", "bill"]);

    const plan = buildFilingPlan(c, objections, [...resolvedOf(first), o2]);
    expect(plan.filter((s) => s.kind === "field").map((s) => s.kind === "field" && s.field)).toEqual(["Principal place of business", "Nature of possession"]);
  });

  it("answers the improper query by citing the instruction, without attaching the demanded papers", async () => {
    const c = shop();
    const events: Ev[] = [];
    await run(replayBrain(gstPack.scripts[c.id], 0), gstPack, { caseFile: c }, (e) => events.push(e));
    const o3 = resolvedOf(events).find((r) => r.objectionId === "O3")!;
    expect(o3.draft.reply).toMatch(/\[G4\]/);
    expect(o3.draft.attach).not.toContain("pan");
  });

  it("finds the rule on what officers may not ask for", () => {
    expect(lookupRule(gstPack, "officer should not ask pan aadhaar photograph of owner")).toContain("[G4, official]");
  });
});

describe("locked fields", () => {
  const c = shop();
  it("the tool reports which fields a reply may correct", () => {
    expect(runTool(gstPack, c, { tool: "can_correct", args: { field: "PAN" } })).toMatch(/^LOCKED/);
    expect(runTool(gstPack, c, { tool: "can_correct", args: { field: "Nature of possession" } })).toMatch(/^ALLOWED/);
  });
  it("a draft that changes a locked field is rejected before the officer sees it", () => {
    const v = ruleCheck(gstPack, c, { reply: "The PAN is corrected as per the attached card.", attach: ["pan"], changes: [{ field: "PAN", to: "BBBPB1111B" }] });
    expect(v?.reason).toMatch(/cannot be changed in a reply: PAN/);
  });
});

describe("working-day deadline", () => {
  // Notice on Monday 7 Dec 2026: seven working days later is Wednesday 16 Dec.
  const left = (now: string) => daysLeft(gstPack, "2026-12-07", new Date(now));
  it("counts only Monday to Friday", () => {
    expect(left("2026-12-07T09:00:00Z")).toBe(7);
    expect(left("2026-12-11T09:00:00Z")).toBe(3); // Friday: Mon, Tue, Wed remain
    expect(left("2026-12-12T09:00:00Z")).toBe(3); // Saturday changes nothing
    expect(left("2026-12-16T09:00:00Z")).toBe(0); // due today
  });
  it("goes negative once overdue", () => {
    expect(left("2026-12-18T09:00:00Z")).toBe(-2);
  });
});
