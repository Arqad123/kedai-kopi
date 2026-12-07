require('dotenv').config();
const express = require('express');
const os = require('os');
const menu = require('./data/menu.json');
const { simpan, daftar, ambil, BUCKET } = require('./lib/storage');

const app = express();
require('./lib/auth')(app, { brand: 'Kedai Kopi Tepi Kanal', warna: '#7c4a1e', slogan: 'Kopi lokal Toraja dan Kalosi, diseduh pelan-pelan.', loginBg: '', aksi: {'/simpan':'Menyimpan transaksi'} });
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname + '/public'));
const PORT = process.env.KASIR_PORT || 3003;
const HOST = process.env.KASIR_HOST || '0.0.0.0';
const REPLIKA = os.hostname();
const rp = n => 'Rp ' + Number(n).toLocaleString('id-ID');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function halaman(isi, aktif, pesan = '') {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Kedai Kopi Tepi Kanal</title><link rel="stylesheet" href="/style.css"></head><body>
  <div class="bar"><div><b>Kedai Kopi Tepi Kanal</b> &middot; Kasir <code>${esc(REPLIKA)}</code></div>
  <nav><a href="/" class="${aktif === 'baru' ? 'on' : ''}">Pesanan</a><a href="/riwayat" class="${aktif === 'riwayat' ? 'on' : ''}">Riwayat</a></nav></div>
  ${aktif === 'baru' ? `<section class="hero"><div class="hin"><div><h2>Ngopi di Tepi Kanal</h2><p>Kopi lokal Toraja dan Kalosi, diseduh pelan-pelan.</p><div class="chips"><span>Buka 10.00&ndash;24.00</span><span>WiFi gratis</span><span>Live music Sabtu</span></div></div><svg viewBox="0 0 150 150"><path d="M25 45h85v45a40 40 0 0 1-40 40h-5a40 40 0 0 1-40-40z"/><path d="M110 55h10a18 18 0 0 1 0 36h-12" fill="none" stroke="#fff" stroke-width="8"/><path d="M50 15c-8 10 8 14 0 24M75 15c-8 10 8 14 0 24" stroke="#fff" stroke-width="5" fill="none"/></svg></div></section>` : ''}${pesan}${isi}</body></html>`;
}

app.get('/', (req, res) => {
  const kartu = menu.map(p => `<div class="item" data-harga="${p.harga}" data-nama="${esc(p.nama)}">
    <span class="kode">${p.kode}</span><span class="nm">${esc(p.nama)}</span><span class="hg">${rp(p.harga)}</span>
    <div class="qty"><button type="button" data-d="-1">&minus;</button><input name="q_${p.kode}" value="0" inputmode="numeric"><button type="button" data-d="1">+</button></div></div>`).join('');
  const pesan = req.query.id ? `<div class="msg">Tersimpan &mdash; <a href="/nota/${esc(req.query.id)}">lihat nota ${esc(req.query.id)}</a></div>` : '';
  res.send(halaman(`<form method="post" action="/simpan"><div class="wrap"><div class="grid">${kartu}</div>
    <div class="receipt"><h2>KEDAI KOPI TEPI KANAL</h2><div class="c">Jl. Penghibur, Losari</div><hr>
    <label>Nama (dipanggil barista)<input name="pelanggan" required></label><hr>
    <div id="isi"></div><hr><div class="l tot"><span>TOTAL</span><span id="total">Rp 0</span></div><hr>
    <button>BAYAR</button></div></div></form><script src="/kasir.js"></script>`, 'baru', pesan));
});

app.post('/simpan', async (req, res) => {
  const item = menu.map(p => ({ ...p, qty: parseInt(req.body['q_' + p.kode] || 0, 10) })).filter(p => p.qty > 0);
  if (!item.length) return res.status(400).send(halaman('<div class="msg err">Belum ada item dipilih. <a href="/">Kembali</a></div>', 'baru'));
  const id = 'KOPI-' + Date.now();
  const nota = { id, waktu: new Date().toISOString(), replika: REPLIKA, pelanggan: req.body.pelanggan, item, total: item.reduce((t, p) => t + p.harga * p.qty, 0) };
  try {
    await simpan(`nota/${id}.json`, JSON.stringify(nota, null, 2), 'application/json');
    res.redirect('/?id=' + id);
  } catch (e) {
    res.status(500).send(halaman(`<div class="msg err">Nota gagal disimpan ke arsip (${esc(BUCKET)}). ${esc(e.name || '')}: ${esc(e.message)}</div>`, 'baru'));
  }
});

app.get('/riwayat', async (req, res) => {
  try {
    const objek = await daftar('nota/');
    const baris = objek.slice(0, 50).map(o => { const id = o.Key.slice(5, -5);
      return `<tr><td><a href="/nota/${id}">${id}</a></td><td>${new Date(o.LastModified).toLocaleString('id-ID')}</td></tr>`; }).join('')
      || '<tr><td colspan="2">Belum ada transaksi.</td></tr>';
    res.send(halaman(`<div class="page"><h3>Riwayat &middot; ${objek.length} transaksi</h3><table><tr><th>No. Nota</th><th>Waktu</th></tr>${baris}</table></div>`, 'riwayat'));
  } catch (e) {
    res.status(500).send(halaman(`<div class="msg err">Arsip tidak dapat dibaca. ${esc(e.name || '')}: ${esc(e.message)}</div>`, 'riwayat'));
  }
});

app.get('/nota/:id', async (req, res) => {
  try {
    const o = await ambil(`nota/${req.params.id}.json`);
    const s = JSON.parse(await o.Body.transformToString());
    const b = s.item.map(i => `<div class="l"><span>${i.qty} x ${esc(i.nama)}</span><span>${rp(i.harga * i.qty)}</span></div>`).join('');
    res.send(halaman(`<div class="page" style="max-width:380px"><div class="receipt"><h2>KEDAI KOPI TEPI KANAL</h2>
      <div class="c">${esc(s.id)}<br>${new Date(s.waktu).toLocaleString('id-ID')}<br>Nama (dipanggil barista): ${esc(s.pelanggan)}<br>Dilayani: ${esc(s.replika)}</div><hr>
      ${b}<hr><div class="l tot"><span>TOTAL</span><span>${rp(s.total)}</span></div><hr><div class="c">Terima kasih, sampai ketemu lagi</div></div>
      <p><a href="/riwayat">&larr; Riwayat</a></p></div>`, 'riwayat'));
  } catch (e) { res.status(404).send(halaman('<div class="msg err">Nota tidak ditemukan.</div>', 'riwayat')); }
});

app.get('/health', (req, res) => res.json({ status: 'ok', replika: REPLIKA }));
app.listen(PORT, HOST, () => console.log(`Kedai Kopi Tepi Kanal berjalan di http://${HOST}:${PORT}`));
