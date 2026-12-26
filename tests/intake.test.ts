import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/read/route";
import { buildCaseFile, isOwnCase, MAX_IMAGE_BYTES, readInstruction, readRequestSchema, type IntakeForm } from "@/core/intake";
import { runRequestSchema } from "@/core/schema";
import { readImage } from "@/providers/gemini";

const now = new Date("2026-12-27T06:00:00Z");
const form = (over: Partial<IntakeForm> = {}): IntakeForm => ({
  packId: "gst",
  owner: "  Meena Rao ",
  notice: " Please clarify the address of the principal place of business. ",
  noticeDate: "2026-12-24",
  fields: [
    { key: " Address ", value: " Shop 4, MG Road " },
    { key: "", value: "" },
  ],
  documents: [
    { title: "Electricity bill", text: "Shop 4, Ground Floor, MG Road, Pune 411001" },
    { title: " ", text: "" },
  ],
  ...over,
});
const post = (body: unknown) => POST(new Request("http://test/api/read", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const image = { image: "aGVsbG8=", mimeType: "image/jpeg", kind: "notice" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("building a case from the intake form", () => {
  it("trims, drops blank rows and produces a case the run route accepts", () => {
    const built = buildCaseFile(form(), now);
    if (!built.ok) throw new Error(built.error);
    const c = built.caseFile;
    expect(c.id).toBe(`own-${now.getTime()}`);
    expect(isOwnCase(c)).toBe(true);
    expect(c.owner).toBe("Meena Rao");
    expect(c.application).toEqual({ Address: "Shop 4, MG Road" });
    expect(c.documents).toEqual([{ id: "doc1", title: "Electricity bill", text: "Shop 4, Ground Floor, MG Road, Pune 411001" }]);
    expect(c.hints).toBeUndefined();
    expect(runRequestSchema.safeParse({ caseFile: c }).success).toBe(true);
  });
  it("allows a notice with no fields or documents yet", () => {
    expect(buildCaseFile(form({ fields: [], documents: [] }), now).ok).toBe(true);
  });
  it.each([
    ["an empty notice", { notice: "   " }, "The notice is missing."],
    ["no name", { owner: "" }, "Your name is missing."],
    ["a notice over the limit", { notice: "x".repeat(4001) }, "The notice is too long."],
    ["a half-filled field", { fields: [{ key: "PAN", value: "" }] }, 'The application field "PAN" needs both a name and a value.'],
    ["a repeated field", { fields: [{ key: "PAN", value: "A" }, { key: "pan", value: "B" }] }, 'The application field "pan" is listed twice.'],
    ["a document with no text", { documents: [{ title: "Rent agreement", text: "" }] }, 'The document "Rent agreement" needs both a title and its text.'],
    ["a document over the limit", { documents: [{ title: "Bill", text: "x".repeat(6001) }] }, "A document is too long."],
    ["a future notice date", { noticeDate: "2027-01-05" }, "The notice date is in the future."],
    ["a malformed date", { noticeDate: "24/12/2026" }, "The notice date is missing."],
  ])("refuses %s", (_name, over, error) => {
    expect(buildCaseFile(form(over as Partial<IntakeForm>), now)).toEqual({ ok: false, error });
  });
  it("refuses more documents than a request may carry", () => {
    const documents = Array.from({ length: 13 }, (_, i) => ({ title: `Doc ${i}`, text: "text" }));
    expect(buildCaseFile(form({ documents }), now).ok).toBe(false);
  });
});

describe("the photo request", () => {
  it("accepts a small png, jpeg or webp", () => {
    for (const mimeType of ["image/png", "image/jpeg", "image/webp"]) expect(readRequestSchema.safeParse({ ...image, mimeType }).success).toBe(true);
  });
  it("refuses other file types, unknown kinds, bad base64 and oversized images", () => {
    expect(readRequestSchema.safeParse({ ...image, mimeType: "application/pdf" }).success).toBe(false);
    expect(readRequestSchema.safeParse({ ...image, kind: "selfie" }).success).toBe(false);
    expect(readRequestSchema.safeParse({ ...image, image: "data:image/jpeg;base64,aGVsbG8=" }).success).toBe(false);
    expect(readRequestSchema.safeParse({ ...image, image: "" }).success).toBe(false);
    const tooBig = "A".repeat(Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4);
    expect(readRequestSchema.safeParse({ ...image, image: tooBig }).success).toBe(false);
  });
  it("tells the model to copy the page and mark what it cannot read", () => {
    expect(readInstruction("notice")).toContain("exactly as written");
    expect(readInstruction("document")).toContain("[unreadable]");
  });
});

describe("POST /api/read", () => {
  it("answers 400 for a body that is not JSON or not valid", async () => {
    expect((await post("not json")).status).toBe(400);
    const res = await post({ ...image, mimeType: "image/gif" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("mimeType");
  });
  it("answers 503 and calls nothing when no API key is configured", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const res = await post(image);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("no API key");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it("sends the image inline and returns the transcription (model stubbed)", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const fetchSpy = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: " Query 1: address is incomplete. \n" }] } }] }));
    vi.stubGlobal("fetch", fetchSpy);
    const res = await post(image);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Query 1: address is incomplete." });
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(":generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const parts = JSON.parse(init.body as string).contents[0].parts;
    expect(parts[0].text).toContain("Transcribe");
    expect(parts[1]).toEqual({ inlineData: { mimeType: "image/jpeg", data: "aGVsbG8=" } });
  });
  it("answers 502 without leaking the provider's error when the model refuses", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("API key not valid: test-key", { status: 400 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post(image);
    expect(res.status).toBe(502);
    expect((await res.json()).error).not.toContain("test-key");
    await expect(readImage("aGVsbG8=", "image/jpeg", "x")).rejects.toThrow("Gemini HTTP 400");
  });
});
