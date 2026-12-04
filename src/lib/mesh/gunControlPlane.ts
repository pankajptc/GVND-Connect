import Gun from "gun";
import { logMeshWarn } from "./services/logger";

const NAMESPACE = "gvnd-connect-v1";
const PUBLIC_RELAYS = [
  "https://peer.wallie.io/gun",
  "https://relay.peer.ooo/gun",
];

// Minimal zero-dependency MQTT 3.1.1 over WSS pub-sub client for guaranteed mobile-data NAT traversal
class WssMeshBridge {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private lastPong = 0;
  private connected = false;
  private urlIdx = 0;
  private urls = [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt",
  ];
  private onPacket: (topic: string, payload: string) => void;

  constructor(onPacket: (topic: string, payload: string) => void) {
    this.onPacket = onPacket;
    this.connect();
  }

  private encodeStr(s: string): number[] {
    const b = Array.from(new TextEncoder().encode(s));
    return [(b.length >> 8) & 0xff, b.length & 0xff, ...b];
  }

  private encodeLen(len: number): number[] {
    const out: number[] = [];
    do {
      let d = len % 128;
      len = Math.floor(len / 128);
      if (len > 0) d |= 128;
      out.push(d);
    } while (len > 0);
    return out;
  }

  private connect() {
    try {
      const url = this.urls[this.urlIdx === 0 ? 0 : (this.urlIdx % this.urls.length)];
      this.urlIdx += 1;
      const ws = new WebSocket(url, "mqtt");
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        const cid = "gvnd_" + Math.random().toString(36).slice(2, 10);
        const myId = (this as any)._selfGlobalId || "";
        const myUid = String(myId).split("#").pop()?.toLowerCase();
        if (myUid) {
          const willTopic = this.encodeStr(`gvnd/v1/presence/${myUid}`);
          const willMsg = this.encodeStr(JSON.stringify({ app: "GVND_CONNECT_2026", globalId: myId, name: "", lastSeen: 0, offline: true }));
          const vh = [0, 4, 77, 81, 84, 84, 4, 0x26, 0, 45];
          const pl = [...this.encodeStr(cid), ...willTopic, ...willMsg];
          const pkt = new Uint8Array([0x10, ...this.encodeLen(vh.length + pl.length), ...vh, ...pl]);
          ws.send(pkt);
          return;
        }
        const vh = [0, 4, 77, 81, 84, 84, 4, 2, 0, 45];
        const pl = this.encodeStr(cid);
        const pkt = new Uint8Array([0x10, ...this.encodeLen(vh.length + pl.length), ...vh, ...pl]);
        ws.send(pkt);
      };
      ws.onmessage = (ev) => {
        const buf = new Uint8Array(ev.data as ArrayBuffer);
        const type = buf[0] >> 4;
        this.lastPong = Date.now();
        if (type === 2) {
          this.ws = ws;
          this.connected = true;
          this.urlIdx = 0;
          try { (window as any).__gvndMqttStatus = "CONNECTED: " + url; } catch {}
          this.urlIdx = 0;
          try { (window as any).__gvndMqttStatus = "CONNECTED: " + url; } catch {}
          this.subscribe("gvnd/v1/presence/#");
          this.subscribe("gvnd/v1/msg/#");
          this.subscribe("gvnd/v1/ack/#");
          this.subscribe("gvnd/v1/rtc/#");
          this.subscribe("gvnd/v1/inbox/#");
          this.subscribe("gvnd/v1/typing/#");
          this.subscribe("gvnd/v1/chunk/#");
          this.subscribe("gvnd/v1/req/#");
          window.dispatchEvent(new Event("gvnd-mqtt-reconnected"));
          if (this.pingTimer) clearInterval(this.pingTimer);
          this.lastPong = Date.now();
          this.pingTimer = window.setInterval(() => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
            if (Date.now() - this.lastPong > 25000) {
              try { this.ws.close(); } catch {}
              return;
            }
            this.ws.send(new Uint8Array([0xc0, 0x00]));
          }, 10000);
        } else {
          let offset = 0;
          while (offset < buf.length) {
            const pType = buf[offset] >> 4;
            let idx = offset + 1, mult = 1, rem = 0, b = 0;
            while (idx < buf.length) {
              b = buf[idx++];
              rem += (b & 127) * mult;
              mult *= 128;
              if ((b & 128) === 0) break;
            }
            const end = idx + rem;
            if (pType === 3 && end <= buf.length) {
              const tLen = (buf[idx] << 8) | buf[idx + 1];
              const tStart = idx + 2;
              const topic = new TextDecoder().decode(buf.slice(tStart, tStart + tLen));
              let pStart = tStart + tLen;
              if ((buf[offset] & 0x06) > 0) pStart += 2;
              const body = new TextDecoder().decode(buf.slice(pStart, end));
              this.onPacket(topic, body);
            }
            offset = end > offset ? end : buf.length;
          }
        }
      };
      ws.onclose = () => {
        try { (window as any).__gvndMqttStatus = "DISCONNECTED (retrying...)"; } catch {}
        try { (window as any).__gvndMqttStatus = "DISCONNECTED (retrying...)"; } catch {}
        this.connected = false;
        this.ws = null;
        setTimeout(() => this.connect(), 3000);
      };
      ws.onerror = () => { try { ws.close(); } catch {} };
    } catch {}
  }

  private subscribe(topic: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pl = [0, 1, ...this.encodeStr(topic), 0];
    this.ws.send(new Uint8Array([0x82, ...this.encodeLen(pl.length), ...pl]));
  }

  public publish(topic: string, payload: string, retain = false) {
    if (!this.ws || !this.connected || this.ws.readyState !== WebSocket.OPEN) return;
    const tBytes = this.encodeStr(topic);
    const pBytes = Array.from(new TextEncoder().encode(payload));
    const rem = tBytes.length + pBytes.length;
    this.ws.send(new Uint8Array([retain ? 0x31 : 0x30, ...this.encodeLen(rem), ...tBytes, ...pBytes]));
  }
}

class GvndControlPlane {
  private gun: { get: (k: string) => any; opt?: (o: Record<string, unknown>) => void } | null = null;
  private peers = new Set<string>();
  private subscribedThreads = new Set<string>();
  private lastAnnounce = 0;
  private bridge: WssMeshBridge | null = null;
  private peerCallbacks: Array<(peer: { globalId: string; name: string; bio: string; avatarUrl: string; lastSeen: number }) => void> = [];
  private msgCallbacks: Array<(threadKey: string, msg: any) => void> = [];
  private rtcCallbacks: Array<(from: string, fromName: string, body: any) => void> = [];
  private typingCallbacks: Array<(from: string, to: string, typing: boolean) => void> = [];
  private chunkCallbacks: Array<(pkt: any) => void> = [];
  private reqCallbacks: Array<(pkt: any) => void> = [];
  private seenDirectory = new Map<string, { globalId: string; name: string; lastSeen: number }>();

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
        const GunCtor = (window as any).Gun || Gun;
        if (GunCtor) {
          this.gun = GunCtor({
            peers: Array.from(this.peers),
            localStorage: false,
            radisk: false,
          });
        }
        this.bridge = new WssMeshBridge((topic, raw) => {
          try {
            const data = JSON.parse(raw);
            if (topic.startsWith("gvnd/v1/presence/") && data?.globalId) {
              if (data.offline || data.lastSeen === 0) {
                this.seenDirectory.delete(String(data.globalId).toLowerCase());
                const offUid = String(data.globalId).split("#").pop()?.toLowerCase();
                if (offUid) this.seenDirectory.delete(offUid);
                return;
              }
              const p = {
                globalId: String(data.globalId),
                name: String(data.name || "GVND Peer"),
                bio: String(data.bio || ""),
                avatarUrl: String(data.avatarUrl || ""),
                lastSeen: Date.now(),
              };
              this.seenDirectory.set(p.globalId.toLowerCase(), p);
              const uid = p.globalId.split("#").pop()?.toLowerCase();
              if (uid) this.seenDirectory.set(uid, p);
              for (const cb of this.peerCallbacks) cb(p);
            } else if ((topic.startsWith("gvnd/v1/msg/") || topic.startsWith("gvnd/v1/inbox/")) && data?.id && data?.from) {
              const box = topic.slice("gvnd/v1/msg/".length);
              for (const cb of this.msgCallbacks) cb(box, data);
            } else if (topic.startsWith("gvnd/v1/ack/") && data?.id) {
              const box = topic.slice("gvnd/v1/ack/".length);
              for (const cb of this.msgCallbacks) cb(box, data);
            } else if (topic.startsWith("gvnd/v1/rtc/") && data?.to && data?.body) {
              for (const cb of this.rtcCallbacks) cb(String(data.from || ""), String(data.fromName || ""), data);
            } else if (topic.startsWith("gvnd/v1/typing/") && data?.from && data?.to) {
              for (const cb of this.typingCallbacks) cb(String(data.from), String(data.to), Boolean(data.typing));
            } else if (topic.startsWith("gvnd/v1/chunk/") && data?.fileId) {
              for (const cb of this.chunkCallbacks) cb(data);
            } else if (topic.startsWith("gvnd/v1/req/") && data?.fileId) {
              for (const cb of this.reqCallbacks) cb(data);
            }
          } catch {}
        });
      }
    } catch (err) { logMeshWarn("gun_init", err); }
  }

  public reconnectNow() {
    try { (this.bridge as any)?.connect?.(); } catch {}
  }

  public isKnownOnMesh(tag: string): { found: boolean; peer?: { globalId: string; name: string } } {
    const clean = tag.trim().toLowerCase();
    const uid = clean.split("#").pop() || clean;
    const hit = this.seenDirectory.get(clean) || this.seenDirectory.get(uid);
    if (hit) return { found: true, peer: hit };
    return { found: false };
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
      if (added && this.gun?.opt) this.gun.opt({ peers: Array.from(this.peers) });
    } catch (err) { logMeshWarn("gun_add_peers", err); }
  }

  public announceOffline(globalId: string) {
    try {
      const payload = { app: "GVND_CONNECT_2026", globalId, name: "", lastSeen: 0, offline: true };
      const offUid = String(globalId || "").split("#").pop()?.toLowerCase();
      if (offUid) this.bridge?.publish(`gvnd/v1/presence/${offUid}`, JSON.stringify(payload), true);
    } catch {}
  }

  public announcePeer(peer: { globalId: string; name: string; bio?: string; avatarUrl?: string }) {
    try {
      if (Date.now() - this.lastAnnounce < 1500) return;
      this.lastAnnounce = Date.now();
      const now = Date.now();
      const payload = {
        app: "GVND_CONNECT_2026",
        globalId: peer.globalId,
        name: peer.name,
        bio: peer.bio || "",
        avatarUrl: peer.avatarUrl || "",
        lastSeen: now,
      };
      const uid = peer.globalId.split("#").pop()?.toLowerCase() || peer.globalId.toLowerCase();
      if (this.bridge && !(this.bridge as any)._selfGlobalId) {
        (this.bridge as any)._selfGlobalId = peer.globalId;
      }
      this.bridge?.publish(`gvnd/v1/presence/${uid}`, JSON.stringify(payload), true);
      this.gun?.get(NAMESPACE).get("peers").get(uid).put(payload);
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
        if (data.offline || !seenAt || Date.now() - seenAt > 45000) return;
        const p = {
          globalId: String(data.globalId),
          name: String(data.name || "GVND Peer"),
          bio: String(data.bio || ""),
          avatarUrl: String(data.avatarUrl || ""),
          lastSeen: seenAt,
        };
        this.seenDirectory.set(p.globalId.toLowerCase(), p);
        onPeer(p);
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
      this.bridge?.publish(`gvnd/v1/msg/${box}`, JSON.stringify(msg));
      const toUid = String(msg.to || "").split("#").pop()?.toLowerCase();
      if (toUid) this.bridge?.publish(`gvnd/v1/inbox/${toUid}/${msg.id}`, JSON.stringify(msg), true);
      this.gun?.get(NAMESPACE).get("threads").get(box).get(msg.id).put({
        id: msg.id,
        from: msg.from,
        to: msg.to,
        content: msg.content || "",
        timestamp: msg.timestamp,
        status: msg.status,
        mediaKey: msg.mediaKey || "",
        mediaName: msg.mediaName || "",
        mediaMime: msg.mediaMime || "",
        mediaThumb: msg.mediaThumb || "",
        mediaSize: msg.mediaSize || 0,
      });
    } catch (err) { logMeshWarn("gun_put_msg", err); }
  }

  public purgeRetainedInbox(myUid: string, msgIds: string[]) {
    try {
      const cleanUid = String(myUid || "").split("#").pop()?.toLowerCase();
      if (!cleanUid) return;
      for (const id of msgIds) {
        if (id) this.bridge?.publish(`gvnd/v1/inbox/${cleanUid}/${id}`, "", true);
      }
    } catch {}
  }

  public ackChatMessage(threadKey: string, msgId: string, status: "delivered" | "read" = "delivered", origFrom?: string) {
    try {
      if (!threadKey || !msgId) return;
      this.bridge?.publish(`gvnd/v1/ack/${threadKey}`, JSON.stringify({ id: msgId, from: origFrom || "", status }));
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
          onMsg(threadKey, {
            id: String(data.id),
            from: String(data.from),
            to: String(data.to || threadKey),
            content: String(data.content || ""),
            timestamp: Number(data.timestamp || Date.now()),
            status: data.status || "delivered",
          });
        });
      });
    } catch (err) { logMeshWarn("gun_sub_threads", err); }
  }

  public publishChunk(to: string, chunk: any) {
    try {
      const uid = String(to || "").split("#").pop()?.toLowerCase() || "all";
      this.bridge?.publish(`gvnd/v1/chunk/${uid}`, JSON.stringify(chunk));
    } catch (err) { logMeshWarn("chunk_pub", err); }
  }

  public requestFileChunks(to: string, req: { fileId: string; msgId: string; from: string }) {
    try {
      const uid = String(to || "").split("#").pop()?.toLowerCase() || "all";
      this.bridge?.publish(`gvnd/v1/req/${uid}`, JSON.stringify(req));
    } catch (err) { logMeshWarn("req_pub", err); }
  }

  public subscribeMediaTransfer(onChunk: (c: any) => void, onReq: (r: any) => void) {
    this.chunkCallbacks.push(onChunk);
    this.reqCallbacks.push(onReq);
  }

  public publishTyping(from: string, to: string, typing: boolean) {
    try {
      const box = this.canonicalPair(from, to);
      this.bridge?.publish(`gvnd/v1/typing/${box}`, JSON.stringify({ from, to, typing }));
    } catch (err) { logMeshWarn("typing_pub", err); }
  }

  public subscribeTyping(cb: (from: string, to: string, typing: boolean) => void) {
    this.typingCallbacks.push(cb);
  }

  public clearRetainedRtcSlot(myGlobalId: string) {
    try {
      const uid = String(myGlobalId || "").split("#").pop()?.toLowerCase();
      if (uid) this.bridge?.publish(`gvnd/v1/rtc/${uid}`, "", true);
    } catch {}
  }

  public sendRtcSignal(from: string, fromName: string, to: string, body: any) {
    try {
      const targetUid = String(to || "").split("#").pop()?.toLowerCase() || String(to || "").toLowerCase();
      this.bridge?.publish(`gvnd/v1/rtc/${targetUid}`, JSON.stringify({ from, fromName, to, body }), false);
    } catch (err) { logMeshWarn("rtc_pub", err); }
  }

  public subscribeRtcSignals(cb: (from: string, fromName: string, pkt: any) => void) {
    this.rtcCallbacks.push(cb);
  }

  public putFeedPost(hub: string, post: any) {
    try {
      this.gun?.get(NAMESPACE).get("feeds").get(hub).get(post.id).put({
        id: post.id,
        author: post.author,
        globalId: post.globalId,
        content: post.content,
        category: post.category,
        timestamp: post.timestamp,
        rev: post.rev,
      });
    } catch (err) { logMeshWarn("gun_put_feed", err); }
  }

  public subscribeFeeds(hub: string, onPost: (post: any) => void) {
    try {
      this.gun?.get(NAMESPACE).get("feeds").get(hub).map().on((data: any) => {
        if (!data || !data.id) return;
        onPost({
          id: String(data.id),
          author: String(data.author || "Peer"),
          globalId: String(data.globalId || ""),
          content: String(data.content || ""),
          category: data.category === "friends" || data.category === "groups" ? data.category : "all",
          likes: [],
          reposts: [],
          reports: [],
          replies: [],
          timestamp: Number(data.timestamp || Date.now()),
          rev: Number(data.rev || 1),
        });
      });
    } catch (err) { logMeshWarn("gun_sub_feeds", err); }
  }
}

export const gvndControl = new GvndControlPlane();
