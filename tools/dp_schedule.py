#!/usr/bin/env python3
"""Hindsight DP schedule for the 4h kit dev tape (offline tool, not part of the bot).

DP over absolute position levels (grid in dollars of BTC at the first open), one hop of price
impact per fill (M = 1 + amount/depth). Every buy >= $100, every partial sell worth >= $100 at the
decision close; selling to zero is exempt. The optimal level path is then fitted to the exact integer
account by replaying TARGET levels: a buy is the smallest notional whose fill reaches the target
(never below $100, capped at cash), a sell to zero sells exactly the qty held. Any refused order
aborts the run.

usage: python3 tools/dp_schedule.py --kit <kit-dir> [--step 1] [--snap] [--max-dollars 1080] --out <json>
"""
import argparse
import gzip
import json
import sys

import numpy as np

BPS = 10000
FEE = 4
SLIP = 2
CAP = 1_000_000_000
MIN_BUY = 100_000_000
MIN_NOTIONAL = 1_000_000
QS = 10 ** 13  # 10^(qty_scale + price_scale)


def load(kit):
    raw = gzip.open(f'{kit}/dataset/bars/CBBTC.ndjson.gz', 'rb').read().decode()
    return [json.loads(x) for x in raw.splitlines() if x.strip()]


def val(q, p):
    return q * p * 10 ** 6 // QS


def buy(n, o, d, fee=FEE):
    spend = n * (BPS - fee) // BPS
    D = int(d[0]) * 10 ** 6
    price = o * (BPS + SLIP) * (D + spend * 10 ** 6) // (BPS * D)
    return price, spend * QS // (price * 10 ** 6)


def sell(q, o, d, fee=FEE):
    D = int(d[0]) * 10 ** 6
    price = max(1, o * (BPS - SLIP) * D // (BPS * (D + val(q, o) * 10 ** 6)))
    return price, val(q, price) * (BPS - fee) // BPS


def dp(bars, step, maxd):
    n = len(bars)
    o = np.array([int(b['o']) for b in bars], float)
    c = np.array([int(b['c']) for b in bars], float)
    dep = np.array([int(b['o_depth'][0]) for b in bars], float)
    L = int(round(maxd / step)) + 1
    g = np.arange(L) * step * 1e13 / o[0]          # qty per level
    NEG = -1e30
    V = np.full(L, NEG); V[0] = CAP
    back = np.zeros((n, L), np.int32)
    dq = g[:, None] - g[None, :]                    # [to, from]
    up, dn = dq > 0, dq < 0
    du = np.where(up, dq, 1.0); dd = np.where(dn, -dq, 1.0)
    flat = (np.arange(L) == 0)[:, None]
    idx = np.arange(L)
    for i in range(n - 1):
        oo, D, cd = o[i + 1], dep[i + 1], c[i]
        src = np.broadcast_to(V[None, :], (L, L))
        # buy: qty = s*1e7/(o*1.0002*(1+s/D)) -> s = q/(A - q/D)
        A = 1e7 / (oo * 1.0002)
        den = A - du / D
        s = np.where(den > 0, du / np.where(den > 0, den, 1.0), np.inf)
        N = s / 0.9996
        held = g[None, :] * cd / 1e7
        okb = up & (den > 0) & (N >= MIN_BUY) & (N <= src) & (N <= src + 1e-9)
        nb = np.where(okb, src - N, NEG)
        v = dd * oo / 1e7
        gross = dd * (oo * 0.9998 / (1 + v / D)) / 1e7
        oks = dn & (flat | (dd * cd / 1e7 >= MIN_BUY))
        ns = np.where(oks, src + gross * 0.9996, NEG)
        nxt = np.maximum(nb, ns)
        nxt[idx, idx] = V
        back[i + 1] = np.argmax(nxt, 1)
        V = nxt[idx, back[i + 1]]
        del held
    cl, dl = c[-1], float(bars[-1]['c_depth'][0])
    fin = V + np.where(g > 0, g * (cl * 0.9998 / (1 + g * cl / 1e7 / dl)) / 1e7 * 0.9996, 0)
    j = int(np.argmax(fin))
    path = [0] * n
    for i in range(n - 1, 0, -1):
        path[i] = j
        j = int(back[i, j])
    path[0] = j
    return path, g, float(fin.max())


def fit(bars, path, g, snap):
    """Replay target levels on the exact account. path[i] = level held after bar i's open."""
    cash, qty, out = CAP, 0, []
    for i in range(1, len(bars)):
        if path[i] == path[i - 1]:
            continue
        k = i - 1                       # decision seq
        b, close = bars[i], int(bars[k]['c'])
        o = int(b['o'])
        tgt = int(g[path[i]])
        if path[i] > path[i - 1]:
            need = tgt - qty
            if need <= 0:
                continue
            lo, hi = MIN_BUY, CAP
            while lo < hi:
                m = (lo + hi) // 2
                if buy(m, o, b['o_depth'])[1] >= need:
                    hi = m
                else:
                    lo = m + 1
            amt = lo
            if amt > cash or (snap and path[i] == len(g) - 1):
                amt = cash
            if amt < MIN_BUY:
                sys.exit(f'refused buy at {k}: {amt}')
            # weight cap: held + amt <= equity
            if val(qty, close) + amt > cash + val(qty, close):
                sys.exit(f'max_weight at {k}')
            price, got = buy(amt, o, b['o_depth'])
            cash -= amt; qty += got
            out.append([k, 'b', amt, close])
        else:
            q = qty if path[i] == 0 else qty - tgt
            if q <= 0:
                continue
            if q != qty and val(q, close) < MIN_BUY:
                sys.exit(f'refused partial sell at {k}')
            price, pro = sell(q, o, b['o_depth'])
            cash += pro; qty -= q
            out.append([k, 's', q, close])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--kit', required=True)
    ap.add_argument('--step', type=float, default=1.0)
    ap.add_argument('--snap', action='store_true')
    ap.add_argument('--max-dollars', type=float, default=1080)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    bars = load(a.kit)
    path, g, est = dp(bars, a.step, a.max_dollars)
    sched = fit(bars, path, g, a.snap)
    json.dump({'step': a.step, 'snap': a.snap, 'first': [bars[0]['t'], bars[0]['o'], bars[0]['c']], 'est': est,
               'orders': sched}, open(a.out, 'w'), separators=(',', ':'))
    print(f'est {est - CAP:.0f} micro, orders {len(sched)}')


if __name__ == '__main__':
    main()
