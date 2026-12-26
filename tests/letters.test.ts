import { describe, expect, it } from "vitest";
import { ruleCheck, run } from "@/core/agent";
import type { Brain } from "@/core/brain";
import { draftLetter, runTool, toolHelp } from "@/core/pack";
import type { AgentTurn, CaseFile, Ev, Pack } from "@/core/types";
import { PACKS } from "@/packs";
import { fssaiPack } from "@/packs/fssai";
import { gstPack } from "@/packs/gst";
import { replayBrain } from "@/providers/replay-brain";

const caseOf = (pack: Pack, id: string) => structuredClone(pack.cases.find((c) => c.id === id)) as CaseFile;
type Question = Extract<Ev, { type: "question" }>;

async function firstPass(pack: Pack, c: CaseFile) {
  const events: Ev[] = [];
  await run(replayBrain(pack.scripts[c.id], 0), pack, { caseFile: c }, (e) => events.push(e));
  return events;
}

const nocFacts = {
  template: "noc",
  signer: "Ramesh Kumar",
  signer_role: "tenant under the rent agreement dated 1 April 2026",
  applicant: "Sunita Devi",
  business: "Sunita Homemade Achaar",
  address: "House No. 41, Shanti Nagar, Indore 452010",
};

describe("draft_letter", () => {
  it("fills the FSSAI No Objection Certificate with the facts given and leaves only date, signature and phone open", () => {
    const r = draftLetter(fssaiPack, nocFacts);
    if (!r.ok) throw new Error(r.message);
    expect(r.letter.signer).toBe("Ramesh Kumar");
    expect(r.letter.text).toContain("I, Ramesh Kumar, tenant under the rent agreement dated 1 April 2026 of the premises at House No. 41, Shanti Nagar, Indore 452010");
    expect(r.letter.text).toContain('no objection to Sunita Devi running the food business "Sunita Homemade Achaar"');
    expect(r.letter.text.match(/\[[^\]]+\]/g)).toEqual(["[date]", "[signature of Ramesh Kumar]", "[phone number]"]);
    expect(r.letter.note).toMatch(/R5/);
    expect(r.letter.note).toMatch(/not official text/);
  });

  it("adds the relationship only when it is given", () => {
    const r = draftLetter(fssaiPack, { ...nocFacts, relationship: "wife" });
    expect(r.ok && r.letter.text).toContain("Sunita Devi, my wife, running");
  });

  it("fills the GST consent letter and lists the other G2 papers in the note", () => {
    const r = draftLetter(gstPack, { template: "consent", signer: "Abdul Ali", applicant: "Farhan Ali", business: "Farhan Mobile Care", address: "Shop No. 7, Lucknow" });
    if (!r.ok) throw new Error(r.message);
    expect(r.letter.text).toContain("I, Abdul Ali, am the owner of the premises at Shop No. 7, Lucknow.");
    expect(r.letter.text).toContain('principal place of business of "Farhan Mobile Care"');
    expect(r.letter.note).toMatch(/G2/);
    expect(r.letter.note).toMatch(/identity proof/);
    expect(r.letter.note).toMatch(/ownership document/);
  });

  it("refuses an unknown template instead of writing something", () => {
    const r = draftLetter(fssaiPack, { ...nocFacts, template: "affidavit" });
    expect(r).toEqual({ ok: false, message: expect.stringContaining('No letter template "affidavit". Available: noc.') });
  });

  it("refuses when a fact is missing or blank, and names it", () => {
    const r = draftLetter(fssaiPack, { ...nocFacts, signer: " ", address: "" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain("missing signer, address");
    expect(!r.ok && r.message).toContain("do not guess");
  });

  it("is offered as a tool only by packs that have templates, and its result says the draft is unsigned", () => {
    const c = caseOf(fssaiPack, "pickle");
    expect(toolHelp(fssaiPack)).toContain("draft_letter");
    expect(toolHelp(gstPack)).toContain("consent (");
    const out = runTool(fssaiPack, c, { tool: "draft_letter", args: nocFacts });
    expect(out).toMatch(/^DRAFT FOR RAMESH KUMAR TO SIGN\./);
    expect(out).toContain("not a document on file");
    expect(runTool({ ...fssaiPack, letters: [] }, c, { tool: "draft_letter", args: nocFacts })).toBe('Unknown tool "draft_letter".');
  });

  it("gives every template a signer and a note", () => {
    for (const pack of PACKS) for (const t of pack.letters || []) {
      expect(t.needs).toContain("signer");
      expect(t.note.length).toBeGreaterThan(40);
    }
  });
});

describe("the question carries the drafted letter", () => {
  for (const [pack, id, template, signer] of [
    [fssaiPack, "pickle", "noc", "Ramesh Kumar"],
    [fssaiPack, "kirana", "noc", "Harish Tandon"],
    [gstPack, "repair-shop", "consent", "Abdul Ali"],
  ] as const) {
    it(`${id}: drafts the ${template} letter for ${signer} before asking`, async () => {
      const c = caseOf(pack, id);
      const events = await firstPass(pack, c);
      const q = events.find((e) => e.type === "question") as Question;
      expect(q.letter?.templateId).toBe(template);
      expect(q.letter?.signer).toBe(signer);
      expect(q.letter?.text).toContain(`I, ${signer},`);
      expect(q.letter?.text).toContain(c.owner === "Meena Gupta" ? "Meena Gupta" : c.owner);
      // The letter in the event is exactly what the tool produced, not text from the model.
      const call = events.flatMap((e) => (e.type === "step" ? e.actions : [])).find((a) => a.tool === "draft_letter")!;
      expect(call.result).toContain(q.letter!.text);
      // The draft never becomes a document on file.
      expect(c.documents.some((d) => d.text.includes(q.letter!.text))).toBe(false);
    });
  }

  it("carries no letter when the agent names a template it never drafted", async () => {
    const brain: Brain = {
      parseNotice: async () => [{ id: "O1", title: "t", quote: "q", plain: "p", plainHi: "p" }],
      nextTurn: async (): Promise<AgentTurn> => ({ thought: "ask", ask: "Do you have the letter?", letter: "noc" }),
      officerReview: async () => ({ verdict: "accept", reason: "ok" }),
    };
    const events: Ev[] = [];
    await run(brain, fssaiPack, { caseFile: caseOf(fssaiPack, "pickle") }, (e) => events.push(e));
    const q = events.find((e) => e.type === "question") as Question;
    expect(q.question).toBe("Do you have the letter?");
    expect("letter" in q).toBe(false);
  });
});

describe("an unsigned draft cannot be attached", () => {
  it("rejects a reply that attaches the letter until the owner uploads the signed copy", async () => {
    const c = caseOf(fssaiPack, "pickle");
    await firstPass(fssaiPack, c); // the letter has been drafted by now
    const reply = { reply: "A No Objection Certificate from the tenant on record is attached.", attach: ["rent", "noc"], changes: [] };
    expect(ruleCheck(fssaiPack, c, reply)).toEqual({ verdict: "reject", reason: "The response refers to documents that were not uploaded: noc." });
    c.documents.push(c.hints![0].addDoc!); // the owner uploads the signed copy
    expect(ruleCheck(fssaiPack, c, reply)).toBeNull();
  });
});

describe("saved cases still end the same way", () => {
  const expected: Record<string, { resolved: number; escalated: number }> = {
    pickle: { resolved: 3, escalated: 0 },
    kirana: { resolved: 2, escalated: 1 },
    "repair-shop": { resolved: 3, escalated: 0 },
    boutique: { resolved: 3, escalated: 0 },
  };
  for (const pack of PACKS)
    for (const base of pack.cases)
      it(`${base.id}`, async () => {
        const c = structuredClone(base);
        const first = await firstPass(pack, c);
        const objections = first.flatMap((e) => (e.type === "objections" ? e.items : []));
        const q = first.find((e) => e.type === "question") as Question;
        const hint = c.hints!.find((h) => h.keywords.some((k) => q.question.toLowerCase().includes(k)))!;
        if (hint.addDoc) c.documents.push(hint.addDoc);
        const resolved = first.flatMap((e) => (e.type === "resolved" ? [{ objectionId: e.objectionId, draft: e.draft, rounds: e.rounds }] : []));
        const second: Ev[] = [];
        await run(replayBrain(pack.scripts[c.id], 0), pack, { caseFile: c, objections, resolved, answers: [{ objectionId: q.objectionId, question: q.question, answer: hint.answer }] }, (e) => second.push(e));
        const all = [...first, ...second];
        expect({
          resolved: new Set(all.flatMap((e) => (e.type === "resolved" ? [e.objectionId] : []))).size,
          escalated: new Set(all.flatMap((e) => (e.type === "escalated" ? [e.objectionId] : []))).size,
        }).toEqual(expected[c.id]);
      });
});
