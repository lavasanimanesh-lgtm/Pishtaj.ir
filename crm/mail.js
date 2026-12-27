/* =====================================================================
   PTF CRM — mail.js — v34.39.80 (MAIL-PANEL)
   پنل «📥 ایمیل شرکت»: دیدن و فرستادن ایمیل شرکت مستقیم داخل CRM،
   به‌جای ست‌کردن ایمیل روی Outlook هر سیستم.
   - فرانت فقط با api/mail.php حرف می‌زند؛ رمز صندوق هرگز به مرورگر نمی‌آید.
   - اتصال واقعی IMAP/SMTP سمت سرور است (mail.php روی سوکت امن).
   - دسترسی سمت سرور با نقش کاربر کنترل می‌شود (mail-config.php → roles)؛
     دکمه منو برای نقش‌های غیرمجاز توسط این ماژول پنهان می‌شود.
   تنظیمات: api/mail-config.sample.php → mail-config.php (خارج از webroot)
   راهنما: CRM-MAIL-PANEL-SETUP-FA.md
   ===================================================================== */
(function () {
  'use strict';
  var API = '../api/mail.php';
  var _accounts = [];
  var _account = '';
  var _folders = [];
  var _folder = 'INBOX';
  var _folderLabel = 'صندوق ورودی';
  var _msgs = [];
  var _total = 0;
  var _offset = 0;
  var _limit = 30;
  var _q = '';
  var _selUid = 0;
  var _selMsg = null;
  var _configured = false;
  var _statusState = '';
  var _statusDetail = '';
  var _serverAllowed = false; /* نتیجهٔ پروب status برای نقش‌های غیرارشد */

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
  function api(action, data, cb) {
    var opt = { method: 'POST', headers: authHeaders() };
    var fd = new FormData();
    fd.append('account', _account || '');
    if (data) Object.keys(data).forEach(function (k) { fd.append(k, data[k]); });
    opt.body = fd;
    fetch(API + '?action=' + action, opt)
      .then(function (r) { return r.json(); })
      .then(cb)
      .catch(function () {
        cb({ ok: false, error: 'پاسخ سرور خطا بود (احتمالاً 500 یا تایم‌اوت اتصال به سرور ایمیل). اگر تازه تنظیمات را ساخته‌اید، روی هاست با «php -l» فایل mail-config.php را آزمایش و «🧪 آزمون اتصال» را بزنید.' });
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
            '<span>' + folderIcon(f.special) + '</span><span>' + esc(f.label) + '</span>' + un + cnt + '</button>';
        }).join('') || '<div style="color:#94a3b8;font-size:12px;padding:8px">پوشه‌ای پیدا نشد</div>');
      if (cb) cb();
    });
  }

  function renderList() {
    if (!_msgs.length) {
      setHtml('mailListBox', '<div style="color:#64748b;font-size:12.5px;padding:18px 6px;text-align:center">📭' + (_q ? ' ایمیلی با این جستجو پیدا نشد.' : ' این پوشه خالی است.') + '</div>');
    } else {
      setHtml('mailListBox', _msgs.map(function (m) {
        var sel = (m.uid === _selUid);
        return '<div onclick="mailOpenUid(' + m.uid + ')" style="display:flex;gap:10px;align-items:flex-start;padding:10px 8px;border-bottom:1px solid var(--brd);cursor:pointer;border-radius:8px;background:' + (sel ? '#fff7ed' : 'transparent') + '" onmouseover="this.style.background=\'#f8fafc\'" onmouseout="this.style.background=\'' + (sel ? '#fff7ed' : 'transparent') + '\'">' +
          '<span style="flex:0 0 auto;margin-top:3px;width:9px;height:9px;border-radius:50%;background:' + (m.seen ? '#e2e8f0' : '#ef4b1a') + '" title="' + (m.seen ? 'خوانده‌شده' : 'خوانده‌نشده') + '"></span>' +
          '<span style="flex:1;min-width:0">' +
          '<span style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><b style="font-size:12.5px;color:#0f172a;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(m.from || m.fromAddr || '—') + '</b>' +
          '<span style="font-size:12px;' + (m.seen ? 'color:#64748b' : 'color:#0f172a;font-weight:800') + '">' + esc(m.subject || '(بدون عنوان)') + '</span></span>' +
          '<span style="display:block;font-size:11px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(m.to || '') + '</span></span>' +
          '<span style="flex:0 0 auto;text-align:left"><span style="display:block;font-size:11px;color:#94a3b8;white-space:nowrap">' + esc(fmtDateTime(m.date)) + '</span>' +
          (m.size != null ? '<span style="display:block;font-size:10.5px;color:#cbd5e1">' + esc(fmtSize(m.size)) + '</span>' : '') + '</span></div>';
      }).join(''));
    }
    var from = _total ? (_offset + 1) : 0;
    var to = Math.min(_offset + _limit, _total);
    setHtml('mailPager',
      '<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:8px;flex-wrap:wrap">' +
      '<span style="font-size:12px;color:#64748b">' + esc(_folderLabel) + (_q ? ' — نتایج جستجو' : '') + ': ' + faNum(from) + ' تا ' + faNum(to) + ' از ' + faNum(_total) + ' ایمیل</span>' +
      '<span style="display:flex;gap:6px">' +
      '<button class="bt bt-o" style="font-size:11.5px' + (_offset <= 0 ? ';opacity:.45' : '') + '" ' + (_offset <= 0 ? 'disabled' : 'onclick="mailPage(-1)"') + '>← جدیدترها</button>' +
      '<button class="bt bt-o" style="font-size:11.5px' + ((_offset + _limit) >= _total ? ';opacity:.45' : '') + '" ' + ((_offset + _limit) >= _total ? 'disabled' : 'onclick="mailPage(1)"') + '>قدیمی‌ترها ←</button>' +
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

  /* ============ ارسال / پاسخ / فوروارد ============ */
  var _composeCtx = { inReplyTo: '', references: '' };
  function openCompose(prefill) {
    _composeCtx = { inReplyTo: prefill.inReplyTo || '', references: prefill.references || '' };
    var html = '<div class="md-b" style="display:grid;z-index:2600" onclick="if(event.target===this)hideModal()"><div class="md" style="max-width:640px;max-height:92vh;overflow:auto">' +
      '<h3>✉️ ' + esc(prefill.title || 'ایمیل جدید') + '</h3>' +
      '<div class="fld"><label>گیرنده * (چند گیرنده با کاما جدا شود)</label><input id="mailTo" dir="ltr" style="text-align:left" value="' + esc(prefill.to || '') + '" placeholder="name@example.com"></div>' +
      '<div class="fld"><label>رونوشت (Cc)</label><input id="mailCc" dir="ltr" style="text-align:left" value="' + esc(prefill.cc || '') + '"></div>' +
      '<div class="fld"><label>عنوان</label><input id="mailSub" value="' + esc(prefill.subject || '') + '"></div>' +
      '<div class="fld"><label>متن ایمیل</label><textarea id="mailBody" rows="9" style="width:100%;font-family:inherit;font-size:13px;line-height:1.9">' + esc(prefill.body || '') + '</textarea></div>' +
      '<small style="color:#94a3b8">ارسال از حساب انتخاب‌شده انجام می‌شود و یک نسخه در پوشه «ارسال‌شده‌ها» ذخیره می‌شود.</small>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">' +
      '<button class="bt bt-o" onclick="hideModal()">انصراف</button>' +
      '<button class="bt" id="mailSendBtn" onclick="mailDoSend()">📤 ارسال ایمیل</button></div>' +
      '</div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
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
    openCompose({ title: 'فوروارد ایمیل', subject: subj, body: quotedOriginal(m) });
  };
  window.mailDoSend = function () {
    var to = (box('mailTo') || {}).value || '';
    if (!/@/.test(to)) { alert('⚠️ گیرنده معتبر نیست. یک یا چند آدرس ایمیل درست بنویسید.'); return; }
    var btn = box('mailSendBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ در حال ارسال…'; }
    api('send', {
      to: to.trim(),
      cc: ((box('mailCc') || {}).value || '').trim(),
      subject: ((box('mailSub') || {}).value || '').trim(),
      body: (box('mailBody') || {}).value || '',
      inReplyTo: _composeCtx.inReplyTo || '',
      references: _composeCtx.references || ''
    }, function (d) {
      if (btn) { btn.disabled = false; btn.textContent = '📤 ارسال ایمیل'; }
      if (!d.ok) { alert('❌ ارسال ناموفق بود:\n' + (d.error || 'خطا')); return; }
      hideModal();
      toast('✅ ایمیل ارسال شد' + (d.savedCopy ? ' و در «ارسال‌شده‌ها» ذخیره شد.' : '.'), 'ok');
      if (typeof addLog === 'function') { try { addLog('ایمیل ارسال شد به ' + (d.to || []).join('، ')); } catch (e) {} }
      loadFolders(function () { loadList(false); });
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
    _folderLabel = f.label;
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
    _folder = 'INBOX'; _folderLabel = 'صندوق ورودی';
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
