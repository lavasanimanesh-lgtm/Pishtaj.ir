/* =====================================================================
   PTF CRM — mail.js — v34.39.85 (MAIL-PANEL)
   پنل «📥 ایمیل شرکت»: دیدن و فرستادن ایمیل شرکت مستقیم داخل CRM،
   به‌جای ست‌کردن ایمیل روی Outlook هر سیستم.
   - فرانت فقط با api/mail.php حرف می‌زند؛ رمز صندوق هرگز به مرورگر نمی‌آید.
   - اتصال واقعی IMAP/SMTP سمت سرور است (mail.php روی سوکت امن).
   - دسترسی سمت سرور با نقش کاربر کنترل می‌شود (mail-config.php → roles)؛
     دکمه منو برای نقش‌های غیرمجاز توسط این ماژول پنهان می‌شود.
   تنظیمات: api/mail-config.sample.php → mail-config.php (خارج از webroot)
   راهنما: CRM-MAIL-PANEL-SETUP-FA.md

   v34.39.85 (MAIL-PAGE-10 + MAIL-TO-RFQ — دستور کارفرما):
     ① فهرست ایمیل فقط ۱۰ ایمیل در هر صفحه نشان داده می‌شود و بقیه با
        «صفحه‌شماره» در پایین فهرست در دسترس‌اند (قبلاً ۳۰ تایی و فقط
        دو دکمهٔ جدیدتر/قدیمی‌تر بود). عدد صفحه فقط سمت مرورگر است؛
        api/mail.php از قبل limit را ۱..۵۰ می‌پذیرد.
     ② دکمهٔ «📋 ثبت درخواست از این ایمیل» در خوانندهٔ ایمیل: با انتخاب
        کاربر، یک رکورد واقعی در ptf_crm_rfqs ساخته می‌شود (شمارهٔ رسمی
        از سرور، مشتری/مخاطب/موضوع/متن/مهلت) و پیوست‌های انتخابیِ همان
        ایمیل، بدون تغییر سرور، به فضای ابری (rfqatt) آپلود و با فرمان
        rfq_attachment_add روی همان درخواست ثبت می‌شوند.
   ===================================================================== */
(function () {
  'use strict';
  var API = '../api/mail.php';
  var _accounts = [];
  var _account = '';
  var _folders = [];
  var _folder = 'INBOX';
  var _folderLabel = 'صندوق دریافت';
  var _msgs = [];
  var _total = 0;
  var _offset = 0;
  /* v34.39.85 (MAIL-PAGE-10): اندازهٔ صفحه = ۱۰ ایمیل (دستور کارفرما: «فقط ۱۰ ایمیل
     اخیر در فهرست، بقیه در صفحات دیگر»). سمت سرور سقف ۵۰ است و offset را می‌پذیرد،
     پس این تنها تغییر لازم برای صفحه‌بندی است. */
  var _pageSize = 10;
  var _limit = _pageSize;
  var _q = '';
  var _selUid = 0;
  var _selMsg = null;
  var _configured = false;
  var _statusState = '';
  var _statusDetail = '';
  var _serverAllowed = false; /* نتیجهٔ پروب status برای نقش‌های غیرارشد */

  /* ═══ v34.39.85 (MAIL-TO-RFQ): پیوند «ایمیل → درخواست» ═══
     هر تبدیل با کلید account|folder|uid در localStorage همین دستگاه ذخیره می‌شود تا
     در فهرست و خوانندهٔ ایمیل نشان «↳ درخواست RFQ-…» ظاهر شود و کاربر بداند این
     ایمیل قبلاً به درخواست تبدیل شده است (از تبدیل دوباره جلوگیری نمی‌کنیم؛ فقط
     هشدار می‌دهیم). سقف ۳۰۰ ردیف نگه داشته می‌شود. */
  var MAIL_RFQ_LINKS_KEY = 'ptf_mail_rfq_links';
  function mailLinksRead() {
    /* T0-1: خواندن/نوشتن فقط از لایهٔ داده (getData/setData) — دسترسی مستقیم به
       localStorage بیرون از لایهٔ داده ممنوع است (arch-guard A10). */
    try {
      var a = (typeof getData === 'function') ? getData(MAIL_RFQ_LINKS_KEY) : [];
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function mailLinkKey(uid) {
    return String(_account || '') + '|' + String(_folder || '') + '|' + String(uid || '');
  }
  function mailRfqLinkFor(uid) {
    if (!uid) return null;
    var k = mailLinkKey(uid);
    var hit = mailLinksRead().filter(function (x) { return x && x.k === k; })[0];
    return hit || null;
  }
  function mailRfqLinkAdd(cd, msg) {
    if (!cd) return;
    try {
      var list = mailLinksRead().filter(function (x) { return x && x.k !== mailLinkKey(msg && msg.uid); });
      list.unshift({
        k: mailLinkKey(msg && msg.uid),
        cd: String(cd),
        account: _account || '',
        folder: _folder || '',
        uid: (msg && msg.uid) || 0,
        msgId: (msg && msg.messageId) || '',
        subject: (msg && msg.subject) || '',
        from: (msg && (msg.fromAddr || msg.from)) || '',
        at: (typeof faDateTime === 'function') ? faDateTime() : new Date().toISOString(),
        by: (function () { try { return (typeof curSession === 'function' && curSession() && curSession().name) || ''; } catch (e) { return ''; } })()
      });
      if (typeof setData === 'function') setData(MAIL_RFQ_LINKS_KEY, list.slice(0, 300));
    } catch (e) {}
  }

  function esc(s) {
    if (typeof escP === 'function') return escP(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function canMailLocal() {
    try {
      var r = (typeof curRole === 'function') ? curRole() : '';
      return ['admin', 'chairman', 'ceo', 'commercial'].indexOf(r) > -1;
    } catch (e) { return false; }
  }
  function authHeaders() {
    var h = {};
    try {
      h['X-CRM-Role'] = (typeof curRole === 'function') ? curRole() : '';
      var t = (typeof ptfAuthToken === 'function') ? ptfAuthToken() : '';
      if (t) h['X-CRM-Token'] = t;
    } catch (e) {}
    return h;
  }
  /* v34.39.83: اگر سرور پاسخ JSON نداد (۵۰۰ واقعی، تایم‌اوت، صفحهٔ خطای هاست)،
     متن/کد واقعی را نشان بده تا علت قابل تشخیص باشد — نه پیام عمومی ثابت. */
  function mailRawError(status, text) {
    var snippet = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    return {
      ok: false,
      error: 'پاسخ سرور خوانا نبود (HTTP ' + faNum(status || 0) + ')' +
        (snippet ? ' — متن دریافتی از سرور: «' + snippet + '»' : '') +
        ' اگر این خطا تکرار شد، همین متن و ساعت آن را به ادمین بدهید تا لاگ خطای هاست (api/mail.php) بررسی شود.'
    };
  }
  function api(action, data, cb) {
    var opt = { method: 'POST', headers: authHeaders() };
    var fd = new FormData();
    fd.append('account', _account || '');
    if (data) Object.keys(data).forEach(function (k) { fd.append(k, data[k]); });
    opt.body = fd;
    fetch(API + '?action=' + action, opt)
      .then(function (r) {
        var status = (r && r.status) || 0;
        if (r && typeof r.text === 'function') {
          return r.text().then(function (t) {
            var d = null;
            try { d = JSON.parse(String(t || '')); } catch (e) {}
            if (d && typeof d === 'object') {
              /* v34.39.83: جزئیات خطای سرور (mail_fatal: فایل:خط stage=…) هم نشان داده شود */
              if (d.ok === false && d.detail) d.error = (d.error || 'خطا') + ' [' + d.detail + ']';
              return d;
            }
            return mailRawError(status, t);
          });
        }
        return r.json().catch(function () { return mailRawError(status, ''); });
      })
      .then(function (d) { if (d) cb(d); })
      .catch(function () {
        cb({ ok: false, error: 'ارتباط با سرور برقرار نشد (شبکه یا تایم‌اوت). چند لحظه بعد دوباره تلاش کنید؛ اگر ادامه داشت، از ادمین بخواهید اتصال و لاگ خطای هاست را بررسی کند.' });
      });
  }
  function faNum(n) {
    try { return Number(n || 0).toLocaleString('fa-IR'); } catch (e) { return String(n); }
  }
  function fmtDateTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try {
      if (typeof faDateTime === 'function') return faDateTime(d);
    } catch (e) {}
    try { return d.toLocaleString('fa-IR'); } catch (e2) { return d.toLocaleString(); }
  }
  function fmtSize(bytes) {
    if (bytes == null) return '';
    if (bytes < 1024) return faNum(bytes) + ' بایت';
    if (bytes < 1024 * 1024) return faNum(Math.round(bytes / 1024)) + ' کیلوبایت';
    return (Math.round(bytes / 1024) / 1024).toLocaleString('fa-IR', { maximumFractionDigits: 1 }) + ' مگابایت';
  }
  function toast(msg, kind) {
    try {
      if (typeof ptfToast === 'function') { ptfToast(msg, kind || 'ok'); return; }
    } catch (e) {}
    if (kind === 'error') alert('⚠️ ' + msg);
  }
  function box(id) { return document.getElementById(id); }
  function setHtml(id, html) { var el = box(id); if (el) el.innerHTML = html; }
  function updateMailBadge(n) {
    var b = box('mailBadge');
    if (!b) return;
    if (n > 0) { b.textContent = faNum(n); b.style.display = ''; }
    else b.style.display = 'none';
  }
  function folderIcon(sp) {
    return { inbox: '📥', sent: '📤', drafts: '📝', trash: '🗑️', spam: '🚫', archive: '🗄️' }[sp] || '📁';
  }
  /* v34.39.83: نام نمایشی فارسی پوشه‌ها (نام واقعی IMAP برای سرور دست نخورده می‌ماند) */
  var FA_FOLDER_LABELS = {
    inbox: 'صندوق دریافت', sent: 'ارسال‌شده‌ها', drafts: 'پیش‌نویس‌ها',
    trash: 'زباله‌دان', spam: 'هرزنامه‌ها', archive: 'بایگانی'
  };
  function folderFaLabel(f) {
    if (f && FA_FOLDER_LABELS[f.special]) return FA_FOLDER_LABELS[f.special];
    return (f && f.label) || '';
  }

  /* ============ پوسته پنل ============ */
  window.buildMailPanel = function () {
    var accSel = '<select id="mailAcc" onchange="mailAccountChanged(this.value)" style="padding:7px 10px;border:1px solid var(--brd);border-radius:9px;font-family:inherit;font-size:12.5px;max-width:260px"></select>';
    return '<div id="mailWrap">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' +
      '<button class="bt" onclick="mailComposeNew()">✉️ ایمیل جدید</button>' +
      accSel +
      '<span style="display:flex;gap:6px;align-items:center;flex:1;min-width:210px;max-width:380px">' +
      '<input id="mailQ" type="search" placeholder="جستجو در ایمیل‌ها (فرستنده، عنوان، متن)…" style="flex:1;padding:8px 11px;border:1px solid var(--brd);border-radius:9px;font-family:inherit;font-size:12.5px" onkeydown="if(event.key===\'Enter\')mailDoSearch()">' +
      '<button class="bt bt-o" onclick="mailDoSearch()">🔍 جستجو</button></span>' +
      '<button class="bt bt-o" onclick="mailRefresh()">🔄 بروزرسانی</button>' +
      '<button class="bt bt-o" onclick="mailSelftest(this)">🧪 آزمون اتصال</button>' +
      '<button class="bt bt-o" onclick="mailOpenSignatures()">✍️ امضاهای من</button>' +
      '</div>' +
      '<div id="mailStatusBox"></div>' +
      '<div id="mailBodyWrap" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-start">' +
      '<div id="mailFolders" style="flex:0 0 205px;min-width:170px;background:#fff;border:1px solid var(--brd);border-radius:14px;padding:8px"></div>' +
      '<div style="flex:1;min-width:300px">' +
      '<div id="mailListBox" style="background:#fff;border:1px solid var(--brd);border-radius:14px;padding:6px 12px"><div style="color:#94a3b8;font-size:12.5px;padding:16px 4px">در حال بارگذاری…</div></div>' +
      '<div id="mailPager"></div>' +
      '<div id="mailReaderBox" style="margin-top:10px"></div>' +
      '</div></div></div>';
  };

  function setupBox() {
    var broken = (_statusState === 'syntax' || _statusState === 'not_array');
    return '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:14px 16px;color:#92400e;font-size:12.5px;line-height:2">' +
      '<b>⚙️ اتصال صندوق ایمیل شرکت هنوز تنظیم نشده است</b>' +
      (broken ? '<br>⛔ فایل تنظیمات روی سرور خراب/نامعتبر تشخیص داده شد' + (_statusDetail ? ' (' + esc(_statusDetail) + ')' : '') + ' و برای پیدا شدن علت قرنطینه شد. فایل را از نو بسازید و با «php -l» آزمایش کنید.' : '') +
      '<br>برای فعال‌سازی (فقط یک‌بار، ~۵ دقیقه، توسط ادمین):' +
      '<ol style="margin:4px 0 0 18px;padding:0">' +
      '<li>فایل <code>api/mail-config.sample.php</code> را روی سرور با نام <code>mail-config.php</code> کپی و اطلاعات صندوق شرکت را در آن وارد کنید.</li>' +
      '<li>فایل نهایی را <b>خارج از public_html</b> بگذارید (همان‌جایی که sms-config.php هست) — رمز ایمیل هرگز نباید داخل پوشه سایت یا در گیت باشد.</li>' +
      '<li>روی هاست با «<code>php -l mail-config.php</code>» سلامت فایل را چک کنید.</li>' +
      '<li>همین‌جا دکمه «🧪 آزمون اتصال» را بزنید؛ تا سبز نشد، ایمیل‌ها لود نمی‌شوند.</li>' +
      '</ol>' +
      '<div style="margin-top:8px;background:#fff;border:1px solid #fde68a;border-radius:10px;padding:8px 12px;color:#78350f">' +
      '<b>تنظیمات آماده هر سرویس ایمیل:</b><br>' +
      '🔸 ایمیل روی هاست سی‌پنل: میزبان <code>mail.pishtaj.ir</code> — دریافت 993/ssl و ارسال 465/ssl<br>' +
      '🔸 Google Workspace: میزبان <code>imap.gmail.com</code> و ارسال <code>smtp.gmail.com</code> (465/ssl) — رمز باید «رمز برنامه (App Password)» باشد، نه رمز معمولی گوگل<br>' +
      '🔸 Microsoft 365: میزبان <code>outlook.office365.com</code> (993/ssl) و ارسال <code>smtp.office365.com</code> (587/tls) — اگر Basic Auth تننت بسته باشد خطای ورود می‌دهد (راه‌حل در راهنما)' +
      '</div>' +
      '<div style="margin-top:6px;color:#64748b">راهنمای کامل گام‌به‌گام: <code>CRM-MAIL-PANEL-SETUP-FA.md</code> — نیازی به پسوند imap در PHP هاست نیست؛ فقط openssl لازم است.</div>' +
      '</div>';
  }

  /* ============ رندر اصلی ============ */
  window.renderMailPanel = function () {
    setHtml('mailListBox', '<div style="color:#94a3b8;font-size:12.5px;padding:16px 4px">در حال بررسی تنظیمات ایمیل…</div>');
    api('status', null, function (d) {
      if (!d.ok) {
        _configured = false;
        setHtml('mailStatusBox', '<div style="background:#fefbeb;border:1px solid #fde68a;border-radius:12px;padding:12px 14px;font-size:12.5px;color:#92400e">⚠️ ' + esc(d.error || 'خطا') + '</div>');
        setHtml('mailListBox', '<div style="color:#94a3b8;font-size:12.5px;padding:16px 4px">—</div>');
        return;
      }
      _serverAllowed = true;
      _accounts = d.accounts || [];
      _configured = !!d.configured;
      _statusState = d.state || '';
      _statusDetail = d.detail || '';
      var sel = box('mailAcc');
      if (sel) {
        sel.innerHTML = _accounts.map(function (a) {
          return '<option value="' + esc(a.id) + '"' + (a.id === _account ? ' selected' : '') + '>' + esc(a.label) + '</option>';
        }).join('');
        sel.style.display = _accounts.length > 1 ? '' : 'none';
      }
      if (!_account && _accounts.length) _account = _accounts[0].id;
      if (!_configured) {
        setHtml('mailStatusBox', setupBox());
        var w = box('mailBodyWrap'); if (w) w.style.display = 'none';
        setHtml('mailPager', '');
        return;
      }
      var wb = box('mailBodyWrap'); if (wb) wb.style.display = '';
      setHtml('mailStatusBox', '<div style="background:#ecfdf5;border:1px solid #10b981;border-radius:12px;padding:8px 14px;font-size:12px;color:#065f46">✅ صندوق ایمیل شرکت متصل است' + (_accounts.length ? ' — حساب فعال: <b>' + esc((_accounts.filter(function (x) { return x.id === _account; })[0] || _accounts[0]).label) + '</b>' : '') + '<span style="color:#64748b"> (ایمیل‌ها مستقیم از سرور شرکت خوانده می‌شوند؛ روی Outlook هر سیستم ست نشده‌اند.)</span></div>');
      loadFolders(function () { loadList(true); });
    });
  };

  function loadFolders(cb) {
    api('folders', null, function (d) {
      if (!d.ok) {
        setHtml('mailStatusBox', '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:10px 14px;font-size:12.5px;color:#991b1b">⚠️ ' + esc(d.error || 'خطا در خواندن پوشه‌ها') + '</div>');
        if (cb) cb();
        return;
      }
      _folders = d.folders || [];
      var unseenTotal = 0;
      _folders.forEach(function (f) { if (f.special === 'inbox') unseenTotal += (f.unseen || 0); });
      updateMailBadge(unseenTotal);
      setHtml('mailFolders', '<div style="font-size:11px;color:#94a3b8;font-weight:800;padding:4px 6px 8px">پوشه‌های ایمیل</div>' +
        _folders.map(function (f, i) {
          var act = (f.name === _folder);
          var cnt = (f.messages != null) ? '<span style="margin-right:auto;font-size:10.5px;color:#94a3b8">' + faNum(f.messages) + '</span>' : '';
          var un = (f.unseen > 0) ? '<span style="background:#ef4b1a;color:#fff;font-size:10px;font-weight:800;border-radius:999px;padding:1px 7px">' + faNum(f.unseen) + '</span>' : '';
          return '<button type="button" onclick="mailOpenFolderIdx(' + i + ')" style="display:flex;align-items:center;gap:7px;width:100%;text-align:right;padding:8px 10px;border:none;border-radius:10px;cursor:pointer;font-family:inherit;font-size:12.5px;font-weight:' + (act ? '800' : '600') + ';color:' + (act ? '#c2410c' : '#334155') + ';background:' + (act ? 'linear-gradient(135deg,rgba(239,75,26,.12),rgba(247,148,0,.06))' : 'transparent') + '">' +
            '<span>' + folderIcon(f.special) + '</span><span>' + esc(folderFaLabel(f)) + '</span>' + un + cnt + '</button>';
        }).join('') || '<div style="color:#94a3b8;font-size:12px;padding:8px">پوشه‌ای پیدا نشد</div>');
      if (cb) cb();
    });
  }

  /* v34.39.85 (MAIL-PAGE-10): شمارهٔ صفحه‌های فهرست.
     قاعده: همیشه صفحهٔ اول و آخر + دو صفحهٔ اطراف صفحهٔ جاری، و «…» برای فاصله.
     خروجی HTML آمادهٔ درج در نوار پایین فهرست است. */
  function mailPageCount(totalOverride) {
    var t = (totalOverride == null) ? _total : totalOverride;
    return Math.max(1, Math.ceil((t || 0) / _limit));
  }
  function mailPageButtonsHtml(totalOverride, offsetOverride) {
    var pages = mailPageCount(totalOverride);
    if (pages <= 1) return '';
    var cur = Math.floor(((offsetOverride == null) ? _offset : offsetOverride) / _limit) + 1;
    var list = [], seen = {};
    function add(p) { if (p >= 1 && p <= pages && !seen[p]) { seen[p] = 1; list.push(p); } }
    add(1); add(pages);
    for (var d = -2; d <= 2; d++) add(cur + d);
    list.sort(function (a, b) { return a - b; });
    var h = '', prev = 0;
    list.forEach(function (p) {
      if (prev && p - prev > 1) h += '<span style="color:#cbd5e1;padding:0 2px">…</span>';
      h += (p === cur)
        ? '<button class="bt" type="button" style="font-size:11.5px;min-width:32px;padding:5px 8px;background:linear-gradient(135deg,#ef4b1a,#f79400);color:#fff;cursor:default" aria-current="page" disabled>' + faNum(p) + '</button>'
        : '<button class="bt bt-o" type="button" style="font-size:11.5px;min-width:32px;padding:5px 8px" onclick="mailGoPage(' + p + ')">' + faNum(p) + '</button>';
      prev = p;
    });
    return h;
  }

  function renderList() {
    /* یک بار خواندن پیوندها برای همهٔ ردیف‌ها (getData هر ردیف، هزینهٔ بی‌مورد است) */
    var _linkMap = {};
    mailLinksRead().forEach(function (x) { if (x && x.k) _linkMap[x.k] = x; });
    if (!_msgs.length) {
      setHtml('mailListBox', '<div style="color:#64748b;font-size:12.5px;padding:18px 6px;text-align:center">📭' + (_q ? ' ایمیلی با این جستجو پیدا نشد.' : ' این پوشه خالی است.') + '</div>');
    } else {
      setHtml('mailListBox', _msgs.map(function (m) {
        var sel = (m.uid === _selUid);
        /* v34.39.85: نشان «تبدیل‌شده به درخواست» روی ردیف فهرست */
        var lnk = _linkMap[mailLinkKey(m.uid)] || null;
        return '<div onclick="mailOpenUid(' + m.uid + ')" style="display:flex;gap:10px;align-items:flex-start;padding:10px 8px;border-bottom:1px solid var(--brd);cursor:pointer;border-radius:8px;background:' + (sel ? '#fff7ed' : 'transparent') + '" onmouseover="this.style.background=\'#f8fafc\'" onmouseout="this.style.background=\'' + (sel ? '#fff7ed' : 'transparent') + '\'">' +
          '<span style="flex:0 0 auto;margin-top:3px;width:9px;height:9px;border-radius:50%;background:' + (m.seen ? '#e2e8f0' : '#ef4b1a') + '" title="' + (m.seen ? 'خوانده‌شده' : 'خوانده‌نشده') + '"></span>' +
          '<span style="flex:1;min-width:0">' +
          '<span style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><b style="font-size:12.5px;color:#0f172a;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(m.from || m.fromAddr || '—') + '</b>' +
          '<span style="font-size:12px;' + (m.seen ? 'color:#64748b' : 'color:#0f172a;font-weight:800') + '">' + esc(m.subject || '(بدون عنوان)') + '</span></span>' +
          '<span style="display:block;font-size:11px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(m.to || '') + '</span>' +
          (lnk ? '<span style="display:inline-block;margin-top:3px;font-size:10.5px;font-weight:800;color:#0e7490;background:#ecfeff;border:1px solid #a5f3fc;border-radius:999px;padding:1px 8px">↳ درخواست ' + esc(lnk.cd) + '</span>' : '') +
          '</span>' +
          '<span style="flex:0 0 auto;text-align:left"><span style="display:block;font-size:11px;color:#94a3b8;white-space:nowrap">' + esc(fmtDateTime(m.date)) + '</span>' +
          (m.size != null ? '<span style="display:block;font-size:10.5px;color:#cbd5e1">' + esc(fmtSize(m.size)) + '</span>' : '') + '</span></div>';
      }).join(''));
    }
    var from = _total ? (_offset + 1) : 0;
    var to = Math.min(_offset + _limit, _total);
    var pages = mailPageCount();
    var curPage = Math.floor(_offset / _limit) + 1;
    var atStart = _offset <= 0;
    var atEnd = (_offset + _limit) >= _total;
    setHtml('mailPager',
      '<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:8px;flex-wrap:wrap">' +
      '<span style="font-size:12px;color:#64748b">' + esc(_folderLabel) + (_q ? ' — نتایج جستجو' : '') + ': ' + faNum(from) + ' تا ' + faNum(to) + ' از ' + faNum(_total) + ' ایمیل' +
      (pages > 1 ? ' — صفحهٔ ' + faNum(curPage) + ' از ' + faNum(pages) : '') + '</span>' +
      '<span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
      '<button class="bt bt-o" type="button" style="font-size:11.5px' + (atStart ? ';opacity:.45' : '') + '" ' + (atStart ? 'disabled' : 'onclick="mailPage(-1)"') + '>← جدیدترها</button>' +
      (pages > 1 ? '<span style="display:flex;gap:4px;align-items:center">' + mailPageButtonsHtml() + '</span>' : '') +
      '<button class="bt bt-o" type="button" style="font-size:11.5px' + (atEnd ? ';opacity:.45' : '') + '" ' + (atEnd ? 'disabled' : 'onclick="mailPage(1)"') + '>قدیمی‌ترها ←</button>' +
      '</span></div>');
  }

  function loadList(reset) {
    if (reset) _offset = 0;
    setHtml('mailListBox', '<div style="color:#94a3b8;font-size:12.5px;padding:16px 4px">در حال خواندن ایمیل‌ها…</div>');
    api('list', { folder: _folder, offset: _offset, limit: _limit, q: _q }, function (d) {
      if (!d.ok) {
        setHtml('mailListBox', '<div style="color:#b91c1c;font-size:12.5px;padding:14px 6px">⚠️ ' + esc(d.error || 'خطا در خواندن فهرست ایمیل‌ها') + '</div>');
        setHtml('mailPager', '');
        return;
      }
      _msgs = d.messages || [];
      _total = d.total || 0;
      renderList();
    });
  }

  /* ============ خواندن یک ایمیل ============ */
  window.mailOpenUid = function (uid) {
    _selUid = uid;
    renderList();
    setHtml('mailReaderBox', '<div style="background:#fff;border:1px solid var(--brd);border-radius:14px;padding:16px;color:#94a3b8;font-size:12.5px">در حال بازکردن ایمیل…</div>');
    api('read', { folder: _folder, uid: uid, markSeen: '1' }, function (d) {
      if (!d.ok) {
        setHtml('mailReaderBox', '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:14px;padding:14px;font-size:12.5px;color:#991b1b">⚠️ ' + esc(d.error || 'خطا در بازکردن ایمیل') + '</div>');
        return;
      }
      _selMsg = d;
      var atts = (d.attachments || []).map(function (a) {
        return '<button type="button" class="bt bt-o" style="font-size:11.5px" onclick="mailDownloadAttachment(' + a.i + ')">📎 ' + esc(a.name) + ' <small style="color:#94a3b8">(' + esc(fmtSize(a.size)) + ')</small></button>';
      }).join(' ');
      var bodyHtml = d.bodyHtml
        ? '<iframe id="mailBodyFrame" sandbox="" style="width:100%;height:400px;border:1px solid var(--brd);border-radius:10px;background:#fff" title="متن ایمیل"></iframe>'
        : '<pre style="white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:13px;line-height:1.9;margin:0">' + esc(d.bodyText || '(متن خالی)') + '</pre>';
      setHtml('mailReaderBox',
        '<div style="background:#fff;border:1px solid var(--brd);border-radius:14px;padding:14px 16px">' +
        '<h4 style="margin:0 0 8px;font-size:14.5px;color:#0f172a">' + esc(d.subject || '(بدون عنوان)') + '</h4>' +
        '<div style="font-size:12px;color:#475569;line-height:2;border-bottom:1px solid var(--brd);padding-bottom:8px;margin-bottom:10px">' +
        'از: <b>' + esc(d.from || d.fromAddr) + '</b>' + (d.fromAddr && d.from !== d.fromAddr ? ' <span dir="ltr" style="color:#94a3b8">&lt;' + esc(d.fromAddr) + '&gt;</span>' : '') + '<br>' +
        'به: ' + esc(d.to || '—') + (d.cc ? '<br>رونوشت: ' + esc(d.cc) : '') + '<br>' +
        'تاریخ: ' + esc(fmtDateTime(d.date)) + '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' +
        '<button class="bt" style="font-size:12px" onclick="mailReply()">↩️ پاسخ</button>' +
        '<button class="bt bt-o" style="font-size:12px" onclick="mailForward()">➡️ فوروارد</button>' +
        '<button class="bt bt-o" style="font-size:12px" onclick="mailToggleSeen(false)">✉️ خوانده‌نشده کن</button>' +
        '<button class="bt bt-o" style="font-size:12px;color:#dc2626" onclick="mailDeleteCurrent()">🗑️ حذف (زباله‌دان)</button>' +
        '</div>' +
        /* v34.39.85 (MAIL-TO-RFQ): دو مسیر — ساخت درخواست جدید از این ایمیل، یا
           افزودن پیوست‌های همین ایمیل به یک درخواست ثبت‌شده. */
        (mailBtnAllowed()
          ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;border-top:1px dashed var(--brd);padding-top:9px">' +
            '<button class="bt" style="font-size:12px;background:#0e7490;color:#fff" onclick="mailConvertToRfq()">📋 ثبت درخواست از این ایمیل</button>' +
            '<button class="bt bt-o" style="font-size:12px" onclick="mailAttachToExistingRfq()">📎 افزودن پیوست‌های ایمیل به یک درخواست</button>' +
            (mailRfqLinkFor(d.uid)
              ? '<span style="align-self:center;font-size:11.5px;font-weight:800;color:#0e7490;background:#ecfeff;border:1px solid #a5f3fc;border-radius:999px;padding:3px 10px">↳ قبلاً به درخواست ' + esc(mailRfqLinkFor(d.uid).cd) + ' تبدیل شده</span>' +
                '<button class="bt bt-o" style="font-size:11.5px;color:#7c3aed;border-color:#ddd6fe" onclick="mailRfqOpenItems(\'' + (typeof ptfOnClickArg === 'function' ? ptfOnClickArg(mailRfqLinkFor(d.uid).cd) : String(mailRfqLinkFor(d.uid).cd).replace(/[^A-Za-z0-9_-]/g, '')) + '\')">✏️ اقلام/ویرایش</button>'
              : '') +
            '</div>'
          : '') +
        (atts ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' + atts + '</div>' : '') +
        bodyHtml +
        '</div>');
      if (d.bodyHtml) {
        var ifr = box('mailBodyFrame');
        if (ifr) {
          ifr.srcdoc = '<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>body{font-family:Vazirmatn,Tahoma,sans-serif;font-size:13px;line-height:1.9;color:#1e293b;margin:12px}img{max-width:100%;height:auto}a{color:#2563eb}table{border-collapse:collapse}td,th{padding:2px 6px}</style></head><body>' + d.bodyHtml + '</body></html>';
        }
      }
      /* وضعیت خوانده‌شدن در فهرست و بج */
      _msgs.forEach(function (m) { if (m.uid === d.uid) m.seen = true; });
      renderList();
      loadFolders(null);
    });
  };

  window.mailDownloadAttachment = function (idx) {
    var m = _selMsg;
    if (!m) return;
    var att = (m.attachments || [])[idx];
    toast('در حال دریافت ضمیمه…', 'info');
    var fd = new FormData();
    fd.append('account', _account || '');
    fd.append('folder', _folder);
    fd.append('uid', String(m.uid));
    fd.append('idx', String(idx));
    fetch(API + '?action=attachment', { method: 'POST', headers: authHeaders(), body: fd })
      .then(function (r) {
        var ct = r.headers.get('Content-Type') || '';
        if (ct.indexOf('application/json') > -1) {
          return r.json().then(function (d) { throw new Error(d.error || 'خطا در دریافت ضمیمه'); });
        }
        return r.blob();
      })
      .then(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = att ? att.name : 'attachment';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      })
      .catch(function (e) { toast(e.message || 'خطا در دریافت ضمیمه', 'error'); });
  };

  /* ═══════════════════════════════════════════════════════════════════
     v34.39.85 (MAIL-TO-RFQ) — «ثبت درخواست از ایمیل» + انتقال پیوست‌ها
     ───────────────────────────────────────────────────────────────────
     چرا این‌طور پیاده شد (بدون هیچ تغییر در سرور):
       ① رکورد درخواست با همان قرارداد «ثبت درخواست جدید» ساخته می‌شود
          (cd از genCode('RFQ') = شمارندهٔ سرور، گارد TMP-RFQ، ضد تکرار US-174،
          ذخیره از مسیر ptfEntitySaveCollection = همان مسیری که تایید استعلام
          سایت استفاده می‌کند تا «ثبت شد ولی نیست» رخ ندهد).
       ② پیوست‌ها با همان زنجیرهٔ «مدیریت ضمائم درخواست» منتقل می‌شوند:
          action=attachment (بایت خام) → File → uploadFile(…,'rfqatt') →
          rfq_attachment_add. سرور فقط پیشوند rfqatt/ را می‌خواهد؛ پس فرمت‌های
          رایج ایمیل (dwg/eml/msg/zip) هم بدون تغییر allow-list عبور می‌کنند —
          برخلاف مودال «درخواست جدید» که allow-list و سقف ۵MB برای PDF دارد.
       ③ هیچ فایلی قبل از ack سرور «ثبت‌شده» علامت نمی‌خورد و در صورت رد قطعی،
          فایل تازه از فضای ابری پاک می‌شود (فایل یتیم نمی‌ماند).
     ═══════════════════════════════════════════════════════════════════ */
  var MAIL_ATT_CATS = [
    { k: 'inq', lb: '📄 فایل استعلام' }, { k: 'ds', lb: '📑 دیتاشیت' },
    { k: 'img', lb: '🖼 عکس کالا' }, { k: 'dwg', lb: '📐 نقشه' },
    { k: 'oth', lb: '📎 سایر مدارک' }
  ];
  var _mailConvDirty = false;   /* بعد از بستن مودال، خواننده تازه شود (نشان «تبدیل‌شده») */
  var _mailConvCtx = null;      /* { msg, atts, custs, attCat } */

  function mailRfqCats() {
    var cats = window.PTF_RFQ_CATS;
    if (Array.isArray(cats) && cats.length) return cats.slice();
    /* آینهٔ RFQ_CATS در bridge.js — فقط اگر آن ماژول بارگذاری نشده باشد */
    return ['پایپینگ', 'شیرآلات', 'برق', 'ابزار دقیق', 'پمپ و کمپرسور', 'گسکت و آب‌بندی', 'سایر'];
  }
  /* پیشوندهای پاسخ/ارجاع از موضوع ایمیل حذف می‌شوند تا موضوع درخواست تمیز باشد
     (و ضد تکرار US-174 با «Re: Re: …» بی‌دلیل گیر نکند). */
  function mailCleanSubject(s) {
    var out = String(s == null ? '' : s).trim();
    /* پیشوند پاسخ/ارجاع: Re/RE/Fwd/FW/AW/SV/TR و معادل‌های فارسی/چینی */
    var label = /^\s*(?:re|fwd?|fw|aw|sv|tr|答复|回复|پاسخ)\s*[:：]\s*/i;
    /* برچسب‌های شماره‌دار: [2] / [EXTERNAL] — چه پیش از پیشوند و چه پس از آن */
    var bracket = /^\s*\[[^\]]{1,16}\]\s*/;
    var guard = 0;
    while (guard++ < 12) {
      if (label.test(out)) { out = out.replace(label, ''); continue; }
      if (bracket.test(out)) { out = out.replace(bracket, ''); continue; }
      break;
    }
    return out.replace(/\s+/g, ' ').trim();
  }
  function mailFmtBig(n) { return fmtSize(n); }

  function mailAttachmentBlob(uid, idx) {
    var fd = new FormData();
    fd.append('account', _account || '');
    fd.append('folder', _folder);
    fd.append('uid', String(uid));
    fd.append('idx', String(idx));
    return fetch(API + '?action=attachment', { method: 'POST', headers: authHeaders(), body: fd })
      .then(function (r) {
        var ct = (r.headers && r.headers.get && r.headers.get('Content-Type')) || '';
        if (ct.indexOf('application/json') > -1) {
          return r.json().then(function (d) { throw new Error((d && d.error) || 'دریافت پیوست از سرور ایمیل ناموفق بود'); });
        }
        if (!r.ok) throw new Error('دریافت پیوست ناموفق بود (HTTP ' + r.status + ')');
        return r.blob();
      });
  }
  function mailUploadSafe(file, folder) {
    return new Promise(function (resolve) {
      if (typeof uploadFile !== 'function') { resolve({ ok: false, error: 'ماژول آپلود فضای ابری بارگذاری نشده است' }); return; }
      try {
        uploadFile(file, folder, function (res) { resolve(res || { ok: false, error: 'پاسخ آپلود خالی بود' }); });
      } catch (e) { resolve({ ok: false, error: (e && e.message) || 'خطای آپلود' }); }
    });
  }
  /* پاک‌سازی فایل تازه‌آپلودشده وقتی سرور فرمان پیوست را قطعاً رد کرد */
  function mailCloudDelete(key) {
    if (!key) return Promise.resolve();
    var url = (typeof STORAGE_API !== 'undefined' && STORAGE_API) ? STORAGE_API : '../api/storage.php';
    var h = (typeof ptfStorageAuthHeaders === 'function') ? ptfStorageAuthHeaders(true) : { 'Content-Type': 'application/json' };
    return fetch(url + '?action=delete_rfq_attachment', { method: 'POST', headers: h, body: JSON.stringify({ key: key }) })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (d) { if (!d || !d.ok) throw new Error((d && d.error) || 'پاک‌سازی ناموفق'); })
      .catch(function () { /* فایل یتیم — گزارش در خلاصهٔ پایانی */ });
  }
  function mailAttachCommand(rfqId, category, meta) {
    if (typeof window.ptfSalesDomainCommand !== 'function') return null;
    return window.ptfSalesDomainCommand('rfq_attachment_add', { rfqId: rfqId, category: category, file: meta }, {});
  }
  /* انتقال متوالی (یکی‌یکی) پیوست‌های ایمیل به یک درخواست.
     چرا متوالی: هر دانلود پیوست، کل ایمیل را از IMAP می‌خواند؛ موازی‌کردن
     روی صندوق‌های بزرگ، حافظه/تایم‌اوت هاست را می‌شکند. */
  function mailImportAttachments(list, rfqId, category, onStep) {
    var sum = { ok: 0, fail: 0, uncertain: 0, lines: [] };
    return new Promise(function (resolve) {
      if (!list || !list.length) { resolve(sum); return; }
      if (typeof window.ptfSalesDomainCommand !== 'function') {
        sum.fail = list.length;
        sum.lines.push('⛔ ماژول ثبت قطعی سرور بارگذاری نشده است؛ صفحه را بازخوانی کنید و دوباره تلاش کنید.');
        resolve(sum); return;
      }
      var i = 0;
      function step() {
        if (i >= list.length) { resolve(sum); return; }
        try { stepBody(); } catch (eStep) {
          sum.fail++;
          sum.lines.push('❌ ' + (list[i - 1] ? list[i - 1].name : 'پیوست') + ' — ' + ((eStep && eStep.message) || 'خطای غیرمنتظره'));
          step();
        }
      }
      function stepBody() {
        var a = list[i++];
        if (onStep) onStep(i, list.length, '⏳ دریافت «' + a.name + '» از سرور ایمیل…', 0);
        mailAttachmentBlob(a.uid, a.i)
          .then(function (blob) {
            var f = new File([blob], a.name, { type: a.mime || blob.type || 'application/octet-stream' });
            if (onStep) onStep(i, list.length, '⏳ بارگذاری «' + a.name + '» (' + mailFmtBig(f.size) + ')…', 10);
            return new Promise(function (res2) {
              if (typeof uploadFile !== 'function') { res2({ ok: false, error: 'ماژول آپلود در دسترس نیست' }); return; }
              uploadFile(f, 'rfqatt', function (res) { res2(res || { ok: false, error: 'آپلود نشد' }); },
                function (pct) { if (onStep) onStep(i, list.length, '⏳ بارگذاری «' + a.name + '» — ' + pct + '٪', pct); });
            });
          })
          .then(function (res) {
            if (!res || !res.ok || !res.key) {
              sum.fail++;
              sum.lines.push('❌ ' + a.name + ' — ' + ((res && res.error) || 'آپلود نشد'));
              step(); return;
            }
            var meta = {
              name: res.name || a.name, key: res.key, size: res.size,
              mode: res.mode || 'cloud', contentType: res.contentType || a.mime || '',
              t: (typeof faDateTime === 'function') ? faDateTime() : new Date().toISOString()
            };
            if (onStep) onStep(i, list.length, '⏳ ثبت «' + a.name + '» روی درخواست…', 95);
            mailAttachCommand(rfqId, category, meta).then(function (st) {
              var state = (st && st.state) || 'rejected';
              if (state === 'acked') {
                var dup = !!(st.response && st.response.result && st.response.result.duplicate);
                sum.ok++;
                sum.lines.push('✅ ' + a.name + (dup ? ' (از قبل روی همین درخواست بود)' : ''));
              } else if (state === 'uncertain') {
                sum.uncertain++;
                sum.lines.push('⚠️ ' + a.name + ' — نتیجهٔ ثبت نامشخص است؛ فایل پاک نشد. فهرست ضمائم درخواست را بازخوانی کنید.');
              } else {
                var er = st && st.error;
                sum.fail++;
                sum.lines.push('❌ ' + a.name + ' — ' + ((er && (er.message || er.error || er.detail)) || 'سرور ثبت پیوست را رد کرد'));
                mailCloudDelete(meta.key);
              }
              step();
            });
          })
          .catch(function (e) {
            sum.fail++;
            sum.lines.push('❌ ' + a.name + ' — ' + ((e && e.message) || 'خطا در خواندن پیوست'));
            step();
          });
      }
      step();
    });
  }

  /* ── پوستهٔ مودال (سبک، هم‌خوان با بقیهٔ پنل) ── */
  function mailModalOpen(innerHtml) {
    var old = box('mailRfqModal');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var ov = document.createElement('div');
    ov.id = 'mailRfqModal';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:3200;display:flex;align-items:center;justify-content:center;padding:14px';
    ov.onclick = function (e) { if (e.target === ov) window.mailRfqClose(); };
    ov.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:720px;width:100%;max-height:92vh;overflow:auto;padding:16px 18px;direction:rtl;box-shadow:0 24px 70px rgba(0,0,0,.3)" onclick="event.stopPropagation()">' +
      '<div id="mailRfqBody">' + innerHtml + '</div></div>';
    document.body.appendChild(ov);
    return ov;
  }
  window.mailRfqClose = function () {
    var ov = box('mailRfqModal');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    if (_mailConvDirty) {
      _mailConvDirty = false;
      if (_selUid) window.mailOpenUid(_selUid);
    }
  };
  function mailModalHeader(title, msg) {
    return '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px">' +
      '<b style="font-size:14.5px;color:#0f172a">' + title + '</b>' +
      '<button type="button" class="bt bt-o" style="font-size:11.5px;padding:4px 10px" onclick="mailRfqClose()">✕ بستن</button></div>' +
      '<div style="font-size:11.5px;color:#64748b;background:#f8fafc;border:1px solid var(--brd);border-radius:10px;padding:7px 10px;margin-bottom:10px;line-height:1.9">' +
      '📧 از: <b>' + esc(msg.from || msg.fromAddr || '—') + '</b>' +
      (msg.fromAddr && msg.from !== msg.fromAddr ? ' <span dir="ltr">&lt;' + esc(msg.fromAddr) + '&gt;</span>' : '') +
      '<br>موضوع: ' + esc(msg.subject || '(بدون عنوان)') + '<br>تاریخ: ' + esc(fmtDateTime(msg.date)) + '</div>';
  }
  function mailFieldCss() {
    return 'width:100%;padding:8px 10px;border:1px solid var(--brd);border-radius:9px;font-family:inherit;font-size:12.5px;box-sizing:border-box';
  }
  function mailLabel(text, hint) {
    return '<label style="display:block;font-size:12px;font-weight:800;color:#334155;margin:0 0 4px">' + text +
      (hint ? ' <span style="font-weight:600;color:#94a3b8;font-size:11px">' + hint + '</span>' : '') + '</label>';
  }
  function mailAttPickersHtml(msg, prefix) {
    var atts = mailAttachmentList(msg);
    if (!atts.length) {
      return '<div style="font-size:11.5px;color:#94a3b8;background:#f8fafc;border:1px dashed var(--brd);border-radius:10px;padding:8px 10px">این ایمیل پیوست قابل انتقانی ندارد (تصاویر inline امضا حساب نمی‌شوند).</div>';
    }
    return '<div style="max-height:150px;overflow:auto;border:1px solid var(--brd);border-radius:10px;padding:6px 8px;background:#fcfdff">' +
      atts.map(function (a, n) {
        return '<label style="display:flex;gap:7px;align-items:center;font-size:11.5px;color:#334155;padding:3px 0;cursor:pointer">' +
          '<input type="checkbox" id="' + prefix + 'Att_' + n + '" data-att="' + n + '" checked style="margin:0">' +
          '📎 ' + esc(a.name) + ' <span style="color:#94a3b8">(' + esc(mailFmtBig(a.size)) + ')</span>' +
          (a.mime ? ' <span dir="ltr" style="color:#cbd5e1;font-size:10.5px">' + esc(a.mime) + '</span>' : '') + '</label>';
      }).join('') + '</div>';
  }
  /* پیوست‌های قابل انتقال: inline (لوگو/امضای داخل متن) حذف می‌شوند */
  function mailAttachmentList(msg) {
    return ((msg && msg.attachments) || []).filter(function (a) { return a && a.i != null && !a.inline; })
      .map(function (a) {
        return { i: a.i, name: a.name || ('attachment-' + a.i), mime: a.mime || '', size: a.size || 0, uid: (msg && msg.uid) || 0 };
      });
  }
  function mailPickedAtts(prefix, msg) {
    var list = mailAttachmentList(msg), out = [];
    list.forEach(function (a, n) {
      var el = box(prefix + 'Att_' + n);
      if (el && el.checked) out.push(a);
    });
    return out;
  }
  function mailCustOptionsHtml(custs, sel) {
    return '<option value="">— انتخاب مشتری —</option>' + custs.map(function (c) {
      return '<option value="' + esc(c.cd) + '"' + (sel && sel === c.cd ? ' selected' : '') + '>' + esc(c.co || c.coEn || c.cd) + (c.cd ? ' · ' + esc(c.cd) : '') + '</option>';
    }).join('');
  }
  function mailGuessCustomer(custs, fromAddr) {
    var f = String(fromAddr || '').toLowerCase().trim();
    if (!f) return null;
    var hit = custs.filter(function (c) {
      return (c.people || []).some(function (p) {
        return (p.mails || []).some(function (x) { return String((x && x.n) || '').toLowerCase().trim() === f; });
      });
    })[0];
    if (hit) return hit;
    /* تلاش دوم: دامنهٔ ایمیل شرکت (مثلاً info@acetco.ir → acetco.ir) */
    var dom = f.split('@')[1] || '';
    if (dom && dom.indexOf('.') > -1) {
      return custs.filter(function (c) {
        return (c.people || []).some(function (p) {
          return (p.mails || []).some(function (x) {
            var e = String((x && x.n) || '').toLowerCase();
            return e.indexOf('@' + dom) > -1;
          });
        });
      })[0] || null;
    }
    return null;
  }
  function mailContactsFill(custs, fromAddr) {
    var sel = box('mailRfqCust'), con = box('mailRfqCon');
    if (!con) return;
    var cd = sel ? sel.value : '';
    var c = custs.filter(function (x) { return x.cd === cd; })[0];
    var f = String(fromAddr || '').toLowerCase().trim();
    var h = '<option value="">— انتخاب مخاطب (اختیاری) —</option>', best = -1;
    ((c && c.people) || []).forEach(function (p, i) {
      h += '<option value="' + i + '">' + esc(p.nm || ('مخاطب ' + (i + 1))) + (p.role ? ' — ' + esc(p.role) : '') + '</option>';
      if (best < 0 && f && (p.mails || []).some(function (x) { return String((x && x.n) || '').toLowerCase().trim() === f; })) best = i;
    });
    con.innerHTML = h;
    con.value = best >= 0 ? String(best) : '';
  }

  /* ═══ ① ساخت درخواست جدید از ایمیل ═══ */
  window.mailConvertToRfq = function () {
    var m = _selMsg;
    if (!m) { toast('ابتدا یک ایمیل را باز کنید', 'warn'); return; }
    /* نقش: همان قاعدهٔ دسترسی پنل ایمیل (نقش محلی یا اجازهٔ صریح سرور در mail-config roles) */
    if (!mailBtnAllowed()) { toast('ثبت درخواست برای نقش شما مجاز نیست', 'error'); return; }
    var lnk0 = mailRfqLinkFor(m.uid);
    if (lnk0 && !confirm('این ایمیل قبلاً به درخواست «' + lnk0.cd + '» تبدیل شده است.\n\nیک درخواست دیگر هم ساخته شود؟')) return;
    var custs = [];
    try { custs = getData('ptf_crm_customers') || []; } catch (e) {}
    custs = custs.filter(function (c) { return c && c.cd; });
    if (!custs.length) { toast('هیچ مشتری‌ای ثبت نشده است — ابتدا مشتری (کارفرما) را در پنل مشتریان بسازید', 'warn'); return; }
    var guess = mailGuessCustomer(custs, m.fromAddr);
    _mailConvCtx = { msg: m, custs: custs, attCat: 'oth' };
    var css = mailFieldCss();
    var inner =
      mailModalHeader('📋 ثبت درخواست از این ایمیل', m) +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div>' + mailLabel('مشتری (کارفرما) *', guess ? 'از ایمیل فرستنده حدس زده شد' : '') +
          (typeof window.ptfCustAcHtml === 'function'
            ? window.ptfCustAcHtml('mailRfqCust') + '<select id="mailRfqCust" style="display:none">' + mailCustOptionsHtml(custs, guess && guess.cd) + '</select>'
            : '<select id="mailRfqCust" style="' + css + '">' + mailCustOptionsHtml(custs, guess && guess.cd) + '</select>') +
          (guess ? '<div style="font-size:11px;color:#0e7490;margin-top:4px">🏢 پیشنهاد بر اساس ایمیل فرستنده: ' + esc(guess.co || guess.cd) + ' — قابل تغییر است</div>' : '') + '</div>' +
        '<div>' + mailLabel('مخاطب (شخص رابط)') + '<select id="mailRfqCon" style="' + css + '"><option value="">— ابتدا مشتری را انتخاب کنید —</option></select></div>' +
        '<div>' + mailLabel('حوزه') + '<select id="mailRfqCat" style="' + css + '">' + mailRfqCats().map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
        '<div>' + mailLabel('شماره درخواست کارفرما', '(اختیاری)') + '<input type="text" id="mailRfqInq" dir="ltr" placeholder="Inquiry No" style="' + css + '"></div>' +
        '<div style="grid-column:1 / -1">' + mailLabel('موضوع درخواست *') + '<input type="text" id="mailRfqSubj" value="' + esc(mailCleanSubject(m.subject)) + '" style="' + css + '"></div>' +
        '<div style="grid-column:1 / -1">' + mailLabel('⏳ مهلت پاسخ به کارفرما', '(شمسی — اختیاری)') +
          (typeof window.ptfDateInput === 'function' ? window.ptfDateInput('mailRfqDueJ', '') : '<input type="text" id="mailRfqDueJ" placeholder="1405/04/19" dir="ltr" style="' + css + '">') + '</div>' +
        '<div style="grid-column:1 / -1">' + mailLabel('📝 متن استعلام') +
          '<textarea id="mailRfqText" rows="5" style="' + css + 'line-height:1.8">' + esc('از: ' + (m.from || '') + ' <' + (m.fromAddr || '') + '>\nتاریخ: ' + (m.date || '') + '\n\n' + String(m.bodyText || '').slice(0, 20000)) + '</textarea></div>' +
        '<div style="grid-column:1 / -1">' + mailLabel('📎 پیوست‌هایی که به درخواست منتقل شوند', '(دانلود از ایمیل و آپلود در فضای ابری)') +
          mailAttPickersHtml(m, 'mailRfq') +
          '<div style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap">' +
          '<span style="font-size:11.5px;color:#64748b">دستهٔ این پیوست‌ها:</span>' +
          '<select id="mailRfqAttCat" style="' + css + 'max-width:220px">' + MAIL_ATT_CATS.map(function (c) { return '<option value="' + c.k + '"' + (c.k === 'oth' ? ' selected' : '') + '>' + c.lb + '</option>'; }).join('') + '</select>' +
          '<span style="font-size:11px;color:#94a3b8">فرمت‌های رایج ایمیل (dwg/eml/msg/zip) هم پذیرفته می‌شوند؛ تصاویر امضا منتقل نمی‌شوند.</span></div></div>' +
      '</div>' +
      '<div style="font-size:11px;color:#94a3b8;margin-top:8px">⚠️ اقلام کالا در این مرحله وارد نمی‌شوند؛ بلافاصله پس از ثبت، دکمهٔ «ورود اقلام» را می‌بینید (دستی / اکسل / هوش مصنوعی).</div>' +
      '<div id="mailRfqStatus" style="font-size:12px;margin-top:8px;line-height:1.9"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">' +
      '<button type="button" class="bt bt-o" onclick="mailRfqClose()">انصراف</button>' +
      '<button type="button" class="bt" id="mailRfqGo" onclick="mailRfqSubmit()" style="background:linear-gradient(135deg,#ef4b1a,#f79400);color:#fff">✅ ثبت درخواست و انتقال پیوست‌ها</button></div>';
    mailModalOpen(inner);

    var hidden = box('mailRfqCust');
    if (hidden) hidden.onchange = function () { mailContactsFill(custs, m.fromAddr); if (typeof window.ptfCustAcSync === 'function') window.ptfCustAcSync('mailRfqCust'); };
    if (guess && typeof window.ptfCustAcSync === 'function') { try { window.ptfCustAcSync('mailRfqCust'); } catch (eS) {} }
    mailContactsFill(custs, m.fromAddr);
  };

  window.mailRfqSubmit = function () {
    var ctx = _mailConvCtx, m = ctx && ctx.msg;
    var st = box('mailRfqStatus'), btn = box('mailRfqGo');
    if (!m) { window.mailRfqClose(); return; }
    function bad(text) { if (st) st.innerHTML = '<span style="color:#b91c1c">⛔ ' + esc(text) + '</span>'; if (btn) btn.disabled = false; }
    var custCd = (box('mailRfqCust') || {}).value || '';
    if (!custCd) { bad('مشتری (کارفرما) را انتخاب کنید — ثبت درخواست بدون مشتری ممکن نیست.'); return; }
    var c = ctx.custs.filter(function (x) { return x.cd === custCd; })[0] || null;
    if (!c) { bad('مشتری انتخاب‌شده پیدا نشد؛ فهرست را بازخوانی کنید.'); return; }
    var conIdx = (box('mailRfqCon') || {}).value || '';
    var con = (conIdx !== '' && c.people && c.people[+conIdx] && c.people[+conIdx].nm) || '';
    var subj = ((box('mailRfqSubj') || {}).value || '').trim() || mailCleanSubject(m.subject);
    if (!subj) { bad('موضوع درخواست را وارد کنید.'); return; }
    var dueRaw = ((box('mailRfqDueJ') || {}).value || '').trim();
    var dueISO = '';
    if (dueRaw) {
      try { dueISO = (typeof window.ptfJToISO === 'function' ? window.ptfJToISO(dueRaw) : '') || ''; } catch (eD) { dueISO = ''; }
      if (!dueISO) { bad('تاریخ مهلت («' + dueRaw + '») معتبر نیست؛ به شکل ۱۴۰۵/۰۴/۱۹ وارد کنید یا خالی بگذارید.'); return; }
    }
    var cd = '';
    try { cd = (typeof genCode === 'function') ? genCode('RFQ') : ''; } catch (eG) {}
    if (!cd || /^TMP-RFQ-/.test(String(cd))) {
      bad('شمارهٔ رسمی درخواست از سرور دریافت نشد. اتصال/ورود را برقرار کنید و دوباره تلاش کنید (ثبت آفلاین مجاز نیست).');
      return;
    }
    var rec = {
      cd: cd, co: c.co || '', custCd: custCd, con: con,
      ca: (box('mailRfqCat') || {}).value || (mailRfqCats()[mailRfqCats().length - 1] || 'سایر'),
      inqNo: ((box('mailRfqInq') || {}).value || '').trim(),
      subj: subj,
      inqText: ((box('mailRfqText') || {}).value || '').trim(),
      dueISO: dueISO,
      st: 'st1', stxt: 'مرحله ۱: دریافت اولیه',
      dt: new Date().toLocaleDateString('fa-IR'),
      files: { inq: [], ds: [], img: [], dwg: [], oth: [] },
      /* منبع و ردیابی: از کدام ایمیل/حساب/پوشه آمده است */
      src: 'email', emailFrom: m.fromAddr || '', emailFromName: m.from || '',
      emailSubject: m.subject || '', emailDate: m.date || '', emailMsgId: m.messageId || '',
      emailFolder: _folder || '', emailAccount: _account || '', createdVia: 'mail-panel'
    };
    if (typeof dedupStamp === 'function') { try { dedupStamp(rec); } catch (eStamp) {} }
    if (typeof ptfCheckDup === 'function') {
      var conf = [];
      try { conf = ptfCheckDup('rfq', rec, null) || []; } catch (eCk) {}
      if (conf.length) {
        var txt = '⚠️ احتمال ثبت تکراری (US-174):\n' + conf.slice(0, 4).map(function (x) {
          return '• ' + (x.f || '') + ': ' + (x.name || '') + (x.who ? ' — ' + x.who : '');
        }).join('\n') + '\n\nموضوعی که ایمیل‌ها معمولاً تکرار می‌کنند (Re:/Fwd:) ممکن است این هشدار را بدهد.\nباز هم ثبت شود؟';
        if (!confirm(txt)) return;
      }
    }
    var picked = mailPickedAtts('mailRfq', m);
    var attCat = (box('mailRfqAttCat') || {}).value || 'oth';
    if (btn) { btn.disabled = true; }
    if (st) st.innerHTML = '<span style="color:#0e7490">⏳ ثبت درخواست روی سرور…</span>';
    var rfqs = [];
    try { rfqs = getData('ptf_crm_rfqs') || []; } catch (eL) {}
    rfqs.unshift(rec);
    var finished = false;
    function failSave(text) {
      if (finished) return; finished = true;
      bad(text);
    }
    function afterOk() {
      if (finished) return; finished = true;
      try { if (typeof audit === 'function') audit('استعلامات', 'ثبت درخواست از ایمیل: ' + (rec.emailSubject || '') + ' → ' + rec.co, rec.cd); } catch (eA) {}
      mailRfqLinkAdd(rec.cd, m);
      _mailConvDirty = true;
      mailRfqProgress(rec, picked, attCat);
    }
    if (typeof window.ptfEntitySaveCollection === 'function') {
      var saveRes = window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, {
        reason: 'mail-to-rfq',
        cb: function (s) {
          if (s && s.state === 'acked') afterOk();
          else {
            var why = (typeof window.ptfEntityCommandMessage === 'function')
              ? window.ptfEntityCommandMessage(s, 'ثبت درخواست از ایمیل')
              : 'ثبت درخواست روی سرور تأیید نشد';
            failSave(why + ' — درخواست ساخته نشد؛ دوباره تلاش کنید.');
          }
        }
      });
      if (saveRes && saveRes.mode === 'legacy') afterOk();
    } else {
      var okSet = false;
      try { okSet = (setData('ptf_crm_rfqs', rfqs) !== false); } catch (eS) { okSet = false; }
      if (okSet) afterOk();
      else failSave('ذخیره در حافظهٔ پایدار این دستگاه انجام نشد؛ فضا/دسترسی مرورگر را بررسی کنید.');
    }
  };

  /* صفحهٔ پیشرفت/خلاصهٔ انتقال پیوست‌ها (در همان مودال) */
  function mailRfqProgress(rec, picked, attCat) {
    var catLb = (MAIL_ATT_CATS.filter(function (c) { return c.k === attCat; })[0] || {}).lb || attCat;
    var body = box('mailRfqBody');
    if (!body) { window.mailRfqClose(); return; }
    body.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px">' +
      '<b style="font-size:14.5px;color:#065f46">✅ درخواست «' + esc(rec.cd) + '» ثبت شد</b>' +
      '<button type="button" class="bt bt-o" style="font-size:11.5px;padding:4px 10px" id="mailRfqDoneBtn" onclick="mailRfqClose()">بستن</button></div>' +
      '<div style="background:#ecfdf5;border:1px solid #10b981;border-radius:12px;padding:10px 12px;font-size:12px;color:#065f46;line-height:2">' +
      '🏢 مشتری: <b>' + esc(rec.co) + '</b>' + (rec.custCd ? ' (' + esc(rec.custCd) + ')' : '') + '<br>' +
      '📝 موضوع: ' + esc(rec.subj) + '<br>' +
      (rec.inqNo ? '🔢 شماره درخواست کارفرما: ' + esc(rec.inqNo) + '<br>' : '') +
      '📎 پیوست‌های انتخابی: ' + faNum(picked.length) + ' فایل → دستهٔ «' + esc(catLb) + '»</div>' +
      '<div id="mailRfqProgText" style="font-size:12px;color:#0e7490;margin-top:10px;line-height:1.9"></div>' +
      '<div id="mailRfqProgLines" style="font-size:11.5px;color:#334155;margin-top:6px;line-height:2;max-height:180px;overflow:auto"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-top:12px">' +
      '<button type="button" class="bt bt-o" onclick="mailRfqOpenItems(\'' + (typeof ptfOnClickArg === 'function' ? ptfOnClickArg(rec.cd) : String(rec.cd).replace(/[^A-Za-z0-9_-]/g, '')) + '\')">✏️ ورود اقلام درخواست</button>' +
      '<button type="button" class="bt bt-o" onclick="mailRfqManageAtts(\'' + (typeof ptfOnClickArg === 'function' ? ptfOnClickArg(rec.cd) : String(rec.cd).replace(/[^A-Za-z0-9_-]/g, '')) + '\')">📎 مدیریت ضمائم درخواست</button>' +
      '<button type="button" class="bt" onclick="mailRfqClose();if(typeof goPanel===\'function\')goPanel(\'rfq\')">↗ دیدن فهرست درخواست‌ها</button></div>';
    var lineEl = box('mailRfqProgText'), linesEl = box('mailRfqProgLines');
    function setLine(t) { if (lineEl) lineEl.textContent = t; }
    if (!picked.length) {
      setLine('پیوستی انتخاب نشده بود — درخواست بدون پیوست ثبت شد. از «مدیریت ضمائم» می‌توانید بعداً فایل اضافه کنید.');
      return;
    }
    setLine('⏳ شروع انتقال پیوست‌ها…');
    mailImportAttachments(picked, rec.cd, attCat, function (i, n, text) {
      setLine(text);
      if (linesEl) linesEl.setAttribute('data-step', i + '/' + n);
    }).then(function (sum) {
      setLine('🏁 انتقال پیوست‌ها تمام شد — موفق: ' + faNum(sum.ok) + ' | ناموفق: ' + faNum(sum.fail) + (sum.uncertain ? ' | نامشخص: ' + faNum(sum.uncertain) : ''));
      if (linesEl && sum.lines && sum.lines.length) linesEl.innerHTML = sum.lines.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('');
      /* پیوست‌ها روی سرور ثبت شده‌اند؛ رکورد محلی با یک pull تازه فهرست ضمائم را می‌بیند
         (به‌جای دست‌کاری خاموش آرایهٔ محلی که با سرور ناهم‌خوان می‌شد). */
      if (sum.ok && typeof window.ptfSyncPullNow === 'function') { try { window.ptfSyncPullNow(function () {}); } catch (eR) {} }
    });
  }
  window.mailRfqManageAtts = function (cd) {
    if (!cd) return;
    window.mailRfqClose();
    if (typeof window.ptfManageInqAttachments === 'function') { window.ptfManageInqAttachments(cd); return; }
    if (typeof goPanel === 'function') goPanel('rfq');
  };
  window.mailRfqOpenItems = function (cd) {
    if (!cd) return;
    window.mailRfqClose();
    if (typeof window.ptfOpenFullInqEditor === 'function') { window.ptfOpenFullInqEditor(cd); return; }
    if (typeof goPanel === 'function') goPanel('rfq');
  };

  /* ═══ ② افزودن پیوست‌های ایمیل به یک درخواستِ از قبل ثبت‌شده ═══ */
  window.mailAttachToExistingRfq = function () {
    var m = _selMsg;
    if (!m) { toast('ابتدا یک ایمیل را باز کنید', 'warn'); return; }
    if (!mailBtnAllowed()) { toast('ثبت پیوست برای نقش شما مجاز نیست', 'error'); return; }
    var rfqs = [];
    try { rfqs = getData('ptf_crm_rfqs') || []; } catch (e) {}
    rfqs = rfqs.filter(function (r) { return r && r.cd; });
    if (!rfqs.length) { toast('هنوز هیچ درخواستی ثبت نشده است', 'warn'); return; }
    var atts = mailAttachmentList(m);
    if (!atts.length) { toast('این ایمیل پیوست قابل انتقالی ندارد', 'warn'); return; }
    _mailConvCtx = { msg: m, rfqs: rfqs, attCat: 'oth' };
    var css = mailFieldCss();
    var inner =
      mailModalHeader('📎 افزودن پیوست‌های این ایمیل به یک درخواست', m) +
      '<div>' + mailLabel('درخواست مقصد *', '(فهرست کامل درخواست‌ها)') +
      '<select id="mailAttRfq" style="' + css + '">' + rfqs.map(function (r) {
        return '<option value="' + esc(r.cd) + '">' + esc(r.cd) + ' — ' + esc(r.co || '') + (r.subj ? ' — ' + esc(String(r.subj).slice(0, 60)) : '') + '</option>';
      }).join('') + '</select></div>' +
      '<div style="margin-top:10px">' + mailLabel('📎 پیوست‌ها') + mailAttPickersHtml(m, 'mailAtt') + '</div>' +
      '<div style="display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap">' +
      '<span style="font-size:11.5px;color:#64748b">دسته:</span>' +
      '<select id="mailAttCat" style="' + css + 'max-width:220px">' + MAIL_ATT_CATS.map(function (c) { return '<option value="' + c.k + '"' + (c.k === 'oth' ? ' selected' : '') + '>' + c.lb + '</option>'; }).join('') + '</select></div>' +
      '<div id="mailAttStatus" style="font-size:12px;margin-top:8px;line-height:1.9"></div>' +
      '<div id="mailAttLines" style="font-size:11.5px;margin-top:6px;line-height:2;max-height:170px;overflow:auto"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">' +
      '<button type="button" class="bt bt-o" onclick="mailRfqClose()">انصراف</button>' +
      '<button type="button" class="bt" id="mailAttGo" onclick="mailAttachExistingSubmit()" style="background:#0e7490;color:#fff">⬆️ دانلود و افزودن به ضمائم درخواست</button></div>';
    mailModalOpen(inner);
  };
  window.mailAttachExistingSubmit = function () {
    var ctx = _mailConvCtx, m = ctx && ctx.msg;
    var st = box('mailAttStatus'), btn = box('mailAttGo'), lines = box('mailAttLines');
    if (!m) { window.mailRfqClose(); return; }
    var cd = (box('mailAttRfq') || {}).value || '';
    var picked = mailPickedAtts('mailAtt', m);
    var attCat = (box('mailAttCat') || {}).value || 'oth';
    if (!cd) { if (st) st.innerHTML = '<span style="color:#b91c1c">⛔ درخواست مقصد را انتخاب کنید.</span>'; return; }
    if (!picked.length) { if (st) st.innerHTML = '<span style="color:#b91c1c">⛔ حداقل یک پیوست را تیک بزنید.</span>'; return; }
    if (btn) btn.disabled = true;
    if (st) st.textContent = '⏳ شروع انتقال ' + picked.length + ' پیوست…';
    mailImportAttachments(picked, cd, attCat, function (i, n, text) { if (st) st.textContent = text; })
      .then(function (sum) {
        if (st) st.textContent = '🏁 تمام شد — موفق: ' + sum.ok + ' | ناموفق: ' + sum.fail + (sum.uncertain ? ' | نامشخص: ' + sum.uncertain : '');
        if (lines && sum.lines && sum.lines.length) lines.innerHTML = sum.lines.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('');
        if (btn) btn.disabled = false;
        if (sum.ok) { _mailConvDirty = true; try { if (typeof audit === 'function') audit('استعلامات', 'افزودن پیوست ایمیل به درخواست ' + cd, cd); } catch (e) {} }
      });
  };

  /* سطح تست‌پذیر (tester727) — توابع خالص/خواندنی برای اطمینان از قراردادها */
  window.PTF_MAIL_TEST = {
    limit: function () { return _limit; },
    pageSize: function () { return _pageSize; },
    pageCount: mailPageCount,
    pageButtons: mailPageButtonsHtml,
    cleanSubject: mailCleanSubject,
    linkKey: MAIL_RFQ_LINKS_KEY,
    linkFor: mailRfqLinkFor,
    linkAdd: mailRfqLinkAdd,
    attachmentList: mailAttachmentList,
    guessCustomer: mailGuessCustomer,
    importAttachments: mailImportAttachments,
    cleanForTitle: mailCleanSubject
  };

  /* ============ ارسال / پاسخ / فوروارد + پیوست و امضا (v34.39.83) ============ */
  var _composeCtx = { inReplyTo: '', references: '', origUid: 0, origFolder: '' };
  var _composeFiles = [];       /* فایل‌های انتخاب‌شده برای پیوست (File objects) */
  var _sigs = [];               /* امضاهای کاربر جاری از سرور */
  var _sigDefaultId = '';
  var _sigEditId = '';          /* امضای در حال ویرایش (خالی = امضای جدید) */
  var _sigEditImages = [];      /* تصاویر ادیتور: {cid,mime,filename,data} */
  var MAX_ATTACH_FILE = 10 * 1024 * 1024;
  var MAX_ATTACH_TOTAL = 15 * 1024 * 1024;
  function sigById(id) {
    for (var i = 0; i < _sigs.length; i++) if (_sigs[i] && _sigs[i].id === id) return _sigs[i];
    return null;
  }
  function sigDisplayHtml(sig) {
    var html = String((sig && sig.html) || '');
    var byCid = {};
    ((sig && sig.images) || []).forEach(function (im) { if (im && im.cid) byCid[im.cid] = im; });
    var rep = function (m, q, cid) {
      var im = byCid[cid];
      return im ? 'src=' + q + 'data:' + im.mime + ';base64,' + im.data + q : m;
    };
    html = html.replace(/src\s*=\s*(")cid:([^"]+)\1/gi, rep);
    html = html.replace(/src\s*=\s*(')cid:([^']+)\1/gi, rep);
    return html;
  }
  function mailLoadSignatures(cb) {
    api('sig_list', null, function (d) {
      if (!d.ok) {
        _sigs = []; _sigDefaultId = '';
        if (cb) cb(false, d);
        return;
      }
      _sigs = d.signatures || [];
      _sigDefaultId = d.defaultId || '';
      if (cb) cb(true, d);
    });
  }
  function mailFillSigSelect(preferredId) {
    var sel = box('mailSigSel');
    if (!sel) return;
    var cur = (typeof preferredId === 'string') ? preferredId : (sel.value || '');
    var opts = '<option value="">— بدون امضا —</option>' + _sigs.map(function (s) {
      return '<option value="' + esc(s.id) + '">' + esc(s.name) + (s.id === _sigDefaultId ? ' ⭐ (پیش‌فرض)' : '') + '</option>';
    }).join('');
    sel.innerHTML = opts;
    var want = (cur && sigById(cur)) ? cur : (_sigDefaultId && sigById(_sigDefaultId) ? _sigDefaultId : '');
    try { sel.value = want; } catch (e) {}
    mailSigPreviewUpdate();
  }
  function mailSigPreviewUpdate() {
    var prev = box('mailSigPreview');
    if (!prev) return;
    var sel = box('mailSigSel');
    var sig = sel ? sigById(sel.value || '') : null;
    if (!sig) { prev.innerHTML = ''; prev.style.display = 'none'; return; }
    prev.innerHTML = sigDisplayHtml(sig);
    prev.style.display = '';
  }
  window.mailSigSelChanged = function () { mailSigPreviewUpdate(); };

  /* --- پیوست‌های فرم ارسال --- */
  function mailAttachTotal() {
    return _composeFiles.reduce(function (t, f) { return t + (f.size || 0); }, 0);
  }
  function mailAttachAddFile(f) {
    if (!f || !f.name) return;
    if (typeof f.size === 'number' && f.size > MAX_ATTACH_FILE) {
      alert('⚠️ فایل «' + f.name + '» بیش از حد مجاز هر پیوست (۱۰ مگابایت) است و افزوده نشد.');
      return;
    }
    if (typeof f.size === 'number' && mailAttachTotal() + f.size > MAX_ATTACH_TOTAL) {
      alert('⚠️ مجموع حجم پیوست‌ها حداکثر ۱۵ مگابایت است؛ «' + f.name + '» افزوده نشد.');
      return;
    }
    for (var i = 0; i < _composeFiles.length; i++) {
      var x = _composeFiles[i];
      if (x.name === f.name && x.size === f.size && (x.lastModified || 0) === (f.lastModified || 0)) return; /* تکراری */
    }
    _composeFiles.push(f);
  }
  function mailRenderAttachList() {
    var elx = box('mailAttachList');
    if (!elx) return;
    if (!_composeFiles.length) {
      elx.innerHTML = '<small style="color:#94a3b8">فایلی انتخاب نشده است — می‌توانید چند فایل با هم انتخاب کنید.</small>';
      return;
    }
    elx.innerHTML = _composeFiles.map(function (f, i) {
      return '<span style="display:inline-flex;align-items:center;gap:6px;background:#f1f5f9;border:1px solid var(--brd);border-radius:999px;padding:3px 8px 3px 4px;margin:2px;font-size:11.5px">📎 ' +
        esc(f.name) + ' <small style="color:#94a3b8">(' + esc(fmtSize(f.size)) + ')</small>' +
        '<button type="button" onclick="mailRemoveAttach(' + i + ')" title="حذف پیوست" style="border:none;background:#fee2e2;color:#b91c1c;border-radius:999px;width:18px;height:18px;line-height:1;cursor:pointer;font-size:11px">✕</button></span>';
    }).join('') +
      '<div><small style="color:#64748b">مجموع پیوست‌ها: ' + esc(fmtSize(mailAttachTotal())) + ' از حداکثر ۱۵ مگابایت</small></div>';
  }
  window.mailAttachChanged = function (input) {
    var files = (input && input.files) || [];
    for (var i = 0; i < files.length; i++) mailAttachAddFile(files[i]);
    try { if (input) input.value = ''; } catch (e) {}
    mailRenderAttachList();
  };
  window.mailRemoveAttach = function (idx) {
    if (idx < 0 || idx >= _composeFiles.length) return;
    _composeFiles.splice(idx, 1);
    mailRenderAttachList();
  };

  function openCompose(prefill) {
    _composeCtx = {
      inReplyTo: prefill.inReplyTo || '', references: prefill.references || '',
      origUid: prefill.origUid || 0, origFolder: prefill.origFolder || ''
    };
    _composeFiles = [];
    var html = '<div class="md-b" style="display:grid;z-index:2600" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:640px;max-height:92vh;overflow:auto">' +
      '<h3>✉️ ' + esc(prefill.title || 'ایمیل جدید') + '</h3>' +
      '<div class="fld"><label>گیرنده * (چند گیرنده با کاما جدا شود)</label><input id="mailTo" dir="ltr" style="text-align:left" value="' + esc(prefill.to || '') + '" placeholder="name@example.com"></div>' +
      '<div class="fld"><label>رونوشت (Cc)</label><input id="mailCc" dir="ltr" style="text-align:left" value="' + esc(prefill.cc || '') + '"></div>' +
      '<div class="fld"><label>عنوان</label><input id="mailSub" value="' + esc(prefill.subject || '') + '"></div>' +
      '<div class="fld"><label>متن ایمیل</label><textarea id="mailBody" rows="9" style="width:100%;font-family:inherit;font-size:13px;line-height:1.9">' + esc(prefill.body || '') + '</textarea></div>' +
      '<div class="fld"><label>امضا (در انتهای ایمیل اضافه می‌شود)</label>' +
      '<span style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
      '<select id="mailSigSel" onchange="mailSigSelChanged()" style="padding:7px 10px;border:1px solid var(--brd);border-radius:9px;font-family:inherit;font-size:12.5px"><option value="">— بدون امضا —</option></select>' +
      '<button type="button" class="bt bt-o" style="font-size:11.5px" onclick="mailOpenSignatures()">✍️ مدیریت امضاها</button></span>' +
      '<div id="mailSigPreview" style="display:none;background:#f8fafc;border:1px dashed var(--brd);border-radius:10px;padding:8px 12px;margin-top:6px;font-size:12.5px;line-height:1.9;max-height:180px;overflow:auto"></div></div>' +
      '<div class="fld"><label>📎 پیوست فایل (هر فایل حداکثر ۱۰ مگابایت — مجموع حداکثر ۱۵ مگابایت)</label>' +
      '<input type="file" id="mailFiles" multiple onchange="mailAttachChanged(this)" style="font-family:inherit;font-size:12.5px">' +
      '<div id="mailAttachList" style="margin-top:4px"></div></div>' +
      '<small style="color:#94a3b8">ارسال از حساب انتخاب‌شده انجام می‌شود و یک نسخه در پوشه «ارسال‌شده‌ها» ذخیره می‌شود.</small>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">' +
      '<button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
      '<button class="bt" id="mailSendBtn" onclick="mailDoSend()">📤 ارسال ایمیل</button></div>' +
      '</div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
    mailRenderAttachList();
    mailLoadSignatures(function () { mailFillSigSelect(prefill.signatureId || undefined); });
    setTimeout(function () { var t = box('mailTo'); if (t) t.focus(); }, 80);
  }
  window.mailComposeNew = function () {
    if (!_configured) { alert('⚠️ صندوق ایمیل هنوز تنظیم نشده است. اول در mail-config.php روی سرور اطلاعات صندوق را وارد و «آزمون اتصال» را بزنید.'); return; }
    openCompose({ title: 'ایمیل جدید' });
  };
  function quotedOriginal(m) {
    var t = (m.bodyText || '').trim();
    if (t.length > 4000) t = t.slice(0, 4000) + '\n…';
    return '\n\n— — —\nاز: ' + (m.from || m.fromAddr || '') + '\nتاریخ: ' + fmtDateTime(m.date) + '\nعنوان: ' + (m.subject || '') + '\n\n' + t.split('\n').map(function (l) { return l; }).join('\n');
  }
  window.mailReply = function () {
    var m = _selMsg; if (!m) return;
    var to = m.replyToAddr || m.fromAddr || '';
    var subj = m.subject || '';
    if (!/^re:/i.test(subj)) subj = 'پاسخ: ' + subj;
    var refs = [m.references || '', m.messageId || ''].filter(Boolean).join(' ');
    openCompose({ title: 'پاسخ به ایمیل', to: to, subject: subj, body: quotedOriginal(m), inReplyTo: m.messageId || '', references: refs });
  };
  window.mailForward = function () {
    var m = _selMsg; if (!m) return;
    var subj = m.subject || '';
    if (!/^(fwd?|فوروارد):/i.test(subj)) subj = 'فوروارد: ' + subj;
    openCompose({ title: 'فوروارد ایمیل', subject: subj, body: quotedOriginal(m), origUid: m.uid || _selUid, origFolder: _folder });
  };
  window.mailDoSend = function () {
    var to = (box('mailTo') || {}).value || '';
    if (!/@/.test(to)) { alert('⚠️ گیرنده معتبر نیست. یک یا چند آدرس ایمیل درست بنویسید.'); return; }
    var btn = box('mailSendBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ در حال ارسال…'; }
    /* v34.39.83: ارسال با FormData واقعی تا فایل‌های پیوست هم بروند (api() فقط رشته می‌فرستد) */
    var fd = new FormData();
    fd.append('account', _account || '');
    fd.append('to', to.trim());
    fd.append('cc', ((box('mailCc') || {}).value || '').trim());
    fd.append('subject', ((box('mailSub') || {}).value || '').trim());
    fd.append('body', (box('mailBody') || {}).value || '');
    var sigSel = box('mailSigSel');
    fd.append('signatureId', sigSel ? (sigSel.value || '') : '');
    fd.append('inReplyTo', _composeCtx.inReplyTo || '');
    fd.append('references', _composeCtx.references || '');
    if (_composeCtx.origUid) {
      fd.append('origUid', String(_composeCtx.origUid));
      fd.append('origFolder', _composeCtx.origFolder || '');
    }
    _composeFiles.forEach(function (f) { fd.append('files[]', f); });
    fetch(API + '?action=send', { method: 'POST', headers: authHeaders(), body: fd })
      .then(function (r) {
        var status = (r && r.status) || 0;
        if (r && typeof r.text === 'function') {
          return r.text().then(function (t) {
            var d = null;
            try { d = JSON.parse(String(t || '')); } catch (e) {}
            if (d && typeof d === 'object') {
              if (d.ok === false && d.detail) d.error = (d.error || 'خطا') + ' [' + d.detail + ']';
              return d;
            }
            throw new Error(mailRawError(status, t).error);
          });
        }
        return r.json();
      })
      .then(function (d) {
        if (btn) { btn.disabled = false; btn.textContent = '📤 ارسال ایمیل'; }
        if (!d.ok) { alert('❌ ارسال ناموفق بود:\n' + (d.error || 'خطا')); return; }
        hideModal();
        var extra = '';
        if (d.attachments) extra += ' با ' + faNum(d.attachments) + ' پیوست';
        if (d.signature) extra += ' و امضای «' + d.signature + '»';
        toast('✅ ایمیل ارسال شد' + extra + (d.savedCopy ? ' و در «ارسال‌شده‌ها» ذخیره شد.' : '.'), 'ok');
        if (typeof addLog === 'function') { try { addLog('ایمیل ارسال شد به ' + (d.to || []).join('، ')); } catch (e) {} }
        loadFolders(function () { loadList(false); });
      })
      .catch(function (err) {
        if (btn) { btn.disabled = false; btn.textContent = '📤 ارسال ایمیل'; }
        var msg = (err && err.message) ? String(err.message) : '';
        if (msg && msg.indexOf('پاسخ سرور خوانا نبود') === 0) {
          alert('❌ ارسال ناموفق بود:\n' + msg + '\nاگر پیوست‌ها بزرگ‌اند، نسبت به سقف آپلود هاست هم بررسی کنید.');
        } else {
          alert('❌ ارسال ناموفق بود: ارتباط با سرور برقرار نشد (شبکه/تایم‌اوت یا بزرگ‌بودن پیوست نسبت به سقف آپلود هاست). فایل‌ها را کوچک‌تر کنید و دوباره بفرستید.');
        }
      });
  };

  /* ============ امضاهای ایمیل (v34.39.83 — شبیه Outlook) ============ */
  function mailRenderSigList(errMsg) {
    var elx = box('mailSigList');
    if (!elx) return;
    if (errMsg) {
      elx.innerHTML = '<div style="color:#b91c1c;font-size:12px;padding:6px">⚠️ ' + esc(errMsg) + '</div>';
      return;
    }
    if (!_sigs.length) {
      elx.innerHTML = '<div style="color:#94a3b8;font-size:12px;padding:6px">هنوز امضایی نساخته‌اید. پایین یک امضای جدید بنویسید (متن/تصویر)، نام بگذارید و «ذخیره امضا» را بزنید — مثلاً «امضای شرکت»، «امضای شخصی»، «امضای مدیر بازرگانی».</div>';
      return;
    }
    elx.innerHTML = _sigs.map(function (s, i) {
      var isDef = (s.id === _sigDefaultId);
      return '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;border:1px solid var(--brd);border-radius:10px;padding:7px 10px;margin:4px 0;background:' + (s.id === _sigEditId ? '#fff7ed' : '#fff') + '">' +
        '<b style="font-size:12.5px">' + esc(s.name) + '</b>' +
        (isDef ? '<span style="font-size:10.5px;background:#ecfdf5;color:#065f46;border-radius:999px;padding:1px 8px;font-weight:800">⭐ پیش‌فرض</span>' : '') +
        '<small style="color:#94a3b8">' + esc(fmtDateTime(s.updated)) + '</small>' +
        '<span style="margin-right:auto;display:flex;gap:5px">' +
        '<button type="button" class="bt bt-o" style="font-size:11px;padding:4px 9px" onclick="mailSigEditIdx(' + i + ')">✏️ ویرایش</button>' +
        (isDef ? '' : '<button type="button" class="bt bt-o" style="font-size:11px;padding:4px 9px" onclick="mailSigSetDefaultIdx(' + i + ')">⭐ پیش‌فرض کن</button>') +
        '<button type="button" class="bt bt-o" style="font-size:11px;padding:4px 9px;color:#dc2626" onclick="mailSigDeleteIdx(' + i + ')">🗑️ حذف</button>' +
        '</span></div>';
    }).join('');
  }
  function mailSigSetField(id, val) { var e = box(id); if (e) { try { e.value = val; } catch (x) {} } }
  window.mailSigNew = function () {
    _sigEditId = '';
    _sigEditImages = [];
    mailSigSetField('mailSigName', '');
    var ed = box('mailSigEdit'); if (ed) ed.innerHTML = '';
    var cbx = box('mailSigMakeDefault'); if (cbx) { try { cbx.checked = false; } catch (e) {} }
    mailRenderSigList();
    setTimeout(function () { var t = box('mailSigName'); if (t && t.focus) t.focus(); }, 60);
  };
  window.mailSigEditIdx = function (idx) {
    var sig = _sigs[idx];
    if (!sig) return;
    _sigEditId = sig.id;
    _sigEditImages = (sig.images || []).map(function (im) {
      return { cid: im.cid || '', mime: im.mime || 'image/png', filename: im.filename || 'image', data: im.data || '' };
    });
    mailSigSetField('mailSigName', sig.name || '');
    var ed = box('mailSigEdit'); if (ed) ed.innerHTML = sigDisplayHtml(sig);
    var cbx = box('mailSigMakeDefault'); if (cbx) { try { cbx.checked = (sig.id === _sigDefaultId); } catch (e) {} }
    mailRenderSigList();
  };
  window.mailSigSetDefaultIdx = function (idx) {
    var sig = _sigs[idx];
    if (!sig) return;
    api('sig_default', { id: sig.id }, function (d) {
      if (!d.ok) { alert('⚠️ ' + (d.error || 'خطا در ثبت امضای پیش‌فرض')); return; }
      _sigDefaultId = d.defaultId || sig.id;
      mailRenderSigList();
      mailFillSigSelect();
      toast('⭐ «' + sig.name + '» امضای پیش‌فرض شد', 'ok');
    });
  };
  window.mailSigDeleteIdx = function (idx) {
    var sig = _sigs[idx];
    if (!sig) return;
    if (!confirm('امضای «' + sig.name + '» حذف شود؟')) return;
    api('sig_delete', { id: sig.id }, function (d) {
      if (!d.ok) { alert('⚠️ ' + (d.error || 'خطا در حذف امضا')); return; }
      if (_sigEditId === sig.id) { _sigEditId = ''; _sigEditImages = []; mailSigSetField('mailSigName', ''); var ed = box('mailSigEdit'); if (ed) ed.innerHTML = ''; }
      mailLoadSignatures(function (ok) { mailRenderSigList(ok ? '' : 'خطا در تازه‌سازی فهرست امضاها'); mailFillSigSelect(); });
      toast('🗑️ امضا حذف شد', 'ok');
    });
  };
  window.mailSigFmt = function (cmd) {
    var ed = box('mailSigEdit');
    if (ed && ed.focus) { try { ed.focus(); } catch (e) {} }
    try { if (typeof document !== 'undefined' && document.execCommand) document.execCommand(cmd, false, null); } catch (e) {}
  };
  window.mailSigInsertImage = function (input) {
    var files = (input && input.files) || [];
    var allowed = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    for (var i = 0; i < files.length; i++) {
      (function (f) {
        if (!f) return;
        var mime = (f.type || '').toLowerCase();
        if (allowed.indexOf(mime) < 0) { alert('⚠️ تصویر «' + f.name + '» پشتیبانی نمی‌شود (فقط PNG/JPG/GIF/WEBP).'); return; }
        if (typeof f.size === 'number' && f.size > 1024 * 1024) { alert('⚠️ حجم تصویر «' + f.name + '» بیش از ۱ مگابایت است؛ تصویر کوچک‌تری انتخاب کنید.'); return; }
        if (typeof FileReader === 'undefined') return;
        var rd = new FileReader();
        rd.onload = function () {
          var dataUrl = String(rd.result || '');
          var comma = dataUrl.indexOf(',');
          if (comma < 0) return;
          _sigEditImages.push({
            cid: '', mime: mime, filename: f.name || 'image',
            data: dataUrl.slice(comma + 1)
          });
          var ed = box('mailSigEdit');
          if (ed) ed.innerHTML += '<p><img src="' + dataUrl + '" alt="' + esc(f.name || '') + '" style="max-width:100%"></p>';
        };
        rd.readAsDataURL(f);
      })(files[i]);
    }
    try { if (input) input.value = ''; } catch (e) {}
  };
  function mailSigBuildPayload(htmlIn) {
    var images = [];
    function regImage(mime, dataB64) {
      var mimeL = String(mime || '').toLowerCase();
      var dataClean = String(dataB64 || '').replace(/\s+/g, '');
      var found = null;
      for (var i = 0; i < _sigEditImages.length; i++) {
        if (String(_sigEditImages[i].data || '').replace(/\s+/g, '') === dataClean) { found = _sigEditImages[i]; break; }
      }
      var cid = (found && found.cid) ? found.cid : ('sigimg' + Date.now().toString(36) + images.length + Math.floor(Math.random() * 10000));
      for (var j = 0; j < images.length; j++) if (images[j].cid === cid) return cid;
      images.push({
        cid: cid,
        mime: (found && found.mime) ? found.mime : mimeL,
        filename: (found && found.filename) ? found.filename : 'image',
        data: dataClean
      });
      return cid;
    }
    var html = String(htmlIn || '');
    html = html.replace(/src\s*=\s*"data:([^;]+);base64,([^"]*)"/gi, function (m, mime, data) {
      return 'src="cid:' + regImage(mime, data) + '"';
    });
    html = html.replace(/src\s*=\s*'data:([^;]+);base64,([^']*)'/gi, function (m, mime, data) {
      return 'src="cid:' + regImage(mime, data) + '"';
    });
    /* تصاویری که با cid ارجاع داده شده‌اند (ویرایش امضای قبلی) هم به payload برگردند */
    _sigEditImages.forEach(function (im) {
      if (!im.cid || html.indexOf('cid:' + im.cid) < 0) return;
      for (var j = 0; j < images.length; j++) if (images[j].cid === im.cid) return;
      images.push({ cid: im.cid, mime: im.mime || 'image/png', filename: im.filename || 'image', data: String(im.data || '').replace(/\s+/g, '') });
    });
    return { html: html, images: images };
  }
  window.mailSigSaveCurrent = function () {
    var nameEl = box('mailSigName');
    var name = nameEl ? String(nameEl.value || '').trim() : '';
    if (!name) { alert('⚠️ نام امضا را بنویسید (مثلاً: امضای شرکت).'); return; }
    var ed = box('mailSigEdit');
    var payload = mailSigBuildPayload(ed ? (ed.innerHTML || '') : '');
    var plain = payload.html.replace(/<[^>]*>/g, '').trim();
    if (!plain && payload.html.indexOf('<img') < 0) { alert('⚠️ متن امضا خالی است؛ چیزی بنویسید یا تصویر بگذارید.'); return; }
    var cbx = box('mailSigMakeDefault');
    var makeDefault = !!(cbx && cbx.checked);
    var btn = box('mailSigSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ در حال ذخیره…'; }
    api('sig_save', {
      id: _sigEditId, name: name, html: payload.html,
      images: JSON.stringify(payload.images), makeDefault: makeDefault ? '1' : '0'
    }, function (d) {
      if (btn) { btn.disabled = false; btn.textContent = '💾 ذخیره امضا'; }
      if (!d.ok) { alert('❌ ذخیره امضا ناموفق بود:\n' + (d.error || 'خطا')); return; }
      _sigEditId = d.id || _sigEditId;
      if (makeDefault) _sigDefaultId = _sigEditId;
      mailLoadSignatures(function (ok) {
        mailRenderSigList(ok ? '' : 'خطا در تازه‌سازی فهرست امضاها');
        mailFillSigSelect();
      });
      toast('✅ امضای «' + name + '» ذخیره شد', 'ok');
    });
  };
  window.mailOpenSignatures = function () {
    var html = '<div class="md-b" style="display:grid;z-index:2700" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:640px;max-height:92vh;overflow:auto">' +
      '<h3>✍️ امضاهای ایمیل من</h3>' +
      '<small style="color:#94a3b8">هر کاربر امضاهای خودش را دارد (روی سرور ذخیره می‌شود و روی همه سیستم‌ها در دسترس است). چند امضای متفاوت بسازید — مثلاً امضای شرکت با لوگو، امضای ساده متنی، امضای مدیر بازرگانی — و هنگام ارسال انتخاب کنید یا یکی را «پیش‌فرض» بگذارید.</small>' +
      '<div id="mailSigList" style="margin-top:8px"><div style="color:#94a3b8;font-size:12px;padding:6px">در حال خواندن امضاها…</div></div>' +
      '<div class="fld" style="margin-top:10px"><label>نام امضا *</label><input id="mailSigName" placeholder="مثلاً: امضای شرکت / امضای شخصی" style="width:100%"></div>' +
      '<div class="fld"><label>محتوای امضا (متن بنویسید، قالب‌بندی کنید، تصویر درج کنید)</label>' +
      '<span style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-bottom:5px">' +
      '<button type="button" class="bt bt-o" style="font-size:11.5px;padding:3px 10px" onclick="mailSigFmt(\'bold\')"><b>B</b></button>' +
      '<button type="button" class="bt bt-o" style="font-size:11.5px;padding:3px 10px" onclick="mailSigFmt(\'italic\')"><i>I</i></button>' +
      '<button type="button" class="bt bt-o" style="font-size:11.5px;padding:3px 10px" onclick="mailSigFmt(\'underline\')"><u>U</u></button>' +
      '<label class="bt bt-o" style="font-size:11.5px;padding:4px 10px;cursor:pointer">🖼️ درج تصویر<input type="file" id="mailSigImg" accept="image/png,image/jpeg,image/gif,image/webp" style="display:none" onchange="mailSigInsertImage(this)"></label>' +
      '<small style="color:#94a3b8">تصویر هر امضا حداکثر ۱ مگابایت (PNG/JPG)</small>' +
      '</span>' +
      '<div id="mailSigEdit" contenteditable="true" style="background:#fff;border:1px solid var(--brd);border-radius:10px;padding:10px 12px;min-height:110px;font-size:13px;line-height:1.9"></div></div>' +
      '<label style="display:flex;gap:7px;align-items:center;font-size:12.5px;margin-top:6px"><input type="checkbox" id="mailSigMakeDefault"> این امضا، پیش‌فرض ارسال‌های من باشد</label>' +
      '<div style="display:flex;gap:8px;justify-content:space-between;margin-top:12px;flex-wrap:wrap">' +
      '<button class="bt bt-o" onclick="mailSigNew()">➕ امضای جدید</button>' +
      '<span style="display:flex;gap:8px"><button class="bt bt-o" onclick="hideModal()">بستن</button>' +
      '<button class="bt" id="mailSigSaveBtn" onclick="mailSigSaveCurrent()">💾 ذخیره امضا</button></span></div>' +
      '</div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
    mailLoadSignatures(function (ok, d) {
      mailRenderSigList(ok ? '' : ((d && d.error) || 'خطا در خواندن امضاها'));
      if (ok) mailFillSigSelect();
    });
  };

  /* ============ عملیات روی پیام‌ها ============ */
  window.mailToggleSeen = function (seen) {
    if (!_selUid) return;
    api('seen', { folder: _folder, uids: String(_selUid), seen: seen ? '1' : '0' }, function (d) {
      if (!d.ok) { alert('⚠️ ' + (d.error || 'خطا')); return; }
      _msgs.forEach(function (m) { if (m.uid === _selUid) m.seen = !!seen; });
      renderList();
      loadFolders(null);
      toast(seen ? '✉️ خوانده‌شده علامت خورد' : '✉️ خوانده‌نشده علامت خورد', 'ok');
    });
  };
  window.mailDeleteCurrent = function () {
    if (!_selUid) return;
    if (!confirm('این ایمیل به زباله‌دان منتقل شود؟\n(در پوشه زباله‌دان سرور ایمیل قابل بازیابی است.)')) return;
    api('trash', { folder: _folder, uid: String(_selUid) }, function (d) {
      if (!d.ok) { alert('⚠️ ' + (d.error || 'خطا در حذف')); return; }
      _selUid = 0; _selMsg = null;
      setHtml('mailReaderBox', '');
      toast('🗑️ ایمیل به زباله‌دان منتقل شد', 'ok');
      loadFolders(function () { loadList(false); });
    });
  };

  /* ============ ناوبری پنل ============ */
  window.mailOpenFolderIdx = function (i) {
    var f = _folders[i];
    if (!f) return;
    _folder = f.name;
    _folderLabel = folderFaLabel(f);
    _offset = 0; _selUid = 0; _selMsg = null;
    setHtml('mailReaderBox', '');
    loadFolders(function () { loadList(true); });
  };
  window.mailPage = function (dir) {
    var next = _offset + dir * _limit;
    if (next < 0 || next >= Math.max(_total, 1)) return;
    _offset = next;
    loadList(false);
  };
  /* v34.39.85 (MAIL-PAGE-10): پرش مستقیم به شمارهٔ صفحه از نوار صفحه‌شماره */
  window.mailGoPage = function (page) {
    var pages = mailPageCount();
    var p = Math.max(1, Math.min(pages, parseInt(page, 10) || 1));
    var next = (p - 1) * _limit;
    if (next === _offset) return;
    _offset = next;
    loadList(false);
  };
  window.mailDoSearch = function () {
    var v = box('mailQ');
    _q = v ? v.value.trim() : '';
    _offset = 0; _selUid = 0; _selMsg = null;
    setHtml('mailReaderBox', '');
    loadList(true);
  };
  window.mailRefresh = function () {
    if (!_configured) { renderMailPanel(); return; }
    loadFolders(function () { loadList(false); });
  };
  window.mailAccountChanged = function (id) {
    _account = id;
    _folder = 'INBOX'; _folderLabel = 'صندوق دریافت';
    _offset = 0; _q = ''; _selUid = 0; _selMsg = null;
    var q = box('mailQ'); if (q) q.value = '';
    setHtml('mailReaderBox', '');
    renderMailPanel();
  };
  window.mailSelftest = function (btn) {
    if (btn) { btn.disabled = true; btn.textContent = '⏳ در حال آزمون…'; }
    api('selftest', null, function (d) {
      if (btn) { btn.disabled = false; btn.textContent = '🧪 آزمون اتصال'; }
      if (!d.ok) {
        setHtml('mailStatusBox', '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:10px 14px;font-size:12.5px;color:#991b1b">❌ آزمون اتصال ناموفق: ' + esc(d.error || 'خطا') + '</div>');
        return;
      }
      setHtml('mailStatusBox', '<div style="background:#ecfdf5;border:1px solid #10b981;border-radius:12px;padding:10px 14px;font-size:12.5px;color:#065f46">✅ ' + esc(d.message || 'اتصال برقرار شد') + '</div>');
      _configured = true;
      var w = box('mailBodyWrap'); if (w) w.style.display = '';
      loadFolders(function () { loadList(true); });
    });
  };

  /* ============ روتینگ + دسترسی (الگوی sms.js) ============ */
  var _go = window.goPanel;
  window.goPanel = function (id, btn) {
    if (id === 'mail') {
      var btns = document.querySelectorAll('.sb-i');
      for (var i = 0; i < btns.length; i++) btns[i].classList.remove('act');
      if (btn) btn.classList.add('act');
      var t = document.getElementById('pgTitle');
      if (t) t.textContent = '📥 ایمیل شرکت';
      if (typeof window.ptfActivePanel !== 'undefined') window.ptfActivePanel = 'mail';
      try { history.pushState({ panel: 'mail' }, '', '#mail'); } catch (e) {}
      document.getElementById('panels').innerHTML = buildMailPanel();
      renderMailPanel();
      window.scrollTo(0, 0);
      return;
    }
    return _go(id, btn);
  };

  function mailBtnAllowed() {
    return canMailLocal() || _serverAllowed;
  }
  function hideMailBtn() {
    document.querySelectorAll('.sb-i').forEach(function (b) {
      if ((b.getAttribute('onclick') || '').indexOf("'mail'") > -1) {
        b.style.display = mailBtnAllowed() ? '' : 'none';
      }
    });
  }
  /* برای نقش‌های غیرارشد، پروب status مشخص می‌کند سرور اجازه می‌دهد یا نه */
  function probeAccess() {
    if (canMailLocal()) { _serverAllowed = true; hideMailBtn(); return; }
    if (_serverAllowed) { hideMailBtn(); return; }
    api('status', null, function (d) {
      _serverAllowed = !!d.ok;
      hideMailBtn();
    });
  }
  var tries = 0;
  var t = setInterval(function () {
    tries++;
    var vis = document.getElementById('crmL') && document.getElementById('crmL').style.display !== 'none';
    if (vis) { probeAccess(); clearInterval(t); }
    if (tries > 40) clearInterval(t);
  }, 300);
  var _showCrm = window.showCrm;
  if (_showCrm) {
    window.showCrm = function () { _showCrm(); setTimeout(probeAccess, 400); };
  }
})();
