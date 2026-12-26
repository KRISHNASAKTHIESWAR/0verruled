import type { CaseFile, Pack, ToolCall, ToolDef } from "./types";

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
        : `MATCH. "${v}" appears in ${d.title}.`;
    },
  },
];

export const toolsFor = (pack: Pack): ToolDef[] => [...sharedTools(pack), ...pack.tools];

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

export function daysLeft(pack: Pack, noticeDate: string, now = new Date()): number {
  const due = new Date(noticeDate).getTime() + pack.replyWindowDays * 86_400_000;
  return Math.ceil((due - now.getTime()) / 86_400_000);
}
