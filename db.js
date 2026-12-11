'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const R = require('./rules');

const DB_FILE = process.env.SPP_DB || path.join(__dirname, 'data', 'spp116.sqlite');

function open(file = DB_FILE) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON;');
  return db;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS params(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS orgs(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, tax_id TEXT UNIQUE, org_type TEXT, region TEXT,
  established TEXT, capital INTEGER, business TEXT, tech TEXT, contact_public TEXT, website TEXT, demo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS qualifications(
  id INTEGER PRIMARY KEY, org_id INTEGER REFERENCES orgs(id), product_id INTEGER, qual_type TEXT, ref TEXT,
  start_date TEXT, end_date TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, org_id INTEGER REFERENCES orgs(id), name TEXT NOT NULL, theme INTEGER, tags TEXT,
  summary TEXT, scenario TEXT, spec TEXT, version TEXT, pricing_model TEXT, price_text TEXT, unit_price INTEGER,
  lead_time TEXT, integration TEXT, warranty TEXT, exit_terms TEXT, security_level TEXT, track TEXT,
  status TEXT DEFAULT '上架中', listed_at TEXT, status_until TEXT, status_note TEXT,
  views INTEGER DEFAULT 0, inquiries INTEGER DEFAULT 0, quotes INTEGER DEFAULT 0, deals INTEGER DEFAULT 0, deal_amount INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS listing_apps(
  id INTEGER PRIMARY KEY, case_no TEXT UNIQUE, track TEXT, state TEXT, org_name TEXT, tax_id TEXT, established TEXT, capital INTEGER,
  contact_email TEXT, product_name TEXT, theme INTEGER, tags TEXT, summary TEXT, scenario TEXT, version TEXT,
  pricing_model TEXT, price_text TEXT, unit_price INTEGER, lead_time TEXT, integration TEXT, warranty TEXT, exit_terms TEXT,
  deliverable INTEGER, security_self_check INTEGER, high_security INTEGER, security_report INTEGER,
  qual_type TEXT, qual_ref TEXT, qual_date TEXT, version_same INTEGER, version_note TEXT, attachments TEXT,
  screen_issues TEXT, due_date TEXT, submitted_at TEXT, decided_at TEXT, decision_note TEXT, product_id INTEGER);
CREATE TABLE IF NOT EXISTS reviewer_assign(app_id INTEGER, reviewer TEXT, PRIMARY KEY(app_id, reviewer));
CREATE TABLE IF NOT EXISTS scores(app_id INTEGER, reviewer TEXT, innov INTEGER, fit INTEGER, feas INTEGER, ops INTEGER, comment TEXT, coi_declared INTEGER, PRIMARY KEY(app_id, reviewer));
CREATE TABLE IF NOT EXISTS change_reqs(
  id INTEGER PRIMARY KEY, case_no TEXT UNIQUE, product_id INTEGER, kind TEXT, content TEXT, state TEXT, submitted_at TEXT, due_date TEXT, decided_at TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS rewards(
  id INTEGER PRIMARY KEY, case_no TEXT UNIQUE, state TEXT, buyer_name TEXT, buyer_tax_id TEXT, buyer_type TEXT, buyer_size TEXT,
  contact_email TEXT, product_id INTEGER, amount INTEGER, contract_date TEXT, pay_date TEXT, accept_date TEXT,
  invoice_no TEXT, related_party INTEGER, dup_subsidy INTEGER, effect_report INTEGER, attachments TEXT,
  kind TEXT, rate REAL, subsidy INTEGER, route TEXT, calc_note TEXT, window_no INTEGER, submitted_at TEXT, decided_at TEXT, paid_at TEXT, decision_note TEXT, demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS deal_reports(id INTEGER PRIMARY KEY, case_no TEXT UNIQUE, product_id INTEGER, buyer_name TEXT, buyer_tax_id TEXT, amount INTEGER, deal_date TEXT, invoice_no TEXT, state TEXT, submitted_at TEXT, decided_at TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS inquiries(id INTEGER PRIMARY KEY, product_id INTEGER, company TEXT, need TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, product_id INTEGER, reason TEXT, created_at TEXT, handled INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS news(id INTEGER PRIMARY KEY, date TEXT, category TEXT, title TEXT, body TEXT);
CREATE TABLE IF NOT EXISTS gov_items(id INTEGER PRIMARY KEY, org_id INTEGER, tender TEXT, name TEXT, category TEXT, valid_to TEXT);
CREATE TABLE IF NOT EXISTS challenges(id INTEGER PRIMARY KEY, case_no TEXT, title TEXT, agency TEXT, tag TEXT, status TEXT, deadline TEXT);
CREATE TABLE IF NOT EXISTS care_items(id INTEGER PRIMARY KEY, org_id INTEGER, name TEXT, period TEXT, valid_from TEXT, valid_to TEXT);
`;

const ORGS = [
  // name, tax_id, type, region, established, capital, business, tech
  ['示範智流科技股份有限公司', '90000001', '新創公司', '臺北市', '2021-03-15', 12000000, '企業文件自動化與簽核流程軟體', 'OCR、版面分析與流程引擎'],
  ['示範工研視覺股份有限公司', '90000002', '新創公司', '新竹縣', '2020-07-01', 30000000, '製造業AI瑕疵檢測', '深度學習影像辨識與邊緣運算'],
  ['示範綠能數據有限公司', '90000003', '新創公司', '臺中市', '2022-02-10', 8000000, '中小企業用電監測與碳盤查', '智慧電表資料分析、ISO 14064盤查模組'],
  ['示範聲量行銷股份有限公司', '90000004', '新創公司', '臺北市', '2019-11-20', 15000000, '會員經營與智慧客服', '生成式AI客服、顧客資料平台'],
  ['示範守網資安股份有限公司', '90000005', '新創公司', '新北市', '2023-05-05', 20000000, '中小企業端點防護與備份', '行為式偵測、不可變備份'],
  ['示範帳房雲端有限公司', '90000006', '新創公司', '高雄市', '2021-09-09', 6000000, '智慧記帳與發票管理', '電子發票串接、自動對帳'],
  ['示範安康感測股份有限公司', '90000007', '新創公司', '臺南市', '2020-01-30', 25000000, '職場健康與高齡照護感測', '非接觸生理量測、跌倒偵測'],
  ['示範好物社企股份有限公司', '90000008', '社會企業', '花蓮縣', '2018-06-18', 5000000, '地方創生與公益選品', '產地契作、包裝設計與在地供應鏈'],
  ['示範空間物聯股份有限公司', '90000009', '新創公司', '桃園市', '2022-08-08', 10000000, '智慧門禁與空間預約', 'IoT門禁、人流感測'],
  ['示範物流大腦股份有限公司', '90000010', '新創公司', '臺中市', '2017-04-01', 40000000, '倉儲與運輸排程最佳化', '路徑最佳化、RFID盤點'],
  ['示範老牌軟體股份有限公司', '90000011', '中小企業', '臺北市', '2009-10-10', 60000000, 'ERP與採購比價系統', '供應商評分、比價分析'],
  ['示範循環材料有限公司', '90000012', '新創公司', '彰化縣', '2023-01-12', 3000000, '再生材料辦公用品', '回收塑料改質'],
  ['示範共融輔具股份有限公司', '90000013', '社會企業', '臺北市', '2021-12-01', 7000000, '身心障礙職場支持輔具', '人因設計、語音輔助'],
  ['示範合規科技股份有限公司', '90000014', '新創公司', '新竹市', '2024-03-03', 9000000, '個資與ESG合規稽核', '法規知識圖譜、資料盤點'],
];

// org index(1-based), theme, name, tags, pricing, price_text, unit_price, quals, listed_at, views, inq, quotes, deals, deal_amt
const PRODUCTS = [
  [1, 1, '單據辨識自動入帳模組', 'AI應用,雲端SaaS', '訂閱', '每月4,800元起（10使用者）', 57600, '創新研究獎', '2027-03-20', 820, 31, 12, 6, 1380000],
  [1, 1, '電子簽核流程平台', '雲端SaaS', '訂閱', '每人每月180元', 21600, '', '2027-03-20', 410, 12, 4, 2, 260000],
  [2, 2, 'AI外觀瑕疵檢測站', 'AI應用,物聯網感測', '買斷＋年維護', '每站85萬元；年維護費12%', 850000, '場域實證．共創解題', '2027-03-25', 960, 22, 9, 4, 3400000],
  [2, 2, '機台稼動預警套件', '物聯網感測', '買斷', '每台感測套件3.8萬元', 38000, '', '2027-04-15', 300, 8, 3, 1, 380000],
  [10, 2, '倉儲盤點RFID方案', '物聯網感測', '專案計價', '依倉儲坪數報價', 0, '共同供應契約立約品項', '2027-03-25', 520, 14, 6, 2, 1650000],
  [3, 3, '中小企業碳盤查SaaS', '雲端SaaS,社創／SDGs影響力', '訂閱', '每年6萬元', 60000, '新創事業獎', '2027-03-22', 1100, 40, 18, 9, 540000],
  [3, 3, '需量控制智慧電表', '物聯網感測', '買斷', '每迴路1.2萬元', 12000, '共同供應契約立約品項', '2027-03-22', 640, 19, 7, 3, 420000],
  [12, 3, '再生塑料辦公文具組', '社創／SDGs影響力', '單價', '每組420元', 420, '社會創新組織登錄', '2027-04-02', 380, 11, 5, 3, 126000],
  [4, 4, '生成式AI客服機器人', 'AI應用,雲端SaaS', '按量計費', '每千則對話1,500元', 1500, '', '2027-03-28', 900, 27, 11, 5, 720000],
  [4, 4, '會員經營顧客資料平台', '雲端SaaS', '訂閱', '每月1.5萬元起', 180000, '創新研究獎', '2027-03-28', 720, 20, 8, 2, 360000],
  [5, 5, '端點行為偵測防護', '雲端SaaS,AI應用', '訂閱', '每端點每年1,200元', 1200, '場域實證．共創解題', '2027-03-21', 1300, 45, 20, 11, 1980000],
  [5, 5, '不可變雲端備份', '雲端SaaS', '按量計費', '每TB每月900元', 10800, '', '2027-05-02', 260, 6, 2, 0, 0],
  [14, 5, '個資盤點與合規稽核系統', 'AI應用,雲端SaaS', '訂閱', '每年18萬元', 180000, '', '2027-05-20', 150, 4, 1, 0, 0],
  [6, 6, '智慧記帳與自動對帳', '雲端SaaS,AI應用', '訂閱', '每月990元', 11880, '新創事業獎', '2027-03-20', 1500, 52, 22, 15, 178000],
  [6, 6, '費用報支與電子發票夾', '雲端SaaS', '訂閱', '每人每月60元', 720, '', '2027-04-10', 330, 9, 3, 1, 36000],
  [11, 6, '供應商比價分析系統', '雲端SaaS', '買斷＋年維護', '45萬元；年維護費15%', 450000, '共同供應契約立約品項', '2027-03-20', 480, 10, 4, 2, 900000],
  [7, 7, '非接觸式職場生理量測站', 'AI應用,物聯網感測', '買斷', '每站12萬元', 120000, '創新照護名錄', '2027-03-24', 870, 25, 10, 4, 480000],
  [7, 7, '夜間跌倒偵測感測器', '物聯網感測', '租賃', '每床每月800元', 9600, '創新照護名錄', '2027-03-24', 610, 18, 9, 5, 288000],
  [13, 7, '語音輔助工作站', '社創／SDGs影響力', '買斷', '每套6.5萬元', 65000, '社會創新組織登錄', '2027-04-08', 240, 7, 3, 1, 65000],
  [9, 8, '雲端門禁與訪客管理', '物聯網感測,雲端SaaS', '買斷＋訂閱', '讀卡機每組1.6萬元＋每月600元', 23200, '場域實證．共創解題', '2027-03-26', 560, 15, 6, 3, 210000],
  [9, 8, '會議室預約與人流感測', '物聯網感測', '訂閱', '每空間每月450元', 5400, '', '2027-04-20', 200, 5, 2, 0, 0],
  [8, 8, '在地小農禮盒', '社創／SDGs影響力', '單價', '每盒880元', 880, '社會創新組織登錄', '2027-03-23', 1400, 60, 30, 22, 880000],
  [8, 8, '部落手作伴手禮', '社創／SDGs影響力', '單價', '每份350元', 350, '社會創新組織登錄', '2026-05-30', 90, 2, 0, 0, 0],
  [1, 1, '會議紀錄語音摘要', 'AI應用,雲端SaaS', '按量計費', '每小時音檔60元', 60, '', '2026-04-01', 70, 1, 0, 0, 0],
];

const NEWS = [
  ['2027-06-01', '民間採購獎勵', '116年度民間採購獎勵第一梯次開放受理（示範）', '受理116年1月1日至5月31日已完成付款、交付並啟用之採購案件，受理期間6月1日至6月30日。'],
  ['2027-03-31', '民間採購清單', '民間採購清單首波品項上架（示範）', '第一梯次快速通道及公開徵求通過品項已上架，可依8大主題及跨領域標籤查詢。'],
  ['2027-01-05', '民間採購清單', '116年度民間採購清單第一梯次徵集（示範）', '徵集期間1月1日至3月31日；快速通道得隨到隨審、按月批次上架。'],
  ['2027-04-17', '場域實證', '116年度場域實證．共創解題徵件（示範）', '題目詳情與提案入口沿用場域實證平台。'],
];

function setParam(db, k, v) { db.prepare('INSERT INTO params(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)); }

function seed(db) {
  db.exec(SCHEMA);
  const n = db.prepare('SELECT COUNT(*) c FROM orgs').get().c;
  if (n > 0) return false;
  db.exec('BEGIN');
  for (const [k, def] of Object.entries(R.PARAM_DEFS)) setParam(db, k, def[0]);
  const io = db.prepare('INSERT INTO orgs(name,tax_id,org_type,region,established,capital,business,tech,contact_public,website) VALUES(?,?,?,?,?,?,?,?,?,?)');
  ORGS.forEach((o, i) => io.run(o[0], o[1], o[2], o[3], o[4], o[5], o[6], o[7], `業務窗口（示範）02-0000-${String(1000 + i)}`, ''));
  const ip = db.prepare(`INSERT INTO products(code,org_id,name,theme,tags,summary,scenario,spec,version,pricing_model,price_text,unit_price,lead_time,integration,warranty,exit_terms,security_level,track,status,listed_at,views,inquiries,quotes,deals,deal_amount)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const iq = db.prepare('INSERT INTO qualifications(org_id,product_id,qual_type,ref,start_date,end_date,note) VALUES(?,?,?,?,?,?,?)');
  PRODUCTS.forEach((p, i) => {
    const code = `PL116-${String(i + 1).padStart(4, '0')}`;
    const theme = R.THEMES[p[1] - 1][1];
    const info = ip.run(code, p[0], p[2], p[1], p[3],
      `${p[2]}，對應「${theme}」主題之示範品項。`,
      `示範情境：中小企業導入${p[2]}，改善${theme}相關作業。`,
      '主要功能、規格、作業系統與硬體需求（示範文字）。', 'v1.0', p[4], p[5], p[6],
      p[4].includes('訂閱') || p[4].includes('按量') ? '簽約後5個工作天開通' : '下單後30日內交貨安裝',
      '提供CSV匯入匯出及REST API（示範）', '一年保固；訂閱期間含維護', '契約終止後30日內提供完整資料匯出並刪除副本（示範）',
      p[3].includes('雲端') ? '雲端／個資：已附弱點掃描報告' : '一般：完成資安自我檢核表', p[7] ? 'fast' : 'general', '上架中', p[8], p[9], p[10], p[11], p[12], p[13]);
    if (p[7]) iq.run(p[0], Number(info.lastInsertRowid), p[7], `示範-${i + 1}`, '2024-01-01', p[7].includes('共同供應') ? '2027-12-31' : '', '示範資格紀錄');
  });
  // 共契、照護、實證示範資料（與清單分開管理的資格）
  const ig = db.prepare('INSERT INTO gov_items(org_id,tender,name,category,valid_to) VALUES(?,?,?,?,?)');
  [[10, 'A311637XX（示範）', '倉儲盤點RFID方案', '智慧創新', '2027-12-31'], [3, 'A311637XX（示範）', '需量控制智慧電表', '能源永續', '2027-12-31'], [11, 'A311537XX（示範）', '供應商比價分析系統', '智慧治理', '2027-06-30'], [2, 'A311637XX（示範）', '四軸巡檢無人機', '智慧安全', '2027-12-31']].forEach(g => ig.run(...g));
  const ic = db.prepare('INSERT INTO care_items(org_id,name,period,valid_from,valid_to) VALUES(?,?,?,?,?)');
  [[7, '非接觸式職場生理量測站', '115年第2期', '2026-09-01', '2027-08-31'], [7, '夜間跌倒偵測感測器', '115年第1期', '2026-04-01', '2027-03-31']].forEach(c => ic.run(...c));
  const ich = db.prepare('INSERT INTO challenges(case_no,title,agency,tag,status,deadline) VALUES(?,?,?,?,?,?)');
  [['116-T001-AGCY', '道路設施巡查影像自動判讀（示範）', '示範市政府工務局', 'AI影像', '開放洽詢', '2027-05-08'], ['116-T002-AGCY', '長照據點用藥提醒與紀錄（示範）', '示範縣政府衛生局', '智慧照護', '開放洽詢', '2027-05-08'], ['116-T003-AGCY', '觀光商圈減塑循環杯管理（示範）', '示範縣政府觀光處', '淨零永續', '補助申請截止', '2027-05-08']].forEach(c => ich.run(...c));
  const ine = db.prepare('INSERT INTO news(date,category,title,body) VALUES(?,?,?,?)');
  NEWS.forEach(x => ine.run(...x));
  // 示範獎勵案件（已核定，供上限試算）
  const ir = db.prepare(`INSERT INTO rewards(case_no,state,buyer_name,buyer_tax_id,buyer_type,buyer_size,contact_email,product_id,amount,contract_date,pay_date,accept_date,invoice_no,related_party,dup_subsidy,effect_report,attachments,kind,rate,subsidy,route,calc_note,window_no,submitted_at,decided_at,demo)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?,?,?,?,?,?,1,?,?,1)`);
  ir.run('RW116-D001', '核定', '示範食品股份有限公司', '80000001', '公司', '中小企業', 'demo@example.com', 14, 120000, '2027-03-25', '2027-03-30', '2027-04-01', 'AB00000001', 0, '發票、付款、啟用畫面（示範）', '首購', 0.1, 12000, '專家書面審查', '', '2027-06-02', '2027-06-05');
  ir.run('RW116-D002', '書面審查中', '示範精密工業股份有限公司', '80000002', '公司', '中大型企業', 'demo@example.com', 3, 1700000, '2027-04-01', '2027-04-20', '2027-05-10', 'AB00000002', 1, '發票、付款、成效報告（示範）', '首購', 0.1, 170000, '審查會議（含導入成效報告詢答，必要時實地抽查）', '', '2027-06-03', null);
  db.exec('COMMIT');
  return true;
}

function params(db) {
  const P = {};
  for (const [k, def] of Object.entries(R.PARAM_DEFS)) P[k] = def[0];
  for (const r of db.prepare('SELECT key,value FROM params').all()) {
    const def = R.PARAM_DEFS[r.key]; if (!def) continue;
    P[r.key] = ['int', 'bool'].includes(def[1]) ? Number(r.value) : r.value;
  }
  return P;
}

module.exports = { open, seed, params, setParam, SCHEMA, DB_FILE };
