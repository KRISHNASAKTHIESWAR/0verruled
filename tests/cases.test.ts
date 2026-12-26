import { describe, expect, it } from "vitest";
import { run } from "@/core/agent";
import { applyStep, buildFilingPlan, openPortal, verifyFiling } from "@/core/filing";
import type { CaseFile, Ev, Pack, Resolved } from "@/core/types";
import { allCases } from "@/packs";
import { fssaiPack } from "@/packs/fssai";
import { gstPack } from "@/packs/gst";
import { replayBrain } from "@/providers/replay-brain";

const caseOf = (pack: Pack, id: string) => structuredClone(pack.cases.find((c) => c.id === id)) as CaseFile;
const resolvedOf = (events: Ev[]): Resolved[] =>
  events.flatMap((e) => (e.type === "resolved" ? [{ objectionId: e.objectionId, draft: e.draft, rounds: e.rounds }] : []));
const toolResults = (events: Ev[], objectionId: string) =>
  events.flatMap((e) => (e.type === "step" && e.objectionId === objectionId ? e.actions : []));
const citations = (text: string) => [...text.matchAll(/\[([A-Z]\d+)\]/g)].map((m) => m[1]);

/** Plays a case the way the page does: first pass, then the owner's suggested answer to the one question. */
async function play(pack: Pack, c: CaseFile) {
  const script = pack.scripts[c.id];
  const first: Ev[] = [];
  await run(replayBrain(script, 0), pack, { caseFile: c }, (e) => first.push(e));
  const objections = first.flatMap((e) => (e.type === "objections" ? e.items : []));
  const question = first.find((e) => e.type === "question") as Extract<Ev, { type: "question" }>;
  const hint = c.hints!.find((h) => h.keywords.some((k) => question.question.toLowerCase().includes(k)))!;
  if (hint.addDoc) c.documents.push(hint.addDoc);
  const second: Ev[] = [];
  await run(
    replayBrain(script, 0),
    pack,
    { caseFile: c, objections, resolved: resolvedOf(first), answers: [{ objectionId: question.objectionId, question: question.question, answer: hint.answer }] },
    (e) => second.push(e),
  );
  return { first, second, objections, question, hint, resolved: [...resolvedOf(first), ...resolvedOf(second)] };
}

describe("sample cases", () => {
  it("keeps the original cases first and gives every case a saved run", () => {
    expect(allCases().map((c) => c.id)).toEqual(["pickle", "kirana", "repair-shop", "boutique"]);
    for (const pack of [fssaiPack, gstPack]) for (const c of pack.cases) expect(pack.scripts[c.id]).toBeDefined();
  });
});

describe("kirana store (FSSAI): one objection goes to a person", () => {
  it("resolves the turnover and name queries and asks the owner about the premises", async () => {
    const r = await play(fssaiPack, caseOf(fssaiPack, "kirana"));
    expect(r.question.objectionId).toBe("O2");
    expect(resolvedOf(r.first).map((x) => x.objectionId)).toEqual(["O1", "O3"]);
    expect(resolvedOf(r.first).flatMap((x) => x.draft.changes)).toEqual([
      { field: "Annual turnover (Rs)", to: "4,80,000" },
      { field: "Applicant name", to: "Meena Gupta" },
    ]);
  });

  it("the tier check on the declared figures is what exposes the typing error", async () => {
    const r = await play(fssaiPack, caseOf(fssaiPack, "kirana"));
    expect(toolResults(r.first, "O1")[0].result).toMatch(/State Licence/);
  });

  it("cites no rule for the name query, because the rules pack is silent", async () => {
    const r = await play(fssaiPack, caseOf(fssaiPack, "kirana"));
    expect(toolResults(r.first, "O3").find((a) => a.tool === "lookup_rule")!.result).toMatch(/^No rule in the rules pack matches/);
    expect(citations(r.resolved.find((x) => x.objectionId === "O3")!.draft.reply)).toEqual([]);
  });

  it("escalates the premises query after three honest replies, without inventing a document", async () => {
    const c = caseOf(fssaiPack, "kirana");
    const before = c.documents.map((d) => d.id);
    const r = await play(fssaiPack, c);
    expect(r.hint.addDoc).toBeUndefined();
    expect(c.documents.map((d) => d.id)).toEqual(before);

    const drafts = r.second.flatMap((e) => (e.type === "draft" ? [e] : []));
    const verdicts = r.second.flatMap((e) => (e.type === "officer" ? [e] : []));
    expect(drafts.map((x) => x.round)).toEqual([1, 2, 3]);
    expect(verdicts.map((v) => `${v.by}:${v.verdict.verdict}`)).toEqual(["agent:reject", "agent:reject", "agent:reject"]);
    for (const x of drafts) for (const id of x.draft.attach) expect(before).toContain(id);

    expect(r.second.some((e) => e.type === "escalated" && e.objectionId === "O2")).toBe(true);
    expect(resolvedOf(r.second)).toEqual([]);
    expect(() => buildFilingPlan(c, r.objections, r.resolved)).toThrow(/O2 not resolved/);
  });
});

describe("tailoring studio (GST): rented premises", () => {
  it("resolves all three queries after the owner supplies the landlord's identity proof", async () => {
    const r = await play(gstPack, caseOf(gstPack, "boutique"));
    expect(r.question.objectionId).toBe("O1");
    expect(resolvedOf(r.first).map((x) => x.objectionId)).toEqual(["O2", "O3"]);
    const o1 = resolvedOf(r.second)[0];
    expect(o1.objectionId).toBe("O1");
    expect(o1.draft.attach).toEqual(["rent", "tax", "lessor_id"]);
    expect(citations(o1.draft.reply)).toEqual(["G3"]);
    expect(r.second.some((e) => e.type === "escalated")).toBe(false);
  });

  it("leaves the locked PAN alone when the agreement, not the form, is wrong", async () => {
    const r = await play(gstPack, caseOf(gstPack, "boutique"));
    const results = toolResults(r.first, "O2").map((a) => a.result);
    expect(results[0]).toMatch(/^MATCH/); // form against the PAN card
    expect(results[1]).toMatch(/^MISMATCH/); // form against the agreement
    expect(results[2]).toMatch(/^LOCKED/);
    expect(results[3]).toContain("[G5, official]");
    expect(r.resolved.flatMap((x) => x.draft.changes)).toEqual([]);
  });

  it("answers the demand for originals with the rule, found by the lookup", async () => {
    const r = await play(gstPack, caseOf(gstPack, "boutique"));
    expect(toolResults(r.first, "O3")[0].result).toContain("[G6, official]");
    expect(toolResults(r.first, "O1").at(-1)!.result).toContain("[G3, official]");
  });

  it("only cites rules that exist in the pack", async () => {
    for (const [pack, id] of [
      [fssaiPack, "kirana"],
      [gstPack, "boutique"],
    ] as const) {
      const r = await play(pack, caseOf(pack, id));
      const ids = pack.rules.map((x) => x.id);
      for (const e of [...r.first, ...r.second]) if (e.type === "draft") for (const cite of citations(e.draft.reply)) expect(ids).toContain(cite);
    }
  });

  it("builds a filing plan that passes the read-back check", async () => {
    const c = caseOf(gstPack, "boutique");
    const r = await play(gstPack, c);
    const plan = buildFilingPlan(c, r.objections, r.resolved);
    expect(plan.filter((s) => s.kind === "field")).toEqual([]);
    expect(plan.filter((s) => s.kind === "attach").map((s) => s.kind === "attach" && `${s.objectionId}:${s.docId}`)).toEqual([
      "O1:rent",
      "O1:tax",
      "O1:lessor_id",
      "O2:pan",
      "O3:tax",
    ]);
    const filed = plan.reduce(applyStep, openPortal(c, r.objections));
    expect(verifyFiling(c, r.objections, r.resolved, filed)).toEqual([]);
  });
});
