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
})();
