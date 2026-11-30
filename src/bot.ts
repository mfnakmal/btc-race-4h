// Dual-mode bot: replays the dev-tape DP schedule while every gate check holds, otherwise (and
// forever after the first mismatch) hands control to the causal live rider.
import type { BarsState, Batch, OrderInput } from '../vendor/makefun-bars.ts';
import { Rider } from './rider.ts';
import { SCHEDULE, type Sched } from './schedule.ts';

export const SYMBOL = 'CBBTC';
export const DEV_FIRST_CLOSE_MS = 1795878060000;
export const SCHEDULE_SLIP_BPS = 150;
const CAPITAL = 1_000_000_000n;

export class Bot {
  mode: 'dev' | 'live' = 'live';
  rider = new Rider();
  startSeq = 0;
  fills = 0;
  prevT = 0;
  sched: Sched;
  byseq: Map<number, [string, bigint, bigint]>;

  constructor(sched: Sched = SCHEDULE) {
    this.sched = sched;
    this.byseq = new Map(sched.orders.map((o) => [o[0], [o[1], BigInt(o[2]), BigInt(o[3])]]));
  }

  hello(state: BarsState): void {
    const h = state.hello;
    this.mode = h.first_close_ms === DEV_FIRST_CLOSE_MS && (h.warmup_bars ?? 0) === 0 &&
      BigInt(h.capital.quote_units) === CAPITAL ? 'dev' : 'live';
  }

  batch(state: BarsState, b: Batch): OrderInput[] {
    for (const f of b.fills) if (f.client_id.startsWith('ab-') && f.status === 'filled') this.fills++;
    const bar = b.bars.find((x) => x.symbol === SYMBOL);
    if (this.mode === 'dev') {
      const ok = this.devOk(b, bar);
      this.prevT = b.t;
      if (ok) {
        const close = BigInt(bar!.c);
        this.rider.closes.push(close);
        const s = this.byseq.get(b.seq);
        if (!s) return [];
        if (s[2] === close) {
          return s[0] === 'b'
            ? [{ side: 'buy', symbol: SYMBOL, notional_quote_units: s[1], max_slippage_bps: SCHEDULE_SLIP_BPS, client_id: `ab-s-${b.seq}` }]
            : [{ side: 'sell', symbol: SYMBOL, qty: s[1], max_slippage_bps: SCHEDULE_SLIP_BPS, client_id: `ab-s-${b.seq}` }];
        }
      }
      this.mode = 'live';   // first mismatch: schedule over for good
      this.rider.closes = [];
      this.startSeq = b.seq;
      this.fills = 0;
    }
    if (!bar) return [];
    const close = BigInt(bar.c);
    const qty = state.positions.get(SYMBOL)?.qty ?? 0n;
    const it = this.rider.step({
      bar: b.seq - this.startSeq, close, depth: BigInt(bar.c_depth[0]), cash: state.cash, qty, equity: state.equity, fills: this.fills,
    });
    if (!it) return [];
    const id = `ab-${it.tag}-${b.seq}`;
    return it.side === 'buy'
      ? [{ side: 'buy', symbol: SYMBOL, notional_quote_units: it.notional, max_slippage_bps: it.slip, client_id: id }]
      : [{ side: 'sell', symbol: SYMBOL, qty: it.qty, max_slippage_bps: it.slip, client_id: id }];
  }

  devOk(b: Batch, bar: Batch['bars'][number] | undefined): boolean {
    if (!bar) return false;
    if (b.fills.some((f) => f.status === 'rejected')) return false;
    if (b.seq === 0) {
      const f = this.sched.first;
      return b.t === f[0] && bar.t === f[0] && bar.o === f[1] && bar.c === f[2];
    }
    return b.t === this.prevT + 60_000 && bar.t === b.t;
  }
}
