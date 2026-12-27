import type { Brain } from "@/core/brain";
import { toolHelp } from "@/core/pack";
import type { AgentTurn, CaseFile, Objection, Verdict } from "@/core/types";
import { askJSON as ask, serverCreds, type Creds, type Limits } from "./llm";

const caseBrief = (c: CaseFile) =>
  `APPLICATION FIELDS:\n${Object.entries(c.application)
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n")}\n\nUPLOADED DOCUMENTS (read them with read_document):\n${c.documents.map((d) => `- ${d.id}: ${d.title}`).join("\n")}`;

/** The agent and the officer, played by a live model. Prompts are built from the pack, so they work for any notice type. */
export function liveBrainWith(creds: Creds, limits?: Limits): Brain {
  const askJSON = <T>(system: string, user: string, temperature?: number) => ask<T>(creds, system, user, temperature, limits);
  return {
  async parseNotice(pack, c) {
    const r = await askJSON<{ objections: Objection[] }>(
      `You read official notices (${pack.name}) for small business owners in India with little formal education.
Split the notice into separate objections. Return JSON: {"objections":[{"id":"O1","title":"3-6 word label","quote":"the officer's exact words for this objection","plain":"what it means, in one simple English sentence the owner would understand","plainHi":"the same in simple Hindi (Devanagari)"}]}.
Do not merge distinct objections and do not invent any.`,
      `NOTICE:\n${c.notice}`,
    );
    return (r.objections || []).slice(0, 10).map((o, i) => ({ ...o, id: `O${i + 1}` }));
  },

  nextTurn(pack, c, o, history, qa) {
    const work = history
      .map((h) =>
        h.kind === "tools"
          ? `YOU THOUGHT: ${h.thought}\nTOOL RESULTS:\n${h.results.map((r) => `${r.tool}(${JSON.stringify(r.args)}) => ${r.result}`).join("\n")}`
          : h.kind === "draft"
            ? `YOU DRAFTED: ${JSON.stringify(h.draft)}`
            : `OFFICER ${h.verdict.verdict.toUpperCase()}: ${h.verdict.reason}`,
      )
      .join("\n\n");
    return askJSON<AgentTurn>(
      `You are Overruled, an agent that helps a small business owner answer one objection from a ${pack.officer} so the application is not rejected.
Work like an investigator: find the real cause in the documents, then write a reply the officer cannot reject.

${toolHelp(pack)}

Reply with exactly one JSON object, in one of three shapes:
1. Investigate: {"thought":"...","actions":[{"tool":"...","args":{...}}]}  (up to 4 tool calls at once)
2. Ask the owner: {"thought":"...","ask":"one short, simple question","letter":"<template id, optional>"}  (only for facts or documents that no tool can give you)
3. Final draft: {"thought":"...","final":{"reply":"...","attach":["doc ids"],"changes":[{"field":"application field name","to":"corrected value"}]}}

Hard rules:
- Never state a rule unless lookup_rule returned it. Cite it by its id, like [R3].
- Never claim a document says something you have not read with read_document.
- Never invent a document. If a needed document is missing, ask the owner.
- If the missing document is a letter a third person must sign and draft_letter has a template for it, call draft_letter first, then ask the owner and put that template id in "letter" so they receive the wording. A drafted letter is unsigned: never attach it and never describe it as signed or received.
- If the application itself is wrong, correct it through "changes". Never suggest altering a supporting document.
- The reply is addressed to the officer: formal, specific, under 90 words, and it answers this objection only.
- If the officer rejected your draft, fix exactly what they raised.`,
      `${caseBrief(c)}\n\nOBJECTION ${o.id}: "${o.quote}"\n\nOWNER'S ANSWERS SO FAR:\n${qa.map((x) => `Q: ${x.question}\nA: ${x.answer}`).join("\n") || "(none)"}\n\nWORK SO FAR:\n${work || "(nothing yet)"}\n\nYour next JSON:`,
    );
  },

  officerReview(pack, c, o, draft) {
    const corrected = new Map(draft.changes.map((ch) => [ch.field, ch.to]));
    const fields = [...new Set([...Object.keys(c.application), ...corrected.keys()])].map((k) =>
      corrected.has(k) ? `- ${k}: ${corrected.get(k)} (CORRECTED in this response; as first filed: ${c.application[k] ?? "blank"})` : `- ${k}: ${c.application[k]}`,
    );
    const docs = c.documents.filter((d) => draft.attach.includes(d.id));
    return askJSON<Verdict>(
      `You are a strict but fair ${pack.officer} reviewing an applicant's response to ONE query you raised.
Reject if the response leaves any part of your query unanswered, contradicts the attached documents, relies on a document that is not attached, or misstates a rule. Check every name, number and address yourself.
You may only apply the rules below and your original query. Do not invent new requirements, and do not raise matters outside this query.
A field marked CORRECTED was wrong when filed and this response fixes it. That is a valid answer to a mismatch, so do not reject because the first filing was wrong.
Judge only what the words of your query ask about. For example, if it asks about an address, do not reject over whose name a document is in, and if it asks about a name, do not reject over an address. Your other queries are answered separately. If this response settles this query, accept it.
Return JSON: {"verdict":"accept"|"reject","reason":"one or two sentences, in an officer's voice; if rejecting, say exactly what is missing"}.

RULES:\n${pack.rules.map((r) => `[${r.id}] ${r.text}`).join("\n")}`,
      `YOUR QUERY: "${o.quote}"\n\nAPPLICATION, WITH THE CORRECTIONS THIS RESPONSE MAKES:\n${fields.join("\n")}\n\nAPPLICANT'S RESPONSE:\n${draft.reply}\n\nATTACHED DOCUMENTS:\n${docs.map((d) => `--- ${d.title} (${d.id})\n${d.text}`).join("\n") || "(none attached)"}`,
      0,
    );
  },
};
}

/** The live brain on the server's own key. */
export const liveBrain: Brain = {
  parseNotice: (...a) => liveBrainWith(need()).parseNotice(...a),
  nextTurn: (...a) => liveBrainWith(need()).nextTurn(...a),
  officerReview: (...a) => liveBrainWith(need()).officerReview(...a),
};

function need(): Creds {
  const creds = serverCreds();
  if (!creds) throw new Error("No API key is configured on the server.");
  return creds;
}
