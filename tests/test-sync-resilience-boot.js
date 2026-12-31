/* گام ۹ (بوت کامل) — v34.39.78 (SYNC-RESILIENCE-001)
   چرا لازم است: tester724 فقط «وجود و ساختار» کد را می‌سنجد. دو ادعای اصلی این
   نسخه — «تایم‌اوت واقعاً درخواستِ بی‌پاسخ را قطع می‌کند» و «نگهبان قفل واقعاً
   قفلِ گیرکرده را آزاد می‌کند» — تنها با اجرای همان اپ (همان ترتیب اسکریپت‌های
   index.html) و شبکهٔ کنترل‌شده اثبات می‌شوند.

   این آزمون: crm/index.html را با jsdom و یک سرور محلی بالا می‌آورد، پاسخ
   data_pull را کنترل می‌کند و رفتار واقعی sync.js را می‌سنجد. */
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const { test, ok, eq } = require('./lib/assert');

const CHILD = path.join(__dirname, 'lib', 'sync-boot-child.js');
const AUTH_CHILD = path.join(__dirname, 'lib', 'sync-auth-boot-child.js');

function runChild(child) {
  let out = '';
  try {
    out = execFileSync(process.execPath, [child], { encoding: 'utf8', timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    out = String((e && e.stdout) || '') || '';
    const line0 = out.trim().split('\n').filter((l) => l.trim().charAt(0) === '{').pop();
    if (!line0) throw new Error('سناریوی بوت اجرا نشد: ' + ((e && e.message) || e));
    return JSON.parse(line0);
  }
  const line = out.trim().split('\n').filter((l) => l.trim().charAt(0) === '{').pop();
  if (!line) throw new Error('خروجی بوت قابل خواندن نبود: ' + out.slice(0, 300));
  return JSON.parse(line);
}

function runBoot() { return runChild(CHILD); }
function runAuthBoot() { return runChild(AUTH_CHILD); }

test('۹-الف) تایم‌اوت، نگهبان قفل و کورسور در بوت واقعی اپ (شبکهٔ کنترل‌شده)', () => {
  const res = runBoot();
  const bad = (res.checks || []).filter((c) => !c.ok);
  ok(res.ok && !bad.length, 'بررسی‌های ناموفق: ' + JSON.stringify(bad) + (res.error ? ' | خطا: ' + res.error : ''));

  const has = (name) => (res.checks || []).some((c) => c.name === name && c.ok);
  const get = (name) => (res.checks || []).filter((c) => c.name === name)[0] || {};

  /* هستهٔ تاب‌آوری در همان ترتیب واقعی index.html قبل از sync.js بارگذاری شده است */
  ok(has('resilience core loaded in real page order'), 'sync-resilience.js در صفحهٔ واقعی بارگذاری شد');
  ok(has('watchdog + retry bootstrap exposed'), 'نگهبان قفل و «تلاش مجدد» در دسترس UI هستند');

  /* کورسور جلو‌زده (۹۹۹ در برابر rev=3 سرور) در بوت واقعی اصلاح می‌شود */
  ok(has('cursor chaser repaired (999 → server rev)'), 'کورسور جلو‌زده اصلاح شد: ' + get('cursor chaser repaired (999 → server rev)').detail);

  /* «تلاش مجدد» حکم واقعی می‌دهد (باگ قبلی: false همیشگی) */
  ok(has('sync bootstrap completed in real page'), 'بوت سینک در صفحهٔ واقعی کامل شد: ' + get('sync bootstrap completed in real page').detail);
  ok(has('retry verdict = ready when bootstrapped'), 'حکم آمادگی «ready» است: ' + get('retry verdict = ready when bootstrapped').detail);
  ok(has('retry verdict is always a real verdict (never false)'), '«تلاش مجدد» هرگز «هیچ» برنمی‌گرداند');

  /* تایم‌اوت واقعی: سرور پاسخ نمی‌دهد ⇒ درخواست قطع و قفل آزاد می‌شود */
  ok(has('pull timeout aborts the request'), 'درخواستِ بی‌پاسخ قطع شد: ' + get('pull timeout aborts the request').detail);
  ok(has('lock released after timeout'), 'قفل پس از تایم‌اوت آزاد شد');
  ok(!get('pull timeout aborts the request').detail || get('pull timeout aborts the request').detail.indexOf('timeout') > -1, 'علت دقیقاً timeout است، نه network');

  /* نگهبان قفل: بدون reload و بدون پاک‌کردن دادهٔ محلی */
  ok(has('latch watchdog frees a stuck request'), 'نگهبان قفل درخواستِ گیرکرده را آزاد کرد');
  ok(has('watchdog keeps local data (no dirty loss)'), 'آزادسازی قفل هیچ کلید dirty را پاک نکرد');
  ok(has('watchdog counted in diagnostics'), 'تعداد آزادسازی‌ها در تشخیص ثبت شد');

  /* کلاس‌بندی پاسخ در همان صفحه (نه فقط در محیط تست) */
  const cls = get('classifier wired into real page');
  ok(cls.ok && String(cls.detail).indexOf('empty_array_shield') > -1, 'کلاس‌بندی «رد بی‌ضرر» در صفحهٔ واقعی');
});

test('۹-ب) نشست بدون توکن، readiness کاذب و retry ناموفق نمی‌سازد', () => {
  const res = runAuthBoot();
  ok(res.ok, 'bootstrapped/snapshotReady باید پس از شکست auth false بمانند: ' + JSON.stringify(res));
  eq(res.bootstrapped, false, 'bootstrapped در شکست auth');
  eq(res.snapshotReady, false, 'snapshotReady در شکست auth');
  ok(res.bootstrapAttempt > 0, ' retry شکست auth ثبت و برنامه‌ریزی شده است');
});

module.exports = {};
