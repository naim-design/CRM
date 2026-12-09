/* TikTok Live — rekod sesi live & dashboard prestasi (koleksi Firestore: tiktokLive) */
(() => {
  'use strict';
  const view = document.getElementById('view-tiktoklive');
  if (!view) return;
  const $ = id => document.getElementById('ttl-' + id);
  const COL = 'tiktokLive', TYPE = 'tiktokLiveV1';
  const PRODUCTS = ['Jus Mamariam', 'Susu YGROW Formula', 'Love Hormom', 'Enerjack', 'Susu Mamariam', 'Jus Mamariam Jar/Sachet', 'Lain-lain'];
  const PC = { 'Jus Mamariam': '#008f79', 'Susu YGROW Formula': '#d97706', 'Love Hormom': '#b0479a', 'Enerjack': '#3d5a80', 'Susu Mamariam': '#8b5e34', 'Jus Mamariam Jar/Sachet': '#0f766e', 'Lain-lain': '#6b7f8a' };
  const SLOTS = [['Pagi', 6, 12], ['Tengah hari', 12, 15], ['Petang', 15, 19], ['Malam', 19, 23], ['Lewat malam', 23, 30]];
  const DAYS = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
  const MN = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
  let pSel = new Set(), rows = [], unsub = null, loadError = '', range = 'month', from = '', to = '', lastSync = null, editing = null;

  const esc = v => String(v ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => ymd(new Date());
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
  const fd = s => { if (!s) return '—'; const d = new Date(s + 'T00:00:00'); return d.getDate() + ' ' + MN[d.getMonth()] + (s.slice(0, 4) !== today().slice(0, 4) ? ' ' + s.slice(2, 4) : ''); };
  const rm = n => 'RM' + Math.round(n || 0).toLocaleString('ms-MY');
  const rm2 = n => 'RM' + (n || 0).toLocaleString('ms-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = n => Math.round(n || 0).toLocaleString('ms-MY');
  const mins = t => { const [h, m] = String(t || '').split(':').map(Number); return isFinite(h) && isFinite(m) ? h * 60 + m : null; };
  const dur = r => { const a = mins(r.start), b = mins(r.end); if (a == null || b == null) return 0; let d = b - a; if (d <= 0) d += 1440; return d; };
  const hrs = m => { const h = Math.floor(m / 60), mm = m % 60; return h ? h + 'j' + (mm ? ' ' + mm + 'm' : '') : mm + 'm'; };
  const roas = (s, c) => c > 0 ? s / c : 0;
  const slotOf = t => { let h = Math.floor((mins(t) ?? 0) / 60); if (h < 6) h += 24; const s = SLOTS.find(([, a, b]) => h >= a && h < b); return s ? s[0] : 'Lewat malam'; };
  const toast2 = (m, e) => (typeof window.toast === 'function' ? window.toast(m, e) : console.log(m));

  function periodRows() {
    const t = today(); let a = '', b = t;
    if (range === 'month') a = t.slice(0, 8) + '01';
    else if (range === 'last') { const d = new Date(t.slice(0, 8) + '01T00:00:00'); d.setMonth(d.getMonth() - 1); a = ymd(d); b = addDays(t.slice(0, 8) + '01', -1); }
    else if (range === '7') a = addDays(t, -6);
    else if (range === '30') a = addDays(t, -29);
    else if (range === 'custom') { a = from; b = to || t; }
    else a = '';
    return rows.filter(r => (!a || r.date >= a) && (!b || r.date <= b) && pOk(r));
  }
  function pOk(r) { return !pSel.size || (r.products || []).some(p => pSel.has(p)); }
  function renderPF() {
    const used = PRODUCTS.filter(p => rows.some(r => (r.products || []).includes(p)));
    const list = used.length ? used : PRODUCTS;
    $('pf').innerHTML = '<span class="lbl">Produk:</span><button type="button" data-pf="" class="' + (!pSel.size ? 'on' : '') + '">Semua</button>' + list.map(p => '<button type="button" data-pf="' + esc(p) + '" class="' + (pSel.has(p) ? 'on' : '') + '" style="--c:' + (PC[p] || '#6b7f8a') + '"><i></i>' + esc(p) + '</button>').join('');
    $('pf-note').hidden = !pSel.size;
  }
  function prevRows() {
    const t = today();
    if (range === 'month') { const d = new Date(t.slice(0, 8) + '01T00:00:00'); d.setMonth(d.getMonth() - 1); const a = ymd(d), b = addDays(a, new Date(t).getDate() - 1); return rows.filter(r => r.date >= a && r.date <= b && pOk(r)); }
    if (range === '7' || range === '30') { const n = +range, a = addDays(t, -2 * n + 1), b = addDays(t, -n); return rows.filter(r => r.date >= a && r.date <= b && pOk(r)); }
    return null;
  }
  const sum = (list, k) => list.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  function agg(list) {
    const m = list.reduce((s, r) => s + dur(r), 0), sales = sum(list, 'sales'), cost = sum(list, 'cost'), views = sum(list, 'viewers'), atc = sum(list, 'atc'), orders = sum(list, 'orders');
    return { n: list.length, m, sales, cost, views, atc, orders, roas: roas(sales, cost), perH: m ? sales / (m / 60) : 0, conv: views ? orders / views * 100 : 0, atcRate: views ? atc / views * 100 : 0 };
  }
  const delta = (cur, prev) => { if (prev == null || !isFinite(prev) || prev === 0) return ''; const p = (cur - prev) / Math.abs(prev) * 100; return '<span class="spl-d ' + (p >= 0 ? 'up' : 'down') + '">' + (p >= 0 ? '▲' : '▼') + ' ' + Math.abs(p).toFixed(0) + '%</span>'; };

  function render() {
    renderPF();
    const list = periodRows().sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
    const A = agg(list), P = prevRows() ? agg(prevRows()) : null;
    // hero
    $('h-sales').textContent = rm(A.sales);
    $('h-roas').textContent = A.cost ? A.roas.toFixed(2) + 'x' : '—';
    $('h-sub').textContent = A.n + ' sesi · ' + hrs(A.m) + ' live · ' + num(A.orders) + ' order';
    $('updated').textContent = lastSync ? 'dikemas kini ' + lastSync.toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' }) : 'menunggu data…';
    $('period').textContent = ({ month: 'Bulan ini', last: 'Bulan lepas', '7': '7 hari terakhir', '30': '30 hari terakhir', all: 'Semua masa', custom: (from ? fd(from) : '…') + ' – ' + (to ? fd(to) : 'hari ini') })[range];
    // KPIs
    const K = [
      ['Sales', rm(A.sales), P && delta(A.sales, P.sales), '#008f79', 'Jumlah jualan'],
      ['Kos', rm(A.cost), P && delta(A.cost, P.cost), '#e11d48', 'Kos iklan / promosi'],
      ['ROAS', A.cost ? A.roas.toFixed(2) + 'x' : '—', P && delta(A.roas, P.roas), '#4f46e5', 'Sales ÷ Kos'],
      ['Jam live', hrs(A.m), P && delta(A.m, P.m), '#0891b2', A.n + ' sesi'],
      ['Add to Cart', num(A.atc), P && delta(A.atc, P.atc), '#d97706', A.atcRate.toFixed(1) + '% daripada penonton'],
      ['Order', num(A.orders), P && delta(A.orders, P.orders), '#7c3aed', 'Conversion ' + A.conv.toFixed(2) + '%'],
      ['Penonton', num(A.views), P && delta(A.views, P.views), '#2563eb', 'Jumlah penonton'],
      ['Sales / jam', rm(A.perH), P && delta(A.perH, P.perH), '#16935b', 'Purata jualan sejam live']
    ];
    $('kpis').innerHTML = K.map(([l, v, d, c, s]) => '<div class="spl-kpi" style="--k:' + c + '"><div class="lb">' + l + '</div><div class="vl"><strong>' + v + '</strong>' + (d || '') + '</div><small>' + esc(s) + '</small></div>').join('');
    renderChart(list);
    renderSlots(list);
    renderHosts(list);
    renderProducts(list);
    renderTable(list);
    $('empty-note').hidden = !!list.length || !!loadError;
    $('err').textContent = loadError; $('err').hidden = !loadError;
  }

  function renderChart(list) {
    const by = new Map();
    list.forEach(r => { const o = by.get(r.date) || { s: 0, c: 0 }; o.s += +r.sales || 0; o.c += +r.cost || 0; by.set(r.date, o); });
    const days = [...by.keys()].sort();
    const svg = $('chart'), W = svg.clientWidth || 800, H = svg.clientHeight || 260;
    if (!days.length) { svg.innerHTML = '<text x="' + W / 2 + '" y="' + H / 2 + '" text-anchor="middle" class="spl-ax">Tiada sesi dalam tempoh ini</text>'; return; }
    const pl = 52, pr = 14, pt = 16, pb = 30, iw = W - pl - pr, ih = H - pt - pb;
    const mx = Math.max(1, ...days.map(d => Math.max(by.get(d).s, by.get(d).c)));
    const step = Math.pow(10, Math.floor(Math.log10(mx))), top = Math.ceil(mx / step) * step;
    const bw = Math.max(4, Math.min(34, iw / days.length * 0.55)), x = i => pl + (i + 0.5) * iw / days.length, y = v => pt + ih - v / top * ih;
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = top * i / 4, yy = y(v); g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + yy + '" y2="' + yy + '" class="spl-grid"/><text x="' + (pl - 8) + '" y="' + (yy + 4) + '" text-anchor="end" class="spl-ax">' + (v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : Math.round(v)) + '</text>'; }
    const every = Math.ceil(days.length / Math.max(1, Math.floor(iw / 56)));
    days.forEach((d, i) => {
      const o = by.get(d), r = o.c ? (o.s / o.c).toFixed(2) + 'x' : '—';
      g += '<rect x="' + (x(i) - bw / 2) + '" y="' + y(o.s) + '" width="' + bw + '" height="' + Math.max(0, pt + ih - y(o.s)) + '" rx="4" class="spl-bar"><title>' + fd(d) + ' · Sales ' + rm(o.s) + ' · Kos ' + rm(o.c) + ' · ROAS ' + r + '</title></rect>';
      if (i % every === 0) g += '<text x="' + x(i) + '" y="' + (H - 9) + '" text-anchor="middle" class="spl-ax">' + fd(d) + '</text>';
    });
    g += '<polyline fill="none" class="spl-line" points="' + days.map((d, i) => x(i) + ',' + y(by.get(d).c)).join(' ') + '"/>';
    days.forEach((d, i) => { g += '<circle cx="' + x(i) + '" cy="' + y(by.get(d).c) + '" r="3.5" class="spl-dot"/>'; });
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.innerHTML = g;
  }

  function tbl(id, groups, firstLabel) {
    const L = [...groups].map(([k, l]) => [k, agg(l)]).sort((a, b) => b[1].sales - a[1].sales);
    const best = L.length ? Math.max(...L.map(x => x[1].perH)) : 0;
    $(id).innerHTML = L.length ? L.map(([k, a]) => '<tr' + (a.perH === best && L.length > 1 ? ' class="best"' : '') + '><td><b>' + esc(k) + '</b>' + (a.perH === best && L.length > 1 ? ' <span class="spl-tag">Terbaik</span>' : '') + '</td><td class="r mono">' + a.n + '</td><td class="r mono">' + hrs(a.m) + '</td><td class="r mono">' + rm(a.sales) + '</td><td class="r mono">' + (a.cost ? a.roas.toFixed(2) + 'x' : '—') + '</td><td class="r mono">' + rm(a.perH) + '</td></tr>').join('')
      : '<tr><td colspan="6" class="muted" style="text-align:center;padding:18px">Tiada data</td></tr>';
  }
  function renderSlots(list) {
    const g = new Map(SLOTS.map(([n, a, b]) => [n + ' (' + pad(a % 24) + ':00–' + pad(b % 24) + ':00)', []]));
    list.forEach(r => { const s = slotOf(r.start), k = [...g.keys()].find(x => x.startsWith(s + ' ')); g.get(k).push(r); });
    tbl('slots', [...g].filter(([, l]) => l.length));
    const d = new Map(); list.forEach(r => { const k = DAYS[new Date(r.date + 'T00:00:00').getDay()]; (d.get(k) || d.set(k, []).get(k)).push(r); });
    tbl('days', d);
  }
  function renderHosts(list) { const g = new Map(); list.forEach(r => { const k = r.host || 'Tiada nama'; (g.get(k) || g.set(k, []).get(k)).push(r); }); tbl('hosts', g); }
  function renderProducts(list) {
    const g = new Map(); list.forEach(r => (r.products && r.products.length ? r.products : ['Tidak dinyatakan']).forEach(p => (g.get(p) || g.set(p, []).get(p)).push(r)));
    const L = [...g].map(([k, l]) => [k, agg(l)]).sort((a, b) => b[1].n - a[1].n), mx = L.length ? L[0][1].n : 1;
    $('products').innerHTML = L.length ? L.map(([k, a]) => '<div class="spl-prod"><div class="t"><span><i style="background:' + (PC[k] || '#6b7f8a') + '"></i>' + esc(k) + '</span><b>' + a.n + ' sesi · ' + rm(a.sales) + '</b></div><div class="b"><i style="width:' + a.n / mx * 100 + '%;background:' + (PC[k] || '#6b7f8a') + '"></i></div></div>').join('') + '<p class="muted spl-note">Sales di sini ialah jumlah sales sesi yang menjual produk tersebut (satu sesi boleh ada beberapa produk).</p>'
      : '<p class="muted">Tiada data</p>';
  }
  function renderTable(list) {
    $('rows').innerHTML = list.length ? list.map(r => {
      const m = dur(r), ro = roas(+r.sales, +r.cost);
      return '<tr><td><b>' + fd(r.date) + '</b><div class="muted">' + DAYS[new Date(r.date + 'T00:00:00').getDay()] + '</div></td><td class="mono">' + esc(r.start) + '–' + esc(r.end) + '<div class="muted">' + hrs(m) + '</div></td><td>' + esc(r.host || '—') + '</td><td>' + (r.products || []).map(p => '<span class="spl-chip" style="--c:' + (PC[p] || '#6b7f8a') + '">' + esc(p) + '</span>').join('') + '</td><td class="r mono">' + num(r.viewers) + '</td><td class="r mono">' + num(r.atc) + '</td><td class="r mono">' + num(r.orders) + '</td><td class="r mono"><b>' + rm(r.sales) + '</b></td><td class="r mono">' + rm(r.cost) + '</td><td class="r mono"><span class="spl-roas ' + (ro >= 3 ? 'good' : ro >= 1 ? 'mid' : 'bad') + '">' + (+r.cost ? ro.toFixed(2) + 'x' : '—') + '</span></td><td class="act"><button type="button" class="g-btn sm" data-ed="' + esc(r.id) + '">Edit</button><button type="button" class="g-btn sm" data-del="' + esc(r.id) + '">Padam</button></td></tr>';
    }).join('') : '<tr><td colspan="11"><div class="g-empty"><b>Tiada sesi</b><span>Rekod sesi live pertama guna borang di bawah.</span></div></td></tr>';
    $('count').textContent = list.length + ' sesi';
  }

  /* ---------- borang ---------- */
  function fillProducts(sel) { $('prod').innerHTML = PRODUCTS.map(p => '<label class="spl-pick' + (sel.includes(p) ? ' on' : '') + '"><input type="checkbox" value="' + esc(p) + '"' + (sel.includes(p) ? ' checked' : '') + '><span>' + esc(p) + '</span></label>').join(''); }
  function hostList() { $('hosts-dl').innerHTML = [...new Set(rows.map(r => r.host).filter(Boolean))].map(h => '<option>' + esc(h) + '</option>').join(''); }
  function resetForm() { editing = null; $('form').reset(); $('date').value = today(); fillProducts([]); $('save').textContent = 'Simpan Sesi'; $('cancel').hidden = true; preview(); }
  function preview() {
    const r = { start: $('start').value, end: $('end').value }, m = dur(r), s = +$('sales').value || 0, c = +$('cost').value || 0;
    $('calc').innerHTML = '<div>Tempoh live<b>' + (m ? hrs(m) : '—') + '</b></div><div>ROAS<b>' + (c ? (s / c).toFixed(2) + 'x' : '—') + '</b></div><div>Sales / jam<b>' + (m ? rm(s / (m / 60)) : '—') + '</b></div>';
  }
  view.addEventListener('input', e => { if (e.target.closest('#ttl-form')) preview(); });
  $('prod').addEventListener('change', e => { const l = e.target.closest('.spl-pick'); if (l) l.classList.toggle('on', e.target.checked); });
  $('form').addEventListener('submit', async e => {
    e.preventDefault();
    const r = {
      docType: TYPE, date: $('date').value, start: $('start').value, end: $('end').value, host: $('host').value.trim(),
      products: [...$('prod').querySelectorAll('input:checked')].map(i => i.value),
      viewers: +$('viewers').value || 0, atc: +$('atc').value || 0, orders: +$('orders').value || 0,
      sales: +$('sales').value || 0, cost: +$('cost').value || 0, note: $('note').value.trim()
    };
    if (!r.date || !r.start || !r.end) return toast2('Isi tarikh, jam mula dan jam tamat', true);
    if (!dur(r)) return toast2('Jam mula dan tamat tidak boleh sama', true);
    const btn = $('save'); btn.disabled = true;
    try {
      if (editing) { await db.collection(COL).doc(editing).update({ ...r, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }); toast2('Sesi dikemas kini ✓'); }
      else { await db.collection(COL).add({ ...r, createdAt: firebase.firestore.FieldValue.serverTimestamp(), createdBy: (typeof auth !== 'undefined' && auth && auth.currentUser && auth.currentUser.email) || '' }); toast2('Sesi live disimpan ✓'); }
      resetForm();
    } catch (err) { toast2(/permission|insufficient/i.test(err.message) ? 'Gagal simpan: tambah rule tiktokLive dalam Firebase Rules.' : 'Gagal simpan: ' + err.message, true); }
    finally { btn.disabled = false; }
  });
  $('cancel').addEventListener('click', resetForm);
  $('rows').addEventListener('click', async e => {
    const ed = e.target.closest('[data-ed]'), del = e.target.closest('[data-del]');
    if (ed) { const r = rows.find(x => x.id === ed.dataset.ed); if (!r) return; editing = r.id; ['date', 'start', 'end', 'host', 'viewers', 'atc', 'orders', 'sales', 'cost', 'note'].forEach(k => $(k).value = r[k] ?? ''); fillProducts(r.products || []); $('save').textContent = 'Kemas kini Sesi'; $('cancel').hidden = false; preview(); $('form').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    if (del) { const b = del; if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Pasti?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'Padam'; }, 3000); return; } try { await db.collection(COL).doc(b.dataset.del).delete(); toast2('Sesi dipadam'); } catch (err) { toast2('Gagal padam: ' + err.message, true); } }
  });

  /* ---------- tempoh ---------- */
  $('ranges').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b) return; range = b.dataset.r; [...$('ranges').children].forEach(x => x.classList.toggle('on', x === b)); $('custom').hidden = range !== 'custom'; render(); });
  $('pf').addEventListener('click', e => { const b = e.target.closest('[data-pf]'); if (!b) return; const p = b.dataset.pf; if (!p) pSel.clear(); else pSel.has(p) ? pSel.delete(p) : pSel.add(p); render(); });
  ['from', 'to'].forEach(k => $(k).addEventListener('change', () => { from = $('from').value; to = $('to').value; render(); }));

  /* ---------- ringkasan untuk boss ---------- */
  $('copy').addEventListener('click', async () => {
    const list = periodRows(), A = agg(list);
    const best = (g => { const L = [...g].map(([k, l]) => [k, agg(l)]).filter(x => x[1].m).sort((a, b) => b[1].perH - a[1].perH); return L[0] ? L[0][0] + ' (' + rm(L[0][1].perH) + '/jam)' : '—'; })(list.reduce((g, r) => { const k = slotOf(r.start); (g.get(k) || g.set(k, []).get(k)).push(r); return g; }, new Map()));
    const t = '*Laporan TikTok Live — ' + $('period').textContent + (pSel.size ? ' (' + [...pSel].join(', ') + ')' : '') + '*\n' +
      '• Sesi: ' + A.n + ' (' + hrs(A.m) + ' live)\n• Penonton: ' + num(A.views) + '\n• Add to Cart: ' + num(A.atc) + '\n• Order: ' + num(A.orders) + '\n• Sales: ' + rm2(A.sales) + '\n• Kos: ' + rm2(A.cost) + '\n• ROAS: ' + (A.cost ? A.roas.toFixed(2) + 'x' : '—') + '\n• Sales/jam: ' + rm(A.perH) + '\n• Waktu terbaik: ' + best;
    try { await navigator.clipboard.writeText(t); toast2('Ringkasan disalin — boleh paste di WhatsApp'); } catch (err) { toast2('Gagal salin: ' + err.message, true); }
  });

  /* ---------- data ---------- */
  function start() {
    if (unsub) return;
    if (!(typeof auth !== 'undefined' && auth && auth.currentUser)) { loadError = 'Sila log masuk semula.'; render(); return; }
    unsub = db.collection(COL).onSnapshot(s => { loadError = ''; lastSync = new Date(); rows = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.docType === TYPE); hostList(); render(); },
      e => { loadError = /permission|insufficient/i.test(e.message) ? 'Firestore tolak akses ke koleksi tiktokLive. Tambah rule tiktokLive dalam Firebase Console → Firestore → Rules, kemudian Publish.' : 'Gagal baca data: ' + e.message; unsub = null; render(); });
  }
  document.addEventListener('click', e => { if (e.target.closest('[data-view="tiktoklive"]')) setTimeout(() => { start(); render(); }, 50); });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (view.offsetParent) renderChart(periodRows()); }, 150); });
  resetForm();
  if (view.classList.contains('active')) start();
  window.__ttlRender = render;
})();
