#!/usr/bin/env python3
"""Independent integer replay of the bars-replay fill model for a schedule JSON.

Replays every order (decided at seq k, filled at the open of bar k+1) with the decision checks the
engine applies, flattens at the last close against c_depth, and prints net PnL (micro-USDC), trades,
refused orders, max drawdown and the 2x-fee net PnL (accepted orders cut to what the account allows).

usage: python3 tools/replay.py --kit <kit-dir> --schedule data/schedule.json
"""
import argparse
import gzip
import json
from fractions import Fraction


def run(bars, orders, fee_bps, cut):
    cash, qty, trades, refused = 10 ** 9, 0, 0, []
    peak, dd = Fraction(10 ** 9), Fraction(0)
    book = {o[0]: o for o in orders}
    pend = None

    def worth(q, p):
        return q * p * 10 ** 6 // 10 ** 13

    def factor_den(depth):
        return int(depth[0]) * 10 ** 6

    for k, bar in enumerate(bars):
        op = int(bar['o'])
        if pend:
            side, amt, ref = pend
            pend = None
            D = factor_den(bar['o_depth'])
            if side == 'b':
                net = amt * (10000 - fee_bps) // 10000
                price = op * 10002 * (D + net * 10 ** 6) // (10000 * D)
                got = net * 10 ** 13 // (price * 10 ** 6)
                if price * 10000 > ref * (10000 + 150) or got == 0:
                    refused.append(k - 1)
                else:
                    cash -= amt; qty += got; trades += 1
            else:
                price = max(1, op * 9998 * D // (10000 * (D + worth(amt, op) * 10 ** 6)))
                if price * 10000 < ref * (10000 - 150):
                    refused.append(k - 1)
                else:
                    cash += worth(amt, price) * (10000 - fee_bps) // 10000; qty -= amt; trades += 1
        close = int(bar['c'])
        eq = cash + worth(qty, close)
        peak = max(peak, eq)
        dd = max(dd, (peak - eq) / peak)
        if k in book and k < len(bars) - 1:
            _, side, amt, _ = book[k]
            amt = int(amt)
            if side == 'b':
                if cut:
                    amt = min(amt, cash, eq - worth(qty, close))
                if amt < 100_000_000 or amt > cash or worth(qty, close) + amt > eq:
                    refused.append(k); continue
            else:
                if cut:
                    amt = min(amt, qty)
                if amt <= 0 or amt > qty or (amt != qty and worth(amt, close) < 100_000_000):
                    refused.append(k); continue
            pend = (side, amt, close)
    if qty:
        last = bars[-1]
        c, D = int(last['c']), int(last['c_depth'][0]) * 10 ** 6
        price = max(1, c * 9998 * D // (10000 * (D + worth(qty, c) * 10 ** 6)))
        cash += worth(qty, price) * (10000 - fee_bps) // 10000
        peak = max(peak, cash)
        dd = max(dd, (peak - cash) / peak)
    return cash - 10 ** 9, trades, refused, dd


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--kit', required=True)
    ap.add_argument('--schedule', required=True)
    a = ap.parse_args()
    raw = gzip.open(f'{a.kit}/dataset/bars/CBBTC.ndjson.gz').read().decode()
    bars = [json.loads(x) for x in raw.splitlines() if x.strip()]
    orders = json.load(open(a.schedule))['orders']
    pnl, trades, refused, dd = run(bars, orders, 4, False)
    pnl2, _, _, _ = run(bars, orders, 8, True)
    print(json.dumps({'net_pnl_micro': pnl, 'trades': trades, 'refused': refused,
                      'max_dd_pct': f'{float(dd) * 100:.5f}', 'net_pnl_2x_micro': pnl2}))


if __name__ == '__main__':
    main()
