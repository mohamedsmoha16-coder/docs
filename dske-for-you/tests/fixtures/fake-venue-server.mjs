// Test stand-in for dist/index.mjs. FAKE_MODE: "crash-first" exits 1 on its first start; "hang-first" answers
// /api/health briefly on its first start, then stops answering while staying alive; later starts behave normally.
import { existsSync, writeFileSync } from "node:fs";
import http from "node:http";

const marker = process.env.FAKE_MARKER;
const first = !existsSync(marker);
if (first) writeFileSync(marker, "started");
const mode = process.env.FAKE_MODE;
console.log(`fake server up (${first ? "first" : "later"} start)`);
if (mode === "crash-first" && first) {
  console.error("fake crash");
  process.exit(1);
}
let frozen = false;
if (mode === "hang-first" && first) setTimeout(() => { frozen = true; console.log("fake freeze"); }, 300);
http.createServer((req, res) => {
  if (frozen) return; // never answers: a hung process
  res.end(JSON.stringify({ ok: true }));
}).listen(Number(process.env.PORT));
