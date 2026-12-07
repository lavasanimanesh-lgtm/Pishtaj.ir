/* گام ۷ (بوت کامل) — v34.39.73
   درسِ v34.39.72: سوئیتِ قبلی فقط ۳ فایل را لود می‌کرد و تداخل نامِ سراسری با
   official-invoice-v2.js دیده نمی‌شد؛ در اپ واقعی همهٔ جمع‌های ارزش افزوده صفر بود.
   این آزمون، خودِ crm/index.html را با **همان ترتیب اسکریپت‌ها** (از طریق یک سرور
   محلی و jsdom) بوت می‌کند و سناریوی کاربر را اجرا می‌کند. */
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const { test, ok, eq } = require('./lib/assert');

const CHILD = path.join(__dirname, 'lib', 'offer-boot-child.js');

function runBoot() {
  let out = '';
  try {
    out = execFileSync(process.execPath, [CHILD], { encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    out = String((e && e.stdout) || '') || '';
    const line0 = out.trim().split('\n').filter((l) => l.trim().charAt(0) === '{').pop();
    if (!line0) throw new Error('بوت اپ اجرا نشد: ' + ((e && e.message) || e));
    return JSON.parse(line0);
  }
  const line = out.trim().split('\n').filter((l) => l.trim().charAt(0) === '{').pop();
  if (!line) throw new Error('خروجی بوت قابل خواندن نبود: ' + out.slice(0, 300));
  return JSON.parse(line);
}

test('۷-ع) بوت کامل اپ با ترتیب واقعی index.html: ارزش افزوده غیرِصفر و فاکتور رسمی سالم', () => {
  const res = runBoot();
  const bad = (res.checks || []).filter((c) => !c.ok);
  ok(res.ok && !bad.length, 'بررسی‌های ناموفق: ' + JSON.stringify(bad) + (res.error ? ' | خطا: ' + res.error : ''));

  /* ادعاهای کلیدی به‌صورت جداگانه، تا شکست دقیقاً بگوید کدام لایه خراب است */
  const has = (name) => (res.checks || []).some((c) => c.name === name && c.ok);
  ok(has('app booted'), 'اپ بالا آمد');
  ok(has('invoice ptfVatCalc(base,pct) intact'), 'ماشین‌حساب فاکتور رسمی دست‌نخورده');
  ok(has('offer helper is namespaced'), 'هلپرهای پیشنهاد نام اختصاصی دارند');
  ok(has('choice dialog opened'), 'دیالوگ انتخاب حالت باز شد');
  ok(has('grand total'), 'GRAND TOTAL درست');
  ok(has('vat row not zero'), 'ردیف VAT صفر نیست');
  ok(has('total incl vat'), 'جمع کل با ۱۰٪ درست');
  ok(has('live update vat'), 'به‌روزرسانی زندهٔ ارزش افزوده');
  ok(has('print vat row'), 'ردیف ارزش افزوده روی سند چاپی');
  ok(has('print total incl vat'), 'جمع کل با ۱۰٪ روی سند چاپی');

  const vat = (res.checks || []).filter((c) => c.name === 'vat row not zero')[0];
  eq(vat && vat.detail, '20,000,000', 'مبلغ ۱۰٪ در بوت واقعی');
});

module.exports = {};
