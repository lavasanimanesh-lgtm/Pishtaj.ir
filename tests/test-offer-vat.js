/* گام ۷ — v34.39.72: «بند ارزش افزوده ۱۰٪» دو حالته
   الف) فقط بند متنی در شرایط
   ب) محاسبهٔ ۱۰٪ در ناحیهٔ جمع‌ها: ردیف «VAT (10%)» زیر GRAND TOTAL
      + ردیف «TOTAL INCL. VAT (10%)» (جمع کل + ۱۰٪) — بدون هیچ ردیفی در جدول کالاها
   همهٔ ادعاها با اجرای کد واقعی (offers.js + offers-pro.js + offerlock.js) در jsdom سنجیده می‌شوند. */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { test, eq, ok, contains, notContains } = require('./lib/assert');

/* ---------- ساخت محیط با فرم واقعی (اقلام + کتابخانهٔ شرایط) ---------- */
function envWith(items, extra, extraScripts) {
  const env = createEnv({ data: { ptf_crm_offers: [], ptf_crm_products: [], ptf_crm_customers: [] } });
  env.load('crm/offers.js');
  env.load('crm/offers-pro.js');
  env.load('crm/offerlock.js');          /* رندرندهٔ زندهٔ فرم — همان چیزی که کاربر می‌بیند */
  /* v34.39.73: فایل‌هایی که در index.html بعد از offers.js می‌آیند (مثل فاکتور رسمی) */
  (extraScripts || []).forEach((f) => env.load(f));
  const w = env.window;
  w.document.body.insertAdjacentHTML('beforeend',
    '<div id="offItemsWrap"></div><div id="offTermsWrap"></div>' +
    '<select id="offTcLib">' + w.TC_LIBRARY.map((t, i) => '<option value="' + i + '">' + t + '</option>').join('') + '</select>');
  const st = Object.assign({
    kind: 'CO', no: 'CO-VAT-T', currency: 'IRR', items: items || [],
    terms: [], extraCols: [], hiddenCols: [], colOrder: []
  }, extra || {});
  w.ptfSetOffState(st);
  return { env, w, st, sel: w.document.getElementById('offTcLib') };
}
/* انتخاب بند ۱۰٪ از کتابخانه (همان کاری که کاربر می‌کند) */
function pickVatClause(ctx) {
  ctx.sel.value = String(ctx.w.ptfVatClauseIndex());
  ctx.w.offAddTermLib();
}
/* خواندن ناحیهٔ جمع‌های فرم */
function totals(ctx) {
  const d = ctx.w.document;
  const h = d.getElementById('offItemsWrap').innerHTML;
  return {
    html: h,
    order: {
      grand: h.indexOf('GRAND TOTAL'),
      vat: h.indexOf('VAT (10%)'),
      inc: h.indexOf('TOTAL INCL. VAT')
    },
    gt: (d.getElementById('offGT') || {}).textContent,
    vat: (d.getElementById('offVatAmt') || {}).textContent,
    inc: (d.getElementById('offGTInc') || {}).textContent
  };
}
const GOODS = { name: 'Pump', desc: 'Q=25', model: 'X1', qty: 2, unit: 'No', brand: 'ACME', price: 100000000 };

/* ============================================================ */
test('۷-الف) انتخاب بند ۱۰٪ از کتابخانه، دیالوگ انتخاب حالت باز می‌کند (نه درج مستقیم)', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  const before = ctx.st.terms.length;
  pickVatClause(ctx);
  const box = ctx.w.document.getElementById('offVatChoiceBox');
  ok(box, 'دیالوگ باز شد');
  eq(ctx.st.terms.length, before, 'هیچ بندی بدون انتخاب کاربر درج نشد');
  contains(box.innerHTML, 'data-vat-mode="clause"', 'گزینهٔ «بند متنی»');
  contains(box.innerHTML, 'data-vat-mode="row"', 'گزینهٔ «ناحیهٔ جمع‌ها»');
  contains(box.innerHTML, '20,000,000', 'مبلغ ۱۰٪ در دیالوگ محاسبه و نشان داده شد');
  contains(box.innerHTML, 'زیر «GRAND TOTAL»', 'دیالوگ می‌گوید مبلغ زیر جمع کل می‌آید');
  /* بندهای دیگر کتابخانه مثل قبل مستقیم درج می‌شوند */
  ctx.sel.value = '1';
  ctx.w.offAddTermLib();
  eq(ctx.st.terms.length, 1, 'بند غیرِ VAT بدون دیالوگ درج شد');
});

test('۷-ب) حالت «بند متنی»: جمله در شرایط، هیچ عددی در جمع‌ها نمی‌آید', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx);
  ok(ctx.w.offVatApply('clause'), 'اجرا شد');
  eq(ctx.st.items.length, 1, 'ردیفی اضافه نشد');
  eq(ctx.st.terms.length, 1, 'یک بند شرایط');
  contains(ctx.st.terms[0], 'VAT', 'همان جملهٔ کتابخانه');
  eq(ctx.st.vatMode, 'clause', 'حالت روی رکورد ثبت شد');
  eq(ctx.st.vatPct, 10, 'درصد روی رکورد ثبت شد');
  eq(ctx.w.document.querySelectorAll('#offVatChoiceBox').length, 0, 'دیالوگ بسته شد');
  const t = totals(ctx);
  eq(t.vat, undefined, 'ردیف ۱۰٪ در جمع‌ها نیست');
  eq(t.inc, undefined, 'ردیف جمع با ۱۰٪ وجود ندارد');
  eq(t.gt, '200,000,000', 'جمع کل فقط کالا');
});

test('۷-ج) حالت «محاسبه در جمع‌ها»: بدون ردیف کالا + دو ردیف زیر GRAND TOTAL + حذف بند', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx);
  ctx.w.offVatApply('clause');
  eq(ctx.st.terms.length, 1, 'بند متنی درج شد');
  /* حالا کاربر حالت «ناحیهٔ جمع‌ها» را انتخاب می‌کند */
  pickVatClause(ctx);
  ok(ctx.w.offVatApply('row'), 'اجرا شد');
  eq(ctx.w.ptfVatRowIndex(ctx.st.items), -1, 'هیچ ردیف VAT در جدول کالاها نیست');
  eq(ctx.st.items.length, 1, 'تعداد اقلام دست‌نخورده');
  eq(ctx.st.items[0].price, 100000000, 'قیمت کالا دست‌نخورده');
  const t = totals(ctx);
  ok(t.order.grand > -1 && t.order.vat > -1 && t.order.inc > -1, 'هر سه ردیف جمع در فرم هست');
  ok(t.order.grand < t.order.vat && t.order.vat < t.order.inc,
    'ترتیب: GRAND TOTAL ← VAT (10%) ← TOTAL INCL. VAT');
  eq(t.gt, '200,000,000', 'جمع کالا');
  eq(t.vat, '20,000,000', 'ردیف ارزش افزوده = ۱۰٪');
  eq(t.inc, '220,000,000', 'جمع کل با ارزش افزوده');
  /* v34.39.74: فقط جملهٔ درصد حذف می‌شود؛ جملهٔ مبنای ارز می‌ماند و قفل هم نمی‌پرد */
  eq(ctx.st.terms.length, 1, 'ردیف بند در شرایط ماند');
  eq(ctx.st.terms[0], 'Prices are in IRR (Iranian Rial).', 'جملهٔ مبنای ارز حفظ شد');
  notContains(ctx.st.terms[0], '%', 'جملهٔ درصد حذف شد');
  eq(ctx.st.vatMode, 'row', 'حالت روی رکورد');
  eq(ctx.st.vatClauseState, 'trimmed', 'وضعیت بند ثبت شد');
  eq(ctx.st.tcUsed.indexOf(ctx.w.ptfVatClauseIndex()) > -1, true, 'قفل کتابخانه حفظ شد');
  eq(ctx.sel.options[ctx.w.ptfVatClauseIndex()].disabled, true, 'بند در کتابخانه همچنان قفل است');
});

test('۷-د) انتخاب دوباره: نه ردیف تکراری، نه عدد تکراری — مبلغ به‌روز می‌شود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  ctx.st.items[0].price = 150000000;                 /* قیمت کالا بالا رفت */
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.st.items.length, 1, 'ردیف تکراری ساخته نشد');
  const t = totals(ctx);
  eq(t.gt, '300,000,000', 'جمع کالا تازه');
  eq(t.vat, '30,000,000', '۱۰٪ روی جمع تازه');
  eq(t.inc, '330,000,000', 'جمع کل با ۱۰٪');
});

test('۷-ه) ضدِ دوباره‌شماری: ۱۰٪ فقط روی جمع کالا (نه روی جمع شاملِ VAT)', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  for (let i = 0; i < 4; i++) { pickVatClause(ctx); ctx.w.offVatApply('row'); }
  const st = ctx.w.ptfOfferVatCalc(ctx.st);
  eq(st.goods, 200000000, 'پایه = ۲۰۰٬۰۰۰٬۰۰۰');
  eq(st.amt, 20000000, '۱۰٪ یک‌بار');
  eq(st.total, 220000000, 'جمع کل ۲۲۰٬۰۰۰٬۰۰۰');
  eq(ctx.st.items.length, 1, 'هیچ ردیفی به اقلام اضافه نشد');
});

test('۷-و) گرد کردن: ریال بدون اعشار، ارز با ۲ رقم', () => {
  const irr = envWith([{ name: 'A', qty: 1, unit: 'No', price: 100000123 }]);
  pickVatClause(irr); irr.w.offVatApply('row');
  eq(irr.w.ptfOfferVatCalc(irr.st).amt, 10000012, 'ریال → عدد صحیح (۱۰٬۰۰۰٬۰۱۲٫۳ ≈ ۱۰٬۰۰۰٬۰۱۲)');
  eq(irr.w.ptfOfferVatCalc(irr.st).total, 110000135, 'جمع کل = کالا + ۱۰٪');

  const usd = envWith([{ name: 'A', qty: 1, unit: 'No', price: 1234.56 }], { currency: 'USD' });
  pickVatClause(usd); usd.w.offVatApply('row');
  eq(usd.w.ptfOfferVatCalc(usd.st).amt, 123.46, 'ارزی → دو رقم اعشار (۱۲۳٫۴۵۶ ≈ ۱۲۳٫۴۶)');
  eq(usd.w.ptfOfferVatCalc(usd.st).total, 1358.02, 'جمع کل ارزی');
});

test('۷-ز) ویرایش قیمت قلم ⇒ ردیف‌های جمع بلافاصله و بدون رفرش کامل به‌روز می‌شوند', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  ctx.w.offUpdItem(0, 'price', '50000000');          /* کاربر قیمت را عوض کرد */
  const t = totals(ctx);
  eq(t.gt, '100,000,000', 'جمع کالا زنده به‌روز شد');
  eq(t.vat, '10,000,000', 'ردیف ارزش افزوده زنده به‌روز شد');
  eq(t.inc, '110,000,000', 'جمع کل با VAT زنده به‌روز شد');
});

test('۷-ح) تعداد و حذف قلم: ارزش افزوده دنبال اقلام می‌رود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  ctx.w.offUpdItem(0, 'qty', '4');
  eq(totals(ctx).vat, '40,000,000', 'تعداد ۲ → ۴ ⇒ ۱۰٪ = ۴۰ میلیون');
  ctx.w.offDelItem(0);
  eq(ctx.st.items.length, 0, 'قلم حذف شد');
  const t = totals(ctx);
  eq(t.gt, '0', 'جمع کالا صفر');
  eq(t.vat, '0', 'ارزش افزوده صفر');
  eq(t.inc, '0', 'جمع کل صفر');
});

test('۷-ط) حالت روی رکورد می‌ماند و باز شدن دوبارهٔ فرم همان سه ردیف را می‌سازد', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.st.vatMode, 'row', 'حالت ذخیره شد');
  ctx.w.document.getElementById('offItemsWrap').innerHTML = '';   /* فرم بسته و باز شد */
  ctx.w.offRenderItems();
  const t = totals(ctx);
  eq(t.vat, '20,000,000', 'ردیف ۱۰٪ از روی رکورد بازسازی شد');
  eq(t.inc, '220,000,000', 'جمع کل با ۱۰٪ بازسازی شد');
});

test('۷-ی) سوئیچ جمع‌ها → بند متنی: ردیف‌های ۱۰٪ ناپدید و بند متنی برمی‌گردد', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(totals(ctx).inc, '220,000,000', 'قبل از سوئیچ');
  pickVatClause(ctx); ctx.w.offVatApply('clause');
  const t = totals(ctx);
  eq(t.vat, undefined, 'ردیف ۱۰٪ حذف شد');
  eq(t.gt, '200,000,000', 'جمع کل به کالا برگشت — بدون دوباره‌شماری');
  eq(ctx.st.terms.length, 1, 'بدون ردیف تکراری');
  eq(ctx.st.terms[0], ctx.w.TC_LIBRARY[ctx.w.ptfVatClauseIndex()], 'متن کامل بند بازگردانده شد');
  contains(ctx.st.terms[0], '10% VAT', 'جملهٔ درصد برگشت');
  eq(ctx.st.vatMode, 'clause', 'حالت عوض شد');
  eq(ctx.st.vatClauseState, 'clause', 'وضعیت بند');
  eq(ctx.st.items.length, 1, 'اقلام دست‌نخورده');
});

test('۷-ک) مهاجرت از v34.39.71: ردیف قدیمیِ اقلام بی‌صدا حذف می‌شود (بدون دوباره‌شماری)', () => {
  const legacyRow = { name: 'VAT – Value Added Tax (10%)', desc: '10% of goods subtotal', qty: 1, unit: 'LS', price: 20000000, vatRow: 1, vatAuto: 1, vatPct: 10 };
  const ctx = envWith([Object.assign({}, GOODS), legacyRow], { vatMode: 'row', vatPct: 10 });
  eq(ctx.st.items.length, 2, 'قبل از مهاجرت: قلم + ردیف قدیمی');
  ctx.w.ptfVatSyncAuto(-1);
  eq(ctx.st.items.length, 1, 'ردیف قدیمی حذف شد');
  const t = totals(ctx);
  eq(t.gt, '200,000,000', 'جمع کالا بدون ردیف قدیمی');
  eq(t.vat, '20,000,000', '۱۰٪ یک‌بار — نه ۲۲ میلیون');
  eq(t.inc, '220,000,000', 'جمع کل تکراری نشد');
});

test('۷-ل) قفل کتابخانه: درج ← ✕ ← انتخاب دوبارهٔ حالت جمع‌ها', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('clause');
  const idx = ctx.w.ptfVatClauseIndex();
  eq(ctx.st.tcUsed.indexOf(idx) > -1, true, 'پس از درج، بند قفل است');
  ctx.w.offDelTerm(0);
  eq(ctx.st.tcUsed.indexOf(idx), -1, 'قفل آزاد شد');
  pickVatClause(ctx); ctx.w.offVatApply('row');
  /* v34.39.75: اگر بند در شرایط نباشد، جملهٔ مبنای ارز یک‌بار برمی‌گردد تا سند بی‌بند نماند */
  eq(ctx.st.terms.length, 1, 'جملهٔ مبنا یک‌بار بازگردانده شد');
  eq(ctx.st.terms[0], 'Prices are in IRR (Iranian Rial).', 'فقط جملهٔ ارز، بدون جملهٔ درصد');
  eq(ctx.st.tcUsed.indexOf(idx) > -1, true, 'قفل کتابخانه دوباره بسته شد');
  eq(totals(ctx).inc, '220,000,000', 'جمع کل با ۱۰٪ فعال شد');
  /* حذف دستیِ آگاهانه با ✕ دیگر در هم‌گام‌سازی‌های بعدی برگردانده نمی‌شود */
  ctx.w.offDelTerm(0);
  ctx.w.ptfVatSyncAuto(-1);
  eq(ctx.st.terms.length, 0, 'حذف آگاهانهٔ کاربر پایدار است');
});

test('۷-م) موتور حاشیهٔ سود دست‌نخورده می‌ماند (هیچ قلم ساختگی وجود ندارد)', () => {
  const ctx = envWith([
    { name: 'Pump', qty: 2, unit: 'No', price: 100000000, refPrice: 80000000 }
  ]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  const m = ctx.w.ptfOfferOverallMargin(ctx.st);
  eq(m.marginPct, 25, 'حاشیه فقط روی کالا (۲۵٪)');
  eq(m.coverage, 1, 'یک قلم دارای نرخ مرجع');
  eq(m.totalItems, 1, 'شمارش اقلام شامل ردیف ساختگی نیست');
  eq(m.sellTotal, 200000000, 'فروش محاسبه‌شده بدون VAT (VAT در جمع‌ها است، نه در اقلام)');
});

test('۷-ن) سند چاپی: Subtotal ← VAT ← TOTAL INCL. VAT با تایپوگرافی استاندارد (اجرای واقعی موتور سند)', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  /* ابتدا بند متنی درج می‌شود تا در حالت جمع‌ها به جملهٔ مبنا کوتاه شود */
  pickVatClause(ctx); ctx.w.offVatApply('clause');
  pickVatClause(ctx); ctx.w.offVatApply('row');
  let html = '';
  ctx.w.ptfPreviewPrintableDoc = function (t, h) { html = h; };
  const o = Object.assign({}, ctx.st, {
    printAs: 'CO', dateEn: '2026-12-07', validUntil: '2026-12-20',
    buyerCd: 'C1', buyerCo: 'Test Co', sellerContact: 'Sales'
  });
  const renderAll = () => ['letterhead', 'executive', 'classic', 'mono', 'minimal'];
  for (const tpl of renderAll()) {
    ctx.w.offerPrintTpl(o, tpl, true);
    ok(html.length > 1000, 'سند ساخته شد: ' + tpl);
    contains(html, 'Subtotal (excl. VAT)', tpl + ': ردیف خالص');
    contains(html, 'VAT (10%)', tpl + ': ردیف مالیات');
    contains(html, 'TOTAL INCL. VAT (10%)', tpl + ': ردیف جمع کل با مالیات');
    contains(html, '220,000,000', tpl + ': جمع کل شامل ۱۰٪');
    contains(html, 'Two Hundred Twenty Million', tpl + ': مبلغ به‌حروف');
    /* ترتیب: خالص ← مالیات ← جمع کل */
    const iS = html.indexOf('Subtotal (excl. VAT)'), iV = html.indexOf('VAT (10%)'), iT = html.indexOf('TOTAL INCL. VAT');
    ok(iS > -1 && iS < iV && iV < iT, tpl + ': ترتیب سه ردیف');
    /* فقط یک ردیف برجسته («یک نوار جمع کل») + دو ردیف آرام */
    eq((html.match(/<tr class="total"/g) || []).length, 1, tpl + ': فقط یک ردیف total');
    eq((html.match(/<tr class="sub"/g) || []).length, 2, tpl + ': دو ردیف sub');
    /* به‌حروف در خط دوم و جدا از برچسب */
    contains(html, 'class="words" style="display:block', tpl + ': به‌حروف بلوکی');
    /* مقیاس: ردیف‌های آرام هم‌اندازه، جمع کل یک پله بزرگ‌تر */
    const subs = [...html.matchAll(/<tr class="sub">[\s\S]*?font-size:([\d.]+)pt/g)].map(m => parseFloat(m[1]));
    const gr = html.match(/class="num big" style="[^"]*font-size:([\d.]+)pt/);
    ok(subs.length === 2, tpl + ': دو اندازهٔ ردیف آرام خوانده شد');
    eq(subs[0], subs[1], tpl + ': خالص و مالیات هم‌اندازه');
    ok(gr && parseFloat(gr[1]) >= subs[0] + 0.9, tpl + ': جمع کل یک پله بزرگ‌تر است');
    /* هیچ ردیف کالایی با نام VAT و هیچ جملهٔ درصدی در شرایط نیست */
    notContains(html, 'VAT – Value Added Tax', tpl + ': ردیف ساختگی در اقلام نیست');
    notContains(html, '10% VAT will be added', tpl + ': جملهٔ درصد در شرایط نیست');
    contains(html, 'Prices are in IRR', tpl + ': جملهٔ مبنای ارز روی سند ماند');
  }
});

test('۷-ص) مهاجرت بند در اسناد v34.39.72/73: جملهٔ مبنا یک‌بار برمی‌گردد و تکرار نمی‌شود', () => {
  /* سند قدیمی: حالت جمع‌ها فعال، شرایط خالی، بدون vatClauseState */
  const oldDoc = envWith([Object.assign({}, GOODS)], { vatMode: 'row', vatPct: 10, terms: [] });
  oldDoc.w.ptfVatSyncAuto(-1);
  eq(oldDoc.st.terms.length, 1, 'یک بند بازگردانده شد');
  eq(oldDoc.st.terms[0], 'Prices are in IRR (Iranian Rial).', 'فقط جملهٔ مبنا');
  eq(oldDoc.st.vatClauseState, 'trimmed', 'وضعیت ثبت شد');
  oldDoc.w.ptfVatSyncAuto(-1);
  oldDoc.w.ptfVatSyncAuto(-1);
  eq(oldDoc.st.terms.length, 1, 'بارهای بعدی تکرار نکرد');

  /* سند تازه که کاربر آگاهانه بدون بند بوده (vatClauseState='none') دست‌نخورده می‌ماند */
  const fresh = envWith([Object.assign({}, GOODS)], { vatMode: 'row', vatPct: 10, terms: [], vatClauseState: 'none' });
  fresh.w.ptfVatSyncAuto(-1);
  eq(fresh.st.terms.length, 0, 'برای سند تازه بند اختراع نمی‌شود');

  /* سند ارزی: جملهٔ «IRR» به سند دلاری تحمیل نمی‌شود */
  const usd = envWith([Object.assign({}, GOODS)], { vatMode: 'row', vatPct: 10, terms: [], currency: 'USD' });
  usd.w.ptfVatSyncAuto(-1);
  eq(usd.st.terms.length, 0, 'سند غیرِریالی مهاجرت نمی‌شود');
});

test('۷-س) تداخل نام سراسری: فاکتور رسمی که ptfVatCalc را بازنویسی می‌کند، جمع‌های پیشنهاد را صفر نمی‌کند', () => {
  /* دقیقاً مثل index.html: offers.js اول، official-invoice-v2.js آخر ⇒ آن یکی برندهٔ نام ptfVatCalc است.
     در v34.39.72 هلپر پیشنهاد هم ptfVatCalc نام داشت و همین باعث شد همهٔ جمع‌ها 0 شوند. */
  const ctx = envWith([Object.assign({}, GOODS)], {}, ['crm/official-invoice-v2.js']);
  const w = ctx.w;
  ok(typeof w.ptfVatCalc === 'function', 'نسخهٔ فاکتور رسمی روی نام عمومی نشسته است');
  eq(w.ptfVatCalc(1000000, 10).vat, 100000, 'ماشین‌حساب فاکتور رسمی سالم است (base,pct)');
  ok(typeof w.ptfOfferVatCalc === 'function', 'هلپر پیشنهاد با نام اختصاصی خودش زنده است');
  eq(w.ptfOfferVatCalc(ctx.st, w.offerCurrency(ctx.st)).amt, 20000000, 'محاسبهٔ پیشنهاد درست است');
  pickVatClause(ctx); ctx.w.offVatApply('row');
  const t = totals(ctx);
  eq(t.gt, '200,000,000', 'جمع کالا');
  eq(t.vat, '20,000,000', 'ردیف ارزش افزوده (قبلاً 0 بود)');
  eq(t.inc, '220,000,000', 'جمع کل با ارزش افزوده (قبلاً 0 بود)');
  /* سند چاپی هم با همان محیط آلوده باید درست باشد */
  pickVatClause(ctx); /* دیالوگ دیگر لازم نیست؛ فقط بازبینی سند */
  let html = '';
  w.ptfPreviewPrintableDoc = function (tpl, h) { html = h; };
  w.offerPrintTpl(Object.assign({}, ctx.st, { printAs: 'CO', dateEn: '2026-12-07', validUntil: '2026-12-20', buyerCd: 'C1', buyerCo: 'Test Co', sellerContact: 'Sales' }), 'classic', true);
  contains(html, '20,000,000', 'ردیف ۱۰٪ روی سند');
  contains(html, '220,000,000', 'جمع کل با ۱۰٪ روی سند');
});

module.exports = {};
