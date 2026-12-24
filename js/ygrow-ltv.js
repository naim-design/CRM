/* YGROW — LTV (Lifetime Value) pelanggan
   Data pelanggan: koleksi buyerCrm (product = Susu YGROW Formula), dikumpul ikut nombor telefon.
   Kos: CPP pemerolehan (Ecommerce) + kos CRM setiap repeat order (auto dari ygrowPlatformEntries atau manual).
   Tetapan dikongsi satu team: meta/ygrowLtv. */
(() => {
  'use strict';
  const view = document.getElementById('view-ygrowltv');
  if (!view) return;
  const $ = id => document.getElementById('ltv-' + id);
  const PRODUCT = 'Susu YGROW Formula';
  const DEF = { price: 97, cpp: 95, cppAuto: false, crm: null, cogs: 0, simBoxes: 1, simOrders: 5 };
  let S = { ...DEF }, seg = 'repeat', q = '', sortBy = 'kerap', limit = 100, openPh = new Set(), orders = null, loading = false, loadErr = '', settingsLoaded = false, saveT = 0;

  const esc = v => String(v ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  const rm = (n, d = 2) => (n < 0 ? '-' : '') + 'RM ' + Math.abs(Number(n) || 0).toLocaleString('en-MY', { minimumFractionDigits: d, maximumFractionDigits: d });
  const num = (n, d = 0) => Number(n || 0).toLocaleString('en-MY', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = n => (Number(n) || 0).toFixed(1) + '%';
  const yg = () => (typeof ygData !== 'undefined' && Array.isArray(ygData)) ? ygData : [];

  /* ---------- kos auto dari data platform YGROW ---------- */
  function autoCosts() {
    const d = yg();
    const sum = f => d.filter(f).reduce((a, x) => (a.cost += +x.cost || 0, a.orders += +x.orders || 0, a.sales += +x.sales || 0, a.units += +x.units || 0, a), { cost: 0, orders: 0, sales: 0, units: 0 });
    const ec = sum(x => x.platform === 'Ecommerce');
    const crm = sum(x => x.platform === 'WhatsApp' || x.platform === 'Live Website' || x.platform === 'Blast Follow Up');
    return {
      cpp: ec.orders ? ec.cost / ec.orders : null, ecOrders: ec.orders, ecCost: ec.cost,
      crm: crm.orders ? crm.cost / crm.orders : null, crmOrders: crm.orders, crmCost: crm.cost
    };
  }
  function eff() {
    const a = autoCosts();
    const cpp = S.cppAuto && a.cpp != null ? a.cpp : +S.cpp || 0;
    const crm = S.crm == null || S.crm === '' ? (a.crm ?? 0) : +S.crm || 0;
    return { price: +S.price || 0, cpp, crm, cogs: +S.cogs || 0, crmAuto: S.crm == null || S.crm === '', a };
  }

  /* ---------- data pelanggan ---------- */
  async function load(force) {
    if (loading || (orders && !force)) return;
    if (typeof db === 'undefined' || typeof auth === 'undefined' || !auth.currentUser) { setTimeout(() => load(force), 800); return; }
    loading = true; loadErr = ''; paint();
    try {
      if (!settingsLoaded) {
        const m = await db.collection('meta').doc('ygrowLtv').get();
        if (m.exists) S = { ...DEF, ...m.data() };
        settingsLoaded = true; fillForm();
      }
      const s = await db.collection('buyerCrm').where('product', '==', PRODUCT).get();
      const crm = s.docs.map(d => ({ id: d.id, ...d.data() }));
      // gabung dengan order YGROW yang diimport (meta/ygrowOrders_*) + tarikh beli terakhir
      const np = p => { let x = String(p || '').replace(/\D/g, ''); if (x.startsWith('0')) x = '6' + x; return x; };
      const idx = await db.collection('meta').doc('ygrowOrdersIndex').get();
      const months = idx.exists ? (idx.data().months || []) : [];
      const imp = (await Promise.all(months.map(m => db.collection('meta').doc('ygrowOrders_' + m).get()))).flatMap(d => d.exists ? d.data().orders || [] : []);
      const ls = await db.collection('meta').doc('ygrowLastSeen').get();
      const last = ls.exists ? ls.data().last || {} : {};
      const seen = new Set(), all = [];
      for (const r of crm) { r.phone = np(r.phone); const k = r.phone + '|' + String(r.date).slice(0, 10) + '|' + (+r.qty || 0); if (seen.has(k)) continue; seen.add(k); all.push(r); }
      for (const o of imp) { const k = o.p + '|' + o.d + '|' + o.b; if (seen.has(k)) continue; seen.add(k); all.push({ id: 'imp|' + k + '|' + (o.k || ''), phone: o.p, date: o.d, qty: o.b, amount: +o.a || 0, name: o.n || '', orderId: 'imp|' + k + '|' + (o.k || '').slice(0, 30) }); }
      const byP = new Map(); for (const r of all) { if (!byP.has(r.phone)) byP.set(r.phone, []); byP.get(r.phone).push(r); }
      for (const [p, d] of Object.entries(last)) { const l = byP.get(p); if (!l) continue; const m = String(d).slice(0, 7); if (!l.some(r => String(r.date).slice(0, 7) === m) && l.some(r => String(r.date).slice(0, 7) < m)) all.push({ id: 'last|' + p, phone: p, date: String(d).slice(0, 10), qty: 1, amount: 0, name: '', orderId: 'last|' + p, estimated: true }); }
      orders = all;
    } catch (e) { loadErr = e.message || String(e); }
    loading = false; paint();
  }

  function customers() {
    const by = new Map();
    for (const r of orders || []) {
      if (!r.phone) continue;
      const c = by.get(r.phone) || { phone: r.phone, name: r.name || '', ids: new Map(), units: 0, rev: 0, first: '', last: '' };
      const oid = r.orderId || r.id;
      const units = +r.qty || 0, amt = +r.amount || 0;
      const o = c.ids.get(oid) || { units: 0, rev: 0, date: r.date || '' };
      o.units += units; o.rev += amt > 0 ? amt : units * (+S.price || 0);
      c.ids.set(oid, o);
      if (r.date && (!c.first || r.date < c.first)) c.first = r.date;
      if (r.date && r.date > c.last) c.last = r.date;
      if (!c.name && r.name) c.name = r.name;
      by.set(r.phone, c);
    }
    return [...by.values()].map(c => {
      const list = [...c.ids.values()].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      return { ...c, list, n: list.length, units: list.reduce((a, o) => a + o.units, 0), rev: list.reduce((a, o) => a + o.rev, 0) };
    });
  }

  function calc() {
    const E = eff(), cs = customers();
    const N = cs.length, O = cs.reduce((a, c) => a + c.n, 0), U = cs.reduce((a, c) => a + c.units, 0), R = cs.reduce((a, c) => a + c.rev, 0);
    const rep = cs.filter(c => c.n > 1).length;
    const profitOf = c => c.rev - c.units * E.cogs - E.cpp - (c.n - 1) * E.crm;
    const ltvRev = N ? R / N : 0, ordersPer = N ? O / N : 0, unitsPer = N ? U / N : 0;
    const costPer = N ? E.cpp + (O - N) / N * E.crm : 0;
    const cogsPer = unitsPer * E.cogs;
    const ltvProfit = ltvRev - cogsPer - costPer;
    const ratio = E.cpp ? (ltvRev - cogsPer) / E.cpp : 0;
    const buckets = [1, 2, 3, 4, 5].map(k => {
      const g = cs.filter(c => (k === 5 ? c.n >= 5 : c.n === k));
      const gr = g.reduce((a, c) => a + c.rev, 0), gp = g.reduce((a, c) => a + profitOf(c), 0);
      return { k, n: g.length, share: N ? g.length / N * 100 : 0, rev: g.length ? gr / g.length : 0, profit: g.length ? gp / g.length : 0, units: g.length ? g.reduce((a, c) => a + c.units, 0) / g.length : 0 };
    });
    let gaps = [];
    for (const c of cs) {
      const ds = [...c.ids.values()].map(o => o.date).filter(Boolean).sort();
      for (let i = 1; i < ds.length; i++) gaps.push((new Date(ds[i]) - new Date(ds[i - 1])) / 864e5);
    }
    gaps = gaps.filter(g => g > 0);
    const gap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
    return { E, N, O, U, R, rep, repRate: N ? rep / N * 100 : 0, ltvRev, ordersPer, unitsPer, costPer, cogsPer, ltvProfit, ratio, buckets, gap };
  }
  window.ygLtvSummary = () => (orders ? calc() : null);
  window.ygLtvSettings = () => eff();

  /* ---------- simulasi ikut contoh: 1 kotak setiap order ---------- */
  function sim(E) {
    const boxes = Math.max(1, +S.simBoxes || 1), n = Math.min(12, Math.max(1, +S.simOrders || 5));
    const out = []; let rev = 0, cost = 0;
    for (let i = 1; i <= n; i++) {
      const r = boxes * E.price, c = (i === 1 ? E.cpp : E.crm) + boxes * E.cogs;
      rev += r; cost += c;
      out.push({ i, r, c, rev, cost, profit: rev - cost, label: i === 1 ? 'Order pertama' : 'Repeat ' + (i - 1) });
    }
    return out;
  }

  /* ---------- paparan ---------- */
  function fillForm() {
    $('price').value = S.price; $('cpp').value = S.cpp; $('cpp-auto').checked = !!S.cppAuto;
    $('crm').value = S.crm == null ? '' : S.crm; $('cogs').value = S.cogs || '';
    $('sim-boxes').value = S.simBoxes; $('sim-orders').value = S.simOrders;
  }
  function readForm() {
    S.price = +$('price').value || 0; S.cpp = +$('cpp').value || 0; S.cppAuto = $('cpp-auto').checked;
    S.crm = $('crm').value === '' ? null : +$('crm').value; S.cogs = +$('cogs').value || 0;
    S.simBoxes = +$('sim-boxes').value || 1; S.simOrders = +$('sim-orders').value || 5;
  }
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(async () => {
      try { await db.collection('meta').doc('ygrowLtv').set({ ...S, updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: auth.currentUser?.email || '' }); $('saved').textContent = 'Tetapan disimpan untuk semua team'; }
      catch (e) { $('saved').textContent = 'Gagal simpan: ' + e.message; }
    }, 700);
  }

  function paint() {
    paintDash();
    if (!view.classList.contains('active')) return;
    const E = eff();
    $('cpp-auto-note').textContent = E.a.cpp != null ? 'Data Ecommerce: ' + rm(E.a.ecCost) + ' ÷ ' + num(E.a.ecOrders) + ' order = ' + rm(E.a.cpp) : 'Tiada data Ecommerce lagi';
    $('crm-note').textContent = E.a.crm != null ? (E.crmAuto ? 'Auto: ' : 'Auto (tidak dipakai): ') + rm(E.a.crmCost) + ' ÷ ' + num(E.a.crmOrders) + ' order CRM = ' + rm(E.a.crm) : 'Tiada data kos CRM lagi';
    $('crm').placeholder = E.a.crm != null ? 'Auto ' + E.a.crm.toFixed(2) : '0';

    const sm = sim(E), be = sm.find(x => x.profit >= 0);
    $('sim').innerHTML = sm.map(x => `<div class="ltv-step ${x.profit >= 0 ? 'pos' : 'neg'}"><small>${x.label}</small><b>${rm(x.profit)}</b><span>Hasil ${rm(x.rev, 0)} · Kos ${rm(x.cost, 0)}</span><i style="--w:${Math.min(100, Math.abs(x.profit) / Math.max(1, ...sm.map(s => Math.abs(s.profit))) * 100)}%"></i></div>`).join('');
    $('sim-note').innerHTML = `Setiap order ${num(+S.simBoxes || 1)} kotak × ${rm(E.price)}. Order pertama tanggung CPP ${rm(E.cpp)}; setiap repeat cuma tanggung kos CRM ${rm(E.crm)}${E.cogs ? ' (+ kos produk ' + rm(E.cogs) + '/kotak)' : ''}. ` + (be ? `Untung bermula pada <b>${be.label.toLowerCase()}</b>.` : 'Belum untung dalam bilangan order ini.') + ` Selepas ${sm.length} order, seorang pelanggan bawa untung <b>${rm(sm[sm.length - 1].profit)}</b>.`;

    if (loading && !orders) { $('body').innerHTML = '<div class="ltv-empty">Memuatkan data pelanggan YGROW…</div>'; return; }
    if (loadErr) { $('body').innerHTML = '<div class="ltv-empty err">Data pelanggan tidak dapat dibaca: ' + esc(loadErr) + '</div>'; return; }
    if (!orders) return;
    const c = calc();
    if (!c.N) { $('body').innerHTML = '<div class="ltv-empty">Belum ada order YGROW dalam Buyer CRM. Import fail order di tab Buyer CRM dahulu.</div>'; return; }
    const maxN = Math.max(...c.buckets.map(b => b.n), 1);
    $('hero-ltv').textContent = rm(c.ltvRev);
    $('hero-profit').textContent = rm(c.ltvProfit);
    $('hero-profit').className = c.ltvProfit >= 0 ? 'hpos' : 'hneg';
    $('hero-ratio').textContent = c.ratio.toFixed(2) + 'x';
    $('hero-n').textContent = num(c.N) + ' pelanggan · ' + num(c.O) + ' order · ' + num(c.U) + ' kotak';
    $('body').innerHTML = `
      <section class="ltv-kpis">
        <article><span>PELANGGAN UNIK</span><strong>${num(c.N)}</strong><small>Nombor telefon berbeza</small></article>
        <article><span>PURATA ORDER / PELANGGAN</span><strong>${num(c.ordersPer, 2)}x</strong><small>${num(c.O)} order</small></article>
        <article><span>PURATA KOTAK / PELANGGAN</span><strong>${num(c.unitsPer, 2)}</strong><small>${num(c.U)} kotak</small></article>
        <article><span>REPEAT RATE</span><strong>${pct(c.repRate)}</strong><small>${num(c.rep)} pelanggan order ≥ 2 kali</small></article>
        <article><span>JARAK PURATA REPEAT</span><strong>${c.gap ? num(c.gap) + ' hari' : '—'}</strong><small>Antara 2 order pelanggan sama</small></article>
        <article><span>KOS PURATA / PELANGGAN</span><strong>${rm(c.costPer)}</strong><small>CPP + ${num(c.ordersPer - 1, 2)} repeat × kos CRM</small></article>
      </section>
      <section class="ltv-card">
        <div class="ltv-head"><div><small>PENGIRAAN</small><h3>Macam mana LTV dikira</h3></div></div>
        <div class="ltv-formula">
          <div><span>LTV (hasil)</span><b>${rm(c.R)} ÷ ${num(c.N)} pelanggan</b><strong>${rm(c.ltvRev)}</strong></div>
          ${c.E.cogs ? `<div><span>− Kos produk</span><b>${num(c.unitsPer, 2)} kotak × ${rm(c.E.cogs)}</b><strong>${rm(-c.cogsPer)}</strong></div>` : ''}
          <div><span>− CPP pemerolehan</span><b>sekali bagi setiap pelanggan</b><strong>${rm(-c.E.cpp)}</strong></div>
          <div><span>− Kos CRM repeat</span><b>${num(c.ordersPer - 1, 2)} repeat × ${rm(c.E.crm)}</b><strong>${rm(-(c.costPer - c.E.cpp))}</strong></div>
          <div class="tot"><span>LTV untung / pelanggan</span><b>${c.E.cogs ? '' : 'sebelum kos produk'}</b><strong class="${c.ltvProfit >= 0 ? 'pos' : 'neg'}">${rm(c.ltvProfit)}</strong></div>
          <div><span>LTV : CPP</span><b>${rm(c.ltvRev - c.cogsPer)} ÷ ${rm(c.E.cpp)}</b><strong>${c.ratio.toFixed(2)}x</strong></div>
        </div>
      </section>
      <section class="ltv-card">
        <div class="ltv-head"><div><small>REPEAT ORDER</small><h3>Nilai pelanggan ikut berapa kali beli</h3></div></div>
        <div class="ltv-tbl"><table><thead><tr><th>Bilangan order</th><th>Pelanggan</th><th></th><th>Kotak / pelanggan</th><th>Hasil / pelanggan</th><th>Untung / pelanggan</th></tr></thead><tbody>
        ${c.buckets.map(b => `<tr><td><b>${b.k === 5 ? '5 kali ke atas' : b.k + ' kali'}</b>${b.k === 1 ? ' <small>(tiada repeat)</small>' : ''}</td><td class="mono">${num(b.n)} <small>${pct(b.share)}</small></td><td><div class="ltv-bar"><i style="width:${b.n / maxN * 100}%"></i></div></td><td class="mono">${num(b.units, 1)}</td><td class="mono">${rm(b.rev)}</td><td class="mono ${b.profit >= 0 ? 'pos' : 'neg'}">${b.n ? rm(b.profit) : '—'}</td></tr>`).join('')}
        </tbody></table></div>
      </section>
      <section class="ltv-card" id="ltv-cust-card">
        <div class="ltv-head"><div><small>SENARAI PELANGGAN</small><h3>Siapa repeat & bila dia beli</h3></div>
          <div class="ltv-tools"><input id="ltv-q" class="ltv-search" type="search" placeholder="Cari nama / nombor" value="${esc(q)}"><select id="ltv-sort">${[['kerap', 'Paling kerap beli'], ['terbaru', 'Beli terakhir paling baru'], ['pertama', 'Beli pertama paling awal'], ['pertamaBaru', 'Beli pertama paling baru'], ['hasil', 'Hasil paling tinggi']].map(([v, l]) => `<option value="${v}" ${sortBy === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <div class="ltv-segs" id="ltv-segs">${segs(c)}</div>
        <div id="ltv-cust">${custList(c)}</div>
        <p class="ltv-foot">Sumber: order YGROW yang diimport (Kohort Bulanan) + order dalam Buyer CRM — ${num(orders.length)} order. Hasil guna jumlah RM order; jika kosong, kotak × harga sekotak. Bulan yang tiada fail order dikira 1 kotak dari tarikh beli terakhir. Klik pelanggan untuk lihat setiap tarikh beli.</p>
      </section>`;
  }


  /* ---------- senarai pelanggan & timeline ---------- */
  const DAY = 864e5, todayS = () => new Date().toISOString().slice(0, 10);
  const fd = d => { if (!d) return '—'; const [y, m, dd] = d.split('-'); return +dd + ' ' + ['Jan','Feb','Mac','Apr','Mei','Jun','Jul','Ogo','Sep','Okt','Nov','Dis'][+m - 1] + ' ' + y.slice(2); };
  const since = d => d ? Math.round((new Date(todayS()) - new Date(d)) / DAY) : null;
  const SEGS = [
    ['repeat', 'Semua repeat', c => c.n >= 2],
    ['loyal', 'Selalu repeat (3x+)', c => c.n >= 3],
    ['baru', 'Baru mula repeat', c => c.n === 2 && since(c.last) != null && since(c.last) <= 45],
    ['sekali', 'Beli sekali sahaja', c => c.n === 1],
    ['semua', 'Semua pelanggan', () => true]
  ];
  function segs(c) {
    const cs = customers();
    return SEGS.map(([k, l, f]) => `<button type="button" data-seg="${k}" class="${seg === k ? 'on' : ''}">${l}<b>${num(cs.filter(f).length)}</b></button>`).join('');
  }
  function custList() {
    const f = (SEGS.find(x => x[0] === seg) || SEGS[0])[2], E = eff();
    const qq = q.toLowerCase().replace(/\s+/g, '');
    let cs = customers().filter(f).filter(c => !qq || (String(c.name) + c.phone).toLowerCase().replace(/\s+/g, '').includes(qq));
    const SORT = { kerap: (a, b) => (b.n - a.n) || (b.rev - a.rev), terbaru: (a, b) => (b.last || '').localeCompare(a.last || ''), pertama: (a, b) => (a.first || '9').localeCompare(b.first || '9'), pertamaBaru: (a, b) => (b.first || '').localeCompare(a.first || ''), hasil: (a, b) => b.rev - a.rev };
    cs.sort(SORT[sortBy] || SORT.kerap);
    const shown = cs.slice(0, limit);
    if (!cs.length) return '<div class="ltv-empty">Tiada pelanggan dalam kumpulan ini.</div>';
    return `<div class="ltv-clist">${shown.map(c => {
      const open = openPh.has(c.phone), profit = c.rev - c.units * E.cogs - E.cpp - (c.n - 1) * E.crm, ago = since(c.last);
      const gaps = c.list.slice(1).map((o, i) => o.date && c.list[i].date ? Math.round((new Date(o.date) - new Date(c.list[i].date)) / DAY) : null).filter(x => x != null);
      const avg = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
      return `<article class="ltv-cust ${open ? 'open' : ''}" data-ph="${esc(c.phone)}">
        <header>
          <div class="who"><b>${esc(c.name) || 'Tanpa nama'}</b><small class="mono">${esc(String(c.phone).slice(0, 4))}****${esc(String(c.phone).slice(-3))}</small></div>
          <span class="badge n${Math.min(c.n, 5)}">${c.n}x beli</span>
          <div class="dots" aria-hidden="true">${c.list.map((o, i) => `<i title="${fd(o.date)}">${i + 1}</i>`).join('')}</div>
          <div class="m"><small>Beli pertama</small><b>${fd(c.first)}</b><span>${since(c.first) == null || since(c.first) < 0 ? '' : since(c.first) + ' hari lalu'}</span></div>
          <div class="m"><small>Beli terakhir</small><b>${fd(c.last)}</b><span>${ago == null || ago < 0 ? '' : ago === 0 ? 'hari ini' : ago + ' hari lalu'}</span></div>
          <div class="m"><small>Jarak purata</small><b>${avg == null ? '—' : avg + ' hari'}</b></div>
          <div class="m"><small>Hasil · Untung</small><b>${rm(c.rev, 0)}</b><span class="${profit >= 0 ? 'pos' : 'neg'}">${rm(profit, 0)}</span></div>
          <em>${open ? '▲' : '▼'}</em>
        </header>
        ${open ? `<ol class="ltv-tl">${c.list.map((o, i) => `<li><span class="k">${i === 0 ? 'Beli pertama' : 'Repeat ' + i}</span><b>${fd(o.date)}</b><span>${num(o.units)} kotak · ${rm(o.rev, 0)}</span><small>${i ? (gaps[i - 1] != null ? '+' + gaps[i - 1] + ' hari selepas order sebelum' : '') : 'Kos CPP ' + rm(E.cpp, 0)}</small></li>`).join('')}</ol>` : ''}
      </article>`;
    }).join('')}</div><div class="ltv-more"><span>Menunjukkan ${num(shown.length)} daripada ${num(cs.length)} pelanggan</span>${cs.length > shown.length ? `<button type="button" class="ltv-btn" data-more="1">Tunjuk ${num(Math.min(100, cs.length - shown.length))} lagi</button><button type="button" class="ltv-btn" data-more="all">Tunjuk semua</button>` : ''}</div>`;
  }
  function paintList() { const c = calc(); if ($('segs')) $('segs').innerHTML = segs(c); if ($('cust')) $('cust').innerHTML = custList(c); }
  view.addEventListener('click', e => {
    const sb = e.target.closest('[data-seg]'); if (sb) { seg = sb.dataset.seg; limit = 100; paintList(); return; }
    const mb = e.target.closest('[data-more]'); if (mb) { limit = mb.dataset.more === 'all' ? 1e9 : limit + 100; paintList(); return; }
    const h = e.target.closest('.ltv-cust header'); if (h) { const ph = h.parentElement.dataset.ph; openPh.has(ph) ? openPh.delete(ph) : openPh.add(ph); paintList(); }
  });
  view.addEventListener('input', e => { if (e.target.id === 'ltv-q') { q = e.target.value; limit = 100; if ($('cust')) $('cust').innerHTML = custList(); } });
  view.addEventListener('change', e => { if (e.target.id === 'ltv-sort') { sortBy = e.target.value; limit = 100; if ($('cust')) $('cust').innerHTML = custList(); } });

  /* ---------- kad LTV di Dashboard YGROW ---------- */
  function paintDash() {
    const kpis = document.querySelector('#view-ygrowhub .yg-kpis');
    if (!kpis) return;
    let card = document.getElementById('yg-ltv-strip');
    if (!card) {
      card = document.createElement('section');
      card.id = 'yg-ltv-strip'; card.className = 'yg-ltv-strip'; card.setAttribute('role', 'button'); card.tabIndex = 0;
      card.title = 'Buka pengiraan LTV';
      kpis.insertAdjacentElement('afterend', card);
      const go = () => document.querySelector('button[data-view="ygrowltv"]')?.click();
      card.addEventListener('click', go);
      card.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    }
    if (!orders) { card.innerHTML = '<div class="l"><small>LTV PELANGGAN YGROW</small><strong>' + (loadErr ? 'Ralat data' : 'Mengira…') + '</strong></div>'; return; }
    const c = calc();
    card.innerHTML = `<div class="l"><small>LTV PELANGGAN YGROW</small><strong>${rm(c.ltvRev)}</strong><span>Hasil purata seorang pelanggan sepanjang beli</span></div>
      <div><small>LTV UNTUNG</small><b class="${c.ltvProfit >= 0 ? 'pos' : 'neg'}">${rm(c.ltvProfit)}</b><span>Selepas CPP & kos CRM</span></div>
      <div><small>ORDER / PELANGGAN</small><b>${num(c.ordersPer, 2)}x</b><span>${num(c.N)} pelanggan</span></div>
      <div><small>REPEAT RATE</small><b>${pct(c.repRate)}</b><span>Order ≥ 2 kali</span></div>
      <div><small>LTV : CPP</small><b>${c.ratio.toFixed(2)}x</b><span>CPP ${rm(c.E.cpp)}</span></div>
      <em>Lihat pengiraan →</em>`;
  }

  /* ---------- events ---------- */
  view.addEventListener('input', e => {
    if (!e.target.closest('.ltv-settings')) return;
    readForm(); paint(); if (settingsLoaded) save();
  });
  $('reload').addEventListener('click', () => load(true));
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-view="ygrowltv"],[data-view="ygrowhub"]');
    if (b) setTimeout(() => { load(); paint(); }, 60);
  });
  // kemas kini bila data platform YGROW berubah (kos auto)
  let lastLen = -1;
  setInterval(() => { const n = yg().length; if (n !== lastLen) { lastLen = n; if (orders) paint(); } }, 1500);
  fillForm();
  if (view.classList.contains('active') || document.getElementById('view-ygrowhub')?.classList.contains('active')) load();
})();

/* =========================================================
   KOHORT BULANAN — order YGROW ikut bulan mula beli
   Data: meta/ygrowOrders_YYYY-MM {orders:[{p,d,b,a,c,k}]}, meta/ygrowLastSeen {last:{phone:'YYYY-MM-DD'}}
   + order YGROW dalam buyerCrm.
   ========================================================= */
(() => {
  'use strict';
  const box = document.getElementById('ltv-cohort');
  if (!box) return;
  const $ = id => document.getElementById('ltc-' + id);
  const MON = ['Jan','Feb','Mac','Apr','Mei','Jun','Jul','Ogo','Sep','Okt','Nov','Dis'];
  const ml = m => MON[+m.slice(5, 7) - 1] + ' ' + m.slice(2, 4);
  const addM = (m, n) => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n; y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12; return y + '-' + String(mo + 1).padStart(2, '0'); };
  const rm = n => 'RM ' + (Number(n) || 0).toLocaleString('en-MY', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const esc = v => String(v ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  const isYg = p => /ygrow|ygf|y-grow|y grow/i.test(String(p || ''));
  const normP = p => { let s = String(p || '').replace(/\D/g, ''); if (s.startsWith('0')) s = '6' + s; return s; };
  let monthsDocs = {}, lastSeen = {}, crmOrders = [], loaded = false, loading = false, err = '', pending = null;

  function boxes(p) {
    let t = 0;
    for (const part of String(p).split(/,\s*(?=[A-Z][A-Z ]* - )/)) {
      if (!isYg(part)) continue;
      const m = part.match(/(\d+)\s*(kotak|box)/i); let n = m ? +m[1] : 1;
      if (/free\s*1\s*box/i.test(part)) n += 1;
      const q = part.trim().match(/x\s*(\d+)\s*$/i); n *= q ? +q[1] : 1;
      t += n;
    }
    return t || 1;
  }
  function chan(p, src) {
    const s = String(p).toUpperCase().trim();
    if (/^CHATBOT|ESKOBOT/.test(s)) return 'Chatbot';
    if (/^KUASA/.test(s)) return 'Kuasa / CRM';
    if (/^(WEBSITE|ECOMMERCE)/.test(s)) return 'Website / Ecom';
    const c = String(src || '').toLowerCase();
    if (c === 'shopee') return 'Shopee'; if (c === 'tiktok') return 'TikTok'; if (c === 'woo') return 'Website / Ecom';
    return 'Lain-lain';
  }
  function toDate(v) {
    if (v instanceof Date) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0');
    if (typeof v === 'number' && window.XLSX) { const p = XLSX.SSF.parse_date_code(v); return p.y + '-' + String(p.m).padStart(2, '0') + '-' + String(p.d).padStart(2, '0'); }
    const s = String(v || '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    return '';
  }
  const okey = o => o.p + '|' + o.d + '|' + o.b + '|' + (o.k || '').slice(0, 40);

  async function load(force) {
    if (loading || (loaded && !force)) return;
    if (typeof db === 'undefined' || typeof auth === 'undefined' || !auth.currentUser) { setTimeout(() => load(force), 800); return; }
    loading = true; err = ''; paint();
    try {
      const idx = await db.collection('meta').doc('ygrowOrdersIndex').get();
      const months = idx.exists ? (idx.data().months || []) : [];
      monthsDocs = {};
      await Promise.all(months.map(async m => { const d = await db.collection('meta').doc('ygrowOrders_' + m).get(); if (d.exists) monthsDocs[m] = d.data().orders || []; }));
      const ls = await db.collection('meta').doc('ygrowLastSeen').get();
      lastSeen = ls.exists ? (ls.data().last || {}) : {};
      const s = await db.collection('buyerCrm').where('product', '==', 'Susu YGROW Formula').get();
      crmOrders = s.docs.map(x => x.data()).filter(r => r.phone && r.date).map(r => ({ p: normP(r.phone), d: String(r.date).slice(0, 10), b: +r.qty || 1, a: +r.amount || 0, c: chan(r.rawProduct || 'KUASA'), k: r.rawProduct || '' }));
      loaded = true;
    } catch (e) { err = e.message || String(e); }
    loading = false; paint();
  }

  function allOrders() {
    const seen = new Set(), out = [];
    const day = new Map();
    for (const o of [...Object.values(monthsDocs).flat(), ...crmOrders]) {
      const k = o.p + '|' + o.d + '|' + o.b;
      if (seen.has(k)) continue; seen.add(k); out.push(o);
    }
    return out;
  }

  function cohorts() {
    const E = typeof window.ygLtvSettings === 'function' ? window.ygLtvSettings() : { price: 97, cpp: 95, crm: 24.29, cogs: 0 };
    const orders = allOrders();
    const dataMonths = new Set(Object.keys(monthsDocs).filter(m => (monthsDocs[m] || []).length));
    const by = new Map();
    for (const o of orders) { if (!by.has(o.p)) by.set(o.p, []); by.get(o.p).push(o); }
    const first = new Map();
    for (const [p, l] of by) first.set(p, l.reduce((a, o) => o.d < a ? o.d : a, '9999').slice(0, 7));
    const nowM = new Date().toISOString().slice(0, 7);
    const cms = [...new Set(first.values())].filter(m => dataMonths.has(m)).sort();
    return { E, dataMonths, rows: cms.map(cm => {
      const coh = [...first].filter(([, m]) => m === cm).map(([p]) => p);
      const offs = [1, 2, 3].map(k => {
        const mk = addM(cm, k);
        if (mk > nowM) return null;
        const exact = new Set(coh.filter(p => by.get(p).some(o => o.d.slice(0, 7) === mk)));
        let extra = 0;
        for (const p of coh) if (!exact.has(p) && String(lastSeen[p] || '').slice(0, 7) === mk) extra++;
        return { mk, n: exact.size + extra, min: !dataMonths.has(mk) || extra > 0 };
      });
      let rev = 0, bx = 0, repOrders = 0, est = false; const ch = {};
      const rep = coh.filter(p => by.get(p).some(o => o.d.slice(0, 7) > cm) || String(lastSeen[p] || '').slice(0, 7) > cm);
      for (const p of coh) {
        const l = by.get(p);
        for (const o of l) { bx += o.b; rev += o.a > 0 ? o.a : o.b * E.price; if (!(o.a > 0)) est = true; if (o.d.slice(0, 7) > cm) { repOrders++; ch[o.c] = (ch[o.c] || 0) + 1; } }
        const lm = String(lastSeen[p] || '').slice(0, 7);
        if (lm > cm && !l.some(o => o.d.slice(0, 7) === lm)) { bx += 1; rev += E.price; repOrders++; est = true; ch['Tidak diketahui'] = (ch['Tidak diketahui'] || 0) + 1; }
      }
      const n = coh.length || 1;
      const ltv = rev / n - E.cpp - repOrders / n * E.crm - bx / n * E.cogs;
      return { cm, n: coh.length, offs, rep: rep.length, bx: bx / n, rev: rev / n, ltv, est, ch, repOrders };
    }) };
  }

  function paint() {
    const v = document.getElementById('view-ygrowltv');
    if (!v || !v.classList.contains('active')) return;
    const st = $('status'), body = $('table');
    if (err) { body.innerHTML = '<div class="ltv-empty err">Data kohort tidak dapat dibaca: ' + esc(err) + '</div>'; return; }
    if (!loaded) { body.innerHTML = '<div class="ltv-empty">Memuatkan data kohort…</div>'; return; }
    const ms = Object.keys(monthsDocs).sort();
    st.innerHTML = (ms.length ? 'Data order: ' + ms.map(m => `<b>${ml(m)}</b> (${monthsDocs[m].length})`).join(' · ') : 'Belum ada fail order diimport') + ` · Order CRM (Buyer CRM): <b>${crmOrders.length}</b> · Tarikh beli terakhir: <b>${Object.keys(lastSeen).length}</b> pelanggan`;
    const C = cohorts();
    if (!C.rows.length) { body.innerHTML = '<div class="ltv-empty">Import fail order YGROW (contoh DATABASE CRM 09.2026) untuk lihat kohort.</div>'; return; }
    const cell = (o, n) => o == null ? '<td class="mono muted">—</td>' : `<td class="mono"><b>${o.min ? '≥' : ''}${o.n}</b> <small>${(n ? o.n / n * 100 : 0).toFixed(1)}%</small><i class="ltc-bar" style="--w:${Math.min(100, n ? o.n / n * 100 * 2 : 0)}%"></i></td>`;
    body.innerHTML = `<div class="ltv-tbl"><table class="ltc-t"><thead><tr><th>Bulan mula beli</th><th>Pelanggan baru</th><th>Repeat bulan +1</th><th>Bulan +2</th><th>Bulan +3</th><th>Pernah repeat</th><th>Kotak / pelanggan</th><th>Hasil / pelanggan</th><th>LTV / pelanggan</th></tr></thead><tbody>
      ${C.rows.map(r => `<tr><td><b>${ml(r.cm)}</b>${(monthsDocs[r.cm] || []).length < 100 ? '<br><small class="ltc-part">data bulan ini separa</small>' : ''}</td><td class="mono"><b>${r.n}</b></td>${r.offs.map(o => cell(o, r.n)).join('')}<td class="mono"><b>${r.rep}</b> <small>${(r.n ? r.rep / r.n * 100 : 0).toFixed(1)}%</small></td><td class="mono">${r.bx.toFixed(2)}</td><td class="mono">${r.est ? '±' : ''}${rm(r.rev)}</td><td class="mono ${r.ltv >= 0 ? 'pos' : 'neg'}"><b>${r.est ? '±' : ''}${rm(r.ltv)}</b></td></tr>
        <tr class="ltc-ch"><td></td><td colspan="8">Saluran repeat: ${Object.entries(r.ch).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span>${esc(k)} <b>${v}</b></span>`).join('') || '<span>Belum ada repeat</span>'}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="ltv-foot"><b>≥</b> = angka minimum: bulan itu tiada fail order, jadi dikira dari tarikh beli terakhir pelanggan sahaja. <b>±</b> = hasil dianggar guna harga sekotak (${rm(C.E.price)}) bila jumlah RM order tiada. LTV = hasil − CPP ${rm(C.E.cpp)} − repeat × kos CRM ${'RM ' + (+C.E.crm).toFixed(2)}${C.E.cogs ? ' − kotak × kos produk' : ''}.</p>`;
  }

  /* ---------- import fail ---------- */
  async function xlsx() {
    if (window.XLSX) return;
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = res; s.onerror = () => rej(Error('Gagal muat pembaca Excel')); document.head.appendChild(s); });
  }
  async function preview() {
    const files = [...$('file').files]; pending = null; $('save').disabled = true;
    if (!files.length) { $('info').textContent = 'Pilih fail dahulu.'; return; }
    $('info').textContent = 'Membaca fail…';
    try {
      await xlsx();
      const orders = [], last = {}; let masked = 0, total = 0, tests = 0;
      for (const f of files) {
        const book = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
        for (const sn of book.SheetNames) {
          for (const x of XLSX.utils.sheet_to_json(book.Sheets[sn], { defval: '' })) {
            const z = {}; for (const [k, v] of Object.entries(x)) z[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = v;
            const ph = z.nombortelefon || z.phonenumber || z.notelefon || z.telefon || z.phone || '';
            if ('tarikhterakhir' in z && 'jenis' in z) { // fail Gabungan: tarikh beli terakhir
              if (String(z.jenis).toLowerCase() === 'buyer' && /ygrow/i.test(z.produkkumpulankod || '')) { const d = toDate(z.tarikhterakhir), p = normP(ph); if (p && d && (!last[p] || d > last[p])) last[p] = d; }
              continue;
            }
            const prod = z.produk || z.products || z.product || '';
            if (!isYg(prod)) continue;
            total++;
            if (/^\s*test/i.test(String(z.nama || z.customername || ''))) { tests++; continue; }
            if (String(ph).includes('*')) { masked++; continue; }
            const d = toDate(z.orderdate || z.tarikhorderdis || z.tarikhorder || z.tarikh || z.date), p = normP(ph);
            if (!p || !d) continue;
            orders.push({ p, d, b: boxes(prod), a: 0, c: chan(prod, z.channelsource || z.channel), k: String(prod).slice(0, 120), n: String(z.nama || z.customername || '').includes('*') ? '' : String(z.nama || z.customername || '').slice(0, 60) });
          }
        }
      }
      const byM = {}; for (const o of orders) (byM[o.d.slice(0, 7)] ||= []).push(o);
      pending = { byM, last };
      $('info').innerHTML = `Order YGROW dijumpai: <b>${orders.length}</b>` + (masked ? ` · ${masked} order nombor bertopeng (Shopee/TikTok) tidak boleh dipadankan` : '') + (tests ? ` · ${tests} order ujian (nama "test") dilangkau` : '') + `<br>` + Object.keys(byM).sort().map(m => `${ml(m)}: <b>${byM[m].length}</b>`).join(' · ') + (Object.keys(last).length ? ` · Tarikh beli terakhir: <b>${Object.keys(last).length}</b> pelanggan` : '');
      $('save').disabled = !(orders.length || Object.keys(last).length);
    } catch (e) { $('info').textContent = 'Ralat: ' + e.message; }
  }
  async function save() {
    if (!pending) return;
    $('save').disabled = true; $('info').textContent = 'Menyimpan…';
    try {
      const idxRef = db.collection('meta').doc('ygrowOrdersIndex');
      const idx = await idxRef.get(); const months = new Set(idx.exists ? idx.data().months || [] : []);
      let added = 0;
      for (const [m, list] of Object.entries(pending.byM)) {
        const ref = db.collection('meta').doc('ygrowOrders_' + m);
        const cur = await ref.get(); const ex = cur.exists ? cur.data().orders || [] : [];
        const seen = new Set(ex.map(okey)); const merged = [...ex];
        const byKey = new Map(merged.map(o => [okey(o), o]));
        for (const o of list) { const ex0 = byKey.get(okey(o)); if (ex0) { if (!ex0.n && o.n) ex0.n = o.n; continue; } byKey.set(okey(o), o); merged.push(o); added++; }
        await ref.set({ orders: merged, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        months.add(m);
      }
      await idxRef.set({ months: [...months].sort(), updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      if (Object.keys(pending.last).length) {
        const lref = db.collection('meta').doc('ygrowLastSeen'); const cur = await lref.get(); const L = cur.exists ? cur.data().last || {} : {};
        for (const [p, d] of Object.entries(pending.last)) if (!L[p] || d > L[p]) L[p] = d;
        await lref.set({ last: L, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      }
      $('info').innerHTML = `Siap. <b>${added}</b> order baru disimpan (yang sama tidak diulang).`;
      pending = null; $('file').value = '';
      await load(true);
    } catch (e) { $('info').textContent = 'Gagal simpan: ' + e.message; $('save').disabled = false; }
  }
  $('preview').addEventListener('click', preview);
  $('save').addEventListener('click', save);
  $('file').addEventListener('change', () => { pending = null; $('save').disabled = true; $('info').textContent = ''; });
  document.addEventListener('click', e => { if (e.target.closest('[data-view="ygrowltv"]')) setTimeout(() => { load(); paint(); }, 80); });
  document.getElementById('view-ygrowltv').addEventListener('input', () => setTimeout(paint, 30));
  if (document.getElementById('view-ygrowltv')?.classList.contains('active')) load();
})();
