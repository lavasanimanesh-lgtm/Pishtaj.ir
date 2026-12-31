#!/usr/bin/env node
/* اجرای همهٔ تست‌های CRM — node tests/run-all.js */
'use strict';
const { summary } = require('./lib/assert');
const ALL = [
  'test-index-health',      // گیت: نحو JS درون‌خطی + نسخهٔ اسکریپت‌ها + شناسه‌های صنعت
  'test-php-syntax',        // گیت: نحو PHP + قرارداد موتور سروری «خارج از حوزه»
  'test-hardening-contracts', // قراردادهای منبع رفع‌های امنیتی P0/P1
  'test-knowledge-guide',   // قرارداد HTML، لینک‌ها و SEO راهنمای پایپینگ
  'test-cust-industry',     // گام ۱: مودال مشتری (سایر + متن)
  'test-index-industry',    // گام ۲: مسیر قدیمی index.html + اکسل + سورت
  'test-leads-industry',    // گام ۳: سرنخ‌ها
  'test-ind-consumers',     // گام ۴: خلاصه/ادغام/خروجی/کارت ویزیت
  'test-rfq-scope',         // گام ۵: هستهٔ وضعیت خارج از حوزه
  'test-rfq-ui',            // گام ۶: مسیرهای کاربری (ویرایش/مشاهده/کانبان/خروجی)
  'test-offer-vat',         // گام ۷: بند ارزش افزوده ۱۰٪ — بند متنی یا ردیف جداگانه
  'test-offer-vat-boot',    // گام ۷ (بوت کامل): ترتیب واقعی اسکریپت‌ها — تداخل نام سراسری
  'test-offer-freight',     // گام ۸: هزینهٔ حمل (Shipping & Handling) + بند ارز سند
  'test-sync-resilience-boot' // گام ۹ (v34.39.78): تاب‌آوری سینک در بوت واقعی — تایم‌اوت/نگهبان قفل/کورسور
];
const suites = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
let loadFailures = 0;

console.log('PTF CRM — تست‌های گام‌به‌گام\n');
suites.forEach((s) => {
  console.log('• ' + s);
  try { require('./' + s); } catch (e) {
    loadFailures++;
    console.error('  ❌ بارگذاری سوئیت شکست خورد: ' + (e && e.stack || e));
  }
});
const bad = summary();
if (loadFailures) console.error('  ❌ ' + loadFailures + ' سوئیت بدون اجرا/بارگذاری ناموفق');
process.exit(bad || loadFailures ? 1 : 0);
