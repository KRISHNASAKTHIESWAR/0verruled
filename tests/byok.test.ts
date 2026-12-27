import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as readPOST } from "@/app/api/read/route";
import { POST as runPOST } from "@/app/api/run/route";
import { pickleCase } from "@/packs/fssai/cases/pickle";
import { askJSON, credsFrom, PROVIDERS, readImage, scrub, serverCreds, visionCreds } from "@/providers/llm";

const KEY = "sk-visitor-key-1234567890";
const req = (headers: Record<string, string>, body: unknown = {}, path = "run") => new Request(`http://x/api/${path}`, { method: "POST", headers, body: JSON.stringify(body) });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("whose key is used", () => {
  it("uses the caller's key when one is sent, ahead of the server's", () => {
    vi.stubEnv("GEMINI_API_KEY", "server-key-000000");
    const r = credsFrom(req({ "x-llm-provider": "groq", "x-llm-key": KEY, "x-llm-model": "llama-3.3-70b-versatile" }));
    expect(r).toEqual({ own: true, creds: { provider: "groq", key: KEY, model: "llama-3.3-70b-versatile" } });
  });
  it("falls back to the server's key, or to none", () => {
    expect(credsFrom(req({})).creds).toBeNull();
    vi.stubEnv("GEMINI_API_KEY", "server-key-000000");
    expect(credsFrom(req({})).creds).toEqual({ provider: "gemini", key: "server-key-000000", model: undefined });
  });
  it("refuses an unknown provider, a malformed key and a malformed model name", () => {
    expect(credsFrom(req({ "x-llm-provider": "evil", "x-llm-key": KEY })).error).toMatch(/provider/);
    expect(credsFrom(req({ "x-llm-provider": "groq", "x-llm-key": "short" })).error).toMatch(/key/);
    expect(credsFrom(req({ "x-llm-provider": "groq", "x-llm-key": "has a space in it 123" })).error).toMatch(/key/);
    expect(credsFrom(req({ "x-llm-provider": "groq", "x-llm-key": KEY, "x-llm-model": "a b?c" })).error).toMatch(/model/);
  });
  it("only ever calls the fixed provider addresses", () => {
    for (const p of PROVIDERS.filter((x) => x.id !== "custom")) expect(p.baseUrl).toMatch(/^https:\/\/[a-z.-]+\//);
  });
});

describe("the two wire formats", () => {
  it("speaks chat-completions to Groq with a bearer key and JSON mode", async () => {
    const spy = vi.fn(async () => Response.json({ choices: [{ message: { content: '{"ok":true}' } }] }));
    vi.stubGlobal("fetch", spy);
    expect(await askJSON({ provider: "groq", key: KEY }, "sys", "hello")).toEqual({ ok: true });
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("openai/gpt-oss-120b");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual([{ role: "system", content: "sys" }, { role: "user", content: "hello" }]);
  });
  it("speaks generateContent to Gemini with the chosen model", async () => {
    const spy = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":1}' }] } }] }));
    vi.stubGlobal("fetch", spy);
    await askJSON({ provider: "gemini", key: KEY, model: "gemini-pro-latest" }, "sys", "hello");
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-pro-latest:generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
  });
  it("never repeats the key in an error, even when the provider echoes it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(`Invalid API key ${KEY}`, { status: 401 })));
    const err = await askJSON({ provider: "mistral", key: KEY }, "s", "u").catch((e: Error) => e.message);
    expect(err).toContain("Mistral HTTP 401");
    expect(err).not.toContain(KEY);
    expect(scrub(`a ${KEY} b ${KEY}`, { provider: "groq", key: KEY })).toBe("a [key] b [key]");
  });
  it("refuses to read a photo with a provider that is not set up for it", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    await expect(readImage({ provider: "groq", key: KEY }, "aGVsbG8=", "image/jpeg", "x")).rejects.toThrow(/photos/);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("the routes with a visitor's key", () => {
  it("runs live on the visitor's key with no server key, and scrubs the key from the error it streams", async () => {
    const spy = vi.fn(async () => new Response(`bad key ${KEY}`, { status: 401 }));
    vi.stubGlobal("fetch", spy);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await runPOST(req({ "x-llm-provider": "groq", "x-llm-key": KEY, "x-forwarded-for": "9.9.9.1" }, { caseFile: pickleCase }));
    expect(res.status).toBe(200);
    const events = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(events[0]).toEqual({ type: "mode", mode: "live" });
    expect(events.at(-1).type).toBe("error");
    expect(JSON.stringify(events)).not.toContain(KEY);
    expect((spy.mock.calls[0] as unknown as [string])[0]).toContain("api.groq.com");
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toContain(KEY);
  });
  it("answers 400 for a malformed key before doing anything", async () => {
    const res = await runPOST(req({ "x-llm-provider": "nope", "x-llm-key": KEY }, { caseFile: pickleCase }));
    expect(res.status).toBe(400);
  });
  it("tells a non-Gemini key holder that photo reading is Gemini only", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    const res = await readPOST(req({ "x-llm-provider": "groq", "x-llm-key": KEY }, { image: "aGVsbG8=", mimeType: "image/jpeg", kind: "notice" }, "read"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Gemini/);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("a slow or failing model", () => {
  it("gives up on a stuck call instead of waiting for ever, and says so plainly", async () => {
    const { explain } = await import("@/providers/llm");
    vi.stubGlobal("fetch", vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason)))));
    const err = await askJSON({ provider: "gemini", key: KEY }, "s", "u", 0, { attempts: 1, timeoutMs: 30 }).catch((e: Error) => e.message);
    expect(err).toMatch(/did not answer within/);
    expect(explain(err as string)).toMatch(/too long/);
    expect(explain("Groq HTTP 429: slow down")).toMatch(/limit/);
    expect(explain("Mistral HTTP 401: nope")).toMatch(/refused/);
    expect(explain("Google Gemini HTTP 503: overloaded")).toMatch(/trouble/);
  });
  it("health check reports no model, then times one small call", async () => {
    const { GET } = await import("@/app/api/health/route");
    expect(await (await GET(new Request("http://x/api/health?probe=1"))).json()).toMatchObject({ connected: false });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ choices: [{ message: { content: '{"ok":true}' } }] })));
    const res = await GET(new Request("http://x/api/health?probe=1", { headers: { "x-llm-provider": "groq", "x-llm-key": KEY, "x-forwarded-for": "9.9.9.2" } }));
    const j = await res.json();
    expect(j).toMatchObject({ connected: true, key: "yours", provider: "Groq", ok: true });
    expect(JSON.stringify(j)).not.toContain(KEY);
  });
});

describe("the keyless model on Vercel", () => {
  const TOKEN = "vercel-token-0000000000";
  const onVercel = () => req({ "x-vercel-oidc-token": TOKEN });
  it("uses open models with the token Vercel sends, then a Gemini key if there is one", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("GEMINI_API_KEY", "server-key-000000");
    const c = serverCreds(onVercel());
    expect(c).toMatchObject({ provider: "vercel", key: TOKEN, model: "openai/gpt-oss-120b", next: { provider: "vercel", next: { provider: "gemini" } } });
    expect(visionCreds(c)).toMatchObject({ provider: "gemini" });
  });
  it("ignores that header anywhere else, where a visitor could have made it up", () => {
    vi.stubEnv("VERCEL", "");
    expect(serverCreds(onVercel())).toBeNull();
  });
  it("cannot be picked from the own-key box", () => {
    expect(credsFrom(req({ "x-llm-provider": "vercel", "x-llm-key": KEY })).error).toMatch(/provider/);
  });
  it("moves to the next model when one is refused, and hides every key in the chain", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const models: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      models.push(JSON.parse(init.body as string).model);
      return models.length === 1 ? new Response(`no ${TOKEN}`, { status: 403 }) : Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
    }));
    const c = serverCreds(onVercel())!;
    expect(await askJSON(c, "s", "u")).toEqual({ ok: true });
    expect(models).toEqual(["openai/gpt-oss-120b", "nvidia/nemotron-3.5-lightning-free"]);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(TOKEN);
    expect(scrub(`${KEY} ${TOKEN}`, { provider: "groq", key: KEY, next: { provider: "vercel", key: TOKEN } })).toBe("[key] [key]");
  });
});

describe("a provider added later through the environment", () => {
  it("uses LLM_PROVIDER with its key ahead of everything else", () => {
    vi.stubEnv("GEMINI_API_KEY", "server-key-000000");
    vi.stubEnv("LLM_PROVIDER", " Groq ");
    vi.stubEnv("LLM_API_KEY", KEY);
    expect(serverCreds()).toMatchObject({ provider: "groq", key: KEY, next: { provider: "gemini" } });
  });
  it("calls any chat-completions address given in LLM_BASE_URL", async () => {
    vi.stubEnv("LLM_BASE_URL", "http://localhost:11434/v1/");
    vi.stubEnv("LLM_MODEL", "some-open-model");
    const spy = vi.fn(async () => Response.json({ choices: [{ message: { content: "{}" } }] }));
    vi.stubGlobal("fetch", spy);
    await askJSON(serverCreds()!, "s", "u");
    expect((spy.mock.calls[0] as unknown as [string])[0]).toBe("http://localhost:11434/v1/chat/completions");
  });
  it("turns off long thinking on hosts that need it, and sends that setting to nobody else", async () => {
    const spy = vi.fn(async () => Response.json({ choices: [{ message: { content: "{}" } }] }));
    vi.stubGlobal("fetch", spy);
    vi.stubEnv("LLM_MODEL", "glm-4.5-flash");
    for (const url of ["https://api.z.ai/api/paas/v4", "https://integrate.api.nvidia.com/v1", "http://localhost:11434/v1"]) {
      vi.stubEnv("LLM_BASE_URL", url);
      await askJSON(serverCreds()!, "s", "u");
    }
    const bodies = spy.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string));
    expect(bodies.map((b) => [b.thinking, b.chat_template_kwargs])).toEqual([
      [{ type: "disabled" }, undefined],
      [undefined, { enable_thinking: false }],
      [undefined, undefined],
    ]);
  });
  it("ignores half-filled settings", () => {
    vi.stubEnv("LLM_PROVIDER", "groq");
    expect(serverCreds()).toBeNull();
    vi.stubEnv("LLM_BASE_URL", "http://x/v1");
    expect(serverCreds()).toBeNull();
  });
});

describe("when the server's model fails", () => {
  it("switches to the saved run, says so, then skips the model for a while; a visitor's own key is not switched", async () => {
    vi.stubEnv("GEMINI_API_KEY", "server-key-000000");
    const spy = vi.fn(async () => new Response("quota", { status: 400 }));
    vi.stubGlobal("fetch", spy);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const firstEvents = async (headers: Record<string, string>, n: number, more = {}) => {
      const res = await runPOST(req({ "x-forwarded-for": "9.9.9.7", ...headers }, { caseFile: pickleCase, ...more }));
      const reader = res.body!.getReader();
      let text = "";
      while (text.split("\n").length <= n) {
        const { done, value } = await reader.read();
        if (done) break;
        text += new TextDecoder().decode(value);
      }
      return text.trim().split("\n").map((l) => JSON.parse(l));
    };
    const modes = (await firstEvents({}, 4)).filter((e) => e.type === "mode");
    expect(modes[0].mode).toBe("live");
    expect(modes[1]).toMatchObject({ mode: "replay", restart: true });
    expect(modes[1].note).toMatch(/busy/);
    const calls = spy.mock.calls.length;
    expect((await firstEvents({}, 1))[0]).toMatchObject({ mode: "replay" });
    expect(spy.mock.calls.length).toBe(calls);
    // A run that began on the live model, with more objections than the saved run knows, starts again instead of crashing.
    const objections = ["O1", "O2", "O3", "O4"].map((id) => ({ id, title: "From the live model", quote: "q", plain: "p", plainHi: "h" }));
    const resumed = await firstEvents({}, 4, { objections });
    expect(resumed[0]).toMatchObject({ mode: "replay", restart: true });
    expect(resumed.find((e) => e.type === "objections").items).toHaveLength(3);
    const own = await firstEvents({ "x-llm-provider": "groq", "x-llm-key": KEY }, 3);
    expect(own.at(-1).type).toBe("error");
  });
});
