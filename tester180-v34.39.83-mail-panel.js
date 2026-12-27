/* MAIL-PANEL fixture (v34.39.83, 2026-12-27):
   «آیا می‌توانیم ایمیل‌ها را داخل CRM ببینیم به‌جای ست‌کردن ایمیل شرکت روی Outlook؟»
   بله — پنل «📥 ایمیل شرکت» ساخته شد: api/mail.php (IMAP/SMTP سمت سرور، رمز فقط
   در mail-config.php خارج از webroot) + crm/mail.js.
   این تستر:
   ۱) سیم‌کشی استاتیک: دکمه منو، تگ اسکریپت، اکشن‌های mail.php، .gitignore، نسخه.
   ۲) سینتکس PHP با php-parser (اگر در tests/node_modules باشد — مثل بقیه تسترها اختیاری).
   ۳) رفتار واقعی crm/mail.js در vm: روتینگ goPanel('mail')، حالت «تنظیم نشده» با
      راهنما، حالت متصل (پوشه‌ها + بج خوانده‌نشده + فهرست)، بازکردن ایمیل و
      علامت خوانده‌شدن، پاسخ (پیش‌پر کردن گیرنده/عنوان)، و اعتبارسنجی گیرنده در ارسال.
   اجرا: node tester180-v34.39.83-mail-panel.js
*/
'use strict';
var fs = require('fs'), vm = require('vm'), assert = require('assert');
var ROOT = __dirname;
function read(p) { return fs.readFileSync(ROOT + '/' + p, 'utf8'); }
var pass = 0;
function ok(cond, msg) { assert(cond, msg); pass++; console.log('  ✅ ' + msg); }
function sleep0() { return new Promise(function (r) { setTimeout(r, 0); }); }
async function flush(n) { for (var i = 0; i < (n || 30); i++) await sleep0(); }

(async function main() {
  console.log('== Part 1: wiring استاتیک ==');
  var mailPhp = read('api/mail.php');
  ok(mailPhp.indexOf('auth_verify_token') > -1, 'mail.php احراز JWT دارد');
  ['status', 'selftest', 'folders', 'list', 'read', 'attachment', 'seen', 'trash', 'send'].forEach(function (a) {
    ok(mailPhp.indexOf("action === '" + a + "'") > -1, 'mail.php اکشن دارد: ' + a);
  });
  ok(mailPhp.indexOf('mail-config.php') > -1, 'mail.php تنظیماتش را از mail-config.php می‌خواند');
  ok(mailPhp.indexOf('stream_socket_client') > -1, 'mail.php کلاینت سوکتی است (بدون نیاز به پسوند imap)');
  ok(mailPhp.indexOf("SSL") > -1 || mailPhp.indexOf('ssl://') > -1, 'mail.php اتصال امن دارد');
  ok(mailPhp.indexOf('mail_sanitize_html') > -1, 'mail.php ضداسکریپت HTML ایمیل دارد');
  /* v34.39.83: پیوست هنگام ارسال + امضاهای چندگانه + دسترسی commercial */
  ok(mailPhp.indexOf("$MAIL_ROLES = ['admin', 'chairman', 'ceo', 'commercial']") > -1, 'mail.php: نقش commercial در allowlist پیش‌فرض سرور هست');
  ['sig_list', 'sig_save', 'sig_delete', 'sig_default'].forEach(function (a) {
    ok(mailPhp.indexOf("'" + a + "'") > -1, 'mail.php اکشن امضا دارد: ' + a);
  });
  ok(mailPhp.indexOf('mail-signatures.json') > -1 && mailPhp.indexOf('mail_sig_store_file') > -1, 'mail.php: ذخیره امضاها در crm/data/mail-signatures.json (سمت سرور، per کاربر)');
  ok(mailPhp.indexOf("$_FILES['files']") > -1, 'mail.php: آپلود پیوست فرم ارسال (files[]) را می‌خواند');
  ok(mailPhp.indexOf('multipart/mixed') > -1 && mailPhp.indexOf('multipart/alternative') > -1 && mailPhp.indexOf('multipart/related') > -1, 'mail.php: MIME چندبخشی (mixed/alternative/related برای متن+HTML+تصویر امضا+پیوست)');
  ok(mailPhp.indexOf('Content-Disposition: attachment') > -1, 'mail.php: پیوست‌ها با Content-Disposition: attachment فرستاده می‌شوند');
  ok(mailPhp.indexOf('signatureId') > -1 && mailPhp.indexOf('mail_sig_find') > -1, 'mail.php: امضای انتخاب‌شده با signatureId در ارسال اعمال می‌شود');
  ok(mailPhp.indexOf('origUid') > -1 && mailPhp.indexOf('origFolder') > -1, 'mail.php: فوروارد ضمیمه‌های ایمیل اصلی را دوباره پیوست می‌کند (origUid/origFolder)');
  var sample = read('api/mail-config.sample.php');
  ok(sample.indexOf("'accounts'") > -1 && sample.indexOf("'roles'") > -1, 'نمونه تنظیمات accounts/roles دارد');
  var infoSample = read('api/mail-config.info.sample.php');
  ok(infoSample.indexOf('info@pishtaj.ir') > -1 && infoSample.indexOf('mail.pishtaj.ir') > -1, 'فایل آماده info@ روی میزبان mail.pishtaj.ir تنظیم شده');
  ok(infoSample.indexOf("'commercial'") > -1 && sample.indexOf("'commercial'") > -1, 'نمونه تنظیمات: commercial در roles هست (دسترسی مدیر بازرگانی)');
  var mailJsSrc = read('crm/mail.js');
  ok(mailJsSrc.indexOf("['admin', 'chairman', 'ceo', 'commercial']") > -1, 'mail.js: canMailLocal نقش commercial را مجاز می‌داند');
  ok(mailJsSrc.indexOf('mailAttachChanged') > -1 && mailJsSrc.indexOf("fd.append('files[]'") > -1, 'mail.js: انتخاب فایل پیوست و ارسال files[] با FormData');
  ok(mailJsSrc.indexOf('mailOpenSignatures') > -1 && mailJsSrc.indexOf('mailSigSaveCurrent') > -1 && mailJsSrc.indexOf('signatureId') > -1, 'mail.js: مدیریت امضا (بازکردن/ذخیره) و signatureId در ارسال');
  ok(read('crm/perms.js').indexOf("if (panelId === 'mail')") > -1 && read('crm/perms.js').indexOf('commercial') > -1, 'perms.js: پنل mail برای commercial مجاز است');
  /* v34.39.83: رفع خطای «پاسخ سرور خطا بود» (UTF-8 نامعتبر ایمیل‌های واقعی) */
  ok(mailPhp.indexOf('JSON_INVALID_UTF8_SUBSTITUTE') > -1 && mailPhp.indexOf('mail_clean_utf8') > -1, 'mail.php: خروجی JSON با پاک‌سازی UTF-8 و SUBSTITUTE (پاسخ خالی برنمی‌گردد)');
  ok(mailPhp.indexOf('register_shutdown_function') > -1 && mailPhp.indexOf('mail_fatal') > -1, 'mail.php: هندلر خطای مهلک JSON‌دار (به‌جای صفحهٔ خالی ۵۰۰)');
  ok(mailPhp.indexOf("function_exists('mb_substr')") > -1, 'mail.php: mb_substr جستجو گارد دارد (روی هاست بدون mbstring کرش نمی‌کند)');
  ok(mailPhp.indexOf('Windows-1256') > -1, 'mail.php: تبدیل fallback برای متن‌های windows-1256 ایمیل‌های واقعی');
  ok(mailJsSrc.indexOf('mailRawError') > -1 && mailJsSrc.indexOf('خوانا نبود') > -1, 'mail.js: پاسخ غیرJSON سرور با کد/متن واقعی نشان داده می‌شود');
  /* v34.39.83: علت mail_fatal روی هاست واقعی (ValueError تبدیل کدگذاری + یک ایمیل خراب) */
  ok(mailPhp.indexOf('mail_safe_mb_convert') > -1 && mailPhp.indexOf('mail_safe_iconv') > -1, 'mail.php: تبدیل‌های mb/iconv امن و در try/catch (ValueError کدگذاری ناشناخته کل درخواست را نمی‌اندازد)');
  ok(mailPhp.indexOf('$MAIL_STAGE') > -1 && mailPhp.indexOf('list:parse') > -1 && mailPhp.indexOf('read:parse') > -1, 'mail.php: مرحله اجرا (stage) در mail_fatal ثبت می‌شود');
  ok(mailPhp.indexOf("'skipped' => $skipped") > -1 && mailPhp.indexOf('list msg skipped') > -1, 'mail.php: در list هر ایمیل خراب جدا رد می‌شود (skipped) و در لاگ می‌آید');
  ok(mailPhp.indexOf('read parse fallback') > -1, 'mail.php: در read پارس خراب به متن خام برمی‌گردد، نه خطای مهلک');
  ok(mailJsSrc.indexOf('d.detail') > -1, 'mail.js: جزئیات detail خطای سرور (فایل:خط stage) در پنل نشان داده می‌شود');
  ok(mailJsSrc.indexOf('صندوق دریافت') > -1 && mailJsSrc.indexOf('ارسال‌شده‌ها') > -1 && mailJsSrc.indexOf('folderFaLabel') > -1, 'mail.js: نام پوشه‌ها فارسی است (صندوق دریافت/ارسال‌شده‌ها/…)');
  ok(/'password'\s*=>\s*''/.test(infoSample), 'فایل آماده info@: رمز خالی است (در گیت رمز واقعی نیست)');
  var idx = read('crm/index.html');
  ok(idx.indexOf("goPanel('mail'") > -1, 'دکمه «ایمیل شرکت» در منو هست');
  ok(idx.indexOf('id="mailBadge"') > -1, 'بج خوانده‌نشده mailBadge هست');
  var mailJsAt = idx.indexOf('src="mail.js?');
  var smsAt = idx.indexOf('src="sms.js?');
  ok(mailJsAt > smsAt, 'mail.js بعد از sms.js لود می‌شود (wrap روتینگ درست)');
  ok(idx.indexOf("window.PTF_CRM_RELEASE = 'v34.39.83'") > -1, 'نسخه CRM به v34.39.83 رفت');
  var gi = read('.gitignore');
  ok(gi.indexOf('mail-config.php') > -1, 'mail-config.php در .gitignore است (رمز در گیت نمی‌رود)');
  ok(read('crm/rbac.js').indexOf("id === 'mail'") > -1, 'rbac استثنای پنل mail را می‌شناسد');
  ok(JSON.parse(read('VERSION.json')).crm_version === 'v34.39.83', 'VERSION.json به‌روز است');
  ok(fs.existsSync(ROOT + '/CRM-MAIL-PANEL-SETUP-FA.md'), 'راهنمای فارسی فعال‌سازی هست');

  console.log('== Part 2: سینتکس PHP (php-parser، اختیاری) ==');
  var parserPath = null;
  ['tests/node_modules/php-parser', 'node_modules/php-parser'].forEach(function (p) {
    if (!parserPath && fs.existsSync(ROOT + '/' + p)) parserPath = ROOT + '/' + p;
  });
  if (parserPath) {
    var Engine = require(parserPath);
    var parser = new Engine({ parser: { php7: true }, ast: { withPositions: true } });
    parser.parseCode(mailPhp, 'mail.php'); pass++; console.log('  ✅ سینتکس api/mail.php سالم');
    parser.parseCode(sample, 'mail-config.sample.php'); pass++; console.log('  ✅ سینتکس api/mail-config.sample.php سالم');
    parser.parseCode(infoSample, 'mail-config.info.sample.php'); pass++; console.log('  ✅ سینتکس api/mail-config.info.sample.php سالم');
  } else {
    console.log('  ⚠️ php-parser نصب نیست — بررسی سینتکس رد شد (با npm i در tests/ فعال می‌شود)');
  }

  console.log('== Part 3: رفتار crm/mail.js در vm ==');
  var elCache = {};
  function El(id) {
    this.id = id; this.innerHTML = ''; this.textContent = ''; this.value = '';
    this.style = {}; this.disabled = false; this._inserted = '';
    this.classList = { _s: {}, add: function () {}, remove: function () {} };
  }
  El.prototype.insertAdjacentHTML = function (pos, html) { this._inserted += html; this.innerHTML += html; };
  El.prototype.focus = function () {};
  El.prototype.getAttribute = function () { return ''; };
  function el(id) { if (!elCache[id]) elCache[id] = new El(id); return elCache[id]; }

  var mailBtn = new El('mailBtn');
  mailBtn.getAttribute = function () { return "goPanel('mail',this)"; };
  var responses = {}; /* action -> json */
  var fetchCalls = [];
  var alerts = [];
  var baseGoCalls = [];

  var ctx = {
    console: console, JSON: JSON, Math: Math, Date: Date, Promise: Promise, Array: Array, Object: Object, String: String, Number: Number, RegExp: RegExp, Error: Error, isNaN: isNaN, parseInt: parseInt,
    setTimeout: setTimeout, setInterval: function () { return 1; }, clearInterval: function () {},
    FormData: FormData, URL: URL,
    document: {
      getElementById: function (id) { return el(id); },
      querySelectorAll: function (sel) { return sel === '.sb-i' ? [mailBtn] : []; },
      createElement: function () { return new El('x'); },
      body: new El('body')
    },
    history: { pushState: function () {} },
    hideModal: function () {},
    scrollTo: function () {},
    alert: function (m) { alerts.push(String(m)); },
    curRole: function () { return 'admin'; },
    ptfAuthToken: function () { return 'tok-test'; },
    escP: function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    faDateTime: function (d) { return d.toISOString(); },
    addLog: function () {},
    fetch: function (url, opt) {
      var action = String(url).split('action=')[1] || '';
      fetchCalls.push({ action: action, data: opt && opt.body ? Object.fromEntries(opt.body.entries()) : {} });
      var body = responses[action] || { ok: false, error: 'no stub for ' + action };
      return Promise.resolve({
        status: (body && body.__status) || 200,
        json: function () { return Promise.resolve(body); },
        text: function () { return Promise.resolve(body && body.__rawText !== undefined ? body.__rawText : JSON.stringify(body)); },
        headers: { get: function () { return 'application/json'; } },
        blob: function () { return Promise.resolve(new Blob(['x'])); }
      });
    }
  };
  ctx.window = ctx;
  ctx.window.goPanel = function (id) { baseGoCalls.push(id); };
  el('crmL').style.display = 'none';
  vm.createContext(ctx);
  vm.runInContext(read('crm/mail.js'), ctx, { filename: 'mail.js' });
  pass++; console.log('  ✅ mail.js بدون خطای لود اجرا شد');

  ok(typeof ctx.buildMailPanel === 'function', 'buildMailPanel روی window هست');
  var shell = ctx.buildMailPanel();
  ok(shell.indexOf('mailFolders') > -1 && shell.indexOf('mailListBox') > -1 && shell.indexOf('mailComposeNew()') > -1,
    'پوسته پنل: پوشه‌ها + فهرست + دکمه ایمیل جدید');
  ok(shell.indexOf('mailSelftest') > -1, 'دکمه آزمون اتصال در پوسته هست');

  /* روتینگ: mail خودش را هندل می‌کند، بقیه به قبلی واگذار می‌شوند */
  ctx.goPanel('mail', mailBtn);
  ok(el('panels').innerHTML.indexOf('mailWrap') > -1, "goPanel('mail') پنل را رندر می‌کند");
  ok(el('pgTitle').textContent === '📥 ایمیل شرکت', 'عنوان صفحه «ایمیل شرکت» شد');
  ctx.goPanel('dash');
  ok(baseGoCalls.indexOf('dash') > -1, 'پنل‌های دیگر به goPanel قبلی واگذار می‌شوند');

  /* حالت تنظیم‌نشده: راهنمای فعال‌سازی، نه خطای خام */
  responses.status = { ok: true, configured: false, state: 'missing', accounts: [] };
  ctx.goPanel('mail', mailBtn);
  await flush();
  ok(el('mailStatusBox').innerHTML.indexOf('mail-config.php') > -1, 'حالت تنظیم‌نشده: راهنمای mail-config.php آمد');
  ok(el('mailStatusBox').innerHTML.indexOf('آزمون اتصال') > -1, 'حالت تنظیم‌نشده: اشاره به آزمون اتصال هست');
  ok(el('mailBodyWrap').style.display === 'none', 'حالت تنظیم‌نشده: بدنه پنل پنهان است (کرش نمی‌کند)');

  /* حالت متصل: پوشه‌ها + بج + فهرست */
  responses.status = { ok: true, configured: true, state: 'ok', accounts: [{ id: 'info', label: '📥 ایمیل شرکت', username: 'info@pishtaj.ir', from_name: 'PTF', has_password: true }] };
  responses.folders = { ok: true, folders: [
    { name: 'INBOX', label: 'INBOX', special: 'inbox', messages: 12, unseen: 3 },
    { name: 'INBOX.Sent', label: 'Sent', special: 'sent', messages: 5, unseen: 0 }
  ] };
  responses.list = { ok: true, total: 2, offset: 0, limit: 30, messages: [
    { uid: 9, seen: false, subject: 'پیش‌فاکتور جدید', from: 'مشتری نمونه', fromAddr: 'buyer@example.com', to: 'info@pishtaj.ir', date: '2026-12-27T10:00:00+03:30', size: 2048 },
    { uid: 8, seen: true, subject: 'Re: استعلام قیمت', from: 'تامین‌کننده', fromAddr: 'sup@example.com', to: 'info@pishtaj.ir', date: '2026-12-26T09:00:00+03:30', size: 1024 }
  ] };
  ctx.goPanel('mail', mailBtn);
  await flush(60);
  ok(el('mailFolders').innerHTML.indexOf('صندوق دریافت') > -1 && el('mailFolders').innerHTML.indexOf('ارسال‌شده‌ها') > -1, 'پوشه‌ها با نام فارسی رندر شدند (صندوق دریافت/ارسال‌شده‌ها، نه INBOX/Sent)');
  ok(el('mailPager').innerHTML.indexOf('صندوق دریافت') > -1, 'عنوان پوشه در پایین فهرست هم فارسی است');
  ok(el('mailBadge').style.display !== 'none' && el('mailBadge').textContent.indexOf('۳') > -1, 'بج منو: ۳ خوانده‌نشده (فارسی)');
  ok(el('mailListBox').innerHTML.indexOf('پیش‌فاکتور جدید') > -1, 'فهرست ایمیل‌ها رندر شد');
  ok(el('mailListBox').innerHTML.indexOf('mailOpenUid(9)') > -1, 'ردیف ایمیل کلیک‌پذیر است');

  /* بازکردن ایمیل: ضمیمه + مارک خواندن */
  responses.read = { ok: true, uid: 9, subject: 'پیش‌فاکتور جدید', from: 'مشتری نمونه', fromAddr: 'buyer@example.com', replyToAddr: '', to: 'info@pishtaj.ir', cc: '', date: '2026-12-27T10:00:00+03:30', messageId: '<m9@example.com>', references: '', bodyText: 'سلام، پیش‌فاکتور پیوست است.', bodyHtml: '<p>سلام</p><script>alert(1)</script>', attachments: [{ i: 0, name: 'proforma.pdf', mime: 'application/pdf', size: 4096, inline: false }] };
  ctx.mailOpenUid(9);
  await flush(60);
  var readCall = fetchCalls.filter(function (c) { return c.action === 'read'; })[0];
  ok(readCall && readCall.data.markSeen === '1' && readCall.data.uid === '9', 'بازکردن ایمیل با markSeen=1 به سرور رفت');
  ok(el('mailReaderBox').innerHTML.indexOf('proforma.pdf') > -1, 'نام ضمیمه در خواننده آمد');
  ok(el('mailReaderBox').innerHTML.indexOf('mailReply()') > -1, 'دکمه پاسخ در خواننده هست');
  ok(el('mailReaderBox').innerHTML.indexOf('id="mailBodyFrame"') > -1 && el('mailReaderBox').innerHTML.indexOf('sandbox') > -1, 'بدنه HTML داخل iframe سَندباکس است');
  ok(el('mailBodyFrame').srcdoc.indexOf('<p>سلام</p>') > -1, 'srcdoc ایمیل تنظیم شد');

  /* پاسخ: گیرنده و عنوان از ایمیل اصلی پر می‌شود */
  el('panels')._inserted = '';
  ctx.mailReply();
  var composed = el('panels')._inserted;
  ok(composed.indexOf('mailTo') > -1 && composed.indexOf('buyer@example.com') > -1, 'پاسخ: گیرنده = فرستنده اصلی');
  ok(composed.indexOf('پاسخ: پیش‌فاکتور جدید') > -1, 'پاسخ: عنوان «پاسخ: …» پر شد');

  /* اعتبارسنجی ارسال: گیرنده نامعتبر نباید به سرور برود */
  var sendsBefore = fetchCalls.filter(function (c) { return c.action === 'send'; }).length;
  el('mailTo').value = 'not-an-email';
  ctx.mailDoSend();
  var sendsAfter = fetchCalls.filter(function (c) { return c.action === 'send'; }).length;
  ok(sendsBefore === sendsAfter && alerts.some(function (a) { return a.indexOf('گیرنده') > -1; }), 'ارسال با گیرنده نامعتبر جلوی سرور گرفته شد');

  /* v34.39.83: مدیریت امضاها (فهرست سرور، ویرایش با تصویر cid، ذخیره) */
  responses.sig_list = { ok: true, defaultId: 's1', signatures: [
    { id: 's1', name: 'امضای شرکت', html: '<p>شرکت پیشتاز</p><p><img src="cid:logo1" alt="logo"></p>', images: [{ cid: 'logo1', mime: 'image/png', filename: 'logo.png', data: 'QUJD' }], updated: '2026-12-27T10:00:00+03:30' },
    { id: 's2', name: 'امضای شخصی', html: '<p>با احترام</p>', images: [], updated: '2026-12-26T10:00:00+03:30' }
  ] };
  ctx.mailOpenSignatures();
  await flush(60);
  ok(el('mailSigList').innerHTML.indexOf('امضای شرکت') > -1 && el('mailSigList').innerHTML.indexOf('امضای شخصی') > -1, 'امضاها: فهرست امضاهای کاربر از سرور رندر شد');
  ok(el('mailSigList').innerHTML.indexOf('پیش‌فرض') > -1, 'امضاها: برچسب «پیش‌فرض» روی امضای پیش‌فرض آمد');
  ctx.mailSigEditIdx(0);
  ok(el('mailSigName').value === 'امضای شرکت', 'امضاها: ویرایش امضای اول نامش را پر کرد');
  ok(el('mailSigEdit').innerHTML.indexOf('data:image/png;base64,QUJD') > -1 && el('mailSigEdit').innerHTML.indexOf('cid:logo1') < 0, 'امضاها: تصویر cid در ادیتور به data URI نمایشی تبدیل شد');
  responses.sig_save = { ok: true, id: 's3', defaultId: 's1' };
  el('mailSigName').value = 'امضای جدید';
  el('mailSigEdit').innerHTML = '<p>امضای جدید شرکت پیشتاز</p><p><img src="data:image/png;base64,REVG"></p>';
  ctx.mailSigSaveCurrent();
  await flush(60);
  var sigSaveCall = fetchCalls.filter(function (c) { return c.action === 'sig_save'; })[0];
  ok(!!sigSaveCall, 'امضاها: ذخیره به اکشن sig_save رفت');
  var savedImgs = [];
  try { savedImgs = JSON.parse(sigSaveCall.data.images || '[]'); } catch (e) {}
  ok(savedImgs.length === 1 && savedImgs[0].mime === 'image/png' && savedImgs[0].data === 'REVG' && !!savedImgs[0].cid, 'امضاها: تصویر data URI به cid+base64 جدا تبدیل شد');
  ok(sigSaveCall.data.html.indexOf('cid:' + (savedImgs[0] || {}).cid) > -1 && sigSaveCall.data.html.indexOf('data:image') < 0, 'امضاها: HTML ذخیره‌شده ارجاع cid دارد، نه data URI');

  /* v34.39.83: فرم ارسال — انتخاب امضا (پیش‌فرض خودکار) + پیش‌نمایش */
  ctx.mailComposeNew();
  await flush(60);
  ok(el('mailSigSel').innerHTML.indexOf('امضای شرکت') > -1 && el('mailSigSel').innerHTML.indexOf('امضای شخصی') > -1, 'ارسال: select امضا پر شد');
  ok(el('mailSigSel').value === 's1', 'ارسال: امضای پیش‌فرض (s1) خودکار انتخاب شد');
  ok(el('mailSigPreview').innerHTML.indexOf('data:image/png;base64,QUJD') > -1, 'ارسال: پیش‌نمایش امضا با تصویر لوگو آمد');

  /* v34.39.83: پیوست فایل در فرم ارسال */
  ctx.mailAttachChanged({ files: [
    { name: 'proforma.pdf', size: 2048, lastModified: 1 },
    { name: 'photo.png', size: 100, lastModified: 2 }
  ], value: '' });
  ok(el('mailAttachList').innerHTML.indexOf('proforma.pdf') > -1 && el('mailAttachList').innerHTML.indexOf('photo.png') > -1, 'پیوست: هر دو فایل در فهرست پیوست آمدند');
  ctx.mailRemoveAttach(0);
  ok(el('mailAttachList').innerHTML.indexOf('proforma.pdf') < 0 && el('mailAttachList').innerHTML.indexOf('photo.png') > -1, 'پیوست: حذف یکی از فایل‌ها');
  var alertsBeforeBig = alerts.length;
  ctx.mailAttachChanged({ files: [{ name: 'big.zip', size: 11 * 1024 * 1024, lastModified: 3 }], value: '' });
  ok(el('mailAttachList').innerHTML.indexOf('big.zip') < 0 && alerts.slice(alertsBeforeBig).some(function (a) { return a.indexOf('۱۰ مگابایت') > -1; }), 'پیوست: فایل بالای ۱۰ مگابایت رد شد');

  /* v34.39.83: ارسال واقعی با پیوست + امضا */
  responses.send = { ok: true, to: ['buyer@example.com'], savedCopy: true, attachments: 1, signature: 'امضای شرکت' };
  el('mailTo').value = 'buyer@example.com';
  el('mailBody').value = 'سلام، پیوست و امضا را ببینید';
  ctx.mailDoSend();
  await flush(80);
  var sendCalls = fetchCalls.filter(function (c) { return c.action === 'send'; });
  var lastSend = sendCalls[sendCalls.length - 1];
  ok(!!lastSend && lastSend.data.signatureId === 's1', 'ارسال: signatureId امضای پیش‌فرض به سرور رفت');
  ok(!!lastSend && typeof lastSend.data['files[]'] !== 'undefined', 'ارسال: فایل پیوست با کلید files[] به سرور رفت');

  /* v34.39.83: فوروارد، origUid/origFolder را می‌فرستد تا ضمیمه اصلی دوباره پیوست شود */
  ctx.mailForward();
  el('mailTo').value = 'second@example.com';
  ctx.mailDoSend();
  await flush(80);
  sendCalls = fetchCalls.filter(function (c) { return c.action === 'send'; });
  lastSend = sendCalls[sendCalls.length - 1];
  ok(!!lastSend && lastSend.data.origUid === '9' && lastSend.data.origFolder === 'INBOX', 'فوروارد: origUid/origFolder ایمیل اصلی به سرور رفت');

  /* v34.39.83: پاسخ غیرJSON سرور (۵۰۰ واقعی هاست) باید کد/متن واقعی را نشان دهد */
  responses.list = { __status: 500, __rawText: '<html><body>raw-list-boom Internal Server Error</body></html>' };
  ctx.mailRefresh();
  await flush(60);
  ok(el('mailListBox').innerHTML.indexOf('خوانا نبود') > -1 && el('mailListBox').innerHTML.indexOf('raw-list-boom') > -1, 'خطای غیرJSON: پیام واقعی سرور در فهرست نشان داده شد');
  ok(el('mailListBox').innerHTML.indexOf('php -l') < 0, 'خطای غیرJSON: دیگر پیام عمومی گمراه‌کنندهٔ php -l نشان داده نمی‌شود');

  /* v34.39.83: خطای JSON سرور با detail (mail_fatal) جزئیاتش را هم نشان می‌دهد */
  responses.list = { ok: false, error: 'mail_fatal: خطای داخلی سرور', detail: 'mail.php:1099 stage=list:parse' };
  ctx.mailRefresh();
  await flush(60);
  ok(el('mailListBox').innerHTML.indexOf('mail_fatal') > -1 && el('mailListBox').innerHTML.indexOf('stage=list:parse') > -1, 'detail خطای سرور (فایل:خط + stage) در فهرست نمایش داده شد');

  /* v34.39.83: دسترسی مدیر بازرگانی (commercial) — vm جدا با نقش‌های مختلف */
  async function probeRole(role, statusOk) {
    var cache = {};
    function E2(id) { this.id = id; this.innerHTML = ''; this.textContent = ''; this.value = ''; this.style = {}; this.disabled = false; this.classList = { add: function () {}, remove: function () {} }; }
    E2.prototype.insertAdjacentHTML = function (p, h) { this.innerHTML += h; };
    E2.prototype.focus = function () {};
    E2.prototype.getAttribute = function () { return ''; };
    function e2(id) { if (!cache[id]) cache[id] = new E2(id); return cache[id]; }
    var btn = new E2('mailBtnRole');
    btn.getAttribute = function () { return "goPanel('mail',this)"; };
    btn.style.display = 'none';
    var intervalFn = null;
    var c2 = {
      console: console, JSON: JSON, Math: Math, Date: Date, Promise: Promise, Array: Array, Object: Object, String: String, Number: Number, RegExp: RegExp, Error: Error, isNaN: isNaN, parseInt: parseInt,
      setTimeout: setTimeout, setInterval: function (fn) { intervalFn = fn; return 1; }, clearInterval: function () {},
      FormData: FormData, URL: URL,
      document: {
        getElementById: function (id) { return e2(id); },
        querySelectorAll: function (sel) { return sel === '.sb-i' ? [btn] : []; },
        createElement: function () { return new E2('x'); },
        body: new E2('body')
      },
      history: { pushState: function () {} },
      hideModal: function () {},
      scrollTo: function () {},
      alert: function () {},
      curRole: function () { return role; },
      ptfAuthToken: function () { return 'tok-role'; },
      escP: function (s) { return String(s == null ? '' : s); },
      addLog: function () {},
      fetch: function () {
        return Promise.resolve({
          json: function () { return Promise.resolve(statusOk ? { ok: true, configured: false, accounts: [] } : { ok: false, error: '403 forbidden' }); },
          headers: { get: function () { return 'application/json'; } },
          blob: function () { return Promise.resolve(new Blob(['x'])); }
        });
      }
    };
    c2.window = c2;
    c2.window.goPanel = function () {};
    e2('crmL').style.display = 'block';
    vm.createContext(c2);
    vm.runInContext(read('crm/mail.js'), c2, { filename: 'mail.js' });
    if (intervalFn) intervalFn();
    await flush(30);
    return btn;
  }
  var btnCommercial = await probeRole('commercial', false);
  ok(btnCommercial.style.display !== 'none', 'commercial: دکمه «ایمیل شرکت» برای مدیر بازرگانی نمایش داده می‌شود');
  var btnSales = await probeRole('sales', false);
  ok(btnSales.style.display === 'none', 'sales: با رد سرور (403) دکمه ایمیل پنهان می‌ماند (کنترل منفی)');

  console.log('\n🎉 MAIL-PANEL: ' + pass + ' چک passed');
})().catch(function (e) { console.error('\n❌ FAIL:', e.message); process.exit(1); });
