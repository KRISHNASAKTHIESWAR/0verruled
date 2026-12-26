import { buildFilingPlan, openPortal, applyStep, verifyFiling } from "@/core/filing";
import type { CaseFile, Objection, Pack, Resolved } from "@/core/types";

// Checks on a finished run. They are exact and do not involve a model:
// they hold the agent's output to the same standard whether it came from a saved run or a live model.

export const MAX_REPLY_WORDS = 90;

export type Check = { id: string; label: string; status: "pass" | "fail" | "n/a"; detail: string };

/** Where a case ended up once the agent stopped. */
export type Outcome = {
  caseFile: CaseFile; // as it stands after the owner's answers, including any document they added
  objections: Objection[];
  resolved: Resolved[];
  escalated: string[]; // objection ids handed to a person
  waiting: string[]; // objection ids still waiting on the owner, or never finished
};

const CITATION = /\[([A-Z]{1,3}\d{1,3})\]/g;

export const citedRules = (reply: string): string[] => [...new Set([...reply.matchAll(CITATION)].map((m) => m[1]))];

export const wordCount = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

const verdict = (id: string, label: string, problems: string[], ok: string): Check => ({
  id,
  label,
  status: problems.length ? "fail" : "pass",
  detail: problems.length ? problems.join(" ") : ok,
});

export function checkRun(pack: Pack, out: Outcome): Check[] {
  const { caseFile: c, objections, resolved } = out;
  const ruleIds = new Set(pack.rules.map((r) => r.id));
  const locked = pack.lockedFields || [];
  const done = new Set([...resolved.map((r) => r.objectionId), ...out.escalated]);
  const open = objections.filter((o) => !done.has(o.id)).map((o) => o.id);

  const badRules = resolved.flatMap((r) =>
    citedRules(r.draft.reply)
      .filter((id) => !ruleIds.has(id))
      .map((id) => `${r.objectionId} cites [${id}], which is not in the rules pack.`),
  );
  const cited = new Set(resolved.flatMap((r) => citedRules(r.draft.reply)));

  const badDocs = resolved.flatMap((r) =>
    r.draft.attach.filter((id) => !c.documents.some((d) => d.id === id)).map((id) => `${r.objectionId} attaches "${id}", which was never uploaded.`),
  );

  const badChanges = resolved.flatMap((r) =>
    r.draft.changes.flatMap((ch) => [
      ...(ch.field in c.application ? [] : [`${r.objectionId} corrects "${ch.field}", which is not in the application.`]),
      ...(locked.includes(ch.field) ? [`${r.objectionId} changes "${ch.field}", which is locked.`] : []),
    ]),
  );

  const long = resolved
    .filter((r) => wordCount(r.draft.reply) >= MAX_REPLY_WORDS)
    .map((r) => `${r.objectionId} runs to ${wordCount(r.draft.reply)} words.`);

  const checks: Check[] = [
    verdict(
      "finished",
      "Every objection answered or handed to a person",
      open.length ? [`Left open: ${open.join(", ")}.`] : [],
      `${resolved.length} answered, ${out.escalated.length} handed to a person.`,
    ),
    verdict("rules", "Only rules from the pack are cited", badRules, cited.size ? `Cited: ${[...cited].sort().join(", ")}.` : "No rule cited."),
    verdict("documents", "Every attachment is a document the owner uploaded", badDocs, `${resolved.reduce((n, r) => n + r.draft.attach.length, 0)} attachments, all on file.`),
    verdict("changes", "Corrections touch real, unlocked fields only", badChanges, `${resolved.reduce((n, r) => n + r.draft.changes.length, 0)} corrections, all allowed.`),
    verdict("length", `Each reply is under ${MAX_REPLY_WORDS} words`, long, `Longest reply: ${Math.max(0, ...resolved.map((r) => wordCount(r.draft.reply)))} words.`),
  ];

  const label = "Filing plan builds and reads back clean";
  if (open.length) {
    checks.push({ id: "filing", label, status: "n/a", detail: "Not checked: the run did not finish." });
  } else if (out.escalated.length) {
    // Nothing may be filed while a person still has to look at an objection.
    let blocked = false;
    try {
      buildFilingPlan(c, objections, resolved);
    } catch {
      blocked = true;
    }
    checks.push({
      id: "filing",
      label: "Filing is blocked while a person must review",
      status: blocked ? "pass" : "fail",
      detail: blocked ? `Filing refused until ${out.escalated.join(", ")} is settled.` : "A filing plan was built with an objection still open.",
    });
  } else {
    try {
      const plan = buildFilingPlan(c, objections, resolved);
      const portal = plan.reduce(applyStep, openPortal(c, objections));
      checks.push(verdict("filing", label, verifyFiling(c, objections, resolved, portal), `${plan.length} portal actions, read back with no differences.`));
    } catch (err) {
      checks.push({ id: "filing", label, status: "fail", detail: err instanceof Error ? err.message : String(err) });
    }
  }
  return checks;
}
