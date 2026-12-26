import type { Pack } from "@/core/types";
import { kiranaCase, kiranaScript } from "./cases/kirana";
import { pickleCase, pickleScript } from "./cases/pickle";
import { LETTERS } from "./letters";
import { PATTERNS } from "./patterns";
import { RULES, tierFor } from "./rules";

const digits = (s: string | undefined) => Number((s || "0").replace(/[^0-9.]/g, ""));

export const fssaiPack: Pack = {
  id: "fssai",
  name: "Food licence (FSSAI)",
  officer: "FSSAI Designated Officer",
  portal: "FoSCoS",
  replyWindowDays: 30, // rule R4
  patterns: PATTERNS,
  rules: RULES,
  tools: [
    {
      name: "check_tier",
      help: "check_tier {} : which FSSAI tier (Registration / State / Central) the declared turnover and capacity qualify for.",
      run: (c) => {
        const turnover = digits(c.application["Annual turnover (Rs)"]);
        const capacity = digits(c.application["Production capacity (kg/day)"]);
        return `Declared turnover Rs ${turnover.toLocaleString("en-IN")}, capacity ${capacity} kg/day. Correct tier: ${tierFor(turnover, capacity)} Applied for: ${c.application["Applied for"] || "not stated"}.`;
      },
    },
  ],
  letters: LETTERS,
  cases: [pickleCase, kiranaCase],
  scripts: { [pickleCase.id]: pickleScript, [kiranaCase.id]: kiranaScript },
};
