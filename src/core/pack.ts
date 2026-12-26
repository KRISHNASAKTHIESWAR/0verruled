import type { CaseFile, Letter, Pack, ToolCall, ToolDef } from "./types";

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Finds the rules that best match a topic. The model may only cite what this returns. */
export function lookupRule(pack: Pack, topic: string): string {
  const q = topic.toLowerCase();
  const hits = pack.rules
    .map((r) => ({
      r,
      score: r.keywords.filter((k) => q.includes(k)).length + (q.includes(r.id.toLowerCase()) ? 5 : 0),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  if (!hits.length) return "No rule in the rules pack matches. Do not invent one; say the rules pack is silent.";
  return hits.map(({ r }) => `[${r.id}, ${r.basis}] ${r.topic}: ${r.text} (Source: ${r.source})`).join("\n");
}

/** Checks every pack gets for free. */
const sharedTools = (pack: Pack): ToolDef[] => [
  {
    name: "read_document",
    help: 'read_document {"doc_id": "..."} : full text of one uploaded document.',
    run: (c, a) => {
      const d = c.documents.find((x) => x.id === a.doc_id);
      return d ? d.text : `No document with id "${a.doc_id}". Available: ${c.documents.map((x) => x.id).join(", ")}`;
    },
  },
  {
    name: "lookup_rule",
    help: 'lookup_rule {"topic": "..."} : the matching rule from the rules pack, with its source.',
    run: (_c, a) => lookupRule(pack, a.topic || ""),
  },
  {
    name: "check_match",
    help: 'check_match {"field": "<application field>", "doc_id": "..."} : whether the application\'s value for that field appears in the document, and which words are missing.',
    run: (c, a) => {
      const v = c.application[a.field];
      const d = c.documents.find((x) => x.id === a.doc_id);
      if (v === undefined) return `No application field "${a.field}". Fields: ${Object.keys(c.application).join(", ")}`;
      if (!d) return `No document with id "${a.doc_id}".`;
      const hay = ` ${norm(d.text)} `;
      const missing = norm(v)
        .split(" ")
        .filter((w) => w && !hay.includes(` ${w} `));
      return missing.length
        ? `MISMATCH. Application says "${v}". Not found in ${d.title}: ${missing.join(", ")}.`
        : `MATCH. Every word of "${v}" appears in ${d.title}. This does not show the value is complete: read the document to compare in full.`;
    },
  },
];

const canCorrect: (pack: Pack) => ToolDef = (pack) => ({
  name: "can_correct",
  help: 'can_correct {"field": "<application field>"} : whether this field may be corrected in a reply, or is locked.',
  run: (c, a) => {
    if (!(a.field in c.application)) return `No application field "${a.field}". Fields: ${Object.keys(c.application).join(", ")}`;
    return (pack.lockedFields || []).includes(a.field)
      ? `LOCKED. "${a.field}" cannot be changed in a reply. A fresh application is needed to change it.`
      : `ALLOWED. "${a.field}" may be corrected in the reply.`;
  },
});

/**
 * Fills one of the pack's letter templates. Refuses, rather than guesses, when the template is unknown
 * or a fact is missing. The result is wording for a real person to sign, never a signed document.
 */
export function draftLetter(pack: Pack, args: Record<string, string>): { ok: true; letter: Letter } | { ok: false; message: string } {
  const templates = pack.letters || [];
  const t = templates.find((x) => x.id === args.template);
  if (!t)
    return {
      ok: false,
      message: `No letter template "${args.template ?? ""}". Available: ${templates.map((x) => x.id).join(", ") || "none"}. Do not write a letter without a template.`,
    };
  const facts: Record<string, string> = {};
  for (const [k, v] of Object.entries(args)) if (typeof v === "string" && v.trim()) facts[k] = v.trim();
  const missing = t.needs.filter((k) => !facts[k]);
  if (missing.length) return { ok: false, message: `Cannot draft "${t.title}": missing ${missing.join(", ")}. Find these facts first; do not guess them.` };
  return { ok: true, letter: { templateId: t.id, title: t.title, signer: facts.signer, text: t.render(facts), note: t.note } };
}

export const DRAFT_WARNING = "This is unsigned wording, not a document on file. Do not attach it or call it signed; ask the owner to get it signed and upload the signed copy.";

const letterTool: (pack: Pack) => ToolDef = (pack) => ({
  name: "draft_letter",
  help: `draft_letter {"template": "<id>", ...facts} : wording of a letter that a third person must sign, for the owner to pass on. It is never signed or attached by you. Templates: ${(pack.letters || [])
    .map((t) => `${t.id} (${t.whenToUse}; facts: ${t.needs.join(", ")})`)
    .join("; ")}.`,
  run: (_c, a) => {
    const r = draftLetter(pack, a);
    return r.ok ? `DRAFT FOR ${r.letter.signer.toUpperCase()} TO SIGN. ${DRAFT_WARNING}\n\n${r.letter.text}` : r.message;
  },
});

export const toolsFor = (pack: Pack): ToolDef[] => [...sharedTools(pack), canCorrect(pack), ...(pack.letters?.length ? [letterTool(pack)] : []), ...pack.tools];

export const toolHelp = (pack: Pack): string =>
  `Tools (all are exact, deterministic checks):\n${toolsFor(pack)
    .map((t) => `- ${t.help}`)
    .join("\n")}`;

export function runTool(pack: Pack, c: CaseFile, call: ToolCall): string {
  const tool = toolsFor(pack).find((t) => t.name === call.tool);
  if (!tool) return `Unknown tool "${call.tool}".`;
  try {
    return tool.run(c, call.args || {});
  } catch (err) {
    return `Tool failed: ${err instanceof Error ? err.message : String(err)}`;
  }
}

const DAY = 86_400_000;
const isWeekday = (t: number) => {
  const d = new Date(t).getUTCDay();
  return d !== 0 && d !== 6;
};

/** Days left to reply, in the pack's own unit: calendar days, or working days (Mon-Fri). Negative once overdue. */
export function daysLeft(pack: Pick<Pack, "replyWindowDays" | "workingDays">, noticeDate: string, now = new Date()): number {
  const start = new Date(noticeDate).getTime();
  if (!pack.workingDays) return Math.ceil((start + pack.replyWindowDays * DAY - now.getTime()) / DAY);

  let due = start;
  for (let n = pack.replyWindowDays; n > 0; ) {
    due += DAY;
    if (isWeekday(due)) n--;
  }
  const today = Math.floor(now.getTime() / DAY) * DAY;
  const [from, to, sign] = due >= today ? [today, due, 1] : [due, today, -1];
  let count = 0;
  for (let t = from + DAY; t <= to; t += DAY) if (isWeekday(t)) count++;
  return sign * count;
}
