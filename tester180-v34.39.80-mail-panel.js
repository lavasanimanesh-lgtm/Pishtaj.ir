/* MAIL-PANEL fixture (v34.39.80, 2026-12-27):
   «آیا می‌توانیم ایمیل‌ها را داخل CRM ببینیم به‌جای ست‌کردن ایمیل شرکت روی Outlook؟»
   بله — پنل «📥 ایمیل شرکت» ساخته شد: api/mail.php (IMAP/SMTP سمت سرور، رمز فقط
   در mail-config.php خارج از webroot) + crm/mail.js.
   این تستر:
   ۱) سیم‌کشی استاتیک: دکمه منو، تگ اسکریپت، اکشن‌های mail.php، .gitignore، نسخه.
   ۲) سینتکس PHP با php-parser (اگر در tests/node_modules باشد — مثل بقیه تسترها اختیاری).
   ۳) رفتار واقعی crm/mail.js در vm: روتینگ goPanel('mail')، حالت «تنظیم نشده» با
      راهنما، حالت متصل (پوشه‌ها + بج خوانده‌نشده + فهرست)، بازکردن ایمیل و
      علامت خوانده‌شدن، پاسخ (پیش‌پر کردن گیرنده/عنوان)، و اعتبارسنجی گیرنده در ارسال.
   اجرا: node tester180-v34.39.80-mail-panel.js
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
  var sample = read('api/mail-config.sample.php');
  ok(sample.indexOf("'accounts'") > -1 && sample.indexOf("'roles'") > -1, 'نمونه تنظیمات accounts/roles دارد');
  var infoSample = read('api/mail-config.info.sample.php');
  ok(infoSample.indexOf('info@pishtaj.ir') > -1 && infoSample.indexOf('mail.pishtaj.ir') > -1, 'فایل آماده info@ روی میزبان mail.pishtaj.ir تنظیم شده');
  ok(/'password'\s*=>\s*''/.test(infoSample), 'فایل آماده info@: رمز خالی است (در گیت رمز واقعی نیست)');
  var idx = read('crm/index.html');
  ok(idx.indexOf("goPanel('mail'") > -1, 'دکمه «ایمیل شرکت» در منو هست');
  ok(idx.indexOf('id="mailBadge"') > -1, 'بج خوانده‌نشده mailBadge هست');
  var mailJsAt = idx.indexOf('src="mail.js?');
  var smsAt = idx.indexOf('src="sms.js?');
  ok(mailJsAt > smsAt, 'mail.js بعد از sms.js لود می‌شود (wrap روتینگ درست)');
  ok(idx.indexOf("window.PTF_CRM_RELEASE = 'v34.39.80'") > -1, 'نسخه CRM به v34.39.80 رفت');
  var gi = read('.gitignore');
  ok(gi.indexOf('mail-config.php') > -1, 'mail-config.php در .gitignore است (رمز در گیت نمی‌رود)');
  ok(read('crm/rbac.js').indexOf("id === 'mail'") > -1, 'rbac استثنای پنل mail را می‌شناسد');
  ok(JSON.parse(read('VERSION.json')).crm_version === 'v34.39.80', 'VERSION.json به‌روز است');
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
      return Promise.resolve({ json: function () { return Promise.resolve(body); }, headers: { get: function () { return 'application/json'; } }, blob: function () { return Promise.resolve(new Blob(['x'])); } });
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
  ok(el('mailFolders').innerHTML.indexOf('INBOX') > -1, 'پوشه‌ها رندر شدند');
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

  console.log('\n🎉 MAIL-PANEL: ' + pass + ' چک passed');
})().catch(function (e) { console.error('\n❌ FAIL:', e.message); process.exit(1); });
