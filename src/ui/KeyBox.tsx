"use client";

import { useState } from "react";

export type ProviderInfo = { id: string; name: string; defaultModel: string; vision: boolean; keyUrl: string };
export type OwnKey = { provider: string; key: string; model?: string };

const STORE = "overruled.key";

export function loadKey(): OwnKey | null {
  try {
    const raw = localStorage.getItem(STORE);
    const k = raw ? (JSON.parse(raw) as OwnKey) : null;
    return k?.provider && k?.key ? k : null;
  } catch {
    return null;
  }
}

/** Headers that carry the visitor's own key with a request. Empty when none is connected. */
export function keyHeaders(k: OwnKey | null): Record<string, string> {
  if (!k) return {};
  return { "x-llm-provider": k.provider, "x-llm-key": k.key, ...(k.model ? { "x-llm-model": k.model } : {}) };
}

// Bring your own key: the visitor connects a model with a key from their own account.
export function KeyBox(p: { providers: ProviderInfo[]; value: OwnKey | null; onChange: (k: OwnKey | null) => void; serverHasKey: boolean }) {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState(p.value?.provider || p.providers[0]?.id || "");
  const [key, setKey] = useState("");
  const [model, setModel] = useState(p.value?.model || "");
  const info = p.providers.find((x) => x.id === provider);
  const current = p.providers.find((x) => x.id === p.value?.provider);

  const save = () => {
    const k: OwnKey = { provider, key: key.trim(), ...(model.trim() ? { model: model.trim() } : {}) };
    localStorage.setItem(STORE, JSON.stringify(k));
    p.onChange(k);
    setKey("");
    setOpen(false);
  };
  const remove = () => {
    localStorage.removeItem(STORE);
    p.onChange(null);
    setKey("");
  };

  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`rounded-full border px-3 py-1 ${p.value ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-stone-400 hover:bg-stone-200"}`}>
        {p.value ? `Your key · ${current?.name || p.value.provider}` : "Connect your own key"}
      </button>
      {open && (
        <div className="fixed right-5 top-24 z-20 max-h-[calc(100vh-7rem)] w-[min(22rem,calc(100vw-2.5rem))] overflow-auto rounded-xl border-2 border-stone-900 bg-white p-4 text-left shadow-lg">
          <p className="font-bold">Bring your own key</p>
          <p className="mt-1 text-xs text-stone-600">
            Run the agent on a live model with a key from your own account.{p.serverHasKey ? " This server already has a key, so this is optional." : ""}
          </p>

          <label className="mt-3 block text-xs font-semibold uppercase tracking-wider text-stone-500">Provider</label>
          <select value={provider} onChange={(e) => setProvider(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 text-sm">
            {p.providers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.vision ? " (also reads photos)" : ""}
              </option>
            ))}
          </select>

          <label className="mt-3 block text-xs font-semibold uppercase tracking-wider text-stone-500">API key</label>
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={p.value?.provider === provider ? "A key is saved. Paste to replace it" : "Paste your key"} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
          {info && (
            <a href={info.keyUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-stone-600 underline">
              Get a {info.name} key
            </a>
          )}

          <label className="mt-3 block text-xs font-semibold uppercase tracking-wider text-stone-500">Model (optional)</label>
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={info?.defaultModel} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />

          <div className="mt-4 flex items-center gap-3">
            <button onClick={save} disabled={key.trim().length < 10} className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">
              Save key
            </button>
            {p.value && (
              <button onClick={remove} className="text-sm text-red-700 underline">
                Remove my key
              </button>
            )}
          </div>
          <p className="mt-3 text-xs text-stone-500">
            Your key is kept in this browser only. It is sent with each run to this app&apos;s server, which passes it to the provider and does not store or log it. Your provider may charge you or count the use against your limits.
          </p>
        </div>
      )}
    </div>
  );
}
