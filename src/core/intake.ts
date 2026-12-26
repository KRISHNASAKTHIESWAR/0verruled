import { z } from "zod";
import { runRequestSchema } from "./schema";
import type { CaseFile } from "./types";

// A person's own notice, as opposed to a sample case. Nothing here touches the model:
// it checks what the browser sends and turns the intake form into a CaseFile.

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

// 3 MB of image is 4 MB of base64, which stays under the request-body limit of common hosts (Vercel: 4.5 MB).
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_BASE64_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

export const readRequestSchema = z.object({
  image: z
    .string()
    .min(1, "The image is empty.")
    .max(MAX_BASE64_CHARS, "The image is larger than 3 MB.")
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "The image is not valid base64."),
  mimeType: z.enum(IMAGE_TYPES),
  kind: z.enum(["notice", "document"]),
});
export type ReadRequest = z.infer<typeof readRequestSchema>;

export const readInstruction = (kind: ReadRequest["kind"]) =>
  `This is a photo or scan of ${kind === "notice" ? "a notice from a government office" : "a supporting document"}. ` +
  "Transcribe the text exactly as written, in reading order, as plain text. " +
  "Do not summarise, translate, correct spelling, fill in gaps or add anything that is not on the page. " +
  "Where a word or number cannot be read, write [unreadable] in its place. " +
  "If the image contains no readable text, reply with only: [unreadable]";

export type IntakeForm = {
  packId: string;
  owner: string;
  notice: string;
  noticeDate: string; // yyyy-mm-dd
  fields: { key: string; value: string }[];
  documents: { title: string; text: string }[];
};

// The date on the person's own calendar, not the UTC date, so "today" is never refused as the future.
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

const LABEL: Record<string, string> = {
  notice: "The notice",
  owner: "Your name",
  noticeDate: "The notice date",
  application: "An application field",
  documents: "A document",
  packId: "The notice type",
};

// Blank rows are dropped, everything is trimmed, and the result is held to the same limits as any other request.
export function buildCaseFile(form: IntakeForm, now = new Date()): { ok: true; caseFile: CaseFile } | { ok: false; error: string } {
  const fields = form.fields.map((f) => ({ key: f.key.trim(), value: f.value.trim() })).filter((f) => f.key || f.value);
  const half = fields.find((f) => !f.key || !f.value);
  if (half) return { ok: false, error: `The application field "${half.key || half.value}" needs both a name and a value.` };
  const keys = fields.map((f) => f.key.toLowerCase());
  const twice = keys.find((k, i) => keys.indexOf(k) !== i);
  if (twice) return { ok: false, error: `The application field "${twice}" is listed twice.` };

  const docs = form.documents.map((d) => ({ title: d.title.trim(), text: d.text.trim() })).filter((d) => d.title || d.text);
  const bare = docs.find((d) => !d.title || !d.text);
  if (bare) return { ok: false, error: `The document "${bare.title || bare.text.slice(0, 30)}" needs both a title and its text.` };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.noticeDate)) return { ok: false, error: "The notice date is missing." };
  if (form.noticeDate > today(now)) return { ok: false, error: "The notice date is in the future." };

  const owner = form.owner.trim();
  const candidate = {
    id: `own-${now.getTime()}`,
    packId: form.packId,
    title: `${owner || "My"}${owner ? "'s" : ""} notice`,
    blurb: "Your own notice, as you entered it.",
    owner,
    application: Object.fromEntries(fields.map((f) => [f.key, f.value])),
    documents: docs.map((d, i) => ({ id: `doc${i + 1}`, ...d })),
    notice: form.notice.trim(),
    noticeDate: form.noticeDate,
  };
  const parsed = runRequestSchema.shape.caseFile.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = LABEL[String(issue.path[0])] || "The form";
    const tooBig = issue.code === "too_big";
    const empty = issue.code === "too_small" || issue.code === "invalid_format";
    return { ok: false, error: `${where} ${tooBig ? "is too long." : empty ? "is missing." : `is not valid: ${issue.message}`}` };
  }
  return { ok: true, caseFile: parsed.data };
}

export const isOwnCase = (c: Pick<CaseFile, "id">) => c.id.startsWith("own-");
