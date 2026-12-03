import type { Category, Msg, Post, Snap } from "@/lib/mesh/engine";
import { REPORT_HIDE_AT, isGroupId, sameUid, uidOf } from "@/lib/mesh/model";

export function threadKey(snap: Snap, tag: string): string {
  if (snap.chats[tag]) return tag;
  if (isGroupId(tag)) return tag;
  return Object.keys(snap.chats).find((key) => !isGroupId(key) && sameUid(key, tag)) || tag;
}

export function messagesFor(snap: Snap, tag: string): Msg[] {
  return snap.chats[threadKey(snap, tag)] || [];
}

export function nameOf(snap: Snap, tag: string): string {
  if (sameUid(tag, snap.me.globalId)) return snap.me.name;
  if (isGroupId(tag)) return snap.groups.find((g) => g.id === tag)?.name || "Group";

  const contact = snap.contacts.find((c) => sameUid(c.tag, tag));
  if (contact?.name) return contact.name;

  const peer = snap.peers.find((p) => sameUid(p.globalId, tag));
  if (peer?.name && peer.name !== "Peer" && !peer.name.startsWith("Peer ") && peer.name !== "GVND Peer") {
    return peer.name;
  }

  // Offline Permanent Cache se real name padhein
  try {
    const rawCache = localStorage.getItem("meshnet_peer_cache") || "{}";
    const pCache = JSON.parse(rawCache);
    const hit = Object.entries(pCache).find(([k]) => sameUid(k, tag));
    if (hit && (hit[1] as any)?.name && (hit[1] as any).name !== "Peer" && !(hit[1] as any).name.startsWith("Peer ")) {
      return (hit[1] as any).name;
    }
  } catch {
    /* ignore */
  }

  if (peer?.name) return peer.name;

  // Raw hash address ko readable Peer name me convert karein (@peercd26@mrt#cd267ec0 -> Peer CD26)
  if (tag.startsWith("@peer")) {
    const atParts = tag.split("@");
    const peerPart = atParts.find((part) => part.toLowerCase().startsWith("peer"));
    if (peerPart) {
      const code = peerPart.slice(4).toUpperCase();
      return `Peer ${code}`;
    }
  }

  // Handle format fallback (@username@hub#id -> Username)
  if (tag.startsWith("@")) {
    const handle = tag.slice(1).split("@")[0];
    if (handle) {
      return handle.charAt(0).toUpperCase() + handle.slice(1);
    }
  }

  try {
    const c = JSON.parse(localStorage.getItem("meshnet_peer_cache") || "{}");
    const hit = Object.entries(c).find(([k, v]) => sameUid(k, tag) || sameUid((v as any)?.globalId || "", tag));
    const cachedName = (hit?.[1] as any)?.name;
    if (cachedName && !cachedName.startsWith("Peer ") && cachedName !== "GVND Peer") return cachedName;
  } catch {}
  // Check contacts/cache by uid again before falling back to raw tag
  const looseContact = snap.contacts.find((c) => uidOf(c.tag) === uidOf(tag));
  if (looseContact?.name) return looseContact.name;
  if (tag.startsWith("@") && tag.includes("@", 1)) {
    const handle = tag.slice(1).split("@")[0];
    if (handle && !handle.startsWith("peer")) return handle.charAt(0).toUpperCase() + handle.slice(1);
  }
  return tag.startsWith("@") ? tag : (tag.split("#")[0] || tag);
}

export function unreadCount(snap: Snap, tag: string): number {
  const muteKey = isGroupId(tag) ? tag : uidOf(tag);
  if (snap.muted.includes(muteKey)) return 0;
  return messagesFor(snap, tag).filter(
    (m) => !sameUid(m.from, snap.me.globalId) && m.status !== "read" && !m.isDeleted && !m.system,
  ).length;
}

export function totalUnread(snap: Snap): number {
  return Object.keys(snap.chats).reduce((sum, tag) => sum + unreadCount(snap, tag), 0);
}


export function previewText(msg?: Msg): string {
  if (!msg) return "Tap to chat";
  if (msg.isDeleted) return "This message was deleted";
  if (msg.content) return msg.content;
  if (msg.mediaMime?.startsWith("image/")) return "Photo";
  if (msg.mediaMime?.startsWith("audio/")) return "Voice note";
  if (msg.mediaName) return msg.mediaName;
  if (msg.location) return "Location";
  if (msg.contactCard) return `Contact · ${msg.contactCard.name}`;
  return "Message";
}


export function visiblePosts(snap: Snap, filter: Category): Post[] {
  return snap.posts.filter((post) => {
    if (post.deleted || snap.hidden.includes(post.id) || post.reports.length >= REPORT_HIDE_AT) return false;
    if (snap.blocked.some((b) => sameUid(b, post.globalId))) return false;
    const self = sameUid(post.globalId, snap.me.globalId);
    const friend = self || snap.contacts.some((c) => sameUid(c.tag, post.globalId));
    if (filter === "friends") return friend && post.category !== "groups";
    if (filter === "groups") return post.category === "groups" && snap.groups.some((g) => g.id === post.groupId);
    if (post.category === "groups") return self && snap.groups.some((g) => g.id === post.groupId);
    if (post.category === "friends") return self;
    return true;
  });
}

