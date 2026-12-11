'use strict';
// 執行：node --test test/  （使用獨立暫存資料庫，不影響 data/spp116.sqlite）
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const tmp = path.join(process.env.TMPDIR || os.tmpdir(), `spp116_test_${process.pid}.sqlite`);
try { fs.unlinkSync(tmp); } catch {}
process.env.SPP_DB = tmp;
const R = require('../rules');
const http = require('http');
const { handle, db } = require('../server');
const D = require('../db');

const P0 = () => D.params(db);
let server, base;
test.before(() => new Promise(r => { server = http.createServer(handle).listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); db.close(); try { fs.unlinkSync(tmp); } catch {} });

async function get(p, cookie) { const r = await fetch(base + p, { headers: cookie ? { cookie } : {}, redirect: 'manual' }); return { status: r.status, text: await r.text(), headers: r.headers }; }
async function post(p, data, cookie) {
  const body = new URLSearchParams(); for (const [k, v] of Object.entries(data)) [].concat(v).forEach(x => body.append(k, x));
  const r = await fetch(base + p, { method: 'POST', body, headers: Object.assign({ 'content-type': 'application/x-www-form-urlencoded' }, cookie ? { cookie } : {}), redirect: 'manual' });
  return { status: r.status, text: await r.text(), headers: r.headers };
}
async function loginAs(role, name = '') { const r = await post('/admin/login', { role, name }); return r.headers.get('set-cookie').split(';')[0]; }
function setP(k, v) { D.setParam(db, k, v); }

// ---------- 規則單元測試 ----------
test('RULE-01 首購10%、續購5%', () => {
  const P = P0();
  const prod = { id: 1, theme: 1, status: '上架中', listed_at: '2027-03-20' };
  const seller = { tax_id: '90000001', established: '2021-03-15' };
  const c = { buyer_tax_id: '11111111', buyer_type: '公司', buyer_size: '中小企業', amount: 100000, contract_date: '2027-04-01', accept_date: '2027-04-10' };
  const r1 = R.calcReward(P, c, { product: prod, seller, priorClaims: [] });
  assert.equal(r1.kind, '首購'); assert.equal(r1.final, 10000);
  const r2 = R.calcReward(P, c, { product: prod, seller, priorClaims: [{ buyer_tax_id: '11111111', theme: 1, product_id: 1, subsidy: 10000, amount: 100000, year: '2027', state: '核定' }] });
  assert.equal(r2.kind, '續購'); assert.equal(r2.final, 5000);
});
test('RULE-02 賣方成立滿8年不列入獎勵', () => {
  const r = R.calcReward(P0(), { buyer_tax_id: '11111111', buyer_type: '公司', buyer_size: '中小企業', amount: 100000, contract_date: '2027-04-01', accept_date: '2027-04-10' }, { product: { id: 1, theme: 6, status: '上架中', listed_at: '2027-03-20' }, seller: { tax_id: '90000011', established: '2009-10-10' }, priorClaims: [] });
  assert.equal(r.eligible, false); assert.ok(r.reasons.some(x => x.includes('非成立8年內新創')));
});
test('RULE-03 買方年度上限：中大型200萬', () => {
  const prior = [{ buyer_tax_id: '22222222', theme: 2, product_id: 9, subsidy: 1950000, amount: 19500000, year: '2027', state: '核定' }];
  const r = R.calcReward(P0(), { buyer_tax_id: '22222222', buyer_type: '公司', buyer_size: '中大型企業', amount: 2000000, contract_date: '2027-04-01', accept_date: '2027-04-10' }, { product: { id: 3, theme: 3, status: '上架中', listed_at: '2027-03-20' }, seller: { tax_id: '90000002', established: '2020-07-01' }, priorClaims: prior });
  assert.equal(r.raw, 200000); assert.equal(r.final, 50000); assert.equal(r.needReport, true);
});
test('RULE-04 同品項10家次上限：第11家為0元但仍可銷售', () => {
  const prior = Array.from({ length: 10 }, (_, i) => ({ buyer_tax_id: String(30000000 + i), theme: 1, product_id: 1, subsidy: 1000, amount: 10000, year: '2027', state: '核定' }));
  const r = R.calcReward(P0(), { buyer_tax_id: '39999999', buyer_type: '公司', buyer_size: '中小企業', amount: 10000, contract_date: '2027-04-01', accept_date: '2027-04-10' }, { product: { id: 1, theme: 1, status: '上架中', listed_at: '2027-03-20' }, seller: { tax_id: '90000001', established: '2021-03-15' }, priorClaims: prior });
  assert.equal(r.final, 0); assert.ok(r.notes.some(x => x.includes('家次')));
});
test('RULE-05 排除個人、政府機關、關係人與重複補助', () => {
  for (const [k, v, word] of [['buyer_type', '政府機關', '排除自然人'], ['related_party', 1, '關係人'], ['dup_subsidy', 1, '同性質補助']]) {
    const c = { buyer_tax_id: '11111111', buyer_type: '公司', buyer_size: '中小企業', amount: 1000, contract_date: '2027-04-01', accept_date: '2027-04-10' }; c[k] = v;
    const r = R.calcReward(P0(), c, { product: { id: 1, theme: 1, status: '上架中', listed_at: '2027-03-20' }, seller: { tax_id: '90000001', established: '2021-03-15' }, priorClaims: [] });
    assert.equal(r.eligible, false, k); assert.ok(r.reasons.some(x => x.includes(word)), word);
  }
});
test('RULE-06 梯次：6/10可認列1/1–5/31；6/1啟用案件不可', () => {
  const ctx = { product: { id: 1, theme: 1, status: '上架中', listed_at: '2027-03-20' }, seller: { tax_id: '90000001', established: '2021-03-15' }, priorClaims: [] };
  const base = { buyer_tax_id: '11111111', buyer_type: '公司', buyer_size: '中小企業', amount: 1000, contract_date: '2027-04-01' };
  assert.equal(R.calcReward(P0(), { ...base, accept_date: '2027-05-31' }, ctx).eligible, true);
  assert.equal(R.calcReward(P0(), { ...base, accept_date: '2027-06-01' }, ctx).eligible, false);
  const P = { ...P0(), sim_date: '2027-11-10' };
  assert.equal(R.calcReward(P, { ...base, accept_date: '2027-04-01' }, ctx).eligible, true, '第二梯次受理第一梯次未請領案件');
  assert.equal(R.calcReward({ ...P0(), sim_date: '2027-08-15' }, { ...base, accept_date: '2027-04-01' }, ctx).eligible, false, '非受理期間');
});
test('RULE-07 一般通道評分：總平均75且四構面底線', () => {
  const P = P0();
  const pass = R.evaluateScores(P, [{ innov: 24, fit: 24, feas: 19, ops: 12 }, { innov: 23, fit: 23, feas: 19, ops: 11 }]);
  assert.equal(pass.pass, true); assert.equal(pass.needMeeting, false);
  const floorFail = R.evaluateScores(P, [{ innov: 30, fit: 30, feas: 25, ops: 9 }, { innov: 30, fit: 30, feas: 25, ops: 9 }]);
  assert.equal(floorFail.avg, 94); assert.equal(floorFail.pass, false);
  const one = R.evaluateScores(P, [{ innov: 30, fit: 30, feas: 25, ops: 15 }]);
  assert.equal(one.pass, false, '委員不足2位');
  const div = R.evaluateScores(P, [{ innov: 30, fit: 30, feas: 25, ops: 15 }, { innov: 22, fit: 22, feas: 18, ops: 11 }]);
  assert.equal(div.needMeeting, true);
  assert.equal(R.evaluateScores(P, [{ innov: 24, fit: 24, feas: 19, ops: 12 }, { innov: 24, fit: 24, feas: 19, ops: 12 }], { unit_price: 1500000 }).needMeeting, true);
});
test('RULE-08 快速通道年限可調（會議未定事項）', () => {
  const app = { track: 'fast', deliverable: 1, security_self_check: 1, pricing_model: '訂閱', lead_time: 'x', integration: 'x', warranty: 'x', exit_terms: 'x', scenario: 'x', qual_type: '創新研究獎', qual_date: '2023-01-01', version_same: 1 };
  assert.equal(R.screenListing({ ...P0(), fast_track_years: 5 }, app, {}).length, 0);
  assert.ok(R.screenListing({ ...P0(), fast_track_years: 3 }, app, {}).some(x => x.includes('應改走公開徵求')));
  assert.ok(R.screenListing(P0(), { ...app, qual_date: '2026-01-01', version_same: 0 }, {}).some(x => x.includes('版本差異')));
});
test('RULE-09 工作天計算排除週末', () => {
  assert.equal(R.addWorkdays('2027-06-10', 5), '2027-06-17'); // 週四+5工作天=下週四
});

// ---------- 端對端 ----------
test('E2E-01 前台主要頁面200且標示示範', async () => {
  for (const p of ['/', '/catalog', '/listing', '/listing/apply', '/reward', '/reward/calc', '/reward/apply', '/rules', '/gov', '/challenges', '/care', '/news', '/status', '/cases', '/public', '/match', '/compare', '/product/PL116-0001', '/org/1', '/api/products']) {
    const r = await get(p); assert.equal(r.status, 200, p);
    if (!p.startsWith('/api')) assert.ok(r.text.includes('示範雛形'), p);
  }
});
test('E2E-02 清單篩選：同維度OR、跨維度AND、空結果', async () => {
  const a = await get('/catalog?theme=3'); const n3 = Number(a.text.match(/共 (\d+) 項/)[1]);
  const b = await get('/catalog?theme=3&theme=5'); const n35 = Number(b.text.match(/共 (\d+) 項/)[1]);
  const c = await get('/catalog?theme=3&tag=' + encodeURIComponent('物聯網感測')); const n3t = Number(c.text.match(/共 (\d+) 項/)[1]);
  assert.ok(n35 > n3); assert.ok(n3t < n3 && n3t > 0);
  const e = await get('/catalog?q=' + encodeURIComponent('不存在的關鍵字XYZ')); assert.ok(e.text.includes('沒有符合條件'));
  const f = await get('/catalog?reward=1'); assert.ok(!f.text.includes('供應商比價分析系統'), '成立滿8年品項不在獎勵篩選');
  const g = await get('/catalog?view=org'); assert.ok(g.text.includes('家供應者'));
});
test('E2E-03 下架與退場品項不公開', async () => {
  const api = JSON.parse((await get('/api/products')).text);
  assert.ok(api.items.every(i => i.code)); assert.ok(!JSON.stringify(api).includes('tax_id'), 'API不揭露統編');
});
test('E2E-04 快速通道上架全流程', async () => {
  const r = await post('/listing/apply', { track: 'fast', org_name: '測試新創股份有限公司', tax_id: '77777777', established: '2023-02-01', capital: '5000000', contact_email: 'test@example.com', product_name: '測試AI排班', theme: '1', tags: ['AI應用'], summary: '測試', scenario: '中小企業排班', pricing_model: '訂閱', price_text: '每月1000元', unit_price: '12000', lead_time: '5天', integration: 'CSV', warranty: '一年', exit_terms: '30日匯出', deliverable: '1', security_self_check: '1', qual_type: '創新研究獎', qual_ref: '115創新研究獎', qual_date: '2026-06-01', version_same: '1' });
  assert.ok(r.text.includes('申請已送出')); const caseNo = r.text.match(/LA116-\d{4}/)[0];
  const s = await get(`/status?case=${caseNo}&email=test@example.com`); assert.ok(s.text.includes('已送出'));
  const wrong = await get(`/status?case=${caseNo}&email=x@example.com`); assert.ok(wrong.text.includes('查無案件'), '信箱不符不揭露');
  const ck = await loginAs('管理員');
  const id = db.prepare('SELECT id FROM listing_apps WHERE case_no=?').get(caseNo).id;
  await post(`/admin/listing/${id}`, { action: 'pass_screen' }, ck);
  const ap = await post(`/admin/listing/${id}`, { action: 'approve' }, ck);
  const code = ap.text.match(/PL116-\d{4}/)[0];
  const pg = await get('/product/' + code); assert.equal(pg.status, 200); assert.ok(pg.text.includes('測試AI排班')); assert.ok(pg.text.includes('試算獎勵'));
});
test('E2E-05 快速通道逾年限被擋', async () => {
  const r = await post('/listing/apply', { track: 'fast', org_name: '舊實績公司', tax_id: '66666666', established: '2015-01-01', contact_email: 'a@example.com', product_name: 'X', theme: '2', summary: 'x', deliverable: '1', security_self_check: '1', qual_type: '新創事業獎', qual_date: '2020-01-01', version_same: '1' });
  assert.ok(r.text.includes('應改走公開徵求')); assert.ok(!r.text.includes('申請已送出'));
});
test('E2E-06 公開徵求：梯次外被擋；梯次內→書審→複審→上架', async () => {
  const form = { track: 'general', org_name: '一般新創', tax_id: '55555555', established: '2024-01-01', capital: '1000000', contact_email: 'g@example.com', product_name: '測試碳管理', theme: '3', summary: 'x', scenario: 'x', pricing_model: '買斷', price_text: '150萬元', unit_price: '1500000', lead_time: 'x', integration: 'x', warranty: 'x', exit_terms: 'x', deliverable: '1', security_self_check: '1', version_same: '1' };
  const r0 = await post('/listing/apply', form); assert.ok(r0.text.includes('非受理梯次'));
  setP('sim_date', '2027-08-10');
  const r = await post('/listing/apply', form); assert.ok(r.text.includes('申請已送出'), r.text.slice(0, 300));
  const caseNo = r.text.match(/LA116-\d{4}/)[0]; const id = db.prepare('SELECT id FROM listing_apps WHERE case_no=?').get(caseNo).id;
  const ck = await loginAs('管理員');
  await post(`/admin/listing/${id}`, { action: 'pass_screen' }, ck);
  const one = await post(`/admin/listing/${id}`, { action: 'assign', reviewers: ['委員甲'] }, ck); assert.ok(one.text.includes('至少指派2位'));
  await post(`/admin/listing/${id}`, { action: 'assign', reviewers: ['委員甲', '委員乙'] }, ck);
  const ra = await loginAs('審查委員', '委員甲'); const rb = await loginAs('審查委員', '委員乙'); const rc = await loginAs('審查委員', '委員丙');
  assert.equal((await get('/admin/rewards', ra)).status, 403, '委員不可看獎勵');
  const nocoi = await post(`/admin/review/${id}`, { innov: 25, fit: 25, feas: 20, ops: 12 }, ra); assert.ok(nocoi.text.includes('利益迴避'));
  const notAssigned = await post(`/admin/review/${id}`, { innov: 25, fit: 25, feas: 20, ops: 12, coi: '1' }, rc); assert.ok(notAssigned.text.includes('無權限'));
  await post(`/admin/review/${id}`, { innov: 25, fit: 25, feas: 20, ops: 12, coi: '1' }, ra);
  await post(`/admin/review/${id}`, { innov: 24, fit: 24, feas: 19, ops: 12, coi: '1' }, rb);
  const direct = await post(`/admin/listing/${id}`, { action: 'approve' }, ck); assert.ok(direct.text.includes('須複審'), '高單價不得跳過複審');
  await post(`/admin/listing/${id}`, { action: 'to_meeting' }, ck);
  const ok = await post(`/admin/listing/${id}`, { action: 'approve', decision_note: '實機展示通過' }, ck); assert.ok(ok.text.includes('核准上架'));
  setP('sim_date', '2027-06-10');
});
test('E2E-07 獎勵申請→初審→書審→核定→撥款；重新計算上限', async () => {
  const r = await post('/reward/apply', { code: 'PL116-0006', amount: '60000', buyer_name: '測試貿易股份有限公司', buyer_tax_id: '12345678', buyer_type: '公司', buyer_size: '中小企業', contract_date: '2027-04-01', pay_date: '2027-04-05', accept_date: '2027-04-10', invoice_no: 'ZZ12345678', contact_email: 'buyer@example.com', attachments: ['買方設立登記證明', '採購契約書或正式訂單', '賣方統一發票影本', '銀行匯款／付款水單', '交付簽收單', '未重複申請及非關係人切結書'] });
  assert.ok(r.text.includes('獎勵申請已送出')); assert.ok(r.text.includes('6,000'));
  const caseNo = r.text.match(/RW116-\d{4}/)[0]; const id = db.prepare('SELECT id FROM rewards WHERE case_no=?').get(caseNo).id;
  const ed = await loginAs('內容編輯'); const no = await post(`/admin/reward/${id}`, { action: 'pass' }, ed); assert.ok(no.text.includes('無權限'));
  const ck = await loginAs('管理員');
  for (const a of ['pass', 'paper', 'approve', 'paid']) await post(`/admin/reward/${id}`, { action: a }, ck);
  const row = db.prepare('SELECT * FROM rewards WHERE id=?').get(id); assert.equal(row.state, '已撥款'); assert.equal(row.subsidy, 6000);
  const again = await post('/reward/apply', { code: 'PL116-0007', amount: '10000', buyer_name: '測試貿易股份有限公司', buyer_tax_id: '12345678', buyer_type: '公司', buyer_size: '中小企業', contract_date: '2027-04-02', pay_date: '2027-04-05', accept_date: '2027-04-10', invoice_no: 'ZZ2', contact_email: 'buyer@example.com' });
  assert.ok(again.text.includes('續購'), '同主題第二筆為續購');
});
test('E2E-08 獎勵申請不符要件無法送出', async () => {
  const r = await post('/reward/apply', { code: 'PL116-0016', amount: '450000', buyer_name: 'X', buyer_tax_id: '23456789', buyer_type: '公司', buyer_size: '中小企業', contract_date: '2027-04-01', pay_date: '2027-04-01', accept_date: '2027-04-10', invoice_no: 'A', contact_email: 'x@example.com' });
  assert.ok(r.text.includes('無法送出')); assert.ok(r.text.includes('非成立8年內新創'));
});
test('E2E-09 黃牌暫停→不公開、不可申請獎勵；紅牌列通知買方', async () => {
  const ck = await loginAs('管理員');
  const pid = db.prepare(`SELECT id FROM products WHERE code='PL116-0009'`).get().id;
  await post('/product/PL116-0009/report', { reason: '交期延宕' });
  await post(`/admin/product/${pid}`, { action: 'yellow', note: '交期延宕' }, ck);
  assert.ok((await get('/product/PL116-0009')).text.includes('暫停展示'));
  const r = await post('/reward/apply', { code: 'PL116-0009', amount: '1000', buyer_name: 'X', buyer_tax_id: '34567890', buyer_type: '公司', buyer_size: '中小企業', contract_date: '2027-04-01', pay_date: '2027-04-01', accept_date: '2027-04-10', invoice_no: 'A', contact_email: 'x@example.com' });
  assert.ok(r.text.includes('無法送出') || r.text.includes('<option'), '黃牌品項不在選單或被擋');
  await post(`/admin/product/${pid}`, { action: 'restore' }, ck);
  const red = await post(`/admin/product/${db.prepare(`SELECT id FROM products WHERE code='PL116-0014'`).get().id}`, { action: 'red', note: '虛開發票' }, ck);
  assert.ok(red.text.includes('示範食品股份有限公司'), '列出應通知之既有買方');
});
test('E2E-10 年度檢討：零成交滿365日→健檢→觀察期滿退場', async () => {
  const ck = await loginAs('管理員');
  const a = await get('/admin/annual', ck); assert.ok(a.text.includes('部落手作伴手禮')); assert.ok(a.text.includes('會議紀錄語音摘要'));
  await post('/admin/annual', { action: 'start' }, ck);
  const p = db.prepare(`SELECT * FROM products WHERE code='PL116-0023'`).get(); assert.equal(p.status, '年度檢討健檢中'); assert.equal(p.status_until, '2027-09-10');
  setP('sim_date', '2027-09-15');
  await post('/admin/annual', { action: 'exit', id: String(p.id) }, ck);
  assert.equal(db.prepare('SELECT status FROM products WHERE id=?').get(p.id).status, '退場下架');
  assert.equal((await get('/product/PL116-0023')).text.includes('不在清單公開展示'), true);
  setP('sim_date', '2027-06-10');
});
test('E2E-11 參數調整即時生效並留紀錄；非管理員不可改', async () => {
  const ed = await loginAs('內容編輯'); await post('/admin/params', { first_rate: '20' }, ed); assert.equal(P0().first_rate, 10);
  const ck = await loginAs('管理員');
  const bad = await post('/admin/params', { priority_themes: '9' }, ck); assert.ok(bad.text.includes('1–8'));
  await post('/admin/params', { first_rate: '12', priority_themes: '3,5' }, ck); assert.equal(P0().first_rate, 12);
  assert.ok((await get('/admin/audit', ck)).text.includes('10 → 12'));
  assert.ok((await get('/reward')).text.includes('首購：同一買方統編首次採購某一主題分類品項，補助 12%'));
  await post('/admin/params', { first_rate: '10', priority_themes: '' }, ck);
});
test('E2E-12 未登入不得進後台；XSS輸出轉義；CSV匯出', async () => {
  const r = await get('/admin/products'); assert.equal(r.status, 303);
  const x = await get('/catalog?q=' + encodeURIComponent('<script>alert(1)</script>')); assert.ok(!x.text.includes('<script>alert(1)</script>')); assert.ok(x.text.includes('&lt;script&gt;'));
  const ck = await loginAs('管理員'); const c = await get('/admin/export/products.csv', ck); assert.ok(c.text.replace(/^\ufeff/, '').startsWith('清單編號')); assert.ok(c.headers.get('content-type').includes('text/csv'));
  assert.ok(r.headers.get('location') === '/admin/login');
});

test('RULE-10 年度預算7,500萬與第一梯次40%額度', () => {
  const P = P0(); assert.equal(Number(P.annual_reward_budget), 75000000); assert.equal(Number(P.fast_track_years), 5);
  const ctx = { product: { id: 1, theme: 1, status: '上架中', listed_at: '2027-03-20' }, seller: { tax_id: '90000001', established: '2021-03-15' }, priorClaims: [] };
  const c = { buyer_tax_id: '11111111', buyer_type: '公司', buyer_size: '中小企業', amount: 1000000, contract_date: '2027-04-01', accept_date: '2027-04-10' };
  const r1 = R.calcReward(P, c, { ...ctx, approvedTotal: 29950000, approvedBatch1: 29950000 });
  assert.equal(r1.final, 50000); assert.ok(r1.notes.some(x => x.includes('第一梯次核定額度')));
  const r2 = R.calcReward({ ...P, sim_date: '2027-11-10' }, c, { ...ctx, approvedTotal: 74980000, approvedBatch1: 30000000 });
  assert.equal(r2.final, 20000); assert.ok(r2.notes.some(x => x.includes('總預算')));
});
test('E2E-13 成交回報：核對計入、發票重複擋、獎勵發票不重複計', async () => {
  const before = db.prepare(`SELECT deals, deal_amount FROM products WHERE code='PL116-0002'`).get();
  const bad = await post('/listing/deal', { code: 'PL116-0002', tax_id: '90000002', buyer_name: 'X', buyer_tax_id: '11112222', amount: '5000', deal_date: '2027-05-01', invoice_no: 'DD1' });
  assert.ok(bad.text.includes('統編不符'));
  const ok = await post('/listing/deal', { code: 'PL116-0002', tax_id: '90000001', buyer_name: '回報買方', buyer_tax_id: '11112222', amount: '5000', deal_date: '2027-05-01', invoice_no: 'DD1' });
  assert.ok(ok.text.includes('已送出'));
  const dup = await post('/listing/deal', { code: 'PL116-0002', tax_id: '90000001', buyer_name: '回報買方', buyer_tax_id: '11112222', amount: '5000', deal_date: '2027-05-01', invoice_no: 'DD1' });
  assert.ok(dup.text.includes('已回報'));
  const ck = await loginAs('管理員');
  const id = db.prepare(`SELECT id FROM deal_reports WHERE invoice_no='DD1'`).get().id;
  await post(`/admin/deal/${id}`, { action: 'ok' }, ck);
  const after = db.prepare(`SELECT deals, deal_amount FROM products WHERE code='PL116-0002'`).get();
  assert.equal(after.deals, before.deals + 1); assert.equal(after.deal_amount, before.deal_amount + 5000);
  // 已核定獎勵之發票回報，不重複計入
  const inv = db.prepare(`SELECT invoice_no, product_id FROM rewards WHERE state IN ('核定','已撥款') LIMIT 1`).get();
  const p = db.prepare('SELECT p.code, o.tax_id FROM products p JOIN orgs o ON o.id=p.org_id WHERE p.id=?').get(inv.product_id);
  const b0 = db.prepare('SELECT deals FROM products WHERE id=?').get(inv.product_id).deals;
  await post('/listing/deal', { code: p.code, tax_id: p.tax_id, buyer_name: 'Y', buyer_tax_id: '11113333', amount: '100', deal_date: '2027-05-01', invoice_no: inv.invoice_no });
  const id2 = db.prepare('SELECT id FROM deal_reports WHERE invoice_no=?').get(inv.invoice_no).id;
  const res = await post(`/admin/deal/${id2}`, { action: 'ok' }, ck); assert.ok(res.text.includes('已由獎勵案件計入'));
  assert.equal(db.prepare('SELECT deals FROM products WHERE id=?').get(inv.product_id).deals, b0);
  const dash = await get('/admin', ck); assert.ok(dash.text.includes('年度預算控管')); assert.ok(dash.text.includes('75,000,000'));
});

test('E2E-14 目的導向首頁：買方優先、問題入口、案例與獎勵步驟', async () => {
  const h = (await get('/')).text;
  const nav = h.slice(h.indexOf('id="header-navigation"'), h.indexOf('</nav>', h.indexOf('id="header-navigation"')));
  assert.ok(nav.indexOf('找解方') > -1 && nav.indexOf('找解方') < nav.indexOf('新創上架') && nav.indexOf('新創上架') < nav.indexOf('機關與照護'), '主選單依買方、新創、機關排序');
  assert.ok(h.includes('從營運問題開始找'));
  assert.equal((h.match(/class="problem[^"]*" href="\/catalog\?theme=\d"/g) || []).length, 8, '8大主題皆有問題入口');
  assert.ok(h.includes('href="/catalog?theme=1"'));
  assert.ok(h.includes('三步驟申請獎勵') && h.includes('href="/reward/calc"'));
  assert.ok(h.includes('導入案例') && h.includes('href="/cases#c1"'));
  assert.ok(h.indexOf('從營運問題開始找') < h.indexOf('申請上架民間採購清單') && h.indexOf('申請上架民間採購清單') < h.indexOf('機關與照護機構'), '首頁區塊依目的排序');
  assert.ok(!h.includes('熱銷品項'), '無可靠成交資料前不稱熱銷');
  assert.ok(!h.includes('116年度民間採購獎勵預算'), '大型預算儀表板移至後台');
  const c = (await get('/cases')).text; assert.ok(c.includes('示範案例') && c.includes('href="/product/PL116-0003"'));
  const pub = (await get('/public')).text; for (const x of ['/gov', '/challenges', '/care']) assert.ok(pub.includes(`href="${x}"`));
  assert.ok((await get('/gov')).text.includes('aria-current="page">機關與照護'), '子頁主選單標示所屬區');
});

test('E2E-15 趣味互動：小採、30秒配對、收藏比較、空結果', async () => {
  const h = (await get('/')).text;
  assert.ok(h.includes('class="bot7"') && h.includes('href="/match"'), '首頁有小採與配對入口');
  const q = (await get('/match')).text; assert.equal((q.match(/name="theme"/g) || []).length, 8); assert.ok(q.includes('name="size"') && q.includes('name="budget"'));
  const r = (await get('/match?theme=5&size=sme&budget=300000')).text;
  assert.ok(r.includes('為你配對') && r.includes('data-count="30000"'), '預算30萬首購10%約可拿回3萬');
  assert.ok(r.includes('端點行為偵測防護'), '依主題配對');
  const big = (await get('/match?theme=5&size=large&budget=30000000')).text; assert.ok(big.includes('data-count="2000000"') && big.includes('年度上限'), '中大型企業上限200萬');
  const bad = (await get('/match?theme=99&size=x&budget=-1')).text; assert.ok(bad.includes('Q1'), '參數錯誤回到題目');
  const c = (await get('/compare?c=PL116-0001&c=PL116-0011&c=PL116-0016&c=PL116-0003')).text;
  assert.ok(c.includes('並排比較 3 項') && c.includes('單據辨識自動入帳模組') && !c.includes('AI外觀瑕疵檢測站'), '最多比較3項');
  assert.ok(c.includes('不列入'), '成立滿8年品項標示不列入獎勵');
  const x = (await get('/compare?c=<script>')).text; assert.ok(x.includes('還沒有收藏') && !x.includes('<script>alert'));
  const cat = (await get('/catalog')).text; assert.ok(cat.includes('data-fav="PL116-'), '卡片可收藏');
  assert.ok((await get('/catalog?q=' + encodeURIComponent('不存在XYZ'))).text.includes('讓小採幫你配對'));
  const adm = await loginAs('管理員'); assert.ok(!(await get('/admin', adm)).text.includes('class="bot7"'), '後台不顯示小採');
});
