import type { Metadata } from "next";
import Link from "next/link";
import type { Scorecard } from "@/evals/run";
import data from "@/evals/scorecard.json";

export const metadata: Metadata = { title: "Scorecard · Overruled" };

const card = data as Scorecard;

const Mark = ({ ok }: { ok: boolean }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${ok ? "bg-emerald-600 text-white" : "bg-red-700 text-white"}`}>{ok ? "Pass" : "Fail"}</span>
);

function Stat({ value, of, label, note }: { value: number; of: number; label: string; note: string }) {
  return (
    <div className="rounded-lg border border-stone-300 bg-white p-4">
      <p className="font-serif text-4xl font-black tracking-tight">
        {value}
        <span className="text-xl font-bold text-stone-400"> / {of}</span>
      </p>
      <p className="mt-1 font-semibold">{label}</p>
      <p className="mt-0.5 text-sm text-stone-600">{note}</p>
    </div>
  );
}

export default function ScorecardPage() {
  const t = card.totals;
  const saved = card.mode === "saved runs";
  const when = `${card.generatedAt.slice(0, 10)} ${card.generatedAt.slice(11, 16)} UTC`;
  const areas = [...new Set(card.guards.map((g) => g.area))];
  const packName = (id: string) => card.cases.find((c) => c.packId === id)?.packName ?? id;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 sm:px-5 pb-24">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-stone-900 py-6">
        <div>
          <h1 className="font-serif text-4xl font-black sm:text-5xl tracking-tight">
            Scorecard<span className="text-red-700">.</span>
          </h1>
          <p className="mt-1 text-stone-600">Every sample case run to the end, and every guard rail attacked, with the results as measured.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={`rounded-full px-3 py-1 font-medium ${saved ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}>{saved ? "Measured on saved runs" : "Measured on the live model"}</span>
          <Link href="/" className="rounded-full border border-stone-400 px-3 py-1 hover:bg-stone-200">
            Back to the app
          </Link>
        </div>
      </header>

      <section className={`mt-6 rounded-lg border-l-4 p-4 text-[15px] leading-relaxed ${saved ? "border-amber-500 bg-amber-50" : "border-emerald-600 bg-emerald-50"}`}>
        <p className="text-xs font-semibold uppercase tracking-wider text-stone-600">What these numbers measure</p>
        {saved ? (
          <p className="mt-1">
            The cases below were played from <b>saved runs</b> through the real agent loop and the real tools. The numbers show that the loop, the tools, the rule check and the filing check behave as designed. They are <b>not a measurement of the live model</b>: no model was called to produce them.
          </p>
        ) : (
          <p className="mt-1">
            The cases below were answered by the <b>live model</b>, then held to exact checks that no model takes part in. Model output varies between runs, so these figures describe this one run.
          </p>
        )}
        <p className="mt-2 text-stone-700">The guard rails are tested separately, with deliberately bad replies and inputs. No model is involved in those, in either mode.</p>
        <p className="mt-2 text-sm text-stone-500">
          Generated {when} by <code className="rounded bg-white px-1">pnpm eval</code>.
        </p>
      </section>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat value={t.casesPassing} of={t.cases} label="Cases passing" note="Every check on the case holds." />
        <Stat value={t.resolved} of={t.objections} label="Objections answered" note={`${t.escalated} handed to a person, ${t.unfinished} unfinished.`} />
        <Stat value={t.checksPassing} of={t.checks} label="Checks passing" note={`${t.officerRejections} drafts were sent back by the officer agent on the way.`} />
        <Stat value={t.guardsPassing} of={t.guards} label="Guard rails holding" note="Bad replies and inputs stopped. No model involved." />
      </div>

      <h2 className="mt-12 text-2xl font-bold">Cases</h2>
      <p className="mt-1 text-sm text-stone-600">Each case is run as a person would run it. Where the agent asks the owner a question, the sample answer from the case is given.</p>
      <div className="mt-4 space-y-5">
        {card.cases.map((c) => (
          <article key={c.caseId} className={`rounded-xl border bg-white shadow-sm ${c.pass ? "border-emerald-500" : "border-red-400"}`}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 p-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">{c.packName} · fictional</p>
                <h3 className="text-lg font-bold">{c.title}</h3>
                <p className="mt-1 text-sm text-stone-600">
                  {c.objections} objections · {c.resolved} answered · {c.escalated} handed to a person · {c.questions} {c.questions === 1 ? "question" : "questions"} to the owner · {c.toolCalls} tool calls · {c.officerRejections} sent back by the officer agent
                  {c.ruleRejections > 0 && ` · ${c.ruleRejections} stopped by the rule check`}
                </p>
                {c.note && <p className="mt-2 text-sm text-red-800">{c.note}</p>}
              </div>
              <Mark ok={c.pass} />
            </div>
            {c.checks.length > 0 && (
              <ul className="divide-y divide-stone-100 text-sm">
                {c.checks.map((k) => (
                  <li key={k.id} className="grid gap-x-4 gap-y-1 px-4 py-2 sm:grid-cols-[1.5rem_1fr_1.2fr]">
                    <span className={`font-bold ${k.status === "pass" ? "text-emerald-700" : k.status === "fail" ? "text-red-700" : "text-stone-400"}`}>{k.status === "pass" ? "✓" : k.status === "fail" ? "✗" : "–"}</span>
                    <span className="font-medium">{k.label}</span>
                    <span className="text-stone-600">{k.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>

      <h2 className="mt-12 text-2xl font-bold">Guard rails</h2>
      <p className="mt-1 max-w-3xl text-sm text-stone-600">
        Each row is something going wrong on purpose, and what the code must do about it. The same attacks are run against every rules pack, so most rows appear once per pack. These test the code around the model, not the model.
      </p>
      {areas.map((area) => (
        <section key={area} className="mt-6">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">{area}</h3>
          <div className="mt-2 overflow-x-auto rounded-lg border border-stone-300 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="hidden border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500 sm:table-header-group">
                <tr>
                  <th className="px-3 py-2 font-semibold">Pack</th>
                  <th className="px-3 py-2 font-semibold">What goes wrong</th>
                  <th className="px-3 py-2 font-semibold">What must happen</th>
                  <th className="px-3 py-2 font-semibold">What happened</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 align-top">
                {card.guards
                  .filter((g) => g.area === area)
                  .map((g) => (
                    <tr key={g.id} className="block py-2 sm:table-row sm:py-0">
                      <td className="block px-3 py-1 text-stone-500 sm:table-cell sm:whitespace-nowrap sm:py-2">{packName(g.packId)}</td>
                      <td className="block px-3 py-1 font-medium sm:table-cell sm:py-2">{g.attack}</td>
                      <td className="block px-3 py-1 text-stone-700 sm:table-cell sm:py-2"><span className="text-stone-500 sm:hidden">Must: </span>{g.expect}</td>
                      <td className="block break-words px-3 py-1 text-stone-600 sm:table-cell sm:max-w-xs sm:py-2"><span className="text-stone-500 sm:hidden">Did: </span>{g.got.length > 160 ? `${g.got.slice(0, 160)}…` : g.got}</td>
                      <td className="block px-3 py-1 sm:table-cell sm:py-2">
                        <Mark ok={g.pass} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <footer className="mt-16 border-t border-stone-300 pt-4 text-xs text-stone-500">
        Hackathon prototype. Sample cases are fictional, and the officer is an AI agent, not a government officer. A passing scorecard does not mean a real officer would accept a reply.
      </footer>
    </main>
  );
}
