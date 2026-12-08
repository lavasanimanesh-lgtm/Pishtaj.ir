/* گام ۸ — v34.39.75: هزینهٔ حمل (Shipping & Handling) + بند «جملهٔ ارز سند»
   الف) تیک حمل در فرم پیشنهاد ⇒ فیلد مبلغ/یادداشت باز می‌شود.
   ب) ردیف حمل: مستقل، زیر جمع خالص و بالای VAT؛ جزو پایهٔ ۱۰٪ ارزش افزوده.
   ج) بدون VAT: Subtotal ← Shipping ← Grand Total (جمع کل = کالا + حمل).
   د) بند ارز: از کتابخانه قابل انتخاب است و متنش از ارز همان سند ساخته می‌شود
      (سند USD جملهٔ ریالی نمی‌گیرد)؛ حالت «جمع‌ها» جملهٔ ارز را تکراری نمی‌سازد.
   همهٔ ادعاها با اجرای کد واقعی (offers.js + offers-pro.js + offerlock.js) در jsdom سنجیده می‌شوند. */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { test, eq, ok, contains, notContains } = require('./lib/assert');

function envWith(items, extra) {
  const env = createEnv({ data: { ptf_crm_offers: [], ptf_crm_products: [], ptf_crm_customers: [] } });
  env.load('crm/offers.js');
  env.load('crm/offers-pro.js');
  env.load('crm/offerlock.js');
  const w = env.window;
  w.document.body.insertAdjacentHTML('beforeend',
    '<div id="offItemsWrap"></div><div id="offTermsWrap"></div>' +
    '<input type="checkbox" id="offFreightOn">' +
    '<div id="offFreightFields" style="display:none"></div>' +
    '<input type="text" id="offFreightAmt"><input type="text" id="offFreightNote">' +
    '<select id="offTcLib">' + w.TC_LIBRARY.map((t, i) => '<option value="' + i + '">' + t + '</option>').join('') + '</select>');
  const st = Object.assign({
    kind: 'CO', no: 'CO-FRT-T', currency: 'IRR', items: items || [],
    terms: [], extraCols: [], hiddenCols: [], colOrder: []
  }, extra || {});
  w.ptfSetOffState(st);
  return { env, w, st, d: w.document };
}
const GOODS = { name: 'Pump', desc: 'Q=25', model: 'X1', qty: 2, unit: 'No', brand: 'ACME', price: 100000000 };

/* سند چاپی با موتور واقعی قالب‌ها */
function printDoc(ctx, tpl) {
  let html = '';
  ctx.w.ptfPreviewPrintableDoc = function (t, h) { html = h; };
  const o = Object.assign({}, ctx.st, {
    printAs: 'CO', dateEn: '2026-12-07', validUntil: '2026-12-20',
    buyerCd: 'C1', buyerCo: 'Test Co', sellerContact: 'Sales'
  });
  ctx.w.offerPrintTpl(o, tpl || 'letterhead', true);
  return html;
}
const TPLS = ['letterhead', 'executive', 'classic', 'mono', 'minimal'];

/* ============================================================ */
test('۸-الف) تیک حمل: ردیف «Shipping & Handling» بین جمع خالص و VAT (همهٔ قالب‌ها) و پایهٔ ۱۰٪ شامل حمل', () => {
  const ctx = envWith([Object.assign({}, GOODS)], {
    freightOn: true, freightAmt: 5000000, freightNote: "delivery at buyer's warehouse"
  });
  /* بند VAT درج و حالت «جمع‌ها» انتخاب می‌شود */
  ctx.d.getElementById('offTcLib').value = String(ctx.w.ptfVatClauseIndex());
  ctx.w.offAddTermLib();
  ctx.w.offVatApply('row');

  /* پایهٔ محاسبه: ۲۰۰٫۰۰۰٫۰۰۰ + ۵٫۰۰۰٫۰۰۰ = ۲۰۵٫۰۰۰٫۰۰۰ ⇒ VAT ۲۰٫۵۰۰٫۰۰۰ ⇒ جمع ۲۲۵٫۵۰۰٫۰۰۰ */
  const st = ctx.w.ptfOfferVatCalc(ctx.st);
  eq(st.goods, 200000000, 'جمع خالص کالا');
  eq(st.freight, 5000000, 'حمل در محاسبه دیده می‌شود');
  eq(st.base, 205000000, 'پایهٔ مشمول = کالا + حمل');
  eq(st.amt, 20500000, 'VAT روی پایهٔ شامل حمل');
  eq(st.total, 225500000, 'جمع کل با VAT و حمل');

  TPLS.forEach((tpl) => {
    const html = printDoc(ctx, tpl);
    const iSub = html.indexOf('Subtotal (excl. VAT)');
    const iFrt = html.indexOf('Shipping &amp; Handling');
    const iVat = html.indexOf('VAT (10%)');
    const iTot = html.indexOf('TOTAL INCL. VAT (10%)');
    ok(iSub > -1 && iFrt > -1 && iVat > -1 && iTot > -1, tpl + ': هر چهار ردیف موجودند');
    ok(iSub < iFrt && iFrt < iVat && iVat < iTot, tpl + ': ترتیب Subtotal ← Shipping ← VAT ← TOTAL');
    contains(html, '225,500,000', tpl + ': جمع نهایی شامل حمل + VAT');
    contains(html, '200,000,000', tpl + ': جمع خالص کالا (بدون حمل)');
    contains(html, '5,000,000', tpl + ': مبلغ حمل روی ردیف خودش');
    contains(html, '20,500,000', tpl + ': VAT روی پایهٔ شامل حمل');
    contains(html, "delivery at buyer&#39;s warehouse", tpl + ': یادداشت تحویل روی ردیف حمل');
  });
});

test('۸-ب) بدون ارزش افزوده ولی با حمل: Subtotal ← Shipping ← Grand Total (جمع کل = کالا + حمل)', () => {
  const ctx = envWith([Object.assign({}, GOODS)], { freightOn: true, freightAmt: 12000000 });
  const html = printDoc(ctx, 'classic');
  const iSub = html.indexOf('Subtotal');
  const iFrt = html.indexOf('Shipping &amp; Handling');
  const iTot = html.indexOf('Grand Total');
  ok(iSub > -1 && iFrt > -1 && iTot > -1, 'سه ردیف ساخته شد');
  ok(iSub < iFrt && iFrt < iTot, 'ترتیب Subtotal ← Shipping ← Grand Total');
  notContains(html, 'VAT (10%)', 'ردیف مالیات چاپ نمی‌شود');
  contains(html, '212,000,000', 'جمع کل = ۲۰۰ + ۱۲ میلیون');
  /* مبلغ به‌حروف هم همان جمع نهایی را می‌گوید */
  contains(html, 'Two Hundred Twelve Million Iranian Rials', 'به‌حروف شامل حمل');
});

test('۸-ج) مبلغ حمل صفر یا تیک خاموش ⇒ هیچ ردیف اضافه‌ای (سند مثل قبل)', () => {
  const ctx = envWith([Object.assign({}, GOODS)], { freightOn: true, freightAmt: 0 });
  const html = printDoc(ctx, 'letterhead');
  notContains(html, 'Shipping', 'ردیف حمل صفر چاپ نمی‌شود');
  eq(html.indexOf('Subtotal (excl. VAT)'), -1, 'ردیف Subtotal اضافه نمی‌شود');
  contains(html, 'Grand Total', 'همان تک‌ردیف جمع کل قبلی');

  const ctx2 = envWith([Object.assign({}, GOODS)], { freightOn: false, freightAmt: 9000000 });
  const html2 = printDoc(ctx2, 'letterhead');
  notContains(html2, 'Shipping', 'تیک خاموش ⇒ مبلغ نادیده گرفته می‌شود');
  eq(ctx2.w.ptfFreightAmt(ctx2.st), 0, 'helfer هم صفر می‌دهد');
});

test('۸-د) ناحیهٔ جمع‌های فرم: ردیف حمل + جمع کل با حمل (بدون VAT)', () => {
  const ctx = envWith([Object.assign({}, GOODS)], { freightOn: true, freightAmt: 7000000 });
  ctx.w.offRenderItems();
  const h = ctx.d.getElementById('offItemsWrap').innerHTML;
  ok(h.indexOf('Shipping &amp; Handling') > -1, 'ردیف حمل در فرم');
  eq((ctx.d.getElementById('offFrtAmt') || {}).textContent, '7,000,000', 'مبلغ حمل در ستون مبلغ');
  eq((ctx.d.getElementById('offGTInc') || {}).textContent, '207,000,000', 'ردیف TOTAL (GOODS + SHIPPING)');
  ok(h.indexOf('GRAND TOTAL') < h.indexOf('Shipping &amp; Handling'), 'حمل زیر جمع کالا می‌آید');
});

test('۸-ه) تیک حمل در فرم: باز شدن فیلدها + هم‌گام‌سازی state از DOM', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  const fields = ctx.d.getElementById('offFreightFields');
  eq(fields.style.display, 'none', 'در ابتدا بسته است');
  ctx.d.getElementById('offFreightOn').checked = true;
  ctx.w.offFreightToggle(true);
  eq(fields.style.display, 'flex', 'با تیک، فیلدها باز می‌شوند');
  eq(ctx.st.freightOn, true, 'state روشن شد');
  ctx.w.offFreightSet('3,500,000');
  eq(ctx.st.freightAmt, 3500000, 'مبلغ در state نشست');
  ok(ctx.d.getElementById('offItemsWrap').innerHTML.indexOf('Shipping &amp; Handling') > -1, 'ردیف حمل در جدول ظاهر شد');
  eq((ctx.d.getElementById('offGTInc') || {}).textContent, '203,500,000', 'جمع کل = کالا + حمل');
  ctx.d.getElementById('offFreightAmt').value = '3,500,000';
  ctx.d.getElementById('offFreightNote').value = "delivery at buyer's warehouse";
  ctx.w.ptfOfferSyncFreight(ctx.st);
  eq(ctx.st.freightAmt, 3500000, 'مبلغ از فیلد خوانده شد');
  eq(ctx.st.freightNote, "delivery at buyer's warehouse", 'یادداشت از فیلد خوانده شد');
});

test('۸-و) بند «جملهٔ ارز سند» در کتابخانه: مستقل از VAT و آگاه از ارز سند', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  const w = ctx.w;
  const idx = w.ptfTcCurClauseIndex();
  eq(idx, w.TC_LIBRARY.length - 1, 'بند ارز آخرین مورد کتابخانه است');
  ok(idx !== w.ptfVatClauseIndex(), 'با بند ارزش افزوده یکی نیست');
  eq(w.ptfTcCurClauseText({ currency: 'IRR' }), 'Prices are in IRR (Iranian Rial).', 'متن ریالی');
  eq(w.ptfTcCurClauseText({ currency: 'USD' }), 'Prices are in USD (US Dollar).', 'متن دلاری');
  eq(w.ptfTcCurClauseText({ currency: 'EUR' }), 'Prices are in EUR (Euro).', 'متن یورویی');
  contains(w.ptfTcLibLabel(idx), 'جملهٔ ارز سند', 'برچسب خوانا در select');

  ctx.d.getElementById('offTcLib').value = String(idx);
  w.offAddTermLib();
  eq(ctx.st.terms.length, 1, 'یک بند درج شد');
  eq(ctx.st.terms[0], 'Prices are in IRR (Iranian Rial).', 'متن ارز-آگاه');
  eq(ctx.st.termLib[0], idx, 'لینک کتابخانه برای قفل');
  ok(ctx.st.tcUsed.indexOf(idx) > -1, 'بند قفل شد');
  ctx.w.offAddTermLib();
  eq(ctx.st.terms.length, 1, 'درج دوباره ممکن نیست (قفل)');
});

test('۸-ز) حالت جمع‌ها، جملهٔ ارزِ موجود را تکراری نمی‌سازد', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  const w = ctx.w;
  /* کاربر خودش بند ارز را جداگانه اضافه کرده است */
  ctx.d.getElementById('offTcLib').value = String(w.ptfTcCurClauseIndex());
  w.offAddTermLib();
  eq(ctx.st.terms.length, 1, 'یک بند ارز');
  ctx.d.getElementById('offTcLib').value = String(w.ptfVatClauseIndex());
  w.offAddTermLib();
  w.offVatApply('row');
  eq(ctx.st.terms.length, 1, 'جملهٔ ارز دوباره اضافه نشد');
  eq(ctx.st.terms[0], 'Prices are in IRR (Iranian Rial).', 'همان بند قبلی ماند');
  const html = printDoc(ctx, 'letterhead');
  eq((html.match(/Prices are in IRR \(Iranian Rial\)\./g) || []).length, 1, 'روی سند فقط یک‌بار');
});

test('۸-ح) سند ارزی (USD): حمل + VAT با دو رقم اعشار و بدون جملهٔ ارز تحمیلی', () => {
  const ctx = envWith([{ name: 'Pump', qty: 1, unit: 'No', price: 1000 }], {
    currency: 'USD', freightOn: true, freightAmt: 100.5,
    vatMode: 'row', vatPct: 10, vatClauseState: 'none'
  });
  const st = ctx.w.ptfOfferVatCalc(ctx.st);
  eq(st.base, 1100.5, 'پایهٔ دلاری');
  eq(st.amt, 110.05, 'VAT دلاری با ۲ رقم اعشار');
  eq(st.total, 1210.55, 'جمع کل دلاری');
  const html = printDoc(ctx, 'executive');
  contains(html, 'Shipping &amp; Handling', 'ردیف حمل در سند ارزی');
  contains(html, '1,210.55 USD', 'جمع نهایی با ارز سند');
  notContains(html, 'Prices are in IRR', 'جملهٔ ریالی تحمیل نشد');
});
