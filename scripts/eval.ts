import { writeFileSync } from "node:fs";
import { PACKS } from "@/packs";
import { hasKey } from "@/providers/gemini";
import { liveBrain } from "@/providers/live-brain";
import { replayBrain } from "@/providers/replay-brain";
import { runScorecard } from "@/evals/run";

// pnpm eval: runs every case and the guard suite, prints the result and writes src/evals/scorecard.json.
// With GEMINI_API_KEY set (in .env.local) the cases run on the live model; otherwise on the saved runs.

const live = hasKey() && !process.argv.includes("--saved");

const card = await runScorecard({
  mode: live ? "live model" : "saved runs",
  packs: PACKS,
  brainFor: (pack, c) => (live ? liveBrain : pack.scripts[c.id] ? replayBrain(pack.scripts[c.id], 0) : null),
});

const out = new URL("../src/evals/scorecard.json", import.meta.url);
writeFileSync(out, JSON.stringify(card, null, 2) + "\n");

const t = card.totals;
console.log(`\nScorecard (${card.mode})\n`);
console.table(
  card.cases.map((c) => ({
    case: c.title,
    objections: c.objections,
    answered: c.resolved,
    "to a person": c.escalated,
    unfinished: c.unfinished,
    "officer rejections": c.officerRejections,
    checks: `${c.checks.filter((k) => k.status === "pass").length}/${c.checks.filter((k) => k.status !== "n/a").length}`,
    result: c.pass ? "pass" : "FAIL",
  })),
);
for (const c of card.cases) {
  if (c.note) console.log(`  ${c.title}: ${c.note}`);
  for (const k of c.checks.filter((k) => k.status === "fail")) console.log(`  ${c.title}: FAIL ${k.label}. ${k.detail}`);
}
for (const g of card.guards.filter((g) => !g.pass)) console.log(`  Guard FAIL ${g.id}: expected "${g.expect}", got "${g.got}"`);

console.log(`\nCases passing:        ${t.casesPassing}/${t.cases}`);
console.log(`Objections answered:  ${t.resolved}/${t.objections} (${t.escalated} handed to a person, ${t.unfinished} unfinished)`);
console.log(`Checks passing:       ${t.checksPassing}/${t.checks}`);
console.log(`Guard rails holding:  ${t.guardsPassing}/${t.guards} (no model involved)`);
if (!live) console.log("\nThese numbers come from saved runs. They check the loop, tools and guard rails, not the live model.");
console.log(`\nWrote ${out.pathname}\n`);

process.exit(t.casesPassing === t.cases && t.guardsPassing === t.guards ? 0 : 1);
