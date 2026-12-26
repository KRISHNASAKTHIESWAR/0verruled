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
};

export type Ev =
  | { type: "mode"; mode: "live" | "replay"; note?: string }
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

export type Pack = {
  id: string;
  name: string; // "Food licence (FSSAI)"
  officer: string; // who the officer agent plays
  portal: string; // where the owner submits the reply
  replyWindowDays: number;
  workingDays?: boolean; // count the window in working days (Mon-Fri; public holidays are not modelled)
  lockedFields?: string[]; // application fields a reply is not allowed to correct
  rules: Rule[];
  tools: ToolDef[]; // pack-specific checks, added to the shared ones
  letters?: LetterTemplate[]; // letters the agent may draft for a third person to sign
  cases: CaseFile[];
  scripts: Record<string, Script>; // saved runs, by case id
};
