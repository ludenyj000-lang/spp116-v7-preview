'use strict';
// 116年度新創採購網站｜民間採購整合雛形（本機示範）
// 零外部套件：Node 22+ 內建 http 與 node:sqlite。所有送出動作僅寫入本機測試資料庫，不寄信、不撥款、不對外連線。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const R = require('./rules');
const D = require('./db');

const db = D.open();
D.seed(db);

const PAGE_SIZE = 12;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n === null || n === undefined || n === '') ? '—' : Number(n).toLocaleString('zh-TW');
const themeName = id => (R.THEMES.find(t => t[0] === Number(id)) || [0, '未分類'])[1];
const P = () => D.params(db);
const now = () => P().sim_date;
function audit(actor, action, target, detail = '') {
  db.prepare('INSERT INTO audit(at,actor,action,target,detail) VALUES(?,?,?,?,?)').run(new Date().toISOString().replace('T', ' ').slice(0, 19), actor, action, target, detail);
}
function nextCase(prefix, table) {
  const y = '116';
  const c = db.prepare(`SELECT COUNT(*) c FROM ${table}`).get().c + 1;
  return `${prefix}${y}-${String(c).padStart(4, '0')}`;
}
function stClass(s) {
  if (s === '已核對') return 'ok';
  if (s === '待核對') return 'warn';
  if (s === '不予計入') return 'bad';
  if (['上架中', '核准上架', '核定', '已撥款', '形式初審通過', '單據初審通過', '開放洽詢'].includes(s)) return 'ok';
  if (['黃牌暫停', '待補正', '年度檢討健檢中', '待複審會議', '審查會議', '專家書審中', '書面審查中', '補助申請截止'].includes(s)) return 'warn';
  if (['紅牌下架', '退場下架', '不通過'].includes(s)) return 'bad';
  return '';
}
const st = s => `<span class="st ${stClass(s)}">${esc(s)}</span>`;

// ---------- layout ----------
const NAV = [
  ['/', '首頁'], ['/catalog', '找解方'], ['/reward', '採購獎勵'], ['/cases', '導入案例'], ['/listing', '新創上架'],
  ['/public', '機關與照護'], ['/news', '消息與制度'],
];
function layout(req, title, body, opt = {}) {
  const cur = opt.nav || req.urlObj.pathname;
  const navAlias = { '/gov': '/public', '/challenges': '/public', '/care': '/public', '/rules': '/news' };
  const admin = opt.admin;
  const nav = admin ? ADMIN_NAV(req) : NAV;
  const navHtml = nav.map(([h, t]) => `<li><a href="${h}"${(h === cur || h === navAlias[cur] || (h !== '/' && h !== '/admin' && cur.startsWith(h))) ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('');
  const banner = opt.banner ? pageBanner(opt.banner, opt.stats) : '';
  const inner = opt.full ? `${banner}${body}` : `${banner}<div class="wrap">${body}</div>`;
  return `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}｜新創採購（116示範雛形）</title><link rel="stylesheet" href="/static/site.css?v=k7d"><script src="/static/site.js?v=k7d" defer></script></head><body>
<a class="skip" href="#main">跳到主要內容</a>
<div class="demo" role="note">示範雛形｜資料為虛構，送出動作僅寫入本機測試資料庫，不寄信、不撥款。系統模擬日期：${esc(now())}${admin ? `｜後台身分：${esc(req.user.role)}${req.user.name ? '（' + esc(req.user.name) + '）' : ''}` : ''}</div>
<header class="top k-top ${admin ? 'adminnav' : ''}"><div class="wrap brandbar">
<a class="brand" href="${admin ? '/admin' : '/'}">${admin ? '' : '<img src="/static/img/logo.png" alt="新創採購 Public Procurement for Start-ups">'}<span><b>${admin ? '新創採購｜後台管理（示範）' : '新創採購'}</b><small>經濟部中小及新創企業署</small></span></a>
<button class="menu-toggle" type="button" aria-expanded="false" aria-controls="header-navigation header-actions"><span aria-hidden="true">☰</span> 選單</button>
<div class="cta-pills" id="header-actions">${admin ? '<a class="pill-btn ghost" href="/admin/logout">登出</a>' : '<a class="pill-btn ghost" href="/status">案件查詢</a><a class="pill-btn ghost" href="/listing">新創上架</a><a class="pill-btn orange" href="/catalog">找新創解方</a><a class="admin-link" href="/admin/login">後台</a>'}</div>
</div><nav id="header-navigation" class="main wrap" aria-label="主選單"><ul>${navHtml}</ul></nav></header>
<main id="main">${inner}</main>${admin ? '' : mascot(req)}
<footer class="k-foot"><div class="k-sky" aria-hidden="true"></div><div class="wrap fgrid">
<div><img class="flogo" src="/static/img/logo.png" alt="" width="132" height="52"><h4>新創採購 Public Procurement for Start-ups</h4>主辦：經濟部中小及新創企業署<br>執行：社團法人中華民國全國中小企業總會<br>服務窗口：02-2366-0812 分機283 蘇先生</div>
<div><h4>企業採購</h4><a href="/catalog">找新創解方</a><br><a href="/reward">民間採購獎勵</a><br><a href="/reward/calc">獎勵試算</a><br><a href="/cases">導入案例</a></div>
<div><h4>新創供應者</h4><a href="/listing">申請上架</a><br><a href="/listing/change">品項異動</a><br><a href="/listing/deal">成交回報</a><br><a href="/status">案件查詢</a></div>
<div><h4>機關與照護</h4><a href="/gov">政府共同供應契約</a><br><a href="/challenges">場域實證．共創解題</a><br><a href="/care">創新照護名錄</a><br><a href="/rules">制度說明</a></div>
</div><div class="wrap fnote">本雛形未連接正式資料庫、場域實證平台、共契系統或金流；插畫沿用新創採購既有主視覺及照護展素材，並以同風格新繪民間採購情境。</div></footer>
</body></html>`;
}
const BANNERS = {
  catalog: ['找新創解方', '經審查上架的新創產品與服務，從營運問題、主題與計價方式找起，可直接向新創洽購。', 'hero-v6.webp', '企業採購', 'private'],
  cases: ['導入案例', '同業怎麼導入新創解方：遇到什麼問題、怎麼試、導入後改變了什麼。', 'th-2.webp', '企業採購', 'private'],
  public: ['機關與照護', '政府共同供應契約、場域實證．共創解題、創新照護名錄；各項資格與有效期間分開認定。', 'ill-challenge.webp', '機關與照護', 'chal'],
  reward: ['民間採購獎勵', '向成立未滿8年之新創採購清單品項，完成交付啟用後，申請首購10%、續購5%獎勵。', 'ill-reward.webp', '企業採購', 'reward'],
  listing: ['新創申請上架', '上架民間採購清單，讓有需求的企業找到你；企業向你採購可申請獎勵。', 'ill-listing.webp', '新創上架', 'chal'],
  gov: ['政府共同供應契約', '機關可依共契直接訂購新創產品與服務。', 'p-cart.png', '機關與照護', 'gov'],
  challenges: ['場域實證．共創解題', '機關出題、新創解題，在真實場域驗證創新解方。', 'ill-challenge.webp', '機關與照護', 'chal'],
  care: ['創新照護名錄', '經遴選之創新照護產品與服務，協助照護機構導入。', 'ill-care.webp', '機關與照護', 'care'],
  rules: ['制度說明', '民間採購清單的主題、審查構面、上架後管理與獎勵規則。', 'th-6.webp', '消息與制度', 'private'],
  news: ['消息與制度', '受理時程、公告與制度文件；民間採購、共契、場域實證與照護名錄共用。', 'th-4.webp', '消息與制度', 'chal'],
  status: ['案件查詢', '以案號及聯絡信箱查詢上架、獎勵與成交回報案件進度。', 'ill-listing.webp', '新創上架', 'chal'],
};
const THEME_ICON = { 1: '⚙️', 2: '🏭', 3: '🌱', 4: '📣', 5: '🛡️', 6: '💰', 7: '🩺', 8: '🏪' };
const BANNER_X = {
  catalog: [['/reward/calc', '試算採購獎勵'], ['/cases', '看導入案例']],
  cases: [['/catalog', '找新創解方'], ['/reward', '採購獎勵規定']],
  public: [['/gov', '共同供應契約'], ['/challenges', '場域實證'], ['/care', '照護名錄']],
  reward: [['#calc', '先試算可得多少'], ['/reward/apply', '線上申請']],
  listing: [['/listing/apply', '線上申請上架'], ['/rules#listing', '審查標準']],
  gov: [['/public', '機關與照護入口']],
  challenges: [['/public', '機關與照護入口']],
  care: [['/public', '機關與照護入口']],
  rules: [['/reward', '採購獎勵'], ['/listing', '上架方式']],
  news: [['/rules', '制度說明']],
  status: [['/listing/deal', '成交回報'], ['/listing/change', '品項異動']],
};
function pageBanner(key, stats) {
  const b = BANNERS[key]; if (!b) return '';
  const cta = BANNER_X[key] || [];
  const st = stats && stats.length ? `<dl class="k-mstats">${stats.map(([k, v, u]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}<small>${esc(u || '')}</small></dd></div>`).join('')}</dl>` : '';
  return `<section class="pbanner k-mast k-${b[4]}"><div class="k-mast-t"><nav class="crumb" aria-label="麵包屑"><a href="/">首頁</a><span aria-hidden="true">／</span>${esc(b[3])}</nav><h1>${esc(b[0])}</h1><p class="lead">${esc(b[1])}</p>${cta.length ? `<p class="pb-cta">${cta.map(([h, t], i) => `<a class="${i ? 'pb-l' : 'pb-p'}" href="${h}">${esc(t)}</a>`).join('')}</p>` : ''}${st}</div><div class="k-mast-pic"><img src="/static/img/${b[2]}" alt="" width="640" height="420"></div></section>`;
}
const PD_IMG = new Set(fs.readdirSync(path.join(__dirname, 'public', 'img')).filter(f => /^pd-\d+\.webp$/.test(f)));
function pdImg(p) { const m = String(p.code || '').match(/^PL116-(\d{4})$/); const f = m ? `pd-${m[1].slice(2)}.webp` : ''; return PD_IMG.has(f) ? `/static/img/${f}` : `/static/img/th-${Number(p.theme) || 1}.webp`; }
// 表單頁外框：左側插畫與步驟說明，右側表單
function formShell(o) {
  return `<div class="fs7"><aside class="fs7-side"><img src="/static/img/${o.img}" alt="" width="640" height="420"><h2>${esc(o.sideTitle)}</h2>${o.steps ? `<ol class="fs7-steps">${o.steps.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span></li>`).join('')}</ol>` : ''}${o.tip ? `<p class="fs7-tip">${o.tip}</p>` : ''}</aside><div class="fs7-main"><p class="crumb"><a href="/">首頁</a>／${o.crumb}</p><h1>${esc(o.title)}</h1>${o.lead ? `<p class="lead">${o.lead}</p>` : ''}${o.body}</div></div>`;
}

function ADMIN_NAV(req) {
  const r = req.user.role;
  const all = [['/admin', '工作台'], ['/admin/listings', '上架審查'], ['/admin/review', '委員書審'], ['/admin/products', '品項管理'], ['/admin/changes', '異動申請'], ['/admin/deals', '成交回報'],
    ['/admin/rewards', '獎勵審查'], ['/admin/annual', '年度檢討'], ['/admin/params', '規則參數'], ['/admin/exports', '報表匯出'], ['/admin/audit', '操作紀錄'], ['/', '回前台']];
  if (r === '審查委員') return all.filter(x => ['/admin', '/admin/review', '/'].includes(x[0]));
  return all.filter(x => x[0] !== '/admin/review');
}

// ---------- helpers ----------
function qsAll(u, k) { return u.searchParams.getAll(k).filter(Boolean); }
function linkWith(u, changes) {
  const n = new URL(u.toString());
  for (const [k, v] of Object.entries(changes)) { n.searchParams.delete(k); if (v !== null && v !== undefined && v !== '') [].concat(v).forEach(x => n.searchParams.append(k, x)); }
  return n.pathname + (n.search || '');
}
function productCard(p) {
  const tags = String(p.tags || '').split(',').filter(Boolean).slice(0, 2);
  const q = p.quals ? p.quals.split('|')[0] : '';
  return `<article class="card prod pc7 t${Number(p.theme)}">${favBtn(p)}<a class="pc7-pic" href="/product/${esc(p.code)}" tabindex="-1" aria-hidden="true"><img src="${pdImg(p)}" alt="" loading="lazy" width="800" height="500">${p.reward_ok ? `<span class="pc7-rw">可申請獎勵 ${esc(P().first_rate)}%</span>` : ''}</a>
<div class="pc7-body"><p class="pc7-k">${esc(themeName(p.theme))}</p><h3><a href="/product/${esc(p.code)}">${esc(p.name)}</a></h3>
<p class="psum">${esc(String(p.summary || '').slice(0, 46))}${String(p.summary || '').length > 46 ? '…' : ''}</p>
<p class="pc7-org">${esc(p.org_name)}｜${esc(p.region)}</p>
<div class="pc-tags">${tags.map(t => `<span class="pill">${esc(t)}</span>`).join('')}${q ? `<span class="pill q">✓ ${esc(q)}</span>` : ''}</div></div>
<div class="pc7-foot"><span class="pc7-model">${esc(p.pricing_model)}</span><b>${esc(p.price_text)}</b></div>
${p.reward_ok ? `<span class="reward">可列入採購獎勵</span>` : `<span class="reward no">僅供選購比較，不列入採購獎勵</span>`}</article>`;
}
const PRODUCT_SQL = `SELECT p.*, o.name org_name, o.region, o.established, o.tax_id seller_tax_id,
  (SELECT group_concat(qual_type,'|') FROM qualifications q WHERE q.product_id=p.id) quals FROM products p JOIN orgs o ON o.id=p.org_id`;
function decorate(p) { p.reward_ok = R.yearsBetween(p.established, now()) < Number(P().startup_age_years); return p; }

function parseBody(req) {
  return new Promise((res, rej) => {
    let b = ''; req.on('data', c => { b += c; if (b.length > 1e6) { req.destroy(); rej(new Error('too large')); } });
    req.on('end', () => {
      const o = {}; const sp = new URLSearchParams(b);
      for (const [k, v] of sp) { if (k in o) o[k] = [].concat(o[k], v); else o[k] = v; }
      res(o);
    });
  });
}
function send(res, code, html, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(code, Object.assign({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'", 'Referrer-Policy': 'same-origin' }, extra));
  res.end(html);
}
function redirect(res, loc, cookie) { const h = { Location: encodeURI(decodeURI(loc)) }; if (cookie) h['Set-Cookie'] = cookie; res.writeHead(303, h); res.end(); }
function cookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(c => { const i = c.indexOf('='); if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); }); return o; }
function csv(rows) { return '\ufeff' + rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n'); }
const field = (name, label, val = '', type = 'text', extra = '') => `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(val)}" ${extra}>`;
const area = (name, label, val = '', extra = '') => `<label for="${name}">${label}</label><textarea id="${name}" name="${name}" ${extra}>${esc(val)}</textarea>`;
const sel = (name, label, opts, val = '', extra = '') => `<label for="${name}">${label}</label><select id="${name}" name="${name}" ${extra}>${opts.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;
const flow = (states, cur) => `<div class="flow" aria-label="流程">${states.map((s, i) => `${i ? '<i>→</i>' : ''}<span class="${s === cur ? 'on' : ''}">${esc(s)}</span>`).join('')}</div>`;

// ---------- public pages ----------
const PROBLEMS = {
  1: ['單據、簽核太花人力', '文件辨識、電子簽核、排程與知識管理'],
  2: ['產線品質、庫存掌握不即時', '瑕疵檢測、稼動預警、倉儲盤點'],
  3: ['電費與碳盤查壓力', '用電監測、需量控制、碳盤查'],
  4: ['客戶開發、客服量能不足', 'CRM、會員經營、智慧客服'],
  5: ['擔心資安事件與個資合規', '端點防護、備份、合規稽核'],
  6: ['記帳對帳、費用管理繁瑣', '智慧記帳、發票、比價分析'],
  7: ['員工健康與職場安全', '生理量測、照護感測、共融輔具'],
  8: ['空間管理、員工福利與禮贈', '門禁人流、空間預約、地方選品'],
};
// 示範導入案例（虛構）：正式版以真實案例、照片及授權取代
const CASES = [
  { id: 'c1', theme: 2, code: 'PL116-0003', buyer: '示範精密五金股份有限公司（中小企業・製造）', title: '夜班目檢漏看，先在一條產線試一站', problem: '金屬沖壓件外觀瑕疵靠人工目檢，夜班人力吃緊，客訴集中在細微刮傷。', how: '先在一條產線架設一站AI外觀瑕疵檢測，與品保人員目檢並行比對兩個月，確認判讀標準後才擴充。', result: '品保人員改為複核系統標記品項；並行期間的比對紀錄作為擴充第二條產線的依據。', reward: '首購（主題2）' },
  { id: 'c2', theme: 5, code: 'PL116-0011', buyer: '示範聯合會計師事務所（中小企業・專業服務）', title: '客戶資料多，先補端點防護', problem: '事務所保存大量客戶財務資料，同仁筆電在外使用，過去只靠一般防毒軟體。', how: '依端點數訂閱行為式偵測防護，先涵蓋保存客戶資料的電腦，再擴及全所。', result: '資訊委外人員可在同一後台查看警示與處理紀錄，事務所據以訂定內部資安作業程序。', reward: '首購（主題5）' },
  { id: 'c3', theme: 3, code: 'PL116-0006', buyer: '示範連鎖餐飲股份有限公司（中大型企業・服務業）', title: '供應鏈要求碳盤查，從門市用電開始', problem: '主要通路客戶要求提供碳排資料，門市用電與冷藏設備數據分散在各店。', how: '訂閱中小企業碳盤查SaaS，先以三家門市建立盤查範疇與資料蒐集流程，再複製到其他門市。', result: '總部可彙整各店用電與排放係數資料，回覆通路客戶的盤查問卷。', reward: '首購（主題3）' },
];
function caseCard(c) {
  return `<article class="case t${c.theme}"><p class="case-k">${esc(themeName(c.theme))}</p><h3><a href="/cases#${c.id}">${esc(c.title)}</a></h3><p class="muted">${esc(c.buyer)}</p><p>${esc(c.problem)}</p><a class="case-more" href="/cases#${c.id}">看導入過程</a></article>`;
}

// ---------- 導覽小幫手「小採」與互動功能 ----------
const BOT_TIPS = {
  '/': ['嗨！我是小採', '不知道從哪裡開始？回答 3 題，我幫你配對新創解方。', '/match', '30 秒配對'],
  '/catalog': ['找不到想要的？', '點上方的營運問題圖卡，或按 ♡ 收藏，最多 3 項可以並排比較。', '/match', '讓小採幫你配對'],
  '/reward': ['先算算看', '輸入採購金額，馬上知道大概能拿回多少。', '#calc', '去試算'],
  '/listing': ['新創看這裡', '近 5 年拿過本署獎項或實證通過，走快速通道最快。', '/listing/apply', '開始申請'],
  '/cases': ['同業怎麼做？', '每個案例下面都能直接看用到的解方。', '/catalog', '找解方'],
  '/match': ['慢慢選沒關係', '選錯了可以按「上一題」；結果頁也能換個問題重新配對。', '/catalog', '直接看全部解方'],
  '/compare': ['比較小技巧', '計價方式不同時，先換算成一年的總成本再比較。', '/catalog', '再加一項'],
};
function mascot(req) {
  const pth = req.urlObj.pathname;
  const t = BOT_TIPS[pth] || (pth.startsWith('/product/') ? ['喜歡這項？', '按 ♡ 收藏，再挑 1～2 項就能並排比較。', '#inquiry', '我要洽詢'] : ['需要幫忙嗎？', '告訴我你想解決的問題，我幫你找新創解方。', '/match', '30 秒配對']);
  return `<aside class="bot7" aria-label="導覽小幫手小採"><div class="bot7-b" id="bot7-b" role="status"><button class="bot7-x" type="button" aria-label="關閉提示">×</button><b>${esc(t[0])}</b><span>${esc(t[1])}</span><a href="${t[2]}">${esc(t[3])} →</a></div><button class="bot7-me" type="button" aria-controls="bot7-b" aria-expanded="true" aria-label="小採，導覽小幫手"><img src="/static/img/bot-wave.webp" alt="" width="257" height="420"></button></aside>
<div class="cmp7" hidden aria-live="polite"><span class="cmp7-n">已收藏 <b>0</b> 項</span><span class="cmp7-pics"></span><a class="cmp7-go" href="/compare">並排比較 →</a><button class="cmp7-clr" type="button">清除</button></div>`;
}
function favBtn(p) { return `<button class="fav7" type="button" data-fav="${esc(p.code)}" aria-pressed="false" aria-label="收藏 ${esc(p.name)}"><span aria-hidden="true">♡</span></button>`; }

const MATCH_SIZE = [['sme', '中小企業', '員工 200 人以下或資本額 1 億元以下'], ['large', '中大型企業', '超過中小企業規模']];
const MATCH_BUDGET = [['50000', '5 萬以下', '先小規模試用'], ['300000', '5～30 萬', '一個部門導入'], ['1000000', '30～100 萬', '跨部門或多點導入'], ['3000000', '100 萬以上', '整廠或全公司導入']];
function matchPage(req) {
  const u = req.urlObj; const p = P();
  const theme = Number(u.searchParams.get('theme')); const size = u.searchParams.get('size'); const budget = Number(u.searchParams.get('budget'));
  const done = R.THEMES.some(t => t[0] === theme) && ['sme', 'large'].includes(size) && budget > 0;
  if (!done) {
    const q1 = R.THEMES.map(t => `<label class="mq7-o img"><input type="radio" name="theme" value="${t[0]}" required${theme === t[0] ? ' checked' : ''}><span><img src="/static/img/th-${t[0]}.webp" alt="" loading="lazy"><b>${esc(PROBLEMS[t[0]][0])}</b></span></label>`).join('');
    const q2 = MATCH_SIZE.map(([v, t, d]) => `<label class="mq7-o"><input type="radio" name="size" value="${v}" required${size === v ? ' checked' : ''}><span><b>${t}</b><small>${d}</small></span></label>`).join('');
    const q3 = MATCH_BUDGET.map(([v, t, d]) => `<label class="mq7-o"><input type="radio" name="budget" value="${v}" required${budget === Number(v) ? ' checked' : ''}><span><b>${t}</b><small>${d}</small></span></label>`).join('');
    const body = `<section class="mq7"><div class="wrap mq7-in"><div class="mq7-bot"><img src="/static/img/bot-think.webp" alt="" width="236" height="420"><p class="mq7-say">回答 3 題，我幫你找出合適的新創解方，順便算算可以拿回多少獎勵。</p></div>
<form class="mq7-f" method="get" action="/match" data-steps="3"><p class="mq7-prog"><span class="on">1</span><i></i><span>2</span><i></i><span>3</span></p>
<fieldset class="mq7-q" data-step="1"><legend>Q1｜你的公司最想解決哪個問題？</legend><div class="mq7-grid g8">${q1}</div></fieldset>
<fieldset class="mq7-q" data-step="2"><legend>Q2｜公司規模？</legend><div class="mq7-grid g2">${q2}</div></fieldset>
<fieldset class="mq7-q" data-step="3"><legend>Q3｜這次大概想投入多少預算？</legend><div class="mq7-grid g4">${q3}</div></fieldset>
<p class="mq7-nav"><button class="mq7-back" type="button" hidden>上一題</button><button class="mq7-go" type="submit">看配對結果</button></p></form></div></section>`;
    return layout(req, '30秒配對新創解方', body, { nav: '/catalog', full: true });
  }
  const rate = Number(p.first_rate) / 100; const cap = Number(size === 'sme' ? p.buyer_cap_sme : p.buyer_cap_large);
  const est = Math.min(Math.round(budget * rate), cap);
  const rows = db.prepare(PRODUCT_SQL + ` WHERE p.status='上架中' AND p.theme=?`).all(theme).map(decorate)
    .map(x => ({ ...x, fit: (x.unit_price && x.unit_price <= budget ? 2 : 0) + (x.reward_ok ? 2 : 0) + Math.min(2, (x.deals || 0) / 5) }))
    .sort((a, b) => b.fit - a.fit).slice(0, 3);
  const also = R.THEMES.filter(t => t[0] !== theme).slice(0, 3);
  const body = `<section class="mq7 res"><div class="wrap mq7-in"><div class="mq7-bot"><img src="/static/img/bot-coin.webp" alt="" width="287" height="420"><p class="mq7-say">找到了！以首購 ${esc(p.first_rate)}% 估算，預算 ${money(budget)} 元大約可以拿回</p><p class="mq7-big"><b data-count="${est}">${money(est)}</b>元</p><p class="mq7-small">${est >= cap ? `已達${size === 'sme' ? '中小企業' : '中大型企業'}年度上限。` : ''}賣方須成立未滿${esc(p.startup_age_years)}年；實際金額依審查核定。</p></div>
<div class="mq7-r"><p class="mq7-k">${esc(PROBLEMS[theme][0])}｜${esc(themeName(theme))}</p><h1>為你配對 ${rows.length} 項新創解方</h1>
<div class="grid g3">${rows.map(productCard).join('') || '<p>這個主題目前沒有上架品項。</p>'}</div>
<p class="row mq7-act"><a class="x-btn dark" href="/catalog?theme=${theme}">看這個主題全部解方</a><a class="x-btn line" href="/reward/calc">用實際品項試算</a><a class="x-btn line" href="/match">重新配對</a></p>
<p class="mq7-also">也看看：${also.map(t => `<a href="/match?theme=${t[0]}&size=${esc(size)}&budget=${budget}">${esc(PROBLEMS[t[0]][0])}</a>`).join('')}</p></div></div></section>`;
  return layout(req, '配對結果', body, { nav: '/catalog', full: true });
}
function comparePage(req) {
  const codes = req.urlObj.searchParams.getAll('c').filter(c => /^PL116-\d{4}$/.test(c)).slice(0, 3);
  const rows = codes.map(c => db.prepare(PRODUCT_SQL + ` WHERE p.code=? AND p.status='上架中'`).get(c)).filter(Boolean).map(decorate);
  const p = P();
  if (!rows.length) return layout(req, '並排比較', `<div class="emp7"><img src="/static/img/bot-think.webp" alt="" width="236" height="420"><div><h1>還沒有收藏的解方</h1><p>在解方卡片右上角按 ♡ 收藏，最多 3 項，就能在這裡並排比較計價、交期、介接與獎勵。</p><p class="row"><a class="x-btn dark" href="/catalog">去找解方</a><a class="x-btn line" href="/match">30 秒配對</a></p></div></div>`, { nav: '/catalog' });
  const line = (k, f) => `<tr><th scope="row">${k}</th>${rows.map(r => `<td>${f(r)}</td>`).join('')}</tr>`;
  const body = `<h1 class="cmp7-h">並排比較 ${rows.length} 項解方</h1><div class="tbl cmp7-t"><table><thead><tr><th></th>${rows.map(r => `<th scope="col"><a href="/product/${esc(r.code)}"><img src="${pdImg(r)}" alt=""><b>${esc(r.name)}</b></a><small>${esc(r.org_name)}</small></th>`).join('')}</tr></thead><tbody>
${line('主題', r => esc(themeName(r.theme)))}${line('計價方式', r => `<b>${esc(r.pricing_model)}</b><br>${esc(r.price_text)}`)}${line('採購獎勵', r => r.reward_ok ? `<span class="ok7">✓ 首購${esc(p.first_rate)}%、續購${esc(p.repeat_rate)}%</span>` : '<span class="no7">不列入</span>')}
${line('交期', r => esc(r.lead_time))}${line('介接條件', r => esc(r.integration))}${line('保固', r => esc(r.warranty))}${line('資安', r => esc(r.security_level))}${line('資料遷移退場', r => esc(r.exit_terms))}${line('既有實績', r => esc(String(r.quals || '—').replace(/\|/g, '、')))}${line('', r => `<a class="x-btn dark" href="/product/${esc(r.code)}#inquiry">洽詢</a>`)}
</tbody></table></div><p class="muted">計價方式不同時（買斷、訂閱、按量），請換算為相同期間的總成本再比較。</p>`;
  return layout(req, '並排比較', body, { nav: '/catalog' });
}
function home(req) {
  const p = P();
  const all = db.prepare(PRODUCT_SQL + ` WHERE p.status='上架中' ORDER BY p.deals DESC, p.inquiries DESC`).all().map(decorate);
  const picks = all.slice(0, 10);
  const news = db.prepare('SELECT * FROM news ORDER BY date DESC LIMIT 4').all();
  const orgs = new Set(all.map(x => x.org_id)).size;
  const rw = R.rewardWindow(p, now()); const lw = R.listingWindowOpen(p, now());
  const bs = budgetStatus();
  const H = [0, 250, 310, 270, 330, 260, 300, 280, 320];
  const C = CASES[0]; const cp = db.prepare(PRODUCT_SQL + ' WHERE p.code=?').get(C.code);
  const hotTags = ['對帳', '碳盤查', '資安', 'AI客服', '瑕疵檢測', '門禁'].map(t => `<a href="/catalog?q=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('');
  const blds = R.THEMES.map(t => { const n = all.filter(x => Number(x.theme) === t[0]).length; return `<a class="problem k-bld t${t[0]}" href="/catalog?theme=${t[0]}" data-t="${t[0]}" style="--h:${H[t[0]]}px" aria-controls="k-drawer"><span class="k-pin">${n} 項解方</span><b>${esc(PROBLEMS[t[0]][0])}</b><small>${esc(t[1])}</small><span class="k-win" aria-hidden="true"></span><span class="k-door" aria-hidden="true">${t[0]}</span></a>`; }).join('');
  const panels = R.THEMES.map((t, i) => { const its = all.filter(x => Number(x.theme) === t[0]); return `<div class="k-panel t${t[0]}" data-t="${t[0]}"${i === 1 ? '' : ' hidden'}><div class="k-panel-art"><img src="/static/img/th-${t[0]}.webp" alt="" loading="lazy" width="720" height="600"></div><div class="k-panel-b"><p class="k-panel-k">主題${t[0]}｜${esc(t[1])}</p><h3>${esc(PROBLEMS[t[0]][0])}？</h3><p class="muted">${esc(PROBLEMS[t[0]][1])}</p><div class="k-chips">${its.map(x => `<a class="k-chip" href="/product/${esc(x.code)}"><img src="${pdImg(x)}" alt="" loading="lazy"><span><b>${esc(x.name)}</b><small>${esc(String(x.org_name).replace(/^示範/, ''))}｜${esc(x.price_text)}</small>${x.reward_ok ? `<i>可申請獎勵 ${esc(p.first_rate)}%</i>` : ''}</span></a>`).join('')}</div><a class="k-more" href="/catalog?theme=${t[0]}">看「${esc(t[1])}」全部解方 →</a></div></div>`; }).join('');
  const body = `
<section class="k-city" aria-labelledby="hero-title">
<div class="k-clouds" aria-hidden="true"><i style="width:170px;height:44px;top:70px;left:5%"></i><i style="width:120px;height:32px;top:170px;left:74%;animation-duration:55s"></i><i style="width:220px;height:56px;top:40px;left:46%;animation-duration:70s;opacity:.7"></i><img class="k-plane" src="/static/img/o-plane.png" alt=""></div>
<div class="wrap k-copy">
<p class="k-chip0"><b>116新制</b>企業向新創採購，政府給獎勵</p>
<h1 id="hero-title">逛逛新創城市<br>找到你的<em>營運解方</em></h1>
<p class="k-sub">${all.length} 項經審查的新創產品、${orgs} 家新創。點一棟大樓，看看這個領域有哪些解方；向成立未滿${esc(p.startup_age_years)}年新創採購，首購可領 <b>${esc(p.first_rate)}%</b> 採購獎勵。</p>
<form class="k-search" action="/catalog" method="get" role="search"><label class="sr" for="home-q">搜尋新創解方</label><input id="home-q" name="q" type="search" placeholder="想解決什麼問題？例如：對帳、碳盤查、資安"><button type="submit">找解方</button></form>
<p class="k-tags">${hotTags}</p>
<a class="mt7 k-match" href="/match"><img src="/static/img/bot-point.webp" alt="" width="312" height="420"><span><b>不知道從哪裡開始？</b><small>回答 3 題，小採幫你配對新創解方，順便算出可拿回的獎勵</small></span><em>30 秒配對 →</em></a>
</div>
<h2 class="k-sign"><span>從營運問題開始找</span>點大樓看解方 ↓</h2>
<div class="k-street" role="list">${blds}</div>
<div class="k-walk" aria-hidden="true"><img class="w1" src="/static/img/p-bagman.png" alt=""><img class="w2" src="/static/img/p-runwoman.png" alt=""></div>
<div class="k-road" aria-hidden="true"></div>
</section>
<section class="k-drawer" id="k-drawer" aria-live="polite">${panels}</section>

<div class="k-trio">
<section class="k-t k-rw"><p class="k-t-k">企業買方</p><h2>向新創採購，三步驟申請獎勵</h2>
<div class="k-rw-n"><b>${esc(p.first_rate)}<small>%</small></b><span>首購獎勵<br>續購 ${esc(p.repeat_rate)}%</span></div>
<ol class="k-rw-s"><li>找解方、洽供應者</li><li>採購、交付、啟用</li><li>每年6月、11月申請${rw ? `（第${rw.no}梯次受理中）` : ''}</li></ol>
<p class="k-btns"><a class="k-btn ink" href="/reward/calc">算算我能領多少 →</a><a class="k-btn" href="/reward">申請資格</a></p>
${bs.budget !== null ? `<p class="k-quota">本年度獎勵額度剩餘 <b>${money(bs.left)}</b> 元</p>` : ''}
<img class="k-t-img" src="/static/img/ill-reward.webp" alt="" loading="lazy"></section>
<section class="k-t k-ls"><p class="k-t-k">新創供應者</p><h2>申請上架民間採購清單，讓企業找到你</h2>
<p>近${esc(p.fast_track_years)}年內獲本署獎項、補助或場域實證通過者走快速通道，隨到隨審；其他產品依梯次公開徵求${lw ? '（受理中）' : ''}。</p>
<p class="k-btns"><a class="k-btn ink" href="/listing">了解上架方式 →</a><a class="k-btn" href="/listing/deal">成交回報</a></p>
<img class="k-t-img" src="/static/img/ill-listing.webp" alt="" loading="lazy"></section>
<a class="k-t k-cs" href="/cases#${C.id}"><p class="k-t-k">導入案例</p><blockquote>${esc(C.title)}</blockquote><p>${esc(C.result)}</p><p class="k-cs-by">${esc(C.buyer)}${cp ? `<br>使用解方：${esc(cp.name)}` : ''}</p><span class="k-more">看導入過程 →</span></a>
</div>

<section class="k-shelf-w"><div class="wrap"><div class="k-h"><h2>企業正在看的新創解方</h2><span class="k-h-s">← 左右滑動 →</span><a class="k-more" href="/catalog">全部 ${all.length} 項 →</a></div></div>
<div class="k-shelf">${picks.map(x => `<a class="k-pc t${Number(x.theme)}" href="/product/${esc(x.code)}"><span class="k-pc-img"><img src="${pdImg(x)}" alt="" loading="lazy" width="800" height="500"><em>${esc(themeName(x.theme))}</em></span><b>${esc(x.name)}</b><small>${esc(String(x.org_name).replace(/^示範/, ''))}</small><span class="k-pc-f"><span>${esc(x.price_text)}</span>${x.reward_ok ? '<i>獎勵</i>' : ''}</span></a>`).join('')}</div></section>

<section class="k-doors" aria-labelledby="doors-h"><h2 id="doors-h" class="k-doors-h">機關與照護機構</h2>
<a class="k-gt d-gov" href="/gov"><b>政府共同供應契約</b><span>機關依共契直接訂購新創產品</span><img src="/static/img/p-cart.png" alt="" loading="lazy"></a>
<a class="k-gt d-chal" href="/challenges"><b>場域實證．共創解題</b><span>機關出題、新創解題</span><img src="/static/img/ill-challenge.webp" alt="" loading="lazy"></a>
<a class="k-gt d-care" href="/care"><b>創新照護名錄</b><span>名錄品項與機構獎勵</span><img src="/static/img/ill-care.webp" alt="" loading="lazy"></a>
</section>

<section class="k-news"><div class="wrap"><div class="k-h"><h2>受理時程與消息</h2><a class="k-more" href="/news">更多消息 →</a></div>
<ul class="k-news-l">${news.map(n => `<li><time datetime="${esc(n.date)}">${esc(n.date.replace(/-/g, '/'))}</time><span class="cat">${esc(n.category)}</span><a href="/news#n${n.id}">${esc(n.title)}</a></li>`).join('')}</ul></div></section>`;
  return layout(req, '首頁', body, { full: true });
}

function casesPage(req) {
  const body = `<p class="lead k-lead">以下為示範案例，內容虛構。正式版刊登經企業同意之真實案例與場域照片，並區分實測結果、使用者回饋與預期效益。</p>
${CASES.map((c, i) => { const pr = db.prepare(PRODUCT_SQL + ' WHERE p.code=?').get(c.code); return `<article class="case-full k-spread t${c.theme}${i % 2 ? ' rev' : ''}" id="${c.id}"><figure class="k-spread-fig"><img src="${pr ? pdImg(pr) : `/static/img/th-${c.theme}.webp`}" alt="" loading="lazy"><figcaption>CASE ${String(i + 1).padStart(2, '0')}</figcaption></figure>
<div class="k-spread-b"><p class="case-k">${esc(themeName(c.theme))}｜${esc(c.reward)}</p><h2>${esc(c.title)}</h2><p class="muted">${esc(c.buyer)}</p><blockquote>${esc(c.result)}</blockquote>
<dl class="k-pqr"><div><dt>遇到的問題</dt><dd>${esc(c.problem)}</dd></div><div><dt>怎麼導入</dt><dd>${esc(c.how)}</dd></div><div><dt>導入後</dt><dd>${esc(c.result)}</dd></div></dl>
<p class="k-uses">採購獎勵：${esc(c.reward)}　｜　使用的解方：${pr ? `<a href="/product/${esc(pr.code)}">${esc(pr.name)}</a>（${esc(pr.org_name)}）` : '—'}</p>
<p class="k-btns"><a class="k-btn" href="/catalog?theme=${c.theme}">看同主題其他解方</a>${pr ? `<a class="k-btn ink" href="/product/${esc(pr.code)}">看這個解方</a>` : ''}</p></div></article>`; }).join('')}`;
  return layout(req, '導入案例', body, { nav: '/cases', banner: 'cases' });
}

function publicHub(req) {
  const body = `<p class="lead k-lead">機關、場域與照護機構的服務入口。共契立約、場域實證、照護名錄入選與民間採購清單上架，資格與有效期間分開認定。</p>
<div class="k-gates">
<a class="k-gate d-gov" href="/gov"><span class="k-gate-n">01</span><h3>政府共同供應契約</h3><p>我是機關，要找可直接訂購的新創品項與立約商。</p><img src="/static/img/p-cart.png" alt="" loading="lazy"><span class="k-gate-go">共契品項 →</span></a>
<a class="k-gate d-chal" href="/challenges"><span class="k-gate-n">02</span><h3>場域實證．共創解題</h3><p>我是機關或場域，有問題想請新創提出解方並實證。</p><img src="/static/img/ill-challenge.webp" alt="" loading="lazy"><span class="k-gate-go">題目與提案 →</span></a>
<a class="k-gate d-care" href="/care"><span class="k-gate-n">03</span><h3>創新照護名錄</h3><p>我是照護機構，要查名錄品項、期別與機構獎勵。</p><img src="/static/img/ill-care.webp" alt="" loading="lazy"><span class="k-gate-go">照護名錄 →</span></a>
</div>
<p class="muted" style="margin-top:20px">機關訂購共契品項，依共同供應契約規定於政府電子採購網共契系統辦理；場域實證之出題、提案與案件查詢沿用場域實證平台。</p>`;
  return layout(req, '機關與照護', body, { nav: '/public', banner: 'public' });
}

function catalog(req) {
  const u = req.urlObj; const p = P();
  const q = (u.searchParams.get('q') || '').trim();
  const themes = qsAll(u, 'theme').map(Number); const tags = qsAll(u, 'tag'); const regions = qsAll(u, 'region'); const quals = qsAll(u, 'qual'); const pricings = qsAll(u, 'pricing');
  const rewardOnly = u.searchParams.get('reward') === '1';
  const sort = u.searchParams.get('sort') || 'hot';
  const view = u.searchParams.get('view') === 'org' ? 'org' : 'product';
  let rows = db.prepare(PRODUCT_SQL + ` WHERE p.status='上架中'`).all().map(decorate);
  // 同維度 OR、跨維度 AND
  if (q) rows = rows.filter(r => [r.name, r.org_name, r.summary, r.scenario, r.tags].join(' ').toLowerCase().includes(q.toLowerCase()));
  if (themes.length) rows = rows.filter(r => themes.includes(Number(r.theme)));
  if (tags.length) rows = rows.filter(r => tags.some(t => String(r.tags).split(',').includes(t)));
  if (regions.length) rows = rows.filter(r => regions.includes(r.region));
  if (quals.length) rows = rows.filter(r => quals.some(x => String(r.quals || '').split('|').includes(x)));
  if (pricings.length) rows = rows.filter(r => pricings.some(x => String(r.pricing_model).includes(x)));
  if (rewardOnly) rows = rows.filter(r => r.reward_ok);
  const sorters = { hot: (a, b) => b.deals - a.deals || b.inquiries - a.inquiries, new: (a, b) => b.listed_at.localeCompare(a.listed_at) || b.id - a.id, views: (a, b) => b.views - a.views, name: (a, b) => a.name.localeCompare(b.name, 'zh-Hant') };
  rows.sort(sorters[sort] || sorters.hot);
  const allRegions = db.prepare('SELECT DISTINCT region FROM orgs ORDER BY region').all().map(r => r.region);
  const chk = (name, vals, cur) => vals.map(([v, t]) => `<label><input type="checkbox" name="${name}" value="${esc(v)}"${cur.map(String).includes(String(v)) ? ' checked' : ''}> ${esc(t)}</label>`).join('');
  const filters = `<form method="get" action="/catalog" aria-label="篩選條件">
${field('q', '關鍵字', q, 'search')}
<fieldset class="chk"><legend>主題分類</legend>${chk('theme', R.THEMES.map(t => [t[0], `${t[0]}. ${t[1]}`]), themes)}</fieldset>
<fieldset class="chk"><legend>跨領域標籤</legend>${chk('tag', R.TAGS.map(t => [t, t]), tags)}</fieldset>
<fieldset class="chk"><legend>既有實績／資格</legend>${chk('qual', R.QUALS.map(t => [t, t]), quals)}</fieldset>
<fieldset class="chk"><legend>計價模式</legend>${chk('pricing', ['買斷', '訂閱', '按量計費', '租賃', '單價', '專案計價'].map(t => [t, t]), pricings)}</fieldset>
<fieldset class="chk"><legend>所在地區</legend>${chk('region', allRegions.map(t => [t, t]), regions)}</fieldset>
<fieldset class="chk"><legend>採購獎勵</legend><label><input type="checkbox" name="reward" value="1"${rewardOnly ? ' checked' : ''}> 只看可列入採購獎勵之品項</label></fieldset>
<input type="hidden" name="sort" value="${esc(sort)}"><input type="hidden" name="view" value="${view}">
<div class="row"><button class="btn">套用篩選</button><a href="/catalog">清除條件</a></div></form>`;
  let list;
  if (view === 'org') {
    const by = new Map(); rows.forEach(r => { if (!by.has(r.org_id)) by.set(r.org_id, []); by.get(r.org_id).push(r); });
    list = `<p class="cat7-n">${by.size} 家供應者（${rows.length} 項品項）</p><div class="grid g2">${[...by.values()].map(ps => `<article class="card org7"><div class="org7-pics">${ps.slice(0, 3).map(x => `<img src="${pdImg(x)}" alt="" loading="lazy">`).join('')}</div><h3><a href="/org/${ps[0].org_id}">${esc(ps[0].org_name)}</a></h3><div class="muted">${esc(ps[0].region)}｜成立 ${esc(ps[0].established)}｜${ps.length} 項解方</div><ul>${ps.map(x => `<li><a href="/product/${x.code}">${esc(x.name)}</a></li>`).join('')}</ul></article>`).join('')}</div>`;
  } else {
    const page = Math.max(1, Number(u.searchParams.get('page') || 1)); const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const slice = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    list = `<p class="cat7-n">共 ${rows.length} 項相符品項</p>${rows.length ? `<div class="grid g3">${slice.map(productCard).join('')}</div>` : `<div class="emp7"><img src="/static/img/bot-think.webp" alt="" width="236" height="420"><div><h2>沒有符合條件的解方</h2><p>可以減少篩選條件，或換個說法搜尋。</p><p class="row"><a class="x-btn dark" href="/catalog">清除全部條件</a><a class="x-btn line" href="/match">讓小採幫你配對</a></p></div></div>`}
<nav class="pager" aria-label="分頁">${Array.from({ length: pages }, (_, i) => i + 1).map(n => n === page ? `<span aria-current="page">${n}</span>` : `<a href="${esc(linkWith(u, { page: n }))}">${n}</a>`).join('')}</nav>`;
  }
  const sortLinks = [['hot', '推薦'], ['new', '最新上架'], ['views', '瀏覽數'], ['name', '名稱']].map(([k, t]) => k === sort ? `<b>${t}</b>` : `<a href="${esc(linkWith(u, { sort: k, page: null }))}">${t}</a>`).join('｜');
  const all = db.prepare(`SELECT theme, COUNT(*) n FROM products WHERE status='上架中' GROUP BY theme`).all(); const byT = Object.fromEntries(all.map(r => [r.theme, r.n])); const total = all.reduce((a, r) => a + r.n, 0);
  const strip = `<nav class="th7" aria-label="依營運問題篩選"><a class="th7-c${themes.length ? '' : ' on'}" href="/catalog"><span class="th7-all">全部</span><b>全部解方</b><small>${total} 項</small></a>${R.THEMES.map(t => `<a class="th7-c t${t[0]}${themes.length === 1 && themes[0] === t[0] ? ' on' : ''}" href="/catalog?theme=${t[0]}"><img src="/static/img/th-${t[0]}.webp" alt="" loading="lazy"><b>${esc(PROBLEMS[t[0]][0])}</b><small>${byT[t[0]] || 0} 項</small></a>`).join('')}</nav>`;
  const chips = [];
  if (q) chips.push([`關鍵字：${q}`, linkWith(u, { q: null, page: null })]);
  themes.forEach(t => chips.push([themeName(t), linkWith(u, { theme: themes.filter(x => x !== t), page: null })]));
  tags.forEach(t => chips.push([t, linkWith(u, { tag: tags.filter(x => x !== t), page: null })]));
  quals.forEach(t => chips.push([t, linkWith(u, { qual: quals.filter(x => x !== t), page: null })]));
  pricings.forEach(t => chips.push([t, linkWith(u, { pricing: pricings.filter(x => x !== t), page: null })]));
  regions.forEach(t => chips.push([t, linkWith(u, { region: regions.filter(x => x !== t), page: null })]));
  if (rewardOnly) chips.push(['只看可列入獎勵', linkWith(u, { reward: null, page: null })]);
  const chipHtml = chips.length ? `<p class="ac7"><span>已選條件</span>${chips.map(([t, h]) => `<a href="${esc(h)}" aria-label="移除條件 ${esc(t)}">${esc(t)} <i aria-hidden="true">×</i></a>`).join('')}<a class="clr" href="/catalog">全部清除</a></p>` : '';
  const sortSeg = [['hot', '推薦'], ['new', '最新上架'], ['views', '瀏覽數'], ['name', '名稱']].map(([k, t]) => k === sort ? `<b aria-current="true">${t}</b>` : `<a href="${esc(linkWith(u, { sort: k, page: null }))}">${t}</a>`).join('');
  const viewSeg = view === 'org' ? `<a href="${esc(linkWith(u, { view: null }))}">品項</a><b aria-current="true">供應者</b>` : `<b aria-current="true">品項</b><a href="${esc(linkWith(u, { view: 'org', page: null }))}">供應者</a>`;
  const body = `${strip}
<div class="layout cat7"><aside><details class="catalog-filters" open><summary>篩選條件<span>主題、地區、資格與計價方式</span></summary>${filters}</details>
<a class="cat7-rw${rewardOnly ? ' on' : ''}" href="${esc(linkWith(u, { reward: rewardOnly ? null : '1', page: null }))}"><img src="/static/img/ill-reward.webp" alt="" loading="lazy"><b>${rewardOnly ? '已只看可申請獎勵' : '只看可申請獎勵的解方'}</b><small>賣方成立未滿${p.startup_age_years}年，採購可申請首購${p.first_rate}%</small></a></aside><section>
<div class="cat7-bar"><div class="seg7" aria-label="排序">${sortSeg}</div><div class="seg7" aria-label="檢視">${viewSeg}</div></div>
${chipHtml}${list}</section></div>`;
  return layout(req, '民間採購清單', body, { nav: '/catalog', banner: 'catalog', stats: [['上架解方', total, '項'], ['可申請獎勵', db.prepare(PRODUCT_SQL + ` WHERE p.status='上架中'`).all().map(decorate).filter(x => x.reward_ok).length, '項'], ['首購獎勵', p.first_rate, '%']] });
}

function productPage(req, code, msg = '') {
  const p0 = db.prepare(PRODUCT_SQL + ' WHERE p.code=?').get(code);
  if (!p0) return null;
  const p = decorate(p0);
  if (p.status !== '上架中' && !['黃牌暫停'].includes(p.status)) return layout(req, '品項已下架', `<h1>${esc(p.name)}</h1><div class="msg bad">此品項目前狀態為「${esc(p.status)}」，不在清單公開展示。</div><p><a href="/catalog">回民間採購清單</a></p>`, { nav: '/catalog' });
  if (p.status === '黃牌暫停') return layout(req, '品項暫停展示', `<h1>${esc(p.name)}</h1><div class="msg warn">此品項暫停展示，改善複查通過後恢復。</div><p><a href="/catalog">回民間採購清單</a></p>`, { nav: '/catalog' });
  db.prepare('UPDATE products SET views=views+1 WHERE id=?').run(p.id);
  const quals = db.prepare('SELECT * FROM qualifications WHERE product_id=?').all();
  const related = db.prepare(PRODUCT_SQL + ` WHERE p.status='上架中' AND p.theme=? AND p.id<>? ORDER BY p.deals DESC LIMIT 3`).all(p.theme, p.id).map(decorate);
  const tags = String(p.tags).split(',').filter(Boolean);
  const est = Number(String(p.unit_price || '').replace(/\D/g, '')) || 0;
  const body = `
<section class="pd-hero pd7 t${Number(p.theme)}"><div class="wrap pd-hero-in">
<div class="pd-main"><nav class="crumb" aria-label="麵包屑"><a href="/">首頁</a><span aria-hidden="true">／</span><a href="/catalog">找解方</a><span aria-hidden="true">／</span><a href="/catalog?theme=${Number(p.theme)}">${esc(themeName(p.theme))}</a></nav>
<figure class="pd7-fig"><img src="${pdImg(p)}" alt="${esc(p.name)}情境示意" width="800" height="500"></figure>
${msg}
<p class="pd-theme"><span>${THEME_ICON[Number(p.theme)] || '•'}</span>${esc(themeName(p.theme))}</p>
<h1>${esc(p.name)}</h1>
<p class="pd-sum">${esc(p.summary)}</p>
<p class="pd-tags">${tags.map(t => `<a class="pill" href="/catalog?tag=${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}${quals.map(q => `<span class="pill q">✓ ${esc(q.qual_type)}</span>`).join('')}</p>
<p class="pd-org">供應者　<a href="/org/${p.org_id}">${esc(p.org_name)}</a>　·　${esc(p.region)}　·　成立 ${esc(p.established)}</p>
</div>
<aside class="pd-buy" aria-label="價格與採購獎勵"><div class="pd7-fav">${favBtn(p)}<span>收藏比較</span></div>
<p class="pd-k">計價方式</p><p class="pd-price"><b>${esc(p.pricing_model)}</b>${esc(p.price_text)}</p>
${p.reward_ok ? `<div class="pd-reward"><b>可申請採購獎勵</b><span>首購 ${P().first_rate}%｜續購 ${P().repeat_rate}%</span>${est ? `<small>以參考單價 ${money(est)} 元計，首購約可得 <strong>${money(Math.round(est * Number(P().first_rate) / 100))}</strong> 元</small>` : ''}</div><a class="x-btn dark" href="/reward/calc?code=${esc(p.code)}">試算獎勵</a>` : `<div class="pd-reward no"><b>僅供選購比較</b><span>賣方成立已滿${P().startup_age_years}年，不列入買方採購獎勵</span></div>`}
<a class="x-btn line" href="#inquiry">我要洽詢</a>
<p class="pd-meta"><span>交期 ${esc(p.lead_time)}</span><span>保固 ${esc(p.warranty)}</span></p>
${p.reward_ok && est ? `<div class="pd7-bot"><img src="/static/img/bot-coin.webp" alt="" width="287" height="420"><p>首購這項，約可拿回 <b>${money(Math.min(Math.round(est * Number(P().first_rate) / 100), Number(P().buyer_cap_sme)))}</b> 元！</p></div>` : ''}
</aside>
</div></section>

<div class="wrap"><ol class="pd7-how"><li><span>1</span><b>洽詢供應者</b><small>說明需求、確認規格與報價</small></li><li><span>2</span><b>簽約、交付、啟用</b><small>雙方直接議約付款，保留契約、發票與啟用紀錄</small></li><li><span>3</span><b>${p.reward_ok ? '申請採購獎勵' : '成交回報'}</b><small>${p.reward_ok ? `每年6月、11月受理，首購${P().first_rate}%、續購${P().repeat_rate}%` : '供應者回報成交，計入民間採購商機'}</small></li></ol></div>
<div class="wrap pd-body">
<div class="pd-col">
<section class="pd-sec"><h2><span>01</span>適合什麼情境</h2><p class="pd-scene">${esc(p.scenario)}</p></section>
<section class="pd-sec"><h2><span>02</span>規格與導入條件</h2>
<dl class="pd-specs"><div><dt>規格</dt><dd>${esc(p.spec)}</dd></div><div><dt>版本</dt><dd>${esc(p.version)}</dd></div><div><dt>介接條件</dt><dd>${esc(p.integration)}</dd></div><div><dt>交期</dt><dd>${esc(p.lead_time)}</dd></div><div><dt>保固</dt><dd>${esc(p.warranty)}</dd></div><div><dt>資安</dt><dd>${esc(p.security_level)}</dd></div><div class="w"><dt>資料遷移退場</dt><dd>${esc(p.exit_terms)}</dd></div></dl></section>
<section class="pd-sec"><h2><span>03</span>既有實績／資格</h2>${quals.length ? `<ul class="pd-quals">${quals.map(q => `<li><b>✓</b>${esc(q.qual_type)}${q.end_date ? `<small>有效至 ${esc(q.end_date)}</small>` : ''}</li>`).join('')}</ul>` : '<p class="muted">經公開徵求專家審查上架，未登錄其他政府資格。</p>'}<p class="muted">清單上架、共契立約、照護名錄與實證身分分別管理，各有適用期間。</p></section>
<p class="muted pd-code">清單編號 ${esc(p.code)}｜上架日 ${esc(p.listed_at)}（${p.track === 'fast' ? '快速通道' : '公開徵求'}）</p>
</div>
<div class="pd-col side">
<form class="card pd-form" id="inquiry" method="post" action="/product/${esc(p.code)}/inquiry"><h2>我要洽詢（模擬）</h2>
${field('company', '企業名稱', '', 'text', 'required maxlength="80"')}${area('need', '需求說明', '', 'required maxlength="500"')}
<p class="muted">示範版只記錄洽詢次數，不轉寄廠商；請勿輸入真實個資。</p><button class="btn">送出洽詢</button></form>
<details class="card pd-report"><summary>品項資訊有誤？問題通報</summary><form method="post" action="/product/${esc(p.code)}/report">
${sel('reason', '通報事由', ['實際報價高於公告上限', '交期延宕', '規格與公告不符', '客服履約異常', '其他'])}<button class="btn sec">送出通報</button></form></details>
<p class="pd-sup"><a href="/listing/change?code=${esc(p.code)}">供應者：申請品項異動</a><a href="/listing/deal?code=${esc(p.code)}">供應者：回報成交</a></p>
</div>
</div>
${related.length ? `<div class="wrap"><div class="x-h"><p>Related</p><h2>同主題的<em>其他解方</em></h2><a class="x-more" href="/catalog?theme=${Number(p.theme)}">看全部</a></div><div class="grid g3">${related.map(productCard).join('')}</div></div>` : ''}`;
  return layout(req, p.name, body, { nav: '/catalog', full: true });
}

function orgPage(req, id) {
  const o = db.prepare('SELECT * FROM orgs WHERE id=?').get(id); if (!o) return null;
  const ps = db.prepare(PRODUCT_SQL + ` WHERE p.org_id=? AND p.status='上架中'`).all(id).map(decorate);
  const gov = db.prepare('SELECT * FROM gov_items WHERE org_id=?').all(id);
  const care = db.prepare('SELECT * FROM care_items WHERE org_id=?').all(id);
  const body = `<section class="k-badge"><div class="k-badge-card"><div class="org-av" aria-hidden="true">${esc(String(o.name).replace(/^示範/, '').slice(0, 2))}</div><div><nav class="crumb" aria-label="麵包屑"><a href="/">首頁</a><span aria-hidden="true">／</span><a href="/catalog?view=org">供應者</a></nav><h1>${esc(o.name)}</h1><p class="org-chips"><span>📍 ${esc(o.region)}</span><span>🗓️ 成立 ${esc(o.established)}</span><span>🏷️ ${esc(o.org_type)}</span><span>📦 上架 ${ps.length} 項</span></p></div></div>
<div class="k-badge-info"><div><h2>本業</h2><p>${esc(o.business)}</p></div><div><h2>技術能力</h2><p>${esc(o.tech)}</p></div><p class="muted">公開業務窗口：${esc(o.contact_public)}</p></div></section>
<h2 class="k-h2">民間採購清單品項（${ps.length}）</h2><div class="grid g3">${ps.map(productCard).join('') || '<p>無</p>'}</div>
<h2 class="k-h2">其他資格</h2><div class="tbl"><table><tr><th>類別</th><th>項目</th><th>期別／標案</th><th>有效期間</th></tr>
${gov.map(g => `<tr><td>共同供應契約</td><td>${esc(g.name)}</td><td>${esc(g.tender)}</td><td>至 ${esc(g.valid_to)}</td></tr>`).join('')}
${care.map(c => `<tr><td>創新照護名錄</td><td>${esc(c.name)}</td><td>${esc(c.period)}</td><td>${esc(c.valid_from)}～${esc(c.valid_to)}</td></tr>`).join('')}
${!gov.length && !care.length ? '<tr><td colspan="4">無</td></tr>' : ''}</table></div>`;
  return layout(req, o.name, body, { nav: '/catalog' });
}

function listingIntro(req) {
  const p = P();
  const line = (cls, name, sub, stations, extra) => `<section class="k-line ${cls}"><header><span class="k-line-badge">${cls === 'fast' ? 'A' : 'B'}</span><div><h2>${name}</h2><small>${sub}</small></div></header>${extra}<ol class="k-stops">${stations.map(([t, d], i) => `<li${i === stations.length - 1 ? ' class="end"' : ''}><b>${t}</b><span>${d}</span></li>`).join('')}</ol></section>`;
  const body = `<p class="lead k-lead">不限企業規模及成立年限，凡依法設立登記、具創新性與市場化之產品或服務均可申請。品項須可獨立操作、交易及交付；純人力勞務外包或純顧問諮詢不予納入。</p>
<h2 class="k-h2">兩條路線，選一條上架</h2>
<div class="k-lines">
${line('fast', '快速通道', '形式核對｜隨到隨審', [['已送出', '線上填表與佐證清單'], ['形式初審通過', `${p.intake_days} 個工作天內完成，缺件通知補正`], ['核准上架', '按月批次上架']], `<p>近${p.fast_track_years}年內曾獲本署（或經本署認列之跨機關）獎項、補助計畫或場域實證通過之成果。</p><ul class="k-tick"><li>創新研究獎</li><li>新創事業獎</li><li>場域實證．共創解題</li><li>創新照護名錄</li><li>共契立約品項</li><li>社會創新組織登錄</li></ul><p class="muted">免實質技術審查，採要件符合檢核；${Number(p.require_version_check) ? '上架版本與原通過版本不同者，須補充版本差異說明。' : ''}${Number(p.fast_track_rolling) ? '隨到隨審、按月批次上架。' : ''}</p>`)}
${line('open', '公開徵求', '資格初審＋專家評分', [['已送出', `受理梯次：${esc(p.listing_windows.replace(/;/g, '、'))}`], ['形式初審通過', '資格與文件檢核'], ['專家書審中', `每案至少${p.min_reviewers}位委員`], ['待複審會議', `單價逾${money(p.meeting_price)}元或意見分歧者實機展示`], ['核准上架', `總平均${p.pass_avg}分以上且四構面達底線`]], `<p>未具上述實績，但具技術／服務創新性與民間市場應用潛力者。</p><div class="k-score"><div><b>${p.min_reviewers}</b><span>位以上委員</span></div><div><b>${p.pass_avg}</b><span>分平均門檻</span></div><div><b>4</b><span>構面皆達底線</span></div></div>`)}
</div>
<section class="k-after"><img src="/static/img/ill-deal.webp" alt="" loading="lazy"><div><h2>上架以後</h2><ol><li><b>被企業看見</b>品項列入民間採購清單，可依問題、主題與計價方式被搜尋。</li><li><b>買方可申請獎勵</b>成立未滿${p.startup_age_years}年的新創品項，企業採購可申請首購${p.first_rate}%、續購${p.repeat_rate}%。</li><li><b>成交請回報</b>計入民間採購商機與年度檢討；滿${p.zero_sale_days}日零成交進入健檢。</li></ol></div></section>
<p class="k-btns end"><a class="k-btn ink" href="/listing/apply">線上申請上架</a><a class="k-btn" href="/listing/deal">成交回報</a><a class="k-btn" href="/status">案件查詢</a><a class="k-btn" href="/rules#listing">審查標準</a></p>`;
  return layout(req, '上架申請', body, { nav: '/listing', banner: 'listing' });
}

function listingForm(req, v = {}, errors = []) {
  const p = P();
  const docs = ['公司或商業設立登記證明', '無欠稅及非拒絕往來廠商切結書', '產品規格型錄', '功能說明與操作畫面', '民間企業應用情境說明書', '完整價格表', '標準化買賣／授權契約條款', '資安自我檢核表', '弱點掃描／滲透測試／ISO 27001報告', '近年計畫或獎項證明', '既有民間交易或場域實證佐證'];
  const checked = [].concat(v.attachments || []);
  const body0 = `${errors.length ? `<div class="msg bad" role="alert"><b>尚未符合送件要件：</b><ul>${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
<form method="post" action="/listing/apply">
<fieldset><legend>申請路徑</legend>${sel('track', '路徑', [['fast', '快速通道（形式核對）'], ['general', '公開徵求（專家評分）']], v.track || 'fast')}</fieldset>
<fieldset><legend>企業基本資料</legend><div class="grid g2"><div>${field('org_name', '企業名稱', v.org_name, 'text', 'required maxlength="80"')}</div><div>${field('tax_id', '統一編號（8碼）', v.tax_id, 'text', 'required pattern="\\d{8}"')}</div>
<div>${field('established', '核准設立日期', v.established, 'date', 'required')}</div><div>${field('capital', '資本額（元）', v.capital, 'number', 'min="0"')}</div><div>${field('contact_email', '聯絡信箱（案件查詢用）', v.contact_email, 'email', 'required')}</div></div></fieldset>
<fieldset><legend>產品／服務資訊</legend><div class="grid g2"><div>${field('product_name', '品項名稱', v.product_name, 'text', 'required maxlength="80"')}</div>
<div>${sel('theme', '主題分類', R.THEMES.map(t => [t[0], `${t[0]}. ${t[1]}`]), v.theme)}</div>
<div class="chk"><span>跨領域標籤</span>${R.TAGS.map(t => `<label><input type="checkbox" name="tags" value="${t}"${[].concat(v.tags || []).includes(t) ? ' checked' : ''}> ${t}</label>`).join('')}</div>
<div>${field('version', '版本', v.version)}</div></div>
${area('summary', '品項簡介', v.summary, 'required maxlength="600"')}${area('scenario', '民間企業應用情境（對應主題）', v.scenario, 'maxlength="800"')}
<div class="grid g2"><div>${sel('pricing_model', '計價模式', ['', '買斷', '訂閱', '按量計費', '買斷＋年維護', '租賃', '單價', '專案計價'], v.pricing_model)}</div><div>${field('price_text', '價格說明（含授權維護費）', v.price_text)}</div>
<div>${field('unit_price', '代表單價（元，供複審門檻判斷）', v.unit_price, 'number', 'min="0"')}</div><div>${field('lead_time', '交期', v.lead_time)}</div>
<div>${field('integration', '軟硬體介接條件', v.integration)}</div><div>${field('warranty', '保固', v.warranty)}</div></div>
${area('exit_terms', '資料遷移退場規範', v.exit_terms)}
<div class="chk"><label><input type="checkbox" name="deliverable" value="1"${v.deliverable ? ' checked' : ''}> 本品項可獨立操作、交易及交付（非純人力勞務外包或純顧問諮詢）</label>
<label><input type="checkbox" name="security_self_check" value="1"${v.security_self_check ? ' checked' : ''}> 已完成資安自我檢核表</label>
<label><input type="checkbox" name="high_security" value="1"${v.high_security ? ' checked' : ''}> 涉及雲端系統、個資處理或高度資安需求</label>
<label><input type="checkbox" name="security_report" value="1"${v.security_report ? ' checked' : ''}> 已檢附弱點掃描、滲透測試、ISO 27001或相關檢測報告</label></div></fieldset>
<fieldset><legend>既有實績（快速通道必填；公開徵求可填）</legend><div class="grid g2"><div>${sel('qual_type', '實績類別', [''].concat(R.QUALS), v.qual_type)}</div><div>${field('qual_ref', '計畫／獎項名稱或案號', v.qual_ref)}</div>
<div>${field('qual_date', '通過或獲獎日期', v.qual_date, 'date')}</div><div>${sel('version_same', '上架版本與原通過版本', [['1', '相同'], ['0', '已迭代或不同']], v.version_same ?? '1')}</div></div>
${area('version_note', '版本差異說明（版本不同時填寫）', v.version_note)}<p class="muted">快速通道採認年限：近${p.fast_track_years}年（後台可調）。</p></fieldset>
<fieldset class="chk"><legend>已備妥之電子佐證（示範版僅登錄文件項目，不上傳檔案）</legend>${docs.map(d => `<label><input type="checkbox" name="attachments" value="${d}"${checked.includes(d) ? ' checked' : ''}> ${d}</label>`).join('')}</fieldset>
<p class="muted">示範資料請勿填入真實個資或營業秘密。</p><button class="btn">送出申請</button></form>`;
  const body = formShell({ title: '線上申請上架', crumb: '<a href="/listing">新創上架</a>', img: 'ill-listing.webp', sideTitle: '四段填寫，約15分鐘', lead: '快速通道與公開徵求共用同一份表單；送出時系統會先預檢，缺漏項目於形式初審通知補正。', steps: [['申請路徑', '有近' + p.fast_track_years + '年政府獎項或實證成果走快速通道'], ['企業基本資料', '統編、設立日期、聯絡信箱'], ['產品／服務資訊', '情境、計價、交期、介接、保固、退場'], ['既有實績與佐證', '獎項或計畫證明、電子佐證清單']], tip: `形式初審 ${p.intake_days} 個工作天內完成；案號可在「案件查詢」追蹤。`, body: body0 });
  return layout(req, '線上申請上架', body, { nav: '/listing' });
}

function bool(v) { return v === '1' || v === 1 || v === true ? 1 : 0; }
function submitListing(req, b) {
  const p = P();
  const app = { ...b, deliverable: bool(b.deliverable), security_self_check: bool(b.security_self_check), high_security: bool(b.high_security), security_report: bool(b.security_report), version_same: Number(b.version_same ?? 1), theme: Number(b.theme) };
  const errs = [];
  if (!/^\d{8}$/.test(b.tax_id || '')) errs.push('統一編號應為8碼數字');
  for (const [k, t] of [['org_name', '企業名稱'], ['product_name', '品項名稱'], ['summary', '品項簡介'], ['established', '核准設立日期'], ['contact_email', '聯絡信箱']]) if (!String(b[k] || '').trim()) errs.push(`請填寫${t}`);
  const issues = R.screenListing(p, app, { capital: b.capital });
  // 送件即擋：路徑不符或必填欄缺漏；其他資料缺漏列入形式初審補正
  const blocking = issues.filter(x => /應改走公開徵求|非受理梯次|方案一|資本額未達|優先主題|快速通道須填寫|可獨立操作/.test(x));
  if (errs.length || blocking.length) return listingForm(req, b, errs.concat(blocking));
  const caseNo = nextCase('LA', 'listing_apps');
  const due = R.addWorkdays(now(), Number(p.intake_days));
  db.prepare(`INSERT INTO listing_apps(case_no,track,state,org_name,tax_id,established,capital,contact_email,product_name,theme,tags,summary,scenario,version,pricing_model,price_text,unit_price,lead_time,integration,warranty,exit_terms,deliverable,security_self_check,high_security,security_report,qual_type,qual_ref,qual_date,version_same,version_note,attachments,screen_issues,due_date,submitted_at)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(caseNo, b.track === 'general' ? 'general' : 'fast', '已送出', b.org_name, b.tax_id, b.established, Number(b.capital || 0), b.contact_email, b.product_name, app.theme, [].concat(b.tags || []).join(','), b.summary, b.scenario || '', b.version || '', b.pricing_model || '', b.price_text || '', Number(b.unit_price || 0), b.lead_time || '', b.integration || '', b.warranty || '', b.exit_terms || '', app.deliverable, app.security_self_check, app.high_security, app.security_report, b.qual_type || '', b.qual_ref || '', b.qual_date || '', app.version_same, b.version_note || '', [].concat(b.attachments || []).join('|'), JSON.stringify(issues), due, now());
  audit('申請者', '送出上架申請', caseNo, b.track);
  return layout(req, '申請已送出', `<h1>申請已送出</h1><div class="msg ok">案號 <b>${caseNo}</b>。形式初審預定於 ${due} 前完成（${p.intake_days}個工作天，未計國定假日）。</div>
${issues.length ? `<div class="msg warn"><b>系統預檢發現下列事項，初審時可能通知補正：</b><ul>${issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>` : ''}
<p><a href="/status?case=${caseNo}&email=${encodeURIComponent(b.contact_email)}">查詢案件進度</a></p>`, { nav: '/listing' });
}

function statusPage(req) {
  const u = req.urlObj; const cn = (u.searchParams.get('case') || '').trim(); const em = (u.searchParams.get('email') || '').trim();
  let result = '';
  if (cn) {
    const a = db.prepare('SELECT * FROM listing_apps WHERE case_no=? AND contact_email=?').get(cn, em)
      || db.prepare('SELECT * FROM rewards WHERE case_no=? AND contact_email=?').get(cn, em)
      || db.prepare('SELECT * FROM change_reqs WHERE case_no=?').get(cn);
    if (!a) result = '<div class="msg bad">查無案件，請確認案號與聯絡信箱。</div>';
    else {
      const states = cn.startsWith('LA') ? (a.track === 'fast' ? ['已送出', '待補正', '形式初審通過', '核准上架', '不通過'] : R.LISTING_STATES) : cn.startsWith('RW') ? R.REWARD_STATES : ['已送出', '已更新', '退回'];
      result = `<div class="card"><h2 style="margin-top:0">${esc(cn)}｜${st(a.state)}</h2>${flow(states, a.state)}
<dl class="kv"><dt>送出日</dt><dd>${esc(a.submitted_at)}</dd>${a.due_date ? `<dt>預定處理期限</dt><dd>${esc(a.due_date)}</dd>` : ''}${a.decision_note || a.note ? `<dt>說明</dt><dd>${esc(a.decision_note || a.note)}</dd>` : ''}
${a.subsidy !== undefined && a.subsidy !== null ? `<dt>試算／核定獎勵</dt><dd>${money(a.subsidy)} 元（${esc(a.kind || '')}）</dd>` : ''}</dl></div>`;
    }
  }
  return layout(req, '案件查詢', `<div class="st7 k-kiosk"><img src="/static/img/ill-search.webp" alt="" loading="lazy"><div><h2>輸入案號與聯絡信箱</h2><p class="muted">上架申請（LA）、獎勵申請（RW）、成交回報與品項異動案件皆可查詢；信箱不符時不顯示任何資訊。</p></div></div><form method="get" class="card" action="/status"><div class="grid g2"><div>${field('case', '案號', cn, 'text', 'required')}</div><div>${field('email', '聯絡信箱', em, 'email')}</div></div><button class="btn">查詢</button></form>${result}`, { nav: '/listing', banner: 'status' });
}

function changeForm(req, msg = '') {
  const code = req.urlObj.searchParams.get('code') || '';
  return layout(req, '品項異動申請', formShell({ title: '品項異動快速申請', crumb: '<a href="/listing">新創上架</a>', img: 'ill-listing.webp', sideTitle: '異動處理時間', steps: [['形式異動', `文字勘誤、窗口變更、降價、新增案例：${P().minor_change_days}個工作天`], ['實質異動', `主要功能、新版本、價格調整：${P().major_change_days}個工作天`]], body: `${msg}<p class="lead">形式異動（文字勘誤、窗口變更、降價優惠、新增成功案例）${P().minor_change_days}個工作天內更新；實質異動（主要功能模組、新版本、價格調整）檢附新版規格與價格說明，${P().major_change_days}個工作天內更新。</p>
<form method="post" action="/listing/change" class="card">${field('code', '清單編號', code, 'text', 'required')}${field('tax_id', '供應者統一編號（身分核對）', '', 'text', 'required pattern="\\d{8}"')}
${sel('kind', '異動類型', [['minor', '形式異動'], ['major', '實質異動']])}${area('content', '異動內容', '', 'required maxlength="1000"')}<button class="btn">送出</button></form>` }), { nav: '/listing' });
}

function dealForm(req, msg = '') {
  const code = req.urlObj.searchParams.get('code') || '';
  return layout(req, '成交回報', formShell({ title: '供應者成交回報', crumb: '<a href="/listing">新創上架</a>', img: 'ill-deal.webp', sideTitle: '為什麼要回報', lead: '清單品項之民間成交（含未申請採購獎勵者）請於成交後回報，作為清單銷售數據、年度檢討及民間採購商機統計依據。', steps: [['計入商機', '核對發票後計入民間採購商機'], ['避免零成交健檢', '成交紀錄用於年度檢討'], ['不重複計算', '同一張發票已由買方申請獎勵者，以獎勵案件為準']], tip: '執行團隊以發票號碼核對。', body: `${msg}
<form method="post" action="/listing/deal" class="card"><div class="grid g2"><div>${field('code', '清單編號', code, 'text', 'required')}</div><div>${field('tax_id', '供應者統一編號（身分核對）', '', 'text', 'required pattern="\\d{8}"')}</div>
<div>${field('buyer_name', '買方名稱', '', 'text', 'required')}</div><div>${field('buyer_tax_id', '買方統一編號', '', 'text', 'required pattern="\\d{8}"')}</div>
<div>${field('amount', '成交未稅金額（元）', '', 'number', 'required min="1"')}</div><div>${field('deal_date', '成交（發票）日期', '', 'date', 'required')}</div><div>${field('invoice_no', '統一發票號碼', '', 'text', 'required')}</div></div>
<button class="btn">送出回報</button></form>` }), { nav: '/listing' });
}
function submitDeal(req, b) {
  const pr = db.prepare('SELECT p.*, o.tax_id seller FROM products p JOIN orgs o ON o.id=p.org_id WHERE p.code=?').get(b.code || '');
  const errs = [];
  if (!pr || pr.seller !== b.tax_id) errs.push('清單編號與供應者統編不符');
  if (!/^\d{8}$/.test(b.buyer_tax_id || '')) errs.push('買方統一編號應為8碼數字');
  if (!(Number(b.amount) > 0)) errs.push('金額須大於0');
  if (!String(b.invoice_no || '').trim()) errs.push('請填寫發票號碼');
  if (b.invoice_no && db.prepare('SELECT 1 FROM deal_reports WHERE invoice_no=?').get(b.invoice_no)) errs.push('此發票號碼已回報');
  if (errs.length) return dealForm(req, `<div class="msg bad">${errs.map(esc).join('<br>')}</div>`);
  const caseNo = nextCase('DR', 'deal_reports');
  db.prepare('INSERT INTO deal_reports(case_no,product_id,buyer_name,buyer_tax_id,amount,deal_date,invoice_no,state,submitted_at) VALUES(?,?,?,?,?,?,?,?,?)').run(caseNo, pr.id, b.buyer_name, b.buyer_tax_id, Number(b.amount), b.deal_date, b.invoice_no, '待核對', now());
  audit('供應者', '成交回報', caseNo, b.amount);
  return dealForm(req, `<div class="msg ok">已送出，案號 ${caseNo}，執行團隊核對發票後計入。</div>`);
}
function adminDeals(req, msg = '') {
  const rows = db.prepare('SELECT d.*, p.code, p.name, (SELECT case_no FROM rewards r WHERE r.invoice_no=d.invoice_no) reward_case FROM deal_reports d JOIN products p ON p.id=d.product_id ORDER BY d.id DESC').all();
  return layout(req, '成交回報', `<h1>成交回報核對</h1>${msg}<p class="muted">核對發票後計入品項成交筆數與金額；發票已出現在獎勵案件者，以獎勵核定為準，不重複計入。</p>
<div class="tbl"><table><tr><th>案號</th><th>品項</th><th>買方</th><th>金額</th><th>日期</th><th>發票</th><th>對應獎勵案</th><th>狀態</th><th>處理</th></tr>${rows.map(d => `<tr><td>${esc(d.case_no)}</td><td>${esc(d.code)} ${esc(d.name)}</td><td>${esc(d.buyer_name)}</td><td class="num">${money(d.amount)}</td><td>${esc(d.deal_date)}</td><td>${esc(d.invoice_no)}</td><td>${esc(d.reward_case || '—')}</td><td>${st(d.state)}</td><td>${d.state === '待核對' ? `<form method="post" action="/admin/deal/${d.id}" class="row"><button class="btn small" name="action" value="ok">核對無誤</button><button class="btn small bad" name="action" value="no">不予計入</button></form>` : ''}</td></tr>`).join('') || '<tr><td colspan="9">無</td></tr>'}</table></div>`, { admin: true, nav: '/admin/deals' });
}
function postDeal(req, id, b) {
  const d = db.prepare('SELECT * FROM deal_reports WHERE id=?').get(id); if (!d || d.state !== '待核對') return adminDeals(req, '<div class="msg bad">案件不存在或已處理</div>');
  let note = '';
  if (b.action === 'ok') {
    const rw = db.prepare(`SELECT 1 FROM rewards WHERE invoice_no=? AND state IN ('核定','已撥款')`).get(d.invoice_no);
    if (!rw) db.prepare('UPDATE products SET deals=deals+1, deal_amount=deal_amount+? WHERE id=?').run(d.amount, d.product_id); else note = '已由獎勵案件計入';
    db.prepare(`UPDATE deal_reports SET state='已核對', decided_at=?, note=? WHERE id=?`).run(now(), note, id);
  } else db.prepare(`UPDATE deal_reports SET state='不予計入', decided_at=? WHERE id=?`).run(now(), id);
  audit(req.user.role, '成交回報：' + b.action, d.case_no, note);
  return adminDeals(req, `<div class="msg ok">已處理${note ? '（' + note + '）' : ''}</div>`);
}
function rewardIntro(req) {
  const p = P(); const w = R.rewardWindow(p, now()); const bs = budgetStatus();
  const wins = String(p.reward_windows).split(';').map((s, i) => { const [o, c] = s.split('>'); return `<li><b>第${i + 1}梯次</b><span class="wk">每年 ${o.replace('~', '～')} 受理</span><span>可認列 ${c.replace('~', '～')} 完成付款、交付並啟用之案件${i === 1 ? '，並受理第一梯次尚未請領之當年度案件' : ''}</span></li>`; }).join('');
  const body = `
<div class="k-big3"><div class="kb y"><span>首購</span><b>${p.first_rate}<small>%</small></b><p>同一買方首次採購某一主題分類品項</p></div><div class="kb o"><span>續購</span><b>${p.repeat_rate}<small>%</small></b><p>同一主題分類再次採購或擴充</p></div><div class="kb b"><span>中小企業年度上限</span><b>${money(p.buyer_cap_sme / 10000)}<small>萬</small></b><p>中大型企業 ${money(p.buyer_cap_large / 10000)} 萬元</p></div></div>
<div class="wrap">
<div class="k-status ${w ? 'on' : 'off'}"><b>${w ? `第${w.no}梯次受理中` : '目前非受理期間'}</b><span>${w ? '請於梯次期限內備齊契約、發票、付款與啟用紀錄申請。' : '可先試算，受理期間再線上申請。'}</span>${bs.budget !== null ? `<span class="rw-q">本年度獎勵預算 ${money(bs.budget)} 元，已核定 ${money(bs.approved)} 元；額度用罄即公告截止受理。</span>` : ''}</div>
<p class="lead k-lead">民間企業向成立未滿${p.startup_age_years}年之新創採購清單品項，完成付款、交付並啟用後，可申請實際支付未稅金額之比例獎勵。</p>
${rewardCalcWidget(p)}
<h2 class="k-h2">一年兩梯次：什麼時候申請</h2>${monthLine(p)}
<h2 class="k-h2">規則手冊</h2>
<div class="k-book">
<section class="k-pg"><h3><i>01</i>獎勵比例與上限</h3><ul>
<li>首購：同一買方統編首次採購某一主題分類品項，補助 ${p.first_rate}%</li><li>續購：同一主題分類再次採購或擴充，補助 ${p.repeat_rate}%</li>
<li>買方年度累計上限：中小企業 ${money(p.buyer_cap_sme)} 元；中大型企業 ${money(p.buyer_cap_large)} 元</li>
<li>同一品項年度補助認列上限：${p.item_cap_buyers} 家次買方或補助累計 ${money(p.item_cap_amount)} 元，達上限後仍可銷售</li>
<li>年度總預算採先審先核、額度控管；第一梯次核定以年度預算${p.batch1_share}%為限</li></ul></section>
<section class="k-pg"><h3><i>02</i>申請資格</h3><ul><li>買方：依法設立之公司、獨資、合夥、合作社、財團法人及社團法人；排除自然人、政府機關及公營事業；無重大欠稅、停業或停權紀錄</li>
<li>賣方：簽約日成立未滿${p.startup_age_years}年，且標的為清單有效上架品項</li><li>排除關係人或母子公司內部交易，及已申請其他政府同性質補助之支出</li></ul></section>
<section class="k-pg"><h3><i>03</i>受理梯次</h3><ul class="wins">${wins}</ul></section>
<section class="k-pg"><h3><i>04</i>審查方式</h3><ul><li>執行團隊資格與單據初審：資格、發票與付款金流一致、品項額度、跨計畫補助比對</li><li>未達 ${money(p.effect_report_threshold)} 元：專家書面審查</li><li>達 ${money(p.effect_report_threshold)} 元以上：檢附導入成效報告，召開審查會議，必要時實地抽查</li></ul>${flow(R.REWARD_STATES.slice(0, 7), '')}</section>
</div>
<p class="k-btns end"><a class="k-btn ink" href="/reward/calc">獎勵試算</a><a class="k-btn ink" href="/reward/apply">線上申請</a><a class="k-btn" href="/status">案件查詢</a></p>
</div>`;
  return layout(req, '採購獎勵', body, { nav: '/reward', banner: 'reward', full: true, stats: [['首購', p.first_rate, '%'], ['續購', p.repeat_rate, '%'], ['本年度剩餘額度', bs.left === null ? '—' : money(Math.round(bs.left / 10000)), '萬元']] });
}

function rewardCalcWidget(p) {
  return `<section class="h6-calc" id="calc" aria-labelledby="calc-h" data-first="${esc(p.first_rate)}" data-repeat="${esc(p.repeat_rate)}" data-cap-sme="${esc(p.buyer_cap_sme)}" data-cap-large="${esc(p.buyer_cap_large)}" data-age="${esc(p.startup_age_years)}">
<div class="h6-calc-q"><h2 id="calc-h">花多少，能拿回多少？</h2>
<div class="h6-calc-f"><label for="c-amt">採購未稅金額（元）</label><input id="c-amt" type="number" inputmode="numeric" min="0" step="10000" value="500000"></div>
<div class="h6-calc-f"><span class="lab">企業規模</span><div class="h6-seg" role="radiogroup" aria-label="企業規模"><label><input type="radio" name="c-size" value="sme" checked><span>中小企業</span></label><label><input type="radio" name="c-size" value="large"><span>中大型企業</span></label></div></div>
<div class="h6-calc-f"><span class="lab">採購類型</span><div class="h6-seg" role="radiogroup" aria-label="採購類型"><label><input type="radio" name="c-kind" value="first" checked><span>首購</span></label><label><input type="radio" name="c-kind" value="repeat"><span>續購</span></label></div></div>
</div>
<div class="h6-calc-a" aria-live="polite"><p>估計可申請獎勵</p><output id="c-out" for="c-amt">${money(Math.round(500000 * p.first_rate / 100))}</output><span>元</span>
<small id="c-note">以首購${esc(p.first_rate)}%估算；金額依審查核定。</small>
<p class="h6-calc-b"><a class="h6-btn" href="/reward/calc">用實際品項試算</a><a class="h6-btn ghost" href="/catalog?reward=1">看可申請的解方</a></p></div>
</section>`;
}
function monthLine(p) {
  const wins = String(p.reward_windows).split(';').map(s => { const [o, c] = s.split('>'); const m = x => Number(String(x).split('-')[0]); const [oa, ob] = o.split('~').map(m); const [ca, cb] = c.split('~').map(m); return { oa, ob, ca, cb, o, c }; });
  const cells = Array.from({ length: 12 }, (_, i) => { const mo = i + 1; const w = wins.findIndex(x => mo >= x.oa && mo <= x.ob); const e = wins.findIndex(x => mo >= x.ca && mo <= x.cb); return `<li class="${w >= 0 ? 'open' : e >= 0 ? `cov c${e + 1}` : ''}"><b>${mo}月</b>${w >= 0 ? `<span>第${w + 1}梯次受理</span>` : ''}</li>`; }).join('');
  return `<div class="ml7"><ol>${cells}</ol><p class="ml7-k"><span class="k1"></span>第1梯次可認列期間 <span class="k2"></span>第2梯次可認列期間 <span class="ko"></span>受理申請月份</p></div>`;
}
function rewardCtx(claim, excludeId = null) {
  const product = db.prepare('SELECT * FROM products WHERE code=?').get(claim.code || '') || (claim.product_id ? db.prepare('SELECT * FROM products WHERE id=?').get(claim.product_id) : null);
  const seller = product ? db.prepare('SELECT * FROM orgs WHERE id=?').get(product.org_id) : null;
  const prior = db.prepare(`SELECT r.*, p.theme, substr(coalesce(r.contract_date,r.submitted_at),1,4) year FROM rewards r JOIN products p ON p.id=r.product_id WHERE r.id IS NOT ?`).all(excludeId);
  const approvedTotal = db.prepare(`SELECT coalesce(sum(subsidy),0) s FROM rewards WHERE state IN ('核定','已撥款') AND id IS NOT ?`).get(excludeId).s;
  const approvedBatch1 = db.prepare(`SELECT coalesce(sum(subsidy),0) s FROM rewards WHERE state IN ('核定','已撥款') AND window_no=1 AND id IS NOT ?`).get(excludeId).s;
  return { product, seller, priorClaims: prior, approvedTotal, approvedBatch1 };
}
function rewardResult(r) {
  return `<div class="card rr7 ${r.eligible ? 'ok' : 'no'}">${r.eligible ? '<img class="rr7-bot" src="/static/img/bot-coin.webp" alt="" width="287" height="420"><span class="rr7-fx" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>' : '<img class="rr7-bot" src="/static/img/bot-think.webp" alt="" width="236" height="420">'}<p class="rr7-k">試算結果</p><p class="rr7-n"><b>${money(r.final)}</b>元<small>${esc(r.kind || '')}${r.rate ? ' ' + Math.round(r.rate * 100) + '%' : ''}</small></p>${r.eligible ? '<div class="msg ok">符合申請要件（仍以審查核定為準）。</div>' : `<div class="msg bad"><b>不符要件：</b><ul>${r.reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`}
<dl class="kv"><dt>類型</dt><dd>${esc(r.kind || '—')}</dd><dt>比例</dt><dd>${Math.round(r.rate * 100)}%</dd><dt>依比例計算</dt><dd>${money(r.raw)} 元</dd><dt>上限控管後</dt><dd><b>${money(r.final)} 元</b></dd>
<dt>審查方式</dt><dd>${esc(r.route || '')}</dd><dt>導入成效報告</dt><dd>${r.needReport ? '須檢附' : '免附'}</dd></dl>${r.notes.length ? `<ul class="muted">${r.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
}
function rewardForm(req, v = {}, extra = '', apply = false) {
  const products = db.prepare(`SELECT p.code,p.name,o.name org FROM products p JOIN orgs o ON o.id=p.org_id WHERE p.status='上架中' ORDER BY p.code`).all();
  const docs = ['買方設立登記證明', '採購契約書或正式訂單', '賣方統一發票影本', '銀行匯款／付款水單', '交付簽收單', '系統啟用畫面或安裝照片', '教育訓練紀錄或運行截圖', '未重複申請及非關係人切結書', '新創產品導入成效報告'];
  const inner = `${extra}
<form method="${apply ? 'post' : 'get'}" action="${apply ? '/reward/apply' : '/reward/calc'}" class="card">
<div class="grid g2"><div>${sel('code', '清單品項', products.map(p => [p.code, `${p.code} ${p.name}（${p.org}）`]), v.code)}</div>
<div>${field('amount', '實際支付未稅金額（元）', v.amount, 'number', 'required min="1"')}</div>
<div>${field('buyer_name', '買方名稱', v.buyer_name, 'text', apply ? 'required' : '')}</div><div>${field('buyer_tax_id', '買方統一編號', v.buyer_tax_id, 'text', 'required pattern="\\d{8}"')}</div>
<div>${sel('buyer_type', '買方組織型態', ['公司', '獨資', '合夥', '合作社', '財團法人', '社團法人', '個人', '政府機關', '公營事業'], v.buyer_type)}</div>
<div>${sel('buyer_size', '企業規模', ['中小企業', '中大型企業'], v.buyer_size)}</div>
<div>${field('contract_date', '簽約日', v.contract_date, 'date', 'required')}</div><div>${field('pay_date', '付款日', v.pay_date, 'date', apply ? 'required' : '')}</div>
<div>${field('accept_date', '交付啟用（驗收）日', v.accept_date, 'date', 'required')}</div>${apply ? `<div>${field('invoice_no', '統一發票號碼', v.invoice_no, 'text', 'required')}</div><div>${field('contact_email', '聯絡信箱', v.contact_email, 'email', 'required')}</div>` : ''}</div>
<div class="chk"><label><input type="checkbox" name="related_party" value="1"${v.related_party ? ' checked' : ''}> 買賣雙方為關係人或母子公司</label><label><input type="checkbox" name="dup_subsidy" value="1"${v.dup_subsidy ? ' checked' : ''}> 本筆支出已申請其他政府機關同性質補助</label></div>
${apply ? `<fieldset class="chk"><legend>已備妥之電子佐證（示範版僅登錄文件項目）</legend>${docs.map(d => `<label><input type="checkbox" name="attachments" value="${d}"${[].concat(v.attachments || []).includes(d) ? ' checked' : ''}> ${d}</label>`).join('')}</fieldset>` : ''}
<button class="btn">${apply ? '送出申請' : '試算'}</button></form>`;
  const body = formShell({ title: apply ? '採購獎勵線上申請' : '採購獎勵試算', crumb: '<a href="/reward">採購獎勵</a>', img: 'ill-reward.webp', sideTitle: apply ? '申請前準備' : '試算會檢查什麼', lead: apply ? '請以已完成付款、交付並啟用之採購案件申請。' : '選擇清單品項並輸入金額與日期，系統依現行規則判斷資格並計算獎勵。', steps: apply ? [['契約與發票', '採購契約或正式訂單、賣方統一發票'], ['付款與交付', '付款水單、交付簽收單'], ['啟用證明', '系統啟用畫面、教育訓練紀錄'], ['切結', '未重複申請及非關係人切結書']] : [['品項與賣方', '是否為有效上架品項、賣方成立未滿8年'], ['首購或續購', '同一買方同主題是否已申請過'], ['上限', '買方年度上限、品項家次與金額上限'], ['受理梯次', '交付啟用日落在哪一梯次']], tip: '試算結果不代表核定，實際金額以審查為準。', body: inner });
  return layout(req, apply ? '採購獎勵申請' : '採購獎勵試算', body, { nav: '/reward' });
}
function rewardCalcPage(req) {
  const u = req.urlObj; const v = Object.fromEntries(u.searchParams);
  if (!v.amount) return rewardForm(req, v);
  const claim = { ...v, related_party: bool(v.related_party), dup_subsidy: bool(v.dup_subsidy) };
  const r = R.calcReward(P(), claim, rewardCtx(claim));
  return rewardForm(req, v, rewardResult(r));
}
function submitReward(req, b) {
  const claim = { ...b, related_party: bool(b.related_party), dup_subsidy: bool(b.dup_subsidy) };
  const ctx = rewardCtx(claim); const r = R.calcReward(P(), claim, ctx);
  const errs = [];
  if (!String(b.invoice_no || '').trim()) errs.push('請填寫統一發票號碼');
  if (!r.eligible || errs.length) return rewardForm(req, b, `<div class="msg bad" role="alert"><b>無法送出：</b><ul>${r.reasons.concat(errs).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`, true);
  const att = [].concat(b.attachments || []);
  const missing = ['買方設立登記證明', '採購契約書或正式訂單', '賣方統一發票影本', '銀行匯款／付款水單', '交付簽收單', '未重複申請及非關係人切結書'].filter(d => !att.includes(d));
  if (r.needReport && !att.includes('新創產品導入成效報告')) missing.push('新創產品導入成效報告');
  const caseNo = nextCase('RW', 'rewards');
  db.prepare(`INSERT INTO rewards(case_no,state,buyer_name,buyer_tax_id,buyer_type,buyer_size,contact_email,product_id,amount,contract_date,pay_date,accept_date,invoice_no,related_party,dup_subsidy,effect_report,attachments,kind,rate,subsidy,route,calc_note,window_no,submitted_at,decision_note)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(caseNo, '已送出', b.buyer_name, b.buyer_tax_id, b.buyer_type, b.buyer_size, b.contact_email, ctx.product.id, Number(b.amount), b.contract_date, b.pay_date, b.accept_date, b.invoice_no, 0, 0, att.includes('新創產品導入成效報告') ? 1 : 0, att.join('|'), r.kind, r.rate, r.final, r.route, r.notes.join('；'), r.window ? r.window.no : null, now(), missing.length ? '待初審：缺 ' + missing.join('、') : '');
  audit('申請者', '送出獎勵申請', caseNo, `${b.amount}`);
  return layout(req, '申請已送出', `<h1>獎勵申請已送出</h1><div class="msg ok">案號 <b>${caseNo}</b>，試算獎勵 ${money(r.final)} 元（${r.kind}），審查方式：${esc(r.route)}。</div>${missing.length ? `<div class="msg warn">初審時將通知補正：${esc(missing.join('、'))}</div>` : ''}<p><a href="/status?case=${caseNo}&email=${encodeURIComponent(b.contact_email)}">查詢案件進度</a></p>`, { nav: '/reward' });
}

function rulesPage(req) {
  const p = P();
  const body = `<div class="k-manual"><nav class="k-toc" aria-label="本頁目錄"><b>目錄</b><a href="#themes">01 8大應用主題</a><a href="#listing">02 審查構面</a><a href="#manage">03 上架後管理</a><a href="/reward">04 採購獎勵</a></nav><div class="k-manual-b">
<p class="lead k-lead">民間採購清單與採購獎勵依116年度規劃說明（v3）辦理；後台「規則參數」可依核定結果調整。</p>
<h2 id="themes" class="k-h2">01　8大應用主題</h2>
<div class="k-themes">${R.THEMES.map(t => `<a class="k-th t${t[0]}" href="/catalog?theme=${t[0]}"><img src="/static/img/th-${t[0]}.webp" alt="" loading="lazy"><span><small>主題${t[0]}</small><b>${esc(t[1])}</b><em>${esc(t[2])}</em></span></a>`).join('')}</div>
<p class="muted">跨領域標籤：${R.TAGS.join('、')}</p>
<h2 id="listing" class="k-h2">02　公開徵求審查構面</h2>
<div class="k-bars">${R.DIMS.map(d => `<div class="k-bar"><span class="k-bar-l">${esc(d[1])}</span><span class="k-bar-t"><i style="width:${d[2]}%"></i><em style="left:${Math.round(p[d[3]] / 100 * 100)}%"></em></span><b>${d[2]}%</b><small>底線 ${p[d[3]]} 分</small></div>`).join('')}</div>
<p>總分100分，總平均${p.pass_avg}分以上且四構面均達及格底線始得核准上架。</p>
<h2 id="manage" class="k-h2">03　上架後管理</h2>
<div class="k-cards">
<section class="k-card c0"><h3>📝 資料異動</h3><p>形式異動${p.minor_change_days}個工作天、實質異動${p.major_change_days}個工作天內完成更新。</p></section>
<section class="k-card cy"><h3>🟨 黃牌預警</h3><p>實際報價高於公告上限、交期延宕逾約定期限15日、擅自變更規格未更新或客服履約異常，暫停展示與新增補助資格，限期${p.yellow_days}日改善。</p></section>
<section class="k-card cr"><h3>🟥 紅牌下架</h3><p>文件或檢測報告造假、停業歇業、列為拒絕往來廠商、重大資安外洩或侵權、虛開發票套取補助、重大履約爭議拒不處理或拒絕資料遷移退場，立即下架並停權${p.red_suspend_years}年，通知已採購買方。</p></section>
<section class="k-card cz"><h3>📉 零成交健檢</h3><p>上架滿${p.zero_sale_days}日零成交：品項健檢並給予${p.health_check_months}個月觀察期；期滿仍無改善提報審查會議確認後退場。</p></section>
</div>
<h2 class="k-h2">04　採購獎勵</h2><p>詳見<a href="/reward">採購獎勵</a>。</p></div></div>`;
  return layout(req, '制度說明', body, { nav: '/rules', banner: 'rules' });
}

function govPage(req) {
  const rows = db.prepare('SELECT g.*, o.name org FROM gov_items g JOIN orgs o ON o.id=g.org_id').all();
  return layout(req, '政府共契', `<p class="lead k-lead">機關訂購共契品項，依共同供應契約規定於政府電子採購網共契系統辦理；本站提供品項與立約商查找及招標資訊。</p>
<div class="k-tabs3"><div><b>📅 標案期程與招標程序</b><span>沿用現行官網內容，移轉時保留原文與附件。</span></div><div><b>📦 商品介紹</b><span>標案→品項→細項→多家立約商。</span></div><div><b>🗂️ 歷年標案與下載</b><span>現行／歷史版本分開標示。</span></div></div>
<h2 class="k-h2">共契品項（示範）</h2>
<div class="k-tickets">${rows.map(r => `<article class="k-ticket"><div class="k-ticket-l"><p class="ic-k">${esc(r.category)}</p><h3>${esc(r.name)}</h3><p>立約商　<a href="/org/${r.org_id}">${esc(r.org)}</a></p></div><div class="k-ticket-r"><small>標案</small><b>${esc(r.tender)}</b><small>契約有效至</small><b>${esc(r.valid_to)}</b></div></article>`).join('')}</div>
<p class="muted">共契立約品項另可申請民間採購清單快速通道；兩者資格與期間分開管理。</p>`, { nav: '/gov', banner: 'gov' });
}

function challengesPage(req) {
  const rows = db.prepare('SELECT * FROM challenges').all();
  return layout(req, '場域實證', `<p class="lead k-lead">題目、出題、提案及案件查詢沿用場域實證平台；本站提供入口與題目索引（深連結模式）。</p>
<div class="k-acts4"><a href="#"><span>🔎</span><b>尋找挑戰</b><small>連至實證平台</small></a><a href="#"><span>🏛️</span><b>機關出題</b><small>提出待解問題</small></a><a href="#"><span>🚀</span><b>新創提案</b><small>提出解方與實證</small></a><a href="#"><span>📋</span><b>案件查詢</b><small>查詢提案進度</small></a></div>
<p class="muted">示範版連結不對外；正式版連至 startup.sme.gov.tw/spp/challenge 對應路由。</p>
<h2 class="k-h2">題目任務板</h2>
<div class="k-board">${rows.map((r, i) => `<article class="k-note n${i % 4}"><span class="k-stamp">${esc(r.status)}</span><p class="ic-k">${esc(r.case_no)}｜${esc(r.tag)}</p><h3>${esc(r.title)}</h3><p>🏛️ ${esc(r.agency)}</p><p class="k-note-f">${st(r.status)}<span>補助申請截止 ${esc(r.deadline)}</span></p></article>`).join('')}</div>
<p class="muted">題目公開／開放洽詢與補助申請截止分開顯示。</p>`, { nav: '/challenges', banner: 'challenges' });
}

function carePage(req) {
  const rows = db.prepare('SELECT c.*, o.name org FROM care_items c JOIN orgs o ON o.id=c.org_id').all();
  return layout(req, '照護名錄', `<p class="lead k-lead">名錄期別、入選有效期間與機構獎勵可認列購買期間分開管理。</p>
<div class="k-tickets care">${rows.map(r => `<article class="k-ticket"><div class="k-ticket-l"><p class="ic-k">${esc(r.period)}</p><h3>${esc(r.name)}</h3><p>🏢 <a href="/org/${r.org_id}">${esc(r.org)}</a></p></div><div class="k-ticket-r">${now() <= r.valid_to ? st('有效') : st('已屆期')}<small>有效期間</small><b>${esc(r.valid_from)}</b><b>～${esc(r.valid_to)}</b></div></article>`).join('')}</div>`, { nav: '/care', banner: 'care' });
}

function newsPage(req) {
  const rows = db.prepare('SELECT * FROM news ORDER BY date DESC').all();
  const [top, ...rest] = rows;
  return layout(req, '最新消息', `<div class="k-paper">${top ? `<article class="k-lead-news" id="n${top.id}"><p class="k-dateline">${esc(top.date.replace(/-/g, '.'))}　<span class="cat">${esc(top.category)}</span></p><h2>${esc(top.title)}</h2><p>${esc(top.body)}</p></article>` : ''}
<div class="k-cols">${rest.map(n => `<article class="k-col" id="n${n.id}"><p class="k-dateline">${esc(n.date.replace(/-/g, '.'))}　<span class="cat">${esc(n.category)}</span></p><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></article>`).join('')}</div>
<aside class="k-paper-side"><h3>制度文件</h3><a href="/rules">制度說明：主題、審查、上架後管理</a><a href="/reward">採購獎勵：比例、上限、梯次</a><a href="/listing">新創上架：快速通道與公開徵求</a></aside></div>`, { nav: '/news', banner: 'news' });
}

// ---------- admin ----------
function login(req, err = '') {
  return layout(req, '後台登入', `<h1>後台登入（模擬）</h1>${err}<form method="post" action="/admin/login" class="card">${sel('role', '模擬身分', ['管理員', '內容編輯', '審查委員'])}${sel('name', '委員姓名（審查委員身分）', ['', '委員甲', '委員乙', '委員丙'])}${process.env.DEMO_ADMIN_CODE ? field('code', '展示存取碼', '', 'text', 'required autocomplete="off"') : ''}
<p class="muted">示範版以身分選擇模擬登入；正式版依資訊辦公室要求採帳號密碼、多因子驗證與帳號權限管理。</p><button class="btn">進入後台</button></form>`, { nav: '/admin' });
}
function dash(req) {
  const p = P();
  const c = sql => db.prepare(sql).get().c;
  const overdue = db.prepare(`SELECT case_no,state,due_date FROM listing_apps WHERE state IN ('已送出','待補正') AND due_date < ? UNION ALL SELECT case_no,state,due_date FROM change_reqs WHERE state='已送出' AND due_date < ?`).all(now(), now());
  const kpi = db.prepare(`SELECT COUNT(*) items, COUNT(DISTINCT org_id) orgs, coalesce(sum(deal_amount),0) amt FROM products WHERE status IN ('上架中','黃牌暫停','年度檢討健檢中')`).get();
  const buyers = db.prepare(`SELECT COUNT(DISTINCT t) c FROM (SELECT buyer_tax_id t FROM rewards WHERE state IN ('核定','已撥款') UNION SELECT buyer_tax_id FROM deal_reports WHERE state='已核對')`).get().c;
  const body = `<h1>工作台</h1>
<div class="grid g4"><div class="card"><b>清單品項</b><div style="font-size:1.6rem">${kpi.items}</div><span class="muted">計畫目標800項</span></div>
<div class="card"><b>上架供應者</b><div style="font-size:1.6rem">${kpi.orgs}</div><span class="muted">計畫目標50家</span></div>
<div class="card"><b>獎勵核定買方</b><div style="font-size:1.6rem">${buyers}</div><span class="muted">計畫目標100家</span></div>
<div class="card"><b>清單成交金額</b><div style="font-size:1.6rem">${money(kpi.amt)}</div><span class="muted">計畫目標7.5億元</span></div></div>
<h2>獎勵預算</h2>${budgetPanel()}
<h2>待辦</h2><div class="grid g3">
<a class="card svc" href="/admin/listings?state=已送出"><b>上架形式初審</b><br>${c(`SELECT COUNT(*) c FROM listing_apps WHERE state='已送出'`)} 件</a>
<a class="card svc" href="/admin/listings?state=專家書審中"><b>專家書審中</b><br>${c(`SELECT COUNT(*) c FROM listing_apps WHERE state='專家書審中'`)} 件</a>
<a class="card svc" href="/admin/listings?state=待複審會議"><b>待複審會議</b><br>${c(`SELECT COUNT(*) c FROM listing_apps WHERE state='待複審會議'`)} 件</a>
<a class="card svc" href="/admin/deals"><b>成交回報待核對</b><br>${c(`SELECT COUNT(*) c FROM deal_reports WHERE state='待核對'`)} 件</a>
<a class="card svc" href="/admin/changes"><b>品項異動</b><br>${c(`SELECT COUNT(*) c FROM change_reqs WHERE state='已送出'`)} 件</a>
<a class="card svc" href="/admin/rewards"><b>獎勵審查</b><br>${c(`SELECT COUNT(*) c FROM rewards WHERE state NOT IN ('核定','已撥款','不通過')`)} 件</a>
<a class="card svc" href="/admin/products?status=黃牌暫停"><b>問題通報未處理</b><br>${c(`SELECT COUNT(*) c FROM reports WHERE handled=0`)} 件</a></div>
${overdue.length ? `<div class="msg bad"><b>逾處理期限：</b>${overdue.map(o => `${esc(o.case_no)}（${esc(o.state)}，期限${esc(o.due_date)}）`).join('、')}</div>` : '<div class="msg ok">目前無逾期案件。</div>'}
<p class="muted">系統模擬日期 ${esc(p.sim_date)}，可於「規則參數」調整以測試梯次與期限。</p>`;
  return layout(req, '工作台', body, { admin: true, nav: '/admin' });
}
function adminListings(req) {
  const s = req.urlObj.searchParams.get('state') || '';
  const rows = db.prepare(`SELECT * FROM listing_apps ${s ? 'WHERE state=?' : ''} ORDER BY id DESC`).all(...(s ? [s] : []));
  return layout(req, '上架審查', `<h1>上架審查</h1><p>${['', ...R.LISTING_STATES].map(x => x === s ? `<b>${x || '全部'}</b>` : `<a href="/admin/listings${x ? '?state=' + encodeURIComponent(x) : ''}">${x || '全部'}</a>`).join('｜')}</p>
<div class="tbl"><table><tr><th>案號</th><th>路徑</th><th>企業</th><th>品項</th><th>主題</th><th>狀態</th><th>送出</th><th>初審期限</th></tr>${rows.map(a => `<tr><td><a href="/admin/listing/${a.id}">${esc(a.case_no)}</a></td><td>${a.track === 'fast' ? '快速通道' : '公開徵求'}</td><td>${esc(a.org_name)}</td><td>${esc(a.product_name)}</td><td>${esc(themeName(a.theme))}</td><td>${st(a.state)}</td><td>${esc(a.submitted_at)}</td><td>${esc(a.due_date)}</td></tr>`).join('') || '<tr><td colspan="8">無案件</td></tr>'}</table></div>`, { admin: true, nav: '/admin/listings' });
}
function adminListing(req, id, msg = '') {
  const a = db.prepare('SELECT * FROM listing_apps WHERE id=?').get(id); if (!a) return null;
  const p = P();
  const issues = R.screenListing(p, a, { capital: a.capital });
  const scores = db.prepare('SELECT * FROM scores WHERE app_id=?').all(id);
  const assigned = db.prepare('SELECT reviewer FROM reviewer_assign WHERE app_id=?').all(id).map(r => r.reviewer);
  const ev = a.track === 'general' ? R.evaluateScores(p, scores, { unit_price: a.unit_price, high_security: a.high_security }) : null;
  const act = (action, label, cls = '') => `<button class="btn small ${cls}" name="action" value="${action}">${label}</button>`;
  let actions = '';
  if (['已送出', '待補正'].includes(a.state)) actions = act('correction', '通知補正', 'sec') + act('pass_screen', '形式初審通過') + act('reject', '不通過', 'bad');
  else if (a.state === '形式初審通過') actions = a.track === 'fast' ? act('approve', '核准上架') + act('reject', '不通過', 'bad') : `${sel('reviewers', '指派書審委員（至少' + p.min_reviewers + '位，可複選）', ['委員甲', '委員乙', '委員丙'], '', 'multiple size="3"')}${act('assign', '指派並送書審')}`;
  else if (a.state === '專家書審中') actions = (ev && ev.n >= Number(p.min_reviewers) ? (ev.needMeeting ? act('to_meeting', '送複審會議') : (ev.pass ? act('approve', '核准上架') : act('reject', '不通過', 'bad'))) : '<span class="muted">待委員完成評分</span>');
  else if (a.state === '待複審會議') actions = `${area('decision_note', '複審會議結論（含實機展示與詢答）')}${act('approve', '會議通過，核准上架')}${act('reject', '會議不通過', 'bad')}`;
  const body = `<p><a href="/admin/listings">上架審查</a> › ${esc(a.case_no)}</p>${msg}<h1>${esc(a.product_name)} ${st(a.state)}</h1>
${flow(a.track === 'fast' ? ['已送出', '形式初審通過', '核准上架'] : ['已送出', '形式初審通過', '專家書審中', '待複審會議', '核准上架'], a.state)}
<div class="grid g2"><section class="card"><h2 style="margin-top:0">申請資料</h2><dl class="kv"><dt>路徑</dt><dd>${a.track === 'fast' ? '快速通道' : '公開徵求'}</dd><dt>企業</dt><dd>${esc(a.org_name)}（${esc(a.tax_id)}）</dd><dt>設立日</dt><dd>${esc(a.established)}</dd><dt>資本額</dt><dd>${money(a.capital)}</dd>
<dt>主題</dt><dd>${esc(themeName(a.theme))}</dd><dt>標籤</dt><dd>${esc(a.tags)}</dd><dt>簡介</dt><dd>${esc(a.summary)}</dd><dt>情境</dt><dd>${esc(a.scenario)}</dd><dt>計價</dt><dd>${esc(a.pricing_model)}｜${esc(a.price_text)}｜代表單價 ${money(a.unit_price)}</dd>
<dt>交期／介接</dt><dd>${esc(a.lead_time)}｜${esc(a.integration)}</dd><dt>保固／退場</dt><dd>${esc(a.warranty)}｜${esc(a.exit_terms)}</dd><dt>實績</dt><dd>${esc(a.qual_type)} ${esc(a.qual_ref)} ${esc(a.qual_date)}</dd><dt>版本</dt><dd>${a.version_same ? '與原通過版本相同' : '已迭代：' + esc(a.version_note)}</dd>
<dt>文件</dt><dd>${esc(String(a.attachments || '').split('|').join('、'))}</dd></dl></section>
<section><div class="card"><h2 style="margin-top:0">系統要件檢核（依目前參數）</h2>${issues.length ? `<ul>${issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '<div class="msg ok">要件齊備</div>'}</div>
${a.track === 'general' ? `<div class="card"><h2 style="margin-top:0">書審評分</h2><p>指派：${esc(assigned.join('、') || '未指派')}</p><div class="tbl"><table><tr><th>委員</th>${R.DIMS.map(d => `<th>${d[1]}</th>`).join('')}<th>合計</th><th>意見</th></tr>${scores.map(s => `<tr><td>${esc(s.reviewer)}</td>${R.DIMS.map(d => `<td class="num">${s[d[0]]}</td>`).join('')}<td class="num">${R.DIMS.reduce((t, d) => t + s[d[0]], 0)}</td><td>${esc(s.comment)}</td></tr>`).join('')}</table></div>
${ev && ev.avg !== null ? `<p>總平均 <b>${ev.avg}</b>；${ev.pass ? '達及格' : '未達及格'}${ev.needMeeting ? '；須召開複審' : ''}</p>` : ''}${ev && ev.reasons.length ? `<ul class="muted">${ev.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}</div>` : ''}
${actions && req.user.role !== '審查委員' ? `<form method="post" action="/admin/listing/${a.id}" class="card"><h2 style="margin-top:0">處理</h2>${!actions.includes('decision_note') ? area('decision_note', '處理說明（通知申請者）', a.decision_note || '') : ''}<div class="row">${actions}</div></form>` : ''}</section></div>`;
  return layout(req, a.case_no, body, { admin: true, nav: '/admin/listings' });
}
function approveListing(a, note) {
  let org = db.prepare('SELECT * FROM orgs WHERE tax_id=?').get(a.tax_id);
  if (!org) {
    const r = db.prepare('INSERT INTO orgs(name,tax_id,org_type,region,established,capital,business,tech,contact_public,demo) VALUES(?,?,?,?,?,?,?,?,?,0)').run(a.org_name, a.tax_id, '新創公司', '未填', a.established, a.capital, '', '', '');
    org = { id: Number(r.lastInsertRowid) };
  }
  const code = `PL116-${String(db.prepare('SELECT COUNT(*) c FROM products').get().c + 1).padStart(4, '0')}`;
  const r = db.prepare(`INSERT INTO products(code,org_id,name,theme,tags,summary,scenario,spec,version,pricing_model,price_text,unit_price,lead_time,integration,warranty,exit_terms,security_level,track,status,listed_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, org.id, a.product_name, a.theme, a.tags, a.summary, a.scenario, '', a.version, a.pricing_model, a.price_text, a.unit_price, a.lead_time, a.integration, a.warranty, a.exit_terms, a.high_security ? '雲端／個資：已附檢測報告' : '一般：完成資安自我檢核表', a.track, '上架中', now());
  const pid = Number(r.lastInsertRowid);
  if (a.qual_type) db.prepare('INSERT INTO qualifications(org_id,product_id,qual_type,ref,start_date,note) VALUES(?,?,?,?,?,?)').run(org.id, pid, a.qual_type, a.qual_ref, a.qual_date, '申請時登錄');
  db.prepare(`UPDATE listing_apps SET state='核准上架', decided_at=?, decision_note=?, product_id=? WHERE id=?`).run(now(), note || `核准上架，清單編號 ${code}`, pid, a.id);
  return code;
}
function postListing(req, id, b) {
  const a = db.prepare('SELECT * FROM listing_apps WHERE id=?').get(id); if (!a) return null;
  const p = P(); const who = req.user.role; const note = b.decision_note || '';
  const set = (s, n) => db.prepare('UPDATE listing_apps SET state=?, decision_note=?, decided_at=? WHERE id=?').run(s, n, now(), id);
  let msg = '';
  switch (b.action) {
    case 'correction': set('待補正', note || '請依通知補正文件'); msg = '已通知補正（模擬，未寄信）'; break;
    case 'pass_screen': set('形式初審通過', note); msg = '形式初審通過'; break;
    case 'assign': {
      const rv = [].concat(b.reviewers || []);
      if (rv.length < Number(p.min_reviewers)) { msg = `<div class="msg bad">至少指派${p.min_reviewers}位委員</div>`; return adminListing(req, id, msg); }
      rv.forEach(r => db.prepare('INSERT OR IGNORE INTO reviewer_assign(app_id,reviewer) VALUES(?,?)').run(id, r));
      set('專家書審中', `指派 ${rv.join('、')}`); msg = '已指派委員'; break;
    }
    case 'to_meeting': set('待複審會議', note); msg = '已送複審會議'; break;
    case 'approve': {
      if (a.track === 'general' && a.state === '專家書審中') { const ev = R.evaluateScores(p, db.prepare('SELECT * FROM scores WHERE app_id=?').all(id), { unit_price: a.unit_price, high_security: a.high_security }); if (!ev.pass || ev.needMeeting) return adminListing(req, id, '<div class="msg bad">評分未達核准條件或須複審</div>'); }
      const code = approveListing(a, note); msg = `核准上架，清單編號 ${code}`; break;
    }
    case 'reject': set('不通過', note || '未通過審查'); msg = '已列不通過'; break;
    default: return adminListing(req, id, '<div class="msg bad">未知動作</div>');
  }
  audit(who, '上架審查：' + b.action, a.case_no, note);
  return adminListing(req, id, `<div class="msg ok">${esc(msg)}</div>`);
}
function reviewPage(req, msg = '') {
  const name = req.user.name || '委員甲';
  const apps = db.prepare(`SELECT a.* FROM listing_apps a JOIN reviewer_assign r ON r.app_id=a.id WHERE r.reviewer=? ORDER BY a.id DESC`).all(name);
  const body = `<h1>委員書審｜${esc(name)}</h1>${msg}${apps.map(a => {
    const s = db.prepare('SELECT * FROM scores WHERE app_id=? AND reviewer=?').get(a.id, name) || {};
    return `<form class="card" method="post" action="/admin/review/${a.id}"><h2 style="margin-top:0">${esc(a.case_no)}｜${esc(a.product_name)} ${st(a.state)}</h2>
<p>${esc(a.summary)}</p><p class="muted">主題：${esc(themeName(a.theme))}｜計價：${esc(a.pricing_model)} ${esc(a.price_text)}</p>
<div class="grid g4">${R.DIMS.map(d => field(d[0], `${d[1]}（0–${d[2]}）`, s[d[0]] ?? '', 'number', `min="0" max="${d[2]}" required ${a.state !== '專家書審中' ? 'disabled' : ''}`)).join('')}</div>
${area('comment', '審查意見', s.comment || '')}<div class="chk"><label><input type="checkbox" name="coi" value="1" required${s.coi_declared ? ' checked' : ''}> 本人與申請者無利益衝突（利益迴避聲明）</label></div>
${a.state === '專家書審中' ? '<button class="btn">儲存評分</button>' : '<p class="muted">本案已非書審階段</p>'}</form>`;
  }).join('') || '<p>目前沒有指派案件。</p>'}`;
  return layout(req, '委員書審', body, { admin: true, nav: '/admin/review' });
}
function postReview(req, id, b) {
  const name = req.user.name || '委員甲';
  const ok = db.prepare('SELECT 1 FROM reviewer_assign WHERE app_id=? AND reviewer=?').get(id, name);
  const a = db.prepare('SELECT * FROM listing_apps WHERE id=?').get(id);
  if (!ok || !a || a.state !== '專家書審中') return reviewPage(req, '<div class="msg bad">無權限或非書審階段</div>');
  if (!b.coi) return reviewPage(req, '<div class="msg bad">請完成利益迴避聲明</div>');
  const v = {}; for (const d of R.DIMS) { const n = Number(b[d[0]]); if (!(n >= 0 && n <= d[2])) return reviewPage(req, `<div class="msg bad">${d[1]}分數須介於0至${d[2]}</div>`); v[d[0]] = n; }
  db.prepare('INSERT INTO scores(app_id,reviewer,innov,fit,feas,ops,comment,coi_declared) VALUES(?,?,?,?,?,?,?,1) ON CONFLICT(app_id,reviewer) DO UPDATE SET innov=excluded.innov,fit=excluded.fit,feas=excluded.feas,ops=excluded.ops,comment=excluded.comment,coi_declared=1').run(id, name, v.innov, v.fit, v.feas, v.ops, b.comment || '');
  audit(name, '書審評分', a.case_no, JSON.stringify(v));
  return reviewPage(req, '<div class="msg ok">已儲存評分</div>');
}
function adminProducts(req, msg = '') {
  const s = req.urlObj.searchParams.get('status') || '';
  const rows = db.prepare(PRODUCT_SQL + (s ? ' WHERE p.status=?' : '') + ' ORDER BY p.id').all(...(s ? [s] : [])).map(decorate);
  const reports = db.prepare('SELECT r.*, p.code, p.name FROM reports r JOIN products p ON p.id=r.product_id WHERE handled=0').all();
  const body = `<h1>品項管理</h1>${msg}<p>${['', ...R.PRODUCT_STATES].map(x => x === s ? `<b>${x || '全部'}</b>` : `<a href="/admin/products${x ? '?status=' + encodeURIComponent(x) : ''}">${x || '全部'}</a>`).join('｜')}</p>
${reports.length ? `<div class="card"><h2 style="margin-top:0">未處理通報</h2><ul>${reports.map(r => `<li>${esc(r.created_at)} ${esc(r.code)} ${esc(r.name)}：${esc(r.reason)}</li>`).join('')}</ul></div>` : ''}
<div class="tbl"><table><tr><th>編號</th><th>品項</th><th>供應者</th><th>狀態</th><th>上架日</th><th>瀏覽／洽詢／報價／成交</th><th>成交金額</th><th>獎勵</th><th>處置</th></tr>
${rows.map(p => `<tr><td><a href="/product/${p.code}">${p.code}</a></td><td>${esc(p.name)}</td><td>${esc(p.org_name)}</td><td>${st(p.status)}${p.status_until ? '<br><span class="muted">至' + esc(p.status_until) + '</span>' : ''}${p.status_note ? '<br><span class="muted">' + esc(p.status_note) + '</span>' : ''}</td><td>${esc(p.listed_at)}</td><td class="num">${p.views}／${p.inquiries}／${p.quotes}／${p.deals}</td><td class="num">${money(p.deal_amount)}</td><td>${p.reward_ok ? '可認列' : '不認列'}</td>
<td><form method="post" action="/admin/product/${p.id}" class="row"><select name="action" aria-label="處置"><option value="yellow">黃牌暫停</option><option value="restore">恢復上架</option><option value="red">紅牌下架</option><option value="exit">退場下架</option></select><input type="text" name="note" aria-label="事由" placeholder="事由"><button class="btn small">執行</button></form></td></tr>`).join('')}</table></div>`;
  return layout(req, '品項管理', body, { admin: true, nav: '/admin/products' });
}
function postProduct(req, id, b) {
  const p = P(); const pr = db.prepare('SELECT * FROM products WHERE id=?').get(id); if (!pr) return null;
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  let msg;
  if (b.action === 'yellow') { db.prepare(`UPDATE products SET status='黃牌暫停', status_until=?, status_note=? WHERE id=?`).run(addDays(now(), Number(p.yellow_days)), b.note || '黃牌預警', id); msg = `已黃牌暫停，限期${p.yellow_days}日改善`; }
  else if (b.action === 'restore') { db.prepare(`UPDATE products SET status='上架中', status_until=NULL, status_note=? WHERE id=?`).run(b.note || '複查通過恢復', id); msg = '已恢復上架'; }
  else if (b.action === 'red') {
    db.prepare(`UPDATE products SET status='紅牌下架', status_until=?, status_note=? WHERE id=?`).run(addDays(now(), 365 * Number(p.red_suspend_years)), (b.note || '紅牌下架') + `；停權${p.red_suspend_years}年`, id);
    const buyers = db.prepare(`SELECT DISTINCT buyer_name FROM rewards WHERE product_id=?`).all(id).map(r => r.buyer_name);
    msg = `已紅牌下架；應通知已採購買方：${buyers.join('、') || '無獎勵申請紀錄之買方'}（模擬）`;
  } else if (b.action === 'exit') { db.prepare(`UPDATE products SET status='退場下架', status_note=? WHERE id=?`).run(b.note || '年度檢討退場（審查會議確認）', id); msg = '已退場下架'; }
  db.prepare('UPDATE reports SET handled=1 WHERE product_id=?').run(id);
  audit(req.user.role, '品項處置：' + b.action, pr.code, b.note || '');
  return adminProducts(req, `<div class="msg ok">${esc(pr.code)} ${esc(msg)}</div>`);
}
function adminChanges(req, msg = '') {
  const rows = db.prepare('SELECT c.*, p.code, p.name FROM change_reqs c JOIN products p ON p.id=c.product_id ORDER BY c.id DESC').all();
  return layout(req, '異動申請', `<h1>品項異動申請</h1>${msg}<div class="tbl"><table><tr><th>案號</th><th>品項</th><th>類型</th><th>內容</th><th>狀態</th><th>期限</th><th>處理</th></tr>${rows.map(c => `<tr><td>${esc(c.case_no)}</td><td>${esc(c.code)} ${esc(c.name)}</td><td>${c.kind === 'minor' ? '形式' : '實質'}</td><td>${esc(c.content)}</td><td>${st(c.state)}</td><td>${esc(c.due_date)}${c.state === '已送出' && c.due_date < now() ? ' <span class="st bad">逾期</span>' : ''}</td><td>${c.state === '已送出' ? `<form method="post" action="/admin/change/${c.id}" class="row"><button class="btn small" name="action" value="ok">已更新</button><button class="btn small bad" name="action" value="back">退回</button></form>` : ''}</td></tr>`).join('') || '<tr><td colspan="7">無</td></tr>'}</table></div>`, { admin: true, nav: '/admin/changes' });
}
function budgetStatus() {
  const p = P(); const budget = R.num(p.annual_reward_budget);
  const q = sql => db.prepare(sql).get().s;
  const approved = q(`SELECT coalesce(sum(subsidy),0) s FROM rewards WHERE state IN ('核定','已撥款')`);
  const paid = q(`SELECT coalesce(sum(subsidy),0) s FROM rewards WHERE state='已撥款'`);
  const b1 = q(`SELECT coalesce(sum(subsidy),0) s FROM rewards WHERE state IN ('核定','已撥款') AND window_no=1`);
  const pending = q(`SELECT coalesce(sum(subsidy),0) s FROM rewards WHERE state NOT IN ('核定','已撥款','不通過')`);
  const buyAmt = q(`SELECT coalesce(sum(amount),0) s FROM rewards WHERE state IN ('核定','已撥款')`);
  const s = { budget, approved, paid, pending, b1, buyAmt, b1cap: budget === null ? null : Math.floor(budget * Number(p.batch1_share) / 100) };
  s.left = budget === null ? null : budget - approved;
  s.usePct = budget ? Math.round((approved + pending) / budget * 1000) / 10 : null;
  s.alert = budget ? s.usePct >= Number(p.budget_alert_pct) : false;
  s.leverage = approved ? Math.round(buyAmt / approved * 10) / 10 : null;
  return s;
}
function budgetPanel() {
  const s = budgetStatus(); const p = P();
  if (s.budget === null) return '<div class="msg warn">年度民間採購獎勵總預算未設定，獎勵不受總額控管。</div>';
  return `<div class="card"><h2 style="margin-top:0">年度預算控管</h2><div class="tbl"><table><tr><th>年度預算</th><th>已核定</th><th>其中已撥款</th><th>審查中（試算）</th><th>剩餘可核定</th><th>第一梯次額度／已用</th><th>使用率（含審查中）</th><th>每1元獎勵帶動採購</th></tr>
<tr><td class="num">${money(s.budget)}</td><td class="num">${money(s.approved)}</td><td class="num">${money(s.paid)}</td><td class="num">${money(s.pending)}</td><td class="num">${money(s.left)}</td><td class="num">${money(s.b1cap)}／${money(s.b1)}</td><td class="num">${s.usePct}%</td><td class="num">${s.leverage ?? '—'} 元</td></tr></table></div>
${s.alert ? `<div class="msg bad">已達預警水位${p.budget_alert_pct}%：請評估公告截止受理或依序遞補，並向主辦單位報告餘額。</div>` : `<p class="muted">預警水位 ${p.budget_alert_pct}%；第一梯次核定以年度預算 ${p.batch1_share}% 為限，餘額保留第二梯次；代管補助款須於12月25日前結清返還。</p>`}</div>`;
}
function adminRewards(req) {
  const rows = db.prepare('SELECT r.*, p.code, p.name FROM rewards r JOIN products p ON p.id=r.product_id ORDER BY r.id DESC').all();
  return layout(req, '獎勵審查', `<h1>採購獎勵審查</h1>${budgetPanel()}
<div class="tbl"><table><tr><th>案號</th><th>買方</th><th>品項</th><th>未稅金額</th><th>類型</th><th>獎勵</th><th>審查方式</th><th>狀態</th></tr>${rows.map(r => `<tr><td><a href="/admin/reward/${r.id}">${esc(r.case_no)}</a>${r.demo ? ' <span class="pill">示範</span>' : ''}</td><td>${esc(r.buyer_name)}</td><td>${esc(r.code)} ${esc(r.name)}</td><td class="num">${money(r.amount)}</td><td>${esc(r.kind)}</td><td class="num">${money(r.subsidy)}</td><td>${esc(r.route)}</td><td>${st(r.state)}</td></tr>`).join('')}</table></div>`, { admin: true, nav: '/admin/rewards' });
}
function adminReward(req, id, msg = '') {
  const r = db.prepare('SELECT r.*, p.code, p.name FROM rewards r JOIN products p ON p.id=r.product_id WHERE r.id=?').get(id); if (!r) return null;
  const claim = { ...r }; const calc = R.calcReward(P(), { ...claim, code: r.code }, rewardCtx({ code: r.code }, id));
  const act = (a, l, c = '') => `<button class="btn small ${c}" name="action" value="${a}">${l}</button>`;
  const meeting = r.route && r.route.startsWith('審查會議');
  let actions = '';
  if (['已送出', '待補正'].includes(r.state)) actions = act('correction', '通知補正', 'sec') + act('pass', '單據初審通過') + act('reject', '不通過', 'bad');
  else if (r.state === '單據初審通過') actions = meeting ? act('meeting', '排入審查會議') : act('paper', '送專家書審');
  else if (['書面審查中', '審查會議'].includes(r.state)) actions = act('approve', '核定（依目前上限重新計算）') + act('reject', '不通過', 'bad');
  else if (r.state === '核定') actions = act('paid', '登錄撥款（模擬）');
  const body = `<p><a href="/admin/rewards">獎勵審查</a> › ${esc(r.case_no)}</p>${msg}<h1>${esc(r.buyer_name)} ${st(r.state)}</h1>${flow(R.REWARD_STATES.slice(0, 7).filter(s => meeting ? s !== '書面審查中' : s !== '審查會議'), r.state)}
<div class="grid g2"><section class="card"><dl class="kv"><dt>買方</dt><dd>${esc(r.buyer_name)}（${esc(r.buyer_tax_id)}）${esc(r.buyer_type)}｜${esc(r.buyer_size)}</dd><dt>品項</dt><dd>${esc(r.code)} ${esc(r.name)}</dd><dt>未稅金額</dt><dd>${money(r.amount)}</dd>
<dt>簽約／付款／啟用</dt><dd>${esc(r.contract_date)}／${esc(r.pay_date)}／${esc(r.accept_date)}</dd><dt>發票</dt><dd>${esc(r.invoice_no)}</dd><dt>文件</dt><dd>${esc(String(r.attachments || '').split('|').join('、'))}</dd>
<dt>送件時試算</dt><dd>${esc(r.kind)} ${money(r.subsidy)} 元</dd><dt>說明</dt><dd>${esc(r.decision_note || r.calc_note)}</dd></dl></section>
<section>${rewardResult(calc).replace('試算結果', '依目前資料重新計算')}
${actions && req.user.role === '管理員' ? `<form class="card" method="post" action="/admin/reward/${r.id}">${area('decision_note', '處理說明')}<div class="row">${actions}</div></form>` : (actions ? '<p class="muted">獎勵核定與撥款限管理員操作。</p>' : '')}</section></div>`;
  return layout(req, r.case_no, body, { admin: true, nav: '/admin/rewards' });
}
function postReward(req, id, b) {
  if (req.user.role !== '管理員') return adminReward(req, id, '<div class="msg bad">無權限</div>');
  const r = db.prepare('SELECT r.*, p.code FROM rewards r JOIN products p ON p.id=r.product_id WHERE r.id=?').get(id); if (!r) return null;
  const set = (s, extra = {}) => { const cols = Object.keys(extra).map(k => `, ${k}=?`).join(''); db.prepare(`UPDATE rewards SET state=?, decision_note=?, decided_at=?${cols} WHERE id=?`).run(s, b.decision_note || '', now(), ...Object.values(extra), id); };
  let msg;
  switch (b.action) {
    case 'correction': set('待補正'); msg = '已通知補正（模擬）'; break;
    case 'pass': set('單據初審通過'); msg = '單據初審通過'; break;
    case 'paper': set('書面審查中'); msg = '已送專家書審'; break;
    case 'meeting': set('審查會議'); msg = '已排入審查會議'; break;
    case 'approve': {
      const calc = R.calcReward(P(), { ...r, code: r.code }, rewardCtx({ code: r.code }, id));
      if (!calc.eligible && !calc.reasons.every(x => x.includes('受理期間') || x.includes('可認列期間'))) return adminReward(req, id, `<div class="msg bad">不符核定要件：${esc(calc.reasons.join('；'))}</div>`);
      set('核定', { subsidy: calc.final, kind: calc.kind, rate: calc.rate });
      const dupDeal = db.prepare(`SELECT 1 FROM deal_reports WHERE invoice_no=? AND state='已核對'`).get(r.invoice_no);
      if (!dupDeal) db.prepare('UPDATE products SET deals=deals+1, deal_amount=deal_amount+? WHERE id=?').run(r.amount, r.product_id);
      msg = `核定 ${money(calc.final)} 元${calc.final < calc.raw ? '（' + calc.notes.join('；') + '）' : ''}`; break;
    }
    case 'paid': db.prepare(`UPDATE rewards SET state='已撥款', paid_at=? WHERE id=?`).run(now(), id); msg = '已登錄撥款（模擬，未實際撥付）'; break;
    case 'reject': set('不通過'); msg = '已列不通過'; break;
    default: msg = '未知動作';
  }
  audit(req.user.role, '獎勵審查：' + b.action, r.case_no, b.decision_note || '');
  return adminReward(req, id, `<div class="msg ok">${esc(msg)}</div>`);
}
function annual(req, msg = '') {
  const p = P();
  const due = db.prepare(`SELECT p.*, o.name org_name FROM products p JOIN orgs o ON o.id=p.org_id WHERE p.status='上架中' AND p.deals=0`).all().filter(x => R.daysBetween(x.listed_at, now()) >= Number(p.zero_sale_days));
  const inCheck = db.prepare(`SELECT p.*, o.name org_name FROM products p JOIN orgs o ON o.id=p.org_id WHERE p.status='年度檢討健檢中'`).all();
  const body = `<h1>年度檢討與退場輔導</h1>${msg}<p>規則：上架滿${p.zero_sale_days}日零成交納入檢討；健檢精進建議後觀察${p.health_check_months}個月；期滿仍零成交提報審查會議確認退場。</p>
<h2>符合檢討條件（${due.length}）</h2><form method="post" action="/admin/annual"><div class="tbl"><table><tr><th>編號</th><th>品項</th><th>供應者</th><th>上架日</th><th>上架日數</th><th>瀏覽／洽詢／報價</th></tr>${due.map(x => `<tr><td>${x.code}</td><td>${esc(x.name)}</td><td>${esc(x.org_name)}</td><td>${x.listed_at}</td><td class="num">${R.daysBetween(x.listed_at, now())}</td><td class="num">${x.views}／${x.inquiries}／${x.quotes}</td></tr>`).join('') || '<tr><td colspan="6">無</td></tr>'}</table></div>${due.length ? '<button class="btn" name="action" value="start">納入健檢並開始觀察期</button>' : ''}</form>
<h2>健檢觀察中（${inCheck.length}）</h2><div class="tbl"><table><tr><th>編號</th><th>品項</th><th>觀察期至</th><th>成交</th><th>處理</th></tr>${inCheck.map(x => `<tr><td>${x.code}</td><td>${esc(x.name)}</td><td>${esc(x.status_until)}</td><td>${x.deals}</td><td><form method="post" action="/admin/annual" class="row"><input type="hidden" name="id" value="${x.id}">${x.status_until <= now() ? '<button class="btn small bad" name="action" value="exit">審查會議確認退場</button>' : '<span class="muted">觀察期未滿</span>'}<button class="btn small sec" name="action" value="keep">恢復上架</button></form></td></tr>`).join('') || '<tr><td colspan="5">無</td></tr>'}</table></div>`;
  return layout(req, '年度檢討', body, { admin: true, nav: '/admin/annual' });
}
function postAnnual(req, b) {
  const p = P(); let msg = '';
  if (b.action === 'start') {
    const x = new Date(now() + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + Number(p.health_check_months)); const until = x.toISOString().slice(0, 10);
    const due = db.prepare(`SELECT * FROM products WHERE status='上架中' AND deals=0`).all().filter(y => R.daysBetween(y.listed_at, now()) >= Number(p.zero_sale_days));
    due.forEach(y => { db.prepare(`UPDATE products SET status='年度檢討健檢中', status_until=?, status_note='已提供品項健檢精進建議書（模擬）' WHERE id=?`).run(until, y.id); audit(req.user.role, '年度檢討：納入健檢', y.code, until); });
    msg = `${due.length} 項納入健檢，觀察期至 ${until}`;
  } else if (b.action === 'exit') { const y = db.prepare('SELECT * FROM products WHERE id=?').get(b.id); db.prepare(`UPDATE products SET status='退場下架', status_note='年度檢討退場（審查會議確認）' WHERE id=?`).run(b.id); audit(req.user.role, '年度檢討：退場', y.code); msg = `${y.code} 已退場`; }
  else if (b.action === 'keep') { const y = db.prepare('SELECT * FROM products WHERE id=?').get(b.id); db.prepare(`UPDATE products SET status='上架中', status_until=NULL, status_note='健檢後恢復' WHERE id=?`).run(b.id); audit(req.user.role, '年度檢討：恢復', y.code); msg = `${y.code} 已恢復`; }
  return annual(req, `<div class="msg ok">${esc(msg)}</div>`);
}
function paramsPage(req, msg = '') {
  const p = P();
  const body = `<h1>規則參數</h1>${msg}<p class="lead">預設值依《民間採購清單及獎勵制度規劃說明v3》；115年10月30日請益會議未定事項（快速通道年限、版本核對、一般通道資格方案、資本額門檻、年度優先主題）列為可調參數。變更即時影響前台試算、送件檢核與後台審查。</p>
<form method="post" action="/admin/params"><div class="tbl"><table><tr><th>參數</th><th>值</th><th>依據</th></tr>${Object.entries(R.PARAM_DEFS).map(([k, d]) => `<tr><td><label for="p_${k}">${esc(d[2])}</label><div class="muted">${k}</div></td><td>${d[1] === 'bool' ? `<select id="p_${k}" name="${k}"><option value="1"${Number(p[k]) ? ' selected' : ''}>是</option><option value="0"${!Number(p[k]) ? ' selected' : ''}>否</option></select>` : k === 'general_plan' ? `<select id="p_${k}" name="${k}">${['方案一', '方案二'].map(o => `<option${p[k] === o ? ' selected' : ''}>${o}</option>`).join('')}</select>` : `<input id="p_${k}" name="${k}" type="${d[1] === 'date' ? 'date' : (['int', 'money'].includes(d[1]) ? 'text' : 'text')}" value="${esc(p[k])}">`}</td><td class="muted">${esc(d[3])}</td></tr>`).join('')}</table></div>
${req.user.role === '管理員' ? '<p><button class="btn">儲存參數</button></p>' : '<p class="muted">僅管理員可修改。</p>'}</form>`;
  return layout(req, '規則參數', body, { admin: true, nav: '/admin/params' });
}
function postParams(req, b) {
  if (req.user.role !== '管理員') return paramsPage(req, '<div class="msg bad">無權限</div>');
  const errs = [];
  for (const [k, d] of Object.entries(R.PARAM_DEFS)) {
    if (!(k in b)) continue; let v = String(b[k]).trim();
    if (d[1] === 'int' && !/^\d+$/.test(v)) { errs.push(`${d[2]} 須為整數`); continue; }
    if (d[1] === 'money' && v !== '' && !/^\d+$/.test(v)) { errs.push(`${d[2]} 須為整數金額或空白`); continue; }
    if (d[1] === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { errs.push(`${d[2]} 須為日期`); continue; }
    if (k === 'priority_themes' && v && !v.split(',').every(x => /^[1-8]$/.test(x.trim()))) { errs.push('年度優先主題須為1–8之編號'); continue; }
    const old = D.params(db)[k];
    if (String(old) !== v) { D.setParam(db, k, v); audit(req.user.role, '修改參數', k, `${old} → ${v}`); }
  }
  return paramsPage(req, errs.length ? `<div class="msg bad">${errs.map(esc).join('<br>')}</div>` : '<div class="msg ok">參數已儲存</div>');
}
function exportsPage(req) {
  const byTheme = db.prepare(`SELECT theme, COUNT(*) items, sum(views) v, sum(inquiries) i, sum(quotes) q, sum(deals) d, sum(deal_amount) a FROM products WHERE status IN ('上架中','黃牌暫停','年度檢討健檢中') GROUP BY theme ORDER BY theme`).all();
  return layout(req, '報表匯出', `<h1>報表匯出</h1><h2>各主題銷售與互動</h2><div class="tbl"><table><tr><th>主題</th><th>品項</th><th>瀏覽</th><th>洽詢</th><th>報價</th><th>成交筆數</th><th>成交金額</th></tr>${byTheme.map(t => `<tr><td>${esc(themeName(t.theme))}</td><td class="num">${t.items}</td><td class="num">${t.v}</td><td class="num">${t.i}</td><td class="num">${t.q}</td><td class="num">${t.d}</td><td class="num">${money(t.a)}</td></tr>`).join('')}</table></div>
<ul><li><a href="/admin/export/products.csv">民間採購清單品項（CSV）</a></li><li><a href="/admin/export/rewards.csv">採購獎勵案件（CSV）</a></li><li><a href="/admin/export/listing_apps.csv">上架申請案件（CSV）</a></li><li><a href="/api/products">公開API：上架品項（JSON）</a></li></ul>`, { admin: true, nav: '/admin/exports' });
}
function auditPage(req) {
  const rows = db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 300').all();
  return layout(req, '操作紀錄', `<h1>操作紀錄</h1><div class="tbl"><table><tr><th>時間</th><th>身分</th><th>動作</th><th>對象</th><th>內容</th></tr>${rows.map(a => `<tr><td>${esc(a.at)}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.target)}</td><td>${esc(a.detail)}</td></tr>`).join('')}</table></div>`, { admin: true, nav: '/admin/audit' });
}

// ---------- router ----------
const SESS = new Map();
function getUser(req) { const sid = cookies(req).spp_sid; return sid && SESS.get(sid); }
async function handle(req, res) {
  const u = new URL(req.url, 'http://localhost'); req.urlObj = u; const pth = decodeURIComponent(u.pathname);
  try {
    if (pth === '/static/site.js') return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', 'site.js')), 'application/javascript; charset=utf-8');
    if (pth === '/static/site.css') return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', 'site.css')), 'text/css; charset=utf-8');
    let sm;
    if ((sm = pth.match(/^\/static\/img\/([\w.-]+\.(png|webp|svg))$/))) {
      const fp = path.join(__dirname, 'public', 'img', sm[1]);
      if (!fs.existsSync(fp)) return send(res, 404, 'not found', 'text/plain');
      return send(res, 200, fs.readFileSync(fp), { png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml' }[sm[2]], { 'Cache-Control': 'public, max-age=3600' });
    }
    if (pth === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (pth === '/healthz') return send(res, 200, JSON.stringify({ ok: true, sim_date: now() }), 'application/json');
    if (pth === '/api/products') {
      const rows = db.prepare(PRODUCT_SQL + ` WHERE p.status='上架中' ORDER BY p.code`).all().map(decorate).map(p => ({ code: p.code, name: p.name, org: p.org_name, theme: themeName(p.theme), tags: String(p.tags).split(',').filter(Boolean), pricing_model: p.pricing_model, price_text: p.price_text, listed_at: p.listed_at, reward_eligible: p.reward_ok }));
      return send(res, 200, JSON.stringify({ sim_date: now(), count: rows.length, items: rows }, null, 1), 'application/json; charset=utf-8');
    }
    if (req.method === 'GET') {
      const simple = { '/': home, '/catalog': catalog, '/listing': listingIntro, '/listing/apply': r => listingForm(r), '/status': statusPage, '/listing/change': r => changeForm(r), '/listing/deal': r => dealForm(r), '/reward': rewardIntro, '/reward/calc': rewardCalcPage, '/reward/apply': r => rewardForm(r, Object.fromEntries(r.urlObj.searchParams), '', true), '/rules': rulesPage, '/cases': casesPage, '/match': matchPage, '/compare': comparePage, '/public': publicHub, '/gov': govPage, '/challenges': challengesPage, '/care': carePage, '/news': newsPage, '/admin/login': r => login(r) };
      if (simple[pth]) return send(res, 200, simple[pth](req));
      let m;
      if ((m = pth.match(/^\/product\/([\w-]+)$/))) { const h = productPage(req, m[1]); return h ? send(res, 200, h) : send(res, 404, layout(req, '找不到', '<h1>找不到此品項</h1>')); }
      if ((m = pth.match(/^\/org\/(\d+)$/))) { const h = orgPage(req, Number(m[1])); return h ? send(res, 200, h) : send(res, 404, layout(req, '找不到', '<h1>找不到此單位</h1>')); }
    }
    if (req.method === 'POST' && !pth.startsWith('/admin')) {
      const b = await parseBody(req); let m;
      if (pth === '/listing/apply') return send(res, 200, submitListing(req, b));
      if (pth === '/reward/apply') return send(res, 200, submitReward(req, b));
      if (pth === '/listing/deal') return send(res, 200, submitDeal(req, b));
      if (pth === '/listing/change') {
        const pr = db.prepare('SELECT p.*, o.tax_id FROM products p JOIN orgs o ON o.id=p.org_id WHERE p.code=?').get(b.code || '');
        if (!pr || pr.tax_id !== b.tax_id) return send(res, 200, changeForm(req, '<div class="msg bad">清單編號與供應者統編不符</div>'));
        const caseNo = nextCase('CR', 'change_reqs'); const due = R.addWorkdays(now(), Number(P()[b.kind === 'major' ? 'major_change_days' : 'minor_change_days']));
        db.prepare('INSERT INTO change_reqs(case_no,product_id,kind,content,state,submitted_at,due_date) VALUES(?,?,?,?,?,?,?)').run(caseNo, pr.id, b.kind === 'major' ? 'major' : 'minor', b.content || '', '已送出', now(), due);
        audit('供應者', '品項異動申請', caseNo, b.kind);
        return send(res, 200, changeForm(req, `<div class="msg ok">已送出，案號 ${caseNo}，預定 ${due} 前完成更新。</div>`));
      }
      if ((m = pth.match(/^\/product\/([\w-]+)\/(inquiry|report)$/))) {
        const pr = db.prepare('SELECT * FROM products WHERE code=?').get(m[1]); if (!pr) return send(res, 404, 'not found', 'text/plain');
        if (m[2] === 'inquiry') { if (!String(b.company || '').trim() || !String(b.need || '').trim()) return send(res, 200, productPage(req, m[1], '<div class="msg bad">請填寫企業名稱與需求</div>')); db.prepare('INSERT INTO inquiries(product_id,company,need,created_at) VALUES(?,?,?,?)').run(pr.id, b.company, b.need, now()); db.prepare('UPDATE products SET inquiries=inquiries+1 WHERE id=?').run(pr.id); return send(res, 200, productPage(req, m[1], '<div class="msg ok">洽詢已記錄（模擬，未轉寄廠商）。</div>')); }
        db.prepare('INSERT INTO reports(product_id,reason,created_at) VALUES(?,?,?)').run(pr.id, b.reason || '其他', now()); audit('民眾', '品項通報', pr.code, b.reason);
        return send(res, 200, productPage(req, m[1], '<div class="msg ok">通報已送出，執行團隊將查證處理。</div>'));
      }
    }
    if (pth.startsWith('/admin')) {
      if (pth === '/admin/login' && req.method === 'POST') { const b = await parseBody(req); const role = ['管理員', '內容編輯', '審查委員'].includes(b.role) ? b.role : null; if (process.env.DEMO_ADMIN_CODE && b.code !== process.env.DEMO_ADMIN_CODE) return send(res, 200, login(req, '<div class="msg bad">展示存取碼錯誤</div>')); if (!role) return send(res, 200, login(req, '<div class="msg bad">身分錯誤</div>')); const sid = require('crypto').randomBytes(16).toString('hex'); SESS.set(sid, { role, name: role === '審查委員' ? (['委員甲', '委員乙', '委員丙'].includes(b.name) ? b.name : '委員甲') : '' }); audit(role, '登入', '後台'); return redirect(res, role === '審查委員' ? '/admin/review' : '/admin', `spp_sid=${sid}; HttpOnly; SameSite=Strict; Path=/`); }
      if (pth === '/admin/logout') { return redirect(res, '/', 'spp_sid=; Max-Age=0; Path=/'); }
      const user = getUser(req); if (!user) return redirect(res, '/admin/login');
      req.user = user;
      const reviewerAllowed = pth === '/admin' || pth.startsWith('/admin/review');
      if (user.role === '審查委員' && !reviewerAllowed) return send(res, 403, layout(req, '無權限', '<h1>無權限</h1><p>審查委員僅能檢視指派案件。</p>', { admin: true }));
      let m;
      if (req.method === 'GET') {
        const simple = { '/admin': user.role === '審查委員' ? r => reviewPage(r) : dash, '/admin/listings': adminListings, '/admin/review': r => reviewPage(r), '/admin/products': r => adminProducts(r), '/admin/changes': r => adminChanges(r), '/admin/deals': r => adminDeals(r), '/admin/rewards': adminRewards, '/admin/annual': r => annual(r), '/admin/params': r => paramsPage(r), '/admin/exports': exportsPage, '/admin/audit': auditPage };
        if (simple[pth]) return send(res, 200, simple[pth](req));
        if ((m = pth.match(/^\/admin\/listing\/(\d+)$/))) { const h = adminListing(req, Number(m[1])); return h ? send(res, 200, h) : send(res, 404, 'not found', 'text/plain'); }
        if ((m = pth.match(/^\/admin\/reward\/(\d+)$/))) { const h = adminReward(req, Number(m[1])); return h ? send(res, 200, h) : send(res, 404, 'not found', 'text/plain'); }
        if ((m = pth.match(/^\/admin\/export\/(products|rewards|listing_apps)\.csv$/))) {
          let rows;
          if (m[1] === 'products') rows = [['清單編號', '品項', '供應者', '統編', '主題', '標籤', '計價模式', '價格', '狀態', '上架日', '瀏覽', '洽詢', '報價', '成交筆數', '成交金額', '可列入獎勵']].concat(db.prepare(PRODUCT_SQL + ' ORDER BY p.code').all().map(decorate).map(p => [p.code, p.name, p.org_name, p.seller_tax_id, themeName(p.theme), p.tags, p.pricing_model, p.price_text, p.status, p.listed_at, p.views, p.inquiries, p.quotes, p.deals, p.deal_amount, p.reward_ok ? '是' : '否']));
          else if (m[1] === 'rewards') rows = [['案號', '狀態', '買方', '買方統編', '規模', '品項ID', '未稅金額', '簽約日', '付款日', '啟用日', '類型', '比例', '獎勵金額', '審查方式', '示範資料']].concat(db.prepare('SELECT * FROM rewards ORDER BY id').all().map(r => [r.case_no, r.state, r.buyer_name, r.buyer_tax_id, r.buyer_size, r.product_id, r.amount, r.contract_date, r.pay_date, r.accept_date, r.kind, r.rate, r.subsidy, r.route, r.demo ? '是' : '否']));
          else rows = [['案號', '路徑', '狀態', '企業', '統編', '品項', '主題', '送出日', '初審期限', '決定日', '說明']].concat(db.prepare('SELECT * FROM listing_apps ORDER BY id').all().map(a => [a.case_no, a.track === 'fast' ? '快速通道' : '公開徵求', a.state, a.org_name, a.tax_id, a.product_name, themeName(a.theme), a.submitted_at, a.due_date, a.decided_at, a.decision_note]));
          return send(res, 200, csv(rows), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="${m[1]}.csv"` });
        }
      }
      if (req.method === 'POST') {
        const b = await parseBody(req);
        if (user.role === '審查委員' && !(m = pth.match(/^\/admin\/review\/(\d+)$/))) return send(res, 403, 'forbidden', 'text/plain');
        if ((m = pth.match(/^\/admin\/review\/(\d+)$/))) return send(res, 200, postReview(req, Number(m[1]), b));
        if ((m = pth.match(/^\/admin\/listing\/(\d+)$/))) return send(res, 200, postListing(req, Number(m[1]), b) || 'not found');
        if ((m = pth.match(/^\/admin\/product\/(\d+)$/))) return send(res, 200, postProduct(req, Number(m[1]), b) || 'not found');
        if ((m = pth.match(/^\/admin\/reward\/(\d+)$/))) return send(res, 200, postReward(req, Number(m[1]), b) || 'not found');
        if ((m = pth.match(/^\/admin\/deal\/(\d+)$/))) return send(res, 200, postDeal(req, Number(m[1]), b));
        if ((m = pth.match(/^\/admin\/change\/(\d+)$/))) { const c = db.prepare('SELECT * FROM change_reqs WHERE id=?').get(Number(m[1])); db.prepare('UPDATE change_reqs SET state=?, decided_at=? WHERE id=?').run(b.action === 'ok' ? '已更新' : '退回', now(), c.id); audit(user.role, '異動處理：' + b.action, c.case_no); return send(res, 200, adminChanges(req, '<div class="msg ok">已處理</div>')); }
        if (pth === '/admin/annual') return send(res, 200, postAnnual(req, b));
        if (pth === '/admin/params') return send(res, 200, postParams(req, b));
      }
    }
    send(res, 404, layout(req, '找不到頁面', '<div class="emp7"><img src="/static/img/bot-think.webp" alt="" width="236" height="420"><div><h1>找不到頁面</h1><p>小採也迷路了。這個網址可能已經移動。</p><p class="row"><a class="x-btn dark" href="/">回首頁</a><a class="x-btn line" href="/catalog">找解方</a></p></div></div>'));
  } catch (e) {
    console.error(e);
    send(res, 500, '<!doctype html><meta charset="utf-8"><h1>系統錯誤</h1>' + (process.env.DEMO_ADMIN_CODE ? '' : '<pre>' + esc(e.message) + '</pre>'));
  }
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8116);
  http.createServer(handle).listen(port, '127.0.0.1', () => console.log(`SPP116 prototype: http://127.0.0.1:${port}/  (DB: ${D.DB_FILE})`));
}
module.exports = { handle, db };
