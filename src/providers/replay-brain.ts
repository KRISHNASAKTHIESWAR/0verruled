import type { Brain } from "@/core/brain";
import type { Script } from "@/core/types";

const wait = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/**
 * Plays a saved run through the same agent loop and the same real tools.
 * Used when no API key is set, as a fallback if the model is unavailable, and in tests (pace 0).
 */
export function replayBrain(script: Script, pace = 1): Brain {
  const reviews: Record<string, number> = {};
  return {
    async parseNotice() {
      await wait(900 * pace);
      return script.objections;
    },
    async nextTurn(_pack, _c, o, history, qa) {
      await wait(1100 * pace);
      // Once the owner has answered, the saved question is skipped.
      const turns = script.plays[o.id].turns.filter((t) => !("ask" in t) || qa.length === 0);
      const i = history.filter((h) => h.kind !== "officer").length;
      return turns[i] ?? { thought: "The saved run has no further step for this.", actions: [] };
    },
    async officerReview(_pack, _c, o) {
      await wait(1300 * pace);
      const verdicts = script.plays[o.id].verdicts;
      const i = reviews[o.id] ?? 0;
      reviews[o.id] = i + 1;
      return verdicts[Math.min(i, verdicts.length - 1)];
    },
  };
}
