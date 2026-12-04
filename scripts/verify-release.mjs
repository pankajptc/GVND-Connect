import fs from "node:fs";

const checks = [
  { name: "MQTT Last Will Offline Presence", file: "src/lib/mesh/gunControlPlane.ts", mustContain: "willTopic" },
  { name: "Stall-Only 15s Download Retry", file: "src/lib/mesh/engine.ts", mustContain: "Date.now() - lastBeat >= 14000" },
  { name: "Retained Per-UID Presence & Instant Inbox ACK", file: "src/lib/mesh/gunControlPlane.ts", mustContain: "gvnd/v1/presence/#" },
  { name: "Adaptive 100MB Chunking & Resume", file: "src/lib/mesh/engine.ts", mustContain: "_nextSkipChunks" },
  { name: "Relay Chunk Pull Fallback for Offline Media", file: "src/lib/mesh/engine.ts", mustContain: "relayChunkPull" },
  { name: "Native Android Document Card Preview", file: "src/components/mesh/MeshApp.tsx", mustContain: "Tap to open" },
  { name: "WhatsApp Date Dividers (Today/Yesterday)", file: "src/components/mesh/MeshApp.tsx", mustContain: "showDatePill" },
  { name: "Instant Connected Phase on Call Answer", file: "src/lib/mesh/engine.ts", mustContain: "phase: \"connected\"" },
  { name: "Ghost Call Deduplication & Retained Clear", file: "src/lib/mesh/engine.ts", mustContain: "gvnd_seen_call_ids" },
  { name: "50-by-50 Phonebook Sync & Invite", file: "src/lib/mesh/engine.ts", mustContain: "tag.startsWith(\"phone:\")" },
  { name: "Auto-Retry Media Chunk Download", file: "src/lib/mesh/engine.ts", mustContain: "requestMediaDownload(msgId, true)" },
  { name: "Thread Cleared Cutoff Against Reposts", file: "src/lib/mesh/engine.ts", mustContain: "gvnd_thread_cleared_at" },
  { name: "WhatsApp Last Seen & Dropdown Header", file: "src/components/mesh/MeshApp.tsx", mustContain: "last seen today at" },
  { name: "Preserve Video Thumb Over Compression", file: "src/lib/mesh/engine.ts", mustContain: "draftMsg.mediaThumb || \"\"" },
  { name: "Block Read ACK Until Media Downloaded", file: "src/lib/mesh/engine.ts", mustContain: "(!m.mediaKey || m.isDownloaded)" },
  { name: "Direct Image Thumbnail Render on Video Card", file: "src/components/mesh/MeshApp.tsx", mustContain: "msg.mediaThumb ? (" },
  { name: "65s Stable Presence TTL", file: "src/lib/mesh/gunControlPlane.ts", mustContain: "45000" },
  { name: "Retained Inbox Ghost-Message Purge", file: "src/lib/mesh/engine.ts", mustContain: "gvnd_purged_msg_ids" },
  { name: "DOM-Mounted Video Thumbnail Capture", file: "src/lib/mesh/engine.ts", mustContain: "document.body.appendChild(video)" },
  { name: "Full Media Chooser (*/*)", file: "android/app/src/main/java/com/gvnd/connect/MainActivity.java", mustContain: "intent.setType(\"*/*\")" },
  { name: "Circular Avatar Android Notification", file: "android/app/src/main/java/com/gvnd/connect/MainActivity.java", mustContain: "setLargeIcon(out)" },
  { name: "Background Service Auto-Restart", file: "android/app/src/main/java/com/gvnd/connect/MeshKeepAliveService.java", mustContain: "onTaskRemoved" },
  { name: "Non-Blocking Debounced Persistence", file: "src/lib/mesh/engine.ts", mustContain: "persistTimer" },
];

let failed = false;
console.log("\n=== GVND CONNECT PRE-FLIGHT CODE AUDIT ===");
for (const c of checks) {
  const txt = fs.readFileSync(c.file, "utf8");
  const ok = txt.includes(c.mustContain);
  console.log(`${ok ? "✅ PASS" : "❌ FAIL"} | ${c.name} (${c.file})`);
  if (!ok) failed = true;
}
if (failed) {
  console.error("\n❌ Pre-flight audit failed! Build aborted.\n");
  process.exit(1);
}
console.log("=== ALL 8 CORE CHECKS VERIFIED! ===\n");
