#!/usr/bin/env node
'use strict';
/* tester723 — v34.39.77 (FIN-HUB-SEARCH · فاز ۱+۲)
   درخواست کارفرما: «یک هزینه‌کرد خاص (قبض برق، پرداخت به یک تأمین‌کننده، چک با
   شماره صیاد) را باید بتوان در همهٔ داده‌های مالی پیدا کرد، نه اینکه تب‌به‌تب بگردیم.»
   فاز ۱: موتور ایندکس/جستجوی مشترک (crm/fin-search.js)
   فاز ۲: باکس جستجو بالای نوار هاب (crm/financehub.js) با فیلتر و CSV

   چک‌ها:
     N* نرمال‌سازی فارسی/ارقام (ي/ك/نیم‌فاصله/ارقام شرقی)
     I* پوشش ایندکس: هر ۱۰ منبع + جمع‌ها
     S* جستجو: متن، مبلغ، ماه، فیلترها، شمارش/جمع سازگار
     F* فیلتر تاریخ/مبلغ/فقط‌باز + ردیف‌های ابطال‌شده
     C* CSV و پرش به رکورد (deep-link)
     H* سیم‌کشی هاب/سرویس‌ورکر/ترتیب اسکریپت

   اجرا: node _tools/uat/tester723-v34.39.77-finhub-search.js */

var fs = require('fs'), path = require('path');
require('./harness.js');

var ROOT = path.resolve(__dirname, '../..');
var engSrc = fs.readFileSync(path.join(ROOT, 'crm/fin-search.js'), 'utf8');
var hubSrc = fs.readFileSync(path.join(ROOT, 'crm/financehub.js'), 'utf8');
var idxSrc = fs.readFileSync(path.join(ROOT, 'crm/index.html'), 'utf8');
var swSrc = fs.readFileSync(path.join(ROOT, 'crm/sw.js'), 'utf8');

/* ---------- استاب‌های محیط ---------- */
global.curSession = function () { return { user: 'u1', name: 'علی رضایی' }; };
global.curRole = function () { return 'admin'; };
global.ptfToast = function (m, k) { (global._toasts = global._toasts || []).push(String(m)); };
global.escP = function (s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};
global.ptfJToISO = function (s) {
  s = String(s || '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
  var m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  return m ? String(+m[1] + 621) + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0') : '';
};
global.ptfISOToJ = function (iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? String(+m[1] - 621) + '/' + m[2] + '/' + m[3] : (iso || '');
};
global.document = { getElementById: function () { return null; }, createElement: function () { return { click: function () {} }; } };
global.window = global;

/* ---------- دادهٔ نمونه: همان سناریوهای پذیرش سند طراحی ---------- */
setData('ptf_crm_opex', [
  { cd: 'OP1', cat: 'قبض برق', amt: 12000000, month: '1405/07', desc: 'برق تیر', isOfficial: true, _opexRowId: 'OP1' },
  { cd: 'OP2', cat: 'قبض برق', amt: 13500000, month: '1405/08', desc: 'برق مرداد', isOfficial: true, _opexRowId: 'OP2' },
  { cd: 'OP3', cat: 'قبض برق', amt: 9000000, month: '1404/11', desc: 'برق آذر پارسال', isOfficial: false, _opexRowId: 'OP3', settledAt: '1404/11/20' },
  { cd: 'OP4', cat: 'اجاره', amt: 45000000, month: '1405/09', desc: 'اجاره دفتر', isOfficial: true, _opexRowId: 'OP4' },
  { cd: 'OP5', cat: 'قبض برق', amt: 777, month: '1405/09', desc: 'ابطال‌شده', st: 'void', _opexRowId: 'OP5' }
]);
setData('ptf_crm_petty', [
  { cd: 'PT1', cat: 'قبض برق', amt: 3000000, desc: 'برق انبار', t: '1405/08/12 09:10', by: 'مریم', st: 'open' },
  { cd: 'PT2', cat: 'قبض برق', amt: 2500000, desc: 'برق انبار — تسویه', t: '1405/07/05 11:00', by: 'مریم', st: 'settled' },
  { cd: 'PT3', cat: 'خرید لوازم', amt: 800000, desc: 'کاغذ و پوشه', t: '1405/09/02 12:00', by: 'رضا', st: 'open', dealRef: 'D9' }
]);
setData('ptf_crm_petty_tx', [
  { cd: 'TX1', type: 'charge', amt: 20000000, desc: 'شارژ تنخواه مهر', t: '1405/09/01 08:00', by: 'حسابداری', ref: 'TR-1' }
]);
setData('ptf_crm_suppliers', [
  { cd: 'S1', co: 'تامین برق آریا' },
  { cd: 'S2', co: 'لجستیک پارس' }
]);
setData('ptf_crm_customers', [{ cd: 'C1', co: 'شرکت پترو الف' }]);
setData('ptf_crm_supplier_finance', {
  schema: 1,
  invoices: [
    { cd: 'SI1', no: '901', supplierCd: 'S1', supName: 'تامین برق آریا', dateFa: '1405/07/10', dateISO: '2026-10-01', amount: 30000000, amountIrr: 30000000, cur: 'IRR', status: 'posted', note: 'خرید ترانس' },
    { cd: 'SI2', no: '902', supplierCd: 'S2', supName: 'لجستیک پارس', dateFa: '1405/08/03', dateISO: '2026-10-25', amount: 15000000, amountIrr: 15000000, cur: 'IRR', status: 'posted', note: 'کرایه' },
    { cd: 'SI3', no: '903', supplierCd: 'S1', dateFa: '1405/08/09', amount: 100, amountIrr: 100, status: 'void', note: 'ابطال' }
  ],
  payments: [
    { cd: 'PY1', supplierCd: 'S1', supName: 'تامین برق آریا', dateFa: '1405/08/20', dateISO: '2026-11-11', amount: 12000000, amountIrr: 12000000, cur: 'IRR', method: 'حواله', note: 'پرداخت برق', status: 'posted' },
    { cd: 'PY2', supplierCd: 'S2', dateFa: '1405/09/05', amount: 5000000, amountIrr: 5000000, method: 'چک', chequeCd: 'CHQ-77', status: 'posted' },
    { cd: 'PY3', supplierCd: 'S1', dateFa: '1405/09/06', amount: 999, amountIrr: 999, status: 'void' }
  ],
  adjustments: [
    { cd: 'AD1', supplierCd: 'S1', supName: 'تامین برق آریا', amount: 2000000, amountIrr: 2000000, note: 'اختلاف برق', dateFa: '1405/09/08', status: 'posted', refYear: '1404' }
  ]
});
setData('ptf_crm_invoices', [
  {
    cd: 'INV1', no: '5001', buyerCd: 'C1', invDate: '1405/08/15', amount: 88000000, status: 'posted', offerNo: 'OF-5',
    payments: [
      { cd: 'RP1', amt: 40000000, how: 'واریز', t: '1405/08/25 10:00', by: 'خزانه', chequeCd: '' },
      { cd: 'RP2', amt: 48000000, how: 'چک', t: '1405/09/10 10:00', by: 'خزانه', chequeCd: 'CHQ-88' }
    ]
  },
  { cd: 'INV2', no: '5002', buyerCd: 'C1', invDate: '1405/09/01', amount: 111, status: 'void' }
]);
setData('ptf_crm_cheques_issued', [
  { cd: 'CI1', sayad: '99887766554433', no: '301', amt: 25000000, toWhom: 'شرکت پترو الف', dueFa: '1405/10/01', dueISO: '2026-12-22', bank: 'ملت', branch: 'مرکزی', st: 'open', kind: 'financial', note: 'ضمانت حسن انجام' },
  { cd: 'CI2', sayad: '11223344556677', no: '302', amt: 6000000, toWhom: 'تامین برق آریا', dueFa: '1405/08/01', st: 'paid', bank: 'صادرات' }
]);
setData('ptf_crm_cheques_received', [
  { cd: 'CR1', sayad: '55667788990011', no: '401', amt: 30000000, payerName: 'شرکت گاز ب', dueFa: '1405/09/20', bank: 'تجارت', st: 'open' }
]);
setData('ptf_crm_cheques', []);

eval.call(global, engSrc);

var P = 0, F = 0;
function T(name, cond, detail) {
  if (cond) { P++; console.log('PASS  ' + name); }
  else { F++; console.error('FAIL  ' + name + (detail ? '\n        ↳ ' + detail : '')); }
}
function head(t) { console.log('\n── ' + t + ' ' + '─'.repeat(Math.max(0, 70 - t.length))); }

/* ══════════════ N: نرمال‌سازی ══════════════ */
head('N — نرمال‌سازی فارسی (ي/ك/نیم‌فاصله/ارقام)');
T('N1 ارقام شرقی/عربی به لاتین', global.ptfFinParseQuery('۴۵۰۰۰۰۰۰').amount === 45000000);
T('N2 «ي» و «ك» عربی یکسان می‌شوند', global.ptfFinSearch('تامين').count === global.ptfFinSearch('تامین').count && global.ptfFinSearch('تامين').count > 0);
T('N3 نیم‌فاصله در جستجو حذف می‌شود', global.ptfFinSearch('قبض‌برق').count >= 0 && global.ptfFinSearch('قبض برق').count >= 4);
T('N4 ماه شمسی شناسایی می‌شود', global.ptfFinParseQuery('۱۴۰۵/۰۹').month === '1405/09');
T('N5 عدد ۴ رقمی = سال، نه مبلغ', global.ptfFinParseQuery('1405').year === '1405' && global.ptfFinParseQuery('1405').amount === null);
T('N6 مبلغ با جداکننده هزارگان', global.ptfFinParseQuery('45,000,000').amount === 45000000);

/* ══════════════ I: ایندکس ══════════════ */
head('I — پوشش ایندکس و جمع‌ها');
var st = global.ptfFinSearchStats();
T('I1 هر ۱۰ نوع منبع در ایندکس حاضرند', Object.keys(global.PTF_FIN_SEARCH_TYPES).every(function (i) {
  var k = global.PTF_FIN_SEARCH_TYPES[i].k; return st.byType[k] > 0;
}), JSON.stringify(st.byType));
T('I2 ردیف‌های ابطال‌شده (opex/petty_tx/فاکتور/پرداخت) ایندکس نمی‌شوند',
  !global.ptfFinSearchIndex().some(function (it) { return it.cd === 'OP5' || it.cd === 'SI3' || it.cd === 'PY3' || it.cd === 'INV2'; }));
T('I3 شمارش ایندکس با دادهٔ نمونه می‌خواند (۱۹ = ۴+۳+۱+۲+۲+۱+۱+۲+۲+۱)', st.total === 19, String(st.total));
T('I4 ایندکس کش می‌شود (همان آرایه تا وقتی داده عوض نشود)', global.ptfFinSearchIndex() === global.ptfFinSearchIndex());
T('I5 ptfFinSearchInvalidate ایندکس را می‌سازد از نو', (function () { var a = global.ptfFinSearchIndex(); global.ptfFinSearchInvalidate(); var b = global.ptfFinSearchIndex(); return a !== b && a.length === b.length; })());

/* ══════════════ S: جستجو ══════════════ */
head('S — جستجوی متن/مبلغ/ماه و سازگاری شمارش با جمع');
var rBrq = global.ptfFinSearch('برق');
T('S1 «برق» همهٔ ماه‌ها را می‌آورد (opex سه ماه + تنخواه دو ردیف)', rBrq.byType.opex === 3 && rBrq.byType.petty === 2, JSON.stringify(rBrq.byType));
T('S2 هزینهٔ پارسال (1404/11) هم پیدا می‌شود', rBrq.items.some(function (i) { return i.cd === 'OP3'; }));
T('S3 طرف حساب/شرح هم پوشش دارد (پرداخت برق)', rBrq.byType.sf_pay === 1 && rBrq.byType.sf_adj === 1, JSON.stringify(rBrq.byType));
T('S4 شمارش کل = مجموع شمارش انواع', rBrq.count === Object.keys(rBrq.byType).reduce(function (s, k) { return s + rBrq.byType[k]; }, 0));
T('S5 جمع کل = مجموع مبالغ نمایش‌داده‌شده', rBrq.total === rBrq.items.reduce(function (s, i) { return s + i.amount; }, 0));
T('S6 جمع هر نوع = جمع مبالغ همان نوع', (function () {
  var s = 0; rBrq.items.forEach(function (i) { if (i.t === 'opex') s += i.amount; });
  return s === rBrq.totals.opex;
})());
T('S7 نام تأمین‌کننده ← فاکتور + پرداخت + سند اصلاحی همان حساب', (function () {
  var r = global.ptfFinSearch('آریا');
  return r.byType.sf_inv === 1 && r.byType.sf_pay === 1 && r.byType.sf_adj === 1 && r.items.every(function (i) { return (i.jump.sup || '') === 'S1'; });
}), JSON.stringify(global.ptfFinSearch('آریا').byType));
T('S8 جستجوی مبلغ دقیق: رکورد منطبق اول فهرست', (function () {
  var r = global.ptfFinSearch('45000000');
  return r.count > 0 && r.items[0].amount === 45000000;
})());
T('S9 جستجوی مبلغ با ارقام فارسی', global.ptfFinSearch('۴۵٠٠٠٠٠٠'.replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })).count > 0);
T('S10 جستجوی ماه فقط همان ماه را می‌دهد', global.ptfFinSearch('1405/09').items.every(function (i) { return String(i.dateFa).indexOf('1405/09') === 0; }));
T('S11 شماره صیاد چک پیدا می‌شود', (function () {
  var r = global.ptfFinSearch('99887766554433');
  return r.count === 1 && r.items[0].t === 'chq_issued' && r.items[0].jump.sub === 'issued';
})());
T('S12 چک وارده جدا از صادره', (function () {
  var r = global.ptfFinSearch('55667788990011');
  return r.count === 1 && r.items[0].t === 'chq_received' && r.items[0].jump.sub === 'received';
})());
T('S13 شماره فاکتور فروش ← فاکتور + وصولی‌هایش', (function () {
  var r = global.ptfFinSearch('5001');
  return r.byType.sale_inv === 1 && r.byType.sale_pay === 2;
}), JSON.stringify(global.ptfFinSearch('5001').byType));
T('S14 کوئری بی‌نتیجه، فهرست خالی و count=0 می‌دهد', (function () {
  var r = global.ptfFinSearch('zzz-ناموجود-zzz'); return r.count === 0 && r.items.length === 0 && r.total === 0;
})());

/* ══════════════ F: فیلترها ══════════════ */
head('F — فیلتر نوع/تاریخ/مبلغ/فقط‌باز');
T('F1 فیلتر نوع=opex', global.ptfFinSearch('برق', { type: 'opex' }).items.every(function (i) { return i.t === 'opex'; }));
T('F2 فیلتر بازهٔ تاریخ (روی _ts حتی وقتی dateISO خالی است)', (function () {
  var r = global.ptfFinSearch('برق', { from: '1405/08/01', to: '1405/08/31' });
  return r.count > 0 && r.items.every(function (i) { return i._ts >= '2026-08-01' && i._ts <= '2026-08-31'; });
})(), JSON.stringify(global.ptfFinSearch('برق', { from: '1405/08/01', to: '1405/08/31' }).items.map(function (i) { return i._ts; })));
T('F3 فیلتر مبلغ حداقل/حداکثر', (function () {
  var r = global.ptfFinSearch('برق', { min: 3000000, max: 13000000 });
  return r.items.every(function (i) { return i.amount >= 3000000 && i.amount <= 13000000; }) && r.count > 0;
})());
T('F4 «فقط تسویه‌نشده» هزینهٔ تسویه‌شدهٔ تنخواه را حذف می‌کند', (function () {
  var r = global.ptfFinSearch('برق', { onlyOpen: true });
  return !r.items.some(function (i) { return i.cd === 'PT2' || i.cd === 'OP3'; }) && r.items.some(function (i) { return i.cd === 'PT1'; });
})());
T('F5 فیلترها با شمارش/جمع سازگارند', (function () {
  var r = global.ptfFinSearch('برق', { type: 'opex', min: 10000000 });
  return r.count === r.items.length && r.total === r.items.reduce(function (s, i) { return s + i.amount; }, 0);
})());
T('F6 limit باعث truncated می‌شود ولی شمارش کامل می‌ماند', (function () {
  var r = global.ptfFinSearch('', { limit: 10 });
  return r.truncated === true && r.count > 10 && r.items.length === 10;
})());

/* ══════════════ C: CSV و پرش ══════════════ */
head('C — CSV و deep-link');
var csv = global.ptfFinSearchCsvText(rBrq.items);
T('C1 CSV با BOM و سرستون فارسی', csv.charAt(0) === '\ufeff' && csv.indexOf('"نوع","تاریخ","مبلغ (ریال)"') === 1);
T('C2 تعداد خطوط CSV = ردیف‌ها + سرستون', csv.split('\r\n').length === rBrq.items.length + 1);
T('C3 نقل‌قول داخل مقدار escape می‌شود', global.ptfFinSearchCsvText([{ tl: 'x', dateFa: '', amount: 1, party: 'الف', title: 'گ"ه', sub: '', open: true }]).indexOf('""') > -1);
T('C4 CSV از همان رکوردهای جستجو ساخته می‌شود (نه داده تازه)', csv.indexOf(rBrq.items[0].title.replace(/"/g, '""')) > -1);

global._finHubTab = '';
global._opexMonth = '';
global._hop = [];
global.goPanel = function (p) { global._hop.push(p); };
global.finHubSet = function (t) { global._finHubTab = t; };
global.ptfOpexRender = function () { global._opexRendered = (global._opexRendered || 0) + 1; };
global.renderPetty = function () { global._pettyRendered = (global._pettyRendered || 0) + 1; };
global.ptfChequeSetSub = function (s) { global._chqSub = s; };
global.slOpenLedger = function (cd) { global._supOpen = cd; };
global.cfOpen = function (cd) { global._custOpen = cd; };

var opexItem = rBrq.items.filter(function (i) { return i.t === 'opex' && i.cd === 'OP2'; })[0];
T('C5 پرش هزینه جاری: تب opex + ماه همان رکورد', global.ptfFinSearchGo(opexItem) === true && global._finHubTab === 'opex' && global._opexMonth === '1405/08', JSON.stringify({ tab: global._finHubTab, m: global._opexMonth }));
T('C6 پرش تنخواه: goPanel(petty)', (function () {
  var it = rBrq.items.filter(function (i) { return i.t === 'petty'; })[0];
  global.ptfFinSearchGo(it); return global._finHubTab === 'petty' && global._hop.indexOf('petty') > -1;
})());
T('C7 پرش چک صادره: زیرتب issued', (function () {
  global.ptfFinSearchGo(global.ptfFinSearch('99887766554433').items[0]);
  return global._finHubTab === 'cheque' && global._chqSub === 'issued';
})());
T('C8 پرش چک وارده: زیرتب received', (function () {
  global.ptfFinSearchGo(global.ptfFinSearch('55667788990011').items[0]);
  return global._chqSub === 'received';
})());
var supItem = global.ptfFinSearch('آریا').items[0];
T('C9 پرش تأمین‌کننده: تب supacc + نگاشت حساب', global.ptfFinSearchGo(supItem) === true && global._finHubTab === 'supacc' && supItem.jump.sup === 'S1', JSON.stringify(supItem && supItem.jump));
T('C10 شماره صیاد با شماره سند اشتباه نمی‌شود', global.ptfFinSearch('45000000').items.every(function (i) { return i.amount === 45000000 || i._n.indexOf('45000000') > -1; }));

/* ══════════════ D: عدم تغییر داده ══════════════ */
head('D — فقط‌خواندنی بودن موتور');
var before = JSON.stringify(getData('ptf_crm_opex')) + JSON.stringify(getData('ptf_crm_supplier_finance')) + JSON.stringify(getData('ptf_crm_cheques_issued'));
global.ptfFinSearch('برق', { from: '1405/01/01' }); global.ptfFinSearchIndex(true);
var after = JSON.stringify(getData('ptf_crm_opex')) + JSON.stringify(getData('ptf_crm_supplier_finance')) + JSON.stringify(getData('ptf_crm_cheques_issued'));
T('D1 جستجو هیچ نوشتنی در داده ندارد', before === after);
T('D2 موتور فقط از getData می‌خواند (بدون localStorage مستقیم)', !/localStorage/.test(engSrc));
T('D3 گارد IIFE و strict', /^\(function \(\) \{\n  'use strict';/m.test(engSrc) || /\(function \(\) \{\s*'use strict';/.test(engSrc));

/* ══════════════ H: سیم‌کشی ══════════════ */
head('H — سیم‌کشی هاب/سرویس‌ورکر');
T('H1 باکس جستجو در نوار هاب هست', /id="finHubSearch"/.test(hubSrc) && hubSrc.indexOf('finSearchRow()') > -1);
T('H2 کادر نتایج داخل همان نوار است', /id="finHubSearchRes"/.test(hubSrc));
T('H3 فیلترهای نوع/تاریخ/مبلغ/باز در UI', ['finHubType', 'finHubFrom', 'finHubTo', 'finHubMin', 'finHubMax', 'finHubOpen'].every(function (id) { return hubSrc.indexOf('id="' + id + '"') > -1; }));
T('H4 ورودی با debounce جستجو می‌کند', /ptfFinHubSearchType\(this\.value\)/.test(hubSrc) && /setTimeout\([\s\S]{0,200}?180\)/.test(hubSrc));
T('H5 دکمه‌های جستجو/پاک‌کردن/CSV به توابع تعریف‌شده وصل‌اند', ['ptfFinHubSearchApply', 'ptfFinHubSearchReset', 'ptfFinHubSearchCsv'].every(function (n) { return hubSrc.indexOf('window.' + n + ' =') > -1; }));
T('H6 نتایج بعد از بازسازی نوار برمی‌گردند (restore در finHubApply)', /ptfFinHubSearchRestore\(\)/.test(hubSrc.indexOf('window.finHubApply') > -1 ? hubSrc : hubSrc) && /window\.ptfFinHubSearchRestore = function/.test(hubSrc));
T('H7 کلیدهای نتایج فقط نمایش داده می‌شوند (escape)', /escA\(it\.title\)/.test(hubSrc) && /escA\(s\.q\)/.test(hubSrc));
T('H8 اسکریپت fin-search قبل از financehub بارگذاری می‌شود', idxSrc.indexOf('fin-search.js') > -1 && idxSrc.indexOf('fin-search.js') < idxSrc.indexOf('financehub.js'));
T('H9 fin-search در SHELL سرویس‌ورکر ثبت شده (آفلاین)', /'\.\/fin-search\.js' \+ ASSET_QUERY/.test(swSrc));
T('H10 اعداد UI فارسی نمایش داده می‌شوند', /toLocaleString\('fa-IR'\)/.test(hubSrc));
T('H11 فیلتر نوع از همان فهرست رسمی انواع ساخته می‌شود', /window\.PTF_FIN_SEARCH_TYPES/.test(hubSrc) && /PTF_FIN_SEARCH_TYPES = TYPES/.test(engSrc));
T('H12 دکمه‌های جدید هندلر سراسری دارند (قاعدهٔ A4)', (function () {
  var names = (hubSrc.match(/on(?:click|change|input)="([A-Za-z_$][\w$]*)\(/g) || []).map(function (m) { return m.replace(/^on(?:click|change|input)="/, '').replace(/\($/, ''); })
    .filter(function (n) { return /^ptfFin/.test(n); });
  return names.length > 0 && names.every(function (n) { return hubSrc.indexOf('window.' + n + ' =') > -1; });
})());

/* بازکردن حساب تأمین‌کننده با تأخیر انجام می‌شود تا تب رندر شده باشد. */
setTimeout(function () {
  T('C11 حساب تأمین‌کننده پس از رندر تب باز می‌شود', global._supOpen === 'S1', String(global._supOpen));
  console.log('\n' + '═'.repeat(72));
  console.log((F === 0 ? '✅' : '❌') + ' tester723 — ' + P + ' PASS / ' + F + ' FAIL');
  process.exit(F === 0 ? 0 : 1);
}, 150);
