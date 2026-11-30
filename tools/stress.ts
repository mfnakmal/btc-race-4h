// Stress runs of the live rider on the dev tape (node tools/stress.ts):
// extreme negative gap, depth / 10, determinism, and every 240-bar slice's fill count.
import { devTape, simulate } from '../tests/sim.ts';

const tape = devTape();
const usd = (x: bigint) => (Number(x) / 1e6).toFixed(6);
let ok = true;

// 1. extreme negative gap: from bar 120 every price is 30% lower
const gap = tape.slice(0, 240).map((b, i) => i < 120 ? b : {
  ...b, o: String((BigInt(b.o) * 7n) / 10n), h: String((BigInt(b.h) * 7n) / 10n), l: String((BigInt(b.l) * 7n) / 10n), c: String((BigInt(b.c) * 7n) / 10n) });
const g = simulate(gap, 0);
console.log(`negative gap: pnl ${usd(g.pnl)} fills ${g.fills} maxDD ${g.maxDdBps} bps rejected ${g.rejected.length}`);
if (g.maxDdBps > 2500n || g.fills < 20) ok = false;

// 2. depth / 10
const thin = tape.slice(0, 240).map((b) => ({ ...b, o_depth: [String(BigInt(b.o_depth[0]!) / 10n)], c_depth: [String(BigInt(b.c_depth[0]!) / 10n)] }));
const t = simulate(thin, 0);
console.log(`depth/10: pnl ${usd(t.pnl)} fills ${t.fills} maxDD ${t.maxDdBps} bps rejected ${t.rejected.length}`);
if (t.fills < 20) ok = false;

// 3. determinism
const a = simulate(tape, tape[0]!.t), b = simulate(tape, tape[0]!.t);
console.log(`determinism (dev, 2 runs): ${a.log === b.log ? 'identical' : 'DIFFERENT'}`);
if (a.log !== b.log) ok = false;

// 4. every 240-bar slice (step 1 bar)
let minF = 1e9, minAt = -1, worst = 0n, best = 0n, sum = 0n, n = 0;
for (let s = 0; s + 240 <= tape.length; s++) {
  const r = simulate(tape.slice(s, s + 240), 0);
  if (r.fills < minF) { minF = r.fills; minAt = s; }
  if (r.pnl < worst) worst = r.pnl;
  if (r.pnl > best) best = r.pnl;
  sum += r.pnl; n++;
  if (r.rejected.length) ok = false;
}
console.log(`slices: ${n}, min fills ${minF} (at ${minAt}), pnl worst ${usd(worst)} best ${usd(best)} mean ${usd(sum / BigInt(n))}`);
if (minF < 22) ok = false;
console.log(ok ? 'STRESS OK' : 'STRESS FAILED');
process.exitCode = ok ? 0 : 1;
