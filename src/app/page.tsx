"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cited, RuleCard, citedIds, type RuleInfo } from "@/ui/Cited";
import { Intake } from "@/ui/Intake";
import { LetterDraft } from "@/ui/Letter";
import { KeyBox, keyHeaders, loadKey, type OwnKey, type ProviderInfo } from "@/ui/KeyBox";
import { Portal } from "@/ui/Portal";
import { isOwnCase } from "@/core/intake";
import { daysLeft } from "@/core/pack";
import type { CaseFile, Draft, Ev, Letter, Hint, Objection, QA, Resolved, RunRequest, ToolResult, Verdict } from "@/core/types";

type Item =
  | { k: "step"; thought: string; actions: ToolResult[] }
  | { k: "question"; question: string; letter?: Letter }
  | { k: "answer"; answer: string }
  | { k: "draft"; round: number; thought: string; draft: Draft }
  | { k: "officer"; round: number; verdict: Verdict; by: "agent" | "rules" | "human" };

type Status = "queued" | "working" | "waiting" | "resolved" | "escalated";

const TOOL_LABEL: Record<string, string> = {
  read_document: "Read document",
  lookup_rule: "Looked up rule",
  check_match: "Compared with document",
  check_tier: "Checked licence category",
  draft_letter: "Drafted a letter to be signed",
  can_correct: "Checked if the field may be corrected",
};

const STEPS = [
  ["Reads the notice", "Splits it into separate objections and explains each one in plain English and Hindi."],
  ["Investigates", "Reads your papers, looks up the rule, and drafts any letter someone else has to sign."],
  ["Argues it out", "A second agent plays the officer and tries to reject every reply before you send it."],
  ["Files it with you", "Fills in the practice portal, reads it back, and leaves Submit to you."],
] as const;

export default function Home() {
  const [cases, setCases] = useState<CaseFile[]>([]);
  const [serverLive, setServerLive] = useState(false);
  const [serverPhoto, setServerPhoto] = useState(false);
  const [busy, setBusy] = useState("");
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [ownKey, setOwnKey] = useState<OwnKey | null>(null);
  const hasLive = serverLive || !!ownKey;
  // With the visitor's own key, photos work only if that provider reads images.
  const canPhoto = ownKey ? !!providers.find((x) => x.id === ownKey.provider)?.vision : serverPhoto;
  const keyRef = useRef(ownKey);
  keyRef.current = ownKey;
  const [hasSim, setHasSim] = useState(false);
  const [packs, setPacks] = useState<{ id: string; name: string; portal: string; replyWindowDays: number; unit: string; rules: RuleInfo[] }[]>([]);
  const [deadlines, setDeadlines] = useState<Record<string, number>>({});
  const [c, setC] = useState<CaseFile | null>(null);
  const [objections, setObjections] = useState<Objection[]>([]);
  const [threads, setThreads] = useState<Record<string, Item[]>>({});
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [resolved, setResolved] = useState<Resolved[]>([]);
  const [answers, setAnswers] = useState<QA[]>([]);
  const [mode, setMode] = useState<"live" | "replay" | "sim" | null>(null);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [hindi, setHindi] = useState(false);
  const [escalations, setEscalations] = useState<Record<string, string>>({});
  const [own, setOwn] = useState(false);
  const st = useRef({ objections, resolved, answers });
  st.current = { objections, resolved, answers };

  useEffect(() => {
    fetch("/api/cases")
      .then((r) => r.json())
      .then((j) => {
        setCases(j.cases);
        setServerLive(j.live);
        setServerPhoto(!!j.photo);
        setProviders(j.providers || []);
        setOwnKey(loadKey());
        setHasSim(!!j.sim);
        setPacks(j.packs);
        setDeadlines(j.deadlines);
        setC(j.cases[0]);
      });
  }, []);

  const push = (id: string, it: Item) => setThreads((t) => ({ ...t, [id]: [...(t[id] || []), it] }));

  const handle = useCallback((e: Ev) => {
    switch (e.type) {
      case "mode":
        setMode(e.mode);
        if (e.note) setBusy(e.note);
        if (e.restart) {
          setObjections([]);
          setThreads({});
          setStatus({});
          setResolved([]);
          setEscalations({});
        }
        break;
      case "status":
        setNote(e.text);
        break;
      case "objections":
        setObjections(e.items);
        setStatus((s) => Object.fromEntries(e.items.map((o) => [o.id, s[o.id] || "queued"])));
        break;
      case "step":
        setStatus((s) => ({ ...s, [e.objectionId]: "working" }));
        push(e.objectionId, { k: "step", thought: e.thought, actions: e.actions });
        break;
      case "question":
        setStatus((s) => ({ ...s, [e.objectionId]: "waiting" }));
        push(e.objectionId, { k: "question", question: e.question, letter: e.letter });
        break;
      case "draft":
        setStatus((s) => ({ ...s, [e.objectionId]: "working" }));
        push(e.objectionId, { k: "draft", round: e.round, thought: e.thought, draft: e.draft });
        break;
      case "officer":
        setStatus((s) => ({ ...s, [e.objectionId]: "working" }));
        push(e.objectionId, { k: "officer", round: e.round, verdict: e.verdict, by: e.by });
        break;
      case "resolved":
        setStatus((s) => ({ ...s, [e.objectionId]: "resolved" }));
        setResolved((r) => [...r.filter((x) => x.objectionId !== e.objectionId), { objectionId: e.objectionId, draft: e.draft, rounds: e.rounds }]);
        break;
      case "escalated":
        setStatus((s) => ({ ...s, [e.objectionId]: "escalated" }));
        setEscalations((x) => ({ ...x, [e.objectionId]: e.reason }));
        setResolved((r) => r.filter((x) => x.objectionId !== e.objectionId)); // a reopened reply that was lost no longer counts
        break;
      case "error":
        setError(e.text);
        break;
      case "done":
        setNote("");
        break;
    }
  }, []);

  const post = useCallback(
    async (body: RunRequest) => {
      setRunning(true);
      setError("");
      try {
        const res = await fetch("/api/run", { method: "POST", headers: keyHeaders(keyRef.current), body: JSON.stringify(body) });
        if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error || `The server answered ${res.status}.`);
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() || "";
          for (const l of lines) if (l.trim()) handle(JSON.parse(l) as Ev);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      setRunning(false);
    },
    [handle],
  );

  const pick = (x: CaseFile) => {
    setOwn(false);
    setC(x);
    setObjections([]);
    setThreads({});
    setStatus({});
    setResolved([]);
    setAnswers([]);
    setMode(null);
    setBusy("");
    setError("");
    setEscalations({});
  };

  const start = (forceReplay = false, useSim = false) => {
    if (!c) return;
    const fresh = cases.find((x) => x.id === c.id) || c;
    pick(fresh);
    post({ caseFile: fresh, forceReplay, useSim });
  };

  // Objections handed to a person are run again on every later pass, so their old thread is cleared first.
  const again = (t: Record<string, Item[]>) => Object.fromEntries(Object.entries(t).map(([id, items]) => [id, status[id] === "escalated" ? [] : items]));

  const answer = (o: Objection, question: string, text: string, hint?: Hint) => {
    if (!c) return;
    const next: CaseFile = hint?.addDoc && !c.documents.some((d) => d.id === hint.addDoc!.id) ? { ...c, documents: [...c.documents, hint.addDoc] } : c;
    setC(next);
    const qa = [...st.current.answers, { objectionId: o.id, question, answer: text }];
    setAnswers(qa);
    // The drafted letter stays with the question, so it is still there after the owner answers.
    setThreads((t) => {
      const asked = (t[o.id] || []).find((i) => i.k === "question" && i.question === question);
      return { ...again(t), [o.id]: [asked || { k: "question", question }, { k: "answer", answer: text }] };
    });
    setStatus((s) => ({ ...s, [o.id]: "working" }));
    post({ caseFile: next, objections: st.current.objections, answers: qa, resolved: st.current.resolved, forceReplay: mode === "replay", useSim: mode === "sim" });
  };

  const object = (o: Objection, text: string) => {
    if (!c) return;
    setThreads(again);
    setStatus((s) => ({ ...s, [o.id]: "working" }));
    post({ caseFile: c, objections: st.current.objections, answers: st.current.answers, resolved: st.current.resolved, humanObjection: { objectionId: o.id, text }, useSim: mode === "sim" });
  };

  const corrected = useMemo(() => {
    const m: Record<string, string> = {};
    for (const r of resolved) for (const ch of r.draft.changes) m[ch.field] = ch.to;
    return m;
  }, [resolved]);

  const allDone = objections.length > 0 && objections.every((o) => status[o.id] === "resolved");
  const handedOver = objections.filter((o) => status[o.id] === "escalated");
  const settled = objections.length > 0 && objections.every((o) => status[o.id] === "resolved" || status[o.id] === "escalated");
  const pack = packs.find((x) => x.id === c?.packId);
  const windowDays = pack?.replyWindowDays ?? 30;
  const portal = pack?.portal ?? "the portal";
  const unit = pack?.unit ?? "days";
  const rules = pack?.rules ?? [];
  const left = c ? (deadlines[c.id] ?? daysLeft({ replyWindowDays: windowDays, workingDays: unit === "working days" }, c.noticeDate)) : 0;

  if (!c) return <main className="p-10 text-stone-500">Loading…</main>;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-24 sm:px-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-stone-900 py-6">
        <div>
          <h1 className="font-serif text-4xl font-black tracking-tight sm:text-5xl">
            Overruled<span className="text-red-700">.</span>
          </h1>
          <p className="mt-1 text-stone-600">Your application came back with objections. The agent answers every one, and an officer agent tries to reject each answer first.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {providers.length > 0 && <KeyBox providers={providers} value={ownKey} onChange={setOwnKey} serverHasKey={serverLive} />}
          <a href="/scorecard" className="text-stone-600 underline hover:text-stone-900">
            Scorecard
          </a>
          <button onClick={() => setHindi((h) => !h)} className="rounded-full border border-stone-400 px-3 py-1 hover:bg-stone-200">
            {hindi ? "English" : "हिन्दी"}
          </button>
          {mode && (
            <span
              title={mode === "sim" ? "A rule-based stand-in, not a language model. It recognises a fixed list of objection kinds and hands the rest to a person." : undefined}
              className={`rounded-full px-3 py-1 font-medium ${mode === "live" ? "bg-emerald-100 text-emerald-900" : mode === "sim" ? "bg-sky-100 text-sky-900" : "bg-amber-100 text-amber-900"}`}
            >
              {mode === "live" ? "Live model" : mode === "sim" ? "Simulated agent · no model" : "Saved demo run"}
            </span>
          )}
        </div>
      </header>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-8">
        {/* Case file */}
        <aside className={`contents lg:block lg:space-y-5 ${own ? "[&>section]:hidden" : ""}`}>
          {cases.length > 1 && (
            <div className="order-1 flex flex-wrap gap-2">
              {cases.map((x) => (
                <button key={x.id} onClick={() => pick(x)} disabled={running} className={`rounded-md border px-3 py-1.5 text-sm ${x.id === c.id && !own ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 hover:bg-stone-200"}`}>
                  {x.title}
                </button>
              ))}
              <button onClick={() => setOwn(true)} disabled={running} className={`rounded-md border px-3 py-1.5 text-sm ${own ? "border-red-700 bg-red-700 text-white" : "border-red-700 text-red-700 hover:bg-red-50"}`}>
                Use my own notice
              </button>
            </div>
          )}
          <section className="order-2 rounded-lg border border-stone-300 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">{isOwnCase(c) ? "Your notice" : "Sample case · fictional"}{pack ? ` · ${pack.name}` : ""}</p>
            <h2 className="mt-1 text-lg font-bold">{c.title}</h2>
            <p className="text-sm text-stone-600">{c.blurb}</p>
            <div className={`mt-3 rounded-md px-3 py-2 text-sm font-medium ${left <= windowDays / 4 ? "bg-red-50 text-red-800" : "bg-stone-100 text-stone-800"}`}>
              {left > 0 ? `${left} ${unit} left to reply` : "Reply window has passed"} <span className="font-normal text-stone-500">of {windowDays}</span>
            </div>
          </section>

          <section className="order-3 rounded-lg border-l-4 border-red-700 bg-red-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-red-800">Officer&apos;s notice</p>
            <p className="mt-2 font-serif text-[15px] leading-relaxed text-stone-800">{c.notice}</p>
          </section>

          <section className="order-5 rounded-lg border border-stone-300 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">Application</p>
            <dl className="mt-2 space-y-2 text-sm">
              {Object.entries(c.application).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-stone-500">{k}</dt>
                  <dd className="font-medium">
                    {corrected[k] ? (
                      <>
                        <span className="text-red-700 line-through decoration-2">{v}</span> <span className="rounded bg-emerald-100 px-1 text-emerald-900">{corrected[k]}</span>
                      </>
                    ) : (
                      v
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="order-6 rounded-lg border border-stone-300 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">Documents</p>
            <ul className="mt-2 space-y-1 text-sm">
              {c.documents.map((d) => (
                <li key={d.id}>
                  <details>
                    <summary className="cursor-pointer font-medium hover:text-red-700">{d.title}</summary>
                    <p className="mt-1 rounded bg-stone-100 p-2 text-stone-700">{d.text}</p>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        </aside>

        {/* Duel */}
        <section className="order-4 min-w-0">
          {own ? (
            <Intake live={hasLive} photo={canPhoto} headers={keyHeaders(ownKey)} sim={hasSim} packs={packs} onCancel={() => setOwn(false)} onStart={(x) => (pick(x), post({ caseFile: x }))} />
          ) : objections.length === 0 ? (
            <div className="rounded-xl border-2 border-dashed border-stone-300 p-6 text-center sm:p-12">
              <p className="text-lg text-stone-700">
                {c.owner} has {left} {unit} to answer the officer, and the notice is hard to follow.
              </p>
              <button onClick={() => start()} disabled={running} className="mt-6 rounded-lg bg-red-700 px-8 py-3 text-lg font-bold text-white shadow hover:bg-red-800 disabled:opacity-50">
                {running ? note || "Starting…" : "Answer the officer"}
              </button>
              {!hasLive && <p className="mt-3 text-sm text-stone-500">No model is connected, so this plays a saved run through the real agent loop and tools. Connect your own key at the top to run it on a live model.</p>}
              {hasLive && !isOwnCase(c) && (
                <p className="mt-3 text-sm text-stone-500">
                  This runs on a live model and can take a minute or two. For a quick look,{" "}
                  <button onClick={() => start(true)} disabled={running} className="underline hover:text-stone-900 disabled:opacity-40">
                    play the saved run
                  </button>
                  .
                </p>
              )}
              {hasSim && !isOwnCase(c) && (
                <button onClick={() => start(false, true)} disabled={running} className="mt-2 text-sm text-stone-500 underline hover:text-stone-900 disabled:opacity-40">
                  Run with the simulated agent instead
                </button>
              )}
              <ol className="mt-10 grid gap-3 border-t border-stone-300 pt-8 text-left sm:grid-cols-2 xl:grid-cols-4">
                {STEPS.map(([title, text], i) => (
                  <li key={title} className="rounded-lg bg-white p-4 shadow-sm">
                    <p className="font-serif text-2xl font-black text-red-700">{i + 1}</p>
                    <p className="mt-1 font-bold">{title}</p>
                    <p className="mt-1 text-sm text-stone-600">{text}</p>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <>
              <div className="mb-4 flex items-center justify-between gap-3">
                <p className="text-sm text-stone-600">
                  <b className="text-stone-900">{resolved.length}</b> of {objections.length} objections answered
                  {running && note && <span className="ml-3 animate-pulse text-stone-500">{note}…</span>}
                </p>
                <button onClick={() => start(false, mode === "sim")} disabled={running} className="shrink-0 text-sm text-stone-500 underline hover:text-stone-900 disabled:opacity-40">
                  Start over
                </button>
              </div>
              {busy && <p className="mb-4 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">{busy}</p>}
              {mode === "sim" && (
                <p className="mb-4 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-950">
                  <b>Simulated agent.</b> No model is connected, so a rule-based stand-in is answering. It recognises a fixed list of objection kinds by their wording, uses the same tools and checks, and hands anything else to a person. The officer here is a fixed checklist, not an AI.
                </p>
              )}
              <div className="space-y-5">
                {objections.map((o) => (
                  <Card key={o.id} o={o} hindi={hindi} items={threads[o.id] || []} status={status[o.id] || "queued"} c={c} rules={rules} escalation={escalations[o.id]} running={running} canObject={mode === "live" || mode === "sim"} sim={mode === "sim"} onAnswer={answer} onObject={object} />
                ))}
              </div>
            </>
          )}

          {error && (
            <div className="mt-5 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
              <b>{hasLive ? "The live model failed:" : "This could not run:"}</b> {error}
              {!isOwnCase(c) && (
                <button onClick={() => start(true)} className="ml-3 underline">
                  Play the saved run instead
                </button>
              )}
            </div>
          )}

          {settled && !running && !own && handedOver.length > 0 && (
            <div className="mt-10 rounded-xl border-2 border-stone-900 bg-white p-4 sm:p-6">
              <h2 className="text-2xl font-bold">
                {resolved.length} of {objections.length} answered. {handedOver.length === 1 ? "One needs" : `${handedOver.length} need`} a person.
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-stone-700">
                The agent will not file a partial reply. {c.owner} still has {left} {unit}: take {handedOver.map((o) => `“${o.title}”`).join(" and ")} to the officer&apos;s helpdesk or a licensing consultant, with the answers above ready for the rest. Once the missing paper exists, add it and run again.
              </p>
            </div>
          )}

          {allDone && !own && <Pack c={c} objections={objections} resolved={resolved} corrected={corrected} left={left} unit={unit} portal={portal} rules={rules} sim={mode === "sim"} />}
          {allDone && !running && !own && <Portal key={resolved.map((r) => r.objectionId + r.rounds).join()} c={c} objections={objections} resolved={resolved} portal={portal} />}
        </section>
      </div>

      <footer className="mt-16 border-t border-stone-300 pt-4 text-xs text-stone-500">
        Hackathon prototype. The officer is an AI agent, not a government officer, and sample cases are fictional. Rules marked “practice” are not official text. The owner reviews and submits the reply themselves.
      </footer>
    </main>
  );
}

function Card(p: {
  o: Objection;
  hindi: boolean;
  items: Item[];
  status: Status;
  c: CaseFile;
  rules: RuleInfo[];
  escalation?: string;
  running: boolean;
  canObject: boolean;
  sim?: boolean;
  onAnswer: (o: Objection, q: string, a: string, h?: Hint) => void;
  onObject: (o: Objection, t: string) => void;
}) {
  const { o, items, status } = p;
  const [text, setText] = useState("");
  const [obj, setObj] = useState("");
  const last = items[items.length - 1];
  const q = status === "waiting" && last?.k === "question" ? last.question : null;
  const hint = q ? p.c.hints?.find((h) => h.keywords.some((k) => q.toLowerCase().includes(k))) : undefined;
  const pill: Record<Status, string> = {
    queued: "bg-stone-200 text-stone-600",
    working: "bg-amber-100 text-amber-900 animate-pulse",
    waiting: "bg-blue-100 text-blue-900",
    resolved: "bg-emerald-600 text-white",
    escalated: "bg-red-700 text-white",
  };
  const label: Record<Status, string> = { queued: "Queued", working: "In dispute", waiting: "Needs your answer", resolved: "Overruled", escalated: "Needs a person" };

  return (
    <article className={`rounded-xl border bg-white shadow-sm ${status === "resolved" ? "border-emerald-500" : "border-stone-300"}`}>
      <div className="flex flex-col-reverse items-start justify-between gap-2 border-b border-stone-200 p-4 sm:flex-row sm:gap-4">
        <div>
          <h3 className="font-bold">
            <span className="mr-2 text-stone-400">{o.id}</span>
            {o.title}
          </h3>
          <p className="mt-1 font-serif text-sm italic text-red-800">“{o.quote}”</p>
          <p className="mt-2 rounded bg-stone-100 px-3 py-2 text-[15px]">
            <span className="mr-1 text-xs font-semibold uppercase text-stone-500">Means:</span>
            {p.hindi ? o.plainHi : o.plain}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${pill[status]}`}>{label[status]}</span>
      </div>

      {items.length > 0 && (
        <div className="space-y-3 p-4">
          {items.map((it, i) => {
            if (it.k === "step")
              return (
                <div key={i} className="sm:max-w-[85%] text-sm">
                  <p className="text-stone-700"><Cited text={it.thought} rules={p.rules} /></p>
                  <ul className="mt-1.5 space-y-1">
                    {it.actions.map((a, j) => (
                      <li key={j}>
                        <details className="rounded border border-stone-200 bg-stone-50 px-2 py-1">
                          <summary className="cursor-pointer break-words text-stone-600">
                            <span className="font-medium text-stone-900">{TOOL_LABEL[a.tool] || a.tool}</span> {Object.values(a.args).join(" · ")}
                            {a.result.startsWith("MISMATCH") && <b className="ml-2 text-red-700">words missing</b>}
                            {a.result.startsWith("MATCH") && <b className="ml-2 text-emerald-700">all words found</b>}
                          </summary>
                          <p className="mt-1 whitespace-pre-wrap text-stone-600">{a.result}</p>
                        </details>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            if (it.k === "question")
              return (
                <div key={i} className="sm:max-w-[85%] rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
                  <p className="text-xs font-semibold uppercase text-blue-800">Agent asks the owner</p>
                  <p className="mt-1">{it.question}</p>
                  {it.letter && <LetterDraft letter={it.letter} />}
                </div>
              );
            if (it.k === "answer")
              return (
                <div key={i} className="sm:max-w-[85%] rounded-lg bg-stone-100 p-3 text-sm">
                  <p className="text-xs font-semibold uppercase text-stone-500">{p.c.owner}</p>
                  <p className="mt-1">{it.answer}</p>
                </div>
              );
            if (it.k === "draft")
              return (
                <div key={i} className="sm:max-w-[85%]">
                  <p className="mb-1 text-sm text-stone-700"><Cited text={it.thought} rules={p.rules} /></p>
                  <div className="rounded-lg border border-stone-900 p-3 text-sm">
                    <p className="text-xs font-semibold uppercase text-stone-500">Reply, round {it.round}</p>
                    <p className="mt-1"><Cited text={it.draft.reply} rules={p.rules} /></p>
                    {it.draft.attach.length > 0 && <p className="mt-2 text-xs text-stone-500">Attached: {it.draft.attach.map((id) => p.c.documents.find((d) => d.id === id)?.title || id).join(", ")}</p>}
                  </div>
                </div>
              );
            const ok = it.verdict.verdict === "accept";
            return (
              <div key={i} className={`ml-auto max-w-[94%] sm:max-w-[85%] rounded-lg p-3 text-sm ${ok ? "bg-emerald-50 text-emerald-950" : "bg-red-700 text-white"}`}>
                <p className="text-xs font-bold uppercase tracking-wide">
                  {it.by === "human" ? "You, as the officer" : it.by === "rules" ? "Rule check" : p.sim ? "Officer checklist · simulated" : "Officer agent"} · {ok ? "Accepted" : "Objection"}
                </p>
                <p className="mt-1"><Cited text={it.verdict.reason} rules={p.rules} /></p>
              </div>
            );
          })}

          {status === "escalated" && (
            <div className="rounded-lg border-2 border-red-700 bg-white p-3 text-sm">
              <p className="text-xs font-bold uppercase tracking-wide text-red-800">Handed to a person</p>
              <p className="mt-1">{p.escalation || "The agent could not get a reply past the officer agent."}</p>
              <p className="mt-1 text-stone-600">The agent stopped here instead of inventing a document or a rule.</p>
              {items.some((i) => i.k === "question" && i.letter) && <p className="mt-1 font-medium">The way forward is the letter drafted above: get it signed, upload the signed copy and run again.</p>}
            </div>
          )}

          {q && (
            <form
              className="flex flex-wrap gap-2 pt-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (!text.trim() || p.running) return; // a second run alongside the first would answer the rest twice
                p.onAnswer(o, q, text.trim());
                setText("");
              }}
            >
              {hint && (
                <button type="button" disabled={p.running} onClick={() => p.onAnswer(o, q, hint.answer, hint)} className="w-full rounded-lg border border-blue-300 bg-white p-2 text-left text-sm hover:bg-blue-50 disabled:opacity-50">
                  <span className="text-xs font-semibold uppercase text-blue-800">Answer as {p.c.owner}{hint.addDoc ? " and upload the letter" : ""}:</span> {hint.answer}
                </button>
              )}
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Or type your own answer" className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              <button disabled={p.running} className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">Send</button>
              {p.running && <p className="w-full text-xs text-stone-500">You can answer as soon as the agent finishes the other objections.</p>}
            </form>
          )}

          {status === "resolved" && p.canObject && (
            <form
              className="flex flex-wrap gap-2 border-t border-dashed border-stone-300 pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (obj.trim() && !p.running) p.onObject(o, obj.trim());
                setObj("");
              }}
            >
              <input value={obj} onChange={(e) => setObj(e.target.value)} placeholder="Play the officer: type your own objection to this reply" className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              <button disabled={p.running} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">
                Object
              </button>
            </form>
          )}
        </div>
      )}
    </article>
  );
}

function Pack(p: { c: CaseFile; objections: Objection[]; resolved: Resolved[]; corrected: Record<string, string>; left: number; unit: string; portal: string; rules: RuleInfo[]; sim: boolean }) {
  const [copied, setCopied] = useState(false);
  const text = p.objections
    .map((o, i) => {
      const r = p.resolved.find((x) => x.objectionId === o.id)!;
      const docs = r.draft.attach.map((id) => p.c.documents.find((d) => d.id === id)?.title || id).join("; ");
      return `Query ${i + 1}: ${o.quote}\nResponse: ${r.draft.reply}${docs ? `\nUpload: ${docs}` : ""}`;
    })
    .join("\n\n");
  const relied = citedIds(p.resolved.map((r) => r.draft.reply))
    .map((id) => p.rules.find((r) => r.id === id))
    .filter((r): r is RuleInfo => !!r);
  return (
    <div className="relative mt-10 overflow-hidden rounded-xl border-2 border-stone-900 bg-white p-4 sm:p-6">
      <div className="pointer-events-none mb-4 ml-1 mt-2 w-fit rotate-[-4deg] rounded border-4 border-red-700 px-3 py-1 font-serif text-xl sm:absolute sm:right-6 sm:top-5 sm:m-0 sm:rotate-[-8deg] sm:px-4 sm:text-3xl font-black uppercase tracking-widest text-red-700 opacity-80">Overruled</div>
      <h2 className="text-2xl font-bold sm:pr-56">Reply pack, ready for {p.portal}</h2>
      <p className="mt-1 max-w-xl text-sm sm:pr-56 text-stone-600">
        {p.sim ? "Every objection passed the simulated officer checklist." : "Every objection survived the officer agent."} {p.c.owner} reviews this and submits it personally, with {p.left} {p.unit} to spare.
      </p>
      {Object.keys(p.corrected).length > 0 && (
        <div className="mt-4 rounded-lg bg-stone-100 p-3 text-sm">
          <p className="font-semibold">First, correct these fields in the application:</p>
          <ul className="mt-1 list-disc pl-5">
            {Object.entries(p.corrected).map(([k, v]) => (
              <li key={k}>
                {k}: <b>{v}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
      <pre className="mt-4 whitespace-pre-wrap break-words rounded-lg border border-stone-300 p-3 font-sans sm:p-4 text-sm leading-relaxed">{text}</pre>
      {relied.length > 0 && (
        <details className="mt-4 rounded-lg border border-stone-300 p-3 text-sm">
          <summary className="cursor-pointer font-semibold">
            {relied.length} {relied.length === 1 ? "rule" : "rules"} this reply relies on, with sources
          </summary>
          {relied.map((r) => (
            <RuleCard key={r.id} rule={r} />
          ))}
        </details>
      )}
      <button
        onClick={() => {
          navigator.clipboard.writeText(text);
          setCopied(true);
        }}
        className="mt-4 rounded-lg bg-stone-900 px-5 py-2 text-sm font-medium text-white"
      >
        {copied ? "Copied" : "Copy the reply"}
      </button>
    </div>
  );
}
