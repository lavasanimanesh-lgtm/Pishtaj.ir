/* =====================================================================
   PTF CRM — sync.js — v34.38.19 (BOOT-BAR-QUIET + AUTO-MIGRATE-001):
   سکوتِ کاملِ لحظهٔ ورود — بنر هشدار پایین صفحه حین بوت/پرده باز نمی‌شود و
   «انتقال یک‌باره» خودکار و بی‌دکمه در همان پرده انجام می‌شود؛ پس از رفع
   سکوت، بنر فقط اگر واقعاً تغییری معلق مانده باشد نمایش داده می‌شود.
   ───────────────────────────────────────────────────────────────────── */
/* =====================================================================
   PTF CRM — Sprint 79 (sync.js)
   US-151 فاز ۲: همگام‌سازی کل داده CRM بین دستگاه‌ها/مرورگرها
   مدل: server-authoritative با نسخه (rev) سراسری
   - هر تغییر محلی → push بدهکار (debounced ۴ ثانیه)
   - هر ۲۰ ثانیه چک rev سرور → در صورت جلوتر بودن، pull و ادغام
   - تعارض: آخرین نویسنده می‌برد (LWW) + ثبت در لاگ
   - آفلاین: تغییرات محلی می‌مانند و با اولین اتصال push می‌شوند
   ===================================================================== */
(function () {
  'use strict';
  var API = '../api/crm.php';
  var SYNC_KEYS = [
    'ptf_crm_rfqs', 'ptf_crm_suppliers', 'ptf_crm_customers', 'ptf_crm_products', 'ptf_crm_catalog_reviews', 'ptf_crm_catalog_merges', 'ptf_crm_surplus',
    'ptf_crm_offers', 'ptf_crm_leads', 'ptf_crm_reminders', 'ptf_crm_buyquotes',
    'ptf_crm_invoices', 'ptf_crm_notifs', 'ptf_crm_sendqueue', 'ptf_crm_audit',
    'ptf_crm_inqitems', 'ptf_crm_deals', 'ptf_crm_projects', 'ptf_crm_packinglists',
    'ptf_crm_letters', 'ptf_crm_contracts', 'ptf_crm_sigprofiles', 'ptf_crm_smsbook',
    'ptf_crm_rfqsmart', 'ptf_crm_settings', 'ptf_crm_finance', 'ptf_crm_order_prices', 'ptf_crm_payables', 'ptf_crm_supplier_finance', 'ptf_crm_opex', 'ptf_crm_shareholders', 'ptf_crm_sharetx', 'ptf_crm_fiscal_snapshots', 'ptf_crm_techcases', 'ptf_crm_calc_runs', 'ptf_crm_techproposals', 'ptf_crm_leadfinder_jobs', 'ptf_crm_leadfinder_sources','ptf_crm_management_actions','ptf_crm_management_reports','ptf_crm_commission_records',
    'ptf_crm_notifprefs', 'ptf_crm_trash', 'ptf_crm_petty', 'ptf_crm_petty_tx', 'ptf_crm_petty_periods', 'ptf_crm_perms', 'ptf_crm_avatars', 'ptf_crm_buycmp', 'ptf_crm_inqreads', 'ptf_crm_cheques_issued', 'ptf_crm_cheques_received', 'ptf_crm_cheque_books', 'ptf_crm_msgtpls', 'ptf_crm_deleted_archive', 'ptf_crm_tax_returns', 'ptf_crm_sales_returns', 'ptf_crm_fin_events', 'ptf_crm_bank_recon', 'ptf_crm_treasury_calls', 'ptf_crm_case_receipts', 'ptf_crm_receipt_allocations', 'ptf_crm_fin_attachments', 'ptf_crm_corrections', 'ptf_crm_fin_findings', 'ptf_crm_personal_cheques'
  ];
  // v31.7.3 BUG-AUDIT-005-SYNC-TIMING: کلیدهای بحرانی که باید فوری sync شوند
  /* v34.36.1 (F6 — PARITY): فهرست مرجع کلیدها در دسترس فاز B هم باشد. پیش از این
     bKeysFallback() در client-server.js فهرست دست‌نویس قدیمی‌تری داشت و دو کلید
     (ptf_crm_fin_events و ptf_crm_personal_cheques) هرگز در «انتقال یک‌باره»
     ارسال نمی‌شدند ⇒ «۴۸ از ۴۹ کلید» برای همیشه. */
  window._ptfSyncKeys = SYNC_KEYS;
  var URGENT_SYNC_KEYS = [
    'ptf_crm_cheques_issued', 'ptf_crm_cheques_received', 'ptf_crm_cheque_books', 'ptf_crm_invoices', 'ptf_crm_payables', 'ptf_crm_supplier_finance', 'ptf_crm_fin_events',
    'ptf_crm_petty', 'ptf_crm_petty_tx', 'ptf_crm_petty_periods', 'ptf_crm_fiscal_snapshots',
    'ptf_crm_shareholders', 'ptf_crm_sharetx', 'ptf_crm_offers', 'ptf_crm_deals',
    'ptf_crm_projects', 'ptf_crm_opex', 'ptf_crm_case_receipts', 'ptf_crm_receipt_allocations', 'ptf_crm_fin_attachments', 'ptf_crm_corrections', 'ptf_crm_personal_cheques'
  ];
  var SYNC_FULL_ROLES = ['admin','chairman','ceo','commercial'];
  var SYNC_ROLE_KEYS = {
    sales: ['ptf_crm_rfqs','ptf_crm_suppliers','ptf_crm_customers','ptf_crm_products','ptf_crm_catalog_reviews','ptf_crm_catalog_merges','ptf_crm_offers','ptf_crm_leads','ptf_crm_reminders','ptf_crm_buyquotes','ptf_crm_surplus','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_inqitems','ptf_crm_deals','ptf_crm_projects','ptf_crm_packinglists','ptf_crm_letters','ptf_crm_contracts','ptf_crm_sigprofiles','ptf_crm_rfqsmart','ptf_crm_notifprefs','ptf_crm_avatars','ptf_crm_buycmp','ptf_crm_inqreads','ptf_crm_msgtpls','ptf_crm_deleted_archive','ptf_crm_personal_cheques'],
    buyer: ['ptf_crm_rfqs','ptf_crm_suppliers','ptf_crm_customers','ptf_crm_products','ptf_crm_catalog_reviews','ptf_crm_catalog_merges','ptf_crm_offers','ptf_crm_leads','ptf_crm_reminders','ptf_crm_buyquotes','ptf_crm_surplus','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_inqitems','ptf_crm_deals','ptf_crm_projects','ptf_crm_packinglists','ptf_crm_letters','ptf_crm_contracts','ptf_crm_sigprofiles','ptf_crm_rfqsmart','ptf_crm_notifprefs','ptf_crm_avatars','ptf_crm_buycmp','ptf_crm_inqreads','ptf_crm_msgtpls','ptf_crm_deleted_archive','ptf_crm_supplier_finance','ptf_crm_payables','ptf_crm_personal_cheques'],
    accountant: ['ptf_crm_rfqs','ptf_crm_customers','ptf_crm_products','ptf_crm_catalog_reviews','ptf_crm_catalog_merges','ptf_crm_offers','ptf_crm_reminders','ptf_crm_invoices','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_inqitems','ptf_crm_deals','ptf_crm_projects','ptf_crm_letters','ptf_crm_contracts','ptf_crm_rfqsmart','ptf_crm_finance','ptf_crm_payables','ptf_crm_supplier_finance','ptf_crm_opex','ptf_crm_petty','ptf_crm_petty_tx','ptf_crm_petty_periods','ptf_crm_cheques_issued', 'ptf_crm_cheques_received','ptf_crm_cheque_books','ptf_crm_fiscal_snapshots','ptf_crm_notifprefs','ptf_crm_avatars','ptf_crm_msgtpls','ptf_crm_deleted_archive','ptf_crm_tax_returns','ptf_crm_sales_returns','ptf_crm_fin_events','ptf_crm_bank_recon','ptf_crm_commission_records','ptf_crm_case_receipts','ptf_crm_receipt_allocations','ptf_crm_fin_attachments','ptf_crm_corrections','ptf_crm_fin_findings','ptf_crm_personal_cheques'],
    collector: ['ptf_crm_customers','ptf_crm_offers','ptf_crm_invoices','ptf_crm_reminders','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_deals','ptf_crm_projects','ptf_crm_cheques_issued', 'ptf_crm_cheques_received','ptf_crm_notifprefs','ptf_crm_avatars','ptf_crm_personal_cheques']
  };
  function syncAllowedKey(k) {
    var role = typeof curRole === 'function' ? String(curRole()).toLowerCase().trim() : 'sales';
    role = role.replace(/[^a-z0-9]/g, '');
    var isFullRole = SYNC_FULL_ROLES.indexOf(role) > -1 || role.indexOf('commercial') > -1 || role.indexOf('manager') > -1;
    return isFullRole || (SYNC_ROLE_KEYS[role] || SYNC_ROLE_KEYS.sales).indexOf(k) > -1;
  }

  /* v34.4.42 BUG-SYNC-DIRTY-BANNER-001:
     نقش‌های غیرارشد اجازهٔ sync کلید audit و برخی کلیدهای مدیریتی را ندارند. نسخهٔ قبلی
     dirty ذخیره‌شدهٔ این کلیدها را در boot می‌خواند و قبل از پاکسازی push، بنر زرد
     «۱ تغییر ذخیره‌نشده» را نشان می‌داد. بدتر: pushDirty کلید ممنوع را حذف و همان حذف
     را با audit() ثبت می‌کرد؛ audit از setData می‌گذشت و همان کلید ممنوع را دوباره dirty
     می‌کرد، بنابراین حلقه بعد از هر hard refresh تکرار می‌شد. dirty persisted پیش از
     ساخت state از audit غیرقابل‌ارسال و کلیدهای منسوخ پاک می‌شود تا بنر فقط تغییر
     واقعی را بشمارد، بدون اینکه dirtyهای یک کاربر دیگر هنگام تعویض نقش حذف شوند. */
  function loadPersistedDirty() {
    var raw = {};
    try { raw = JSON.parse(localStorage.getItem('ptf_sync_dirty') || '{}') || {}; } catch (eRead) {}
    var clean = {};
    Object.keys(raw).forEach(function (k) {
      if (!raw[k] || SYNC_KEYS.indexOf(k) < 0) return;
      /* audit تنها کلیدی است که خودِ cleanup سینک آن را دوباره تولید می‌کند. سایر
         dirtyهای موقتِ نامجاز تا زمان ورود با نقش درست حفظ می‌شوند و pushDirty طبق
         قرارداد قبلی درباره‌شان تصمیم می‌گیرد. */
      if (k === 'ptf_crm_audit' && !syncAllowedKey(k)) return;
      clean[k] = (typeof raw[k] === 'number' && raw[k] > 0) ? raw[k] : true; /* v34.9.1: حفظ سن dirty */
    });
    try { localStorage.setItem('ptf_sync_dirty', JSON.stringify(clean)); } catch (eSave) {}
    return clean;
  }
  window._ptfSyncBootstrapped = false; /* v16.7 BUG-018: فلگ عمومی برای ماژول‌هایی که rebuild خودکار دارند (sms) */
  /* readiness مالی فقط بعد از پاسخ موفق pull اعلام می‌شود؛ bootstrapped ممکن است در
     مسیر خطا نیز برای سازگاری ماژول‌های قدیمی true شود و معیار امنی نیست. */
  window._ptfSyncSnapshotReady = false;
  function announceSnapshotReady(result) {
    if (!result || result.ok === false) return false;
    window._ptfSyncSnapshotReady = true;
    try {
      var detail = { ok: true, rev: result.rev, applied: +result.applied || 0, fresh: !!result.fresh };
      var ev;
      if (typeof window.CustomEvent === 'function') ev = new window.CustomEvent('ptf:sync-ready', { detail: detail });
      else if (document && typeof document.createEvent === 'function') { ev = document.createEvent('CustomEvent'); ev.initCustomEvent('ptf:sync-ready', false, false, detail); }
      if (ev && typeof window.dispatchEvent === 'function') window.dispatchEvent(ev);
    } catch (eReady) {}
    return true;
  }
  var state = {
    dirty: loadPersistedDirty(),  // کلید معتبر، بدون audit غیرقابل‌ارسال؛ v34.4.42 ضد بنر کاذب
    pushTimer: null,
    pulling: false,
    /* v34.4.34: `pulling` فقط هنگام اعمال localStorage فعال است؛ برای جلوگیری از
       دو fetch هم‌زمان به یک فلگ جدا نیاز داریم، وگرنه پاسخ قدیمی‌تر می‌تواند بعد
       از پاسخ جدیدتر برسد و rev/ضمیمهٔ تازه را عقب ببرد. */
    pullRequesting: false,
    pushing: false,
    lastRev: parseInt(localStorage.getItem('ptf_sync_rev') || '0', 10),
    online: true,
    bootstrapped: false, /* v15.0 (US-384): تا سینک اولیه کامل نشده، push ممنوع — جلوی ارسال داده کهنه هنگام رفرش */
    initialReconcile: false, /* v31.7.2: local records created before sync.js must be merged, not overwritten */
    lastBgPull: 0, /* v33.21.x: آخرین پول مسیر آهسته (غیرمتمرکز ۱۲۰ثانیه / مخفی ۱۸۰ثانیه) */
    lastPingPull: 0, /* v33.21.1: آخرین پول فوریِ برگرفته از پینگ بین‌تبی (حد نرخ ۵ثانیه) */
    /* نوشتنی که حتی در مرورگر پایدار نشده، نباید با badge سبز/پیام موفقیت پنهان شود.
       این وضعیت عمداً جدا از dirty است: dirty = در انتظار ACK سرور؛ writeFailure =
       همان دستگاه حتی نتوانسته نسخهٔ قابل بازیابی بسازد. */
    writeFailures: {},
    lastPushResult: null,
    lastPullResult: null,
    pullRetryAttempt: 0,
    pullRetryTimer: null,
    atomicFailStreak: 0,      /* v34.38.11: شکست‌های پیاپی pull اتمیک ⇒ عبور به مسیر دلتا */
    lastAtomicFailure: null,  /* v34.38.11: آخرین علت شکست اتمیک برای تشخیص و پیام دقیق */
    lastUnavailableKeys: [],  /* v34.38.11: کلیدهایی که سرور ناخوانا اعلام کرده است */
    bootstrapAttempt: 0,      /* v34.38.11: شمارندهٔ تلاش bootstrap برای backoff پیام */
    lastBootstrapNotice: null,
    projectionPreserved: {},
    /* v34.39.78 (SYNC-RESILIENCE-001): مهر شروع هر درخواست — پایهٔ نگهبان قفل.
       بدون این دو مقدار، یک اتصال نیمه‌باز state.pushing/pullRequesting را برای
       همیشه روشن نگه می‌داشت و «تلاش مجدد» هم کاری نمی‌کرد. */
    pushStartedAt: 0,
    pullStartedAt: 0,
    latchResets: 0,
    lastRejectReasons: {}     /* کلید ⇒ دلیل رد/ردیف‌شدن، برای نمایش در تشخیص */
  };

  /* ── v34.39.78: دسترسی به هستهٔ خالصِ تاب‌آوری (crm/sync-resilience.js) ──
     اگر آن فایل بارگذاری نشده باشد (استقرار ناقص/کش قدیمی) همه‌چیز به رفتار
     پیشین برمی‌گردد؛ هیچ مسیر داده‌ای به وجود آن وابسته نیست. */
  function rsl() { try { return window.PtfSyncResilience || null; } catch (e) { return null; } }
  function rslLimits() {
    var L = (rsl() || {}).LIMITS || {};
    return {
      pullMs: +L.pullMs || 25000,
      pushMs: +L.pushMs || 20000,
      latchMs: +L.latchMs || 60000,
      slowRetryMs: +L.slowRetryMs || 300000,
      netRetryBaseMs: +L.netRetryBaseMs || 5000,
      netRetryCapMs: +L.netRetryCapMs || 120000
    };
  }
  function classifyPush(d, keys) {
    var R = rsl();
    if (R && typeof R.classifyPushResult === 'function') {
      try { return R.classifyPushResult(d, keys); } catch (eCls) {}
    }
    return { ack: [], benign: [], retryable: (keys || []).slice(), permanent: [], reasons: {} };
  }
  function retryDelayFor(attempt, kind) {
    var R = rsl();
    if (R && typeof R.retryDelay === 'function') { try { return R.retryDelay(attempt, kind); } catch (eRd) {} }
    if (kind === 'permanent') return 300000;
    return Math.min(120000, 5000 * Math.pow(2, Math.max(1, +attempt || 1) - 1));
  }
  function withoutKeys(map, skipKeys) {
    if (!map || typeof map !== 'object') return map;
    var skip = skipKeys || [];
    if (!skip.length) return map;
    var out = {};
    Object.keys(map).forEach(function (k) { if (skip.indexOf(k) < 0) out[k] = map[k]; });
    return out;
  }
  function needsFastRetry(cls) {
    var R = rsl();
    if (R && typeof R.needsFastRetry === 'function') { try { return !!R.needsFastRetry(cls); } catch (eNf) {} }
    return !!(cls && cls.retryable && cls.retryable.length);
  }
  /* تلاش آرام: کلیدهای رد‌شدهٔ قطعی دادهٔ محلی دارند (fail-closed) ولی ارسال
     دوبارهٔ سریع فقط بار سرور است. یک تلاش بعد از ۵ دقیقه (یا با اولین نوشتن
     بعدی کاربر) کافی است. */
  function scheduleSlowRetry(cls) {
    try { clearTimeout(state.slowRetryTimer); } catch (eClr) {}
    var delay = retryDelayFor(1, 'permanent');
    state.slowRetryTimer = setTimeout(function () {
      state.slowRetryTimer = null;
      if (!Object.keys(state.dirty).length) return;
      try { audit('سیستم', '🔁 تلاش دوبارهٔ آرام برای کلیدهای رد‌شده: ' + Object.keys(state.dirty).join('، '), 'SYNC'); } catch (eA) {}
      schedulePush();
    }, delay);
    try {
      var why = (cls && cls.reasons) ? Object.keys(cls.reasons).map(function (k) { return k + '(' + cls.reasons[k] + ')'; }) : [];
      noteSyncError('push', 'permanent', 'ردِ قطعی سرور — ارسال به تلاش آرام موکول شد (دادهٔ محلی محفوظ)', why.join('، ') || 'permanent');
    } catch (eNote2) {}
    return delay;
  }

  /* ── creepGuard: تایم‌اوت درخواست ────────────────────────────────────
     الگوی آزمون‌شدهٔ فاز B (client-server.js:491-493) این‌جا هم اعمال می‌شود.
     خروجی: {signal, done} — done باید در هر دو مسیر موفق/خطا صدا زده شود. */
  function creepGuard(ms) {
    var controller = null, timer = null;
    try { if (typeof AbortController === 'function') controller = new AbortController(); } catch (eAb) {}
    if (controller) timer = setTimeout(function () { try { controller.abort(); } catch (eT) {} }, Math.max(1000, +ms || 20000));
    return {
      signal: controller ? controller.signal : null,
      done: function () { if (timer) { try { clearTimeout(timer); } catch (eC) {} timer = null; } },
      aborted: function () { return !!(controller && controller.signal && controller.signal.aborted); }
    };
  }

  /* ── نگهبان قفل (LATCH-WATCHDOG-001) ────────────────────────────────
     اگر یک درخواست بیش از سقفِ مجاز در جریان بماند، قفل آزاد می‌شود تا مسیر
     داده دوباره باز شود. هیچ داده‌ای دور ریخته نمی‌شود: dirty/صف دست‌نخورده
     است و ارسال بعدی همان محتوا را می‌فرستد. */
  function syncLatchWatchdog(force) {
    var L = rslLimits(), now = Date.now(), freed = [];
    (function () {
      var R = rsl();
      var dPush = (R && typeof R.latchDecision === 'function')
        ? R.latchDecision(now, state.pushStartedAt, state.pushing, L.latchMs)
        : { stale: !!(state.pushing && state.pushStartedAt && (now - state.pushStartedAt) > L.latchMs) };
      if (dPush.stale) { state.pushing = false; state.pushStartedAt = 0; freed.push('push'); }
      var dPull = (R && typeof R.latchDecision === 'function')
        ? R.latchDecision(now, state.pullStartedAt, state.pullRequesting, L.latchMs)
        : { stale: !!(state.pullRequesting && state.pullStartedAt && (now - state.pullStartedAt) > L.latchMs) };
      if (dPull.stale) { state.pullRequesting = false; state.pullStartedAt = 0; freed.push('pull'); }
    })();
    if (!freed.length) return false;
    state.latchResets = (+state.latchResets || 0) + 1;
    try {
      noteSyncError('sync', 'latch-reset',
        'درخواست گیرکرده آزاد شد (' + freed.join('، ') + ') — دادهٔ محلی محفوظ است و ارسال دوباره انجام می‌شود',
        'latch:' + freed.join('|') + ':' + (force ? 'force' : 'auto'));
    } catch (eNote) {}
    try { setSyncBadge(Object.keys(state.dirty).length ? 'warn' : 'ok'); } catch (eBadge) {}
    try { schedulePush(); } catch (eSched) {}
    return true;
  }
  window.ptfSyncLatchWatchdog = syncLatchWatchdog;

  function setRev(r) { state.lastRev = r; localStorage.setItem('ptf_sync_rev', String(r)); }
  /* Apply the server's exact per-key watermark only when its global response is not
     older than the revision already accepted by this tab. This repairs command-stamped
     global revs without allowing a late pull to move the global cursor backwards. */
  function applyServerMeta(meta, globalRev) {
    var gr = +globalRev || 0;
    var current = +state.lastRev || 0;
    if (!gr || gr < current) return false;
    var m = krevs();
    Object.keys(meta || {}).forEach(function (k) {
      if (k === '_global' || !meta[k] || meta[k].rev == null) return;
      m[k] = +meta[k].rev || 0;
    });
    saveKrevs(m);
    if (gr > current) setRev(gr);
    return true;
  }
  window.ptfSyncApplyServerMeta = applyServerMeta;
  /* v34.8.7 (SHARED-KEY-CONVERGENCE): مسیر فاز B (مالک انتقال) برای کلیدهای
     conflicted بن‌بست داشت — مقدار سرور را merge محلی می‌کنیم، dirty می‌ماند و
     flush بعدی با base تازه ارسال می‌کند. منطق همان US-384 مسیر legacy است. */
  window.ptfSyncResolveConflictFromServer = function (k, serverStr) {
    try {
      if (typeof serverStr !== 'string' || SYNC_KEYS.indexOf(k) < 0) return false;
      var merged = (typeof window.ptfSmartMerge === 'function') ? window.ptfSmartMerge(k, rd(k), serverStr) : serverStr;
      if (typeof window.ptfApplyDeletionTombstones === 'function') merged = window.ptfApplyDeletionTombstones(k, merged);
      state.pulling = true; wr(k, merged); state.pulling = false;
      state.dirty[k] = Date.now(); saveDirty(); /* v34.9.1: سن کلید dirty برای شفافیت */
      try { setSyncBadge('warn'); } catch (eBadge) {}
      return true;
    } catch (eResolve) { return false; }
  };
  /* v34.8.10 (PROTECTED-CONFLICT-RESCUE): ptf_crm_opex/sharetx/shareholders کلیدهای
     مالی محافظت‌شده‌اند — سرور پاسخ merge محافظت‌شده برمی‌گرداند و امضای آن تقریباً
     هیچ‌وقت با snapshot خام مرورگر یکی نیست؛ بدون اعمال این merge، push بعدی باز
     conflict می‌دهد (بن‌بست گزارش‌شده برای مدیر بازرگانی). همین منطق US-384/مسیر
     legacy، حالا برای فاز B هم مهیاست. */
  window.ptfSyncResolveProtectedConflictFromServer = function (k, serverStr, submittedStr) {
    try {
      if (typeof serverStr !== 'string' || SYNC_KEYS.indexOf(k) < 0) return false;
      /* v34.8.11 (VERBATIM-CONVERGENCE): اگر لوکال از لحظهٔ ارسال تغییر نکرده،
         canonical سرور عیناً پذیرفته می‌شود (بدون merge مجدد و بدون پاس tombstone —
         سرور خودش tombstones را قبل از merge اعمال کرده). این تضمین می‌کند push
         بعدی امضای یکسان بدهد و ACK شود؛ پاس‌های قبلی (merge سه‌طرفه/tombstone)
         می‌توانستند تفاوت جزئی بازتولید کنند و حلقهٔ بی‌نهایت بسازند. */
      var current = rd(k);
      var merged;
      if (typeof submittedStr === 'string' && sameSyncJson(current, submittedStr)) {
        merged = serverStr;
      } else if (typeof window.ptfMergeProtectedFinanceConflict === 'function') {
        merged = window.ptfMergeProtectedFinanceConflict(k, current, typeof submittedStr === 'string' ? submittedStr : current, serverStr);
      } else merged = serverStr;
      state.pulling = true; wr(k, merged); state.pulling = false;
      state.dirty[k] = Date.now(); saveDirty(); /* v34.9.1 */
      try { setSyncBadge('warn'); } catch (eBadge2) {}
      return true;
    } catch (eResolveP) { return false; }
  };

  /* ===== v15.0 (US-384 — رفع ریشه‌ای Lost Update) =====
     نسخه per-key که این دستگاه از سرور می‌شناسد؛ با هر push به‌عنوان «مبنا» می‌رود.
     اگر دستگاه دیگری بعد از ما نوشته باشد، سرور نوشتن کورکورانه را رد و نسخه خودش را
     برمی‌گرداند تا اینجا با ptfSmartMerge ادغام و دوباره ارسال شود — رکورد هیچ‌کس گم نمی‌شود. */
  function krevs() { try { return JSON.parse(localStorage.getItem('ptf_sync_krevs') || '{}'); } catch (e) { return {}; } }
  window.ptfSyncKrevs = krevs; /* v34.39.40 (CONTACT-SYNC-DIAG-2 / A10): دسترسی عمومی فقط‌خواندنی به نقشهٔ rev ها از لایهٔ داده — UI (مثل contact-sync-diag) دیگر LS را مستقیم نمی‌خواند */
  function saveKrevs(m) { try { localStorage.setItem('ptf_sync_krevs', JSON.stringify(m)); } catch (e) {} }
  function applyKrevs(newOnes) {
    if (!newOnes) return;
    var m = krevs();
    Object.keys(newOnes).forEach(function (k) { m[k] = +newOnes[k] || 0; });
    saveKrevs(m);
  }

  function saveDirty() { try { localStorage.setItem('ptf_sync_dirty', JSON.stringify(state.dirty)); } catch (e) {} }
  /* v34.9.1 (SNAP-PUMP): انقضای snapshotهای پیش-pull — نسخهٔ قدیمی‌تر از ۲۴ ساعت حذف می‌شود؛
     تا امروز هرگز منقضی نمی‌شدند و در دستگاه فعالِ بی‌آینه، پمپ دائمی پرشدن LS بودند. */
  function sweepStalePrePullSnaps() {
    var cutoff = Date.now() - 24 * 3600 * 1000, killed = 0;
    Object.keys(localStorage).forEach(function (x) {
      if (x.indexOf('ptf_pre_pull_snap_') !== 0) return;
      var ts = parseInt(x.slice('ptf_pre_pull_snap_'.length), 10);
      if (!isNaN(ts) && ts < cutoff) { try { localStorage.removeItem(x); killed++; } catch (eR) {} }
    });
    return killed;
  }
  /* v34.7.39 — فرمان‌های دامنه باید تا ACK سرور، کلیدهای projection خود را از
     مسیر عمومی whole-array sync جدا نگه دارند. وگرنه همان رکورد پیش از
     register_offer از data_push عبور می‌کند و boundary سروری عملاً دور زده می‌شود. */
  var commandHeldKeys = {};
  function syncKeyHeld(k) { return (+commandHeldKeys[k] || 0) > 0; }
  window.ptfSyncHoldCommandKeys = function (keys) {
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) {
      if (SYNC_KEYS.indexOf(k) > -1) commandHeldKeys[k] = (+commandHeldKeys[k] || 0) + 1;
    });
  };
  window.ptfSyncReleaseCommandKeys = function (keys) {
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) {
      if (!commandHeldKeys[k]) return;
      commandHeldKeys[k]--;
      if (commandHeldKeys[k] <= 0) delete commandHeldKeys[k];
    });
    if (Object.keys(state.dirty).some(function (k) { return !syncKeyHeld(k); })) schedulePush();
  };
  window.ptfSyncAcknowledgeCommandKeys = function (keys) {
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) {
      /* v34.39.66 (RIAL-COMPANION-KEEP): اگر نسخهٔ محلیِ همین کلید هنوز ردیفی بدون
         مهر سرور دارد (همراه/پیش‌نویس محلی)، ACK فرمان نباید پرچم ارسال را پاک کند؛
         وگرنه PULL-COMPANION یا پروجکشن بعدی همان ردیف را بی‌صدا حذف می‌کند. */
      if (k === 'ptf_crm_offers' && ptfOfferRowsWithoutServerStamp(rd(k)).length) {
        state.dirty[k] = Date.now();
        try { if (typeof window.ptfBEnqueueKeys === 'function') window.ptfBEnqueueKeys([k]); } catch (eOffAck) {}
        try { setSyncBadge('warn'); } catch (eOffAckBadge) {}
        schedulePush();
        return;
      }
      delete state.dirty[k];
      clearWriteFailure(k);
    });
    saveDirty();
  };
  /* Phase B and command projections use the same per-key ACK contract. A key is
     cleared only when the value acknowledged by the server is still the value in
     this tab; a newer local generation remains dirty for the next push. */
  window.ptfSyncAcknowledgeKeys = function (keys, submitted) {
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) {
      if (submitted && Object.prototype.hasOwnProperty.call(submitted, k) && !sameSyncJson(rd(k), submitted[k])) {
        state.dirty[k] = Date.now(); /* v34.9.1 */
        return;
      }
      delete state.dirty[k];
      clearWriteFailure(k);
    });
    saveDirty();
    try { setSyncBadge(Object.keys(state.dirty).length ? 'warn' : 'ok'); } catch (eBadge) {}
  };
  window.ptfSyncCommandKeyHeld = syncKeyHeld;
  /* قرارداد عمومی برای فرم‌ها: قبل از باز کردن عملیات حساس نیز می‌توانند همین
     گارد را بخوانند؛ اما wrapper setData پایین آخرین سد سراسری است. */
  window.ptfSyncCanWriteKey = function (k) { return SYNC_KEYS.indexOf(k) < 0 || syncAllowedKey(k); };
  window.ptfSyncPendingKeys = function () { return Object.keys(state.dirty); };
  /* v34.9.1 (TRANSPARENCY): سن کلیدهای در انتظار ارسال + رهایش امنِ کلیدهای لاگ/اعلان که
     نسخهٔ مرجعشان روی سرور است (union-merge). برای کلید کسب‌وکاری هرگز drop خودکار نیست. */
  window.ptfSyncDirtyInfo = function () {
    var now = Date.now();
    return Object.keys(state.dirty).map(function (k) {
      var v = state.dirty[k], num = (typeof v === 'number' && v > 0);
      return { k: k, since: num ? v : 0, ageSec: num ? Math.max(0, Math.round((now - v) / 1000)) : -1 };
    }).sort(function (a, b) { return b.ageSec - a.ageSec; });
  };
  /* v34.36.1 (SHARED-UNION PREDICATE — R3): کلیدهایی که سرور مقدارشان را با ادغامِ
     چند دستگاه ذخیره می‌کند (api/crm.php → sync_shared_union_key). watermark این سه
     کلید پس از ACKِ push جلو نمی‌رود: نسخهٔ ذخیره‌شدهٔ سرور union است نه عینِ
     payload ما، و pull بعدی باید ردیف سایر دستگاه‌ها را بیاورد. فهرست سفیدِ
     «رهایش امن» پایین هم دقیقاً همین سه کلید است. */
  function isSharedUnionKey(k) { return ['ptf_crm_audit', 'ptf_crm_notifs', 'ptf_crm_avatars'].indexOf(k) >= 0; }
  window.ptfSyncIsSharedUnionKey = isSharedUnionKey;
  window.ptfSyncDropDirtyKey = function (k) {
    if (['ptf_crm_audit', 'ptf_crm_notifs', 'ptf_crm_avatars'].indexOf(k) < 0) return false;
    delete state.dirty[k]; saveDirty();
    try { setSyncBadge(Object.keys(state.dirty).length ? 'warn' : 'ok'); } catch (eBadgeDrop) {}
    return true;
  };
  window.ptfSyncMarkPendingKeys = function (keys) {
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) {
      if (SYNC_KEYS.indexOf(k) < 0) return;
      /* v34.9.1: عدد = زمانِ dirty شدن (برای نمایش «چقدر وقت است مانده»).
         v34.36.1 (F7): بازنشانیِ مهر زمانی در هر تلاشِ ناموفق، سنِ واقعی کلید را
         صفر می‌کرد و یک کلیدِ گیرکرده همیشه «همین الان» دیده می‌شد. نخستین مهر
         زمانی حفظ می‌شود (مقدار بولی قدیمی true هم به مهر زمانی ارتقا می‌یابد). */
      var prev = state.dirty[k];
      if (typeof prev === 'number' && prev > 0) return;
      state.dirty[k] = Date.now();
    });
    saveDirty();
    if (Object.keys(state.dirty).length) { try { setSyncBadge('warn'); } catch (eBadge) {} }
  };
  /* v34.8.36 (FORBIDDEN-DROP — RCA نوار زرد پایدار personal_cheques، 2026-08-28):
     قرارداد مسیر legacy (pushDirty): کلیدی که سرور صراحتاً «خارج از allowlist نقش»
     اعلام کرد، «تغییر در انتظار ارسال» نیست — اگر dirty بماند، هر flush دوباره
     forbidden می‌دهد و نوار زرد برای همیشه می‌ماند (بن‌بست ابدی). این API همان
     قرارداد را برای مسیر فاز B فراهم می‌کند: dirty پاک، خطا ثبت، نشانگر 🟠. */
  window.ptfSyncDropForbiddenKeys = function (keys) {
    var dropped = [];
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) {
      if (state.dirty[k]) { delete state.dirty[k]; dropped.push(k); }
      clearWriteFailure(k);
    });
    if (dropped.length) {
      saveDirty();
      noteSyncError('sync', 'forbidden', 'forbidden-keys-dropped', 'کلیدهای خارج از allowlist نقش فعلی از صف sync حذف شد: ' + dropped.join('، '));
      try { audit('سیستم', '⛔ کلیدهای خارج از allowlist نقشِ فعلی از صف sync حذف شد: ' + dropped.join('، '), 'SYNC-RBAC'); } catch (eDropAudit) {}
    }
    try { setSyncBadge(Object.keys(state.dirty).length ? 'warn' : 'forbidden'); } catch (eDropBadge) {}
  };
  window.ptfSyncWriteFailures = function () { return Object.keys(state.writeFailures); };
  /* Read-only diagnostic baseline. It intentionally exposes counts/revisions and
     result classes, never tokens or business payloads. */
  window.ptfSyncDiagnosticsSnapshot = function () {
    var dirty = Object.keys(state.dirty || {}), queue = [];
    try { queue = Object.keys(JSON.parse(localStorage.getItem('ptf_b_queue') || '{}') || {}); } catch (eQueue) {}
    try {
      if (typeof window.ptfBPendingKeys === 'function') {
        window.ptfBPendingKeys().forEach(function (k) { if (queue.indexOf(k) < 0) queue.push(k); });
      }
    } catch (eBQueue) {}
    return {
      readOnly: true,
      phaseB: !!(typeof window.ptfBPhaseActive === 'function' && window.ptfBPhaseActive()),
      dirtyKeys: dirty,
      queueKeys: queue,
      writeFailures: Object.keys(state.writeFailures || {}),
      localRevision: state.lastRev,
      localKeyRevisions: krevs(),
      lastPushResult: state.lastPushResult,
      lastPullResult: state.lastPullResult,
      lastRejectReasons: Object.assign({}, state.lastRejectReasons || {}),
      latchResets: +state.latchResets || 0,
      projectionPreserved: Object.assign({}, state.projectionPreserved),
      /* v34.38.11: وضعیت مسیر pull اتمیک برای «تشخیص همگام‌سازی» تنظیمات — چرا bootstrap
         کامل نشد و کدام کلیدها روی سرور ناخوانا بوده‌اند. */
      atomicFailStreak: +state.atomicFailStreak || 0,
      lastAtomicFailure: state.lastAtomicFailure,
      unavailableKeys: (state.lastUnavailableKeys || []).slice(),
      bootstrapAttempt: +state.bootstrapAttempt || 0,
      lastError: readSyncLastError()
    };
  };
  function noteWriteFailure(k, reason) {
    state.writeFailures[k] = String(reason || 'ذخیرهٔ پایدار مرورگر ناموفق بود');
    try { setSyncBadge('writefail'); } catch (eB) {}
    try {
      if (typeof ptfToast === 'function') ptfToast('⛔ تغییر در «' + String(k).replace('ptf_crm_', '') + '» حتی روی این دستگاه پایدار نشد؛ ثبت را تکرار کنید و تب را نبندید. علت: ' + state.writeFailures[k], 'warn');
    } catch (eT) {}
  }
  function clearWriteFailure(k) { if (state.writeFailures[k]) delete state.writeFailures[k]; }
  window.ptfSyncNotifyWriteFailure = noteWriteFailure;
  var pushWaiters = [];
  function notifyPushWaiters(ok, extra) {
    var w = pushWaiters.splice(0);
    w.forEach(function (fn) { try { fn(!!ok, extra || {}); } catch (eW) {} });
  }

  /* ---------- رهگیری تغییرات: wrap setData ---------- */
  window.ptfSyncNotifyDirty = function (k) {
    if (SYNC_KEYS.indexOf(k) > -1 && !state.pulling) {
      /* projection یک فرمان درحال اجرا نباید هم‌زمان وارد data_push عمومی شود؛
         اما ویرایش هم‌زمان نباید ناپدید شود. باقیماندهٔ dirty پس از release ارسال می‌شود. */
      if (syncKeyHeld(k)) {
        state.dirty[k] = true;
        saveDirty();
        try { setSyncBadge('warn'); } catch (eHeldBadge) {}
        return;
      }
      /* کلیدی که سرور برای نقش فعلی نمی‌پذیرد نباید «تغییر ذخیره‌نشده» محسوب شود؛
         به‌ویژه audit داخلیِ خود sync نباید dirty را پس از پاکسازی دوباره بسازد. */
      if (k === 'ptf_crm_audit' && !syncAllowedKey(k)) {
        if (state.dirty[k]) { delete state.dirty[k]; saveDirty(); }
        return;
      }
      state.dirty[k] = true;
      saveDirty(); // v33.2.1: persist dirty keys
      try { setSyncBadge('warn'); } catch (eBdg) {}
      /* With Phase B active, client-server.js owns the transport timer/queue. Keeping
         state.dirty for the shared banner/ACK is useful, but a second push engine is
         not allowed to send the same generation in parallel. */
      try {
        if (typeof window.ptfBPhaseActive === 'function' && window.ptfBPhaseActive()) {
          if (typeof window.ptfBEnqueueKeys === 'function') window.ptfBEnqueueKeys([k]);
          return;
        }
      } catch (ePhase) {}
      schedulePush();
    }
  };

  /* یکسان‌بودن داده باید معنایی باشد، نه صرفاً برابر بودن رشته JSON. بعضی migrationها
     یا فرم‌ها همان object را با ترتیب property متفاوت دوباره می‌نویسند؛ مقایسهٔ رشته‌ای
     آن را «تغییر جدید» می‌دید، push می‌کرد و پس از refresh بنر زرد دائمی می‌ساخت.
     ترتیب آرایه عمداً حفظ می‌شود، چون در رکوردهای CRM می‌تواند معنا داشته باشد. */
  function sameSyncJson(a, b) {
    if (a === b) return true;
    try {
      function normalize(v) {
        if (!v || typeof v !== 'object') return v;
        if (Array.isArray(v)) return v.map(normalize);
        var out = {};
        Object.keys(v).sort().forEach(function (key) { out[key] = normalize(v[key]); });
        return out;
      }
      return JSON.stringify(normalize(JSON.parse(a))) === JSON.stringify(normalize(JSON.parse(b)));
    } catch (e) { return false; }
  }
  var _setData = window.setData;
  window.setData = function (k, d) {
    /* آخرین سد سراسری: هیچ فرم نباید بتواند دادهٔ یک کلید Sync را با نقش
       نامجاز فقط محلی بنویسد و بعد پیام «ثبت شد» نشان دهد. */
    /* audit یک log داخلی و غیرکسب‌وکاری است: نقش محدود آن را محلی ثبت می‌کند،
       اما ptfSyncNotifyDirty طبق گارد اختصاصی آن را به سرور نمی‌فرستد. جلوگیری
       از write محلی audit باعث بنر قرمز کاذب بعد از هر عملیات می‌شد. */
    if (SYNC_KEYS.indexOf(k) > -1 && k !== 'ptf_crm_audit' && !syncAllowedKey(k)) {
      noteWriteFailure(k, 'نقش فعلی اجازهٔ ثبت/همگام‌سازی این بخش را ندارد');
      return false;
    }
    /* چند migration/repair در boot همان مقدار قبلی را دوباره setData می‌کنند
       (نمونه قطعی: ptfDupAckSet("") روی ptf_crm_settings). فقط تغییر واقعی dirty است. */
    var before = SYNC_KEYS.indexOf(k) > -1 ? rd(k) : null;
    var saveResult;
    try { saveResult = _setData(k, d); }
    catch (eWrite) {
      noteWriteFailure(k, (eWrite && eWrite.message) || 'خطای نوشتن در حافظهٔ مرورگر');
      return false;
    }
    var after = SYNC_KEYS.indexOf(k) > -1 ? rd(k) : null;
    /* storage-quota و فاز B در خطای پایدارسازی false برمی‌گردانند. اگر نویسندهٔ
       قدیمی undefined برگرداند، فقط تفاوت واقعی before/after ملاک است. */
    if (saveResult === false) {
      noteWriteFailure(k, 'فضای مرورگر یا صف آفلاین نتوانست تغییر را پایدار کند');
      return false;
    }
    clearWriteFailure(k);
    /* v34.38.1 (LIST-RENDER-N1): ابطال کش کوتاه‌مدت نام مشتری پس از نوشتن موفق. */
    if (k === 'ptf_crm_customers' && typeof window.ptfCustCacheDrop === 'function') { try { window.ptfCustCacheDrop(); } catch (eCC) {} }
    if (!sameSyncJson(before, after)) window.ptfSyncNotifyDirty(k);
    return saveResult;
  };

  function schedulePush() {
    /* Phase B has the single transport owner. Rebuild its queue from the shared dirty
       registry (important after refresh) and never schedule sync.js pushDirty in
       parallel. */
    try {
      if (typeof window.ptfBPhaseActive === 'function' && window.ptfBPhaseActive()) {
        if (typeof window.ptfBEnqueueKeys === 'function') window.ptfBEnqueueKeys(Object.keys(state.dirty));
        clearTimeout(state.pushTimer);
        state.pushTimer = setTimeout(function () {
          try { pushViaPhaseB(); } catch (eBFlush) {}
        }, 500);
        return;
      }
    } catch (ePhase) {}
    // v31.7.3 BUG-AUDIT-005-SYNC-TIMING: کاهش debounce برای کلیدهای بحرانی
    // کاربر می‌خواهد تغییرات مالی بلافاصله sync شوند — نه پس از ۴ ثانیه.
    // برای کلیدهای حیاتی: ۵۰۰ms debounce. برای بقیه: ۴s.
    var hasUrgent = Object.keys(state.dirty).some(function(k) {
      return URGENT_SYNC_KEYS.indexOf(k) > -1;
    });
    clearTimeout(state.pushTimer);
    state.pushTimer = setTimeout(pushDirty, hasUrgent ? 500 : 4000);
  }

  /* ===== v14.7 (US-382 — سپر ضد داده‌صفر، ریشه حادثه پاک شدن مشتریان) =====
     ① کلاینت: کلید اصلی که آخرین pull آن ناخالی بود، با فهرست خالی push نمی‌شود (هشدار یک‌باره).
     ② آشکارساز افت انبوه: کاهش >۵۰٪ رکورد کلیدهای حیاتی → audit + اعلان فوری admin/chairman. */
  /* v34.38.12 (GUARD-BLINDSPOT — RCA حذف ۶۸ درخواست تأمین): فهرست دستی، ptf_crm_rfqsmart
     را نداشت؛ نه سپر ضد داده‌صفر روی آن کار می‌کرد و نه آشکارساز افت انبوه. حالا همهٔ
     مجموعه‌های همگام‌شونده زیر سپرند (کلیدهای آبجکتی خودبه‌خود نادیده گرفته می‌شوند،
     چون هر دو تابع فقط روی Array عمل می‌کنند) و هر کلید جدیدی خودکار پوشش می‌گیرد. */
  var GUARD_KEYS = SYNC_KEYS.slice();
  function guardCounts() { try { return JSON.parse(localStorage.getItem('ptf_guard_counts') || '{}'); } catch (e) { return {}; } }
  function saveGuardCounts(c) { try { localStorage.setItem('ptf_guard_counts', JSON.stringify(c)); } catch (e) {} }
  /* v34.38.12: مبنای سپر نباید از یک «نمای ناقص» به‌روز شود. اگر آینهٔ فاز B فعال
     ولی هنوز آب‌رسانی نشده باشد، rd() برای کلیدهای offloadشده null می‌دهد و نسخهٔ
     قبلی همان صفر را به‌عنوان مبنا ثبت می‌کرد — یعنی سپر خودش خلع‌سلاح می‌شد. */
  function mirrorUnhydrated() {
    try { return !!(typeof window.ptfBMirrorActive === 'function' && window.ptfBMirrorActive() && !window.ptfBIdbHydrated); } catch (eM) { return false; }
  }
  window.ptfSyncMirrorUnhydrated = mirrorUnhydrated;
  window.ptfUpdateGuardCounts = function () {
    if (mirrorUnhydrated()) return false;
    var c = guardCounts();
    GUARD_KEYS.forEach(function (k) {
      try {
        var raw = rd(k);
        if (raw === null || raw === undefined || raw === '') return; /* ناشناخته ≠ صفر */
        var a = JSON.parse(raw);
        if (Array.isArray(a)) c[k] = a.length;
      } catch (e) {}
    });
    saveGuardCounts(c);
    return true;
  };
  function massDropCheck() {
    try {
      if (mirrorUnhydrated()) return; /* v34.38.12: نمای ناقص = هشدار کاذب */
      var c = guardCounts();
      GUARD_KEYS.forEach(function (k) {
        var prev = +c[k] || 0;
        if (prev < 4) return; /* داده کم — افت معنادار نیست */
        var now = 0;
        try { var a = JSON.parse(rd(k) || '[]'); now = Array.isArray(a) ? a.length : prev; } catch (e) { return; }
        if (now < prev / 2) {
          var lbl = k.replace('ptf_crm_', '');
          try { audit('سیستم', '🚨 هشدار افت انبوه داده (US-382): ' + lbl + ' از ' + prev + ' به ' + now + ' رکورد کاهش یافت', k); } catch (eA) {}
          if (typeof notify === 'function') {
            try { notify({ toRoles: ['admin', 'chairman'], title: '🚨 هشدار: تعداد رکوردهای «' + lbl + '» از ' + prev + ' به ' + now + ' کاهش یافت — اگر عمدی نبوده فورا از تنظیمات → بک‌آپ‌های سرور بازگردانی کنید', kind: 'data_risk', channels: ['cart'], link: { panel: 'set' }, actionable: true, dkey: 'data-drop-' + lbl }); } catch (eN) {}
          }
        }
        c[k] = now;
      });
      saveGuardCounts(c);
    } catch (e) {}
  }

  function authHeaders(json) {
    var h = json ? { 'Content-Type': 'application/json' } : {};
    try { var t = (typeof ptfAuthToken === 'function' ? ptfAuthToken() : ''); if (t) h['X-CRM-Token'] = t; } catch (e) {}
    if (json) h['X-CRM-Role'] = curRole();
    return h;
  }
  function hasSyncToken() {
    /* v34.8.43 (R5/T4-1b): نشست JS (SS) یا کوکی HttpOnly — کوکی برای تب‌های تازه کافی است
       چون سرور در نبود هدر از آن می‌پذیرد. */
    try { if (typeof window.ptfAuthOk === 'function' && window.ptfAuthOk()) return true; } catch (eA) {}
    try {
      return !!(typeof ptfAuthToken === 'function' ? ptfAuthToken() : '');
    } catch (e) { return false; }
  }

  /* ============ v34.7.91 (SYNC-DIAG-001) — خود-تشخیص همگام‌سازی ============
     تغییر منطق نوشتن/سینک نمی‌دهد؛ فقط:
       ۱) آخرین خطای push/pull را ثبت می‌کند (برای مشاهده در تنظیمات).
       ۲) «تست اتصال» با اکشن محافظت‌شده data_rev انجام می‌شود تا علاوه بر رسیدن
          به سرور، معتبر بودن نشست/توکن هم بررسی شود (users_get اکشن عمومی است و
          با نشست منقضی هم 200 می‌گرفت — ریشهٔ پیام گمراه‌کننده «اتصال برقرار است»).
       ۳) باکس «تشخیص همگام‌سازی» در تنظیمات نمایش داده شده و فقط‌خواندنی است. */
  function noteSyncError(scope, status, reason, detail) {
    try {
      var detailText = '';
      if (detail && typeof detail === 'object') {
        detailText = detail.error || detail.reason || detail.transportError || detail.detail || '';
      } else detailText = detail == null ? '' : String(detail);
      localStorage.setItem('ptf_sync_last_error', JSON.stringify({
        t: new Date().toISOString(),
        fa: (typeof faDateTime === 'function' ? faDateTime() : String(new Date().toLocaleString('fa-IR'))),
        scope: scope, status: status || '', reason: reason || '',
        detail: String(detailText || ''),
        keys: Object.keys(state.dirty || {})
      }));
    } catch (e) {}
  }
  function readSyncLastError() {
    try { return JSON.parse(localStorage.getItem('ptf_sync_last_error') || 'null'); } catch (e) { return null; }
  }
  window.ptfSyncLastError = readSyncLastError;
  /* v34.36.1 (P0-3): ثبت خطای دائمی برای مسیر فاز B هم در دسترس باشد. پیش از این
     فقط push/pull مسیر legacy خطا را ثبت می‌کردند، بنابراین شکست «انتقال یک‌باره»
     هیچ ردی در «تشخیص همگام‌سازی» به جا نمی‌گذاشت (F4: کاربر تنها یک alert مبهم
     «network» می‌دید و هیچ فارِنسیکی وجود نداشت). */
  window.ptfSyncNoteError = noteSyncError;
  window.ptfSyncServerStatus = function (cb) {
    /* اگر توکن نیست، نیازی به درخواست نیست: data_rev محافظت‌شده است و 401 می‌دهد. */
    if (!hasSyncToken()) { if (cb) cb({ status: 'needLogin', error: 'نشست/توکن یافت نشد' }); return; }
    var revStatusUrl = API + '?action=' + 'data_rev';
    fetch(revStatusUrl, { headers: authHeaders(false) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok) { if (cb) cb({ status: 'online', error: '' }); return; }
        /* v34.8.6: فقط نشانه‌های قطعی auth نشست را needLogin می‌کند (نه هر خطای حاوی «token») */
        var _e = String((d && d.error) || '');
        if (d && (d.needLogin === true || _e === 'authentication_required' || _e === 'Authentication required' || /^invalid or expired token/i.test(_e))) {
          if (cb) cb({ status: 'needLogin', error: _e || 'نشست منقضی' });
          return;
        }
        if (cb) cb({ status: 'error', error: _e || 'خطای سرور' });
      })
      .catch(function () { if (cb) cb({ status: 'offline', error: 'عدم دسترسی به سرور' }); });
  };
  function diagCounts() {
    var dirty = {}, queue = {};
    try { dirty = JSON.parse(localStorage.getItem('ptf_sync_dirty') || '{}') || {}; } catch (e) {}
    try { queue = JSON.parse(localStorage.getItem('ptf_b_queue') || '{}') || {}; } catch (e) {}
    /* v34.36.1 (F5): وقتی فاز B روشن است صف آفلاین به IDB منتقل و از LS پاک می‌شود
       (v34.8.34/W1)؛ خواندنِ تنها LS، باکس تشخیص را «صف: خالی» نشان می‌داد درحالی‌که
       کلید واقعاً در انتظار ارسال بود — یعنی همان نشانهٔ گمراه‌کننده‌ای که عیب‌یابی
       بن‌بست «۴۸ از ۴۹» را سخت کرد. مرجع زندهٔ فاز B با این LS union می‌شود. */
    try {
      if (typeof window.ptfBPendingKeys === 'function') {
        (window.ptfBPendingKeys() || []).forEach(function (k) { if (!queue[k]) queue[k] = 1; });
      }
    } catch (eQDiag) {}
    var writeFail = Object.keys(state.writeFailures || {});
    return {
      dirty: Object.keys(dirty || {}), queue: Object.keys(queue || {}),
      writeFailures: writeFail, hasToken: hasSyncToken()
    };
  }
  /* v34.38.20 (OFFER-INTEGRITY-DIAG): وقتی کلید پیشنهادها با «ردِ سپر یکپارچگی»
     (rejected+conflicts) در صف می‌ماند، علت تقریباً همیشه یک پیشنهادِ ثبت‌نشده روی
     همین دستگاه است (data_push عمومی حق ایجاد پیشنهاد تازه را ندارد — فقط
     register_offer). این توابع شماره‌های روی سرور را می‌گیرند و پیشنهادهای محلیِ
     غایب از سرور را پیدا می‌کنند تا پنل، مقصر را به نام نشان دهد و دکمهٔ ذخیره
     بن‌بست نشود. */
  window.ptfSyncOfferServerNos = function (cb) {
    try {
      if (typeof window.ptfCollectionQuery !== 'function') { cb(null); return; }
      var nos = {}, page = 1;
      (function next() {
        window.ptfCollectionQuery('ptf_crm_offers', { page: page, pageSize: 100, fields: 'no' }, function (r) {
          if (!r || !r.ok) { cb(null); return; }
          (r.rows || []).forEach(function (row) {
            var n = row && row.no != null ? String(row.no).trim() : '';
            if (n) nos[n] = 1;
          });
          if (page < (r.pages || 1)) { page++; next(); }
          else cb(nos);
        });
      })();
    } catch (e) { cb(null); }
  };
  window.ptfSyncOfferUnregisteredNos = function (serverNos) {
    var out = [];
    try {
      var raw = rd('ptf_crm_offers');
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) arr = [];
      arr.forEach(function (o) {
        if (!o || o.no == null) return;
        var n = String(o.no).trim();
        if (!n) return;
        if (serverNos && serverNos[n]) return;
        if (out.indexOf(n) < 0) out.push(n);
      });
    } catch (e) {}
    return out;
  };
  window.ptfSyncOfferIntegrityScan = function () {
    var el = document.getElementById('ptfSyncDiagBody');
    if (el) el.insertAdjacentHTML('afterbegin', '<div style="margin:0 0 6px;color:#0e7490">در حال بررسی شماره‌های پیشنهاد روی سرور…</div>');
    window.ptfSyncOfferServerNos(function (nos) {
      if (!el) return;
      if (!nos) {
        el.insertAdjacentHTML('afterbegin', '<div style="color:#b91c1c">بررسی ناموفق بود — نقش/اتصال/نشست را بررسی کنید.</div>');
        return;
      }
      var unregistered = window.ptfSyncOfferUnregisteredNos(nos);
      if (!unregistered.length) {
        el.insertAdjacentHTML('afterbegin', '<div style="color:#047857">✅ همهٔ پیشنهادهای این دستگاه روی سرور ثبت شده‌اند؛ یک‌بار «⬆ تلاش مجدد ارسال» بزنید.</div>');
      } else {
        var list = unregistered.slice(0, 6).join('، ') + (unregistered.length > 6 ? ' …' : '');
        /* v34.39.66 (RIAL-COMPANION-REG): تا دیروز تنها راه این بود که کاربر هر سند را
           دستی باز و ذخیره کند. حالا ثبت خودکار: فقط ردیف‌هایی که «همراهِ یک پدرِ
           ثبت‌شده» هستند از مسیر رسمی register_offer ثبت می‌شوند؛ بقیه (پیش‌نویس‌های
           نیمه‌کاره) دست‌نخورده می‌مانند تا کسی بی‌خواسته سند ناقص منتشر نکند. */
        if (window.ptfSyncOfferRegisterUnregistered) window.ptfSyncOfferRegisterUnregistered(unregistered, nos, el);
        el.insertAdjacentHTML('afterbegin', '<div style="color:#b45309">🔴 ' + unregistered.length + ' پیشنهادِ ثبت‌نشده پیدا شد: ' + escP(list) +
          '<br><small>همراه‌های ریالی/ارزی که پدرشان روی سرور ثبت است، با دکمهٔ «📤 ثبت رسمی همراه‌ها» خودکار ثبت می‌شوند. سایر ردیف‌ها را در ماژول پیشنهادها باز و «ذخیره» کنید، یا اگر زائدند حذف کنید.</small></div>');
      }
    });
  };
  /* ═══ v34.39.66 (COMPANION-SWEEP) ═══
     جاروی یتیم‌ها: هر ردیف محلیِ فاقد مهر سرور که «همراه» است (rialOf/fxOf) و پدرش
     روی سرور ثبت است، از مسیر رسمی register_offer ثبت می‌شود. فقط همین دسته —
     پیش‌نویس‌های نیمه‌کارهٔ کاربر هرگز خودکار منتشر نمی‌شوند. */
  window.ptfSyncOfferRegisterUnregistered = function (unregisteredNos, serverNos, hostEl) {
    var el = hostEl || document.getElementById('ptfSyncDiagBody');
    var candidates = [];
    try {
      var arr = JSON.parse(rd('ptf_crm_offers') || '[]');
      if (!Array.isArray(arr)) arr = [];
      arr.forEach(function (o) {
        if (!o || o.no == null) return;
        var no = String(o.no).trim();
        if (!no || (unregisteredNos && unregisteredNos.indexOf(no) < 0)) return;
        if (String(o.serverRegisteredAt || '').trim()) return;
        if (o._serverState === 'sending') return;
        var parent = String(o.rialOf || o.fxOf || '').trim();
        if (!parent || !serverNos || !serverNos[parent]) return;
        if (!o.fxConvert || typeof o.fxConvert !== 'object') return;
        candidates.push(o);
      });
    } catch (eScan) { candidates = []; }
    if (!candidates.length) return 0;
    if (el) {
      el.insertAdjacentHTML('afterbegin', '<div id="ptfCompanionSweep" style="margin:0 0 6px"><button class="bt bt-o" onclick="ptfSyncOfferRegisterUnregisteredRun()">📤 ثبت رسمی همراه‌ها (' + candidates.length + ')</button> ' +
        '<small style="color:#64748b">همراه‌های ریالی/ارزی ثبت‌نشده — از مسیر رسمی سرور ثبت می‌شوند</small></div>');
    }
    window._ptfCompanionSweepRows = candidates.slice(0, 40);
    return candidates.length;
  };
  window.ptfSyncOfferRegisterUnregisteredRun = function () {
    var rows = window._ptfCompanionSweepRows || [];
    if (!rows.length) { try { ptfToast('همراه ثبت‌نشده‌ای برای ثبت رسمی پیدا نشد.', 'info'); } catch (e0) {} return; }
    if (typeof window.ptfOfferRegisterCompanion !== 'function') {
      try { ptfToast('لایهٔ فرمان در دسترس نیست؛ صفحه را یک‌بار تازه کنید.', 'warn'); } catch (e1) {}
      return;
    }
    var ok = 0, fail = 0, left = rows.length;
    var finishOne = function () {
      left--;
      if (left > 0) return;
      try { audit('پیشنهادها', '📤 ثبت رسمی همراه‌ها: ' + ok + ' موفق، ' + fail + ' ناموفق', ''); } catch (eA) {}
      try { ptfToast('📤 ثبت رسمی همراه‌ها: ' + ok + ' موفق' + (fail ? ' — ' + fail + ' ناموفق (پنل را بررسی کنید)' : ''), fail ? 'warn' : 'ok'); } catch (eT) {}
      try { if (typeof renderOffers === 'function') renderOffers(); } catch (eR) {}
      try { if (typeof window.ptfSyncDiagnosticsRefresh === 'function') window.ptfSyncDiagnosticsRefresh(); } catch (eD) {}
    };
    rows.forEach(function (row) {
      window.ptfOfferRegisterCompanion(row, { source: 'companion-sweep' }, function (r) {
        if (r && r.ok) ok++; else fail++;
        finishOne();
      });
    });
    return true;
  };
  window.ptfSyncDiagnosticsHtml = function () {
    return '<hr style="border:none;border-top:1px solid var(--brd);margin:16px 0">' +
      '<h4 style="margin:0 0 8px">🔎 تشخیص همگام‌سازی</h4>' +
      '<div id="ptfSyncDiagBody" style="background:#f8fafc;border:1px solid var(--brd);border-radius:12px;padding:12px 14px;font-size:12.5px;line-height:1.9"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
      '<button class="bt" onclick="ptfSyncRunDiagnostics()">🔄 بررسی اتصال/نشست</button>' +
      '<button class="bt bt-o" onclick="ptfSyncFlushNow(function(ok){ if(typeof ptfToast===\'function\') ptfToast(ok?\'همگام‌سازی انجام شد؛ همهٔ تغییرات ارسال شد\':\'هنوز تغییرات ارسال‌نشده در صف است؛ نوار وضعیت را ببینید\', ok?\'ok\':\'warn\'); })">⬆ تلاش مجدد ارسال</button>' +
      /* v34.38.11: دریافت کامل مجدد — برای وقتی کاربر گزارش می‌دهد «داده کامل بارگذاری نشد». */
      '<button class="bt bt-o" onclick="ptfSyncFullResync(function(r){ if(typeof ptfToast===\'function\') ptfToast((r&&r.ok!==false)?(\'✅ دریافت کامل انجام شد (\'+(+r.applied||0)+\' بخش به‌روز شد)\'):(\'⚠️ دریافت کامل انجام نشد — علت: \'+((r&&r.reason)||\'نامشخص\')), (r&&r.ok!==false)?\'ok\':\'warn\'); if(typeof ptfSyncDiagnosticsRefresh===\'function\') ptfSyncDiagnosticsRefresh(); })">⬇ دریافت کامل مجدد</button>' +
      '</div>';
  };
  window.ptfSyncDiagnosticsRefresh = function () {
    var el = document.getElementById('ptfSyncDiagBody');
    if (!el) return;
    var c = diagCounts();
    var last = readSyncLastError();
    /* v34.36.1 (P0-3): دامنهٔ «migration» هم ثبت می‌شود (شکست انتقال یک‌باره)؛
       پیش از این هر دامنهٔ غیر push «دریافت (pull)» نشان داده می‌شد = برچسب گمراه‌کننده. */
    var SCOPE_LABEL = { push: 'ارسال (push)', pull: 'دریافت (pull)', migration: 'انتقال یک‌باره', sync: 'همگام‌سازی', diag: 'تشخیص اتصال' };
    var statusLine = last
      ? ('<b>آخرین خطا:</b> ' + escP(SCOPE_LABEL[last.scope] || (last.scope === 'push' ? 'ارسال (push)' : 'دریافت (pull)')) + ' — ' +
         escP(last.status || '') + ' ' + escP(last.reason || '') + (last.detail ? ' — ' + escP(last.detail) : '') +
         ' <small style="color:#94a3b8">(' + escP(last.fa || last.t || '') + ')</small>')
      : '<b>آخرین خطا:</b> <span style="color:#059669">در این نشست خطای ثبت‌شده‌ای نیست</span>';
    var tokenLine = c.hasToken
      ? '<span style="color:#059669">✅ توکن نشست روی این دستگاه هست</span>'
      : '<span style="color:#b45309">⚠️ توکن نشست موجود نیست — اگر ذخیره/تغییرات رد می‌شود، دوباره وارد شوید</span>';
    var dirtyLine = c.dirty.length
      ? '<span style="color:#b45309">⚠️ ' + c.dirty.length + ' کلید در صف ارسال (dirty): ' + escP(c.dirty.slice(0, 8).join('، ')) + (c.dirty.length > 8 ? ' ...' : '') + '</span>'
      : '<span style="color:#059669">✅ تغییر معلق‌ای در صف نیست</span>';
    var queueLine = c.queue.length
      ? '<span style="color:#b45309">⚠️ ' + c.queue.length + ' کلید در صف آفلاین (فاز B): ' + escP(c.queue.slice(0, 8).join('، ')) + '</span>'
      : '<span style="color:#059669">🔵 صف آفلاین فاز B خالی است</span>';
    var writeLine = c.writeFailures.length
      ? '<span style="color:#b91c1c">🔴 ' + c.writeFailures.length + ' کلید مشکل حافظهٔ محلی؛ تب را نبندید: ' + escP(c.writeFailures.join('، ')) + '</span>'
      : '<span style="color:#059669">✅ حافظهٔ محلی برای رکوردها در این نشست خطای ثبت نداده</span>';
    /* v34.38.11: وضعیت دریافت کامل (bootstrap) — گزارش «داده کامل نمی‌آید» باید در همین
       کادر پاسخ داشته باشد: bootstrap موفق شده یا نه، آخرین علت شکست مسیر اتمیک چه بوده
       و کدام کلیدها را سرور ناخوانا اعلام کرده است. */
    var boot = state.bootstrapped
      ? '<span style="color:#059669">✅ دریافت کامل اولیه انجام شده است</span>'
      : '<span style="color:#b45309">⚠️ دریافت کامل اولیه هنوز تکمیل نشده (تلاش ' + (+state.bootstrapAttempt || 0) + ')</span>';
    if (state.lastAtomicFailure && state.lastAtomicFailure.reason) {
      boot += '<br><small style="color:#94a3b8">آخرین علت شکست دریافت اتمیک: ' + escP(state.lastAtomicFailure.reason) + '</small>';
    }
    if ((state.lastUnavailableKeys || []).length) {
      boot += '<br><span style="color:#b45309">⚠️ کلیدهای ناخوانا روی سرور (نسخهٔ محلی حفظ شد): ' + escP(state.lastUnavailableKeys.slice(0, 8).join('، ')) + '</span>';
    }
    /* v34.38.20 (OFFER-INTEGRITY-DIAG): اگر کلید پیشنهادها با «ردِ سپر یکپارچگی»
       سرور در صف مانده، به‌جای زردِ بی‌توضیح، علت و دکمهٔ تشخیص نشان داده می‌شود. */
    var offerLine = '';
    try {
      var _lp = state.lastPushResult || {};
      var _offerInQ = c.dirty.indexOf('ptf_crm_offers') >= 0 || c.queue.indexOf('ptf_crm_offers') >= 0;
      var _offerRej = Array.isArray(_lp.rejected) && _lp.rejected.indexOf('ptf_crm_offers') >= 0;
      var _offerCnf = Array.isArray(_lp.conflicts) && _lp.conflicts.indexOf('ptf_crm_offers') >= 0;
      if (_offerInQ && (_offerRej || _offerCnf)) {
        offerLine = '<div style="color:#b45309">⚠️ پیشنهادها توسط «سپر یکپارچگی» سرور رد شده — معمولاً یک پیش‌نویس روی این دستگاه است که روی سرور ثبت نشده.' +
          '<br><button class="bt bt-o" style="margin-top:4px" onclick="ptfSyncOfferIntegrityScan()">🔍 بررسی پیشنهادهای ثبت‌نشده</button></div>';
      }
    } catch (eOfferLine) {}
    /* v34.39.78 (REJECT-TRANSPARENCY): دلیل دقیق «تأیید نشد» برای هر کلید.
       پیش از این کاربر فقط «N تغییر تأیید نشده» می‌دید و نمی‌دانست کدام کلید و
       چرا (حجم/نقش/سپر داده‌صفر/تعارض). */
    var rejectLine = '';
    try {
      var _rr = state.lastRejectReasons || ((state.lastPushResult || {}).rejectReasons) || {};
      var _rk = Object.keys(_rr);
      if (_rk.length) {
        var RL = {
          empty_array_shield: 'کپی محلی خالی بود و سرور داده دارد → از سرور بازخوانی می‌شود',
          payload_too_large: 'بزرگ‌تر از سقف ۸MB — نیاز به تخلیهٔ پیوست/بایگانی',
          not_syncable_key: 'کلید در فهرست همگام‌سازی نیست',
          payload_not_string: 'payload به‌صورت رشته ارسال نشد',
          role_forbidden: 'خارج از allowlist نقش فعلی — با نقش مجاز وارد شوید',
          rejected: 'رد شده توسط سپر داده/یکپارچگی سرور',
          skipped: 'رد شده توسط سرور (قابل تلاش آرام)',
          unacknowledged: 'سرور برای این کلید تأیید صریح نفرستاد'
        };
        var _rows = _rk.slice(0, 6).map(function (k) {
          return '<div>• <b dir="ltr">' + escP(String(k).replace('ptf_crm_', '')) + '</b> — ' + escP(RL[_rr[k]] || _rr[k]) + '</div>';
        }).join('');
        rejectLine = '<div style="color:#b45309;border-top:1px dashed var(--brd);margin-top:6px;padding-top:6px">' +
          '🔎 <b>دلیل تأییدنشدن کلیدها:</b>' + _rows +
          (_rk.length > 6 ? '<div><small>و ' + (_rk.length - 6) + ' کلید دیگر…</small></div>' : '') +
          '<small style="color:#64748b">کلیدهای «قطعی» با تلاش آرام (هر ۵ دقیقه) یا اولین ویرایش بعدی دوباره ارسال می‌شوند؛ دادهٔ محلی محفوظ است.</small></div>';
      }
      if (+state.latchResets > 0) {
        rejectLine += '<div style="color:#0e7490"><small>♻️ ' + (+state.latchResets) + ' بار قفلِ درخواستِ بی‌پاسخ به‌صورت خودکار آزاد شد (بدون reload).</small></div>';
      }
    } catch (eRejLine) {}
    el.innerHTML = '<div>' + tokenLine + '</div>' +
      '<div>' + boot + '</div>' +
      '<div>' + dirtyLine + '</div>' +
      '<div>' + queueLine + '</div>' +
      '<div>' + writeLine + '</div>' +
      offerLine + rejectLine +
      '<div style="border-top:1px dashed var(--brd);margin-top:6px;padding-top:6px">' + statusLine + '</div>';
  };
  window.ptfSyncRunDiagnostics = function () {
    var el = document.getElementById('ptfSyncDiagBody');
    if (el) el.innerHTML = '<div style="color:#0e7490">در حال بررسی اتصال و نشست…</div>';
    window.ptfSyncServerStatus(function (r) {
      /* v34.38.20 (OFFER-INTEGRITY-DIAG): «بررسی اتصال» نباید خطای واقعی push/pull/
         migration را با یک diag-ok بازنویسی کند؛ نتیجهٔ «اتصال اوکی» فقط در بنر موقتِ
         همین کادر نمایش داده می‌شود و آخرین خطای واقعی دست‌نخورده می‌ماند. */
      if (r.status !== 'online') noteSyncError('diag', r.status || 'error', r.error || '', r);
      /* اول وضعیت پایه را بازنویسی کن، سپس خط «نتیجهٔ بررسی» را بالای آن بگذار تا پاک نشود. */
      if (el) window.ptfSyncDiagnosticsRefresh();
      if (el) el.insertAdjacentHTML('afterbegin', '<div style="margin:0 0 6px;padding:6px 8px;border-radius:8px;background:' +
        (r.status === 'online' ? '#ecfdf5' : r.status === 'needLogin' ? '#fef3c7' : r.status === 'offline' ? '#fee2e2' : '#fef3c7') + ';border:1px solid ' +
        (r.status === 'online' ? '#a7f3d0' : r.status === 'needLogin' ? '#fde68a' : r.status === 'offline' ? '#fecaca' : '#fde68a') + '">' +
        (r.status === 'online'
          ? '<span style="color:#047857">✅ سرور در دسترس است و نشست/توکن معتبر است</span>'
          : r.status === 'needLogin'
            ? '<span style="color:#b45309">⚠️ نشست/توکن منقضی شده — دوباره وارد شوید</span>'
            : r.status === 'offline'
              ? '<span style="color:#b91c1c">❌ عدم دسترسی به سرور — وای‌فای/اینترنت را بررسی کنید</span>'
              : '<span style="color:#b45309">⚠️ خطای سرور: ' + escP(r.error || 'نامشخص') + '</span>') +
        '</div>');
    });
  };
  /* v33.20.0 (آینهٔ خالدار): کلیدهای سنگین فاز B در حافظه/IndexedDB نگهداری می‌شوند.
     rd/wr مسیر «رشتهٔ کلید» را از client-server.js می‌پرسند؛ fallback = localStorage مثل قبل. */
  function rd(k) {
    try { if (typeof window.ptfBRead === 'function') { var v = window.ptfBRead(k); if (v !== null) return v; } } catch (e) {}
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function wr(k, s) {
    /* همهٔ writeهای داخلی sync (pull/merge/projection) باید cache خواندن فاز B را
       نیز عوض کنند؛ این مسیر setData و صف push را عمداً فعال نمی‌کند. */
    /* v34.38.1 (LIST-RENDER-N1): ابطال کش کوتاه‌مدت نام مشتری (تغییر بین‌دستگاهی هم). */
    if (k === 'ptf_crm_customers' && typeof window.ptfCustCacheDrop === 'function') { try { window.ptfCustCacheDrop(); } catch (eCCW) {} }
    try {
      if (typeof window.ptfBApplyServerProjection === 'function') return window.ptfBApplyServerProjection(k, s, 0);
      if (typeof window.ptfBMirror === 'function' && window.ptfBMirror(k, s)) return true;
    } catch (e) {}
    try { localStorage.setItem(k, s); return true; } catch (e2) { return false; }
  }
  /* v35: پاسخ یک فرمان اتمیک sales-domain قبلاً روی سرور commit شده است؛ اعمال
     Projection آن روی cache نباید دوباره dirty/push شود و با نسخه خودش تعارض بسازد.
     v34.7.14: rev دقیق پاسخ و cache فاز B نیز بخشی از همین قرارداد اتمیک هستند. */
  /* v34.8.5 — OPEX command responses are identity-scoped merge deltas.
     Omission never deletes a row; _opexRowId, recurringKey, then cd are aliases. */
  function ptfOpexIdentityValue(row, field) {
    return row && typeof row === 'object' ? String(row[field] == null ? '' : row[field]).trim() : '';
  }
  function ptfOpexHasIdentity(row) {
    return !!(ptfOpexIdentityValue(row, '_opexRowId') || ptfOpexIdentityValue(row, 'recurringKey') || ptfOpexIdentityValue(row, 'cd'));
  }
  function ptfProtectedFinanceAliases(key, row) {
    /* recurringKey is a domain identity and duplicates may legitimately share it. A
       physical row ID/code must win before that migration fallback. */
    var fields = key === 'ptf_crm_opex' ? ['_opexRowId', 'cd', 'recurringKey'] : ['cd', 'recurringKey'];
    return fields.map(function (field) { var value = ptfOpexIdentityValue(row, field); return value ? field + ':' + value : ''; }).filter(Boolean);
  }
  function ptfProtectedFinanceFind(rows, key, row) {
    var aliases = ptfProtectedFinanceAliases(key, row);
    /* Field-first search is significant: candidate-first would let the first sibling's
       shared recurringKey shadow a later exact _opexRowId/cd match. */
    for (var a = 0; a < aliases.length; a++) {
      for (var i = 0; i < rows.length; i++) if (ptfProtectedFinanceAliases(key, rows[i]).indexOf(aliases[a]) >= 0) return i;
    }
    return -1;
  }
  /* A protection conflict is not an ordinary stale-revision conflict: the returned
     snapshot already contains every accepted local annotation and intentionally omits
     forged recurring identities/core fields. Begin with that protected result so it
     converges instead of reintroducing the rejected payload forever. Fields edited
     again while the request was in flight are preserved by a small three-way check. */
  function ptfMergeProtectedFinanceConflict(key, currentStr, submittedStr, protectedStr) {
    try {
      var current = JSON.parse(currentStr || '[]'), submitted = JSON.parse(submittedStr || '[]'), protectedRows = JSON.parse(protectedStr || '[]');
      if (!Array.isArray(current) || !Array.isArray(submitted) || !Array.isArray(protectedRows)) return protectedStr;
      var out = protectedRows.slice();
      current.forEach(function (localRow) {
        if (!localRow || typeof localRow !== 'object') return;
        var remoteAt = ptfProtectedFinanceFind(out, key, localRow);
        var sentAt = ptfProtectedFinanceFind(submitted, key, localRow);
        if (remoteAt < 0) {
          /* Present in submitted but absent from protected = rejected new recurring.
             A genuinely new edit made after this request remains queued for next push. */
          if (sentAt < 0) out.push(localRow);
          return;
        }
        var remoteRow = out[remoteAt] || {}, merged = {}, sentRow = sentAt >= 0 ? submitted[sentAt] : null;
        /* Protected is already server+accepted-submission. Do not copy loser fields:
           absence here is an intentional removal of a server-owned forged value. */
        Object.keys(remoteRow).forEach(function (field) { merged[field] = remoteRow[field]; });
        if (sentRow) {
          var fields = {};
          Object.keys(localRow).forEach(function (field) { fields[field] = true; });
          Object.keys(sentRow).forEach(function (field) { fields[field] = true; });
          Object.keys(fields).forEach(function (field) {
            var localHas = Object.prototype.hasOwnProperty.call(localRow, field), sentHas = Object.prototype.hasOwnProperty.call(sentRow, field);
            var changedAfterSend = localHas !== sentHas || (localHas && JSON.stringify(localRow[field]) !== JSON.stringify(sentRow[field]));
            if (!changedAfterSend) return;
            if (localHas) merged[field] = localRow[field]; else delete merged[field];
          });
        }
        out[remoteAt] = merged;
      });
      return JSON.stringify(out);
    } catch (e) { return protectedStr; }
  }
  window.ptfMergeProtectedFinanceConflict = ptfMergeProtectedFinanceConflict;
  function ptfOpexExplicitTombstone(row) {
    return !!(row && (row.explicitDeletion || row.manualVoid || String(row.voidIntent || '') === 'explicit'));
  }
  function ptfOpexTerminal(row) {
    if (!row) return false;
    var terminal = ['void', 'voided', 'cancelled', 'deleted', 'replaced', 'superseded'];
    var status = String(row.status || '').toLowerCase(), st = String(row.st || '').toLowerCase();
    return terminal.indexOf(status) >= 0 || terminal.indexOf(st) >= 0 || !!row.voided || !!row.deleted;
  }
  function ptfOpexFindIdentityIndex(rows, incoming) {
    var incomingRowId = ptfOpexIdentityValue(incoming, '_opexRowId');
    var i, value;
    if (incomingRowId) {
      for (i = 0; i < rows.length; i++) if (ptfOpexIdentityValue(rows[i], '_opexRowId') === incomingRowId) return i;
      /* Alias an un-migrated local row to its new server ID, but never merge into a
         sibling that already owns a different physical ID. This preserves an active
         canonical row and its duplicate tombstone as two independently addressable rows. */
      for (var f = 0; f < 2; f++) {
        var field = f === 0 ? 'cd' : 'recurringKey'; value = ptfOpexIdentityValue(incoming, field);
        if (!value) continue;
        for (i = 0; i < rows.length; i++) {
          var candidateId = ptfOpexIdentityValue(rows[i], '_opexRowId');
          if ((!candidateId || !rows[i].serverOwnedIdentity) && ptfOpexIdentityValue(rows[i], field) === value) return i;
        }
      }
      return -1;
    }
    /* Legacy snapshots without row IDs prefer cd; recurringKey is only the final
       migration fallback because duplicate materializations share it by design. */
    for (var legacyField = 0; legacyField < 2; legacyField++) {
      var fieldName = legacyField === 0 ? 'cd' : 'recurringKey'; value = ptfOpexIdentityValue(incoming, fieldName);
      if (!value) continue;
      for (i = 0; i < rows.length; i++) if (ptfOpexIdentityValue(rows[i], fieldName) === value) return i;
    }
    return -1;
  }
  function ptfOpexMergeRecord(localRow, remoteRow, preferRemote) {
    localRow = localRow && typeof localRow === 'object' ? localRow : {};
    remoteRow = remoteRow && typeof remoteRow === 'object' ? remoteRow : {};
    var winnerRemote = !!preferRemote;
    var remoteRestore = String(remoteRow.restoreIntent || '') === 'explicit';
    /* A pull used for ACK recovery must still accept server-owned recurring fields;
       local-only annotations survive because the loser object is copied first. */
    if (remoteRow.serverReconciled || remoteRow.serverMaterialized || remoteRestore) winnerRemote = true;
    /* Automatic active materialization cannot resurrect an explicit local tombstone. */
    if (ptfOpexExplicitTombstone(localRow) && !ptfOpexTerminal(remoteRow) && !remoteRestore) winnerRemote = false;
    /* A server terminal row is an upserted tombstone, not an instruction to filter. */
    if (ptfOpexTerminal(remoteRow) && (ptfOpexExplicitTombstone(remoteRow) || remoteRow.serverReconciled)) winnerRemote = true;
    var winner = winnerRemote ? remoteRow : localRow;
    var loser = winnerRemote ? localRow : remoteRow;
    var merged = {};
    Object.keys(loser).forEach(function (key) { merged[key] = loser[key]; });
    Object.keys(winner).forEach(function (key) { merged[key] = winner[key]; });
    /* JSON cannot carry `undefined` removals. An authoritative active/explicit-restore
       row therefore clears stale local terminal markers after field preservation. */
    if (winnerRemote && !ptfOpexTerminal(remoteRow)) {
      ['voided','voidAt','voidedAt','voidBy','voidedBy','voidReason','deleted','deletedAt','deletedBy','deleteReason','explicitDeletion','manualVoid','voidIntent','eligibilityVoid'].forEach(function (key) { delete merged[key]; });
      /* `st=settled` is an active payment state, not a tombstone. Preserve any st that
         the authoritative row actually carries; only clear a stale local st when the
         authoritative active row omits it. */
      if (Object.prototype.hasOwnProperty.call(remoteRow, 'st')) merged.st = remoteRow.st; else delete merged.st;
      merged.status = remoteRow.status || 'active';
    }
    return merged;
  }
  function ptfOpexMergeArrays(localRows, remoteRows, preferRemote) {
    var out = Array.isArray(localRows) ? localRows.slice() : [];
    (Array.isArray(remoteRows) ? remoteRows : []).forEach(function (remoteRow) {
      if (!remoteRow || typeof remoteRow !== 'object' || !ptfOpexHasIdentity(remoteRow)) return;
      var at = ptfOpexFindIdentityIndex(out, remoteRow);
      if (at < 0) out.push(remoteRow);
      else out[at] = ptfOpexMergeRecord(out[at], remoteRow, preferRemote);
    });
    return out;
  }
  function ptfOpexMergeStrings(localStr, remoteStr, preferRemote) {
    try {
      var localRows = JSON.parse(localStr || '[]'), remoteRows = JSON.parse(remoteStr || '[]');
      if (!Array.isArray(localRows) || !Array.isArray(remoteRows)) return localStr || '[]';
      return JSON.stringify(ptfOpexMergeArrays(localRows, remoteRows, preferRemote));
    } catch (e) { return localStr || '[]'; }
  }
  function ptfOpexEnvelopeValid(key, envelope, revision) {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return false;
    if (envelope.mode !== 'merge-v1' || envelope.collection !== key || envelope.identityVersion !== 'opex-v1') return false;
    var er = Number(envelope.revision), outer = Number(revision);
    /* Every mutating command commits at a positive revision. Missing/zero revisions
       cannot participate in stale-response ordering and are therefore rejected. */
    if (!isFinite(er) || !isFinite(outer) || Math.floor(er) !== er || er <= 0 || outer <= 0 || er !== outer) return false;
    if (!Array.isArray(envelope.upserts) || !Array.isArray(envelope.tombstones)) return false;
    var valid = true;
    envelope.upserts.forEach(function (row) { if (!row || typeof row !== 'object' || !ptfOpexHasIdentity(row) || ptfOpexTerminal(row)) valid = false; });
    envelope.tombstones.forEach(function (row) { if (!row || typeof row !== 'object' || !ptfOpexHasIdentity(row) || !ptfOpexTerminal(row)) valid = false; });
    return valid;
  }
  function ptfOpexApplyEnvelope(localStr, envelope) {
    var rows;
    /* A delta cannot safely recover a malformed/unknown local snapshot. Starting from
       [] here would make every unrelated expense disappear, so reject atomically and
       let the catch-up pull recover the authoritative collection. */
    try { rows = JSON.parse(localStr || '[]'); } catch (e) { return null; }
    if (!Array.isArray(rows)) return null;
    rows = ptfOpexMergeArrays(rows, envelope.upserts, true);
    rows = ptfOpexMergeArrays(rows, envelope.tombstones, true);
    return JSON.stringify(rows);
  }
  window.ptfOpexMergeProjection = function (localRows, envelope) {
    var revision = Number(envelope && envelope.revision);
    if (!ptfOpexEnvelopeValid('ptf_crm_opex', envelope, revision)) return null;
    try { return JSON.parse(ptfOpexApplyEnvelope(JSON.stringify(Array.isArray(localRows) ? localRows : []), envelope)); } catch (e) { return null; }
  };
  /* ptfSmartMerge is declared in the legacy global section after this IIFE; expose the
     closure-safe implementation explicitly instead of relying on an out-of-scope name. */
  window.ptfOpexMergeSnapshots = function (localStr, remoteStr, preferRemote) {
    /* Manual OPEX conflicts are resolved from sync state, never by comparing mixed
       Gregorian/Jalali timestamp fields: clean/startup/ACK pulls prefer server fields;
       an explicitly dirty key keeps the local edit until its conflict re-push. */
    return ptfOpexMergeStrings(localStr, remoteStr, preferRemote === true);
  };

  /* v34.8.6/F0-1 — financial projection safety for sharetx/shareholders.
     A full server projection may omit a local row that has not reached the server yet.
     Omission is therefore not deletion: preserve the local physical identity, mark the
     key dirty, and let the protected server merge receive it on the next push. Existing
     rows use cd as the physical identity; recurringKey is never a substitute because it
     is shared by duplicate/legacy salary rows. */
  function ptfProjectionFilesUnion(a, b) {
    var out = [], seen = {};
    (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []).forEach(function (file) {
      if (!file || typeof file !== 'object') return;
      var id = String(file.key || file.id || '');
      if (!id) { try { id = JSON.stringify(file); } catch (e) { id = String(out.length); } }
      if (seen[id]) return;
      seen[id] = true;
      out.push(file);
    });
    return out;
  }
  function ptfMergeIdentityProjection(key, localStr, remoteStr) {
    try {
      var localRows = JSON.parse(localStr || '[]'), remoteRows = JSON.parse(remoteStr || '[]');
      if (!Array.isArray(localRows) || !Array.isArray(remoteRows)) return { str: remoteStr, preserved: 0 };
      var out = remoteRows.slice(), index = {};
      out.forEach(function (row, at) {
        var id = String(row && row.cd || '').trim();
        if (id && !Object.prototype.hasOwnProperty.call(index, id)) index[id] = at;
      });
      var preserved = 0;
      localRows.forEach(function (localRow) {
        if (!localRow || typeof localRow !== 'object') return;
        var id = String(localRow.cd || '').trim();
        if (!id) return;
        if (!Object.prototype.hasOwnProperty.call(index, id)) {
          out.push(localRow);
          index[id] = out.length - 1;
          preserved++;
          return;
        }
        var at = index[id], remoteRow = out[at] || {}, merged = {};
        /* Remote fields win when both sides have a value; local-only fields are not
           erased by omission (for example payment evidence or legacy annotations). */
        Object.keys(localRow).forEach(function (field) { merged[field] = localRow[field]; });
        Object.keys(remoteRow).forEach(function (field) { merged[field] = remoteRow[field]; });
        if (Array.isArray(localRow.files) || Array.isArray(remoteRow.files)) merged.files = ptfProjectionFilesUnion(localRow.files, remoteRow.files);
        out[at] = merged;
      });
      return { str: JSON.stringify(out), preserved: preserved };
    } catch (e) { return { str: remoteStr, preserved: 0 }; }
  }
  /* ═══ v34.39.66 (RIAL-COMPANION-KEEP — RCA 2026-10-26) ═══
     «نسخهٔ ریالی دیروز بود، امروز نیست.» مسیر مرگ رکورد این بود: همراهِ ریالی/ارزی
     فقط با setData محلی ساخته می‌شد (بدون register_offer) و مهر serverRegisteredAt
     نداشت؛ بعدی‌ترین فرمان موفق پیشنهاد، پروجکشن کامل مجموعهٔ سرور را برمی‌گرداند
     و ptfSyncApplyServerProjection آن را بی‌هیچ merge‌ای روی نسخهٔ محلی می‌نوشت،
     سپس پرچم «ارسال‌نشده» هم پاک می‌شد. حالا دو گارد:
       ① پروجکشنِ سرور نمی‌تواند ردیف محلیِ **بدون مهر سرور** را ببلعد (زیر حفظ و
          dirty می‌ماند تا ثبت شود یا سرور آن را از مسیر RIAL-COMPANION-ADOPT بپذیرد).
       ② ACK فرمان، کلیدی را که هنوز ردیف بی‌مهر دارد «تسویه‌شده» اعلام نمی‌کند. */
  function ptfOfferRowsWithoutServerStamp(raw) {
    var out = [];
    try {
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return out;
      arr.forEach(function (o) {
        if (!o || typeof o !== 'object') return;
        var no = o.no == null ? '' : String(o.no).trim();
        if (!no) return;
        if (String(o.serverRegisteredAt || '').trim()) return;
        out.push(no);
      });
    } catch (e) { return []; }
    return out;
  }
  function ptfOffersPreservePendingRows(localStr, remoteStr) {
    try {
      var loc = JSON.parse(localStr || '[]'), rem = JSON.parse(remoteStr || '[]');
      if (!Array.isArray(loc) || !Array.isArray(rem)) return { str: remoteStr, preserved: 0, nos: [] };
      var seen = {};
      rem.forEach(function (r) { if (r && typeof r === 'object' && r.no != null) { var n = String(r.no).trim(); if (n) seen[n] = true; } });
      var kept = [], nos = [];
      loc.forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        var no = r.no == null ? '' : String(r.no).trim();
        if (!no || seen[no]) return;
        if (String(r.serverRegisteredAt || '').trim()) return;  /* ثبت‌شده ⇒ حذف آن در سرور معتبر است */
        seen[no] = true; kept.push(r); nos.push(no);
      });
      if (!kept.length) return { str: remoteStr, preserved: 0, nos: [] };
      return { str: JSON.stringify(rem.concat(kept)), preserved: kept.length, nos: nos };
    } catch (e) { return { str: remoteStr, preserved: 0, nos: [] }; }
  }
  window.ptfSyncOfferPendingNos = function () {
    try { return ptfOfferRowsWithoutServerStamp(rd('ptf_crm_offers')); } catch (e) { return []; }
  };
  window.ptfSyncOffersPreservePendingRows = function (localStr, remoteStr) { return ptfOffersPreservePendingRows(localStr, remoteStr); };

  window.ptfSyncMergeServerProjection = function (key, localStr, remoteStr) {
    if (key !== 'ptf_crm_sharetx' && key !== 'ptf_crm_shareholders') return remoteStr;
    var result = ptfMergeIdentityProjection(key, localStr, remoteStr);
    if (result.preserved > 0) {
      state.projectionPreserved[key] = (+state.projectionPreserved[key] || 0) + result.preserved;
      state.dirty[key] = true;
      saveDirty();
      try { setSyncBadge('warn'); } catch (eBadge) {}
      try {
        if (typeof window.ptfBEnqueueKeys === 'function') window.ptfBEnqueueKeys([key]);
        schedulePush();
      } catch (ePreservedPush) {}
    }
    return result.str;
  };
  window.ptfSyncApplyServerProjection = function (k, value, serverRev) {
    try {
      var incomingRev = +serverRev || 0;
      var m = krevs();
      var cur = +m[k] || 0;
      /* پاسخ دیررس فرمان قدیمی حق بازنویسی projection جدیدتری را که pull دیده ندارد. */
      if (incomingRev && cur > incomingRev) return false;
      var serialized;
      if (k === 'ptf_crm_opex') {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          /* Envelope validation is fail-closed and atomic. */
          if (!ptfOpexEnvelopeValid(k, value, incomingRev)) {
            try { console.warn('[PTF Sync] rejected invalid OPEX projection envelope'); } catch (eWarn) {}
            return false;
          }
          serialized = ptfOpexApplyEnvelope(rd(k) || '[]', value);
          if (serialized === null) {
            try { console.warn('[PTF Sync] rejected OPEX delta over malformed local snapshot'); } catch (eMalformed) {}
            return false;
          }
        } else if (Array.isArray(value)) {
          /* Compatibility for non-recurring commands: merge, never replace/delete. */
          serialized = ptfOpexMergeStrings(rd(k) || '[]', JSON.stringify(value), true);
        } else return false;
      } else serialized = typeof value === 'string' ? value : JSON.stringify(value);

      /* v34.39.66 (RIAL-COMPANION-KEEP): حفاظت از ردیف‌های محلیِ فاقد مهر سرور داخل
         نویسندهٔ مرکزی projection انجام می‌شود (client-server.js →
         ptfBApplyServerProjection با استفاده از همان تابع خالص این فایل). */

      var applied;
      if (typeof window.ptfBApplyServerProjection === 'function') {
        applied = window.ptfBApplyServerProjection(k, serialized, incomingRev);
      } else applied = wr(k, serialized);
      if (applied === false) return false;

      /* برخلاف v34.7.13، از کف global قدیمی استفاده نمی‌کنیم؛ خود rev فرمان،
         watermark دقیق همهٔ کلیدهای commitشده است. */
      if (incomingRev > cur) {
        m[k] = incomingRev;
        saveKrevs(m);
      }
      /* v34.7.26 (ممیزی شاخه): هر projection پذیرفته‌شده روی کلیدهای مالی، کش محاسبهٔ
         مطالبات را باطل می‌کند. بدون این خط، تا ۱٫۵ ثانیه ممکن بود نماها عدد قبلی را
         نشان دهند (خودترمیم، ولی در لحظهٔ پس از همگام‌سازی گیج‌کننده بود). */
      try {
        if (window.PTF && window.PTF.ar && typeof window.PTF.ar.invalidate === 'function' &&
            ['ptf_crm_invoices', 'ptf_crm_case_receipts', 'ptf_crm_receipt_allocations', 'ptf_crm_deals', 'ptf_crm_sales_returns'].indexOf(k) > -1) {
          window.PTF.ar.invalidate();
        }
      } catch (eArInv) {}
      return true;
    } catch (e) { return false; }
  };
  /* rev سراسری فقط بعد از اعمال موفق همهٔ کلیدهای projection پذیرفته می‌شود. */
  window.ptfSyncAcceptServerRevision = function (serverRev) {
    var incomingRev = +serverRev || 0;
    if (incomingRev > state.lastRev) setRev(incomingRev);
    return state.lastRev;
  };

  /* v31.6.24 BUG-SYNC-AUTH-RACE: a stale/expired token used to make
     data_pull return 401; pullCheck then called done(), bootstrapped the stale
     local dataset, and never retried. Refresh the same server token used by
     showCrm, then retry the pending full/incremental pull. */
  /* v31.8 SEC-AUTH-SESSION-001: coalesce concurrent refresh requests in one
     browser tab. A transient 401 must not result in many parallel auth_login calls. */
  function authHardReload(reasonText) {
    /* مسیر آخر: کوکی HttpOnly هم معتبر نیست ⇒ نشست باید از نو ساخته شود. */
    try { if (typeof window.ptfAuthClear === 'function') window.ptfAuthClear(); } catch (eAc) {}
    try {
      localStorage.removeItem('ptf_crm_token');
      localStorage.removeItem('ptf_crm_token_role');
      localStorage.removeItem('ptf_crm_session');
    } catch (eClear) {}
    setSyncBadge('warn');
    try { if (typeof ptfToast === 'function') ptfToast(reasonText || 'نشست سرور منقضی شده است؛ لطفاً دوباره وارد شوید.', 'warn'); } catch (eT) {}
    setTimeout(function () {
      try { location.href = 'index.html?reauth=' + Date.now(); } catch (eR) {}
    }, 800);
  }
  /* v34.39.78 (SILENT-REFRESH-001): نسخهٔ قبلی حتی وقتی کوکی HttpOnly سالم بود
     هم نشست را پاک می‌کرد و صفحه را reload می‌کرد (بازگشت به فرم ورود). نتیجه:
     هر انقضای توکن ۲۴ساعته = ورود مجدد اجباری + دانلود دوبارهٔ کل اسکریپت‌ها.
     حالا اول «بازسازی نشست از روی کوکی» (همان مسیر role_verify که در رفرش تبِ
     تازه استفاده می‌شود) امتحان می‌شود؛ reload فقط اگر آن هم شکست بخورد.
     هیچ رمزی این‌جا فرستاده نمی‌شود و هیچ نشستی بدون تأیید سرور ساخته نمی‌شود. */
  function refreshAuthToken(cb) {
    var finished = false;
    function done(ok) { if (finished) return; finished = true; if (cb) { try { cb(!!ok); } catch (eCb) {} } }
    function fallback() { authHardReload(); done(false); }
    try {
      if (typeof window.ptfAuthSessionRestore === 'function') {
        setSyncBadge('warn');
        try {
          window.ptfAuthSessionRestore(function (ok) {
            if (!ok) { fallback(); return; }
            try { noteSyncError('sync', 'auth-restored', 'نشست از روی کوکی سرور بازسازی شد (بدون reload)', ''); } catch (eNr) {}
            done(true);
          });
          return;
        } catch (eRestore) { /* ادامه به مسیر آخر */ }
      }
    } catch (eTry) {}
    fallback();
  }
  window.ptfSyncRefreshAuth = refreshAuthToken;
  function retryPullAfterAuth(done, forceFull, opts) {
    state.authWait = (state.authWait || 0) + 1;
    setSyncBadge('warn');
    if (state.authWait > 3) { if (done) done({ ok: false, reason: 'auth' }); return; }
    refreshAuthToken(function (ok) {
      /* گزینهٔ instant باید در retry حفظ شود؛ نسخهٔ قبلی بعد از refresh توکن دوباره
         وارد throttle تب پس‌زمینه می‌شد و «pull فوری» تا سه دقیقه عقب می‌افتاد. */
      if (ok) setTimeout(function () { pullCheck(done, forceFull, opts); }, 0);
      else setTimeout(function () { pullCheck(done, forceFull, opts); }, 1000);
    });
  }
  function pushViaPhaseB(done) {
    try {
      if (typeof window.ptfBFlushQueue !== 'function') return false;
      /* v34.38.12 (PRE-BOOTSTRAP-PUSH — ریشهٔ حذف ۶۸ درخواست تأمین): گیت US-384
         «تا سینک اولیه کامل نشده push ممنوع» فقط در pushDirty بود و مسیر فاز B از
         بالای همان تابع، پیش از گیت، رد می‌شد. دستگاهی که هنوز snapshot سرور را
         نگرفته (یا آینهٔ IDB آب‌رسانی نشده) نمای ناقصی از مجموعه دارد؛ ارسال آن
         نما یعنی رونویسی دادهٔ سالم سرور. صف dirty پایدار است و بعد از bootstrap
         خودبه‌خود ارسال می‌شود — هیچ تغییری گم نمی‌شود، فقط عقب می‌افتد. */
      if (!state.bootstrapped) {
        try { if (typeof window.ptfBEnqueueKeys === 'function') window.ptfBEnqueueKeys(Object.keys(state.dirty)); } catch (eQ) {}
        schedulePush();
        if (typeof done === 'function') done(false, { reason: 'awaiting-bootstrap' });
        return true;
      }
      var dirtyKeys = Object.keys(state.dirty);
      if (typeof window.ptfBEnqueueKeys === 'function' && !window.ptfBEnqueueKeys(dirtyKeys)) {
        /* v34.39.78 (PHASE-B-LEGACY-FALLBACK): اگر صف روی IndexedDB پایدار نشود
           (پنجرهٔ خصوصی، سهمیهٔ پر، IDB مسدود)، پیش از این هیچ چیز ارسال نمی‌شد و
           کاربر فقط بنر قرمز می‌دید. حالا مسیر legacy جایگزین می‌شود (data_push
           با همان base) تا تغییرات روی سرور بنشیند؛ dirty هم دست‌نخورده است. */
        noteSyncError('sync', 'phase-b-queue', 'صف فاز B روی مرورگر پایدار نشد؛ ارسال از مسیر legacy انجام می‌شود', 'phase-b-queue-persist-failed');
        if (dirtyKeys.length) return false; /* caller → مسیر legacy */
        if (typeof done === 'function') done(false, { reason: 'phase-b-queue-persist-failed' });
        return true;
      }
      if (state.pushing) {
        if (typeof done === 'function') setTimeout(function () { pushViaPhaseB(done); }, 50);
        return true;
      }
      state.pushing = true;
      state.pushStartedAt = Date.now(); /* v34.39.78: پایهٔ نگهبان قفل در مسیر فاز B */
      window.ptfBFlushQueue(function (result) {
        state.pushing = false;
        state.pushStartedAt = 0;
        state.lastPushResult = result || null;
        if (typeof done === 'function') { try { done(!!(result && result.ok), result || {}); } catch (eDone) {} }
      });
      return true;
    } catch (ePhasePush) {
      state.pushing = false;
      state.lastPushResult = { ok: false, reason: 'phase-b-exception', error: String(ePhasePush || '') };
      if (typeof done === 'function') done(false, state.lastPushResult);
      return true;
    }
  }
  function pushDirty() {
    try {
      if (typeof window.ptfBPhaseActive === 'function' && window.ptfBPhaseActive()) {
        /* v34.8.42 (R4-گام۱): اگر صف فاز B در دسترس نیست (استقرار ناقص)، قبلاً
           نوشته‌ها بی‌صدا گیر می‌کردند؛ حالا شبکۀ امنیتی legacy اجرا می‌شود و گیت
           PTF_LEGACY_PUSH_OFF در ادامه، کلیدهای پرچم‌شده را از این fallback حذف
           می‌کند (مالک آن‌ها فرمان‌های entity هستند). الگوی همان ptfSyncFlushNow. */
        if (pushViaPhaseB()) return;
      }
    } catch (ePhase) {}
    var keys = Object.keys(state.dirty).filter(function (k) { return !syncKeyHeld(k); });
    var forbiddenLocal = keys.filter(function (k) { return !syncAllowedKey(k); });
    forbiddenLocal.forEach(function (k) { delete state.dirty[k]; });
    if (forbiddenLocal.length) { saveDirty(); setSyncBadge('forbidden'); try { audit('سیستم', '⛔ کلیدهای خارج از allowlist نقش در sync ارسال نشد: ' + forbiddenLocal.join('، '), 'SYNC-RBAC'); } catch (eF) {} }
    keys = keys.filter(function (k) { return forbiddenLocal.indexOf(k) < 0; });
    /* v34.8.42 (R4-گام۱ — RETIRE-LEGACY-SYNC): گیت PTF_LEGACY_PUSH_OFF (fail-open).
        کلید پرچم‌شده روی دستگاهِ فاز B → از push توده‌ای حذف (فرمان‌های entity مالک آن‌اند)؛
        روی دستگاه همگرا‌نشده → عبور + ثبت R4-GATE-BYPASS تا گام ۲ شواهد کامل داشته باشد. */
    try {
      var gate = window.ptfLegacyPushGateDecision(keys);
      if (gate.gated.length) {
        keys = keys.filter(function (k) { return gate.gated.indexOf(k) < 0; });
        try { audit('سیستم', '🚦 R4-گیت: push توده‌ای legacy برای «' + gate.gated.join('، ') + '» بنا بر پرچم سرور رد شد (فاز B فعال است)', 'R4-GATE'); } catch (eGa) {}
      }
      gate.bypass.forEach(function (k) { gateBypassAuditOnce(k); });
      if (!keys.length) { notifyPushWaiters(true, { empty: true, gated: gate.gated }); return; }
    } catch (eGate) {}
    if (!keys.length) { notifyPushWaiters(true, { empty: true }); return; }
    if (state.pushing) return;
    if (!curSession().user) { notifyPushWaiters(false, { reason: 'session' }); return; }
    /* v15.0 (US-384): قبل از کامل شدن سینک اولیه، هیچ push‌ای نرود —
       ریشه کیس استادی: رفرش کاربر دوم، حین رندر (مهاجرت وضعیت‌ها/فلگ‌های انقضا) setData روی
       داده کهنه می‌زد و لیست قدیمی را قبل از pull به سرور می‌فرستاد → پیش‌نویس کاربر اول حذف می‌شد. */
    if (!state.bootstrapped) { schedulePush(); return; }
    if (!hasSyncToken()) { setSyncBadge('warn'); notifyPushWaiters(false, { reason: 'token' }); return; }
    /* v14.7 (US-382 AC2): سد push خالی روی کلید حیاتی که قبلا ناخالی بوده */
    if (!window._ptfGoLiveWipe) {
      var gc = guardCounts();
      keys = keys.filter(function (k) {
        if (GUARD_KEYS.indexOf(k) < 0) return true;
        if ((+gc[k] || 0) < 4) return true;
        try {
          var arr = JSON.parse(rd(k) || '[]');
          if (!Array.isArray(arr)) return true;
          var prevCount = +gc[k] || 0;
          /* v34.38.12 (MASS-DELETE-SHIELD کلاینت): «خالی» تنها حالت خطرناک نبود —
             حادثهٔ ۱۴۰۵/۰۶/۱۷ با ارسال یک آرایهٔ تک‌عنصری روی ۶۸ رکورد سرور رخ داد.
             هر افت بیش از نصف (و بیش از ۳ رکورد) بدون سنگ‌قبرِ متناظر، همین‌جا متوقف
             می‌شود؛ pull بعدی نسخهٔ سرور را برمی‌گرداند و merge می‌کند. */
          var tombCount = 0;
          try {
            var arch = JSON.parse(rd('ptf_crm_deleted_archive') || '[]');
            if (Array.isArray(arch)) tombCount = arch.length;
          } catch (eArch) {}
          var vanished = prevCount - arr.length;
          /* آرایهٔ خالی: همان سپر US-382 (بدون تغییر).
             افت شدید: فقط وقتی مسدود می‌شود که نمای محلی اثباتاً ناقص باشد (آینهٔ
             فاز B آب‌رسانی نشده) — دقیقاً شرایط حادثه. حذف انبوهِ عمدی کاربر که
             سنگ‌قبر دارد مسدود نمی‌شود؛ داوری نهایی با سپر سروری است که هر ردیف را
             با بایگانی سنگ‌قبر می‌سنجد. */
          var catastrophic = (arr.length === 0) || (vanished > 3 && arr.length < prevCount / 2 && mirrorUnhydrated());
          if (catastrophic) {
            delete state.dirty[k];
            saveDirty();
            var lbl = k.replace('ptf_crm_', '');
            if (!window._ptfZeroWarned) {
              window._ptfZeroWarned = true;
              alert('🛡 سپر داده (US-382/v34.38.12): فهرست «' + lbl + '» در این دستگاه ' + arr.length + ' رکورد دارد ولی آخرین نسخهٔ سالم ' + prevCount + ' رکورد بود — ارسال متوقف شد تا دادهٔ سرور پاک نشود.\n(اگر حذف واقعاً عمدی بوده، رکوردها را از خود برنامه حذف کنید تا سنگ‌قبر ثبت شود؛ برای پاک‌سازی کامل از «شروع بهره‌برداری واقعی» استفاده کنید)');
            }
            try { audit('سیستم', '🛡 سپر حذف انبوه: push «' + lbl + '» با ' + arr.length + ' رکورد در برابر ' + prevCount + ' رکورد مسدود شد (سنگ‌قبرهای محلی: ' + tombCount + ')', k); } catch (eG) {}
            try {
              if (typeof notify === 'function') notify({ toRoles: ['admin', 'chairman'], title: '🛡 ارسال مشکوک «' + lbl + '» مسدود شد: ' + prevCount + ' → ' + arr.length + ' رکورد. اگر عمدی نبوده، دستگاه را رفرش کنید تا نسخهٔ سرور بازگردد.', kind: 'data_risk', channels: ['cart'], link: { panel: 'set' }, actionable: true, dkey: 'mass-del-' + lbl });
            } catch (eN2) {}
            return false;
          }
        } catch (e2) {}
        return true;
      });
      if (!keys.length) { notifyPushWaiters(true, { empty: true }); return; }
    }
    massDropCheck(); /* v14.7 US-382 AC3 */
    state.pushing = true;
    state.pushStartedAt = Date.now();
    var data = {}, submittedLocal = {};
    keys.forEach(function (k) {
      var v = rd(k);
      if (v !== null) {
        /* Keep the exact local generation captured for this request. If setData writes
           the same key while fetch is in flight, this ACK must not clear that newer
           dirty generation merely because the server accepted the older payload. */
        submittedLocal[k] = v;
        data[k] = (typeof window.ptfApplyDeletionTombstones === 'function') ? window.ptfApplyDeletionTombstones(k, v) : v;
      }
    });
    /* v15.0 (US-384): مبنای نسخه هر کلید همراه push — سرور نوشتن روی نسخه جدیدتر را رد می‌کند */
    var base = {};
    var km = krevs();
    keys.forEach(function (k) { base[k] = +km[k] || 0; });
    /* v34.39.78 (PUSH-TIMEOUT-001): سقف زمانی برای push؛ بدون آن یک اتصال نیمه‌باز
       state.pushing را برای همیشه true نگه می‌داشت و هیچ تغییری ارسال نمی‌شد. */
    var _pushGuard = creepGuard(rslLimits().pushMs);
    var _pushOpts = {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ by: curSession().name, data: data, base: base })
    };
    if (_pushGuard.signal) _pushOpts.signal = _pushGuard.signal;
    fetch(API + '?action=data_push', _pushOpts).then(function (r) { return r.json(); })
      .then(function (d) {
        _pushGuard.done();
        state.pushing = false;
        state.pushStartedAt = 0;
        state.lastPushResult = d || null;
        if (d.ok) {
          var confl = d.conflicts || [];
          var rejected = d.rejected || [];
          var skipped = d.skipped || [];
          var forbidden = d.forbidden || [];
          /* v34.39.78 (SYNC-RESILIENCE-001): کلاس‌بندی یک‌جای پاسخ.
             `krevs` فقط برای کلیدهایی اعمال می‌شود که سرور واقعاً ذخیره کرده یا
             نسخهٔ خودش را اعلام کرده است؛ کلید «رد‌شده» نباید watermark جلو ببرد،
             وگرنه دلتای بعدی آن را نمی‌آورد و کپی محلی کهنه می‌ماند. */
          var _cls = classifyPush(d, keys);
          state.lastRejectReasons = _cls.reasons || {};
          try { applyKrevs(withoutKeys(d.krevs, _cls.permanent.concat(_cls.benign))); } catch (eKrApply) {}

          /* v34.38.12: سپر سروریِ حذف انبوه فعال شده — کاربر باید بداند چه چیزی نجات
             یافت (کلید در همان پاسخ conflict هم هست، پس merge و ارسال دوباره خودکار
             انجام می‌شود و تغییرات واقعی کاربر گم نمی‌شوند). */
          try {
            var blocked = d.massDeletionBlocked || {};
            Object.keys(blocked).forEach(function (bk) {
              var rep = blocked[bk] || {}, lbl = bk.replace('ptf_crm_', '');
              audit('سیستم', '🛡 سپر سروری حذف انبوه: ارسال «' + lbl + '» رد شد — ' + (+rep.lost || 0) + ' رکورد بدون سنگ‌قبر حذف می‌شد (سرور ' + (+rep.serverCount || 0) + ' ← ارسالی ' + (+rep.incomingCount || 0) + ')', bk);
              if (typeof ptfToast === 'function') ptfToast('🛡 ارسال «' + lbl + '» رد شد: ' + (+rep.lost || 0) + ' رکورد بدون ثبت حذف، از بین می‌رفت. نسخهٔ سرور ادغام شد.', 'warn');
            });
          } catch (eMass) {}
          /* v34.39.62 (BOT-MSG-P2-9/P2-10): این دستگاه نسخهٔ به‌روز فهرست را نداشت و
             می‌خواست ردیف‌هایی را که هرگز ندیده، بی‌سنگ‌قبر حذف کند. سرور آن‌ها را حفظ
             کرد و نسخهٔ کامل را در conflictData فرستاد تا همین‌جا merge شود — بدون این
             پیام، کاربر فکر می‌کرد حذف انجام شده است. */
          try {
            var keptStale = d.staleKept || {};
            Object.keys(keptStale).forEach(function (sk) {
              var ids = keptStale[sk] || [], lbl2 = sk.replace('ptf_crm_', '');
              audit('سیستم', '🛡 ارسال کهنه: «' + lbl2 + '» — ' + ids.length + ' رکورد بدون ثبت حذف نگه داشته شد: ' + ids.slice(0, 5).join('، '), sk);
              if (typeof ptfToast === 'function') ptfToast('🛡 نسخهٔ این دستگاه از «' + lbl2 + '» عقب بود؛ ' + ids.length + ' رکورد که قصد حذفشان را نداشتید حفظ و ادغام شد.', 'warn');
            });
          } catch (eStale) {}
          /* پاسخ ok فقط یعنی درخواست پردازش شد، نه اینکه همهٔ کلیدها ذخیره شدند.
             حذف dirty صرفاً با ACK صریح هر کلید مجاز است؛ در غیر این صورت پیام زرد
             باید بماند تا کاربر با سبزشدن کاذب، تغییرِ نرسیده را امن تصور نکند. */
          var hasAckList = Array.isArray(d.savedKeys);
          var savedKeys = hasAckList ? d.savedKeys : [];
          var unacknowledged = [];
          savedKeys.forEach(function (k) {
            if (keys.indexOf(k) < 0 || confl.indexOf(k) >= 0 || rejected.indexOf(k) >= 0 || skipped.indexOf(k) >= 0 || forbidden.indexOf(k) >= 0) return;
            /* ACK belongs to submittedLocal[k], not to an edit made after fetch began. */
            if (Object.prototype.hasOwnProperty.call(submittedLocal, k) && sameSyncJson(rd(k), submittedLocal[k])) delete state.dirty[k];
            else state.dirty[k] = true;
          });
          keys.forEach(function (k) {
            if (!hasAckList || (savedKeys.indexOf(k) < 0 && confl.indexOf(k) < 0 && rejected.indexOf(k) < 0 && skipped.indexOf(k) < 0 && forbidden.indexOf(k) < 0)) {
              if (unacknowledged.indexOf(k) < 0) unacknowledged.push(k);
              state.dirty[k] = true;
            }
          });
          if (!hasAckList) noteSyncError('push', 'ack', 'savedKeys_missing', d);
          saveDirty();
          state.lastPushResult = Object.assign({}, d, { unacknowledged: unacknowledged });
          state.netFailAttempt = 0;
          if (+d.rev > (+state.lastRev || 0)) setRev(d.rev);
          pingTabs(); /* v33.21.1: پوش موفق → تب‌های دیگر همین مرورگر فوری دلتا-پول بزنند */
          /* v15.0 (US-384): تعارض = دستگاه دیگری زودتر نوشته → ادغام هوشمند با نسخه سرور و ارسال مجدد */
          if (confl.length) {
            var protectedConfl = Array.isArray(d.protectedConflicts) ? d.protectedConflicts : [];
            confl.forEach(function (k) {
              try {
                var srvStr = (d.serverData || {})[k];
                if (typeof srvStr !== 'string') return;
                var merged;
                if (protectedConfl.indexOf(k) >= 0 && typeof window.ptfMergeProtectedFinanceConflict === 'function') {
                  merged = window.ptfMergeProtectedFinanceConflict(k, rd(k), data[k], srvStr);
                } else merged = (typeof window.ptfSmartMerge === 'function') ? window.ptfSmartMerge(k, rd(k), srvStr) : srvStr;
                if (typeof window.ptfApplyDeletionTombstones === 'function') merged = window.ptfApplyDeletionTombstones(k, merged);
                state.pulling = true; /* جلوگیری از حلقه dirty هنگام اعمال */
                wr(k, merged);
                state.pulling = false;
                state.dirty[k] = true; /* نتیجه ادغام دوباره push می‌شود (این‌بار با base جدید پذیرفته می‌شود) */
              } catch (eM) {}
            });
            try { audit('سیستم', '🔀 تعارض همزمانی سینک روی ' + confl.join('، ') + ' — ادغام هوشمند انجام و مجدد ارسال شد (US-384)', 'SYNC'); } catch (eA) {}
            refreshCurrentPanel();
            schedulePush();
          }
          /* v34.39.78 (BENIGN-REJECT-HEAL): ردِ «بی‌ضرر» (کپی محلی آرایهٔ خالی و
             سرور داده دارد) یعنی چیزی برای از دست دادن نیست: dirty پاک می‌شود و
             pull بعدی همان مقدار سرور را برمی‌گرداند. پیش از این چنین کلیدی
             برای همیشه dirty می‌ماند و هر ۴ ثانیه دوباره فرستاده می‌شد. */
          var _benignHealed = 0;
          if (_cls.benign.length) {
            /* v34.39.78 (HEAL-NO-LOST-EDIT): فقط کلیدی پاک می‌شود که مقدار محلی‌اش
               هنوز همان چیزی است که در همین درخواست فرستادیم؛ اگر کاربر بین ارسال
               و پاسخ چیزی نوشته باشد، dirty می‌ماند و ادیت گم نمی‌شود. */
            _cls.benign = _cls.benign.filter(function (k) {
              try { return Object.prototype.hasOwnProperty.call(submittedLocal, k) && sameSyncJson(rd(k), submittedLocal[k]); } catch (eHealSafe) { return false; }
            });
            _cls.benign.forEach(function (k) { delete state.dirty[k]; });
            try { saveDirty(); } catch (eSaveBenign) {}
            try {
              if (typeof window.ptfBEnqueueKeys === 'function') { /* صف فاز B هم پاک شود */ }
              if (typeof window.ptfBClearQueueKeys === 'function') window.ptfBClearQueueKeys(_cls.benign);
            } catch (eQBenign) {}
            _benignHealed = _cls.benign.length;
            try {
              audit('سیستم', '♻️ ' + _benignHealed + ' کلید با کپی محلی خالی از سرور بازخوانی می‌شود (سپر داده‌صفر): ' + _cls.benign.join('، '), 'SYNC');
            } catch (eAuditBenign) {}
            try { if (typeof window.ptfSyncPullNow === 'function') window.ptfSyncPullNow(function () {}); } catch (ePullBenign) {}
          }
          /* کلیدهای بی‌ضرری که مقدارشان از لحظهٔ ارسال تغییر کرده، در مسیر عادی
             «تأییدنشده» می‌مانند تا ادیت تازه هم ارسال شود. */
          if (forbidden.length) {
            setSyncBadge('forbidden');
            try { audit('سیستم', '⛔ سرور کلیدهای خارج از allowlist نقش را رد کرد: ' + forbidden.join('، '), 'SYNC-RBAC'); } catch (eF2) {}
          } else if (rejected.length || skipped.length || unacknowledged.length) {
            setSyncBadge('warn');
            try { if (typeof ptfToast === 'function') ptfToast('⚠️ ' + Math.max(rejected.length + skipped.length, unacknowledged.length) + ' تغییر هنوز روی سرور تأیید نشده است؛ تب را نبندید و وضعیت همگام‌سازی را بررسی کنید.', 'warn'); } catch (eAck) {}
            /* v34.39.78 (NO-PUSH-STORM): اگر تنها مانع، ردِ قطعی است (حجم/allowlist/
               سپر داده)، تلاش دوبارهٔ ۴ثانیه‌ای فقط سرور را شلوغ می‌کرد و push
               دستگاه‌های دیگر را با قفل/۵۰۳ می‌خواباند. حالا: تلاش آرام ۵دقیقه‌ای
               + ثبت دلیل در تشخیص؛ دادهٔ محلی دست‌نخورده می‌ماند. */
            if (needsFastRetry(_cls)) schedulePush();
            else scheduleSlowRetry(_cls);
          } else setSyncBadge('ok');
          notifyPushWaiters(!confl.length && !forbidden.length && !rejected.length && !skipped.length && !unacknowledged.length, { conflicts: confl, forbidden: forbidden, rejected: rejected, skipped: skipped, savedKeys: savedKeys, unacknowledged: unacknowledged, rejectReasons: _cls.reasons, benign: _cls.benign, classed: _cls });
        } else {
          setSyncBadge('warn');
          /* v34.7.91 (SYNC-DIAG-001): ثبت علت دقیق رد شدن push برای تشخیص/نمایش */
          noteSyncError('push', d.needLogin ? 'needLogin' : (d.error === 'Forbidden: role not allowed' ? 'forbidden' : 'server'), d.error || (d.needLogin ? 'نشست منقضی' : ''), d);
          /* v33.2.1 HOTFIX: اگر push ناموفق بود، هشدار واضح بده — تغییرات محلی حفظ می‌شوند */
          if (d.needLogin) {
            refreshAuthToken();
          } else if (d.error === 'Forbidden: role not allowed') {
            setSyncBadge('forbidden');
            try { if (typeof ptfToast === 'function') ptfToast('⛔ تغییرات شما ذخیره نشد — نقش فعلی اجازه ویرایش این بخش را ندارد. تغییرات محلی حفظ شده‌اند.', 'warn'); } catch (eT) {}
          } else {
            try { if (typeof ptfToast === 'function') ptfToast('⚠️ ذخیره در سرور ناموفق — تغییرات محلی حفظ شده‌اند و بعداً تلاش مجدد می‌شود. خطا: ' + (d.error || ''), 'warn'); } catch (eT) {}
          }
          saveDirty(); // v33.2.1: dirty keys persisted for recovery after refresh
          /* v34.39.78 (503-BACKOFF): خطای موقتی سرور (قفل/بازیابی) تلاش بی‌فاصله
             نمی‌گیرد؛ همان backoff نمایی مسیر شبکه اعمال می‌شود. */
          if (d.needRetry || d.error === 'sync_lock_unavailable' || d.error === 'pending_sales_transaction_recovery') {
            state.netFailAttempt = (+state.netFailAttempt || 0) + 1;
            setTimeout(schedulePush, retryDelayFor(state.netFailAttempt, 'network'));
          } else schedulePush(); // دوباره تلاش
          notifyPushWaiters(false, { reason: d.error || 'push-fail' });
        }
      })
      .catch(function (error) {
        _pushGuard.done();
        state.pushing = false;
        state.pushStartedAt = 0;
        var _aborted = _pushGuard.aborted() || (error && error.name === 'AbortError');
        state.lastPushResult = { ok: false, reason: _aborted ? 'timeout' : 'network', error: String(error || '') };
        state.online = false;
        noteSyncError('push', _aborted ? 'timeout' : 'network',
          _aborted ? ('درخواست ارسال در سقف ' + Math.round(rslLimits().pushMs / 1000) + ' ثانیه پاسخ نداد') : '', error || '');
        setSyncBadge('offline');
        notifyPushWaiters(false, { reason: _aborted ? 'timeout' : 'network' });
        /* v34.39.78: backoff نمایی به‌جای ۱۵ثانیهٔ ثابت — سرور گرفتار را بیشتر
           شلوغ نمی‌کنیم و هر تلاش بعدی دیرتر می‌آید (۵ → ۱۰ → ۲۰ … تا ۱۲۰ ثانیه). */
        state.netFailAttempt = (+state.netFailAttempt || 0) + 1;
        setTimeout(schedulePush, retryDelayFor(state.netFailAttempt, 'network'));
      });
  }

  window.ptfSyncFlushNow = function (cb) {
    /* Phase B owns the write transport. The public retry/barrier API stays the same,
       but delegates to the keyed queue and returns its exact per-key ACK result. */
    try {
      if (typeof window.ptfBPhaseActive === 'function' && window.ptfBPhaseActive()) {
        if (pushViaPhaseB(function (ok, result) {
          if (typeof cb === 'function') { try { cb(!!ok, result || {}); } catch (eBcb) {} }
        })) return;
      }
    } catch (ePhaseFlush) {}
    if (typeof cb === 'function') pushWaiters.push(cb);
    if (!Object.keys(state.dirty).length) {
      /* v34.39.78 (HONEST-VERDICT): «هیچ dirty نیست» همیشه یعنی «همه‌چیز ارسال شد»
         نیست؛ اگر صف فاز B هنوز ردیف دارد، سبزِ کاذب به کاربر می‌گفت تغییرات
         تأیید شد. این‌جا صف صادقانه گزارش می‌شود. */
      var _bq = [];
      try { _bq = (typeof window.ptfBPendingKeys === 'function') ? (window.ptfBPendingKeys() || []) : []; } catch (eBq) { _bq = []; }
      if (_bq.length) { notifyPushWaiters(false, { reason: 'queue-pending', pending: _bq }); return; }
      notifyPushWaiters(true, { empty: true }); return;
    }
    clearTimeout(state.pushTimer);
    pushDirty();
  };
  /* A domain command that derives rows from another store needs a stronger barrier
     than a generic "some push completed" callback. In particular, a write may occur
     while an older generation of that same key is already in flight. Wait until the
     requested keys themselves have no unacknowledged generation before issuing the
     command; never let an unrelated/in-flight ACK release this barrier. */
  window.ptfSyncFlushKeysNow = function (requestedKeys, cb) {
    var keys = (Array.isArray(requestedKeys) ? requestedKeys : [requestedKeys]).map(function (k) { return String(k || ''); }).filter(function (k, i, a) { return !!k && a.indexOf(k) === i; });
    var finished = false, deadline = Date.now() + 30000;
    function finish(ok, extra) {
      if (finished) return;
      finished = true;
      if (typeof cb === 'function') { try { cb(!!ok, extra || {}); } catch (eCb) {} }
    }
    if (!keys.length || keys.some(function (k) { return SYNC_KEYS.indexOf(k) < 0; })) { finish(false, { reason: 'invalid-key' }); return; }
    if (keys.some(function (k) { return !!state.dirty[k] && !syncAllowedKey(k); })) { finish(false, { reason: 'forbidden-dirty-key' }); return; }
    function attempt() {
      if (finished) return;
      if (keys.some(function (k) { return !!state.writeFailures[k]; })) { finish(false, { reason: 'local-write-failure' }); return; }
      var pending = keys.filter(function (k) { return !!state.dirty[k]; });
      if (!pending.length) { finish(true, { keys: keys.slice(), empty: true }); return; }
      if (Date.now() >= deadline) { finish(false, { reason: 'key-flush-timeout', keys: pending }); return; }
      /* Do not attach to the current request: it may carry an older generation. */
      if (state.pushing) { setTimeout(attempt, 50); return; }
      window.ptfSyncFlushNow(function (ok, extra) {
        var remaining = keys.filter(function (k) { return !!state.dirty[k]; });
        if (ok && !remaining.length) { finish(true, { keys: keys.slice(), savedKeys: (extra && extra.savedKeys) || [] }); return; }
        /* Conflict recovery creates a new dirty generation. It is safe to retry the
           barrier, but transport/RBAC/rejection failures must stay fail-closed. */
        if (remaining.length && extra && Array.isArray(extra.conflicts) && extra.conflicts.length && Date.now() < deadline) { setTimeout(attempt, 0); return; }
        finish(false, extra || { reason: 'key-not-acknowledged', keys: remaining });
      });
    }
    attempt();
  };
  window.ptfConfirmCloudSave = function (localMsg) {
    /* سازگاری عقب‌رو با string؛ فرم‌های جدید key/id/label می‌دهند تا رسید دقیق
       همان رکورد را نمایش دهیم. */
    if (localMsg && typeof localMsg === 'object') {
      window.ptfSyncTrackRecordSave(localMsg);
      return;
    }
    if (typeof ptfToast === 'function') ptfToast((localMsg || 'روی این دستگاه ذخیره شد') + ' — در حال ارسال به سرور…', 'info');
    window.ptfSyncFlushNow(function (ok) {
      if (typeof ptfToast !== 'function') return;
      if (ok) ptfToast('روی سرور هم ثبت شد. در دستگاه دیگر بعد از تازه‌سازی دیده می‌شود.', 'ok');
      else ptfToast('هنوز به سرور نرسید. تب را نبندید تا نوار زرد پایین صفحه خاموش و نشانگر همگام سبز شود.', 'warn');
    });
  };

  /* رسید قابل‌فهم برای فرم‌های اصلی: ثبت محلی را با «تأیید سرور» یکی نکنید.
     کلید یک store کامل است، بنابراین ACK همان key یعنی رکوردی که همین لحظه داخل
     snapshot آن قرار گرفته نیز روی سرور نوشته شده است. */
  window.ptfSyncTrackRecordSave = function (opts) {
    opts = opts || {};
    var key = String(opts.key || '');
    var label = String(opts.label || 'رکورد');
    var id = String(opts.id || '');
    if (!key) return;
    try { if (typeof ptfToast === 'function') ptfToast('🟡 ' + label + (id ? ' «' + id + '»' : '') + ' روی این دستگاه ثبت شد؛ در انتظار تأیید سرور…', 'info'); } catch (eT) {}
    function finish(ok, extra) {
      extra = extra || {};
      var ack = (extra.savedKeys || []).indexOf(key) > -1 || (!!extra.empty && Object.keys(state.dirty).indexOf(key) < 0);
      if (ok && ack) {
        try { if (typeof ptfToast === 'function') ptfToast('🟢 ' + label + (id ? ' «' + id + '»' : '') + ' روی سرور تأیید شد.', 'ok'); } catch (eOk) {}
      } else {
        try { if (typeof ptfToast === 'function') ptfToast('🟡 ' + label + (id ? ' «' + id + '»' : '') + ' هنوز تأیید سرور ندارد؛ تب را نبندید.', 'warn'); } catch (eWarn) {}
      }
    }
    /* push در حال اجرا باشد: callback همان push جاری نیست؛ یک تلاش کوتاه بعدی
       رسید را به ACK واقعی وصل می‌کند. */
    if (state.pushing) { setTimeout(function () { window.ptfSyncTrackRecordSave(opts); }, 700); return; }
    window.ptfSyncFlushNow(finish);
  };

  /* ---------- pull دوره‌ای ---------- */
  /* v33.21.1 (به انتخاب کارفرما): پینگ بین‌تبی — هر تب که دادهٔ تازه اعمال کرد یا پوش موفق داشت،
     این نشانگر کوچک را می‌نویسد؛ رویداد storage در بقیهٔ تب‌های همین مرورگر (حتی پنهان) فوری
     می‌شلیکد و یک دلتا-پولِ فوری می‌دهند — همگام‌سازی لحظه‌ای بین تب‌ها بدون رکوئست اضافهٔ دوره‌ای. */
  function pingTabs() {
    try { localStorage.setItem('ptf_sync_ping', JSON.stringify({ rev: state.lastRev, t: Date.now() })); } catch (e) {}
  }

  /* v34.38.10 (SYNC-SNAPSHOT-INTEGRITY): پاسخ pull قبل از هر write اعتبارسنجی
     می‌شود. JSON کاملِ HTTP به‌تنهایی کافی نیست: اگر سرور یک projection قدیمی،
     کوتاه‌شده یا با shape نادرست بدهد، count/bytes اعلام‌شده باید آن را رد کند.
     این گیت روی پاسخ‌های قدیمی که snapshot ندارند backward-compatible است؛ اما
     پاسخ v2 ناقص fail-closed است و آخرین snapshot سالم دست‌نخورده می‌ماند. */
  function ptfUtf8Bytes(value) {
    value = String(value == null ? '' : value);
    try { if (typeof TextEncoder === 'function') return new TextEncoder().encode(value).length; } catch (eTE) {}
    try { return unescape(encodeURIComponent(value)).length; } catch (eUE) { return value.length; }
  }
  function ptfPayloadShape(value) {
    if (Array.isArray(value)) return { kind: 'array', count: value.length };
    if (value && typeof value === 'object') return { kind: 'object', count: Object.keys(value).length };
    return { kind: typeof value, count: null };
  }
  function ptfSha256(value) {
    try {
      var c = window.crypto || window.msCrypto;
      if (!c || !c.subtle || typeof TextEncoder !== 'function') return Promise.resolve('');
      return c.subtle.digest('SHA-256', new TextEncoder().encode(String(value))).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
    } catch (eHash) { return Promise.resolve(''); }
  }
  /* v34.38.11: مقایسهٔ hash «canonical» حذف شد. canonicalSha256 سرور روی بازتولید
     json_encode پی‌اچ‌پی محاسبه می‌شود و مرورگر هرگز نمی‌تواند آن را بازسازی کند
     (۱.۰ در برابر ۱، {} در برابر []، خروجی PRETTY_PRINT فرمان‌های دامنه، فرار اسلش).
     معیار درست، sha256 خودِ بایت‌های payload است که chunk بایتی دقیقاً همان را
     تحویل می‌دهد — نگاه کنید به verifyAssembled در ptfSyncPullAtomic. */
  function ptfValidatePullPayload(d) {
    if (!d || d.ok !== true) return { ok: false, reason: 'invalid-response' };
    var snapshot = d.snapshot;
    /* سرورهای قدیمی هنوز contract ندارند؛ تا زمان rollout کامل، فقط shape پایه
       را بررسی می‌کنیم و مسیر قبلی را نمی‌شکنیم. */
    if (!snapshot) return { ok: true, legacy: true };
    if (snapshot.complete !== true || (+snapshot.rev || 0) !== (+d.rev || 0) ||
        (d.snapshotId && String(d.snapshotId) !== String(snapshot.id || ''))) return { ok: false, reason: 'snapshot-incomplete' };
    var data = d.data || {}, stats = snapshot.keys || {}, dataKeys = Object.keys(data);
    if (!Array.isArray(snapshot.keyList) || (+snapshot.count || 0) !== snapshot.keyList.length || snapshot.keyList.length !== dataKeys.length ||
        !/^[a-f0-9]{64}$/i.test(String(snapshot.checksum || ''))) return { ok: false, reason: 'snapshot-manifest-invalid' };
    var listed = snapshot.keyList.slice().sort().join('\\x1f'), received = dataKeys.slice().sort().join('\\x1f');
    if (listed !== received) return { ok: false, reason: 'snapshot-key-list-mismatch' };
    var bad = '', unavailable = [];
    Object.keys(data).some(function (k) {
      if (SYNC_KEYS.indexOf(k) < 0) { bad = k + ':unknown-key'; return true; }
      if (typeof data[k] !== 'string') { bad = k + ':not-string'; return true; }
      var parsed;
      try { parsed = JSON.parse(data[k]); } catch (eJson) { bad = k + ':invalid-json'; return true; }
      var actual = ptfPayloadShape(parsed), expected = stats[k];
      /* v34.38.16 (PULL-RESILIENCE): اگر سرور برای کلید entryِ کاملِ manifest ندارد
         (مثل کلیدِ commission_records که مقدارش شیء/تهی است و سرور count/kind را درست
         گزارش نمی‌کند)، کلِ snapshot fail نمی‌شود؛ کلید در فهرست unavailable می‌رود تا
         caller نسخهٔ سالمِ محلیِ همان کلید را نگه دارد و بقیهٔ کلیدها اعمال شوند.
         (الگوی v34.38.11 برای کلیدِ ناخوانا در مسیر اتمیک.) */
      if (d.contract === 'ptf-sync-v2' && (!expected || expected.count == null || expected.bytes == null ||
          !/^[a-f0-9]{64}$/i.test(String(expected.sha256 || '')))) {
        unavailable.push(k);
        return false;
      }
      if (expected) {
        if (expected.kind !== actual.kind || (expected.count != null && +expected.count !== actual.count) ||
            (expected.bytes != null && +expected.bytes !== ptfUtf8Bytes(data[k]))) {
          bad = k + ':integrity-mismatch'; return true;
        }
      }
      return false;
    });
    if (bad) return { ok: false, reason: bad };
    var res = { ok: true, legacy: false, snapshotId: snapshot.id || '' };
    if (unavailable.length) res.unavailable = unavailable;
    return res;
  }
  window.ptfSyncValidatePull = ptfValidatePullPayload;

  /* v34.38.10 (ATOMIC-SNAPSHOT-PULL): pull کاملِ قابل ادامه.
     data_pull برای deltaهای کوچک سریع‌تر است؛ این مسیر برای bootstrap/بازیابی کامل
     manifest می‌گیرد، collectionهای بزرگ را با حداکثر چهار worker در chunk می‌خواند
     و فقط پس از تکمیل همهٔ کلیدها آن‌ها را روی cache فعال می‌کند.

     v34.38.11 (ATOMIC-PULL-COMPLETION — RCA «دریافت کامل CRM انجام نشد»): سه ریشهٔ
     شکستِ همیشگی این مسیر برداشته شد.
     ۱) صحت‌سنجی دیگر روی بازتولید JSON در مرورگر تکیه نمی‌کند. chunk بایتی، تکه‌های
        دقیقِ همان رشتهٔ سرور را می‌دهد و کلاینت فقط الحاق + sha256 می‌کند. قبلاً
        rows دوباره با JSON.stringify کدگذاری می‌شد و هر اختلاف طبیعی PHP/JS
        (۱.۰ در برابر ۱، {} در برابر []، فرار اسلش) کل snapshot را رد می‌کرد —
        و بدتر، در صورت عبور، شکل داده را هم عوض می‌کرد.
     ۲) کلید ناخوانا دیگر کل bootstrap را زمین نمی‌زند؛ سرور آن را در unavailable
        گزارش می‌کند، بقیه کامل می‌آیند و آخرین نسخهٔ سالم محلی همان کلید می‌ماند.
     ۳) تغییر rev سراسری وسط pull با pin کردن rev هر collection تحمل می‌شود و در
        صورت تغییر واقعی، manifest تازه با backoff دوباره تلاش می‌شود (چند نوبت)،
        به‌جای شکست پس از یک retry. */
  var atomicPullRunning = false;
  var ATOMIC_CHUNK_BYTES = 262144;
  window.ptfSyncPullAtomic = function (cb, options) {
    options = options || {};
    if (atomicPullRunning) { if (typeof cb === 'function') cb({ ok: false, reason: 'busy' }); return; }
    atomicPullRunning = true;
    state.pullRequesting = true;
    var maxAttempts = 4;
    function finish(result) {
      atomicPullRunning = false;
      state.pullRequesting = false;
      state.lastPullResult = result || { ok: false, reason: 'unknown' };
      if (typeof cb === 'function') { try { cb(result || { ok: false, reason: 'unknown' }); } catch (eCb) {} }
    }
    function getJson(url, retryNo) {
      retryNo = +retryNo || 0;
      return Promise.resolve().then(function () { return fetch(url, { headers: authHeaders(false), cache: 'no-store' }); }).then(function (r) {
        return r.json().then(function (d) { var httpOk = (r.ok === undefined) ? true : r.ok; if (!httpOk || !d || d.ok !== true) { var e = new Error((d && d.error) || ('HTTP ' + (r.status || 'unknown'))); e.ptfReason = (d && d.error) || 'endpoint'; throw e; } return d; });
      }).catch(function (e) {
        /* network/5xx/transport failures get bounded exponential backoff; auth and
           snapshot conflicts are surfaced immediately to the outer retry policy. */
        var msg = String(e && (e.message || e.ptfReason) || '');
        if (retryNo >= 2 || e && e.ptfReason === 'snapshot_changed' || /authentication|forbidden|unauthorized|collection_forbidden/i.test(msg)) throw e;
        return new Promise(function (resolve) { setTimeout(resolve, 250 * Math.pow(2, retryNo)); }).then(function () { return getJson(url, retryNo + 1); });
      });
    }
    function pullOneCollection(snapshotId, key, spec, archiveRev) {
      if (!spec || spec.available !== true) return Promise.reject(new Error('collection_unavailable:' + key));
      var pins = '&keyRev=' + (+spec.rev || 0) + '&archiveRev=' + (+archiveRev || 0);
      var base = API + '?action=data_chunk&collection=' + encodeURIComponent(key) + '&snapshot=' + encodeURIComponent(snapshotId) + pins;
      function verifyAssembled(assembled) {
        /* بایت‌های دریافتی باید دقیقاً همان payload سرور باشند: طول + شکل + sha256. */
        if (spec.bytes != null && ptfUtf8Bytes(assembled) !== +spec.bytes) throw new Error('snapshot_bytes_mismatch:' + key);
        var parsed;
        try { parsed = JSON.parse(assembled); } catch (eParse) { throw new Error('snapshot_payload_invalid:' + key); }
        var sh = ptfPayloadShape(parsed);
        if (spec.kind && sh.kind !== spec.kind) throw new Error('snapshot_kind_mismatch:' + key);
        if (spec.count != null && sh.count !== +spec.count) throw new Error('snapshot_count_mismatch:' + key);
        var want = String(spec.payloadSha256 || spec.sha256 || '');
        if (!/^[a-f0-9]{64}$/i.test(want)) return Promise.resolve(assembled);
        return ptfSha256(assembled).then(function (actual) {
          /* مرورگر بدون crypto.subtle: طول/شکل/تعداد تأیید شده‌اند و hash مانع نمی‌شود. */
          if (actual && actual.toLowerCase() !== want.toLowerCase()) throw new Error('snapshot_checksum_mismatch:' + key);
          return assembled;
        });
      }
      /* مسیر ترجیحی v34.38.11 — برش بایتیِ دقیق، بدون هیچ بازتولید JSON در مرورگر. */
      if (spec.chunkBytes || options.byteChunks) {
        var limit = Math.max(4096, +spec.chunkBytes || ATOMIC_CHUNK_BYTES);
        var parts = [], byteOffset = 0, totalBytes = null, guard = 0;
        var nextPart = function () {
          return getJson(base + '&mode=bytes&offset=' + byteOffset + '&limit=' + limit).then(function (d) {
            if (d.snapshot !== snapshotId || typeof d.part !== 'string') throw new Error('snapshot_payload_invalid:' + key);
            if (totalBytes === null) totalBytes = +d.bytesTotal || 0;
            if ((+d.bytesTotal || 0) !== totalBytes) throw new Error('snapshot_progress_invalid:' + key);
            var nextOff = +d.nextOffset || 0;
            if (!d.done && nextOff <= byteOffset) throw new Error('snapshot_progress_invalid:' + key);
            if (++guard > 8192) throw new Error('snapshot_progress_invalid:' + key);
            parts.push(d.part);
            byteOffset = nextOff;
            if (!d.done) return nextPart();
            var assembled = parts.join('');
            if (ptfUtf8Bytes(assembled) !== totalBytes) throw new Error('snapshot_bytes_mismatch:' + key);
            return verifyAssembled(assembled);
          });
        };
        return nextPart();
      }
      /* سازگاری عقب‌رو با سرور قدیمی‌تر (بدون mode=bytes) — اسکیوی استقرار. */
      var kind = spec.kind || 'array';
      if (kind !== 'array') {
        return getJson(base + '&offset=0&limit=500').then(function (d) {
          if (d.snapshot !== snapshotId || typeof d.value !== 'string') throw new Error('snapshot_payload_invalid:' + key);
          var parsed = JSON.parse(d.value), sh = ptfPayloadShape(parsed);
          if (spec.count != null && sh.count !== spec.count) throw new Error('snapshot_count_mismatch:' + key);
          return d.value;
        });
      }
      var rows = [], offset = 0, total = null;
      function next() {
        return getJson(base + '&offset=' + offset + '&limit=500').then(function (d) {
          if (d.snapshot !== snapshotId || !Array.isArray(d.rows)) throw new Error('snapshot_payload_invalid:' + key);
          if (total === null) total = +d.total || 0;
          if (+d.total !== total || (d.nextOffset <= offset && !d.done)) throw new Error('snapshot_progress_invalid:' + key);
          rows = rows.concat(d.rows);
          offset = +d.nextOffset || offset;
          if (!d.done) return next();
          if (total !== rows.length || (spec.count != null && spec.count !== rows.length)) throw new Error('snapshot_count_mismatch:' + key);
          return JSON.stringify(rows);
        });
      }
      return next();
    }
    function runAttempt(attempt, carry) {
      /* v34.38.11: پیشرفت تلاش قبلی هدر نمی‌رود — collectionهایی که rev خودشان و rev
         بایگانی سنگ‌قبر عوض نشده، دوباره دانلود نمی‌شوند و فقط کلیدِ واقعاً تغییرکرده
         تازه گرفته می‌شود. روی دیتاست چندمگابایتی، این تفاوت «هرگز تمام نشدن» و
         «تمام شدن» است. */
      carry = carry || {};
      var manifestUrl = API + '?action=data_manifest';
      getJson(manifestUrl).then(function (manifest) {
        if (!manifest || manifest.contract !== 'ptf-sync-v2') { finish({ ok: false, reason: 'endpoint', atomic: true }); return; }
        if (!manifest.snapshot || manifest.snapshot.complete !== true) { finish({ ok: false, reason: 'manifest_incomplete', atomic: true }); return; }
        var snapshot = manifest.snapshot, specs = snapshot.keys || {}, keys = Object.keys(specs);
        /* کلیدهای ناخوانا (فایل غایب/JSON خراب) از منظر سرور اعلام می‌شوند؛ pull بقیه
           کامل انجام می‌شود و نسخهٔ سالم محلیِ همان کلیدها دست‌نخورده می‌ماند. */
        var unavailable = Object.keys(snapshot.unavailable || {});
        if (!Array.isArray(snapshot.keyList) || (+snapshot.count || 0) !== snapshot.keyList.length || snapshot.keyList.slice().sort().join('\x1f') !== keys.slice().sort().join('\x1f') || !/^[a-f0-9]{64}$/i.test(String(snapshot.checksum || '')) ||
            keys.some(function (k) { return !specs[k] || specs[k].available !== true || !/^[a-f0-9]{64}$/i.test(String(specs[k].payloadSha256 || specs[k].sha256 || specs[k].canonicalSha256 || '')); })) { finish({ ok: false, reason: 'manifest_integrity_invalid', atomic: true }); return; }
        if (!keys.length) {
          finish({ ok: true, applied: 0, rev: snapshot.rev, fresh: !(+snapshot.rev), snapshotId: snapshot.id, atomic: true, unavailable: unavailable, degraded: unavailable.length > 0 });
          return;
        }
        var payload = {}, cursor = 0, failed = null, reused = 0;
        var archiveRev = +snapshot.archiveRev || 0;
        function worker() {
          if (failed) return Promise.resolve();
          var i = cursor++;
          if (i >= keys.length) return Promise.resolve();
          var k = keys[i];
          var kept = carry[k];
          if (kept && +kept.rev === (+specs[k].rev || 0) && +kept.archiveRev === archiveRev && typeof kept.str === 'string') {
            payload[k] = kept.str; reused++;
            return worker();
          }
          return pullOneCollection(snapshot.id, k, specs[k], archiveRev).then(function (str) { payload[k] = str; return worker(); }, function (e) { failed = e; return Promise.resolve(); });
        }
        var workers = [], n = Math.min(4, keys.length);
        for (var w = 0; w < n; w++) workers.push(worker());
        Promise.all(workers).then(function () {
          if (failed) throw failed;
          /* هیچ writeای تا این نقطه انجام نشده است: پاسخ کامل در staging حافظه است. */
          var before = {}, staged = {}, applied = 0;
          keys.forEach(function (k) {
            before[k] = rd(k);
            var str = payload[k];
            if (options.reconcile && before[k] && typeof window.ptfSmartMerge === 'function') {
              try {
                var merged = window.ptfSmartMerge(k, before[k], str, { preferRemoteOpex: !state.dirty[k] });
                if (typeof window.ptfApplyDeletionTombstones === 'function') merged = window.ptfApplyDeletionTombstones(k, merged);
                if (merged !== str) state.dirty[k] = true;
                str = merged;
              } catch (eMerge) {}
            }
            staged[k] = str;
          });
          try {
            state.pulling = true;
            Object.keys(staged).forEach(function (k) {
              if (wr(k, staged[k]) === false) throw new Error('local_projection_write_failed:' + k);
              applied++;
            });
            state.pulling = false;
          } catch (eApply) {
            state.pulling = false;
            /* rollback best-effort؛ مهم‌تر از آن، cursor/revision تا commit کامل جلو نمی‌رود. */
            Object.keys(before).forEach(function (k) { if (before[k] !== null && before[k] !== undefined) { try { wr(k, before[k]); } catch (eRb) {} } });
            throw eApply;
          }
          applyServerMeta(manifest.meta || {}, snapshot.rev);
          setRev(snapshot.rev);
          saveDirty();
          if (typeof ptfUpdateGuardCounts === 'function') ptfUpdateGuardCounts();
          if (applied) { refreshCurrentPanel(); pingTabs(); }
          finish({ ok: true, applied: applied, rev: snapshot.rev, fresh: !(+snapshot.rev), snapshotId: snapshot.id, atomic: true, unavailable: unavailable, degraded: unavailable.length > 0, reused: reused, attempts: attempt + 1 });
        }).catch(function (e) {
          var nextCarry = {};
          Object.keys(payload).forEach(function (k) { nextCarry[k] = { rev: +((specs[k] || {}).rev || 0), archiveRev: archiveRev, str: payload[k] }; });
          retryOrFail(attempt, e, nextCarry);
        });
      }).catch(function (e) { retryOrFail(attempt, e, carry); });
    }
    /* v34.38.11: تغییر snapshot وسط pull روی CRM شلوغ «عادی» است، نه خطا. تا سه بار
       دیگر با manifest تازه و backoff کوتاه تلاش می‌کنیم؛ chunkهای collectionهای
       بدون تغییر با pin شدن rev دوباره دانلود نمی‌شوند. سایر خطاها fail-closed
       می‌مانند و آخرین snapshot سالم محلی دست‌نخورده باقی می‌ماند. */
    function retryOrFail(attempt, e, carry) {
      var msg = String((e && (e.ptfReason || e.message)) || '');
      var retriable = msg.indexOf('snapshot_changed') > -1 || msg.indexOf('collection_missing') > -1;
      if (retriable && attempt + 1 < maxAttempts) {
        setTimeout(function () { runAttempt(attempt + 1, carry); }, Math.min(4000, 300 * Math.pow(2, attempt)));
        return;
      }
      finish({ ok: false, reason: (e && e.ptfReason) || (e && e.message) || 'atomic-pull-failed', atomic: true, attempts: attempt + 1 });
    }
    runAttempt(0, null);
  };

  /* v34.38.1 (COLD-BOOT-HYDRATE): اولین pull هر بوت، حداکثر ۲ ثانیه منتظر آب‌رسانی
     آینه IDB می‌ماند تا krevs کلیدهای offloadشده کامل باشد و به‌جای دانلود کامل
     چندمگابایتی کل دیتاست در هر رفرش، پاسخ fresh/دلتا بگیرد. fail-open: نبود
     helper، خطا، یا timeout ⇒ ادامه فوری مثل قبل. فقط یک‌بار در هر بوت. */
  var _bootHydrateGated = false;
  function pullCheck(done, forceFull, opts) {
    if (!curSession().user) { if (done) done({ ok: false, reason: 'session' }); return; }
    if (!_bootHydrateGated && typeof window.ptfBWhenHydrated === 'function' && !window.ptfBIdbHydrated) {
      _bootHydrateGated = true;
      var _gateFired = false;
      var _gateTimer = null;
      try { _gateTimer = setTimeout(function () { if (!_gateFired) { _gateFired = true; pullCheck(done, forceFull, opts); } }, 2000); } catch (eGT) {}
      var _gateGo = function () {
        if (_gateFired) return;
        _gateFired = true;
        try { if (_gateTimer) clearTimeout(_gateTimer); } catch (eGC) {}
        pullCheck(done, forceFull, opts);
      };
      try { window.ptfBWhenHydrated(_gateGo); } catch (eGate) { _gateGo(); }
      return;
    }
    _bootHydrateGated = true;
    if (state.pushing || state.pullRequesting) { if (done) done({ ok: false, reason: 'busy' }); return; }
    /* v33.21.x (مدیریت تب برای کاهش بار سرور — پیکربندی به تأیید کارفرما):
       متمرکز: هر ۲۰ثانیه | غیرمتمرکزِ دیده‌شده: حداکثر هر ۱۲۰ثانیه | مخفی: حداکثر هر ۱۸۰ثانیه.
       (v33.21.0 مخفی را کامل متوقف می‌کرد که «رکورد دیر ظاهر می‌شود» را به همراه داشت.)
       پینگ بین‌تبی (opts.instant) و forceFull این آهسته‌سازی را دور می‌زنند.
       جبران: focus/visibilitychange → پول فوری (listener در بوت). */
    if (!forceFull && !(opts && opts.instant) && typeof document !== 'undefined') {
      var _isHidden = !!document.hidden;
      var _unfocused = !_isHidden && (typeof document.hasFocus === 'function' && !document.hasFocus());
      if (_isHidden || _unfocused) {
        var _bgNow = Date.now();
        var _bgGap = _isHidden ? 180000 : 120000;
        if (state.lastBgPull && (_bgNow - state.lastBgPull) < _bgGap) { if (done) done({ ok: true, skipped: 'throttled' }); return; }
        state.lastBgPull = _bgNow;
      }
    }
    /* v15.0 (US-384): اگر تغییر محلی معلق داریم، اول push — سرور با base-rev محافظت می‌کند
       (در فاز بوت این مسیر اجرا نمی‌شود چون pushDirty تا bootstrapped صبر می‌کند) */
    if (!forceFull && state.bootstrapped && Object.keys(state.dirty).length && !(opts && opts.allowDirtyMerge)) {
      pushDirty();
      if (done) done({ ok: false, reason: 'dirty-deferred' });
      return;
    }
    if (!hasSyncToken()) { retryPullAfterAuth(done, forceFull, opts); return; }
    state.authWait = 0;
    /* v34.38.10: bootstrap/full-reconcile از snapshot chunkی اتمیک استفاده می‌کند.
       اگر API قدیمی باشد، فقط خطای نبودن endpoint به مسیر legacy برمی‌گردد؛ خطای
       integrity/network هرگز با pull ناقص جایگزین نمی‌شود. */
    if (forceFull && window.PTF_CRM_SNAPSHOT_V2 === true && !(opts && opts.atomicFallback) && typeof window.ptfSyncPullAtomic === 'function') {
      window.ptfSyncPullAtomic(function (atomicResult) {
        atomicResult = atomicResult || { ok: false, reason: 'atomic-pull-failed' };
        if (atomicResult.ok !== false) {
          state.atomicFailStreak = 0;
          state.lastAtomicFailure = null;
          state.lastUnavailableKeys = atomicResult.unavailable || [];
          if (done) done(atomicResult);
          return;
        }
        if (atomicResult.reason === 'busy') { if (done) done(atomicResult); return; }
        state.atomicFailStreak = (+state.atomicFailStreak || 0) + 1;
        state.lastAtomicFailure = { reason: String(atomicResult.reason || ''), at: Date.now(), streak: state.atomicFailStreak };
        noteSyncError('pull', 'atomic', String(atomicResult.reason || 'atomic-pull-failed'), atomicResult);
        /* v34.38.11 (NO-DEAD-BOOTSTRAP): مسیر اتمیک هرگز نباید تنها راه ورود داده باشد.
           سرور قدیمی (endpoint) یا دو شکست پیاپی ⇒ همان pull دلتای معتبرِ قبلی اجرا
           می‌شود (با همان صحت‌سنجی count/bytes/sha256)، تا کاربر به‌جای حلقهٔ بی‌پایان
           «دریافت کامل CRM انجام نشد» داده‌اش را ببیند. تلاش اتمیک در بوت بعدی و پس از
           موفقیت دلتا دوباره از سر گرفته می‌شود. */
        if (/endpoint|unknown|not.?found/i.test(String(atomicResult.reason || '')) || state.atomicFailStreak >= 2) {
          pullCheck(done, forceFull, Object.assign({}, opts || {}, { atomicFallback: true, atomicFailReason: String(atomicResult.reason || '') }));
          return;
        }
        if (done) done(atomicResult);
      }, { reconcile: !!state.initialReconcile });
      return;
    }
    /* v31.6.23 BUG-SYNC-DIVERGENCE: startup reconciliation must not trust a
       browser's cached global rev. Two browsers can have the same rev marker
       but different localStorage contents; force=0 pulls the complete server
       snapshot and makes the server authoritative before normal polling. */
    var pullSince = forceFull ? 0 : state.lastRev;
    /* v33.21.0 (PTF-SCALE-P0 — دلتا-پول): نقشهٔ rev هرکلید می‌رود تا سرور فقط کلیدهای جدیدتر را بفرستد.
       سرور قدیمی‌تر krevs را نادیده می‌گیرد و مثل قبل اسنپ‌شات کامل می‌فرستد — سازگار با عقب.
       v34.5.2: حتی startup/forceFull هم krevs می‌فرستد تا کلیدهای تازه دوباره دانلود نشوند.
       کلید بدون دادهٔ محلی در krevs نیست → سرور rev=-1 می‌گیرد و آن کلید را می‌فرستد. */
    var pullUrl = API + '?action=data_pull&since=' + pullSince;
    try {
      var kmSend = krevs();
      var kmOut = {};
      Object.keys(kmSend).forEach(function (k) {
        if (SYNC_KEYS.indexOf(k) < 0) return;
        var loc = rd(k);
        if (loc != null && String(loc).length > 2) kmOut[k] = +kmSend[k] || 0;
      });
      pullUrl += '&krevs=' + encodeURIComponent(JSON.stringify(kmOut));
    } catch (eKr) {}
    state.pullRequesting = true;
    function finishPull(result) {
      state.pullRequesting = false;
      result = result || { ok: true };
      state.lastPullResult = result;
      if (result.ok === false) {
        /* retry مستقل از interval اصلی؛ شکست integrity/network فقط آخرین snapshot
           را نگه می‌دارد و با backoff کوتاه دوباره می‌کوشد، بدون اینکه cursor جلو برود. */
        state.pullRetryAttempt = Math.min(6, (+state.pullRetryAttempt || 0) + 1);
        if (!state.pullRetryTimer && state.bootstrapped) {
          var retryDelay = Math.min(60000, 1000 * Math.pow(2, state.pullRetryAttempt - 1));
          state.pullRetryTimer = setTimeout(function () {
            state.pullRetryTimer = null;
            if (!state.pushing && !state.pullRequesting) pullCheck(null, false, { instant: true, allowDirtyMerge: true });
          }, retryDelay);
        }
      } else {
        state.pullRetryAttempt = 0;
        if (state.pullRetryTimer) { try { clearTimeout(state.pullRetryTimer); } catch (eRetryClear) {} state.pullRetryTimer = null; }
        /* پس از bootstrap، هر pull موفق snapshot-ready را دوباره اعلام می‌کند تا
           expected setهای تازه‌رسیده (قالب/سهامدار) نیز entity-level reconcile شوند. */
        if (state.bootstrapped) announceSnapshotReady(result);
      }
      if (done) done(result);
    }
    var pullBefore = {};
    /* v34.39.78 (PULL-TIMEOUT-001): درخواست pull سقف زمانی دارد؛ پیش از این یک
       اتصال نیمه‌باز، pullRequesting را تا ابد true نگه می‌داشت و هر pull بعدی
       (و دکمهٔ «تلاش مجدد») با پاسخ busy رد می‌شد. */
    state.pullStartedAt = Date.now();
    var _pullGuard = creepGuard(rslLimits().pullMs);
    var _pullOpts = { headers: authHeaders(false) };
    if (_pullGuard.signal) _pullOpts.signal = _pullGuard.signal;
    fetch(pullUrl, _pullOpts)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        _pullGuard.done();
        state.online = true;
        if (!d.ok) {
          /* v34.8.6 (AUTH-TOKEN-RACE): فقط نشانه‌های قطعی auth پول را به مسیر needLogin
             می‌برد؛ خطاهای دیگر (حتی حاوی کلمهٔ token مثل token_issue_failed) نشست را
             نمی‌پاکند. */
          var _pe = String(d.error || '');
          if (d.needLogin === true || _pe === 'authentication_required' || _pe === 'Authentication required' || /^invalid or expired token/i.test(_pe)) {
            noteSyncError('pull', 'needLogin', 'نشست منقضی', d);
            state.pullRequesting = false;
            retryPullAfterAuth(done, forceFull, opts);
            return;
          }
          noteSyncError('pull', 'server', (d.error || 'server') + ' — نوار وضعیت با پیام «سرور در دسترس نیست» خودِ پول است، نه لزوماً قطع شبکه', d);
          finishPull({ ok: false, reason: d.error || 'server' });
          return;
        }
        var pullIntegrity = ptfValidatePullPayload(d);
        if (!pullIntegrity.ok) {
          /* پاسخ کامل نیست/با manifest نمی‌خواند: هیچ projectionای نوشته نمی‌شود و
             cursor نیز جلو نمی‌رود؛ retry بعدی همان snapshot را دوباره می‌گیرد. */
          state.online = true;
          noteSyncError('pull', 'integrity', pullIntegrity.reason || 'snapshot-invalid', d);
          setSyncBadge('warn');
          finishPull({ ok: false, reason: 'integrity', detail: pullIntegrity.reason || '' });
          return;
        }
        /* v34.38.16 (PULL-RESILIENCE): کلیدهایی که سرور entry کاملِ manifest برایشان
           نفرستاد (integrity-manifest-missing → unavailable) روی دادهٔ محلی نوشته
           نمی‌شوند؛ آخرین نسخهٔ سالم محلیِ همان کلید حفظ می‌شود و بقیهٔ کلیدها
           به‌روزرسانی می‌شوند تا bootstrap گیر نکند. */
        var pullUnavailable = (pullIntegrity && pullIntegrity.unavailable) || [];
        if (pullUnavailable.length) {
          state.lastUnavailableKeys = pullUnavailable;
          if (d.data) {
            try { pullUnavailable.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(d.data, k)) delete d.data[k]; }); } catch (eUnav) {}
          }
        }
        if (d.fresh) {
          applyServerMeta(d.meta, d.rev);
          /* v34.39.78 (CURSOR-SANITY): اگر کورسور محلی از rev سرور جلو زده باشد،
             سرور همیشه «fresh» خالی جواب می‌دهد و این دستگاه هیچ دلتایی نمی‌گیرد
             (کامنت خودِ تیم در client-server.js:356-360 نمونهٔ واقعی را ثبت کرده:
             sharetx محلی ۱۰۴۸۰ در برابر سرور ۱۰۲۰۹). این‌جا کورسور عقب کشیده
             می‌شود تا دلتای بعدی دوباره جریان پیدا کند. */
          var _R = rsl();
          var _cur = (_R && typeof _R.cursorResetDecision === 'function')
            ? _R.cursorResetDecision(true, state.lastRev, d.rev)
            : { reset: false };
          if (_cur.reset) {
            setRev(_cur.to);
            try {
              noteSyncError('pull', 'cursor-reset',
                'کورسور محلی از سرور جلوتر بود (' + _cur.from + ' > ' + _cur.to + ')؛ به مقدار سرور بازنشانی شد',
                'cursor');
            } catch (eCur) {}
          }
          setSyncBadge('ok');
          finishPull({ ok: true, fresh: true, rev: d.rev, cursorReset: !!_cur.reset });
          return;
        }
        // سرور جلوتر است → اعمال داده‌ها
        state.pulling = true;
        /* v33.2.1: snapshot خودکار قبل از pull — اگر dirty keys هست و merge اشتباهی انجام شود،
           کاربر از audit log می‌تواند داده‌های قبلی را بازیابی کند */
        var dirtyKeys = Object.keys(state.dirty);
        /* v34.9.1 (SNAP-PUMP — RCA پرشدن بازگشتی حافظه): snapshot پیش-pull دیگر بی‌سقف
           در LS نمی‌نشیند. آینهٔ IDB فعال ⇒ فقط نشانگر سبک با کلید ثابت در IDB
           (مقادیر واقعی خودشان در آینه هستند)؛ آینه خاموش ⇒ همان مسیر LS با سقف
           ۲۵۶KB و حداکثر ۳ نسخه + انقضای ۲۴ ساعته. */
        try { sweepStalePrePullSnaps(); } catch (eSweep) {}
        if (dirtyKeys.length > 0) {
          try {
            var mirrorOn = false;
            try { mirrorOn = !!(typeof window.ptfBMirrorActive === 'function' && window.ptfBMirrorActive()); } catch (eMir) {}
            var snap = {}, snapBytes = 0, SNAP_MAX_BYTES = 262144;
            if (!mirrorOn) {
              dirtyKeys.forEach(function (k) {
                var v = rd(k);
                if (!v || snapBytes + v.length * 2 > SNAP_MAX_BYTES) return;
                snap[k] = v; snapBytes += v.length * 2;
              });
            }
            if (mirrorOn || Object.keys(snap).length > 0) {
              if (mirrorOn && typeof window.ptfStorageIdbSet === 'function') {
                try { window.ptfStorageIdbSet('ptf_snap:prepull:last', JSON.stringify({ at: Date.now(), keys: dirtyKeys.slice(0, 40) }), function () {}); } catch (eIdbSnap) {}
              } else {
                localStorage.setItem('ptf_pre_pull_snap_' + Date.now(), JSON.stringify(snap));
              }
              // فقط ۳ snapshot آخر حفظ شود
              var allSnaps = Object.keys(localStorage).filter(function (x) { return x.indexOf('ptf_pre_pull_snap_') === 0; }).sort();
              while (allSnaps.length > 3) { localStorage.removeItem(allSnaps.shift()); }
            }
          } catch (eSnap) {}
        }
        var applied = 0;
        function pullWrite(k, value) {
          if (!Object.prototype.hasOwnProperty.call(pullBefore, k)) pullBefore[k] = rd(k);
          if (wr(k, value) === false) throw new Error('local_projection_write_failed:' + k);
          applied++;
        }
        // Sprint 104: Smart Array Merging & Concurrency Control
        Object.keys(d.data || {}).forEach(function (k) {
          if (SYNC_KEYS.indexOf(k) < 0) return;
          var curStr = rd(k);
          var newStr = (typeof window.ptfApplyDeletionTombstones === 'function') ? window.ptfApplyDeletionTombstones(k, d.data[k], (d.data || {})['ptf_crm_deleted_archive']) : d.data[k];
          if (curStr === newStr) {
            /* v34.8.37 (PULL-EQUAL-ACK — RCA نوار زرد personal_cheques، بررسی تکمیلی):
               اگر مقدار سروری عیناً برابر مقدار محلیِ یک کلید dirty باشد، یعنی تغییر
               «رسیده» — پرچم انتظار ارسال کهنه است و باید پاک شود (قرارداد ACK بدون
               نیاز به پاس data_push). کلیدِ درگیرِ فرمانِ درحال اجرا (held) دست‌نخورده
               می‌ماند؛ رکوردهای واقعاً ارسال‌نشده چون برابر نیستند dirty می‌مانند. */
            if (state.dirty[k] && !syncKeyHeld(k)) {
              delete state.dirty[k];
              saveDirty();
              try { audit('سیستم', '✅ «' + k.replace('ptf_crm_', '') + '» عیناً روی سرور موجود است؛ پرچم «هنوز نرسیده» پاک شد (PULL-EQUAL-ACK)', 'SYNC'); } catch (eEqAck) {}
              try { setSyncBadge(Object.keys(state.dirty).length ? 'warn' : 'ok'); } catch (eEqBadge) {}
            }
            return;
          }
          /* command-held side projection (مثلاً catalog پیشنهاد) هنوز عمداً dirty
             نشده است. catch-up pull باید آن را با تغییر دستگاه دیگر merge کند، نه
             اینکه چون state.dirty=false است کورکورانه overwrite کند. */
          if (syncKeyHeld(k) && curStr && typeof window.ptfSmartMerge === 'function') {
            try {
              var heldMerged = window.ptfSmartMerge(k, curStr, newStr, { preferRemoteOpex: !state.dirty[k] });
              if (typeof window.ptfApplyDeletionTombstones === 'function') heldMerged = window.ptfApplyDeletionTombstones(k, heldMerged, (d.data || {})['ptf_crm_deleted_archive']);
              if (heldMerged && heldMerged !== curStr) { pullWrite(k, heldMerged); }
            } catch (eHeldMerge) { if (/local_projection_write_failed/.test(String(eHeldMerge && eHeldMerge.message || ''))) throw eHeldMerge; }
            return;
          }
          /* v31.7.2 BUG-SYNC-LOCAL-LOSS: records created before sync.js
             loaded cannot be marked dirty by the wrapper. During the first
             authoritative pull, merge the local/server arrays before any
             overwrite, then push the union with per-record timestamps. */
          if (forceFull && state.initialReconcile && curStr && typeof window.ptfSmartMerge === 'function') {
            try {
              var startupMerged = window.ptfSmartMerge(k, curStr, newStr, { preferRemoteOpex: !state.dirty[k] });
              if (typeof window.ptfApplyDeletionTombstones === 'function') startupMerged = window.ptfApplyDeletionTombstones(k, startupMerged, (d.data || {})['ptf_crm_deleted_archive']);
              if (startupMerged && startupMerged !== curStr) {
                pullWrite(k, startupMerged);
                /* فقط اگر این دستگاه چیزی بیش از نسخهٔ سرور داشته باشد دوباره push شود.
                   اختلاف صرفِ ترتیب کلید/نرمال‌سازی نباید بعد از هر hard refresh dirty بسازد. */
                if (startupMerged !== newStr) state.dirty[k] = true;
              }
            } catch (eStartupMerge) { if (/local_projection_write_failed/.test(String(eStartupMerge && eStartupMerge.message || ''))) throw eStartupMerge; }
            return;
          }
          
          // If dirty, try smart merge instead of dumb ignore!
          if (state.dirty[k] && typeof window.ptfSmartMerge === 'function') {
            try {
              var merged = window.ptfSmartMerge(k, curStr, newStr);
              if (typeof window.ptfApplyDeletionTombstones === 'function') merged = window.ptfApplyDeletionTombstones(k, merged, (d.data || {})['ptf_crm_deleted_archive']);
              if (merged && merged !== curStr) pullWrite(k, merged);
            } catch(e) { if (/local_projection_write_failed/.test(String(e && e.message || ''))) throw e; }
            return;
          }
          /* v34.38.24 (NOTIF-FRESH — READ-RESURRECTION): notifs کلید اتحاد است
             (isSharedUnionKey)؛ «جایگزینی مستقیم» pull برای آن یعنی readBy محلیِ
             تازه — که فرمان entity_upsertش mid-flight با هارد رفرش گم شده و کلید
             dirty نیست — بی‌صدا پاک شود و همان اعلان‌های خوانده‌شدهٔ قدیمی برگردند.
             همیشه merge اتحاد (readBy/done/repeat + dedupe dkey ارجاع) اعمال می‌شود؛
             tombstone پس از merge کارت‌های سخت‌حذف‌شدهٔ سرور را زنده نمی‌کند؛ اگر
             نتیجه چیزی بیش از نسخهٔ سرور دارد (خواندِ commitنشده) → dirty تا push
             با merge کانونیک سرور (v34.8.34) همگرا کند. */
          if (k === 'ptf_crm_notifs' && curStr && typeof window.ptfSmartMerge === 'function') {
            try {
              var unionStr = window.ptfSmartMerge(k, curStr, newStr);
              if (typeof window.ptfApplyDeletionTombstones === 'function') unionStr = window.ptfApplyDeletionTombstones(k, unionStr, (d.data || {})['ptf_crm_deleted_archive']);
              if (unionStr !== curStr) pullWrite(k, unionStr);
              if (unionStr !== newStr) { state.dirty[k] = true; saveDirty(); try { schedulePush(); } catch (eSPush) {} }
            } catch (eUnion) { if (/local_projection_write_failed/.test(String(eUnion && eUnion.message || ''))) throw eUnion; }
            return;
          }
          /* v34.38.2 (COST-RESURRECTION): مسیر «جایگزینی مستقیم» pull برای پرونده‌ها
             نباید tombstone هزینهٔ حذف‌شدهٔ محلی را رونویسی کند — اجتماع _costTomb
             محلی/سروری روی costEvents نسخهٔ سرور اعمال می‌شود؛ هیچ فیلد دیگری دست نمی‌خورد. */
          if (curStr) {
            if (k === 'ptf_crm_deals' && typeof window.ptfDealsApplyCostTombstones === 'function') {
              newStr = window.ptfDealsApplyCostTombstones(curStr, newStr);
            } else if (k === 'ptf_crm_projects' && typeof window.ptfProjectsApplyCostTombstones === 'function') {
              /* v34.38.3 (PRJ-COST-RESURRECTION): هزینهٔ حذف‌شدهٔ بایگانی با رفرش برنگردد. */
              newStr = window.ptfProjectsApplyCostTombstones(curStr, newStr);
            }
          }
          if (state.dirty[k]) return;
          
          pullWrite(k, newStr);
        });
        state.pulling = false;
        applyServerMeta(d.meta, d.rev);
        if (forceFull && typeof window.ptfAutoRepairSafeDuplicates === 'function') { try { setTimeout(window.ptfAutoRepairSafeDuplicates, 0); } catch (eRepair) {} }
        /* v15.0 (US-384): نسخه per-key سرور ثبت شود تا pushهای بعدی مبنای درست داشته باشند */
        if (typeof ptfUpdateGuardCounts === 'function') ptfUpdateGuardCounts(); /* v14.7 US-382: پس از pull موفق، baseline شمار رکوردها به‌روز شود */
        if (applied) {
          setSyncBadge(Object.keys(state.dirty).length ? 'warn' : 'ok');
          refreshCurrentPanel();
          if (state.bootstrapped && !forceFull && typeof ptfToast === 'function') ptfToast('🔄 ' + applied + ' بخش از دستگاه دیگر به‌روز شد', 'info');
          if (typeof updateInboxBadge === 'function') updateInboxBadge();
          pingTabs(); /* v33.21.1: بقیهٔ تب‌های همین مرورگر را لحظه‌ای مطلع کن */
        }
        var _pullRes = { ok: true, applied: applied, rev: d.rev }; /* v34.4.34: نتیجه واقعی برای refresh مودال */
        /* v34.38.16: کلیدهای unavailable را با همان قرارداد مسیر اتمیک گزارش کن تا
           bootstrap کامل شود و کاربر بداند کدام بخش نسخهٔ محلی دارد. */
        if (pullUnavailable.length) _pullRes.unavailable = pullUnavailable;
        finishPull(_pullRes);
      })
      .catch(function (err) {
        _pullGuard.done();
        state.pulling = false;
        /* اگر یکی از projection writeها شکست خورد، پاسخ فعال قبلی برگردانده می‌شود؛
           revision/krevs نیز پایین‌تر از این نقطه هرگز commit نشده‌اند. */
        Object.keys(pullBefore).forEach(function (k) {
          try {
            if (pullBefore[k] !== null && pullBefore[k] !== undefined) wr(k, pullBefore[k]);
            else { try { localStorage.removeItem(k); } catch (eRmPull) {} }
          } catch (eRollbackPull) {}
        });
        state.online = false;
        /* v34.39.78 (PULL-TIMEOUT-001): قطع/تایم‌اوت با علت دقیق ثبت می‌شود تا
           «تشخیص همگام‌سازی» بین «سرور جواب نداد» و «خطای دیگر» فرق بگذارد. */
        var _pullAborted = _pullGuard.aborted() || (err && err.name === 'AbortError');
        noteSyncError('pull', _pullAborted ? 'timeout' : 'network',
          _pullAborted ? ('درخواست pull در سقف ' + Math.round(rslLimits().pullMs / 1000) + ' ثانیه پاسخ نداد') : '', err);
        setSyncBadge('offline');
        finishPull({ ok: false, reason: _pullAborted ? 'timeout' : 'network', error: err });
      });
  }

  // رندر مجدد پنل فعلی پس از دریافت/ثبت داده جدید (بدون پرش وسط مودال)
  function refreshCurrentPanel() {
    if (document.querySelector('.md-b') || document.querySelector('.ptfdlg-b')) return false; // وسط کار کاربر نپر
    /* باگ ۲: جلوگیری از رندر مجدد پنل هنگامی که کاربر روی یک فیلد ورودی/جدول کار می‌کند */
    var ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return false;
    if (window.ptfActivePanel === 'rfqs' && (ae && ae.closest && ae.closest('#panels'))) return false;
    /* MOB-003: در mobile سایدبار مخفی است؛ class act ممکن است وجود نداشته باشد.
       active panel مستقل از DOM نگهداری می‌شود و fallback desktop هم حفظ شده است. */
    var id = window.ptfActivePanel || '';
    var act = document.querySelector('.sb-i.act');
    if (!id && act) {
      var m = (act.getAttribute('onclick') || '').match(/goPanel\('([a-z]+)'/);
      id = m ? m[1] : '';
    }
    if (!id || typeof goPanel !== 'function') return false;
    try {
      var btn = (typeof window.ptfFindPanelButton === 'function') ? window.ptfFindPanelButton(id) : act;
      window._ptfNavIsRefresh = true;
      goPanel(id, btn);
      return true;
    } catch (e) {
      return false;
    } finally {
      window._ptfNavIsRefresh = false;
    }
  }
  var _dataRefreshTimer = 0;
  window.ptfRefreshCurrentPanel = refreshCurrentPanel;
  /* CHQ-DOC-002 (۱۴۰۵/۰۵/۱۹): پول فوری و به‌درخواست — برای مودال‌هایی که سند/ضمیمه
     نمایش می‌دهند (چک، تنخواه، فاکتور/پرداخت تأمین‌کننده). این مودال‌ها هنگام باز شدن
     یک‌بار از localStorage محلی می‌خوانند؛ اگر آخرین pull دوره‌ای (هر ۲۰ثانیه، یا کندتر
     در تب پس‌زمینه) هنوز سندِ تازه‌ثبت‌شده (از دستگاه/کاربر دیگر) را نیاورده باشد، و چون
     refreshCurrentPanel() عمداً هنگام باز بودن هر مودالی رندر خودکار را متوقف می‌کند
     («وسط کار کاربر نپر»)، مودال هرگز به‌خودی‌خود به‌روز نمی‌شد — کاربر باید به تب دیگری
     می‌رفت و برمی‌گشت تا goPanel() دوباره از localStorage (که تا آن لحظه pull دوره‌ای
     به‌روزش کرده بود) بخواند. این تابع امکان درخواست pull فوری (بدون منتظر ماندن برای
     تایمر ۲۰ثانیه‌ای) را به آن مودال‌ها می‌دهد تا خودشان را (بدون رندر کل پنل) به‌روز کنند. */
  /* v34.4.34 RCA: نسخهٔ قبلی در دو حالت بدون هیچ pull واقعی callback را فوراً صدا
     می‌زد: وقتی push در جریان بود، یا وقتی dirty key وجود داشت (push async شروع می‌شد
     اما callback همان لحظه اجرا می‌شد). مودال سپس before/after یکسان می‌دید و همان
     ضمیمهٔ کهنه را نگه می‌داشت. درخواست‌های فوری اکنون coalesce می‌شوند، تا پایان push/
     pull جاری صبر می‌کنند و با allowDirtyMerge یک pull واقعی و conflict-safe می‌زنند. */
  var instantPullWaiters = [];
  var instantPullRunning = false;
  var instantPullRetryTimer = 0;
  function drainInstantPulls() {
    if (instantPullRunning || !instantPullWaiters.length) return;
    if (state.pushing || state.pullRequesting || state.pulling) {
      clearTimeout(instantPullRetryTimer);
      instantPullRetryTimer = setTimeout(drainInstantPulls, 60);
      return;
    }
    instantPullRunning = true;
    var waiters = instantPullWaiters.splice(0);
    try {
      pullCheck(function (result) {
        instantPullRunning = false;
        waiters.forEach(function (fn) { try { fn(result || { ok: true }); } catch (eCb) {} });
        if (instantPullWaiters.length) setTimeout(drainInstantPulls, 0);
      }, false, { instant: true, allowDirtyMerge: true });
    } catch (e) {
      instantPullRunning = false;
      waiters.forEach(function (fn) { try { fn({ ok: false, reason: 'exception', error: e }); } catch (eCb2) {} });
      if (instantPullWaiters.length) setTimeout(drainInstantPulls, 0);
    }
  }
  window.ptfSyncPullNow = function (cb) {
    instantPullWaiters.push(typeof cb === 'function' ? cb : function () {});
    drainInstantPulls();
  };
  /* v34.38.11: «دریافت کامل مجدد» — همان مسیر bootstrap (snapshot اتمیک با گذر خودکار
     به pull دلتا در صورت ناسالم‌بودن مسیر اتمیک). برای دکمهٔ تشخیص در تنظیمات و برای
     ماژول‌هایی که پس از خطا می‌خواهند یک دریافت کامل و قابل‌اتکا درخواست کنند. */
  window.ptfSyncFullResync = function (cb) {
    pullCheck(function (res) { if (typeof cb === 'function') { try { cb(res || { ok: false, reason: 'unknown' }); } catch (eCb) {} } }, true, { allowDirtyMerge: true });
  };
  /* v34.38.17 (BOOT-SPLASH-001): «تلاش مجدد» پردهٔ آماده‌سازی — همان مسیر bootstrap را
     جلو می‌اندازد (FullResync به‌تنهایی bootstrapped را ست نمی‌کند). اگر pull در جریان
     باشد false می‌دهد تا دکمه فقط تایمرها را ریست کند و منتظر همان درخواست بماند. */
  /* v34.39.78 (RETRY-BUTTON-REAL): نسخهٔ قبلی در هر سه حالت «bootstrapped» یا
     «درخواست در جریان» فقط false برمی‌گرداند؛ کاربر هیچ کاری نمی‌دید جز بالا
     رفتن دوبارهٔ تایمر ۴۵ثانیه‌ای. حالا:
       'ready'   → داده آماده است؛ پرده باید بسته شود
       'waiting' → درخواست جوانِ در جریان؛ دکمه منتظر می‌ماند (نه reload)
       'started' → قفلِ گیرکرده آزاد و bootstrap از نو شروع شد
     رشته‌ها عمداً برمی‌گردند تا boot-splash بتواند پیام درست را نشان دهد. */
  window.ptfSyncRetryBootstrap = function () {
    try {
      if (state.bootstrapped) return 'ready';
      if (syncLatchWatchdog(true)) {  /* قفل کهنه آزاد شد */
        state.bootstrapAttempt = 0;
        initialSync();
        return 'started';
      }
      if (state.pushing || state.pullRequesting) return 'waiting';
      state.bootstrapAttempt = 0;
      initialSync();
      return 'started';
    } catch (e) { return false; }
  };
  /* v34.8.22 (T5-1): نوشتن بی‌صدا — فقط برای ترفندهای نمایش (مثل فیلتر کالاهای
     مخفی حین رندر)؛ نه dirty می‌سازد نه push. تغییر «داده» هرگز از این مسیر نیست. */
  window.ptfSilentWrite = function (k, str) {
    try {
      state.pulling = true;
      wr(k, String(str == null ? '' : str));
    } catch (eSW) {}
    finally { state.pulling = false; }
  };
  /* ═══ v34.38.24 (INFLIGHT-JOURNAL — مالکِ ذخیره: لایهٔ دادهٔ sync) ═══
     ژورنال فرمان‌های اتمیکِ در پرواز (sales-domain-v2.js) باید روی pagehide
     «همگام و پایدار» نوشته شود و در بوت همگام خوانده/پاک شود؛ به همین دلیل
     localStorage مستقیم است — اما فقط اینجا، چون اصل E2/A10 نگهبان معماری اجازهٔ
     دست‌زدنِ مستقیمِ فایل‌های نازک (مثل sales-domain-v2) به storage را نمی‌دهد و
     sync.js لایهٔ مجازِ همگام‌سازی/صف است (هم‌خانوادهٔ صف dirty پایدارِ بالا).
     کلید: ptf_sd_inflight — محتوای آن توسط sales-domain-v2 تولید/مصرف می‌شود. */
  var INFLIGHT_JOURNAL_KEY = 'ptf_sd_inflight';
  window.ptfSyncInflightJournalWrite = function (str) {
    try { localStorage.setItem(INFLIGHT_JOURNAL_KEY, String(str == null ? '' : str)); } catch (eIfJW) {}
  };
  window.ptfSyncInflightJournalRead = function () {
    try { return localStorage.getItem(INFLIGHT_JOURNAL_KEY); } catch (eIfJR) { return null; }
  };
  window.ptfSyncInflightJournalClear = function () {
    try { localStorage.removeItem(INFLIGHT_JOURNAL_KEY); } catch (eIfJC) {}
  };
  /* ============ v34.8.31 (T3-1): خواندن سرور-محور ============
     collectionQuery: فیلتر/مرتب/صفحهٔ سروری — مصرف اصلی بوت دستگاه جدید و
     پنل‌های فهرست‌محور، بدون دانلود کل دیتاست. فقط-خواندنی؛ نوشتن همچنان فقط
     از مسیر فرمان/setData (لایهٔ داده). */
  window.ptfCollectionQuery = function (collection, opts, cb) {
    opts = opts || {};
    try {
      var t = (typeof window.ptfAuthToken === 'function') ? window.ptfAuthToken() : (typeof ptfAuthToken === 'function' ? ptfAuthToken() : '');
      /* v34.8.33: نبود توکن = خطای قطعی محلی — بدون fetch (caller فوراً fallback می‌کند)
         v34.8.43 (R5/T4-1b): کوکی HttpOnly هم نشست است؛ فقط وقتی هیچ‌کدام نیست needLogin. */
      var _sessOk = (typeof window.ptfAuthOk === 'function') ? window.ptfAuthOk() : !!t;
      if (!_sessOk) { cb && cb({ ok: false, error: 'no_token', needLogin: true }); return; }
      var params = new URLSearchParams({ action: 'collection_query', collection: collection });
      if (opts.q) params.append('q', String(opts.q));
      if (opts.sortBy) params.append('sortBy', String(opts.sortBy));
      if (opts.sortDir) params.append('sortDir', String(opts.sortDir));
      if (opts.page) params.append('page', String(opts.page));
      if (opts.pageSize) params.append('pageSize', String(opts.pageSize));
      if (opts.fields) params.append('fields', String(opts.fields));
      Object.keys(opts).forEach(function (k) {
        if (['q','sortBy','sortDir','page','pageSize','fields','eq'].indexOf(k) > -1) return;
        if (typeof opts[k] === 'string' || typeof opts[k] === 'number') params.append(k, String(opts[k]));
      });
      var h = { 'Cache-Control': 'no-store' };
      if (t) h['X-CRM-Token'] = t;
      fetch('../api/crm.php?' + params.toString(), { method: 'GET', headers: h, cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (d) { cb && cb(d); })
        .catch(function (e) { cb && cb({ ok: false, error: (e && e.message) || 'network' }); });
    } catch (eQ) { cb && cb({ ok: false, error: String(eQ) }); }
  };
  window.ptfScheduleDataRefresh = function (key) {
    /* باگ ۲: ماژول درخواست تامین (rfqsmart) خودش DOM را حین کار به‌روز می‌کند؛ رندر مجدد کل صفحه ممنوع */
    if ((key === 'ptf_crm_rfqsmart' || key === 'ptf_crm_rfqs') && window.ptfActivePanel === 'rfqs') return;
    clearTimeout(_dataRefreshTimer);
    _dataRefreshTimer = setTimeout(function tryRefresh() {
      /* A save often happens from a modal. Wait for its close, then refresh;
         this keeps the modal usable and removes the need for F5. */
      if (document.querySelector('.md-b') || document.querySelector('.ptfdlg-b')) {
        _dataRefreshTimer = setTimeout(tryRefresh, 120);
        return;
      }
      refreshCurrentPanel();
    }, 0);
  };

  /* ---------- نشانگر وضعیت سینک ---------- */
  var _lastSyncBadge = 'ok';
  var _noticeResizeBound = false;
  var _noticeBannerObserver = null;

  /* MOB-004: banner پایدار sync و toast کوتاه‌مدت باید بالای bottom-nav و به
     صورت stack دیده شوند. ارتفاع banner به CSS variable داده می‌شود تا toast
     حتی وقتی پیام banner چندخطی است با آن هم‌پوشانی نداشته باشد. */
  /* v34.8.20 (STAGING-BANNER-LIFT): بنر نارنجی «محیط تست» هم bottom:0 و z-index بالاتر
     دارد و نوار زرد/بنر قرمز را می‌پوشاند — گزارش کارفرما: «متن نوار زرد دیده نمی‌شود».
     ارتفاع آن (وقتی موجود است) به آفست نوار و toast ها اضافه می‌شود. در پروداکشن این
     عنصر وجود ندارد ⇒ همه‌چیز مثل قبل، صفر. */
  function stagingBannerH() {
    try {
      var sb = document.getElementById('ptf-staging-banner');
      if (!sb) return 0;
      var h = sb.getBoundingClientRect().height || sb.offsetHeight || 0;
      return h ? Math.ceil(h) : 0;
    } catch (e) { return 0; }
  }
  function ensureNoticeMobileStyle() {
    if (document.getElementById('ptfSyncNoticeMobileCss')) return;
    var sbAdd = stagingBannerH() ? (' + ' + stagingBannerH() + 'px') : '';
    var css = document.createElement('style');
    css.id = 'ptfSyncNoticeMobileCss';
    css.textContent = '@media(max-width:768px), (max-width:900px) and (max-height:600px) and (orientation:landscape){#ptfUnsavedBanner{bottom:calc(74px + env(safe-area-inset-bottom,0px) + 8px' + sbAdd + ')!important;left:8px!important;right:8px!important;width:auto!important;max-width:calc(100vw - 16px)!important;box-sizing:border-box!important;border-radius:14px!important;padding:10px 12px!important;min-height:48px!important;line-height:1.55!important;overflow-wrap:anywhere!important;pointer-events:auto!important}#ptfUnsavedBanner>span{min-width:0!important;overflow-wrap:anywhere!important}}' +
      '@media(max-width:900px) and (max-height:600px) and (orientation:landscape){#ptfUnsavedBanner{bottom:calc(52px + env(safe-area-inset-bottom,0px) + 8px' + sbAdd + ')!important}}';
    document.head.appendChild(css);
  }
  function syncNoticeStackOffset() {
    var root = document.documentElement;
    var banner = document.getElementById('ptfUnsavedBanner');
    if (!root) return;
    var sbH = stagingBannerH();
    /* v34.8.20: دسکتاپ — بنر بالای بنر استیجینگ بنشیند (استایل inline، بدون مدیا کوئری). */
    try { if (banner) banner.style.bottom = sbH ? (sbH + 2) + 'px' : ''; } catch (eB) {}
    var compactLandscape = window.innerWidth <= 900 && window.innerHeight <= 600 && window.matchMedia && window.matchMedia('(orientation:landscape)').matches;
    var visible = banner && (window.innerWidth <= 768 || compactLandscape) && window.getComputedStyle(banner).display !== 'none';
    var offset = (visible ? Math.ceil(banner.getBoundingClientRect().height || banner.offsetHeight || 0) + 12 : 0) + sbH;
    root.style.setProperty('--ptf-unsaved-banner-offset', offset + 'px');
  }
  function queueNoticeStackOffset() {
    /* یک frame برای اعمال display/content و یک frame برای layout نهایی؛ در غیر این
       صورت banner چندخطی ممکن است با ارتفاع نسخهٔ قبلی اندازه‌گیری شود. */
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () { window.requestAnimationFrame(syncNoticeStackOffset); });
    } else setTimeout(syncNoticeStackOffset, 32);
  }
  function watchNoticeBanner(banner) {
    if (!banner || _noticeBannerObserver || typeof window.ResizeObserver !== 'function') return;
    _noticeBannerObserver = new window.ResizeObserver(queueNoticeStackOffset);
    _noticeBannerObserver.observe(banner);
  }
  function setSyncBadge(st) {
    _lastSyncBadge = st;
    var el = document.getElementById('syncBadge');
    if (!el) return;
    var map = {
      ok: ['🟢', 'همگام با سرور'],
      warn: ['🟡', 'در حال تلاش مجدد...'],
      offline: ['🔴', 'آفلاین — تغییرات محلی ذخیره و بعداً ارسال می‌شود'],
      forbidden: ['🟠', 'برخی بخش‌ها برای نقش فعلی قابل sync نیستند'],
      writefail: ['🔴', 'ثبت پایدار روی این دستگاه ناموفق بوده است']
    };
    var x = map[st] || map.ok;
    el.textContent = x[0];
    el.title = x[1];
    /* v33.2.1: بنر هشدار تغییرات ذخیره‌نشده */
    var banner = document.getElementById('ptfUnsavedBanner');
    /* v34.38.19 (BOOT-BAR-QUIET — درخواست کارفرما ۲۰۲۶-۰۹-۱۰ «هشدارها در زمان
       ورود نمایش داده نشوند»): در سکوت بوت (پردهٔ آماده‌سازی) بنر پایین صفحه
       هرگز باز نمی‌شود؛ نشانگر 🟢/🟡 بالای صفحه به‌روز می‌ماند و رندر واقعی
       بنر بلافاصله پس از پایان سکوت از روی همان وضعیت انجام می‌شود
       (listener «ptf:boot-quiet-end» در boot()). محافظتِ داده همچنان فعال است:
       dirty را auto-push می‌کند و اگر پس از بوت واقعاً معلق بماند بنر می‌آید. */
    if (banner && window.ptfBootQuiet === true) {
      banner.style.display = 'none';
      queueNoticeStackOffset();
      return;
    }
    if (banner) {
      var dirtyCount = Object.keys(state.dirty).length;
      var failedKeys = Object.keys(state.writeFailures);
      if (failedKeys.length > 0) {
        banner.style.display = 'flex';
        banner.style.background = '#dc2626'; banner.style.color = '#fff';
        /* v34.9.1 (ERR-WHY): علت واقعی شکست نوشتن از دفتر failedWrites + وضعیت آینه؛
           کاربر موبایل بدون کنسول باید بداند Quota است یا مرورگر اجازهٔ ذخیره نمی‌دهد. */
        var wfHint = '';
        try {
          var fw0 = (typeof window.ptfStorageFailedWrites === 'function' && window.ptfStorageFailedWrites()[0]) || null;
          var en0 = fw0 ? String(fw0.error || '') : '';
          var bSt0 = (typeof window.ptfBStatus === 'function') ? (window.ptfBStatus() || {}) : {};
          if (en0.indexOf('Quota') > -1) wfHint = ' — علت: حافظهٔ مرورگر پر است؛ از تنظیمات «پاک‌سازی کش محلی» را اجرا کنید' + (bSt0.enabled && !bSt0.synced ? ' و «انتقال یک‌باره» را تکمیل کنید' : '');
          else if (en0.indexOf('Security') > -1 || en0.indexOf('InvalidState') > -1 || en0.indexOf('Denied') > -1) wfHint = ' — علت: این مرورگر اجازهٔ ذخیره‌سازی نمی‌دهد؛ از Chrome/Safari اصلی باز کنید (نه داخل اپ دیگر)';
        } catch (eHint) {}
        banner.innerHTML = '<span style="flex:1">🔴 ' + failedKeys.length + ' تغییر حتی در حافظهٔ پایدار این دستگاه ذخیره نشد — تب را نبندید؛ فضا/دسترسی را بررسی و ثبت را دوباره انجام دهید.' + wfHint + ' (' + failedKeys.map(function (k) { return k.replace('ptf_crm_', ''); }).join('، ') + ')</span>';
      } else if (dirtyCount > 0) {
        banner.style.display = 'flex';
        banner.style.background = '#f59e0b'; banner.style.color = '#1e293b';
        /* v34.8.19 (YELLOW-BAR-DIAG): تشخیص درجا — کدام کلیدها گیر کرده‌اند + آخرین خطای sync.
           تا امروز بنر فقط «تعداد» می‌داد؛ گزارش کارفرما قابل‌پیگیری نبود. */
        var dkeys = Object.keys(state.dirty).map(function (k) { return k.replace('ptf_crm_', ''); }).slice(0, 6).join('، ') + (dirtyCount > 6 ? '…' : '');
        var le = null;
        try { le = JSON.parse(localStorage.getItem('ptf_sync_last_error') || 'null'); } catch (eLe) {}
        /* v34.8.25: خطا فقط اگر «تازه» باشد (≤۱۵ دقیقه) — خطای ساعت‌های قبل نباید روی نوار فعلی باشد. */
        var leFresh = false;
        try { leFresh = !!(le && le.t && (Date.now() - new Date(le.t).getTime()) < 15 * 60 * 1000); } catch (eLd) {}
        var leTxt = (le && leFresh) ? (' — آخرین خطا: ' + (le.reason || le.detail || le.scope || 'نامشخص') + ' (' + le.fa + ')') : '';
        var msg = st === 'forbidden'
          ? ('⚠️ ' + dirtyCount + ' تغییر روی این دستگاه است — نقش فعلی اجازه ارسال به سرور ندارد [' + dkeys + ']')
          : st === 'offline'
            ? ('🔴 ' + dirtyCount + ' تغییر آفلاین — تب را نبندید تا وصل شود [' + dkeys + ']')
            : ('🟡 ' + dirtyCount + ' تغییر هنوز به سرور نرسیده — تب را نبندید تا نشانگر همگام سبز شود [' + dkeys + ']' + leTxt);
        banner.innerHTML = '<span style="flex:1">' + msg + '</span>';
      } else {
        banner.style.display = 'none';
      }
    }
    queueNoticeStackOffset();
  }

  function injectBadge() {
    var tb = document.querySelector('.tb');
    if (!tb || document.getElementById('syncBadge')) return;
    ensureNoticeMobileStyle();
    if (!_noticeResizeBound) {
      _noticeResizeBound = true;
      window.addEventListener('resize', queueNoticeStackOffset);
    }
    var s = document.createElement('span');
    s.id = 'syncBadge';
    s.style.cssText = 'font-size:11px;cursor:default;margin-right:8px';
    s.textContent = '🟢';
    s.title = 'همگام با سرور';
    tb.appendChild(s);
    /* v33.2.1: بنر هشدار تغییرات ذخیره‌نشده */
    var banner = document.createElement('div');
    banner.id = 'ptfUnsavedBanner';
    banner.style.cssText = 'display:none;position:fixed;bottom:0;left:0;right:0;z-index:9999;background:#f59e0b;color:#1e293b;padding:8px 16px;font-size:13px;font-weight:600;align-items:center;gap:8px;box-shadow:0 -2px 8px rgba(0,0,0,0.15)';
    document.body.appendChild(banner);
    watchNoticeBanner(banner);
    queueNoticeStackOffset();
  }

  /* ---------- مهاجرت اولیه: seed یا دریافت ---------- */
  function initialSync() {
    /* v34.5.2: یک رفت‌وبرگشت به‌جای data_rev + snapshot کامل.
       pull با since=0 و krevs محلی: کلیدهای تازه فقط دلتا؛ سرور خالی (rev=0/fresh) → seed. */
    if (!hasSyncToken()) {
      retryPullAfterAuth(function (res) {
        state.bootstrapped = true; window._ptfSyncBootstrapped = true;
        /* خطای auth/network هرگز readiness کاذب تولید نمی‌کند. */
        if (res && res.ok !== false) announceSnapshotReady(res);
        /* v34.38.24 (INFLIGHT-JOURNAL): بازپخش فرمان‌های اتمیکِ نیمه‌کارهٔ نشست قبل —
           «خواندم»/کارت‌هایی که mid-flight با هارد رفرش گم شده بودند (همان
           idempotencyKey → WAL سرور اثر دوباره ندارد). */
        try { if (typeof window.ptfSalesDomainReplayInflight === 'function') window.ptfSalesDomainReplayInflight(); } catch (eReplayB1) {}
      }, true);
      return;
    }
    state.initialReconcile = true;
    pullCheck(function (res) {
      if (!res || res.ok === false) {
        /* تا snapshot کامل موفق نشود bootstrapped/cursor معتبر اعلام نمی‌شوند؛
           polling دلتا نباید روی local snapshot ناقص سوار شود. */
        state.initialReconcile = true;
        state.bootstrapped = false; window._ptfSyncBootstrapped = false;
        state.bootstrapAttempt = (+state.bootstrapAttempt || 0) + 1;
        var bootReason = String((res && (res.detail || res.reason)) || 'unknown');
        if (res && /network|fetch|timeout/i.test(String(res.reason || ''))) setSyncBadge('offline');
        else setSyncBadge('warn');
        /* v34.38.11 (BOOT-NOTICE-SANITY): نسخهٔ قبلی هر ۵ ثانیه دقیقاً همان جملهٔ
           بی‌اطلاعات را تکرار می‌کرد. حالا: علت واقعی در متن می‌آید، همان علت
           حداکثر یک‌بار در دقیقه توست می‌شود و فاصلهٔ تلاش مجدد پلکانی است
           (۵ ← ۱۰ ← ۲۰ ← ۳۰ ثانیه) تا سرورِ گرفتار بیشتر شلوغ نشود. */
        /* v34.38.17 (BOOT-SPLASH-001): در سکوت بوت، شکستِ گذرا توست نمی‌شود؛ پرده
           مرحله/شمارهٔ تلاش را نشان می‌دهد. توستِ throttleشدهٔ پایین فقط وقتی دیده
           می‌شود که سکوت تمام شده باشد (مثلاً ادامهٔ محلی)، یعنی مشکل واقعی است. */
        try { if (typeof window.ptfBootSplashStep === 'function') window.ptfBootSplashStep('retry', { attempt: state.bootstrapAttempt, reason: bootReason }); } catch (eSplashStep) {}
        try {
          var prevNotice = state.lastBootstrapNotice || {};
          var sameReason = prevNotice.reason === bootReason;
          var quiet = sameReason && (Date.now() - (+prevNotice.at || 0)) < 60000;
          if (!quiet && typeof ptfToast === 'function') {
            state.lastBootstrapNotice = { reason: bootReason, at: Date.now() };
            ptfToast('⚠️ دریافت کامل CRM هنوز انجام نشده (علت: ' + bootReason + ')؛ آخرین snapshot سالم حفظ شد و تلاش مجدد خودکار ادامه دارد.', 'warn');
          }
        } catch (eInitNotice) {}
        var bootDelay = Math.min(30000, 5000 * state.bootstrapAttempt);
        setTimeout(function () { if (!state.bootstrapped && !state.pushing && !state.pullRequesting) initialSync(); }, bootDelay);
        return;
      }
      state.initialReconcile = false;
      state.bootstrapped = true; window._ptfSyncBootstrapped = true;
      state.bootstrapAttempt = 0;
      /* v34.38.24 (INFLIGHT-JOURNAL): بازپخش فرمان‌های اتمیکِ نیمه‌کارهٔ نشست قبل —
         ریشهٔ «خواندم زدم، هارد رفرش کردم، همان اعلان قدیمی برگشت»: entity_upsert
         در پرواز با unload صفحه گم می‌شد (نه dirty، نه صف پایدار). همان
         idempotencyKey → اگر سرور commit کرده بود رسید می‌دهد، وگرنه حالا commit می‌کند. */
      try { if (typeof window.ptfSalesDomainReplayInflight === 'function') window.ptfSalesDomainReplayInflight(); } catch (eReplayB2) {}
      state.lastBootstrapNotice = null;
      /* کلید ناخوانای سرور نباید بی‌صدا بماند: کاربر باید بداند کدام بخش قدیمی است. */
      var degradedMsg = '';
      try {
        var degradedKeys = (res.unavailable || []).map(function (k) { return String(k).replace('ptf_crm_', ''); });
        if (degradedKeys.length) {
          degradedMsg = '⚠️ ' + degradedKeys.length + ' بخش روی سرور قابل خواندن نبود و نسخهٔ محلی همان‌ها حفظ شد: ' + degradedKeys.slice(0, 6).join('، ') + (degradedKeys.length > 6 ? '…' : '');
          if (typeof ptfToast === 'function') ptfToast(degradedMsg, 'warn');
        }
      } catch (eDegraded) {}
      /* v34.38.17 (BOOT-SPLASH-001): پایان پردهٔ آماده‌سازی. توست بالا در سکوت بوت
         صف می‌شود؛ همین یک پیام واقعاً مهم، صریحاً پس از محو پرده نمایش داده می‌شود. */
      /* v34.38.19 (AUTO-MIGRATE-001 — فرمان کارفرما: «انتقال یک‌باره و همگرایی
         با سرور بدون زدن دکمه‌ای اتوماتیک انجام شود»): اگر این دستگاه هنوز
         انتقال/همگرایی نکرده، آماده‌اعلان‌کردن ورود تا پایان مهاجرتِ خودکارِ
         بی‌صدا نگه داشته می‌شود و پرده مرحلهٔ «migrate» را نشان می‌دهد.
         failsafe ۴۰ ثانیه: ورود هرگز گیر نمی‌کند (fail-open). */
      var readyDone = false;
      function finishReady() {
        if (readyDone) return;
        readyDone = true;
        try { if (typeof window.ptfBootSplashReady === 'function') window.ptfBootSplashReady(res, degradedMsg); } catch (eSplashReady) {}
        announceSnapshotReady(res);
      }
      /* v34.39.78 (AUTO-MIGRATE-BACKGROUND): «انتقال یک‌باره» دیگر پردهٔ ورود را
         نگه ندارد. پیش از این، هر کاربر/دستگاهِ همگرانشده تا پایان آپلود کاملِ
         ۶۶ کلید (۴ دستهٔ ۲۰تایی، هر کدام تا ۲۰ ثانیه) یا failsafe ۴۰ ثانیه در
         پرده می‌ماند؛ اگر یک کلید پذیرفته نمی‌شد، همین چرخه در هر ورود تکرار
         می‌شد. حالا ورود فوراً آماده اعلام می‌شود و مهاجرت با همان موتور و همان
         گاردهای داده (ACK تک‌کلید، نجات تعارض، سپر داده‌صفر، سقف ۸MB، allowlist)
         در پس‌زمینه اجرا می‌شود. هیچ داده‌ای دور ریخته نمی‌شود؛ صف پایدار است. */
      finishReady();
      try {
        var _gate = (function () {
          var R = rsl();
          var needed = (typeof window.ptfBMigrationNeeded === 'function') && window.ptfBMigrationNeeded();
          var conv = (typeof window.ptfBDeviceConverged === 'function') ? window.ptfBDeviceConverged() : false;
          if (R && typeof R.migrationGate === 'function') { try { return R.migrationGate({ needed: !!needed, deviceConverged: !!conv }); } catch (eG) {} }
          return needed ? 'background' : 'none';
        })();
        if (_gate === 'background' && typeof window.ptfBAutoMigrate === 'function') {
          setTimeout(function () {
            try {
              if (typeof window.ptfBAutoMigrate !== 'function') return;
              window.ptfBAutoMigrate({ source: 'login-background', cb: function (err, info) {
                try {
                  if (err) audit('سیستم', '⚠️ انتقال یک‌بارهٔ پس‌زمینه ناتمام ماند (' + String((err && err.code) || 'blocked') + ') — راهنما در «وضعیت دستگاه»', 'SYNC');
                  else if (info && info.migrated) audit('سیستم', '✅ انتقال یک‌بارهٔ پس‌زمینه کامل شد (' + (info.acked || 0) + ' کلید)', 'SYNC');
                } catch (eAuditBg) {}
              } });
            } catch (eBgMig) {}
          }, 1500);
        }
      } catch (eAutoMig) {}
      var serverEmpty = !!(res.fresh && !(+res.rev));
      if (serverEmpty) {
        var hasData = SYNC_KEYS.some(function (k) { return (rd(k) || '[]').length > 10; });
        if (hasData) {
          SYNC_KEYS.forEach(function (k) { if (rd(k) !== null) state.dirty[k] = true; });
          pushDirty();
          if (typeof addLog === 'function') addLog('داده‌های این دستگاه به سرور منتقل شد (seed اولیه)');
        }
        return;
      }
      if (Object.keys(state.dirty).length) schedulePush();
    }, true);
  }

  /* ---------- شروع ---------- */
  function boot() {
    if (!curSession().user) return;
    injectBadge();
    /* v34.38.19 (BOOT-BAR-QUIET): پس از رفع سکوت بوت، بنر هشدار پایین صفحه با
       وضعیت واقعیِ همان لحظه (dirty باقی‌مانده یا همه‌چیز همگام) دوباره رندر شود. */
    try {
      window.addEventListener('ptf:boot-quiet-end', function () {
        try { setSyncBadge(_lastSyncBadge || (Object.keys(state.dirty).length ? 'warn' : 'ok')); } catch (eBQ) {}
      });
    } catch (eQuietEnd) {}

    /* v34.8.42 (R4-گام۱): پرچم‌های موتور — read-through از ptfCache/سرور؛ غیرمسدودکننده */
    try { window.ptfEngineFlagsLoad(false); } catch (eEf) {}
    /* v34.4.42: dirty persisted ابتدا فقط «کاندید بازیابی» است، نه اثبات خطا.
       بنر قدیمی پیش از اولین تلاش sync روشن می‌شد و حتی برای no-op/stale dirty یک
       هشدار زرد کاذب می‌پراند. تا ۶ ثانیه فرصت reconcile/push می‌دهیم؛ فقط اگر کلید
       واقعاً باقی ماند هشدار نمایش داده می‌شود. خطای شبکه/احراز در مسیرهای خودشان
       بلافاصله offline/warn را فعال می‌کند. */
    var dirtyKeys = Object.keys(state.dirty);
    if (dirtyKeys.length > 0) {
      clearTimeout(window._ptfSyncRecoveryNoticeT);
      window._ptfSyncRecoveryNoticeT = setTimeout(function () {
        var remaining = Object.keys(state.dirty).length;
        if (!remaining) return;
        setSyncBadge(state.online ? 'warn' : 'offline');
        try { if (typeof ptfToast === 'function') ptfToast('🔄 ' + remaining + ' تغییر واقعی هنوز در انتظار همگام‌سازی است.', 'info'); } catch (eDR) {}
      }, 6000);
    }
    try { if (typeof ptfUpdateGuardCounts === 'function' && !localStorage.getItem('ptf_guard_counts')) ptfUpdateGuardCounts(); } catch (eB) {} /* v14.7 US-382: baseline اولیه */
    initialSync();
    if (!window._ptfSyncPullT) {
      window._ptfSyncPullT = setInterval(pullCheck, 20000);
    }
    /* v34.39.78 (LATCH-WATCHDOG-001): هر ۱۵ ثانیه قفل‌های کهنه بررسی می‌شوند.
       یک درخواست بی‌پاسخ نباید کل موتور همگام‌سازی را برای همیشه بخواباند. */
    if (!window._ptfSyncLatchT) {
      window._ptfSyncLatchT = setInterval(function () { try { syncLatchWatchdog(false); } catch (eWd) {} }, 15000);
    }
    /* v33.21.0: برگشت به تب (فوکوس یا خروج از حالت مخفی) → پول فوری برای جبران پول‌های ردشده */
    if (!window._ptfSyncFocusP) {
      window._ptfSyncFocusP = true;
      window.addEventListener('focus', function () {
        try { if (state.bootstrapped && !state.pulling && !state.pushing) pullCheck(); } catch (eF) {}
      });
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          try { if (!document.hidden && state.bootstrapped && !state.pulling && !state.pushing) pullCheck(); } catch (eV) {}
        });
      }
    }
    /* v33.21.1: پینگ بین‌تبی (رویداد storage — در تب پنهان هم فوری می‌شلیکد) → دلتا-پول فوری.
       حلقهٔ برگشتی نداریم: فقط تب «اعمال‌شده» پینگ می‌نویسد و برابری rev مقایسه می‌شود. */
    if (!window._ptfSyncPingL) {
      window._ptfSyncPingL = true;
      window.addEventListener('storage', function (e) {
        try {
          if (!e || e.key !== 'ptf_sync_ping' || !e.newValue) return;
          var p = JSON.parse(e.newValue);
          if (!p || typeof p.rev === 'undefined') return;
          if (+p.rev <= state.lastRev) return; /* این تب همین rev یا جدیدتر را دارد */
          if (!state.bootstrapped || state.pulling || state.pushing) return;
          var _pn = Date.now();
          if (state.lastPingPull && (_pn - state.lastPingPull) < 5000) return; /* حد نرخ ۵ثانیه برای طوفان ping */
          state.lastPingPull = _pn;
          pullCheck(null, false, { instant: true });
        } catch (eS) {}
      });
      /* نشانگر قدیمیِ نشست قبل مانع مقایسهٔ rev نشود */
      try { localStorage.removeItem('ptf_sync_ping'); } catch (eP0) {}
    }
    // هنگام بستن صفحه، push معلق را بفرست
    window.addEventListener('beforeunload', function (ev) {
      var keys = Object.keys(state.dirty).filter(function (k) { return !syncKeyHeld(k); });
      if (!keys.length) return;
      try { ev.preventDefault(); ev.returnValue = ''; } catch (eU) {}
      /* Phase B's queue is the durable hand-off. A second unload beacon without a
         response/ACK could race the coordinator and reintroduce a stale whole snapshot. */
      try {
        if (typeof window.ptfBPhaseActive === 'function' && window.ptfBPhaseActive()) {
          if (typeof window.ptfBEnqueueKeys === 'function') window.ptfBEnqueueKeys(keys);
          return;
        }
      } catch (eBUnload) {}
      var data = {};
      keys.forEach(function (k) { var v = rd(k); if (v !== null) data[k] = (typeof window.ptfApplyDeletionTombstones === 'function') ? window.ptfApplyDeletionTombstones(k, v) : v; });
      try {
        /* v15.0 (US-384): beacon هم با base — اگر دستگاه دیگری جلوتر نوشته باشد، سرور رد می‌کند */
        var kb = krevs(); var bb = {};
        keys.forEach(function (k) { bb[k] = +kb[k] || 0; });
        navigator.sendBeacon(API + '?action=data_push', new Blob([JSON.stringify({ by: curSession().name, data: data, base: bb })], { type: 'application/json' }));
      } catch (e) {}
    });
  }

  /* ═══ v34.8.42 (R4-گام۱ — RETIRE-LEGACY-SYNC): پرچم‌های قطع موتور legacy ═══
     منبع حقیقت: sync/engine_flags.json روی سرور (اکشن sync_engine_flags). کلاینت آن را
     read-through با TTL یک‌ساعته در لایهٔ ptfCache (R3/T3-4) کش می‌کند؛ نوشتن فقط از
     داشبورد تصمیم (تنظیمات → موتور همگام‌سازی) با گیت شواهد سمت سرور. قرارداد گام ۱:
     «پیش‌فرض = رفتار امروز» — گیت fail-open است؛ دستگاهِ همگرا‌نشده با وجود پرچم، push
     توده‌ای را انجام می‌دهد و با R4-GATE-BYPASS در audit ثبت می‌شود تا داشبورد نشان
     دهد کدام دستگاه‌ها مانع گام ۲ (حذف کامل) هستند. */
  var engineFlags = { off: {}, loaded: false };
  var gateBypassAudited = {};
  window.ptfEngineFlags = function () { return engineFlags; };
  window.ptfLegacyPushOff = function (k) { try { return !!engineFlags.off[k]; } catch (e) { return false; } };
  window.ptfEngineFlagsLoad = function (force, cb) {
    function fromServer() {
      fetch(API + '?action=sync_engine_flags', { headers: authHeaders(false) })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok) {
            engineFlags.off = d.legacyPushOff || {};
            engineFlags.loaded = true;
            try { if (window.ptfCacheWrite) window.ptfCacheWrite('ptf_engine_flags', JSON.stringify({ legacyPushOff: engineFlags.off }), 3600); } catch (eC) {}
          }
          if (cb) try { cb(!!(d && d.ok)); } catch (eCb) {}
        })
        .catch(function () { if (cb) try { cb(false); } catch (eCb2) {} });
    }
    if (!force && window.ptfCacheRead) {
      window.ptfCacheRead('ptf_engine_flags', function (v) {
        if (v) { try { var pv = JSON.parse(v); engineFlags.off = (pv && pv.legacyPushOff) || {}; engineFlags.loaded = true; } catch (eP) {} }
        else fromServer();
      });
    } else fromServer();
  };
  /* تصمیم گیت برای فهرست کلیدها — خالص و تست‌پذیر:
     phaseB فعال + پرچم خاموش → gated (از push توده‌ای حذف؛ فرمان‌های entity مالکند)
     phaseB غیرفعال + پرچم خاموش → bypass (تنها کانال همین است → fail-open + تله‌متری) */
  window.ptfLegacyPushGateDecision = function (keys) {
    var out = { phaseB: false, gated: [], bypass: [], flagged: 0 };
    try { out.phaseB = !!(typeof window.ptfBPhaseActive === 'function' && window.ptfBPhaseActive()); } catch (eP) {}
    (keys || []).forEach(function (k) {
      if (!engineFlags.off[k]) return;
      out.flagged++;
      if (out.phaseB) out.gated.push(k);
      else out.bypass.push(k);
    });
    return out;
  };
  function gateBypassAuditOnce(k) {
    if (gateBypassAudited[k]) return;
    gateBypassAudited[k] = 1;
    try { audit('سیستم', '🚦 R4-گیت: این دستگاه هنوز به فاز B همگرا نشده؛ push توده‌ای legacy برای «' + k + '» با وجود پرچم سرور انجام شد (fail-open) — این دستگاه برای گام ۲ باید همگرا شود', 'R4-GATE-BYPASS'); } catch (eA) {}
  }
  /* داشبورد تصمیم (تنظیمات → 🚦 موتور همگام‌سازی): شواهد sync_stats + مدیریت پرچم */
  window.ptfRenderEngineGateDashboard = function (hostId) {
    var el = document.getElementById(hostId || 'engineGateBox');
    if (!el) return;
    var senior = false;
    try { senior = typeof isSenior === 'function' && !!isSenior(); } catch (eS) {}
    el.innerHTML = '<small style="color:#94a3b8">در حال دریافت شواهد تله‌متری…</small>';
    function esc(x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    function shortKey(k) { return String(k).replace(/^ptf_crm_/, ''); }
    var statsRows = null, flagsOff = {};
    function render() {
      if (statsRows === null) return;
      var map = {};
      statsRows.forEach(function (r) { map[r.key] = r; });
      Object.keys(flagsOff).forEach(function (k) { if (!map[k]) map[k] = { key: k, pushes: 0, conflicts: 0, win7: null }; });
      var rows = Object.keys(map).map(function (k) { return map[k]; });
      rows.sort(function (a, b) { return ((a.win7 == null ? 1e9 : a.win7) - (b.win7 == null ? 1e9 : b.win7)) || ((b.pushes || 0) - (a.pushes || 0)); });
      var h = '<p class="ptf-settings-section-note">مبنای تصمیم گام ۲ (حذف موتور legacy در v34.8.43): پنجرهٔ ≥۷ روز با push توده‌ای ≈ صفر برای هر کلید. پرچم فقط push توده‌ای را می‌بندد؛ دستگاه همگرا‌نشده fail-open عبور می‌کند و در audit ثبت می‌شود (R4-GATE-BYPASS).</p>' +
        '<table style="width:100%;border-collapse:collapse;font-size:12.5px" dir="rtl"><tr style="background:#f1f5f9"><th style="padding:6px;border:1px solid #e2e8f0">کلید</th><th style="padding:6px;border:1px solid #e2e8f0">push کل</th><th style="padding:6px;border:1px solid #e2e8f0">پنجرهٔ ۷روزه</th><th style="padding:6px;border:1px solid #e2e8f0">تداخل</th><th style="padding:6px;border:1px solid #e2e8f0">وضعیت</th><th style="padding:6px;border:1px solid #e2e8f0">پرچم legacy-off</th></tr>';
      rows.forEach(function (r) {
        var ready = r.win7 !== null && r.win7 !== undefined && r.win7 <= 3;
        var st = (r.win7 === null || r.win7 === undefined) ? '🟡 شواهد ناکافی' : (ready ? '🟢 آمادهٔ قطع' : '🔴 هنوز فعال');
        var flagged = !!flagsOff[r.key];
        h += '<tr><td style="padding:6px;border:1px solid #e2e8f0;direction:ltr;text-align:right">' + esc(shortKey(r.key)) + '</td>' +
          '<td style="padding:6px;border:1px solid #e2e8f0;text-align:center">' + (r.pushes || 0) + '</td>' +
          '<td style="padding:6px;border:1px solid #e2e8f0;text-align:center">' + (r.win7 === null || r.win7 === undefined ? '—' : r.win7) + '</td>' +
          '<td style="padding:6px;border:1px solid #e2e8f0;text-align:center">' + (r.conflicts || 0) + '</td>' +
          '<td style="padding:6px;border:1px solid #e2e8f0;text-align:center">' + st + '</td>' +
          '<td style="padding:6px;border:1px solid #e2e8f0;text-align:center">' + (flagged ? '⛔ خاموش' : '✅ روشن') +
          (senior ? ' <button type="button" class="bt bt-s" style="padding:3px 10px;font-size:11.5px;margin:0" onclick="ptfEngineFlagToggle(\'' + esc(r.key) + '\',' + (flagged ? '0' : '1') + ',' + ((r.win7 !== null && r.win7 !== undefined && r.win7 > 3) || r.win7 === null || r.win7 === undefined ? '1' : '0') + ')">' + (flagged ? 'بازگردانی' : 'قطع legacy') + '</button>' : '') + '</td></tr>';
      });
      h += '</table>';
      if (!rows.length) h += '<p><small style="color:#94a3b8">هنوز تله‌متری push ثبت نشده است.</small></p>';
      el.innerHTML = h;
    }
    window.ptfEngineFlagToggle = function (key, off, force) {
      var reason = '';
      try { reason = (window.prompt('دلیل ' + (off ? 'قطع push توده‌ای legacy برای «' + shortKey(key) + '»' : 'بازگردانی push legacy برای «' + shortKey(key) + '»') + ' (در audit ثبت می‌شود):') || '').trim(); } catch (ePr) {}
      if (off && !reason) return;
      var body = 'key=' + encodeURIComponent(key) + '&off=' + off + '&force=' + (force ? 1 : 0) + '&reason=' + encodeURIComponent(reason) + '&by=' + encodeURIComponent((curSession() || {}).name || '');
      fetch(API + '?action=sync_engine_flag_set', { method: 'POST', headers: authHeaders(true), body: body })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok) {
            try { audit('سیستم', '🚦 R4-گام۱: پرچم PTF_LEGACY_PUSH_OFF برای «' + shortKey(key) + '» ' + (off ? 'روشن شد (قطع push legacy' + (force ? ' — عبور اجباری' : '') + '؛ دلیل: ' + reason + ')' : 'خاموش شد (بازگردانی)'), 'R4-GATE'); } catch (eA) {}
            window.ptfEngineFlagsLoad(true, function () { window.ptfRenderEngineGateDashboard(hostId || 'engineGateBox'); });
          } else {
            try { ptfToast((d && d.error) || 'خطای سرور', 'warn'); } catch (eT) { alert((d && d.error) || 'خطای سرور'); }
          }
        })
        .catch(function () { try { alert('عدم دسترسی به سرور'); } catch (eAl) {} });
    };
    fetch(API + '?action=sync_stats', { headers: authHeaders(false) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        statsRows = (d && d.ok && Array.isArray(d.stats)) ? d.stats : [];
        render();
      })
      .catch(function () { statsRows = []; render(); });
    window.ptfEngineFlagsLoad(true, function () { flagsOff = engineFlags.off || {}; render(); });
  };

  var tries = 0;
  var t = setInterval(function () {
    tries++;
    var vis = document.getElementById('crmL') && document.getElementById('crmL').style.display !== 'none';
    if (vis) { boot(); clearInterval(t); }
    if (tries > 60) clearInterval(t);
  }, 400);
  var _showCrm = window.showCrm;
  if (_showCrm) {
    window.showCrm = function () { _showCrm(); setTimeout(boot, 900); };
  }
})();

  /* v31.7.2 BUG-SYNC-DUP-COLLAPSE: the old generic merge used cd/no as a
     unique map key. That is unsafe precisely when two devices created the
     same RFQ/offer code; one record was silently dropped. Preserve every
     distinct payload until the duplicate-repair workflow resolves it. 
     
     v31.7.3 BUG-AUDIT-004-MERGE-ORDERING: JSON.stringify is order-dependent.
     If two devices have the same object but with keys in different order,
     they are incorrectly treated as duplicates. Normalize keys before stringify. */
  function ptfMergeNoCollapse(key, localStr, remoteStr) {
    try {
      var loc=JSON.parse(localStr||'[]'), rem=JSON.parse(remoteStr||'[]');
      if(!Array.isArray(loc)||!Array.isArray(rem)) return remoteStr;
      
      // Helper: normalize object keys for consistent stringify
      function normalizeKeys(obj) {
        if(!obj || typeof obj !== 'object') return obj;
        if(Array.isArray(obj)) return obj.map(normalizeKeys);
        var sorted = {};
        Object.keys(obj).sort().forEach(function(k) {
          sorted[k] = normalizeKeys(obj[k]);
        });
        return sorted;
      }
      
      var out=[], exact={};
      function add(r){
        if(!r||typeof r!=='object') return;
        var normalized = normalizeKeys(r);
        var sig=JSON.stringify(normalized);
        if(exact[sig]) return;
        exact[sig]=1; out.push(r);
      }
      rem.forEach(add); loc.forEach(add);
      return JSON.stringify(out);
    } catch(e){ return remoteStr; }
  }

  /* v31.7.38 BUG-DUP-GROW-001:
     RFQ/Offer codes are business identities. The previous ptfMergeNoCollapse
     deliberately preserved distinct payloads with the same cd/no to avoid silent
     loss during historical codegen incidents, but once those incidents were fixed
     the same rule made legacy duplicate records reappear/grow through sync and
     polluted «روز من». Canonical merge below collapses same-code business records
     into one representative, preserves a lightweight merge history, and is used
     both by sync and by an explicit cleanup action. */
  function ptfObjClone(x) { try { return JSON.parse(JSON.stringify(x || {})); } catch (e) { return x || {}; } }
  function ptfCodeIdentity(key, r) {
    if (!r || typeof r !== 'object') return '';
    return String(key === 'ptf_crm_offers' ? (r.no || r.cd || r.id || '') : (r.cd || r.no || r.id || r.code || '')).trim();
  }
  /* v31.7.97 BUG-SYNC-TOMBSTONE-001:
     حذف در سیستم چندکاربره باید برنده باشد. اگر دستگاه B رکورد حذف‌شده را
     هنوز در cache داشته باشد، merge نباید آن را از نو زنده کند. Tombstoneها
     از ptf_crm_deleted_archive خوانده می‌شوند و روی keyهای کسب‌وکاری اعمال می‌گردند. */
  function ptfArchiveKindsForKey(key) {
    var map = {
      ptf_crm_offers: ['offer','offers','to','co','tc'],
      ptf_crm_rfqs: ['rfq','request','inq','inquiry'],
      ptf_crm_customers: ['customer','customers','cust'],
      ptf_crm_suppliers: ['supplier','suppliers','sup'],
      ptf_crm_products: ['product','products','prod'],
      ptf_crm_leads: ['lead','leads'],
      ptf_crm_invoices: ['invoice','invoices','inv'],
      ptf_crm_payables: ['payable','payables','pay'],
      ptf_crm_cheques: ['cheque','check','chq'],
      ptf_crm_cheques_issued: ['cheque','check','chq','issued'],
      ptf_crm_cheques_received: ['cheque','check','chq','received'],
      ptf_crm_deals: ['deal','deals','salesfile'],
      ptf_crm_projects: ['project','projects','salesfile'],
      ptf_crm_letters: ['letter','letters'],
      ptf_crm_contracts: ['contract','contracts'],
      ptf_crm_rfqsmart: ['rfqsmart','supplyrfq'],
      ptf_crm_buycmp: ['buycmp','buycompare'],
      ptf_crm_inqitems: ['inqitem','inqitems','iqi'],
      ptf_crm_case_receipts: ['receipt','case_receipt','rpay'],
      ptf_crm_receipt_allocations: ['allocation','receipt_allocation'],
      ptf_crm_fin_attachments: ['attachment','financial_attachment'],
      ptf_crm_sharetx: ['sharetx','share_transaction','shareholder_salary','chair_in','chair_out','draw','salary','salary_payment'],
      ptf_crm_opex: ['opex','expense','recurring_opex','shareholder_salary'],
      ptf_crm_shareholders: ['shareholder','shareholders'],
      ptf_crm_corrections: ['correction']
    };
    return map[key] || [];
  }
  function ptfRecordIdentityForKey(key, r) {
    if (!r || typeof r !== 'object') return '';
    if (key === 'ptf_crm_offers') return String(r.no || r.cd || r.id || '').trim();
    return String(r._id || r.cd || r.no || r.id || r.code || r.invoiceCd || r.feedbackId || '').trim();
  }
  /* v33.21.0 (BUG-SYNC-RD-SCOPE-001 — خطای تولید v33.20.0): rd داخل IIFE بالای فایل تعریف
     شده و اینجا (اسکوپ سراسری پس از پایان IIFE) قابل رؤیت نیست؛ فراخوانی tombstone روی هر
     کلید کسب‌وکاری با ReferenceError می‌افتاد → شکست پول، نشان «آفلاین» کذب و عدم اعمال
     تغییرات دستگاه‌های دیگر. (تسترها با rd تزریقی sandbox سبز می‌ماندند و نقص را می‌پوشاندند.)
     حالا خواندن آرشیو با همان منطق rd به‌صورت خودکفا در همین اسکوپ انجام می‌شود. */
  function ptfReadDeletedArchiveStr() {
    try { if (typeof window.ptfBRead === 'function') { var v = window.ptfBRead('ptf_crm_deleted_archive'); if (v !== null) return v; } } catch (e) {}
    try { return localStorage.getItem('ptf_crm_deleted_archive'); } catch (e2) { return null; }
  }
  function ptfReadArchive(extraArchiveStr) {
    var out = [];
    function addFrom(str) {
      try { var a = JSON.parse(str || '[]'); if (Array.isArray(a)) out = out.concat(a); } catch (e) {}
    }
    addFrom(ptfReadDeletedArchiveStr() || '[]');
    if (extraArchiveStr) addFrom(extraArchiveStr);
    return out;
  }
  /* ═══ v34.37.0 (TOMBSTONE-SCOPE) — قرینهٔ دقیق sync_tombstone_* در api/crm.php ═══
     ریشهٔ باگ «مشتری تازه پاک می‌شود»: سنگ‌قبر تاریخ نداشت و alias زیررشته‌ای بود.
     قرارداد: فقط ردیفی نجات می‌یابد که «اثبات‌پذیر» بعد از سنگ‌قبر ساخته شده باشد؛
     اگر هر یک از دو تاریخ ناخوانا بود، رفتار دقیقاً مثل نسخهٔ قبلی است. */
  function ptfTombstoneEpoch(d) {
    if (!d || typeof d !== 'object') return 0;
    var fields = ['deletedAt', 'purgedAt', 'iso', 'at', 'ts'];
    for (var i = 0; i < fields.length; i++) {
      var v = String(d[fields[i]] || '').trim();
      if (v && /^\d{4}-\d{2}-\d{2}[T ]/.test(v)) { var t = Date.parse(v); if (t) return t; }
    }
    return 0;
  }
  function ptfRowCreatedEpoch(r) {
    if (!r || typeof r !== 'object') return 0;
    var fields = ['createdAt', 'createdAtISO', 'crAtISO', 'createdISO', 'iso'];
    for (var i = 0; i < fields.length; i++) {
      var v = String(r[fields[i]] || '').trim();
      if (v && /^\d{4}-\d{2}-\d{2}[T ]/.test(v)) { var t = Date.parse(v); if (t) return t; }
    }
    return 0;
  }
  function ptfTombstoneOutranksRow(tombEpoch, row) {
    if (!(tombEpoch > 0)) return true;
    var rowEpoch = ptfRowCreatedEpoch(row);
    if (!(rowEpoch > 0)) return true;
    return rowEpoch <= tombEpoch;
  }
  function ptfTombstoneMark(map, id, epoch) {
    id = String(id == null ? '' : id).trim();
    if (!id) return;
    epoch = +epoch || 0;
    if (!(id in map)) { map[id] = epoch; return; }
    if (map[id] === 0 || epoch === 0) { map[id] = 0; return; }
    if (epoch > map[id]) map[id] = epoch;
  }
  window.ptfTombstoneEpoch = ptfTombstoneEpoch;
  window.ptfRowCreatedEpoch = ptfRowCreatedEpoch;
  window.ptfTombstoneOutranksRow = ptfTombstoneOutranksRow;
  window.ptfApplyDeletionTombstones = function (key, jsonStr, extraArchiveStr) {
    if (key === 'ptf_crm_deleted_archive') {
      /* v34.39.22 (RESTORE-TOMBSTONE-REKILL — قرینهٔ v34.37.0 ③): alias-strip فقط برای
         «پاک‌سازی گراف کل پروژه» (archive_purge بدون collection)؛ خودِ سنگ‌قبرها + ردیف‌های
         restored: + recycle هرگز قربانی strpos زیررشته‌ای نمی‌شوند — سوختن خنثی‌سازیِ
         بازگشت/سطل بازیافت در push، ریشهٔ «پرونده پس از به جریان افتادن، بعد از مدتی
         کامل پاک شد» بود. */
      var aliases={};ptfReadArchive(extraArchiveStr).forEach(function(d){if(d&&typeof d==='object'&&String(d.kind||'').toLowerCase()==='archive_purge'&&!String(d.collection||'').trim())(d.aliases||[]).forEach(function(a){a=String(a||'').trim();if(a.length>=6)aliases[a]=true;});});
      var aliasList=Object.keys(aliases);if(!aliasList.length)return jsonStr;try{var rows=JSON.parse(jsonStr||'[]');if(!Array.isArray(rows))return jsonStr;return JSON.stringify(rows.filter(function(row){if(!row||typeof row!=='object')return false;var kind=String(row.kind||'').toLowerCase();if(kind==='archive_purge')return true;if(kind.indexOf('restored:')===0)return true;if(kind==='recycle')return true;var encoded=JSON.stringify(row);return!aliasList.some(function(a){return encoded.indexOf(a)>-1;});}));}catch(e){return jsonStr;}
    }
    var kinds = ptfArchiveKindsForKey(key);
    var kindSet = {}; kinds.forEach(function (k) { kindSet[String(k).toLowerCase()] = true; });
    var ids = {}, purgeAliases = {};
    ptfReadArchive(extraArchiveStr).forEach(function (d) {
      if (!d || typeof d !== 'object') return;
      var kind = String(d.kind || '').toLowerCase();
      var tombEpoch = ptfTombstoneEpoch(d);
      if (kind === 'archive_purge' && d.identities && Array.isArray(d.identities[key])) {
        d.identities[key].forEach(function (purgedId) { ptfTombstoneMark(ids, purgedId, tombEpoch); });
        /* v34.37.0 (③ — قرینهٔ api/crm.php): تطبیق زیررشته‌ای alias فقط برای پاک‌سازی
           گراف کل پروژه (سنگ‌قبر بدون collection). سنگ‌قبر تک‌رکوردی نباید هیچ ردیف
           دیگری را صرفاً به‌خاطر ذکر کد در متنش پاک کند. */
        if (!String(d.collection || '').trim() && Array.isArray(d.aliases)) {
          d.aliases.forEach(function (alias) { alias = String(alias || '').trim(); if (alias.length >= 6) ptfTombstoneMark(purgeAliases, alias, tombEpoch); });
        }
      }
      if (!kindSet[kind]) return;
      ptfTombstoneMark(ids, String(d.id || d.no || d.cd || ''), tombEpoch);
    });
    if (!Object.keys(ids).length && !Object.keys(purgeAliases).length) return jsonStr;
    try {
      var arr = JSON.parse(jsonStr || '[]');
      if (!arr || typeof arr !== 'object') return jsonStr;
      if(key==='ptf_crm_supplier_finance'&&!Array.isArray(arr)){
        ['invoices','payments','adjustments'].forEach(function(bucket){if(!Array.isArray(arr[bucket]))return;arr[bucket]=arr[bucket].filter(function(r){var id=String((r&&(r._id||r.cd))||'').trim();return!id||!(id in ids)||!ptfTombstoneOutranksRow(ids[id],r);});});
        (arr.payments||[]).forEach(function(payment){if(Array.isArray(payment.allocations))payment.allocations=payment.allocations.filter(function(a){return!(String((a&&a.invoiceCd)||'').trim() in ids);});});
        return JSON.stringify(arr);
      }
      if (!Array.isArray(arr)) return jsonStr;
      var purgeAliasList=Object.keys(purgeAliases);
      var filtered = arr.filter(function (r) {
        var id = ptfRecordIdentityForKey(key, r);
        if (id && (id in ids) && ptfTombstoneOutranksRow(ids[id], r)) return false;
        if (!purgeAliasList.length) return true;
        /* v34.37.0 (② — قرینهٔ api/crm.php): تطبیق زیررشته‌ای فقط برای «پاک‌سازی گراف کل
           پروژه» می‌ماند. سنگ‌قبر تک‌رکوردی aliasی وارد این فهرست نمی‌کند، پس مشتریِ
           بی‌ربطی که فقط کدِ حذف‌شده را در متنش دارد دیگر پاک نمی‌شود. */
        var encoded = '';
        try { encoded = JSON.stringify(r || {}); } catch (eEnc) {}
        return !purgeAliasList.some(function (alias) { return encoded.indexOf(alias) > -1 && ptfTombstoneOutranksRow(purgeAliases[alias], r); });
      });
      return JSON.stringify(filtered);
    } catch (e) { return jsonStr; }
  };
  function ptfValScore(v) {
    if (v == null) return 0;
    if (Array.isArray(v)) return v.length ? 3 + v.length : 0;
    if (typeof v === 'object') return Object.keys(v).length ? 3 + Object.keys(v).length : 0;
    return String(v).trim() ? 1 : 0;
  }
  function ptfStateRank(r) {
    var st = String((r && (r.st || r.tst || r.status)) || '');
    var map = { won: 90, approved: 80, sent: 70, registered: 60, revise: 50, draft: 30, pending: 20, lost: 10, rejected: 5 };
    return map[st] || 0;
  }
  function ptfRecTimestamp(r) { return String((r && (r.wfUpdatedAtISO || r.updatedAtISO || r.updatedAt || r.iso || r.ts || r.t || r.dateEn || r.dueISO || r.dt || r.dateFa)) || ''); }
  /* v34.38.0 (EVENT-DEDUP-TS): مقایسهٔ امن برای ددوب رویدادهای هم‌کد
     (costEvents/qcEvents/shipEvents). در v34.37.8 (منتشرشده) قاعده «نسخهٔ
     ویرایش‌شده برنده است» بود؛ در اصلاح میانیِ پس از آن (منتشرنشده) مقایسه به
     ptfRecTimestamp خامِ رشته‌ای تغییر کرد که ① updatedT را اصلاً نمی‌خواند و
     ② مقدارهای نامعتبر/کهنهٔ t|ts (مثل 'x' یا رشتهٔ خالی) را lexicographically
     از ISOهای واقعی «جدیدتر» نشان می‌داد → نسخهٔ ویرایش‌شدهٔ (updatedT) در
     ددوب به نسخهٔ کهنه می‌باخت (رگرسیون قاعدهٔ v34.29.8/v34.37.8).
     اکنون: فقط timestamp واقعیِ قابل‌parse سنجیده می‌شود (ناخوانا = قدیمی‌ترین)
     و در تساوی، نسخهٔ ویرایش‌شده برنده است؛ وگرنه رویداد نخست (ثبات) می‌ماند. */
  function ptfEventTs(r) {
    var s = String((r && (r.updatedT || r.updatedAtISO || r.updatedAt || r.iso || r.ts || r.t || r.dateEn || r.dueISO || r.dt || r.dateFa)) || '');
    var n = Date.parse(s);
    return isNaN(n) ? -1 : n;
  }
  function ptfEventDedupNewer(e, cur) {
    var te = ptfEventTs(e), tc = ptfEventTs(cur);
    if (te !== tc) return te > tc;
    var ee = !!(e && (e.updatedT || e.updatedBy)), ec = !!(cur && (cur.updatedT || cur.updatedBy));
    return ee && !ec;
  }
  function ptfRecCompleteness(r) {
    var n = 0;
    if (!r || typeof r !== 'object') return 0;
    Object.keys(r).forEach(function (k) { n += ptfValScore(r[k]); });
    return n;
  }
  function ptfPreferRecord(a, b) {
    var sa = ptfStateRank(a), sb = ptfStateRank(b);
    if (sa !== sb) return sb > sa ? b : a;
    var ca = ptfRecCompleteness(a), cb = ptfRecCompleteness(b);
    if (ca !== cb) return cb > ca ? b : a;
    return ptfRecTimestamp(b) >= ptfRecTimestamp(a) ? b : a;
  }
  function ptfMergeArrayUnique(a, b) {
    var out = [], seen = {};
    function add(x) { var sig; try { sig = JSON.stringify(x); } catch (e) { sig = String(x); } if (!seen[sig]) { seen[sig] = 1; out.push(x); } }
    (Array.isArray(a) ? a : []).forEach(add); (Array.isArray(b) ? b : []).forEach(add);
    return out;
  }
  /* v31.8 BUG-OFFER-SYNC-INTEGRITY-001: an offer is a commercial document.
     Its items are an atomic snapshot, not a generic array that can be unioned.
     Exact duplicate legacy lines are safely collapsed; different snapshots are
     resolved by the winning record and recorded in _itemSyncConflict. */
  function ptfOfferExactItemSignature(item) {
    try { return JSON.stringify(item || {}); } catch (e) { return String(item || ''); }
  }
  function ptfNormalizeOfferSnapshot(items) {
    var out = [], seen = {}, removed = 0;
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var key = String(it.lineId || '').trim();
      key = key ? ('id:' + key) : ('exact:' + ptfOfferExactItemSignature(it));
      if (seen[key]) { removed++; return; }
      seen[key] = true; out.push(it);
    });
    return { items: out, removed: removed };
  }
  function ptfMergePlainObject(a, b) {
    var out = ptfObjClone(a);
    Object.keys(b || {}).forEach(function (k) {
      if (out[k] == null || out[k] === '') out[k] = b[k];
      else if (Array.isArray(out[k]) || Array.isArray(b[k])) out[k] = ptfMergeArrayUnique(out[k], b[k]);
      else if (typeof out[k] === 'object' && typeof b[k] === 'object') out[k] = Object.assign({}, b[k], out[k]);
    });
    return out;
  }
  /* v34.4.34: ضمیمه یک فیلد تو‌در‌توی رکورد است. merge عمومی قبلی کل رکورد را
     بر اساس timestamp اولیهٔ `t` انتخاب می‌کرد؛ افزودن/حذف فایل `t` را عوض نمی‌کرد و
     در conflict ضمیمه بی‌صدا گم یا فایل حذف‌شده دوباره زنده می‌شد. فایل‌ها بر اساس key
     union می‌شوند و tombstone سطح فایل (`_deletedFileKeys`) همیشه بر union مقدم است. */
  function ptfMergeAttachmentFields(out, a, b) {
    a = a || {}; b = b || {}; out = out || {};
    /* v34.9.2 (RCA ضمایم گم‌شده): فایل‌های RFQ به شکل «شیء دسته‌ای» ذخیره می‌شوند
       ({inq:[], ds:[], img:[], dwg:[], oth:[]}) نه آرایهٔ صرف. گارد قبلی فقط
       Array.isArray می‌دید و شیء files را از اتحاد محروم می‌کرد ⇒ رکورد برندهٔ merge
       کل ضمایم بازنده را بی‌صدا حذف می‌کرد. شیء دسته‌ای هم اکنون per-category با
       کلید فایل‌محور union می‌شود (حذف‌های عمدی با _deletedFileKeys محترم می‌مانند). */
    var aObj = a.files && typeof a.files === 'object' && !Array.isArray(a.files);
    var bObj = b.files && typeof b.files === 'object' && !Array.isArray(b.files);
    if (aObj || bObj) {
      var delC = {};
      (a._deletedFileKeys || []).concat(b._deletedFileKeys || []).forEach(function (k) { if (k) delC[String(k)] = 1; });
      var catNames = {};
      Object.keys(a.files || {}).forEach(function (k) { catNames[k] = 1; });
      Object.keys(b.files || {}).forEach(function (k) { catNames[k] = 1; });
      var mergedCats = {};
      Object.keys(catNames).forEach(function (cat) {
        var la = Array.isArray((a.files || {})[cat]) ? a.files[cat] : [];
        var lb = Array.isArray((b.files || {})[cat]) ? b.files[cat] : [];
        var seen = {}, catOut = [];
        function addCat(f) {
          if (!f || typeof f !== 'object') return;
          var k = String(f.key || f.url || f.name || '');
          if (!k || delC[k]) return;
          if (seen[k]) return;
          seen[k] = true;
          catOut.push(f);
        }
        lb.forEach(addCat);
        la.forEach(addCat);
        if (catOut.length) mergedCats[cat] = catOut;
      });
      out.files = mergedCats;
      if (Object.keys(delC).length) out._deletedFileKeys = Object.keys(delC);
      return out;
    }
    if (!Array.isArray(a.files) && !Array.isArray(b.files) && !Array.isArray(a._deletedFileKeys) && !Array.isArray(b._deletedFileKeys)) return out;
    var deleted = {};
    (a._deletedFileKeys || []).concat(b._deletedFileKeys || []).forEach(function (k) { if (k) deleted[String(k)] = 1; });
    var files = {}, noKey = [];
    function addFile(f) {
      if (!f || typeof f !== 'object') return;
      var k = String(f.key || '');
      if (!k) { noKey.push(f); return; }
      if (!deleted[k]) files[k] = f;
    }
    (b.files || []).forEach(addFile);
    (a.files || []).forEach(addFile);
    out.files = Object.keys(files).map(function (k) { return files[k]; }).concat(noKey);
    if (Object.keys(deleted).length) out._deletedFileKeys = Object.keys(deleted);
    return out;
  }
  function ptfMergeBusinessRecord(key, a, b, code) {
    var winner, authoritativeOfferReplay = false;
    var markerA = !!(a && (a._serverState || a._serverOpId));
    var markerB = !!(b && (b._serverState || b._serverOpId));
    if (key === 'ptf_crm_offers' && markerA !== markerB && ((markerA ? b : a) || {}).serverRegisteredAt) {
      /* ویرایش pending یک offer قدیمی نیز serverRegisteredAt قبلی را دارد؛ نسخهٔ
         clean سرور باید marker و فیلدهای پاسخ‌نامعلوم را کنار بزند. */
      winner = markerA ? b : a;
      authoritativeOfferReplay = true;
    } else if (key === 'ptf_crm_offers' && !!(a && a.serverRegisteredAt) !== !!(b && b.serverRegisteredAt)) {
      /* دو دستگاه/پاسخ گم‌شده: projection ثبت‌شدهٔ سرور باید عیناً بر نسخهٔ
         local sending/rejected همان شماره مقدم باشد. merge فیلدی marker محلی را
         دوباره روی canonical می‌نشاند و offer تأییدشده را pending جلوه می‌داد. */
      winner = (a && a.serverRegisteredAt) ? a : b;
      authoritativeOfferReplay = true;
    } else if (key === 'ptf_crm_rfqs' && String((a && a.wfUpdatedAtISO) || '') !== String((b && b.wfUpdatedAtISO) || '')) {
      /* workflow یک transition نسخه‌دار است؛ طول wfLog/کامل‌بودن رکورد نباید
         WF50 کهنه را بر اصلاح authoritative جدیدتر مقدم کند. */
      winner = String((b && b.wfUpdatedAtISO) || '') > String((a && a.wfUpdatedAtISO) || '') ? b : a;
    } else if (key === 'ptf_crm_packinglists' && !!(a && a.voided) !== !!(b && b.voided)) {
      /* v34.29.8 (PL-VOID-WINS — «پکینگ‌لیست‌ها را ابطال می‌کنم ولی همچنان هستند»):
         merge عمومی قبلی رکورد را با ts رشته‌ای انتخاب می‌کرد و ابطال هیچ ts را
         عوض نمی‌کرد → نسخهٔ ابطال‌نشدهٔ دستگاه دیگر همیشه می‌برد. ابطال سند تجاری
         حالت پایانی است (هم‌سنخ invoice/cheque در ptfFinanceVoidWins) — نسخهٔ
         ابطال‌شده برنده؛ تاریخ‌ها هر دو حفظ می‌شوند. */
      winner = (a && a.voided) ? a : b;
    } else winner = (typeof window.ptfFinanceVoidWins === 'function' && (key === 'ptf_crm_invoices' || key.indexOf('cheque') > -1))
      ? (window.ptfFinanceVoidWins(a, b) || ptfPreferRecord(a, b))
      : ptfPreferRecord(a, b);
    var loser = winner === a ? b : a;
    if (authoritativeOfferReplay) {
      var canonicalOffer = ptfMergePlainObject(winner, {});
      delete canonicalOffer._serverState; delete canonicalOffer._serverOpId; delete canonicalOffer._serverError;
      canonicalOffer.no = code;
      return canonicalOffer;
    }
    var out = ptfMergeAttachmentFields(ptfMergePlainObject(winner, loser), winner, loser);
    /* v34.39.56 (OFFER-STATUS-WF — گزارش کارفرما): رتبهٔ عمومی وضعیت
       (ptfStateRank: sent>revise>draft>lost) گذارهای «برگشتیِ» مشروع را خفه می‌کرد:
       کسی وضعیت را sent→revise یا sent→lost می‌کرد ولی نسخهٔ کهنهٔ sent در merge
       دستگاه دیگر می‌برد و تغییر در عمل برمی‌گشت — و wf درخواست هم دنبالش.
       از این نسخه هر گذار وضعیت مهر ISO (stUpdatedAtISO) دارد و فیلدهای وضعیت
       مستقل از برندهٔ کلی رکورد، LWW با همان مهر تصمیم گرفته می‌شوند. مهر خالی
       (رکورد میراثی) = قدیمی‌ترین؛ برابری/هر دو خالی = رفتار قبلی. */
    if (key === 'ptf_crm_offers') {
      var stTsA = String((a && a.stUpdatedAtISO) || ''), stTsB = String((b && b.stUpdatedAtISO) || '');
      if (stTsA !== stTsB) {
        var stSide = stTsB > stTsA ? b : a;
        ['st', 'tst', 'stAt', 'stBy', 'stByUser', 'stUpdatedAtISO', 'lostAt', 'wonAt', 'wonAtISO', 'wonBy', 'marginAtClose'].forEach(function (f) {
          if (stSide && stSide[f] !== undefined) out[f] = stSide[f]; else delete out[f];
        });
      }
    }
    /* v34.39.56: همان قاعده برای «وضعیت دستی» درخواست (st/waiting — کانبان و
       رهگیری سایت)؛ تا حالا مهر نداشت و در برابر wfUpdatedAtISO بازندهٔ همیشگی بود. */
    if (key === 'ptf_crm_rfqs') {
      var manTsA = String((a && a.stUpdatedAtISO) || ''), manTsB = String((b && b.stUpdatedAtISO) || '');
      if (manTsA !== manTsB) {
        var manSide = manTsB > manTsA ? b : a;
        ['st', 'waiting', 'stUpdatedAtISO'].forEach(function (f) {
          if (manSide && manSide[f] !== undefined) out[f] = manSide[f]; else delete out[f];
        });
      }
    }
    /* v34.39.19 (RFQ-ASSIGNEE-MERGE): ارجاع روی assignee/atISO مهر می‌خورد.
       merge عمومی با completeness ممکن است نسخهٔ بدون-assignee (کامل‌تر در فیلدهای
       دیگر) را برنده کند و مسئول را پاک کند. نسخهٔ تازه‌تر assignee برنده است. */
    if (key === 'ptf_crm_rfqs') {
      function asgTs(r) {
        r = r || {};
        var a = r.assignee;
        return String((a && (a.atISO || a.t)) || r.assigneeAtISO || '') || '';
      }
      function asgOk(r) {
        var a = r && r.assignee;
        if (!a) return false;
        if (typeof a === 'string') return !!String(a).trim();
        return !!(a.user || a.name || a.nm);
      }
      var aOk = asgOk(a), bOk = asgOk(b);
      if (aOk || bOk) {
        var pick = null;
        if (aOk && !bOk) pick = a;
        else if (bOk && !aOk) pick = b;
        else {
          var ta = asgTs(a), tb = asgTs(b);
          if (ta && tb) pick = (tb >= ta) ? b : a;
          else if (tb && !ta) pick = b;
          else if (ta && !tb) pick = a;
          else pick = asgOk(winner) ? winner : (aOk ? a : b);
        }
        if (pick && pick.assignee) {
          out.assignee = pick.assignee;
          if (pick.assigneeAtISO) out.assigneeAtISO = pick.assigneeAtISO;
          else if (pick.assignee && pick.assignee.atISO) out.assigneeAtISO = pick.assignee.atISO;
        }
      }
    }
    /* v34.29.8 (COST-EVENT-TOMB — گزارش کارفرما: «هزینه‌های مستقیم پرونده چندباره محاسبه
       می‌شوند و با حذف برمی‌گردند؛ هزینهٔ تنخواهِ پروندهٔ دیگر هم در این پرونده است»):
       costEvents تا حالا با ptfMergeArrayUnique (امضای کامل-JSON) اجتماع می‌شد —
       ① حذف هرگز ماندگار نمی‌شد؛ هر نسخهٔ کهنه (سرور/همکار) هزینهٔ حذف‌شده را در merge
       بعدی برمی‌گرداند. ② هر تفاوت جزئی بین دو نسخه (پاک‌سازی سرور، به‌روزرسانی
       زمان/ویرایشگر) امضای متفاوت = نسخهٔ دوم = تکرار. ③ رویداد یتیمِ تنخواه پس از
       انتقال لینک به پروندهٔ دیگر، با union برای همیشه می‌ماند.
       اکنون برای ptf_crm_deals: ٭ اجتماع tombstoneهای حذف (_costTomb: {cd: iso}) ٭
       ددوب بر اساس cd (نسخهٔ ویرایش‌شده/جدیدتر برنده) ٭ حذف موارد tombstoneشده.
       cd هزینه‌ها با genCode یکتاست؛ tomb روی cd برای همیشه امن است. */
    if (key === 'ptf_crm_deals') {
      var costTomb = {};
      [a, b].forEach(function (side) {
        var m = (side || {})._costTomb || {};
        Object.keys(m).forEach(function (cd) {
          var v = String(m[cd] || '');
          if (v && (!costTomb[cd] || v > costTomb[cd])) costTomb[cd] = v;
        });
      });
      if (Object.keys(costTomb).length) out._costTomb = costTomb;
      var ceSrc = Array.isArray(out.costEvents) ? out.costEvents : [];
      var ceSeen = {}, ceOut = [];
      ceSrc.forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        var cd = String(e.cd || '');
        if (!cd) { ceOut.push(e); return; } /* رویداد بدون cd (قدیمی) → دست‌نخورده */
        if (costTomb[cd]) return; /* حذف‌شده → حذف ماندگار */
        if (ceSeen[cd]) {
          /* تکرار هم‌کد: نسخهٔ با timestamp واقعیِ جدیدتر برنده است؛ در تساوی،
             نسخهٔ ویرایش‌شده (updatedT/updatedBy) برنده است (EVENT-DEDUP-TS). */
          if (ptfEventDedupNewer(e, ceSeen[cd])) {
            var idx = ceOut.indexOf(ceSeen[cd]);
            if (idx > -1) ceOut[idx] = e;
            ceSeen[cd] = e;
          }
          return;
        }
        ceSeen[cd] = e; ceOut.push(e);
      });
      out.costEvents = ceOut;

      /* v34.37.8 (QC-EVENT-TOMB, SHIP-EVENT-TOMB & DOCS-TOMB):
         جلوگیری قطعی از بازگشت رکوردهای حذف‌شدهٔ کنترل کیفیت، حمل/تحویل و اسناد متفرقه پس از رفرش یا sync */
      var qcTomb = {};
      [a, b].forEach(function (side) {
        var m = (side || {})._qcTomb || {};
        Object.keys(m).forEach(function (cd) {
          var v = String(m[cd] || '');
          if (v && (!qcTomb[cd] || v > qcTomb[cd])) qcTomb[cd] = v;
        });
      });
      if (Object.keys(qcTomb).length) out._qcTomb = qcTomb;
      var qcSrc = Array.isArray(out.qcEvents) ? out.qcEvents : [];
      var qcSeen = {}, qcOut = [];
      qcSrc.forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        var cd = String(e.cd || '');
        if (!cd) { qcOut.push(e); return; }
        if (qcTomb[cd]) return;
        if (qcSeen[cd]) {
          if (ptfEventDedupNewer(e, qcSeen[cd])) {
            var idx = qcOut.indexOf(qcSeen[cd]);
            if (idx > -1) qcOut[idx] = e;
            qcSeen[cd] = e;
          }
          return;
        }
        qcSeen[cd] = e; qcOut.push(e);
      });
      out.qcEvents = qcOut;

      var shipTomb = {};
      [a, b].forEach(function (side) {
        var m = (side || {})._shipTomb || {};
        Object.keys(m).forEach(function (cd) {
          var v = String(m[cd] || '');
          if (v && (!shipTomb[cd] || v > shipTomb[cd])) shipTomb[cd] = v;
        });
      });
      if (Object.keys(shipTomb).length) out._shipTomb = shipTomb;
      var shSrc = Array.isArray(out.shipEvents) ? out.shipEvents : [];
      var shSeen = {}, shOut = [];
      shSrc.forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        var cd = String(e.cd || '');
        if (!cd) { shOut.push(e); return; }
        if (shipTomb[cd]) return;
        if (shSeen[cd]) {
          if (ptfEventDedupNewer(e, shSeen[cd])) {
            var idx = shOut.indexOf(shSeen[cd]);
            if (idx > -1) shOut[idx] = e;
            shSeen[cd] = e;
          }
          return;
        }
        shSeen[cd] = e; shOut.push(e);
      });
      out.shipEvents = shOut;

      var docTomb = {};
      [a, b].forEach(function (side) {
        var m = (side || {})._docTomb || {};
        Object.keys(m).forEach(function (k) {
          var v = String(m[k] || '');
          if (v && (!docTomb[k] || v > docTomb[k])) docTomb[k] = v;
        });
      });
      if (Object.keys(docTomb).length) out._docTomb = docTomb;

      var delFileKeys = {};
      (a._deletedFileKeys || []).concat(b._deletedFileKeys || []).forEach(function (k) {
        if (k) delFileKeys[String(k)] = 1;
      });
      if (Object.keys(delFileKeys).length) out._deletedFileKeys = Object.keys(delFileKeys);

      var docSrc = Array.isArray(out.docs) ? out.docs : [];
      var docSeen = {}, docOut = [];
      docSrc.forEach(function (d) {
        if (!d || typeof d !== 'object') return;
        var dk = String(d.key || d._id || d.name || d.cd || '');
        if (!dk) { docOut.push(d); return; }
        if ((d.key && (docTomb[d.key] || delFileKeys[d.key])) || (d._id && docTomb[d._id]) || (d.cd && docTomb[d.cd])) return;
        if (docSeen[dk]) return;
        docSeen[dk] = d; docOut.push(d);
      });
      out.docs = docOut;
    }
    if (key === 'ptf_crm_offers') {
      var clean = ptfNormalizeOfferSnapshot(winner.items || []);
      out.items = clean.items; /* never union winner/loser offer lines */
      if (clean.removed || JSON.stringify(winner.items || []) !== JSON.stringify(loser.items || [])) {
        out._itemSyncConflict = { at: new Date().toISOString(), winnerTs: ptfRecTimestamp(winner), loserTs: ptfRecTimestamp(loser), duplicateLinesRemoved: clean.removed, policy: 'atomic-winner-snapshot-v31.8' };
      }
    }
    /* v34.38.3 (PRJ-COST-RESURRECTION): حذف هزینهٔ بایگانی (پسابایگانی/پرونده) باید در
       merge بین‌دستگاهی ماندگار بماند — هم‌سنخ COST-EVENT-TOMB برای پرونده‌های فروش:
       اجتماع _costTomb محلی/سروری + ددوب cd (نسخهٔ جدیدتر برنده) روی costEvents و
       postArchiveCosts. پیش از این حذف فقط از آرایهٔ همان دستگاه پاک می‌شد و نسخهٔ
       کهنهٔ دستگاه دیگر در merge بعدی هزینهٔ حذف‌شده را برمی‌گرداند. */
    if (key === 'ptf_crm_projects') {
      var pTomb = {};
      [a, b].forEach(function (side) {
        var m = (side || {})._costTomb || {};
        Object.keys(m).forEach(function (cd) {
          var v = String(m[cd] || '');
          if (v && (!pTomb[cd] || v > pTomb[cd])) pTomb[cd] = v;
        });
      });
      if (Object.keys(pTomb).length) out._costTomb = pTomb;
      ['costEvents', 'postArchiveCosts'].forEach(function (fname) {
        var src = Array.isArray(out[fname]) ? out[fname] : [];
        var seen = {}, kept = [];
        src.forEach(function (e) {
          if (!e || typeof e !== 'object') { kept.push(e); return; }
          var cd = String(e.cd || '');
          if (!cd) { kept.push(e); return; } /* رویداد بدون cd (قدیمی) → دست‌نخورده */
          if (pTomb[cd]) return; /* حذف‌شده → حذف ماندگار */
          if (seen[cd]) {
            if (ptfEventDedupNewer(e, seen[cd])) {
              var idx = kept.indexOf(seen[cd]);
              if (idx > -1) kept[idx] = e;
              seen[cd] = e;
            }
            return;
          }
          seen[cd] = e; kept.push(e);
        });
        out[fname] = kept;
      });
    }
    var idField = key === 'ptf_crm_offers' ? 'no' : 'cd';
    out[idField] = code;
    out._dupMerged = ptfMergeArrayUnique(out._dupMerged || [], [{ at: new Date().toISOString(), key: key, code: code, loserTs: ptfRecTimestamp(loser), reason: 'same-code-canonical-merge' }]).slice(-10);
    return out;
  }
  function ptfMergeByCodeCanonical(key, localStr, remoteStr) {
    try {
      var loc = JSON.parse(localStr || '[]'), rem = JSON.parse(remoteStr || '[]');
      if (!Array.isArray(loc) || !Array.isArray(rem)) return remoteStr;
      var by = {}, order = [], noId = [];
      function add(r) {
        if (!r || typeof r !== 'object') return;
        var code = ptfCodeIdentity(key, r);
        if (!code) { noId.push(r); return; }
        if (!by[code]) { by[code] = r; order.push(code); }
        else by[code] = ptfMergeBusinessRecord(key, by[code], r, code);
      }
      rem.forEach(add); loc.forEach(add);
      var out = order.map(function (c) { return by[c]; }).concat(noId);
      return window.ptfApplyDeletionTombstones ? window.ptfApplyDeletionTombstones(key, JSON.stringify(out)) : JSON.stringify(out);
    } catch (e) { return remoteStr; }
  }
  window.ptfCollapseDuplicateBusinessRecords = function (opts) {
    opts = opts || {};
    if (opts.confirm !== 'PTF-COLLAPSE-DUP') return { ok: false, why: 'confirmation' };
    var keys = opts.keys || ['ptf_crm_rfqs', 'ptf_crm_offers'];
    var result = { ok: true, fixed: [], unchanged: [] };
    keys.forEach(function (key) {
      try {
        var cur = rd(key) || '[]';
        var merged = ptfMergeByCodeCanonical(key, cur, '[]');
        var before = JSON.parse(cur || '[]'), after = JSON.parse(merged || '[]');
        if (after.length < before.length) {
          if (typeof setData === 'function') setData(key, after); else localStorage.setItem(key, JSON.stringify(after));
          result.fixed.push({ key: key, before: before.length, after: after.length, removed: before.length - after.length });
          try { if (typeof audit === 'function') audit('سیستم', 'پاکسازی رکوردهای تکراری هم‌کد ' + key + ': ' + before.length + ' → ' + after.length, key); } catch (eA) {}
        } else result.unchanged.push({ key: key, count: after.length });
      } catch (e) { result.unchanged.push({ key: key, error: String(e) }); }
    });
    return result;
  };

  // Sprint 104: Smart Array Merging for concurrent users (Manager & Sales Engineer)
  window.ptfSmartMerge = function (key, localStr, remoteStr, mergeOptions) {
    try {
      /* v31.7.11 BUG-AVATAR-001: عکس پروفایل حذف‌شده با رفرش برمی‌گشت.
         علت: ptf_crm_avatars آبجکت map است نه آرایه؛ مسیر عمومی merge برای
         غیرآرایه‌ها remoteStr (server-wins) برمی‌گرداند و حذف محلی گم می‌شد.
         راه‌حل: merge per-user با timestamp — هر ورودی {v,ts} جدیدتر برنده است؛
         tombstone {v:null} حذف را در تمام دستگاه‌ها ماندگار می‌کند. */
      if (key === 'ptf_crm_avatars') {
        try {
          var locA = JSON.parse(localStr || '{}');
          var remA = JSON.parse(remoteStr || '{}');
          if (Array.isArray(locA) || Array.isArray(remA) || typeof locA !== 'object' || typeof remA !== 'object') return remoteStr;
          function avTs(e) { return (e && typeof e === 'object' && e.ts) ? String(e.ts) : ''; }
          var outA = {};
          var allU = {};
          Object.keys(locA).forEach(function (u) { allU[u] = 1; });
          Object.keys(remA).forEach(function (u) { allU[u] = 1; });
          Object.keys(allU).forEach(function (u) {
            var lv = locA[u], rv = remA[u];
            var winner;
            if (lv === undefined) winner = rv;
            else if (rv === undefined) winner = lv;
            else winner = (avTs(lv) >= avTs(rv)) ? lv : rv; /* legacy رشته‌ای ts ندارد → نسخه‌دار برنده */
            /* tombstone قدیمی‌تر از ۳۰ روز پاک می‌شود تا map بی‌نهایت بزرگ نشود */
            if (winner && typeof winner === 'object' && winner.v == null) {
              try { if (winner.ts && (Date.now() - new Date(winner.ts).getTime()) > 30 * 864e5) return; } catch (eTs) {}
            }
            if (winner !== undefined) outA[u] = winner;
          });
          return JSON.stringify(outA);
        } catch (eAv) { return remoteStr; }
      }

      /* BUG-LETTER-SIG-SYNC-001: پروفایل امضا map کاربرهاست، نه آرایه.
         remote-wins عمومی می‌توانست امضای تازهٔ دسکتاپ را با نسخهٔ قدیمی/خالی
         موبایل جایگزین کند. هر پروفایل با updatedAtISO جداگانه ادغام می‌شود. */
      if (key === 'ptf_crm_sigprofiles') {
        try {
          var locS = JSON.parse(localStr || '{}'), remS = JSON.parse(remoteStr || '{}');
          if (Array.isArray(locS) || Array.isArray(remS) || !locS || !remS || typeof locS !== 'object' || typeof remS !== 'object') return remoteStr;
          var outS = {}, usersS = {};
          Object.keys(locS).forEach(function (u) { usersS[u] = 1; });
          Object.keys(remS).forEach(function (u) { usersS[u] = 1; });
          Object.keys(usersS).forEach(function (u) {
            var lv = locS[u], rv = remS[u];
            if (lv === undefined) outS[u] = rv;
            else if (rv === undefined) outS[u] = lv;
            else {
              var lt = String((lv && lv.updatedAtISO) || ''), rt = String((rv && rv.updatedAtISO) || '');
              /* دادهٔ نسخه‌دار بر legacy بی‌تاریخ مقدم است؛ در تساوی local حفظ می‌شود. */
              outS[u] = lt >= rt ? lv : rv;
            }
          });
          return JSON.stringify(outS);
        } catch (eSig) { return remoteStr; }
      }

      /* Sprint 283 + AUD-01 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
         fiscal lock/unlock is a state transition on one snapshot, not an ordinary
         display timestamp. A chairman unlock has lockStateAtISO; keep that transition
         through a per-key sync conflict so an older locked server copy cannot silently
         re-lock the year after a local unlock.
         نکته‌ی حیاتی: این بلوک باید پیش از چک عمومی «if (!Array.isArray(loc) ...)»
         بیاید، چون ptf_crm_supplier_finance یک OBJECT است نه آرایه — قبلاً این بلوک
         بعد از آن چک بود و همیشه Array.isArray(loc)===false باعث می‌شد بدون رسیدن به
         اینجا، remoteStr برگردانده شود (کد مرده — AUD-01: هر فاکتور/پرداخت/تعدیل محلی
         که هنوز sync نشده، در هر تعارضی به‌طور کامل و بی‌صدا از بین می‌رفت). */
      if (key === 'ptf_crm_fin_events') {
        try {
          var locE = JSON.parse(localStr || '[]'), remE = JSON.parse(remoteStr || '[]');
          var unionE = (typeof window.ptfFinanceUnionEvents === 'function')
            ? window.ptfFinanceUnionEvents(locE, remE)
            : (Array.isArray(locE) ? locE : []).concat(Array.isArray(remE) ? remE : []);
          return JSON.stringify(unionE);
        } catch (eEv) { return remoteStr; }
      }

      if (key === 'ptf_crm_bank_recon') {
        try {
          var locB = JSON.parse(localStr || '[]'), remB = JSON.parse(remoteStr || '[]');
          var byCd = {};
          function takeB(it) {
            if (!it || !it.cd) return;
            var prev = byCd[it.cd];
            if (!prev || String(it.t || '') >= String(prev.t || '')) byCd[it.cd] = it;
          }
          (Array.isArray(locB) ? locB : []).forEach(takeB);
          (Array.isArray(remB) ? remB : []).forEach(takeB);
          return JSON.stringify(Object.keys(byCd).map(function (k) { return byCd[k]; }));
        } catch (eB) { return remoteStr; }
      }

      if (key === 'ptf_crm_supplier_finance') {
        /* v34.38.19 (SF-INVOICE-REVERT — گزارش کارفرما: «فاکتور تأمین کم شد؛ ویرایش کردم درست شد ولی دوباره برگشت»):
           ریشه: در merge زیر، برندهٔ هر رکورد با مقایسهٔ رشته‌ای خامِ updatedAtISO (میلادی "2026-…")
           با t (شمسی "۱۴۰۵/…") انتخاب می‌شد. ارقام فارسی از نظر کد یونیکد از ارقام لاتین بزرگ‌ترند،
           پس نسخهٔ کهنهٔ فقط-t (با مقدار قدیمی/کم‌شده) همیشه برندهٔ merge می‌شد و مقدار قدیمی را
           دوباره به سرور push می‌کرد — ویرایش دستی لحظه‌ای درست دیده می‌شد و در sync بعدی برمی‌گشت. */
        function sfComparableTs(r) {
          r = r || {};
          /* v34.38.19 (SF-INVOICE-REVERT — سخت‌سازی): پیشوندِ رتبه تضمین می‌کند که در merge
             «زمانِ قابل‌اعتماد» همیشه برنده است: '2'=ISO میلادی یا شمسیِ تبدیل‌شده،
             '1'=رشتهٔ غیرقابل تبدیل (fallback)، '0'=بی‌زمان. بدون این ترتیب، رکوردِ
             بدونِ زمان ('Z') یا با تاریخِ غیرقابل تبدیل ('H') به‌اشتباه از رکوردِ ISO
             جدیدتر برنده می‌شد و همان ریشهٔ «ویرایش شد ولی برگشت» دوباره زنده می‌شد. */
          var iso = String(r.updatedAtISO || '');
          if (iso) return '2' + iso; /* ISO میلادی — مستقیم قابل مقایسه */
          var raw = String(r.updatedAt || r.t || r.date || r.iso || '');
          if (!raw) return '0'; /* بی‌زمان = کهنه‌ترین؛ هرگز برندهٔ merge نمی‌شود */
          var latin = raw.replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
                         .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
          var m = latin.match(/((?:13|14)\d{2})\/(\d{1,2})\/(\d{1,2})/);
          if (m && typeof ptfJToISO === 'function') {
            try {
              var jal = m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2);
              var conv = ptfJToISO(jal);
              if (conv) return '2' + conv + (latin.indexOf(jal) === 0 ? latin.slice(jal.length) : '');
            } catch (eJ) {}
          }
          return '1' + latin; /* fallback: رشتهٔ لاتین نرمال‌شده — میانهٔ ترتیب */
        }
        try {
          var locO = JSON.parse(localStr||'{}'); var remO = JSON.parse(remoteStr||'{}');
          if(typeof locO!=='object' || typeof remO!=='object' || Array.isArray(locO) || Array.isArray(remO)) return remoteStr;
          var merged={};
          var allKeys = {};
          Object.keys(locO).forEach(function(k){ allKeys[k]=1; });
          Object.keys(remO).forEach(function(k){ allKeys[k]=1; });
          Object.keys(allKeys).forEach(function(k){
            var lv=locO[k], rv=remO[k];
            if(!Array.isArray(lv) && !Array.isArray(rv)){
              merged[k]= rv!=null ? rv : lv;
            } else if(Array.isArray(lv) && Array.isArray(rv)){
              // merge by cd — P4: void wins; allocations/files union
              var mm={};
              rv.forEach(function(it){ if(it&&it.cd) mm[it.cd]=it; });
              lv.forEach(function(it){
                if(!it||!it.cd){ return; }
                if(!mm[it.cd]){
                  mm[it.cd]=it;
                } else {
                  var remoteRec=mm[it.cd];
                  var voidW = typeof window.ptfFinanceVoidWins === 'function' ? window.ptfFinanceVoidWins(it, remoteRec) : null;
                  var lt=sfComparableTs(it), rt=sfComparableTs(remoteRec);
                  var winner=voidW || (lt>=rt?it:remoteRec);
                  var loser=winner===it?remoteRec:it;
                  var rec=ptfMergeAttachmentFields(ptfObjClone(winner),winner,loser);
                  if (Array.isArray(it.allocations) || Array.isArray(remoteRec.allocations)) {
                    rec.allocations = ptfMergeArrayUnique(it.allocations || [], remoteRec.allocations || []);
                  }
                  if (voidW) { rec.status = voidW.status || 'void'; rec.st = voidW.st || rec.st; }
                  mm[it.cd]=rec;
                }
              });
              merged[k]=Object.values(mm);
            } else {
              merged[k]= Array.isArray(rv) ? rv : (Array.isArray(lv)? lv : (rv!=null?rv:lv));
            }
          });
          try {
            var evLoc = JSON.parse((typeof window.ptfBRead === 'function' ? window.ptfBRead('ptf_crm_fin_events') : null) || localStorage.getItem('ptf_crm_fin_events') || '[]');
            if (typeof window.ptfFinanceReplaySupplier === 'function') merged = window.ptfFinanceReplaySupplier(merged, evLoc);
          } catch (eRep) {}
          return JSON.stringify(merged);
        } catch(e){ return remoteStr; }
      }

      /* AUD-02 / AUD-03 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
         ptf_crm_invoices و ptf_crm_deals هرکدام یک رکورد با شناسه (cd) هستند که
         آرایه‌های تودرتوی حیاتی درون خودشان دارند (payments[]/pays[] برای فاکتور،
         costEvents[]/timeline[]/lossEvents[] برای پرونده‌ی فروش). merge عمومی زیر این
         خط، برای رکوردهای هم‌شناسه فقط «رکورد کامل جدیدتر» را نگه می‌دارد، نه این‌که
         دو آرایه‌ی تودرتو را ادغام کند — یعنی اگر دو کاربر هم‌زمان (مثلاً دو تحصیلدار)
         روی همان فاکتور دو وصولی مستقل ثبت کنند، یکی از دو وصولی در merge کاملاً و
         بی‌صدا گم می‌شود. راه‌حل: از همان مسیر canonical-merge موجود برای offers/rfqs
         استفاده شود که به‌ازای هر کد، رکورد برنده را انتخاب می‌کند اما فیلدهای آرایه‌ای
         (payments/pays/costEvents/timeline/lossEvents) را با ptfMergeArrayUnique واقعاً
         union می‌کند — نه جایگزین. */
       if (key === 'ptf_crm_rfqs' || key === 'ptf_crm_offers' || key === 'ptf_crm_invoices' || key === 'ptf_crm_deals' || key === 'ptf_crm_cheques_issued' || key === 'ptf_crm_cheques_received' || key === 'ptf_crm_cheque_books' || key === 'ptf_crm_petty' || key === 'ptf_crm_packinglists') return ptfMergeByCodeCanonical(key, localStr, remoteStr); /* v34.29.8: پکینگ‌لیست هم canonical — رکوردهای قدیمی cd ندارند و ptfCodeIdentity به no برمی‌گردد؛ merge رکورد برنده cd را backfill می‌کند */
      if (key === 'ptf_crm_opex' && typeof window.ptfOpexMergeSnapshots === 'function') return window.ptfOpexMergeSnapshots(localStr, remoteStr, !!(mergeOptions && mergeOptions.preferRemoteOpex));
      var loc = JSON.parse(localStr || '[]');
      var rem = JSON.parse(remoteStr || '[]');
      if (!Array.isArray(loc) || !Array.isArray(rem)) return remoteStr;

      /* v31.7.26 BUG-SYNC-OSC-001 (گزارش کارفرما: دفتر تلفن مدام زیاد/کم می‌شود):
         smsBookSyncAll در هر rebuild برای رکوردهای auto با genCode('PB') کد «تصادفی جدید» می‌ساخت؛
         دو دستگاه برای همان مخاطب دو cd متفاوت داشتند → merge با کلید cd هر دو را نگه می‌داشت
         (تکراری/رشد) و rebuild بعدی dedup می‌کرد (کاهش) → نوسان دائمی.
         رفع: هویت واقعی مخاطب شماره موبایل است — merge دفترچه با کلید mob. */
      if (key === 'ptf_crm_smsbook') {
        var bm = {};
        function bAdd(r) {
          if (!r || !r.mob) return;
          var k2 = String(r.mob);
          var ex = bm[k2];
          if (!ex) { bm[k2] = r; return; }
          /* دستی بر auto مقدم؛ سپس جدیدتر */
          var exManual = ex.src !== 'auto', rManual = r.src !== 'auto';
          if (rManual && !exManual) { bm[k2] = r; return; }
          if (!rManual && exManual) return;
          if (String(r.t || '') > String(ex.t || '')) bm[k2] = r;
        }
        rem.forEach(bAdd); loc.forEach(bAdd);
        return JSON.stringify(Object.keys(bm).map(function (k3) { return bm[k3]; }));
      }

      /* v31.7.10 BUG-NTF-002: وضعیت «خوانده‌شده» اعلان‌ها پس از sync برمی‌گشت.
         علت: ntfRead فقط readBy را تغییر می‌دهد و timestamp رکورد ثابت می‌ماند؛
         قاعده عمومی «newer wins» نسخه سرور (خوانده‌نشده) را برنده می‌کرد.
         راه‌حل: merge مخصوص اعلان‌ها — readBy اجتماع دو طرف، done/repeat حداکثری. */
      if (key === 'ptf_crm_notifs') {
        var nMap = {};
        rem.forEach(function (item) { if (item && item.cd) nMap[item.cd] = item; });
        loc.forEach(function (item) {
          if (!item || !item.cd) return;
          var ex = nMap[item.cd];
          if (!ex) { nMap[item.cd] = item; return; }
          var rb = {};
          (ex.readBy || []).concat(item.readBy || []).forEach(function (u) { if (u) rb[u] = 1; });
          ex.readBy = Object.keys(rb);
          ex.done = !!(ex.done || item.done);
          /* v34.38.24 (NOTIF-FRESH): پرچم بایگانی سنی هم اتحاد می‌شود — کارت بایگانی‌شده
             در دستگاه دیگر بدون پرچم ادغام و در prune بعدی زودهنگام حذف می‌شد. */
          if (item.ageArchived && !ex.ageArchived) { ex.ageArchived = 1; if (item.ageArchivedAt) ex.ageArchivedAt = item.ageArchivedAt; }
          if ((item.repeat || 1) > (ex.repeat || 1)) { ex.repeat = item.repeat; ex.lastT = item.lastT || ex.lastT; ex.lastISO = item.lastISO || ex.lastISO; }
        });
        var nOut = Object.keys(nMap).map(function (k2) { return nMap[k2]; });
        /* نسخه‌های قدیمی یا event-poll ممکن است برای یک ارجاع پایدار cd جدید
           ساخته باشند. در merge، referral با dkey یکسان باید یک کار بماند؛
           readBy/done اتحاد می‌شود و زمان ایجاد نخستین ارجاع حفظ می‌گردد. */
        var byTask = {}, nDedup = [];
        nOut.forEach(function (item) {
          var dk = String(item && item.dkey || '');
          var isReferral = item && item.kind === 'referral' && /^referral\|/.test(dk);
          if (!isReferral || !byTask[dk]) { if (isReferral) byTask[dk] = item; nDedup.push(item); return; }
          var keep = byTask[dk], rb2 = {};
          (keep.readBy || []).concat(item.readBy || []).forEach(function (u) { if (u) rb2[u] = 1; });
          keep.readBy = Object.keys(rb2); keep.done = !!(keep.done || item.done);
          if (item.ageArchived && !keep.ageArchived) { keep.ageArchived = 1; if (item.ageArchivedAt) keep.ageArchivedAt = item.ageArchivedAt; } /* v34.38.24 */
          if (String(item.iso || '') && (!keep.iso || String(item.iso) < String(keep.iso))) { keep.t = item.t; keep.iso = item.iso; }
        });
        nDedup.sort(function (a, b) { return String(b.iso || '').localeCompare(String(a.iso || '')); });
        return JSON.stringify(nDedup);
      }

      if (key === 'ptf_crm_fiscal_snapshots') {
        var fiscalMap = {};
        rem.forEach(function (item) { if (item && item.cd) fiscalMap[item.cd] = item; });
        loc.forEach(function (item) {
          if (!item || !item.cd) return;
          var old = fiscalMap[item.cd];
          if (!old) { fiscalMap[item.cd] = item; return; }
          var lState = item.lockStateAtISO || item.unlockedAtISO || item.updatedAtISO || '';
          var rState = old.lockStateAtISO || old.unlockedAtISO || old.updatedAtISO || '';
          if ((lState && !rState) || (lState && rState && lState > rState)) fiscalMap[item.cd] = item;
        });
        return JSON.stringify(Object.keys(fiscalMap).map(function (k) { return fiscalMap[k]; }));
      }
      
      var idFields = ['cd', 'no', 'id', 'code'];
      var idF = null;
      if (loc.length > 0) {
        for (var i=0; i<idFields.length; i++) { if (loc[0][idFields[i]]) { idF = idFields[i]; break; } }
      }
      if (!idF && rem.length > 0) {
        for (var j=0; j<idFields.length; j++) { if (rem[0][idFields[j]]) { idF = idFields[j]; break; } }
      }
      if (!idF) return remoteStr; // Fallback if not an array of objects with ID
      
      var map = {};
      /* v31.7.26 BUG-SYNC-OSC-001: رکورد بدون فیلد شناسه (legacy/واردشده با فیلد متفاوت)
         قبلاً در merge بی‌صدا حذف می‌شد → «کم شدن خودکار» تامین‌کنندگان/مشتریان؛ و چون
         دستگاه دیگر هنوز داشت و push می‌کرد دوباره برمی‌گشت → نوسان. اکنون این رکوردها
         با امضای JSON یکتا حفظ می‌شوند. */
      var noId = [], noIdSig = {};
      function keepNoId(item) {
        try { var g = JSON.stringify(item); if (!noIdSig[g]) { noIdSig[g] = 1; noId.push(item); } } catch (eN) {}
      }
      rem.forEach(function (item) { if (item && !item[idF]) keepNoId(item); });
      loc.forEach(function (item) { if (item && !item[idF]) keepNoId(item); });
      rem.forEach(function (item) { if (item[idF]) map[item[idF]] = item; });
      loc.forEach(function (item) {
        if (!item[idF]) return;
        if (!map[item[idF]]) {
          // Added locally by this user, preserve it!
          map[item[idF]] = item;
        } else {
          // Exists in both, pick the one with newer timestamp if available, else local
          /* v34.39.12 (CONTACT-STALE-PARTIAL-WIPE): مشتریان/تامین‌کنندگان historically
             iso/ts/t/date ندارند (updatedAtISO سرور + crAtISO کلاینت). مقایسهٔ قبلی
             هر دو را خالی می‌دید و همیشه remote برنده می‌شد → ویرایش محلیِ dirty
             در pull/conflict بی‌صدا دور ریخته می‌شد. حالا updatedAtISO/updatedAt/
             crAtISO هم در مقایسه هستند؛ و برای cust/sup اگر تماس‌ها اختلاف دارند
             اتحاد سطح-تماس اعمال می‌شود (نه LWW کور). */
          var lTs = item.updatedAtISO || item.updatedAt || item.iso || item.ts || item.t || item.date || item.crAtISO || item.crAt || '';
          var rTs = map[item[idF]].updatedAtISO || map[item[idF]].updatedAt || map[item[idF]].iso || map[item[idF]].ts || map[item[idF]].t || map[item[idF]].date || map[item[idF]].crAtISO || map[item[idF]].crAt || '';
          var remoteRec = map[item[idF]];
          var pickLocal = (lTs && rTs) ? (String(lTs) > String(rTs)) : (lTs && !rTs);
          var winner = pickLocal ? item : remoteRec;
          if ((key === 'ptf_crm_customers' || key === 'ptf_crm_suppliers') &&
              typeof window.ptfMergeCustContactsFromLive === 'function') {
            try {
              /* اتحاد دوطرفهٔ تماس: برندهٔ فیلدهای غیرتماسی = timestamp؛ تماس = union */
              var baseWin = JSON.parse(JSON.stringify(winner));
              var other = pickLocal ? remoteRec : item;
              window.ptfMergeCustContactsFromLive(baseWin, other);
              winner = baseWin;
            } catch (eM) {}
          }
          map[item[idF]] = winner;
        }
      });
      
      var out = Object.values(map).concat(noId);
      return window.ptfApplyDeletionTombstones ? window.ptfApplyDeletionTombstones(key, JSON.stringify(out)) : JSON.stringify(out);
    } catch (e) { return remoteStr; }
  };
