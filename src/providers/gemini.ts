// One swappable file for the model provider. Currently Gemini via REST (no SDK needed).
const MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";

export const hasKey = () => !!process.env.GEMINI_API_KEY;

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

// One request with retries. `accept` turns the model's text into the result, or throws to ask for another attempt.
async function generate<T>(body: Record<string, unknown>, accept: (text: string) => T): Promise<T> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  const payload = JSON.stringify(body);
  let lastErr = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body: payload,
    });
    if (res.ok) {
      const j = await res.json();
      const text: string = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
      try {
        return accept(text);
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
        continue;
      }
    }
    lastErr = `Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`;
    if (res.status !== 429 && res.status < 500) break; // bad key, bad model: no point retrying
    await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
  }
  throw new Error(lastErr);
}

export function askJSON<T>(system: string, user: string, temperature = 0.2): Promise<T> {
  return generate(
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { responseMimeType: "application/json", temperature },
    },
    (text) => {
      try {
        return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
      } catch {
        throw new Error(`Model did not return JSON: ${text.slice(0, 200)}`);
      }
    },
  );
}

// Reads the text off a photo. The image travels inline in the request and is not stored by this app.
export function readImage(base64: string, mimeType: string, instruction: string): Promise<string> {
  const parts: Part[] = [{ text: instruction }, { inlineData: { mimeType, data: base64 } }];
  return generate({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0 } }, (text) => {
    const clean = text.trim();
    if (!clean) throw new Error("The model returned no text for this image.");
    return clean;
  });
}
