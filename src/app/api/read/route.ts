import { readInstruction, readRequestSchema } from "@/core/intake";
import { hasKey, readImage } from "@/providers/gemini";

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
  if (!hasKey()) return bad(503, "Reading a photo needs the live model, and no API key is configured on the server. Paste the text instead.");

  try {
    const text = await readImage(parsed.data.image, parsed.data.mimeType, readInstruction(parsed.data.kind));
    return Response.json({ text }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    console.error("[read] failed", err);
    return bad(502, "The model could not read this photo. Try a clearer photo, or paste the text instead.");
  }
}
