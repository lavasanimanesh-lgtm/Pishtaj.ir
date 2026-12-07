#!/usr/bin/env node
'use strict';
/* =====================================================================
   tester719-v34.39.69-commission-audit-settlement-opex.js
   COMMISSION-AUDIT-SETTLEMENT-OPEX — ممیزی و اصلاح کامل ماژول پورسانت فروش:
     ۱) شفافیت ۱۰۰٪ نحوه محاسبه و نمایش کامل تمام درخواست‌های هر کارشناس (بدون برش ۵تایی)
     ۲) تصویب دوره = ثبت تعهد و باز شدن ردیف تسویه (بدون کسر زودهنگام خزانه و بدون هزینه جاری زودهنگام)
     ۳) تسویه منوط به الحاق الزامی سند بانکی + کسر دقیقاً یک‌بار از خزانه + ثبت خودکار در هزینه‌های جاری روی ماه واقعی تسویه
     ۴) محافظت دوطرفه اسناد، یکپارچگی سرمایه در گردش، کدساز یکتا و ابطال حسابرسی‌پذیر
   ===================================================================== */
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var ROOT = path.resolve(__dirname, '../..');
var VER = '34.39.74';
var pass = 0, fail = 0;

function ok(cond, msg) {
  if (cond) { pass++; console.log('  PASS  ' + msg); }
  else { fail++; console.error('  FAIL  ' + msg); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

console.log('=== tester719: COMMISSION-AUDIT-SETTLEMENT-OPEX (v' + VER + ') ===\n');

/* ── بخش A: پین نسخه و قراردادهای بین‌ماژولی ── */
console.log('── A) پین نسخه و قراردادهای پایه ──');
var verJson = JSON.parse(read('VERSION.json'));
ok(verJson.crm_version === 'v' + VER && verJson.version === VER, 'A1 VERSION.json روی v' + VER + ' تنظیم شده است');
ok(read('crm/index.html').indexOf('v=' + VER) !== -1, 'A2 crm/index.html کش‌باستر v=' + VER + ' دارد');
ok(read('crm/sw.js').indexOf("var RELEASE = 'v" + VER + "'") !== -1 && read('crm/sw.js').indexOf('ptf-crm-v' + VER) !== -1, 'A3 crm/sw.js روی v' + VER + ' هم‌تراز است');
ok(JSON.parse(read('crm/manifest.json')).version === VER, 'A4 crm/manifest.json روی ' + VER + ' است');
ok(read('crm/clear-cache.html').indexOf('v' + VER) !== -1 && read('crm/shell.js').indexOf('v' + VER) !== -1, 'A5 clear-cache.html و shell.js روی v' + VER + ' هستند');
ok(read('api/sales-domain.php').indexOf("const SD_SERVICE_VERSION = '" + VER + "'") !== -1, 'A6 api/sales-domain.php روی ' + VER + ' است');

var codegenJs = read('crm/codegen.js');
var codegenPhp = read('api/codegen.php');
ok(codegenJs.indexOf("'COM':'ptf_crm_commission_records'") !== -1 && codegenJs.indexOf("'COMPAY':'ptf_crm_commission_records'") !== -1, 'A7 نگاشت COM و COMPAY در crm/codegen.js ثبت شده است');
ok(codegenPhp.indexOf("'COM'=>'ptf_crm_commission_records'") !== -1 && codegenPhp.indexOf("'COMPAY'=>'ptf_crm_commission_records'") !== -1, 'A8 نگاشت COM و COMPAY در api/codegen.php ثبت شده است');
ok(read('crm/storage.js').indexOf("'ptf_crm_commission_records'") !== -1, 'A9 کلید ptf_crm_commission_records در پاک‌ساز فایل‌های یتیم storage.js محافظت می‌شود');
ok(read('crm/opex.js').indexOf("'پورسانت فروش کارکنان'") !== -1, 'A10 دستهٔ رسمی «پورسانت فروش کارکنان» در PTF_OPEX_CATS ثبت شده است');
ok(read('crm/user-guide.js').indexOf('تسویه بانکی با الحاق الزامی سند') !== -1, 'A11 راهنمای کاربری پورسانت فروش با چرخهٔ تسویه با سند به‌روز شده است');
ok(read('crm/commission.js').indexOf('.slice(0, 5)') === -1, 'A12 هیچ برش ۵تایی (.slice(0, 5)) در crm/commission.js باقی نمانده است');

/* ── بخش B/C/D: اجرای واقعی ماژول‌ها در محیط VM ── */
function makeEnv(seedDb) {
  var db = JSON.parse(JSON.stringify(seedDb));
  var alerts = [], lastDlg = null, printedHtml = '', modalsHtml = [];
  var lockedYears = {};
  var storedFiles = {};
  var box = { innerHTML: '', querySelectorAll: function () { return []; } };
  var ls = {
    getItem: function (k) { return db[k] != null ? JSON.stringify(db[k]) : null; },
    setItem: function (k, v) { try { db[k] = JSON.parse(v); } catch (e) {} },
    removeItem: function (k) { delete db[k]; }
  };
  var ctx = vm.createContext({
    console: console, Math: Math, Date: Date, Intl: Intl, JSON: JSON,
    Array: Array, Object: Object, String: String, Number: Number, RegExp: RegExp,
    parseInt: parseInt, parseFloat: parseFloat, isNaN: isNaN, isFinite: isFinite,
    localStorage: ls,
    setInterval: function () { return 0; }, clearInterval: function () {},
    setTimeout: function () { return 0; }, clearTimeout: function () {},
    addEventListener: function () {},
    getData: function (k) { return db[k]; },
    setData: function (k, v) { db[k] = v; return true; },
    curRole: function () { return 'admin'; },
    roleDef: function () { return { finance: true }; },
    curSession: function () { return { user: 'admin', name: 'مدیر ارشد' }; },
    faMonthNow: function () { return '1405/08'; },
    faYear: function () { return '1405'; },
    faDate: function () { return '1405/08/29'; },
    faDateTime: function () { return '1405/08/29 14:00'; },
    escP: function (s) { return String(s == null ? '' : s); },
    ptfOnClickArg: function (s) { return String(s || ''); },
    ptfDialog: function (opt) { lastDlg = opt; },
    attachUploadWidget: function (wrapId, ns, onAdd) {
      var nf = { key: ns + '/extra.pdf', name: 'extra.pdf', size: 2048 };
      storedFiles[nf.key] = true;
      if (onAdd) onAdd(nf);
    },
    ptfDeleteStoredFile: function (k, cb) { delete storedFiles[k]; if (cb) cb({ ok: true }); },
    ptfFinanceAssertWritable: function (d) {
      var y = String(d || '').slice(0, 4);
      if (lockedYears[y]) { alerts.push('سال مالی ' + y + ' قفل است'); return { ok: false }; }
      return { ok: true };
    },
    ptfFiscalCheckWrite: function (d) {
      var y = String(d || '').slice(0, 4);
      if (lockedYears[y]) { alerts.push('سال مالی ' + y + ' قفل است'); return false; }
      return true;
    },
    alert: function (m) { alerts.push(String(m)); },
    confirm: function () { return true; },
    prompt: function () { return 'اصلاح سند تسویه'; },
    print: function () {},
    ptfPreviewPrintableDoc: function (title, html) { printedHtml = html; },
    document: {
      addEventListener: function () {},
      getElementById: function (id) { return id === 'commissionBox' ? box : null; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      createElement: function () { return { style: {}, setAttribute: function () {}, click: function () {} }; },
      head: { appendChild: function () {} },
      body: { insertAdjacentHTML: function (pos, h) { modalsHtml.push(h); }, appendChild: function () {} }
    }
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.PTF = {};
  ctx.PTF_SALES_DOMAIN_V2 = true;
  vm.runInContext(read('crm/date-kit.js'), ctx);
  vm.runInContext(read('crm/codegen.js'), ctx);
  ctx.genCode = ctx.ptfUnifiedCode;
  vm.runInContext(read('crm/finance-helpers.js'), ctx);
  vm.runInContext(read('crm/ar-reconcile.js'), ctx);
  vm.runInContext(read('crm/opex.js'), ctx);
  vm.runInContext(read('crm/commission.js'), ctx);
  vm.runInContext(read('crm/treasury.js'), ctx);
  vm.runInContext(read('crm/working-capital.js'), ctx);
  return {
    ctx: ctx, db: db, box: box,
    getAlerts: function () { return alerts; },
    clearAlerts: function () { alerts.length = 0; },
    getLastDlg: function () { return lastDlg; },
    getPrintedHtml: function () { return printedHtml; },
    getModalsHtml: function () { return modalsHtml; },
    setLockedYear: function (y, v) { lockedYears[y] = !!v; }
  };
}

/* ── بخش B: شفافیت محاسبه، انتساب و عدم برش درخواست‌ها ── */
console.log('\n── B) شفافیت کامل نحوه محاسبه و نمایش تمام درخواست‌های هر کارشناس ──');
var envB = makeEnv({
  ptf_crm_settings: { commission: { defaultPct: 3, byUser: { ali: 5, sara: 4 } }, treasuryOpeningIrr: 0 },
  ptf_crm_users: [
    { username: 'ali', name: 'علی رضایی', roleId: 'sales' },
    { username: 'sara', name: 'سارا محمدی', roleId: 'sales' }
  ],
  ptf_crm_customers: [
    { cd: '', co: '', owner: 'sara' }, /* مشتری ناقص با فیلد تهی — نباید با رکورد بی‌مشتری مچ شود */
    { cd: 'CUST-1', co: 'پتروشیمی مارون', owner: 'ali' },
    { cd: 'CUST-2', co: 'فولاد مبارکه', owner: 'sara' }
  ],
  ptf_crm_rfqs: [],
  ptf_crm_offers: [],
  ptf_crm_deals: [],
  ptf_crm_invoices: [],
  ptf_crm_sales_returns: [],
  ptf_crm_case_receipts: [],
  ptf_crm_receipt_allocations: [],
  ptf_crm_opex: [],
  ptf_crm_commission_records: []
});

/* ساخت ۱۲ درخواست تسویه‌شده برای علی رضایی (از جمله ۱ درخواست با مرجوعی و ۱ درخواست از طریق پیشنهاد برندهٔ پرونده) */
for (var idx = 1; idx <= 12; idx++) {
  var inq = 'RFQ-5' + (idx < 10 ? '0' + idx : idx);
  var off = 'CO-5' + (idx < 10 ? '0' + idx : idx);
  var dl = 'DL-5' + (idx < 10 ? '0' + idx : idx);
  var invId = 'INV-5' + (idx < 10 ? '0' + idx : idx);
  var settleFa = '1405/08/' + (idx < 10 ? '0' + idx : idx);
  var settleIso = envB.ctx.ptfJToISO(settleFa);
  if (idx === 12) {
    /* درخواست ۱۲: بدون مشتری روی فاکتور و بدون offerNo روی فاکتور، فقط wonOffer روی پرونده */
    envB.db.ptf_crm_offers.push({ _id: off, no: off, inqNo: inq, buyerCd: '', buyerCo: '', by: 'ali', st: 'won' });
    envB.db.ptf_crm_deals.push({ _id: dl, cd: dl, inqNo: inq, wonOffer: off, buyerCd: '', buyerCo: '' });
    envB.db.ptf_crm_invoices.push({
      _id: invId, cd: invId, no: 'F-' + idx, dealCd: dl,
      base: 100000000, vat: 10000000, amount: 110000000, status: 'active',
      payments: [{ cd: 'PAY-' + idx, amt: 110000000, date: settleFa, dateISO: settleIso, status: 'posted' }]
    });
  } else {
    envB.db.ptf_crm_offers.push({ _id: off, no: off, inqNo: inq, buyerCd: 'CUST-1', buyerCo: 'پتروشیمی مارون', st: 'won' });
    envB.db.ptf_crm_deals.push({ _id: dl, cd: dl, inqNo: inq, wonOffer: off, buyerCd: 'CUST-1', buyerCo: 'پتروشیمی مارون' });
    var baseAmt = idx === 1 ? 200000000 : 100000000;
    var vatAmt = idx === 1 ? 20000000 : 10000000;
    var grossAmt = baseAmt + vatAmt;
    /* در درخواست ۱: ۲۲۰ میلیون ناخالص (۲۰۰ پایه + ۲۰ ارزش افزوده) و ۵۵ میلیون مرجوعی (۲۵٪ کل => ۱۵۰ میلیون پایه خالص) */
    var paidAmt = idx === 1 ? 165000000 : grossAmt;
    envB.db.ptf_crm_invoices.push({
      _id: invId, cd: invId, no: 'F-' + idx, offerNo: off, dealCd: dl,
      buyerCd: 'CUST-1', buyerCo: 'پتروشیمی مارون',
      base: baseAmt, vat: vatAmt, amount: grossAmt, status: 'active',
      payments: [{ cd: 'PAY-' + idx, amt: paidAmt, date: settleFa, dateISO: settleIso, status: 'posted' }]
    });
    if (idx === 1) {
      envB.db.ptf_crm_sales_returns.push({
        _id: 'RET-1', cd: 'RET-1', invoiceCd: invId, totalAmount: 55000000, status: 'active'
      });
    }
  }
}

var calcB = envB.ctx.ptfCommissionCalc({ month: '1405/08' });
ok(calcB.basisFormula === 'invoice_base_ex_vat_after_returns', 'B1 فرمول مبنای پورسانت پایهٔ بدون ارزش افزوده پس از کسر مرجوعی است');
ok(calcB.rows.length === 1 && calcB.rows[0].user === 'ali', 'B2 مشتریِ دارای کد/نام تهی به‌اشتباه به کارشناس دیگر منتسب نشد و wonOffer پرونده درست منتسب شد');
var aliRow = calcB.rows[0];
ok(aliRow.lines.length === 12, 'B3 هر ۱۲ درخواست تسویه‌شده در آرایهٔ lines کارشناس ثبت شده‌اند');
/* جمع مبنا: درخواست اول ۱۵۰ میلیون + ۱۱ درخواست × ۱۰۰ میلیون = ۱,۲۵۰,۰۰۰,۰۰۰ ریال؛ پورسانت ۵٪ = ۶۲,۵۰۰,۰۰۰ ریال */
ok(aliRow.base === 1250000000 && aliRow.commission === 62500000, 'B4 محاسبهٔ عددی مبنای خالص (۱.۲۵ میلیارد) و پورسانت ۵٪ (۶۲.۵ میلیون) با کسر مرجوعی و حذف VAT دقیق است');
var line1 = aliRow.lines.filter(function (l) { return l.inqNo === 'RFQ-501'; })[0];
var line12 = aliRow.lines.filter(function (l) { return l.inqNo === 'RFQ-512'; })[0];
ok(line1 && line1.grossTotal === 220000000 && line1.vatTotal === 20000000 && line1.returnTotal === 55000000 && line1.amount === 150000000 && line1.commission === 7500000,
  'B5 ردیف دارای مرجوعی، ناخالص/VAT/مرجوعی/مبنای خالص و سهم پورسانت تک‌ردیف را دقیق نگه می‌دارد');
ok(line1 && line1.dateFa === '1405/08/01' && line1.ownerSource.indexOf('مشتری') !== -1, 'B6 تاریخ شمسی تسویه و منبع انتساب مشتری ثبت شده است');
ok(line12 && line12.ownerSource.indexOf('پیشنهاد') !== -1, 'B7 منبع انتساب از طریق پیشنهاد برندهٔ پرونده ثبت شده است');

var uiHtml = envB.ctx.ptfCommissionHtml();
envB.box.innerHTML = uiHtml;
var allTwelveInUi = true;
for (var k = 1; k <= 12; k++) {
  var code = 'RFQ-5' + (k < 10 ? '0' + k : k);
  if (uiHtml.indexOf(code) === -1) allTwelveInUi = false;
}
ok(allTwelveInUi, 'B8 جدول ریز درخواست‌های کارشناس هر ۱۲ درخواست را بدون برش ۵تایی نمایش می‌دهد');

envB.ctx._cmMonth = '1405/08';
envB.ctx.ptfCommissionPrint();
var prn = envB.getPrintedHtml();
ok(prn.indexOf('RFQ-501') !== -1 && prn.indexOf('RFQ-512') !== -1,
  'B9 نسخهٔ چاپی همهٔ جزئیات درخواست‌های اول تا دوازدهم را بدون برش چاپ می‌کند');

/* ── بخش C: چرخه تصویب، تسویه با سند الزامی، خزانه و هزینه جاری ── */
console.log('\n── C) چرخه تصویب ← تسویه با سند الزامی ← خزانه و هزینه جاری روی ماه واقعی تسویه ──');

/* C1: قفل سال مالی مانع تصویب می‌شود */
envB.setLockedYear('1405', true);
envB.clearAlerts();
envB.ctx.ptfCommissionApproveCycle();
ok(envB.db.ptf_crm_commission_records.length === 0 && envB.getAlerts().some(function (a) { return a.indexOf('قفل') !== -1; }),
  'C1 قفل سال مالی مانع تصویب دورهٔ پورسانت می‌شود');
envB.setLockedYear('1405', false);

/* C2: تصویب دوره تعهد می‌سازد ولی هیچ هزینه جاری و هیچ خروج خزانه نمی‌سازد */
var cashBeforeApprove = envB.ctx.ptfTreasuryDerivedCash().derived;
envB.ctx.ptfCommissionApproveCycle();
var apRecs = envB.db.ptf_crm_commission_records.filter(function (r) { return r.kind === 'approval' && !r.voided; });
ok(apRecs.length === 1 && apRecs[0].amount === 62500000 && apRecs[0].lines.length === 12,
  'C2 تصویب دوره رکورد بدهی پورسانت کارشناس را با اسنپ‌شات کامل ۱۲ درخواست ثبت کرد');
ok(envB.db.ptf_crm_opex.length === 0, 'C3 در لحظهٔ تصویب هیچ ردیف زودهنگامی در هزینه‌های جاری (ptf_crm_opex) ساخته نمی‌شود');
ok(envB.ctx.ptfTreasuryCrmMoves().filter(function (m) { return m.dir === 'out'; }).length === 0 && envB.ctx.ptfTreasuryDerivedCash().derived === cashBeforeApprove,
  'C4 در لحظهٔ تصویب هیچ مبلغی از خزانه کسر نمی‌شود');
ok(envB.ctx.ptfFinanceOfficialData().total.commissionLiability === 62500000,
  'C5 بدهی پورسانت مصوب (۶۲,۵۰۰,۰۰۰ ریال) در سرمایه در گردش ثبت شده است');

/* نمایش مودال ریز اسنپ‌شات دورهٔ مصوب */
envB.ctx.ptfCommissionShowApprovalLines(apRecs[0].cd);
var modalHtml = envB.getModalsHtml().pop() || '';
ok(modalHtml.indexOf('RFQ-501') !== -1 && modalHtml.indexOf('RFQ-512') !== -1,
  'C6 پنجرهٔ «📋 ریز محاسبه» در جدول تسویه، هر ۱۲ درخواست اسنپ‌شات دورهٔ مصوب را نشان می‌دهد');

/* C7: تسویه بدون فایل سند، بدون شماره سند، یا بیش از مانده مسدود است */
envB.ctx.ptfCommissionPay(apRecs[0].cd);
var payDlg = envB.getLastDlg();
envB.clearAlerts();
payDlg.onOk({ amt: 22500000, doc: 'BNK-101', date: '1405/08/30', files: [] });
ok(envB.db.ptf_crm_commission_records.filter(function (r) { return r.kind === 'payment'; }).length === 0 &&
   envB.getAlerts().some(function (a) { return a.indexOf('سند') !== -1; }),
  'C7 تسویه بدون بارگذاری فایل سند بانکی قاطعانه مسدود می‌شود');

envB.clearAlerts();
payDlg.onOk({ amt: 22500000, doc: '   ', date: '1405/08/30', files: [{ key: 'commission-pay/f1.pdf', name: 'f1.pdf' }] });
ok(envB.db.ptf_crm_commission_records.filter(function (r) { return r.kind === 'payment'; }).length === 0,
  'C8 تسویه بدون شماره سند بانکی مسدود می‌شود');

envB.clearAlerts();
payDlg.onOk({ amt: 99000000, doc: 'BNK-101', date: '1405/08/30', files: [{ key: 'commission-pay/f1.pdf', name: 'f1.pdf' }] });
ok(envB.db.ptf_crm_commission_records.filter(function (r) { return r.kind === 'payment'; }).length === 0,
  'C9 تسویه با مبلغ بیش از مانده بدهی مسدود می‌شود');

/* C10: تسویهٔ قسط اول (۲۲.۵ میلیون ریال) در ماه ۱۴۰۵/۰۸ با الحاق سند */
payDlg.onOk({
  amt: 22500000,
  doc: 'BNK-801',
  date: '1405/08/30',
  files: [{ key: 'commission-pay/' + apRecs[0].cd + '/p1.jpg', name: 'receipt-aban.jpg', size: 12000 }]
});
/* C11: تسویهٔ قسط دوم (۴۰ میلیون ریال) در ماه بعدی ۱۴۰۵/۰۹ با الحاق سند */
envB.ctx.ptfCommissionPay(apRecs[0].cd);
envB.getLastDlg().onOk({
  amt: 40000000,
  doc: 'BNK-902',
  date: '1405/09/12',
  files: [{ key: 'commission-pay/' + apRecs[0].cd + '/p2.pdf', name: 'receipt-azar.pdf', size: 18000 }]
});

var outMoves = envB.ctx.ptfTreasuryCrmMoves().filter(function (m) { return m.dir === 'out'; });
ok(outMoves.length === 2 && envB.ctx.ptfTreasuryDerivedCash().outflow === 62500000 && envB.ctx.ptfTreasuryDerivedCash().derived === cashBeforeApprove - 62500000,
  'C10 پس از تسویهٔ دو مرحله‌ای، دقیقاً ۱ بار به ازای هر تسویه (مجموع ۶۲,۵۰۰,۰۰۰ ریال بدون دوباره‌شماری) از خزانه کسر شد');
ok(envB.ctx.ptfOpexSumFiscal('1405/08').total === 22500000 && envB.ctx.ptfOpexSumFiscal('1405/08').totalCash === 22500000,
  'C11 قسط تسویه‌شده در آبان (۲۲,۵۰۰,۰۰۰ ریال) دقیقاً روی هزینه جاری ماه ۱۴۰۵/۰۸ نشست');
ok(envB.ctx.ptfOpexSumFiscal('1405/09').total === 40000000 && envB.ctx.ptfOpexSumFiscal('1405/09').totalCash === 40000000,
  'C12 قسط تسویه‌شده در آذر (۴۰,۰۰۰,۰۰۰ ریال) دقیقاً روی هزینه جاری ماه واقعی تسویه (۱۴۰۵/۰۹) نشست');
ok(envB.db.ptf_crm_opex.every(function (o) { return o.cat === 'پورسانت فروش کارکنان' && o.st === 'settled' && o.files && o.files.length === 1 && o.commissionCycleMonth === '1405/08'; }),
  'C13 هر دو ردیف هزینه جاری با دستهٔ «پورسانت فروش کارکنان»، وضعیت settled، ماه دوره و همان فایل سند تسویه ثبت شدند');
ok(envB.ctx.ptfFinanceOfficialData().total.commissionLiability === 0,
  'C14 پس از تسویه کامل، بدهی باز پورسانت در سرمایه در گردش صفر شد');

/* C15: محافظت از حذف تنها فایل سند و همگام‌سازی افزودن/حذف سند دوم */
var payRecs = envB.db.ptf_crm_commission_records.filter(function (r) { return r.kind === 'payment' && !r.voided; });
var firstPay = payRecs.filter(function (r) { return r.settleMonth === '1405/08'; })[0];
var secondPay = payRecs.filter(function (r) { return r.settleMonth === '1405/09'; })[0];
envB.clearAlerts();
envB.ctx.ptfCommissionPayRemoveFile(firstPay.cd, firstPay.files[0].key);
ok(firstPay.files.length === 1 && envB.getAlerts().some(function (a) { return a.indexOf('حداقل یک سند') !== -1; }),
  'C15 حذف تنها فایل رسید تسویه مسدود است تا تسویه بدون مدرک نماند');

envB.ctx.ptfCommissionPayAddFile(firstPay.cd);
var linkedOpx1 = envB.db.ptf_crm_opex.filter(function (o) { return o.commissionPaymentCd === firstPay.cd; })[0];
ok(firstPay.files.length === 2 && linkedOpx1.files.length === 2,
  'C16 افزودن سند دوم روی تسویه پورسانت، خودکار به ردیف هزینه جاری متناظر همگام می‌شود');
envB.ctx.ptfCommissionPayRemoveFile(firstPay.cd, firstPay.files[1].key);
ok(firstPay.files.length === 1 && linkedOpx1.files.length === 1,
  'C17 حذف سند اضافی (با باقی ماندن سند اصلی)، خودکار روی ردیف هزینه جاری همگام می‌شود');

/* ── بخش D: محافظت تب OPEX، سازگاری دادهٔ میراثی و ابطال حسابرسی‌پذیر ── */
console.log('\n── D) محافظت تب OPEX، دادهٔ میراثی و ابطال حسابرسی‌پذیر ──');
envB.clearAlerts();
envB.ctx.ptfOpexEdit(linkedOpx1.cd, linkedOpx1._opexRowId);
ok(envB.getAlerts().some(function (a) { return a.indexOf('پورسانت فروش') !== -1; }),
  'D1 ویرایش دستی مستقیم ردیف هزینهٔ پورسانت از تب هزینه‌های جاری مسدود است');

envB.clearAlerts();
envB.ctx.ptfOpexDel(linkedOpx1.cd, linkedOpx1._opexRowId);
ok(!linkedOpx1.voided && envB.getAlerts().some(function (a) { return a.indexOf('پورسانت فروش') !== -1; }),
  'D2 حذف دستی مستقیم ردیف هزینهٔ پورسانت از تب هزینه‌های جاری مسدود است');

envB.clearAlerts();
envB.ctx.ptfOpexRemoveFile(linkedOpx1.cd, linkedOpx1._opexRowId, linkedOpx1.files[0].key);
ok(linkedOpx1.files.length === 1 && envB.getAlerts().some(function (a) { return a.indexOf('پورسانت فروش') !== -1; }),
  'D3 حذف مستقیم فایل سند پورسانت از تب هزینه‌های جاری مسدود است');

/* ابطال تصویب دارای پرداخت باید مسدود شود */
envB.clearAlerts();
envB.ctx.ptfCommissionVoidApproval(apRecs[0].cd);
ok(!apRecs[0].voided && envB.getAlerts().some(function (a) { return a.indexOf('تسویه ثبت شده') !== -1; }),
  'D4 ابطال تصویبی که تسویهٔ فعال دارد مسدود است');

/* ابطال قسط دوم (۴۰ میلیون در آذر) و بررسی برگشت کامل خزانه، هزینه جاری و بدهی سرمایه در گردش */
envB.ctx.ptfCommissionVoidPay(secondPay.cd);
ok(secondPay.voided === true && secondPay.status === 'void', 'D5 تسویهٔ دوم با ثبت دلیل و مشخصات کاربر ابطال شد');
ok(envB.ctx.ptfOpexSumFiscal('1405/09').total === 0 && envB.ctx.ptfOpexSumFiscal('1405/09').totalCash === 0,
  'D6 پس از ابطال تسویهٔ آذر، جمع هزینه جاری تعهدی و نقدی ماه ۱۴۰۵/۰۹ به صفر برگشت');
ok(envB.ctx.ptfTreasuryDerivedCash().derived === cashBeforeApprove - 22500000,
  'D7 پس از ابطال تسویهٔ ۴۰ میلیونی، خزانه دقیقاً ۴۰ میلیون ریال اصلاح شد');
ok(envB.ctx.ptfFinanceOfficialData().total.commissionLiability === 40000000 &&
   envB.ctx.wcReportHtml().indexOf('بدهی پورسانت فروش کارکنان') !== -1 &&
   envB.ctx.wcCsv().indexOf('بدهی پورسانت فروش کارکنان') !== -1,
  'D8 ماندهٔ ۴۰ میلیونی بدهی کارشناس دوباره باز شد و در چاپ و CSV سرمایه در گردش منعکس است');

/* سازگاری با دادهٔ میراثی (تصویب قدیمی که قبلاً OPEX پرداخت‌نشده ساخته بود) */
var envLegacy = makeEnv({
  ptf_crm_settings: { commission: { defaultPct: 4, byUser: {} }, treasuryOpeningIrr: 0 },
  ptf_crm_users: [{ username: 'reza', name: 'رضا کاظمی', roleId: 'sales' }],
  ptf_crm_customers: [],
  ptf_crm_invoices: [],
  ptf_crm_opex: [{
    _id: 'OPX-LEG-1', _opexRowId: 'OPX-LEG-1', cd: 'OPX-1001',
    month: '1405/07', cat: 'پورسانت فروش کارکنان', title: 'پورسانت مصوب مهر',
    amt: 15000000, commissionApprovalCd: 'COM-1001'
  }],
  ptf_crm_commission_records: [{
    cd: 'COM-1001', kind: 'approval', status: 'approved', month: '1405/07', user: 'reza', userLabel: 'رضا کاظمی',
    pct: 4, base: 375000000, amount: 15000000, lines: []
  }]
});
ok(envLegacy.ctx.ptfTreasuryDerivedCash().derived === 0 && envLegacy.ctx.ptfOpexSumFiscal('1405/07').totalCash === 0,
  'D9 ردیف OPEX میراثیِ تسویه‌نشده قبل از تسویه، نه از خزانه و نه از هزینهٔ نقدی سال مالی کسر نمی‌شود');
envLegacy.ctx.ptfCommissionPay('COM-1001');
envLegacy.getLastDlg().onOk({
  amt: 15000000,
  doc: 'LEG-BNK-1',
  date: '1405/08/05',
  files: [{ key: 'commission-pay/COM-1001/leg.pdf', name: 'leg.pdf' }]
});
var activeLegOpx = envLegacy.db.ptf_crm_opex.filter(function (o) { return !o.voided; });
ok(activeLegOpx.length === 1 && activeLegOpx[0].month === '1405/08' && activeLegOpx[0].st === 'settled' &&
   envLegacy.ctx.ptfTreasuryDerivedCash().derived === -15000000,
  'D10 تسویهٔ رکورد میراثی بدون دوباره‌شماری، همان OPEX را به ماه واقعی تسویه ارتقا داد و ۱ بار از خزانه کم کرد');

console.log('\n=== tester719-v34.39.74-commission-audit-settlement-opex: ' + pass + ' PASS / ' + fail + ' FAIL ===');
if (fail > 0) process.exit(1);
