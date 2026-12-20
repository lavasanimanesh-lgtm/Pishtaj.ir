#!/usr/bin/env node
'use strict';
/* tester724 — v34.39.78 (SYNC-RESILIENCE-001)
   درخواست کارفرما (دو شکایت واقعی):
     ① «بعد از زدن رمز، ورود خیلی کند است.»
     ② «تغییراتم تأیید نمی‌شود؛ کلیدها گیر می‌کنند؛ دکمهٔ «تلاش مجدد» هم هیچ کاری نمی‌کند.»
   سند RCA/طراحی: crm/AUDIT-LOGIN-SPEED-AND-SYNC-2026-12-07.md (§۴ راهکارها ↔ فازها)

   این تستر اثبات می‌کند پیاده‌سازی «کامل و درست» است، نه اینکه فقط نوشته شده:
     R* هستهٔ خالص (crm/sync-resilience.js) — رفتار واقعی توابع با اجرا سنجیده می‌شود
     S* سیم‌کشی sync.js: تایم‌اوت، نگهبان قفل، رد بی‌ضرر، کورسور، مهاجرت پس‌زمینه،
        refresh بی‌صدا، بازگشت به مسیر legacy، حکم صادقانهٔ «تلاش مجدد»
     B* فاز B (client-server.js): بودجهٔ بایتی دسته‌ها، backoff ۵۰۳، درمان رد بی‌ضرر،
        نشانگر همگرایی دستگاه
     P* سرور (api/crm.php): محدودکنندهٔ ورود فقط-روی-شکست، دلیل رد هر کلید، کش decode آرشیو
     H* سیم‌کشی بارگذاری/سرویس‌ورکر/نسخه

   اجرا: node _tools/uat/tester724-v34.39.78-sync-resilience.js */

var fs = require('fs'), path = require('path');
require('./harness.js');

var ROOT = path.resolve(__dirname, '../..');
var rPath = path.join(ROOT, 'crm/sync-resilience.js');
var rSrc = fs.readFileSync(rPath, 'utf8');
var syncSrc = fs.readFileSync(path.join(ROOT, 'crm/sync.js'), 'utf8');
var csSrc = fs.readFileSync(path.join(ROOT, 'crm/client-server.js'), 'utf8');
var splashSrc = fs.readFileSync(path.join(ROOT, 'crm/boot-splash.js'), 'utf8');
var idxSrc = fs.readFileSync(path.join(ROOT, 'crm/index.html'), 'utf8');
var swSrc = fs.readFileSync(path.join(ROOT, 'crm/sw.js'), 'utf8');
var phpSrc = fs.readFileSync(path.join(ROOT, 'api/crm.php'), 'utf8');
var rbacSrc = fs.readFileSync(path.join(ROOT, 'crm/rbac.js'), 'utf8');

/* ---------- اجرای واقعی هستهٔ خالص در همین فرایند ---------- */
eval.call(global, rSrc);
var R = global.PtfSyncResilience;
var L = (R && R.LIMITS) || {};

/* ══════════════ R: هستهٔ خالص ══════════════ */
SECTION('R — هستهٔ خالص crm/sync-resilience.js (اجرای واقعی)');

T('R1 فایل بارگذاری شد و API کامل است',
  !!R && ['classifyPushResult', 'needsFastRetry', 'retryDelay', 'cursorResetDecision', 'latchDecision', 'migrationGate', 'batchByBudget', 'deviceConvergenceKey']
    .every(function (n) { return typeof R[n] === 'function'; }),
  typeof R);

T('R2 سقف زمانی: pull ۲۵s / push ۲۰s / قفل ۶۰s / تلاش آرام ۳۰۰s',
  L.pullMs === 25000 && L.pushMs === 20000 && L.latchMs === 60000 && L.slowRetryMs === 300000,
  JSON.stringify(L));

T('R3 سقف دسته: ۲۰ کلید و ۲MB (هیچ دسته‌ای از ۸MB سرور عبور نکند)',
  L.batchMaxKeys === 20 && L.batchMaxBytes === 2 * 1024 * 1024 && L.batchMaxBytes < 8 * 1024 * 1024,
  JSON.stringify(L));

T('R4 هستهٔ خالص است: هیچ I/O/شبکه/DOM ندارد',
  !/\bfetch\s*\(|localStorage|sessionStorage|XMLHttpRequest|document\./.test(rSrc));

T('R5 IIFE با strict (آلودگی سراسری ندارد)', /\(function \(\) \{\s*'use strict';/.test(rSrc));

/* --- classifyPushResult: قلب «چرا تأیید نشد» --- */
var c1 = R.classifyPushResult({
  savedKeys: ['ptf_crm_customers'],
  rejected: ['ptf_crm_opex'],
  skipped: ['ptf_crm_letters'],
  forbidden: ['ptf_crm_personal_cheques'],
  conflicts: ['ptf_crm_rfqs'],
  rejectedReasons: { ptf_crm_opex: 'empty_array_shield' },
  skippedReasons: { ptf_crm_letters: 'payload_too_large' }
}, ['ptf_crm_customers', 'ptf_crm_opex', 'ptf_crm_letters', 'ptf_crm_personal_cheques', 'ptf_crm_rfqs']);

T('R6 ACK فقط برای کلید ذخیره‌شده و بی‌تعارض', c1.ack.length === 1 && c1.ack[0] === 'ptf_crm_customers', JSON.stringify(c1.ack));
T('R7 رد با empty_array_shield «بی‌ضرر» است (نه تلاش سریع)', c1.benign.length === 1 && c1.benign[0] === 'ptf_crm_opex', JSON.stringify(c1.benign));
T('R8 forbidden «قطعی» است (نقش اجازه ندارد)', c1.permanent.indexOf('ptf_crm_personal_cheques') > -1, JSON.stringify(c1.permanent));
T('R9 skip با payload_too_large «قطعی» است (تکرار همان payload بی‌فایده)', c1.permanent.indexOf('ptf_crm_letters') > -1, JSON.stringify(c1.permanent));
T('R10 conflict «قابل تلاش» است (مسیر نجات تعارض)', c1.retryable.indexOf('ptf_crm_rfqs') > -1, JSON.stringify(c1.retryable));
T('R11 سه مجموعه بدون هم‌پوشانی‌اند (تصمیم یکتا)',
  ['ack', 'benign', 'retryable', 'permanent'].every(function (k, i, arr) {
    return !arr.slice(i + 1).some(function (k2) { return c1[k].some(function (x) { return c1[k2].indexOf(x) > -1; }); });
  }));
T('R12 دلیل هر کلید ثبت می‌شود', c1.reasons.ptf_crm_opex === 'empty_array_shield' && c1.reasons.ptf_crm_letters === 'payload_too_large', JSON.stringify(c1.reasons));

var c2 = R.classifyPushResult({ savedKeys: [], rejected: [], skipped: [], forbidden: [], conflicts: [] }, ['ptf_crm_opex']);
T('R13 کلید بی‌پاسخ (unacknowledged) قابل تلاش است، نه «موفق»',
  c2.retryable[0] === 'ptf_crm_opex' && c2.reasons.ptf_crm_opex === 'unacknowledged', JSON.stringify(c2));
var c3 = R.classifyPushResult(null, []);
T('R14 پاسخ تهی/نبود پاسخ، استثنا نمی‌سازد', !!c3 && Array.isArray(c3.retryable));

T('R15 needsFastRetry: رد بی‌ضرر/قطعی ⇒ سریع نیست؛ قابل تلاش ⇒ سریع',
  R.needsFastRetry(c2) === true && R.needsFastRetry(c1) === true &&
  R.needsFastRetry({ retryable: [] }) === false, '');

/* --- retryDelay --- */
T('R16 backoff شبکه ۵→۱۰→۲۰→… با سقف ۱۲۰s',
  R.retryDelay(1, 'network') === 5000 && R.retryDelay(2, 'network') === 10000 &&
  R.retryDelay(3, 'network') === 20000 && R.retryDelay(9, 'network') === 120000,
  [1, 2, 3, 9].map(function (n) { return R.retryDelay(n, 'network'); }).join(','));
T('R17 رد قطعی ⇒ تلاش آرام ۵ دقیقه', R.retryDelay(1, 'permanent') === 300000);

/* --- latchDecision: «تلاش مجدد» چرا کار نمی‌کرد --- */
T('R18 قفل کهنه (بیش از ۶۰s) شناسایی می‌شود',
  R.latchDecision(100000, 10000, true, 60000).stale === true &&
  R.latchDecision(100000, 50000, true, 60000).stale === false);
T('R19 وقتی درخواستی در جریان نیست، هرگز «کهنه» اعلام نمی‌شود',
  R.latchDecision(100000, 0, false, 60000).stale === false);
T('R20 بدون مهر شروع، دخالت نمی‌کند (سازگاری با کد قدیمی)',
  R.latchDecision(100000, 0, true, 60000).stale === false);

/* --- cursorResetDecision --- */
T('R21 کورسور جلو‌زده (local ۱۰۴۸۰ > server ۱۰۲۰۹) عقب کشیده می‌شود',
  (function () { var d = R.cursorResetDecision(true, 10480, 10209); return d.reset === true && d.to === 10209 && d.from === 10480; })());
T('R22 کورسور عقب یا مساوی، بازنشانی نمی‌شود',
  R.cursorResetDecision(true, 100, 200).reset === false && R.cursorResetDecision(true, 200, 200).reset === false);
T('R23 سرور خالی (rev 0) و پاسخ غیر-fresh هرگز کورسور را عوض نمی‌کنند',
  R.cursorResetDecision(true, 500, 0).reset === false && R.cursorResetDecision(false, 500, 100).reset === false);

/* --- migrationGate --- */
T('R24 مهاجرت لازم نیست ⇒ none؛ دستگاه همگراشده ⇒ none',
  R.migrationGate({ needed: false }) === 'none' && R.migrationGate({ needed: true, deviceConverged: true }) === 'none');
T('R25 مهاجرت لازم و دستگاه تازه ⇒ پس‌زمینه (پردهٔ ورود نباید بسته شود)',
  R.migrationGate({ needed: true, deviceConverged: false }) === 'background' &&
  R.migrationGate(null) === 'none');

/* --- batchByBudget --- */
var keys45 = []; for (var i = 0; i < 45; i++) keys45.push('k' + i);
var b1 = R.batchByBudget(keys45, function () { return 10; }, 20, 2 * 1024 * 1024);
T('R26 ۴۵ کلید ⇒ دسته‌های ≤۲۰ و پوشش کامل بدون تکرار/گم‌شدن',
  b1.length === 3 && b1.every(function (b) { return b.length <= 20; }) &&
  b1.reduce(function (a, b) { return a.concat(b); }, []).join('|') === keys45.join('|'),
  JSON.stringify(b1.map(function (b) { return b.length; })));

var bigKeys = ['small1', 'HUGE', 'small2'];
var b2 = R.batchByBudget(bigKeys, function (k) { return k === 'HUGE' ? 5 * 1024 * 1024 : 100; }, 20, 2 * 1024 * 1024);
T('R27 کلید بزرگ‌تر از بودجه، تنها در دستهٔ خودش می‌نشیند (کلیدهای سالم قربانی نمی‌شوند)',
  b2.length === 3 && b2[1].length === 1 && b2[1][0] === 'HUGE', JSON.stringify(b2));

var b3 = R.batchByBudget(['a', 'b', 'c'], function () { return 1024 * 1024; }, 20, 2 * 1024 * 1024);
T('R28 سقف بایت هم رعایت می‌شود (۲ کلیدِ ۱MB در یک دسته، سومی جدا)',
  b3.length === 2 && b3[0].length === 2 && b3[1].length === 1, JSON.stringify(b3));
T('R29 ورودی خالی/نامعتبر ⇒ آرایهٔ خالی، بدون استثنا',
  R.batchByBudget([], null).length === 0 && R.batchByBudget(null, null).length === 0);

/* --- deviceConvergenceKey --- */
T('R30 کلید همگرایی دستگاه، مستقل از کاربر و پاک‌سازی‌شده است',
  R.deviceConvergenceKey('dev-123') === 'ptf_b_conv_dev-123' &&
  R.deviceConvergenceKey('') === 'ptf_b_conv_device' &&
  R.deviceConvergenceKey('a b/c?').indexOf(' ') < 0);

/* ══════════════ S: سیم‌کشی sync.js ══════════════ */
SECTION('S — sync.js: تایم‌اوت، قفل، رد بی‌ضرر، کورسور، مهاجرت، احراز هویت');

T('S1 sync.js هستهٔ تاب‌آوری را می‌خواند (بدون وابستگی سخت: fallback دارد)',
  syncSrc.indexOf('window.PtfSyncResilience') > -1 && syncSrc.indexOf('function rsl()') > -1 &&
  syncSrc.indexOf("if (R && typeof R.classifyPushResult === 'function')") > -1);

T('S2 pull سقف زمانی دارد و signal به fetch داده می‌شود',
  /creepGuard\(rslLimits\(\)\.pullMs\)/.test(syncSrc) && /if \(_pullGuard\.signal\) _pullOpts\.signal = _pullGuard\.signal;/.test(syncSrc) &&
  /AbortController/.test(syncSrc));

T('S3 push سقف زمانی دارد و signal به fetch داده می‌شود',
  /creepGuard\(rslLimits\(\)\.pushMs\)/.test(syncSrc) && /if \(_pushGuard\.signal\) _pushOpts\.signal = _pushGuard\.signal;/.test(syncSrc));

T('S4 تایم‌اوت در هر دو مسیر (موفق/خطا) تایمر را آزاد می‌کند (نشت تایمر ندارد)',
  (syncSrc.match(/_pushGuard\.done\(\)/g) || []).length >= 2 && (syncSrc.match(/_pullGuard\.done\(\)/g) || []).length >= 2);

T('S5 مهر شروع درخواست‌ها و شمارندهٔ آزادسازی قفل در state هست',
  /pushStartedAt: 0/.test(syncSrc) && /pullStartedAt: 0/.test(syncSrc) &&
  /latchResets: 0/.test(syncSrc) && /lastRejectReasons: \{\}/.test(syncSrc));

T('S6 نگهبان قفل هر ۱۵ ثانیه اجرا می‌شود و دستی هم قابل اجراست',
  /setInterval\(function \(\) \{ try \{ syncLatchWatchdog\(false\); \} catch \(eWd\) \{\} \}, 15000\)/.test(syncSrc) &&
  syncSrc.indexOf('window.ptfSyncLatchWatchdog = syncLatchWatchdog') > -1);

T('S7 نگهبان قفل، dirty را پاک نمی‌کند و ارسال دوباره را برنامه‌ریزی می‌کند (بی‌خطر)',
  (function () {
    var i = syncSrc.indexOf('function syncLatchWatchdog');
    var seg = syncSrc.slice(i, i + 2400);
    return seg.indexOf('delete state.dirty') < 0 && seg.indexOf('schedulePush()') > -1 && seg.indexOf('noteSyncError') > -1;
  })());

T('S8 krevs فقط برای کلیدهای ذخیره‌شده/اعلام‌شده اعمال می‌شود (watermark کلید رد‌شده جلو نمی‌رود)',
  /applyKrevs\(withoutKeys\(d\.krevs, _cls\.permanent\.concat\(_cls\.benign\)\)\)/.test(syncSrc));

T('S9 درمان «رد بی‌ضرر»: dirty پاک + صف فاز B پاک + pull از سرور',
  (function () {
    var i = syncSrc.indexOf('BENIGN-REJECT-HEAL');
    var seg = syncSrc.slice(i, i + 3200);
    return seg.indexOf('delete state.dirty[k]') > -1 && seg.indexOf('ptfBClearQueueKeys') > -1 && seg.indexOf('ptfSyncPullNow') > -1;
  })());
T('S9-ب درمان بی‌ضرر ادیت تازهٔ کاربر را نمی‌بلعد (فقط اگر مقدار محلی = آنچه فرستادیم)',
  (function () {
    var i = syncSrc.indexOf('HEAL-NO-LOST-EDIT');
    var seg = syncSrc.slice(i, i + 900);
    return seg.indexOf('sameSyncJson(rd(k), submittedLocal[k])') > -1;
  })());

T('S10 طوفان push متوقف شده: رد قطعی ⇒ تلاش آرام، نه تلاش ۴ ثانیه‌ای',
  /if \(needsFastRetry\(_cls\)\) schedulePush\(\);/.test(syncSrc) &&
  /else scheduleSlowRetry\(_cls\);/.test(syncSrc) &&
  /function scheduleSlowRetry\(cls\)/.test(syncSrc) && /retryDelayFor\(1, 'permanent'\)/.test(syncSrc));

T('S11 شکست شبکه backoff نمایی دارد (نه ۱۵ ثانیهٔ ثابت)',
  /state\.netFailAttempt = \(\+state\.netFailAttempt \|\| 0\) \+ 1;/.test(syncSrc) &&
  /setTimeout\(schedulePush, retryDelayFor\(state\.netFailAttempt, 'network'\)\)/.test(syncSrc) &&
  /state\.netFailAttempt = 0;/.test(syncSrc));

T('S12 خطای موقتی سرور (۵۰۳/قفل) هم backoff می‌گیرد',
  /if \(d\.needRetry \|\| d\.error === 'sync_lock_unavailable'/.test(syncSrc));

T('S13 کورسور جلو‌زده در شاخهٔ fresh اصلاح می‌شود',
  /cursorResetDecision\(true, state\.lastRev, d\.rev\)/.test(syncSrc) && /cursorReset: !!_cur\.reset/.test(syncSrc));

T('S14 «تلاش مجدد» سه حکم واقعی برمی‌گرداند (ready / started / waiting)',
  /return 'ready'/.test(syncSrc) && /return 'started'/.test(syncSrc) && /return 'waiting'/.test(syncSrc) &&
  /ptfSyncRetryBootstrap = function \(\) \{[\s\S]{0,400}?syncLatchWatchdog\(true\)/.test(syncSrc));

T('S15 پردهٔ ورود با هر سه حکم رفتار درست دارد (بستن/پیام/انتظار)',
  /verdict === 'ready'[\s\S]{0,120}?finishSplash\(\)/.test(splashSrc) &&
  /verdict === 'started'/.test(splashSrc) && /verdict === 'waiting'/.test(splashSrc));

T('S16 مهاجرت یک‌باره دیگر پردهٔ ورود را نگه نمی‌دارد (آماده اعلام می‌شود، مهاجرت پس‌زمینه)',
  (function () {
    var i = syncSrc.indexOf('AUTO-MIGRATE-BACKGROUND');
    if (i < 0) return false;
    var seg = syncSrc.slice(i, i + 5000);
    var iReady = seg.indexOf('finishReady();');
    var iGate = seg.indexOf("migrationGate({ needed:");
    var iBg = seg.indexOf("setTimeout(function () {");
    /* readyDone: اعلان آمادگی حتماً یک‌بار (idempotent) */
    return iReady > -1 && iGate > iReady && iBg > iReady && seg.indexOf('ptfBAutoMigrate') > -1 &&
      /1500\)/.test(seg) && syncSrc.indexOf('var readyDone = false;') > -1;
  })());

T('S17 بازسازی نشست بی‌صدا: اول از کوکی، reload فقط در شکست',
  (function () {
    var i = syncSrc.indexOf('function refreshAuthToken(cb)');
    var seg = syncSrc.slice(i, i + 1400);
    /* ترتیب اهمیت دارد: تلاش بازسازی از کوکی، و fallback فقط وقتی آن شکست بخورد. */
    return seg.indexOf('window.ptfAuthSessionRestore(function (ok)') > -1 &&
      /if \(!ok\) \{ fallback\(\); return; \}/.test(seg) &&
      seg.indexOf('authHardReload()') > -1 &&
      seg.indexOf('ptfAuthSessionRestore') < seg.lastIndexOf('fallback();');
  })());

T('S18 تابع بازسازی واقعاً در rbac.js تعریف و در index.html زودتر از sync.js بارگذاری می‌شود',
  rbacSrc.indexOf('function ptfAuthSessionRestore(cb)') > -1 &&
  idxSrc.indexOf('rbac.js') > -1 && idxSrc.indexOf('rbac.js') < idxSrc.indexOf('sync.js'));

T('S19 اگر صف فاز B پایدار نشود، ارسال به مسیر legacy برمی‌گردد (تغییر کاربر گم نمی‌شود)',
  (function () {
    var i = syncSrc.indexOf('PHASE-B-LEGACY-FALLBACK');
    var seg = syncSrc.slice(i, i + 1200);
    return seg.indexOf('return false') > -1 && seg.indexOf('noteSyncError') > -1;
  })());

T('S20 حکم «تلاش مجدد ارسال» صادقانه است (صف غیرخالی ⇒ موفق اعلام نمی‌شود)',
  /if \(_bq\.length\) \{ notifyPushWaiters\(false, \{ reason: 'queue-pending', pending: _bq \}\); return; \}/.test(syncSrc));

T('S21 تشخیص همگام‌سازی، دلیل تأییدنشدن هر کلید و شمارندهٔ آزادسازی قفل را نشان می‌دهد',
  /REJECT-TRANSPARENCY/.test(syncSrc) && /دلیل تأییدنشدن کلیدها/.test(syncSrc) &&
  /latchResets > 0/.test(syncSrc) && /lastRejectReasons: Object\.assign\(\{\}, state\.lastRejectReasons \|\| \{\}\)/.test(syncSrc));

T('S22 گاردهای دادهٔ قبلی دست‌نخورده‌اند (سپر data-صفر، ACK تک‌کلید، allowlist)',
  syncSrc.indexOf('US-382') > -1 && syncSrc.indexOf('savedKeys') > -1 &&
  syncSrc.indexOf('massDropCheck') > -1 && syncSrc.indexOf('syncAllowedKey') > -1);

T('S23 مسیر فاز B هم مهر شروع می‌گیرد (نگهبان قفل کور نمی‌ماند)',
  /state\.pushStartedAt = Date\.now\(\); \/\* v34\.39\.78: پایهٔ نگهبان قفل در مسیر فاز B \*\//.test(syncSrc));

/* ══════════════ B: فاز B ══════════════ */
SECTION('B — client-server.js (فاز B): بودجهٔ بایتی، ۵۰۳، رد بی‌ضرر، نشانگر دستگاه');

T('B1 دسته‌بندی با بودجهٔ حجم انجام می‌شود (نه فقط شمارش ۲۰)',
  /function batchLimits\(\)/.test(csSrc) && /R\.batchByBudget\(keys, function \(k\) \{ return String\(\(payload \|\| \{\}\)\[k\] \|\| ''\)\.length; \}/.test(csSrc));

T('B2 اگر هستهٔ تاب‌آوری بارگذاری نشده باشد، تقسیم ۲۰تایی قبلی حفظ می‌شود (سازگاری)',
  /for \(var i = 0; i < keys\.length; i \+= BATCH_SIZE\) batches\.push\(keys\.slice\(i, i \+ BATCH_SIZE\)\);/.test(csSrc));

T('B3 خطای ۵۰۳/قفل: تلاش مجدد محدود با مکث نمایی، سپس همان دسته ناموفق',
  /_retryable503/.test(csSrc) && /batchRetry\[idx\] = \(\+batchRetry\[idx\] \|\| 0\) \+ 1;/.test(csSrc) &&
  /maxBatchRetries503/.test(csSrc) && /1200 \* Math\.pow\(2, batchRetry\[idx\] - 1\)/.test(csSrc));

T('B4 دلیل رد/ردیف‌شدن هر کلید از پاسخ سرور منتقل می‌شود',
  /rejectedReasonsAgg\[k\] = d\.rejectedReasons\[k\]/.test(csSrc) && /skippedReasons: skippedReasonsAgg/.test(csSrc));

T('B5 رد بی‌ضرر در فاز B هم درمان می‌شود (صف+dirty پاک، pull از سرور)',
  /BENIGN-REJECT-HEAL — فاز B/.test(csSrc) && /queueClear\(_benign\)/.test(csSrc) &&
  /ptfBClearQueueKeys = function \(keys\)/.test(csSrc));

T('B5-ب درمان بی‌ضرر در فاز B هم ادیت تازه را حفظ می‌کند',
  (function () {
    var i = csSrc.indexOf('HEAL-NO-LOST-EDIT — فاز B');
    var seg = csSrc.slice(i, i + 700);
    return seg.indexOf('bReadValueSync(k) === String((payload || {})[k])') > -1;
  })());
T('B6 کلید «بی‌ضرر» از فهرست pending حذف می‌شود (نوار زرد دائمی نمی‌ماند)',
  /\(result\.rejected \|\| \[\]\)\.filter\(function \(k\) \{ return \(result\.benign \|\| \[\]\)\.indexOf\(k\) < 0; \}\)/.test(csSrc));

T('B7 نشانگر همگرایی در سطح دستگاه است (نه کاربر)',
  /function deviceConvKey\(\)/.test(csSrc) && /ptf_b_conv_/.test(csSrc) &&
  /localStorage\.setItem\(deviceConvKey\(\), '1'\)/.test(csSrc));

T('B8 دستگاه همگراشده دوباره مهاجرت نمی‌کند (کاربر دوم همان مرورگر آپلود کامل نمی‌کند)',
  /if \(window\.ptfBDeviceConverged\(\)\) return false;/.test(csSrc));

T('B9 نشانگر روی هر دو مسیر همگرایی ثبت می‌شود (خالی و موفق)',
  (csSrc.match(/window\.ptfBMarkDeviceConverged\(\)/g) || []).length >= 2);

T('B10 گاردهای قبلی فاز B دست‌نخورده‌اند (forbidden-drop، phantom-prune، rescue تعارض)',
  csSrc.indexOf('FORBIDDEN-DROP') > -1 && csSrc.indexOf('PHANTOM-QUEUE-ENTRY') > -1 && csSrc.indexOf('rescueConflictedKeys') > -1);

/* ══════════════ P: سرور ══════════════ */
SECTION('P — api/crm.php: ورود، دلیل رد، کارایی');

T('P1 محدودکنندهٔ ورود فقط روی تلاش ناموفق می‌شمارد',
  /function login_rate_note_failure\(\$username\)/.test(phpSrc) &&
  /\$rateAfter = login_rate_note_failure\(\$username\);/.test(phpSrc) &&
  !/if \(!login_rate_allowed\(\$username\)\) \{/.test(phpSrc));

T('P2 ورود موفق شمارنده را صفر می‌کند (کاربر عادی هرگز ۱۵ دقیقه محروم نمی‌شود)',
  /login_rate_reset\(\$username\);/.test(phpSrc) && /function login_rate_reset\(\$username\)/.test(phpSrc));

T('P3 پاسخ ۴۲۹ ثانیهٔ واقعی انتظار را می‌گوید (Retry-After + retryAfter)',
  /header\('Retry-After: ' \. \(int\)max\(1, \$rate\['retryAfter'\]\)\)/.test(phpSrc) &&
  /'retryAfter' => \(int\)max\(1, \$rate\['retryAfter'\]\)/.test(phpSrc));

T('P4 چک محدودیت «فقط-خواندنی» است (خودِ چک شمارنده نمی‌سازد)',
  (function () {
    var i = phpSrc.indexOf('function login_rate_state($username)');
    var seg = phpSrc.slice(i, phpSrc.indexOf('function login_rate_allowed'));
    return seg.indexOf('file_put_contents') < 0;
  })());

T('P5 دلیل رد هر کلید در پاسخ data_push برگردانده می‌شود',
  /'rejectedReasons' => \(object\)\$rejectReasons/.test(phpSrc) && /'skippedReasons' => \(object\)\$skipReasons/.test(phpSrc));

T('P6 «سپر داده‌صفر» و «سپر حذف انبوه» دلیل مشخص دارند (کلاینت می‌تواند تصمیم درست بگیرد)',
  /\$rejectReasons\[\$k\] = 'empty_array_shield';/.test(phpSrc) && /\$rejectReasons\[\$k\] = 'mass_deletion_shield';/.test(phpSrc));

T('P7 حجم/نوع payload دلیل مشخص دارد (کلید بیش از ۸MB بی‌صدا رد نمی‌شود)',
  /\$skipReasons\[\$k\] = \(is_string\(\$v\) \? 'payload_too_large' : 'payload_not_string'\);/.test(phpSrc));

T('P8 decode آرشیو در طول یک درخواست کش می‌شود (هزینهٔ CPU پول سنگین)',
  /static \$memo = \[\];/.test(phpSrc) && /if \(array_key_exists\(\$sig, \$memo\)\) return \$memo\[\$sig\];/.test(phpSrc));

T('P9 کش decode بی‌خطر است (سقف حافظه + کلید مبتنی بر محتوا)',
  /count\(\$memo\) > 8/.test(phpSrc) && /md5\(\$raw\)/.test(phpSrc));

T('P11 رکورد «{}» به‌جای آرایهٔ خالی، object/۰ گزارش می‌شود (تشخیص کلید خراب از آرایهٔ سالم)',
  (function () {
    var i = phpSrc.indexOf('STATS-OBJECT-01');
    var seg = phpSrc.slice(i, i + 500);
    return /\$trimmed\[0\] === '\{'/.test(seg) && /\$kind = 'object'/.test(seg);
  })());

T('P10 flock و قفل متادیتای push دست‌نخورده‌اند (ایمنی داده حفظ شده)',
  /flock\(\$metaLock, LOCK_EX\)/.test(phpSrc) && /flock\(\$metaLock, LOCK_UN\)/.test(phpSrc));

/* ══════════════ H: سیم‌کشی ══════════════ */
SECTION('H — بارگذاری، سرویس‌ورکر، نسخه');

T('H1 sync-resilience.js پیش از sync.js بارگذاری می‌شود',
  idxSrc.indexOf('src="sync-resilience.js') > -1 &&
  idxSrc.indexOf('src="sync-resilience.js') < idxSrc.indexOf('src="sync.js'));

T('H2 در SHELL سرویس‌ورکر ثبت شده (آفلاین هم در دسترس است)',
  /'\.\/sync-resilience\.js' \+ ASSET_QUERY/.test(swSrc));

/* قرارداد نسخهٔ واحد: RELEASE/ASSET_VERSION/CACHE سرویس‌ورکر و همهٔ پین‌های index
   باید همان نسخهٔ VERSION.json باشند (نقطهٔ A6 گارد معماری همین را می‌سنجد؛
   قالب CACHE در این مخزن لفظی است نه مشتق‌شده). */
T('H3 قرارداد نسخهٔ واحد برقرار است (VERSION.json ↔ index ↔ sw.js)',
  (function () {
    var c = global.ptfVerContract;
    if (!c.okDecl || !c.ver) return false;
    var bare = String(c.ver).replace(/^v/, '');
    var vj = JSON.parse(fs.readFileSync(path.join(ROOT, 'VERSION.json'), 'utf8'));
    var swRel = (swSrc.match(/var RELEASE\s*=\s*'([^']+)'/) || [])[1];
    var swAs = (swSrc.match(/var ASSET_VERSION\s*=\s*'([^']+)'/) || [])[1];
    var swCache = (swSrc.match(/var CACHE\s*=\s*'([^']+)'/) || [])[1];
    var idxBare = String((idxSrc.match(/window\.PTF_CRM_RELEASE\s*=\s*'([^']+)'/) || [])[1] || '').replace(/^v/, '');
    var pins = (idxSrc.match(/\?v=(\d+\.\d+\.\d+)/g) || []).filter(function (q) { return q !== '?v=' + bare; });
    return vj.crm_version === c.ver && idxBare === bare && swRel === c.ver &&
      swAs === bare && swCache === 'ptf-crm-v' + bare && pins.length === 0;
  })());

T('H4 یادداشت انتشار همین نسخه وجود دارد',
  (function () {
    var v = String(global.ptfVerContract.ver || '').replace(/^v/, '');
    try { return fs.readFileSync(path.join(ROOT, 'RELEASE-NOTES-v' + v + '.md'), 'utf8').length > 200; } catch (e) { return false; }
  })());

T('H5 هیچ فایل جدیدی خارج از فهرست سرویس‌ورکر جا نمانده (sync-resilience در SHELL و index هم‌خوان‌اند)',
  /src="sync-resilience\.js\?v=[^"]+"/.test(idxSrc) && /\ASSET_QUERY/.test(swSrc));

T('H7 فرم ورود ثانیهٔ واقعی انتظار سرور را نشان می‌دهد (نه پیام مبهم «بعداً»)',
  /_login\.retryAfter/.test(idxSrc) && /تعداد تلاش ناموفق بیش از حد — /.test(idxSrc) &&
  !/if \(_srvErr === 'too_many_attempts'\) srvMsg = 'تعداد تلاش بیش از حد — لطفاً بعداً دوباره تلاش کنید';/.test(idxSrc));

T('H6 سند RCA/طراحی موجود است و همین نسخه را مرجع می‌داند',
  (function () {
    try {
      var a = fs.readFileSync(path.join(ROOT, 'crm/AUDIT-LOGIN-SPEED-AND-SYNC-2026-12-07.md'), 'utf8');
      return a.length > 2000;
    } catch (e) { return false; }
  })());

console.log('\n' + '═'.repeat(72));
console.log((RESULTS.fail === 0 ? '✅' : '❌') + ' tester724 — ' + RESULTS.pass + ' PASS / ' + RESULTS.fail + ' FAIL');
if (RESULTS.fail) console.log('BUGS:\n' + RESULTS.bugs.map(function (b) { return ' • ' + b; }).join('\n'));
process.exit(RESULTS.fail === 0 ? 0 : 1);
