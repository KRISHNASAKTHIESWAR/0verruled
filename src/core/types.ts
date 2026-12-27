export type Doc = { id: string; title: string; text: string };

export type Hint = { keywords: string[]; answer: string; addDoc?: Doc };

export type CaseFile = {
  id: string;
  packId: string; // which rules pack this case belongs to
  title: string;
  blurb: string;
  owner: string;
  application: Record<string, string>;
  documents: Doc[];
  notice: string;
  noticeDate: string; // ISO date the application was reverted
  hints?: Hint[]; // demo only: suggested owner answers
};

export type Objection = {
  id: string;
  title: string;
  quote: string; // officer's words
  plain: string; // plain English
  plainHi: string; // plain Hindi
};

export type ToolCall = { tool: string; args: Record<string, string> };
export type ToolResult = ToolCall & { result: string };

export type Draft = {
  reply: string;
  attach: string[];
  changes: { field: string; to: string }[];
};

export type AgentTurn =
  | { thought: string; actions: ToolCall[] }
  | { thought: string; ask: string; letter?: string } // letter: id of a template already drafted with draft_letter
  | { thought: string; final: Draft };

export type Verdict = { verdict: "accept" | "reject"; reason: string };

export type QA = { objectionId: string; question: string; answer: string };

export type Resolved = { objectionId: string; draft: Draft; rounds: number };

export type RunRequest = {
  caseFile: CaseFile;
  objections?: Objection[];
  answers?: QA[];
  resolved?: Resolved[];
  humanObjection?: { objectionId: string; text: string };
  forceReplay?: boolean;
  useSim?: boolean; // run the rule-based simulated agent even when a saved run or a model is available
};

export type Ev =
  | { type: "mode"; mode: "live" | "replay" | "sim"; note?: string; restart?: boolean } // restart: the live model failed, so drop what it sent so far
  | { type: "status"; text: string }
  | { type: "objections"; items: Objection[] }
  | { type: "step"; objectionId: string; thought: string; actions: ToolResult[] }
  | { type: "question"; objectionId: string; question: string; letter?: Letter }
  | { type: "draft"; objectionId: string; round: number; thought: string; draft: Draft }
  | { type: "officer"; objectionId: string; round: number; verdict: Verdict; by: "agent" | "rules" | "human" }
  | { type: "resolved"; objectionId: string; draft: Draft; rounds: number }
  | { type: "escalated"; objectionId: string; reason: string }
  | { type: "done" }
  | { type: "error"; text: string };

// ---- Packs: one per kind of notice (food licence, GST, ...). Adding a pack adds a whole new domain.

export type Rule = {
  id: string;
  topic: string;
  keywords: string[];
  text: string;
  basis: "official" | "practice"; // official text, or widely reported practice
  source: string;
};

export type ToolDef = {
  name: string;
  help: string; // one line shown to the model
  run: (c: CaseFile, args: Record<string, string>) => string; // must be deterministic
};

/**
 * A letter that a third person (a landlord, a relative) has to sign. The agent may draft the wording.
 * It never signs one, and a draft is not a document on file until the owner uploads the signed copy.
 */
export type LetterTemplate = {
  id: string;
  title: string;
  whenToUse: string; // one line shown to the model
  needs: string[]; // facts the agent must supply; "signer" is always one of them
  note: string; // shown to the owner under the draft: where the requirement comes from, what else to send
  render: (facts: Record<string, string>) => string;
};

export type Letter = { templateId: string; title: string; signer: string; text: string; note: string };

export type Script = {
  objections: Objection[];
  plays: Record<string, { turns: AgentTurn[]; verdicts: Verdict[] }>;
};

// ---- Patterns: what the simulated agent (no model) can recognise. Data, so a pack can add more.

export type Need = {
  label: string; // how the paper is named to the owner and the officer
  words: string[]; // a document counts if its title (or opening words) contains one of these
  notApplicant?: boolean; // the paper must belong to someone other than the applicant
};

export type Pattern = {
  id: string;
  match: string[][]; // every group must have at least one phrase present in the objection
  title: string;
  plain: string;
  plainHi: string;
  ruleTopic?: string; // what to look up in the rules pack
  cite?: string; // the rule a reply should cite, used only if the lookup returns it
  strategy: "correct-field" | "needs-document" | "decline-demand" | "category";
  fields?: string[]; // correct-field, category: the application field concerned (first one that exists)
  value?: "address" | "name" | RegExp; // correct-field: how to read the right value out of a document
  infer?: { when: RegExp; value: string }[]; // correct-field: or decide the value from what a document says
  trust?: string[]; // title words of the documents trusted for that value
  alsoCheck?: string; // correct-field: a pack tool whose result is added to the reply
  tierTool?: string; // category: the pack tool that works out the right category
  appliedField?: string; // category: the field holding the category applied for
  needs?: Need[]; // needs-document: every paper the officer must see
  support?: string[]; // title words of papers attached alongside
  set?: { field: string; to: string }; // needs-document: a field to correct once the papers are in
  decline?: string; // decline-demand: the sentence that answers the demand
};

export type Pack = {
  id: string;
  name: string; // "Food licence (FSSAI)"
  officer: string; // who the officer agent plays
  portal: string; // where the owner submits the reply
  replyWindowDays: number;
  workingDays?: boolean; // count the window in working days (Mon-Fri; public holidays are not modelled)
  lockedFields?: string[]; // application fields a reply is not allowed to correct
  patterns?: Pattern[]; // objection kinds the simulated agent recognises, most specific first
  rules: Rule[];
  tools: ToolDef[]; // pack-specific checks, added to the shared ones
  letters?: LetterTemplate[]; // letters the agent may draft for a third person to sign
  cases: CaseFile[];
  scripts: Record<string, Script>; // saved runs, by case id
};
