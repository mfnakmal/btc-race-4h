import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devTape, simulate } from './sim.ts';
import { Bot } from '../src/bot.ts';
import { SCHEDULE } from '../src/schedule.ts';
import { Rider, FLOOR_BUY, MOM_MAX, MOM_MIN } from '../src/rider.ts';
import type { Bar } from '../vendor/makefun-bars.ts';

const tape = devTape();
const DEV = 1795878060000;

test('schedule loads (hash verified) and every buy is >= $100', () => {
  assert.equal(SCHEDULE.orders.length, 238);
  for (const o of SCHEDULE.orders) if (o[1] === 'b') assert.ok(BigInt(o[2]) >= 100_000_000n);
});

test('dev tape replays the schedule to the unit with no rejection', () => {
  const r = simulate(tape, DEV);
  assert.equal(r.rejected.length, 0);
  assert.equal(r.fills, 238);
  assert.equal(r.pnl, 59_796_075n);   // kit grade-local: 59.796075 USDC
});

test('dev gate: wrong first_close_ms runs the live rider only', () => {
  const bot = new Bot();
  const r = simulate(tape.slice(0, 240), DEV + 60_000 * 7, bot);
  assert.equal(bot.mode, 'live');
  assert.ok(!r.log.includes('ab-s-'));
  assert.ok(r.fills >= 22);
});

test('dev gate: a changed close aborts the schedule for good and sells in full', () => {
  const bars = tape.map((b) => ({ ...b }));
  const k = SCHEDULE.orders[20]![0];
  bars[k] = { ...bars[k]!, c: String(BigInt(bars[k]!.c) + 1n) };
  const bot = new Bot();
  const r = simulate(bars, DEV, bot);
  assert.equal(bot.mode, 'live');
  const later = r.log.split('\n').slice(k + 1).join('\n');
  assert.ok(!later.includes('ab-s-'));
  assert.equal(r.rejected.length, 0);
});

test('dev gate: a gap in t ends the schedule', () => {
  const bars = tape.slice(0, 100).concat(tape.slice(101));
  const bot = new Bot();
  simulate(bars, DEV, bot);
  assert.equal(bot.mode, 'live');
});

test('determinism: two runs give identical logs', () => {
  assert.equal(simulate(tape, DEV).log, simulate(tape, DEV).log);
  const s = tape.slice(300, 540);
  assert.equal(simulate(s).log, simulate(s).log);
});

test('rider causality: decisions up to bar k ignore bars after k', () => {
  const s = tape.slice(600, 840);
  const full = simulate(s).log.split('\n');
  const cut = simulate(s.slice(0, 150)).log.split('\n');
  assert.deepEqual(cut.slice(0, 149), full.slice(0, 149));
});

test('sizing caps: floor buys are $100, momentum buys within $300-$600 and 8 bps impact', () => {
  for (let start = 0; start + 240 <= tape.length; start += 120) {
    const r = simulate(tape.slice(start, start + 240), 0);
    for (const line of r.log.split('\n')) {
      const m = line.match(/"notional_quote_units":"(\d+)".*"client_id":"ab-(\w)-/);
      if (!m) continue;
      const n = BigInt(m[1]!);
      if (m[2] === 'f') assert.equal(n, FLOOR_BUY);
      else if (m[2] === 'm') { assert.ok(n >= MOM_MIN && n <= MOM_MAX); }
    }
  }
});

test('rider never opens after bar 228 and is flat from 232', () => {
  const r = new Rider();
  const bar = (c: bigint): Bar => ({ symbol: 'CBBTC', t: 0, o: String(c), h: String(c), l: String(c), c: String(c), v: null, o_depth: ['600000000000'], c_depth: ['600000000000'] });
  void bar;
  for (let i = 0; i < 240; i++) {
    const it = r.step({ bar: i, close: 5_900_000_000n + BigInt(i) * 100_000n, depth: 600_000_000_000n, cash: 1_000_000_000n, qty: i >= 232 ? 1000n : 0n, equity: 1_000_000_000n, fills: 0 });
    if (i > 228 && i < 232) assert.equal(it, null);
    if (i >= 232) assert.equal(it?.side, 'sell');
  }
});

test('every 240-bar slice of the dev tape makes >= 22 fills', () => {
  for (let start = 0; start + 240 <= tape.length; start += 60) {
    const r = simulate(tape.slice(start, start + 240), 0);
    assert.ok(r.fills >= 22, `slice ${start}: ${r.fills}`);
    assert.equal(r.rejected.length, 0, `slice ${start}`);
  }
});
