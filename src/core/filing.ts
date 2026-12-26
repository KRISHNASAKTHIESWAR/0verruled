import type { CaseFile, Objection, Resolved } from "./types";

// Turning accepted replies into actions on the portal, and checking the result.
// Pure functions: the UI animates these steps, and the tests run them directly.

export type FilingStep =
  | { kind: "field"; field: string; from: string; to: string }
  | { kind: "reply"; objectionId: string; text: string }
  | { kind: "attach"; objectionId: string; docId: string };

export type PortalState = {
  fields: Record<string, string>;
  replies: Record<string, string>;
  attachments: Record<string, string[]>;
};

/** The portal as the owner finds it: the original application, and an empty answer box per query. */
export function openPortal(c: CaseFile, objections: Objection[]): PortalState {
  return {
    fields: { ...c.application },
    replies: Object.fromEntries(objections.map((o) => [o.id, ""])),
    attachments: Object.fromEntries(objections.map((o) => [o.id, []])),
  };
}

/** Every action needed to file the replies: field corrections first, then each query in order. */
export function buildFilingPlan(c: CaseFile, objections: Objection[], resolved: Resolved[]): FilingStep[] {
  const byId = new Map(resolved.map((r) => [r.objectionId, r]));
  const unresolved = objections.filter((o) => !byId.has(o.id));
  if (unresolved.length) throw new Error(`Cannot file yet: ${unresolved.map((o) => o.id).join(", ")} not resolved.`);

  const corrections = new Map<string, string>();
  for (const o of objections) for (const ch of byId.get(o.id)!.draft.changes) corrections.set(ch.field, ch.to);

  const steps: FilingStep[] = [];
  for (const [field, to] of corrections) steps.push({ kind: "field", field, from: c.application[field] ?? "", to });
  for (const o of objections) {
    const d = byId.get(o.id)!.draft;
    steps.push({ kind: "reply", objectionId: o.id, text: d.reply });
    for (const docId of d.attach) steps.push({ kind: "attach", objectionId: o.id, docId });
  }
  return steps;
}

export function applyStep(s: PortalState, step: FilingStep): PortalState {
  switch (step.kind) {
    case "field":
      return { ...s, fields: { ...s.fields, [step.field]: step.to } };
    case "reply":
      return { ...s, replies: { ...s.replies, [step.objectionId]: step.text } };
    case "attach": {
      const have = s.attachments[step.objectionId] || [];
      return have.includes(step.docId) ? s : { ...s, attachments: { ...s.attachments, [step.objectionId]: [...have, step.docId] } };
    }
  }
}

/** Reads the portal back and lists anything that differs from what the officer agent accepted. Empty means safe to submit. */
export function verifyFiling(c: CaseFile, objections: Objection[], resolved: Resolved[], s: PortalState): string[] {
  const problems: string[] = [];
  const expected = buildFilingPlan(c, objections, resolved).reduce(applyStep, openPortal(c, objections));
  for (const [field, value] of Object.entries(expected.fields))
    if (s.fields[field] !== value) problems.push(`Field "${field}" should read "${value}".`);
  for (const o of objections) {
    if ((s.replies[o.id] || "") !== expected.replies[o.id]) problems.push(`The answer to ${o.id} does not match the accepted reply.`);
    const want = expected.attachments[o.id];
    const got = s.attachments[o.id] || [];
    const missing = want.filter((d) => !got.includes(d));
    const extra = got.filter((d) => !want.includes(d));
    if (missing.length) problems.push(`${o.id} is missing: ${missing.join(", ")}.`);
    if (extra.length) problems.push(`${o.id} has documents that were not accepted: ${extra.join(", ")}.`);
  }
  return problems;
}
