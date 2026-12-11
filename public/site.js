'use strict';
(() => {
  const header = document.querySelector('header.top');
  const toggle = document.querySelector('.menu-toggle');
  const mobile = window.matchMedia('(max-width: 860px)');
  const filters = document.querySelector('.catalog-filters');
  const setMenu = open => {
    header.classList.toggle('menu-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.lastChild.textContent = open ? ' 關閉' : ' 選單';
  };
  if (header && toggle) {
    header.classList.add('menu-ready');
    toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setMenu(false); toggle.focus();
      }
    });
    document.addEventListener('click', event => {
      if (mobile.matches && !header.contains(event.target)) setMenu(false);
    });
    header.addEventListener('click', event => {
      if (event.target.closest('a') && mobile.matches) setMenu(false);
    });
    const resize = () => {
      setMenu(false);
      if (filters) filters.open = !mobile.matches;
    };
    mobile.addEventListener('change', resize);
    resize();
  }
  document.querySelectorAll('.tbl').forEach(table => {
    table.tabIndex = 0;
    table.setAttribute('role', 'region');
    table.setAttribute('aria-label', '資料表，可左右捲動檢視完整欄位');
  });
})();

(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const items = [...document.querySelectorAll('.reveal')];
  const counters = [...document.querySelectorAll('[data-count]')];
  const fmt = n => Math.round(n).toLocaleString('zh-TW');
  const count = el => {
    const to = Number(el.dataset.count); if (!Number.isFinite(to) || reduce) return;
    const t0 = performance.now(), dur = 1200;
    const step = t => { const k = Math.min(1, (t - t0) / dur); el.textContent = fmt(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  if (!('IntersectionObserver' in window) || reduce) return;
  const vh = window.innerHeight;
  items.forEach(el => { if (el.getBoundingClientRect().top > vh * 0.92) el.classList.add('pending'); });
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.remove('pending');
    e.target.querySelectorAll('[data-count]').forEach(count);
    io.unobserve(e.target);
  }), { rootMargin: '0px 0px -8% 0px' });
  items.forEach(el => io.observe(el));
  counters.filter(el => !el.closest('.reveal')).forEach(count);
})();

(() => {
  const box = document.querySelector('.h6-calc'); if (!box) return;
  const amt = box.querySelector('#c-amt'), out = box.querySelector('#c-out'), note = box.querySelector('#c-note');
  const d = box.dataset, f = n => Math.round(n).toLocaleString('zh-TW');
  const calc = () => {
    const a = Math.max(0, Number(amt.value) || 0);
    const size = box.querySelector('input[name="c-size"]:checked').value, kind = box.querySelector('input[name="c-kind"]:checked').value;
    const rate = Number(kind === 'first' ? d.first : d.repeat), cap = Number(size === 'sme' ? d.capSme : d.capLarge);
    const raw = a * rate / 100, v = Math.min(raw, cap);
    out.textContent = f(v);
    note.textContent = `以${kind === 'first' ? '首購' : '續購'}${rate}%估算${raw > cap ? `，已達${size === 'sme' ? '中小企業' : '中大型企業'}年度上限${f(cap)}元` : ''}。賣方須成立未滿${d.age}年，金額依審查核定。`;
  };
  box.addEventListener('input', calc); box.addEventListener('change', calc); calc();
})();

/* ---------- f8：小採、收藏比較、30秒配對 ---------- */
(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 小採：可收合，記住關閉狀態（同一工作階段）
  const bot = document.querySelector('.bot7');
  if (bot) {
    const bubble = bot.querySelector('.bot7-b'), me = bot.querySelector('.bot7-me');
    const set = open => { bot.classList.toggle('closed', !open); me.setAttribute('aria-expanded', String(open)); try { sessionStorage.setItem('bot7', open ? '1' : '0'); } catch (e) {} };
    let open = true; try { open = sessionStorage.getItem('bot7') !== '0'; } catch (e) {}
    if (window.matchMedia('(max-width: 560px)').matches && sessionStorage.getItem('bot7') === null) open = false;
    set(open);
    me.addEventListener('click', () => set(bot.classList.contains('closed')));
    bubble.querySelector('.bot7-x').addEventListener('click', () => { set(false); me.focus(); });
  }
  // 收藏與比較（最多3項，存在瀏覽器）
  const KEY = 'spp-fav', MAX = 3;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter(x => /^PL116-\d{4}$/.test(x.c)).slice(0, MAX); } catch (e) { return []; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} };
  const tray = document.querySelector('.cmp7');
  const render = () => {
    const v = read();
    document.querySelectorAll('.fav7').forEach(b => { const on = v.some(x => x.c === b.dataset.fav); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); b.firstElementChild.textContent = on ? '♥' : '♡'; });
    if (!tray) return;
    tray.hidden = !v.length;
    tray.querySelector('.cmp7-n b').textContent = v.length;
    const pics = tray.querySelector('.cmp7-pics'); pics.textContent = '';
    v.forEach(x => { const i = document.createElement('img'); i.src = x.i; i.alt = ''; pics.appendChild(i); });
    tray.querySelector('.cmp7-go').href = '/compare?' + v.map(x => 'c=' + encodeURIComponent(x.c)).join('&');
    document.body.classList.toggle('has-cmp', v.length > 0);
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('.fav7'); if (!b) return;
    e.preventDefault();
    let v = read(); const c = b.dataset.fav;
    if (v.some(x => x.c === c)) v = v.filter(x => x.c !== c);
    else {
      if (v.length >= MAX) { v.shift(); }
      const card = b.closest('.pc7, .pd-hero'); const img = card && card.querySelector('.pc7-pic img, .pd7-fig img');
      v.push({ c, i: img ? img.getAttribute('src') : '' });
      if (!reduce) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    }
    write(v); render();
  });
  if (tray) tray.querySelector('.cmp7-clr').addEventListener('click', () => { write([]); render(); });
  render();
  // 30秒配對：逐題前進
  const f = document.querySelector('.mq7-f');
  if (f) {
    const qs = [...f.querySelectorAll('.mq7-q')], dots = [...f.querySelectorAll('.mq7-prog span')], back = f.querySelector('.mq7-back'), go = f.querySelector('.mq7-go');
    let i = 0;
    const show = n => {
      i = n; qs.forEach((q, k) => { q.hidden = k !== i; }); dots.forEach((d, k) => d.classList.toggle('on', k <= i));
      back.hidden = i === 0; go.hidden = i < qs.length - 1 && !qs[i].querySelector('input:checked');
      go.textContent = i < qs.length - 1 ? '下一題' : '看配對結果';
    };
    f.classList.add('js');
    f.addEventListener('change', e => {
      if (!e.target.matches('input[type=radio]')) return;
      if (i < qs.length - 1) setTimeout(() => { show(i + 1); const first = qs[i].querySelector('input'); if (first) first.focus(); }, reduce ? 0 : 220);
      else go.hidden = false;
    });
    back.addEventListener('click', () => show(Math.max(0, i - 1)));
    f.addEventListener('submit', e => { if (i < qs.length - 1) { e.preventDefault(); if (qs[i].querySelector('input:checked')) show(i + 1); } });
    show(0);
  }
  // 配對結果金額跳動
  document.querySelectorAll('.mq7-big [data-count]').forEach(el => {
    const to = Number(el.dataset.count); if (!to || reduce) return;
    const t0 = performance.now(); const step = t => { const k = Math.min(1, (t - t0) / 1300); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString('zh-TW'); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
})();

(() => {
  // v7 新創城市：點大樓展開該主題解方（JS 停用時連結直接到找解方）
  const street = document.querySelector('.k-street'); if (!street) return;
  const blds = [...street.querySelectorAll('.k-bld')];
  const panels = [...document.querySelectorAll('.k-panel')];
  const drawer = document.getElementById('k-drawer');
  const show = (t, scroll) => {
    blds.forEach(b => { const on = b.dataset.t === t; b.classList.toggle('on', on); b.setAttribute('aria-expanded', String(on)); });
    panels.forEach(p => { p.hidden = p.dataset.t !== t; });
    if (scroll && drawer) {
      const r = drawer.getBoundingClientRect();
      if (r.top > window.innerHeight * 0.75 || r.top < 0) drawer.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }
  };
  blds.forEach(b => b.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); show(b.dataset.t, true);
  }));
  const first = panels.find(p => !p.hidden);
  show(first ? first.dataset.t : '1', false);
})();
document.querySelectorAll('.k-shelf').forEach(el => { el.scrollLeft = 0; });
