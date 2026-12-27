"use client";

import { useState } from "react";
import type { Letter } from "@/core/types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A letter the agent drafted for a third person to sign. The owner passes it on; the agent never signs or attaches it.
export function LetterDraft({ letter }: { letter: Letter }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(true);

  const print = () => {
    const w = window.open("", "_blank", "width=720,height=900");
    if (!w) return;
    w.document.write(
      `<!doctype html><title>${esc(letter.title)}</title><pre style="font:16px/1.7 Georgia,serif;white-space:pre-wrap;max-width:36em;margin:3em auto">${esc(letter.text)}</pre>`,
    );
    w.document.close();
    w.print();
  };

  const btn = "rounded-md border border-stone-400 bg-white px-3 py-1.5 text-xs font-medium text-stone-900 hover:bg-stone-100";
  return (
    <div className="mt-3 rounded-lg border border-stone-300 bg-white p-3 text-stone-900">
      <button type="button" onClick={() => setOpen((x) => !x)} aria-expanded={open} className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 text-left">
        <span className="font-semibold">The agent drafted this letter for {letter.signer} to sign</span>
        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-900">Draft · not signed</span>
      </button>
      {open && (
        <>
          <pre data-t="letter" className="mt-3 whitespace-pre-wrap rounded border border-stone-200 bg-[#fdfcf7] p-3 sm:p-5 font-serif text-[15px] leading-relaxed shadow-inner">
            {letter.text}
          </pre>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={btn}
              onClick={() => {
                navigator.clipboard.writeText(letter.text);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
            <button type="button" className={btn} onClick={print}>
              Print
            </button>
            <a className={btn} href={`https://wa.me/?text=${encodeURIComponent(letter.text)}`} target="_blank" rel="noopener noreferrer">
              Share on WhatsApp
            </a>
          </div>
          <p className="mt-3 text-xs text-stone-600">
            The agent wrote the wording only. It has not signed this letter and will not attach it. Once {letter.signer} signs it, upload the signed copy and the agent will use that.
          </p>
          <p className="mt-1 text-xs text-stone-500">{letter.note}</p>
        </>
      )}
    </div>
  );
}
