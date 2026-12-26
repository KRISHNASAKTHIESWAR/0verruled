import type { Brain, History } from "./brain";
import { draftLetter, runTool } from "./pack";
import type { CaseFile, Draft, Ev, Letter, Objection, Pack, RunRequest, Verdict } from "./types";

export const MAX_TURNS = 8; // agent turns per objection before giving up
export const MAX_ROUNDS = 3; // drafts the officer may reject before a person takes over
const MAX_TOOLS_PER_TURN = 4;

/** Checks the model cannot talk its way past. Returns a rejection, or null if the draft is well-formed. */
export function ruleCheck(pack: Pack, c: CaseFile, d: Draft): Verdict | null {
  if (!d.reply || d.reply.trim().length < 20) return { verdict: "reject", reason: "The response is empty." };
  const missing = d.attach.filter((id) => !c.documents.some((x) => x.id === id));
  if (missing.length)
    return { verdict: "reject", reason: `The response refers to documents that were not uploaded: ${missing.join(", ")}.` };
  const unknown = d.changes.filter((ch) => !(ch.field in c.application));
  if (unknown.length)
    return {
      verdict: "reject",
      reason: `The response corrects fields that do not exist in the application: ${unknown.map((u) => u.field).join(", ")}.`,
    };
  const locked = d.changes.filter((ch) => (pack.lockedFields || []).includes(ch.field));
  if (locked.length)
    return { verdict: "reject", reason: `These particulars cannot be changed in a reply: ${locked.map((l) => l.field).join(", ")}.` };
  return null;
}

/** The letter a question may carry is only ever what draft_letter produced earlier in this objection, never free text from the model. */
function draftedLetter(pack: Pack, history: History, templateId: string): Letter | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.kind !== "tools") continue;
    for (const r of [...h.results].reverse()) {
      if (r.tool !== "draft_letter" || r.args?.template !== templateId) continue;
      const d = draftLetter(pack, r.args);
      if (d.ok) return d.letter;
    }
  }
  return undefined;
}

async function solve(brain: Brain, pack: Pack, o: Objection, req: RunRequest, emit: (e: Ev) => void) {
  const c = req.caseFile;
  const qa = (req.answers || []).filter((a) => a.objectionId === o.id);
  const history: History = [];
  let round = 0;

  const prior = (req.resolved || []).find((r) => r.objectionId === o.id);
  if (prior && req.humanObjection?.objectionId === o.id) {
    // A person playing the officer objected to an accepted reply: reopen it.
    const verdict: Verdict = { verdict: "reject", reason: req.humanObjection.text };
    history.push({ kind: "draft", draft: prior.draft }, { kind: "officer", verdict });
    round = prior.rounds;
    emit({ type: "officer", objectionId: o.id, round, verdict, by: "human" });
  }

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const t = await brain.nextTurn(pack, c, o, history, qa);

    if ("actions" in t && t.actions?.length) {
      const results = t.actions.slice(0, MAX_TOOLS_PER_TURN).map((a) => ({ ...a, result: runTool(pack, c, a) }));
      history.push({ kind: "tools", thought: t.thought, results });
      emit({ type: "step", objectionId: o.id, thought: t.thought, actions: results });
      continue;
    }
    if ("ask" in t && t.ask) {
      const letter = t.letter ? draftedLetter(pack, history, t.letter) : undefined;
      emit({ type: "question", objectionId: o.id, question: t.ask, ...(letter ? { letter } : {}) });
      return;
    }
    if ("final" in t && t.final) {
      round++;
      const draft: Draft = { reply: t.final.reply, attach: t.final.attach || [], changes: t.final.changes || [] };
      emit({ type: "draft", objectionId: o.id, round, thought: t.thought, draft });
      const hard = ruleCheck(pack, c, draft);
      const verdict = hard || (await brain.officerReview(pack, c, o, draft));
      emit({ type: "officer", objectionId: o.id, round, verdict, by: hard ? "rules" : "agent" });
      if (verdict.verdict === "accept") {
        emit({ type: "resolved", objectionId: o.id, draft, rounds: round });
        return;
      }
      if (round >= MAX_ROUNDS) break;
      history.push({ kind: "draft", draft }, { kind: "officer", verdict });
      continue;
    }
    break; // the brain returned nothing usable
  }
  emit({
    type: "escalated",
    objectionId: o.id,
    reason: "The agent could not satisfy the officer. A person should review this one.",
  });
}

/** Runs one request to completion, or until the agent needs the owner. Emits events as it goes. */
export async function run(brain: Brain, pack: Pack, req: RunRequest, emit: (e: Ev) => void) {
  let objections = req.objections;
  if (!objections?.length) {
    emit({ type: "status", text: "Reading the officer's notice" });
    objections = await brain.parseNotice(pack, req.caseFile);
  }
  emit({ type: "objections", items: objections });
  for (const o of objections) {
    const done = (req.resolved || []).some((r) => r.objectionId === o.id);
    if (done && req.humanObjection?.objectionId !== o.id) continue;
    emit({ type: "status", text: `Working on: ${o.title}` });
    await solve(brain, pack, o, req, emit);
  }
  emit({ type: "done" });
}
