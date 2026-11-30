import Gun from "gun";
import { logMeshWarn } from "./services/logger";

const NAMESPACE = "gvnd-connect-v1";
const PUBLIC_RELAYS = [
  "https://gun-us.herokuapp.com/gun",
  "https://gun-eu.herokuapp.com/gun",
  "https://peer.wallie.io/gun",
  "https://relay.peer.ooo/gun",
];

class GvndControlPlane {
  private gun: { get: (k: string) => any; opt?: (o: Record<string, unknown>) => void } | null = null;
  private peers = new Set<string>();
  private subscribedThreads = new Set<string>();
  private lastAnnounce = 0;
  private wsFallback: WebSocket | null = null;
  private peerCallbacks: Array<(peer: { globalId: string; name: string; bio: string; avatarUrl: string; lastSeen: number }) => void> = [];
  private msgCallbacks: Array<(threadKey: string, msg: any) => void> = [];

  constructor() {
    try {
      if (typeof window !== "undefined") {
        if (
          window.location.protocol.startsWith("http") &&
          window.location.hostname !== "appassets.androidplatform.net"
        ) {
          this.peers.add(`${window.location.origin}/gun`);
        }
        this.peers.add("http://127.0.0.1:18081/gun");
        for (const r of PUBLIC_RELAYS) this.peers.add(r);
        try {
          const customRelays = JSON.parse(localStorage.getItem("gvnd_custom_relays") || "[]");
          if (Array.isArray(customRelays)) {
            for (const r of customRelays) {
              if (typeof r === "string" && r.startsWith("http")) this.peers.add(r.trim());
            }
          }
        } catch (err) { logMeshWarn("custom_relays", err); }

        const GunCtor = (window as any).Gun || Gun;
        if (GunCtor) {
          this.gun = GunCtor({
            peers: Array.from(this.peers),
            localStorage: false,
            radisk: false,
            retry: 1500,
          });
        }
        this.connectWsRelay();
      }
    } catch (err) { logMeshWarn("gun_init", err); }
  }

  private connectWsRelay() {
    try {
      if (this.wsFallback && (this.wsFallback.readyState === WebSocket.OPEN || this.wsFallback.readyState === WebSocket.CONNECTING)) return;
      const ws = new WebSocket("wss://ws.postman-echo.com/raw");
      ws.onopen = () => { this.wsFallback = ws; };
      ws.onclose = () => {
        this.wsFallback = null;
        setTimeout(() => this.connectWsRelay(), 5000);
      };
      ws.onerror = () => {};
    } catch {}
  }

  public addMeshPeers(nodeUrls: string[]) {
    try {
      let added = false;
      for (const baseUrl of nodeUrls) {
        const gunUrl = `${baseUrl.replace(/\/$/, "")}/gun`;
        if (!this.peers.has(gunUrl) && this.peers.size < 16) {
          this.peers.add(gunUrl);
          added = true;
        }
      }
      if (added && this.gun?.opt) {
        this.gun.opt({ peers: Array.from(this.peers) });
      }
    } catch (err) { logMeshWarn("gun_add_peers", err); }
  }

  public announcePeer(peer: { globalId: string; name: string; bio?: string; avatarUrl?: string }) {
    try {
      if (Date.now() - this.lastAnnounce < 5000) return;
      this.lastAnnounce = Date.now();
      const now = Date.now();
      const uid = peer.globalId.split("#").pop()?.toLowerCase() || peer.globalId.toLowerCase();
      this.gun?.get(NAMESPACE).get("peers").get(uid).put({
        app: "GVND_CONNECT_2026",
        globalId: peer.globalId,
        name: peer.name,
        bio: peer.bio || "",
        avatarUrl: peer.avatarUrl || "",
        lastSeen: now,
      });
    } catch (err) { logMeshWarn("gun_announce", err); }
  }

  public subscribePeers(
    onPeer: (peer: { globalId: string; name: string; bio: string; avatarUrl: string; lastSeen: number }) => void
  ) {
    this.peerCallbacks.push(onPeer);
    try {
      this.gun?.get(NAMESPACE).get("peers").map().on((data: any) => {
        if (!data || !data.globalId || data.app !== "GVND_CONNECT_2026") return;
        const seenAt = Number(data.lastSeen || 0);
        if (!seenAt || Date.now() - seenAt > 35000) return;
        onPeer({
          globalId: String(data.globalId),
          name: String(data.name || "GVND Peer"),
          bio: String(data.bio || ""),
          avatarUrl: String(data.avatarUrl || ""),
          lastSeen: seenAt,
        });
      });
    } catch (err) { logMeshWarn("gun_sub_peers", err); }
  }

  private canonicalPair(a: string, b: string): string {
    const u1 = String(a || "").split("#").pop()?.toLowerCase() || String(a || "").toLowerCase();
    const u2 = String(b || "").split("#").pop()?.toLowerCase() || String(b || "").toLowerCase();
    return [u1, u2].sort().join("__");
  }

  public putChatMessage(threadKey: string, msg: any) {
    try {
      const box = threadKey.startsWith("#group_") ? threadKey : this.canonicalPair(msg.from, msg.to || threadKey);
      this.gun?.get(NAMESPACE).get("threads").get(box).get(msg.id).put({
        id: msg.id,
        from: msg.from,
        to: msg.to,
        content: msg.content || "",
        timestamp: msg.timestamp,
        status: msg.status,
        editedAt: msg.editedAt || 0,
        isDeleted: Boolean(msg.isDeleted),
        system: Boolean(msg.system),
        mediaKey: msg.mediaKey || "",
        mediaName: msg.mediaName || "",
        mediaMime: msg.mediaMime || "",
        mediaThumb: msg.mediaThumb || "",
        mediaSize: msg.mediaSize || 0,
        metaJson: JSON.stringify({
          replyTo: msg.replyTo || null,
          location: msg.location || null,
          contactCard: msg.contactCard || null,
          groupMeta: msg.groupMeta || null,
        }),
      });
    } catch (err) { logMeshWarn("gun_put_msg", err); }
  }

  public ackChatMessage(threadKey: string, msgId: string, status: "delivered" | "read" = "delivered") {
    try {
      if (!threadKey || !msgId) return;
      this.gun?.get(NAMESPACE).get("threads").get(threadKey).get(msgId).put({ status });
    } catch (err) { logMeshWarn("gun_ack", err); }
  }

  public subscribeAllThreads(onMsg: (threadKey: string, msg: any) => void) {
    this.msgCallbacks.push(onMsg);
    try {
      this.gun?.get(NAMESPACE).get("threads").map().on((_node: any, threadKey: string) => {
        if (!threadKey || threadKey === "_" || this.subscribedThreads.has(threadKey)) return;
        this.subscribedThreads.add(threadKey);
        this.gun?.get(NAMESPACE).get("threads").get(threadKey).map().on((data: any) => {
          if (!data || !data.id || !data.from) return;
          let extra: any = {};
          try { if (data.metaJson) extra = JSON.parse(String(data.metaJson)); } catch {}
          onMsg(threadKey, {
            id: String(data.id),
            from: String(data.from),
            to: String(data.to || threadKey),
            content: String(data.content || ""),
            timestamp: Number(data.timestamp || Date.now()),
            status: data.status || "delivered",
            editedAt: data.editedAt ? Number(data.editedAt) : undefined,
            isDeleted: Boolean(data.isDeleted),
            system: Boolean(data.system),
            mediaKey: data.mediaKey ? String(data.mediaKey) : undefined,
            mediaName: data.mediaName ? String(data.mediaName) : undefined,
            mediaMime: data.mediaMime ? String(data.mediaMime) : undefined,
            mediaThumb: data.mediaThumb ? String(data.mediaThumb) : undefined,
            mediaSize: data.mediaSize ? Number(data.mediaSize) : undefined,
            replyTo: extra.replyTo || undefined,
            location: extra.location || undefined,
            contactCard: extra.contactCard || undefined,
            groupMeta: extra.groupMeta || undefined,
          });
        });
      });
    } catch (err) { logMeshWarn("gun_sub_threads", err); }
  }

  public putFeedPost(hub: string, post: any) {
    try {
      this.gun?.get(NAMESPACE).get("feeds").get(hub).get(post.id).put({
        id: post.id,
        author: post.author,
        globalId: post.globalId,
        content: post.content,
        category: post.category,
        groupId: post.groupId || "",
        mediaKey: post.mediaKey || "",
        mediaMime: post.mediaMime || "",
        mediaName: post.mediaName || "",
        timestamp: post.timestamp,
        rev: post.rev,
        deleted: Boolean(post.deleted),
        socialJson: JSON.stringify({
          likes: post.likes || [],
          reposts: post.reposts || [],
          reports: post.reports || [],
          replies: post.replies || [],
        }),
      });
    } catch (err) { logMeshWarn("gun_put_feed", err); }
  }

  public subscribeFeeds(hub: string, onPost: (post: any) => void) {
    try {
      this.gun?.get(NAMESPACE).get("feeds").get(hub).map().on((data: any) => {
        if (!data || !data.id) return;
        let social: any = {};
        try { if (data.socialJson) social = JSON.parse(String(data.socialJson)); } catch {}
        onPost({
          id: String(data.id),
          author: String(data.author || "Peer"),
          globalId: String(data.globalId || ""),
          content: String(data.content || ""),
          category: data.category === "friends" || data.category === "groups" ? data.category : "all",
          groupId: data.groupId ? String(data.groupId) : undefined,
          mediaKey: data.mediaKey ? String(data.mediaKey) : undefined,
          mediaMime: data.mediaMime ? String(data.mediaMime) : undefined,
          mediaName: data.mediaName ? String(data.mediaName) : undefined,
          likes: Array.isArray(social.likes) ? social.likes : [],
          reposts: Array.isArray(social.reposts) ? social.reposts : [],
          reports: Array.isArray(social.reports) ? social.reports : [],
          replies: Array.isArray(social.replies) ? social.replies : [],
          timestamp: Number(data.timestamp || Date.now()),
          rev: Number(data.rev || 1),
          deleted: Boolean(data.deleted),
        });
      });
    } catch (err) { logMeshWarn("gun_sub_feeds", err); }
  }
}

export const gvndControl = new GvndControlPlane();
