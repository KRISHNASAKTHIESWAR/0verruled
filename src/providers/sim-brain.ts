import type { Brain, History } from "@/core/brain";
import { runTool } from "@/core/pack";
import type { AgentTurn, CaseFile, Doc, Draft, Need, Objection, Pack, Pattern, QA, ToolCall, ToolResult, Verdict } from "@/core/types";

/**
 * A rule-based stand-in for the model. It is NOT a language model and does not understand text:
 * it recognises a fixed list of objection kinds (the pack's patterns) by their wording and follows one
 * of four fixed strategies, using the same loop and the same real tools as the live agent.
 * Anything it does not recognise, or cannot answer from the papers on file, it hands to a person.
 */

const HAND = "A person has to take this from here.";
const wait = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** True when the phrase appears at the start of a word, so "pan" does not match "company". */
const says = (text: string, phrase: string) => new RegExp(`(^|[^a-z0-9])${esc(phrase.toLowerCase())}`).test(text.toLowerCase());
const saysAny = (text: string, phrases: string[]) => phrases.some((p) => says(text, p));
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function matchPattern(pack: Pack, quote: string): Pattern | undefined {
  return (pack.patterns || []).find((p) => p.match.every((group) => saysAny(quote, group)));
}

/** Splits a notice into separate objections: numbered points, else lines, else sentences. */
export function splitNotice(notice: string): string[] {
  const text = notice.replace(/\r/g, "").trim();
  const header = /^(application reverted|form gst reg|notice|dear|sir|madam|ref|subject|to[ ,:])/i;
  let parts = text.split(/(?:^|\s)\(?\d{1,2}[.)]\s+(?=\S)/).map((s) => s.trim());
  if (parts.length > 1) parts = parts.slice(/^\(?\d{1,2}[.)]\s/.test(text) ? 0 : 1);
  else {
    parts = text.split(/\n+\s*(?:[-*•]\s*)?/).map((s) => s.replace(/^[-*•]\s*/, "").trim());
    const lines = parts.filter(Boolean).length > 1;
    if (!lines) parts = text.split(/(?<=[.;?])\s+(?=[A-Z])/).map((s) => s.trim());
    parts = parts.filter((s) => s.length > (lines ? 8 : 20) && !header.test(s));
  }
  parts = parts.filter(Boolean);
  return (parts.length ? parts : [text]).slice(0, 8).map((s) => s.slice(0, 800));
}

// ---- Reading values out of documents (fixed formats only)

const ADDRESS = /(?:(?:service address|supply address|address|premises|property)\s*:\s*|(?:premises|situated|located) at\s+)([^;\n]{5,160}?\b\d{6})\b/i;
const NAME = /\bName\s*:\s*([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,3})/;
const PERSON = /(?:Consumer name|Owner|Licensor|Landlord|Lessor)\s*:\s*(?:Shri |Smt\.? |Ms\.? |Mr\.? |Mrs\.? )?([A-Z][a-z]+(?: [A-Z][a-z]+){1,2})/;

function valueIn(p: Pattern, text: string): string | undefined {
  const m = p.value === "address" ? text.match(ADDRESS)?.[1] : p.value === "name" ? text.match(NAME)?.[1] : p.value ? text.match(p.value)?.[0] : undefined;
  return m?.trim().replace(/[.,]$/, "");
}

const titled = (d: Doc, words: string[]) => saysAny(d.title, words) || saysAny(d.text.slice(0, 60), words);
const trusted = (p: Pattern, c: CaseFile) => c.documents.filter((d) => titled(d, p.trust || []));
const fieldOf = (p: Pattern, c: CaseFile) => (p.fields || []).find((f) => f in c.application);

function meets(c: CaseFile, n: Need, among: Doc[]): Doc | undefined {
  return among.find((d) => titled(d, n.words) && !(n.notApplicant && (says(d.title, "applicant") || d.text.includes(c.owner))));
}

/** Works out what the papers on file support. Pure: the same case always gives the same answer. */
function candidate(p: Pattern, c: CaseFile): { value: string; from: Doc[]; others: Doc[] } | undefined {
  const docs = trusted(p, c);
  if (p.infer) {
    for (const rule of p.infer) {
      const from = (docs.length ? docs : c.documents).filter((d) => rule.when.test(d.text));
      if (from.length) return { value: rule.value, from: from.slice(0, 2), others: [] };
    }
    return undefined;
  }
  const found = docs.map((d) => ({ d, v: valueIn(p, d.text) })).filter((x): x is { d: Doc; v: string } => !!x.v);
  if (!found.length) return undefined;
  // Take the value most trusted documents agree on.
  const best = found.map((x) => x.v).sort((a, b) => found.filter((x) => norm(x.v) === norm(b)).length - found.filter((x) => norm(x.v) === norm(a)).length)[0];
  const others = c.documents.filter((d) => {
    const v = valueIn(p, d.text);
    return v && norm(v) !== norm(best) && !docs.includes(d);
  });
  return { value: best, from: found.filter((x) => norm(x.v) === norm(best)).map((x) => x.d).slice(0, 3), others };
}

// ---- The agent's turns

const toolResults = (history: History): ToolResult[] => history.flatMap((h) => (h.kind === "tools" ? h.results : []));
const ruleFound = (p: Pattern, history: History) => !!p.cite && toolResults(history).some((r) => r.tool === "lookup_rule" && r.result.includes(`[${p.cite},`));
const cite = (p: Pattern, history: History) => (ruleFound(p, history) ? ` [${p.cite}]` : "");

function handOver(history: History, why: string, call: ToolCall): AgentTurn {
  const last = history[history.length - 1];
  if (last?.kind === "tools" && last.thought.endsWith(HAND)) return { thought: "", actions: [] }; // the loop stops and escalates
  return { thought: `${why} ${HAND}`, actions: [call] };
}

function investigate(pack: Pack, c: CaseFile, o: Objection, p: Pattern): AgentTurn {
  const actions: ToolCall[] = [{ tool: "lookup_rule", args: { topic: p.ruleTopic || o.quote } }];
  const field = fieldOf(p, c);
  if (p.strategy === "correct-field") {
    if (field && !p.infer) for (const d of trusted(p, c).slice(0, 2)) actions.push({ tool: "check_match", args: { field, doc_id: d.id } });
    if (p.infer) for (const d of trusted(p, c).slice(0, 1)) actions.push({ tool: "read_document", args: { doc_id: d.id } });
    if (field) actions.push({ tool: "can_correct", args: { field } });
    if (p.alsoCheck && actions.length < 4) actions.push({ tool: p.alsoCheck, args: {} });
    return { thought: `This is about "${field || (p.fields || [])[0]}". I will look up the rule, compare the form with the papers on file and check whether the field may be corrected.`, actions };
  }
  if (p.strategy === "category") {
    if (p.tierTool) actions.unshift({ tool: p.tierTool, args: {} });
    for (const d of trusted(p, c).slice(0, 2)) actions.push({ tool: "read_document", args: { doc_id: d.id } });
    return { thought: "The category depends on arithmetic, so I will run the category check on the declared figures and read what the papers say.", actions };
  }
  const needs = p.needs || [];
  const relevant = c.documents.filter((d) => needs.some((n) => meets(c, n, [d])) || titled(d, p.support || []));
  for (const d of relevant.slice(0, 3)) actions.push({ tool: "read_document", args: { doc_id: d.id } });
  return {
    thought: p.strategy === "decline-demand" ? "Before collecting anything, I will check whether the rules allow this demand." : "I will look up what the rule asks for, then see which of those papers are on file.",
    actions,
  };
}

function correctField(pack: Pack, c: CaseFile, o: Objection, p: Pattern, history: History): AgentTurn {
  const field = fieldOf(p, c);
  const again: ToolCall = { tool: "lookup_rule", args: { topic: o.quote } };
  if (!field) return handOver(history, `The application has no field named "${(p.fields || []).join('" or "')}", so I cannot tell what to correct.`, again);
  const now = c.application[field];
  const found = candidate(p, c);
  if (!found) return handOver(history, `I could not read the right ${field.toLowerCase()} from any paper on file, and I will not guess one.`, again);
  const titles = list(found.from.map((d) => d.title));
  const attach = found.from.map((d) => d.id);

  if (norm(found.value) === norm(now)) {
    const stray = found.others.length ? ` A different value appears only in the ${list(found.others.map((d) => d.title))}, which is an error in that document.` : "";
    return {
      thought: `The form already agrees with the ${titles}. Nothing needs changing; the reply should say so and point to the paper.`,
      final: { reply: `The ${field} declared in the application is "${now}", which is the same as in the attached ${titles}.${stray} No correction to the application is required${cite(p, history)}.`, attach, changes: [] },
    };
  }
  const locked = toolResults(history).some((r) => r.tool === "can_correct" && r.args.field === field && r.result.startsWith("LOCKED"));
  if (locked)
    return handOver(history, `The form says "${now}" but the ${titles} says "${found.value}", and "${field}" is locked: it cannot be changed in a reply.`, { tool: "can_correct", args: { field } });

  let extra = "";
  const tier = p.alsoCheck ? toolResults(history).find((r) => r.tool === p.alsoCheck)?.result : undefined;
  const applied = c.application["Applied for"];
  if (tier && applied && tier.includes(`Correct tier: ${applied.split(" ")[0]}`)) {
    const basis = tier.match(/\[[A-Z]\d{1,2}\]/)?.[0]; // the tool names the rule it applied
    extra = ` The declared turnover and capacity stay within the limits for ${applied.split(" ")[0]}${basis ? ` ${basis}` : ""}, so the category applied for is unchanged.`;
  }
  return {
    thought: p.infer ? `The ${titles} shows what the business really does, so "${field}" should read "${found.value}".` : `The ${titles} ${found.from.length > 1 ? "give" : "gives"} "${found.value}". The form has "${now}", so the form is what needs correcting.`,
    final: {
      reply: `The ${field} was entered in the application as "${now}" in error. The correct entry is "${found.value}", as shown in the attached ${titles}. The application is corrected accordingly${cite(p, history)}.${extra}`,
      attach,
      changes: [{ field, to: found.value }],
    },
  };
}

function category(pack: Pack, c: CaseFile, o: Objection, p: Pattern, history: History): AgentTurn {
  const field = fieldOf(p, c);
  const applied = (c.application[p.appliedField || ""] || "").split(" ")[0];
  const tier = toolResults(history).find((r) => r.tool === p.tierTool)?.result;
  const again: ToolCall = { tool: "lookup_rule", args: { topic: o.quote } };
  if (!field || !applied || !tier) return handOver(history, "The form does not carry the figures or the category I need to check this.", again);
  const docs = trusted(p, c);
  if (tier.includes(`Correct tier: ${applied}`))
    return {
      thought: `The category check puts the declared figures inside ${applied}. The reply should state the figures and the limit.`,
      final: { reply: `The ${field} declared is ${c.application[field]}. On the declared figures the correct category is ${applied}${cite(p, history)}, which is the category applied for. No change is required.`, attach: docs.slice(0, 2).map((d) => d.id), changes: [] },
    };
  // The form's figure needs a different category. See whether a paper on file gives a different yearly figure.
  for (const d of docs) {
    const m = d.text.match(/Rs\.?\s*([\d,]{4,})\s*(?:a|per|every)\s*year|(?:annual|yearly)[^.]{0,40}?Rs\.?\s*([\d,]{4,})/i);
    const figure = m?.[1] || m?.[2];
    if (!figure || norm(figure) === norm(c.application[field])) continue;
    const recheck = runTool(pack, { ...c, application: { ...c.application, [field]: figure } }, { tool: p.tierTool!, args: {} });
    if (!recheck.includes(`Correct tier: ${applied}`)) continue;
    return {
      thought: `The form says ${c.application[field]}, but the ${d.title} says Rs ${figure} a year, and that figure is inside ${applied}. The form has a typing error.`,
      final: {
        reply: `The ${field} was entered as ${c.application[field]} through a typing error. The correct figure is Rs ${figure}, as stated in the attached ${d.title}. This is within the limit for ${applied}${cite(p, history)}, so the category applied for remains correct. The application is corrected.`,
        attach: [d.id],
        changes: [{ field, to: figure }],
      },
    };
  }
  return handOver(history, `On the declared figures the category check gives a different category from ${applied}, and no paper on file shows a different figure. A reply cannot change the category applied for.`, again);
}

function needsDocument(c: CaseFile, o: Objection, p: Pattern, history: History, qa: QA[]): AgentTurn {
  const needs = p.needs || [];
  const got = needs.map((n) => ({ n, d: meets(c, n, c.documents) }));
  const missing = got.filter((x) => !x.d).map((x) => x.n.label);
  const support = c.documents.filter((d) => titled(d, p.support || []) && !got.some((x) => x.d === d));
  const attach = [...got.flatMap((x) => (x.d ? [x.d] : [])), ...support].slice(0, 5);
  const titles = list(attach.map((d) => d.title));

  if (missing.length && !qa.length) {
    const person = c.documents.map((d) => ({ d, who: d.text.match(PERSON)?.[1] })).find((x) => x.who && x.who !== c.owner);
    const lead = person ? `The ${person.d.title} names ${person.who}. ` : "";
    return {
      thought: `The rule asks for ${list(needs.map((n) => n.label))}. Not on file: ${list(missing)}. I will not assume it exists; I will ask.`,
      ask: `${lead}To answer this the officer needs ${list(missing)}. Do you have ${missing.length > 1 ? "these papers" : "this paper"}? If you do not, say so plainly.`,
    };
  }
  const refused = /\b(no|not|none|never|cannot|can't|don't|dont|unable|nahi|nahin)\b/i.test(qa[qa.length - 1]?.answer || "");
  if (missing.length && !refused)
    return handOver(history, `The owner's answer suggests ${list(missing)} exists, but it is not among the documents on file, and I cannot attach a paper I have not seen. Add it to the documents and run again.`, { tool: "lookup_rule", args: { topic: p.ruleTopic || o.quote } });
  if (missing.length)
    return {
      thought: `After the owner's answer, ${list(missing)} is still not on file. I will not write a paper in someone else's name. The honest reply says what exists and what does not.`,
      final: {
        reply: `The applicant is not able to provide ${list(missing)} within the reply period.${attach.length ? ` The following are attached: ${titles}.` : ""} The applicant requests guidance on any other proof the officer will accept.`,
        attach: attach.map((d) => d.id),
        changes: [],
      },
    };
  const set = p.set && p.set.field in c.application && norm(c.application[p.set.field]) !== norm(p.set.to) ? [p.set] : [];
  return {
    thought: `Every paper the rule asks for is on file: ${titles}. The reply lists them${set.length ? ` and corrects "${set[0].field}"` : ""}.`,
    final: {
      reply: `The papers required for this query are attached: ${titles}${cite(p, history)}.${set.length ? ` The ${set[0].field} in the application is corrected from "${c.application[set[0].field]}" to "${set[0].to}".` : ""} It is requested that the query be closed on this basis.`,
      attach: attach.map((d) => d.id),
      changes: set.map((s) => ({ field: s.field, to: s.to })),
    },
  };
}

function declineDemand(c: CaseFile, o: Objection, p: Pattern, history: History): AgentTurn {
  if (!ruleFound(p, history)) return handOver(history, "The rules pack did not return a rule that covers this demand, so I have no ground to decline it.", { tool: "lookup_rule", args: { topic: o.quote } });
  const support = c.documents.filter((d) => titled(d, p.support || [])).slice(0, 4);
  return {
    thought: `Rule ${p.cite} covers this. The right reply is a polite one that cites the rule, not a scramble for papers the rule does not require.`,
    final: {
      reply: `${p.decline} [${p.cite}].${support.length ? ` The prescribed proof is already on record: ${list(support.map((d) => d.title))}.` : ""} It is respectfully requested that the application be processed on the documents uploaded.`,
      attach: support.map((d) => d.id),
      changes: [],
    },
  };
}

/** After a rejection the simulated agent can do one thing only: attach a paper the objection names that is already on file. */
function afterRejection(c: CaseFile, o: Objection, history: History): AgentTurn {
  const reason = (history[history.length - 1] as { verdict: Verdict }).verdict.reason;
  const prev = [...history].reverse().find((h) => h.kind === "draft") as { draft: Draft } | undefined;
  const skip = new Set(["card", "proof", "copy", "letter", "from", "with", "this", "that", "applicant", "the", "for", "and"]);
  const named = c.documents.filter((d) => {
    if (prev?.draft.attach.includes(d.id)) return false;
    const words = norm(d.title).split(" ").filter((w) => w.length >= 3 && !skip.has(w));
    const hits = words.filter((w) => says(reason, w)).length;
    return hits > 0 && hits / words.length >= 0.5;
  });
  if (!prev || !named.length)
    return handOver(history, "The objection does not name a paper that is on file and not yet attached. The simulated agent cannot weigh a new argument or write a new paper.", { tool: "lookup_rule", args: { topic: reason } });
  const titles = list(named.map((d) => d.title));
  return {
    thought: `The objection names the ${titles}, which is on file but was not attached. I am adding it. That is all the simulated agent can do with a new objection.`,
    final: { reply: `${prev.draft.reply} Also attached, as asked: ${titles}.`, attach: [...prev.draft.attach, ...named.map((d) => d.id)], changes: prev.draft.changes },
  };
}

// ---- The simulated officer: a fixed checklist per kind of objection

export function simReview(pack: Pack, c: CaseFile, o: Objection, d: Draft): Verdict {
  const p = matchPattern(pack, o.quote);
  const no = (reason: string): Verdict => ({ verdict: "reject", reason });
  if (!p) return no("The simulated officer has no checklist for this kind of objection.");
  const invented = [...d.reply.matchAll(/\[([A-Z]\d{1,2})\]/g)].map((m) => m[1]).filter((id) => !pack.rules.some((r) => r.id === id));
  if (invented.length) return no(`The reply cites a rule that is not in the rules: ${invented.join(", ")}.`);
  const attached = c.documents.filter((x) => d.attach.includes(x.id));

  if (p.strategy === "needs-document") {
    const missing = (p.needs || []).filter((n) => !meets(c, n, attached)).map((n) => n.label);
    if (missing.length) return no(`Not on record: ${list(missing)}. The query stands.`);
    if (p.set && p.set.field in c.application && norm(c.application[p.set.field]) !== norm(p.set.to) && !d.changes.some((ch) => ch.field === p.set!.field))
      return no(`The papers are in order, but "${p.set.field}" in the application still reads "${c.application[p.set.field]}".`);
    return { verdict: "accept", reason: `Every required paper is attached (${list(attached.map((x) => x.title))}). Query closed.` };
  }
  if (p.cite && pack.rules.some((r) => r.id === p.cite) && !d.reply.includes(`[${p.cite}]`)) return no("The reply does not state the rule it relies on.");
  if (p.strategy === "decline-demand") return { verdict: "accept", reason: `The demand is outside what rule ${p.cite} allows. Query dropped.` };
  if (!attached.length) return no("The reply makes a statement with no document behind it.");
  const change = d.changes.find((ch) => (p.fields || []).includes(ch.field));
  if (change && !p.infer && !attached.some((x) => norm(x.text).includes(norm(change.to))))
    return no(`The corrected value "${change.to}" does not appear in any attached document.`);
  return {
    verdict: "accept",
    reason: change ? `"${change.field}" is corrected and agrees with the ${list(attached.map((x) => x.title))}. Query closed.` : `The application agrees with the ${list(attached.map((x) => x.title))}. Query closed.`,
  };
}

export function simBrain(pace = 1): Brain {
  return {
    async parseNotice(pack, c) {
      await wait(700 * pace);
      return splitNotice(c.notice).map((quote, i) => {
        const p = matchPattern(pack, quote);
        return {
          id: `O${i + 1}`,
          title: p?.title || "Not recognised by the simulated agent",
          quote,
          plain: p?.plain || "The simulated agent does not recognise this kind of objection, so it cannot explain or answer it.",
          plainHi: p?.plainHi || "सिम्युलेटेड एजेंट इस तरह की आपत्ति को नहीं पहचानता, इसलिए वह इसे समझा या इसका जवाब नहीं दे सकता।",
        };
      });
    },
    async nextTurn(pack, c, o, history, qa) {
      await wait(900 * pace);
      const p = matchPattern(pack, o.quote);
      const last = history[history.length - 1];
      if (last?.kind === "officer" && last.verdict.verdict === "reject") return afterRejection(c, o, history);
      if (last?.kind === "tools" && last.thought.endsWith(HAND)) return { thought: "", actions: [] };
      if (!p) return handOver(history, "I do not recognise this kind of objection. The simulated agent only knows a fixed list of them and will not guess.", { tool: "lookup_rule", args: { topic: o.quote } });
      if (!history.some((h) => h.kind === "tools")) return investigate(pack, c, o, p);
      if (p.strategy === "correct-field") return correctField(pack, c, o, p, history);
      if (p.strategy === "category") return category(pack, c, o, p, history);
      if (p.strategy === "needs-document") return needsDocument(c, o, p, history, qa);
      return declineDemand(c, o, p, history);
    },
    async officerReview(pack, c, o, draft) {
      await wait(900 * pace);
      return simReview(pack, c, o, draft);
    },
  };
}
