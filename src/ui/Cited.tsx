"use client";

import { useState } from "react";

export type RuleInfo = { id: string; topic: string; text: string; basis: "official" | "practice"; source: string };

// Renders text with every rule citation such as [R3] turned into a chip.
// Pressing a chip shows the rule's wording and where it comes from, so no claim has to be taken on trust.
export function Cited({ text, rules }: { text: string; rules: RuleInfo[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const parts = text.split(/\[([A-Z]\d{1,2})\]/g);
  const rule = rules.find((r) => r.id === open);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        const known = rules.some((r) => r.id === part);
        if (!known) return `[${part}]`;
        return (
          <button
            key={i}
            type="button"
            onClick={() => setOpen(open === part ? null : part)}
            aria-expanded={open === part}
            title="Show this rule"
            className={`mx-0.5 rounded border px-1.5 align-baseline font-mono text-[0.8em] font-semibold ${open === part ? "border-stone-900 bg-stone-900 text-white" : "border-stone-400 bg-white text-stone-900 hover:bg-stone-200"}`}
          >
            {part}
          </button>
        );
      })}
      {rule && <RuleCard rule={rule} />}
    </>
  );
}

export function RuleCard({ rule }: { rule: RuleInfo }) {
  return (
    <span className="mt-2 block rounded-md border border-stone-300 bg-stone-50 p-3 text-left text-sm font-normal not-italic text-stone-800">
      <span className="flex flex-wrap items-center gap-2">
        <b className="font-mono">{rule.id}</b>
        <span className="font-semibold">{rule.topic}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${rule.basis === "official" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
          {rule.basis === "official" ? "Official text" : "Common practice, not official text"}
        </span>
      </span>
      <span className="mt-1 block">{rule.text}</span>
      <span className="mt-1 block text-xs text-stone-500">Source: {rule.source}</span>
    </span>
  );
}

export function citedIds(texts: string[]): string[] {
  const ids = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(/\[([A-Z]\d{1,2})\]/g)) ids.add(m[1]);
  return [...ids];
}
