import { connection } from "next/server";
import { daysLeft } from "@/core/pack";
import { PACKS } from "@/packs";
import { PROVIDERS, serverCreds, visionCreds } from "@/providers/llm";

export async function GET(request: Request) {
  await connection(); // read the environment at request time, not build time
  return Response.json({
    live: !!serverCreds(request),
    photo: !!visionCreds(serverCreds(request)), // photos need a model that can see
    // Providers a visitor can connect with their own key.
    providers: PROVIDERS.filter((p) => !p.serverOnly).map((p) => ({ id: p.id, name: p.name, defaultModel: p.defaultModel, vision: p.vision, keyUrl: p.keyUrl })),
    // With no key, cases without a saved run are answered by the rule-based simulated agent.
    sim: PACKS.some((p) => p.patterns?.length),
    packs: PACKS.map((p) => ({ id: p.id, name: p.name, portal: p.portal, replyWindowDays: p.replyWindowDays, unit: p.workingDays ? "working days" : "days",
      // The page shows the text and source behind every rule a reply cites.
      rules: p.rules.map((r) => ({ id: r.id, topic: r.topic, text: r.text, basis: r.basis, source: r.source })),
    })),
    // Deadlines are worked out on the server so every pack counts in its own unit.
    deadlines: Object.fromEntries(PACKS.flatMap((p) => p.cases.map((c) => [c.id, daysLeft(p, c.noticeDate)]))),
    cases: PACKS.flatMap((p) => p.cases),
  });
}
