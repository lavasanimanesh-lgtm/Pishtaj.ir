/* =====================================================================
   PTF CRM — Sprint 58
   US-122: نقش‌ها و سطوح دسترسی (RBAC)
   US-123: مرکز اعلانات و کارتابل
   ===================================================================== */

/* ============ تعریف نقش‌ها و ماتریس دسترسی ============ */
var ROLES = {
  /* v14.9 (US-383 — دستور کارفرما): ① دستیار (ai) برای همه نقش‌ها باز شد
     ② مدیرعامل و مدیر بازرگانی دسترسی کامل هم‌سطح رییس هیات مدیره گرفتند (panels:*، users، finance)
     Phase 2 / Step 4 (ر.ک: crm/DESIGN-OFFICIAL-UNOFFICIAL-SEPARATION-PHASE2.md):
     ledgerScope مشخص می‌کند این نقش کدام دفتر را می‌بیند:
       'all'      → هر دو دفتر رسمی و غیررسمی (نقش‌های ارشد؛ collector هم چون به
                    پنل recv دسترسی دارد و رفتار قبلی‌اش دیدن همه‌ی فاکتورها بود)
       'official' → فقط دفتر رسمی (حسابدار — دقیقاً همان رفتار قبلی، فقط اکنون صریح است)
       'none'     → این نقش اصلاً به پنل‌های دارای فاکتور (inv/recv/petty) دسترسی
                    ندارد (sales/buyer) — مقدار فقط برای مستندسازی صریح است، رفتار
                    واقعی هرگز از این طریق بررسی نمی‌شود چون پنل‌شان اصلاً باز نیست */
  admin:      { lb: 'ادمین (مدیر کل سیستم)',  users: true,  panels: '*',                                                              buyPrice: true,  sellPrice: true,  finance: true,  ledgerScope: 'all'      },
  chairman:   { lb: 'رییس هیات مدیره',         users: true,  panels: '*',                                                              buyPrice: true,  sellPrice: true,  finance: true,  ledgerScope: 'all'      },
  ceo:        { lb: 'مدیرعامل',                users: true,  panels: '*',                                                              buyPrice: true,  sellPrice: true,  finance: true,  ledgerScope: 'all'      },
  commercial: { lb: 'مدیر بازرگانی',           users: true,  panels: '*',                                                              buyPrice: true,  sellPrice: true,  finance: true,  ledgerScope: 'all'      },
  sales:      { lb: 'کارشناس فروش',            users: false, panels: ['dash','rfq','cust','leads','rem','prod','surplus','off','cart','inqs','deals','ai'],      buyPrice: false, sellPrice: true,  finance: false, ledgerScope: 'none'     },
  buyer:      { lb: 'کارشناس خرید',            users: false, panels: ['dash','sup','prod','surplus','rem','buyq','cart','ai'],                    buyPrice: true,  sellPrice: false, finance: false, ledgerScope: 'none'     },
  accountant: { lb: 'حسابدار',                 users: false, panels: ['inv','recv','petty','chqprint','cart','ai','taxret'],          buyPrice: false, sellPrice: false, finance: false, ledgerScope: 'official' },
  collector:  { lb: 'تحصیلدار',                users: false, panels: ['recv','cart','ai'],                                             buyPrice: false, sellPrice: false, finance: false, ledgerScope: 'all'      }
};
// نقش‌های ارشد (تایید/ارجاع/ثبت قیمت فروش)
var SENIOR_ROLES = ['admin', 'chairman', 'ceo', 'commercial'];

/* ═══ v34.39.51 (ROLE-CAP-EXT): زیرساخت توسعهٔ نقش‌ها در آینده
   بدون تغییر ماتریس ROLES. هر نقش جدید با اضافه‌کردن یک entry در ptfRoleCaps
   تعریف می‌شود — نیازی به تغییر در perms.js، petty.js، offers.js و... نیست.
   مثال نقش آینده:
     ptfRoleCaps['salesSenior'] = {
       lb: 'کارشناس ارشد فروش',
       baseRole: 'sales',              // ارث‌بری از sales
       extraPanels: ['fin'],           // پنل‌های اضافه
       canApprove: true,               // قابلیت‌های ویژه
       maxDealValue: 1000000000,       // سقف معامله
       seeAllOffers: false             // فقط مال خود را ببیند
     };
   استفاده: ptfRoleCapsCheck(username, 'canApprove')
   ═══ */
var ptfRoleCaps = {};
window.ptfRegisterRoleCap = function (roleId, caps) { ptfRoleCaps[roleId] = Object.assign({}, ptfRoleCaps[roleId] || {}, caps || {}); };
window.ptfRoleCapsCheck = function (username, cap) {
  try {
    var u = (getData('ptf_crm_users') || []).filter(function (x) { return x.username === username; })[0];
    if (!u) return false;
    var roleId = u.roleId || u.role || 'sales';
    /* اول caps مستقیم نقش */
    var direct = (ptfRoleCaps[roleId] || {})[cap];
    if (direct !== undefined) return direct;
    /* بعد ارث‌بری از baseRole */
    var base = (ptfRoleCaps[roleId] || {}).baseRole;
    if (base && ptfRoleCaps[base]) {
      var inherited = ptfRoleCaps[base][cap];
      if (inherited !== undefined) return inherited;
    }
    return false;
  } catch (e) { return false; }
};

/* ═══ v34.8.43 (R5/T4-1b — SESSION-OUT-OF-LS): نشست بدون توکن در localStorage ═══
   توکن از v34.8.28 علاوه بر هدر، به‌صورت کوکی HttpOnly (ptf_token) هم صادر می‌شود و
   سرور در نبود هدر X-CRM-Token از همان کوکی می‌پذیرد (auth_get_header_token). از این
   نسخه مخزن JS توکن = sessionStorage (فقط همین تب)؛ کوکیِ HttpOnly کانال مشترک تب‌هاست.
   - ptfAuthToken(): توکن + مهاجرت یک‌بارهٔ LS→SS (سپس حذف از LS)
   - ptfAuthCookieOk(): نشانگر غیرمحرمِ حضور کوکی (ptf_token_flag=1 — بدون توکن)
   - ptfAuthOk(): توکن SS یا نشانگر کوکی — مبنای گیت‌های «نشست داریم؟»
   - ptfAuthSessionRestore(): تبِ تازه نشست را با کوکی از role_verify بازسازی می‌کند. */
var PTF_AUTH_KEYS = ['ptf_crm_token', 'ptf_crm_token_role', 'ptf_crm_session'];
/* v34.8.48 (COOKIE-ONLY-MODE): اگر هر دو مخزن SS/LS مسدود باشند (webview داخل
   پیام‌رسان‌ها/پنجرهٔ خصوصی/sait-data مسدود/سهمیهٔ پر)، نشست و توکن در حافظهٔ
   همین تب نگه داشته می‌شوند تا ورود با کوکی HttpOnly همچنان کار کند — قرارداد
   v34.8.43: «نبود توکن JS ≠ نبود نشست». عمر داده = عمر همین صفحه/تب. */
var PTF_SESS_MEM = { token: '', role: '', session: null };
function ptfSessMemWarnOnce(msg) {
  try {
    if (typeof window === 'undefined' || window._ptfSessMemWarned) return;
    window._ptfSessMemWarned = true;
    if (typeof ptfToast === 'function') ptfToast(msg, 'warn');
  } catch (e) {}
}
function ptfAuthMigrate() {
  try {
    for (var _ak = 0; _ak < PTF_AUTH_KEYS.length; _ak++) {
      var _k = PTF_AUTH_KEYS[_ak], _v = null;
      try { _v = localStorage.getItem(_k); } catch (eL) {}
      if (_v === null) continue;
      /* v34.8.50 (PHANTOM-STORAGE): قبلاً حتی اگر نوشتن SS می‌انداخت/نگه نمی‌داشت،
         کلید LS پاک می‌شد و توکن برای همیشه گم می‌شد. اکنون LS فقط وقتی حذف می‌شود
         که SS مقدار را واقعاً نگه داشته باشد (خواندن-باز). */
      try {
        if (sessionStorage.getItem(_k) !== null) { try { localStorage.removeItem(_k); } catch (eR2) {} continue; }
        sessionStorage.setItem(_k, _v);
        if (sessionStorage.getItem(_k) !== _v) continue; /* SS فانتوم — LS را نگه دار */
        try { localStorage.removeItem(_k); } catch (eR) {}
      } catch (eS) { continue; }
    }
  } catch (e) {}
}
function ptfAuthToken() {
  try {
    var t = sessionStorage.getItem('ptf_crm_token');
    if (t) return t;
    var l = null;
    try { l = localStorage.getItem('ptf_crm_token'); } catch (eL2) {} /* خوانش مستقیم LS — عمداً (خودِ ptfAuthToken؛ گارد بازگشتی ممنوع) */
    if (l) { ptfAuthMigrate(); return l; }
  } catch (e) {}
  if (PTF_SESS_MEM.token) return PTF_SESS_MEM.token; /* v34.8.48 (COOKIE-ONLY-MODE) */
  return '';
}
function ptfAuthCookieOk() {
  try { return /(?:^|;\s*)ptf_token_flag=1(?:;|$)/.test(document.cookie); } catch (e) { return false; }
}
function ptfAuthOk() { return !!ptfAuthToken() || ptfAuthCookieOk(); }
function ptfAuthHeaders(json) {
  var h = json ? { 'Content-Type': 'application/json' } : {};
  try { var t = ptfAuthToken(); if (t) h['X-CRM-Token'] = t; } catch (e) {}
  return h;
}
function ptfAuthSession() {
  try { var sS = JSON.parse(sessionStorage.getItem('ptf_crm_session')) || null; if (sS && sS.user) return sS; } catch (eS2) {}
  try { var sL = JSON.parse(localStorage.getItem('ptf_crm_session')) || null; if (sL && sL.user) return sL; } catch (eL3) {}
  if (PTF_SESS_MEM.session && PTF_SESS_MEM.session.user) return PTF_SESS_MEM.session; /* v34.8.48 (COOKIE-ONLY-MODE) */
  return {};
}
function ptfAuthSessionStore(sess) {
  var raw = JSON.stringify(sess || {});
  /* v34.8.47 (HOTFIX-SESS-STORM): اگر نوشتن SS بیندازد (مرورگر خصوصی/مسدود)،
     نشست در LS می‌ماند تا ورود کاربر بی‌نتیجه نماند و حلقهٔ بازسازی نشست
     (توفان role_verify) شکل نگیرد. ptfAuthSession/ptfAuthToken هر دو LS را
     به‌عنوان fallback می‌خوانند. v34.8.48: اگر LS هم مسدود بود → حافظهٔ تب. */
  try {
    sessionStorage.setItem('ptf_crm_session', raw);
    if (sessionStorage.getItem('ptf_crm_session') !== raw) throw new Error('phantom'); /* v34.8.50 */
    try { localStorage.removeItem('ptf_crm_session'); } catch (eL4) {}
    return;
  } catch (eS3) {}
  try {
    localStorage.setItem('ptf_crm_session', raw);
    if (localStorage.getItem('ptf_crm_session') !== raw) throw new Error('phantom'); /* v34.8.50 */
    ptfSessMemWarnOnce('⚠️ مرورگر شما اجازهٔ ذخیرهٔ نشست (sessionStorage) نمی‌دهد — نشست در localStorage نگه داشته شد. اگر در پنجرهٔ خصوصی هستید، از پنجرهٔ عادی استفاده کنید.');
    return;
  } catch (eL5) {}
  PTF_SESS_MEM.session = sess || null; /* v34.8.48 (COOKIE-ONLY-MODE): آخرین fallback — حافظهٔ همین تب */
  ptfSessMemWarnOnce('⚠️ مرورگر شما اجازهٔ ذخیرهٔ نشست (sessionStorage/localStorage) نمی‌دهد — نشست فقط تا بسته‌شدن همین صفحه در حافظه می‌ماند. برای تجربهٔ کامل، از مرورگر عادی (نه خصوصی/داخل پیام‌رسان) استفاده کنید.');
}
function ptfAuthLoginWrite(token, role, sess) {
  /* v34.8.50 (PHANTOM-STORAGE): بعضی مرورگرها/افزونه‌ها setItem را بی‌خطا می‌پذیرند اما
     مقدار را نگه نمی‌دارند (خواندن بلافاصله null). تصمیم SS/LS/حافظه فقط با
     خواندن-بازِ مقدار واقعی، نه صرفِ نبودِ exception. */
  var _ssOk = true;
  try {
    sessionStorage.setItem('ptf_crm_token', String(token || ''));
    if (sessionStorage.getItem('ptf_crm_token') !== String(token || '')) throw new Error('phantom');
    if (role) sessionStorage.setItem('ptf_crm_token_role', String(role));
  } catch (e1) { _ssOk = false; }
  if (_ssOk) {
    try { for (var _lk = 0; _lk < PTF_AUTH_KEYS.length; _lk++) localStorage.removeItem(PTF_AUTH_KEYS[_lk]); } catch (e3) {}
  } else {
    /* v34.8.47: SS در دسترس نیست — توکن در LS می‌ماند (خوانش LS در ptfAuthToken
       مجاز است)؛ هرگز کلیدهای fallback را پاک نکن (وگرنه کاربر بی‌نشست می‌شود).
       v34.8.48: اگر LS هم مسدود بود → حافظهٔ تب (توکن + نقش). */
    var _lsOk = true;
    try {
      localStorage.setItem('ptf_crm_token', String(token || ''));
      if (localStorage.getItem('ptf_crm_token') !== String(token || '')) throw new Error('phantom');
      if (role) localStorage.setItem('ptf_crm_token_role', String(role));
    } catch (eL1) { _lsOk = false; }
    if (!_lsOk) { PTF_SESS_MEM.token = String(token || ''); PTF_SESS_MEM.role = String(role || ''); }
    ptfSessMemWarnOnce('⚠️ ذخیرهٔ نشست در sessionStorage ممکن نیست — از ' + (_lsOk ? 'localStorage' : 'حافظهٔ همین صفحه') + ' استفاده شد.');
  }
  ptfAuthSessionStore(sess || {});
}
function ptfAuthClear() {
  try {
    for (var _ck = 0; _ck < PTF_AUTH_KEYS.length; _ck++) {
      try { sessionStorage.removeItem(PTF_AUTH_KEYS[_ck]); } catch (eS4) {}
      try { localStorage.removeItem(PTF_AUTH_KEYS[_ck]); } catch (eL5) {}
    }
  } catch (e) {}
}
function ptfAuthSessionRestore(cb) {
  try {
    fetch('../api/crm.php?action=role_verify', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok && d.user) {
          ptfAuthSessionStore({ user: d.user, name: d.name || d.user, role: d.role || 'sales', roleId: d.role || 'sales' });
          if (cb) cb(true);
        } else if (cb) cb(false);
      })
      .catch(function () { if (cb) cb(false); });
  } catch (e) { if (cb) cb(false); }
}

/* v34.7.26 (S3/F2-D — نشت بین‌مشتری): یافتن پیشنهاد با شماره باید شمارهٔ ناتهی بخواهد.
   الگوی قبلی `x.no === offerNo` وقتی هر دو undefined/'' بودند صادق می‌شد و اولین
   پیشنهاد بی‌شماره (متعلق به هر مشتری دیگری) انتخاب می‌شد؛ از روی همان، buyerCd و
   حتی advance خوانده و روی فاکتور اعمال می‌شد.
   مرجع: ASSESSMENT-SALESFILE-3ISSUES-2026-08-17.md §۳ مسیر D */
function curSession() {
  /* v34.8.43 (R5/T4-1b): نشست ابتدا از sessionStorage (خارج از سهمیه/پایش LS)؛
     fallback صرفاً برای تب‌های بازِ قبل از ارتقا (تا رفرش بعدی). */
  try { var sS = JSON.parse(sessionStorage.getItem('ptf_crm_session')) || null; if (sS && sS.user) return sS; } catch (eS) {}
  try { return JSON.parse(localStorage.getItem('ptf_crm_session')) || {}; } catch (e) { return {}; }
}
function curRole() {
  var s = curSession();
  if (s.user === 'admin') return 'admin';
  /* نشست‌های قدیمی فقط role داشتند؛ افتادن خاموش به sales باعث می‌شد ابزارهای
     اصلاح مجاز در production پنهان شوند، در حالی که نشست تازه staging roleId داشت. */
  var id = String(s.roleId || s.role || '').toLowerCase().trim();
  return id && ROLES[id] ? id : 'sales';
}
function roleDef() { return ROLES[curRole()] || ROLES.sales; }
function isSenior() { return SENIOR_ROLES.indexOf(curRole()) > -1; }
/* Phase 2 / Step 4: تابع عمومی جایگزین شرط‌های هاردکد پراکنده در
   renderInvoices/renderReceivables (rbac.js) و customer-finance.js.
   ledgerKind: 'official' | 'unofficial' — آیا نقش فعلی اجازه‌ی دیدن این دفتر را دارد؟
   رفتار قبلی (فقط accountant از unofficial محروم بود) کاملاً حفظ می‌شود؛
   نقش‌های 'none' هم به‌طور طبیعی هر دو نوع را نمی‌بینند چون پنل مالی/فاکتور ندارند. */
function ptfCanSeeLedger(ledgerKind) {
  var scope = (roleDef() || {}).ledgerScope || 'all';
  if (scope === 'all') return true;
  if (scope === 'none') return false;
  /* scope === 'official' */
  return ledgerKind !== 'unofficial';
}
function canPanel(id) {
  /* v34.39.80 (MAIL-PANEL): پنل ایمیل شرکت — مجوز واقعی سمت سرور در
     api/mail.php با roles فایل mail-config.php کنترل می‌شود و mail.js
     دکمه را برای نقش‌های غیرمجاز پنهان می‌کند؛ اینجا همه مجاز به تلاش‌اند
     تا deep-link هم برای نقش‌هایی که سرور اجازه داده کار کند. */
  if (id === 'mail') return true;
  var r = roleDef();
  if (r.panels === '*') return true;
  return r.panels.indexOf(id) > -1;
}

/* ============ رد پا (Audit Trail — AC5) ============ */

window.ptfPruneSystemLogs = function () {
  try {
    var logs = getData('ptf_crm_audit');
    if (logs.length > 1000) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_audit', logs.slice(0, 1000), { reason: 'w4' }); else setData('ptf_crm_audit', logs.slice(0, 1000));
    var q = getData('ptf_crm_sendqueue');
    if (q.length > 300) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_sendqueue', q.slice(0, 300), { reason: 'w4' }); else setData('ptf_crm_sendqueue', q.slice(0, 300));
    var nf = getData('ptf_crm_notifs');
    if (nf.length > 500) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', nf.slice(0, 500), { reason: 'w2' }); else setData('ptf_crm_notifs', nf.slice(0, 500));
  } catch (ePrune) {}
};

/* v33.4.1 (بازنگری استاندارد اعلانات — دستور کارفرما): اعلانات «اطلاعی» (غیرمهم —
   ر.ک ntfIsImportant) با استانداردهای CRM معروف باید خودمحوشونده باشند: حتی اگر
   دیده/خوانده نشوند، بعد از یک بازه‌ی کوتاه کلاً حذف می‌شوند تا کارتابل/روزمن شلوغ نشود.
   اعلانات «مهم» (ارجاع، سررسید چک، یادآور واقعی — ر.ک ntfIsImportant) هرگز با گذر زمان
   خودکار حذف نمی‌شوند؛ فقط با «خواندم» یا با تکمیل رویداد پشتیبان (چک/یادآور) از دید
   کاربر مخفی می‌شوند (رفتار موجود renderCartable). این تابع صرفاً رکوردهای «اطلاعی»
   قدیمی‌تر از NTF_INFO_TTL_DAYS روز را از داده حذف می‌کند — بدون اثر روی اعلانات مهم. */
var NTF_INFO_TTL_DAYS = 2;
/* ═══ v34.38.24 (NOTIF-FRESH — سیاست سنی؛ دستور کارفرما ۱۴۰۵/۰۶: «اعلانات مهم و
   به‌روز دیده شوند و با گزینهٔ خواندم از بین بروند») — جایگزینِ «مهم هرگز با گذر
   زمان حذف نمی‌شود» از v33.4.1 برای کارت‌های کهنه:
   ① کارتِ مهمِ خوانده‌نشدهٔ قدیمی‌تر از NTF_STALE_ARCHIVE_DAYS روز → done+ageArchived
      (از نمای پیش‌فرض کارتابل خارج؛ زیر «نمایش انجام‌شده‌ها» دیده می‌شود؛ سازنده‌ها
      دیگر با همان dkey صریح زنده‌اش نمی‌کنند — ریشهٔ «کارهای بسیار قدیمی»).
   ② کارتِ مهمِ خوانده‌شدهٔ قدیمی‌تر از NTF_READ_DELETE_DAYS روز → سخت حذف.
   ③ بایگانیِ سنی قدیمی‌تر از NTF_ARCHIVED_DELETE_DAYS روز (از لحظهٔ بایگانی) → سخت حذف.
   منبعِ واقعیِ کسب‌وکار (چک/یادآور/پرونده/فاکتور) هرگز دست نمی‌خورد — فقط کارتِ
   اعلان پیر می‌شود. حذف‌ها تک‌رکوردی از ntfCommitRemoval (بدون شکاف MAX_OPS). ═══ */
var NTF_STALE_ARCHIVE_DAYS = 30;
var NTF_READ_DELETE_DAYS = 60;
var NTF_ARCHIVED_DELETE_DAYS = 90;
function ntfAgeDays(isoLike) {
  try {
    var iso = String(isoLike || '');
    if (!iso) return -1;
    var ms = Date.parse(iso);
    if (isNaN(ms) && typeof window.ptfJToISO === 'function') {
      var j = window.ptfJToISO(iso);
      if (j) ms = Date.parse(String(j));
    }
    if (isNaN(ms)) return -1;
    return (Date.now() - ms) / 86400000;
  } catch (eAge) { return -1; }
}
window.ptfPruneStaleNotifs = function () {
  try {
    var notifs = getData('ptf_crm_notifs');
    if (!notifs.length) return 0;
    var kept = [], agedArchived = 0, agedDeleted = 0;
    notifs.forEach(function (n) {
      if (!n) return;
      if (n.kind === 'co_expiry' || n.kind === 'referral_info') return;
      var isAction = (typeof ntfNeedsAction === 'function' ? ntfNeedsAction(n) : !!n.actionable) || !!(n.done && n.ageArchived);
      if (!isAction) return; /* خبرهای اطلاعی و doneهای معمولی — مثل قبل از داده حذف می‌شوند */
      if (n.done) {
        /* ③ بایگانیِ سنی: تا NTF_ARCHIVED_DELETE_DAYS روز از لحظهٔ بایگانی نگه داشته می‌شود */
        var archAge = ntfAgeDays(n.ageArchivedAt || n.iso || n.lastISO);
        if (archAge >= 0 && archAge > NTF_ARCHIVED_DELETE_DAYS) { agedDeleted++; return; }
        kept.push(n);
        return;
      }
      var age = ntfAgeDays(n.iso || n.lastISO || n.t);
      if ((n.readBy || []).length > 0) {
        /* ② خوانده‌شدهٔ کهنه → سخت حذف (مدتهاست از دید همه بیرون بوده) */
        if (age >= 0 && age > NTF_READ_DELETE_DAYS) { agedDeleted++; return; }
        kept.push(n);
        return;
      }
      /* ① خوانده‌نشدهٔ کهنه → بایگانی سنی (جهش درجا؛ commit پایین) */
      if (age >= 0 && age > NTF_STALE_ARCHIVE_DAYS) {
        n.done = true; n.ageArchived = 1; n.ageArchivedAt = new Date().toISOString();
        agedArchived++;
      }
      kept.push(n);
    });
    var removed = notifs.length - kept.length;
    if (removed) ntfCommitRemoval(notifs, kept);
    if (agedArchived) {
      /* فیلدهای تازهٔ done/ageArchived باید به سرور هم برسند (upsert از مسیر فرمان؛
         خودِ روتر silentWrite محلی را هم انجام می‌دهد) */
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', kept, { reason: 'w2' });
      else setData('ptf_crm_notifs', kept);
      try { audit('اعلانات', '🗄 بایگانی سنی: ' + agedArchived + ' اعلانِ اقدام‌دارِ قدیمی‌تر از ' + NTF_STALE_ARCHIVE_DAYS + ' روز از کارتابل بایگانی شد' + (agedDeleted ? ' و ' + agedDeleted + ' مورد کهنهٔ خوانده‌شده/بایگانی‌شده حذف شد' : ''), 'PRUNE'); } catch (eAuP) {}
      try { updateCartBadge(); } catch (eBgP) {}
      try { if (typeof updateInboxBadge === 'function') updateInboxBadge(); } catch (eBgP2) {}
    }
    return removed;
  } catch (ePruneN) { return 0; }
};

/* v34.38.6 (DEAL-DUE-SETTLED): حذف کارت‌های اعلان باید از مسیر فرمانِ تک‌رکوردی
   (ptfEntityDelete) برود نه SaveCollection کل مجموعه. ریشهٔ نشانهٔ ۱/۲ (بند MAX_OPS):
   حذفِ انبوه (>۴۰) در روتر به legacyFallback('too-many-ops') می‌خورد و چون notifs
   یک union-key است، legacy-push فقط union می‌کند و هیچ‌چیز را روی سرور حذف نمی‌کند —
   کارت‌ها با رفرش برمی‌گشتند. حالا هر حذف یک فرمان مستقل است (سقفی ندارد). */
function ntfCommitRemoval(notifs, kept) {
  try {
    var keptCds = {};
    kept.forEach(function (n) { if (n && n.cd) keptCds[n.cd] = 1; });
    var removedCds = [];
    notifs.forEach(function (n) { if (n && n.cd && !keptCds[n.cd]) removedCds.push(n.cd); });
    if (!removedCds.length) return 0;
    try { if (typeof window.ptfSilentWrite === 'function') window.ptfSilentWrite('ptf_crm_notifs', JSON.stringify(kept)); } catch (eSW) {}
    var cmdOn = window.PTF_ENTITY_CMD_ENABLED && window.PTF_ENTITY_CMD_ENABLED['ptf_crm_notifs'] && typeof window.ptfEntityDelete === 'function';
    if (cmdOn) {
      removedCds.forEach(function (cd) {
        try { window.ptfEntityDelete('ptf_crm_notifs', cd, { reason: 'w2', cb: function () {} }); } catch (eD) {}
      });
    } else if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', kept, { reason: 'w2' });
    else setData('ptf_crm_notifs', kept);
    try { updateCartBadge(); } catch (eB) {}
    try { if (typeof updateInboxBadge === 'function') updateInboxBadge(); } catch (eB2) {}
    return removedCds.length;
  } catch (eNC) { return 0; }
}

function audit(module, action, ref) {
  if (Math.random() < 0.1) ptfPruneSystemLogs();
  var logs = getData('ptf_crm_audit');
  logs.unshift({ t: faDateTime(), user: curSession().name || '?', role: roleDef().lb, m: module, a: action, ref: ref || '' });
  if (logs.length > 1000) logs = logs.slice(0, 1000);
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_audit', logs, { reason: 'w4' }); else setData('ptf_crm_audit', logs);
}

/* ============ US-123: اعلانات ============ */
// notify({toRoles:['accountant'], toUsers:[], title, body, kind, channels:['cart','sms','email'], link, refCd, tier})
function notify(opt) {
  window._ptfNotifySuppressed = false; /* v31.7.15 BUG-BOT-SPAM-001: مصرف‌کننده‌های پایین‌دستی (بات تلگرام) باید از dedup باخبر شوند */
  opt = opt || {};
  if (NTF_ACTION_KINDS.indexOf(opt.kind || '') > -1) opt.actionable = true;
  /* v34.5.5: خبر اطلاعی وارد کارتابل نمی‌شود — فقط کار نیازمند اقدام ذخیره می‌شود. */
  if (!ntfNeedsAction(opt)) {
    window._ptfNotifySuppressed = true;
    return null;
  }
  try { ptfPruneStaleNotifs(); } catch (ePr0) {}
  var notifs = getData('ptf_crm_notifs');
  /* v31.7.10 BUG-NTF-001: ضدتکرار اعلان — اگر همین اعلان (عنوان+متن+گیرندگان) هنوز
     توسط هیچ‌کس خوانده نشده، رکورد جدید ساخته نمی‌شود؛ فقط شمارنده تکرار و زمان
     آخرین وقوع به‌روز می‌شود تا کارتابل از اعلان‌های یکسان انباشته نشود. */
  var dkey = opt.dkey || (String(opt.title || '') + '|' + String(opt.body || '') + '|' +
    (opt.toRoles || []).join(',') + '|' + (opt.toUsers || []).join(','));
  for (var di = 0; di < notifs.length; di++) {
    var dn = notifs[di];
    if (!dn || dn.done) {
      /* v34.38.24 (NOTIF-FRESH): کارتِ بایگانی‌شدهٔ سنی (done+ageArchived) با dkey صریح
         نباید با شلیک دوبارهٔ سازنده زنده شود — همان منبع، همان هویت پایدار. وقتی منبع
         واقعاً حل شود (چک پاس/یادآور انجام/پرونده بسته)، resolver کارت را سخت حذف می‌کند
         و dkey آزاد می‌شود؛ شلیک بعدیِ واقعی کارت تازه می‌سازد. */
      if (dn && dn.done && dn.ageArchived && opt.dkey && String(dn.dkey || '') === String(dkey)) {
        window._ptfNotifySuppressed = true;
        return dn.cd;
      }
      continue;
    }
    var dnk = dn.dkey || (String(dn.title || '') + '|' + String(dn.body || '') + '|' +
      (dn.toRoles || []).join(',') + '|' + (dn.toUsers || []).join(','));
    /* ارجاع یک task پایدار است، نه خبر تازه. حتی اگر کاربر آن را خوانده باشد
       یا poll/event پس از refresh دوباره اجرا شود، dkey یکسان نباید کارت تازه
       با تاریخ امروز بسازد و readBy را دور بزند. اعلان‌های دوره‌ای دیگر فقط تا
       زمان خوانده‌نشدن همان رفتار تکرار قبلی را حفظ می‌کنند. */
    var persistentTask = (opt.kind === 'referral' && /^referral\|/.test(String(dkey)));
    /* v34.38.24 (NOTIF-FRESH — دستور کارفرما: «با گزینهٔ خواندم از بین بروند»):
       dkey صریح = هویت پایدارِ یک کار (chq-due/quota/mgmt-report/rfq-due/rem-due/...).
       شلیک دوبارهٔ سازنده هرگز نباید کارتِ خوانده‌شده را با cd تازه و readBy خالی
       جایگزین کند — ریشهٔ «خواندم فایده ندارد؛ همان اعلان قدیمی برمی‌گردد» (حلقهٔ
       روزانهٔ chq-due و اخطارهای سهمیه/گزارش مدیریتی). کارت موجود — خوانده یا
       نخوانده — بازاستفاده و محتوایش تازه می‌شود. dkey خودکار (عنوان‌محور) همان
       قرارداد v31.7.10 (تستر۱۸۵) را حفظ می‌کند: وقوعِ تازه پس از خواندن = کارت تازه. */
    var stickyDkey = persistentTask || !!opt.dkey;
    if (dnk === dkey && ((dn.readBy || []).length === 0 || stickyDkey)) {
      dn.repeat = (dn.repeat || 1) + 1;
      dn.lastT = faDateTime(); dn.lastISO = new Date().toISOString();
      /* v33.4.1: اگر dkey صریح داده شده (مثلاً یادآور روزانه چک با شمارش روز تغییرپذیر)،
         عنوان/متن/لینک/refCd کارت موجود هم به‌روز می‌شود تا کاربر آخرین وضعیت را ببیند
         نه یک کارت بایگانی‌شده با متن قدیمی؛ برای dkey خودکار (بر پایه‌ی عنوان) تغییری
         لازم نیست چون عنوان از قبل یکسان است. */
      if (opt.dkey) {
        dn.title = opt.title; dn.body = opt.body || ''; dn.link = opt.link || dn.link;
        if (opt.refCd) dn.refCd = opt.refCd;
      }
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', notifs, { reason: 'w2' }); else setData('ptf_crm_notifs', notifs);
      updateCartBadge();
      window._ptfNotifySuppressed = true; /* v31.7.15: تکرار — کانال‌های خارجی نفرستند */
      return dn.cd;
    }
  }
  var rec = {
    cd: genCode('NTF'), t: faDateTime(), iso: new Date().toISOString(),
    from: curSession().name || 'سیستم', fromRole: roleDef().lb,
    toRoles: opt.toRoles || [], toUsers: opt.toUsers || [],
    title: opt.title, body: opt.body || '', kind: opt.kind || 'info',
    channels: opt.channels || ['cart'], link: opt.link || null,
    readBy: [], actionable: !!opt.actionable, done: false, dkey: dkey, repeat: 1,
    tier: opt.tier || null, /* v33.4.1: override صریح دسته‌بندی مهم/اطلاعی (ر.ک ntfIsImportant) */
    refCd: opt.refCd || null, /* v33.4.1: کد رکورد منبع (مثلاً چک/نامه) — با حل‌شدن آن رویداد، اعلان کاملاً حذف می‌شود (ر.ک ntfResolveByRef) */
    remCd: opt.remCd || null, /* v33.4.1: کد یادآور منبع */
    taskType: opt.taskType || null /* قرارداد تکمیل خودکار ارجاعات */
  };
  notifs.unshift(rec);
  if (notifs.length > 1000) notifs = notifs.slice(0, 1000);
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', notifs, { reason: 'w2' }); else setData('ptf_crm_notifs', notifs);
  // کانال‌های خارجی → صف ارسال (پیامک/ایمیل — نیازمند کلید API سمت سرور)
  var q = getData('ptf_crm_sendqueue');
  ['sms', 'email'].forEach(function (ch) {
    if (rec.channels.indexOf(ch) > -1) {
      q.unshift({ cd: genCode('SND'), ch: ch, ntf: rec.cd, title: rec.title, toRoles: rec.toRoles, toUsers: rec.toUsers, st: 'queued', t: rec.t });
    }
  });
  if (q.length > 300) q = q.slice(0, 300);
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_sendqueue', q, { reason: 'w4' }); else setData('ptf_crm_sendqueue', q);
  audit('اعلانات', 'ارسال اعلان: ' + rec.title + ' → ' + (rec.toRoles.map(function(r){ return ROLES[r] ? ROLES[r].lb : r; }).join('، ') || rec.toUsers.join('، ')) + ' [' + rec.channels.join('+') + ']', rec.cd);
  updateCartBadge();
  return rec.cd;
}

function myNotifs() {
  var me = curSession();
  var myRole = curRole();
  return getData('ptf_crm_notifs').filter(function (n) {
    return (n.toRoles || []).indexOf(myRole) > -1 || (n.toUsers || []).indexOf(me.user) > -1 ||
           ((n.toRoles || []).length === 0 && (n.toUsers || []).length === 0);
  });
}

function updateCartBadge() {
  var me = curSession().user;
  /* badge فقط «کاری که اقدام من می‌خواهد» را می‌شمارد، نه خبرهای عمومی/تاریخی. */
  var unread = myNotifs().filter(function (n) { return ntfNeedsAction(n) && (n.readBy || []).indexOf(me) < 0; }).length;
  var b = document.getElementById('ctBadge');
  if (b) { b.textContent = unread; b.style.display = unread ? '' : 'none'; }
}

/* ---- کارتابل ---- */
function buildCartable() {
  /* MOB-034: کارتابل از toolbar عمومی .sb2 جداست. در موبایل، checkbox و actionها
     فضای مستقل دارند تا زیر هم نیفتند یا به iconهای مبهم 44px تبدیل نشوند. */
  return '<div class="ph cartable-head"><h3>🗂 کارتابل من</h3>' +
    '<div class="cartable-toolbar">' +
      '<label class="cartable-toggle" for="ctAll"><input type="checkbox" id="ctAll" onchange="renderCartable()"><span>نمایش انجام‌شده‌ها</span></label>' +
      '<div class="cartable-quick-actions" id="cartableQuickActions">' +
        '<button class="bt bt-o cartable-action cartable-read-all" type="button" title="علامت‌گذاری همه به‌عنوان خوانده‌شده" aria-label="علامت‌گذاری همه به‌عنوان خوانده‌شده" onclick="ntfReadAll()"><span class="cartable-action-icon" aria-hidden="true">✓✓</span><span class="cartable-action-label">خواندم همه</span></button>' +
        '<button class="bt bt-o cartable-action cartable-preferences" type="button" title="ترجیحات اعلان" aria-label="ترجیحات اعلان" onclick="showNotifPrefs()"><span class="cartable-action-icon" aria-hidden="true">⚙️</span><span class="cartable-action-label">ترجیحات اعلان</span></button>' +
      '</div>' +
    '</div></div>' +
    '<p style="margin:0 16px 10px;font-size:12px;color:#64748b">فقط کارهایی که اقدام شما لازم است اینجا می‌آیند. خبرهای ثبت/تایید/مختومه وارد کارتابل نمی‌شوند.</p>' +
    '<div id="ctWrap"></div>';
}

/* v31.7.10 BUG-NTF-003 / v33.4.1 (بازنگری استاندارد اعلانات — دستور کارفرما):
   تفکیک اعلان «مهم» (پایدار تا اقدام کاربر یا تکمیل رویداد پشتیبان — هرگز با گذر
   زمان محو نمی‌شود) از «اطلاعی» (خودمحوشونده — ر.ک ptfPruneStaleNotifs).
   مهم = ارجاعات به شخص معین، سررسید چک، یادآورهای دستی واقعی کاربر (remCd)،
   و رویدادهای مالی/سیستمی حیاتی. بقیه (هشدارهای خودکار تکرارشونده مثل انقضای
   پیش‌فاکتور/مهلت درخواست/تحویل تعهدی، وضعیت‌های عمومی و...) اطلاعی‌اند —
   این‌ها از قبل به‌صورت زنده در «☀️ روز من» (myday.js) هم دیده می‌شوند. */
/* v34.5.5: فقط کار نیازمند اقدام. kindهای زیر حتی اگر caller فراموش کند
   actionable بگذارد، کارتابل می‌شوند. بقیه (system/warn/info/buyq/payment…) خبرند. */
var NTF_ACTION_KINDS = ['inv_ref', 'contact_req', 'sign_req', 'sign_no', 'referral', 'reminder', 'cheque', 'management_action', 'management_report', 'petty_period', 'qc_ncr', 'delivery_next', 'data_risk', 'site_req']; /* v34.29.6: site_req = درخواست/ثبت‌نام سایت — کارت اقدام یک‌باره با سپر dkey */
var NTF_IMPORTANT_KINDS = NTF_ACTION_KINDS;
function ntfNeedsAction(n) {
  if (!n || n.done) return false;
  if (n.tier === 'info') return false;
  if (n.tier === 'action' || n.tier === 'important') return true;
  if (n.actionable) return true;
  if (NTF_ACTION_KINDS.indexOf(n.kind || '') > -1) return true;
  if (n.kind === 'reminder' && n.remCd) return true;
  return false;
}
function ntfIsImportant(n) { return ntfNeedsAction(n); }

function ntfCard(n, me) {
  var unread = (n.readBy || []).indexOf(me) < 0;
  var imp = ntfIsImportant(n);
  var rep = (n.repeat || 1) > 1 ? ' <span style="background:#fef3c7;color:#92400e;border-radius:10px;padding:1px 7px;font-size:11px">×' + n.repeat + ' تکرار — آخرین: ' + escP(n.lastT || n.t) + '</span>' : '';
  return '<div style="background:' + (unread ? (imp ? '#fef2f2' : '#fff8f5') : '#fff') + ';border:1px solid var(--brd);border-right:4px solid ' + (unread ? (imp ? '#dc2626' : 'var(--pri)') : '#cbd5e1') + ';border-radius:12px;padding:10px 12px;margin-bottom:8px">' +
    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">' +
    '<div style="font-size:13px">' + (imp ? '<span style="color:#dc2626;font-size:11px;font-weight:bold">● اقدام</span> ' : '') + '<b>' + escP(n.title) + '</b>' + rep +
    '<div style="font-size:11.5px;color:#64748b;margin-top:2px">' + escP(n.t) + ' — از: ' + escP(n.from) + ' (' + escP(n.fromRole) + ')' +
    (n.channels.length > 1 ? ' | کانال‌ها: ' + n.channels.join('، ') : '') + '</div>' +
    (n.body ? '<div style="font-size:12px;color:#475569;margin-top:4px">' + escP(n.body) + '</div>' : '') + '</div>' +
    '<div style="display:flex;gap:5px">' +
    (unread ? '<button class="bt bt-o" style="padding:4px 10px;font-size:12px" onclick="ntfRead(\'' + n.cd + '\')">✓ خواندم</button>' : '') +
    (n.link && n.link.panel ? '<button class="bt" style="padding:4px 10px;font-size:12px" onclick="ntfGo(\'' + n.cd + '\')">↗ برو</button>' : '') +
    '</div></div></div>';
}

function renderCartable() {
  var el = document.getElementById('ctWrap');
  if (!el) return;
  /* v34.38.24 (NOTIF-FRESH): سیاست سنی هنگام بازکردن کارتابل هم اعمال شود تا کاربر
     همیشه فهرست «مهم و به‌روز» را ببیند (prune بی‌اثر هیچ نوشتی ندارد). با
     STALE-BOOT-GUARD — پیش از قطعِ snapshot، روی کش کهنه اجرا نمی‌شود. */
  try {
    if (typeof window.ptfPruneStaleNotifs === 'function' &&
        (typeof window.ptfSyncPullNow !== 'function' || window._ptfSyncBootstrapped)) window.ptfPruneStaleNotifs();
  } catch (ePruneR) {}
  var me = curSession().user;
  var showAll = (document.getElementById('ctAll') || {}).checked;
  var list = myNotifs().filter(function (n) {
    if (!ntfNeedsAction(n) && !n.done) return false;
    return showAll || ((n.readBy || []).indexOf(me) < 0 && !n.done);
  });
  var openList = list.filter(function (n) { return !n.done && (n.readBy || []).indexOf(me) < 0; });
  var doneList = list.filter(function (n) { return n.done || (n.readBy || []).indexOf(me) > -1; });
  var h = '';
  if (openList.length) {
    h += '<div style="font-size:12.5px;font-weight:bold;color:#dc2626;margin:2px 0 8px">🔴 اقدام لازم (' + openList.length + ')</div>';
    openList.forEach(function (n) { h += ntfCard(n, me); });
  }
  if (showAll && doneList.length) {
    /* v34.38.24 (NOTIF-FRESH): بایگانیِ سنی شفاف باشد — کاربر بداند کارت‌های قدیمی کجا رفته‌اند */
    var archN = doneList.filter(function (n) { return n.ageArchived; }).length;
    h += '<div style="font-size:12.5px;font-weight:bold;color:#64748b;margin:14px 0 8px">✅ انجام‌شده / خوانده‌شده (' + doneList.length + ')' +
      (archN ? ' <span style="font-weight:normal;color:#94a3b8">— شامل ' + archN + ' مورد بایگانیِ خودکارِ قدیمی (بیش از ' + NTF_STALE_ARCHIVE_DAYS + ' روز)</span>' : '') + '</div>';
    doneList.forEach(function (n) { h += ntfCard(n, me); });
  }
  el.innerHTML = h || '<div style="text-align:center;color:#94a3b8;padding:24px">اقدام بازی ندارید</div>';
  updateCartBadge();
}

/* v31.7.10: خواندم همه — فقط اعلان‌های قابل مشاهده کاربر فعلی */
function ntfReadAll() {
  var me = curSession().user;
  var mine = {};
  myNotifs().forEach(function (n) { mine[n.cd] = 1; });
  var notifs = getData('ptf_crm_notifs');
  var cnt = 0;
  notifs.forEach(function (n) {
    if (mine[n.cd] && (n.readBy || []).indexOf(me) < 0) { n.readBy = n.readBy || []; n.readBy.push(me); cnt++; }
  });
  if (cnt) { if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', notifs, { reason: 'w2' }); else setData('ptf_crm_notifs', notifs); if (typeof ptfToast === 'function') ptfToast('✓ ' + cnt + ' اعلان خوانده‌شده علامت خورد', 'ok'); }
  renderCartable();
}

function ntfRead(cd) {
  var me = curSession().user;
  var notifs = getData('ptf_crm_notifs');
  notifs.forEach(function (n) { if (n.cd === cd && (n.readBy || []).indexOf(me) < 0) { n.readBy = n.readBy || []; n.readBy.push(me); } });
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', notifs, { reason: 'w2' }); else setData('ptf_crm_notifs', notifs);
  renderCartable();
}

/* v33.4.1 (بازنگری استاندارد اعلانات — دستور کارفرما): وقتی رویداد پشتیبان یک اعلان
   «مهم» به‌طور کامل حل شد (مثلاً چک پاس/باطل شد، یادآور انجام شد)، اعلان مرتبط برای
   همه‌ی گیرندگان (نه فقط کاربر جاری) کاملاً حذف می‌شود — چون دیگر برای هیچ‌کس موضوعیت
   ندارد. این با «خواندم» (per-user) متفاوت است. صدا زده می‌شود از: chClear/chDel/void
   (cheques.js با refCd=چک.cd) و remDone/remDel (leads.js، bridge.js با refCd=یادآور.cd). */
window.ntfResolveByRef = function (refCd) {
  if (!refCd) return 0;
  var notifs = getData('ptf_crm_notifs');
  var kept = notifs.filter(function (n) { return !(n && (n.refCd === refCd || n.remCd === refCd)); });
  var removed = notifs.length - kept.length;
  if (removed) ntfCommitRemoval(notifs, kept);
  return removed;
};

/* v34.38.6 (DEAL-DUE-SETTLED): بستن کارت بر اساس کلید پایدار dkey — برای کارت‌های
   خودکارِ بدون remCd/refCd (rfq-due/deal-due) که باید هنگام بسته‌شدن منبع حذف شوند. */
window.ntfResolveByDkey = function (dkey) {
  if (!dkey) return 0;
  var notifs = getData('ptf_crm_notifs');
  var kept = notifs.filter(function (n) { return !(n && String(n.dkey || '') === String(dkey)); });
  var removed = notifs.length - kept.length;
  if (removed) ntfCommitRemoval(notifs, kept);
  return removed;
};

/* ثبت CO برای همان درخواست، ارجاع «صدور پیشنهاد مالی» را برای همیشه می‌بندد.
   برای رکوردهای قدیمی هم title بررسی می‌شود تا کارتابل‌های قبلی پاک شوند. */
window.ptfResolveRfqReferral = function (inqNo, taskType) {
  if (!inqNo || !taskType) return 0;
  var legacyText = taskType === 'create_offer' ? /صدور پیشنهاد مالی/ : taskType === 'create_technical_offer' ? /صدور پیشنهاد فنی/ : taskType === 'create_supplier_rfq' ? /استعلام قیمت از تامین‌کننده/ : /بررسی و اظهارنظر/;
  var notifs = getData('ptf_crm_notifs');
  var kept = notifs.filter(function (n) {
    if (!n || n.refCd !== inqNo || (n.kind !== 'referral' && n.kind !== 'referral_info')) return true;
    return !(n.taskType === taskType || (!n.taskType && legacyText.test(String(n.title || ''))));
  });
  var removed = notifs.length - kept.length;
  /* v34.38.24: حذف از مسیر ntfCommitRemoval (تک‌رکوردی + tombstone) — SaveCollection
     کل‌مجموعه در حذفِ بیش از MAX_OPS رکورد به legacyFallback('too-many-ops') می‌افتاد
     و چون notifs کلید اتحاد است، legacy-push روی سرور هیچ‌چیز را حذف نمی‌کرد
     (همان شکاف MAX_OPS که v34.38.6 برای ntfResolveByRef/ByDkey بست).
     گارد typeof برای evalهای standalone (تسترهای قدیمی) — در scope فایل همیشه هست. */
  if (removed) {
    if (typeof ntfCommitRemoval === 'function') ntfCommitRemoval(notifs, kept);
    else { if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', kept, { reason: 'w2' }); else setData('ptf_crm_notifs', kept); try { updateCartBadge(); } catch (e1) {} try { if (typeof updateInboxBadge === 'function') updateInboxBadge(); } catch (e2) {} }
  }
  return removed;
};
/* سازگاری با فراخوان قدیمی CO */
window.ptfResolveOfferReferral = function (inqNo) { return window.ptfResolveRfqReferral(inqNo, 'create_offer'); };


function ntfGo(cd) {
  var n = getData('ptf_crm_notifs').filter(function (x) { return x.cd === cd; })[0];
  if (!n || !n.link) return;
  ntfRead(cd);
  goPanelByName(n.link.panel);
}

/* ---- ترجیحات اعلان هر کاربر (AC3) ---- */
var NOTIF_EVENTS = [
  { id: 'offer_ready', lb: 'آماده شدن پیشنهاد (TO/CO)' },
  { id: 'inv_ref',     lb: 'ارجاع پیش‌فاکتور برای فاکتور' },
  { id: 'payment',     lb: 'ثبت وصولی / تسویه' },
  { id: 'lead',        lb: 'رویدادهای لید و پیگیری' }
];
function showNotifPrefs() {
  var me = curSession().user;
  var prefs = JSON.parse(localStorage.getItem('ptf_crm_prefs_' + me) || '{}');
  var rows = NOTIF_EVENTS.map(function (e) {
    var p = prefs[e.id] || {};
    return '<tr><td style="text-align:right">' + e.lb + '</td>' +
      '<td>✅ همیشه</td>' +
      '<td><input type="checkbox" data-ev="' + e.id + '" data-ch="sms"' + (p.sms ? ' checked' : '') + '></td>' +
      '<td><input type="checkbox" data-ev="' + e.id + '" data-ch="email"' + (p.email ? ' checked' : '') + '></td></tr>';
  }).join('');
  var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:520px">' +
    '<h3>⚙️ ترجیحات دریافت اعلان</h3>' +
    '<p style="font-size:12px;color:#64748b">کارتابل فقط کارهای اقدام‌دار را نشان می‌دهد. کانال پیامک/ایمیل برای همان رویدادهاست (نیازمند پیکربندی سرور).</p>' +
    '<div class="tb2"><table><thead><tr><th>رویداد</th><th>کارتابل</th><th>پیامک</th><th>ایمیل</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
    '<button class="bt" onclick="saveNotifPrefs()">ذخیره</button></div></div></div>';
  document.getElementById('panels').insertAdjacentHTML('beforeend', html);
}
function saveNotifPrefs() {
  var me = curSession().user;
  var prefs = {};
  document.querySelectorAll('input[data-ev]').forEach(function (i) {
    var ev = i.getAttribute('data-ev'), ch = i.getAttribute('data-ch');
    prefs[ev] = prefs[ev] || {};
    prefs[ev][ch] = i.checked;
  });
  localStorage.setItem('ptf_crm_prefs_' + me, JSON.stringify(prefs));
  hideModal();
  addLog('ترجیحات اعلان ذخیره شد');
}

/* ============ US-122: مدیریت کاربران با نقش‌های جدید (AC1) ============ */
/* v14.5 (US-368 — دستور کارفرما): نقش‌های اصلی سازمان فقط یک‌بار قابل ایجادند */
var UNIQUE_ROLES = ['chairman', 'ceo', 'commercial'];
window.ptfRoleHolder = function (rl) {
  if (UNIQUE_ROLES.indexOf(rl) < 0) return null;
  var u = getData('ptf_crm_users').filter(function (x) { return x.roleId === rl; })[0];
  return u || null;
};
function showUserModal2() {
  if (!roleDef().users) { alert('فقط ادمین و رییس هیات مدیره می‌توانند کاربر تعریف کنند'); return; }
  var roleOpts = Object.keys(ROLES).filter(function (r) { return r !== 'admin'; }).map(function (r) {
    /* v14.5 (US-368): نقش یکتای اشغال‌شده غیرفعال + نام دارنده فعلی */
    var holder = (typeof ptfRoleHolder === 'function') ? ptfRoleHolder(r) : null;
    if (holder) return '<option value="' + r + '" disabled>' + ROLES[r].lb + ' — اشغال‌شده توسط ' + escP(holder.name) + '</option>';
    return '<option value="' + r + '">' + ROLES[r].lb + '</option>';
  }).join('');
  var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:540px">' +
    '<h3>👤 کاربر جدید</h3>' +
    '<div class="fr"><div class="fld"><label>نام و نام خانوادگی *</label><input type="text" id="nU2Nm"></div>' +
    '<div class="fld"><label>نقش *</label><select id="nU2Rl">' + roleOpts + '</select></div></div>' +
    '<div class="fr"><div class="fld"><label>نام کاربری *</label><input type="text" id="nU2Lg" style="direction:ltr"></div>' +
    '<div class="fld"><label>رمز عبور * (حداقل ۶)</label><input type="password" id="nU2Pw"></div></div>' +
    '<div class="fr"><div class="fld"><label>موبایل * (برای پیامک)</label><input type="text" id="nU2Mob" placeholder="0912xxxxxxx" style="direction:ltr"></div>' +
    '<div class="fld"><label>ایمیل * (برای اعلان)</label><input type="email" id="nU2Ml" style="direction:ltr"></div></div>' +
    '<div class="fr"><div class="fld"><label>اختصاری انگلیسی * (Contact Person روی اسناد TO/CO)</label><input type="text" id="nU2En" placeholder="Mr. Lavasani / Ms. Karimi" style="direction:ltr"></div><div class="fld"></div></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
    '<button class="bt" onclick="saveUser2()">تعریف کاربر</button></div></div></div>';
  document.getElementById('panels').insertAdjacentHTML('beforeend', html);
}

function saveUser2() {
  var nm = document.getElementById('nU2Nm').value.trim();
  var u = document.getElementById('nU2Lg').value.trim().toLowerCase();
  var p = document.getElementById('nU2Pw').value.trim();
  var mob = document.getElementById('nU2Mob').value.trim();
  var ml = document.getElementById('nU2Ml').value.trim();
  var nmEn = (document.getElementById('nU2En') || { value: '' }).value.trim();
  var rl = document.getElementById('nU2Rl').value;
  if (!nm || !u || !p) { alert('نام، نام کاربری و رمز الزامی است'); return; }
  if (!nmEn) { alert('اختصاری انگلیسی الزامی است (روی اسناد TO/CO به‌عنوان Contact Person درج می‌شود)'); return; }
  if (!mob || !ml) { alert('موبایل و ایمیل الزامی است (پایه اعلانات پیامکی/ایمیلی)'); return; }
  if (p.length < 6) { alert('رمز حداقل ۶ کاراکتر'); return; }
  if (u === 'admin') { alert('admin رزرو است'); return; }
  var users = getData('ptf_crm_users');
  for (var i = 0; i < users.length; i++) if (users[i].username === u) { alert('نام کاربری تکراری'); return; }
  /* v14.5 (US-368): سد دوم — نقش یکتای اشغال‌شده حتی اگر دراپ‌داون دور زده شود */
  var _holder = (typeof ptfRoleHolder === 'function') ? ptfRoleHolder(rl) : null;
  if (_holder) {
    alert('⛔ نقش «' + ROLES[rl].lb + '» فقط یک‌بار قابل ایجاد است.\nدارنده فعلی: ' + _holder.name + ' (' + _holder.username + ')\n\nبرای تغییر، ابتدا کاربر فعلی حذف/غیرفعال شود.');
    return;
  }
  sha256Hex(p).then(function (ph) {
    users.push({ username: u, passhash: ph, name: nm, nameEn: nmEn, role: ROLES[rl].lb, roleId: rl, mobile: mob, email: ml, createdFa: faDate(), createdBy: curSession().name });
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_users', users, { reason: 'w4' }); else setData('ptf_crm_users', users);
    var fd = new FormData();
    fd.append('username', u);
    fd.append('password', p);
    fd.append('name', nm);
    fd.append('nameEn', nmEn);
    fd.append('roleId', rl);
    fd.append('role', ROLES[rl].lb);
    fd.append('mobile', mob);
    fd.append('email', ml);
    fd.append('createdFa', faDate());
    fd.append('createdBy', curSession().name);
    /* v34.7.73: نتیجهٔ موفقیت فقط پس از تأیید سرور اعلام می‌شود (نه قبل از پاسخ سینک).
       پیش‌تر پیام «تعریف شد» بلافاصله می‌آمد و شکستِ سینک در یک alert دوم بی‌صدا می‌ماند؛
       کاربر روی سرور نمی‌رفت و ورود از موبایل با «همگام‌سازی کاربران» گیر می‌کرد. */
    function afterSync(d) {
      hideModal(); renderUsers();
      audit('کاربران', 'تعریف کاربر ' + nm + ' با نقش ' + ROLES[rl].lb, u);
      // US-150 AC7: پیامک خودکار اطلاعات ورود به کاربر جدید
      if (typeof smsWelcomeUser === 'function') smsWelcomeUser(nm, ROLES[rl].lb, u, p, mob);
      if (d && d.blocked && d.blocked.length) {
        /* سرور نام را «سنگ‌قبرشده» دید و قبول نکرد — باید صریح گفته شود */
        try { ptfUsersSaveLocal(getData('ptf_crm_users').filter(function (x) { return d.blocked.indexOf(x.username) < 0; }), 'user-delete-blocked'); } catch (eBlk) {}
        alert('⛔ نام کاربری «' + d.blocked.join('، ') + '» قبلاً حذف شده و سرور آن را بازنمی‌گرداند؛ تعریف انجام نشد.');
      } else if (d && d.ok) {
        alert('✅ کاربر ' + nm + ' (' + ROLES[rl].lb + ') تعریف و با سرور همگام شد' + (typeof smsWelcomeUser === 'function' ? '\n📱 پیامک اطلاعات ورود به ' + mob + ' ارسال شد' : ''));
      } else {
        alert('⚠️ کاربر در این مرورگر تعریف شد اما همگام‌سازی با سرور ناموفق بود.\nاین کاربر فقط از همین مرورگر قابل ورود است (موبایل/مرورگر دیگر وارد نمی‌شود).\n\nخطا: ' + ((d && d.error) || 'سرور در دسترس نیست') + '\n\nبعداً از پنل «کاربران» دکمهٔ «🔄 همگام‌سازی کاربران» را بزنید.');
      }
    }
    fetch('../api/crm.php?action=add_user', { method: 'POST', headers: ptfRbacAuthHeaders(false), body: fd })
      .catch(function () { return null; })
      .then(function () {
        usersSyncToServer(function (d) {
          if (d && d.ok) { afterSync(d); return; }
          // یک retry کوتاه برای خطای لحظه‌ای شبکه/توکن
          setTimeout(function () {
            usersSyncToServer(function (d2) { afterSync(d2); }, { resurrect: u });
          }, 1200);
        }, { resurrect: u });
      });
  });
}

/* ═══ v34.39.51 (USER-DELETE-TRANSFER): هنگام حذف کاربر، مالکیت رکوردهای او منتقل شود
   گزارش کارفرما: «فاکتورهای فروش بدون پرونده نمایش داده می‌شدند».
   ریشه: حذف کاربر بدون انتقال مالکیت → owner فاکتورها به کاربر حذف‌شده اشاره می‌کند
   و سیستم نمی‌تواند آن‌ها را به پروندهٔ فروش متصل کند.
   رفتار جدید:
   ① فاکتورها (offers) → منتقل به admin
   ② مشتریان (customers) → منتقل به admin
   ③ لیدها (leads) → منتقل به admin
   ④ RFQها → منتقل به admin (اگر owner دارند)
   ⑤ تنخواه‌ها → مالکیت دست‌نخورده (چون by = ثبت‌کننده، نه مالک)
   همه تغییرات در audit log ثبت می‌شوند و قابل پیگیری هستند.
   ═══ */
function ptfTransferOwnershipFromUser(username, newOwner) {
  newOwner = newOwner || 'admin';
  var transferred = { offers: 0, customers: 0, leads: 0, rfqs: 0 };
  try {
    /* فاکتورها / پیشنهادها */
    var offers = getData('ptf_crm_offers');
    if (Array.isArray(offers)) {
      offers.forEach(function (o) {
        if (o && (o.owner === username || o.crBy === username)) {
          o.previousOwner = o.owner || o.crBy;
          o.owner = newOwner;
          o.transferReason = 'حذف کاربر ' + username;
          o.transferDate = new Date().toISOString();
          transferred.offers++;
        }
      });
      if (transferred.offers > 0) {
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_offers', offers, { reason: 'user-delete-transfer' });
        else setData('ptf_crm_offers', offers);
      }
    }
    /* مشتریان */
    var customers = getData('ptf_crm_customers');
    if (Array.isArray(customers)) {
      customers.forEach(function (c) {
        if (c && (c.owner === username || c.crBy === username)) {
          c.previousOwner = c.owner || c.crBy;
          c.owner = newOwner;
          c.transferReason = 'حذف کاربر ' + username;
          c.transferDate = new Date().toISOString();
          transferred.customers++;
        }
      });
      if (transferred.customers > 0) {
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_customers', customers, { reason: 'user-delete-transfer' });
        else setData('ptf_crm_customers', customers);
      }
    }
    /* لیدها */
    var leads = getData('ptf_crm_leads');
    if (Array.isArray(leads)) {
      leads.forEach(function (l) {
        if (l && (l.owner === username || l.crBy === username)) {
          l.previousOwner = l.owner || l.crBy;
          l.owner = newOwner;
          l.transferReason = 'حذف کاربر ' + username;
          l.transferDate = new Date().toISOString();
          transferred.leads++;
        }
      });
      if (transferred.leads > 0) {
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_leads', leads, { reason: 'user-delete-transfer' });
        else setData('ptf_crm_leads', leads);
      }
    }
    /* RFQها */
    var rfqs = getData('ptf_crm_rfqs');
    if (Array.isArray(rfqs)) {
      rfqs.forEach(function (r) {
        if (r && (r.owner === username || r.crBy === username)) {
          r.previousOwner = r.owner || r.crBy;
          r.owner = newOwner;
          r.transferReason = 'حذف کاربر ' + username;
          r.transferDate = new Date().toISOString();
          transferred.rfqs++;
        }
      });
      if (transferred.rfqs > 0) {
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'user-delete-transfer' });
        else setData('ptf_crm_rfqs', rfqs);
      }
    }
  } catch (eTransfer) {
    console.error('ptfTransferOwnershipFromUser:', eTransfer);
  }
  return transferred;
}
window.ptfTransferOwnershipFromUser = ptfTransferOwnershipFromUser;

function delUser2(u) {
  if (!roleDef().users) { alert('دسترسی ندارید'); return; }
  if (!confirm('کاربر ' + u + ' حذف شود؟\n\n️ تمام فاکتورها، مشتریان، لیدها و RFQهای متعلق به این کاربر به مدیر (admin) منتقل می‌شوند.\n\n🗑️ این حذف قطعی است: نام کاربری روی سرور نشان‌دار می‌شود و از هیچ دستگاهی برنمی‌گردد (برای بازگرداندن، همان نام را دوباره تعریف کنید).')) return;
  /* v34.39.51: انتقال مالکیت پیش از حذف */
  var transferred = ptfTransferOwnershipFromUser(u, 'admin');
  var summary = '';
  if (transferred.offers) summary += transferred.offers + ' فاکتور، ';
  if (transferred.customers) summary += transferred.customers + ' مشتری، ';
  if (transferred.leads) summary += transferred.leads + ' لید، ';
  if (transferred.rfqs) summary += transferred.rfqs + ' RFQ';
  if (summary) {
    summary = summary.replace(/، $/, '');
    if (typeof ptfToast === 'function') ptfToast('✅ ' + summary + ' به مدیر منتقل شد', 'info');
  }
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_users', getData('ptf_crm_users').filter(function (x) { return x.username !== u; }), { reason: 'w4' }); else setData('ptf_crm_users', getData('ptf_crm_users').filter(function (x) { return x.username !== u; }));
  /* v34.39.79 (USER-DELETE-GHOST-001): حذف «کامل» — ردیف‌های وابستهٔ همان نام هم
     پاک می‌شوند (پروفایل امضا، آواتار، تنظیم اعلان). پیش‌تر این‌ها می‌ماندند و
     نامِ کاربر حذف‌شده در رابط‌ها و پیام‌ها تکرار می‌شد. */
  try {
    var sig = getData('ptf_crm_sigprofiles');
    if (sig && typeof sig === 'object' && !Array.isArray(sig) && sig[u]) {
      delete sig[u];
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_sigprofiles', sig, { reason: 'user-delete-purge' }); else setData('ptf_crm_sigprofiles', sig);
    }
    var av = getData('ptf_crm_avatars');
    if (av && typeof av === 'object' && av[u]) {
      delete av[u];
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_avatars', av, { reason: 'user-delete-purge' }); else setData('ptf_crm_avatars', av);
    }
    var np = getData('ptf_crm_notifprefs');
    if (np && typeof np === 'object' && np[u]) {
      delete np[u];
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifprefs', np, { reason: 'user-delete-purge' }); else setData('ptf_crm_notifprefs', np);
    }
  } catch (ePurge) { try { console.warn('user-delete purge:', ePurge); } catch (ePW) {} }
  window._ptfUsersDeleted = (window._ptfUsersDeleted || []).concat([u]);
  /* v34.39.79: سرور «سنگ‌قبر» می‌گذارد؛ اگر همگام‌سازی شکست بخورد صریح گفته می‌شود
     تا کاربر فکر نکند حذف انجام شده. */
  usersSyncToServer(function (d) {
    if (d && d.ok) {
      if (typeof ptfToast === 'function') ptfToast('🗑️ کاربر «' + u + '» کامل حذف شد و دیگر بازنمی‌گردد', 'ok');
    } else if (typeof ptfToast === 'function') {
      ptfToast('⚠️ حذف روی این دستگاه انجام شد اما ثبت حذف روی سرور ناموفق بود — «همگام‌سازی کاربران» را بزنید', 'warn');
    }
  });
  audit('کاربران', 'حذف کاربر و انتقال مالکیت‌ها: ' + summary, u);
  renderUsers();
}

function ptfRbacAuthHeaders(json) {
  var h = json ? { 'Content-Type': 'application/json' } : {};
  try { h['X-CRM-Role'] = curRole(); var t = ptfAuthToken(); if (t) h['X-CRM-Token'] = t; } catch (e) {}
  return h;
}

/* ============ US-151 فاز ۱: سینک کاربران با سرور ============ */
// رفع باگ گزارش‌شده: کاربرِ تعریف‌شده در کروم، از فایرفاکس/موبایل خطای «یوزر اشتباه» می‌گرفت
// چون کاربران فقط در localStorage همان مرورگر بودند. حالا سرور مرجع است.
/* v34.39.79: ذخیرهٔ فهرست کاربران از یک مسیر (پرهیز از setData خام — قانون W2) */
function ptfUsersSaveLocal(list, reason) {
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_users', list, { reason: reason || 'w4' });
  else setData('ptf_crm_users', list);
  return list;
}
function usersSyncToServer(cb, opts) {
  opts = opts || {};
  var users = getData('ptf_crm_users');
  /* v34.39.79 (USER-DELETE-GHOST-001): اگر سرور نامی را حذف‌شده اعلام کرده باشد،
     همان‌جا از فهرست محلی حذف می‌شود؛ وگرنه همان کاربرِ حذف‌شده در هر همگام‌سازی
     دوباره فرستاده می‌شد و پیام تکراری می‌ساخت. */
  var tomb = (window._ptfUsersDeleted && window._ptfUsersDeleted.length) ? window._ptfUsersDeleted : [];
  if (tomb.length) {
    var seenT = {}; tomb.forEach(function (t) { seenT[String(t).toLowerCase()] = true; });
    var kept = users.filter(function (u) { return !u || !seenT[String(u.username || '').toLowerCase()]; });
    if (kept.length !== users.length) { users = kept; ptfUsersSaveLocal(users, 'user-delete-prune'); }
  }
  var fd = new FormData();
  fd.append('users', JSON.stringify(users));
  if (opts.resurrect) fd.append('resurrect', opts.resurrect);
  fetch('../api/crm.php?action=users_sync', { method: 'POST', headers: ptfRbacAuthHeaders(false), body: fd })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d.ok) {
        if (typeof addLog === 'function') addLog('کاربران با سرور همگام شدند (' + d.count + ')');
        if (d.deleted && d.deleted.length) {
          window._ptfUsersDeleted = (window._ptfUsersDeleted || []).concat(d.deleted);
          if (typeof addLog === 'function') addLog('کاربر حذف‌شده از سرور پاک شد و دیگر بازنمی‌گردد: ' + d.deleted.join('، '));
        }
        if (d.tombstones && d.tombstones.length) {
          window._ptfUsersDeleted = d.tombstones.slice();
          /* پاک‌سازی نهاییِ محلی: نامِ حذف‌شده از لیست این مرورگر هم می‌رود تا در
             seed بعدی دوباره فرستاده نشود و پیام تکراری نسازد. */
          try {
            var tombSet = {};
            d.tombstones.forEach(function (t) { tombSet[String(t).toLowerCase()] = true; });
            var cur = getData('ptf_crm_users');
            var pruned = cur.filter(function (x) { return !x || !tombSet[String(x.username || '').toLowerCase()]; });
            if (pruned.length !== cur.length) { ptfUsersSaveLocal(pruned, 'user-delete-prune'); if (typeof renderUsers === 'function') renderUsers(); }
          } catch (ePrune) {}
        }
        if (d.tombstoneShield && typeof ptfToast === 'function') {
          ptfToast('⛔ همگام‌سازی رد شد: فهرست ارسالی ناقص بود و اگر اعمال می‌شد همهٔ کاربران حذف می‌شدند. یک‌بار خروج/ورود کنید و دوباره تلاش کنید.', 'warn');
        }
        /* v31.7.14: اگر سرور کاربری را کنار گذاشت، بی‌صدا نماند.
           v34.39.79: یک‌بار در هر نشست (پیش‌تر هر ورود همان پیام را تکرار می‌کرد) و
           نام‌های حذف‌شده/سنگ‌قبرشده در آن نمی‌آیند — چون دیگر «کاربر» نیستند. */
        var realDropped = (d.dropped || []).filter(function (n) { return (d.tombstones || []).indexOf(String(n).toLowerCase()) < 0; });
        if (realDropped.length && typeof ptfToast === 'function') {
          var key = 'ptf_users_drop_notified_' + realDropped.join('|');
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, '1');
            ptfToast('⚠️ ' + realDropped.length + ' کاربر بدون رمز قابل همگام‌سازی نبود: ' + realDropped.join('، ') + ' — رمز آن‌ها باید دوباره تعریف شود', 'warn');
          }
        }
      }
      else if (typeof ptfToast === 'function') ptfToast('همگام‌سازی کاربران با سرور ناموفق: ' + (d.error || ''), 'warn');
      cb && cb(d);
    })
    .catch(function () {
      if (typeof ptfToast === 'function') ptfToast('سرور در دسترس نیست — کاربر فعلاً فقط در این مرورگر است', 'warn');
      cb && cb({ ok: false });
    });
}
/* v34.7.73 (BUG-AUTH-MOBILE-USER-002): دکمهٔ واقعی «همگام‌سازی کاربران».
   پیام خطای ورودِ موبایل کاربر را به «همگام‌سازی کاربران» ارجاع می‌داد اما چنین
   عملی در UI وجود نداشت. این دکمه فهرست کاربران این مرورگر را به سرور می‌فرستد
   و نتیجه (تعداد همگام‌شده + کاربران کنارگذاشته‌شده) را صریح نشان می‌دهد. */
function ptfUsersSyncManual() {
  if (!roleDef().users) { alert('⛔ فقط ادمین/رییس/مدیرعامل/مدیر بازرگانی می‌توانند کاربران را همگام کنند'); return; }
  var n = getData('ptf_crm_users').length;
  if (!n) { alert('کاربری برای همگام‌سازی در این مرورگر وجود ندارد'); return; }
  if (typeof ptfToast === 'function') ptfToast('⏳ در حال همگام‌سازی ' + n + ' کاربر با سرور…', 'info');
  usersSyncToServer(function (d) {
    if (d && d.ok) {
      var dropped = d.dropped && d.dropped.length;
      var msg = '✅ ' + (d.count || 0) + ' کاربر با سرور همگام شد';
      if (dropped) msg += ' — ⚠️ بدون رمز: ' + d.dropped.join('، ');
      if (typeof ptfToast === 'function') ptfToast(msg, dropped ? 'warn' : 'ok');
      else alert(msg);
    } else {
      var err = '⚠️ همگام‌سازی ناموفق: ' + ((d && d.error) || 'سرور در دسترس نیست — کاربران فقط در همین مرورگر می‌مانند');
      if (typeof ptfToast === 'function') ptfToast(err, 'warn');
      else alert(err);
    }
  });
}
// seed خودکار: با ورود ادمین/رییس، کاربران موجود این مرورگر یک بار به سرور منتقل می‌شوند
(function () {
  var tries = 0;
  var t = setInterval(function () {
    tries++;
    var vis = document.getElementById('crmL') && document.getElementById('crmL').style.display !== 'none';
    if (vis) {
      clearInterval(t);
      try {
        if (roleDef().users && getData('ptf_crm_users').length && !sessionStorage.getItem('ptf_users_seeded')) {
          sessionStorage.setItem('ptf_users_seeded', '1');
          usersSyncToServer();
        }
      } catch (e) {}
    }
    if (tries > 40) clearInterval(t);
  }, 500);
})();

// دریافت کاربران سروری (برای مرورگر/دستگاه جدید — پیش از لاگین هم قابل فراخوانی)
function usersPullFromServer(cb) {
  fetch('../api/crm.php?action=users_get', { headers: ptfRbacAuthHeaders(false) })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d.ok && Array.isArray(d.users) && d.users.length) {
        var local = getData('ptf_crm_users');
        /* v34.39.79 (USER-DELETE-GHOST-001): کاربر حذف‌شدهٔ سرور هرگز در ادغام محلی
           زنده نمی‌شود (قبلاً «کاربران فقط-محلی حفظ شوند» او را بازمی‌گرداند و
           همگام‌سازی بعدی پیام «همگام نشد» می‌ساخت). */
        var gone = {};
        (d.deleted || []).forEach(function (n) { gone[String(n).toLowerCase()] = true; });
        if (d.deleted && d.deleted.length) window._ptfUsersDeleted = d.deleted.slice();
        local = local.filter(function (u) { return !u || !gone[String(u.username || '').toLowerCase()]; });
        var seen = {};
        d.users.forEach(function (u) { seen[u.username] = true; });
        var merged = d.users.slice();
        local.forEach(function (u) { if (!seen[u.username] && !gone[String(u.username || '').toLowerCase()]) merged.push(u); });
        /* v31.7.14 BUG-USERS-VANISH-001: هش محلی روی رکورد سروری بی‌هش حفظ شود */
        var lByName = {};
        local.forEach(function (u) { if (u && u.username) lByName[u.username] = u; });
        merged.forEach(function (u) {
          if (u && u.username && !u.passhash && lByName[u.username] && lByName[u.username].passhash) u.passhash = lByName[u.username].passhash;
        });
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_users', merged, { reason: 'w4' }); else setData('ptf_crm_users', merged);
      }
      cb && cb(d);
    })
    .catch(function () { cb && cb({ ok: false }); });
}

/* v33.2.1: تطبیق نقش محلی با سرور — جلوگیری از ویرایش با نقش منقضی/اشتباه
   اگر نقش سرور با محلی متفاوت باشد، session آپدیت و UI رفرش می‌شود. */
/* ═══ v34.8.46 (R6/T7-ب): نشست‌های فعال + ابطال گروهی (تنظیمات → 🔐) ═══ */
window.ptfRenderSessionsBox = function (hostId) {
  var el = document.getElementById(hostId || 'sessionsBox');
  if (!el) return;
  var senior = false;
  try { senior = typeof isSenior === 'function' && !!isSenior(); } catch (eS) {}
  if (!senior) { el.innerHTML = '<small style="color:#94a3b8">نمایش و مدیریت نشست‌ها فقط برای نقش‌های ارشد.</small>'; return; }
  el.innerHTML = '<small style="color:#94a3b8">در حال دریافت…</small>';
  function esc(x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmtT(ts) { try { return new Date(+ts * 1000).toLocaleString('fa-IR'); } catch (e) { return String(ts || ''); } }
  function roleLb(r) { return (ROLES && ROLES[r] && ROLES[r].lb) || r || '—'; }
  function load() {
    fetch('../api/crm.php?action=sessions_list', { headers: (typeof ptfApiAuthHeaders === 'function' ? ptfApiAuthHeaders(false) : {}) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) { el.innerHTML = '<small style="color:#b45309">دریافت نشست‌ها ناموفق بود.</small>'; return; }
        var rows = d.sessions || [];
        var h = '<table style="width:100%;border-collapse:collapse;font-size:12.5px" dir="rtl"><tr style="background:#f1f5f9"><th style="padding:6px;border:1px solid #e2e8f0">کاربر</th><th style="padding:6px;border:1px solid #e2e8f0">نقش</th><th style="padding:6px;border:1px solid #e2e8f0">ورود</th><th style="padding:6px;border:1px solid #e2e8f0">انقضا</th><th style="padding:6px;border:1px solid #e2e8f0">IP</th><th style="padding:6px;border:1px solid #e2e8f0"></th></tr>';
        rows.forEach(function (r) {
          h += '<tr><td style="padding:6px;border:1px solid #e2e8f0">' + esc(r.user) + (r.current ? ' 📍' : '') + '</td>' +
            '<td style="padding:6px;border:1px solid #e2e8f0">' + esc(roleLb(r.role)) + '</td>' +
            '<td style="padding:6px;border:1px solid #e2e8f0">' + esc(fmtT(r.iat)) + '</td>' +
            '<td style="padding:6px;border:1px solid #e2e8f0">' + esc(fmtT(r.exp)) + '</td>' +
            '<td style="padding:6px;border:1px solid #e2e8f0;direction:ltr;text-align:right">' + esc(r.ip || '—') + '</td>' +
            '<td style="padding:6px;border:1px solid #e2e8f0;text-align:center">' + (!r.current ? '<button type="button" class="bt bt-s" style="padding:3px 10px;font-size:11.5px;margin:0" onclick="ptfSessionsRevoke(\'' + esc(r.user) + '\')">خروج</button>' : '') + '</td></tr>';
        });
        h += '</table>';
        h += '<div style="margin-top:10px"><button type="button" class="bt" style="background:#991b1b" onclick="ptfSessionsRevoke(\'all\')">⛔ خروج اجباری همهٔ دستگاه‌ها (به‌جز همین تب)</button> <small style="color:#94a3b8">' + rows.length + ' نشست فعال — ابطال در سرور و بازگشت‌ناپذیر است.</small></div>';
        el.innerHTML = h;
      })
      .catch(function () { el.innerHTML = '<small style="color:#b45309">عدم دسترسی به سرور.</small>'; });
  }
  window.ptfSessionsRevoke = function (target) {
    var msg = target === 'all' ? 'همهٔ نشست‌های سایر دستگاه‌ها ابطال شوند؟ (نشست همین تب زنده می‌ماند)' : 'نشست‌های کاربر «' + target + '» ابطال شوند؟';
    try { if (!window.confirm(msg)) return; } catch (eC) { return; }
    var hdrRv = (typeof ptfApiAuthHeaders === 'function' ? ptfApiAuthHeaders(false) : {});
    hdrRv['Content-Type'] = 'application/x-www-form-urlencoded'; /* $_POST سمت سرور */
    fetch('../api/crm.php?action=sessions_revoke', {
      method: 'POST',
      headers: hdrRv,
      body: 'user=' + encodeURIComponent(target)
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok) { if (typeof ptfToast === 'function') ptfToast('✅ ' + (d.revoked || 0) + ' نشست ابطال شد', 'ok'); load(); }
        else if (typeof ptfToast === 'function') ptfToast((d && d.error) || 'خطای سرور', 'warn');
      })
      .catch(function () { if (typeof ptfToast === 'function') ptfToast('عدم دسترسی به سرور', 'warn'); });
  };
  load();
};

function verifyRoleFromServer(cb) {
  var t = ptfAuthToken();
  if (!t) { cb && cb(); return; }
  fetch('../api/crm.php?action=role_verify', { headers: { 'X-CRM-Token': t }, cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d && d.ok && d.role) {
        var cur = curRole();
        if (d.role !== cur) {
          var s = curSession();
          s.roleId = d.role;
          s.role = d.role;
          try { sessionStorage.setItem('ptf_crm_session', JSON.stringify(s)); } catch (eSS) {}
          try { sessionStorage.setItem('ptf_crm_token_role', d.role); } catch (eSR) {}
          try { localStorage.removeItem('ptf_crm_session'); } catch (eSL) {}
          if (typeof ptfToast === 'function') ptfToast('🔄 نقش شما از سرور به‌روز شد: ' + (ROLES[d.role] ? ROLES[d.role].lb : d.role), 'info');
          if (typeof renderUsers2 === 'function') renderUsers2();
          try{var _nr=document.getElementById('navRole');if(_nr){var _lb2=ROLES[d.role]?ROLES[d.role].lb:d.role;_nr.textContent=_lb2;_nr.title=_lb2;}}catch(eNR2){}
        }
      }
      cb && cb(d);
    })
    .catch(function () { cb && cb(); });
}

// بازنویسی renderUsers با نقش‌ها و عملیات
function renderUsers2() {
  var users = getData('ptf_crm_users');
  var tb = document.getElementById('uTb');
  if (!tb) return;
  var canManage = roleDef().users;
  var h = '<tr><td><strong>admin</strong></td><td>مدیر ارشد</td><td><span class="bd b-ad">ادمین</span></td><td>—</td><td><span class="bd b-st4">✔ فعال</span></td><td></td></tr>';
  users.forEach(function (us) {
    h += '<tr><td><strong>' + escP(us.username) + '</strong></td><td>' + escP(us.name) + '</td>' +
      '<td><span class="bd ' + (us.roleId === 'chairman' ? 'b-ad' : 'b-op') + '">' + escP(ROLES[us.roleId] ? ROLES[us.roleId].lb : (us.role || us.roleId)) + '</span></td>' +
      '<td style="direction:ltr;font-size:11.5px">' + escP(us.mobile || '-') + '<br>' + escP(us.email || '-') + '</td>' +
      '<td><span class="bd b-st4">✔ فعال</span></td>' +
      '<td>' + (canManage
        ? '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#0e7490" title="ارسال مجدد پیامک اطلاعات ورود — رمز موقت جدید (US-376)" onclick="smsResendLogin(\'' + ptfOnClickArg(us.username) + '\')">📱 ارسال مجدد</button> ' +
          '<button class="bt bt-o" style="padding:3px 9px;font-size:12px;color:#dc2626" onclick="delUser2(\'' + ptfOnClickArg(us.username) + '\')">🗑️</button>'
        : '') + '</td></tr>';
  });
  tb.innerHTML = h;
  if (document.getElementById('dUser')) document.getElementById('dUser').textContent = users.length + 1;
}

/* ============ AC2: قیمت‌های خرید (کارشناس خرید) ============ */
function buildBuyQuotes() {
  return '<div class="ph"><h3>🛒 قیمت‌های خرید (استعلام از تامین‌کنندگان)</h3>' +
    '<div class="sb2"><input type="text" id="bqSrch" placeholder="جستجو..." oninput="renderBuyQuotes()">' +
    '<button class="bt" onclick="showBuyQModal()">+ ثبت قیمت خرید</button></div></div>' +
    '<div class="tb2"><table><thead><tr><th>کد</th><th>مرجع (RFQ/پرونده)</th><th>تامین‌کننده</th><th>شرح</th><th>قیمت خرید</th><th>تاریخ</th><th>ثبت‌کننده</th></tr></thead><tbody id="bqTb"></tbody></table></div>';
}
function renderBuyQuotes() {
  var tb = document.getElementById('bqTb');
  if (!tb) return;
  if (!roleDef().buyPrice) { tb.innerHTML = '<tr><td colspan="7" style="color:#dc2626;padding:20px;text-align:center">⛔ شما به قیمت‌های خرید دسترسی ندارید</td></tr>'; return; }
  var q = ((document.getElementById('bqSrch') || {}).value || '').toLowerCase();
  var list = getData('ptf_crm_buyquotes').filter(function (b) {
    return !q || ((b.ref || '') + ' ' + (b.sup || '') + ' ' + (b.desc || '')).toLowerCase().indexOf(q) > -1;
  });
  tb.innerHTML = list.map(function (b) {
    return '<tr><td>' + escP(b.cd) + '</td><td>' + escP(b.ref || '-') + '</td><td>' + escP(b.sup) + '</td><td>' + escP(b.desc) + '</td>' +
      '<td>' + (+b.price).toLocaleString('fa-IR') + ' ریال</td><td>' + escP(b.t) + '</td><td>' + escP(b.by) + '</td></tr>';
  }).join('') || '<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:20px">قیمتی ثبت نشده</td></tr>';
}
function showBuyQModal() {
  var sups = getData('ptf_crm_suppliers');
  var supOpts = sups.map(function (s) { return '<option>' + escP(s.co) + '</option>'; }).join('') || '<option>—</option>';
  var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:520px">' +
    '<h3>🛒 ثبت قیمت خرید</h3>' +
    '<div class="fr"><div class="fld"><label>مرجع (شماره RFQ/پرونده)</label><input type="text" id="nBqRef" style="direction:ltr"></div>' +
    '<div class="fld"><label>تامین‌کننده</label><select id="nBqSup">' + supOpts + '</select></div></div>' +
    '<div class="fld"><label>شرح کالا/خدمت *</label><input type="text" id="nBqDesc"></div>' +
    '<div class="fld"><label>قیمت خرید (ریال) *</label><input type="text" inputmode="numeric" data-money="1" autocomplete="off" id="nBqPr" style="direction:ltr"></div>' +
    '<div class="fld"><label>یادداشت (شرایط تامین‌کننده)</label><textarea id="nBqNote" rows="2"></textarea></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
    '<button class="bt" onclick="saveBuyQ()">ثبت</button></div></div></div>';
  document.getElementById('panels').insertAdjacentHTML('beforeend', html);
}
function saveBuyQ() {
  var desc = document.getElementById('nBqDesc').value.trim();
  var pr = ptfNum(document.getElementById('nBqPr').value);
  if (!desc || !pr) { alert('شرح و قیمت الزامی است'); return; }
  var list = getData('ptf_crm_buyquotes');
  list.unshift({ cd: genCode('BQ'), ref: document.getElementById('nBqRef').value.trim(), sup: document.getElementById('nBqSup').value,
    desc: desc, price: pr, note: document.getElementById('nBqNote').value.trim(), t: faDate(), by: curSession().name, byRole: roleDef().lb });
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_buyquotes', list, { reason: 'w4' }); else setData('ptf_crm_buyquotes', list);
  hideModal(); renderBuyQuotes();
  audit('قیمت خرید', 'ثبت قیمت خرید: ' + desc, '');
  // اعلان به نقش‌های ارشد
  notify({ toRoles: SENIOR_ROLES, title: 'قیمت خرید جدید ثبت شد: ' + desc, kind: 'buyq', channels: ['cart'], link: { panel: 'buyq' } });
}

/* ============ AC3: ارجاع فاکتور + پنل حسابدار ============ */
/* v18.9 (US-431 فاز۱): ارجاع فاکتور از ماژول پیشنهادها بازنشسته شد — پس از برد،
   ارجاع فقط از داخل پرونده فروش انجام می‌شود (sfInvoiceRef).
   v34.37.0: ~۲۰ خط منطقِ ارجاع/پیامک/audit که بعد از alert+return اینجا مانده بود
   حذف شد؛ آن کد هرگز اجرا نمی‌شد و برای هرکس که دنبال «کجا ارجاع ثبت می‌شود»
   می‌گشت یک تلهٔ تمام‌عیار بود. تنها نویسندهٔ invRef اکنون salesfiles.js است. */
function refToInvoice(offerNo) {
  if (!isSenior()) { alert('فقط نقش‌های ارشد می‌توانند برای صدور فاکتور ارجاع دهند'); return; }
  var offers = getData('ptf_crm_offers');
  var o = String(offerNo || '') ? offers.filter(function (x) { return x && String(x.no || '') === String(offerNo); })[0] : null; /* v34.7.26 (S3/F2-D): گارد شمارهٔ تهی */
  if (!o) return;
  if (o.kind !== 'CO') { alert('فقط پیشنهاد مالی (CO) قابل ارجاع برای فاکتور است'); return; }
  if (o.st === 'won') {
    alert('🔒 این پیشنهاد برنده و پرونده فروش آن تشکیل شده است.\nارجاع فاکتور رسمی باید فقط از داخل پرونده فروش و پس از تحویل به کارفرما انجام شود.');
    try { if (typeof goPanelByName === 'function') goPanelByName('deals'); } catch(e) {}
    return;
  }
  alert('🔒 فقط پیش‌فاکتور برنده قابل ارجاع بود؛ در معماری جدید پس از برد، ارجاع فاکتور فقط از داخل پرونده فروش انجام می‌شود.');
}

/* ⚠️ کد بازنشسته — این پنل اجرا نمی‌شود.
   ═══ v34.37.1 (INV-PANEL-DEAD-CODE) ═══
   `crm/official-invoice-v2.js` (که در انتهای بارگذاری می‌آید) هر سهِ
   buildInvoices / renderInvoices / showInvModal را روی window بازنویسی می‌کند و
   perms.js هم پنل «inv» را با تاخیر ۱۲۰۰ms ثبت می‌کند؛ بنابراین آنچه کاربر
   می‌بیند همیشه نسخهٔ v2 است و این سه تابع هرگز صدا زده نمی‌شوند.
   این موضوع یک‌بار واقعاً گاز گرفت: دکمهٔ «↩️ لغو ارجاع» در v34.37.0 اشتباهاً
   همین‌جا اضافه شد و هیچ‌وقت دیده نشد.
   ⇒ هر تغییر در پنل فاکتورها باید در official-invoice-v2.js انجام شود.
   (فعلاً به‌عنوان مرجع تاریخی و مسیر fallback نگه داشته شده است.)
   v34.37.4 (INV-LEGACY-NULLGUARD): مسیر fallback یک‌بار واقعاً اجرا شد (باقی‌ماندهٔ ریس «ثبت‌زودهنگام»
   در perms.js — گزارش «فهرست فاکتورها برای رییس خالی است»)؛ به همین دلیل
   خواندن inv.offerCurrency در renderInvoices گارد تهی گرفت تا نبودِ فاکتورِ
   مطابقت‌یافته، پنل را با TypeError نکشد. اصل عوض نشده: تغییرِ قابلیت فقط در v2. */
function buildInvoices() {
  /* v34.7.80 (TAX-RETURNS-SEPARATION): اظهارنامه‌ها از فاکتورها جدا شد — دیگر اینجا رندر نمی‌شوند. */
  /* v34.9.2: جستجو در فاکتورها (شماره/مشتری/شماره فاکتور) + نام دوگانهٔ مشتری */
  return '<div class="ph"><h3>🧾 فاکتورها (پیش‌فاکتورهای ارجاع‌شده)</h3>' +
    '<div class="sb2"><input type="text" id="invSrch" placeholder="جستجو: شماره CO، فاکتور، نام مشتری (فارسی/انگلیسی)…" oninput="renderInvoices()" style="flex:1;max-width:420px;padding:8px 10px;border:1px solid var(--brd);border-radius:10px;font-family:inherit;font-size:12.5px"></div></div><div id="invWrap"></div>';
}
/* مبلغ دریافت‌شدهٔ فاکتور از SSOT مطالبات می‌آید. در معماری v2 هیچ تصمیم
   ویرایش/ابطال نباید با خواندن مستقیم payments[] فاکتور گرفته شود. */
function ptfInvoiceReceivedIRR(inv) {
  try {
    if (window.PTF && PTF.ar && typeof PTF.ar.invoiceState === 'function') {
      var st = PTF.ar.invoiceState(inv);
      if (st) return Math.max(0, +st.paid || 0);
    }
  } catch (e) {}
  /* fallback فقط برای اجرای نسخه‌های قدیمی پیش از فعال‌شدن sales-domain-v2 است. */
  if (!window.PTF_SALES_DOMAIN_V2) {
    if (window.PTF && typeof PTF.invPaidSum === 'function') return Math.max(0, +PTF.invPaidSum(inv) || 0);
    return ((inv && inv.payments) || []).concat((inv && inv.pays) || []).reduce(function (s, p) { return s + (+p.amt || 0); }, 0);
  }
  return 0;
}
function renderInvoices() {
  var el = document.getElementById('invWrap');
  if (!el) return;
  var refd = getData('ptf_crm_offers').filter(function (o) { return o.invRef; });
  var invs = getData('ptf_crm_invoices').filter(function (i) { return i.status !== 'void' && i.st !== 'void' && i.void !== true; });
  if (!ptfCanSeeLedger('unofficial')) {
    invs = invs.filter(function (i) { return !i.isUnofficial; });
  }
  var iq = ((document.getElementById('invSrch')||{}).value || '').trim().toLowerCase();
  if (iq) {
    refd = refd.filter(function (o) {
      var inv = invs.filter(function (i) { return i.offerNo === o.no; })[0];
      var en = (typeof ptfCustEnByCd === 'function') ? ptfCustEnByCd(o.buyerCd) : '';
      return ((o.no||'')+' '+(o.buyerCo||'')+' '+(en||'')+' '+(o.inqNo||'')+' '+((inv&&inv.no)||'')).toLowerCase().indexOf(iq) > -1;
    });
  }
  var h = '';
  var _allOffersForRialBasis = getData('ptf_crm_offers'); /* v34.31.0 (FX-RIAL-REF): نمایش مبنای ریالی ارجاع‌های ارزی */
  refd.forEach(function (o) {
    var inv = invs.filter(function (i) { return i.offerNo === o.no; })[0];
    var oEn = (typeof ptfCustEnByCd === 'function') ? ptfCustEnByCd(o.buyerCd) : '';
    var total = (o.items || []).reduce(function (s, it) { return s + (+it.qty || 0) * (+it.price || 0); }, 0);
    var invPaidSum = inv ? ptfInvoiceReceivedIRR(inv) : 0;
    /* v34.31.0 (FX-RIAL-REF): سند ریالی ضمیمهٔ ارجاع (پیشنهاد ریالی ثبت‌شده/نسخهٔ همراه) + نرخ تسعیر */
    var rialBasisHtml = '';
    if (o.invRef && o.invRef.rialBasis) {
      var compO = _allOffersForRialBasis.filter(function (x) { return x && x.no === o.invRef.rialBasis; })[0];
      var rbRate = (compO && compO.fxConvert && +compO.fxConvert.rate > 0) ? +compO.fxConvert.rate : (+o.invRef.rialRate || 0);
      var rbTotal = compO ? (compO.items || []).reduce(function (s, it) { return s + (+it.qty || 0) * (+it.price || 0); }, 0) : (+o.invRef.rialTotal || 0);
      var rbKind = o.invRef.rialBasisKind === 'registered' ? ' — پیشنهاد ریالی ثبت‌شدهٔ پرونده' : o.invRef.rialBasisKind === 'companion' ? ' — نسخهٔ ریالی همراه (ابزار تبدیل)' : '';
      rialBasisHtml = '<div style="font-size:11.5px;color:#065f46;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:9px;padding:5px 9px;margin-top:5px">💱 <b>مبنای ریالی صدور فاکتور:</b> <b dir="ltr">' + escP(o.invRef.rialBasis) + '</b>' + escP(rbKind) +
        (rbRate ? ' — نرخ تسعیر ' + (+rbRate).toLocaleString('fa-IR') + ' ریال' + (o.invRef.rialRateDerived ? ' <small>(برگرفته از جمع سند ریالی)</small>' : '') : '') +
        (rbTotal ? ' — جمع ریالی ' + (+rbTotal).toLocaleString('fa-IR') + ' ریال' : '') +
        (compO ? ' — <a href="javascript:void(0)" onclick="offerPrint(\'' + ptfOnClickArg(compO.no) + '\')" style="color:#047857">⬇️ PDF نسخه ریالی</a>' : '') + '</div>';
    }
    h += '<div style="background:#fff;border:1px solid var(--brd);border-radius:12px;padding:12px;margin-bottom:8px">' +
      '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center">' +
      '<div style="font-size:13px"><b>' + escP(o.no) + '</b> — ' + (function () { /* v34.18.0: نام فارسی + انگلیسی زیر هم */
          var p = (typeof ptfCustNamePair === 'function') ? ptfCustNamePair(o.buyerCd, o.buyerCo) : { fa: o.buyerCo || '-', en: oEn };
          return (typeof ptfCustCellHtml === 'function') ? ptfCustCellHtml(p.fa, p.en, o.buyerCd) : escP(p.fa);
        })() +
      '<div style="font-size:11.5px;color:#64748b">مبلغ CO: ' + (typeof ptfMoney === 'function' ? ptfMoney(total, o.currency) : total.toLocaleString('fa-IR') + ' ریال') + (((o.currency || (inv && inv.offerCurrency)) && (o.currency || (inv && inv.offerCurrency)) !== 'IRR') ? ' <span style="color:#0e7490">| مبنا: ' + escP(o.currency || (inv && inv.offerCurrency)) + (o.fxBasis ? ' / ' + escP(o.fxBasis === 'sana' ? 'سنا' : o.fxBasis === 'free' ? 'آزاد' : o.fxBasis === 'converted' ? 'تبدیل‌شده' : 'توافقی') : '') + (o.fxRateRef ? ' / ' + (+o.fxRateRef).toLocaleString('fa-IR') + ' ریال' : '') + '</span>' : '') + ' | ارجاع: ' + escP(o.invRef.t) + ' توسط ' + escP(o.invRef.by) + ' (' + escP(o.invRef.role) + ')</div>' + /* v17.4 US-416 */
      (inv ? '<div style="font-size:12px;color:#10b981;margin-top:3px">🧾 فاکتور ' + escP(inv.no) + ' — ' + escP(inv.t) + ' — ' + (+inv.amount).toLocaleString('fa-IR') + ' ریال' +
        (((o.currency || inv.offerCurrency) && (o.currency || inv.offerCurrency) !== 'IRR') ? ' <small style="color:#0e7490">| فاکتور ریالیِ درخواست ' + escP(o.currency || inv.offerCurrency) + '</small>' : '') +
        ((inv.files||[]).length ? ' | ' + inv.files.map(function(f,fi){ return '<a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key||'') + '\')" style="color:#0e7490">📎' + escP(f.name) + '</a>'; }).join(' ') : '') +
        (inv.editedAt ? ' <small style="color:#0e7490">✏️ ویرایش: ' + escP(inv.editedAt) + ' — ' + escP(inv.editedBy || '') + '</small>' : '') +
        /* AUD-12 (گزارش کارفرما ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
           این هشدار قدیمی «مغایرت با CO» مقدار inv.amount (همیشه ریالی) را
           مستقیم با total (جمع اقلام CO به ارز خام، بدون ×نرخ تسعیر) مقایسه
           می‌کرد. برای سند ارزی، این دو عدد به‌طور طبیعی واحد متفاوت دارند؛
           یعنی وقتی حسابدار عدد ارزی خام را در فیلد ریالی وارد می‌کرد (باگ
           واقعی کشف‌شده)، این دو مقدار برابر می‌شدند و هیچ هشداری نشان داده
           نمی‌شد — دقیقاً برعکسِ هدف این سد ایمنی. اکنون برای سند ارزی از
           همان تابع خالص ptfLedgerOfficialFxSanity استفاده می‌شود که total
           را در نرخ تسعیر مرجع ضرب می‌کند. */
        (function () {
          var curOfInv = o.currency || inv.offerCurrency;
          if (curOfInv && curOfInv !== 'IRR') {
            var fxSanity = (typeof window.ptfLedgerOfficialFxSanity === 'function') ? window.ptfLedgerOfficialFxSanity(o, inv.amount) : { applicable: false, ok: true };
            if (fxSanity.applicable && !fxSanity.ok) {
              return ' <span style="color:#dc2626;font-weight:900">⚠️ مغایرت شدید با پیش‌فاکتور ارزی — انتظار ~' + fxSanity.expectedIrr.toLocaleString('fa-IR') + ' ریال بود</span>';
            }
            return '';
          }
          return (Math.abs(inv.amount - total) > 0.5 && total ? ' <span style="color:#dc2626">⚠️ مغایرت با CO: ' + Math.round(Math.abs(inv.amount - total) * 100 / total) + '٪</span>' : '');
        })() + '</div>' : '') +
      rialBasisHtml + /* v34.31.0 (FX-RIAL-REF): نسخهٔ ریالی ارجاع‌شده در دید حسابدار */
      '</div>' +
      '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
      /* v19.3 (US-436 AC3/US-435 AC3): اگر ارجاع از پرونده فروش آمده، سند ضمیمه = snapshot قطعی برد (US-432) */
      (o.invRef && o.invRef.fromFile && typeof sfAwardPrint === 'function'
        ? '<button class="bt bt-o" style="padding:4px 10px;font-size:12px;color:#b45309;border-color:#fde68a" title="نسخه تغییرناپذیر لحظه ابلاغ سفارش — مبنای فاکتور رسمی" onclick="sfAwardPrint(\'' + ptfOnClickArg(o.invRef.fromFile) + '\',\'' + o.no + '\')">🏆 سند قطعی برد (PDF)</button>'
        : '<button class="bt bt-o" style="padding:4px 10px;font-size:12px" onclick="offerPrint(\'' + o.no + '\')">⬇️ دانلود CO</button>') +
      (!inv ? '<button class="bt" style="padding:4px 10px;font-size:12px" onclick="showInvModal(\'' + o.no + '\')">+ ثبت فاکتور صادره</button>' : '') +
      /* فاز ۲ / گام ۷: ویرایش/ابطال فاکتور فروش رسمی — فقط پیش از اولین وصولی، فقط نقش‌های ارشد */
      (inv && isSenior() ? '<button class="bt bt-o" style="padding:4px 10px;font-size:12px" onclick="showInvModal(\'' + o.no + '\',\'' + ptfOnClickArg(inv.cd) + '\')" title="' + (invPaidSum > 0 ? 'دارای وصولی — از سند اصلاحی استفاده کنید' : 'ویرایش') + '">✏️ ویرایش</button>' : '') +
      (inv && isSenior() ? '<button class="bt bt-o" style="padding:4px 10px;font-size:12px;color:#dc2626;border-color:#fecaca" onclick="ptfInvoiceVoid(\'' + ptfOnClickArg(inv._id || inv.cd) + '\')" title="' + (invPaidSum > 0 ? 'دارای وصولی — از سند اصلاحی استفاده کنید' : 'ابطال') + '">🗑 ابطال</button>' : '') +
      '</div></div></div>';
  });
  el.innerHTML = h || '<div style="text-align:center;color:#94a3b8;padding:24px">پیش‌فاکتور ارجاع‌شده‌ای وجود ندارد.<br><small>فقط پیش‌فاکتورهایی که نقش‌های ارشد ارجاع داده‌اند اینجا دیده می‌شوند.</small></div>';
  /* v34.7.80 (TAX-RETURNS-SEPARATION): فراخوانی ptfTaxReturnsRender از اینجا حذف شد —
     اظهارنامه‌ها در پنل مستقل «📁 اظهارنامه‌ها» (گروه کالا و اسناد) مدیریت می‌شوند. */
}
function showInvModal(offerNo, editCd) {
  /* v19.3 (US-436 AC2): پنجره کامل حسابدار — مبلغ، ارزش افزوده، شماره، تاریخ، PDF
     فاز ۲ / گام ۷: اگر editCd داده شود، همین دیالوگ در حالت ویرایش باز می‌شود
     (فیلدها پیش‌پر با رکورد فعلی؛ فقط برای فاکتورهایی که هنوز وصولی ندارند). */
  window._invEditCd = '';
  var editRec = null;
  if (editCd) {
    editRec = getData('ptf_crm_invoices').filter(function (x) { return x.cd === editCd; })[0];
    if (!editRec) { alert('⛔ فاکتور یافت نشد'); return; }
    var paidCheck = ptfInvoiceReceivedIRR(editRec);
    if (paidCheck > 0) { alert('⛔ این فاکتور دارای وصولی است؛ ویرایش مستقیم مجاز نیست. ابتدا وصولی را ابطال کنید یا از سند اصلاحی سال مالی استفاده کنید.'); return; }
    window._invEditCd = editCd;
  }
  var _advTxt = '';
  try {
    var _o = (String(offerNo || '') ? getData('ptf_crm_offers').filter(function (x) { return x && String(x.no || '') === String(offerNo); })[0] : null);
    if (_o && typeof ptfAdvanceNormalize === 'function') {
      var _a = ptfAdvanceNormalize(_o);
      if (_a && _a.mode !== 'none' && (+_a.amt || 0) > 0) _advTxt = '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:7px 11px;font-size:11.5px;color:#92400e;margin-bottom:8px">💰 شرط تجاری پیش‌پرداخت پیشنهاد: ' + (typeof ptfAdvanceLabel === 'function' ? ptfAdvanceLabel(_o) : '') + ' — این شرط، وصول یا تسویه ایجاد نمی‌کند؛ مطالبات فقط از مبلغ ریالی فاکتور و Receipt ریالی محاسبه می‌شود.</div>';
    }
  } catch (eAdv) {}
  var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:520px">' +
    '<h3>🧾 ' + (editRec ? 'ویرایش فاکتور رسمی — ' + escP(editRec.no) : 'ثبت فاکتور رسمی صادره') + ' — ' + escP(offerNo) + '</h3>' +
    '<p style="font-size:12px;color:#64748b">' + (editRec ? 'فقط تا قبل از ثبت اولین وصولی قابل‌ویرایش است؛ پس از آن از سند اصلاحی سال مالی استفاده کنید.' : 'فاکتور در سیستم حسابداری صادر شده؛ مشخصات و PDF آن اینجا ثبت و مستقیم در پرونده فروش می‌نشیند (US-436).') + '</p>' + _advTxt +
    '<div class="fr"><div class="fld"><label>شماره فاکتور حسابداری *</label><input type="text" id="nInvNo" value="' + escP(editRec ? editRec.no : '') + '" style="direction:ltr"></div>' +
    '<div class="fld"><label>تاریخ فاکتور (شمسی) *</label>' + (typeof ptfDatePicker === 'function' ? ptfDatePicker('nInvDate', editRec ? (editRec.invDate || faDate()) : faDate()) : '<input type="text" id="nInvDate" value="' + escP(editRec ? (editRec.invDate || faDate()) : faDate()) + '">') + '</div></div>' +
    '<div class="fr"><div class="fld"><label>مبلغ فاکتور بدون ارزش افزوده (ریال) *</label><input type="text" inputmode="numeric" data-money="1" autocomplete="off" id="nInvAmt" value="' + (editRec ? (+editRec.base || 0) : '') + '" style="direction:ltr" oninput="invVatCalc()"></div>' +
    '<div class="fld"><label>ارزش افزوده (ریال)</label><input type="text" inputmode="numeric" data-money="1" autocomplete="off" id="nInvVat" value="' + (editRec ? (+editRec.vat || 0) : '') + '" style="direction:ltr" oninput="invVatCalc(true)"></div></div>' +
    '<div id="nInvSum" style="font-size:12px;color:#0e7490;font-weight:800;margin-bottom:8px"></div>' +
    '<div class="fld"><label>' + (editRec ? 'افزودن فایل جدید (اختیاری — فایل‌های قبلی حفظ می‌شوند)' : 'فایل فاکتور (PDF/عکس)') + '</label><div id="invUpWrap"></div></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
    '<button class="bt" onclick="saveInv(\'' + ptfOnClickArg(offerNo) + '\')">' + (editRec ? '💾 ذخیره تغییرات' : 'ثبت فاکتور') + '</button></div></div></div>';
  document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  window._invFiles = [];
  if (typeof attachUploadWidget === 'function')
    attachUploadWidget('invUpWrap', 'invoices', function (f) { window._invFiles.push(f); });
  if (editRec) invVatCalc();
}
/* v19.3 (US-436): محاسبه زنده جمع فاکتور — پیشنهاد ۱۰٪ ارزش افزوده با اولین ورود مبلغ */
function invVatCalc(fromVat) {
  var amtEl = document.getElementById('nInvAmt'), vatEl = document.getElementById('nInvVat'), sumEl = document.getElementById('nInvSum');
  if (!amtEl || !vatEl || !sumEl) return;
  var amt = ptfNum(amtEl.value), vat = ptfNum(vatEl.value);
  if (!fromVat && amt && vatEl.value === '' ) { vat = Math.round(amt * 0.1); vatEl.value = vat; } /* پیش‌فرض ۱۰٪ — قابل اصلاح حسابدار */
  sumEl.textContent = amt ? 'جمع کل فاکتور با ارزش افزوده: ' + (amt + vat).toLocaleString('fa-IR') + ' ریال' : '';
}
function saveInv(offerNo) {
  var no = document.getElementById('nInvNo').value.trim();
  var amt = ptfNum(document.getElementById('nInvAmt').value);
  if (!no || !amt) { alert('شماره و مبلغ فاکتور الزامی است'); return; }
  /* AUD-10 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
     فاکتور خرید تأمین‌کننده (supplier-finance.js#slInvoiceSave) گارد صریح
     یکتایی شماره‌ی سند دارد (FIN-EX-01)؛ فاکتور فروش رسمی هرگز نداشت —
     یعنی می‌شد دو پیش‌فاکتور متفاوت را با یک شماره‌ی فاکتور یکسان (اما
     مبلغ متفاوت) ثبت کرد، که برای شماره‌ی فاکتور رسمی/مالیاتی مسئله‌ساز
     است. بررسی روی همه‌ی فاکتورهای غیرباطل انجام می‌شود (نه فقط همین
     offerNo) چون شماره‌ی فاکتور حسابداری باید در کل شرکت یکتا باشد؛ رکورد
     خودِ در-حال-ویرایش (editCd) از این بررسی مستثنی می‌شود. */
  var editCdCheck = window._invEditCd || '';
  var dupInv = getData('ptf_crm_invoices').filter(function (x) {
    return x.cd !== editCdCheck && x.status !== 'void' && x.st !== 'void' && x.void !== true && String(x.no || '').trim().toLowerCase() === no.toLowerCase();
  })[0];
  if (dupInv) { alert('⛔ فاکتور با شماره «' + no + '» قبلاً برای پیش‌فاکتور ' + (dupInv.offerNo || '-') + ' ثبت شده — شماره تکراری مجاز نیست'); return; }
  /* v19.3 (US-436 AC2): ارزش افزوده + تاریخ فاکتور — مبلغ ثبتی = جمع کل با ارزش افزوده */
  var vat = ptfNum((document.getElementById('nInvVat') || {}).value);
  var invDate = ((document.getElementById('nInvDate') || {}).value || '').trim() || faDate();
  var invYear = typeof ptfFiscalYearOf === 'function' ? ptfFiscalYearOf(invDate) : ((String(invDate).match(/(13|14)\d{2}/) || [])[0] || '');
  if (invYear && typeof ptfFiscalYearLocked === 'function' && ptfFiscalYearLocked(invYear)) { alert('🔒 سال مالی ' + invYear + ' قفل است؛ ثبت فاکتور در آن سال مجاز نیست. از سند اصلاحی استفاده کنید.'); return; }
  var grand = amt + vat;
  var files = window._invFiles || [];

  /* AUD-12 (گزارش کارفرما ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
     فرم فاکتور رسمی صادره عمداً فقط ریالی است (طبق تصمیم کارفرما: فاکتور
     رسمی همیشه از سیستم حسابداری/سپیدار به ریال صادر می‌شود، هیچ فاکتور
     رسمی مبلغ ارزی ندارد) — اما وقتی پیش‌فاکتور مبنا ارزی است، مبلغ ریالی
     واردشده باید معادل واقعی همان مبلغ ارزی (× نرخ تسعیر مرجع پیش‌فاکتور)
     باشد. سناریوی واقعی کشف‌شده: پیش‌فاکتور ۱۵۰۰ دلاری، حسابدار عدد خام
     «۱۵۰۰» را در فیلد ریالی وارد کرده (باید ~۳ میلیارد ریال می‌بود) — این
     اشتباه بدون هیچ هشداری ثبت و بعداً وارد داشبورد موازنه فصلی هم شده و
     محاسبات مالیاتی را کاملاً منحرف کرده بود. */
  try {
    var _fxOfferForSanity = (String(offerNo || '') ? getData('ptf_crm_offers').filter(function (x) { return x && String(x.no || '') === String(offerNo); })[0] : null);
    var _fxSanity = (typeof window.ptfLedgerOfficialFxSanity === 'function') ? window.ptfLedgerOfficialFxSanity(_fxOfferForSanity, grand) : { applicable: false, ok: true };
    /* v34.0.8-alpha (فاز ۴ — مورد C تأییدشده): اصل بر صحت فاکتور است و «مغایرت پیشنهاد و فاکتور
       معنا ندارد»؛ پیشنهاد فقط مبنای صدور فاکتور است. پس این فقط یک اطلاع‌رسانیِ غیربلوکه‌کننده است
       (برای جلوگیری از اشتباه ورود رقم ارزی خام به‌جای ریالی) و هرگز ثبت فاکتور را متوقف نمی‌کند
       و مبنای تعهد/مانده قرار نمی‌گیرد. */
    if (_fxSanity.applicable && !_fxSanity.ok) {
      var _fxWarnMsg = '⚠️ توجه: مبلغ فاکتور (' + grand.toLocaleString('fa-IR') + ' ریال) با معادلِ پیش‌فاکتور ارزی (' +
        (_fxOfferForSanity.currency || '') + ' ' + _fxSanity.rawForeignTotal.toLocaleString('en-US') +
        ' × ' + _fxSanity.fxRateRef.toLocaleString('fa-IR') + ' ≈ ' + _fxSanity.expectedIrr.toLocaleString('fa-IR') +
        ' ریال) تفاوت چشمگیر دارد. ممکن است رقم ارزی خام به‌جای ریالی وارد شده باشد.\n\n' +
        'مغایرت با پیش‌فاکتور مانع ثبت فاکتور نیست — اصل، صحت فاکتور است. لطفاً از درست بودن مبلغ مطمئن شوید.';
      if (typeof ptfToast === 'function') { try { ptfToast(_fxWarnMsg.replace(/\n+/g, ' '), 'warn'); } catch (eT) {} }
      else { try { alert(_fxWarnMsg); } catch (eA) {} }
    }
  } catch (eFxSanity) {}

  /* فاز ۲ / گام ۷ (crm/DESIGN-OFFICIAL-UNOFFICIAL-SEPARATION-PHASE2.md بند ۱۱):
     حالت ویرایش — اگر window._invEditCd ست شده باشد، رکورد موجود اصلاح می‌شود
     (بدون تغییر offerNo/cd/payments و بدون امکان ویرایش پس از وصولی). */
  var editCd = window._invEditCd || '';
  var invs = getData('ptf_crm_invoices');
  if (editCd) {
    var existing = invs.filter(function (x) { return x.cd === editCd; })[0];
    if (!existing) { alert('⛔ فاکتور برای ویرایش یافت نشد'); return; }
    var paidSoFar = ptfInvoiceReceivedIRR(existing);
    if (paidSoFar > 0) { alert('⛔ این فاکتور دارای وصولی است؛ برای اصلاح مبلغ ابتدا وصولی‌ها را ابطال کنید یا از سند اصلاحی سال مالی استفاده کنید.'); return; }
    var oldExistYear = typeof ptfFiscalYearOf === 'function' ? ptfFiscalYearOf(existing.invDate || '') : '';
    if (oldExistYear && typeof ptfFiscalYearLocked === 'function' && ptfFiscalYearLocked(oldExistYear)) { alert('🔒 سال مالی ' + oldExistYear + ' قفل است؛ ویرایش فاکتور در آن سال مجاز نیست.'); return; }
    var oldNo = existing.no, oldAmt = existing.amount;
    existing.no = no; existing.amount = grand; existing.base = amt; existing.vat = vat; existing.invDate = invDate;
    if (files.length) { existing.files = (existing.files || []).concat(files); existing.file = existing.files[0] ? existing.files[0].name : existing.file; }
    existing.editedAt = faDateTime(); existing.editedBy = curSession().name;
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
    hideModal(); renderInvoices();
    audit('فاکتور', 'ویرایش فاکتور ' + oldNo + ' → ' + no + ' (' + oldAmt.toLocaleString('fa-IR') + ' → ' + grand.toLocaleString('fa-IR') + ' ریال) برای ' + offerNo, no);
    if (typeof ptfToast === 'function') ptfToast('✅ فاکتور ویرایش شد', 'ok');
    window._invEditCd = '';
    return;
  }

  var _offerMeta = (String(offerNo || '') ? getData('ptf_crm_offers').filter(function (x) { return x && String(x.no || '') === String(offerNo); })[0] : null) || {};
  /* v31.7.3 BUG-AUDIT-002-FINANCIAL-CODEGEN: فاکتور با کد TMP ذخیره نمی‌شود —
     شماره رسمی فقط از سرور. اگر pool خالی باشد، کاربر باید refresh/ورود مجدد کند. */
  var _newInvCd = genCode('INV');
  if (/^TMP-(INV)-/.test(String(_newInvCd))) {
    alert('⛔ شماره رسمی فاکتور از سرور دریافت نشده است. اتصال/ورود را برقرار کنید و دوباره تلاش کنید.');
    return;
  }
  var newInv = { cd: _newInvCd, offerNo: offerNo, no: no, amount: grand, base: amt, vat: vat, invDate: invDate,
    buyerCo: _offerMeta.buyerCo || '', offerCurrency: _offerMeta.currency || 'IRR', offerFxBasis: _offerMeta.fxBasis || '', offerFxRateRef: +_offerMeta.fxRateRef || 0,
    files: files, file: files.length ? files[0].name : '', t: faDate(), by: curSession().name };
  /* شرط پیش‌پرداخت پیشنهاد هیچ Receipt یا payment فاکتور نمی‌سازد. */
  invs.unshift(newInv);
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
  /* v19.3 (US-436 AC3): PDF و مشخصات فاکتور مستقیم در پرونده فروش می‌نشیند — مرحله خودکار ۹/۱۰/۱۱ (sfStageOf) */
  try {
    var _deals = getData('ptf_crm_deals');
    var _offerKey = String(offerNo || '').trim();
    var _d = _offerKey ? _deals.filter(function (x) { return x && (String(x.wonOffer || '') === _offerKey || String(x.offerNo || '') === _offerKey); })[0] : null;
    if (_d) {
      _d.docs = _d.docs || [];
      if (files.length && files[0].key && !_d.docs.some(function (x) { return x.key === files[0].key; }))
        _d.docs.push({ name: 'فاکتور رسمی ' + no + ' — ' + files[0].name, key: files[0].key, size: files[0].size || 0, t: faDate(), by: curSession().name, note: 'صادره حسابدار (US-436)' });
      _d.timeline = _d.timeline || [];
      _d.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🧾 فاکتور رسمی ' + no + ' صادر شد — مبلغ کل ' + grand.toLocaleString('fa-IR') + ' ریال (ارزش افزوده: ' + vat.toLocaleString('fa-IR') + ' ریال)' });
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', _deals, { reason: 'w2' }); else setData('ptf_crm_deals', _deals);
    }
  } catch (eD) {}
  // US-141 AC4: نسخه فاکتور به پوشه اسناد مالی پرونده مرتبط (اگر موجود باشد) منتقل می‌شود
  var prjs = getData('ptf_crm_projects');
  var prj = prjs.filter(function (p) { return p.offerNo === offerNo; })[0];
  if (prj) {
    prj.docs = prj.docs || [];
    prj.docs.push({ folder: 'fin', name: 'فاکتور ' + no + (files.length ? ' — ' + files[0].name : ' (سیستمی)'), key: files.length ? files[0].key : null, t: faDate(), by: curSession().name, note: 'ثبت خودکار از ماژول فاکتورها' });
    prj.timeline = prj.timeline || [];
    prj.timeline.push({ t: faDateTime(), by: curSession().name, tx: 'فاکتور ' + no + ' به‌صورت خودکار به پوشه اسناد مالی افزوده شد' });
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_projects', prjs, { reason: 'w2' }); else setData('ptf_crm_projects', prjs);
  }
  hideModal(); renderInvoices();
  audit('فاکتور', 'ثبت فاکتور ' + no + ' برای ' + offerNo, no);
  // US-150 AC6: پیامک «انجام شد» به ارجاع‌دهنده
  var refOffer = (String(offerNo || '') ? getData('ptf_crm_offers').filter(function (x) { return x && String(x.no || '') === String(offerNo); })[0] : null);
  if (refOffer && refOffer.invRef && typeof smsSendSingle === 'function' && confirm('📱 پیامک اطلاع «فاکتور صادر شد» برای ارجاع‌دهنده (' + refOffer.invRef.by + ') ارسال شود؟')) {
    var refMob = typeof smsUserMobileByName === 'function' ? smsUserMobileByName(refOffer.invRef.by) : '';
    if (refMob) {
      smsSendSingle(refMob,
        (refOffer.invRef.role || '') + ' محترم شرکت پیشرو تجهیز فرتاک،\n' +
        'درخواست شما جهت صدور فاکتور رسمی (' + offerNo + ') انجام شد. می‌توانید فاکتور را از طریق سامانه مدیریت یکپارچه دانلود نمایید.\nhttps://pishtaj.ir/crm/',
        function (d) { addLog(d.ok && d.sent ? 'پیامک صدور فاکتور به ' + refOffer.invRef.by + ' ارسال شد' : 'پیامک صدور فاکتور در صف قرار گرفت'); });
    } else alert('⚠️ شماره موبایل ارجاع‌دهنده در کاربران ثبت نشده');
  }
  notify({ toRoles: SENIOR_ROLES, title: 'فاکتور ' + no + ' برای ' + offerNo + ' ثبت شد', kind: 'payment', channels: ['cart'], link: { panel: 'recv' } });
}

/* ============ AC4: مطالبات و وصولی‌ها (تحصیلدار/حسابدار) ============ */
function buildReceivables() {
  return '<div class="ph"><h3>💰 مطالبات و وصولی‌ها</h3></div><div id="rcWrap"></div>';
}
function renderReceivables() {
  var el = document.getElementById('rcWrap');
  if (!el) return;
  var invs = getData('ptf_crm_invoices').filter(function (i) { return i && i.status !== 'void' && i.st !== 'void' && i.void !== true && i.status !== 'superseded'; });
  if (!ptfCanSeeLedger('unofficial')) {
    invs = invs.filter(function (i) { return !i.isUnofficial; });
  }
  var offers = getData('ptf_crm_offers');
  var h = '';
  var totalOpen = 0;
  invs.forEach(function (inv) {
    /* در v2 جزئیات دریافت از دفتر Receipt پرونده نمایش/اصلاح می‌شود، نه آرایهٔ محلی فاکتور. */
    var payRows = window.PTF_SALES_DOMAIN_V2 ? [] : (inv.payments || []).concat(inv.pays || []);
    /* v34.7.18 (AR-INTEGRITY فاز ۳): مانده از منبع واحد PTF.ar می‌آید؛ شامل دریافت‌های پرونده‌ای
       که پیش از این به‌دلیل نبود caseId یا تخصیص‌نیافتنِ ارزش‌افزوده از فاکتور کسر نمی‌شدند. */
    var arState = (window.PTF && PTF.ar && typeof PTF.ar.invoiceState === 'function') ? (function () { try { return PTF.ar.invoiceState(inv); } catch (eAr) { return null; } })() : null;
    var paid = arState ? arState.paid : ptfInvoiceReceivedIRR(inv);
    var remain = arState ? arState.open : Math.max(0, inv.amount - paid);
    var arBadge = '';
    if (arState && arState.stale) arBadge += '<span class="bd" style="background:#fef3c7;color:#92400e" title="تخصیص سرور روی این دستگاه هنوز همگام نشده؛ عدد نمایش‌داده‌شده از بازسازی محلی است">⏳ در انتظار همگام‌سازی</span> ';
    if (arState && !String(inv.caseId || '').trim()) arBadge += '<span class="bd" style="background:#e0f2fe;color:#0369a1" title="این فاکتور شناسهٔ پرونده ندارد؛ از گزارش تسویه قابل اتصال است">🔗 بدون پرونده</span> ';
    var _invOfferNo = String(inv.offerNo || '').trim();
    var o = _invOfferNo ? offers.filter(function (x) { return x && String(x.no || '') === _invOfferNo; })[0] || {} : {};
    /* مبلغ وصولی و مانده عدد دقیق را می‌دهند؛ نمایش درصد، اطلاعات تکراری بود.
       سررسید نیز فقط تا وقتی مطالبه باز است برای پیگیری معنا دارد. */
    if (remain > 0) totalOpen += remain;
    var isOverdue = false;
    if (remain > 0 && inv.dueISO && inv.dueISO < new Date().toISOString().slice(0,10)) isOverdue = true;
    var dueBadge = remain > 0 ? (inv.dueFa
      ? '<span class="bd" style="' + (isOverdue ? 'background:#fee2e2;color:#b91c1c;font-weight:bold' : 'background:#e0f2fe;color:#0369a1') + '">📅 سررسید وصول: ' + escP(inv.dueFa) + (isOverdue ? ' (🔴 سررسید گذشته — US-268)' : '') + '</span>'
      : '<button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#0e7490" onclick="ptfSetInvoiceDue(\'' + inv.cd + '\')">📅 تعیین سررسید وصول</button>') : '';
    var contact = inv.contactApproved
      ? '<div style="font-size:12px;color:#0e7490;margin-top:4px">📞 مسئول پیگیری: ' + escP(inv.contactApproved.nm) + ' — <a href="tel:' + escP(inv.contactApproved.tel) + '" style="direction:ltr">' + escP(inv.contactApproved.tel) + '</a> <small style="color:#94a3b8">(تایید: ' + escP(inv.contactApproved.by) + ')</small></div>'
      : (inv.contactReq
        ? (isSenior()
          ? '<button class="bt" style="padding:3px 9px;font-size:11.5px;margin-top:4px;background:#7c3aed" onclick="approveContact(\'' + inv.cd + '\')">✅ تایید دسترسی تماس (درخواست: ' + escP(inv.contactReq.by) + ')</button>'
          : '<div style="font-size:11.5px;color:#d97706;margin-top:4px">⏳ درخواست دسترسی به اطلاعات تماس در انتظار تایید نقش ارشد</div>')
        : (isSenior() ? '' : '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;margin-top:4px" onclick="reqContact(\'' + inv.cd + '\')">🔐 درخواست اطلاعات تماس برای پیگیری</button>'));
    h += '<div style="background:#fff;border:1px solid var(--brd);border-radius:12px;padding:12px;margin-bottom:8px">' +
      '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">' +
      '<div style="font-size:13px;flex:1;min-width:250px"><b>' + escP(o.buyerCo || inv.buyerCo || '-') + '</b> — فاکتور ' + escP(inv.no) + ' (' + escP(inv.offerNo) + ')' +
      '<div style="font-size:11.5px;color:#64748b">مبلغ فاکتور: ' + (+inv.amount).toLocaleString('fa-IR') + ' ریال | وصولی: ' + paid.toLocaleString('fa-IR') + ' ریال | <b style="color:' + (remain > 0 ? '#dc2626' : '#059669') + '">مانده: ' + remain.toLocaleString('fa-IR') + ' ریال</b></div><div style="margin-top:5px">' + arBadge + dueBadge + '</div>' +
      contact + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:5px">' +
      (remain > 0 ? (window.PTF_SALES_DOMAIN_V2 && inv.caseId ? '<button class="bt" style="padding:4px 10px;font-size:12px" onclick="ptfCaseFinanceOpen(\'' + ptfOnClickArg(inv.caseId) + '\')">+ دریافت از پرونده</button>' : '<button class="bt" style="padding:4px 10px;font-size:12px" onclick="showPayModal(\'' + inv.cd + '\')">+ ثبت وصولی</button>') : '<span class="bd b-st4">✔ تسویه کامل</span>') +
      '</div></div>' +
      (payRows.length ? '<div style="margin-top:6px;font-size:11.5px;color:#475569">' + payRows.map(function (p, pi) {
        var payLabel = p.status === 'reversal' ? '↩ ابطال وصولی' : (p.voided ? '⛔ وصولی ابطال‌شده' : (p.how || 'دریافت'));
        var payAction = (!p.voided && p.status !== 'reversal' && typeof window.ptfCanInvoicePayVoid === 'function' && window.ptfCanInvoicePayVoid())
          ? ' <button class="bt bt-o" style="padding:1px 6px;font-size:10px;color:#dc2626" onclick="ptfInvoicePayVoidPrompt(\'' + ptfOnClickArg(inv.cd) + '\',\'' + ptfOnClickArg(p.cd || pi) + '\')">ابطال</button>' : '';
        return '◽ ' + escP(p.t) + ' — ' + (+p.amt).toLocaleString('fa-IR') + ' ریال (' + escP(payLabel) + ') ثبت: ' + escP(p.by) + payAction + (p.voidReason ? ' <small>— دلیل: ' + escP(p.voidReason) + '</small>' : '');
      }).join('<br>') + '</div>' : '') +
      '</div>';
  });
  var totalOverdue = 0;
  invs.forEach(function(x){
    var _st = (window.PTF && PTF.ar && typeof PTF.ar.invoiceState === 'function') ? (function(){ try { return PTF.ar.invoiceState(x); } catch (e) { return null; } })() : null;
    var _open = _st ? _st.open : Math.max(0, (+x.amount || 0) - ptfInvoiceReceivedIRR(x));
    if (_open > 0 && x.dueISO && x.dueISO < new Date().toISOString().slice(0,10)) totalOverdue += _open;
  });
  var head = '<div style="background:#fff8f5;border:1px solid #fecaca;border-radius:12px;padding:10px 14px;margin-bottom:10px;font-size:13.5px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px"><span>جمع مطالبات باز: <b style="color:#dc2626">' + totalOpen.toLocaleString('fa-IR') + ' ریال</b>' + (typeof window.ptfArReconcileOpen === 'function' ? ' <button class="bt bt-o" style="padding:2px 8px;font-size:11px" onclick="ptfArReconcileOpen()">🧮 تسویه و مغایرت</button>' : '') + '</span>' + (totalOverdue ? '<span style="color:#b91c1c;font-weight:bold">🔴 سررسید گذشته: ' + totalOverdue.toLocaleString('fa-IR') + ' ریال</span>' : '') + '</div>';
  el.innerHTML = (invs.length ? head : '') + (h || '<div style="text-align:center;color:#94a3b8;padding:24px">فاکتوری ثبت نشده</div>');
}
function showPayModal(invCd) {
  var inv = getData('ptf_crm_invoices').filter(function (i) { return i.cd === invCd || i._id === invCd; })[0] || {};
  if (window.PTF_SALES_DOMAIN_V2) {
    var receiptCaseId = String(inv.caseId || '').trim();
    if (!receiptCaseId) {
      var offerRef = String(inv.offerNo || '').trim();
      var linkedCases = (getData('ptf_crm_deals') || []).filter(function (c) {
        return c && offerRef && (String(c.wonOffer || '') === offerRef || String(c.offerNo || '') === offerRef);
      });
      if (linkedCases.length === 1) receiptCaseId = String(linkedCases[0]._id || linkedCases[0].cd || '');
    }
    if (receiptCaseId && typeof window.ptfCaseFinanceOpen === 'function') {
      window.ptfCaseFinanceOpen(receiptCaseId);
    } else {
      alert('⛔ برای ثبت دریافت، ابتدا فاکتور را از «تسویه و مغایرت» به پروندهٔ فروش یکتا متصل کنید. دریافت مستقیم روی فاکتور مجاز نیست.');
    }
    return;
  }
  var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:460px">' +
    '<h3>💵 ثبت وصولی ریالی</h3>' +
    '<div class="fr"><div class="fld"><label>مبلغ (ریال) *</label><input type="text" inputmode="numeric" data-money="1" autocomplete="off" id="nPayAmt" style="direction:ltr"></div>' +
    '<div class="fld"><label>روش</label><select id="nPayHow" onchange="var w=document.getElementById(\'nPayChWrap\');if(w)w.style.display=this.value===\'چک\'?\'block\':\'none\'"><option>حواله بانکی</option><option>چک</option><option>نقد</option><option>سایر</option></select></div></div>' +
    '<div id="nPayChWrap" style="display:none;background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:8px 10px;margin-top:6px">' +
    '<div class="fr"><div class="fld"><label>شماره / صیادی چک *</label><input id="nPayChNo" dir="ltr" style="direction:ltr"></div>' +
    '<div class="fld"><label>سررسید (شمسی)</label>' + (typeof ptfDatePicker === 'function' ? ptfDatePicker('nPayChDue', '') : '<input id="nPayChDue" placeholder="۱۴۰۵/۰۶/۳۰">') + '</div></div>' +
    '<div class="fld"><label>بانک / شعبه</label><input id="nPayChBank"></div>' +
    '<div class="fld"><label>📎 عکس/کپی چک (اختیاری)</label><div id="nPayChFileWrap" style="min-height:38px;border:1.5px dashed var(--brd);border-radius:10px;padding:8px;background:#fff"></div></div>' +
    '<small style="color:#0369a1">این چک به‌عنوان «چک وارده» در ماژول چک ثبت و پیگیری می‌شود.</small></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
    '<button class="bt" onclick="savePay(\'' + invCd + '\')">ثبت</button></div></div></div>';
  document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  window._nPayChFiles = [];
  try { if (typeof attachUploadWidget === 'function') attachUploadWidget('nPayChFileWrap', 'cheques/', function (f) { if (f) window._nPayChFiles.push(f); }); } catch (eU) {}
}
function savePay(invCd) {
  var amt = ptfNum(document.getElementById('nPayAmt').value);
  if (!amt) { alert('مبلغ الزامی است'); return; }
  var invs = getData('ptf_crm_invoices');
  var inv = invs.filter(function (i) { return i.cd === invCd; })[0];
  if (!inv) return;
  if (window.PTF_SALES_DOMAIN_V2) {
    alert('⛔ ثبت مستقیم دریافت روی فاکتور غیرفعال است. دریافت قطعی را از حساب پرونده و به‌صورت Receipt ریالی ثبت کنید.');
    return;
  }
  /* این مسیر فقط fallback نسخه‌های قدیمی پیش از sales-domain-v2 است. */
  var invYear = typeof ptfFiscalYearOf === 'function' ? ptfFiscalYearOf(inv.invDate || inv.dateISO || inv.t || '') : ((String(inv.invDate || inv.dateISO || inv.t || '').match(/(13|14)\d{2}/) || [])[0] || '');
  if (invYear && typeof ptfFiscalYearLocked === 'function' && ptfFiscalYearLocked(invYear)) { alert('🔒 سال مالی ' + invYear + ' قفل است؛ ثبت وصولی مستقیم در آن سال مجاز نیست.'); return; }
  var paid = ptfInvoiceReceivedIRR(inv);
  if (paid + amt > inv.amount) { alert('مبلغ از مانده فاکتور بیشتر است (مانده: ' + (inv.amount - paid).toLocaleString('fa-IR') + ')'); return; }
  var howSel = ((document.getElementById('nPayHow') || {}).value || 'حواله بانکی');
  inv.payments = inv.payments || [];
  var payRec = { cd: genCode('RPAY'), amt: amt, how: howSel, t: faDate(), by: curSession().name, status: 'posted', sourcePath: 'legacy_receivables' };
  /* CHQ-MOD-001 (گام ۴): اگر روش «چک» است، چک وارده ساخته و به وصولی لینک می‌شود */
  if (payRec.how === 'چک' && typeof window.ptfChequeCreate === 'function') {
    var chNo = ((document.getElementById('nPayChNo') || {}).value || '').trim();
    if (!chNo) { alert('⚠️ برای وصول با چک، شماره/شناسه صیادی الزامی است.'); return; }
    var due = ((document.getElementById('nPayChDue') || {}).value || '').trim();
    var buyerCo = ofr.buyerCo || '';
    var ch = window.ptfChequeCreate('received', {
      no: chNo, sayad: chNo, amt: amt, bank: ((document.getElementById('nPayChBank') || {}).value || '').trim(),
      dueISO: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : '',
      dueFa: /^\d{4}\/\d{1,2}\/\d{1,2}$/.test(due) ? due : '',
      payerName: buyerCo || ofr.buyerCd || '', sourceCustomerCd: ofr.buyerCd || '', sourceInvoiceCd: invCd,
      invoiceCd: invCd, receiptCd: payRec.cd, kind: 'finance', ownership: 'received', st: 'open',
      files: (window._nPayChFiles || []).slice()
    });
    payRec.chequeCd = ch.cd;
  }
  inv.payments.push(payRec);
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
  hideModal(); renderReceivables();
  audit('وصولی', 'ثبت وصولی ' + amt.toLocaleString('fa-IR') + ' برای فاکتور ' + inv.no, inv.no);
  var newPaid = paid + amt;
  if (newPaid >= inv.amount) notify({ toRoles: SENIOR_ROLES, title: '✅ فاکتور ' + inv.no + ' تسویه کامل شد', kind: 'payment', channels: ['cart'] });
}

/* FIN-WF-006 / FIN-EX-03: ابطال وصولی مشتری بدون حذف فاکتور.
   اصلاح به‌صورت یک رویداد منفی ثبت می‌شود تا مانده و تاریخچه هر دو قابل ردیابی بمانند. */
window.ptfCanInvoicePayVoid = function () {
  var r = typeof curRole === 'function' ? curRole() : '';
  return ['admin', 'chairman', 'ceo', 'commercial', 'accountant', 'collector'].indexOf(r) > -1;
};
window.ptfInvoicePayVoid = function (invCd, payRef, reason) {
  if (!ptfCanInvoicePayVoid()) return { ok: false, why: 'role' };
  var invs = getData('ptf_crm_invoices');
  var inv = invs.filter(function (i) { return i.cd === invCd; })[0];
  if (!inv) return { ok: false, why: 'invoice' };
  var rawDate = String(inv.invDate || inv.dateISO || inv.t || '');
  var ym = typeof ptfFiscalYearOf === 'function' ? ptfFiscalYearOf(rawDate) : ((rawDate.match(/(13|14)\d{2}/) || [])[0] || '');
  if (ym && (getData('ptf_crm_fiscal_snapshots') || []).some(function (s) { return s && s.locked && String(s.year) === ym; })) return { ok: false, why: 'locked', year: ym };
  var rows = (inv.payments || []).concat(inv.pays || []);
  var idx = -1;
  rows.some(function (p, i) {
    if (String(p.cd || '') === String(payRef) || String(i) === String(payRef)) { idx = i; return true; }
    return false;
  });
  if (idx < 0) return { ok: false, why: 'payment' };
  var p = rows[idx];
  if (p.status === 'reversal' || p.voided) return { ok: false, why: 'already' };
  reason = String(reason || '').trim();
  if (!reason) return { ok: false, why: 'reason' };
  var realPayments = inv.payments || [];
  var realIdx = realPayments.indexOf(p);
  if (realIdx < 0) return { ok: false, why: 'legacy' };
  var reversal = { cd: genCode('RPVOID'), amt: -(+p.amt || 0), how: 'ابطال وصولی', t: faDate(), by: curSession().name, status: 'reversal', voidRef: p.cd || String(payRef), voidReason: reason };
  p.voided = true; p.voidedAt = faDateTime(); p.voidedBy = curSession().name; p.voidReason = reason; p.reversalCd = reversal.cd;
  realPayments.push(reversal);
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
  try { audit('وصولی', 'ابطال وصولی ' + (p.cd || payRef) + ' برای فاکتور ' + inv.no + ' — دلیل: ' + reason, reversal.cd); } catch (e) {}
  return { ok: true, reversalCd: reversal.cd };
};
window.ptfInvoicePayVoidPrompt = function (invCd, payRef) {
  var reason = prompt('دلیل ابطال این وصولی را وارد کنید:', 'اشتباه ثبت');
  if (reason === null) return;
  var res = ptfInvoicePayVoid(invCd, payRef, reason);
  var msg = { role: '⛔ نقش شما مجاز به ابطال وصولی نیست.', invoice: '⛔ فاکتور پیدا نشد.', payment: '⛔ وصولی پیدا نشد.', already: '⛔ این وصولی قبلاً ابطال شده است.', reason: '⛔ دلیل ابطال الزامی است.', legacy: '⛔ رکورد legacy بدون آرایهٔ قابل اصلاح است.', locked: '🔒 سال مالی ' + (res.year || '') + ' قفل است؛ ابطال مستقیم مجاز نیست.' };
  if (!res.ok) { alert(msg[res.why] || '⛔ ابطال انجام نشد'); return; }
  renderReceivables();
  if (typeof ptfToast === 'function') ptfToast('ابطال وصولی ثبت شد و ماندهٔ فاکتور بازسازی شد', 'ok');
};

/* فاز ۲ / گام ۷ (crm/DESIGN-OFFICIAL-UNOFFICIAL-SEPARATION-PHASE2.md بند ۱۱):
   ابطال فاکتور فروش رسمی — نرم (status:'void')، نه حذف فیزیکی؛ رکورد برای
   ردپای audit حفظ می‌شود اما در همه‌ی گزارش‌ها/لیست‌ها (renderInvoices،
   renderReceivables، customer-finance.js، fiscal.js، working-capital.js،
   commission.js، ...) فیلتر می‌شود چون همگی status!=='void' را چک می‌کنند. */
/* v34.7.26 (S1/F1-5): این تعریف از v35 هرگز اجرا نمی‌شود — crm/official-invoice-v2.js
   (که در index.html بعد از rbac.js بارگذاری می‌شود) window.ptfInvoiceVoid را بازنویسی
   می‌کند. برای رفع ابهام «کدام تابع اجرا می‌شود» نام آن به Legacy تغییر کرد؛ هیچ
   فراخوان زنده‌ای به آن وجود ندارد و رفتار سامانه تغییر نمی‌کند. */
window.ptfInvoiceVoidLegacy = function (invCd) {
  if (!isSenior()) { alert('⛔ ابطال فاکتور فروش رسمی فقط برای مدیران ارشد مجاز است'); return; }
  var invs = getData('ptf_crm_invoices');
  var inv = invs.filter(function (i) { return i.cd === invCd; })[0];
  if (!inv) { alert('⛔ فاکتور یافت نشد'); return; }
  if (inv.status === 'void') { alert('این فاکتور قبلاً ابطال شده است'); return; }
  var paidSum = ptfInvoiceReceivedIRR(inv);
  if (paidSum > 0) { alert('⛔ این فاکتور دارای وصولی است؛ ابتدا وصولی‌ها را ابطال کنید یا از سند اصلاحی سال مالی استفاده کنید.'); return; }
  var invYear = typeof ptfFiscalYearOf === 'function' ? ptfFiscalYearOf(inv.invDate || inv.t || '') : ((String(inv.invDate || inv.t || '').match(/(13|14)\d{2}/) || [])[0] || '');
  if (invYear && typeof ptfFiscalYearLocked === 'function' && ptfFiscalYearLocked(invYear)) { alert('🔒 سال مالی ' + invYear + ' قفل است؛ ابطال فاکتور در آن سال مجاز نیست. از سند اصلاحی استفاده کنید.'); return; }
  var reason = prompt('دلیل ابطال فاکتور «' + inv.no + '» را وارد کنید:', 'اشتباه ثبت');
  if (reason === null) return;
  if (!reason.trim()) { alert('⛔ دلیل ابطال الزامی است'); return; }
  inv.status = 'void'; inv.voidAt = faDateTime(); inv.voidBy = curSession().name; inv.voidReason = reason.trim();
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
  try { audit('فاکتور', 'ابطال فاکتور ' + inv.no + ' — ' + (inv.amount || 0).toLocaleString('fa-IR') + ' ریال — دلیل: ' + reason.trim(), inv.cd); } catch (e) {}
  renderInvoices();
  if (typeof ptfToast === 'function') ptfToast('فاکتور ابطال شد', 'ok');
};

// درخواست/تایید دسترسی تماس (AC4)
function reqContact(invCd) {
  var invs = getData('ptf_crm_invoices');
  invs.forEach(function (i) { if (i.cd === invCd) i.contactReq = { by: curSession().name, t: faDate() }; });
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
  renderReceivables();
  notify({ toRoles: SENIOR_ROLES, title: 'درخواست دسترسی به اطلاعات تماس برای پیگیری مطالبات', body: 'درخواست‌کننده: ' + curSession().name, kind: 'contact_req', channels: ['cart'], link: { panel: 'recv' }, actionable: true });
  audit('مطالبات', 'درخواست دسترسی اطلاعات تماس', invCd);
}
function approveContact(invCd) {
  if (!isSenior()) { alert('فقط نقش‌های ارشد می‌توانند تایید کنند'); return; }
  var invs = getData('ptf_crm_invoices');
  var inv = invs.filter(function (i) { return i.cd === invCd; })[0];
  if (!inv || !inv.contactReq) return;
  var _invOfferNo = String(inv.offerNo || '').trim();
  var o = _invOfferNo ? getData('ptf_crm_offers').filter(function (x) { return x && String(x.no || '') === _invOfferNo; })[0] : null;
  var cust = o ? getData('ptf_crm_customers').filter(function (c) { return c.cd === o.buyerCd; })[0] : null;
  var pp = cust ? primaryPerson(cust) : null;
  var nm = prompt('نام شخص مجاز برای پیگیری:', pp ? pp.nm : '');
  if (!nm) return;
  var tel = prompt('شماره تماس:', pp && pp.tels && pp.tels.length ? pp.tels[0].n : (pp && pp.mobs && pp.mobs.length ? pp.mobs[0].n : ''));
  if (!tel) return;
  inv.contactApproved = { nm: nm, tel: tel, by: curSession().name, t: faDate() };
  delete inv.contactReq;
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
  renderReceivables();
  audit('مطالبات', 'تایید دسترسی تماس (' + nm + ') برای فاکتور ' + inv.no, invCd);
  notify({ toRoles: ['accountant', 'collector'], title: 'دسترسی تماس برای پیگیری فاکتور ' + inv.no + ' تایید شد', kind: 'contact_ok', channels: ['cart'], link: { panel: 'recv' } });
}


/* ============ US-124 AC6: نمای درخواست‌های دارای اقلام ============ */
function buildInquiries() {
  return '<div class="ph"><h3>📋 درخواست‌های دارای اقلام (Inquiry)</h3></div><div id="inqWrap"></div>';
}
function renderInquiries() {
  var el = document.getElementById('inqWrap');
  if (!el) return;
  var iq = getData('ptf_crm_inqitems');
  var offers = getData('ptf_crm_offers');
  var groups = {};
  iq.forEach(function (r) {
    groups[r.inqNo] = groups[r.inqNo] || { items: 0, t: r.t };
    groups[r.inqNo].items++;
  });
  var keys = Object.keys(groups);
  if (!keys.length) { el.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:24px">درخواستی ثبت نشده — در ماژول کالاها، اکسل را با شماره درخواست ایمپورت کنید</div>'; return; }
  var h = '<div class="tb2"><table><thead><tr><th>شماره درخواست</th><th>اقلام</th><th>تاریخ ایمپورت</th><th>وضعیت پیشنهاد</th></tr></thead><tbody>';
  keys.forEach(function (k) {
    var to = offers.filter(function (o) { return o.inqNo === k && o.kind === 'TO'; })[0];
    var co = offers.filter(function (o) { return o.inqNo === k && o.kind === 'CO'; })[0];
    var st = co ? '💰 CO صادر شده (' + co.no + ')' : to ? '🔧 TO صادر شده (' + to.no + ')' : '<span style="color:#d97706">⏳ بدون پیشنهاد</span>';
    h += '<tr><td><b>' + escP(k) + '</b></td><td>' + groups[k].items + '</td><td>' + escP(groups[k].t || '-') + '</td><td>' + st + '</td></tr>';
  });
  el.innerHTML = h + '</tbody></table></div>';
}

/* ============ US-116: پرونده فروش (Deal) — چرخه پس از فروش ============ */
function buildDeals() {
  return '<div class="ph"><h3>📁 پرونده‌های فروش (پس از ابلاغ سفارش)</h3>' +
    '<div class="sb2"><button class="bt" onclick="showDealModal()">+ پرونده از CO برنده</button></div></div>' +
    '<div id="dealWrap"></div>';
}
function renderDeals() {
  var el = document.getElementById('dealWrap');
  if (!el) return;
  var deals = getData('ptf_crm_deals');
  var h = '';
  deals.forEach(function (d) {
    var steps = ['won', 'ship', 'invoice', 'settle'];
    var stepLb = { won: 'ابلاغ سفارش', ship: 'تحویل/ارسال', invoice: 'فاکتور', settle: 'تسویه' };
    var flow = steps.map(function (s) {
      var ev = (d.events || []).filter(function (e) { return e.step === s; })[0];
      return '<span style="padding:3px 10px;border-radius:9px;font-size:11px;' +
        (ev ? 'background:#ecfdf5;color:#047857;border:1px solid #10b981' : 'background:#f1f5f9;color:#94a3b8') + '">' +
        (ev ? '✓ ' : '') + stepLb[s] + (ev ? ' — ' + ev.t : '') + '</span>';
    }).join(' ← ');
    h += '<div style="background:#fff;border:1px solid var(--brd);border-radius:12px;padding:12px;margin-bottom:8px">' +
      '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center">' +
      '<div style="font-size:13px"><b>' + escP(d.cd) + '</b> — ' + escP(d.buyerCo || '-') +
      (d.formal === false ? ' <span class="bd" style="background:#fef3c7;color:#b45309">غیررسمی</span>' : '') +
      '<div style="font-size:11px;color:#64748b;margin:4px 0">CO مبدا: ' + escP(d.offerNo || '-') + ' | ایجاد: ' + escP(d.t) + '</div>' +
      '<div style="margin-top:6px">' + flow + '</div></div>' +
      '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
      '<button class="bt bt-o" style="padding:4px 9px;font-size:12px" onclick="dealAddEvent(\'' + d.cd + '\',\'ship\')">🚚 ثبت ارسال</button>' +
      (d.formal !== false ? '<button class="bt bt-o" style="padding:4px 9px;font-size:12px" onclick="dealAddEvent(\'' + d.cd + '\',\'invoice\')">🧾 فاکتور</button>' : '<button class="bt bt-o" style="padding:4px 9px;font-size:12px" onclick="dealAddEvent(\'' + d.cd + '\',\'invoice\')">🧾 رسید داخلی</button>') +
      '<button class="bt bt-o" style="padding:4px 9px;font-size:12px" onclick="dealAddEvent(\'' + d.cd + '\',\'settle\')">💵 تسویه</button>' +
      '</div></div>' +
      ((d.events || []).length ? '<div style="margin-top:8px;font-size:11.5px;color:#475569;border-top:1px dashed var(--brd);padding-top:6px">' +
        d.events.map(function (e) {
          return '◽ <b>' + (e.step === 'ship' ? '🚚 ارسال' : e.step === 'invoice' ? '🧾 ' + (d.formal === false ? 'رسید ' + escP(e.intNo || '') : 'فاکتور ' + escP(e.no || '')) : e.step === 'settle' ? '💵 تسویه' : 'ابلاغ') + '</b> — ' + escP(e.t) + ' — ' + escP(e.by || '') +
            (e.note ? ' | ' + escP(e.note) : '') +
            (e.waybill ? ' | بیجک/بارنامه: ' + escP(e.waybill) + (e.carrier ? ' (' + escP(e.carrier) + ')' : '') : '') +
            ((e.files || []).length ? ' | ' + e.files.map(function (f) { return '<a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key || '') + '\')" style="color:#0e7490">📎' + escP(f.name) + '</a>'; }).join(' ') : '');
        }).join('<br>') + '</div>' : '') +
      '</div>';
  });
  el.innerHTML = h || '<div style="text-align:center;color:#94a3b8;padding:24px">پرونده‌ای نیست — از CO برنده پرونده بسازید</div>';
}

function showDealModal() {
  var cos = getData('ptf_crm_offers').filter(function (o) { return o.kind === 'CO' && o.st === 'won'; });
  if (!cos.length) { alert('هیچ CO برنده‌ای وجود ندارد.\nابتدا در ماژول پیشنهادها وضعیت CO را «برنده» کنید.'); return; }
  var opts = cos.map(function (o) { return '<option value="' + escP(o.no) + '">' + escP(o.no) + ' — ' + escP(o.buyerCo || '') + '</option>'; }).join('');
  var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:480px">' +
    '<h3>📁 تشکیل پرونده فروش</h3>' +
    '<div class="fld"><label>CO برنده</label><select id="nDlCo">' + opts + '</select></div>' +
    '<div class="fld"><label>نوع فروش</label><select id="nDlFormal"><option value="1">رسمی (با فاکتور)</option><option value="0">غیررسمی (بدون فاکتور — رسید داخلی)</option></select></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
    '<button class="bt" onclick="saveDeal()">تشکیل پرونده</button></div></div></div>';
  document.getElementById('panels').insertAdjacentHTML('beforeend', html);
}
function saveDeal() {
  var no = document.getElementById('nDlCo').value;
  var formal = document.getElementById('nDlFormal').value === '1';
  var o = getData('ptf_crm_offers').filter(function (x) { return x.no === no; })[0];
  var deals = getData('ptf_crm_deals');
  if (deals.filter(function (d) { return d.offerNo === no; }).length) { alert('برای این CO قبلاً پرونده ساخته شده'); return; }
  deals.unshift({ cd: genCode('DEAL'), offerNo: no, buyerCo: o ? o.buyerCo : '', formal: formal,
    t: faDate(), by: curSession().name, events: [{ step: 'won', t: faDate(), by: curSession().name }] });
  if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', deals, { reason: 'w2' }); else setData('ptf_crm_deals', deals);
  hideModal(); renderDeals();
  audit('پرونده فروش', 'تشکیل پرونده برای ' + no + (formal ? ' (رسمی)' : ' (غیررسمی)'), no);
}

function dealAddEvent(cd, step) {
  var deals = getData('ptf_crm_deals');
  var d = deals.filter(function (x) { return x.cd === cd; })[0];
  if (!d) return;
  function commit(ev) {
    d.events = d.events || [];
    d.events.push(ev);
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', deals, { reason: 'w2' }); else setData('ptf_crm_deals', deals);
    renderDeals();
    audit('پرونده فروش', 'ثبت مرحله ' + step + ' برای ' + cd, cd);
    if (typeof ptfToast === 'function') ptfToast('مرحله ثبت شد', 'ok');
  }
  var base = { step: step, t: faDate(), by: curSession().name };
  // US-153: مودال استاندارد به‌جای prompt های زنجیره‌ای
  if (typeof ptfDialog !== 'function') { commit(base); return; }
  if (step === 'ship') {
    ptfDialog({
      title: '🚚 ثبت ارسال / تحویل',
      fields: [
        { id: 'wtype', label: 'نوع ارسال', type: 'select', options: [
          { v: '1', lb: 'ارسال توسط ما (بیجک/بارنامه)' }, { v: '2', lb: 'تحویل درب انبار' }, { v: '3', lb: 'حمل توسط خریدار' }] },
        { id: 'waybill', label: 'شماره بیجک/بارنامه (برای ارسال توسط ما)', dir: 'ltr' },
        { id: 'carrier', label: 'نام باربری (اختیاری)' }
      ],
      onOk: function (v) {
        var ev = base;
        if (v.wtype === '1') { ev.waybill = v.waybill; ev.carrier = v.carrier; ev.note = 'ارسال توسط شرکت'; }
        else ev.note = v.wtype === '2' ? 'تحویل درب انبار' : 'حمل توسط خریدار';
        commit(ev);
      }
    });
  } else if (step === 'invoice') {
    if (d.formal === false) {
      base.intNo = 'PTF-INT-' + Math.floor(100 + Math.random() * 900);
      base.note = 'رسید فروش داخلی (غیررسمی)';
      commit(base);
    } else {
      ptfDialog({
        title: '🧾 ثبت فاکتور پرونده',
        fields: [{ id: 'no', label: 'شماره فاکتور حسابداری', required: true, dir: 'ltr' }],
        onOk: function (v) { base.no = v.no; commit(base); }
      });
    }
  } else if (step === 'settle') {
    ptfDialog({
      title: '💵 ثبت تسویه',
      fields: [{ id: 'note', label: 'توضیح تسویه (اختیاری)', type: 'textarea', rows: 2 }],
      onOk: function (v) { base.note = v.note; commit(base); }
    });
  } else commit(base);
}

/* ============ اعمال RBAC روی UI ============ */
var PANEL_IDS = ['dash', 'rfq', 'sup', 'cust', 'leads', 'rem', 'prod', 'off', 'orders', 'fin', 'users', 'set', 'buyq', 'inv', 'recv', 'cart'];
function applyRbac() {
  var r = roleDef();
  document.querySelectorAll('.sb-i').forEach(function (btn) {
    var oc = btn.getAttribute('onclick') || '';
    var m = oc.match(/goPanel\('([a-z]+)'/);
    if (!m) return;
    var id = m[1];
    // orders و fin = گزارش مالی/سود
    var allowed;
    if (id === 'orders' || id === 'fin') allowed = r.finance;
    else if (id === 'users' || id === 'set') allowed = r.users || (r.panels === '*' && id === 'set');
    else allowed = canPanel(id);
    btn.style.display = allowed ? '' : 'none';
  });
  // پنل پیش‌فرض نقش‌های محدود
  if (r.panels !== '*' && r.panels.indexOf('dash') < 0) {
    setTimeout(function () { goPanelByName(r.panels[0]); }, 200);
  }
}

/* ============ اتصال به روتینگ اصلی ============ */
(function () {
  // پنل‌های جدید به goPanel اضافه می‌شوند (منکی‌پچ)
  var _goPanel = window.goPanel;
  window.goPanel = function (id, btn) {
    // گارد دسترسی (AC6 سمت کلاینت؛ گارد سرور در api/crm.php فاز بعد)
    var r = roleDef();
    var allowed;
    if (id === 'orders' || id === 'fin') allowed = r.finance;
    else if (id === 'users') allowed = r.users;
    else allowed = canPanel(id) || id === 'set';
    if (!allowed) { alert('⛔ نقش «' + r.lb + '» به این بخش دسترسی ندارد'); return; }
    if (id === 'cart' || id === 'buyq' || id === 'inv' || id === 'recv' || id === 'inqs' || id === 'deals') {
      var btns = document.querySelectorAll('.sb-i');
      for (var i = 0; i < btns.length; i++) btns[i].classList.remove('act');
      if (btn) btn.classList.add('act');
      var titles = { cart: '🗂 کارتابل', buyq: '🛒 قیمت‌های خرید', inv: '🧾 فاکتورها', recv: '💰 مطالبات', inqs: '🧾 اقلام درخواست‌ها', deals: '📁 پرونده‌های فروش' };
      document.getElementById('pgTitle').textContent = titles[id];
      /* v13.2 (US-322): پرونده‌های فروش v2 در salesfiles.js — override پنجره‌ای مقدم است */
      var builders = { cart: buildCartable, buyq: buildBuyQuotes, inv: buildInvoices, recv: buildReceivables, inqs: buildInquiries, deals: (window.buildDeals || buildDeals) };
      document.getElementById('panels').innerHTML = builders[id]();
      var renders = { cart: renderCartable, buyq: renderBuyQuotes, inv: renderInvoices, recv: renderReceivables, inqs: renderInquiries, deals: (window.renderDeals || renderDeals) };
      renders[id]();
      return;
    }
    _goPanel(id, btn);
  };
  // بازنویسی مدیریت کاربران
  if (typeof renderUsers === 'function') window.renderUsers = renderUsers2;
  // دکمه + کاربر جدید → مودال جدید
  var _showModal = window.showModal;
  window.showModal = function (id) {
    if (id === 'uMd') { showUserModal2(); return; }
    _showModal(id);
  };
  // اعمال دسترسی پس از ورود
  var _showCrm = window.showCrm;
  window.showCrm = function () {
    _showCrm();
    setTimeout(function () { applyRbac(); updateCartBadge(); }, 300);
  };
  // اگر از قبل لاگین است
  setTimeout(function () {
    if (document.getElementById('crmL') && document.getElementById('crmL').style.display !== 'none') {
      applyRbac(); updateCartBadge();
    }
  }, 500);
})();


window.ptfSetInvoiceDue = function (invCd) {
  var invs = getData('ptf_crm_invoices');
  var inv = invs.filter(function (i) { return i.cd === invCd; })[0];
  if (!inv) return;
  ptfDialog({
    title: '📅 تعیین تاریخ سررسید وصول مطالبات — فاکتور ' + escP(inv.no),
    fields: [
      { id: 'dueFa', label: 'تاریخ سررسید (شمسی) *', datePicker: true, value: inv.dueFa || inv.dueISO || '', required: true },
      { id: 'dueISO', label: 'تاریخ میلادی معادل (اختیاری)', type: 'date', gregorian: true, value: inv.dueISO || '', dir: 'ltr' }
    ],
    okText: 'ثبت سررسید',
    onOk: function (v) {
      var dueFa = (v.dueFa || '').trim();
      if (!dueFa) { alert('تاریخ سررسید الزامی است'); return; }
      inv.dueFa = dueFa;
      inv.dueISO = (v.dueISO || '').trim() || (typeof ptfJToISO === 'function' ? ptfJToISO(dueFa) : '');
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invs, { reason: 'w3' }); else setData('ptf_crm_invoices', invs);
      audit('مطالبات', 'ثبت سررسید وصول فاکتور ' + inv.no + ' برای تاریخ ' + dueFa, inv.cd);
      if (typeof ptfToast === 'function') ptfToast('📅 تاریخ سررسید وصول مطالبات ثبت شد', 'ok');
      renderReceivables();
    }
  });
};
