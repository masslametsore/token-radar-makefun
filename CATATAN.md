# CATATAN — Entri token-radar-01 (model radar-2)

Dibangun 28 Nov 2026 mengikuti `../DESAIN.md` dengan setia. Folder ini adalah repo entri;
tidak ada GitHub/submisi yang disentuh. Semua angka di bawah adalah hasil run nyata di VM ini
(Node v24.22.1, snapshot dev kit `input/snapshot.json`, as_of 2026-11-14).

## Arsitektur

```
main.ts                  orkestrasi: parse snapshot -> buildRadar -> validasi boardIssue ->
                         tulis board.json + data.js -> salin dashboard/ & screenshots/ ->
                         tulis dossier.json TERAKHIR via vendor buildDossier (+ cek 1,5 MiB)
lib/model.ts             parseSnapshot, calibrate (kelipatan kategori), scoreProtocol,
                         buildBoard, generator farm plan 8 langkah, liveRows, boardIssue
vendor/makefun-board.ts  pustaka kit, byte-identik (sha256 9ca51b6e… sama dengan starter kit)
dashboard/               index.html (602 B) + app.css (11.717 B) + app.js (35.763 B) = 48.082 B
screenshots/             tepat 3 PNG 1440x900 (board, detail, terfilter)
LICENSE                  MIT dari kit/starter
.makefun/owner.json      {"wallet": "BKn5uNrWHiMGEb8Ad18okhgRmZgNZPvWjeJ9963mquko"}
```

Model nilai (persis DESAIN §b): `implied = TVL x MULT(kategori) x MOMENTUM x MATURITY x REACH`.
MULT = median rasio mcap/TVL protokol bertoken per kategori dari snapshot yang sama, rasio
diwinsorisasi ke [0,005; 3,0] sebelum agregasi, disusutkan ke median global dengan k=8, clamp
[0,02; 1,50]; kategori tanpa pembanding memakai median global. Nol nama/slug hardcoded.
Board = 40 watchlist + semua pre-token rankable lain (bukan CEX, nama tanpa penanda versi).

Farm plan: 8 langkah per baris dari generator template per kategori (±20 template + default
berparameter), gas per kelas chain (Ethereum/BNB-Tron/L2/Solana/Bitcoin/lainnya), modal
jenjang TVL ($50/$75/$100/$150/$250), jendela tahan dari umur (60/45/30 hari, tak diketahui 45).
Generator yang sama hidup di `dashboard/app.js`; halaman me-recompute implied value dan
menghasilkan farm plan dari data mentah baris, dan uji paritas menjaga keduanya identik.

Dashboard: tema gelap "radar scope" (kanvas #0a0e13, aksen fosfor #57e6a9, amber watchlist,
cincin scope CSS di header), tabel sortable (9 kolom), filter search/kategori/chain/watchlist-only,
tab Live token (24 protokol bertoken menurut mcap, tidak diperingkat), dialog detail per protokol
(statistik + rincian model yang direcompute + 8 langkah), panel model dengan tabel kalibrasi
per kategori. State filter/detail hidup di URL hash sehingga tiap screenshot dapat direproduksi.

## Hasil nyata pada snapshot dev

- Board: **289 baris** (40 watchlist + 249 early), 24 live disisihkan. Desain memperkirakan 288;
  selisih 1 berasal dari hitungan kategori CEX/versi pada analisa desain — pemilihan bersifat
  aturan, bukan daftar, jadi angka mengikuti data.
- Peringkat 1: steakhouse-financial, implied **$1.254.364.146** (TVL $2,754 M x MULT 0,4807) —
  sama dengan simulasi desain. Watchlist terendah di peringkat 131 (desain: 75 pada board 226
  baris versi simulasi; board kita lebih besar karena memuat semua rankable termasuk >= floor).
- Kalibrasi: median global **0,1689** (144 protokol bertoken bermcap). Contoh MULT: Lending
  0,1451 (n=15), Dexs 0,2694 (n=11), Yield 0,1390 (n=13), RWA 0,2250 (n=9), Derivatives 0,5675
  (n=2), Risk Curators 0,4807 (n=1), Prediction Market 0,4835. Liquid Staking 0,091 vs 0,089 di
  dokumen desain: selisih kecil karena desain menghitung median sebelum winsorisasi pada
  simulasinya; implementasi mengikuti teks normatif desain (winsorisasi sebelum agregasi).
- board.json 627.966 byte (< 8 MiB); data.js 114.976 byte (di luar dashboard/, tak terbatas 64 KB).
- Farm steps: semua baris tepat 8 langkah, panjang string 130–327 char (gate: 20–600).

## Keputusan implementasi vs desain

1. **Screenshot 223–269 KB/file** (263.823 / 223.232 / 269.394), di bawah rentang target desain
   300–330 KB. Itu target anggaran, bukan syarat gate: gate hanya membatasi <= 512 KiB per file
   dan dossier <= 1,5 MiB. PNG bersifat lossless sehingga keterbacaan juri penuh, dan dossier
   akhir **1.058.916 byte** menyisakan margin 513.948 byte di bawah cap — lebih aman daripada
   mengejar ukuran file. Diambil dari render lokal dashboard final (Puppeteer + Chrome for
   Testing, viewport 1440x900): board penuh, detail steakhouse-financial (peringkat 1), dan
   tampilan terfilter kategori Risk Curators + watchlist-only (12 baris) — semua state via hash.
2. **WBTC & Binance staked ETH tampil sebagai baris early** (peringkat 6–7). Ini konsekuensi
   yang disadari desain §b.2: keduanya tercatat tanpa token pada 10 field snapshot dan aturan
   pemilihan desain (bukan CEX, bukan nama berversi) memasukkannya; produk wrapped/staked memang
   tidak dapat dideteksi dari 10 field di luar watchlist rumah. Dashboard menyatakannya terbuka
   di panel model ("records no token", catatan keterbatasan wrapped/staked). Tidak diubah agar
   tetap setia pada desain yang disetujui.
3. `boardIssue` diperluas dari starter: memeriksa juga batas 100–4.000 baris, slug unik dan
   dikenal snapshot, dan kelengkapan jejak audit model per baris.
4. Perbaikan kecil selama pembangunan (tercatat sebagai revisi): app.js membersihkan dialog
   basi saat render ulang tanpa parameter detail, dan tiga string generator diselaraskan
   apostrofnya dengan model.ts demi paritas byte.

## Verifikasi (semua dijalankan, angka nyata)

- **Deterministik**: dua run penuh dibandingkan rekursif — semua file byte-identik
  (board.json sha256 abb13bc9…, dossier.json 73d75e5e…).
- **Runtime 1-CPU** (taskset -c 0, 3x): 514 / 575 / 523 ms per run — jauh di bawah batas 120 dtk.
- **Uji paritas** (`../work/parity.mjs`, vm): farm_steps app.js == board.json untuk **289/289**
  baris; implied value recompute halaman == board untuk **289/289** baris. 0 mismatch.
- **Gate lokal 7/7 LULUS** (`../work/gate.mjs`, pemeriksa independen dari RULES/competition.yaml):
  dashboard_files (3 file, 48.082 byte, nol URL berbahaya — bahkan nol string "http" sama sekali
  di dashboard/), board_file (289 baris, 627.966 byte), sorted_by_value, coverage 40/40,
  farm_steps, screenshots (3 PNG 1440x900, semua <= 512 KiB), dossier_matches (dossier dibangun
  ulang dari folder output dengan buildDossier vendor: **byte-identik**, 1.058.916 <= 1.572.864).
- **CLI resmi kit** (`makefun check --kit … --repo entry --worktree`): PASS competition_open,
  snapshot (11 file repo, 862.945 byte), license_osi (MIT), entrypoint (main.ts node22).
  `grade-local` tidak dapat menilai lokal untuk program/v1 (scorer tidak diterbitkan di kit;
  penilaian adalah milik server) — gate lokal di atas adalah verifikasi terkuat yang tersedia.

## Langkah tersisa (di luar pembangunan ini)

1. **Transkrip**: `check` resmi melaporkan FAIL `transcripts_present` — memang belum dibundel.
   Bundel sesi agen yang membangun entri ini dengan CLI kit (`makefun bundle --repo …`) pada
   tahap submisi, pola yang sama seperti bounty news-image; cek transcript gate lain berstatus
   skip sampai bundel ada.
2. Buat repo GitHub publik dari folder ini (dibuat setelah pembukaan kompetisi — syarat
   repo_created_after_open), commit termasuk `.makefun/owner.json` yang sudah ada, lalu submit
   commit-nya sebelum **2026-12-14T10:00:00Z** dan tanda tangani dengan wallet Alya.
3. Setelah submisi pertama dinilai server (dev rating vs dashboard rumah), putuskan iterasi
   berikutnya berdasarkan kriteria yang lemah — kuota 10 submisi total, entri berlaku adalah
   submisi terakhir ber-receipt, jadi jangan membakar submisi untuk perubahan kosmetik.
