import { clientKey, limiter } from "@/core/limit";
import { askJSON, credsFrom, explain, providerOf, scrub } from "@/providers/llm";

export const maxDuration = 60;

const probeLimit = limiter(6, 10 * 60_000);

// Says whether a model is connected. With ?probe=1 it also makes one tiny call and reports how long it took,
// which is the quickest way to tell a slow or refused model from a bug in the agent.
export async function GET(request: Request) {
  const { creds, own, error } = credsFrom(request);
  if (error) return Response.json({ error }, { status: 400 });
  const provider = creds ? providerOf(creds.provider) : null;
  const base = { connected: !!creds, key: creds ? (own ? "yours" : "server") : null, provider: provider?.name ?? null, model: creds ? creds.model || provider?.defaultModel : null };
  if (!creds || new URL(request.url).searchParams.get("probe") !== "1") return Response.json(base, { headers: { "cache-control": "no-store" } });

  const quota = probeLimit.take(clientKey(request));
  if (!quota.ok) return Response.json({ ...base, error: `Too many checks. Try again in ${quota.retryAfter} seconds.` }, { status: 429 });
  const started = Date.now();
  try {
    await askJSON<{ ok: boolean }>(creds, "Reply with JSON only.", 'Return exactly {"ok":true}', 0, { attempts: 1, timeoutMs: 45_000 });
    return Response.json({ ...base, ok: true, ms: Date.now() - started }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    const text = scrub(err instanceof Error ? err.message : String(err), creds);
    return Response.json({ ...base, ok: false, ms: Date.now() - started, error: explain(text), detail: text.slice(0, 200) }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
