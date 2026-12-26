import { run } from "@/core/agent";
import { clientKey, limiter } from "@/core/limit";
import { runRequestSchema } from "@/core/schema";
import type { Ev } from "@/core/types";
import { getPack } from "@/packs";
import { hasKey } from "@/providers/gemini";
import { liveBrain } from "@/providers/live-brain";
import { replayBrain } from "@/providers/replay-brain";

export const maxDuration = 300;

// The live model costs quota, so it gets a tighter limit than saved runs.
const liveLimit = limiter(12, 10 * 60_000);
const replayLimit = limiter(120, 10 * 60_000);

const bad = (status: number, error: string, headers?: HeadersInit) => Response.json({ error }, { status, headers });

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return bad(400, "The request body is not valid JSON.");
  }
  const parsed = runRequestSchema.safeParse(json);
  if (!parsed.success) return bad(400, `Invalid request: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
  const req = parsed.data;

  const pack = getPack(req.caseFile.packId);
  if (!pack) return bad(400, `Unknown rules pack "${req.caseFile.packId}".`);

  const live = hasKey() && !req.forceReplay;
  const script = pack.scripts[req.caseFile.id];
  if (!live && !script) return bad(503, "This case needs the live model, and no API key is configured on the server.");
  const quota = (live ? liveLimit : replayLimit).take(clientKey(request));
  if (!quota.ok) return bad(429, `Too many runs from this address. Try again in ${quota.retryAfter} seconds.`, { "retry-after": String(quota.retryAfter) });
  const brain = live ? liveBrain : replayBrain(script);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const emit = (e: Ev) => ctrl.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        emit({ type: "mode", mode: live ? "live" : "replay" });
        await run(brain, pack, req, emit);
      } catch (err) {
        console.error("[run] failed", err);
        emit({ type: "error", text: err instanceof Error ? err.message : String(err) });
      }
      ctrl.close();
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
  });
}
