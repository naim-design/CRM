/* Dashboard V8 — pilihan Projek berbilang + rasa "live" (kemas kini masa & animasi nombor) */
(() => {
  'use strict';
  const sel = document.getElementById('filter-kategori');
  const view = document.getElementById('view-dashboard');
  if (!sel || !view) return;
  const MULTI = '__MULTI__', LEADS = '__ALL_STAFF_LEADS__';
  const leads = () => (typeof STAFF_LEADS_PROJECTS !== 'undefined' ? STAFF_LEADS_PROJECTS : []);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));

  if (![...sel.options].some(o => o.value === MULTI)) { const o = new Option('Pelbagai projek', MULTI); o.hidden = true; sel.add(o); }
  const projects = () => [...sel.options].map(o => o.value).filter(v => v && v !== LEADS && v !== MULTI);

  let picked = new Set();
  const initFromSelect = () => {
    const v = sel.value;
    picked = new Set(v === MULTI ? (window.dashKatSel || []) : v === LEADS ? leads() : v ? [v] : []);
  };
  initFromSelect();

  const wrap = document.createElement('div');
  wrap.className = 'dkm';
  wrap.innerHTML = '<button type="button" class="dkm-btn" aria-haspopup="true" aria-expanded="false"><span class="dkm-label"></span><span class="dkm-count"></span><span class="dkm-caret"></span></button>' +
    '<div class="dkm-panel" hidden><div class="dkm-presets"></div><div class="dkm-list"></div><div class="dkm-foot"><span class="dkm-hint">Tanda satu atau lebih projek</span><button type="button" class="dkm-done">Siap</button></div></div>';
  sel.insertAdjacentElement('afterend', wrap);
  sel.classList.add('dkm-native');
  const btn = wrap.querySelector('.dkm-btn'), panel = wrap.querySelector('.dkm-panel');

  const chipsRow = document.createElement('div');
  chipsRow.className = 'dkm-chips';
  const filters = view.querySelector('.dash-v7-filters');
  if (filters) filters.insertAdjacentElement('afterend', chipsRow);

  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

  function label() {
    const arr = [...picked];
    if (!arr.length) return ['Semua Projek', ''];
    if (sameSet(arr, leads())) return ['Semua Projek Leads', arr.length];
    if (arr.length === 1) return [arr[0], ''];
    return [arr.length + ' projek dipilih', arr.length];
  }

  function paint() {
    const [l, c] = label();
    wrap.querySelector('.dkm-label').textContent = l;
    const cnt = wrap.querySelector('.dkm-count'); cnt.textContent = c; cnt.hidden = !c;
    const arr = [...picked], ld = leads();
    wrap.querySelector('.dkm-presets').innerHTML =
      '<button type="button" data-p="all" class="' + (!arr.length ? 'on' : '') + '">Semua Projek</button>' +
      (ld.length ? '<button type="button" data-p="leads" class="' + (sameSet(arr, ld) ? 'on' : '') + '">Semua Projek Leads (' + ld.length + ')</button>' : '') +
      '<button type="button" data-p="clear">Kosongkan</button>';
    wrap.querySelector('.dkm-list').innerHTML = projects().map(p =>
      '<label class="dkm-item' + (picked.has(p) ? ' on' : '') + '"><input type="checkbox" value="' + esc(p) + '"' + (picked.has(p) ? ' checked' : '') + '><span>' + esc(p) + '</span></label>').join('');
    chipsRow.innerHTML = arr.length > 1 && !sameSet(arr, ld)
      ? '<span class="dkm-chips-lbl">Projek dipilih:</span>' + arr.map(p => '<span class="dkm-chip">' + esc(p) + '<button type="button" data-x="' + esc(p) + '" aria-label="Buang ' + esc(p) + '">×</button></span>').join('')
      : '';
    chipsRow.hidden = !chipsRow.innerHTML;
  }

  let t = null;
  function apply() {
    const arr = [...picked];
    window.dashKatSel = arr;
    sel.value = !arr.length ? '' : arr.length === 1 ? arr[0] : sameSet(arr, leads()) ? LEADS : MULTI;
    paint();
    clearTimeout(t);
    t = setTimeout(() => sel.dispatchEvent(new Event('change', { bubbles: true })), 120);
  }

  btn.addEventListener('click', e => { e.stopPropagation(); const open = panel.hidden; panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); wrap.classList.toggle('open', open); });
  wrap.querySelector('.dkm-done').addEventListener('click', () => { panel.hidden = true; wrap.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); });
  document.addEventListener('click', e => { if (!wrap.contains(e.target) && !panel.hidden) { panel.hidden = true; wrap.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); } });
  panel.addEventListener('change', e => { const i = e.target.closest('input[type=checkbox]'); if (!i) return; i.checked ? picked.add(i.value) : picked.delete(i.value); apply(); });
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-p]'); if (!b) return; e.stopPropagation();
    picked = new Set(b.dataset.p === 'leads' ? leads() : []); apply();
  });
  chipsRow.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b) { picked.delete(b.dataset.x); apply(); } });
  sel.addEventListener('change', e => { if (e.isTrusted) { initFromSelect(); paint(); } });
  paint();

  /* ---------- live: masa kemas kini ---------- */
  const head = view.querySelector('.dashboard-v7-head > div');
  const stamp = document.createElement('div');
  stamp.className = 'dk-stamp';
  if (head) head.appendChild(stamp);
  const tick = () => { stamp.textContent = 'Dikemas kini ' + new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' }); };
  tick();
  if (typeof window.renderDashboard === 'function') {
    const orig = window.renderDashboard;
    window.renderDashboard = function () { const r = orig.apply(this, arguments); tick(); return r; };
  }

  /* ---------- animasi nombor KPI ---------- */
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const parse = s => { const m = String(s).match(/-?[\d,]*\.?\d+/); if (!m) return null; const raw = m[0], n = Number(raw.replace(/,/g, '')); if (!isFinite(n)) return null; const dec = (raw.split('.')[1] || '').length; return { n, dec, pre: s.slice(0, m.index), post: s.slice(m.index + raw.length), comma: raw.includes(',') || n >= 1000 }; };
  const fmtN = (n, dec, comma) => comma ? n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : n.toFixed(dec);
  const last = new WeakMap(); let busy = new WeakSet();
  const animate = el => {
    if (busy.has(el)) return;
    const txt = el.textContent, to = parse(txt), from = last.get(el);
    last.set(el, to ? to.n : null);
    el.classList.remove('dk-flash'); void el.offsetWidth; el.classList.add('dk-flash');
    if (reduce || !to || from == null || from === to.n) return;
    const t0 = performance.now(), dur = 700;
    busy.add(el);
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = to.pre + fmtN(from + (to.n - from) * e, to.dec, to.comma) + to.post;
      if (p < 1) requestAnimationFrame(step); else { el.textContent = txt; setTimeout(() => busy.delete(el), 0); }
    };
    requestAnimationFrame(step);
  };
  const vals = view.querySelectorAll('.dash-kpi-value');
  vals.forEach(el => { const p = parse(el.textContent); last.set(el, p ? p.n : null); });
  const mo = new MutationObserver(ms => { for (const m of ms) { const el = m.target.nodeType === 1 ? m.target : m.target.parentElement; const v = el && el.closest('.dash-kpi-value'); if (v && !busy.has(v)) animate(v); } });
  vals.forEach(el => mo.observe(el, { childList: true, characterData: true, subtree: true }));
})();
