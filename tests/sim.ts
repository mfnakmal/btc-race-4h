// Small lockstep simulator for tests and stress (not the official grader): one symbol, latency 1,
// the integer fill model with one impact hop, the main decision checks, the end flatten.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { BarsState } from '../vendor/makefun-bars.ts';
import type { Bar, Batch, Fill, Hello, Order } from '../vendor/makefun-bars.ts';
import { Bot } from '../src/bot.ts';

export const KIT = '/home/hatch/workspace/makefun-kit-btc-race-4h/btc-race-4h-20261129-1500-kit';

export function hello(firstClose: number): Hello {
  return {
    type: 'hello', protocol: 'agent-fun/bars-replay/v1', seed: '7',
    symbols: [{ symbol: 'CBBTC', mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', price_scale: 5, qty_scale: 8 }],
    capital: { quote: 'USDC', quote_scale: 6, quote_units: '1000000000' }, bar_interval: '1m', first_close_ms: firstClose,
    caps: { max_open_positions: 1, max_orders_per_bar: 16, max_weight_bps: 10000, shorts: false, leverage: false },
    fees: { fee_bps: 4, slippage_bps: 2, min_notional_quote_units: '1000000' }, latency_bars: 1,
  };
}

export function devTape(): Bar[] {
  return gunzipSync(readFileSync(`${KIT}/dataset/bars/CBBTC.ndjson.gz`)).toString().split('\n')
    .filter((l) => l.trim()).map((l) => {
      const j = JSON.parse(l);
      return { symbol: 'CBBTC', t: j.t, o: j.o, h: j.h, l: j.l, c: j.c, v: null, o_depth: j.o_depth, c_depth: j.c_depth };
    });
}

const val = (q: bigint, p: bigint) => (q * p * 1_000_000n) / 10n ** 13n;

export interface Result { pnl: bigint; fills: number; rejected: Fill[]; log: string; maxDdBps: bigint }

export function simulate(bars: Bar[], firstClose = bars[0]!.t, bot = new Bot()): Result {
  const h = hello(firstClose);
  const st = new BarsState(h);
  bot.hello(st);
  let cash = 1_000_000_000n, qty = 0n, cost = 0n, nfill = 0, pend: { o: Order; seq: number; ref: bigint } | null = null;
  const rejected: Fill[] = [], log: string[] = [];
  let peak = cash, dd = 0n;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!, fills: Fill[] = [];
    if (pend) {
      const { o, seq, ref } = pend; pend = null;
      const op = BigInt(b.o), D = BigInt(b.o_depth[0]!) * 1_000_000n;
      const base = { client_id: o.client_id, symbol: 'CBBTC', side: o.side, decided_bar: seq, fill_bar: i };
      if (o.side === 'buy') {
        const n = BigInt(o.notional_quote_units), net = (n * 9996n) / 10000n;
        const price = (op * 10002n * (D + net * 1_000_000n)) / (10000n * D);
        const got = (net * 10n ** 13n) / (price * 1_000_000n);
        if (price * 10000n > ref * BigInt(10000 + o.max_slippage_bps)) fills.push({ ...base, status: 'rejected', reason: 'max_slippage', price: '0', qty: '0', notional_quote_units: '0', fee_quote_units: '0' });
        else { cash -= n; qty += got; cost += n; nfill++; fills.push({ ...base, status: 'filled', reason: null, price: String(price), qty: String(got), notional_quote_units: String(n), fee_quote_units: String(n - net) }); }
      } else {
        const q = BigInt(o.qty);
        let price = (op * 9998n * D) / (10000n * (D + val(q, op) * 1_000_000n)); if (price < 1n) price = 1n;
        if (price * 10000n < ref * BigInt(10000 - o.max_slippage_bps)) fills.push({ ...base, status: 'rejected', reason: 'max_slippage', price: '0', qty: '0', notional_quote_units: '0', fee_quote_units: '0' });
        else { const g = val(q, price), p = (g * 9996n) / 10000n; cash += p; qty -= q; if (qty === 0n) cost = 0n; nfill++; fills.push({ ...base, status: 'filled', reason: null, price: String(price), qty: String(q), notional_quote_units: String(p), fee_quote_units: String(g - p) }); }
      }
    }
    for (const f of fills) if (f.status === 'rejected') rejected.push(f);
    const close = BigInt(b.c), eq = cash + val(qty, close);
    if (eq > peak) peak = eq;
    const d = ((peak - eq) * 1_000_000n) / peak; if (d > dd) dd = d;
    const batch: Batch = { type: 'batch', seq: i, t: b.t, bars: [b], fills, account: {
      cash_quote_units: String(cash), equity_quote_units: String(eq),
      positions: qty > 0n ? [{ symbol: 'CBBTC', qty: String(qty), cost_quote_units: String(cost) }] : [] } };
    st.applyBatch(batch);
    const orders = bot.batch(st, batch) as Order[];
    log.push(`${i}:${JSON.stringify(orders, (_k, v) => typeof v === 'bigint' ? String(v) : v)}`);
    if (orders.length && i < bars.length - 1) pend = { o: { ...orders[0]!, ...(orders[0]!.side === 'buy' ? { notional_quote_units: String((orders[0] as { notional_quote_units: unknown }).notional_quote_units) } : { qty: String((orders[0] as { qty: unknown }).qty) }) } as Order, seq: i, ref: close };
    if (pend && pend.o.side === 'buy' && (BigInt(pend.o.notional_quote_units) > cash || BigInt(pend.o.notional_quote_units) < 100_000_000n)) {
      rejected.push({ client_id: pend.o.client_id, symbol: 'CBBTC', side: 'buy', status: 'rejected', reason: 'insufficient_cash', decided_bar: i, fill_bar: i, price: '0', qty: '0', notional_quote_units: '0', fee_quote_units: '0' });
      pend = null;
    }
  }
  if (qty > 0n) {
    const b = bars[bars.length - 1]!, c = BigInt(b.c), D = BigInt(b.c_depth[0]!) * 1_000_000n;
    let price = (c * 9998n * D) / (10000n * (D + val(qty, c) * 1_000_000n)); if (price < 1n) price = 1n;
    cash += (val(qty, price) * 9996n) / 10000n;
    const d = ((peak - cash) * 1_000_000n) / peak; if (d > dd) dd = d;
  }
  return { pnl: cash - 1_000_000_000n, fills: nfill, rejected, log: log.join('\n'), maxDdBps: dd / 100n };
}
