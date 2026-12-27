// The one place that talks to a language model. Two wire formats cover every provider offered:
// Google's generateContent, and the chat-completions format most other providers share.
// Addresses come from the fixed list below and never from a request, so a caller cannot point this at another host.

export type ProviderId = "vercel" | "custom" | "gemini" | "groq" | "cerebras" | "openrouter" | "mistral";

export type Provider = {
  id: ProviderId;
  name: string;
  kind: "gemini" | "chat";
  baseUrl: string;
  defaultModel: string;
  vision: boolean; // can read a photo of a notice
  keyUrl: string; // where a person creates a key
  serverOnly?: boolean; // needs no key, so it is never offered in the "your own key" box
};

export const PROVIDERS: Provider[] = [
  // Vercel signs the deployed app in by itself and includes free monthly credit, so nobody has to manage a key.
  { id: "vercel", name: "Vercel AI Gateway", kind: "chat", baseUrl: "https://ai-gateway.vercel.sh/v1", defaultModel: "openai/gpt-oss-120b", vision: false, keyUrl: "", serverOnly: true },
  // Any service that speaks the same format, set by the person running the server with LLM_BASE_URL.
  { id: "custom", name: "Custom model", kind: "chat", baseUrl: "", defaultModel: "", vision: false, keyUrl: "", serverOnly: true },
  { id: "gemini", name: "Google Gemini", kind: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", defaultModel: "gemini-flash-latest", vision: true, keyUrl: "https://aistudio.google.com/apikey" },
  { id: "groq", name: "Groq", kind: "chat", baseUrl: "https://api.groq.com/openai/v1", defaultModel: "openai/gpt-oss-120b", vision: false, keyUrl: "https://console.groq.com/keys" },
  { id: "cerebras", name: "Cerebras", kind: "chat", baseUrl: "https://api.cerebras.ai/v1", defaultModel: "gpt-oss-120b", vision: false, keyUrl: "https://cloud.cerebras.ai" },
  { id: "openrouter", name: "OpenRouter", kind: "chat", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "google/gemma-4-31b-it:free", vision: false, keyUrl: "https://openrouter.ai/keys" },
  { id: "mistral", name: "Mistral", kind: "chat", baseUrl: "https://api.mistral.ai/v1", defaultModel: "mistral-small-latest", vision: false, keyUrl: "https://console.mistral.ai/api-keys" },
];

export type Creds = { provider: ProviderId; key: string; model?: string; baseUrl?: string; next?: Creds }; // baseUrl: only ever from the server's settings. next: tried when this one fails

export const providerOf = (id: string) => PROVIDERS.find((p) => p.id === id);

// Open-weight models on the gateway, in the order they are tried.
const OPEN_MODELS = ["openai/gpt-oss-120b", "nvidia/nemotron-3.5-lightning-free"];

/**
 * What the server itself can use, best first: the provider named in LLM_* settings,
 * then open models through Vercel's gateway, then a Gemini key.
 * Null when there is nothing.
 */
export function serverCreds(request?: Request): Creds | null {
  const chain: Creds[] = [];
  const { LLM_API_KEY: key, LLM_MODEL: model, LLM_BASE_URL: url } = process.env;
  const named = providerOf((process.env.LLM_PROVIDER || "").trim().toLowerCase());
  if (url && model) chain.push({ provider: "custom", key: key || "none", model, baseUrl: url.trim().replace(/\/+$/, "") });
  else if (key && named && !named.serverOnly) chain.push({ provider: named.id, key, model: model || undefined });
  // Vercel puts a short-lived token on every request it hands to the app. Elsewhere that header could be forged, so it is ignored.
  const token = (process.env.VERCEL && request?.headers.get("x-vercel-oidc-token")) || process.env.VERCEL_OIDC_TOKEN;
  if (token) for (const model of process.env.OPEN_MODEL ? [process.env.OPEN_MODEL] : OPEN_MODELS) chain.push({ provider: "vercel", key: token, model });
  if (process.env.GEMINI_API_KEY) chain.push({ provider: "gemini", key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined });
  return chain.reduceRight<Creds | null>((next, c) => (next ? { ...c, next } : c), null);
}

const KEY_OK = /^[\x21-\x7e]{10,300}$/; // printable, no spaces
const MODEL_OK = /^[\w.\-:/]{1,100}$/;

/**
 * Whose key to use for a request: the caller's own, sent in headers, or else the server's.
 * A caller's key is used for that one request. It is never stored, logged or sent back.
 */
export function credsFrom(request: Request): { creds: Creds | null; own: boolean; error?: string } {
  const key = request.headers.get("x-llm-key");
  if (!key) return { creds: serverCreds(request), own: false };
  const provider = providerOf(request.headers.get("x-llm-provider") || "");
  if (!provider || provider.serverOnly) return { creds: null, own: true, error: "Unknown model provider." };
  if (!KEY_OK.test(key)) return { creds: null, own: true, error: "That API key does not look right. Check it and paste it again." };
  const model = request.headers.get("x-llm-model") || undefined;
  if (model && !MODEL_OK.test(model)) return { creds: null, own: true, error: "That model name contains characters a model name cannot have." };
  return { creds: { provider: provider.id, key, model }, own: true };
}

/** Removes a key from any text before it is logged or shown. */
export function scrub(text: string, creds: Creds): string {
  const clean = text.split(creds.key).join("[key]");
  return creds.next ? scrub(clean, creds.next) : clean;
}

type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown>; pick: (j: unknown) => string };

type Ask = { system?: string; user: string; image?: { base64: string; mimeType: string }; json: boolean; temperature: number };

// Models on these hosts think at length before every reply, which takes longer than a run can wait. Each host has its own switch.
function hostSettings(baseUrl = ""): Record<string, unknown> {
  if (baseUrl.startsWith("https://api.z.ai/")) return { thinking: { type: "disabled" } };
  if (baseUrl.startsWith("https://integrate.api.nvidia.com/")) return { chat_template_kwargs: { enable_thinking: false } };
  return {};
}

function build(creds: Creds, a: Ask): Call {
  const p = providerOf(creds.provider)!;
  const model = creds.model || p.defaultModel;
  if (p.kind === "gemini") {
    const parts: unknown[] = [{ text: a.user }];
    if (a.image) parts.push({ inlineData: { mimeType: a.image.mimeType, data: a.image.base64 } });
    return {
      url: `${p.baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
      headers: { "x-goog-api-key": creds.key },
      body: {
        ...(a.system ? { systemInstruction: { parts: [{ text: a.system }] } } : {}),
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: a.temperature, ...(a.json ? { responseMimeType: "application/json" } : {}) },
      },
      pick: (j) => (j as { candidates?: { content?: { parts?: { text?: string }[] } }[] })?.candidates?.[0]?.content?.parts?.map((x) => x.text || "").join("") || "",
    };
  }
  const content = a.image ? [{ type: "text", text: a.user }, { type: "image_url", image_url: { url: `data:${a.image.mimeType};base64,${a.image.base64}` } }] : a.user;
  return {
    url: `${creds.baseUrl || p.baseUrl}/chat/completions`,
    headers: { authorization: `Bearer ${creds.key}` },
    body: {
      model,
      temperature: a.temperature,
      messages: [...(a.system ? [{ role: "system", content: a.system }] : []), { role: "user", content }],
      ...(a.json ? { response_format: { type: "json_object" } } : {}),
      ...hostSettings(creds.baseUrl),
    },
    pick: (j) => (j as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content || "",
  };
}

// One request with retries. `accept` turns the model's text into the result, or throws to ask for another attempt.
export type Limits = { attempts?: number; timeoutMs?: number };

// Tries each model in the chain in turn, so one that is busy or refused does not end the run.
async function generate<T>(creds: Creds, ask: Ask, accept: (text: string) => T, limits: Limits = {}): Promise<T> {
  if (!creds.next) return generateWith(creds, ask, accept, limits);
  try {
    return await generateWith(creds, ask, accept, { attempts: 2, timeoutMs: 40_000, ...limits });
  } catch (err) {
    console.warn("[llm] trying the next model:", scrub(err instanceof Error ? err.message : String(err), creds));
    return generate(creds.next, ask, accept, limits);
  }
}

async function generateWith<T>(creds: Creds, ask: Ask, accept: (text: string) => T, limits: Limits): Promise<T> {
  const attempts = limits.attempts ?? 3;
  const timeoutMs = limits.timeoutMs ?? 70_000;
  const p = providerOf(creds.provider);
  if (!p) throw new Error("Unknown model provider.");
  const call = build(creds, ask);
  const payload = JSON.stringify(call.body);
  let lastErr = "";
  for (let attempt = 0; attempt < attempts; attempt++) {
    let res: Response;
    try {
      // Without a time limit, one stuck request would hold the whole run until the host kills it.
      res = await fetch(call.url, { method: "POST", headers: { "content-type": "application/json", ...call.headers }, body: payload, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      lastErr = timedOut ? `${p.name} did not answer within ${Math.round(timeoutMs / 1000)} seconds` : `${p.name} could not be reached: ${scrub(err instanceof Error ? err.message : String(err), creds)}`;
      continue;
    }
    if (res.ok) {
      try {
        return accept(call.pick(await res.json()));
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
        continue;
      }
    }
    lastErr = `${p.name} HTTP ${res.status}: ${scrub((await res.text()).slice(0, 300), creds)}`;
    if (res.status !== 429 && res.status < 500) break; // bad key, bad model: no point retrying
    if (attempt < attempts - 1) {
      const asked = Number(res.headers.get("retry-after")); // seconds, when the provider says how long
      await new Promise((r) => setTimeout(r, asked > 0 ? Math.min(asked, 20) * 1000 : 3000 * (attempt + 1)));
    }
  }
  throw new Error(lastErr);
}

export function askJSON<T>(creds: Creds, system: string, user: string, temperature = 0.2, limits?: Limits): Promise<T> {
  return generate(
    creds,
    { system, user, json: true, temperature },
    (text) => {
      try {
        return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
      } catch {
        throw new Error(`Model did not return JSON: ${text.slice(0, 200)}`);
      }
    },
    limits,
  );
}

/** The first model in the chain that can read a photo, on its own. */
export function visionCreds(creds: Creds | null): Creds | null {
  for (let c = creds; c; c = c.next ?? null) if (providerOf(c.provider)?.vision) return { ...c, next: undefined };
  return null;
}

/** Reads the text off a photo. The image travels inline in the request and is not stored by this app. */
export function readImage(creds: Creds, base64: string, mimeType: string, instruction: string, limits: Limits = { attempts: 2, timeoutMs: 25_000 }): Promise<string> {
  const able = visionCreds(creds);
  if (!able) return Promise.reject(new Error("This provider is not set up to read photos here."));
  return generate(able, { user: instruction, image: { base64, mimeType }, json: false, temperature: 0 }, (text) => {
    const clean = text.trim();
    if (!clean) throw new Error("The model returned no text for this image.");
    return clean;
  }, limits);
}

/** A plain sentence for the page, from a provider error. The raw text stays in the server log. */
export function explain(err: string): string {
  if (/did not answer within/.test(err)) return "The model took too long to answer. Free tiers are often slow or busy; try again in a minute.";
  if (/HTTP 429/.test(err)) return "The model's usage limit was reached. Wait a minute and try again, or connect a different key.";
  if (/HTTP (401|403)/.test(err) || /API key not valid|invalid api key/i.test(err)) return "The model provider refused the API key.";
  if (/HTTP 402/.test(err)) return "The free model credit for this month is used up.";
  if (/HTTP 404/.test(err)) return "The model provider does not know that model name.";
  if (/HTTP 5\d\d/.test(err)) return "The model provider is having trouble right now. Try again in a minute.";
  if (/could not be reached/.test(err)) return "The model provider could not be reached.";
  if (/did not return JSON/.test(err)) return "The model answered in a form the agent could not read.";
  return "The model call failed.";
}
