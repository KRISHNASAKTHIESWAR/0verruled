"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { applyStep, buildFilingPlan, openPortal, verifyFiling, type FilingStep, type PortalState } from "@/core/filing";
import type { CaseFile, Objection, Resolved } from "@/core/types";

type Phase = "idle" | "filling" | "checked" | "submitted";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const targetOf = (s: FilingStep) => (s.kind === "field" ? `field:${s.field}` : s.kind === "reply" ? `reply:${s.objectionId}` : `attach:${s.objectionId}`);

/**
 * A practice copy of a government portal. The agent fills it in on screen from the replies the
 * officer agent accepted, reads its own work back, and stops. Only the owner can press Submit.
 */
export function Portal(p: { c: CaseFile; objections: Objection[]; resolved: Resolved[]; portal: string }) {
  const { c, objections, resolved } = p;
  const plan = useMemo(() => buildFilingPlan(c, objections, resolved), [c, objections, resolved]);
  const [state, setState] = useState<PortalState>(() => openPortal(c, objections));
  const [phase, setPhase] = useState<Phase>("idle");
  const [log, setLog] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const docTitle = (id: string) => c.documents.find((d) => d.id === id)?.title || id;
  const problems = phase === "checked" || phase === "submitted" ? verifyFiling(c, objections, resolved, state) : [];

  const moveTo = async (key: string) => {
    const el = frame.current?.querySelector<HTMLElement>(`[data-t="${CSS.escape(key)}"]`);
    if (!el || !frame.current) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    await sleep(350);
    const a = el.getBoundingClientRect();
    const b = frame.current.getBoundingClientRect();
    setCursor({ x: a.left - b.left + Math.min(a.width - 24, 60), y: a.top - b.top + Math.min(a.height / 2, 22) });
    setActive(key);
    await sleep(450);
  };

  const type = async (full: string, write: (partial: string) => void) => {
    const chunk = Math.max(2, Math.ceil(full.length / 45));
    for (let i = chunk; i < full.length && alive.current; i += chunk) {
      write(full.slice(0, i));
      await sleep(22);
    }
    write(full);
  };

  const fill = async () => {
    setPhase("filling");
    setLog([]);
    setState(openPortal(c, objections));
    for (const step of plan) {
      if (!alive.current) return;
      await moveTo(targetOf(step));
      if (step.kind === "field") {
        setLog((l) => [...l, `Corrected "${step.field}"`]);
        await type(step.to, (v) => setState((s) => applyStep(s, { ...step, to: v })));
      } else if (step.kind === "reply") {
        setLog((l) => [...l, `Answered query ${step.objectionId}`]);
        await type(step.text, (v) => setState((s) => applyStep(s, { ...step, text: v })));
      } else {
        setLog((l) => [...l, `Attached ${docTitle(step.docId)} to ${step.objectionId}`]);
        setState((s) => applyStep(s, step));
      }
      await sleep(250);
    }
    if (!alive.current) return;
    setActive(null);
    await moveTo("submit");
    const found = verifyFiling(c, objections, resolved, stateRef.current);
    setLog((l) => [...l, found.length ? `Read-back check found ${found.length} problem(s)` : "Read everything back: it matches what the officer agent accepted", "Stopped. Submitting is the owner's decision."]);
    setPhase("checked");
  };

  const ring = (key: string) => (active === key ? "ring-2 ring-amber-400 ring-offset-1" : "");
  const editable = phase === "checked";

  return (
    <section className="mt-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">File it</h2>
          <p className="text-sm text-stone-600">The agent fills in the portal on screen, checks its own work, and stops before Submit.</p>
        </div>
        {phase === "idle" && (
          <button onClick={fill} className="w-full rounded-lg bg-red-700 px-6 py-2.5 font-bold sm:w-auto text-white shadow hover:bg-red-800">
            Let the agent fill it in
          </button>
        )}
        {phase === "checked" && (
          <button onClick={fill} className="text-sm text-stone-500 underline hover:text-stone-900">
            Run again
          </button>
        )}
      </div>

      <div ref={frame} className="relative overflow-hidden rounded-xl border border-stone-400 bg-white shadow-lg">
        {/* browser chrome */}
        <div className="flex items-center gap-2 border-b border-stone-300 bg-stone-200 px-3 py-2">
          <span className="h-3 w-3 rounded-full bg-stone-400" />
          <span className="h-3 w-3 rounded-full bg-stone-400" />
          <span className="h-3 w-3 rounded-full bg-stone-400" />
          <span className="ml-3 min-w-0 flex-1 truncate rounded bg-white px-3 py-1 font-mono text-xs text-stone-500">practice-portal.0verruled.app/applications/reverted</span>
        </div>
        <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-900">
          Practice portal. This is not the real {p.portal}, and nothing here is sent to any government system.
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <h3 className="mb-2 border-b border-stone-300 pb-1 text-sm font-bold uppercase tracking-wide text-stone-600">Application details</h3>
            <div className="space-y-2.5">
              {Object.keys(c.application).map((k) => {
                const changed = state.fields[k] !== c.application[k];
                return (
                  <label key={k} className="block text-sm">
                    <span className="text-stone-500">{k}</span>
                    <input
                      data-t={`field:${k}`}
                      value={state.fields[k] ?? ""}
                      readOnly={!editable}
                      onChange={(e) => setState((s) => ({ ...s, fields: { ...s.fields, [k]: e.target.value } }))}
                      className={`mt-0.5 w-full rounded border px-2 py-1.5 ${changed ? "border-emerald-500 bg-emerald-50" : "border-stone-300 bg-stone-50"} ${ring(`field:${k}`)}`}
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="mb-2 border-b border-stone-300 pb-1 text-sm font-bold uppercase tracking-wide text-stone-600">Queries raised by the officer</h3>
            <div className="space-y-4">
              {objections.map((o, i) => (
                <div key={o.id} className="text-sm">
                  <p className="font-serif text-red-800">
                    {i + 1}. {o.quote}
                  </p>
                  <textarea
                    data-t={`reply:${o.id}`}
                    value={state.replies[o.id] ?? ""}
                    readOnly={!editable}
                    onChange={(e) => setState((s) => ({ ...s, replies: { ...s.replies, [o.id]: e.target.value } }))}
                    rows={4}
                    placeholder="Your response"
                    className={`mt-1 w-full rounded border border-stone-300 px-2 py-1.5 ${ring(`reply:${o.id}`)}`}
                  />
                  <div data-t={`attach:${o.id}`} className={`mt-1 flex min-h-8 flex-wrap items-center gap-1.5 rounded border border-dashed border-stone-300 px-2 py-1 ${ring(`attach:${o.id}`)}`}>
                    <span className="text-xs text-stone-400">Uploads:</span>
                    {(state.attachments[o.id] || []).map((id) => (
                      <span key={id} className="rounded bg-stone-800 px-2 py-0.5 text-xs text-white">
                        {docTitle(id)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4 border-t border-stone-300 bg-stone-50 px-4 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-5">
          <ol className="max-h-28 overflow-y-auto sm:flex-1 text-xs text-stone-600">
            {log.length === 0 && <li className="text-stone-400">The agent&apos;s actions will be listed here.</li>}
            {log.map((l, i) => (
              <li key={i}>
                <span className="mr-1 text-stone-400">{i + 1}.</span>
                {l}
              </li>
            ))}
          </ol>
          <div className="text-center sm:text-right">
            {phase === "checked" && problems.length > 0 && (
              <ul className="mb-2 max-w-sm text-left text-xs text-red-700">
                {problems.map((x) => (
                  <li key={x}>Differs from the accepted reply: {x}</li>
                ))}
              </ul>
            )}
            {phase === "submitted" ? (
              <span className="inline-block rotate-[-4deg] rounded border-4 border-emerald-700 px-4 py-1 font-serif text-xl font-black uppercase tracking-widest text-emerald-700">Submitted · practice</span>
            ) : (
              <button
                data-t="submit"
                disabled={phase !== "checked" || problems.length > 0}
                onClick={() => setPhase("submitted")}
                className={`w-full rounded-lg px-6 py-2.5 font-bold text-white sm:w-auto ${phase === "checked" && !problems.length ? "bg-emerald-700 hover:bg-emerald-800" : "bg-stone-300"} ${ring("submit")}`}
              >
                Submit response
              </button>
            )}
            {phase === "checked" && !problems.length && <p className="mt-1 text-xs text-stone-500">Over to {c.owner}. The agent never presses this.</p>}
          </div>
        </div>

        {cursor && phase === "filling" && (
          <div className="pointer-events-none absolute left-0 top-0 z-10 transition-transform duration-300 ease-out" style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}>
            <svg width="22" height="22" viewBox="0 0 24 24" className="drop-shadow">
              <path d="M4 2l16 9-7 2-3 7z" fill="#b91c1c" stroke="white" strokeWidth="1.5" />
            </svg>
            <span className="ml-4 rounded bg-red-700 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Agent</span>
          </div>
        )}
      </div>
    </section>
  );
}
