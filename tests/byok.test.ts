import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as readPOST } from "@/app/api/read/route";
import { POST as runPOST } from "@/app/api/run/route";
import { pickleCase } from "@/packs/fssai/cases/pickle";
import { askJSON, credsFrom, PROVIDERS, readImage, scrub } from "@/providers/llm";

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
    for (const p of PROVIDERS) expect(p.baseUrl).toMatch(/^https:\/\/[a-z.]+\//);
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
    expect(body.model).toBe("llama-3.3-70b-versatile");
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
