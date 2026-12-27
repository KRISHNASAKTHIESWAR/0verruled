import { run } from "@/core/agent";
import { clientKey, limiter } from "@/core/limit";
import { runRequestSchema } from "@/core/schema";
import type { Ev } from "@/core/types";
import { getPack } from "@/packs";
import { liveBrainWith } from "@/providers/live-brain";
import { credsFrom, explain, scrub } from "@/providers/llm";
import { replayBrain } from "@/providers/replay-brain";
import { simBrain } from "@/providers/sim-brain";

export const maxDuration = 300;

// The live model costs quota, so it gets a tighter limit than saved runs.
const liveLimit = limiter(12, 10 * 60_000);
const replayLimit = limiter(120, 10 * 60_000);

// After the server's own model fails, runs skip it for a while instead of making every visitor wait to find out again.
const REST_MS = 2 * 60_000;
let restUntil = 0;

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

  // Live model if there is a key; else the saved run if this case has one; else the rule-based simulated agent.
  const script = pack.scripts[req.caseFile.id];
  const { creds, own, error: credsError } = credsFrom(request);
  if (credsError) return bad(400, credsError);
  // What answers when no model does: the saved run if this case has one, else the simulated agent.
  const backup = script && !req.useSim ? "replay" : "sim";
  const hasBackup = backup === "replay" || !!pack.patterns?.length;
  const backupBrain = () => (backup === "replay" ? replayBrain(script) : simBrain());
  const wantsLive = !!creds && !req.forceReplay && !req.useSim;
  // A visitor's own key is always used. The server's model gives way to the backup while it is resting or over its limit.
  const canSwitch = wantsLive && !own && hasBackup && !req.humanObjection;
  const spare = canSwitch && (Date.now() < restUntil || !liveLimit.take(clientKey(request)).ok);
  const live = wantsLive && !spare;
  const mode = live ? "live" : backup;
  if (mode !== "live" && !hasBackup) return bad(503, "This case needs the live model, and no API key is configured on the server.");
  const quota = (live && !canSwitch ? liveLimit : replayLimit).take(clientKey(request));
  if (!quota.ok) return bad(429, `Too many runs from this address. Try again in ${quota.retryAfter} seconds.`, { "retry-after": String(quota.retryAfter) });
  const brain = live ? liveBrainWith(creds!, canSwitch ? { attempts: 2, timeoutMs: 35_000 } : undefined) : backupBrain();
  const busy = `The live model is busy, so this is ${backup === "replay" ? "the saved run of this case" : "the simulated agent"}. To use a live model, connect your own key at the top.`;

  // A saved run only knows its own objections. When a run began on the live model and resumes here, it starts again from the notice.
  const foreign = spare && backup === "replay" && !!req.objections?.some((o) => !script.objections.some((x) => x.id === o.id && x.title === o.title));
  const fresh = { caseFile: req.caseFile, answers: req.answers };

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const emit = (e: Ev) => ctrl.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        emit({ type: "mode", mode, ...(spare ? { note: busy } : {}), ...(foreign ? { restart: true } : {}) });
        await run(brain, pack, foreign ? fresh : req, emit);
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        const text = creds ? scrub(raw, creds) : raw; // a key must never reach the log or the page
        console.error("[run] failed:", text);
        if (canSwitch && live) {
          restUntil = Date.now() + REST_MS;
          try {
            emit({ type: "mode", mode: backup, note: busy, restart: true });
            await run(backupBrain(), pack, fresh, emit);
          } catch (again) {
            console.error("[run] backup failed:", again);
            emit({ type: "error", text: "This run could not finish. Press Start over to try again." });
          }
        } else emit({ type: "error", text: mode === "live" ? `${explain(text)} (${text.slice(0, 160)})` : text });
      }
      ctrl.close();
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
  });
}
