import type { AgentTurn, CaseFile, Draft, Objection, Pack, QA, ToolResult, Verdict } from "./types";

/** What has happened so far on one objection. */
export type History = (
  | { kind: "tools"; thought: string; results: ToolResult[] }
  | { kind: "draft"; draft: Draft }
  | { kind: "officer"; verdict: Verdict }
)[];

/**
 * The thinking part of the agent. The loop in agent.ts does not care whether this is a
 * live model or a saved run, which keeps the loop testable without any network.
 */
export interface Brain {
  parseNotice(pack: Pack, c: CaseFile): Promise<Objection[]>;
  nextTurn(pack: Pack, c: CaseFile, o: Objection, history: History, qa: QA[]): Promise<AgentTurn>;
  officerReview(pack: Pack, c: CaseFile, o: Objection, draft: Draft): Promise<Verdict>;
}
