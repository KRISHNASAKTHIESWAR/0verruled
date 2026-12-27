"use client";

import { useState } from "react";
import { buildCaseFile, MAX_IMAGE_BYTES, today, type IntakeForm } from "@/core/intake";
import type { CaseFile } from "@/core/types";

type PackInfo = { id: string; name: string; portal: string };
type Kind = "notice" | "document";

// Phone photos are far larger than the server accepts, so shrink them in the browser first.
async function toJpegBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  let side = 2000;
  for (let quality = 0.85; ; quality -= 0.15, side = Math.round(side * 0.8)) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1] || "";
    if ((base64.length * 3) / 4 <= MAX_IMAGE_BYTES || quality <= 0.4) return base64;
  }
}

async function readPhoto(file: File, kind: Kind, headers: Record<string, string>): Promise<string> {
  const image = await toJpegBase64(file);
  const res = await fetch("/api/read", { method: "POST", headers, body: JSON.stringify({ image, mimeType: "image/jpeg", kind }) });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(j?.error || `The server answered ${res.status}.`);
  return j.text as string;
}

const box = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm disabled:bg-stone-100 disabled:text-stone-500";
const label = "text-xs font-semibold uppercase tracking-wider text-stone-500";

export function Intake(p: { live: boolean; photo?: boolean; headers?: Record<string, string>; sim?: boolean; packs: PackInfo[]; onStart: (c: CaseFile) => void; onCancel: () => void }) {
  const canPhoto = p.photo ?? p.live;
  const [form, setForm] = useState<IntakeForm>({
    packId: p.packs[0]?.id || "",
    owner: "",
    notice: "",
    noticeDate: today(),
    fields: [{ key: "", value: "" }],
    documents: [{ title: "", text: "" }],
  });
  const [reading, setReading] = useState<string | null>(null); // which photo is being read
  const [fromPhoto, setFromPhoto] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const set = (patch: Partial<IntakeForm>) => setForm((f) => ({ ...f, ...patch }));
  const setField = (i: number, patch: Partial<IntakeForm["fields"][number]>) => set({ fields: form.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const setDoc = (i: number, patch: Partial<IntakeForm["documents"][number]>) => set({ documents: form.documents.map((d, j) => (j === i ? { ...d, ...patch } : d)) });

  const photo = async (slot: string, kind: Kind, file: File | undefined, put: (text: string) => void) => {
    if (!file) return;
    setError("");
    setReading(slot);
    try {
      put(await readPhoto(file, kind, p.headers || {}));
      setFromPhoto((m) => ({ ...m, [slot]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setReading(null);
  };

  const upload = (u: { slot: string; kind: Kind; put: (text: string) => void }) => (
    <label className={`inline-block cursor-pointer rounded-md border border-stone-300 px-3 py-1.5 text-sm ${canPhoto && !reading ? "hover:bg-stone-200" : "cursor-not-allowed opacity-50"}`}>
      {reading === u.slot ? "Reading the photo…" : "Upload a photo instead"}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        disabled={!canPhoto || !!reading}
        onChange={(e) => {
          photo(u.slot, u.kind, e.target.files?.[0], u.put);
          e.target.value = "";
        }}
      />
    </label>
  );

  const check = (slot: string) =>
    fromPhoto[slot] ? <p className="mt-1 text-xs text-amber-800">Read from your photo by the model. Compare it with the paper and correct any mistakes before you go on.</p> : null;

  return (
    <form
      className="rounded-xl border-2 border-stone-900 bg-white p-4 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        const built = buildCaseFile(form);
        if (built.ok) p.onStart(built.caseFile);
        else setError(built.error);
      }}
    >
      <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:gap-4">
        <div>
          <h2 className="font-serif text-2xl font-black">Use my own notice</h2>
          <p className="mt-1 text-sm text-stone-600">Paste the notice, or upload a photo of it. Photos are sent to the model to be read and are not stored by this app.</p>
        </div>
        <button type="button" onClick={p.onCancel} className="shrink-0 text-sm text-stone-500 underline hover:text-stone-900">
          Back to the sample cases
        </button>
      </div>

      {!p.live && !p.sim && <p className="mt-4 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-900">This needs the live model, which is not connected on this server. The sample cases still work.</p>}
      {!p.live && p.sim && (
        <p className="mt-4 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-950">
          No model is connected on this server, so the <b>simulated agent</b> will answer: a rule-based stand-in that recognises a fixed list of objection kinds and hands the rest to a person. Paste the text; reading a photo still needs the live model.
        </p>
      )}

      <fieldset disabled={!p.live && !p.sim} className="mt-5 space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <p className={label}>Kind of notice</p>
            <select value={form.packId} onChange={(e) => set({ packId: e.target.value })} className={`mt-1 ${box}`}>
              {p.packs.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className={label}>Your name</p>
            <input value={form.owner} onChange={(e) => set({ owner: e.target.value })} maxLength={80} className={`mt-1 ${box}`} />
          </div>
          <div>
            <p className={label}>Date on the notice</p>
            <input type="date" value={form.noticeDate} max={today()} onChange={(e) => set({ noticeDate: e.target.value })} className={`mt-1 ${box}`} />
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className={label}>The officer&apos;s notice</p>
            {upload({ slot: "notice", kind: "notice", put: (text) => set({ notice: text.slice(0, 4000) }) })}
          </div>
          <textarea
            value={form.notice}
            onChange={(e) => set({ notice: e.target.value })}
            maxLength={4000}
            rows={6}
            placeholder="Paste the full text of the notice here"
            className={`mt-2 font-serif ${box}`}
          />
          {check("notice")}
        </div>

        <div>
          <p className={label}>What your application says</p>
          <p className="text-sm text-stone-600">Add the fields the notice talks about, exactly as you filled them in.</p>
          <div className="mt-2 space-y-2">
            {form.fields.map((f, i) => (
              <div key={i} className="flex flex-col gap-2 sm:flex-row">
                <input value={f.key} onChange={(e) => setField(i, { key: e.target.value })} maxLength={80} placeholder="Field, such as Premises address" className={box} />
                <input value={f.value} onChange={(e) => setField(i, { value: e.target.value })} maxLength={300} placeholder="What you entered" className={box} />
              </div>
            ))}
          </div>
          {form.fields.length < 30 && (
            <button type="button" onClick={() => set({ fields: [...form.fields, { key: "", value: "" }] })} className="mt-2 text-sm underline hover:text-red-700">
              Add another field
            </button>
          )}
        </div>

        <div>
          <p className={label}>Documents you have</p>
          <p className="text-sm text-stone-600">The agent can only attach what is listed here. It will ask you if something is missing.</p>
          <div className="mt-2 space-y-3">
            {form.documents.map((d, i) => (
              <div key={i} className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input value={d.title} onChange={(e) => setDoc(i, { title: e.target.value })} maxLength={120} placeholder="Title, such as Electricity bill" className={`min-w-0 basis-full sm:flex-1 sm:basis-0 ${box}`} />
                  {upload({ slot: `doc${i}`, kind: "document", put: (text) => setDoc(i, { text: text.slice(0, 6000) }) })}
                </div>
                <textarea value={d.text} onChange={(e) => setDoc(i, { text: e.target.value })} maxLength={6000} rows={3} placeholder="Paste what the document says" className={`mt-2 ${box}`} />
                {check(`doc${i}`)}
              </div>
            ))}
          </div>
          {form.documents.length < 12 && (
            <button type="button" onClick={() => set({ documents: [...form.documents, { title: "", text: "" }] })} className="mt-2 text-sm underline hover:text-red-700">
              Add another document
            </button>
          )}
        </div>

        {error && <p className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}

        <button disabled={!!reading} className="rounded-lg bg-red-700 px-8 py-3 text-lg font-bold text-white shadow hover:bg-red-800 disabled:opacity-50">
          Answer the officer
        </button>
      </fieldset>
    </form>
  );
}
