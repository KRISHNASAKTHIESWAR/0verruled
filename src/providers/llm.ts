// The one place that talks to a language model. Two wire formats cover every provider offered:
// Google's generateContent, and the chat-completions format most other providers share.
// Addresses come from the fixed list below and never from a request, so a caller cannot point this at another host.

export type ProviderId = "gemini" | "groq" | "cerebras" | "openrouter" | "mistral";

export type Provider = {
  id: ProviderId;
  name: string;
  kind: "gemini" | "chat";
  baseUrl: string;
  defaultModel: string;
  vision: boolean; // can read a photo of a notice
  keyUrl: string; // where a person creates a key
};

export const PROVIDERS: Provider[] = [
  { id: "gemini", name: "Google Gemini", kind: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", defaultModel: "gemini-flash-latest", vision: true, keyUrl: "https://aistudio.google.com/apikey" },
  { id: "groq", name: "Groq", kind: "chat", baseUrl: "https://api.groq.com/openai/v1", defaultModel: "llama-3.3-70b-versatile", vision: false, keyUrl: "https://console.groq.com/keys" },
  { id: "cerebras", name: "Cerebras", kind: "chat", baseUrl: "https://api.cerebras.ai/v1", defaultModel: "llama-3.3-70b", vision: false, keyUrl: "https://cloud.cerebras.ai" },
  { id: "openrouter", name: "OpenRouter", kind: "chat", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "meta-llama/llama-3.3-70b-instruct:free", vision: false, keyUrl: "https://openrouter.ai/keys" },
  { id: "mistral", name: "Mistral", kind: "chat", baseUrl: "https://api.mistral.ai/v1", defaultModel: "mistral-small-latest", vision: false, keyUrl: "https://console.mistral.ai/api-keys" },
];

export type Creds = { provider: ProviderId; key: string; model?: string };

export const providerOf = (id: string) => PROVIDERS.find((p) => p.id === id);

/** The key the person running the server set, if any. */
export function serverCreds(): Creds | null {
  const key = process.env.GEMINI_API_KEY;
  return key ? { provider: "gemini", key, model: process.env.GEMINI_MODEL || undefined } : null;
}

const KEY_OK = /^[\x21-\x7e]{10,300}$/; // printable, no spaces
const MODEL_OK = /^[\w.\-:/]{1,100}$/;

/**
 * Whose key to use for a request: the caller's own, sent in headers, or else the server's.
 * A caller's key is used for that one request. It is never stored, logged or sent back.
 */
export function credsFrom(request: Request): { creds: Creds | null; own: boolean; error?: string } {
  const key = request.headers.get("x-llm-key");
  if (!key) return { creds: serverCreds(), own: false };
  const provider = providerOf(request.headers.get("x-llm-provider") || "");
  if (!provider) return { creds: null, own: true, error: "Unknown model provider." };
  if (!KEY_OK.test(key)) return { creds: null, own: true, error: "That API key does not look right. Check it and paste it again." };
  const model = request.headers.get("x-llm-model") || undefined;
  if (model && !MODEL_OK.test(model)) return { creds: null, own: true, error: "That model name contains characters a model name cannot have." };
  return { creds: { provider: provider.id, key, model }, own: true };
}

/** Removes a key from any text before it is logged or shown. */
export const scrub = (text: string, creds: Creds) => text.split(creds.key).join("[key]");

type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown>; pick: (j: unknown) => string };

type Ask = { system?: string; user: string; image?: { base64: string; mimeType: string }; json: boolean; temperature: number };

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
    url: `${p.baseUrl}/chat/completions`,
    headers: { authorization: `Bearer ${creds.key}` },
    body: {
      model,
      temperature: a.temperature,
      messages: [...(a.system ? [{ role: "system", content: a.system }] : []), { role: "user", content }],
      ...(a.json ? { response_format: { type: "json_object" } } : {}),
    },
    pick: (j) => (j as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content || "",
  };
}

// One request with retries. `accept` turns the model's text into the result, or throws to ask for another attempt.
export type Limits = { attempts?: number; timeoutMs?: number };

async function generate<T>(creds: Creds, ask: Ask, accept: (text: string) => T, limits: Limits = {}): Promise<T> {
  const attempts = limits.attempts ?? 3;
  const timeoutMs = limits.timeoutMs ?? 60_000;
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
    if (attempt < attempts - 1) await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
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

/** Reads the text off a photo. The image travels inline in the request and is not stored by this app. */
export function readImage(creds: Creds, base64: string, mimeType: string, instruction: string, limits: Limits = { attempts: 2, timeoutMs: 25_000 }): Promise<string> {
  if (!providerOf(creds.provider)?.vision) return Promise.reject(new Error("This provider is not set up to read photos here."));
  return generate(creds, { user: instruction, image: { base64, mimeType }, json: false, temperature: 0 }, (text) => {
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
  if (/HTTP 404/.test(err)) return "The model provider does not know that model name.";
  if (/HTTP 5\d\d/.test(err)) return "The model provider is having trouble right now. Try again in a minute.";
  if (/could not be reached/.test(err)) return "The model provider could not be reached.";
  if (/did not return JSON/.test(err)) return "The model answered in a form the agent could not read.";
  return "The model call failed.";
}
