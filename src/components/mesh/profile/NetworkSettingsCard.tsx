import React, { useState } from "react";
import { Globe, Plus, Trash2 } from "lucide-react";
import type { MeshEngine } from "@/lib/mesh/engine";

export function NetworkSettingsCard({ eng }: { eng: MeshEngine }) {
  const [relays, setRelays] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("gvnd_custom_relays") || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [newRelay, setNewRelay] = useState("");
  const [turnUrl, setTurnUrl] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("gvnd_turn_config") || "null")?.urls || "";
    } catch {
      return "";
    }
  });

  function saveRelays(next: string[]) {
    setRelays(next);
    localStorage.setItem("gvnd_custom_relays", JSON.stringify(next));
    eng.note("Relay list save ho gayi. Naye relay par sync active hai.");
  }

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
        <Globe className="size-4" /> Decentralized Relay & TURN Config
      </div>
      <div className="flex gap-2">
        <input
          value={newRelay}
          onChange={(e) => setNewRelay(e.target.value)}
          placeholder="https://my-relay.example.com/gun"
          className="min-w-0 flex-1 rounded-xl border border-border bg-bg px-3 py-2 text-xs outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={() => {
            const clean = newRelay.trim();
            if (!clean.startsWith("http")) {
              eng.note("Valid http/https Gun relay URL dalein.");
              return;
            }
            if (!relays.includes(clean)) saveRelays([...relays, clean]);
            setNewRelay("");
          }}
          className="flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-fg"
        >
          <Plus className="size-3.5" /> Add
        </button>
      </div>
      {relays.length > 0 && (
        <ul className="space-y-1 text-xs">
          {relays.map((r) => (
            <li key={r} className="flex items-center justify-between rounded-lg bg-bg px-2.5 py-1.5">
              <span className="truncate text-muted">{r}</span>
              <button type="button" onClick={() => saveRelays(relays.filter((x) => x !== r))} className="text-danger">
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-1.5 pt-1">
        <label className="text-[11px] text-muted">Custom TURN Server URL (Optional NAT Call Relay)</label>
        <div className="flex gap-2">
          <input
            value={turnUrl}
            onChange={(e) => setTurnUrl(e.target.value)}
            placeholder="turn:turn.example.com:3478"
            className="min-w-0 flex-1 rounded-xl border border-border bg-bg px-3 py-2 text-xs outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => {
              const clean = turnUrl.trim();
              if (!clean) {
                localStorage.removeItem("gvnd_turn_config");
                eng.note("Custom TURN hataya gaya.");
              } else {
                localStorage.setItem("gvnd_turn_config", JSON.stringify({ urls: clean }));
                eng.note("Custom TURN server save ho gaya.");
              }
            }}
            className="rounded-xl border border-border bg-elevated px-3 py-2 text-xs font-semibold"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
