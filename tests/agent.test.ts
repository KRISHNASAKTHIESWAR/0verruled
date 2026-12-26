import { describe, expect, it } from "vitest";
import { ruleCheck, run, MAX_ROUNDS } from "@/core/agent";
import type { Brain } from "@/core/brain";
import { runRequestSchema } from "@/core/schema";
import type { CaseFile, Ev, Resolved, RunRequest } from "@/core/types";
import { fssaiPack } from "@/packs/fssai";
import { replayBrain } from "@/providers/replay-brain";

const pickle = () => structuredClone(fssaiPack.cases[0]) as CaseFile;

async function collect(brain: Brain, req: RunRequest): Promise<Ev[]> {
  const events: Ev[] = [];
  await run(brain, fssaiPack, req, (e) => events.push(e));
  return events;
}
const resolvedOf = (events: Ev[]): Resolved[] =>
  events.flatMap((e) => (e.type === "resolved" ? [{ objectionId: e.objectionId, draft: e.draft, rounds: e.rounds }] : []));

describe("agent loop on the saved pickle case", () => {
  it("stops to ask the owner, then resolves every objection once answered", async () => {
    const c = pickle();
    const script = fssaiPack.scripts[c.id];

    const first = await collect(replayBrain(script, 0), { caseFile: c });
    const objections = first.flatMap((e) => (e.type === "objections" ? e.items : []));
    expect(objections).toHaveLength(3);
    expect(resolvedOf(first).map((r) => r.objectionId)).toEqual(["O1", "O3"]);

    const question = first.find((e) => e.type === "question");
    expect(question).toMatchObject({ objectionId: "O2" });

    // The owner answers and uploads the letter.
    const hint = c.hints![0];
    c.documents.push(hint.addDoc!);
    const second = await collect(replayBrain(script, 0), {
      caseFile: c,
      objections,
      resolved: resolvedOf(first),
      answers: [{ objectionId: "O2", question: (question as { question: string }).question, answer: hint.answer }],
    });
    expect(resolvedOf(second).map((r) => r.objectionId)).toEqual(["O2"]);
    expect(second.some((e) => e.type === "escalated")).toBe(false);
  });

  it("makes the agent redraft when the officer rejects", async () => {
    const c = pickle();
    const events = await collect(replayBrain(fssaiPack.scripts[c.id], 0), { caseFile: c });
    const o1 = events.filter((e) => "objectionId" in e && e.objectionId === "O1");
    const verdicts = o1.flatMap((e) => (e.type === "officer" ? [e.verdict.verdict] : []));
    expect(verdicts).toEqual(["reject", "accept"]);
    expect(resolvedOf(events).find((r) => r.objectionId === "O1")?.rounds).toBe(2);
  });

  it("hands over to a person when the officer never accepts", async () => {
    const stubborn: Brain = {
      parseNotice: async () => [{ id: "O1", title: "t", quote: "q", plain: "p", plainHi: "p" }],
      nextTurn: async () => ({ thought: "try again", final: { reply: "A reply that is long enough to pass the length check.", attach: [], changes: [] } }),
      officerReview: async () => ({ verdict: "reject", reason: "Still not good enough." }),
    };
    const events = await collect(stubborn, { caseFile: pickle() });
    expect(events.filter((e) => e.type === "draft")).toHaveLength(MAX_ROUNDS);
    expect(events.some((e) => e.type === "escalated")).toBe(true);
    expect(events.some((e) => e.type === "resolved")).toBe(false);
  });

  it("stops a model that only ever calls tools", async () => {
    const looping: Brain = {
      parseNotice: async () => [{ id: "O1", title: "t", quote: "q", plain: "p", plainHi: "p" }],
      nextTurn: async () => ({ thought: "look again", actions: [{ tool: "lookup_rule", args: { topic: "address" } }] }),
      officerReview: async () => ({ verdict: "accept", reason: "" }),
    };
    const events = await collect(looping, { caseFile: pickle() });
    expect(events.at(-2)?.type).toBe("escalated");
    expect(events.at(-1)?.type).toBe("done");
  });
});

describe("rule check: what the model cannot talk its way past", () => {
  const c = pickle();
  const ok = "The address is corrected to match the attached rent agreement.";
  it("accepts a well-formed draft", () => {
    expect(ruleCheck(fssaiPack, c, { reply: ok, attach: ["rent"], changes: [{ field: "Premises address", to: "x" }] })).toBeNull();
  });
  it("rejects a document that was never uploaded", () => {
    expect(ruleCheck(fssaiPack, c, { reply: ok, attach: ["noc"], changes: [] })?.reason).toMatch(/not uploaded: noc/);
  });
  it("rejects a correction to a field that does not exist", () => {
    expect(ruleCheck(fssaiPack, c, { reply: ok, attach: [], changes: [{ field: "Shoe size", to: "9" }] })?.verdict).toBe("reject");
  });
  it("rejects an empty reply", () => {
    expect(ruleCheck(fssaiPack, c, { reply: " ", attach: [], changes: [] })?.verdict).toBe("reject");
  });
});

describe("request validation", () => {
  it("accepts every built-in case", () => {
    for (const c of fssaiPack.cases) expect(runRequestSchema.safeParse({ caseFile: c }).success).toBe(true);
  });
  it("rejects an oversized notice and a missing pack", () => {
    expect(runRequestSchema.safeParse({ caseFile: { ...pickle(), notice: "x".repeat(5000) } }).success).toBe(false);
    expect(runRequestSchema.safeParse({ caseFile: { ...pickle(), packId: undefined } }).success).toBe(false);
  });
});
