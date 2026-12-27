import { readInstruction, readRequestSchema } from "@/core/intake";
import { credsFrom, explain, providerOf, readImage, scrub } from "@/providers/llm";

export const maxDuration = 60;

const bad = (status: number, error: string) => Response.json({ error }, { status });

// Reads the text off a photo of a notice or document. The image is passed to the model and not stored.
export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return bad(400, "The request body is not valid JSON.");
  }
  const parsed = readRequestSchema.safeParse(json);
  if (!parsed.success) return bad(400, `Invalid request: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
  const { creds, error } = credsFrom(request);
  if (error) return bad(400, error);
  if (!creds) return bad(503, "Reading a photo needs the live model, and no API key is configured on the server. Paste the text instead.");
  if (!providerOf(creds.provider)?.vision) return bad(400, "Photo reading is set up for Google Gemini only. Paste the text instead, or connect a Gemini key.");

  try {
    const text = await readImage(creds, parsed.data.image, parsed.data.mimeType, readInstruction(parsed.data.kind));
    return Response.json({ text }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    const text = scrub(err instanceof Error ? err.message : String(err), creds);
    console.error("[read] failed:", text);
    return bad(502, `The photo could not be read. ${explain(text)} You can paste the text instead.`);
  }
}
