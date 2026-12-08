#!/usr/bin/env node
'use strict';
/* tester721 — v34.39.75 (OFFER-FREIGHT + CURRENCY-CLAUSE)
   درخواست کارفرما (دو بند):
     ① «برخی مشتریان تحویل در انبار خودشان را می‌خواهند؛ هزینهٔ حمل به‌عنوان ردیف مستقل
        زیر سابتوتال و قبل از ارزش افزوده بیاید» ⇒ تیک در فرم پیشنهاد + فیلد مبلغ و
        یادداشت تحویل + ردیف Shipping & Handling در سند/فرم/CSV.
     ② «قسمت اول جمله (ارز پیشنهاد) بماند؛ اگر نشد، یک بند مستقل ارز در کتابخانه باشد»
        ⇒ بند «جملهٔ ارز سند» مستقل از VAT و آگاه از ارز سند + حفظ جملهٔ مبنا در حالت جمع‌ها.

   چک‌ها: قرارداد کد (C*) + اجرای واقعی توابع با state واقعی (R*).
   اجرا: node _tools/uat/tester721-v34.39.75-offer-freight-shipping.js */

var fs = require('fs'), path = require('path');
require('./harness.js');

var ROOT = path.resolve(__dirname, '../..');
var offersSrc = fs.readFileSync(path.join(ROOT, 'crm/offers.js'), 'utf8');
var proSrc = fs.readFileSync(path.join(ROOT, 'crm/offers-pro.js'), 'utf8');

/* ---------- استخراج و اجرای توابع واقعی ---------- */
global.PTF_OFFER_VAT_PCT = 10;
global.loadFns('offers.js', [
  'ptfFreightOn', 'ptfFreightAmt', 'ptfFreightNote', 'ptfFreightLabel',
  'ptfVatGoodsTotal', 'ptfVatRound', 'ptfVatMoney',
  'ptfOfferVatOn', 'ptfOfferVatCalc', 'ptfOfferVatTotalsRows'
]);
/* TC_LIBRARY + بند ارز (بلوک چندخطی — دستی) */
(function () {
  var m = offersSrc.match(/var TC_LIBRARY = (\[[\s\S]*?\]);/);
  global.TC_LIBRARY = eval(m[1]);
  ['TC_CUR_CLAUSE_IDX', 'TC_CUR_NAME_EN'].forEach(function (n) {
    var mm = offersSrc.match(new RegExp('var ' + n + ' = ([^;]+);'));
    global[n] = eval('(' + mm[1] + ')');
  });
})();
global.loadFns('offers.js', ['ptfTcCurClauseIndex', 'ptfTcCurClauseText', 'ptfTcLibLabel']);

var P = 0, F = 0;
function T(name, cond, detail) {
  if (cond) { P++; console.log('PASS  ' + name); }
  else { F++; console.error('FAIL  ' + name + (detail ? '\n        ↳ ' + detail : '')); }
}
function head(t) { console.log('\n── ' + t + ' ' + '─'.repeat(Math.max(0, 70 - t.length))); }

var GOODS = { name: 'Pump', qty: 2, unit: 'No', price: 100000000 };
function offer(over) {
  return Object.assign({ kind: 'CO', no: 'CO-T721', currency: 'IRR', items: [Object.assign({}, GOODS)], terms: [] }, over || {});
}

/* ============================================================
   ۱) قرارداد کد — ردیف حمل در سند چاپی و فرم
   ============================================================ */
head('C) قرارداد کد');
T('C1 فرم پیشنهاد تیک حمل دارد (#offFreightOn) و فیلدهایش با آن باز/بسته می‌شود',
  /id="offFreightBar"/.test(offersSrc) && /id="offFreightOn"/.test(offersSrc) &&
  /id="offFreightFields"/.test(offersSrc) && /offFreightToggle\(this\.checked\)/.test(offersSrc));
T('C2 فیلد مبلغ حمل + یادداشت تحویل در فرم هست و state را زنده می‌کند',
  /id="offFreightAmt"/.test(offersSrc) && /id="offFreightNote"/.test(offersSrc) &&
  /window\.offFreightSet = function/.test(offersSrc) && /window\.offFreightNoteSet = function/.test(offersSrc));
T('C3 قبل از ذخیره و قبل از چاپ، مقدار فیلدهای حمل از DOM به state برمی‌گردد',
  /ptfOfferSyncFreight\(o\)/.test(offersSrc) &&
  (offersSrc.match(/ptfOfferSyncFreight\(o\)/g) || []).length >= 2);
T('C4 چاپ: ردیف حمل بین Subtotal و VAT قرار می‌گیرد (نه بیرون از بلوک جمع‌ها)',
  (function () {
    var i1 = proSrc.indexOf("subRow(vatOn ? 'Subtotal (excl. VAT)' : 'Subtotal'");
    var i2 = proSrc.indexOf("'Shipping &amp; Handling'");
    var i3 = proSrc.indexOf("subRow('VAT (' + PTF_OFFER_VAT_PCT + '%)'");
    return i1 > -1 && i2 > -1 && i3 > -1 && i1 < i2 && i2 < i3;
  })());
T('C5 پایهٔ ۱۰٪ ارزش افزوده شامل حمل است (base = goods + freight در ptfOfferVatCalc)',
  /var base = goods \+ freight;/.test(offersSrc) && /ptfVatRound\(base \* PTF_OFFER_VAT_PCT/.test(offersSrc));
T('C6 ردیف حمل صفر هرگز ساخته نمی‌شود (مبلغ > ۰ شرط است)',
  /return \(isFinite\(v\) && v > 0\) \? v : 0;/.test(offersSrc));
T('C7 بلوک جمع‌های فرم هم ردیف حمل + جمع کل با حمل را می‌سازد',
  /id="offFrtLb"/.test(offersSrc) && /id="offFrtAmt"/.test(offersSrc) &&
  /TOTAL \(GOODS \+ SHIPPING\)/.test(offersSrc));
T('C8 خروجی CSV/اکسل هم ردیف حمل و VAT را دارد',
  /_frtLb/.test(offersSrc) && /TOTAL INCL\. VAT \(' \+ PTF_OFFER_VAT_PCT/.test(offersSrc));

/* ============================================================
   ۲) اجرای واقعی — محاسبه، ردیف‌ها و بند ارز
   ============================================================ */
head('R) اجرای واقعی توابع');

var st = offer({ freightOn: true, freightAmt: 5000000, freightNote: "delivery at buyer's warehouse" });
var c = ptfOfferVatCalc(st);
T('R1 جمع خالص کالا ۲۰۰٬۰۰۰٬۰۰۰', c.goods === 200000000, String(c.goods));
T('R2 حمل در محاسبه دیده می‌شود', c.freight === 5000000, String(c.freight));
T('R3 پایهٔ مشمول = کالا + حمل', c.base === 205000000, String(c.base));
T('R4 VAT روی پایهٔ شامل حمل (۲۰٬۵۰۰٬۰۰۰)', c.amt === 20500000, String(c.amt));
T('R5 جمع کل با VAT = ۲۲۵٬۵۰۰٬۰۰۰', c.total === 225500000, String(c.total));

var rows = ptfOfferVatTotalsRows(offer({ freightOn: true, freightAmt: 7000000 }), 6, 1);
T('R6 بدون VAT: ردیف حمل + ردیف TOTAL (GOODS + SHIPPING)', rows.indexOf('Shipping &amp; Handling') > -1 &&
  rows.indexOf('TOTAL (GOODS + SHIPPING)') > -1);
T('R7 جمع ردیف نهایی = ۲۰۷٬۰۰۰٬۰۰۰', rows.indexOf('207000000') > -1, rows.replace(/<[^>]+>/g, ' ').slice(0, 200));
T('R8 بدون حمل و بدون VAT: هیچ ردیفی ساخته نمی‌شود (سند قبلی دست‌نخورده)',
  ptfOfferVatTotalsRows(offer({}), 6, 1) === '');
var rowsNote = ptfOfferVatTotalsRows(st, 6, 1);
T('R9 ردیف حمل، یادداشت تحویل را داخل پرانتز نشان می‌دهد',
  rowsNote.indexOf('(delivery at buyer&#39;s warehouse)') > -1 || rowsNote.indexOf("(delivery at buyer's warehouse)") > -1);

/* بند ارز */
T('R10 بند ارز آخرین عضو کتابخانه است', ptfTcCurClauseIndex() === TC_LIBRARY.length - 1);
T('R11 متن ریالی بند ارز', ptfTcCurClauseText({ currency: 'IRR' }) === 'Prices are in IRR (Iranian Rial).');
T('R12 متن دلاری بند ارز', ptfTcCurClauseText({ currency: 'USD' }) === 'Prices are in USD (US Dollar).');
T('R13 متن یورویی بند ارز', ptfTcCurClauseText({ currency: 'EUR' }) === 'Prices are in EUR (Euro).');
T('R14 بند ارز با بند VAT (شاخص ۰) یکی نیست',
  offersSrc.indexOf('function ptfVatClauseIndex') > -1 && ptfTcCurClauseIndex() !== 0);
T('R15 برچسب کتابخانه برای بند ارز خوانا است (نه متن خام)', /جملهٔ ارز سند/.test(ptfTcLibLabel(ptfTcCurClauseIndex())));
T('R16 درج بند ارز از کتابخانه، متن ارز-آگاه می‌سازد و قفل می‌شود',
  /function offAddTermCurrency/.test(offersSrc) && /ptfTcCurClauseText\(o\)/.test(offersSrc) &&
  /offTcUsed\(\)\.push\(idx\)/.test(offersSrc));
T('R17 حالت «جمع‌ها» اگر بند نبود، جملهٔ مبنای ارز را یک‌بار برمی‌گرداند',
  /function ptfVatEnsureBaseClause/.test(offersSrc) &&
  /if \(!trimmedClause && typeof ptfVatEnsureBaseClause === 'function'\) trimmedClause = ptfVatEnsureBaseClause\(o\)/.test(offersSrc));
T('R18 برگرداندن جملهٔ مبنا فقط برای اسناد ریالی است (سند ارزی جملهٔ ریالی نمی‌گیرد)',
  /!== 'IRR'\) return false;/.test(offersSrc));
T('R19 دیالوگ VAT هزینهٔ حمل و پایهٔ محاسبه را نشان می‌دهد',
  /هزینهٔ حمل \(مشمول ارزش افزوده\)/.test(offersSrc) && /پایهٔ محاسبهٔ ۱۰٪/.test(offersSrc));

console.log('\n=== tester721-v34.39.75-offer-freight-shipping: ' + P + ' PASS / ' + F + ' FAIL ===');
process.exit(F ? 1 : 0);
