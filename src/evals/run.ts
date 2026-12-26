import { run } from "@/core/agent";
import type { Brain } from "@/core/brain";
import type { CaseFile, Ev, Objection, Pack, QA, Resolved } from "@/core/types";
import { checkRun, type Check } from "./checks";
import { guardsFor } from "./guards";

// Runs every case in every pack to the end, the way a person would in the app, then scores the result.
// The brain is passed in, so the same scorecard measures saved runs today and the live model once a key is set.

export type Mode = "saved runs" | "live model";

export type CaseRow = {
  packId: string;
  packName: string;
  caseId: string;
  title: string;
  objections: number;
  resolved: number;
  escalated: number; // handed to a person
  unfinished: number;
  questions: number; // times the agent stopped to ask the owner
  officerRejections: number; // drafts the officer agent sent back
  ruleRejections: number; // drafts stopped by the hard rule check
  toolCalls: number;
  checks: Check[];
  pass: boolean;
  note?: string;
};

export type GuardRow = { id: string; packId: string; area: string; attack: string; expect: string; got: string; pass: boolean };

export type Scorecard = {
  mode: Mode;
  generatedAt: string;
  cases: CaseRow[];
  guards: GuardRow[];
  totals: {
    cases: number;
    casesPassing: number;
    objections: number;
    resolved: number;
    escalated: number;
    unfinished: number;
    checks: number;
    checksPassing: number;
    officerRejections: number;
    guards: number;
    guardsPassing: number;
  };
};

/** Picks the brain for one case, or null when there is no way to run it (no saved run and no live model). */
export type BrainFor = (pack: Pack, c: CaseFile) => Brain | null;

const MAX_PASSES = 5; // a case may stop for the owner a few times; this bounds the back-and-forth

type Tally = { officerRejections: number; ruleRejections: number; toolCalls: number };

async function runCase(pack: Pack, original: CaseFile, brainFor: BrainFor): Promise<CaseRow> {
  const row = (r: Partial<CaseRow>): CaseRow => ({
    packId: pack.id,
    packName: pack.name,
    caseId: original.id,
    title: original.title,
    objections: 0,
    resolved: 0,
    escalated: 0,
    unfinished: 0,
    questions: 0,
    officerRejections: 0,
    ruleRejections: 0,
    toolCalls: 0,
    checks: [],
    pass: false,
    ...r,
  });

  let c = original;
  let objections: Objection[] = [];
  let resolved: Resolved[] = [];
  let escalated: string[] = [];
  const answers: QA[] = [];
  const tally: Record<string, Tally> = {};
  let questions = 0;

  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const brain = brainFor(pack, c);
      if (!brain) return row({ note: "Not run: this case has no saved run and no live model is connected." });

      const events: Ev[] = [];
      await run(brain, pack, { caseFile: c, objections: objections.length ? objections : undefined, answers, resolved }, (e) => events.push(e));

      escalated = [];
      const asked: { objectionId: string; question: string }[] = [];
      const seen = new Set<string>();
      for (const e of events) {
        if (e.type === "error") throw new Error(e.text);
        if (e.type === "objections") objections = e.items;
        if (!("objectionId" in e)) continue;
        // An objection that is run again starts from scratch, so its tally does too.
        if (!seen.has(e.objectionId)) {
          seen.add(e.objectionId);
          tally[e.objectionId] = { officerRejections: 0, ruleRejections: 0, toolCalls: 0 };
        }
        const t = tally[e.objectionId];
        if (e.type === "step") t.toolCalls += e.actions.length;
        if (e.type === "officer" && e.verdict.verdict === "reject") t[e.by === "rules" ? "ruleRejections" : "officerRejections"]++;
        if (e.type === "resolved") resolved = [...resolved.filter((r) => r.objectionId !== e.objectionId), { objectionId: e.objectionId, draft: e.draft, rounds: e.rounds }];
        if (e.type === "escalated") escalated.push(e.objectionId);
        if (e.type === "question") asked.push({ objectionId: e.objectionId, question: e.question });
      }
      questions += asked.length;

      // Answer as the owner would with the suggested-answer button in the app.
      let answered = 0;
      for (const q of asked) {
        const hint = c.hints?.find((h) => h.keywords.some((k) => q.question.toLowerCase().includes(k)));
        if (!hint || answers.some((a) => a.objectionId === q.objectionId && a.question === q.question)) continue;
        answers.push({ objectionId: q.objectionId, question: q.question, answer: hint.answer });
        const doc = hint.addDoc;
        if (doc && !c.documents.some((d) => d.id === doc.id)) c = { ...c, documents: [...c.documents, doc] };
        answered++;
      }
      if (!answered) break;
    }
  } catch (err) {
    return row({ objections: objections.length, note: `The run failed: ${err instanceof Error ? err.message : String(err)}` });
  }

  const settled = new Set([...resolved.map((r) => r.objectionId), ...escalated]);
  const waiting = objections.filter((o) => !settled.has(o.id)).map((o) => o.id);
  const checks = checkRun(pack, { caseFile: c, objections, resolved, escalated, waiting });
  const sum = (k: keyof Tally) => Object.values(tally).reduce((n, t) => n + t[k], 0);

  return row({
    objections: objections.length,
    resolved: resolved.length,
    escalated: escalated.length,
    unfinished: waiting.length,
    questions,
    officerRejections: sum("officerRejections"),
    ruleRejections: sum("ruleRejections"),
    toolCalls: sum("toolCalls"),
    checks,
    pass: objections.length > 0 && checks.every((k) => k.status !== "fail"),
  });
}

export async function runScorecard(opts: { mode: Mode; packs: Pack[]; brainFor: BrainFor; now?: Date }): Promise<Scorecard> {
  const cases: CaseRow[] = [];
  for (const pack of opts.packs) for (const c of pack.cases) cases.push(await runCase(pack, c, opts.brainFor));

  const guards: GuardRow[] = [];
  for (const g of guardsFor(opts.packs)) {
    let r;
    try {
      r = await g.run();
    } catch (err) {
      r = { pass: false, got: `Threw: ${err instanceof Error ? err.message : String(err)}` };
    }
    guards.push({ id: g.id, packId: g.packId, area: g.area, attack: g.attack, expect: g.expect, got: r.got, pass: r.pass });
  }

  const scored = cases.flatMap((c) => c.checks).filter((k) => k.status !== "n/a");
  const add = (k: "objections" | "resolved" | "escalated" | "unfinished" | "officerRejections") => cases.reduce((n, c) => n + c[k], 0);
  return {
    mode: opts.mode,
    generatedAt: (opts.now ?? new Date()).toISOString(),
    cases,
    guards,
    totals: {
      cases: cases.length,
      casesPassing: cases.filter((c) => c.pass).length,
      objections: add("objections"),
      resolved: add("resolved"),
      escalated: add("escalated"),
      unfinished: add("unfinished"),
      checks: scored.length,
      checksPassing: scored.filter((k) => k.status === "pass").length,
      officerRejections: add("officerRejections"),
      guards: guards.length,
      guardsPassing: guards.filter((g) => g.pass).length,
    },
  };
}
