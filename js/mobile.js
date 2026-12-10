/* Mobile: hamburger buka/tutup laci menu (< 1100px) */
(function(){
  const mq = window.matchMedia('(max-width:1099px)');
  const body = document.body;
  const close = () => body.classList.remove('mob-nav-open');
  document.addEventListener('click', (e) => {
    if (!mq.matches) return;
    const ham = e.target.closest && e.target.closest('#crm-sidebar-toggle');
    if (ham) {
      e.preventDefault(); e.stopImmediatePropagation();
      body.classList.toggle('mob-nav-open');
      return;
    }
    if (!body.classList.contains('mob-nav-open')) return;
    const header = document.querySelector('header.top');
    if (header && !header.contains(e.target)) { close(); return; }
    if (e.target.closest('button[data-view], .creative-sidebar-sub, #logout-btn')) setTimeout(close, 60);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  mq.addEventListener ? mq.addEventListener('change', close) : mq.addListener(close);
  // jangan biar mod "sidebar tersembunyi" desktop ganggu susun atur telefon
  const vp = document.querySelector('meta[name=viewport]');
  if (!vp) { const m = document.createElement('meta'); m.name = 'viewport'; m.content = 'width=device-width, initial-scale=1'; document.head.appendChild(m); }

  // Grid yang terlalu sempit di telefon -> susun 2 lajur / 1 lajur
  let tmr = 0;
  function fitGrids(){
    tmr = 0;
    if (!mq.matches) return;
    const view = document.querySelector('.view.active') || document.querySelector('#app-shell > .wrap');
    if (!view) return;
    view.querySelectorAll('*').forEach((e) => {
      if (e.closest('table') || e.id === 'bw-board' || e.closest('#bw-board')) return;
      const cs = getComputedStyle(e);
      if (!cs.display.includes('grid')) return;
      const w = e.clientWidth; if (!w) return;
      const kids = [...e.children].filter((c) => c.offsetParent !== null);
      if (kids.length < 2) return;
      const cols = cs.gridTemplateColumns.split(' ').map(parseFloat).filter((n) => !isNaN(n));
      if (e.classList.contains('mob-g1') || e.classList.contains('mob-g2')) return;
      const sum = cols.reduce((a, b) => a + b, 0);
      if (sum > w + 4 && cols.length >= 2) { e.classList.add('mob-g1'); return; }
      if (cols.length >= 3) {
        const mn = Math.min(...cols), mx = Math.max(...cols);
        if (mn < 90 && mx / Math.max(mn, 1) < 1.6 && kids.length >= 3) e.classList.add('mob-g2');
      } else if (cols.length === 1 && kids.length >= 3 && w > 300) {
        const small = kids.every((c) => c.offsetHeight < 150 && (c.innerText || '').length < 90 && !c.querySelector('input,select,textarea,table,canvas,svg,img'));
        if (small) e.classList.add('mob-g2');
      }
    });
  }
  const sched = () => { if (!tmr) tmr = setTimeout(fitGrids, 350); };
  new MutationObserver(sched).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', () => setTimeout(sched, 50));
  window.addEventListener('resize', sched);
  sched();
})();
