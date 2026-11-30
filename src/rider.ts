// Live rider: causal momentum trader plus a trade-count floor of $100 round trips.
// Integer arithmetic only; every decision depends on bars already closed.

export const USD = 1_000_000n;
export const WINDOW = 240;          // race window bars
export const LAST_ENTRY = 228;      // no new entries after this bar index
export const FLATTEN_FROM = 232;    // force flat from this bar index
export const FILL_TARGET = 24;      // floor target fills
export const FLOOR_BUY = 100n * USD;
export const MOM_MIN = 300n * USD;
export const MOM_MAX = 600n * USD;
export const IMPACT_CAP_BPS = 8n;
export const STOP_BPS = 35n;
export const TRAIL_BPS = 30n;
export const MAX_HOLD = 20;
export const HALT_LOSSES = 3;
export const HALT_EQUITY = 985n * USD;
export const ENTRY_SLIP_BPS = 60;
export const EXIT_SLIP_BPS = 10_000;

export type Intent = { side: 'buy'; notional: bigint; slip: number; tag: string } | { side: 'sell'; qty: bigint; slip: number; tag: string };

export interface View {
  bar: number;          // bars seen by the rider (0 = its first)
  close: bigint;
  depth: bigint;        // latest close depth, quote raw units
  cash: bigint;
  qty: bigint;          // position held
  equity: bigint;
  fills: number;        // own filled orders so far
}

export class Rider {
  closes: bigint[] = [];
  kind: 'none' | 'floor' | 'mom' = 'none';
  entry = 0n;
  peak = 0n;
  held = 0;
  entryEquity = 0n;
  losses = 0;
  halted = false;
  pending = false;      // an order is in flight (decided last bar)

  // Called once per bar with the result of the previous bar's order already in the account.
  step(v: View): Intent | null {
    this.closes.push(v.close);
    if (this.kind !== 'none' && v.qty === 0n) this.settle(v);   // exit filled
    if (this.kind === 'none' && v.qty > 0n) {                   // entry filled
      this.kind = this.pendingKind;
      this.entry = v.close; this.peak = v.close; this.held = 0;
    }
    if (v.qty > 0n) {
      this.held++;
      if (v.close > this.peak) this.peak = v.close;
      if (this.kind === 'floor' || this.kind === 'none' || v.bar >= FLATTEN_FROM || this.exitMom(v.close)) {
        return { side: 'sell', qty: v.qty, slip: EXIT_SLIP_BPS, tag: 'x' };
      }
      return null;
    }
    if (v.bar > LAST_ENTRY || v.bar >= WINDOW - 1) return null;
    // momentum entry
    if (!this.halted && this.signal()) {
      let n = (v.depth * IMPACT_CAP_BPS) / 10_000n;
      if (n > MOM_MAX) n = MOM_MAX;
      if (n > v.cash) n = v.cash;
      if (n >= MOM_MIN) { this.pendingKind = 'mom'; this.entryEquity = v.equity; return { side: 'buy', notional: n, slip: ENTRY_SLIP_BPS, tag: 'm' }; }
    }
    // trade-count floor: keep pace to FILL_TARGET by LAST_ENTRY, forced run near the end
    const due = Math.ceil((FILL_TARGET * (v.bar + 1)) / (LAST_ENTRY - 8));
    const left = FILL_TARGET - v.fills;
    const runway = LAST_ENTRY - v.bar;
    if (left > 0 && (v.fills < due || runway <= left + 4) && v.cash >= FLOOR_BUY) {
      this.pendingKind = 'floor'; this.entryEquity = v.equity;
      return { side: 'buy', notional: FLOOR_BUY, slip: ENTRY_SLIP_BPS, tag: 'f' };
    }
    return null;
  }

  pendingKind: 'floor' | 'mom' = 'floor';

  settle(v: View): void {
    if (this.kind === 'mom') {
      if (v.equity < this.entryEquity) this.losses++; else this.losses = 0;
      if (this.losses >= HALT_LOSSES) this.halted = true;
    }
    if (v.equity < HALT_EQUITY) this.halted = true;
    this.kind = 'none';
  }

  exitMom(c: bigint): boolean {
    if (c * 10_000n <= this.entry * (10_000n - STOP_BPS)) return true;
    if (c * 10_000n <= this.peak * (10_000n - TRAIL_BPS)) return true;
    return this.held >= MAX_HOLD;
  }

  // Causal momentum: 10-bar return above 15 bps, rising last bar, above the 20-bar mean.
  signal(): boolean {
    const h = this.closes, n = h.length;
    if (n < 21) return false;
    const c = h[n - 1];
    if (c <= h[n - 2]) return false;
    if (c * 10_000n < h[n - 11] * 10_015n) return false;
    let s = 0n;
    for (let i = n - 20; i < n; i++) s += h[i];
    return c * 20n > s;
  }
}
