import { z } from "zod";

// Everything that arrives from the browser is checked here before the agent sees it.
// The limits keep one request from becoming an expensive or abusive model call.

const text = (max: number) => z.string().trim().min(1).max(max);

const doc = z.object({ id: text(40), title: text(120), text: text(6000) });

const draft = z.object({
  reply: z.string().max(2000),
  attach: z.array(z.string().max(40)).max(12),
  changes: z.array(z.object({ field: text(80), to: text(300) })).max(12),
});

const objection = z.object({
  id: text(10),
  title: text(120),
  quote: text(800),
  plain: z.string().max(600),
  plainHi: z.string().max(600),
});

export const runRequestSchema = z.object({
  caseFile: z.object({
    id: text(40),
    packId: text(40),
    title: text(120),
    blurb: z.string().max(400),
    owner: text(80),
    application: z.record(z.string().max(80), z.string().max(300)).refine((r) => Object.keys(r).length <= 30, "Too many fields"),
    documents: z.array(doc).max(12),
    notice: text(4000),
    noticeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hints: z.array(z.object({ keywords: z.array(z.string().max(40)).max(20), answer: text(600), addDoc: doc.optional() })).max(10).optional(),
  }),
  objections: z.array(objection).max(10).optional(),
  answers: z.array(z.object({ objectionId: text(10), question: text(600), answer: text(600) })).max(20).optional(),
  resolved: z.array(z.object({ objectionId: text(10), draft, rounds: z.number().int().min(0).max(10) })).max(10).optional(),
  humanObjection: z.object({ objectionId: text(10), text: text(600) }).optional(),
  forceReplay: z.boolean().optional(),
  useSim: z.boolean().optional(),
});
