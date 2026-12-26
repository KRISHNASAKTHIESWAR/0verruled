import { connection } from "next/server";
import { PACKS } from "@/packs";
import { hasKey } from "@/providers/gemini";

export async function GET() {
  await connection(); // read the environment at request time, not build time
  return Response.json({
    live: hasKey(),
    packs: PACKS.map((p) => ({ id: p.id, name: p.name, portal: p.portal, replyWindowDays: p.replyWindowDays })),
    cases: PACKS.flatMap((p) => p.cases),
  });
}
