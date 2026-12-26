import type { Pack } from "@/core/types";
import { boutiqueCase, boutiqueScript } from "./cases/boutique";
import { repairShopCase, repairShopScript } from "./cases/repair-shop";
import { LETTERS } from "./letters";
import { PATTERNS } from "./patterns";
import { RULES } from "./rules";

export const gstPack: Pack = {
  id: "gst",
  name: "GST registration",
  officer: "GST Proper Officer",
  portal: "the GST portal",
  replyWindowDays: 7, // rule G1
  workingDays: true,
  lockedFields: ["PAN", "State", "Mobile number", "E-mail address"], // rule G5
  patterns: PATTERNS,
  rules: RULES,
  tools: [],
  letters: LETTERS,
  cases: [repairShopCase, boutiqueCase],
  scripts: { [repairShopCase.id]: repairShopScript, [boutiqueCase.id]: boutiqueScript },
};
