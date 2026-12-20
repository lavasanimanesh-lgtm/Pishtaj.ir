/* PTF CRM — v34.39.78 (SYNC-RESILIENCE-001)
   هستهٔ خالصِ «تاب‌آوری مسیر ورود و ارسال»: تصمیم‌های کوچک و آزمون‌پذیر که
   sync.js و client-server.js از آن استفاده می‌کنند. هیچ I/O، DOM یا شبکه‌ای
   داخل این فایل نیست؛ فقط توابع خالص تا در تستر UAT مستقیماً سنجیده شوند.

   ریشهٔ نیاز (RCA 2026-12-07 → crm/AUDIT-LOGIN-SPEED-AND-SYNC-2026-12-07.md):
   ① کلیدهایی که سرور قطعاً رد می‌کند (سپر داده‌صفر / >۸MB / خارج از allowlist)
      روی کلاینت dirty می‌ماندند و مسیر legacy هر ۴ ثانیه کل مجموعه را دوباره
      می‌فرستاد («طوفان push» ⇒ قفل flock سرور ⇒ ۵۰۳ برای دستگاه‌های دیگر).
   ② درخواست‌های sync.js هیچ سقف زمانی نداشتند؛ یک اتصال نیمه‌باز
      state.pushing/pullRequesting را برای همیشه قفل می‌کرد و دکمهٔ «تلاش مجدد»
      هم همان قفل را می‌دید و کاری نمی‌کرد.
   ③ نشانگر «انتقال یک‌باره» per-user بود ⇒ هر کاربر دوم روی همان دستگاه، یک
      آپلود کامل ۶۶ کلیدی را قبل از باز شدن پرده تکرار می‌کرد.
   ④ کورسور (ptf_sync_rev) می‌توانست از سرور جلو بزند و since>=rev پاسخ خالی
      می‌داد ⇒ دستگاه دیگر هیچ دلتایی نمی‌گرفت.
*/
(function () {
  'use strict';

  /* سقف‌های زمانی/اندازه — تنها منبع حقیقت برای کلاینت */
  var LIMITS = {
    pullMs: 25000,        /* یک data_pull نباید بیش از این معطل بماند */
    pushMs: 20000,        /* یک data_push (هر دسته) */
    latchMs: 60000,       /* پس از این، قفل pushing/pullRequesting «گیرکرده» است */
    slowRetryMs: 300000,  /* تلاش دوبارهٔ آرام برای کلیدِ رد شدهٔ قطعی (۵ دقیقه) */
    netRetryBaseMs: 5000, /* backoff شبکه: ۵ → ۱۰ → ۲۰ … */
    netRetryCapMs: 120000,
    batchMaxKeys: 20,
    batchMaxBytes: 2 * 1024 * 1024, /* ۲MB در هر درخواست؛ ۸MB سقف هر کلید است */
    maxBatchRetries503: 2
  };

  /* دلایل «رد بی‌ضرر»: کپی محلی چیزی برای از دست دادن ندارد و نسخهٔ سرور
     معتبر است ⇒ dirty پاک می‌شود و pull بعدی مقدار سرور را می‌آورد. */
  var BENIGN_REJECT = { empty_array_shield: 1 };

  /* دلایل «قطعی»: تلاش دوباره با همان payload هرگز موفق نمی‌شود. دادهٔ محلی
     حفظ می‌شود (fail-closed) اما ارسال با فاصلهٔ زیاد و ثبت دلیل انجام می‌شود. */
  var PERMANENT_SKIP = { payload_too_large: 1, not_syncable_key: 1, payload_not_string: 1 };

  function arr(v) { return Array.isArray(v) ? v : []; }
  function uniq(a) { var o = [], s = {}; (a || []).forEach(function (k) { if (k && !s[k]) { s[k] = 1; o.push(k); } }); return o; }

  /* ── کلاس‌بندی پاسخ data_push ─────────────────────────────────────────
     ورودی: پاسخ سرور + کلیدهایی که در همین درخواست فرستادیم.
     خروجی: ack / benign / retryable / permanent (بدون هم‌پوشانی). */
  function classifyPushResult(d, submittedKeys) {
    d = d || {};
    var keys = uniq(arr(submittedKeys));
    var saved = arr(d.savedKeys), rej = arr(d.rejected), skip = arr(d.skipped);
    var forb = arr(d.forbidden), confl = arr(d.conflicts);
    var rejR = d.rejectedReasons || {}, skipR = d.skippedReasons || {};
    var out = { ack: [], benign: [], retryable: [], permanent: [], reasons: {} };
    keys.forEach(function (k) {
      var reason = rejR[k] || skipR[k] || '';
      if (reason) out.reasons[k] = reason;
      var isSaved = saved.indexOf(k) > -1;
      var isBad = rej.indexOf(k) > -1 || skip.indexOf(k) > -1 || forb.indexOf(k) > -1 || confl.indexOf(k) > -1;
      if (isSaved && !isBad) { out.ack.push(k); return; }
      if (forb.indexOf(k) > -1) { out.permanent.push(k); if (!reason) out.reasons[k] = 'role_forbidden'; return; }
      if (rej.indexOf(k) > -1) {
        if (BENIGN_REJECT[reason]) { out.benign.push(k); return; }
        /* رد + تعارض = مسیر نجات تعارض (سرور نسخهٔ خود را فرستاده) ⇒ قابل تلاش */
        out.retryable.push(k);
        if (!out.reasons[k]) out.reasons[k] = reason || 'rejected';
        return;
      }
      if (skip.indexOf(k) > -1) {
        if (PERMANENT_SKIP[reason]) { out.permanent.push(k); return; }
        out.retryable.push(k);
        if (!out.reasons[k]) out.reasons[k] = reason || 'skipped';
        return;
      }
      /* conflict بدون رد: نجات تعارض انجام می‌شود و بعد از merge مجدد ارسال می‌شود */
      if (confl.indexOf(k) > -1) { out.retryable.push(k); return; }
      /* هیچ‌کدام: پاسخ ناقص است ⇒ محافظه‌کارانه قابل تلاش */
      out.retryable.push(k);
      if (!out.reasons[k]) out.reasons[k] = 'unacknowledged';
    });
    return out;
  }

  /* آیا پاسخ push نیازمند تلاش سریع (۴–۵ ثانیه) است؟ */
  function needsFastRetry(cls) {
    cls = cls || {};
    return arr(cls.retryable).length > 0;
  }

  /* تأخیر بعدی. kind: 'network' | 'permanent' */
  function retryDelay(attempt, kind) {
    var n = Math.max(1, +attempt || 1);
    if (kind === 'permanent') return LIMITS.slowRetryMs;
    var d = LIMITS.netRetryBaseMs * Math.pow(2, n - 1);
    return Math.min(LIMITS.netRetryCapMs, Math.round(d));
  }

  /* ── کورسور ──────────────────────────────────────────────────────────
     سرور در پاسخ «fresh» می‌گوید «تو به‌روزی» و هیچ داده‌ای نمی‌فرستد. اگر
     rev سرور از rev محلی کوچک‌تر باشد، یعنی کورسور محلی جلو زده است؛ باید
     عقب کشیده شود، وگرنه هیچ دلتایی دریافت نمی‌شود. */
  function cursorResetDecision(isFresh, localRev, serverRev) {
    var l = +localRev || 0, s = +serverRev || 0;
    if (!isFresh) return { reset: false };
    if (s <= 0) return { reset: false };      /* سرور خالی: مسیر seed خودش کار می‌کند */
    if (l <= s) return { reset: false };
    return { reset: true, to: s, from: l };
  }

  /* ── نگهبان قفل ────────────────────────────────────────────────────── */
  function latchDecision(now, startedAt, isBusy, limitMs) {
    if (!isBusy) return { stale: false, ageMs: 0 };
    var start = +startedAt || 0;
    if (!start) return { stale: false, ageMs: 0 };  /* بدون مهر شروع، دخالت نمی‌کنیم */
    var age = (+now || Date.now()) - start;
    var limit = +limitMs || LIMITS.latchMs;
    return { stale: age > limit, ageMs: age, limitMs: limit };
  }

  /* ── دروازهٔ مهاجرت ──────────────────────────────────────────────────
     'none'       : لازم نیست
     'background' : لازم است اما نباید پردهٔ ورود را نگه دارد (پیش‌فرض جدید)
     'blocking'   : فقط دستگاه کاملاً تازه که هیچ داده‌ای ندارد (اختیاری)  */
  function migrationGate(opts) {
    opts = opts || {};
    if (!opts.needed) return 'none';
    if (opts.deviceConverged) return 'none';
    return 'background';
  }

  /* ── دسته‌بندی بر اساس حجم ───────────────────────────────────────────
     ورودی: فهرست کلیدها و تابع اندازه (بایت). خروجی: آرایهٔ دسته‌ها؛ هیچ
     دسته‌ای از سقف کلید یا سقف بایت نمی‌گذرد (یک کلید بزرگ تنها می‌ماند). */
  function batchByBudget(keys, sizeOf, maxKeys, maxBytes) {
    var list = arr(keys).slice();
    var mk = +maxKeys || LIMITS.batchMaxKeys;
    var mb = +maxBytes || LIMITS.batchMaxBytes;
    var size = (typeof sizeOf === 'function') ? sizeOf : function () { return 0; };
    var out = [], cur = [], bytes = 0;
    list.forEach(function (k) {
      var b = Math.max(0, +size(k) || 0);
      if (cur.length && (cur.length >= mk || (bytes + b) > mb)) { out.push(cur); cur = []; bytes = 0; }
      cur.push(k); bytes += b;
    });
    if (cur.length) out.push(cur);
    return out;
  }

  /* ── کلید همگرایی دستگاه ─────────────────────────────────────────────
     «انتقال یک‌باره» کارِ دستگاه است، نه کارِ کاربر؛ پس موفقیت آن باید برای
     همهٔ کاربران همان مرورگر ثبت شود. */
  function deviceConvergenceKey(deviceId) {
    var id = String(deviceId || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 48);
    return 'ptf_b_conv_' + (id || 'device');
  }

  window.PtfSyncResilience = {
    LIMITS: LIMITS,
    BENIGN_REJECT: BENIGN_REJECT,
    PERMANENT_SKIP: PERMANENT_SKIP,
    classifyPushResult: classifyPushResult,
    needsFastRetry: needsFastRetry,
    retryDelay: retryDelay,
    cursorResetDecision: cursorResetDecision,
    latchDecision: latchDecision,
    migrationGate: migrationGate,
    batchByBudget: batchByBudget,
    deviceConvergenceKey: deviceConvergenceKey
  };
})();
