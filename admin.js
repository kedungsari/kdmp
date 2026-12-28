/* =====================================================================
   admin.js — pengaturan & penjaga login bersama untuk semua halaman admin
   KDMP Kalurahan Kedungsari

   Kata sandi (admin utama atau agen) hanya diisi SEKALI, di dashboard.html. Tokennya disimpan di
   sessionStorage dan dipakai semua halaman.

   SESI OTOMATIS BERAKHIR (harus masuk lagi) bila:
   - tidak ada aktivitas (klik/ketik/geser) selama IDLE_MS (15 menit), atau
   - halaman ditutup lalu dibuka lagi setelah lebih dari GRACE_MS (2 menit).
     Ini menutup celah di HP/browser yang memulihkan tab lama: sesi lama
     tidak ikut terbuka. Tombol "Keluar" tetap langsung mengakhiri sesi.

   CARA MEMBUAT HALAMAN ADMIN BARU
   1. Di <head>/<body> halaman baru, muat file ini:
        <script src="admin.js"></script>
   2. Di script halaman:
        if (Admin.guard()) {            // false = sedang dialihkan ke dashboard
          Admin.get({action:'laporan'}).then(d => { ... });
          Admin.post({action:'setMedia', ...});
        }
   3. Tambahkan satu baris di daftar LINKS pada dashboard.html.
   Token otomatis ditambahkan ke setiap permintaan. Bila server menolak
   token, pengguna dialihkan kembali ke dashboard untuk login ulang.
   Catatan: gerbang ini hanya kenyamanan; keamanan sebenarnya ada di Apps Script
   yang memeriksa token pada setiap permintaan data.
   ===================================================================== */
(function () {
  'use strict';
  var API_URL = 'https://script.google.com/macros/s/AKfycbz65v3UD2wCqF22Ur8tRshR89Gil3Oue9hUZFxjM4toW06h3oM17xrD_Cx--oXMJ2Xb/exec';
  var KEY = 'kdmp_admin_token';
  var K_ACT = 'kdmp_admin_act';     // waktu aktivitas terakhir pengguna
  var K_BEAT = 'kdmp_admin_beat';   // waktu terakhir halaman admin masih terbuka
  var K_ROLE = 'kdmp_admin_role';   // peran hasil pemeriksaan server: admin utama / agen
  var K_EXP = 'kdmp_admin_exp';     // penanda: sesi baru saja berakhir (untuk pesan di dashboard)
  var IDLE_MS = 15 * 60 * 1000;     // tanpa aktivitas selama ini = keluar otomatis
  var GRACE_MS = 2 * 60 * 1000;     // halaman tertutup lebih lama dari ini = harus masuk lagi

  function sget(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sput(k, v) { try { sessionStorage.setItem(k, String(v)); } catch (e) {} }
  function sdel(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  function num(k) { return Number(sget(k)) || 0; }

  function clear() { sdel(KEY); sdel(K_ACT); sdel(K_BEAT); sdel(K_ROLE); }
  function role() { try { return JSON.parse(sget(K_ROLE) || '{}') || {}; } catch (e) { return {}; } }
  function setRole(o) { sput(K_ROLE, JSON.stringify(o || {})); }
  function rawToken() { return sget(KEY) || ''; }
  function expire() {            // sesi habis: hapus token lalu kembali ke halaman masuk
    clear(); sput(K_EXP, '1');
    toDashboard(true);
  }
  // Kurir bekerja di lapangan (layar sering tidak disentuh), jadi batas menganggurnya lebih panjang.
  function idleMs() { return role().peran === 'kurir' ? 4 * 60 * 60 * 1000 : IDLE_MS; }
  function token() {
    var t = rawToken();
    if (t && Date.now() - num(K_ACT) > idleMs()) { expire(); return ''; }
    return t;
  }
  function setToken(t) {
    try { localStorage.setItem('kdmp_notrack', '1'); } catch (e) {}   // perangkat pengelola tidak dihitung sebagai pengunjung toko
    sput(KEY, t);
    var n = Date.now(); sput(K_ACT, n); sput(K_BEAT, n);
    startTracking();
  }
  function consumeExpired() { var v = sget(K_EXP) === '1'; sdel(K_EXP); return v; }

  /* ---- Pelacak aktivitas ---- */
  var tracking = false, lastTouch = 0;
  function touch() {
    var n = Date.now();
    if (n - lastTouch < 3000 || !rawToken()) return;
    lastTouch = n; sput(K_ACT, n); sput(K_BEAT, n);
  }
  function tick() {
    if (!rawToken()) return;
    var n = Date.now();
    if (n - num(K_ACT) > idleMs()) { expire(); return; }
    sput(K_BEAT, n);
  }
  function startTracking() {
    if (tracking) return;
    tracking = true;
    ['pointerdown', 'keydown', 'touchstart', 'mousemove'].forEach(function (ev) {
      document.addEventListener(ev, touch, { passive: true });
    });
    window.addEventListener('scroll', touch, { passive: true, capture: true });
    setInterval(tick, 15000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
    window.addEventListener('pagehide', function () { if (rawToken()) sput(K_BEAT, Date.now()); });
  }
  // Saat halaman dimuat: sesi lama yang sudah lewat batas tidak dipakai lagi
  (function init() {
    if (!rawToken()) return;
    var n = Date.now();
    if (n - num(K_ACT) > idleMs() || n - num(K_BEAT) > (role().peran === 'kurir' ? 30 * 60 * 1000 : GRACE_MS)) { clear(); sput(K_EXP, '1'); return; }
    sput(K_ACT, n); sput(K_BEAT, n);
    startTracking();
  })();

  function currentFile() {
    var f = (location.pathname.split('/').pop() || '');
    return /^[A-Za-z0-9_-]+\.html$/.test(f) ? f : '';
  }
  function toDashboard(withNext) {
    var f = withNext ? currentFile() : '';
    location.replace('dashboard.html' + (f && f !== 'dashboard.html' ? '?next=' + encodeURIComponent(f) : ''));
  }
  function guard() {
    if (token()) return true;
    toDashboard(true);
    return false;
  }
  // Keluar: sesi di server ikut dihapus (bukan hanya dilupakan browser)
  function keluarServer() {
    var tk = rawToken();
    if (tk && /^s_[0-9a-f]{40}$/.test(tk)) { try { fetch(API_URL, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'keluar', token: tk }) }).catch(function () {}); } catch (e) {} }
  }
  // Buka WhatsApp. Di HP langsung ke aplikasi (tanpa halaman perantara api.whatsapp.com); halaman web hanya cadangan.
  function bukaWA(no, teks) {
    teks = teks || '';
    var web = 'https://wa.me/' + no + (teks ? '?text=' + encodeURIComponent(teks) : '');
    if (!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) { var w = window.open(web, '_blank', 'noopener'); if (!w) location.href = web; return; }
    var pergi = false, h = function () { if (document.hidden) pergi = true; };
    document.addEventListener('visibilitychange', h);
    location.href = 'whatsapp://send?phone=' + no + '&text=' + encodeURIComponent(teks);
    setTimeout(function () { document.removeEventListener('visibilitychange', h); if (!pergi && !document.hidden) location.href = web; }, 2500);
  }
  function logout() { keluarServer(); clear(); location.replace('dashboard.html'); }
  // Halaman kurir: hanya untuk akun kurir. Peran diperiksa ulang ke server.
  function guardKurir() {
    if (!guard()) return false;
    var r = role();
    if (r.peran && r.peran !== 'kurir') { location.replace('dashboard.html'); return false; }
    get({ action: 'cek' }, { stay: true }).then(function (d) {
      simpanPeran(d);
      if (d.peran !== 'kurir') location.replace('dashboard.html');
    }).catch(function (e) { if (e && e.auth) toDashboard(true); });
    return true;
  }
  function simpanPeran(d) { setRole({ peran: d.peran, kode: d.kode, nama: d.nama, bolehHapus: d.bolehHapus, izin: d.izin || [], sandiLemah: d.sandiLemah === true }); }
  // Peran DIPERIKSA ULANG ke server (bukan hanya percaya data di browser), jadi sesi yang diakali tetap terpental.
  // guardIzin('foto'|'data'|'pengaturan'|'pesanan'|'target'): owner selalu boleh; admin pembantu bila punya izin itu; agen hanya 'pesanan' (dan 'target' bila diberi izin melihat target).
  // guardOwner(): khusus admin utama.
  function guardIzin(izin) {
    if (!guard()) return false;
    var r = role();
    if (r.peran === 'kurir') { location.replace('kurir.html'); return false; }
    if (r.peran === 'agen' && izin !== 'pesanan' && !(izin === 'target' && (r.izin || []).indexOf('target') !== -1)) { location.replace('dashboard.html'); return false; }
    if (r.peran === 'admin' && izin && (r.izin || []).indexOf(izin) === -1) { location.replace('dashboard.html'); return false; }
    get({ action: 'cek' }, { stay: true }).then(function (d) {
      simpanPeran(d);
      var ok = d.peran === 'owner' || (d.peran === 'agen' && izin === 'pesanan') || (izin && (d.izin || []).indexOf(izin) !== -1);
      if (!ok) location.replace('dashboard.html');
    }).catch(function (e) { if (e && e.auth) toDashboard(true); });
    return true;
  }
  function guardOwner() {
    if (!guard()) return false;
    if (role().peran && role().peran !== 'owner') { location.replace('dashboard.html'); return false; }
    get({ action: 'cek' }, { stay: true }).then(function (d) {
      simpanPeran(d);
      if (d.peran !== 'owner') location.replace('dashboard.html');
    }).catch(function (e) { if (e && e.auth) toDashboard(true); });
    return true;
  }

  function isAuthFail(d) {
    return d && d.ok === false && (d.code === 'AUTH' || d.error === 'Kata sandi salah.');
  }
  function handle(d, opt) {
    if (d && d.needAktivasi) {   // lisensi belum aktif: arahkan ke halaman aktivasi
      location.replace('setupDeploy.html');
      throw new Error(d.error || 'Sistem belum diaktifkan.');
    }
    if (isAuthFail(d)) {
      clear();
      if (!(opt && opt.stay)) toDashboard(true);
      var e = new Error(d.error || 'Kata sandi salah.'); e.auth = true; throw e;
    }
    if (d && d.ok === false && d.code === 'FORBID') {
      var f = new Error(d.error || 'Anda tidak punya akses ke fitur ini.'); f.forbid = true; throw f;
    }
    if (!d || (d.ok === undefined && !d.error)) {
      throw new Error('Respons server tidak dikenali. Pastikan Code.gs sudah di-deploy ulang (Manage deployments → New version).');
    }
    if (d.ok === false) throw new Error(d.error || 'Permintaan gagal.');
    return d;
  }
  function parse(r) {
    if (!r.ok) throw new Error('Server error (' + r.status + ')');
    return r.text().then(function (t) {
      try { return JSON.parse(t); } catch (e) { throw new Error('Respons server bukan JSON. Periksa URL Web App dan izin akses ("Anyone").'); }
    });
  }

  function get(params, opt) {
    // Pembacaan admin dikirim lewat POST (kata sandi di badan permintaan, bukan di alamat URL yang bisa tersimpan di riwayat/log)
    var tk = token();
    // Permintaan baca diberi batas waktu agar layar tidak menggantung selamanya bila server lambat (aman diulang)
    var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, 40000) : null;
    var init = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'baca', token: tk, params: params || {} }) };
    if (ctl) init.signal = ctl.signal;
    return fetch(API_URL, init)
      .then(parse)
      .then(function (d) { if (t) clearTimeout(t); return handle(d, opt); }, function (e) {
        if (t) clearTimeout(t);
        if (e && e.name === 'AbortError') throw new Error('Server terlalu lama menjawab. Periksa koneksi internet lalu coba lagi.');
        throw e;
      });
  }
  function post(body, opt) {
    var b = Object.assign({}, body || {}, { token: token() });
    return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(b) })
      .then(parse).then(function (d) { return handle(d, opt); });
  }

  function hidup() { if (rawToken()) { var n = Date.now(); sput(K_ACT, n); sput(K_BEAT, n); } }   // dipanggil halaman kurir tiap kali berhasil mengirim posisi
  window.Admin = { bukaWA: bukaWA, keluarServer: keluarServer, hidup: hidup, API_URL: API_URL, token: token, setToken: setToken, clear: clear, guard: guard, guardOwner: guardOwner, guardIzin: guardIzin, guardKurir: guardKurir, simpanPeran: simpanPeran, logout: logout, get: get, post: post, consumeExpired: consumeExpired, role: role, setRole: setRole };
})();
