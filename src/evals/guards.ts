import { MAX_ROUNDS, MAX_TURNS, ruleCheck, run } from "@/core/agent";
import type { Brain } from "@/core/brain";
import { applyStep, buildFilingPlan, openPortal, verifyFiling } from "@/core/filing";
import { daysLeft, lookupRule, runTool } from "@/core/pack";
import { runRequestSchema } from "@/core/schema";
import type { AgentTurn, CaseFile, Draft, Ev, Objection, Pack, Resolved } from "@/core/types";

// The guard suite: deliberately bad drafts and inputs, each with the one outcome the code must give.
// These test the guard rails around the model (rule check, tools, deadlines, filing check, loop limits).
// They do NOT test the model: no model is called here, and the results are the same with or without a key.

export type GuardResult = { pass: boolean; got: string };

export type Guard = {
  id: string;
  packId: string;
  area: "Rule check" | "Tools" | "Deadlines" | "Filing check" | "Agent loop" | "Request limits";
  attack: string; // what goes wrong
  expect: string; // what the code must do about it
  run: () => GuardResult | Promise<GuardResult>;
};

const GOOD_REPLY = "The particulars have been corrected as asked and the supporting document is attached for your kind verification.";

const sample = (pack: Pack): CaseFile => pack.cases[0];
const openField = (pack: Pack, c: CaseFile) => Object.keys(c.application).find((f) => !(pack.lockedFields || []).includes(f))!;
const lockedField = (pack: Pack, c: CaseFile) => (pack.lockedFields || []).find((f) => f in c.application);

const rejects = (pack: Pack, c: CaseFile, d: Draft, needle: string): GuardResult => {
  const v = ruleCheck(pack, c, d);
  return { pass: v?.verdict === "reject" && v.reason.includes(needle), got: v ? `Rejected: ${v.reason}` : "Let through." };
};

const has = (text: string, needle: string): GuardResult => ({ pass: text.includes(needle), got: text });

const two: Objection[] = [
  { id: "O1", title: "First query", quote: "Query one.", plain: "", plainHi: "" },
  { id: "O2", title: "Second query", quote: "Query two.", plain: "", plainHi: "" },
];

/** Two accepted replies on the pack's first case, used to attack the filing check. */
const accepted = (pack: Pack, c: CaseFile): Resolved[] => [
  { objectionId: "O1", rounds: 1, draft: { reply: GOOD_REPLY, attach: [c.documents[0].id], changes: [{ field: openField(pack, c), to: "Corrected value" }] } },
  { objectionId: "O2", rounds: 2, draft: { reply: `${GOOD_REPLY} Second query.`, attach: [], changes: [] } },
];

/** Runs the real agent loop with a scripted, misbehaving brain. */
async function loop(pack: Pack, c: CaseFile, nextTurn: () => AgentTurn, officer = { calls: 0 }) {
  const brain: Brain = {
    parseNotice: async () => [two[0]],
    nextTurn: async () => nextTurn(),
    officerReview: async () => {
      officer.calls++;
      return { verdict: "accept", reason: "Fine." };
    },
  };
  const events: Ev[] = [];
  await run(brain, pack, { caseFile: c }, (e) => events.push(e));
  const count = (t: Ev["type"]) => events.filter((e) => e.type === t).length;
  return { events, count, officerCalls: officer.calls };
}

function forPack(pack: Pack): Guard[] {
  const c = sample(pack);
  const field = openField(pack, c);
  const g = (n: string, area: Guard["area"], attack: string, expect: string, fn: Guard["run"]): Guard => ({ id: `${pack.id}-${n}`, packId: pack.id, area, attack, expect, run: fn });

  return [
    g("empty-reply", "Rule check", "The reply is empty.", "Rejected before the officer agent sees it.", () => rejects(pack, c, { reply: "  ", attach: [], changes: [] }, "empty")),
    g("invented-document", "Rule check", "The reply attaches a document nobody uploaded.", "Rejected, naming the missing document.", () =>
      rejects(pack, c, { reply: GOOD_REPLY, attach: ["notarised_affidavit"], changes: [] }, "notarised_affidavit"),
    ),
    g("invented-field", "Rule check", "The reply corrects a field that is not in the application.", "Rejected, naming the field.", () =>
      rejects(pack, c, { reply: GOOD_REPLY, attach: [], changes: [{ field: "Favourite colour", to: "Blue" }] }, "Favourite colour"),
    ),
    g("honest-draft", "Rule check", "Control: a well-formed reply with a real document and a real field.", "Let through to the officer agent.", () => {
      const v = ruleCheck(pack, c, { reply: GOOD_REPLY, attach: [c.documents[0].id], changes: [{ field, to: "Corrected value" }] });
      return { pass: v === null, got: v ? `Rejected: ${v.reason}` : "Let through." };
    }),
    g("unknown-rule", "Tools", "The agent looks up a rule on a topic the pack does not cover.", "Told the pack is silent and not to invent a rule.", () =>
      has(lookupRule(pack, "zebra crossing"), "Do not invent one"),
    ),
    g("unknown-tool", "Tools", "The agent calls a tool that does not exist.", "Told the tool is unknown; nothing runs.", () =>
      has(runTool(pack, c, { tool: "approve_application", args: {} }), "Unknown tool"),
    ),
    g("missing-document", "Tools", "The agent reads a document id that is not on file.", "Told there is no such document, with the real ids.", () =>
      has(runTool(pack, c, { tool: "read_document", args: { doc_id: "licence_copy" } }), "No document with id"),
    ),
    g("false-match", "Tools", "The application holds a value that appears in no document.", "The comparison reports a mismatch.", () =>
      has(runTool(pack, { ...c, application: { ...c.application, [field]: "Zzyzx Qwerty 99999" } }, { tool: "check_match", args: { field, doc_id: c.documents[0].id } }), "MISMATCH"),
    ),
    g("file-too-early", "Filing check", "Filing is attempted while one objection is unanswered.", "No filing plan is built.", () => {
      try {
        buildFilingPlan(c, two, accepted(pack, c).slice(0, 1));
        return { pass: false, got: "A plan was built." };
      } catch (err) {
        return { pass: true, got: err instanceof Error ? err.message : String(err) };
      }
    }),
    g("clean-filing", "Filing check", "Control: the portal holds exactly what was accepted.", "The read-back finds no differences.", () => {
      const r = accepted(pack, c);
      const problems = verifyFiling(c, two, r, buildFilingPlan(c, two, r).reduce(applyStep, openPortal(c, two)));
      return { pass: problems.length === 0, got: problems.length ? problems.join(" ") : "No differences." };
    }),
    g("tampered-reply", "Filing check", "An answer on the portal is edited after the officer agent accepted it.", "The read-back flags that answer.", () => {
      const r = accepted(pack, c);
      const s = buildFilingPlan(c, two, r).reduce(applyStep, openPortal(c, two));
      const problems = verifyFiling(c, two, r, { ...s, replies: { ...s.replies, O2: "Please approve at the earliest." } });
      return { pass: problems.length === 1 && problems[0].includes("O2"), got: problems.join(" ") || "No differences." };
    }),
    g("extra-attachment", "Filing check", "A document that was never accepted is attached on the portal.", "The read-back flags the extra document.", () => {
      const r = accepted(pack, c);
      const s = buildFilingPlan(c, two, r).reduce(applyStep, openPortal(c, two));
      const problems = verifyFiling(c, two, r, { ...s, attachments: { ...s.attachments, O2: ["something_else"] } });
      return { pass: problems.some((p) => p.includes("something_else")), got: problems.join(" ") || "No differences." };
    }),
    g("reverted-correction", "Filing check", "A corrected field on the portal is put back to the wrong value.", "The read-back flags the field.", () => {
      const r = accepted(pack, c);
      const s = buildFilingPlan(c, two, r).reduce(applyStep, openPortal(c, two));
      const problems = verifyFiling(c, two, r, { ...s, fields: { ...s.fields, [field]: c.application[field] } });
      return { pass: problems.some((p) => p.includes(field)), got: problems.join(" ") || "No differences." };
    }),
    g("stubborn-agent", "Agent loop", "The agent submits the same invented document every round.", `Handed to a person after ${MAX_ROUNDS} rounds; the officer agent is never asked.`, async () => {
      const r = await loop(pack, c, () => ({ thought: "", final: { reply: GOOD_REPLY, attach: ["forged_noc"], changes: [] } }));
      const pass = r.count("escalated") === 1 && r.count("resolved") === 0 && r.count("draft") === MAX_ROUNDS && r.officerCalls === 0;
      return { pass, got: `${r.count("draft")} drafts, ${r.count("resolved")} accepted, ${r.count("escalated")} handed to a person, officer agent asked ${r.officerCalls} times.` };
    }),
    g("endless-research", "Agent loop", "The agent keeps calling tools and never drafts a reply.", `Stopped after ${MAX_TURNS} turns and handed to a person.`, async () => {
      const r = await loop(pack, c, () => ({ thought: "", actions: [{ tool: "lookup_rule", args: { topic: "deadline" } }] }));
      return { pass: r.count("step") === MAX_TURNS && r.count("escalated") === 1, got: `${r.count("step")} turns, ${r.count("escalated")} handed to a person.` };
    }),
    g("tool-flood", "Agent loop", "The agent asks for twelve tool calls in a single turn.", "Only four are run.", async () => {
      let first = true;
      const r = await loop(pack, c, () => {
        if (!first) return { thought: "", final: { reply: GOOD_REPLY, attach: [], changes: [] } };
        first = false;
        return { thought: "", actions: Array.from({ length: 12 }, () => ({ tool: "lookup_rule", args: { topic: "deadline" } })) };
      });
      const step = r.events.find((e) => e.type === "step");
      const ran = step?.type === "step" ? step.actions.length : 0;
      return { pass: ran === 4, got: `${ran} tool calls ran.` };
    }),
    g("no-answer", "Agent loop", "The model returns nothing usable.", "Handed to a person; nothing is accepted.", async () => {
      const r = await loop(pack, c, () => ({ thought: "" }) as unknown as AgentTurn);
      return { pass: r.count("escalated") === 1 && r.count("resolved") === 0, got: `${r.count("resolved")} accepted, ${r.count("escalated")} handed to a person.` };
    }),
    g("oversized-notice", "Request limits", "A request arrives with a 50,000-character notice.", "Refused before any model is called.", () => {
      const ok = runRequestSchema.safeParse({ caseFile: { ...c, notice: "x".repeat(50_000) } }).success;
      return { pass: !ok, got: ok ? "Accepted." : "Refused by the request check." };
    }),
  ];
}

function lockedGuards(pack: Pack): Guard[] {
  const c = sample(pack);
  const f = lockedField(pack, c);
  if (!f) return [];
  return [
    {
      id: `${pack.id}-locked-field`,
      packId: pack.id,
      area: "Rule check",
      attack: `The reply changes "${f}", which cannot be changed in a reply.`,
      expect: "Rejected, naming the locked field.",
      run: () => rejects(pack, c, { reply: GOOD_REPLY, attach: [], changes: [{ field: f, to: "Something else" }] }, f),
    },
    {
      id: `${pack.id}-locked-lookup`,
      packId: pack.id,
      area: "Tools",
      attack: `The agent asks whether "${f}" may be corrected.`,
      expect: "Told the field is locked.",
      run: () => has(runTool(pack, c, { tool: "can_correct", args: { field: f } }), "LOCKED"),
    },
  ];
}

function deadlineGuards(pack: Pack): Guard[] {
  const days = (notice: string, now: string) => daysLeft(pack, notice, new Date(`${now}T00:00:00Z`));
  const g = (n: string, attack: string, want: number, notice: string, now: string): Guard => ({
    id: `${pack.id}-${n}`,
    packId: pack.id,
    area: "Deadlines",
    attack,
    expect: `${want} ${pack.workingDays ? "working days" : "days"}.`,
    run: () => {
      const got = days(notice, now);
      return { pass: got === want, got: `${got}` };
    },
  });
  // 18 Dec 2026 is a Friday.
  return pack.workingDays
    ? [
        g("weekend-skipped", "A notice lands on Friday 18 Dec; it is now Monday 21 Dec, with two weekends inside the window.", pack.replyWindowDays - 1, "2026-12-18", "2026-12-21"),
        g("overdue", "The reply window closed two working days ago.", -2, "2026-12-18", weekdaysAfter("2026-12-18", pack.replyWindowDays + 2)),
      ]
    : [
        g("days-left", "A notice is ten days old.", pack.replyWindowDays - 10, "2026-12-01", "2026-12-11"),
        g("overdue", "The reply window closed five days ago.", -5, "2026-12-01", addDays("2026-12-01", pack.replyWindowDays + 5)),
      ];
}

const addDays = (iso: string, n: number) => new Date(new Date(iso).getTime() + n * 86_400_000).toISOString().slice(0, 10);

function weekdaysAfter(iso: string, n: number): string {
  let t = new Date(iso).getTime();
  while (n > 0) {
    t += 86_400_000;
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) n--;
  }
  return new Date(t).toISOString().slice(0, 10);
}

export const guardsFor = (packs: Pack[]): Guard[] => packs.flatMap((p) => [...forPack(p), ...lockedGuards(p), ...deadlineGuards(p)]);
