import React, { useRef, useState } from "react";
import { MessageCircle, Trash2, X } from "lucide-react";
import type { MeshEngine, Snap } from "@/lib/mesh/engine";
import { formatWhen, isGroupId, sameUid, uidOf } from "@/lib/mesh/model";
import { Avatar, Empty, VerificationBadge } from "@/components/mesh/shared/UiPrimitives";
import { messagesFor, nameOf, previewText, unreadCount } from "@/components/mesh/shared/meshHelpers";

export function ChatListPane({ snap, eng, onOpen }: { snap: Snap; eng: MeshEngine; onOpen: (tag: string) => void }) {
  const [selectedChats, setSelectedChats] = useState<string[]>([]);
  const [visibleLimit, setVisibleLimit] = useState(40);
  const chatPressTimer = useRef<number | null>(null);
  const didChatLongPress = useRef(false);

  const toggleSelectChat = (t: string) =>
    setSelectedChats((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));

  const byUid = new Map<string, string>();
  for (const k of Object.keys(snap.chats)) byUid.set(uidOf(k) || k, k);
  for (const peer of snap.peers) {
    const u = uidOf(peer.globalId) || peer.globalId;
    if (!byUid.has(u)) byUid.set(u, peer.globalId);
  }
  const rows = [...new Set<string>(byUid.values())]
    .map((tag) => {
      const msgs = messagesFor(snap, tag);
      const last = msgs[msgs.length - 1];
      return { tag, last, unread: unreadCount(snap, tag), when: last?.timestamp || 0 };
    })
    .sort((a, b) => b.when - a.when || nameOf(snap, a.tag).localeCompare(nameOf(snap, b.tag)));

  if (rows.length === 0) {
    return <Empty icon={MessageCircle} title="Koi chat nahi" body="Naya chat shuru karo, ya kisi peer ko message bhejo." />;
  }

  const visibleRows = rows.slice(0, visibleLimit);

  return (
    <div>
      {selectedChats.length > 0 && (
        <div className="flex items-center justify-between border-b border-primary/40 bg-surface px-4 py-2.5">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setSelectedChats([])} className="rounded-full p-1 hover:bg-elevated">
              <X className="size-5" />
            </button>
            <span className="text-sm font-bold text-primary">{selectedChats.length} selected</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`${selectedChats.length} chat(s) delete karein?`)) {
                selectedChats.forEach((t) => (eng as any).deleteChat(t));
                setSelectedChats([]);
              }
            }}
            className="flex items-center gap-1.5 rounded-xl bg-danger/15 px-3 py-1.5 text-xs font-semibold text-danger"
          >
            <Trash2 className="size-4" /> Delete
          </button>
        </div>
      )}
      <ul>
        {visibleRows.map((row) => {
          const isChatSelected = selectedChats.includes(row.tag);
          const online = snap.peers.some((p) => sameUid(p.globalId, row.tag) || p.globalId === row.tag);
          const preview = previewText(row.last);
          const peerInfo = snap.peers.find((p) => sameUid(p.globalId, row.tag));
          return (
            <li
              key={row.tag}
              className={`flex items-center border-l-4 transition-colors ${
                isChatSelected
                  ? "border-primary bg-emerald-500/25 ring-1 ring-inset ring-primary/60"
                  : "border-transparent hover:bg-elevated"
              }`}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left select-none"
                onPointerDown={() => {
                  didChatLongPress.current = false;
                  if (chatPressTimer.current) clearTimeout(chatPressTimer.current);
                  chatPressTimer.current = window.setTimeout(() => {
                    didChatLongPress.current = true;
                    toggleSelectChat(row.tag);
                    try { navigator.vibrate?.(25); } catch {}
                  }, 420);
                }}
                onPointerUp={() => { if (chatPressTimer.current) clearTimeout(chatPressTimer.current); }}
                onPointerCancel={() => { if (chatPressTimer.current) clearTimeout(chatPressTimer.current); }}
                onPointerMove={() => { if (chatPressTimer.current) clearTimeout(chatPressTimer.current); }}
                onClick={() => {
                  if (didChatLongPress.current) { didChatLongPress.current = false; return; }
                  if (selectedChats.length > 0) { toggleSelectChat(row.tag); return; }
                  onOpen(row.tag);
                }}
              >
                <Avatar
                  name={nameOf(snap, row.tag)}
                  online={online}
                  src={
                    (peerInfo as any)?.avatarUrl ||
                    (() => {
                      try {
                        const c = JSON.parse(localStorage.getItem("meshnet_peer_cache") || "{}");
                        const hit = Object.entries(c).find(([k]) => sameUid(k, row.tag));
                        return (hit?.[1] as any)?.avatarUrl || "";
                      } catch {
                        return "";
                      }
                    })()
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-semibold">{nameOf(snap, row.tag)}</span>
                      {isChatSelected && (
                        <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-fg">✓</span>
                      )}
                      {!isGroupId(row.tag) && (
                        <VerificationBadge verified={peerInfo?.verification?.verified} type={peerInfo?.verification?.type} />
                      )}
                    </span>
                    {row.when > 0 && <span className="shrink-0 text-xs text-muted tabular-nums">{formatWhen(row.when)}</span>}
                  </span>
                  <span className="mt-0.5 flex items-center justify-between gap-2 text-sm text-muted">
                    <span className="truncate">{preview}</span>
                    {row.unread > 0 && (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-fg tabular-nums">
                        {row.unread}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {rows.length > visibleLimit && (
        <div className="p-3 text-center">
          <button
            type="button"
            onClick={() => setVisibleLimit((v) => v + 40)}
            className="rounded-xl border border-border bg-elevated px-4 py-2 text-xs font-semibold text-primary"
          >
            Aur chats dikhayein ({rows.length - visibleLimit} bache hain)
          </button>
        </div>
      )}
    </div>
  );
}
