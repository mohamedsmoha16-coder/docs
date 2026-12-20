#!/usr/bin/env node
// Gate step: every file embedded in DSKE_MASTER.md must be byte-identical to the project file it came from,
// using the same rule as the kit's extractor (content + one trailing newline). Exit 1 on any drift.
import fs from "node:fs";
const text = fs.readFileSync("DSKE_MASTER.md", "utf8").replace(/\r\n/g, "\n");
const re = /^<!-- FILE: (.+?) -->\n~~~~[^\n]*\n([\s\S]*?)\n~~~~$/gm;
let m, n = 0;
const drift = [];
while ((m = re.exec(text))) {
  n++;
  const disk = fs.existsSync(m[1]) ? fs.readFileSync(m[1], "utf8") : null;
  if (disk !== `${m[2]}\n`) drift.push(m[1]);
}
for (const f of drift) console.log(`DRIFT ${f} — regenerate DSKE_MASTER.md (and keep exactly one trailing newline)`);
console.log(`master kit: ${n} embedded files, ${drift.length} drifted`);
process.exitCode = drift.length || n === 0 ? 1 : 0;
