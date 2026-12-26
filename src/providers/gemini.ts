// One swappable file for the model provider. Currently Gemini via REST (no SDK needed).
const MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";

export const hasKey = () => !!process.env.GEMINI_API_KEY;

export async function askJSON<T>(system: string, user: string, temperature = 0.2): Promise<T> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: { responseMimeType: "application/json", temperature },
  });
  let lastErr = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body,
    });
    if (res.ok) {
      const j = await res.json();
      const text: string = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
      try {
        return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
      } catch {
        lastErr = `Model did not return JSON: ${text.slice(0, 200)}`;
        continue;
      }
    }
    lastErr = `Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`;
    if (res.status !== 429 && res.status < 500) break; // bad key, bad model: no point retrying
    await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
  }
  throw new Error(lastErr);
}
