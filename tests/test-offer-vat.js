/* گام ۷ — v34.39.71: «بند ارزش افزوده» دو حالته
   الف) فقط بند متنی در شرایط   ب) ردیف جداگانهٔ ۱۰٪ در اقلام + حذف بند متنی
   همهٔ ادعاها با اجرای کد واقعی (offers.js + offers-pro.js) در jsdom سنجیده می‌شوند. */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { test, eq, ok, contains, notContains } = require('./lib/assert');

/* ---------- ساخت محیط با فرم واقعی (اقلام + کتابخانهٔ شرایط) ---------- */
function envWith(items, extra) {
  const env = createEnv({ data: { ptf_crm_offers: [], ptf_crm_products: [], ptf_crm_customers: [] } });
  env.load('crm/offers.js');
  env.load('crm/offers-pro.js');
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
  contains(box.innerHTML, 'data-vat-mode="row"', 'گزینهٔ «ردیف جداگانه»');
  contains(box.innerHTML, '20,000,000', 'مبلغ ۱۰٪ در دیالوگ محاسبه و نشان داده شد');
  /* بندهای دیگر کتابخانه مثل قبل مستقیم درج می‌شوند */
  ctx.sel.value = '1';
  ctx.w.offAddTermLib();
  eq(ctx.st.terms.length, 1, 'بند غیرِ VAT بدون دیالوگ درج شد');
});

test('۷-ب) حالت «بند متنی»: جمله در شرایط، هیچ ردیفی اضافه نمی‌شود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx);
  ok(ctx.w.offVatApply('clause'), 'اجرا شد');
  const w = ctx.w;
  eq(ctx.st.items.length, 1, 'ردیف VAT اضافه نشد');
  eq(ctx.st.terms.length, 1, 'یک بند شرایط');
  contains(ctx.st.terms[0], 'VAT', 'همان جملهٔ کتابخانه');
  eq(ctx.st.vatMode, 'clause', 'حالت روی رکورد ثبت شد');
  eq(ctx.st.vatPct, 10, 'درصد روی رکورد ثبت شد');
  eq(w.document.querySelectorAll('#offVatChoiceBox').length, 0, 'دیالوگ بسته شد');
  eq(w.ptfVatRowIndex(ctx.st.items), -1, 'ردیف خودکاری وجود ندارد');
});

test('۷-ج) حالت «ردیف جداگانه»: ردیف ۱۰٪ در انتهای اقلام + حذف بند متنی', () => {
  const ctx = envWith([Object.assign({}, GOODS)], { vatMode: 'clause', terms: [] });
  /* ابتدا حالت بند متنی را واقعاً اعمال می‌کنیم تا «حذف بند» سنجیده شود */
  pickVatClause(ctx);
  ctx.w.offVatApply('clause');
  eq(ctx.st.terms.length, 1, 'بند متنی درج شد');
  /* سپس کاربر حالت ردیف را انتخاب می‌کند */
  pickVatClause(ctx);
  ok(ctx.w.offVatApply('row'), 'اجرا شد');
  eq(ctx.st.items.length, 2, 'یک ردیف اضافه شد');
  const row = ctx.st.items[1];
  eq(row.name, 'VAT – Value Added Tax (10%)', 'نام استاندارد ردیف');
  eq(+row.price, 20000000, 'مبلغ = ۱۰٪ × ۲۰۰٬۰۰۰٬۰۰۰');
  eq(+row.qty, 1, 'تعداد ۱');
  eq(row.unit, 'LS', 'واحد Lump Sum');
  eq(row.vatRow, 1, 'ردیف علامت‌خورده (برای به‌روزرسانی خودکار)');
  eq(row.vatAuto, 1, 'حالت خودکار');
  eq(ctx.st.terms.length, 0, 'بند متنی از شرایط حذف شد');
  eq(ctx.st.vatMode, 'row', 'حالت روی رکورد');
  eq(ctx.st.tcUsed.indexOf(ctx.w.ptfVatClauseIndex()), -1, 'قفل کتابخانه آزاد شد');
  const libOpt = ctx.sel.options[ctx.w.ptfVatClauseIndex()];
  eq(libOpt.disabled, false, 'بند در کتابخانه دوباره قابل انتخاب است');
});

test('۷-د) انتخاب دوبارهٔ حالت ردیف: ردیف تکرار نمی‌شود و مبلغ به‌روز می‌شود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  ok(ctx.st.items[0].price === 100000000, 'ردیف کالا دست‌نخورده');
  ctx.st.items[0].price = 150000000;                 /* قیمت کالا بالا رفت */
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.st.items.length, 2, 'ردیف تکراری ساخته نشد');
  eq(+ctx.st.items[1].price, 30000000, 'مبلغ ۱۰٪ به‌روز شد');
});

test('۷-ه) ضدِ دوباره‌شماری: ۱۰٪ فقط از اقلام غیرِ ارزش افزوده', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.w.ptfVatGoodsTotal(ctx.st.items), 200000000, 'جمع پایه فقط کالا');
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.w.ptfVatGoodsTotal(ctx.st.items), 200000000, 'ردیف VAT در پایهٔ محاسبه نمی‌آید');
  eq(+ctx.st.items[1].price, 20000000, '۱۰٪ روی ۱۰٪ نیفتاد');
});

test('۷-و) گرد کردن: ریال بدون اعشار، ارز با ۲ رقم', () => {
  const irr = envWith([{ name: 'A', qty: 1, unit: 'No', price: 100000123 }]);
  pickVatClause(irr); irr.w.offVatApply('row');
  eq(+irr.st.items[1].price, 10000012, 'ریال → عدد صحیح (۱۰٬۰۰۰٬۰۱۲٫۳ ≈ ۱۰٬۰۰۰٬۰۱۲)');

  const usd = envWith([{ name: 'A', qty: 1, unit: 'No', price: 1234.56 }], { currency: 'USD' });
  pickVatClause(usd); usd.w.offVatApply('row');
  eq(+usd.st.items[1].price, 123.46, 'ارزی → دو رقم اعشار (۱۲۳٫۴۵۶ ≈ ۱۲۳٫۴۶)');
});

test('۷-ز) ویرایش دستی قیمت ردیف VAT ⇒ به‌روزرسانی خودکار خاموش می‌شود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  ctx.w.offUpdItem(1, 'price', '18500000');          /* دستی روی ردیف VAT */
  eq(+ctx.st.items[1].price, 18500000, 'مقدار دستی حفظ شد');
  eq(ctx.st.items[1].vatAuto, 0, 'حالت خودکار خاموش شد');
  ctx.w.offUpdItem(0, 'price', '300000000');         /* تغییر قیمت کالا */
  eq(+ctx.st.items[1].price, 18500000, 'مقدار دستی بازنویسی نشد');
});

test('۷-ح) تغییر قیمت/تعداد کالا ⇒ مبلغ ردیف VAT خودکار به‌روز می‌شود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  ctx.w.offUpdItem(0, 'qty', '4');
  eq(+ctx.st.items[1].price, 40000000, 'تعداد کالا ۲ → ۴ ⇒ VAT ۲۰ → ۴۰ میلیون');
  eq(+ctx.st.items[1].vatAuto, 1, 'همچنان خودکار');
  /* حذف کالا ⇒ پایه صفر می‌شود ولی ردیف VAT می‌ماند (۰) */
  ctx.w.offDelItem(0);
  eq(ctx.st.items.length, 1, 'فقط ردیف VAT ماند');
  eq(+ctx.st.items[0].price, 0, 'مبلغ صفر شد');
});

test('۷-ط) حذف دستی ردیف VAT ⇒ حالت «ردیف» از رکورد پاک می‌شود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.st.vatMode, 'row', 'قبل از حذف');
  ctx.w.offDelItem(1);
  eq(ctx.st.items.length, 1, 'ردیف حذف شد');
  eq(ctx.st.vatMode, undefined, 'vatMode پاک شد');
  eq(ctx.st.vatPct, undefined, 'vatPct پاک شد');
});

test('۷-ی) سوئیچ ردیف → بند متنی: ردیف خودکار حذف می‌شود (بدون دوباره‌شماری)', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.st.items.length, 2, 'ردیف ساخته شد');
  pickVatClause(ctx); ctx.w.offVatApply('clause');
  eq(ctx.st.items.length, 1, 'ردیف خودکار حذف شد');
  eq(ctx.st.terms.length, 1, 'بند متنی اضافه شد');
  eq(ctx.st.vatMode, 'clause', 'حالت عوض شد');
});

test('۷-ک) ردیف‌های خالی انتهایی قبل از افزودن پاک می‌شوند (VAT ته جدول)', () => {
  const ctx = envWith([
    Object.assign({}, GOODS),
    { name: '', desc: '', model: '', qty: 1, unit: 'NO', price: 0 }
  ]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.st.items.length, 2, 'ردیف خالی حذف شد');
  eq(ctx.w.ptfVatRowIndex(ctx.st.items), 1, 'ردیف VAT آخرین ردیف است');
});

test('۷-ل) حذف بند به روش ✕ و بازگشت به حالت ردیف: قفل کتابخانه درست مدیریت می‌شود', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('clause');
  const idx = ctx.w.ptfVatClauseIndex();
  eq(ctx.st.tcUsed.indexOf(idx) > -1, true, 'پس از درج، بند قفل است');
  ctx.w.offDelTerm(0);                                 /* کاربر خودش ✕ زد */
  eq(ctx.st.tcUsed.indexOf(idx), -1, 'قفل آزاد شد');
  pickVatClause(ctx); ctx.w.offVatApply('row');
  eq(ctx.w.ptfVatRowIndex(ctx.st.items), 1, 'ردیف ساخته شد');
  eq(ctx.st.terms.length, 0, 'بند متنی وجود ندارد');
});

test('۷-م) مبلغ VAT در حاشیهٔ سود و در «به حروف» سند درست رفتار می‌کند', () => {
  const ctx = envWith([
    { name: 'Pump', qty: 2, unit: 'No', price: 100000000, refPrice: 80000000 }
  ]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  const m = ctx.w.ptfOfferOverallMargin(ctx.st);
  eq(m.marginPct, 25, 'حاشیه فقط روی کالا (۲۵٪) — ردیف VAT کنار گذاشته شد');
  eq(m.coverage, 1, 'یک قلم دارای نرخ مرجع');
  eq(m.totalItems, 2, 'ردیف VAT در مخرج شمارش می‌شود');
  eq(m.sellTotal, 200000000, 'فروش محاسبه‌شده شامل VAT نیست');
});

test('۷-ن) سند چاپی: ردیف VAT + Grand Total شامل ۱۰٪ (اجرای واقعی موتور سند)', () => {
  const ctx = envWith([Object.assign({}, GOODS)]);
  pickVatClause(ctx); ctx.w.offVatApply('row');
  let html = '';
  ctx.w.ptfPreviewPrintableDoc = function (t, h) { html = h; };
  const o = Object.assign({}, ctx.st, {
    printAs: 'CO', dateEn: '2026-12-07', validUntil: '2026-12-20',
    buyerCd: 'C1', buyerCo: 'Test Co', sellerContact: 'Sales'
  });
  ctx.w.offerPrintTpl(o, 'letterhead', true);
  ok(html.length > 1000, 'سند ساخته شد');
  contains(html, 'Value Added Tax', 'ردیف ارزش افزوده روی سند');
  contains(html, '220,000,000', 'جمع کل شامل VAT');
  contains(html, 'Two Hundred Twenty Million', 'مبلغ به حروف شامل VAT');
  notContains(html, '10% VAT will be added', 'بند متنیِ قدیمی روی سند نیست');
});

module.exports = {};
