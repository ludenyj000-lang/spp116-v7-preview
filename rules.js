'use strict';
// 民間採購清單與獎勵規則：依《116年度新創採購_民間採購清單及獎勵制度規劃說明-v3》；
// 115/10/30 民間採購機制請益會議未定事項列為可調參數（source 欄註明）。

const THEMES = [
  [1, '營運管理與流程自動化', '文件與單據辨識、智慧排程、知識管理、簽核流程及營運數據儀表板（不含產線機台與實體空間硬體控制）。'],
  [2, '智慧製造與供應鏈管理', '機台稼動預警、AI品質檢測、倉儲庫存辨識及智慧運輸管理。'],
  [3, '能源與淨零治理', '智慧電表與需量控制、設備節能調控、碳盤查系統，及具減碳、循環經濟或環保標章特性之商品（含社創資料庫環境友善品項）。'],
  [4, '行銷獲客與商機拓展', 'CRM、精準行銷與內容生成、會員經營、電商與跨境拓銷輔助系統及智慧客服。'],
  [5, '資安防護與合規治理', '網路與端點防護、權限與資料備份／遷移工具、資安監測及個資／ESG合規稽核系統。'],
  [6, '財務控管與採購優化', '智慧記帳與對帳、費用與發票管理、預算控管及採購比價分析工具。'],
  [7, '職場健康、照護與共融福祉', '員工生理量測與健康管理平台、職場安全防護、智慧照護方案及身心障礙／共融支持產品（含社創資料庫照護與共融品項）。'],
  [8, '智慧場域與永續商務選品', '辦公、門市或展演空間之門禁、人流與環境感測及空間預約管理；員工福利、客戶禮贈及活動伴手禮之地方創生、食農或公益特色商品（含社創資料庫特色商品）。'],
];
const TAGS = ['AI應用', '雲端SaaS', '物聯網感測', '社創／SDGs影響力'];
const QUALS = ['創新研究獎', '新創事業獎', '場域實證．共創解題', '創新照護名錄', '共同供應契約立約品項', '社會創新組織登錄', '其他經認列之政府計畫或獎項'];
const DIMS = [
  ['innov', '技術與服務創新性', 30, 'floor_innov'],
  ['fit', '民間應用情境與適配性', 30, 'floor_fit'],
  ['feas', '導入可行性與價格合理性', 25, 'floor_feas'],
  ['ops', '交付量能、資安與維運', 15, 'floor_ops'],
];

const LISTING_STATES = ['已送出', '待補正', '形式初審通過', '專家書審中', '待複審會議', '核准上架', '不通過'];
const REWARD_STATES = ['已送出', '待補正', '單據初審通過', '書面審查中', '審查會議', '核定', '已撥款', '不通過'];
const PRODUCT_STATES = ['上架中', '黃牌暫停', '紅牌下架', '年度檢討健檢中', '退場下架'];

// 參數：key -> [預設值, 型別, 說明, 依據]
const PARAM_DEFS = {
  sim_date: ['2027-06-10', 'date', '系統模擬日期（決定開放梯次與年限計算）', '雛形測試用'],
  fast_track_years: [5, 'int', '快速通道實績採認年限（年）', '已定案：5年（v3近5年）'],
  require_version_check: [1, 'bool', '快速通道須核對上架版本與原通過版本一致；不一致須補充資料', '10/30請益：委員提醒產品迭代後須確認版本'],
  general_plan: ['方案二', 'text', '一般通道申請資格方案（方案一：限既有實績；方案二：符合基本條件即可送件）', '10/30請益並列兩方案；v3採開放徵求，對應方案二'],
  capital_threshold: ['', 'money', '一般通道資本額初篩門檻（元；空白＝不設）', '10/30請益：執行團隊構想，金額未定'],
  priority_themes: ['', 'text', '年度優先主題編號（以逗號分隔，空白＝不設）', '10/30請益：可依年度政策主題挑選，未定'],
  pass_avg: [75, 'int', '一般通道總平均及格分數', 'v3'],
  floor_innov: [21, 'int', '技術與服務創新性及格底線（滿分30）', 'v3'],
  floor_fit: [21, 'int', '民間應用情境與適配性及格底線（滿分30）', 'v3'],
  floor_feas: [17, 'int', '導入可行性與價格合理性及格底線（滿分25）', 'v3'],
  floor_ops: [10, 'int', '交付量能、資安與維運及格底線（滿分15）', 'v3'],
  min_reviewers: [2, 'int', '一般通道每案書審委員最少人數', 'v3'],
  meeting_price: [1000000, 'money', '高單價複審門檻（品項單價逾此金額召開複審）', 'v3'],
  divergence: [15, 'int', '書審意見分歧門檻（委員總分差距達此分數召開複審）', 'v3未定分差，預設15分待定'],
  intake_days: [5, 'int', '上架申請形式初審期限（工作天）', 'v3：收件後3至5個工作天'],
  minor_change_days: [3, 'int', '形式異動更新期限（工作天）', 'v3'],
  major_change_days: [7, 'int', '實質異動更新期限（工作天）', 'v3'],
  listing_windows: ['01-01~03-31;08-01~09-30', 'text', '上架徵集梯次（月-日區間，分號分隔）', 'v3：每年1至3月、8至9月；快速通道得隨到隨審'],
  fast_track_rolling: [1, 'bool', '快速通道隨到隨審、按月批次上架', 'v3註'],
  yellow_days: [30, 'int', '黃牌暫停改善期限（日，15至30）', 'v3'],
  red_suspend_years: [2, 'int', '紅牌停權年數（1至2）', 'v3'],
  zero_sale_days: [365, 'int', '零成交納入年度檢討之上架日數', 'v3'],
  health_check_months: [3, 'int', '品項健檢調整觀察期（月）', 'v3'],
  startup_age_years: [8, 'int', '獎勵認列之賣方成立年限（未滿N年）', 'v3'],
  first_rate: [10, 'int', '首購補助比例（%）', 'v3'],
  repeat_rate: [5, 'int', '續購補助比例（%）', 'v3'],
  buyer_cap_sme: [5000000, 'money', '中小企業買方年度累計補助上限（元）', 'v3'],
  buyer_cap_large: [2000000, 'money', '中大型企業買方年度累計補助上限（元）', 'v3'],
  item_cap_buyers: [10, 'int', '同一品項年度補助認列買方家次上限', 'v3'],
  item_cap_amount: [10000000, 'money', '同一品項年度補助認列累計補助金額上限（元）', 'v3'],
  effect_report_threshold: [1000000, 'money', '須附導入成效報告並召開審查會議之採購金額門檻（元）', 'v3'],
  annual_reward_budget: [75000000, 'money', '年度民間採購獎勵總預算（元；空白＝不控管）', '115/10/30規劃：代管補助款中民間採購補助7,500萬元（實證1,200萬、機構獎勵500萬另計）'],
  batch1_share: [40, 'int', '第一梯次核定額度占年度預算比例（%）', '規劃建議：保留第二梯次額度，避免上半年耗盡'],
  budget_alert_pct: [80, 'int', '預算預警水位（已核定＋審查中占年度預算%）', '規劃建議'],
  reward_windows: ['06-01~06-30>01-01~05-31;11-01~11-30>06-01~10-31', 'text', '獎勵受理梯次（受理期間>可認列啟用期間）', 'v3：6月受理1/1–5/31案件；11月受理6/1–10/31案件'],
};

function num(v) { if (v === '' || v === null || v === undefined) return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
function ymd(d) { return d.toISOString().slice(0, 10); }
function parseD(s) { return new Date(s + 'T00:00:00Z'); }
function addWorkdays(dateStr, n) { // 僅排除週六日；國定假日未納入
  const d = parseD(dateStr); let k = 0;
  while (k < n) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) k++; }
  return ymd(d);
}
function yearsBetween(a, b) { // 完整年數
  const A = parseD(a), B = parseD(b);
  let y = B.getUTCFullYear() - A.getUTCFullYear();
  if (B.getUTCMonth() < A.getUTCMonth() || (B.getUTCMonth() === A.getUTCMonth() && B.getUTCDate() < A.getUTCDate())) y--;
  return y;
}
function daysBetween(a, b) { return Math.round((parseD(b) - parseD(a)) / 86400000); }
function inMd(dateStr, range) { const md = dateStr.slice(5); const [a, b] = range.split('~'); return md >= a && md <= b; }

function listingWindowOpen(P, date) {
  return String(P.listing_windows).split(';').some(r => r && inMd(date, r));
}
function rewardWindow(P, date) { // 回傳目前開放之梯次 {no, open, covers:[from,to]}
  const y = date.slice(0, 4); let no = 0;
  for (const seg of String(P.reward_windows).split(';')) {
    no++; if (!seg) continue; const [open, cover] = seg.split('>');
    if (inMd(date, open)) { const [a, b] = cover.split('~'); return { no, open, from: `${y}-${a}`, to: `${y}-${b}` }; }
  }
  return null;
}

// 上架申請：資格初篩
function screenListing(P, app, org) {
  const issues = [];
  const date = P.sim_date;
  if (!app.deliverable) issues.push('品項須為可獨立操作、交易及交付之具體產品或服務；純人力勞務外包或純顧問諮詢不予納入');
  if (!app.security_self_check) issues.push('未完成資安自我檢核表（全品項必填）');
  if (app.high_security && !app.security_report) issues.push('涉及雲端、個資或高度資安需求，須檢附弱點掃描、滲透測試、ISO 27001或相關檢測報告');
  for (const f of [['pricing_model', '計價模式'], ['lead_time', '交期'], ['integration', '軟硬體介接條件'], ['warranty', '保固'], ['exit_terms', '資料遷移退場規範'], ['scenario', '民間企業應用情境']]) {
    if (!String(app[f[0]] || '').trim()) issues.push(`未揭露${f[1]}`);
  }
  if (app.track === 'fast') {
    if (!app.qual_type || !app.qual_date) issues.push('快速通道須填寫通過紀錄類別及日期');
    else if (yearsBetween(app.qual_date, date) >= Number(P.fast_track_years)) issues.push(`通過紀錄已逾${P.fast_track_years}年，應改走公開徵求`);
    if (Number(P.require_version_check) && app.version_same !== 1 && !String(app.version_note || '').trim()) issues.push('上架版本與原通過版本不同，須補充版本差異說明');
  } else {
    if (!listingWindowOpen(P, date)) issues.push(`公開徵求目前非受理梯次（${P.listing_windows}）`);
    if (P.general_plan === '方案一' && !app.qual_type) issues.push('一般通道採方案一：限具政府計畫補助、輔導獎項或相關認可實績者申請');
    const cap = num(P.capital_threshold);
    if (cap !== null && org && Number(org.capital || 0) < cap) issues.push(`資本額未達初篩門檻${cap.toLocaleString()}元`);
    const pr = String(P.priority_themes || '').split(',').map(s => s.trim()).filter(Boolean).map(Number);
    if (pr.length && !pr.includes(Number(app.theme))) issues.push(`本年度優先主題為第${pr.join('、')}類`);
  }
  return issues;
}

// 一般通道評分
function evaluateScores(P, scores, ctx = {}) {
  const res = { n: scores.length, dims: {}, avg: null, pass: false, needMeeting: false, reasons: [] };
  if (scores.length < Number(P.min_reviewers)) { res.reasons.push(`書審委員不足${P.min_reviewers}位`); return res; }
  let failFloor = false;
  for (const [k, label, , fk] of DIMS) {
    const a = scores.reduce((s, x) => s + Number(x[k]), 0) / scores.length;
    res.dims[k] = Math.round(a * 10) / 10;
    if (a < Number(P[fk])) { failFloor = true; res.reasons.push(`${label}平均${res.dims[k]}分，未達底線${P[fk]}分`); }
  }
  const totals = scores.map(x => DIMS.reduce((s, d) => s + Number(x[d[0]]), 0));
  res.avg = Math.round(totals.reduce((a, b) => a + b, 0) / totals.length * 10) / 10;
  if (res.avg < Number(P.pass_avg)) res.reasons.push(`總平均${res.avg}分，未達${P.pass_avg}分`);
  res.pass = !failFloor && res.avg >= Number(P.pass_avg);
  if (Math.max(...totals) - Math.min(...totals) >= Number(P.divergence)) { res.needMeeting = true; res.reasons.push(`委員總分差距${Math.max(...totals) - Math.min(...totals)}分，達分歧門檻`); }
  if (Number(ctx.unit_price || 0) > Number(P.meeting_price)) { res.needMeeting = true; res.reasons.push('高單價品項，召開複審並實機展示'); }
  if (ctx.high_security) { res.needMeeting = true; res.reasons.push('高度資安敏感，召開複審'); }
  return res;
}

// 採購獎勵試算
// claim: {buyer_tax_id, buyer_size, buyer_type, product_id, amount, contract_date, accept_date, related_party, dup_subsidy}
// ctx: {product, seller, priorClaims:[{buyer_tax_id, theme, product_id, subsidy, year, contract_date, state}], approvedTotal}
function calcReward(P, claim, ctx) {
  const r = { eligible: true, reasons: [], notes: [], kind: null, rate: 0, raw: 0, final: 0, route: null, needReport: false, window: null };
  const { product, seller } = ctx;
  const amt = Number(claim.amount || 0);
  if (!product) { r.eligible = false; r.reasons.push('查無該清單品項編號'); return r; }
  if (['個人', '政府機關', '公營事業'].includes(claim.buyer_type)) { r.eligible = false; r.reasons.push('買方須為依法設立之法人或事業體，排除自然人、政府機關及公營事業'); }
  if (!/^\d{8}$/.test(String(claim.buyer_tax_id || ''))) { r.eligible = false; r.reasons.push('買方統一編號格式應為8碼數字'); }
  if (seller && String(claim.buyer_tax_id) === String(seller.tax_id)) { r.eligible = false; r.reasons.push('買賣雙方為同一統編'); }
  if (claim.related_party) { r.eligible = false; r.reasons.push('買賣雙方為關係人或母子公司，屬內部交易'); }
  if (claim.dup_subsidy) { r.eligible = false; r.reasons.push('同筆支出已申請其他政府機關同性質補助'); }
  if (!(amt > 0)) { r.eligible = false; r.reasons.push('未稅採購金額須大於0'); }
  if (seller && claim.contract_date) {
    const age = yearsBetween(seller.established, claim.contract_date);
    if (age >= Number(P.startup_age_years)) { r.eligible = false; r.reasons.push(`賣方於簽約日已成立${age}年，非成立${P.startup_age_years}年內新創；品項僅供選購比較`); }
  }
  if (product.listed_at && claim.contract_date && claim.contract_date < product.listed_at) { r.eligible = false; r.reasons.push(`簽約日早於品項上架日（${product.listed_at}）`); }
  if (['紅牌下架', '退場下架'].includes(product.status)) { r.eligible = false; r.reasons.push(`品項目前狀態為${product.status}`); }
  if (product.status === '黃牌暫停') { r.eligible = false; r.reasons.push('品項黃牌暫停中，暫停新增補助資格'); }
  const w = rewardWindow(P, P.sim_date);
  r.window = w;
  if (!w) { r.eligible = false; r.reasons.push('目前非獎勵受理期間'); }
  else if (claim.accept_date) {
    const yStart = `${P.sim_date.slice(0, 4)}-01-01`;
    const from = w.no === 2 ? yStart : w.from; // 第二梯次另受理第一梯次尚未請領之當年度案件
    if (claim.accept_date < from || claim.accept_date > w.to) { r.eligible = false; r.reasons.push(`交付啟用日不在本梯次可認列期間（${from}～${w.to}）`); }
  }
  const year = (claim.contract_date || P.sim_date).slice(0, 4);
  const live = (ctx.priorClaims || []).filter(c => c.state !== '不通過');
  const repeat = live.some(c => c.buyer_tax_id === claim.buyer_tax_id && Number(c.theme) === Number(product.theme));
  r.kind = repeat ? '續購' : '首購';
  r.rate = Number(repeat ? P.repeat_rate : P.first_rate) / 100;
  r.raw = Math.floor(amt * r.rate);
  let final = r.raw;
  const buyerCap = Number(claim.buyer_size === '中小企業' ? P.buyer_cap_sme : P.buyer_cap_large);
  const buyerUsed = live.filter(c => c.buyer_tax_id === claim.buyer_tax_id && c.year === year).reduce((s, c) => s + Number(c.subsidy || 0), 0);
  if (final > buyerCap - buyerUsed) { final = Math.max(0, buyerCap - buyerUsed); r.notes.push(`買方年度上限${buyerCap.toLocaleString()}元，已使用${buyerUsed.toLocaleString()}元`); }
  const itemClaims = live.filter(c => Number(c.product_id) === Number(product.id) && c.year === year);
  const itemBuyers = new Set(itemClaims.map(c => c.buyer_tax_id));
  const itemAmt = itemClaims.reduce((s, c) => s + Number(c.subsidy || 0), 0);
  if (!itemBuyers.has(claim.buyer_tax_id) && itemBuyers.size >= Number(P.item_cap_buyers)) { final = 0; r.notes.push(`本品項年度已達${P.item_cap_buyers}家次買方上限，仍可銷售，不再納入補助計算`); }
  if (final > Number(P.item_cap_amount) - itemAmt) { final = Math.max(0, Number(P.item_cap_amount) - itemAmt); r.notes.push(`本品項年度補助累計已達${itemAmt.toLocaleString()}元，上限${Number(P.item_cap_amount).toLocaleString()}元`); }
  const budget = num(P.annual_reward_budget);
  if (budget !== null) {
    let left = budget - Number(ctx.approvedTotal || 0); let why = '年度民間採購獎勵總預算額度不足，依序遞補';
    const share = num(P.batch1_share);
    if (w && w.no === 1 && share !== null) {
      const b1 = Math.floor(budget * share / 100) - Number(ctx.approvedBatch1 || 0);
      if (b1 < left) { left = b1; why = `第一梯次核定額度（年度預算${share}%）不足，餘額保留第二梯次，本案依序遞補`; }
    }
    if (final > left) { final = Math.max(0, left); r.notes.push(why); }
  } else r.notes.push('年度採購獎勵總預算尚未設定，未納入額度控管');
  r.final = r.eligible ? final : 0;
  const yearAmt = amt + live.filter(c => c.buyer_tax_id === claim.buyer_tax_id && c.year === year).reduce((s, c) => s + Number(c.amount || 0), 0);
  r.needReport = amt >= Number(P.effect_report_threshold) || yearAmt >= Number(P.effect_report_threshold);
  r.route = r.needReport ? '審查會議（含導入成效報告詢答，必要時實地抽查）' : '專家書面審查';
  return r;
}

module.exports = { THEMES, TAGS, QUALS, DIMS, LISTING_STATES, REWARD_STATES, PRODUCT_STATES, PARAM_DEFS,
  addWorkdays, yearsBetween, daysBetween, listingWindowOpen, rewardWindow, screenListing, evaluateScores, calcReward, num };
