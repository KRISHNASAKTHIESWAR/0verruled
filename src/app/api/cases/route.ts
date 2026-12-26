import { connection } from "next/server";
import { daysLeft } from "@/core/pack";
import { PACKS } from "@/packs";
import { hasKey } from "@/providers/gemini";

export async function GET() {
  await connection(); // read the environment at request time, not build time
  return Response.json({
    live: hasKey(),
    packs: PACKS.map((p) => ({ id: p.id, name: p.name, portal: p.portal, replyWindowDays: p.replyWindowDays, unit: p.workingDays ? "working days" : "days" })),
    // Deadlines are worked out on the server so every pack counts in its own unit.
    deadlines: Object.fromEntries(PACKS.flatMap((p) => p.cases.map((c) => [c.id, daysLeft(p, c.noticeDate)]))),
    cases: PACKS.flatMap((p) => p.cases),
  });
}
