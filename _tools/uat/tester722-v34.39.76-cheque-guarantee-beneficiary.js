#!/usr/bin/env node
'use strict';
/* tester722 — v34.39.76 (CHEQUE-GUARANTEE-BENEFICIARY)
   درخواست کارفرما: «وقتی تصویر چک داده می‌شود و نوع چک = ضمانت انتخاب می‌شود،
   فیلد تامین‌کننده (ذینفع) نباید ستاره/اجباری بماند؛ ضمانت پیش‌پرداخت به پروندهٔ
   فروش برنده وصل است و ذی‌نفعش همان کارفرماست.»

   چک‌ها:
     T* قالب/قرارداد کد (ستاره و تاگل فیلد در دستیار و فرم استاندارد)
     B* اجرای واقعی: ثبت ضمانت از دستیار بدون تأمین‌کننده، مشتق‌سازی ذی‌نفع از پرونده
     F* اجرای واقعی: چک مالی بدون تأمین‌کننده همچنان بلاک است (رگرسیون)
     G* گارد ماژول: ضمانت هرگز supplierCd ذخیره نمی‌کند؛ بَج «تأمین‌کننده» نمی‌دهد
     S* فرم استاندارد: همان قاعده بدون انتخاب تأمین‌کننده
     D* کیفیت داده: قاعده‌های ضمانت + سکوت «چک باز بی‌تاریخ» برای ضمانت
     L* دستیار قدیمی (chAi*) دیگر مسیر ثبتی دوم نیست

   اجرا: node _tools/uat/tester722-v34.39.76-cheque-guarantee-beneficiary.js */

var fs = require('fs'), path = require('path');
require('./harness.js');

var ROOT = path.resolve(__dirname, '../..');
var modSrc = fs.readFileSync(path.join(ROOT, 'crm/cheque-module.js'), 'utf8');
var panelSrc = fs.readFileSync(path.join(ROOT, 'crm/cheque-panel.js'), 'utf8');
var chequesSrc = fs.readFileSync(path.join(ROOT, 'crm/cheques.js'), 'utf8');
var dqSrc = fs.readFileSync(path.join(ROOT, 'crm/data-quality.js'), 'utf8');

/* ---------- استاب‌های محیط ---------- */
global.curSession = function () { return { user: 'u1', name: 'علی رضایی' }; };
global.curRole = function () { return 'admin'; };
global.faDate = function () { return '1405/05/11'; };
global.faDateTime = function () { return '1405/05/11 10:00'; };
global.faYear = function () { return '1405'; };
global.genCode = function (p) { return p + '-' + (++global._cdc); };
global._cdc = 0;
global._alerts = [];
global.alert = function (m) { global._alerts.push(String(m)); };
global.confirm = function () { return true; };
global.prompt = function () { return ''; };
global.ptfToast = function () {};
global.audit = function () {};
global.notify = function () {};
global.chUpsertReminder = function () {};
global.ptfNum = function (v) {
  var s = String(v == null ? '' : v).replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[^0-9.-]/g, '');
  return +s || 0;
};
global.ptfJToISO = function (s) {
  s = String(s || '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
  var m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  return m ? String(+m[1] + 621) + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0') : '';
};
global.ptfISOToJ = function (iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? String(+m[1] - 621) + '/' + m[2] + '/' + m[3] : (iso || '');
};
global.ptfFiscalYearLocked = function () { return false; };
global.ptfFiscalYearOf = function () { return '1405'; };
global.ptfChequeSayadReserved = function () { return false; };
global.ptfChequeReserveSayad = function () {};

function makeEl(ov) {
  return Object.assign({
    value: '', innerHTML: '', textContent: '', style: {}, checked: false, disabled: false, readOnly: false,
    remove: function () {}, insertAdjacentHTML: function () {}, setAttribute: function () {},
    addEventListener: function () {}, querySelectorAll: function () { return []; },
    querySelector: function () { return null; }, appendChild: function () {}, options: [],
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } }
  }, ov || {});
}
global._domGet = {};
global.document = {
  getElementById: function (id) { return global._domGet[id] || null; },
  querySelector: function () { return makeEl(); },
  querySelectorAll: function () { return []; },
  createElement: function () { return makeEl(); },
  head: makeEl(), body: makeEl({ insertAdjacentHTML: function () {} }), addEventListener: function () {}
};
global._domGet['panels'] = makeEl({ insertAdjacentHTML: function () {} });
global.window = global;

setData('ptf_crm_cheques_issued', []);
setData('ptf_crm_cheques_received', []);
setData('ptf_crm_cheques', []);
setData('ptf_crm_customers', [
  { cd: 'C1', co: 'شرکت پترو الف' },
  { cd: 'C2', co: 'شرکت گاز ب' }
]);
setData('ptf_crm_suppliers', [{ cd: 'S1', co: 'تامین یک' }]);
setData('ptf_crm_deals', [
  { cd: 'D1', inqNo: 'INQ-1', buyerCd: 'C1', buyerCo: 'شرکت پترو الف', wonOffer: 'CO-1', st: 'open' },
  { cd: 'D3', inqNo: 'INQ-3', buyerCo: 'شرکت گاز ب', wonOffer: 'CO-3', st: 'open' },
  { cd: 'D4', inqNo: 'INQ-4', buyerCo: '', wonOffer: 'CO-4', st: 'open' }
]);
setData('ptf_crm_offers', [{ no: 'CO-1', buyerCd: 'C1' }, { no: 'CO-3', buyerCd: 'C2' }]);
setData('ptf_crm_supplier_finance', { schema: 1, invoices: [{ cd: 'SI1', supplierCd: 'S1', amount: 300000000, status: 'posted' }], payments: [], adjustments: [] });

eval.call(global, modSrc);
eval.call(global, panelSrc);
/* رندر پنل در این تست لازم نیست؛ فقط مسیر ثبت آزموده می‌شود. */
global._renders = 0;
global.ptfChequePanelRender = function () { global._renders++; };

var P = 0, F = 0;
function T(name, cond, detail) {
  if (cond) { P++; console.log('PASS  ' + name); }
  else { F++; console.error('FAIL  ' + name + (detail ? '\n        ↳ ' + detail : '')); }
}
function head(t) { console.log('\n── ' + t + ' ' + '─'.repeat(Math.max(0, 70 - t.length))); }
function setFields(map) {
  Object.keys(map).forEach(function (id) {
    global._domGet[id] = global._domGet[id] || makeEl();
    global._domGet[id].value = map[id];
  });
}
function lastIssued() { var l = global.ptfChequeIssued(); return l[0] || {}; }

/* ══════════════ T: قرارداد کد — ستاره و تاگل ══════════════ */
head('T — فیلد ذی‌نفع باید نوع‌آگاه شود');
T('T1 دستیار: فیلد تأمین‌کننده در wrapper قابل تاگل است', /id="ptfChAiSupWrap"/.test(panelSrc));
T('T2 دستیار: بلوک ذی‌نفع ضمانت (کارفرما) اضافه شده است', /id="ptfChAiBenWrap"/.test(panelSrc) && /id="ptfChAiBen"/.test(panelSrc));
T('T3 دستیار: ptfChAiKindUi برای ضمانت فیلد تأمین‌کننده را پنهان و غیرفعال می‌کند',
  /sw\.style\.display = g \? 'none' : ''/.test(panelSrc) && /supSel\.value = ''; supSel\.disabled = true;/.test(panelSrc));
T('T4 دستیار: تیک «ذی‌نفع متفاوت» وجود دارد', /ptfChAiBenOv/.test(panelSrc) && /ذی‌نفع متفاوت است/.test(panelSrc));
T('T5 دستیار: انتخاب پرونده، ذی‌نفع را خودکار پر می‌کند', /ptfChAiDealPicked/.test(panelSrc) && /id="ptfChAiDeal" onchange="ptfChAiDealPicked\(\)"/.test(panelSrc));
T('T6 commit دستیار: شاخهٔ ضمانت پیش از بررسی تأمین‌کننده آمده است',
  panelSrc.indexOf("} else if (kind === 'guarantee') {") > -1 &&
  panelSrc.indexOf("} else if (kind === 'guarantee') {") < panelSrc.indexOf("var supCd = ((document.getElementById('ptfChAiSup')"));
T('T7 فرم استاندارد: با ضمانت، «نوع ذی‌نفع» قفل و روی سایر می‌رود',
  /pSel\.value = 'other'; pSel\.disabled = true;/.test(panelSrc));
T('T8 فرم استاندارد: برچسب ذی‌نفع ضمانت (کارفرما/مناقصه‌گر)', /ذی‌نفع ضمانت \(کارفرما \/ دستگاه مناقصه‌گر\)/.test(panelSrc));
T('T9 فرم استاندارد: پیش‌پرکردن ذی‌نفع از پرونده', /window\.ptfChNBenPrefill = function/.test(panelSrc));
T('T11 بازگشت از ضمانت به مالی، «نوع ذی‌نفع» را به تأمین‌کننده برمی‌گرداند',
  /if \(wasLocked\) pSel\.value = 'sup';/.test(panelSrc));
T('T10 راهنمای فرم‌ها بازنویسی شده است (ضمانت = بدون تأمین‌کننده)',
  /برای <b>چک ضمانت<\/b> انتخاب تأمین‌کننده لازم نیست/.test(panelSrc) &&
  /برای <b>چک ضمانت<\/b> ذی‌نفع از کارفرمای پروندهٔ فروش خوانده می‌شود/.test(panelSrc));

/* ══════════════ B: ثبت ضمانت از دستیار بدون تأمین‌کننده ══════════════ */
head('B — دستیار: ضمانت پیش‌پرداخت بدون انتخاب تأمین‌کننده');
global._ptfChAiDir = 'issued';
global._ptfChAiFiles = [];
global._domGet['ptfChAiDlg'] = makeEl();
setFields({
  ptfChAiNo: 'CH-900', ptfChAiAmt: '250000000', ptfChAiDueJ: '1405/12/01', ptfChAiBank: 'ملت',
  ptfChAiNote: 'ضمانت پیش‌پرداخت پروژه', ptfChAiKind: 'guarantee', ptfChAiGuarType: 'advance',
  ptfChAiDeal: 'D1', ptfChAiBen: '', ptfChAiTo: '', ptfChAiSup: ''
});
global._alerts.length = 0;
global.ptfChAiCommit();
var b1 = lastIssued();
T('B1 ثبت انجام شد (هیچ خطای اعتبارسنجی نداد)', global._alerts.length === 0, global._alerts.join(' | '));
T('B2 ذی‌نفع از کارفرمای پرونده مشتق شد', b1.toWhom === 'شرکت پترو الف', b1.toWhom);
T('B3 ذی‌نفع/کارفرما به مشتری CRM وصل شد', b1.custCd === 'C1', b1.custCd);
T('B4 dealCd و guarType ذخیره شدند', b1.dealCd === 'D1' && b1.guarType === 'advance');
T('B5 ضمانت هیچ supplierCd/supplierName ندارد', b1.supplierCd === undefined && b1.supplierName === undefined,
  JSON.stringify({ sup: b1.supplierCd, nm: b1.supplierName }));
T('B6 اثر مالی ندارد (guarantee_no_finance)', b1.financial && b1.financial.why === 'guarantee_no_finance' && !b1.financialApplied);

/* پرونده‌ای که فقط buyerCo دارد (بدون buyerCd) — تطبیق نام */
head('B2 — مشتق‌سازی وقتی پرونده فقط نام خریدار دارد');
setFields({
  ptfChAiNo: 'CH-901', ptfChAiAmt: '100000000', ptfChAiDueJ: '1405/11/20',
  ptfChAiKind: 'guarantee', ptfChAiGuarType: 'performance', ptfChAiDeal: 'D3', ptfChAiBen: '', ptfChAiTo: '', ptfChAiSup: ''
});
global._alerts.length = 0;
global.ptfChAiCommit();
var b2 = lastIssued();
T('B7 ثبت با پروندهٔ بدون buyerCd موفق شد', global._alerts.length === 0, global._alerts.join(' | '));
T('B8 ذی‌نفع = buyerCo پرونده', b2.toWhom === 'شرکت گاز ب', b2.toWhom);
T('B9 مشتری با تطبیق نام پیدا شد', b2.custCd === 'C2', b2.custCd);

/* ضمانت مناقصه: پرونده لازم نیست، ذی‌نفع متنی اجباری است */
head('B3 — ضمانت شرکت در مناقصه');
setFields({
  ptfChAiNo: 'CH-902', ptfChAiAmt: '50000000', ptfChAiDueJ: '1406/02/01',
  ptfChAiKind: 'guarantee', ptfChAiGuarType: 'bid', ptfChAiDeal: '', ptfChAiBen: '', ptfChAiTo: '', ptfChAiSup: ''
});
global._alerts.length = 0;
global.ptfChAiCommit();
T('B10 مناقصه بدون نام دستگاه مناقصه‌گر بلاک می‌شود', global._alerts.join(' ').indexOf('مناقصه‌گر') > -1, global._alerts.join(' | '));
setFields({ ptfChAiBen: 'سازمان آب و فاضلاب استان' });
global._alerts.length = 0;
global.ptfChAiCommit();
var b3 = lastIssued();
T('B11 مناقصه با نام دستگاه ثبت می‌شود (بدون پرونده)', global._alerts.length === 0 && b3.toWhom === 'سازمان آب و فاضلاب استان', global._alerts.join(' | '));
T('B12 مناقصه dealCd ندارد ولی guarType=bid دارد', !b3.dealCd && b3.guarType === 'bid');
T('B13 مناقصه هم supplierCd ندارد', b3.supplierCd === undefined);

/* ذی‌نفع متفاوت با تأیید */
head('B4 — تیک «ذی‌نفع متفاوت است»');
setFields({
  ptfChAiNo: 'CH-903', ptfChAiAmt: '70000000', ptfChAiDueJ: '1405/10/10',
  ptfChAiKind: 'guarantee', ptfChAiGuarType: 'advance', ptfChAiDeal: 'D1', ptfChAiBen: 'شرکت واسط پیمان', ptfChAiTo: '', ptfChAiSup: ''
});
global._alerts.length = 0;
global.ptfChAiCommit();
var b4 = lastIssued();
T('B14 ذی‌نفع دستی جای مقدار پرونده را گرفت', global._alerts.length === 0 && b4.toWhom === 'شرکت واسط پیمان', global._alerts.join(' | '));
T('B15 custCd پرونده همچنان حفظ شد', b4.custCd === 'C1', b4.custCd);

/* ══════════════ F: رگرسیون چک مالی ══════════════ */
head('F — چک مالی: تأمین‌کننده همچنان اجباری');
setFields({
  ptfChAiNo: 'CH-910', ptfChAiAmt: '30000000', ptfChAiDueJ: '1405/09/09',
  ptfChAiKind: 'finance', ptfChAiGuarType: 'advance', ptfChAiDeal: '', ptfChAiSup: ''
});
global._alerts.length = 0;
global.ptfChAiCommit();
T('F1 چک مالی بدون تأمین‌کننده بلاک می‌شود', global._alerts.join(' ').indexOf('تامین‌کننده (ذینفع) را از فهرست') > -1, global._alerts.join(' | '));
setFields({ ptfChAiSup: 'S1' });
global._alerts.length = 0;
global.ptfChAiCommit();
var f1 = lastIssued();
T('F2 چک مالی با تأمین‌کننده ثبت و اثر مالی اعمال می‌شود',
  global._alerts.length === 0 && f1.supplierCd === 'S1' && f1.financial && f1.financial.ok === true, global._alerts.join(' | '));

/* تاریخ سررسید برای ضمانت هم اجباری شد (یکسان‌سازی دو فرم) */
setFields({ ptfChAiNo: 'CH-911', ptfChAiAmt: '10000000', ptfChAiDueJ: '', ptfChAiKind: 'guarantee', ptfChAiGuarType: 'advance', ptfChAiDeal: 'D1' });
global._alerts.length = 0;
global.ptfChAiCommit();
T('F3 ضمانت بدون تاریخ سررسید ثبت نمی‌شود (پیام تاریخ)', global._alerts.join(' ').indexOf('تاریخ سررسید') > -1, global._alerts.join(' | '));

/* ══════════════ G: گارد ماژول ══════════════ */
head('G — گارد تک‌نقطه‌ای ptfChequeCreate');
var g1 = global.ptfChequeCreate('issued', { no: 'CH-920', amt: 12000000, kind: 'guarantee', guarType: 'advance', dealCd: 'D1', supplierCd: 'S1', supplierName: 'تامین یک', toWhom: '' });
T('G1 گارد: supplierCd از ضمانت پاک شد', g1.supplierCd === undefined && g1.supplierName === undefined);
T('G2 گارد: ذی‌نفع از پرونده پر شد', g1.toWhom === 'شرکت پترو الف' && g1.custCd === 'C1', g1.toWhom + ' / ' + g1.custCd);
T('G3 گارد: dealLabel از پرونده ساخته شد', /INQ-1/.test(String(g1.dealLabel || '')), g1.dealLabel);
var g2 = global.ptfChequeCreate('issued', { no: 'CH-921', amt: 5000000, kind: 'guarantee', guarType: 'bid', supplierCd: 'S1', toWhom: 'اداره برق' });
T('G4 گارد: متن دستی ذی‌نفع حفظ می‌شود و تأمین‌کننده پاک', g2.toWhom === 'اداره برق' && g2.supplierCd === undefined);

head('G5 — بَج طرف برای ضمانت');
T('G5 ضمانت با مشتری → «کارفرما»', global.ptfChequePartyKind({ kind: 'guarantee', custCd: 'C1', supplierCd: 'S1' }) === 'ben');
T('G6 ضمانت مناقصه (بدون مشتری) → سایر (نه تأمین‌کننده)', global.ptfChequePartyKind({ kind: 'guarantee', buyer: 'x' }) === 'other');
T('G7 برچسب متنی ضمانت «تأمین‌کننده» نیست', global.ptfChequePartyKindLabel({ kind: 'guarantee', custCd: 'C1' }).indexOf('کارفرما') > -1);
T('G8 چک مالی همچنان «تأمین‌کننده» است', global.ptfChequePartyKind({ kind: 'finance', supplierCd: 'S1' }) === 'sup');
T('G9 ویرایش هم ضمانت را آلوده نمی‌کند', /if \(st\.rec\.kind === 'guarantee'\) \{ delete st\.rec\.supplierCd; delete st\.rec\.supplierName; \}/.test(modSrc));

/* ══════════════ S: فرم استاندارد ══════════════ */
head('S — فرم استاندارد: ضمانت بدون تأمین‌کننده');
global.ptfChequePanelSub = 'issued';
global._ptfChNFormDir = 'issued';
global._ptfChNFiles = [];
global._ptfChNBook = null;
global._domGet['ptfChNewDlg'] = makeEl();
setFields({
  ptfChNParty: 'sup', ptfChNNo: 'CH-950', ptfChNAmt: '80000000', ptfChNDue: '1405/12/15',
  ptfChNBank: 'صادرات', ptfChNNote: 'ضمانت', ptfChNKind: 'guarantee', ptfChNGuarType: 'advance',
  ptfChNDeal: 'D1', ptfChNOther: '', ptfChNSup: 'S1'
});
global._alerts.length = 0;
global.ptfChNCommit();
var s1 = lastIssued();
T('S1 ضمانت استاندارد با party=sup هم بدون خطا ثبت شد', global._alerts.length === 0, global._alerts.join(' | '));
T('S2 ذی‌نفع = کارفرمای پرونده (نه تأمین‌کننده)', s1.toWhom === 'شرکت پترو الف' && s1.supplierCd === undefined, s1.toWhom + ' / ' + s1.supplierCd);
T('S3 custCd پرونده ثبت شد', s1.custCd === 'C1');

/* متن دستی متفاوت → تأیید کاربر گرفته می‌شود */
setFields({
  ptfChNNo: 'CH-951', ptfChNAmt: '90000000', ptfChNDue: '1405/12/20', ptfChNKind: 'guarantee',
  ptfChNGuarType: 'performance', ptfChNDeal: 'D3', ptfChNOther: 'کارفرمای دیگر', ptfChNSup: ''
});
global._alerts.length = 0;
global.ptfChNCommit();
var s2 = lastIssued();
T('S4 متن دستی (با تأیید) به‌عنوان ذی‌نفع ثبت شد', global._alerts.length === 0 && s2.toWhom === 'کارفرمای دیگر', global._alerts.join(' | '));

/* مناقصه بدون نام */
setFields({
  ptfChNNo: 'CH-952', ptfChNAmt: '10000000', ptfChNDue: '1405/12/22', ptfChNKind: 'guarantee',
  ptfChNGuarType: 'bid', ptfChNDeal: '', ptfChNOther: '', ptfChNSup: ''
});
global._alerts.length = 0;
global.ptfChNCommit();
T('S5 مناقصه استاندارد بدون نام دستگاه بلاک می‌شود', global._alerts.join(' ').indexOf('مناقصه‌گر') > -1, global._alerts.join(' | '));

/* ══════════════ D: کیفیت داده ══════════════ */
head('D — کیفیت داده');
T('D1 قاعدهٔ ضمانت بدون پرونده ثبت شده است', /guarantee-orphan/.test(dqSrc));
T('D2 قاعدهٔ ضمانت با طرف تأمین‌کننده ثبت شده است', /guarantee-bad-party/.test(dqSrc));
T('D3 «چک باز بی‌تاریخ» برای ضمانت ساکت است', /c\.kind !== 'guarantee'/.test(dqSrc));

/* ══════════════ L: دستیار قدیمی ══════════════ */
head('L — یک مسیر ثبت، نه دو');
T('L1 chAiOpen به دستیار زنده واگذار می‌کند', /window\.ptfChequeAiOpen\('issued'\); return;/.test(chequesSrc));
T('L2 تابع قدیمی حذف نشده (سازگاری tester124)', /window\.chAiRender = function/.test(chequesSrc));

console.log('\n=== tester722-v34.39.76-cheque-guarantee-beneficiary: ' + P + ' PASS / ' + F + ' FAIL ===');
process.exit(F ? 1 : 0);
