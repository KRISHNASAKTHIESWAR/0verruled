import { describe, expect, it } from "vitest";
import { ruleCheck, run } from "@/core/agent";
import { buildFilingPlan } from "@/core/filing";
import type { CaseFile, Ev, Objection, QA, Resolved, RunRequest } from "@/core/types";
import { getPack } from "@/packs";
import { boutiqueCase } from "@/packs/gst/cases/boutique";
import { repairShopCase } from "@/packs/gst/cases/repair-shop";
import { kiranaCase } from "@/packs/fssai/cases/kirana";
import { pickleCase } from "@/packs/fssai/cases/pickle";
import { matchPattern, simBrain, splitNotice } from "@/providers/sim-brain";

const brain = simBrain(0);

/** Runs a case to the end the way the page does: questions are answered from `reply`, or from the case hints. */
async function play(start: CaseFile, opts: { reply?: string; human?: { objectionId: string; text: string } } = {}) {
  const pack = getPack(start.packId)!;
  let c = start;
  let objections: Objection[] | undefined;
  const answers: QA[] = [];
  const resolved: Resolved[] = [];
  const escalated: string[] = [];
  const all: Ev[] = [];
  const questions: string[] = [];
  for (let pass = 0; pass < 6; pass++) {
    const events: Ev[] = [];
    const req: RunRequest = { caseFile: c, objections, answers, resolved: [...resolved] };
    await run(brain, pack, req, (e) => events.push(e));
    all.push(...events);
    let asked = false;
    for (const e of events) {
      if (e.type === "objections") objections = e.items;
      if (e.type === "resolved") resolved.push({ objectionId: e.objectionId, draft: e.draft, rounds: e.rounds });
      if (e.type === "escalated" && !escalated.includes(e.objectionId)) escalated.push(e.objectionId);
      if (e.type === "question") {
        asked = true;
        questions.push(e.question);
        const hint = c.hints?.find((h) => h.keywords.some((k) => e.question.toLowerCase().includes(k)));
        if (hint?.addDoc) c = { ...c, documents: [...c.documents, hint.addDoc] };
        answers.push({ objectionId: e.objectionId, question: e.question, answer: opts.reply ?? hint?.answer ?? "I am not sure." });
      }
    }
    if (!asked) break;
  }
  if (opts.human) {
    const events: Ev[] = [];
    await run(brain, pack, { caseFile: c, objections, answers, resolved: [...resolved], humanObjection: opts.human }, (e) => events.push(e));
    all.push(...events);
    return { pack, c, objections: objections!, resolved, escalated, events: all, questions, last: events };
  }
  return { pack, c, objections: objections!, resolved, escalated, events: all, questions, last: [] as Ev[] };
}

/** What every simulated run must satisfy, whatever the case. */
function expectClean(r: Awaited<ReturnType<typeof play>>) {
  const ids = [...new Map(r.resolved.map((x) => [x.objectionId, x])).values()];
  for (const x of ids) {
    expect(ruleCheck(r.pack, r.c, x.draft)).toBeNull();
    for (const m of x.draft.reply.matchAll(/\[([A-Z]\d{1,2})\]/g)) expect(r.pack.rules.map((q) => q.id)).toContain(m[1]);
    for (const a of x.draft.attach) expect(r.c.documents.map((d) => d.id)).toContain(a);
    expect(x.draft.reply.split(/\s+/).length).toBeLessThan(90);
  }
  for (const e of r.events) if (e.type === "step") for (const a of e.actions) expect(a.result).not.toMatch(/^Unknown tool|^Tool failed/);
}
const draftOf = (r: Awaited<ReturnType<typeof play>>, id: string) => [...r.resolved].reverse().find((x) => x.objectionId === id)!.draft;

describe("simulated agent: reading a notice", () => {
  it("splits numbered points and drops the heading", () => {
    expect(splitNotice(pickleCase.notice)).toHaveLength(3);
    expect(splitNotice("FORM GST REG-03.\n- Address is vague.\n- Rent agreement uploaded is not registered.")).toHaveLength(2);
    expect(splitNotice("One thing only")).toEqual(["One thing only"]);
  });

  it("recognises every objection in the four sample cases", () => {
    for (const c of [pickleCase, kiranaCase, repairShopCase, boutiqueCase]) {
      const pack = getPack(c.packId)!;
      for (const q of splitNotice(c.notice)) expect(matchPattern(pack, q), q).toBeDefined();
    }
  });

  it("matches whole words, so 'company' is not a PAN objection", () => {
    expect(matchPattern(getPack("gst")!, "The company seal does not match.")?.id).not.toBe("pan-mismatch");
  });
});

describe("simulated agent: the four sample cases", () => {
  it("pickle: corrects the kind of business and the address, asks for the letter, resolves all three", async () => {
    const r = await play(pickleCase);
    expectClean(r);
    expect(r.resolved.map((x) => x.objectionId)).toEqual(["O1", "O3", "O2"]);
    expect(r.escalated).toEqual([]);
    expect(draftOf(r, "O1").changes).toEqual([{ field: "Kind of Business", to: "Manufacturer (petty food manufacturer)" }]);
    expect(draftOf(r, "O1").reply).toContain("[R3]");
    expect(draftOf(r, "O3").changes).toEqual([{ field: "Premises address", to: "House No. 41, Shanti Nagar, Indore 452010" }]);
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0]).toContain("Ramesh Kumar");
    expect(draftOf(r, "O2").attach).toContain("noc");
    expect(() => buildFilingPlan(r.c, r.objections, r.resolved)).not.toThrow();
  });

  it("kirana: fixes the turnover and the name, and hands the missing paper to a person", async () => {
    const r = await play(kiranaCase);
    expectClean(r);
    expect(draftOf(r, "O1").changes).toEqual([{ field: "Annual turnover (Rs)", to: "4,80,000" }]);
    expect(draftOf(r, "O3").changes).toEqual([{ field: "Applicant name", to: "Meena Gupta" }]);
    expect(r.escalated).toEqual(["O2"]);
    // One honest reply, one rejection, then it stops: no paper is invented.
    const o2 = r.events.filter((e) => "objectionId" in e && e.objectionId === "O2");
    expect(o2.filter((e) => e.type === "draft")).toHaveLength(1);
    expect(o2.some((e) => e.type === "officer" && e.verdict.verdict === "reject")).toBe(true);
  });

  it("repair shop: completes the address, gets the consent letter, declines the improper demand", async () => {
    const r = await play(repairShopCase);
    expectClean(r);
    expect(r.escalated).toEqual([]);
    expect(draftOf(r, "O1").changes[0].to).toBe("Shop No. 7, Ground Floor, Rahman Complex, Aminabad Road, Lucknow 226018");
    expect(draftOf(r, "O2").attach).toEqual(["consent", "abdul_id", "bill"]);
    expect(draftOf(r, "O2").changes).toEqual([{ field: "Nature of possession", to: "Consent" }]);
    expect(draftOf(r, "O3").reply).toContain("[G4]");
    expect(draftOf(r, "O3").changes).toEqual([]);
  });

  it("boutique: asks for the landlord's ID, leaves the locked PAN alone, declines to bring originals", async () => {
    const r = await play(boutiqueCase);
    expectClean(r);
    expect(r.escalated).toEqual([]);
    expect(draftOf(r, "O1").attach).toEqual(["rent", "lessor_id", "tax"]);
    expect(draftOf(r, "O2").changes).toEqual([]);
    expect(draftOf(r, "O2").attach).toEqual(["pan"]);
    expect(draftOf(r, "O3").reply).toContain("[G6]");
  });
});

describe("simulated agent: a pasted notice", () => {
  const own = (packId: string, notice: string, application: Record<string, string>, documents: CaseFile["documents"]): CaseFile => ({
    id: "own-1",
    packId,
    title: "Your notice",
    blurb: "",
    owner: "Asha Rao",
    application,
    documents,
    notice,
    noticeDate: "2026-12-20",
  });

  it("GST: answers what it recognises and hands the rest to a person", async () => {
    const c = own(
      "gst",
      "1. Address of principal place of business is incomplete. 2. Submit Aadhaar card of the owner of the premises. 3. Explain the source of capital invested in the business.",
      { "Legal name": "Asha Rao", "Principal place of business": "Flat 2, Hubli" },
      [{ id: "d1", title: "Electricity bill", text: "HESCOM. Consumer name: Asha Rao. Service address: Flat 2, Sunrise Residency, Vidyanagar, Hubli 580021. Amount: Rs 900." }],
    );
    const r = await play(c);
    expectClean(r);
    expect(r.objections.map((o) => o.title)).toEqual(["Address is incomplete or doesn't match", "Asked for the owner's PAN, Aadhaar or photo", "Not recognised by the simulated agent"]);
    expect(draftOf(r, "O1").changes[0].to).toBe("Flat 2, Sunrise Residency, Vidyanagar, Hubli 580021");
    expect(draftOf(r, "O2").reply).toContain("[G4]");
    expect(r.escalated).toEqual(["O3"]);
    expect(r.events.some((e) => e.type === "step" && e.objectionId === "O3" && e.thought.includes("do not recognise"))).toBe(true);
    expect(r.events.some((e) => e.type === "draft" && e.objectionId === "O3")).toBe(false);
  });

  it("FSSAI: a paper the owner says exists but is not on file is not attached", async () => {
    const c = own(
      "fssai",
      "Application reverted. 1. Proof of possession of premises is not in the name of the applicant. 2. Water test report is older than six months.",
      { "Applicant name": "Asha Rao", "Premises address": "12 MG Road, Hubli 580020" },
      [{ id: "d1", title: "Electricity bill", text: "Consumer name: Vikram Rao. Service address: 12 MG Road, Hubli 580020." }],
    );
    const r = await play(c, { reply: "Yes, my brother Vikram will sign one." });
    expectClean(r);
    expect(r.questions[0]).toContain("Vikram Rao");
    expect(r.resolved).toEqual([]);
    expect([...r.escalated].sort()).toEqual(["O1", "O2"]);
    expect(r.events.some((e) => e.type === "draft")).toBe(false);
  });

  it("refuses to change a locked field when the form and the PAN card disagree", async () => {
    const c = own("gst", "1. PAN of the applicant does not match the PAN card uploaded.", { PAN: "AAAPA1111A" }, [{ id: "d1", title: "PAN card", text: "Permanent Account Number AAAPA2222B. Name: Asha Rao." }]);
    const r = await play(c);
    expect(r.resolved).toEqual([]);
    expect(r.escalated).toEqual(["O1"]);
    expect(r.events.some((e) => e.type === "step" && e.actions.some((a) => a.tool === "can_correct" && a.result.startsWith("LOCKED")))).toBe(true);
  });
});

describe("simulated agent: a person plays the officer", () => {
  it("attaches a paper on file when the objection names it", async () => {
    const r = await play(repairShopCase, { human: { objectionId: "O3", text: "Attach the PAN card of applicant as well." } });
    expect(r.last.some((e) => e.type === "officer" && e.by === "human")).toBe(true);
    const again = r.last.find((e) => e.type === "resolved" && e.objectionId === "O3");
    expect(again?.type === "resolved" && again.draft.attach).toEqual(["bill", "pan"]);
    expect(again?.type === "resolved" && ruleCheck(r.pack, r.c, again.draft)).toBeNull();
  });

  it("hands over when the objection is a new argument", async () => {
    const r = await play(repairShopCase, { human: { objectionId: "O1", text: "I do not believe this shop exists at all." } });
    expect(r.last.some((e) => e.type === "escalated" && e.objectionId === "O1")).toBe(true);
    expect(r.last.some((e) => e.type === "draft")).toBe(false);
  });
});
