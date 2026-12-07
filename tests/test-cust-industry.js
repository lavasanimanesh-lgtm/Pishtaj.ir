/* تست‌های گام ۱ — صنعت «سایر» + فیلد متنی (crm/offers.js — v34.39.70 CUST-IND-OTHER) */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { test, eq, ok, contains, notContains } = require('./lib/assert');

function boot(data) {
  const env = createEnv({ data: data || {} });
  env.load('crm/offers.js');
  return env;
}

test('۱-الف) مودال مشتری جدید: ۷ گزینه صنعت + فیلد متنی «سایر» تعریف شده', () => {
  const env = boot();
  env.window.showCustModal();
  const sel = env.$('#nC2Ind');
  ok(sel, '#nC2Ind وجود دارد');
  eq(sel.options.length, 7, 'تعداد گزینه‌های صنعت');
  eq(Array.from(sel.options).map((o) => o.value).join('|'),
    'نفت و گاز|پتروشیمی|نیروگاه|فولاد|سیمان|آب|سایر', 'مقادیر گزینه‌ها');
  ok(env.$('#nC2IndOther'), 'فیلد متنی #nC2IndOther ساخته شده');
  eq(env.$('#nC2IndOtherFld').style.display, 'none', 'فیلد متنی در حالت پیش‌فرض پنهان است');
  eq(sel.getAttribute('onchange'), 'ptfIndOtherToggle()', 'رویداد onchange به toggle وصل است');
});

test('۱-ب) انتخاب «سایر» فیلد متنی را باز می‌کند و تغییر به صنعت دیگر می‌بندد', () => {
  const env = boot();
  env.window.showCustModal();
  const sel = env.$('#nC2Ind');
  sel.value = 'سایر';
  env.window.ptfIndOtherToggle();
  eq(env.$('#nC2IndOtherFld').style.display, '', 'بعد از انتخاب سایر، فیلد باز است');
  sel.value = 'فولاد';
  env.window.ptfIndOtherToggle();
  eq(env.$('#nC2IndOtherFld').style.display, 'none', 'بعد از تغییر صنعت، فیلد بسته است');
});

test('۱-ج) ذخیره با «سایر» و متن خالی مسدود می‌شود (رکوردی ثبت نمی‌شود)', () => {
  const env = boot();
  env.window.showCustModal();
  env.$('#nC2Comp').value = 'شرکت آزمایشی';
  env.$('#nC2Ind').value = 'سایر';
  env.$('#nC2IndOther').value = '   ';
  env.window.saveCust2(null);
  eq(env.store.ptf_crm_customers.length, 0, 'مشتری ذخیره نشده');
  eq(env.calls.alerts.length, 1, 'یک پیام اعتبارسنجی داده شده');
  contains(env.calls.alerts[0], 'سایر', 'پیام خطا به «سایر» اشاره دارد');
});

test('۱-د) ذخیره با «سایر» + متن: ind و indOther درست ثبت می‌شوند', () => {
  const env = boot();
  env.window.showCustModal();
  env.$('#nC2Comp').value = 'داروسازی نمونه';
  env.$('#nC2Ind').value = 'سایر';
  env.$('#nC2IndOther').value = '  داروسازی  ';
  env.window.saveCust2(null);
  const c = env.store.ptf_crm_customers[0];
  ok(c, 'مشتری ذخیره شد');
  eq(c.ind, 'سایر', 'ind = سایر (گروه پایدار برای گزارش)');
  eq(c.indOther, 'داروسازی', 'indOther = متن تمیزشدهٔ کاربر');
  ok(c.updatedAtISO, 'مهر updatedAtISO برای سینک زده شد');
  ok(env.calls.saves.some((s) => s.key === 'ptf_crm_customers'), 'از مسیر ذخیره‌سازی استاندارد رد شد');
});

test('۱-ه) نرمال‌سازی: ي/ك عربی و نیم‌فاصله به ی/ک و فاصله تبدیل می‌شوند', () => {
  const env = boot();
  eq(env.window.ptfIndNorm('نفت و گاز'), 'نفت و گاز', 'مقدار استاندارد دست‌نخورده');
  eq(env.window.ptfIndNorm('  صنايع  غذايي '), 'صنایع غذایی', 'ي/ك عربی نرمال شد');
  eq(env.window.ptfIndNorm('نیروگاه\u200Cها'), 'نیروگاه ها', 'نیم‌فاصله به فاصله');
  ok(env.window.ptfIndIsOther('سایر'), 'سایر تشخیص داده می‌شود');
  ok(env.window.ptfIndIsOther(' سایر '), 'فاصلهٔ اضافه با trim عادی می‌شود');
  ok(env.window.ptfIndIsListed('فولاد'), 'فولاد در فهرست است');
  ok(!env.window.ptfIndIsListed('داروسازی'), 'داروسازی در فهرست نیست');
});

test('۱-و) ویرایش رکورد «سایر»: سلکت و متن از رکورد پر می‌شوند و فیلد باز است', () => {
  const env = boot({ ptf_crm_customers: [{ cd: 'CUST-1', co: 'داروسازی نمونه', kind: 'حقوقی', ind: 'سایر', indOther: 'داروسازی', people: [] }] });
  env.window.showCustModal('CUST-1');
  eq(env.$('#nC2Ind').value, 'سایر', 'سلکت روی سایر');
  eq(env.$('#nC2IndOther').value, 'داروسازی', 'متن قبلی پر شده');
  eq(env.$('#nC2IndOtherFld').style.display, '', 'فیلد متنی در ویرایش باز است');
});

test('۱-ز) تغییر صنعت از «سایر» به استاندارد: متن کهنه پاک می‌شود', () => {
  const env = boot({ ptf_crm_customers: [{ cd: 'CUST-1', co: 'داروسازی نمونه', kind: 'حقوقی', ind: 'سایر', indOther: 'داروسازی', people: [] }] });
  env.window.showCustModal('CUST-1');
  env.$('#nC2Ind').value = 'فولاد';
  env.$('#nC2IndOther').value = 'داروسازی'; /* کاربر فیلد پنهان را دست نزده/متن مانده */
  env.window.saveCust2('CUST-1');
  const c = env.store.ptf_crm_customers[0];
  eq(c.ind, 'فولاد', 'صنعت جدید ذخیره شد');
  eq(c.indOther, '', 'متن سایر پاک شد (داده کهنه نمی‌ماند)');
});

test('۱-ح) رکورد میراثی با صنعت آزاد (اکسل/AI): گزینهٔ پویا و بدون بازنویسی بی‌صدا', () => {
  const env = boot({ ptf_crm_customers: [{ cd: 'CUST-2', co: 'نساجی البرز', kind: 'حقوقی', ind: 'نساجی', people: [] }] });
  env.window.showCustModal('CUST-2');
  const sel = env.$('#nC2Ind');
  eq(sel.value, 'نساجی', 'سلکت مقدار واقعی رکورد را نشان می‌دهد (قبلاً گزینهٔ اول = نفت و گاز)');
  contains(env.$('#nC2IndOtherFld').style.display, 'none', 'فیلد متنی بسته است');
  env.window.saveCust2('CUST-2');
  eq(env.store.ptf_crm_customers[0].ind, 'نساجی', 'صنعت رکورد در ذخیرهٔ بدون تغییر حفظ شد');
});

test('۱-ط) برچسب نمایشی: ترکیب «سایر — متن» و حفظ مقادیر قدیمی', () => {
  const env = boot();
  eq(env.window.ptfIndLabel({ ind: 'سایر', indOther: 'داروسازی' }), 'سایر — داروسازی');
  eq(env.window.ptfIndLabel({ ind: 'سایر' }), 'سایر');
  eq(env.window.ptfIndLabel({ ind: 'فولاد', indOther: 'باید نادیده برود' }), 'فولاد');
  eq(env.window.ptfIndLabel({ ind: 'نساجی' }), 'نساجی');
  eq(env.window.ptfIndLabel({ indOther: 'فقط متن' }), 'فقط متن');
  eq(env.window.ptfIndLabel({}), '');
});

test('۱-ی) جستجو با متن «سایر» مشتری را پیدا می‌کند', () => {
  const env = boot({ ptf_crm_customers: [
    { cd: 'C-1', co: 'الف', kind: 'حقوقی', ind: 'سایر', indOther: 'داروسازی' },
    { cd: 'C-2', co: 'ب', kind: 'حقوقی', ind: 'فولاد' }
  ] });
  ok(env.window.entityMatches(env.store.ptf_crm_customers[0], 'داروسازی'), 'جستجو با متن سایر');
  ok(env.window.entityMatches(env.store.ptf_crm_customers[0], 'سایر'), 'جستجو با برچسب سایر');
  ok(!env.window.entityMatches(env.store.ptf_crm_customers[1], 'داروسازی'), 'رکورد نامرتبط پیدا نشد');
});

test('۱-ک) فهرست مشتریان برچسب کامل را نشان می‌دهد و کارت مشاهده صنعت دارد', () => {
  const env = boot({ ptf_crm_customers: [{ cd: 'CUST-3', co: 'داروسازی نمونه', kind: 'حقوقی', ind: 'سایر', indOther: 'داروسازی', people: [] }] });
  env.window.renderCustomers();
  const html = env.$('#cTb').innerHTML;
  contains(html, 'سایر — داروسازی', 'ستون صنعت در فهرست');
  env.window.showEntityCard('ptf_crm_customers', 'CUST-3');
  const card = env.lastPanel();
  ok(card, 'کارت ساخته شد');
  contains(card.innerHTML, '🏭 صنعت', 'خط صنعت در کارت مشاهده');
  contains(card.innerHTML, 'سایر — داروسازی', 'مقدار صنعت در کارت');
});

module.exports = { boot };
