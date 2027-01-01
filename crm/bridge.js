/* =====================================================================
   PTF CRM — Sprint 69 (bridge.js)
   US-133: اتصال واقعی سایت ↔ CRM (تامین‌کننده + استعلام از سایت)
   US-136: بازطراحی ثبت RFQ + رفع باگ تغییر وضعیت + انتقال به پیشنهادها
   US-137: مشتریان (حقیقی/حقوقی)
   US-138: صندوق پیام لحظه‌ای + کارتابل زیر داشبورد + دینگ
   US-139: جریان ارجاع درخواست
   ===================================================================== */
(function () {
  'use strict';
  var API = '../api/crm.php';
  var SALES_ROLES = ['admin', 'chairman', 'ceo', 'commercial', 'sales'];
  /* v34.8.8/F4 — event/inbox polling is read-only but used to overlap silently:
     the old interval flag was cleared immediately after starting fetch. Keep one
     request in flight, add a bounded timeout/backoff, and retain a structured local
     transport diagnostic without touching business collections. */
  var eventInFlight = false, eventFailCount = 0, eventRetryAt = 0;
  var inboxInFlight = false, inboxPromise = null, inboxWaiters = [], inboxFailCount = 0, inboxRetryAt = 0;
  var inboxMoreInFlight = false;
  function bridgeNotePollError(scope, error) {
    try {
      localStorage.setItem('ptf_bridge_last_error', JSON.stringify({
        scope: scope,
        t: new Date().toISOString(),
        status: error && error.status || 0,
        reason: error && error.reason || '',
        error: String(error && error.message || error || 'network')
      }));
    } catch (e) {}
  }
  function bridgeBackoff(failures) { return Math.min(120000, 2000 * Math.pow(2, Math.max(0, Math.min(6, failures - 1)))); }
  function bridgeFetchJson(url, options, scope) {
    options = options || {};
    var controller = null, timer = null;
    try { if (typeof AbortController === 'function') controller = new AbortController(); } catch (eAbort) {}
    if (controller) timer = setTimeout(function () { try { controller.abort(); } catch (eAbortTimer) {} }, 20000);
    var fetchOptions = Object.assign({}, options);
    if (controller) fetchOptions.signal = controller.signal;
    return fetch(url, fetchOptions).then(function (response) {
      return response.json().then(function (data) {
        if (response && response.ok === false) {
          var httpError = new Error((data && (data.error || data.reason)) || ('HTTP ' + response.status));
          httpError.status = response.status; httpError.payload = data; throw httpError;
        }
        if (!data || data.ok === false) {
          var apiError = new Error((data && (data.error || data.reason)) || 'API request rejected');
          apiError.status = response.status; apiError.payload = data; throw apiError;
        }
        return data;
      });
    }).catch(function (error) {
      error = error || new Error('network');
      error.reason = error.name === 'AbortError' ? 'timeout' : (error.reason || 'transport');
      error.scope = scope || '';
      bridgeNotePollError(scope || 'bridge', error);
      throw error;
    }).then(function (data) {
      if (timer) clearTimeout(timer);
      return data;
    }, function (error) {
      if (timer) clearTimeout(timer);
      throw error;
    });
  }
  var RFQ_CATS = ['پایپینگ', 'شیرآلات', 'برق', 'ابزار دقیق', 'پمپ و کمپرسور', 'گسکت و آب‌بندی', 'سایر'];
  /* v34.39.86 (MAIL-TO-RFQ): فهرست حوزه‌ها برای پنل ایمیل هم لازم است؛
     یک مرجع، دو مصرف — تا فهرست‌ها از هم جدا نشوند. */
  window.PTF_RFQ_CATS = RFQ_CATS;
  var RFQ_STATUSES = [
    { v: 'st1', t: '🔴 دریافت اولیه' },
    { v: 'st2', t: '🔵 بررسی فنی' },
    { v: 'stTO', t: '🔧 صدور پیشنهاد فنی (TO)' },
    { v: 'stCO', t: '💰 صدور پیشنهاد مالی (CO)' },
    { v: 'st3', t: '🟡 تایید' },
    { v: 'st4', t: '🟢 پیش‌فاکتور' },
    { v: 'st5', t: '🔵 ابلاغ سفارش' },
    { v: 'st8', t: '🏭 در حال تامین توسط تامین‌کننده' }, /* v17.3 US-413 (کیس R8) */
    { v: 'st9', t: '📦 تحویل تامین‌کننده' },             /* v17.3 US-413 */
    { v: 'st6', t: '🟠 آماده‌سازی' },
    { v: 'st7', t: '✅ تحویل شده' },
    /* v34.39.70 (RFQ-SCOPE-OUT): «لغو/مختومه» یک برچسب برای چهار موقعیت متفاوت بود:
       لغو کارفرما، رد داخلی، باخت مالی و «این درخواست اصلاً حوزهٔ کار ما نیست».
       بدون تفکیک، گزارش مدیریتی نمی‌توانست بگوید چه سهمی از درخواست‌ها از ابتدا
       خارج از حوزه بوده؛ و بدون دلیل، تیم بعدی نمی‌فهمید چرا بسته شده. */
    { v: 'stO', t: '🚫 خارج از حوزه کاری' },
    { v: 'stX', t: '⛔ لغو / مختومه' }
  ];
  /* دلایل بستن درخواست — فقط برای وضعیت‌های پایانی. «خارج از حوزه» یک دلیل نیست،
     یک نتیجه است؛ دلیل واقعی از این فهرست انتخاب می‌شود. */
  var RFQ_CLOSE_KINDS = [
    { v: 'out_of_scope', t: '🚫 خارج از حوزهٔ تخصصی / محصولات ما' },
    { v: 'no_supply', t: '📦 خارج از توان تامین (نه تولید می‌کنیم نه می‌توانیم تهیه کنیم)' },
    { v: 'not_standard', t: '📐 نیازمند استاندارد/گواهی خارج از توان ما' },
    { v: 'policy', t: '⚖️ مغایر با سیاست شرکت (تحریم/ریسک/حجم)' },
    { v: 'duplicate', t: '♻️ تکراری — درخواست دیگری از همین کارفرما در جریان است' },
    { v: 'client_cancel', t: '🙅 لغو توسط کارفرما' },
    { v: 'price_lost', t: '📉 بازندهٔ قیمت (پیشنهاد ارسال و رد شد)' },
    { v: 'other', t: '✏️ سایر (در متن توضیح دهید)' }
  ];
  var RFQ_REVIEW_TEAMS = ['فنی', 'بازرگانی', 'خرید/تامین', 'مالی', 'مدیریت'];
  window.PTF_RFQ_CLOSE_KINDS = RFQ_CLOSE_KINDS;
  window.PTF_RFQ_REVIEW_TEAMS = RFQ_REVIEW_TEAMS;
  window.PTF_RFQ_TERMINAL = ['stO', 'stX'];
  var REF_ACTS = ['صدور پیشنهاد فنی (TO)', 'صدور پیشنهاد مالی (CO)', 'استعلام قیمت از تامین‌کننده', 'بررسی و اظهارنظر']; /* v12.6 US-312 */
  window.PTF_RFQ_STATUSES = RFQ_STATUSES; /* v16.4 (US-369): منبع واحد ستون‌های کانبان درخواست‌ها */

  function api(action, data, cb) {
    var opt = { method: 'POST', headers: { 'X-CRM-Role': (typeof curRole === 'function' ? curRole() : 'sales') } };
    // v31.7.7 HOTFIX-AUTH: Include JWT token in all API requests.
    // Previously this function only sent X-CRM-Role header without token,
    // causing 401 on all authenticated endpoints (push_event, set_status, etc).
    try {
      var _tok = (typeof ptfAuthToken === 'function' ? ptfAuthToken() : '');
      if (_tok) opt.headers['X-CRM-Token'] = _tok;
    } catch(e) {}
    if (data) {
      var fd = new FormData();
      Object.keys(data).forEach(function (k) { fd.append(k, data[k]); });
      opt.body = fd;
    }
    fetch(API + '?action=' + action, opt)
      .then(function (r) { return r.json(); })
      .then(function (d) { cb && cb(d); })
      .catch(function () { cb && cb({ ok: false, offline: true }); });
  }

  /* Cloud attachment metadata from public site forms. Legacy string values are
     intentionally retained as legacy-host references; they are never deleted or
     silently treated as cloud objects. */
  function siteAttachmentMeta(v) {
    if (!v) return null;
    if (typeof v === 'object' && v.key) return { key: String(v.key), name: String(v.name || v.key), size: +v.size || 0, cloud: true };
    return { key: '', name: String(v), size: 0, cloud: false };
  }
  function siteJsArg(v) { return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
  /* v34.36.2 (SUP-UPLOAD-RCA): تصویر محدودیت‌های آپلود میزبان از attachmentDiag سرور —
     تا مدیر علت «پیوست نرسید» را همان‌جا ببیند و به پشتیبانی هاست/تامین‌کننده بگوید. */
  function siteAttachmentDiagLine(d) {
    if (!d || typeof d !== 'object') return '';
    var parts = [];
    if (d.storage) {
      parts.push('فضای ابری: ' + (d.storageConfigReady ? 'پیکربندی حاضر است' : 'storage-config.php یافت/معتبر نشد'));
      parts.push('cURL: ' + (d.curl ? 'فعال' : 'غیرفعال'));
      if (d.storageError) parts.push('خطا: ' + d.storageError);
    } else {
      if (d.file_uploads != null) parts.push('file_uploads=' + d.file_uploads);
      if (d.upload_max_filesize) parts.push('upload_max_filesize=' + d.upload_max_filesize);
      if (d.post_max_size) parts.push('post_max_size=' + d.post_max_size);
      if (d.post_count != null) parts.push('فیلدهای POST=' + d.post_count);
      if (d.files_count != null) parts.push('FILES=' + d.files_count);
      if (d.content_type) parts.push('Content-Type=' + d.content_type);
      if (d.content_length) parts.push('Content-Length=' + d.content_length);
    }
    return parts.join(' · ');
  }
  function siteAttachmentHtml(v) {
    var a = siteAttachmentMeta(v);
    if (!a) return '<div style="font-size:12px;color:#94a3b8;margin-bottom:10px">📎 پیوستی همراه این درخواست ارسال نشده است.</div>';
    if (!a.cloud) return '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:10px 14px;font-size:12.5px;margin-bottom:10px;color:#9a3412">📎 <b>پیوست قدیمیِ هاست:</b> <span dir="ltr">' + escP(a.name) + '</span><br><small>این رکورد پیش از سیاست «فقط فضای ابری» ثبت شده است. برای جلوگیری از حذف ناخواسته، خودکار پاک یا جابه‌جا نشده؛ انتقال آن باید پس از گزارش و تایید مدیر انجام شود.</small></div>';
    return '<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:10px 14px;font-size:12.5px;margin-bottom:10px;color:#065f46">☁️ <b>پیوست در فضای ابری:</b> <span dir="ltr">' + escP(a.name) + '</span>' + (a.size ? ' <small>(' + a.size.toLocaleString('fa-IR') + ' بایت)</small>' : '') + '<br><button class="bt bt-o" style="margin-top:7px;font-size:11.5px" onclick="openStoredFile(\'' + siteJsArg(a.key) + '\',\'' + siteJsArg(a.name) + '\')">👁 مشاهده / دانلود از فضای ابری</button></div>';
  }

  /* ============ صدای دینگ (US-138 AC5) ============ */
  var _actx = null;
  function ding() {
    try {
      _actx = _actx || new (window.AudioContext || window.webkitAudioContext)();
      var t = _actx.currentTime;
      [880, 1318.5].forEach(function (f, i) {
        var o = _actx.createOscillator(), g = _actx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + i * 0.12);
        g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.12 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.45);
        o.connect(g); g.connect(_actx.destination);
        o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.5);
      });
    } catch (e) { /* بدون صدا ادامه بده */ }
  }

  /* ============ US-138: صندوق پیام ============ */
  function addMsg(opt) {
    // پیام محلی بدون عبور از notify (برای رویدادهای سروری تا audit دوباره ثبت نشود)
    opt = opt || {};
    if (typeof ntfNeedsAction === 'function') {
      if (typeof NTF_ACTION_KINDS !== 'undefined' && NTF_ACTION_KINDS.indexOf(opt.kind || '') > -1) opt.actionable = true;
      if (!ntfNeedsAction(opt)) return null;
    } else if (!opt.actionable) {
      return null;
    }
    var notifs = getData('ptf_crm_notifs');
    /* رویداد سرور فقط کانال لحظه‌ای است، نه مجوز ساختن کارتابل تازه. خودِ
       saveReferral از قبل همان ارجاع را با dkey پایدار ذخیره می‌کند. اگر poll
       پس از refresh همان event را دوباره ببیند، ایجاد رکورد جدید تاریخ آن را
       «امروز» می‌کرد و readBy کاربر را دور می‌زد. */
    var stableKey = opt.dkey || '';
    if (stableKey) {
      var prior = notifs.filter(function (n) { return n && n.dkey === stableKey && !n.done; })[0];
      if (prior) return prior;
      /* v34.38.24 (NOTIF-FRESH): کارتِ بایگانیِ سنی (done+ageArchived) با همان dkey
         پایدار هم شلیق دوباره را suppress می‌کند — منبعِ کهنه هر روز/هر تیک کارت
         «بسیار قدیمیِ» تازه نسازد. با حل یا تعویقِ منبع، resolver کارت را سخت حذف
         و dkey را آزاد می‌کند؛ شلیق واقعیِ بعدی کارت تازه می‌سازد. */
      var priorArchived = notifs.filter(function (n) { return n && n.dkey === stableKey && n.done && n.ageArchived; })[0];
      if (priorArchived) return priorArchived;
    }
    var rec = {
      cd: genCode('NTF'), t: faDateTime(), iso: new Date().toISOString(),
      from: opt.from || 'سیستم', fromRole: opt.fromRole || '',
      toRoles: opt.toRoles || [], toUsers: opt.toUsers || [],
      title: opt.title, body: opt.body || '', kind: opt.kind || 'info',
      channels: ['cart'], link: opt.link || null,
      readBy: [], actionable: true, done: false,
      remCd: opt.remCd || null, refCd: opt.refCd || null, taskType: opt.taskType || null,
      dkey: stableKey || null
    };
    notifs.unshift(rec);
    if (notifs.length > 1000) notifs = notifs.slice(0, 1000);
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', notifs, { reason: 'w2' }); else setData('ptf_crm_notifs', notifs);
    return rec;
  }

  function isMine(n) {
    var me = curSession();
    return (n.toUsers || []).indexOf(me.user) > -1;
  }
  function isHighlighted(n) { return n.actionable && isMine(n); }

  window.updateInboxBadge = function () {
    var me = curSession().user;
    var unread = myNotifs().filter(function (n) {
      if ((n.readBy || []).indexOf(me) > -1 || n.done) return false;
      return typeof ntfNeedsAction === 'function' ? ntfNeedsAction(n) : !!n.actionable;
    }).length;
    var b = document.getElementById('ibBadge');
    if (b) { b.textContent = unread > 99 ? '99+' : unread; b.style.display = unread ? 'grid' : 'none'; }
    if (typeof updateCartBadge === 'function') updateCartBadge();
    if (typeof updateGroupBadges === 'function') updateGroupBadges();
  };

  window.toggleInbox = function () {
    var p = document.getElementById('inboxPanel');
    if (!p) return;
    var open = p.style.display !== 'none';
    p.style.display = open ? 'none' : 'block';
    if (!open) renderInbox();
  };

  window.renderInbox = function () {
    var p = document.getElementById('inboxList');
    if (!p) return;
    var me = curSession().user;
    var list = myNotifs().filter(function (n) {
      return typeof ntfNeedsAction === 'function' ? ntfNeedsAction(n) : !!n.actionable;
    }).slice(0, 40);
    if (!list.length) { p.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:22px;font-size:13px">اقدام بازی ندارید</div>'; return; }
    var h = '';
    list.forEach(function (n) {
      var unread = (n.readBy || []).indexOf(me) < 0;
      var hl = isHighlighted(n);
      h += '<div style="padding:10px 12px;border-bottom:1px solid #f1f5f9;' +
        (hl ? 'background:#fff7ed;border-right:4px solid #f79400;' : unread ? 'background:#f8fafc;' : '') + '">' +
        '<div style="font-size:12.5px;font-weight:' + (unread ? '800' : '500') + ';color:#1e293b">' +
        (hl ? '⭐ ' : '') + escP(n.title) + '</div>' +
        '<div style="font-size:11px;color:#94a3b8;margin-top:3px">' + escP(n.t) + (n.from && n.from !== 'سیستم' ? ' — ' + escP(n.from) : '') + '</div>' +
        '<div style="display:flex;gap:5px;margin-top:6px;flex-wrap:wrap">' +
        (unread ? '<button class="bt bt-o" style="padding:3px 9px;font-size:11px" onclick="ntfReadIB(\'' + n.cd + '\')">✓ خواندم</button>' : '') +
        (n.link && n.link.panel ? '<button class="bt" style="padding:3px 9px;font-size:11px" onclick="ntfGoIB(\'' + n.cd + '\')">↗ برو</button>' : '') +
        (n.remCd ? '<button class="bt" style="padding:3px 9px;font-size:11px;background:#059669" onclick="remDoneIB(\'' + n.remCd + '\',\'' + n.cd + '\')">✅ انجام شد</button>' +
          '<button class="bt bt-o" style="padding:3px 9px;font-size:11px" onclick="remPostponeIB(\'' + n.remCd + '\',\'' + n.cd + '\')">🕓 موکول</button>' : '') +
        '</div></div>';
    });
    p.innerHTML = h;
  };

  window.ntfReadIB = function (cd) { ntfRead(cd); renderInbox(); updateInboxBadge(); };
  window.ntfGoIB = function (cd) { toggleInbox(); ntfGo(cd); updateInboxBadge(); };
  window.remDoneIB = function (remCd, ntfCd) {
    remDone(remCd); ntfRead(ntfCd); renderInbox(); updateInboxBadge();
    addLog('یادآور انجام شد');
  };
  window.remPostponeIB = function (remCd, ntfCd) {
    if (typeof ptfDialog === 'function') {
      ptfDialog({
        title: '🕓 موکول کردن یادآور',
        fields: [
          { id: 'days', label: 'چند روز موکول شود؟', type: 'select', options: [{v:'1',lb:'۱ روز'},{v:'3',lb:'۳ روز'},{v:'7',lb:'۱ هفته'},{v:'14',lb:'۲ هفته'}] },
          { id: 'reason', label: 'دلیل موکول کردن (اختیاری)', type: 'textarea', rows: 2 }
        ],
        onOk: function (v) { remPostponeCommit(remCd, ntfCd, parseInt(v.days, 10), v.reason); }
      });
      return;
    }
    var d = prompt('چند روز موکول شود؟ (عدد)', '3');
    var n = parseInt(d, 10);
    if (!n || n < 1) return;
    remPostponeCommit(remCd, ntfCd, n, prompt('دلیل (اختیاری):', '') || '');
  };
  window.remPostponeCommit = function (remCd, ntfCd, n, reason) {
    if (!n || n < 1) return;
    var rems = getData('ptf_crm_reminders');
    rems.forEach(function (r) {
      if (r.cd === remCd) {
        var nd = new Date(r.dueISO < todayISO() ? todayISO() : r.dueISO);
        nd.setDate(nd.getDate() + n);
        r.dueISO = nd.toISOString().slice(0, 10);
        r.dueFa = gDateToFa(r.dueISO);
        r.msgSent = false;
        r.notifiedUsers = {};
        if (reason) r.note = (r.note ? r.note + ' | ' : '') + 'موکول: ' + reason;
      }
    });
    /* v34.8.27 (W4): موکول از مسیر فرمان */
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_reminders', rems, { reason: 'w4' });
    else setData('ptf_crm_reminders', rems);
    ntfRead(ntfCd); renderInbox(); updateInboxBadge();
    if (typeof audit === 'function') audit('یادآورها', 'موکول کردن یادآور' + (reason ? ' — دلیل: ' + reason : ''), remCd);
  };

  // US-157 AC2: پیام خودکار CO های در حال انقضا — فقط در لحظه‌ی گذار (ورود به بازه‌ی
  // هشدار / گذشتن سررسید)، نه هر روز — طبق بازنگری استاندارد اعلانات (دستور کارفرما v33.4.1):
  // اعلانات اطلاعی نباید هر روز تکرار شوند؛ یک‌بار در هر گذار کافی است و بعداً به‌صورت
  // خودکار از کارتابل محو می‌شود (ptfPruneStaleNotifs در rbac.js).
  function checkOfferExpiry() {
    var s = curSession();
    if (!s.user) return false;
    /* v34.38.24 (NOTIF-FRESH / STALE-BOOT-GUARD — RCA 2026-09-08 §7): تا snapshot
       اولیهٔ sync قطع نشده (bootstrapped)، از کش کهنهٔ ۳۰ثانیه‌ای فاز B کارت نساز —
       وگرنه بوت/تیکِ زودهنگام برای منبعی که دستگاه دیگری بسته/انجام داده، کارت
       «بسیار قدیمی» می‌سازد و upsert می‌کند (احیای کارِ مختومه). تیک بعدیِ poll
       پس از bootstrap همان بررسی را انجام می‌دهد. */
    if (typeof window.ptfSyncPullNow === 'function' && !window._ptfSyncBootstrapped) return false;
    var offers = getData('ptf_crm_offers');
    var today = new Date().toISOString().slice(0, 10);
    var warn = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    var changed = false, added = false;
    offers.forEach(function (o) {
      if (o.kind !== 'CO' || !o.validUntil || o.st === 'won' || o.st === 'lost') return;
      var due = o.validUntil <= warn;
      if (!due) return;
      var expired = o.validUntil < today;
      /* پیشنهاد منقضی یا رو به انقضا کارتابل/روز من نیست؛ تصمیم آن در خود ماژول پیشنهادها ثبت می‌شود. */
      if (expired) { if (o.expiryNotifyStage !== 'expired') { o.expiryNotifyStage = 'expired'; changed = true; } return; }
      if (o.expiryNotifyStage === 'warn') return;
      o.expiryNotifyStage = 'warn'; changed = true;
      /* صرفاً ثبت stage برای منطق داخلی؛ هیچ اعلان مزاحمی تولید نمی‌شود. */
    });
    if (changed) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_offers', offers, { reason: 'w4' }); else setData('ptf_crm_offers', offers);
    return added;
  }


  /* v14.6 (US-348) → v33.4.1 (بازنگری استاندارد اعلانات): یادآور خودکار مهلت پاسخ
     درخواست — فقط یک‌بار در لحظه‌ی گذار به بازه‌ی هشدار/گذشتن مهلت، نه هر روز.
     پیگیری مستمر (تا رفع) به «☀️ روز من» سپرده می‌شود؛ خودِ اعلان بعد از مدتی
     خودکار از کارتابل محو می‌شود (ptfPruneStaleNotifs). */
  function checkRfqDue() {
    var s = curSession();
    if (!s.user) return false;
    /* v34.38.24 (NOTIF-FRESH / STALE-BOOT-GUARD — RCA 2026-09-08 §7): تا snapshot
       اولیهٔ sync قطع نشده (bootstrapped)، از کش کهنهٔ ۳۰ثانیه‌ای فاز B کارت نساز —
       وگرنه بوت/تیکِ زودهنگام برای منبعی که دستگاه دیگری بسته/انجام داده، کارت
       «بسیار قدیمی» می‌سازد و upsert می‌کند (احیای کارِ مختومه). تیک بعدیِ poll
       پس از bootstrap همان بررسی را انجام می‌دهد. */
    if (typeof window.ptfSyncPullNow === 'function' && !window._ptfSyncBootstrapped) return false;
    var rfqs = getData('ptf_crm_rfqs');
    var changed = false, added = false;
    rfqs.forEach(function (r) {
      if (!r.dueISO) return;
      var due = (typeof ptfRfqDueState === 'function') ? ptfRfqDueState(r) : null;
      if (!due || !due.bg) {
        if (r.dueNotified) { r.dueNotified = ''; changed = true; }
        /* v34.38.6 (DEAL-DUE-SETTLED): وقتی درخواست پاسخ داده/بسته شد، کارت rfq-due
           هم (که بدون remCd هرگز خودبه‌خود محو نمی‌شد) برای همه حذف می‌شود. */
        try { if (typeof window.ntfResolveByDkey === 'function') window.ntfResolveByDkey('rfq-due-' + r.cd); } catch (eRfd) {}
        return;
      } /* فقط پنجره هشدار (۲ روز مانده تا گذشته) */
      var stage = due.over ? 'over' : 'warn';
      if (r.dueNotified === stage) return; /* v33.4.1: فقط در لحظه‌ی گذار، نه هر روز */
      r.dueNotified = stage;
      changed = true; added = true;
      var assignee = r.assignee && r.assignee.user ? [r.assignee.user] : [];
      addMsg({
        title: (due.over ? '🔴 مهلت پاسخ درخواست ' + r.cd + ' گذشته است!' : '⏳ مهلت پاسخ درخواست ' + r.cd + ' نزدیک است (' + r.dueISO + ')') + (r.co ? ' — ' + r.co : ''),
        toUsers: assignee,
        toRoles: assignee.length ? [] : ['admin', 'chairman', 'ceo', 'commercial'],
        kind: 'reminder',
        actionable: true,
        refCd: r.cd,
        dkey: 'rfq-due-' + r.cd,
        link: { panel: 'rfq' }
      });
    });
    if (changed) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'w2' }); else setData('ptf_crm_rfqs', rfqs);
    return added;
  }

  /* v14.8 (US-351) → v33.4.1: یادآور/هشدار تاریخ تحویل تعهدی پرونده فروش — فقط
     یک‌بار در لحظه‌ی گذار به بازه‌ی هشدار/گذشتن سررسید، نه هر روز (همان اصل بالا). */
  function checkDealDue() {
    var s = curSession();
    if (!s.user) return false;
    /* v34.38.24 (NOTIF-FRESH / STALE-BOOT-GUARD — RCA 2026-09-08 §7): تا snapshot
       اولیهٔ sync قطع نشده (bootstrapped)، از کش کهنهٔ ۳۰ثانیه‌ای فاز B کارت نساز —
       وگرنه بوت/تیکِ زودهنگام برای منبعی که دستگاه دیگری بسته/انجام داده، کارت
       «بسیار قدیمی» می‌سازد و upsert می‌کند (احیای کارِ مختومه). تیک بعدیِ poll
       پس از bootstrap همان بررسی را انجام می‌دهد. */
    if (typeof window.ptfSyncPullNow === 'function' && !window._ptfSyncBootstrapped) return false;
    var deals = getData('ptf_crm_deals');
    var today = new Date().toISOString().slice(0, 10);
    var changed = false, added = false;
    deals.forEach(function (r) {
      if (!r.dueISO || r.st === 'archived') return;
      var st = (typeof ptfSfDueState === 'function') ? ptfSfDueState(r) : null;
      if (!st) {
        if (r.dueNotified) { r.dueNotified = ''; changed = true; }
        /* v34.38.6 (DEAL-DUE-SETTLED): با تسویه/بایگانی/حذفِ تعهد، کارت deal-due
           (بدون remCd و بدون گارد حل) برای همه بسته می‌شود — نه‌فقط بایگانیِ صریح. */
        try { if (typeof window.ntfResolveByDkey === 'function') window.ntfResolveByDkey('deal-due-' + r.cd); } catch (eDdk) {}
        return;
      } /* فقط پنجره هشدار: ≤۳ روز مانده یا گذشته */
      var over = st === 'red' && r.dueISO < today;
      var stage = over ? 'over' : st === 'red' ? 'today' : 'warn';
      if (r.dueNotified === stage) return; /* v33.4.1: فقط در لحظه‌ی گذار، نه هر روز */
      r.dueNotified = stage;
      changed = true; added = true;
      addMsg({
        title: (over ? '🚨 تاخیر در تحویل تعهدی پرونده ' + (r.inqNo || r.cd) + '! (تعهد: ' + r.dueISO + ')'
          : st === 'red' ? '🚚⏰ امروز سررسید تحویل تعهدی پرونده ' + (r.inqNo || r.cd) + ' است'
          : '🚚⏳ تحویل تعهدی پرونده ' + (r.inqNo || r.cd) + ' نزدیک است (' + r.dueISO + ')') +
          (r.buyerCo ? ' — ' + r.buyerCo : '') + (function(){ var en=(r.buyerCd && typeof ptfCustEnByCd==='function')?ptfCustEnByCd(r.buyerCd):''; return (en && en!==r.buyerCo)?' ('+en+')':''; })() + (r.dueNote ? ' | ' + r.dueNote : ''),
        toRoles: ['admin', 'chairman', 'ceo', 'commercial'],
        kind: 'reminder',
        actionable: true,
        refCd: r.cd,
        dkey: 'deal-due-' + r.cd,
        link: { panel: 'deals' }
      });
    });
    if (changed) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', deals, { reason: 'w2' }); else setData('ptf_crm_deals', deals);
    return added;
  }


  // یادآورهای سررسیدشده → پیام صندوق (US-138 AC6)
  /* v34.8.18 (DING-LOOP): «حضور کارت زنده = خودِ state است».
     گزارش کارفرما پس از v34.8.17: تکرار کارت قطع شد ولی هر چند ثانیه دینگ +
     «🔄 N بخش از دستگاه دیگر به‌روز شد» (sync.js pull toast) ادامه داشت.
     ریشه: وقتی notifiedUsers هر تیک گم‌شده دیده می‌شد، سپر dkey کارت دوم نمی‌ساخت
     ولی کد همچنان added=true برمی‌گرداند (دینگ هر تیک) و دوباره entity_upsert
     می‌فرستاد (rev++ → toast هر pull). فیکس: قبل از هر کاری کارت‌های زندهٔ
     یادآور اسکن می‌شوند؛ اگر برای (یادآور، گیرنده) کارت زنده هست، فقط state ساکت
     بازسازی می‌شود (بدون دینگ، بدون فرمان اضافه) + گارد in-flight برای فرمان. */
  var _remUpsertInFlight = false;
  function checkDueReminders() {
    var s = curSession();
    if (!s.user) return false;
    /* v34.38.24 (NOTIF-FRESH / STALE-BOOT-GUARD — RCA 2026-09-08 §7): تا snapshot
       اولیهٔ sync قطع نشده (bootstrapped)، از کش کهنهٔ ۳۰ثانیه‌ای فاز B کارت نساز —
       وگرنه بوت/تیکِ زودهنگام برای منبعی که دستگاه دیگری بسته/انجام داده، کارت
       «بسیار قدیمی» می‌سازد و upsert می‌کند (احیای کارِ مختومه). تیک بعدیِ poll
       پس از bootstrap همان بررسی را انجام می‌دهد. */
    if (typeof window.ptfSyncPullNow === 'function' && !window._ptfSyncBootstrapped) return false;
    var rems = getData('ptf_crm_reminders');
    var notifs = getData('ptf_crm_notifs');
    var haveCard = {}; /* 'cd:user' → کارت زنده (نه done) */
    notifs.forEach(function (n) {
      if (!n || n.done || n.kind !== 'reminder' || !n.remCd) return;
      var dk = String(n.dkey || '');
      if (dk.indexOf('rem-due-') === 0) haveCard[dk.slice(8)] = 1;
      else (n.toUsers || []).forEach(function (u) { if (u) haveCard[String(n.remCd) + ':' + u] = 1; });
    });
    var changed = false, added = false;
    var changedRows = [];
    rems.forEach(function (r) {
      if (!(r.st === 'open' && r.dueISO <= todayISO())) return;
      var targets = [];
      if (r.ownerUser) targets.push(r.ownerUser);
      (r.shareUsers || []).forEach(function (u) { if (u && targets.indexOf(u) < 0) targets.push(u); });
      // سازگاری با داده‌های قدیمی: اگر ownerUser نداریم فقط سازنده فعلی را هدف بگیر
      if (!targets.length && r.by === s.name) targets.push(s.user);
      if (!targets.length) return;
      r.notifiedUsers = r.notifiedUsers || {};
      targets.forEach(function (u) {
        if (r.notifiedUsers[u]) return;
        if (haveCard[String(r.cd) + ':' + u]) {
          /* کارت زنده موجود است → این یادآور قبلاً اعلان شده؛ فقط state ساکت
             بازسازی می‌شود — بدون دینگ و بدون فرمان (پایان DING-LOOP). */
          r.notifiedUsers[u] = todayISO();
          changed = true;
          return;
        }
        addMsg({
          title: '⏰ یک یادآوری داری: ' + r.title,
          body: 'سررسید: ' + (r.dueFa || r.dueISO) + (r.note ? ' — ' + r.note : ''),
          toUsers: [u], kind: 'reminder', actionable: true, remCd: r.cd,
          /* v34.8.17 (CARTABLE-LOOP): سپر دوم ضدتکرار — dkey پایدار مثل rfq-due/deal-due. */
          dkey: 'rem-due-' + r.cd + ':' + u,
          link: { panel: 'rem' }
        });
        r.notifiedUsers[u] = todayISO();
        added = true; changed = true; /* فقط کارت واقعاً تازه → دینگ */
      });
      if (changedRows.indexOf(r) < 0) changedRows.push(r);
      r.msgSent = Object.keys(r.notifiedUsers || {}).length >= targets.length;
    });
    if (changed) {
      /* v34.8.17: یادآور مجموعهٔ فرمان‌محور است؛ state از مسیر فرمان ذخیره می‌شود.
         v34.8.18: گارد in-flight — تا ACK فرمان قبلی، فرمان جدیدی نمی‌رود؛ تیک
         بعدی هرچه لازم باشد ساکت از روی کارت‌ها بازسازی می‌کند. */
      var cmdOn = window.PTF_ENTITY_CMD_ENABLED && window.PTF_ENTITY_CMD_ENABLED['ptf_crm_reminders'] && typeof window.ptfEntityUpsert === 'function';
      if (cmdOn) {
        if (!_remUpsertInFlight) {
          _remUpsertInFlight = true;
          try {
            /* v34.29.6 (ANTI-RESURRECT): پچ مینیمال {cd, notifiedUsers, msgSent} —
               merge سروری فقط فیلدهای حاضر در payload را بازنویسی می‌کند و بقیه را
               از رکورد جاری نگه می‌دارد؛ پس این فرمان دیگر هرگز st:'done' تازه را
               با ردیف کهنهٔ 'open' زنده نمی‌کند (مسیر بازگشتِ «انجام شد»). */
            var pr = changedRows[changedRows.length - 1];
            window.ptfEntityUpsert('ptf_crm_reminders', { cd: pr.cd, notifiedUsers: pr.notifiedUsers || {}, msgSent: !!pr.msgSent }, { cb: function () { _remUpsertInFlight = false; } });
          } catch (eCmd) { _remUpsertInFlight = false; }
        }
        /* ردیف‌های باقی‌مانده (بندرت >۱) با تیک بعد و بازسازی ساکت پوشیده می‌شوند؛
           پوش انبوه هم به‌عنوان مسیر پشتیبان حذف شد تا با projection نجنگد. */
      } else setData('ptf_crm_reminders', rems);
    }
    return added;
  }

  /* v34.8.17 (CARTABLE-LOOP): خودترمیم — کارت‌های تکراریِ ساخته‌شده قبل از فیکس
     (همان kind/remCd، بدون dkey) یک‌بار جمع می‌شوند؛ اولی (که ممکن است خوانده شده)
     می‌ماند و بقیه حذف می‌شوند. */
  function sweepDuplicateReminderNotifs() {
    var notifs = getData('ptf_crm_notifs');
    var seen = {}, removed = 0;
    var kept = notifs.filter(function (n) {
      if (!n || n.done || n.kind !== 'reminder' || !n.remCd) return true;
      var k = String(n.remCd) + '|' + String(n.title || '');
      if (seen[k]) { removed++; return false; }
      seen[k] = 1;
      return true;
    });
    if (removed) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_notifs', kept, { reason: 'w2' }); else setData('ptf_crm_notifs', kept);
    return removed;
  }
  window.ptfSweepDuplicateReminderNotifs = sweepDuplicateReminderNotifs;

  /* ============ US-138 AC5: رویدادهای لحظه‌ای سرور ============ */
  function lastEvt() { return parseInt(localStorage.getItem('ptf_evt_last') || '0', 10); }
  function setLastEvt(v) { localStorage.setItem('ptf_evt_last', String(v)); }

  function processEvent(ev) {
    var me = curSession();
    var d = ev.data || {};
    if (d.byUser && d.byUser === me.user) return false; // خود فرستنده پیام تکراری نگیرد
    if (ev.kind === 'supplier_site' || ev.kind === 'rfq_site') {
      /* v34.29.6 (SITE-REQ-NOTIF — گزارش کارفرما: «درخواست‌هایی که از سایت ثبت
         می‌شوند اعلان نمی‌آید»): پیش‌تر فقط syncServerInbox بی‌صداست و هیچ کارت
         اعلانی ساخته نمی‌شد. اکنون یک کارت اعلانِ یک‌باره (سپر dkey، بدون تکرار)
         برای نقش مرتبط ساخته می‌شود؛ تایید/رد درخواست کارت را برای همه می‌بندد
         (ntfResolveByRef با refCd=code). استاندارد v33.4.1 حفظ است: تکرارشده
         نیست و با resolve حذف می‌شود. */
      var seniorEvt = isSenior();
      var salesEvt = SALES_ROLES.indexOf(curRole()) > -1;
      var relevantEvt = ev.kind === 'supplier_site' ? seniorEvt : (seniorEvt || salesEvt);
      if (relevantEvt) {
        addMsg({
          title: ev.title || ('درخواست جدید از سایت'),
          body: ev.kind === 'supplier_site' ? 'ثبت‌نام تامین‌کننده در سایت در انتظار بررسی است — پنل تامین‌کنندگان، بخش ثبت‌نام‌های سایت.' : 'استعلام هوشمند ثبت‌شده در سایت در انتظار بررسی است — پنل درخواست‌ها.',
          toUsers: [me.user], kind: 'site_req', actionable: true,
          refCd: d.code || '',
          dkey: 'site-req|' + ev.kind + '|' + (d.code || ev.id || '') + '|' + me.user,
          link: { panel: ev.kind === 'supplier_site' ? 'sup' : 'rfq' }
        });
        syncServerInbox();
        return true;
      }
      return false;
    }
    if (ev.kind === 'referral') {
      var mine = d.to === me.user;
      if (!mine) return false;
      addMsg({
        title: '📨 ' + ev.title,
        from: d.byName || 'سیستم',
        toRoles: [],
        toUsers: [me.user],
        kind: 'referral', actionable: true,
        refCd: d.code || '', taskType: d.taskType || '',
        dkey: 'referral|' + (d.code || ev.id || '') + '|' + (d.to || '') + '|' + (d.taskType || d.act || ''),
        link: { panel: 'rfq' }
      });
      return SALES_ROLES.indexOf(curRole()) > -1 || mine;
    }
    if (ev.kind === 'status') {
      return false;
    }
    return false;
  }

  function pollEvents() {
    var s = curSession();
    if (!s.user || eventInFlight || Date.now() < eventRetryAt) return Promise.resolve({ ok: false, skipped: eventInFlight ? 'inflight' : 'backoff' });
    eventInFlight = true;
    // v31.7.7 HOTFIX-AUTH: Include JWT token in event polling.
    var _evtH = {};
    try { var _t = (typeof ptfAuthToken === 'function' ? ptfAuthToken() : ''); if (_t) _evtH['X-CRM-Token'] = _t; } catch(e) {}
    return bridgeFetchJson(API + '?action=get_events&since=' + lastEvt(), { headers: _evtH }, 'get_events')
      .then(function (d) {
        eventFailCount = 0; eventRetryAt = 0;
        var newMsg = false;
        (d.events || []).forEach(function (ev) { if (processEvent(ev)) newMsg = true; });
        if (d.last) setLastEvt(d.last);
        if (checkDueReminders()) newMsg = true;
        if (checkOfferExpiry()) newMsg = true;
        if (checkRfqDue()) newMsg = true; /* v14.6 US-348 */
        if (checkDealDue()) newMsg = true; /* v14.8 US-351 */
        if (newMsg) {
          ding();
          updateInboxBadge();
          var panel = document.getElementById('inboxPanel');
          if (panel && panel.style.display !== 'none') renderInbox();
          if (document.getElementById('ctWrap')) renderCartable();
        }
        return d;
      })
      .catch(function (error) {
        eventFailCount++;
        eventRetryAt = Date.now() + bridgeBackoff(eventFailCount);
        try { if (checkDueReminders()) { ding(); updateInboxBadge(); } } catch (eReminder) {}
        return { ok: false, error: error && error.message || 'network', retryAt: eventRetryAt };
      })
      .then(function (result) {
        eventInFlight = false;
        return result;
      });
  }

  function pushEvent(kind, title, data) {
    var me = curSession();
    data = data || {};
    data.byUser = me.user; data.byName = me.name;
    api('push_event', { kind: kind, title: title, data: JSON.stringify(data) }, null);
  }

  /* ============ US-133: سینک صندوق سروری (تامین‌کننده + RFQ سایت) ============ */
  var SITE_SUP_PAGE = 50; /* v34.7.91/86 (SUP-PERF-004): اندازهٔ صفحهٔ سروری صندوق سایت */
  /* v34.8.41 (R3/T3-4 — CACHE→IDB): کش صندوق سایت از لایهٔ ptfCache (IndexedDB، با
     پوشنهٔ TTL)؛ تا آب‌رسانی/مهاجرت، خواندن از legacy LS — کش موجود دستگاه‌ها
     حفظ می‌شود. تازگی واقعی را since-signature سرور می‌چیند؛ TTL فقط شبکهٔ
     امنیتی است (۲۴س). since-signature مکنون (cursor) بدون TTL است. */
  var SITE_CACHE_TTL_SEC = 86400;
  function siteCacheGet(k) {
    var v = null;
    try { if (window.ptfCacheReadSync) v = window.ptfCacheReadSync(k); } catch (eC) {}
    if (v != null) return v;
    try { return localStorage.getItem(k); } catch (eL) { return null; }
  }
  function siteCacheSet(k, v, ttlSec) {
    if (window.ptfCacheWrite) window.ptfCacheWrite(k, v, ttlSec === undefined ? SITE_CACHE_TTL_SEC : ttlSec);
    else { try { localStorage.setItem(k, v); } catch (eL) {} }
  }
  try { if (window.ptfCacheHydrate) window.ptfCacheHydrate(['ptf_site_suppliers', 'ptf_site_suppliers_total', 'ptf_site_rfqs', 'ptf_site_inbox_sig']); } catch (eHyd) {}
  function siteSuppliers() { try { return JSON.parse(siteCacheGet('ptf_site_suppliers') || '[]'); } catch (e) { return []; } }
  function siteRfqs() { try { return JSON.parse(siteCacheGet('ptf_site_rfqs') || '[]'); } catch (e) { return []; } }
  function siteSupTotal() { try { var n = parseInt(siteCacheGet('ptf_site_suppliers_total') || '0', 10); return isNaN(n) ? 0 : n; } catch (e) { return 0; } }
  function siteSupKey(s) { return String((s && (s.code || s.id || '')) || ''); }
  function siteSupMerge(incoming, total) {
    var base = siteSuppliers(), seen = {}, out = [];
    base.forEach(function (s) { var k = siteSupKey(s); if (k && !seen[k]) { seen[k] = true; out.push(s); } });
    (incoming || []).forEach(function (s) {
      var k = siteSupKey(s);
      if (!k) { out.push(s); return; }
      if (seen[k]) {
        for (var i = 0; i < out.length; i++) if (siteSupKey(out[i]) === k) { out[i] = s; break; }
      } else {
        seen[k] = true; out.push(s);
      }
    });
    if (total > 0 && out.length > total) out = out.slice(0, total);
    try {
      siteCacheSet('ptf_site_suppliers', JSON.stringify(out));
      siteCacheSet('ptf_site_suppliers_total', String(total > 0 ? total : out.length));
    } catch (e) {}
    return out;
  }
  window.syncServerInbox = function (cb) {
    if (inboxInFlight) {
      if (typeof cb === 'function') inboxWaiters.push(cb);
      return inboxPromise || Promise.resolve({ ok: false, skipped: 'inflight' });
    }
    if (Date.now() < inboxRetryAt) {
      if (typeof cb === 'function') cb(false);
      return Promise.resolve({ ok: false, skipped: 'backoff', retryAt: inboxRetryAt });
    }
    inboxInFlight = true;
    if (typeof cb === 'function') inboxWaiters.push(cb);
    // v31.7.7 HOTFIX-AUTH: Include JWT token in inbox sync.
    var _syncH = {};
    try { var _t = (typeof ptfAuthToken === 'function' ? ptfAuthToken() : ''); if (_t) _syncH['X-CRM-Token'] = _t; } catch(e) {}
    /* v34.7.81 (SUP-PERF-001): کلاینت آخرین امضای صندوق را می‌فرستد؛ وقتی داده‌ها
       تغییر نکرده‌اند سرور فقط fresh برمی‌گردد و دانلود/اجرای مجدد جدول سایت نمی‌شود.
       v34.7.91 (SUP-PERF-005): بوت/پول فقط صفحهٔ اول (۵۰) suppliers را می‌گیرد. */
    var _since = '';
    try { _since = siteCacheGet('ptf_site_inbox_sig') || ''; } catch(eSl) {}
    var _url = API + '?action=get_inbox&since=' + encodeURIComponent(_since) + '&limit=' + SITE_SUP_PAGE + '&offset=0';
    inboxPromise = bridgeFetchJson(_url, { headers: _syncH }, 'get_inbox')
      .then(function (d) {
        inboxFailCount = 0; inboxRetryAt = 0;
        if (d.fresh) return { ok: true, fresh: true };
        siteSupMerge(d.suppliers || [], (d.supTotal || 0));
        siteCacheSet('ptf_site_rfqs', JSON.stringify(d.rfqs || []));
        try { siteCacheSet('ptf_site_inbox_sig', String(d.since || ''), 0); } catch(eSig) {}
        if (document.getElementById('supPendWrap')) renderSupPending();
        if (document.getElementById('rfqPendWrap')) renderRfqPending();
        return { ok: true, fresh: false };
      })
      .catch(function (error) {
        inboxFailCount++;
        inboxRetryAt = Date.now() + bridgeBackoff(inboxFailCount);
        return { ok: false, error: error && error.message || 'network', retryAt: inboxRetryAt };
      })
      .then(function (result) {
        inboxInFlight = false;
        inboxPromise = null;
        var waiters = inboxWaiters.splice(0);
        waiters.forEach(function (fn) { try { fn(!!(result && result.ok), result); } catch (eCb) {} });
        return result;
      });
    return inboxPromise;
  };
  /* لود صفحهٔ بعدی صندوق سایت از سرور + ادغام با کش محلی (برای «نمایش بیشتر»). */
  window.syncServerInboxMore = function (cb) {
    if (inboxMoreInFlight) return Promise.resolve({ ok: false, skipped: 'inflight' });
    inboxMoreInFlight = true;
    var _syncH = {};
    try { var _t = (typeof ptfAuthToken === 'function' ? ptfAuthToken() : ''); if (_t) _syncH['X-CRM-Token'] = _t; } catch(e) {}
    var _offset = siteSuppliers().length;
    var _since = '';
    try { _since = siteCacheGet('ptf_site_inbox_sig') || ''; } catch(eSl) {}
    var _url = API + '?action=get_inbox&since=' + encodeURIComponent(_since) + '&limit=' + SITE_SUP_PAGE + '&offset=' + _offset;
    var promise = bridgeFetchJson(_url, { headers: _syncH }, 'get_inbox_more')
      .then(function (d) {
        if (d.fresh) return { ok: true, fresh: true };
        siteSupMerge(d.suppliers || [], (d.supTotal || 0));
        if (document.getElementById('supPendWrap')) renderSupPending();
        return { ok: true, fresh: false };
      })
      .catch(function (error) {
        return { ok: false, error: error && error.message || 'network' };
      })
      .then(function (result) {
        inboxMoreInFlight = false;
        if (typeof cb === 'function') { try { cb(!!(result && result.ok), result); } catch (eCb) {} }
        return result;
      });
    return promise;
  };

  /* ---- تامین‌کنندگان: بخش «ثبت‌نام‌شده از سایت» ---- */
  var _buildSup = window.buildSuppliers;
  window.buildSuppliers = function () {
    return '<div id="supPendWrap" style="display:none"></div>' +
      '<h4 id="supApprovedH4" style="margin:4px 0 10px;font-size:14px">✅ فهرست تامین‌کنندگان تاییدشده</h4>' + _buildSup();
  };
  var _renderSup = window.renderSuppliers;
  window.renderSuppliers = function () {
    if (typeof _renderSup === 'function') _renderSup();
    else if (typeof renderSuppliers2 === 'function') renderSuppliers2();
    renderSupPending();
  };

  /* v34.7.79 (SUP-PAY-TERMS): برچسب و نشان امتیاز شرایط پرداخت تامین‌کننده.
     payTerms: cash/credit | creditRange: 30/60/90/120/180/365 | payScore: 0–18 */
  window.ptfSupPayLabel = function (s) {
    if (!s) return '';
    if (s.payTerms === 'cash') return '💵 نقدی';
    if (s.payTerms === 'credit') {
      var map = { '30': '🧾 تعهدی — تا ۱ ماهه', '60': '🧾 تعهدی — ۱ تا ۲ ماهه', '90': '🧾 تعهدی — ۲ تا ۳ ماهه', '120': '🧾 تعهدی — ۳ تا ۴ ماهه', '180': '🧾 تعهدی — ۴ تا ۶ ماهه', '365': '🧾 تعهدی — بیش از ۶ ماهه' };
      return map[s.creditRange] || '🧾 تعهدی';
    }
    return '';
  };
  window.ptfSupPayBadge = function (s) {
    var lb = window.ptfSupPayLabel(s);
    if (!lb) return '';
    var sc = (s.payScore != null && s.payScore !== '') ? +s.payScore : 0;
    return lb + ' <span class="bd" style="background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:10.5px" title="امتیاز شرایط پرداخت در ارزیابی تامین‌کننده (نرم بازار ایران)">+' + sc + '</span>';
  };

  window.renderSupPending = function () {
    var el = document.getElementById('supPendWrap');
    if (!el) return;
    var all = siteSuppliers();
    /* v34.36.2 (SUP-INBOX-ORDER): جدیدترین ثبت‌نام اول — حتی اگر کشِ قدیمیِ مرورگر ترتیب
       ثبت (قدیمی‌ترین اول) را نگه داشته باشد، درخواستِ تازه و پیوستش در صفحهٔ اول دیده
       می‌شود و مدیر مجبور نیست «نمایش بیشتر» را پله‌پله بزند (یک علت رایجِ «فایل آپلود نشد»). */
    all = all.slice().sort(function (a, b) {
      var da = String((a && a.date) || ''), db = String((b && b.date) || '');
      return da === db ? 0 : (db > da ? 1 : -1);
    });
    var totalAll = siteSupTotal() || all.length; /* v34.7.91 (SUP-PERF-005): تعداد کل سروری، نه فقط لودشده */
    var pend = all.filter(function (s) { return s.status === 'pending'; });
    var rejected = all.filter(function (s) { return s.status === 'rejected'; }).length;
    /* v34.7.81 (SUP-PERF-001): صفحه‌بندی صندوق ثبت‌نام سایت — ساخت/رندر همزمان همهٔ
       رکوردها (گرچه رکوردها کوچک‌اند) برای ده‌ها/صدها ثبت‌نام، DOM و کارت‌ها را کند می‌کرد.
       پیش‌فرض ۵۰ رکورد؛ «نمایش بیشتر» بقیه را لود می‌کند. */
    var per = 50;
    var page = window._supPendingPage || 0;
    if (page > 0 && page * per >= all.length) page = Math.max(0, Math.ceil(all.length / per) - 1);
    var shown = all.slice(0, (page + 1) * per);
    /* v34.7.66: تب جداگانهٔ «درخواست‌های سایت» — فهرست کامل ثبت‌نام‌های سایت با ضمیمه */
    var tabBtn = document.getElementById('supTabSite');
    if (tabBtn) tabBtn.innerHTML = '🌐 درخواست‌های سایت' + (pend.length ? ' <b style="background:#fff;color:#c2410c;border-radius:8px;padding:0 7px">' + pend.length + '</b>' : '');
    /* v34.7.81 (SUP-PERF-001): وقتی تب سایت باز نیست، بدنهٔ جدول را نساز — فقط بج
       بالای تب به‌روز بماند و با انتخاب تب، جدول همان لحظه ساخته شود. */
    if (el.style.display === 'none' && (window._supTabCur || '') !== 'site') {
      window._supPendingPage = 0;
      return;
    }
    var ST = { pending: '<span class="bd" style="background:#fef3c7;color:#b45309">در انتظار بررسی</span>',
      approved: '<span class="bd b-st4">✅ تایید شده</span>',
      rejected: '<span class="bd" style="background:#fee2e2;color:#b91c1c">✖ رد شده</span>' };
    var h = '<div style="background:#fff7ed;border:1px solid #fdba74;border-radius:14px;padding:14px;margin-bottom:16px">' +
      '<h4 style="margin:0 0 6px;font-size:13.5px;color:#c2410c">🌐 ثبت‌نام‌شده از سایت (' + totalAll + ' — ' + pend.length + ' در انتظار' + (rejected ? '، ' + rejected + ' رد شده' : '') + ')</h4>' +
      '<small style="color:#9a3412">برای مشاهدهٔ فایل کاتالوگ/پیوست هر ثبت‌نام، روی «👁 جزئیات» یا نشان 📎 کلیک کنید.</small>' +
      '<div style="margin-top:8px"><a href="javascript:void(0)" onclick="syncServerInbox()" style="color:#0e7490;font-size:12px">🔄 بروزرسانی از سرور</a></div>' +
      '<div class="tb2" style="margin-top:8px"><table><thead><tr><th>شماره یکتا</th><th>شرکت</th><th>مسئول</th><th>تماس</th><th>حوزه</th><th>شرایط پرداخت</th><th>وضعیت</th><th>ضمیمه</th><th>عملیات</th></tr></thead><tbody>';
    if (!all.length) {
      h += '<tr><td colspan="9" style="text-align:center;color:#94a3b8;padding:18px">ثبت‌نامی از سایت ثبت نشده است</td></tr>';
    } else {
      shown.forEach(function (s) {
        var meta = siteAttachmentMeta(s.attachment);
        var attBadge = meta
          ? '<button class="bt bt-o" style="padding:3px 8px;font-size:11.5px;color:#6d28d9;border-color:#ddd6fe" title="مشاهدهٔ پیوست" onclick="supSiteDetail(\'' + ptfOnClickArg(s.code) + '\')">📎 ' + escP(meta.name) + '</button>'
          /* v34.36.2: «فایل نرسید» از «اصلاً فایلی نفرستاده» جدا می‌شود — با علت واقعی */
          : (s.attachmentError
            ? '<button class="bt bt-o" style="padding:3px 8px;font-size:11.5px;color:#b91c1b;border-color:#fecaca;background:#fef2f2" title="' + escP(s.attachmentError) + '" onclick="supSiteDetail(\'' + ptfOnClickArg(s.code) + '\')">⚠️ پیوست نرسید</button>'
            : '<span class="bd" style="background:#f1f5f9;color:#94a3b8">بدون ضمیمه</span>');
        var payBadge = window.ptfSupPayBadge(s) || '<span style="color:#cbd5e1">—</span>';
        h += '<tr><td><b>' + escP(s.code) + '</b></td><td>' + escP(s.company) + '</td><td>' + escP(s.name || '-') + '</td>' +
          '<td style="direction:ltr">' + escP(s.phone || '-') + '</td><td style="font-size:11px">' + escP(s.category || '-') + '</td><td style="font-size:11px">' + payBadge + '</td><td style="font-size:11px">' + (ST[s.status] || '') + '</td><td>' + attBadge + '</td><td>' +
          '<button class="bt bt-o" style="padding:4px 9px;font-size:11.5px;color:#0e7490" onclick="supSiteDetail(\'' + ptfOnClickArg(s.code) + '\')">👁 جزئیات</button> ' +
          (s.status === 'pending' && isSenior()
            ? '<button class="bt" style="padding:4px 9px;font-size:11.5px;background:#059669" onclick="supApprove(\'' + ptfOnClickArg(s.code) + '\')">✅ تایید</button> ' +
              '<button class="bt bt-o" style="padding:4px 9px;font-size:11.5px;color:#7c3aed;border-color:#ddd6fe" title="ثبت‌کننده خریدار/کارفرماست که اشتباهی فرم تامین‌کنندگان را پر کرده — پیامک هدایت به فرم استعلام خرید می‌رود" onclick="supRedirect(\'' + ptfOnClickArg(s.code) + '\')">🛒 خریدار است</button> ' +
              '<button class="bt bt-o" style="padding:4px 9px;font-size:11.5px;color:#dc2626" onclick="supReject(\'' + ptfOnClickArg(s.code) + '\')">✖ رد</button>'
            : (s.status === 'pending' ? '<span style="font-size:11px;color:#94a3b8">فقط مدیران ارشد</span>' : '')) +
          (isSenior()
            ? '<button class="bt bt-o" style="padding:4px 9px;font-size:11.5px;color:#dc2626;border-color:#fecaca" title="حذف ثبت‌نام سایت" onclick="supSiteDelete(\'' + ptfOnClickArg(s.code) + '\')">🗑</button>'
            : '') +
          '</td></tr>';
      });
      var serverMore = siteSupTotal() > all.length;
      if (all.length > shown.length || serverMore) {
        h += '<tr><td colspan="9" style="text-align:center;padding:10px;background:#fffbeb">' +
          '<button class="bt bt-o" style="font-size:12px;color:#b45309;border-color:#fde68a" onclick="supPendingMore()">⬇ نمایش ' +
          (serverMore ? SITE_SUP_PAGE : Math.min(per, all.length - shown.length)) + ' مورد دیگر (' + shown.length + ' از ' + totalAll + ')</button></td></tr>';
      }
    }
    el.innerHTML = h + '</tbody></table></div></div>';
  };
  window.supPendingMore = function () {
    /* v34.7.91 (SUP-PERF-005): اگر هنوز کل رکوردها از سرور لود نشده، صفحهٔ بعدی را
       از سرور بگیر و ادغام کن؛ سپس رندر قبلی را گام‌به‌گام نمایش بده. */
    if (siteSupTotal() > siteSuppliers().length && typeof window.syncServerInboxMore === 'function') {
      syncServerInboxMore(function () {
        window._supPendingPage = (window._supPendingPage || 0) + 1;
        if (typeof renderSupPending === 'function') renderSupPending();
      });
      return;
    }
    window._supPendingPage = (window._supPendingPage || 0) + 1;
    if (typeof renderSupPending === 'function') renderSupPending();
  };

  /* v34.7.66: جزئیات کامل ثبت‌نام تامین‌کننده سایت + نمایش/دانلود فایل پیوست */
  window.supSiteDetail = function (code) {
    var s = siteSuppliers().filter(function (x) { return x.code === code; })[0];
    if (!s) { alert('ثبت‌نام موردنظر یافت نشد (بروزرسانی از سرور را بزنید)'); return; }
    var row = function (lb, v, ltr) {
      return '<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px dashed var(--brd);font-size:13px"><b style="min-width:130px;color:#475569">' + lb + '</b><span style="flex:1' + (ltr ? ';direction:ltr;text-align:left' : '') + '">' + (v ? escP(v) : '<span style="color:#cbd5e1">—</span>') + '</span></div>';
    };
    var html = '<div class="md-b" style="display:grid;z-index:1650" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:640px;max-height:92vh;overflow:auto">' +
      '<h3>👁 جزئیات ثبت‌نام تامین‌کننده — ' + escP(code) + '</h3>' +
      row('🏢 نام شرکت', s.company) +
      row('👤 مسئول', s.name) +
      row('📞 شماره تماس', s.phone, true) +
      row('📧 ایمیل', s.email, true) +
      row('🗂 حوزه فعالیت', s.category) +
      row('🏷 نوع', s.type) +
      row('🏭 برندها', s.brands) +
      '<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px dashed var(--brd);font-size:13px"><b style="min-width:130px;color:#475569">💳 شرایط پرداخت</b><span style="flex:1">' + (window.ptfSupPayBadge(s) || '<span style="color:#cbd5e1">—</span>') + '</span></div>' +
      row('🗓 تاریخ ثبت', s.date) +
      '<div style="margin:10px 0"><b style="font-size:13px;color:#475569">📝 شرح درخواست:</b>' +
      '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:12px;padding:12px 14px;font-size:13px;line-height:2;white-space:pre-wrap;max-height:180px;overflow:auto;margin-top:6px">' + (s.message ? escP(s.message) : '<span style="color:#cbd5e1">—</span>') + '</div></div>' +
      siteAttachmentHtml(s.attachment) +
      /* v34.36.2: اگر پیوست نرسیده، علت + محدودیت‌های میزبان همان‌جا مستند می‌شود */
      (!s.attachment && s.attachmentError
        ? '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:10px 14px;font-size:12.5px;margin:-4px 0 10px;color:#991b1b;line-height:2">⚠️ <b>پیوست این ثبت‌نام به سرور نرسیده است.</b><br>علت گزارش‌شده هنگام ثبت: ' + escP(s.attachmentError) +
          (siteAttachmentDiagLine(s.attachmentDiag) ? '<br><small dir="ltr" style="color:#7f1d1d">' + escP(siteAttachmentDiagLine(s.attachmentDiag)) + '</small>' : '') +
          '<br><small style="color:#7f1d1d">تامین‌کننده می‌تواند با دکمهٔ «ارسال دوبارهٔ فایل» در صفحهٔ ثبت‌نام، همان فایل را به همین کد رهگیری اضافه کند — بدون ساخت رکورد تکراری.</small></div>'
        : '') +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;flex-wrap:wrap">' +
      (isSenior() && s.status === 'pending'
        ? '<button class="bt" style="background:#059669" onclick="this.closest(\'.md-b\').remove();supApprove(\'' + ptfOnClickArg(code) + '\')">✅ تایید و ورود به فهرست</button>' +
          '<button class="bt bt-o" style="color:#7c3aed;border-color:#ddd6fe" onclick="this.closest(\'.md-b\').remove();supRedirect(\'' + ptfOnClickArg(code) + '\')">🛒 خریدار است — هدایت</button>'
        : '') +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">بستن</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.supApprove = function (code) {
    var s = siteSuppliers().filter(function (x) { return x.code === code; })[0];
    if (!s) return;
    if (typeof ptfDialog === 'function') {
      ptfDialog({
        title: '✅ تایید تامین‌کننده — ' + s.company,
        body: 'این ثبت‌نام تایید و به فهرست تامین‌کنندگان تاییدشده اضافه می‌شود. پیامک تایید به تامین‌کننده ارسال می‌گردد (در صورت فعال بودن پیامک).',
        fields: [{ id: 'note', label: 'دلیل / یادداشت تایید (در سابقه ثبت می‌شود)', type: 'textarea', rows: 2, value: 'مدارک کامل — تایید شد' }],
        okText: '✅ تایید و ثبت',
        onOk: function (v) { supApproveCommit(code, v.note || ''); }
      });
      return;
    }
    supApproveCommit(code, 'مدارک کامل — تایید شد');
  };
  window.supApproveCommit = function (code, note) {
    var s = siteSuppliers().filter(function (x) { return x.code === code; })[0];
    if (!s) return;
    var items = getData('ptf_crm_suppliers');
    if (!items.some(function (x) { return x.cd === code; })) {
      /* v34.7.66: حفظ پیوست ابری و متن درخواست روی رکورد تاییدشده (قبلاً حذف می‌شد) */
      var siteAtt = siteAttachmentMeta(s.attachment);
      var importedFiles = {};
      if (siteAtt && siteAtt.cloud) importedFiles.oth = [{ key: siteAtt.key, name: siteAtt.name, size: siteAtt.size, mode: 'arvan', t: faDateTime(), source: 'site' }];
      /* v34.29.7 (SITE-PARITY): تامین‌کنندهٔ سایت هم مثل فرم استاندارد CRM اشخاص رابط
         با کانال‌های تماس می‌گیرد (قبلاً فقط nm/ph اسکالر — شماره در کارت/ویرایش
         «شخصِ تماس» دیده نمی‌شد). طبقه‌بندی موبایل/ثابت مثل ptfXlsPerson. */
      var supCh = (function (ph) { var d = String(ph || '').replace(/\D/g, '').replace(/^0098/, '0').replace(/^98/, '0'); if (!d) return { tels: [], mobs: [] }; if (/^09\d{9}$/.test(d)) return { tels: [], mobs: [{ n: String(ph).trim(), lb: 'فرم سایت' }] }; return { tels: [{ n: String(ph).trim(), ext: '', lb: 'فرم سایت' }], mobs: [] }; })(s.phone);
      var recSup = { cd: code, co: s.company, kind: 'حقوقی', nm: s.name, ph: s.phone, ca: s.category, brands: s.brands || '', email: s.email || '', src: 'site', approvedBy: curSession().name, approvedAt: faDateTime(), files: importedFiles, message: s.message || '', apprNote: note || '', payTerms: s.payTerms || '', creditRange: s.creditRange || '', payScore: (s.payScore != null && s.payScore !== '') ? +s.payScore : 0,
        people: (s.name || s.phone || s.email) ? [{ nm: s.name || s.company, nmEn: '', role: 'رابط (فرم سایت)', dept: '', tels: supCh.tels, mobs: supCh.mobs, mails: s.email ? [{ n: s.email, lb: '' }] : [], primary: true, src: 'site' }] : [] };
      // US-174: هشدار تکراری بودن با فهرست تاییدشده (تصمیم نهایی با مدیر ارشد)
      if (typeof ptfCheckDup === 'function') {
        var dups = ptfCheckDup('supplier', recSup, null);
        if (dups.length && !confirm(dedupMsg(dups) + '\n\n⚠️ با این حال، این ثبت‌نام سایت تایید و به‌عنوان رکورد جدید اضافه شود؟')) return;
      }
      if (typeof dedupStamp === 'function') dedupStamp(recSup);
      items.unshift(recSup);
      /* v34.8.23 (W1-iterate): تامین‌کنندهٔ تاییدشده از سایت با فرمان اتمیک */
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_suppliers', items, { reason: 'site-approve' });
      else setData('ptf_crm_suppliers', items);
    }
    api('set_status', { type: 'supplier', code: code, status: 'approved', statusText: 'تایید شد — به فهرست تامین‌کنندگان تاییدشده اضافه شدید', note: note || '', by: curSession().name }, function () { syncServerInbox(); });
    try { if (typeof window.ntfResolveByRef === 'function') window.ntfResolveByRef(code); } catch (eNR1) {} /* v34.29.6: درخواست سایت تعیین‌وضع شد — کارت اعلان site_req برای همه بسته شود */
    if (typeof audit === 'function') audit('تامین‌کنندگان', 'تایید تامین‌کننده سایت: ' + s.company + (note ? ' — ' + note : ''), code);
    notify({ toRoles: SENIOR_ROLES, title: '✅ تامین‌کننده «' + s.company + '» (' + code + ') توسط ' + curSession().name + ' تایید شد', kind: 'supplier_ok', channels: ['cart'], link: { panel: 'sup' } });
    if (typeof ptfToast === 'function') ptfToast('✅ تایید شد — پیامک اطلاع‌رسانی به تامین‌کننده ارسال می‌شود', 'ok');
    renderSuppliers();
    updateInboxBadge();
  };

  window.supReject = function (code) {
    var s = siteSuppliers().filter(function (x) { return x.code === code; })[0];
    if (!s) return;
    if (typeof ptfDialog === 'function') {
      ptfDialog({
        title: '✖ رد تامین‌کننده — ' + s.company,
        body: 'دلیل رد را انتخاب و در صورت نیاز توضیح دهید. با انتخاب «نقصان مدارک»، تامین‌کننده می‌تواند مدارک را تکمیل و دوباره ثبت‌نام کند.',
        fields: [
          { id: 'reasonType', label: 'دلیل رد *', type: 'select', value: 'mismatch', options: [
            { v: 'mismatch', lb: 'عدم تطابق با نیازمندی‌ها' },
            { v: 'docs', lb: 'نقصان مدارک (امکان تکمیل و ثبت مجدد)' },
            { v: 'other', lb: 'سایر' }
          ]},
          { id: 'note', label: 'توضیح (در رهگیری و پیامک به تامین‌کننده نمایش داده می‌شود)', type: 'textarea', rows: 2, value: '' }
        ],
        danger: true, okText: 'رد ثبت‌نام',
        onOk: function (v) { supRejectCommit(code, v.reasonType || 'mismatch', v.note || ''); }
      });
      return;
    }
    var reason = prompt('دلیل رد:', 'عدم تطابق با نیازمندی‌های فعلی');
    if (reason === null) return;
    supRejectCommit(code, 'mismatch', reason);
  };
  window.supRejectCommit = function (code, reasonType, note) {
    var s = siteSuppliers().filter(function (x) { return x.code === code; })[0];
    if (!s) return;
    var REASON_LB = { docs: 'نقصان مدارک', mismatch: 'عدم تطابق با نیازمندی‌ها', other: 'سایر' };
    var reopen = reasonType === 'docs';
    var stText = 'رد شد — ' + (REASON_LB[reasonType] || 'سایر') + (note ? ' (' + note + ')' : '');
    api('set_status', { type: 'supplier', code: code, status: 'rejected', statusText: stText, rejectType: reasonType || '', note: note || '', reopen: reopen ? 1 : 0, by: curSession().name }, function () { syncServerInbox(); });
    try { if (typeof window.ntfResolveByRef === 'function') window.ntfResolveByRef(code); } catch (eNR2) {} /* v34.29.6: رد هم کارت site_req را می‌بندد */
    if (typeof audit === 'function') audit('تامین‌کنندگان', 'رد تامین‌کننده سایت: ' + s.company + ' — ' + (REASON_LB[reasonType] || 'سایر') + (note ? ' (' + note + ')' : ''), code);
    if (reopen && typeof ptfToast === 'function') ptfToast('↻ رد با امکان تکمیل مدارک ثبت شد — پیامک به تامین‌کننده ارسال می‌شود تا مدارک را تکمیل کند', 'ok');
    renderSuppliers();
  };

  /* v34.39.57 (WRONG-FORM-REDIRECT): جهت معکوس — خریدارِ ثبت‌شده در فرم تامین‌کنندگان */
  window.supRedirect = function (code) {
    var s = siteSuppliers().filter(function (x) { return x.code === code; })[0];
    if (!s) return;
    var msg = '«' + (s.company || code) + '» خریدار/کارفرمایی است که اشتباهی فرم ثبت‌نام تامین‌کنندگان را پر کرده؟\n\n' +
      'با این اقدام:\n' +
      '• ثبت‌نام از صف بررسی خارج می‌شود (تاریخچه‌اش می‌ماند)\n' +
      '• پیامک راهنما با لینک «فرم استعلام خرید» به ' + (s.phone || 'شمارهٔ ثبت‌شده') + ' ارسال می‌شود و اطلاعاتش پیش‌پر می‌شود\n' +
      '• در صفحهٔ رهگیری هم همین راهنما و دکمه نمایش داده می‌شود';
    if (!confirm(msg)) return;
    api('set_status', { type: 'supplier', code: code, status: 'redirected', rejectType: 'wrong_form', statusText: 'ثبت در فرم اشتباه — راهنمای ثبت استعلام خرید ارسال شد', by: curSession().name }, function (resp) {
      syncServerInbox();
      if (typeof ptfToast === 'function') ptfToast(resp && resp.sms ? '🛒 هدایت ثبت شد — پیامک لینک فرم استعلام خرید ارسال شد' : '🛒 هدایت ثبت شد — پیامک ارسال نشد؛ راهنما در صفحهٔ رهگیری نمایش داده می‌شود', resp && resp.sms ? 'ok' : 'warn');
      renderSuppliers();
    });
    try { if (typeof window.ntfResolveByRef === 'function') window.ntfResolveByRef(code); } catch (eNR6) {}
    if (typeof audit === 'function') audit('تامین‌کنندگان', 'هدایت فرم اشتباه به استعلام خرید: ' + (s.company || ''), code);
  };

  /* v34.7.74 (SUP-SITE-DELETE): حذف رکورد ثبت‌نام سایت از صندوق ورودی.
     رکورد فقط از «suppliers» سرور حذف می‌شود؛ اگر تاییدشده باشد، رکورد تاییدشدهٔ
     فهرست اصلی (ptf_crm_suppliers) دست‌نخورده می‌ماند. پیوست ابری هم حذف نمی‌شود
     (طبق سیاست «حذف ناخواستهٔ فایل ممنوع»). */
  window.supSiteDelete = function (code) {
    var s = siteSuppliers().filter(function (x) { return x.code === code; })[0];
    if (!s) return;
    if (!isSenior()) { alert('⛔ فقط مدیران ارشد می‌توانند ثبت‌نام سایت را حذف کنند'); return; }
    var extra = (s.status === 'approved')
      ? '\n\n⚠️ این ثبت‌نام تایید شده است؛ فقط رکورد ثبت‌نام سایت حذف می‌شود و تامین‌کنندهٔ تاییدشده در فهرست اصلی باقی می‌ماند.'
      : '';
    if (!confirm('🗑 حذف ثبت‌نام سایت «' + s.company + '» (' + code + ')?' + extra + '\n\nاین عملیات برگشت‌پذیر نیست.')) return;
    api('del_supplier_site', { type: 'supplier', code: code, by: curSession().name }, function (d) {
      if (d && d.ok) {
        try {
          var list = siteSuppliers().filter(function (x) { return x.code !== code; });
          siteCacheSet('ptf_site_suppliers', JSON.stringify(list));
        } catch (e) {}
        if (typeof audit === 'function') audit('تامین‌کنندگان', 'حذف ثبت‌نام سایت: ' + s.company + ' (' + code + ')', code);
        if (typeof ptfToast === 'function') ptfToast('🗑 ثبت‌نام سایت «' + s.company + '» حذف شد', 'ok');
        else alert('🗑 ثبت‌نام سایت حذف شد');
        if (typeof renderSupPending === 'function') renderSupPending();
        if (typeof renderSuppliers === 'function') renderSuppliers();
        if (typeof updateInboxBadge === 'function') updateInboxBadge();
        if (typeof syncServerInbox === 'function') syncServerInbox();
        try { if (typeof window.ntfResolveByRef === 'function') window.ntfResolveByRef(code); } catch (eNR3) {} /* v34.29.6: حذف ثبت‌نام هم کارت site_req را می‌بندد */
      } else {
        var err = '⚠️ حذف ناموفق: ' + ((d && d.error) || 'سرور در دسترس نیست');
        if (typeof ptfToast === 'function') ptfToast(err, 'warn');
        else alert(err);
      }
    });
  };

  /* ============ US-136: استعلامات — بازطراحی و رفع باگ ============ */

  window.editRfq = function (cd) {
    var r = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    var wf = (typeof wfCompute === 'function' ? wfCompute(r) : '') || r.wf || 'inq';
    var WF_MAP = (typeof WF !== 'undefined' ? WF : {});
    var wfInfo = WF_MAP[wf] || { lb: 'دریافت اولیه', cl: '#e2e8f0' };
    var log = (r.wfLog || []).slice().reverse().map(function (e) {
      var eInfo = WF_MAP[e.wf] || {};
      return '<div style="border-right:2px solid var(--brd);padding:3px 10px 3px 0;margin-bottom:4px;font-size:12px"><span style="color:#94a3b8">' + escP(e.t || '') + ' — ' + escP(e.by || '') + '</span> ' + escP(eInfo.lb || e.wf || '') + (e.ev ? ' <small style="color:#64748b">(' + escP(e.ev) + ')</small>' : '') + '</div>';
    }).join('') || '<div style="color:#94a3b8;font-size:12px">رویدادی ثبت نشده</div>';
    /* v17.3 (US-413): منبع واحد وضعیت‌ها — st8/st9 خودکار در ویرایش هم می‌آیند */
    /* v34.39.70 (RFQ-SCOPE-OUT): وضعیت‌های پایانی از این لیست بیرون می‌مانند — نوشتن
       وضعیت پایانی از فرم ویرایش، دلیل را دور می‌زد. بستن فقط از دکمهٔ اختصاصی و با دلیل. */
    var sts = (window.PTF_RFQ_STATUSES || []).filter(function (x) { return x.v !== 'stX' && x.v !== 'stO'; }).map(function (x) { return { id: x.v, lb: x.t }; });
    var stOpts = sts.map(function(s){ return '<option value="' + s.id + '"' + ((r.st||'st1')===s.id ? ' selected':'') + '>' + s.lb + '</option>'; }).join('');
    var html = '<div class="md-b" style="display:grid;z-index:1500" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:600px;max-height:92vh;overflow:auto">' +
      '<h3>✏️ ویرایش و گردش کار درخواست — ' + escP(cd) + '</h3>' +
      (function(){
        var cr = r.crBy || '';
        var crAt = r.crAt || '';
        if (r.src === 'site') return '<div style="font-size:12px;color:#0369a1;background:#e0f2fe;border:1px solid #bae6fd;border-radius:9px;padding:6px 9px;margin:-4px 0 10px">🌐 <b>ثبت‌شده از وب‌سایت</b>' + (r.siteSubmittedAt ? ' — ' + escP(r.siteSubmittedAt) : '') + '</div>';
        /* v34.39.86 (MAIL-TO-RFQ): درخواستی که از پنل ایمیل ساخته شده — فرستنده/موضوع/تاریخ ایمیل مبدأ */
        if (r.src === 'email') return '<div style="font-size:12px;color:#0e7490;background:#ecfeff;border:1px solid #a5f3fc;border-radius:9px;padding:6px 9px;margin:-4px 0 10px;line-height:1.9">📧 <b>ثبت‌شده از ایمیل شرکت</b>' +
          (r.emailFrom ? ' — از: <span dir="ltr">' + escP(r.emailFrom) + '</span>' : '') +
          (r.emailSubject ? '<br>موضوع ایمیل: ' + escP(r.emailSubject) : '') +
          (r.emailDate ? '<br>تاریخ ایمیل: ' + escP(String(r.emailDate).slice(0, 40)) : '') + '</div>';
        if (!cr && !crAt) return '<div style="font-size:12px;color:#94a3b8;margin:-4px 0 10px">📝 ثبت‌کننده: نامشخص (قدیمی)</div>';
        var nm = cr;
        try { var u2 = (getData('ptf_crm_users')||[]).filter(function(x){return x.username===cr||x.user===cr;})[0]; if(u2) nm=u2.name||u2.nm||cr; } catch(e){}
        return '<div style="font-size:12px;color:#475569;margin:-4px 0 10px">📝 ثبت: <b>' + escP(nm||'—') + '</b>' + (crAt ? ' — ' + escP(crAt) : '') + '</div>';
      })() +
      (function () {
        if (!r.assignee) return '';
        var htmlA = (typeof window.ptfRfqAssigneeHtml === 'function') ? window.ptfRfqAssigneeHtml(r) : ('👤 ' + escP(r.assignee.name || r.assignee.user || ''));
        return '<div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:8px 12px;font-size:12.5px;color:#1e3a8a;margin-bottom:10px"><b>👤 مسئول رسیدگی فعلی</b><div style="margin-top:4px">' + htmlA + '</div></div>';
      })() +
      '<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:8px 12px;font-size:12px;color:#166534;margin-bottom:10px">قفل ویرایش برداشته شده است؛ شما می‌توانید مشخصات استعلام یا وضعیت آن را آزادانه ویرایش و ذخیره کنید.</div>' +
      '<div style="text-align:center;margin-bottom:12px"><span class="bd" style="background:' + wfInfo.cl + ';font-size:13px;padding:7px 16px">' + escP(wfInfo.lb) + '</span></div>' +
      '<div class="fld"><label>نام شرکت / مشتری</label><input type="text" id="er_co" value="' + escP(r.co||'') + '"></div>' +
      '<div class="fr"><div class="fld"><label>مسئول / رابط</label><input type="text" id="er_con" value="' + escP(r.con||'') + '"></div>' +
      '<div class="fld"><label>حوزه کاری</label><input type="text" id="er_ca" value="' + escP(r.ca||'') + '"></div></div>' +
      '<div class="fld"><label>موضوع / شرح</label><input type="text" id="er_subj" value="' + escP(r.subj||'') + '"></div>' +
      /* v14.6 (US-348): مهلت پاسخ در ویرایش هم قابل ثبت/اصلاح */
      '<div class="fld"><label>⏳ مهلت پاسخ به کارفرما (شمسی)</label>' + (typeof ptfDateInput==="function" ? ptfDateInput("er_due_j", r.dueISO||"") : '<input type="text" id="er_due_j" value="' + escP(r.dueISO||'') + '" style="direction:ltr;color:#b45309">') + '</div>' +
      /* v12.7 (US-314): اقلام استعلام — نمایش در همین مودال + دکمه ورود/ویرایش کامل */
      (function () {
        var its = getData('ptf_crm_inqitems').filter(function (x) { return x.inqNo === cd || x.cd === cd; });
        if (!its.length && r.items && r.items.length) its = r.items;
        var itRows = its.slice(0, 8).map(function (it, ii) {
          return '<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px dashed var(--brd);font-size:12px"><span>' + (ii + 1) + '. ' + escP(it.nm || it.name || '-') + '</span><span style="color:#64748b;white-space:nowrap">' + escP(String(it.qty || 1)) + ' ' + escP(it.un || it.unit || 'عدد') + '</span></div>';
        }).join('');
        return '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:12px;padding:10px 14px;margin-bottom:10px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
          '<b style="font-size:13px">📋 اقلام استعلام (' + its.length + ' قلم)</b>' +
          '<button type="button" class="bt bt-o" style="padding:4px 11px;font-size:12px;color:#7c3aed;border-color:#ddd6fe" onclick="this.closest(\'.md-b\').remove();if(typeof ptfOpenFullInqEditor===\'function\')ptfOpenFullInqEditor(\'' + ptfOnClickArg(cd) + '\')">' + (its.length ? '✏️ ویرایش اقلام' : '+ ورود اقلام (دستی / اکسل / دستیار)') + '</button></div>' +
          (itRows || '<div style="color:#94a3b8;font-size:12px">قلمی ثبت نشده — با دکمه بالا وارد کنید تا «از درخواست» در پیشنهادها فعال شود</div>') +
          (its.length > 8 ? '<div style="color:#94a3b8;font-size:11px;margin-top:4px">… و ' + (its.length - 8) + ' قلم دیگر (در ویرایش اقلام)</div>' : '') +
          '</div>';
      })() +
      '<div class="fld"><label>وضعیت دستی</label><select id="er_st">' + stOpts + '</select></div>' +
      /* v15.7 (US-388 ②): ضمایم درخواست — مشاهده/دانلود مستقیم داخل مودال ویرایش */
      (function () {
        var cats = { inq: '📥 فایل استعلام', ds: '📊 دیتاشیت', img: '🖼 عکس کالا', dwg: '📐 نقشه', oth: '📎 سایر', cat: '📚 کاتالوگ' };
        var fh = '';
        var tot = 0;
        Object.keys(cats).forEach(function (k2) {
          ((r.files || {})[k2] || []).forEach(function (f2) {
            tot++;
            fh += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-bottom:1px dashed var(--brd);font-size:12px">' +
              '<span>' + cats[k2] + ' — ' + escP(f2.name || '-') + '</span>' +
              (f2.key ? '<span style="white-space:nowrap"><a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f2.key) + '\')" style="color:#0e7490">👁 مشاهده</a> <a href="javascript:void(0)" onclick="ptfDownloadStoredFile(\'' + ptfOnClickArg(f2.key) + '\',\'' + ptfOnClickArg(f2.name || 'file') + '\')" style="color:#059669">⬇️ دانلود</a></span>' : '<small style="color:#94a3b8">صف محلی</small>') + '</div>';
          });
        });
        return '<div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:12px;padding:10px 14px;margin-bottom:10px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b style="font-size:13px">📎 ضمایم درخواست (' + tot + ')</b>' +
          '<button type="button" class="bt bt-o" style="padding:4px 11px;font-size:12px;color:#6d28d9;border-color:#ddd6fe" onclick="ptfManageInqAttachments(\'' + ptfOnClickArg(cd) + '\')">＋ افزودن / مدیریت</button></div>' +
          (fh || '<div style="color:#94a3b8;font-size:12px">ضمیمه‌ای ثبت نشده — با دکمه بالا اضافه کنید</div>') + '</div>';
      })() +
      /* v34.39.70: بستن درخواست (خارج از حوزه/عدم پیگیری) — با دلیل و ردپای تیم‌ها */
      (function () {
        var isClosed = (typeof window.ptfRfqIsTerminalSt === 'function') && window.ptfRfqIsTerminalSt(r.st);
        return '<div style="background:' + (isClosed ? '#f0fdf4;border:1px solid #bbf7d0' : '#fef2f2;border:1px solid #fecaca') + ';border-radius:10px;padding:8px 12px;font-size:12px;margin:6px 0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<span style="color:' + (isClosed ? '#166534' : '#991b1b') + '">' + (isClosed ? 'این درخواست بسته شده است.' : 'اگر این درخواست حوزهٔ کار ما نیست یا تصمیم به عدم پیگیری گرفته شد، آن را با دلیل ببندید (حذف نکنید).') + '</span>' +
          (isClosed
            ? '<button type="button" class="bt bt-o" style="padding:5px 12px;font-size:12px;color:#059669;border-color:#bbf7d0" onclick="this.closest(\'.md-b\').remove();ptfRfqReopen(\'' + ptfOnClickArg(cd) + '\')">↩️ بازگشایی</button>'
            : '<button type="button" class="bt bt-o" style="padding:5px 12px;font-size:12px;color:#b91c1c;border-color:#fecaca" onclick="this.closest(\'.md-b\').remove();ptfRfqScopeDialog(\'' + ptfOnClickArg(cd) + '\',\'stO\')">🚫 خارج از حوزه / عدم پیگیری</button>') +
          '</div>';
      })() +
      '<h4 style="margin:10px 0 6px;font-size:13px">🕓 تاریخچه گردش کار</h4>' + log +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;border-top:1px solid var(--brd);padding-top:10px">' +
      '<button class="bt bt-o" style="color:#dc2626;border-color:#fecaca" onclick="delRfq(\'' + ptfOnClickArg(cd) + '\')">🗑 حذف درخواست</button>' +
      '<div style="display:flex;gap:8px"><button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">بستن</button>' +
      '<button class="bt" onclick="saveRfqEdit(\'' + ptfOnClickArg(cd) + '\')">💾 ذخیره تغییرات</button></div></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.saveRfqEdit = function (cd) {
    var rfqs = getData('ptf_crm_rfqs');
    var _pendingTerminal = ''; /* v34.39.70: وضعیت پایانی انتخاب‌شده — بعد از ذخیرهٔ بقیهٔ فیلدها */
    for (var i = 0; i < rfqs.length; i++) {
      if (rfqs[i].cd === cd) {
        rfqs[i].co = document.getElementById('er_co').value.trim();
        rfqs[i].con = document.getElementById('er_con').value.trim();
        rfqs[i].ca = document.getElementById('er_ca').value.trim();
        rfqs[i].subj = document.getElementById('er_subj').value.trim();
        var _erDue = document.getElementById('er_due'); /* v14.6 US-348 */
        if (_erDue || document.getElementById('er_due_j')) { var _newDue = (typeof ptfJToISO === 'function') ? ptfJToISO((document.getElementById('er_due_j')||{}).value||'') : (_erDue ? _erDue.value : ''); if (rfqs[i].dueISO !== _newDue) rfqs[i].dueNotified = ''; rfqs[i].dueISO = _newDue; }
        var sel = document.getElementById('er_st');
        if (sel) {
          /* v34.39.70 (RFQ-SCOPE-OUT): وضعیت پایانی هرگز از این فرم بی‌دلیل نوشته نمی‌شود —
             بقیهٔ فیلدها ذخیره می‌شوند و بستن از دیالوگ دلیل‌دار انجام می‌گیرد. */
          if ((window.PTF_RFQ_TERMINAL || ['stO', 'stX']).indexOf(sel.value) > -1) _pendingTerminal = sel.value;
          else {
            rfqs[i].st = sel.value;
            rfqs[i].stxt = sel.options[sel.selectedIndex].text;
          }
        }
        break;
      }
    }
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'w2' }); else setData('ptf_crm_rfqs', rfqs);
    if (typeof audit === 'function') audit('استعلامات', 'ویرایش دستی درخواست ' + cd, cd);
    var md = document.querySelector('#panels .md-b:last-child');
    if (md) md.remove();
    if (typeof renderRfq === 'function') renderRfq();
    if (_pendingTerminal) { window.ptfRfqScopeDialog(cd, _pendingTerminal); return; }
    if (typeof ptfToast === 'function') ptfToast('تغییرات درخواست ذخیره شد ✅', 'ok');
  };

  /* ===== v19.7 (BUG-031 — ابلاغ کارفرما): حذف درخواست = حذف آبشاری همه وابسته‌ها.
     ریشه باگ: delRfq اسپرینت ۱۰۲ فقط رکورد rfqs را پاک می‌کرد — پیشنهاد/استعلام/خرید/پرونده
     یتیم می‌ماند و پرونده برنده به درخواست ناموجود اشاره می‌کرد (نقض توالی رویدادها).
     طرح مصوب: اسکن کامل + مودال شفاف + سدهای ایمنی (برنده/فاکتور=فقط ارشد | بایگانی=مسدود). ===== */
  window.ptfRfqCascadeScan = function (cd) {
    var rfq = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === cd; })[0] || {};
    var als = [cd];
    if (rfq.inqNo && als.indexOf(rfq.inqNo) < 0) als.push(rfq.inqNo); /* دو-شناسه‌ای US-386 */
    function inAls(v) { return v && als.indexOf(v) > -1; }
    var out = { aliases: als, offers: [], invoices: [], rfqsmart: [], buycmp: [], payables: [], deals: [], inqitems: 0, archived: [], hasWon: false, hasInvoice: false };
    getData('ptf_crm_offers').forEach(function (o) { if (inAls(o.inqNo)) { out.offers.push(o.no); if (o.st === 'won' && o.kind !== 'TO') out.hasWon = true; } });
    var offNos = {};
    getData('ptf_crm_offers').forEach(function (o) { if (inAls(o.inqNo)) offNos[o.no] = 1; });
    getData('ptf_crm_invoices').forEach(function (v) { if (offNos[v.offerNo]) { out.invoices.push(v.no || v.cd); out.hasInvoice = true; } });
    getData('ptf_crm_rfqsmart').forEach(function (q) { if (inAls(q.srcRfq)) out.rfqsmart.push(q.no); });
    getData('ptf_crm_buycmp').forEach(function (c) { if (inAls(c.inqNo)) out.buycmp.push(c.id); });
    getData('ptf_crm_payables').forEach(function (p) { if (inAls(p.inqNo)) out.payables.push(p.cd); });
    getData('ptf_crm_deals').forEach(function (d) { if (inAls(d.inqNo)) out.deals.push(d.cd); });
    getData('ptf_crm_inqitems').forEach(function (r) { if (inAls(r.inqNo)) out.inqitems++; });
    getData('ptf_crm_projects').forEach(function (p2) { if (inAls(p2.inqNo) && p2.state === 'archived') out.archived.push(p2.no); });
    return out;
  };
  /* هسته حذف آبشاری (قابل تست) — خروجی {ok, why} ؛ سد برنامه‌ای نه فقط UI (درس US-371) */
  window.ptfRfqCascadeDelete = function (cd) {
    var sc = ptfRfqCascadeScan(cd);
    if (sc.archived.length) return { ok: false, why: 'archived' }; /* بایگانی مختومه = سند نهایی — حذف مسدود */
    var senior = (typeof isSenior === 'function') ? isSenior() : false;
    if ((sc.hasWon || sc.hasInvoice) && !senior) return { ok: false, why: 'senior' };
    var als = sc.aliases;
    function inAls(v) { return v && als.indexOf(v) > -1; }
    var offNos = {};
    getData('ptf_crm_offers').forEach(function (o) { if (inAls(o.inqNo)) offNos[o.no] = 1; });
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_offers', getData('ptf_crm_offers').filter(function (o) { return !inAls(o.inqNo); }), { reason: 'w4' }); else setData('ptf_crm_offers', getData('ptf_crm_offers').filter(function (o) { return !inAls(o.inqNo); }));
    /* v34.8.26 (W3): حذف آبشاری فاکتور = فرمان tombstone بازیافت‌پذیر */
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', getData('ptf_crm_invoices').filter(function (v) { return !offNos[v.offerNo]; }), { reason: 'cascade-purge' });
    else setData('ptf_crm_invoices', getData('ptf_crm_invoices').filter(function (v) { return !offNos[v.offerNo]; }));
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqsmart', getData('ptf_crm_rfqsmart').filter(function (q) { return !inAls(q.srcRfq); }), { reason: 'w4' }); else setData('ptf_crm_rfqsmart', getData('ptf_crm_rfqsmart').filter(function (q) { return !inAls(q.srcRfq); }));
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_buycmp', getData('ptf_crm_buycmp').filter(function (c) { return !inAls(c.inqNo); }), { reason: 'w4' }); else setData('ptf_crm_buycmp', getData('ptf_crm_buycmp').filter(function (c) { return !inAls(c.inqNo); }));
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_payables', getData('ptf_crm_payables').filter(function (p) { return !inAls(p.inqNo); }), { reason: 'w4' }); else setData('ptf_crm_payables', getData('ptf_crm_payables').filter(function (p) { return !inAls(p.inqNo); }));
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', getData('ptf_crm_deals').filter(function (d) { return !inAls(d.inqNo); }), { reason: 'w2' }); else setData('ptf_crm_deals', getData('ptf_crm_deals').filter(function (d) { return !inAls(d.inqNo); }));
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_inqitems', getData('ptf_crm_inqitems').filter(function (r) { return !inAls(r.inqNo); }), { reason: 'w2' }); else setData('ptf_crm_inqitems', getData('ptf_crm_inqitems').filter(function (r) { return !inAls(r.inqNo); }));
    /* v34.8.24 (W2): حذف درخواست = فرمان tombstone بازیافت‌پذیر */
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', getData('ptf_crm_rfqs').filter(function (x) { return x.cd !== cd; }), { reason: 'rfq-delete' });
    else setData('ptf_crm_rfqs', getData('ptf_crm_rfqs').filter(function (x) { return x.cd !== cd; }));
    if (typeof audit === 'function') audit('استعلامات', 'حذف آبشاری درخواست ' + cd + ' (BUG-031): ' + sc.offers.length + ' پیشنهاد، ' + sc.invoices.length + ' فاکتور، ' + sc.rfqsmart.length + ' استعلام تامین، ' + sc.buycmp.length + ' جدول خرید، ' + sc.payables.length + ' بستانکاری، ' + sc.deals.length + ' پرونده فروش، ' + sc.inqitems + ' قلم', cd);
    return { ok: true, scan: sc };
  };
  /* ===== v19.8 (US-444 — ابلاغ کارفرما): پاکسازی یک‌باره زنجیره‌های یتیم موجود.
     یتیم = رکوردی که به درخواستی اشاره می‌کند که دیگر وجود ندارد (حذف‌های قبل از BUG-031).
     قاعده: «کل زنجیره پاک شود که چیزی یتیم نماند» — استثنا: زنجیره دارای بایگانی مختومه
     (سند نهایی) پاک نمی‌شود، فقط گزارش می‌شود (هم‌راستا با سد BUG-031). ===== */
  window.ptfOrphanScan = function () {
    var rfqKeys = {};
    getData('ptf_crm_rfqs').forEach(function (r) { rfqKeys[r.cd] = 1; if (r.inqNo) rfqKeys[r.inqNo] = 1; });
    var archivedKeys = {};
    getData('ptf_crm_projects').forEach(function (p) { if (p.state === 'archived' && p.inqNo) archivedKeys[p.inqNo] = 1; });
    var chains = {}; /* key = شماره درخواست ناموجود */
    function mark(key, fam) {
      if (!key || rfqKeys[key]) return null;
      if (!chains[key]) chains[key] = { key: key, offers: 0, invoices: 0, rfqsmart: 0, buycmp: 0, payables: 0, deals: 0, inqitems: 0, archived: !!archivedKeys[key] };
      chains[key][fam]++;
      return chains[key];
    }
    var orphanOfferNos = {};
    getData('ptf_crm_offers').forEach(function (o) { if (o.inqNo && !rfqKeys[o.inqNo]) { mark(o.inqNo, 'offers'); orphanOfferNos[o.no] = o.inqNo; } });
    getData('ptf_crm_invoices').forEach(function (v) { if (!v.orphaned && orphanOfferNos[v.offerNo]) mark(orphanOfferNos[v.offerNo], 'invoices'); });
    getData('ptf_crm_rfqsmart').forEach(function (q) { if (q.srcRfq) mark(q.srcRfq, 'rfqsmart'); });
    getData('ptf_crm_buycmp').forEach(function (c) { if (c.inqNo) mark(c.inqNo, 'buycmp'); });
    getData('ptf_crm_payables').forEach(function (p) { if (!p.orphaned && p.inqNo) mark(p.inqNo, 'payables'); });
    getData('ptf_crm_deals').forEach(function (d) { if (d.inqNo) mark(d.inqNo, 'deals'); });
    getData('ptf_crm_inqitems').forEach(function (r) { if (r.inqNo) mark(r.inqNo, 'inqitems'); });
    var all = Object.keys(chains).map(function (k) { return chains[k]; });
    return {
      purgeable: all.filter(function (c) { return !c.archived; }),
      protectedChains: all.filter(function (c) { return c.archived; })
    };
  };
  function orphanFingerprint(sc) {
    return JSON.stringify((sc.purgeable || []).map(function (c) { return [c.key, c.offers, c.invoices, c.rfqsmart, c.buycmp, c.payables, c.deals, c.inqitems]; }).sort(function (a, b) { return String(a[0]).localeCompare(String(b[0])); }));
  }
  window.ptfOrphanPreview = function () {
    var sc = ptfOrphanScan();
    var preview = { fingerprint: orphanFingerprint(sc), createdAt: faDateTime(), scan: sc };
    window._ptfOrphanPreview = preview;
    return preview;
  };
  window.ptfOrphanPurge = function (preview) {
    if (typeof isSenior === 'function' && !isSenior()) return { ok: false, why: 'senior' };
    var current = ptfOrphanPreview();
    if (!current.scan.purgeable.length) return { ok: true, purged: 0, quarantined: 0, chains: 0 };
    if (!preview || preview.fingerprint !== current.fingerprint) return { ok: false, why: 'preview-required' };
    var sc = current.scan;
    if (!sc.purgeable.length) return { ok: true, purged: 0, quarantined: 0, chains: 0 };
    // v30.3 FIN-WF-010: ایمن‌سازی حذف مالی زنجیره‌ای - چک قفل سال مالی
    function isLockedYear(y){
      try{
        var snaps=getData('ptf_crm_fiscal_snapshots')||[];
        return snaps.some(function(s){ return String(s.year)===String(y) && s.locked; });
      }catch(e){return false;}
    }
    function yearOfDate(d){
      if(!d) return '';
      if (typeof ptfFiscalYearOf === 'function') return ptfFiscalYearOf(d);
      var m=String(d).match(/(13|14)\d{2}/);
      return m?m[0]:'';
    }
    var keys = {};
    sc.purgeable.forEach(function (c) { keys[c.key] = 1; });
    var orphanOfferNos = {};
    getData('ptf_crm_offers').forEach(function (o) { if (o.inqNo && keys[o.inqNo]) orphanOfferNos[o.no] = 1; });
    var n = 0;
    var quarantined = 0;
    var skippedLocked = 0;
    function purge(storeKey, pred) {
      var a = getData(storeKey), b = a.filter(function (x) {
        if(!pred(x)) return true;
        // برای اسناد مالی، اگر سال قفل بود، پاک نکن
        if(storeKey==='ptf_crm_invoices' || storeKey==='ptf_crm_payables'){
          var y = yearOfDate(x.invDate||x.t||x.date||x.iso||'');
          if(y && isLockedYear(y)){ skippedLocked++; return true; }
          x.orphaned = true; x.orphanedAt = faDateTime(); x.orphanedBy = curSession().name; x.orphanReason = 'orphan-chain';
          quarantined++;
          return true;
        }
        return false;
      });
      n += a.length - b.length;
      setData(storeKey, b);
    }
    purge('ptf_crm_offers', function (o) { return o.inqNo && keys[o.inqNo]; });
    purge('ptf_crm_invoices', function (v) { return orphanOfferNos[v.offerNo]; });
    purge('ptf_crm_rfqsmart', function (q) { return q.srcRfq && keys[q.srcRfq]; });
    purge('ptf_crm_buycmp', function (c) { return c.inqNo && keys[c.inqNo]; });
    purge('ptf_crm_payables', function (p) { return p.inqNo && keys[p.inqNo]; });
    purge('ptf_crm_deals', function (d) { return d.inqNo && keys[d.inqNo]; });
    purge('ptf_crm_inqitems', function (r) { return r.inqNo && keys[r.inqNo]; });
    if (typeof audit === 'function') audit('استعلامات', 'پاکسازی یتیم‌ها: ' + sc.purgeable.length + ' زنجیره / ' + n + ' رکورد عملیاتی پاک شد / ' + quarantined + ' سند مالی قرنطینه شد — کلیدها: ' + sc.purgeable.map(function (c) { return c.key; }).join('، '), '');
    return { ok: true, purged: n, quarantined: quarantined, skippedLocked: skippedLocked, chains: sc.purgeable.length, keys: sc.purgeable.map(function (c) { return c.key; }) };
  };
  window.ptfOrphanReview = function () {
    if (typeof isSenior === 'function' && !isSenior()) { alert('⛔ فقط مدیران ارشد'); return; }
    var sc = ptfOrphanScan();
    function row(c) {
      var parts = [];
      if (c.offers) parts.push(c.offers + ' پیشنهاد');
      if (c.invoices) parts.push(c.invoices + ' فاکتور');
      if (c.rfqsmart) parts.push(c.rfqsmart + ' استعلام تامین');
      if (c.buycmp) parts.push(c.buycmp + ' جدول خرید');
      if (c.payables) parts.push(c.payables + ' بستانکاری');
      if (c.deals) parts.push(c.deals + ' پرونده فروش');
      if (c.inqitems) parts.push(c.inqitems + ' قلم');
      return '<div style="padding:6px 0;border-bottom:1px dashed var(--brd);font-size:12.5px"><b dir="ltr">' + escP(c.key) + '</b> — ' + parts.join('، ') + '</div>';
    }
    var html = '<div class="md-b" id="orphDlg" style="display:grid;z-index:2500" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:560px;max-height:88vh;overflow:auto">' +
      '<h3>🧹 پاکسازی زنجیره‌های یتیم</h3>' +
      '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:8px 12px;font-size:12px;color:#0c4a6e;margin-bottom:10px">رکوردهایی که به درخواست حذف‌شده اشاره می‌کنند (یادگار قبل از BUG-031). پس از پیش‌نمایش، رکوردهای عملیاتی پاک و اسناد مالی قرنطینه می‌شوند تا سابقهٔ مالی از بین نرود.</div>' +
      (sc.purgeable.length ? '<b style="font-size:13px">قابل پاکسازی (' + sc.purgeable.length + ' زنجیره):</b>' + sc.purgeable.map(row).join('') : '<div style="color:#059669;font-size:13px;padding:8px 0">✅ هیچ زنجیره یتیمی یافت نشد.</div>') +
      (sc.protectedChains.length ? '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:8px 12px;font-size:12px;color:#92400e;margin-top:10px"><b>🔒 محفوظ (بایگانی مختومه دارد — پاک نمی‌شود):</b>' + sc.protectedChains.map(row).join('') + '</div>' : '') +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">' +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">بستن</button>' +
      (sc.purgeable.length ? '<button class="bt" style="background:#dc2626" onclick="var pv=ptfOrphanPreview();if(confirm(\'⚠️ پیش‌نمایش تایید شد؛ رکوردهای عملیاتی حذف و اسناد مالی فقط قرنطینه می‌شوند. ادامه؟\')){var r=ptfOrphanPurge(pv);document.getElementById(\'orphDlg\').remove();if(typeof ptfToast===\'function\')ptfToast(\'🧹 \'+r.purged+\' رکورد پاک شد / \'+(r.quarantined||0)+\' سند مالی قرنطینه شد\',\'ok\');if(typeof renderRfq===\'function\')renderRfq();}">🧹 پاکسازی</button>' : '') +
      '</div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.delRfq = function (cd) {
    var sc = ptfRfqCascadeScan(cd);
    if (sc.archived.length) { alert('⛔ این درخواست بایگانی مختومه دارد (' + sc.archived.join('، ') + ') — سند نهایی شرکت است و حذف آن نقض توالی رویدادهاست (BUG-031).'); return; }
    var senior = (typeof isSenior === 'function') ? isSenior() : false;
    if ((sc.hasWon || sc.hasInvoice) && !senior) { alert('⛔ این درخواست پیشنهاد برنده/فاکتور دارد — حذف فقط توسط مدیران ارشد ممکن است (BUG-031).'); return; }
    var lines = [];
    if (sc.offers.length) lines.push('• ' + sc.offers.length + ' پیشنهاد (' + sc.offers.slice(0, 4).join('، ') + (sc.offers.length > 4 ? '…' : '') + ')');
    if (sc.invoices.length) lines.push('• ' + sc.invoices.length + ' فاکتور ⚠️');
    if (sc.rfqsmart.length) lines.push('• ' + sc.rfqsmart.length + ' استعلام تامین');
    if (sc.buycmp.length) lines.push('• ' + sc.buycmp.length + ' جدول قیمت/خرید واقعی');
    if (sc.payables.length) lines.push('• ' + sc.payables.length + ' بستانکاری تامین‌کننده ⚠️');
    if (sc.deals.length) lines.push('• ' + sc.deals.length + ' پرونده فروش ⚠️');
    if (sc.inqitems) lines.push('• ' + sc.inqitems + ' قلم درخواست');
    var msg = '🗑 حذف درخواست «' + cd + '» — حذف آبشاری (BUG-031):\n\n' + (lines.length ? 'همه موارد وابسته زیر هم برای همیشه پاک می‌شوند:\n' + lines.join('\n') : 'وابسته‌ای ندارد.') + '\n\nادامه می‌دهید؟';
    if (!confirm(msg)) return;
    if ((sc.hasWon || sc.hasInvoice) && !confirm('⚠️ تایید دوم مدیر ارشد: این درخواست «برنده/فاکتوردار» است — حذف کامل زنجیره فروش. مطمئنید؟')) return;
    var res = ptfRfqCascadeDelete(cd);
    if (!res.ok) { alert('⛔ حذف انجام نشد (' + res.why + ')'); return; }
    var md = document.querySelector('#panels .md-b:last-child');
    if (md) md.remove();
    if (typeof renderRfq === 'function') renderRfq();
    if (typeof ptfToast === 'function') ptfToast('درخواست و همه وابسته‌هایش حذف شد 🗑', 'ok');
  };

  var _buildRfq = window.buildRfq;
  window.buildRfq = function () {
    if (!document.getElementById('ptfRfqUiCss')) {
      var st = document.createElement('style');
      st.id = 'ptfRfqUiCss';
      st.textContent = '.rfq-offer-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px}' +
        '.rfq-offer-chip{min-height:38px;padding:6px 14px;border:1px solid #cbd5e1;border-radius:999px;background:#fff;color:#334155;font:inherit;font-size:12.5px;font-weight:800;cursor:pointer}' +
        '.rfq-offer-chip.is-on{background:#0e7490;color:#fff;border-color:#0e7490}' +
        '#rTb tr.rfq-row-hide,#rTb tr.rfq-row-hide[style]{display:none!important}' +
        '#rTb td:last-child button{width:34px!important;height:34px!important;min-width:34px!important;padding:0!important;display:inline-grid!important;place-items:center;font-size:15px!important;line-height:1;border-radius:10px}' +
        '#rTb td:last-child .bd{display:none}' +
        '.rfq-assignee-badge{display:inline-block;margin:2px 0;padding:2px 8px;border-radius:999px;font-size:11px;line-height:1.6;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '.rfq-assignee-cell{padding:2px 0}' +
        '#rTb td.rfq-assignee-td{vertical-align:top;background:linear-gradient(180deg,#f8fbff 0%,transparent 100%)}' +
        '@media(max-width:768px){.rfq-offer-bar{width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.rfq-offer-chip{width:100%;min-width:0;padding:8px 4px;font-size:11px;text-align:center}#rTb tr.rfq-row-hide{display:none!important}#rTb td.rfq-assignee-td{background:#eff6ff;border-radius:10px;padding:8px!important;margin:4px 0}}';
      document.head.appendChild(st);
    }
    return '<div id="rfqPendWrap"></div>' +
      '<div class="ph"><h3>📋 درخواست‌ها</h3>' +
      '<div class="sb2"><input type="text" id="rSrch" placeholder="جستجو..." oninput="filterRfq()">' +
      /* v34.39.70 (RFQ-FILTER-SELECT): این سلکت `filterRfq()` را صدا می‌زد، ولی آن تابع
         مقدار را از window._rOfferFlt می‌خواند و انتخاب کاربر را بلافاصله به مقدار قبلی
         برمی‌گرداند؛ یعنی انتخاب با ماوس/کیبورد هیچ اثری نداشت. حالا از همان مسیر
         چیپ‌ها (ptfRfqOfferFlt) می‌رود که state و UI را هم‌زمان به‌روز می‌کند. */
      '<select id="rOfferFlt" onchange="ptfRfqOfferFlt(this.value)" title="فیلتر پیشنهاد" style="padding:8px 10px;border:2px solid var(--brd);border-radius:10px;font-family:inherit;font-size:12.5px;background:#f8fafc;max-width:220px">' +
      '<option value="">همه درخواست‌ها</option>' +
      '<option value="none">بدون پیشنهاد</option>' +
      '<option value="has">دارای پیشنهاد</option>' +
      /* v34.39.41 (RFQ-ASSIGNEE-TABS): بدون این دو گزینه، مقداردهی select به mine/assigned
         نادیده گرفته می‌شد (value → '') و تب‌های «ارجاع به من»/«با مسئول» همه را نشان می‌دادند. */
      '<option value="mine">👤 ارجاع به من</option>' +
      '<option value="assigned">📌 با مسئول</option>' +
      /* v34.39.70 (RFQ-SCOPE-OUT): بدون این گزینه‌ها، درخواست‌های بسته در فهرست با
         درخواست‌های زنده قاطی می‌شدند و «چند درخواست خارج از حوزه داشتیم» قابل شمارش نبود. */
      '<option value="open">🟢 فقط فعال</option>' +
      '<option value="closed">⛔ بسته‌شده (لغو/مختومه)</option>' +
      '<option value="scopeout">🚫 خارج از حوزه کاری</option>' +
      '</select>' +
      /* v34.23.0: فیلتر منبع درخواست — شکایت مالک: درخواست‌های ثبت‌شده از سایت باید جدا فیلتر شوند */
      '<select id="rSrcFlt" onchange="ptfRfqSrcFlt(this.value)" title="فیلتر منبع" style="padding:8px 10px;border:2px solid var(--brd);border-radius:10px;font-family:inherit;font-size:12.5px;background:#f8fafc;max-width:180px">' +
      '<option value="">همهٔ منابع</option>' +
      '<option value="site">🌐 از سایت</option>' +
      '<option value="internal">🏢 داخلی</option>' +
      '<option value="email">📧 از ایمیل</option>' +
      '</select>' +
      ((typeof isSenior === 'function' && isSenior()) ? '<button class="bt bt-o" style="color:#dc2626;border-color:#fecaca" onclick="ptfOrphanReview()" title="رکوردهای اشاره‌کننده به درخواست حذف‌شده">🧹 یتیم‌ها</button>' : '') +
      '<button class="bt" onclick="showModal(\'rMd\')">+ جدید</button></div></div>' +
      '<div class="rfq-offer-bar" id="rOfferBar" role="tablist" aria-label="فیلتر پیشنهاد">' +
      '<button type="button" class="rfq-offer-chip" data-v="" onclick="ptfRfqOfferFlt(\'\')">همه</button>' +
      '<button type="button" class="rfq-offer-chip" data-v="none" onclick="ptfRfqOfferFlt(\'none\')">بدون پیشنهاد</button>' +
      '<button type="button" class="rfq-offer-chip" data-v="has" onclick="ptfRfqOfferFlt(\'has\')">دارای پیشنهاد</button>' +
      '<button type="button" class="rfq-offer-chip" data-v="mine" onclick="ptfRfqOfferFlt(\'mine\')" title="درخواست‌هایی که به شما ارجاع شده">👤 ارجاع به من</button>' +
      '<button type="button" class="rfq-offer-chip" data-v="assigned" onclick="ptfRfqOfferFlt(\'assigned\')" title="دارای مسئول رسیدگی">📌 با مسئول</button>' +
      '<button type="button" class="rfq-offer-chip" data-v="open" onclick="ptfRfqOfferFlt(\'open\')" title="فقط درخواست‌هایی که هنوز بسته نشده‌اند">🟢 فعال</button>' +
      '<button type="button" class="rfq-offer-chip" data-v="closed" onclick="ptfRfqOfferFlt(\'closed\')" title="درخواست‌های لغو/مختومه">⛔ بسته‌شده</button>' +
      '<button type="button" class="rfq-offer-chip" data-v="scopeout" onclick="ptfRfqOfferFlt(\'scopeout\')" title="درخواست‌هایی که تیم‌ها خارج از حوزهٔ کار تشخیص داده‌اند">🚫 خارج از حوزه</button>' +
      '</div>' +
      '<div class="tb2"><table><thead><tr>' +
      (typeof window.ptfSortHeader === 'function' ? window.ptfSortHeader('rfq', 'cd', 'کد') : '<th>کد</th>') +
      (typeof window.ptfSortHeader === 'function' ? window.ptfSortHeader('rfq', 'co', 'مشتری') : '<th>مشتری</th>') + '<th>حوزه</th>' +
      (typeof window.ptfSortHeader === 'function' ? window.ptfSortHeader('rfq', 'dt', 'تاریخ') : '<th>تاریخ</th>') +
      (typeof window.ptfSortHeader === 'function' ? window.ptfSortHeader('rfq', 'st', 'وضعیت') : '<th>وضعیت</th>') +
      '<th>مسئول رسیدگی</th><th>عملیات</th></tr></thead>' +
      '<tbody id="rTb"></tbody></table></div>';
  };

  /* projection واحد ضمائم درخواست برای داده‌های جدید و legacy.
     پیش‌تر badge فقط r.files{category:[]} را می‌شمرد و attachment/file/docs سایت یا
     آرایه‌های قدیمی هیچ نشانه‌ای نداشتند. */
  window.ptfRfqAttachmentRows = function (r) {
    var out = [], seen = {}, known = ['files','file','attachments','attachment','docs','documents','inqFile','rfqFile','requestFile'];
    function add(raw, cat, source) {
      if (raw == null || raw === '') return;
      if (Array.isArray(raw)) { raw.forEach(function (x, i) { add(x, cat, source + '[' + i + ']'); }); return; }
      if (typeof raw === 'string') {
        var s = raw.trim(); if (!s) return;
        if (s.charAt(0) === '[' || s.charAt(0) === '{') { try { add(JSON.parse(s), cat, source); return; } catch (eJson) {} }
        raw = /^(data:|blob:|https?:\/\/)/i.test(s) ? { url: s, name: s.split('/').pop() || 'پیوست قدیمی' } : { key: s, name: s.split('/').pop() || 'پیوست قدیمی', legacyHost: true };
      }
      if (!raw || typeof raw !== 'object') return;
      var key = raw.key || raw.objectKey || raw.storageKey || raw.fileKey || raw.path || '';
      var url = raw.url || raw.src || raw.dataUrl || raw.downloadUrl || '';
      var name = raw.name || raw.fileName || raw.filename || raw.originalName || raw.title || (key ? String(key).split('/').pop() : 'پیوست');
      var fileish = !!(key || url || raw.name || raw.fileName || raw.filename);
      if (fileish) {
        var id = String(key || url || '') || (String(name) + '|' + String(raw.size || ''));
        if (!seen[id]) {
          seen[id] = true;
          var f = {}; Object.keys(raw).forEach(function (k) { f[k] = raw[k]; });
          f.key = key; f.url = url; f.name = name; f.size = +raw.size || 0;
          out.push({ cat: cat || 'legacy', source: source || 'legacy', file: f });
        }
        return;
      }
      Object.keys(raw).forEach(function (k) { add(raw[k], cat === 'root' ? k : (cat || k), source + '.' + k); });
    }
    if (!r) return out;
    add(r.files, 'root', 'files');
    ['file','attachments','attachment','docs','documents','inqFile','rfqFile','requestFile'].forEach(function (k) { if (r[k] != null) add(r[k], 'legacy', k); });
    return out;
  };
  window.ptfRfqAttachmentCount = function (r) { return window.ptfRfqAttachmentRows(r).length; };

  window.ptfRfqOfferInqSet = function (offers) {
    var set = {};
    (offers || getData('ptf_crm_offers') || []).forEach(function (o) {
      if (o && o.inqNo) set[o.inqNo] = 1;
    });
    return set;
  };
  window.ptfRfqLinkedOffers = function (r, offers) {
    if (!r) return [];
    var list = offers || getData('ptf_crm_offers') || [];
    return list.filter(function (o) {
      return o && o.inqNo && (o.inqNo === r.cd || (r.inqNo && o.inqNo === r.inqNo));
    });
  };
  window.ptfRfqHasOffer = function (r, offers, inqSet) {
    if (!r) return false;
    if (inqSet) return !!(inqSet[r.cd] || (r.inqNo && inqSet[r.inqNo]));
    return window.ptfRfqLinkedOffers(r, offers).length > 0;
  };

  function rfqPaintOfferChips(ofFlt, noneN, hasN) {
    var bar = document.getElementById('rOfferBar');
    if (!bar) return;
    /* v34.39.70 (RFQ-SCOPE-OUT): شمارندهٔ فعال/بسته/خارج‌ازحوزه از خودِ ردیف‌ها —
       مدیریت بدون باز کردن فیلتر می‌بیند چه حجمی از درخواست‌ها خارج از حوزه بوده. */
    var _closedN = 0, _openN = 0, _scopeN = 0;
    var tbEl = document.getElementById('rTb');
    if (tbEl) Array.prototype.forEach.call(tbEl.querySelectorAll('tr[data-has-offer]'), function (tr) {
      if (tr.getAttribute('data-closed') === '1') _closedN++; else _openN++;
      if (tr.getAttribute('data-scopeout') === '1') _scopeN++;
    });
    bar.querySelectorAll('.rfq-offer-chip').forEach(function (ch) {
      var v = ch.getAttribute('data-v') || '';
      ch.classList.toggle('is-on', v === ofFlt);
      if (v === 'none') ch.textContent = 'بدون پیشنهاد' + (noneN != null ? ' (' + noneN + ')' : '');
      if (v === 'has') ch.textContent = 'دارای پیشنهاد' + (hasN != null ? ' (' + hasN + ')' : '');
      if (v === 'mine') ch.textContent = '👤 ارجاع به من';
      if (v === 'assigned') ch.textContent = '📌 با مسئول';
      if (v === 'open') ch.textContent = '🟢 فعال (' + _openN + ')';
      if (v === 'closed') ch.textContent = '⛔ بسته‌شده (' + _closedN + ')';
      if (v === 'scopeout') ch.textContent = '🚫 خارج از حوزه (' + _scopeN + ')';
      if (v === '') ch.textContent = 'همه';
    });
  }
  /* فیلتر سریع: ردیف‌های از قبل رندرشده را نشان/پنهان می‌کند — بدون ساخت دوباره جدول. */
  window.ptfRfqApplyListFilter = function () {
    var css = document.getElementById('ptfRfqUiCss');
    if (css && css.textContent.indexOf('rfq-row-hide') < 0) css.textContent += '#rTb tr.rfq-row-hide{display:none!important}';
    var tb = document.getElementById('rTb');
    if (!tb || !tb.querySelector('tr[data-has-offer]')) return false;
    var qEl = document.getElementById('rSrch');
    var q = qEl ? String(qEl.value || '').trim().toLowerCase() : '';
    var ofEl = document.getElementById('rOfferFlt');
    var ofFlt = ofEl ? String(ofEl.value || '') : (window._rOfferFlt || '');
    if (ofEl && window._rOfferFlt != null && ofEl.value !== window._rOfferFlt) ofEl.value = window._rOfferFlt;
    ofFlt = ofEl ? String(ofEl.value || '') : ofFlt;
    window._rOfferFlt = ofFlt;
    var noneN = 0, hasN = 0, vis = 0;
    var empty = tb.querySelector('tr[data-rfq-empty]');
    tb.querySelectorAll('tr[data-has-offer]').forEach(function (tr) {
      var has = tr.getAttribute('data-has-offer') === '1';
      if (has) hasN++; else noneN++;
      var ok = true;
      if (ofFlt === 'none' && has) ok = false;
      if (ofFlt === 'has' && !has) ok = false;
      if (ofFlt === 'mine' && tr.getAttribute('data-assignee-mine') !== '1') ok = false;
      if (ofFlt === 'assigned' && tr.getAttribute('data-assignee') !== '1') ok = false;
      /* v34.39.70 (RFQ-SCOPE-OUT) */
      var _closedRow = tr.getAttribute('data-closed') === '1';
      if (ofFlt === 'open' && _closedRow) ok = false;
      if (ofFlt === 'closed' && !_closedRow) ok = false;
      if (ofFlt === 'scopeout' && tr.getAttribute('data-scopeout') !== '1') ok = false;
      if (q && (tr.getAttribute('data-search') || '').indexOf(q) < 0) ok = false;
      if (typeof window.ptfSetRowVisible === 'function') window.ptfSetRowVisible(tr, ok);
      else { tr.classList.toggle('ptf-filter-hidden', !ok); tr.hidden = !ok; tr.style.display = ok ? '' : 'none'; }
      if (ok) vis++;
    });
    rfqPaintOfferChips(ofFlt, noneN, hasN);
    if (!vis) {
      if (!empty) {
        empty = document.createElement('tr');
        empty.setAttribute('data-rfq-empty', '1');
        empty.innerHTML = '<td colspan="7" style="text-align:center;color:#94a3b8;padding:22px"></td>';
        tb.appendChild(empty);
      }
      if (typeof window.ptfSetRowVisible === 'function') window.ptfSetRowVisible(empty, true); else { empty.classList.remove('ptf-filter-hidden'); empty.hidden = false; }
      empty.querySelector('td').textContent = ofFlt === 'none' ? 'درخواستی بدون پیشنهاد نیست' : (ofFlt === 'mine' ? 'درخواستی به شما ارجاع نشده' : (ofFlt === 'assigned' ? 'درخواست ارجاع‌شده‌ای نیست' : (ofFlt === 'open' ? 'همهٔ درخواست‌ها بسته شده‌اند' : (ofFlt === 'closed' ? 'درخواست بسته‌شده‌ای نیست' : (ofFlt === 'scopeout' ? 'درخواستی خارج از حوزه ثبت نشده' : (q || ofFlt ? 'موردی با این فیلتر نیست' : 'استعلامی ثبت نشده'))))));
    } else if (empty) { if (typeof window.ptfSetRowVisible === 'function') window.ptfSetRowVisible(empty, false); else { empty.classList.add('ptf-filter-hidden'); empty.hidden = true; } }
    return true;
  };
  window.ptfRfqOfferFlt = function (v) {
    window._rOfferFlt = String(v || '');
    var ofEl = document.getElementById('rOfferFlt');
    if (ofEl) ofEl.value = window._rOfferFlt;
    rfqPaintOfferChips(window._rOfferFlt);
    if (!window.ptfRfqApplyListFilter() && typeof window.renderRfq === 'function') window.renderRfq();
  };
  window.filterRfq = function () {
    if (!window.ptfRfqApplyListFilter() && typeof window.renderRfq === 'function') window.renderRfq();
  };

  window.ptfRfqWaitBadge = rfqWaitBadge; /* v16.4 (US-369): بج «منتظر صدور» روی کارت کانبان */
  function rfqWaitBadge(r, offers) {
    if (!r.waiting) return '';
    /* v15.4 (US-386): TO ممکن است با شماره کارفرما (r.inqNo) ثبت شده باشد نه کد سیستمی */
    var done = offers.some(function (o) { return (o.inqNo === r.cd || (r.inqNo && o.inqNo === r.inqNo)) && o.kind === r.waiting; });
    if (done) return ' <span class="bd" style="background:#d1fae5;color:#065f46">✅ ' + r.waiting + ' صادر شد</span>';
    return ' <span class="bd" style="background:#fef3c7;color:#b45309">⏳ منتظر صدور پیشنهاد ' + (r.waiting === 'TO' ? 'فنی' : 'مالی') + '</span>';
  }

  /* v14.6 (US-348): وضعیت مهلت پاسخ — قرمز=گذشته/امروز، نارنجی=۲ روز مانده */
  window.ptfRfqDueState = function (r) {
    if (!r || !r.dueISO) return null;
    var isDone = ['st4', 'st5', 'st8', 'st9', 'st6', 'st7', 'stX', 'stO'].indexOf(r.st || '') > -1; /* پاسخ داده/بسته شده — v17.3: + st8/st9 — v34.39.70: + stO */
    if (isDone) return null;
    var today = todayISO();
    var warn = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    var _dueFa = (typeof ptfISOToJ === 'function' ? ptfISOToJ(r.dueISO) : r.dueISO);
    if (r.dueISO < today) return { cl: '#dc2626', bg: '#fef2f2', lb: '⏰ مهلت گذشته: ' + _dueFa, over: true };
    if (r.dueISO === today) return { cl: '#dc2626', bg: '#fef2f2', lb: '⏰ مهلت امروز است!', over: false };
    if (r.dueISO <= warn) return { cl: '#d97706', bg: '#fffbeb', lb: '⏳ مهلت: ' + _dueFa, over: false };
    return { cl: '#64748b', bg: '', lb: '⏳ مهلت: ' + _dueFa, over: false };
  };

  /* v34.39.19 (RFQ-REFERRAL-ASSIGNEE-UI): نمایش واحد مسئول رسیدگی — لیست/کانبان/جزئیات.
     ریشهٔ شکایت: ارجاع SMS/اعلان می‌فرستد ولی در ردیف درخواست «مسئول کیست» واضح نیست. */
  window.ptfRfqAssigneeLabel = function (r) {
    if (!r || !r.assignee) return '';
    var a = r.assignee;
    if (typeof a === 'string') return String(a).trim();
    var nm = String(a.name || a.nm || a.user || '').trim();
    return nm;
  };
  window.ptfRfqAssigneeHtml = function (r, opts) {
    opts = opts || {};
    var a = r && r.assignee;
    if (!a || (typeof a === 'object' && !window.ptfRfqAssigneeLabel(r) && !a.user && !a.act)) {
      return opts.emptyHtml != null ? opts.emptyHtml : '<span style="color:#cbd5e1">—</span>';
    }
    var nm = window.ptfRfqAssigneeLabel(r) || (a.user || '—');
    var act = (a && a.act) ? String(a.act) : '';
    var by = (a && a.by) ? String(a.by) : '';
    var tm = (a && a.t) ? String(a.t) : '';
    var tip = ['مسئول رسیدگی: ' + nm];
    if (act) tip.push('اقدام: ' + act);
    if (by) tip.push('ارجاع‌دهنده: ' + by);
    if (tm) tip.push(tm);
    var compact = !!opts.compact;
    var esc = (typeof escP === 'function') ? escP : function (s) { return String(s || '').replace(/[&<>"']/g, function (c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); };
    if (compact) {
      return '<span class="bd rfq-assignee-badge" title="' + esc(tip.join(' | ')) + '" style="background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;font-weight:800">👤 ' + esc(nm) + (act ? ' · ' + esc(act) : '') + '</span>';
    }
    return '<div class="rfq-assignee-cell" title="' + esc(tip.join(' | ')) + '" style="line-height:1.55">' +
      '<div style="font-weight:800;color:#1e3a8a;font-size:12.5px">👤 ' + esc(nm) + '</div>' +
      (act ? '<div style="font-size:11px;color:#64748b">' + esc(act) + '</div>' : '') +
      (by || tm ? '<div style="font-size:10.5px;color:#94a3b8">' + (by ? ('از ' + esc(by)) : '') + (tm ? ((by ? ' — ' : '') + esc(tm)) : '') + '</div>' : '') +
      '</div>';
  };
  window.ptfRfqIsAssignedToMe = function (r) {
    try {
      var me = (typeof curSession === 'function' ? curSession() : null) || {};
      var u = String(me.user || me.username || '').trim();
      if (!r || !r.assignee) return false;
      var a = r.assignee;
      if (typeof a === 'string') a = { user: a };
      var au = String(a.user || a.username || '').trim();
      if (u && au) return au === u;
      var nm = String(me.name || me.nm || '').trim();
      var an = String(a.name || a.nm || '').trim();
      return !!(nm && an && nm === an);
    } catch (e) { return false; }
  };

  /* v34.39.88 (RFQ-DIRECT-OFFER): صدور پیشنهاد فقط برای نقشی مجاز است که
     پنل پیشنهادها را در RBAC دارد. همین گارد هم در رندر ردیف و هم در خود
     offerFromRfq اعمال می‌شود تا فراخوانی مستقیم از کنسول مسیر ناامن نشود. */
  window.ptfRfqCanCreateOffer = function () {
    try { return typeof canPanel === 'function' && !!canPanel('off'); }
    catch (eRbac) { return false; }
  };
  window.ptfRfqOfferKind = function (r, requestedKind) {
    var requested = String(requestedKind || '').toUpperCase();
    if (requested === 'TO' || requested === 'CO' || requested === 'TC') return requested;
    var k = String((r && r.waiting) || '').toUpperCase();
    return k === 'CO' || k === 'TC' ? k : 'TO';
  };
  /* هر ردیف درخواست دو انتخاب صریح دارد؛ waiting فقط برای سازگاری
     فراخوانی‌های قدیمی به‌عنوان fallback می‌ماند، نه منبع اجباری دکمه. */
  window.ptfRfqOfferButtons = function (r) {
    if (!window.ptfRfqCanCreateOffer()) return '';
    var cd = ptfOnClickArg(r.cd);
    return ['TO', 'CO'].map(function (kind) {
      var label = kind === 'TO' ? 'فنی' : 'مالی';
      return '<button type="button" class="bt bt-o rfq-create-offer rfq-create-offer-' + kind.toLowerCase() + '" data-rfq-action="offerFromRfq" data-offer-kind="' + kind + '" onclick="offerFromRfq(\'' + cd + '\',\'' + kind + '\')" title="ثبت پیشنهاد ' + label + ' (' + kind + ') برای این درخواست" aria-label="ثبت پیشنهاد ' + label + ' (' + kind + ') برای درخواست ' + escP(r.cd) + '">ثبت ' + kind + '</button>';
    }).join(' ');
  };

  window.renderRfq = function () {
    /* v34.23.0: خودترمیمی پیوست‌های گم‌شدهٔ درخواست‌های سایت (نتیجهٔ زدودن files در
       پاک‌ساز قدیمی سرور) — idempotent؛ فقط وقتی می‌نویسد که رکوردی درمان شود. */
    try { if (typeof window.ptfRfqHealSiteFiles === 'function') window.ptfRfqHealSiteFiles(); } catch (eHl) {}
    try { if (typeof window.ptfHealMissingCustomersFromRfqs === 'function') window.ptfHealMissingCustomersFromRfqs(); } catch (eHlC) {}
    /* v34.23.0: پیش‌فرض فهرست = تاریخ نزولی — درخواست تازه (تاییدِ سایت یا ثبت داخلی)
       همیشه بالای فهرست می‌نشیند؛ ترتیب آرایه پس از همگام‌سازی چنددستگاهه معتبر نیست. */
    if (!window.ptfSortState.rfq) window.ptfSortState.rfq = { key: 'dt', dir: 'desc' };
    var rfqs = getData('ptf_crm_rfqs');
    /* v34.23.0: فیلتر منبع (همه / از سایت / داخلی) */
    var _srcSel = document.getElementById('rSrcFlt');
    var _srcFlt = _srcSel ? String(_srcSel.value || '') : (window._ptfRfqSrcFlt || '');
    window._ptfRfqSrcFlt = _srcFlt;
    if (_srcFlt === 'site') rfqs = rfqs.filter(function (r0) { return r0.src === 'site'; });
    /* v34.39.86: «از ایمیل» منبع جدا شد؛ «داخلی» دیگر درخواست‌های ایمیل را در خود ندارد */
    else if (_srcFlt === 'email') rfqs = rfqs.filter(function (r0) { return r0.src === 'email'; });
    else if (_srcFlt === 'internal') rfqs = rfqs.filter(function (r0) { return r0.src !== 'site' && r0.src !== 'email'; });
    var offers = getData('ptf_crm_offers');
    var offerInq = window.ptfRfqOfferInqSet(offers);
    var tb = document.getElementById('rTb');
    if (!tb) return;
    if (!window._ptfRfqSortReg && window.ptfRegisterSortable) {
      window._ptfRfqSortReg = true;
      window.ptfRegisterSortable('rfq', {
        getters: {
          cd: function (r) { return r.cd || ''; },
          co: function (r) { return r.co || ''; },
          dt: function (r) { return r.dt || ''; },
          st: function (r) { return r.st || ''; }
        },
        render: window.renderRfq
      });
    }
    rfqs = (typeof window.ptfSorted === 'function') ? window.ptfSorted('rfq', rfqs) : rfqs;
    var ofEl = document.getElementById('rOfferFlt');
    var ofFlt = ofEl ? String(ofEl.value || '') : (window._rOfferFlt || '');
    if (ofEl && window._rOfferFlt != null && ofEl.value !== window._rOfferFlt) ofEl.value = window._rOfferFlt;
    ofFlt = ofEl ? String(ofEl.value || '') : ofFlt;
    window._rOfferFlt = ofFlt;
    var noneN = 0, hasN = 0;
    rfqs.forEach(function (r0) {
      if (ptfRfqHasOffer(r0, offers, offerInq)) hasN++; else noneN++;
    });
    rfqPaintOfferChips(ofFlt, noneN, hasN);
    var userNm = {};
    try {
      (getData('ptf_crm_users') || []).forEach(function (u) {
        if (u && (u.username || u.user)) userNm[u.username || u.user] = u.name || u.nm || u.username || u.user;
      });
    } catch (eUsers) {}
    var h = '';
    /* v17.3 (US-413 — کیس R8): رنگ ردیف برد/باخت — سبز=CO برنده، قرمز=بازنده (بایگانی lost) — اولویت بر رنگ مهلت */
    var _wonInqs = {}, _lostInqs = {};
    try {
      offers.forEach(function (o2) { if ((o2.kind === 'CO' || o2.kind === 'TC') && o2.st === 'won' && o2.inqNo) _wonInqs[o2.inqNo] = 1; });
      getData('ptf_crm_projects').forEach(function (p2) { if (p2.state === 'archived' && p2.closeKind === 'lost' && p2.inqNo) _lostInqs[p2.inqNo] = 1; });
    } catch (eWL) {}
    function _wl(r2) {
      var keys = [r2.cd, r2.inqNo].filter(Boolean);
      if (keys.some(function (k2) { return _wonInqs[k2]; })) return 'won';
      if (keys.some(function (k2) { return _lostInqs[k2]; })) return 'lost';
      return '';
    }
    rfqs.forEach(function (r) {
      var srcBadge = r.src === 'site' ? ' <span class="bd" style="background:#e0f2fe;color:#0369a1">🌐 از سایت</span>'
        : (r.src === 'email' ? ' <span class="bd" style="background:#ecfeff;color:#0e7490">📧 از ایمیل</span>' : '');
      /* v14.6 (US-348): بج مهلت + پس‌زمینه قرمز ردیف نزدیک/گذشته از مهلت */
      var due = (typeof ptfRfqDueState === 'function') ? ptfRfqDueState(r) : null;
      var dueBadge = due ? ' <span class="bd" style="background:' + (due.bg || '#f1f5f9') + ';color:' + due.cl + '">' + due.lb + '</span>' : '';
      var wl = _wl(r);
      var wlBadge = wl === 'won' ? ' <span class="bd" style="background:#d1fae5;color:#065f46">🏆 برنده</span>' : wl === 'lost' ? ' <span class="bd" style="background:#fee2e2;color:#b91c1c">❌ بازنده</span>' : '';
      /* v15.7 (US-388 ②): بج شمار ضمایم — کلیک = مشاهده/دانلود (رفرنس کاربران) */
      var nAtt = 0;
      try { nAtt = typeof window.ptfRfqAttachmentCount === 'function' ? window.ptfRfqAttachmentCount(r) : 0; } catch (eAt) {}
      var attBadge = nAtt
        ? ' <span class="bd rfq-attachment-badge has-files" role="button" tabindex="0" style="background:#ede9fe;color:#6d28d9;cursor:pointer" title="مشاهده و مدیریت ' + nAtt + ' ضمیمه" onclick="event.stopPropagation();ptfManageInqAttachments(\'' + ptfOnClickArg(r.cd) + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();ptfManageInqAttachments(\'' + ptfOnClickArg(r.cd) + '\')}">📎 ' + nAtt + ' ضمیمه</span>'
        : ' <span class="bd rfq-attachment-badge no-files" role="button" tabindex="0" style="background:#f1f5f9;color:#94a3b8;cursor:pointer" title="افزودن / مدیریت ضمایم درخواست" onclick="event.stopPropagation();ptfManageInqAttachments(\'' + ptfOnClickArg(r.cd) + '\')">📎 بدون ضمیمه</span>';
      var rowBg = wl === 'won' ? '#ecfdf5' : wl === 'lost' ? '#fef2f2' : (due && due.bg ? due.bg : '');
      /* v21.5 US-411ف1: نمایش ثبت‌کننده زیر کد درخواست */
      var crLine = '';
      try {
        if (r.src === 'site') {
          /* منبع سایت یک ثبت‌کنندهٔ انسانی ندارد؛ هرگز آن را legacy/نامشخص القا نکن. */
          crLine = '<div style="font-size:10.5px;color:#0369a1;font-weight:800;margin-top:3px">🌐 ثبت‌شده از وب‌سایت' + (r.siteSubmittedAt ? ' — ' + escP(r.siteSubmittedAt) : '') + '</div>';
        } else if (r.crBy || r.crAt) {
          var crName = userNm[r.crBy] || r.crBy || '';
          crLine = '<div style="font-size:10.5px;color:#64748b;margin-top:2px">📝 ثبت: ' + escP(crName || 'نامشخص') + (r.crAt ? ' — ' + escP(r.crAt) : '') + '</div>';
        } else {
          crLine = '<div style="font-size:10.5px;color:#94a3b8;margin-top:2px">📝 ثبت: نامشخص (قدیمی)</div>';
        }
      } catch (eCr) {}
      /* شماره درخواست کارفرما از RFQ داخلی جداست؛ فقط در صورت ورود و تفاوت نمایش داده می‌شود. */
      var customerInqLine = '';
      if (r.inqNo && String(r.inqNo).trim() && String(r.inqNo).trim() !== String(r.cd || '').trim()) {
        customerInqLine = '<div style="font-size:10.5px;color:#0e7490;margin-top:2px">↳ درخواست کارفرما: <span dir="ltr">' + escP(String(r.inqNo).trim()) + '</span></div>';
      }
      var hasOff = ptfRfqHasOffer(r, offers, offerInq);
      /* v34.39.88: صدور TO و CO از هر ردیف، با همان مسیر موجود
         offerFromRfq → offerNew → offerForm → offerSave؛ وضعیت درخواست
         را دستی تغییر نمی‌دهد. */
      var _offerBtn = window.ptfRfqOfferButtons(r) + ' ';
      var asgNm = (typeof window.ptfRfqAssigneeLabel === 'function') ? window.ptfRfqAssigneeLabel(r) : ((r.assignee && (r.assignee.name || r.assignee.user)) || '');
      var asgBadge = asgNm ? (' ' + (typeof window.ptfRfqAssigneeHtml === 'function' ? window.ptfRfqAssigneeHtml(r, { compact: true }) : ('<span class="bd" style="background:#eff6ff;color:#1d4ed8">👤 ' + escP(asgNm) + '</span>'))) : '';
      var mineAsg = (typeof window.ptfRfqIsAssignedToMe === 'function' && window.ptfRfqIsAssignedToMe(r)) ? '1' : '0';
      /* v34.39.70 (RFQ-SCOPE-OUT): متن دلیل بستن/تیم‌ها هم قابل جستجو است — وگرنه
         «چرا این درخواست بسته شد» فقط با باز کردن کارت پیدا می‌شد. */
      var _closeSearch = (typeof window.ptfRfqCloseInfo === 'function') ? window.ptfRfqCloseInfo(r) : '';
      var searchBlob = ((r.cd || '') + ' ' + (r.inqNo || '') + ' ' + (r.co || '') + ' ' + (r.con || '') + ' ' + (r.ca || '') + ' ' + (r.subj || '') + ' ' + (r.stxt || '') + ' ' + (r.st || '') + ' ' + _closeSearch + ' ' + asgNm + ' ' + ((r.assignee && r.assignee.act) || '')).toLowerCase().replace(/"/g, '');
      /* v34.39.70 (RFQ-SCOPE-OUT): دو پرچم داده‌ای روی ردیف — فیلتر بدون رندر دوباره */
      var _rClosed = (r.st === 'stO' || r.st === 'stX') ? '1' : '0';
      var _rScope = (r.st === 'stO') ? '1' : '0';
      var _closeInfo = (typeof window.ptfRfqCloseInfo === 'function') ? window.ptfRfqCloseInfo(r) : '';
      h += '<tr data-has-offer="' + (hasOff ? '1' : '0') + '" data-assignee="' + (asgNm ? '1' : '0') + '" data-assignee-mine="' + mineAsg + '" data-closed="' + _rClosed + '" data-scopeout="' + _rScope + '"' + (_closeInfo ? ' data-close-info="' + escP(_closeInfo) + '"' : '') + ' data-search="' + escP(searchBlob) + '"' + (rowBg ? ' style="background:' + rowBg + '"' : '') + '><td><strong>' + escP(r.cd) + '</strong>' + wlBadge + srcBadge + dueBadge + attBadge + asgBadge + customerInqLine + crLine + '</td><td>' + escP(r.co) +
        (r.con ? ' <small style="color:#94a3b8">(' + escP(r.con) + ')</small>' : '') + '</td>' +
        '<td>' + escP(r.ca || '-') + '</td><td>' + escP(r.dt || '—') + '</td>' +
        '<td><span class="bd b-' + (r.st || 'st1') + '"' + (_closeInfo ? ' title="' + escP(_closeInfo) + '"' : '') + '>' + escP(r.stxt || 'دریافت اولیه') + '</span>' + rfqWaitBadge(r, offers) +
        (_rClosed === '1' ? ' <a href="javascript:void(0)" data-rfq-action="close-info" onclick="event.stopPropagation();ptfRfqCloseInfoOpen(\'' + ptfOnClickArg(r.cd) + '\')" title="دلیل بستن و سابقهٔ بررسی" style="font-size:11px;color:#6d28d9;text-decoration:none">ℹ️ دلیل</a>' : '') + '</td>' +
        '<td class="rfq-assignee-td" style="font-size:12px;min-width:120px">' + (typeof window.ptfRfqAssigneeHtml === 'function' ? window.ptfRfqAssigneeHtml(r) : (r.assignee ? '👤 ' + escP(r.assignee.name || r.assignee.user || '') : '—')) + '</td>' +
        '<td><button class="bt bt-o" data-rfq-action="ptfViewRfq" style="width:32px;height:32px;padding:0;font-size:13px" onclick="ptfViewRfq(\'' + ptfOnClickArg(r.cd) + '\')" title="مشاهده درخواست" aria-label="مشاهده درخواست">👁️</button> ' +
        _offerBtn +
        '<button class="bt bt-o" data-rfq-action="editRfq" style="width:32px;height:32px;padding:0;font-size:13px" onclick="editRfq(\'' + ptfOnClickArg(r.cd) + '\')" title="ویرایش / حذف" aria-label="ویرایش یا حذف درخواست">✏️</button> ' +
        '<button class="bt bt-o" data-rfq-action="showRefModal" style="width:32px;height:32px;padding:0;font-size:13px;color:#0e7490;border-color:#bae6fd" onclick="showRefModal(\'' + ptfOnClickArg(r.cd) + '\')" title="ارجاع" aria-label="ارجاع درخواست">📨</button>' +
        /* v34.39.70 (RFQ-SCOPE-OUT): اقدام صریح «خارج از حوزه / عدم پیگیری» — بدون حذف رکورد */
        (_rScope === '1'
          ? '<button class="bt bt-o" data-rfq-action="reopen" style="width:32px;height:32px;padding:0;font-size:13px;color:#059669;border-color:#bbf7d0" onclick="ptfRfqReopen(\'' + ptfOnClickArg(r.cd) + '\')" title="بازگشایی درخواست" aria-label="بازگشایی درخواست">↩️</button>'
          : '<button class="bt bt-o" data-rfq-action="scope-out" style="width:32px;height:32px;padding:0;font-size:13px;color:#b91c1c;border-color:#fecaca" onclick="ptfRfqScopeDialog(\'' + ptfOnClickArg(r.cd) + '\',\'stO\')" title="خارج از حوزه کاری / عدم پیگیری" aria-label="خارج از حوزه کاری">🚫</button>') +
        '</td></tr>';
    });
    tb.innerHTML = h || '<tr data-rfq-empty="1"><td colspan="7" style="text-align:center;color:#94a3b8;padding:22px">استعلامی ثبت نشده</td></tr>';
    window.ptfRfqApplyListFilter();
    updateStats();
    renderRfqPending();
  };

  /* ---- استعلام‌های سایت در انتظار تایید ۳ نقش (US-133 AC4) ---- */
  window.renderRfqPending = function () {
    var el = document.getElementById('rfqPendWrap');
    if (!el) return;
    var site = siteRfqs();
    var pend = site.filter(function (r) { return r.status === 'pending'; });
    /* v34.38.20 (RFQ-APPROVE-VANISH): درخواست‌هایی که در سایت approve شده‌اند ولی رکوردشان
       هرگز وارد ptf_crm_rfqs نشده (شکست فرمان درج در نسخه‌های قبلی) نباید برای همیشه
       ناپیدا بمانند. آنها جدا با دکمهٔ «ورود به چرخه» نمایش داده می‌شوند تا قابل بازیابی باشند. */
    var imported = getData('ptf_crm_rfqs').map(function (x) { return x && x.cd; });
    /* v34.38.20 (ORPHAN-SCOPE-FIX): بخش orphan فقط مخصوص رکوردهای «تاییدشدهٔ سایت
       ولی واردچرخه‌نشده» است. استعلام‌هایی که «رد/مختومه» شده‌اند به‌طور طراحی در
       ptf_crm_rfqs قرار نمی‌گیرند، پس شرط status!=='pending' باعث می‌شد آنها برای
       همیشه (با دکمهٔ دوباره‌تایید) در این بخش نمایش یابند. شرط درست: approved. */
    var orphan = site.filter(function (r) { return r.status === 'approved' && imported.indexOf(r.code) < 0; });
    if (!pend.length && !orphan.length) { el.innerHTML = ''; return; }
    var h = '';
    if (pend.length) {
      h += '<div style="background:#eff6ff;border:1px solid #93c5fd;border-radius:14px;padding:14px;margin-bottom:16px">' +
        '<h4 style="margin:0 0 10px;font-size:13.5px;color:#1d4ed8">🌐 استعلام‌های ثبت‌شده از سایت — در انتظار تایید مدیران (' + pend.length + ')</h4>' +
        '<div class="tb2"><table><thead><tr><th>شماره یکتا</th><th>شرکت</th><th>تماس</th><th>حوزه</th><th>شرح</th><th>تاریخ</th><th>عملیات</th></tr></thead><tbody>';
      pend.forEach(function (r) {
        var pendingAtt = typeof window.ptfRfqAttachmentCount === 'function' ? window.ptfRfqAttachmentCount(r) : (r.attachment ? 1 : 0);
        var pendingAttBadge = pendingAtt ? '<span class="bd" style="background:#ede9fe;color:#6d28d9">📎 ' + pendingAtt + ' ضمیمه</span>' : '<span class="bd" style="background:#f1f5f9;color:#94a3b8">📎 بدون ضمیمه</span>';
        h += '<tr><td><b>' + escP(r.code) + '</b> ' + pendingAttBadge + '</td><td>' + escP(r.company) + '<br><small style="color:#94a3b8">' + escP(r.contact || '') + '</small></td>' +
          '<td style="direction:ltr;font-size:12px">' + escP(r.phone || '-') + '</td><td style="font-size:11px">' + escP(r.category || '-') + '</td>' +
          '<td style="font-size:11px;max-width:220px">' + escP((r.message || '').slice(0, 120)) + '</td><td style="font-size:11px">' + escP(r.date || '-') + '</td><td>' +
          /* v14.7 (US-380 AC1): جزئیات کامل — همه فیلدهای فرم سایت + پیوست */
          '<button class="bt bt-o" style="padding:4px 10px;font-size:12px;color:#0e7490" onclick="rfqSiteDetail(\'' + ptfOnClickArg(r.code) + '\')">👁 جزئیات کامل</button> ' +
          (isSenior()
            ? '<button class="bt" style="padding:4px 10px;font-size:12px;background:#059669" onclick="rfqApprove(\'' + ptfOnClickArg(r.code) + '\')">✅ تایید و ورود</button> ' +
              '<button class="bt bt-o" style="padding:4px 10px;font-size:12px;color:#7c3aed;border-color:#ddd6fe" title="ثبت‌کننده تامین‌کننده/فروشنده است که اشتباهی فرم استعلام خرید را پر کرده — پیامک هدایت به ثبت‌نام تامین‌کنندگان می‌رود" onclick="rfqRedirect(\'' + ptfOnClickArg(r.code) + '\')">🤝 تامین‌کننده است</button> ' +
              '<button class="bt bt-o" style="padding:4px 10px;font-size:12px;color:#dc2626" onclick="rfqReject(\'' + ptfOnClickArg(r.code) + '\')">✖ رد</button>'
            : '<span style="font-size:11px;color:#94a3b8">فقط مدیران ارشد</span>') +
          '</td></tr>';
      });
      h += '</tbody></table></div></div>';
    }
    if (orphan.length) {
      h += '<details style="background:#fffbeb;border:1px solid #fcd34d;border-radius:14px;padding:14px;margin-bottom:16px">' +
        '<summary style="cursor:pointer;font-size:13.5px;font-weight:800;color:#92400e;outline:none">⚠️ استعلام‌های تاییدشدهٔ سایت که هنوز وارد چرخه نشده‌اند (' + orphan.length + ') <small style="font-size:11px;font-weight:400;color:#a16207">(پیش‌فرض بسته — برای بازکردن کلیک کنید)</small></summary>' +
        '<div style="font-size:11.5px;color:#92400e;margin:10px 0">این درخواست‌ها قبلاً تایید شده‌اند اما رکوردشان در فهرست درخواست‌ها ثبت نشده است. با «ورود به چرخه» آنها را بازیابی کنید.</div>' +
        '<div class="tb2"><table><thead><tr><th>شماره یکتا</th><th>شرکت</th><th>تماس</th><th>حوزه</th><th>تاریخ</th><th>عملیات</th></tr></thead><tbody>';
      orphan.forEach(function (r) {
        h += '<tr><td><b>' + escP(r.code) + '</b></td><td>' + escP(r.company) + '</td>' +
          '<td style="direction:ltr;font-size:12px">' + escP(r.phone || '-') + '</td><td style="font-size:11px">' + escP(r.category || '-') + '</td>' +
          '<td style="font-size:11px">' + escP(r.date || '-') + '</td><td>' +
          '<button class="bt bt-o" style="padding:4px 10px;font-size:12px;color:#0e7490" onclick="rfqSiteDetail(\'' + ptfOnClickArg(r.code) + '\')">👁 جزئیات کامل</button> ' +
          (isSenior()
            ? '<button class="bt" style="padding:4px 10px;font-size:12px;background:#b45309" onclick="rfqApprove(\'' + ptfOnClickArg(r.code) + '\')">↩ ورود به چرخه</button>'
            : '<span style="font-size:11px;color:#94a3b8">فقط مدیران ارشد</span>') +
          '</td></tr>';
      });
      h += '</tbody></table></div></details>';
    }
    el.innerHTML = h;
  };

  /* ===== v14.7 (US-380 AC1): مودال جزئیات کامل درخواست سایت — همه فیلدهای ثبت‌شده + پیوست ===== */
  window.rfqSiteDetail = function (code) {
    var r = siteRfqs().filter(function (x) { return x.code === code; })[0];
    if (!r) return;
    var row = function (lb, v, ltr) {
      return '<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px dashed var(--brd);font-size:13px"><b style="min-width:130px;color:#475569">' + lb + '</b><span style="flex:1' + (ltr ? ';direction:ltr;text-align:left' : '') + '">' + (v ? escP(v) : '<span style="color:#cbd5e1">—</span>') + '</span></div>';
    };
    var html = '<div class="md-b" style="display:grid;z-index:1600" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:640px;max-height:92vh;overflow:auto">' +
      '<h3>👁 جزئیات کامل درخواست سایت — ' + escP(code) + '</h3>' +
      row('🏢 نام شرکت', r.company) +
      row('👤 نام ارسال‌کننده', r.contact) +
      row('📞 شماره تماس', r.phone, true) +
      row('📧 ایمیل', r.email, true) +
      row('🗂 حوزه درخواست', r.category) +
      row('📌 موضوع', r.subject) +
      row('📐 استاندارد فنی', r.standard) +
      row('🏷 برندهای مورد نظر', r.vendors) +
      row('🗓 تاریخ ثبت', r.date) +
      '<div style="margin:10px 0"><b style="font-size:13px;color:#475569">📝 شرح کامل درخواست:</b>' +
      '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:12px;padding:12px 14px;font-size:13px;line-height:2;white-space:pre-wrap;max-height:220px;overflow:auto;margin-top:6px">' + (r.message ? escP(r.message) : '<span style="color:#cbd5e1">—</span>') + '</div></div>' +
      siteAttachmentHtml(r.attachment) +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;flex-wrap:wrap">' +
      (isSenior() && r.status === 'pending'
        ? '<button class="bt" style="background:#059669" onclick="this.closest(\'.md-b\').remove();rfqApprove(\'' + ptfOnClickArg(code) + '\')">✅ تایید و ورود</button>' +
          '<button class="bt bt-o" style="color:#7c3aed;border-color:#ddd6fe" onclick="this.closest(\'.md-b\').remove();rfqRedirect(\'' + ptfOnClickArg(code) + '\')">🤝 تامین‌کننده است — هدایت</button>'
        : '') +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">بستن</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  /* v14.7 (US-380 AC2): تایید درخواست سایت → ساخت/اتصال خودکار مشتری + رکورد کامل */
  function rfqSiteEnsureCustomer(r) {
    var custs = getData('ptf_crm_customers');
    /* v34.38.7 (CONTACT-GHOST یافتهٔ فرعی): \D فقط ارقام لاتین را رقم می‌داند؛
       شمارهٔ واردشده با ارقام فارسی کاملاً حذف می‌شد و dedup-by-phone هرگز
       مشتری موجود را پیدا نمی‌کرد → مشتری هم‌نامِ تکراری ساخته می‌شد.
       ابتدا ارقام فارسی/عربی به لاتین تبدیل می‌شود (سازگار با dedupNormPhone). */
    var normP = function (s) {
      s = (typeof ptfToEnDigits === 'function') ? ptfToEnDigits(String(s == null ? '' : s)) : String(s || '');
      return s.replace(/\D/g, '').replace(/^0098/, '0').replace(/^98/, '0');
    };
    /* v34.29.7 (SITE-PARITY): کانال تماس فرم سایت طبق موازین CRM (مثل ptfXlsPerson/
       فرم مشتری) — شمارهٔ موبایل → mobs، ثابت → tels با ext؛ دیگر همه‌چیز بی‌شرط
       موبایل نمی‌شود. */
    var chOf = function (phRaw) {
      var d = normP(phRaw);
      if (!d) return { tels: [], mobs: [] };
      if (/^09\d{9}$/.test(d)) return { tels: [], mobs: [{ n: String(phRaw).trim(), lb: 'فرم سایت' }] };
      return { tels: [{ n: String(phRaw).trim(), ext: '', lb: 'فرم سایت' }], mobs: [] };
    };
    var coN = (typeof dedupNorm === 'function') ? dedupNorm(r.company) : String(r.company || '').trim();
    var phN = normP(r.phone);
    /* اتصال به مشتری موجود: نام یکسان یا شماره تماس یکسان */
    var found = custs.filter(function (c) {
      if (coN && (typeof dedupNorm === 'function' ? dedupNorm(c.co) === coN : c.co === r.company)) return true;
      if (phN && phN.length >= 7) {
        var xp = (typeof dedupPhones === 'function') ? dedupPhones(c) : [];
        if (xp.indexOf(phN) > -1) return true;
      }
      return false;
    })[0];
    if (found) {
      /* تکمیل اطلاعات غیرتکراری: رابط جدید با تایید کاربر (هم‌راستا US-363) */
      if (r.contact && !(found.people || []).some(function (p) { return (p.nm || '').trim() === r.contact.trim(); })) {
        if (confirm('🏢 این درخواست به مشتری موجود «' + found.co + '» (' + found.cd + ') متصل شد.\n\n👤 رابط جدید «' + r.contact + '» در فرم سایت آمده که در رکورد مشتری نیست — به اشخاص رابط اضافه شود؟')) {
          var chF = chOf(r.phone);
          found.people = found.people || [];
          found.people.push({ nm: r.contact, nmEn: '', role: 'رابط (فرم سایت)', dept: '', tels: chF.tels, mobs: chF.mobs, mails: r.email ? [{ n: r.email, lb: '' }] : [], src: 'site' });
          /* v34.8.22 (W1): مشتریِ ساخته‌شده از درخواست سایت با فرمان اتمیک سروری. */
          if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_customers', custs, { reason: 'site-rfq' });
          else setData('ptf_crm_customers', custs);
          try { audit('مشتریان', 'افزودن رابط از فرم سایت به ' + found.co + ': ' + r.contact, found.cd); } catch (eA) {}
        }
      }
      return found;
    }
    /* ساخت مشتری جدید خودکار (US-380 AC2) */
    var indMap = { 'پایپینگ': 'نفت و گاز', 'شیرآلات': 'نفت و گاز', 'برق': 'نفت و گاز', 'ابزار دقیق': 'نفت و گاز' };
    var newC = {
      cd: (typeof window.ptfAllocCustCode === 'function' ? window.ptfAllocCustCode(custs) : genCode('CUST')), co: r.company, kind: 'حقوقی',
      ind: indMap[r.category] || 'سایر', venSt: 'unreg',
      /* v34.39.70 (CUST-IND-OTHER): دستهٔ سایت وقتی به صنعت استاندارد نگاشت نمی‌شود،
         به‌جای گم‌شدن در برچسب کلی «سایر»، در indOther می‌نشیند. */
      indOther: indMap[r.category] ? '' : String(r.category || '').trim(),
      coWeb: r.email || '', coTels: [], coAddr: '',
      people: r.contact ? (function () { var chN = chOf(r.phone); return [{ nm: r.contact, nmEn: '', role: 'رابط (فرم سایت)', dept: '', tels: chN.tels, mobs: chN.mobs, mails: r.email ? [{ n: r.email, lb: '' }] : [], primary: true, src: 'site' }]; })() : [],
      phones: [], con: r.contact || '', ph: r.phone || '',
      ds: 'ثبت خودکار از درخواست سایت ' + (r.code || '') + '', srcSite: r.code || '',
      /* v34.39.45 (CUST-SORT): مهر ثبت — مشتری ساخته‌شده از فرم سایت در صدر فهرست بنشیند */
      createdAtISO: new Date().toISOString()
    };
    newC.crAt = newC.createdAtISO;
    if (typeof dedupStamp === 'function') dedupStamp(newC);
    custs.unshift(newC);
    /* v34.8.22 (W1): مشتریِ ساخته‌شده از درخواست سایت با فرمان اتمیک سروری. */
          if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_customers', custs, { reason: 'site-rfq' });
          else setData('ptf_crm_customers', custs);
    try { audit('مشتریان', 'ساخت خودکار مشتری از درخواست سایت: ' + r.company, newC.cd); } catch (eA2) {}
    return newC;
  }

  window.ptfRfqSrcFlt = function (v) {
    window._ptfRfqSrcFlt = v || '';
    if (typeof window.renderRfq === 'function') window.renderRfq();
  };

  /* v34.23.0 (RFQ-ATT-HEAL): درخواست تاییدشدهٔ سایت پیوستش را در files.oth می‌گیرد؛ اما
     تا پیش از اصلاح sd_entity_sanitize_row (سرور)، مقدار لیستیِ داخل map هنگام
     entity_upsert بی‌صدا حذف می‌شد → پس از همگام‌سازی/بازخوانی، ضمیمه «وجود نداشت».
     siteAttachment (map اسکالر) زنده مانده و خودِ فایل در فضای ابری است → اینجا
     files.oth بازسازی می‌شود. فقط رکوردِ در مانده را می‌نویسد (بدون حلقهٔ سینک). */
  window.ptfRfqHealSiteFiles = function () {
    var rfqs = getData('ptf_crm_rfqs');
    var healed = 0;
    /* گارد حلقه: روی سرورِ هنوز به‌روز-نشده، projection پس از upsert دوباره files را
       می‌زدود و درمان در هر رندر تکرار می‌شد — هر رکورد در هر جلسه فقط یک‌بار. */
    var tried = window._ptfRfqHealTried = window._ptfRfqHealTried || {};
    (rfqs || []).forEach(function (r) {
      if (!r || r.src !== 'site' || tried[r.cd]) return;
      var hasFiles = Object.keys(r.files || {}).some(function (k) { return (r.files[k] || []).length; });
      if (hasFiles) return;
      var a = siteAttachmentMeta(r.siteAttachment != null ? r.siteAttachment : r.attachment);
      if (!a || !a.cloud) return; /* پیوست قدیمیِ هاست یا بدون پیوست — بازسازی ممکن نیست */
      r.files = { oth: [{ key: a.key, name: a.name, size: a.size, mode: 'arvan', t: r.siteSubmittedAt || r.dt || '', source: 'site', healedAt: faDateTime() }] };
      tried[r.cd] = 1;
      healed++;
    });
    if (!healed) return 0;
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'site-rfq-heal' });
    else setData('ptf_crm_rfqs', rfqs);
    try { audit('استعلامات', 'بازسازی پیوست گم‌شدهٔ ' + healed + ' درخواست سایت از فضای ابری', 'heal'); } catch (eA) {}
    return healed;
  };

  window.rfqApprove = function (code) {
    var r = siteRfqs().filter(function (x) { return x.code === code; })[0];
    if (!r) return;
    try { if (typeof window.ptfRfqHealSiteFiles === 'function') window.ptfRfqHealSiteFiles(); } catch (eHl2) {}
    /* v14.7 (US-380 AC2): مشتری خودکار ساخته/متصل می‌شود */
    var cust = null;
    try { cust = rfqSiteEnsureCustomer(r); } catch (eC) {}
    var rfqs = getData('ptf_crm_rfqs');
    /* v34.38.20 (RFQ-APPROVE-VANISH — گزارش کارفرما: «تایید زده ولی هیچ چیزی از درخواست
       یافت نمی‌شود»): پیش از این، وضعیت سایت فوراً approved می‌شد و درخواست از صندوقِ
       «در انتظار تایید» ناپدید می‌شد، در حالی که درج رکورد CRM (entity_upsert) هنوز
       قطعی نشده بود. اگر آن فرمان رد می‌شد، رکورد فقط در نوشتنِ بی‌صدای محلی می‌ماند
       و اولین pull سرور (که رکورد را نداشت) آن را می‌شست — «ثبت شد ولی نیست».
       اکنون approve واقعی فقط پس از موفقیت درج رکورد اجرا می‌شود؛ در صورت شکست،
       درخواست در صندوق می‌ماند و خطای دقیق نمایش داده می‌شود (نه ناپدید شدن بی‌صدا). */
    var finishApprove = function () {
      api('set_status', { type: 'rfq', code: code, status: 'approved', statusText: 'تایید شد — در حال بررسی فنی و تامین', by: curSession().name }, function () { syncServerInbox(); });
      try { if (typeof window.ntfResolveByRef === 'function') window.ntfResolveByRef(code); } catch (eNR4) {} /* v34.29.6: استعلام سایت تعیین‌وضع شد — کارت site_req بسته شود */
      if (typeof audit === 'function') audit('استعلامات', 'تایید استعلام سایت: ' + r.company + (cust ? ' → مشتری ' + cust.cd : ''), code);
      /* v14.7 (US-380 AC5): اعلان با لینک درخواست + اشاره به مشتری ساخته‌شده */
      notify({ toRoles: SALES_ROLES, title: '📋 استعلام سایت «' + code + '» (' + r.company + ') تایید و وارد چرخه شد' + (cust ? ' — مشتری: ' + cust.cd : ''), kind: 'rfq_ok', channels: ['cart'], link: { panel: 'rfq' } });
      renderRfq();
      updateInboxBadge();
      /* v34.0.20-alpha (فاز ۱۷): اطلاع‌رسانی پیامکی «ثبت درخواست» به مشتری — با ذکر شمارهٔ درخواست */
      try {
        var _rfqMob = (typeof normMob === 'function') ? normMob(r.phone || '') : String(r.phone || '').replace(/\D/g, '');
        if (_rfqMob && typeof smsSendSingle === 'function') {
          smsSendSingle(_rfqMob, 'پیشرو تجهیز فرتاک\nدرخواست شما با شمارهٔ ' + (code || '') + ' ثبت و در حال بررسی فنی و تامین است.\n021-46087679', null);
          if (typeof addLog === 'function') try { addLog('📱 پیامک ثبت درخواست به ' + (r.company || '') + ' (' + _rfqMob + ') ارسال شد'); } catch (eS2) {}
        }
      } catch (eSms) {}
      if (cust) alert('✅ درخواست تایید شد.\n\n🏢 مشتری «' + cust.co + '» (' + cust.cd + ')' + (cust.srcSite === code ? ' به‌صورت خودکار ساخته' : ' متصل') + ' شد — همه اطلاعات فرم سایت (رابط/تلفن/ایمیل/شرح/استاندارد/برندها' + (r.attachment ? '/پیوست' : '') + ') روی رکوردها نشست.');
    };
    /* رکورد قبلاً وارد چرخه شده (مثلاً تلاش دوبارهٔ تایید) — فقط وضعیت/اعلان‌ها قطعی شود. */
    if (rfqs.some(function (x) { return x.cd === code; })) { finishApprove(); return; }
    var siteAtt = siteAttachmentMeta(r.attachment);
    var importedFiles = {};
    if (siteAtt && siteAtt.cloud) importedFiles.oth = [{ key: siteAtt.key, name: siteAtt.name, size: siteAtt.size, mode: 'arvan', t: faDateTime(), source: 'site' }];
    rfqs.unshift({
      cd: code, co: r.company, custCd: cust ? cust.cd : '', con: r.contact || '', ph: r.phone || '', ca: r.category || 'سایر',
      st: 'st1', stxt: 'مرحله ۱: دریافت اولیه', dt: new Date().toLocaleDateString('fa-IR'),
      src: 'site', siteSubmittedAt: r.date || r.createdAt || '', siteSourceCode: r.code || code,
      /* v14.7 + Sprint 283: metadata is preserved and a cloud object is added to normal CRM attachments. */
      subj: r.subject || '', inqText: r.message || '', email: r.email || '',
      msg: r.message || '', std: r.standard || '', vnd: r.vendors || '',
      siteAttachment: r.attachment || '', files: importedFiles
    });
    var doneOnce = false;
    var onImported = function (ok, errInfo) {
      if (doneOnce) return;
      doneOnce = true;
      if (ok) { finishApprove(); return; }
      /* درج رکورد قطعی نشد؛ درخواست را در صندوق نگه دار تا کاربر دوباره اقدام کند. */
      if (typeof ptfToast === 'function') ptfToast('⛔ درخواست سایت هنوز وارد چرخه نشد — ' + (errInfo || 'درج رکورد روی سرور تأیید نشد') + '. دوباره «تایید و ورود» را بزنید.', 'warn');
      renderRfq();
    };
    if (window.ptfEntitySaveCollection) {
      var saveRes = window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, {
        reason: 'site-approve',
        cb: function (st) {
          if (st && st.state === 'acked') onImported(true);
          else onImported(false, (typeof window.ptfEntityCommandMessage === 'function') ? window.ptfEntityCommandMessage(st, 'ثبت درخواست سایت') : null);
        }
      });
      /* مسیر legacy (setData) هم یک نوشتن ماندگار + صف push است؛ approve می‌تواند ادامه یابد. */
      if (saveRes && saveRes.mode === 'legacy') onImported(true);
    } else setData('ptf_crm_rfqs', rfqs), onImported(true);
  };

  window.rfqReject = function (code) {
    if (typeof ptfDialog === 'function') {
      ptfDialog({
        title: '✖ رد / مختومه کردن استعلام',
        fields: [{ id: 'reason', label: 'دلیل رد / مختومه شدن', type: 'textarea', rows: 2 }],
        danger: true, okText: 'مختومه شود',
        onOk: function (v) { rfqRejectCommit(code, v.reason); }
      });
      return;
    }
    var reason = prompt('دلیل رد / مختومه شدن:', '');
    if (reason === null) return;
    rfqRejectCommit(code, reason);
  };
  window.rfqRejectCommit = function (code, reason) {
    api('set_status', { type: 'rfq', code: code, status: 'rejected', statusText: 'مختومه' + (reason ? ' — ' + reason : ''), by: curSession().name }, function () { syncServerInbox(); });
    if (typeof audit === 'function') audit('استعلامات', 'رد استعلام سایت', code);
    renderRfqPending();
  };

  /* v34.39.57 (WRONG-FORM-REDIRECT — گزارش کارفرما): اکشن سوم صف تایید برای
     «ثبت فرم اشتباه» — نه تایید (مشتری جعلی می‌سازد) نه رد (شخص بی‌خبر می‌ماند).
     سرور پیامکِ لینک فرم تامین‌کنندگان را می‌فرستد و همان لینک در رهگیری هم هست؛
     فرم مقصد اطلاعات مشترک را پیش‌پر می‌کند و شخص فقط OTP/شرایط پرداخت/مدارک را
     تکمیل می‌کند. تبدیل مستقیم رکورد عمداً انجام نمی‌شود (داده و رضایتش را نداریم). */
  window.rfqRedirect = function (code) {
    var r = siteRfqs().filter(function (x) { return x.code === code; })[0];
    if (!r) return;
    var msg = '«' + (r.company || code) + '» تامین‌کننده/فروشنده‌ای است که اشتباهی فرم استعلام خرید را پر کرده؟\n\n' +
      'با این اقدام:\n' +
      '• درخواست از صف تایید خارج می‌شود (تاریخچه‌اش می‌ماند)\n' +
      '• پیامک راهنما با لینک «ثبت‌نام تامین‌کنندگان» به ' + (r.phone || 'شمارهٔ ثبت‌شده') + ' ارسال می‌شود و اطلاعاتش در فرم مقصد پیش‌پر می‌شود\n' +
      '• در صفحهٔ رهگیری هم همین راهنما و دکمه نمایش داده می‌شود';
    if (!confirm(msg)) return;
    api('set_status', { type: 'rfq', code: code, status: 'redirected', rejectType: 'wrong_form', statusText: 'ثبت در فرم اشتباه — راهنمای ثبت‌نام تامین‌کنندگان ارسال شد', by: curSession().name }, function (resp) {
      syncServerInbox();
      if (typeof ptfToast === 'function') ptfToast(resp && resp.sms ? '🤝 هدایت ثبت شد — پیامک لینک ثبت‌نام تامین‌کنندگان ارسال شد' : '🤝 هدایت ثبت شد — پیامک ارسال نشد (شماره موبایل معتبر نبود/پیامک غیرفعال)؛ راهنما در صفحهٔ رهگیری نمایش داده می‌شود', resp && resp.sms ? 'ok' : 'warn');
      renderRfqPending();
    });
    try { if (typeof window.ntfResolveByRef === 'function') window.ntfResolveByRef(code); } catch (eNR5) {}
    if (typeof audit === 'function') audit('استعلامات', 'هدایت فرم اشتباه به ثبت‌نام تامین‌کنندگان: ' + (r.company || ''), code);
  };

  /* ---- مودال جدید ثبت RFQ (US-136 AC2..AC5) ---- */
  var _rfqFiles = null;
  function custOptions(sel) {
    var custs = getData('ptf_crm_customers');
    var h = '<option value="">— انتخاب مشتری —</option>';
    custs.forEach(function (c) {
      h += '<option value="' + escP(c.cd) + '"' + (sel === c.cd ? ' selected' : '') + '>' + escP(c.co) + (c.kind ? ' (' + escP(c.kind) + ')' : '') + '</option>';
    });
    return h;
  }
  window.rfqCustChanged = function () {
    var cd = document.getElementById('nR2Cust').value;
    var c = getData('ptf_crm_customers').filter(function (x) { return x.cd === cd; })[0];
    var sel = document.getElementById('nR2Con');
    var h = '<option value="">— انتخاب مخاطب —</option>';
    ((c && c.people) || []).forEach(function (p, i) {
      h += '<option value="' + i + '">' + escP(p.nm) + (p.role ? ' — ' + escP(p.role) : '') + '</option>';
    });
    sel.innerHTML = h;
  };
  window.rfqTab = function (t) {
    ['inq', 'ds', 'img', 'dwg', 'oth'].forEach(function (k) {
      var tb = document.getElementById('rTab_' + k);
      var pn = document.getElementById('rTabP_' + k);
      if (tb) { tb.style.background = k === t ? 'linear-gradient(135deg,#ef4b1a,#f79400)' : '#f1f5f9'; tb.style.color = k === t ? '#fff' : '#475569'; }
      if (pn) pn.style.display = k === t ? 'block' : 'none';
    });
  };

  /* ═══ v34.34.0 (UX-R3): اتوکامپلیت مشتری (مشترک) — همان تجربهٔ انتخاب کارفرما در فرم پیشنهاد ═══
     برای هر مودالی که یک <select id="{prefix}"> پنهان دارد: ورودی جستجو + جعبهٔ نتایج
     + دکمهٔ «لیست کامل» + چیپ انتخاب. انتخاب، change سلکت را هم آتش می‌زند. */
  window.ptfCustAcLabel = function (c) {
    if (!c) return '';
    var lb = c.co || c.coEn || c.cd || '';
    if (c.coEn && c.co && c.coEn !== c.co) lb = c.co + ' / ' + c.coEn;
    if (c.cd) lb = lb + '  ·  ' + c.cd;
    return lb;
  };
  window.ptfCustAcHtml = function (prefix) {
    return '<div style="position:relative;display:flex;gap:6px;align-items:flex-start">' +
      '<input type="text" id="' + prefix + 'Ac" autocomplete="off" placeholder="نام مشتری… (تایپ کنید و از فهرست انتخاب کنید)" oninput="ptfCustAcSearch(\'' + prefix + '\')" onfocus="ptfCustAcSearch(\'' + prefix + '\')" style="flex:1;min-width:0;padding:8px 10px;border:1px solid var(--brd);border-radius:10px;font-family:inherit;font-size:12.5px">' +
      '<button type="button" class="bt bt-o" style="padding:8px 10px;white-space:nowrap;font-size:11.5px" onclick="ptfCustAcToggle(\'' + prefix + '\')" title="نمایش لیست کشویی کامل مشتریان">📋 لیست کامل</button>' +
      '<div id="' + prefix + 'AcBox" dir="rtl" style="position:absolute;top:100%;right:0;left:86px;z-index:3000;background:#fff;border:1px solid var(--brd);border-radius:10px;box-shadow:0 10px 24px rgba(15,23,42,.16);max-height:240px;overflow:auto;display:none"></div>' +
      '</div>' +
      '<div id="' + prefix + 'Chip" style="margin-top:6px;font-size:12px;color:#0e7490;line-height:1.7"></div>';
  };
  window.ptfCustAcSearch = function (prefix) {
    var inp = document.getElementById(prefix + 'Ac'), box = document.getElementById(prefix + 'AcBox');
    if (!inp || !box) return;
    var q = String(inp.value || '').trim().toLowerCase();
    var custs = [];
    try { custs = getData('ptf_crm_customers') || []; } catch (eC) {}
    var hits = custs.filter(function (c) {
      if (!q) return true;
      return ((c.co || '') + ' ' + (c.coEn || '') + ' ' + (c.cd || '')).toLowerCase().indexOf(q) > -1;
    }).slice(0, 40);
    box.innerHTML = hits.length
      ? hits.map(function (c) {
          return '<div role="button" tabindex="0" style="padding:8px 10px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:12.5px" onclick="ptfCustAcPick(\'' + prefix + '\',\'' + ptfOnClickArg(c.cd) + '\')" onkeydown="if(event.key===\'Enter\')ptfCustAcPick(\'' + prefix + '\',\'' + ptfOnClickArg(c.cd) + '\')">' +
            '<b>' + escP(c.co || c.coEn || c.cd) + '</b>' + (c.coEn && c.co ? ' <span dir="ltr" style="color:#64748b">' + escP(c.coEn) + '</span>' : '') +
            ' <span dir="ltr" style="color:#0e7490;font-size:11px">' + escP(c.cd) + '</span></div>';
        }).join('')
      : '<div style="padding:10px;color:#94a3b8;font-size:12px">مشتری‌ای با این عبارت پیدا نشد — از «+ ثبت مشتری جدید» استفاده کنید</div>';
    box.style.display = 'block';
  };
  window.ptfCustAcSync = function (prefix) {
    var sel = document.getElementById(prefix), inp = document.getElementById(prefix + 'Ac'), chip = document.getElementById(prefix + 'Chip');
    var c = null;
    try { c = (getData('ptf_crm_customers') || []).filter(function (x) { return sel && x.cd === sel.value; })[0]; } catch (eC) {}
    if (inp) inp.value = c ? window.ptfCustAcLabel(c) : '';
    if (chip) chip.innerHTML = c ? ('🏢 مشتری انتخاب‌شده: <b>' + escP(window.ptfCustAcLabel(c)) + '</b>') : '';
  };
  window.ptfCustAcPick = function (prefix, cd) {
    var sel = document.getElementById(prefix), box = document.getElementById(prefix + 'AcBox');
    if (sel) {
      sel.value = cd;
      try { sel.dispatchEvent(new Event('change')); } catch (eD) { if (sel.onchange) sel.onchange(); }
    }
    if (box) box.style.display = 'none';
    window.ptfCustAcSync(prefix);
  };
  window.ptfCustAcToggle = function (prefix) {
    var sel = document.getElementById(prefix), box = document.getElementById(prefix + 'AcBox');
    if (box) box.style.display = 'none';
    if (!sel) return;
    sel.style.display = sel.style.display === 'none' ? '' : 'none';
    if (sel.style.display !== 'none') sel.focus();
  };
  document.addEventListener('click', function (e) { /* بستن جعبهٔ نتایج با کلیک بیرون */
    try {
      document.querySelectorAll('[id$="AcBox"]').forEach(function (box) {
        if (box.style.display === 'none') return;
        var prefix = box.id.slice(0, -5);
        if (e.target && (e.target.id === prefix + 'Ac' || (e.target.closest && e.target.closest('#' + box.id)))) return;
        box.style.display = 'none';
      });
    } catch (eX) {}
  });

  function rfqModalHtml() {
    var catOpts = RFQ_CATS.map(function (c) { return '<option>' + c + '</option>'; }).join('');
    var tabs = [
      { k: 'inq', lb: '📄 فایل استعلام' }, { k: 'ds', lb: '📑 دیتاشیت' },
      { k: 'img', lb: '🖼 عکس کالا' }, { k: 'dwg', lb: '📐 نقشه' }, { k: 'oth', lb: '📎 سایر مدارک' }
    ];
    var tabBtns = tabs.map(function (t) {
      return '<button type="button" id="rTab_' + t.k + '" onclick="rfqTab(\'' + t.k + '\')" style="border:0;border-radius:10px;padding:7px 12px;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;background:#f1f5f9;color:#475569">' + t.lb + '</button>';
    }).join('');
    var tabPanels = tabs.map(function (t) {
      return '<div id="rTabP_' + t.k + '" style="display:none"><div id="rUp_' + t.k + '"></div>' +
        '<small style="color:#94a3b8;font-size:11px">فرمت‌های مجاز: Word، PDF، Excel، عکس (حتی عکسِ pdf شده) و zip</small></div>';
    }).join('');
    return '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:680px;max-height:92vh;overflow:auto">' +
      '<h3>➕ ثبت درخواست جدید</h3>' +
      '<div class="fr"><div class="fld"><label>مشتری (کارفرما) *</label>' +
      /* v34.34.0 (UX-R3): انتخاب مشتری با جستجو — مشابه فرم پیشنهاد (سلکت برای سازگاری منطق، پنهان) */
      ptfCustAcHtml('nR2Cust') +
      '<select id="nR2Cust" onchange="rfqCustChanged()" style="display:none">' + custOptions() + '</select>' +
      '<div style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap"><button type="button" class="bt bt-o" style="padding:6px 10px;font-size:12px;white-space:nowrap" onclick="showCustModal()">+ ثبت مشتری جدید</button>' +
      '<small style="color:#94a3b8;font-size:11px">نام مشتری را تایپ کنید یا با «📋 لیست کامل» فهرست را ببینید.</small></div></div></div>' +
      '<div class="fr"><div class="fld"><label>مخاطب (شخص رابط)</label><select id="nR2Con"><option value="">— ابتدا مشتری را انتخاب کنید —</option></select></div>' +
      '<div class="fld"><label>حوزه</label><select id="nR2Cat">' + catOpts + '</select></div></div>' +
      '<div class="fr"><div class="fld"><label>شماره درخواست کارفرما (Inquiry No) — برای صدور TO/CO لازم است</label><input type="text" id="nR2Inq" placeholder="شماره‌ای که کارفرما روی درخواستش نوشته" style="direction:ltr"></div>' +
      '<div class="fld"><label>موضوع / شرح درخواست</label><input type="text" id="nR2Subj" placeholder="مثال: استعلام ۲۰۰ شاخه لوله A106 Gr.B"></div></div>' +
      /* v14.6 (US-348 — نقشه راه مصوب): مهلت پاسخ به کارفرما + یادآور خودکار ۲ روز قبل */
      '<div class="fr"><div class="fld"><label>⏳ مهلت پاسخ به کارفرما (شمسی — اختیاری ولی مهم)</label>' + (typeof ptfDateInput==="function" ? ptfDateInput("nR2DueJ", "") : '<input type="text" id="nR2DueJ" placeholder="1405/04/19" style="direction:ltr;color:#b45309">') + '</div>' +
      '<div class="fld"><small style="color:#94a3b8;font-size:11px;display:block;padding-top:26px">۲ روز قبل از مهلت، یادآور خودکار برای مسئول رسیدگی ارسال و ردیف در فهرست قرمز می‌شود.</small></div></div>' +
      /* US-206: استعلام متنی — وقتی استعلام در قالب متن (ایمیل/واتساپ/پیامک) رسیده */
      '<div class="fld"><label>📝 متن استعلام (اختیاری — اگر استعلام به صورت متن رسیده، همینجا بچسبانید)</label><textarea id="nR2Text" rows="5" placeholder="متن کامل استعلام دریافتی از کارفرما (ایمیل/واتساپ/...) را اینجا paste کنید — با درخواست ذخیره و بعداً قابل مشاهده است"></textarea></div>' +
      /* v15.7 (US-388 ① — گزارش کارفرما): ورود اقلام داخل خود پنجره ثبت — بدون نیاز به مرحله دوم */
      '<div class="fld"><label>📋 اقلام درخواست (اختیاری — همینجا وارد کنید یا بعدا با «ویرایش استعلام و اقلام»)</label>' +
      '<div id="nR2ItemsWrap" style="border:1px solid var(--brd);border-radius:12px;padding:8px;background:#fafbfc"></div>' +
      '<button type="button" class="bt bt-o" style="margin-top:6px;font-size:12px;color:#059669;border-color:#a7f3d0" onclick="rfqNewItemRow()">＋ افزودن قلم</button></div>' +
      '<div class="fld"><label>مدارک پیوست</label>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">' + tabBtns + '</div>' + tabPanels + '</div>' +
      '<div id="rFileSum" style="font-size:12px;color:#0e7490;margin-bottom:6px"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button><button class="bt" onclick="saveRfq2()">ثبت استعلام</button></div></div></div>';
  }

  /* v15.7 (US-388 ①): ردیف‌های اقلام داخل مودال ثبت درخواست */
  window.rfqNewItemRow = function (v) {
    v = v || {};
    var wrap = document.getElementById('nR2ItemsWrap');
    if (!wrap) return;
    var row = document.createElement('div');
    row.className = 'nR2ItRow';
    row.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:5px;flex-wrap:wrap';
    row.innerHTML = '<input type="text" data-f="nm" placeholder="شرح کالا *" value="' + escP(v.nm || '') + '" style="flex:2;min-width:150px;padding:7px;border:1px solid var(--brd);border-radius:8px;font-size:12.5px">' +
      '<input type="number" data-f="qty" placeholder="تعداد" value="' + escP(v.qty || 1) + '" min="0" step="any" style="width:76px;padding:7px;border:1px solid var(--brd);border-radius:8px;direction:ltr;font-size:12.5px">' +
      '<select data-f="un" style="width:86px;padding:7px;border:1px solid var(--brd);border-radius:8px;font-size:12px"><option>عدد</option><option>شاخه</option><option>متر</option><option>کیلوگرم</option><option>ست</option><option>بسته</option></select>' +
      '<input type="text" data-f="st" placeholder="استاندارد/مشخصه (اختیاری)" value="' + escP(v.st || '') + '" style="flex:1;min-width:110px;padding:7px;border:1px solid var(--brd);border-radius:8px;direction:ltr;font-size:12px">' +
      /* FC-1 (v34.7.30): نرخ مرجع خرید همین‌جا هنگام ثبت درخواست */
      '<input type="number" min="0" step="any" data-f="ref" placeholder="نرخ مرجع" value="' + escP(v.refPrice || '') + '" style="width:104px;padding:7px;border:1px solid #ddd6fe;border-radius:8px;direction:ltr;font-size:12px" title="نرخ مرجع خرید — در پیشنهاد به‌عنوان مرجع نمایش داده می‌شود">' +
      '<button type="button" onclick="this.parentElement.remove()" style="border:0;background:none;color:#dc2626;cursor:pointer;font-size:15px" title="حذف ردیف">✕</button>';
    wrap.appendChild(row);
  };
  function rfqCollectModalItems(cd) {
    var wrap = document.getElementById('nR2ItemsWrap');
    if (!wrap) return [];
    var out = [];
    var iq = getData('ptf_crm_inqitems');
    wrap.querySelectorAll('.nR2ItRow').forEach(function (row) {
      var g = function (f) { var el = row.querySelector('[data-f="' + f + '"]'); return el ? String(el.value || '').trim() : ''; };
      var nm = g('nm');
      if (!nm) return;
      var rec = { inqNo: cd, cd: genCode('IQI'), nm: nm, en: '', qty: +g('qty') || 1, un: g('un') || 'عدد', st: g('st'), t: new Date().toLocaleDateString('fa-IR') };
      var _rf = +g('ref') || 0;   /* FC-1 (v34.7.30) */
      if (_rf > 0) {
        rec.refPrice = _rf; rec.refCur = 'IRR'; rec.refSrc = 'manual';
        rec.refAt = (typeof faDate === 'function') ? faDate() : rec.t;
        rec.refBy = (typeof curSession === 'function' ? (curSession().name || '') : '');
        rec.refHistory = [{ price: _rf, cur: 'IRR', src: 'manual', at: rec.refAt, by: rec.refBy }];
      }
      iq.push(rec);
      out.push(rec);
    });
    if (out.length && setData('ptf_crm_inqitems', iq) === false) return null;
    return out;
  }

  /* فرمت‌های پیوست درخواست — همان فهرستی که متن راهنمای مودال اعلام می‌کند
     (Word، PDF، Excel، عکس و zip) و هم‌خوان با سرور (api/crm.php save_attachment). */
  var RFQ_ATTACH_EXTS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'webp', 'zip', 'rar'];
  function initRfqModal() {
    _rfqFiles = { inq: [], ds: [], img: [], dwg: [], oth: [] };
    ['inq', 'ds', 'img', 'dwg', 'oth'].forEach(function (k) {
      if (typeof attachUploadWidget === 'function') {
        attachUploadWidget('rUp_' + k, 'rfq/' + k, function (rec) {
          _rfqFiles[k].push(rec);
          var total = Object.keys(_rfqFiles).reduce(function (a, x) { return a + _rfqFiles[x].length; }, 0);
          var el = document.getElementById('rFileSum');
          if (el) el.textContent = '📎 ' + total + ' فایل پیوست شد';
        }, null, { allowedExts: RFQ_ATTACH_EXTS });
      }
    });
    rfqTab('inq');
  }

  window.saveRfq2 = function () {
    var custCd = document.getElementById('nR2Cust').value;
    if (!custCd) { alert('مشتری را از منوی کشویی انتخاب کنید (یا با «ثبت مشتری جدید» بسازید)'); return; }
    var c = getData('ptf_crm_customers').filter(function (x) { return x.cd === custCd; })[0];
    var conIdx = document.getElementById('nR2Con').value;
    var con = (conIdx !== '' && c && c.people && c.people[+conIdx]) ? c.people[+conIdx].nm : '';
    var cd = genCode('RFQ');
    if (/^TMP-RFQ-/.test(String(cd || ''))) { alert('⛔ شماره رسمی درخواست از سرور دریافت نشده است. اتصال/ورود را برقرار کنید و دوباره تلاش کنید.'); return; }
    var rfqs = getData('ptf_crm_rfqs');
    var recR = {
      cd: cd, co: c ? c.co : '', custCd: custCd, con: con,
      ca: document.getElementById('nR2Cat').value,
      inqNo: ((document.getElementById('nR2Inq') || {}).value || '').trim(), // US-175 AC3
      subj: document.getElementById('nR2Subj').value.trim(),
      inqText: ((document.getElementById('nR2Text') || {}).value || '').trim(), // US-206: استعلام متنی
      dueISO: (typeof ptfJToISO === 'function' ? ptfJToISO(((document.getElementById('nR2DueJ') || {}).value || '').trim()) : ((document.getElementById('nR2Due') || {}).value || '').trim()), /* v20.5 US-446: مهلت پاسخ با ورودی شمسی */
      st: 'st1', stxt: 'مرحله ۱: دریافت اولیه',
      dt: new Date().toLocaleDateString('fa-IR'),
      files: _rfqFiles || {}
    };
    // US-174: استعلام تکراری (موضوع تکراری برای همان مشتری / شماره درخواست کارفرمای تکراری)
    if (typeof ptfDupBlock === 'function' && ptfDupBlock('rfq', recR, null)) return;
    if (typeof dedupStamp === 'function') dedupStamp(recR);
    rfqs.unshift(recR);
    if (setData('ptf_crm_rfqs', rfqs) === false) {
      alert('⛔ درخواست روی حافظهٔ پایدار این دستگاه ذخیره نشد. تب را نبندید؛ فضای مرورگر/دسترسی را بررسی و دوباره ثبت کنید.');
      return;
    }
    if (typeof audit === 'function') audit('استعلامات', 'ثبت درخواست جدید برای ' + (c ? c.co : ''), cd);
    /* v15.7 (US-388 ①): اقلام واردشده در خود مودال ذخیره شود */
    var modalItems = [];
    try { modalItems = rfqCollectModalItems(cd); } catch (eIt) { modalItems = null; }
    if (modalItems === null) {
      alert('⛔ اقلام درخواست روی حافظهٔ پایدار این دستگاه ذخیره نشدند. تب را نبندید؛ پس از رفع خطا دوباره ثبت کنید.');
      return;
    }
    var nItems = modalItems.length;
    hideModal();
    renderRfq();
    addLog('استعلام ' + cd + ' ثبت شد' + (nItems ? ' (' + nItems + ' قلم)' : '') + ' (در انتظار تأیید سرور)');
    if (typeof window.ptfSyncTrackRecordSave === 'function') window.ptfSyncTrackRecordSave({ key: 'ptf_crm_rfqs', id: cd, label: 'درخواست' });
    if (nItems) {
      /* v15.8 (US-388 AC تکمیلی — سوال کارفرما): کالاهای واردشده با تایید کاربر به ماژول کالا هم می‌روند
         (کد یکتا + مارک srcInq؛ تکراری‌ها ثبت نمی‌شوند — همان قاعده US-326) */
      var addedProds = 0;
      if (typeof window.ptfAutoRegisterSummaryProducts === 'function' &&
          confirm('📦 ' + nItems + ' قلم ثبت شد.\n\nآیا این کالاها به «ماژول کالا» هم اضافه شوند؟\n(هر کالا کد یکتا و مارک شماره درخواست می‌گیرد؛ کالاهای قبلا ثبت‌شده تکرار نمی‌شوند)')) {
        try { addedProds = window.ptfAutoRegisterSummaryProducts(cd, modalItems) || 0; } catch (eAP) {}
      }
      if (typeof ptfToast === 'function') ptfToast('🟡 درخواست ' + cd + ' با ' + nItems + ' قلم روی دستگاه ثبت شد؛ در انتظار تأیید سرور' + (addedProds ? ' + ' + addedProds + ' کالای جدید در ماژول کالا 📦' : ''), 'info');
      return; /* اقلام وارد شده — سوال دوباره لازم نیست */
    }
    /* v13.3 (US-326): پیشنهاد ورود اقلام — الزامی نیست؛ بعدا هم از دکمه «ویرایش استعلام و اقلام» ممکن است */
    setTimeout(function () {
      if (typeof ptfOpenFullInqEditor !== 'function') return;
      if (confirm('🟡 استعلام ' + cd + ' روی این دستگاه ثبت و برای تأیید سرور ارسال شد.\n\nآیا مایلید همین حالا اقلام درخواست را وارد کنید؟ (دستی / اکسل / دستیار)\n\nالزامی نیست — بعدا هم از دکمه «✏️ ویرایش استعلام و اقلام» روی ردیف درخواست ممکن است.')) {
        ptfOpenFullInqEditor(cd);
      }
    }, 300);
  };

  // بعد از ثبت مشتری جدید داخل مودال RFQ، دراپ‌داون تازه شود و مشتری جدید انتخاب گردد
  var _saveCust2 = window.saveCust2;
  window.saveCust2 = function (cd) {
    _saveCust2(cd);
    var sel = document.getElementById('nR2Cust');
    if (sel) {
      var items = getData('ptf_crm_customers');
      var newest = cd || (items[0] && items[0].cd);
      sel.innerHTML = custOptions(newest);
      rfqCustChanged();
      if (typeof window.ptfCustAcSync === 'function') window.ptfCustAcSync('nR2Cust'); /* v34.34.0: ورودی جستجو هم مشتری تازه‌ثبت‌شده را نشان دهد */
    }
  };

  /* ---- تغییر وضعیت با وضعیت‌های جدید + انتقال به پیشنهادها (US-136 AC6) ---- */
  var _showModal = window.showModal;
  window.showModal = function (id) {
    if (id === 'rMd') {
      document.getElementById('panels').insertAdjacentHTML('beforeend', rfqModalHtml());
      initRfqModal();
      return;
    }
    if (id === 'eMd') {
      var opts = RFQ_STATUSES.map(function (s) { return '<option value="' + s.v + '">' + s.t + '</option>'; }).join('');
      var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md">' +
        '<h3>📄 تغییر وضعیت: <span id="eCd" style="color:var(--pri)"></span></h3>' +
        '<div class="fld"><label>وضعیت جدید</label><select id="eSt">' + opts + '</select></div>' +
        '<div style="font-size:11.5px;color:#64748b;margin-bottom:10px">با انتخاب «صدور پیشنهاد فنی/مالی»، درخواست به ماژول پیشنهادها (TO/CO) منتقل و برچسب «منتظر صدور» کنار آن ظاهر می‌شود.</div>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button><button class="bt" onclick="saveRfqStatus()">ذخیره</button></div></div></div>';
      document.getElementById('panels').insertAdjacentHTML('beforeend', html);
      return;
    }
    _showModal(id);
  };

  /* v16.4 (US-369): هسته تغییر وضعیت درخواست — مشترک بین مودال (saveRfqStatus) و کانبان (درگ).
     همان منطق قبلی saveRfqStatus بدون وابستگی DOM؛ همه اثرات جانبی (waiting/notify/audit/سینک سایت) حفظ شده. */
  /* آیا این وضعیت، درخواست را از چرخه بیرون می‌برد؟ */
  function rfqIsTerminalSt(st) { return window.PTF_RFQ_TERMINAL.indexOf(String(st || '')) > -1; }
  window.ptfRfqIsTerminalSt = rfqIsTerminalSt;
  /* خلاصهٔ خوانا از دلیل بستن — برای بج ردیف، کارت و خروجی‌ها */
  window.ptfRfqCloseInfo = function (r) {
    if (!r || !rfqIsTerminalSt(r.st)) return '';
    var k = String(r.closeKind || '');
    var lb = '';
    for (var i = 0; i < RFQ_CLOSE_KINDS.length; i++) if (RFQ_CLOSE_KINDS[i].v === k) lb = RFQ_CLOSE_KINDS[i].t;
    var parts = [];
    if (lb) parts.push(lb);
    if (String(r.closeReason || '').trim()) parts.push(String(r.closeReason).trim());
    if ((r.closeTeams || []).length) parts.push('بررسی: ' + r.closeTeams.join('، '));
    if (r.closedBy) parts.push('ثبت: ' + r.closedBy + (r.closedAtISO ? ' — ' + String(r.closedAtISO).slice(0, 10) : ''));
    return parts.join(' · ');
  };

  /* دیالوگ بستن درخواست: دلیل اجباری + تیم‌های بررسی‌کننده.
     هیچ مسیری (درگ کانبان، مودال وضعیت، مودال ویرایش) نباید بدون این دیالوگ
     وضعیت پایانی بنویسد — گیت داخل ptfRfqSetStatus تضمینش می‌کند. */
  window.ptfRfqScopeDialog = function (cd, stVal, onDone) {
    var r = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    var st = String(stVal || 'stO');
    var isScope = st === 'stO';
    var kindOpts = RFQ_CLOSE_KINDS.map(function (k) {
      var sel = (!isScope && k.v === 'client_cancel') ? ' selected' : (isScope && k.v === 'out_of_scope' ? ' selected' : '');
      return '<option value="' + k.v + '"' + sel + '>' + k.t + '</option>';
    }).join('');
    var teamBoxes = RFQ_REVIEW_TEAMS.map(function (t) {
      return '<label style="display:inline-flex;align-items:center;gap:5px;margin:0 10px 6px 0;font-size:12.5px;cursor:pointer"><input type="checkbox" class="rfqCloseTeam" value="' + escP(t) + '"> ' + t + '</label>';
    }).join('');
    var html = '<div class="md-b" id="rfqCloseBox" style="display:grid;z-index:' + (typeof window.ptfTopZIndex === 'function' ? window.ptfTopZIndex() : 2600) + '" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:600px;max-height:92vh;overflow:auto">' +
      '<h3>' + (isScope ? '🚫 خارج از حوزه کاری' : '⛔ لغو / مختومه') + ' — <span style="color:var(--pri)">' + escP(cd) + '</span></h3>' +
      '<div style="font-size:12.5px;color:#475569;margin:-4px 0 10px">' + escP(r.co || '') + (r.subj ? ' — ' + escP(r.subj) : '') + '</div>' +
      '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:9px 12px;font-size:12px;color:#92400e;margin-bottom:10px">' +
        'درخواست حذف نمی‌شود؛ با دلیل بسته می‌شود تا از یادآورها، فرصت‌های فروش و صف پیشنهاد بیرون برود و سابقهٔ بررسی تیم‌ها برای همیشه بماند. بازگشایی بعداً با ثبت دلیل ممکن است.' +
      '</div>' +
      '<div class="fld"><label>دلیل (الزامی) *</label><select id="rfqCloseKind">' + kindOpts + '</select></div>' +
      '<div class="fld"><label>تیم‌هایی که بررسی کردند</label><div>' + teamBoxes + '</div></div>' +
      '<div class="fld"><label>توضیح / نتیجهٔ بررسی *</label><textarea id="rfqCloseReason" rows="3" maxlength="400" placeholder="مثلاً: پس از بررسی فنی و خرید مشخص شد این اقلام در حوزهٔ محصولات ما نیست و تامین‌کننده‌ای هم نداریم."></textarea>' +
      '<small id="rfqCloseErr" style="color:#dc2626;font-size:11.5px;display:none"></small></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="document.getElementById(\'rfqCloseBox\').remove()">انصراف</button>' +
      '<button class="bt" style="background:#b91c1c" onclick="ptfRfqScopeCommit(\'' + ptfOnClickArg(cd) + '\',\'' + st + '\')">ثبت و بستن درخواست</button></div>' +
      '</div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
    window._ptfRfqScopeDone = typeof onDone === 'function' ? onDone : null;
    var t = document.getElementById('rfqCloseReason');
    if (t) { try { t.focus(); } catch (eF) {} }
  };

  window.ptfRfqScopeCommit = function (cd, stVal) {
    var kindEl = document.getElementById('rfqCloseKind');
    var reasonEl = document.getElementById('rfqCloseReason');
    var errEl = document.getElementById('rfqCloseErr');
    var reason = String((reasonEl || {}).value || '').trim();
    var kind = String((kindEl || {}).value || 'out_of_scope');
    var teams = [];
    Array.prototype.forEach.call(document.querySelectorAll('.rfqCloseTeam'), function (cb) { if (cb.checked) teams.push(cb.value); });
    if (reason.length < 3) {
      if (errEl) { errEl.textContent = 'توضیح دلیل الزامی است (حداقل ۳ نویسه).'; errEl.style.display = ''; }
      if (reasonEl) { try { reasonEl.focus(); } catch (eF2) {} }
      return false;
    }
    var box = document.getElementById('rfqCloseBox');
    if (box) box.remove();
    var cb = window._ptfRfqScopeDone;
    window._ptfRfqScopeDone = null;
    var stText = stVal === 'stO' ? '🚫 خارج از حوزه کاری' : '⛔ لغو / مختومه';
    var okDone = window.ptfRfqSetStatus(cd, stVal, stText, { kind: kind, reason: reason, teams: teams });
    if (okDone && typeof cb === 'function') { try { cb({ kind: kind, reason: reason, teams: teams }); } catch (eCb) {} }
    if (okDone && typeof renderRfq === 'function') renderRfq();
    return okDone;
  };

  /* بازگشایی درخواست بسته‌شده — با دلیل، نه با درگ بی‌صدا */
  window.ptfRfqReopen = function (cd) {
    var r = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === cd; })[0];
    if (!r || !rfqIsTerminalSt(r.st)) return;
    var back = String(r.closedFromSt || 'st1');
    if (rfqIsTerminalSt(back)) back = 'st1';
    var lb = '🔴 دریافت اولیه';
    for (var i = 0; i < RFQ_STATUSES.length; i++) if (RFQ_STATUSES[i].v === back) lb = RFQ_STATUSES[i].t;
    var html = '<div class="md-b" id="rfqReopenBox" style="display:grid;z-index:' + (typeof window.ptfTopZIndex === 'function' ? window.ptfTopZIndex() : 2600) + '" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:520px">' +
      '<h3>↩️ بازگشایی درخواست — <span style="color:var(--pri)">' + escP(cd) + '</span></h3>' +
      '<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:9px 12px;font-size:12px;color:#166534;margin-bottom:10px">وضعیت به «' + escP(lb) + '» برمی‌گردد و دلیل بستهٔ قبلی در سابقه می‌ماند.</div>' +
      '<div class="fld"><label>دلیل بازگشایی *</label><textarea id="rfqReopenWhy" rows="2" maxlength="300" placeholder="مثلاً: کارفرما مشخصات را اصلاح کرد و اقلام در حوزهٔ ما شد."></textarea><small id="rfqReopenErr" style="color:#dc2626;font-size:11.5px;display:none"></small></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="document.getElementById(\'rfqReopenBox\').remove()">انصراف</button>' +
      '<button class="bt" onclick="ptfRfqReopenCommit(\'' + ptfOnClickArg(cd) + '\',\'' + back + '\',\'' + ptfOnClickArg(lb) + '\')">بازگشایی</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
    var t = document.getElementById('rfqReopenWhy');
    if (t) { try { t.focus(); } catch (eF3) {} }
  };

  window.ptfRfqReopenCommit = function (cd, backSt, backLb) {
    var whyEl = document.getElementById('rfqReopenWhy');
    var why = String((whyEl || {}).value || '').trim();
    var errEl = document.getElementById('rfqReopenErr');
    if (why.length < 3) { if (errEl) { errEl.textContent = 'دلیل بازگشایی الزامی است.'; errEl.style.display = ''; } if (whyEl) whyEl.focus(); return false; }
    var box = document.getElementById('rfqReopenBox');
    if (box) box.remove();
    var ok = window.ptfRfqSetStatus(cd, backSt, backLb, { reopen: true, reason: why });
    if (ok && typeof renderRfq === 'function') renderRfq();
    return ok;
  };

  /* کارت دلیل بستن: چه کسی، چه زمانی، با چه دلیلی و با بررسی کدام تیم‌ها + بازگشایی.
     بدون این کارت، دلیلِ ثبت‌شده فقط در داده می‌ماند و در عمل دیده نمی‌شود. */
  window.ptfRfqCloseInfoOpen = function (cd) {
    var r = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === cd; })[0];
    /* A7 (شکست خاموش): رکوردِ حذف‌شده/تازه‌سینک‌نشده نباید کلیک را بی‌صدا بخورد */
    if (!r) { if (typeof ptfToast === 'function') ptfToast('این درخواست پیدا نشد — فهرست را تازه کنید'); return; }
    var kids = RFQ_CLOSE_KINDS.map(function (k) { return '<option value="' + k.v + '">' + k.t + '</option>'; }).join('');
    var hist = (r.closeHistory || []).slice().reverse().map(function (h) {
      var act = h.act === 'reopen' ? '↩️ بازگشایی' : '🚫 بستن';
      return '<div style="border-right:2px solid var(--brd);padding:3px 10px 3px 0;margin-bottom:4px;font-size:12px"><span style="color:#94a3b8">' + escP(h.t || '') + ' — ' + escP(h.by || '') + '</span> ' + act + (h.why ? ' <small style="color:#64748b">(' + escP(h.why) + ')</small>' : '') + '</div>';
    }).join('') || '<div style="color:#94a3b8;font-size:12px">سابقه‌ای ثبت نشده</div>';
    var isClosed = rfqIsTerminalSt(r.st);
    var html = '<div class="md-b" id="rfqCloseInfoBox" style="display:grid;z-index:' + (typeof window.ptfTopZIndex === 'function' ? window.ptfTopZIndex() : 2600) + '" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:560px;max-height:90vh;overflow:auto">' +
      '<h3>🚫 وضعیت بستهٔ درخواست — <span style="color:var(--pri)">' + escP(cd) + '</span></h3>' +
      '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:12px;padding:10px 14px;font-size:12.5px;line-height:2;margin-bottom:10px">' +
      '<b>وضعیت:</b> ' + escP(r.stxt || r.st || '—') + '<br>';
    if (isClosed) {
      var kindLb = '';
      for (var i = 0; i < RFQ_CLOSE_KINDS.length; i++) if (RFQ_CLOSE_KINDS[i].v === r.closeKind) kindLb = RFQ_CLOSE_KINDS[i].t;
      html += '<b>دلیل:</b> ' + escP(kindLb || '—') + '<br>' +
        '<b>توضیح:</b> ' + escP(r.closeReason || '—') + '<br>' +
        '<b>تیم‌های بررسی‌کننده:</b> ' + escP((r.closeTeams || []).join('، ') || '—') + '<br>' +
        '<b>ثبت‌کننده:</b> ' + escP(r.closedBy || '—') + (r.closedAtISO ? ' — ' + escP(String(r.closedAtISO).slice(0, 16).replace('T', ' ')) : '') + '<br>' +
        '<b>وضعیت پیش از بستن:</b> ' + escP(r.closedFromSt || '—') + '<br>';
      if (r.reopenWhy) html += '<b>آخرین بازگشایی:</b> ' + escP(r.reopenWhy) + '<br>';
    } else {
      html += '<b>این درخواست فعال است.</b><br>';
    }
    html += '</div>' +
      '<h4 style="margin:10px 0 6px;font-size:13px">🕓 سابقهٔ بستن/بازگشایی</h4>' + hist +
      '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px">' +
      '<button class="bt bt-o" onclick="document.getElementById(\'rfqCloseInfoBox\').remove()">بستن</button>' +
      (isClosed
        ? '<button class="bt" style="background:#059669" onclick="document.getElementById(\'rfqCloseInfoBox\').remove();ptfRfqReopen(\'' + ptfOnClickArg(cd) + '\')">↩️ بازگشایی با دلیل</button>'
        : '<button class="bt" style="background:#b91c1c" onclick="document.getElementById(\'rfqCloseInfoBox\').remove();ptfRfqScopeDialog(\'' + ptfOnClickArg(cd) + '\',\'stO\')">🚫 خارج از حوزه / عدم پیگیری</button>') +
      '</div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.ptfRfqSetStatus = function (cd, stVal, stText, meta) {
    /* v34.39.70 (RFQ-SCOPE-OUT): گیت واحد وضعیت پایانی. بدون این گیت، سه مسیر
       (مودال وضعیت، ویرایش دستی، درگ کانبان) می‌توانستند درخواست را بی‌دلیل و
       بی‌ردپا ببندند — همان چیزی که گزارش «بسته شد ولی هیچ‌کس نمی‌داند چرا» را ساخت. */
    meta = meta || {};
    var stTarget = String(stVal || '');
    if (rfqIsTerminalSt(stTarget) && !String(meta.reason || '').trim()) {
      window.ptfRfqScopeDialog(cd, stTarget, function (m) { window.ptfRfqSetStatus(cd, stTarget, stText, m); });
      return false;
    }
    var rfqs = getData('ptf_crm_rfqs');
    var target = null;
    var prevSt = '';
    rfqs.forEach(function (r) {
      if (r.cd === cd) {
        target = r;
        prevSt = String(r.st || '');
        r.st = stVal;
        /* v34.39.56 (OFFER-STATUS-WF): stxt یعنی «برچسب گردش‌کار» و مال سرور/
           wfRefresh است. وضعیت دستی فقط روی ردیف میراثیِ بدون wf روی stxt می‌نشیند؛
           وگرنه بج جدول و برچسب پیام بات با هم قاطی می‌شدند (ریشهٔ پیام وارونه).
           مهر stUpdatedAtISO مرجع merge وضعیت دستی است (sync.js). */
        if (!r.wf) r.stxt = stText;
        r.stUpdatedAtISO = new Date().toISOString();
        if (stVal === 'stTO') r.waiting = 'TO';
        else if (stVal === 'stCO') r.waiting = 'CO';
        else r.waiting = null;
        /* v34.39.70: متادیتای بستن — چه کسی، چه زمانی، با چه دلیلی و با بررسی کدام تیم‌ها */
        if (rfqIsTerminalSt(stTarget)) {
          var _nowIso = new Date().toISOString();
          var _sess = (typeof curSession === 'function' && curSession()) ? curSession() : {};
          r.closeKind = String(meta.kind || (stTarget === 'stO' ? 'out_of_scope' : 'client_cancel'));
          r.closeReason = String(meta.reason || '').trim();
          r.closeTeams = Array.isArray(meta.teams) ? meta.teams.slice() : [];
          r.closedBy = _sess.name || _sess.user || '';
          r.closedByUser = _sess.user || '';
          r.closedAtISO = _nowIso;
          r.closedFromSt = prevSt || '';
          if (!Array.isArray(r.closeHistory)) r.closeHistory = [];
          r.closeHistory.push({ t: _nowIso, by: r.closedBy, act: 'close', st: stTarget, kind: r.closeKind, why: r.closeReason, teams: r.closeTeams.slice(), from: r.closedFromSt });
          if (stTarget === 'stO') r.scopeOut = 1; else delete r.scopeOut;
        } else {
          /* بازگشایی: سابقهٔ بستن پاک نمی‌شود، فقط برچسب وضعیت عوض می‌شود */
          if (rfqIsTerminalSt(prevSt) || meta.reopen) {
            var _nowIso2 = new Date().toISOString();
            var _sess2 = (typeof curSession === 'function' && curSession()) ? curSession() : {};
            if (!Array.isArray(r.closeHistory)) r.closeHistory = [];
            /* v34.39.70: بازگشاییِ بی‌دلیل هم ردپای دیدنی می‌گذارد — سابقه هیچ‌وقت «خالی» نمی‌ماند */
            var _whyReopen = String(meta.reason || '').trim() || '(بازگشایی بدون دلیل ثبت‌شده)';
            r.closeHistory.push({ t: _nowIso2, by: _sess2.name || _sess2.user || '', act: 'reopen', st: stTarget, why: _whyReopen });
            r.reopenedAtISO = _nowIso2;
            r.reopenWhy = _whyReopen;
            r.closeKind = '';
            r.closeReason = '';
            r.closeTeams = [];
            r.closedBy = '';
            r.closedAtISO = '';
            r.closedFromSt = '';
            delete r.scopeOut;
          }
        }
      }
    });
    if (!target) return false;
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'w2' }); else setData('ptf_crm_rfqs', rfqs);
    addLog('وضعیت ' + cd + ' تغییر کرد');
    if (typeof audit === 'function') audit('استعلامات', 'تغییر وضعیت به ' + stText, cd);
    if (target && target.waiting) {
      var kindLb = target.waiting === 'TO' ? 'فنی' : 'مالی';
      /* v34.5.6: صف نارنجی ماژول پیشنهادها کافی است؛ کارتابل پر نمی‌شود. */
      pushEvent('status', 'درخواست ' + cd + ' (' + target.co + ') منتظر صدور پیشنهاد ' + kindLb + ' است');
    }
    // سینک وضعیت استعلام‌های سایت با سرور → رهگیری
    if (target && target.src === 'site') {
      /* v34.39.56: متن رهگیری همان انتخاب دستی کاربر است — نه stxt که حالا برچسب گردش‌کار است */
      api('set_status', { type: 'rfq', code: cd, status: target.st, statusText: stText, by: curSession().name }, null);
    }
    return true;
  };

  window.saveRfqStatus = function () {
    var cd = document.getElementById('eCd').textContent;
    var sel = document.getElementById('eSt');
    ptfRfqSetStatus(cd, sel.value, sel.options[sel.selectedIndex].text);
    hideModal();
    renderRfq();
  };

  /* ---- صف «منتظر پیشنهاد» بالای ماژول پیشنهادها ---- */
  var _buildOffers = window.buildOffers;
  window.buildOffers = function () {
    var rfqs = getData('ptf_crm_rfqs');
    var offers = getData('ptf_crm_offers');
    var waitList = rfqs.filter(function (r) {
      /* v15.4 (US-386): شناسایی با هر دو شناسه درخواست */
      return r.waiting && !offers.some(function (o) { return (o.inqNo === r.cd || (r.inqNo && o.inqNo === r.inqNo)) && o.kind === r.waiting; });
    });
    var h = '';
    if (waitList.length) {
      h = '<div style="background:#fff7ed;border:1px solid #fdba74;border-radius:14px;padding:12px 14px;margin-bottom:14px">' +
        '<h4 style="margin:0 0 8px;font-size:13px;color:#c2410c">⏳ درخواست‌های منتظر صدور پیشنهاد (' + waitList.length + ')</h4>';
      waitList.forEach(function (r) {
        h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed #fed7aa;flex-wrap:wrap">' +
          '<span style="font-size:12.5px"><b>' + escP(r.cd) + '</b> — ' + escP(r.co) + ' <span class="bd" style="background:#fef3c7;color:#b45309">منتظر ' + (r.waiting === 'TO' ? 'پیشنهاد فنی' : 'پیشنهاد مالی') + '</span></span>' +
          window.ptfRfqOfferButtons(r) + '</div>';
      });
      h += '</div>';
    }
    return h + _buildOffers();
  };

  window.offerFromRfq = function (cd, requestedKind) {
    /* v34.39.88 (RFQ-DIRECT-OFFER): دکمهٔ ردیف و صف انتظار هر دو از همین
       تابع عبور می‌کنند. ذخیره همچنان در offerSave موجود و فرمان register_offer
       سرور است؛ اینجا هیچ stTO/stCO یا مسیر ذخیرهٔ موازی ساخته نمی‌شود. */
    if (!window.ptfRfqCanCreateOffer()) {
      var _deny = '⛔ دسترسی ثبت پیشنهاد برای نقش شما فعال نیست.';
      if (typeof ptfToast === 'function') ptfToast(_deny, 'err');
      else if (typeof alert === 'function') alert(_deny);
      return { ok: false, reason: 'rbac' };
    }
    var r = getData('ptf_crm_rfqs').filter(function (x) {
      return x.cd === cd || (x.inqNo && x.inqNo === cd);
    })[0];
    if (!r) return { ok: false, reason: 'rfq_not_found' };
    if (typeof offerNew !== 'function' || typeof offerForm !== 'function') {
      var _unavailable = '⛔ فرم پیشنهاد در این نسخه بارگذاری نشده است.';
      if (typeof ptfToast === 'function') ptfToast(_unavailable, 'err');
      else if (typeof alert === 'function') alert(_unavailable);
      return { ok: false, reason: 'offer_form_unavailable' };
    }
    var _kind = window.ptfRfqOfferKind(r, requestedKind);
    /* فرم اولیه و autodraft عمومی نباید پیش از پیش‌پر RFQ رندر/بازیابی شوند. */
    offerNew(_kind, { deferForm: true, deferDraft: true });
    /* offerNew فرم را با state تازه می‌سازد؛ پیش‌پر کردن بعد از آن و رندر
       دوباره، همان قرارداد موجود صف انتظار را حفظ می‌کند. */
    /* alias محلیِ همان state سراسری؛ در strict mode هم assignment به متغیر
       اعلام‌نشده نمی‌شود و offerNew همان شیء را برای offerForm نگه می‌دارد. */
    var _offState = window._offState || {};
    _offState.inqNo = r.cd;
    _offState.buyerCo = r.co || _offState.buyerCo || '';
    if (r.custCd) _offState.buyerCd = r.custCd;
    /* v15.4 (US-386): درخواست‌های دستی قدیمی custCd ندارند → تطبیق نام مشتری تا کارفرما خودکار بنشیند */
    if (!_offState.buyerCd && r.co) {
      try {
        var _mc = (getData('ptf_crm_customers') || []).filter(function (c2) {
          return c2.co === r.co || (c2.coEn && c2.coEn === r.co) || (typeof dedupNorm === 'function' && dedupNorm(c2.co) === dedupNorm(r.co));
        })[0];
        if (_mc) _offState.buyerCd = _mc.cd;
      } catch (eM) {}
    }
    try {
      if (typeof ptfSetOffState === 'function') ptfSetOffState(_offState);
      window._offState = _offState;
    } catch (eState) {}
    offerForm();
    return { ok: true, kind: _kind, inqNo: _offState.inqNo, buyerCd: _offState.buyerCd || '' };
  };

  /* ============ US-139: ارجاع درخواست ============ */
  /* v14.0 (US-353 — دستور کارفرما): ادمین محل ارجاع فرآیندهای شرکت نیست */
  function salesUsers() {
    return getData('ptf_crm_users').filter(function (u) {
      return SALES_ROLES.indexOf(u.roleId || '') > -1 && u.roleId !== 'admin' && u.username !== 'admin';
    });
  }

  window.showRefModal = function (cd) {
    var r = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    // v85: کاربر جاری از فهرست گیرندگان حذف — ارجاع به خود بی‌معناست
    var me = curSession().user;
    var allU = getData('ptf_crm_users');
    /* v14.0 (US-353): ادمین از فهرست گیرندگان ارجاع فرآیندی حذف — فقط برای «پشتیبانی فنی سیستم» با تیک جدا */
    var candidates = allU.filter(function (u) { return u.username !== me && u.username !== 'admin' && (u.roleId || '') !== 'admin'; });
    if (!candidates.length) { alert('کاربر دیگری جهت ارجاع وجود ندارد (ارجاع به خود و ادمین ممنوع است)'); return; }
    var uOpts = candidates.map(function (u) {
      return '<option value="' + escP(u.username) + '">' + escP(u.name) + ' — ' + escP(u.role || u.roleId) + '</option>';
    }).join('');
    window._refUOpts = uOpts; /* v14.0 US-353: برای برگشت از حالت ارجاع فنی */
    var aOpts = REF_ACTS.map(function (a) { return '<option>' + a + '</option>'; }).join('');
    var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md">' +
      '<h3>📨 ارجاع درخواست <span style="color:var(--pri)">' + escP(cd) + '</span></h3>' +
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px">' + escP(r.co) + (r.subj ? ' — ' + escP(r.subj) : '') + '</div>' +
      '<div class="fld"><label>ارجاع به (اعضای تیم)</label><select id="refTo">' + uOpts + '</select></div>' +
      /* v14.0 (US-353): ادمین فقط برای مسائل خاص فنی/پشتیبانی سیستم */
      '<label style="display:flex;align-items:center;gap:8px;font-size:12px;color:#64748b;margin-bottom:8px;cursor:pointer"><input type="checkbox" id="refToAdmin" onchange="var s2=document.getElementById(\'refTo\');if(this.checked){s2.setAttribute(\'data-prev\',s2.value);s2.innerHTML=\'<option value=&quot;admin&quot;>ادمین سیستم — فقط پشتیبانی فنی</option>\';}else{s2.innerHTML=window._refUOpts;if(s2.getAttribute(\'data-prev\'))s2.value=s2.getAttribute(\'data-prev\');}"> 🔧 مسئله خاص فنی/پشتیبانی سیستم است (ارجاع به ادمین)</label>' +
      '<div class="fld"><label>موضوع اقدام</label><select id="refAct">' + aOpts + '</select></div>' +
      '<div class="fld"><label>یادداشت (اختیاری)</label><input type="text" id="refNote"></div>' +
      // v85: تیک پیامک پیش‌فرض غیرفعال — فقط با صلاحدید کاربر
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:8px;cursor:pointer"><input type="checkbox" id="refSms"> 📱 ارسال پیامک اطلاع‌رسانی به گیرنده ارجاع</label>' +
      '<div style="font-size:11.5px;color:#64748b;margin-bottom:10px">فقط گیرنده در کارتابل خودش این اقدام را می‌بیند تا کار در انبوه اعلان‌ها گم نشود.</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button><button class="bt" onclick="saveReferral(\'' + ptfOnClickArg(cd) + '\')">📨 ارسال ارجاع</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.saveReferral = function (cd) {
    var toU = document.getElementById('refTo').value;
    var act = document.getElementById('refAct').value;
    var note = document.getElementById('refNote').value.trim();
    /* v34.39.19: گیرنده از کل کاربران (نه فقط salesUsers) — مودال همه نقش‌ها را نشان می‌دهد
       و lookup محدود باعث «گیرنده را انتخاب کنید» یا name خالی می‌شد. */
    var toUser = (getData('ptf_crm_users') || []).filter(function (u) { return u && (u.username === toU || u.user === toU); })[0]
      || salesUsers().filter(function (u) { return u.username === toU; })[0];
    if (!toUser && toU === 'admin') toUser = { username: 'admin', name: 'ادمین سیستم', role: 'admin', roleId: 'admin' };
    if (!toUser) { alert('گیرنده را انتخاب کنید'); return; }
    var me = curSession();
    // v85: گارد ارجاع به خود (حتی اگر UI دستکاری شود)
    if (toU === me.user) { alert('⛔ ارجاع به خودتان ممکن نیست — گیرنده دیگری انتخاب کنید'); return; }
    var toName = String(toUser.name || toUser.nm || toUser.username || toU).trim() || toU;
    var asgAt = (typeof faDateTime === 'function' ? faDateTime() : '');
    var asgISO = '';
    try { asgISO = new Date().toISOString(); } catch (eIso) { asgISO = String(Date.now()); }
    var rfqs = (getData('ptf_crm_rfqs') || []).slice();
    var target = null;
    rfqs = rfqs.map(function (r) {
      if (!r || r.cd !== cd) return r;
      /* clone تا lastKnown/entity-diff mutation درجا را از دست ندهد */
      var copy;
      try { copy = JSON.parse(JSON.stringify(r)); } catch (eC) { copy = Object.assign({}, r); }
      copy.assignee = { user: toU, name: toName, act: act, by: (me && me.name) || me.user || '', t: asgAt, atISO: asgISO };
      copy.assigneeAtISO = asgISO;
      target = copy;
      return copy;
    });
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'rfq-referral' }); else setData('ptf_crm_rfqs', rfqs);
    var title = 'درخواست ' + cd + (target ? ' (' + target.co + ')' : '') + ' جهت «' + act + '» به ' + toName + ' ارجاع شد' + (note ? ' — ' + note : '');
    // v34.5.5: اعلان عمومی به همه فروش حذف شد — فقط گیرنده کارتابل می‌گیرد.
    var taskType = act === 'صدور پیشنهاد مالی (CO)' ? 'create_offer' : act === 'صدور پیشنهاد فنی (TO)' ? 'create_technical_offer' : act === 'استعلام قیمت از تامین‌کننده' ? 'create_supplier_rfq' : 'rfq_review';
    notify({ toUsers: [toU], title: '⭐ اقدام شما لازم است: ' + title, kind: 'referral', channels: ['cart'], link: { panel: 'rfq' }, actionable: true,
      refCd: cd, taskType: taskType, dkey: 'referral|' + cd + '|' + toU + '|' + taskType });
    // رویداد سروری برای رسیدن لحظه‌ای به مرورگر گیرنده (دینگ)
    pushEvent('referral', title, { to: toU, toName: toName, act: act, code: cd, taskType: taskType });
    // US-150 AC6: پیامک به گیرنده ارجاع (در صورت تیک)
    if ((document.getElementById('refSms') || {}).checked && typeof smsSendSingle === 'function') {
      var mob = typeof smsUserMobile === 'function' ? smsUserMobile(toU) : '';
      if (mob) {
        var roleLb = toUser.role || toUser.roleId || '';
        smsSendSingle(mob,
          roleLb + ' محترم شرکت پیشرو تجهیز فرتاک،\n' +
          'درخواست ' + cd + (target ? ' (' + target.co + ')' : '') + ' جهت «' + act + '» به کارتابل شما ارجاع شد. لطفاً از طریق سامانه مدیریت یکپارچه رسیدگی فرمایید.\n' + 'crm.pishtaj.ir'.replace('crm.pishtaj.ir', 'https://pishtaj.ir/crm/'),
          function (d) { addLog(d.ok && d.sent ? 'پیامک ارجاع به ' + toName + ' ارسال شد' : 'پیامک ارجاع در صف ارسال قرار گرفت'); });
      } else addLog('⚠️ موبایل گیرنده ثبت نشده — پیامک ارسال نشد');
    }
    if (typeof audit === 'function') audit('استعلامات', 'ارجاع به ' + toName + ' — ' + act, cd);
    hideModal();
    renderRfq();
    updateInboxBadge();
    alert('✅ ارجاع ثبت و اعلان ارسال شد');
  };

  /* ============ US-136 AC7: شفاف‌سازی پنل اقلام درخواست‌ها ============ */
  window.buildInquiries = function () {
    return '<div class="ph"><h3>🧾 اقلام درخواست‌ها (Inquiry Items)</h3>' +
      '<div class="sb2"><button class="bt" onclick="showInqItemModal()">+ افزودن قلم</button></div></div>' +
      '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:12px;padding:10px 14px;margin-bottom:12px;font-size:12.5px;color:#0c4a6e">' +
      'ℹ️ این بخش <b>ریز اقلام</b> هر شماره درخواست را نگه می‌دارد (از ایمپورت اکسل در ماژول کالاها یا افزودن دستی) تا هنگام صدور TO/CO با دکمه «بارگذاری اقلام درخواست» به‌طور خودکار وارد پیشنهاد شوند. فهرست خود استعلام‌ها در بخش «استعلامات» است.</div>' +
      '<div id="inqWrap"></div>';
  };

  window.showInqItemModal = function () {
    var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)hideModal()"><div class="md">' +
      '<h3>➕ افزودن قلم به درخواست</h3>' +
      '<div class="fr"><div class="fld"><label>شماره درخواست *</label><input type="text" id="nIqNo" placeholder="مثال: RFQ-12345 یا شماره کارفرما" style="direction:ltr"></div>' +
      '<div class="fld"><label>نام کالا *</label><input type="text" id="nIqNm"></div></div>' +
      '<div class="fr"><div class="fld"><label>نام انگلیسی (روی TO/CO)</label><input type="text" id="nIqEn" style="direction:ltr"></div>' +
      '<div class="fld"><label>تعداد</label><input type="number" id="nIqQty" value="1"></div></div>' +
      '<div class="fr"><div class="fld"><label>واحد</label><select id="nIqUn"><option>عدد</option><option>شاخه</option><option>متر</option><option>کیلوگرم</option><option>ست</option><option>بسته</option></select></div>' +
      '<div class="fld"><label>استاندارد / مشخصه</label><input type="text" id="nIqSt" style="direction:ltr"></div></div>' +
      /* FC-1 (v34.7.30): نرخ مرجع خرید روی خود قلم درخواست — همان عددی که در پیشنهاد
         به‌عنوان «مرجع» دیده می‌شود و با تغییر در پیشنهاد به‌روز خواهد شد. */
      '<div class="fr"><div class="fld"><label>نرخ مرجع خرید (اختیاری)</label><input type="number" min="0" step="any" id="nIqRef" style="direction:ltr" placeholder="مثلاً 2500000"></div>' +
      '<div class="fld"><label>ارز نرخ مرجع</label><select id="nIqRefCur" style="direction:ltr"><option value="IRR">IRR (ریال)</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="AED">AED</option><option value="CNY">CNY</option></select></div></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="hideModal()">انصراف</button><button class="bt" onclick="saveInqItem()">ثبت قلم</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.saveInqItem = function () {
    var no = document.getElementById('nIqNo').value.trim();
    var nm = document.getElementById('nIqNm').value.trim();
    if (!no || !nm) { alert('شماره درخواست و نام کالا الزامی است'); return; }
    var iq = getData('ptf_crm_inqitems');
    // US-174: قلم تکراری در همان شماره درخواست
    if (typeof ptfDupBlock === 'function' && ptfDupBlock('inqitem', { inqNo: no, nm: nm }, null)) return;
    /* FC-1 (v34.7.30): نرخ مرجع + ارز + ردپای منبع/زمان/کاربر روی قلم درخواست */
    var _ref = +((document.getElementById('nIqRef') || {}).value) || 0;
    var _refCur = ((document.getElementById('nIqRefCur') || {}).value) || 'IRR';
    var _rec = {
      inqNo: no, cd: genCode('IQI'), nm: nm,
      en: document.getElementById('nIqEn').value.trim(),
      qty: +document.getElementById('nIqQty').value || 1,
      un: document.getElementById('nIqUn').value,
      st: document.getElementById('nIqSt').value.trim(),
      t: new Date().toLocaleDateString('fa-IR')
    };
    if (_ref > 0) {
      _rec.refPrice = _ref; _rec.refCur = _refCur; _rec.refSrc = 'manual';
      _rec.refAt = (typeof faDate === 'function') ? faDate() : _rec.t;
      _rec.refBy = (typeof curSession === 'function' ? (curSession().name || '') : '');
      _rec.refHistory = [{ price: _ref, cur: _refCur, src: 'manual', at: _rec.refAt, by: _rec.refBy }];
    }
    iq.push(_rec);
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_inqitems', iq, { reason: 'w2' }); else setData('ptf_crm_inqitems', iq);
    hideModal();
    if (typeof renderInquiries === 'function') renderInquiries();
    addLog('قلم «' + nm + '» به درخواست ' + no + ' افزوده شد');
  };

  /* ============ UI صندوق پیام + شروع پایش ============ */
  /* v122.2 (US-280): زنگوله ایموجی وسط نوار حذف شد — بج و پنل صندوق پیام روی زنگوله خطی مینیمال (tbBellBtn در theme.js) سوار می‌شود */
  function injectInboxUI() {
    if (document.getElementById('inboxPanel')) return;
    var bell = document.getElementById('tbBellBtn');
    if (!bell) { // theme.js هنوز آیکون‌ها را نساخته — تلاش مجدد کوتاه
      var n = (injectInboxUI._n = (injectInboxUI._n || 0) + 1);
      if (n < 40) setTimeout(injectInboxUI, 400);
      return;
    }
    bell.insertAdjacentHTML('beforeend',
      '<span id="ibBadge" style="display:none;position:absolute;top:-5px;left:-5px;background:#dc2626;color:#fff;font-size:10px;font-weight:900;min-width:18px;height:18px;border-radius:9px;place-items:center;padding:0 4px;border:2px solid #fff">0</span>');
    var wrap = bell.parentElement; // #tbIcons
    if (wrap && !wrap.style.position) wrap.style.position = 'relative';
    wrap.insertAdjacentHTML('beforeend',
      '<div id="inboxPanel" style="display:none;position:absolute;top:48px;right:0;width:min(360px,86vw);max-height:70vh;overflow:auto;background:var(--crd,#fff);border:1px solid var(--brd);border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.18);z-index:90">' +
      /* v13.1 (BUG-011): در موبایل پنل absolute نسبت به tbIcons بریده می‌شد (راست صفحه + عرض بیشتر از فضای باقیمانده)
         → در موبایل fixed تمام‌عرض زیر هدر */
      '<style>@media(max-width:768px){#inboxPanel{position:fixed!important;top:60px!important;left:8px!important;right:8px!important;width:auto!important;max-height:calc(100vh - 150px)!important;z-index:1550!important}}</style>' +
      '<div style="padding:10px 14px;border-bottom:1px solid #f1f5f9;display:flex;justify-content:space-between;align-items:center"><b style="font-size:13px">📬 اقدام‌های باز</b>' +
      '<button class="bt bt-o" style="padding:3px 9px;font-size:11px" onclick="goPanelByName(\'cart\');toggleInbox()">کارتابل ↗</button></div>' +
      '<div id="inboxList"></div></div>');
    document.addEventListener('click', function (e) {
      var p = document.getElementById('inboxPanel');
      if (p && p.style.display !== 'none' && !wrap.contains(e.target)) p.style.display = 'none';
    });
    if (typeof updateInboxBadge === 'function') updateInboxBadge();
  }

  function boot() {
    var s = curSession();
    if (!s.user) return;
    var token = '';
    try { token = (typeof ptfAuthToken === 'function' ? ptfAuthToken() : '') || ''; } catch (e) {}
    if (!token) {
      try { if (typeof ptfToast === 'function') ptfToast('توکن سرور وجود ندارد؛ صندوق پیام سرور تا ورود مجدد غیرفعال است.', 'warn'); } catch (eT) {}
      return;
    }
    injectInboxUI();
    updateInboxBadge();
    syncServerInbox();
    try { sweepDuplicateReminderNotifs(); } catch (eSweep) {} /* v34.8.17: پاکسازی کارت‌های تکراری قبل از فیکس */
    checkDueReminders();
    updateInboxBadge();
    /* v34.38.24 (NOTIF-FRESH): سیاست سنی در بوت — کارتابل تازه بماند. با همان
       STALE-BOOT-GUARD: پیش از قطع‌شدنِ snapshot، روی کش کهنه prune/upsert اجرا
       نمی‌شود (احیای کارتِ حذف‌شدهٔ سرور). notify() هم در هر شلیک prune می‌کند.
       عمدی پس از جارو/سازنده‌ها: ترتیبِ «جارو → checkDueReminders» قراردادِ
       تستر۵۲۱ (v34.8.34 CARTABLE-LOOP) است. */
    try {
      if (typeof window.ptfPruneStaleNotifs === 'function' &&
          (typeof window.ptfSyncPullNow !== 'function' || window._ptfSyncBootstrapped)) window.ptfPruneStaleNotifs();
    } catch (ePruneBoot) {}
    if (!window._ptfPollT) {
      // v33.0.1: no unauthenticated 401 polling loops.
      window._ptfPolling = false;
      window._ptfPollT = setInterval(function() {
        try { if (!(typeof ptfAuthToken === 'function' ? ptfAuthToken() : '')) return; } catch (eTk) { return; }
        if (window._ptfPolling) return;
        window._ptfPolling = true;
        try {
          var eventRequest = pollEvents();
          if (eventRequest && typeof eventRequest.then === 'function') eventRequest.then(function () { window._ptfPolling = false; }, function () { window._ptfPolling = false; });
          else window._ptfPolling = false;
        } catch (eEventPoll) { window._ptfPolling = false; }
      }, 8000);
      window._ptfSyncing = false;
      window._ptfSyncT = setInterval(function () {
        try { if (!(typeof ptfAuthToken === 'function' ? ptfAuthToken() : '')) return; } catch (eTk2) { return; }
        if (window._ptfSyncing) return;
        window._ptfSyncing = true;
        try {
          var inboxRequest = syncServerInbox();
          if (inboxRequest && typeof inboxRequest.then === 'function') inboxRequest.then(function () { window._ptfSyncing = false; }, function () { window._ptfSyncing = false; });
          else window._ptfSyncing = false;
        } catch (eInboxPoll) { window._ptfSyncing = false; }
      }, 45000);
    }
  }

  var tries = 0;
  var bt = setInterval(function () {
    tries++;
    var crmVisible = document.getElementById('crmL') && document.getElementById('crmL').style.display !== 'none';
    if (crmVisible) { boot(); clearInterval(bt); }
    if (tries > 60) clearInterval(bt);
  }, 300);
  var _showCrm2 = window.showCrm;
  if (_showCrm2) {
    window.showCrm = function () {
      _showCrm2();
      setTimeout(boot, 700);
    };
  }
})();
