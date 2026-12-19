// head-to-head: node h2h.mjs a.js b.js [seeds]  — sets played like the ladder (same seed, sides swapped)
import { readFileSync } from "node:fs";
import { runMatch, RULES_S3 } from "./arena-sim.mjs";
const [A, B, N = "20"] = process.argv.slice(2);
const load = f => () => { delete globalThis.controller; new Function(readFileSync(f, "utf8"))(); const c = globalThis.controller;
  return { draft: c.draft && (h => c.draft(h)), hello: h => c.hello && c.hello(h), tick: o => c.tick(o) }; };
const la = load(A), lb = load(B);
let w = 0, l = 0, d = 0, sw = 0, sl = 0, sd = 0;
for (let s = 1; s <= +N; s++) {
  const seed = (s * 2654435761 + 99) >>> 0; let pts = 0;
  for (const side of [0, 1]) {
    const a = la(), b = lb();
    const r = runMatch(seed, side ? b : a, side ? a : b, { rules: RULES_S3 });
    if (r.final.winner === side) { w++; pts += 1; } else if (r.final.winner === 1 - side) l++; else { d++; pts += 0.5; }
  }
  if (pts > 1) sw++; else if (pts < 1) sl++; else sd++;
}
console.log(`${A} vs ${B}: games W-L-D ${w}-${l}-${d} | sets W-L-D ${sw}-${sl}-${sd}`);
