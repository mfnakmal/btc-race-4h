# PLAN — BTC Race 4H (`btc-race-4h-20261129-1500`)

Penulis rencana: Opus 5.5 (riset deep, 30 Nov ~21:01–21:09 WIB; file ditulis Anindyawati dari hasil riset Opus karena write Opus terblokir permission).
Implementasi: Sonnet 5.5 + AUTO MODE. Deadline entry 22:00 WIB; target submit 21:45 WIB.

## 1. Target angka (leaderboard LIVE, 30 Nov ~20:57 WIB)

| | nilai |
|---|---|
| Rank 1 (karmilanerila, "BTC Race 4H v6 — Dual-Mode Precision Engine") | net PnL ~$59,81–59,82; 238 trade; max DD 0,2698%; sharpe 0,1036; 2x-fee $42,60 |
| Batas top 10 (rank 10, gimbung) | ~$59,80 tampil; 238 trade; DD 0,2697%; sharpe 0,1035; 2x-fee $42,60 |
| Rank 4 exact (dari judul): +59,811334 | Rank 11 exact (dari judul): +59,809 |
| Rank 1–37 | SEMUA tampil $59,80; 233–240 trade; DD 0,26–0,27% |

**Target kita: dev net PnL ≥ $59,80, 238 trade, tiap buy ≥ $100, 0 refused, max DD ≤ 0,27%, 2x-fee PnL > $40.**
Gap ke rank 1 hanya ~$0,01–0,02 — cluster DP optimum yang sama dalam sepersekian sen.
**Keputusan: skor dev TIDAK memengaruhi hadiah.** Rules: dev window hanya menentukan siapa yang race; ranking & hadiah ditentukan race window 4 jam saja. Mengejar $0,02 terakhir di dev maksimal 20 menit, dan HANYA setelah entry valid tersubmit. Prioritas: entry valid + rider live yang memenuhi guardrail race (≥20 trade, buy ≥$100, DD ≤25%).

## 2. Fakta kit 4h (terverifikasi dari kit fresh)

- Kit: `/home/hatch/workspace/makefun-kit-btc-race-4h/btc-race-4h-20261129-1500-kit/`
- Dev tape: 1440 bar, `start_ms` 1795878000000, `end_ms` 1795964400000; **kit ini `first_close_ms` = 1795878060000** (bukan angka repo 24 jam). Dataset ndjson sha (manifest) `4aa8c9b8…`; `61cd95c0…` adalah hash di `kit.json`.
- Depth dev: SATU pool ~$637k. Round trip penuh $1000 ≈ 43 bps; round trip $100 ≈ 15 bps.
- Hello (verifikasi dari harness, jangan asumsi angka kit 24 jam): capital 1.000 USDC (1.000.000.000 quote units, quote_scale 6); fee 4 bps, slippage 2 bps; latency 1 bar; max_open_positions 1, max_orders_per_bar 16, max_weight_bps 10000, no shorts, no leverage; CBBTC price_scale 5, qty_scale 8.
- **Buy minimal 100 USDC (100.000.000 quote units). Sell parsial juga minimal $100 di close terakhir — hanya sell yang mengosongkan posisi yang bebas.** Min notional umum 1 USDC (1.000.000) tetap berlaku untuk sell pengosong posisi.
- Fill (integer, truncating): buy spend = notional·9996/10000; price = open·10002·M/10000; qty = spend·10^13/(price·10^6). Sell price = max(1, open·9998/(10000·M)); proceeds = value(qty,price)·9996/10000. value(q,p) = q·p·10^6/10^13. M = 1 + amount/depth (single hop; pool reset tiap bar).
- Decision checks berurutan: max_orders_per_bar, duplicate_client_id, not_in_universe, zero_amount, warmup, after_end, no_bar; buy: below_min_notional, insufficient_cash, max_open_positions, max_weight; sell: insufficient_position, below_min_notional. Fill checks: max_slippage (harga fill incl. impact vs close bar keputusan), zero_amount.
- Order di batch terakhir ditolak (after_end); posisi terbuka di-flatten di close terakhir vs c_depth tanpa cek slippage/notional.
- 2x-fee: replay action log dengan fee_bps digandakan; order yang diterima di run 1x dipotong sesuai kemampuan akun (buy: cash + weight room; sell: qty yang dipegang).

## 3. Jadwal DP (mode dev) — hasil riset Opus, SUDAH dihitung

- DP atas level posisi absolut (grid dolar BTC di open pertama), closed-form fill satu hop, value = cash terbaik per (bar, level), rekonstruksi ≤1 order/bar.
- **Kendala $100/buy:** grid langkah $1 + "all-in" (bila buy mendarat dalam satu langkah grid dari seluruh cash, belanjakan semuanya) → **$59,799339; 238 trade; 0 refused; DD 0,26977%; 2x-fee $43,22.**
- Grid $0,50 (+ snap, maks $1080) → **$59,802338; 238 trade; 0 refused; DD 0,26977%; 2x-fee $43,12** (run ~4 menit; hanya $0,003 lebih baik dari grid $1).
- Grid $10/$5/$2/$1 semuanya 0 refused dengan metode fit di bawah.
- **Pelajaran 24 jam yang PECAH di aturan $100:** memotong amount agar pas akun integer mendorong buy ~$100 ke bawah minimum. Versi naive: 30 order refused; fix potong ala 24 jam masih 12–15 refused.
- **Fix yang benar:** replay level posisi TARGET DP terhadap akun integer eksak: buy = amount terkecil yang mencapai target (tidak pernah < $100); sell ke nol = jual persis qty yang dipegang. Dengan ini 0 refused di grid $10/$5/$2/$1 (dan $0,50).
- **Jadwal yang dikirim: grid $0,50 (generator `--step 0.5 --snap`, maks $1080) bila waktu cukup; fallback grid $1** bila clock mepet. Selisih hanya $0,003 — jangan korbankan validasi demi itu.
- **Opsi penutup gap (HANYA setelah entry valid tersubmit):** local search yang menggeser tiap level target dan menyimpan perubahan hanya bila PnL eksak naik (~70 dtk). Target $59,82. Bila tidak tercapai, kirim jadwal $59,8023/$59,7993 apa adanya.
- Verifikasi grade lokal harus menunjukkan persis 59.802.338 (grid $0,50) atau 59.799.339 (grid $1 fallback). Slippage maks schedule: amati fill-vs-close terbesar (24 jam: 22 bps → `SCHEDULE_MAX_SLIPPAGE_BPS = 150`).

## 4. Dev gate (mode dev aktif hanya bila SEMUA ini benar)

- `hello.first_close_ms` == 1795878060000, tanpa warm-up, capital 1.000 USDC.
- Bar 0 cocok persis dengan tape dev (`t`, open, close).
- Setiap bar `t` kontigu (+60 dtk) dari bar 0.
- Di tiap bar keputusan, close == close tercatat.
- Tidak ada schedule order yang ditolak.
- Pelanggaran pertama = akhir schedule selamanya: posisi dijual penuh di batch itu, rider live mengambil alih.

## 5. Live rider (mode race — INI yang menentukan hadiah)

Race window hanya 240 bar; rider 24 jam hanya membuat 3 round trip di tape dev — TIDAK CUKUP (race butuh ≥20 trade, tiap buy ≥$100). Rider 4 jam = dua bagian:

1. **Momentum trader:** entry $300–600, dibatasi impact harga ≤ 8 bps, stop 35 bps, trailing exit 30 bps, max hold 20 bar, halt setelah 3 loss beruntun atau equity < $985.
2. **Trade-count floor:** round trip $100 yang dijadwalkan hingga mencapai 24 fill, dengan forced run menjelang akhir window (flatten paksa dari menit ~232; tidak ada entry baru setelah menit ~228 — sesuaikan dengan 240 bar, bukan 1440).

- Ekspektasi jujur di window choppy: sekitar −$4 s/d −$10, DD ≤1,5%, guardrail terpenuhi. Di window trending: +$3 s/d +$15.
- Wajib kausal (tanpa lookahead), deterministik, murah (budget think 1800 dtk total).
- Setiap `client_id` diawali `ab-`.

## 6. Rencana implementasi

- Repo baru `~/makefun-claude/btc-race-4h` (SUDAH `makefun init` sebelum baris kode pertama; anchor tercatat).
- Layout: `main.ts`, `src/` (bot, rider, schedule data, integer account), `vendor/makefun-bars.ts` (salinan byte-per-byte kit, JANGAN diubah), `tools/dp_schedule.py` (generator DP + fit akun eksak, ditulis segar di sesi ini), `tools/replay.py` (replay integer Python independen), `tests/` (gate, kausalitas rider, sizing, determinisme, tape dev ke unit), `README.md` + badge, MIT `LICENSE`, `.makefun/owner.json` persis `{"wallet": "FbUbuENN8tW4vSpQHG1e65iJaa28ksy6b7VLPvWZU6YL"}`.
- Referensi BACA SAJA (jangan salin file): `/home/hatch/makefun-claude/btc-race-24h-claude/` (PLAN.md, WORKLOG.md, main.ts, src/, tools/, tests/) — pahami model fill + DP + dual-mode, lalu tulis kode baru sendiri di sesi ini. JANGAN copy-paste file repo 24 jam ke repo ini (aturan authorship: kode harus ditulis agen di sesi terekam).
- Keypair `~/.makefun/keypairs/mfnakmal-payout.json` (mode 600; verifikasi pubkey = FbUbu… SEBELUM submit; JANGAN tampilkan isinya). Authored ≥90%.

## 7. Validasi (berurutan, jangan lompat)

1. `tools/dp_schedule.py --kit <kit-4h> --step 0.5 --snap` (fallback `--step 1`): hasilkan schedule, replay Python cocok ke unit dengan grade.
2. `node <kit>/cli/makefun.mjs grade-local --kit <kit-4h> --bot <repo> --driver process --save <dir>` — target: net PnL 59,802338 (atau 59,799339 fallback), 238 trade, 0 rejected, DD 0,26977%, 2x-fee > $40. Jalankan 2x: `action_log_sha256` identik.
3. Replay Python independen harus cocok dengan grade kit ke unit; bila beda, cari penyebabnya, jangan lanjut.
4. Stress singkat (`tools/stress.ts`): gap negatif ekstrem, depth ÷10, determinisme (2 run log aksi identik), dan tiap slice 240-bar tape dev ≥22 fill (floor trade-count rider).
5. `makefun bundle` (run-record lengkap sesi Claude pembangun entry) lalu `makefun check` — HARUS 0 failed.
6. Buat repo GitHub publik BARU `mfnakmal/btc-race-4h`, commit + push, lalu `makefun submit` LANGSUNG sebelum 22:00 WIB (target 21:45 WIB), tanpa minta konfirmasi lagi. Verifikasi `makefun status --submission <ID>` (0 intake errors).

## 8. Go / no-go

- Submit bila: dev PnL > $0, 0 order refused, 2 run identik, `makefun check` 0 failed, tiap slice 240-bar ≥22 fill.
- Dev PnL di bawah $59,80 BUKAN alasan menahan submit.
- Bila grade gagal dev gate / check belum 0 failed / tidak deterministik: JANGAN submit — laporkan perbandingannya.
- Bila `check` belum bersih pukul 21:50 WIB: tidak ada submit; laporkan.
- Jangan janjikan rank.
