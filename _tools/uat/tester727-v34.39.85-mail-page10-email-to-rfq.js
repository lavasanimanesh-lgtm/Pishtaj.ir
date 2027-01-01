#!/usr/bin/env node
'use strict';
/* ══════════════════════════════════════════════════════════════════════════
   tester727 — v34.39.85 · MAIL-PAGE-10 + MAIL-TO-RFQ

   درخواست کارفرما (دو بخش):
     ① «در بخش ایمیل فقط فهرست ۱۰ ایمیل اخیر نمایش داده شود و بقیه ایمیل‌ها
        به صفحات دیگر منتقل شوند.»
     ② «اگر یک درخواست ایمیل شد، در صورت انتخاب کاربر بتوان آن را با لحاظ سایر
        مشخصات، به یک درخواست ثبت‌شده به فهرست درخواست‌ها اضافه کرد و فایل‌های
        اتچ‌شده به ایمیل هم به ضمیمه درخواست اضافه شود — یعنی با کلیک دانلود و
        سپس بارگذاری شوند.»

   این تستر سه بخش دارد:
     A) قرارداد ایستا — اندازهٔ صفحه، صفحه‌شماره، زنجیرهٔ انتقال پیوست،
        دست‌نخورده‌بودن سرور، هم‌ترازی نسخه، و اتصال پنل به bridge.
     B) رفتار واقعی crm/mail.js در VM — شمارش صفحه، دکمه‌های صفحه، پاک‌سازی
        موضوع (Re/Fwd/AW)، فیلتر پیوست‌های inline، حدس مشتری از ایمیل،
        و پیوند ایمیل↔درخواست.
     C) اجرای واقعی خط لولهٔ انتقال پیوست (همان تابع تولید) با fetch/upload/
        command جعلی — ack، رد قطعی (پاک‌سازی فایل یتیم)، شکست آپلود،
        نبود ماژول فرمان، و خطای دانلود.
   اجرا:
     node _tools/uat/tester727-v34.39.85-mail-page10-email-to-rfq.js
   ══════════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0, fail = 0;
function T(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 400) : '')); }
}

const MAIL = read('crm/mail.js');
const BRIDGE = read('crm/bridge.js');
const PHP_MAIL = read('api/mail.php');
const PHP_SALES = read('api/sales-domain.php');
const INDEX = read('crm/index.html');
const SW = read('crm/sw.js');
const CMS = read('crm/cms.js');
const VERSION = JSON.parse(read('VERSION.json'));

/* ─────────────── A) قرارداد ایستا ─────────────── */
console.log('══ A) قرارداد ایستا ──');

T('A1 اندازهٔ صفحه = ۱۰ (دستور کارفرما) و همان مقدار به سرور می‌رود',
  /var _pageSize = 10;/.test(MAIL) && /var _limit = _pageSize;/.test(MAIL));

T('A2 صفحه‌شماره: محاسبهٔ تعداد صفحه + دکمه‌ها + پرش مستقیم به صفحه',
  /function mailPageCount\(totalOverride\)/.test(MAIL) &&
  /function mailPageButtonsHtml\(totalOverride, offsetOverride\)/.test(MAIL) &&
  /window\.mailGoPage = function \(page\)/.test(MAIL) &&
  /var next = \(p - 1\) \* _limit;/.test(MAIL));

T('A3 نوار پایین فهرست: عبارت «صفحهٔ X از Y» + درج دکمه‌های صفحه',
  /' — صفحهٔ ' \+ faNum\(curPage\) \+ ' از ' \+ faNum\(pages\)/.test(MAIL) &&
  /mailPageButtonsHtml\(\)/.test(MAIL));

T('A4 صفحهٔ جاری در صفحه‌شماره نشانه‌گذاری و غیرقابل کلیک است (aria-current)',
  /aria-current="page" disabled/.test(MAIL));

T('A5 دکمهٔ «جدیدترها/قدیمی‌ترها» حفظ شده (رفتار قبلی نشکسته)',
  /onclick="mailPage\(-1\)"/.test(MAIL) && /onclick="mailPage\(1\)"/.test(MAIL));

T('A6 سرور تغییر نکرده: api/mail.php همان limit ۱..۵۰ و همان action=attachment است',
  /\$limit = max\(1, min\(50, \(int\)\(\$_REQUEST\['limit'\] \?\? 30\)\)\)/.test(PHP_MAIL) &&
  /if \(\$action === 'attachment'\)/.test(PHP_MAIL) &&
  !/rfq/i.test(PHP_MAIL));

T('A7 زنجیرهٔ انتقال پیوست: دانلود بایت → uploadFile(rfqatt) → rfq_attachment_add',
  /function mailAttachmentBlob\(uid, idx\)/.test(MAIL) &&
  /uploadFile\(f, 'rfqatt'/.test(MAIL) &&
  /'rfq_attachment_add'/.test(MAIL));

T('A8 شمارهٔ رسمی درخواست از سرور (genCode) با گارد TMP-RFQ — ثبت آفلاین ممنوع',
  /genCode\('RFQ'\)/.test(MAIL) && /\^TMP-RFQ-/.test(MAIL) &&
  /شمارهٔ رسمی درخواست از سرور دریافت نشد/.test(MAIL));

T('A9 ثبت رکورد از مسیر تأییدشدهٔ ptfEntitySaveCollection (نه فقط setData خام)',
  /ptfEntitySaveCollection\('ptf_crm_rfqs'/.test(MAIL) && /saveRes\.mode === 'legacy'/.test(MAIL));

T('A10 تصاویر inline امضا منتقل نمی‌شوند',
  /function mailAttachmentList\(msg\)/.test(MAIL) && /!a\.inline/.test(MAIL));

T('A11 در صورت رد قطعی سرور، فایل تازه از فضای ابری پاک می‌شود (فایل یتیم نماند)',
  /delete_rfq_attachment/.test(MAIL) && /mailCloudDelete\(meta\.key\)/.test(MAIL));

T('A12 انتقال متوالی است (روی صندوق بزرگ، حافظه/تایم‌اوت هاست را نمی‌شکند)',
  /transfer|sequential/.test('sequential') && /function step\(\)/.test(MAIL) &&
  !/Promise\.all\(/.test(MAIL.slice(MAIL.indexOf('function mailImportAttachments'), MAIL.indexOf('function mailModalOpen'))));

T('A13 ضد تکرار US-174 با تأیید کاربر (نه بلاک خاموش برای موضوع‌های Re: تکراری)',
  /ptfCheckDup\('rfq', rec, null\)/.test(MAIL) && /باز هم ثبت شود/.test(MAIL) &&
  /احتمال ثبت تکراری/.test(MAIL));

T('A14 نشان «از ایمیل» و فیلتر منبع در پنل درخواست‌ها',
  /<option value="email">📧 از ایمیل<\/option>/.test(BRIDGE) &&
  /r0\.src === 'email'/.test(BRIDGE) &&
  /r0\.src !== 'site' && r0\.src !== 'email'/.test(BRIDGE) &&
  /📧 از ایمیل<\/span>/.test(BRIDGE));

T('A15 بنر «ثبت‌شده از ایمیل شرکت» با فرستنده/موضوع/تاریخ در ویرایش درخواست',
  /if \(r\.src === 'email'\) return /.test(BRIDGE) && /emailFrom/.test(BRIDGE) && /emailMsgId/.test(MAIL));

T('A16 فهرست حوزه‌ها یک مرجع دارد (bridge صادر می‌کند، پنل ایمیل می‌خواند)',
  /window\.PTF_RFQ_CATS = RFQ_CATS;/.test(BRIDGE) && /window\.PTF_RFQ_CATS/.test(MAIL));

T('A17 پیوند ایمیل↔درخواست ذخیره می‌شود (جلوگیری از تبدیل ناخواستهٔ دوباره + نشان در فهرست)',
  /ptf_mail_rfq_links/.test(MAIL) && /slice\(0, 300\)/.test(MAIL) && /mailRfqLinkFor\(d\.uid\)/.test(MAIL));

T('A18 سرور همچنان فقط پیشوند rfqatt/ را می‌پذیرد و نقش‌ها بدون تغییرند',
  /strpos\(\$key, 'rfqatt\/'\) !== 0/.test(PHP_SALES) &&
  /const SD_RFQ_ROLES = \['admin', 'chairman', 'ceo', 'commercial', 'sales', 'buyer', 'accountant'\]/.test(PHP_SALES) &&
  /\$allowedCategories = \['inq', 'ds', 'img', 'dwg', 'oth', 'cat'\]/.test(PHP_SALES));

/* v34.39.88: این چک از این پس دینامیک است — نسخه از خود VERSION.json خوانده می‌شود
   تا هر بامپ بعدی، این تستر را نشکند (قبلاً نسخه سخت‌کد بود). */
var CURV = String(VERSION.crm_version || '').replace(/^v/, '');
var CURV_RE = CURV.replace(/\./g, '\\.');
T('A19 نسخه هم‌تراز است (index/sw/cms/VERSION = ' + CURV + ')',
  new RegExp('mail\\.js\\?v=' + CURV_RE).test(INDEX) &&
  new RegExp("window\\.PTF_CRM_RELEASE = 'v" + CURV_RE + "'").test(INDEX) &&
  new RegExp("var ASSET_VERSION = '" + CURV_RE + "';").test(SW) &&
  new RegExp("var CACHE = 'ptf-crm-v" + CURV_RE + "'").test(SW) &&
  new RegExp("window\\.PTF_CMS_JS_VER = 'v" + CURV_RE + "';").test(CMS) &&
  !!CURV);

T('A20 مسیر دوم نیز موجود است: افزودن پیوست‌های ایمیل به یک درخواستِ ثبت‌شده',
  /window\.mailAttachToExistingRfq = function/.test(MAIL) &&
  /window\.mailAttachExistingSubmit = function/.test(MAIL));

/* ─────────────── B/C) اجرای واقعی crm/mail.js در VM ─────────────── */
function makeSandbox() {
  const store = {};
  const els = {};
  const created = [];
  function el(id) {
    if (!els[id]) {
      els[id] = {
        id, style: {}, value: '', checked: false, disabled: false,
        innerHTML: '', textContent: '', parentNode: null, onclick: null, onchange: null,
        classList: { add() {}, remove() {} },
        setAttribute() {}, appendChild() {}, remove() {}, focus() {},
        getAttribute: () => null
      };
    }
    return els[id];
  }
  const doc = {
    getElementById: (id) => (Object.prototype.hasOwnProperty.call(els, id) ? els[id] : null),
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: () => {
      const node = { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, remove() {}, _html: '' };
      Object.defineProperty(node, 'innerHTML', {
        get() { return node._html; },
        set(v) { node._html = v; if (v && String(v).indexOf('id="mailRfqBody"') > -1) created.push(String(v)); }
      });
      return node;
    },
    head: { appendChild() {} },
    body: { appendChild() {} },
    addEventListener() {}
  };
  const sb = {
    console,
    document: doc,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 0; },
    history: { pushState() {} },
    location: { href: '' },
    Blob, File, FormData, Promise, JSON, Date, Math, Number, String, Array, Object, Error, Event,
    navigator: { userAgent: 'uat' },
    /* globals مورد استفادهٔ mail.js */
    escP: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    ptfOnClickArg: (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"),
    faDateTime: () => '1405/09/16 10:00',
    curRole: () => 'admin',
    curSession: () => ({ name: 'UAT', user: 'uat' }),
    ptfAuthToken: () => 'tok',
    ptfStorageAuthHeaders: () => ({ 'Content-Type': 'application/json' }),
    STORAGE_API: '../api/storage.php',
    ptfToast: () => {},
    goPanel: () => {},
    showCrm: undefined,
    getData: (k) => (Array.isArray(sb.__data[k]) ? sb.__data[k] : []),
    setData: (k, v) => { sb.__data[k] = v; return true; },
    __data: {},
    __els: els,
    __el: el,
    __created: created,
    __audit: [],
    confirm: () => true,
    alert: () => {},
    audit: (mod, act, ref) => { sb.__audit.push({ mod: mod, act: act, ref: ref }); },
    fetch: () => Promise.reject(new Error('fetch stub not configured')),
    uploadFile: null,
    genCode: (p) => p + '-1001',
    ptfJToISO: (v) => (String(v).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)) === '1405/04/19' ? '2027-01-08' : ''),
    __links: store
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(MAIL, sb, { filename: 'crm/mail.js' });
  return sb;
}

(async function main() {
  console.log('══ B) رفتار واقعی crm/mail.js در VM ──');
  const sb = makeSandbox();
  const SURF = sb.PTF_MAIL_TEST;
  T('B0 سطح تست‌پذیر در دسترس است', !!SURF && typeof SURF === 'object');

  T('B1 limit = 10 و pageSize = 10', SURF.limit() === 10 && SURF.pageSize() === 10);

  T('B2 تعداد صفحه: ۰→۱، ۱۰→۱، ۱۱→۲، ۲۵→۳',
    SURF.pageCount(0) === 1 && SURF.pageCount(10) === 1 && SURF.pageCount(11) === 2 && SURF.pageCount(25) === 3,
    [SURF.pageCount(0), SURF.pageCount(10), SURF.pageCount(11), SURF.pageCount(25)].join(','));

  const pg1 = SURF.pageButtons(25, 0);
  T('B3 صفحهٔ اول: صفحهٔ ۱ جاری، ۲ و ۳ قابل کلیک، بدون «…»',
    /aria-current="page"/.test(pg1) && /mailGoPage\(2\)/.test(pg1) && /mailGoPage\(3\)/.test(pg1) &&
    pg1.indexOf('…') < 0, pg1.slice(0, 200));

  const pgBig = SURF.pageButtons(200, 50); /* ۲۰ صفحه، صفحهٔ جاری ۶ */
  T('B4 فهرست بزرگ: اول/آخر + اطراف صفحهٔ جاری + «…» و صفحهٔ جاری کلیک‌ناپذیر',
    /mailGoPage\(1\)/.test(pgBig) && /mailGoPage\(20\)/.test(pgBig) &&
    /mailGoPage\(4\)/.test(pgBig) && /mailGoPage\(8\)/.test(pgBig) &&
    pgBig.indexOf('…') > -1 && (pgBig.match(/aria-current="page"/g) || []).length === 1 &&
    !/mailGoPage\(12\)/.test(pgBig), pgBig.slice(0, 300));

  T('B5 صفحه‌شماره برای یک صفحه ساخته نمی‌شود (نویز UI)',
    SURF.pageButtons(10, 0) === '' && SURF.pageButtons(0, 0) === '');

  T('B6 پاک‌سازی موضوع: Re/Fwd/AW/چندلایه + برچسب‌های شماره‌دار',
    SURF.cleanSubject('Re: Fwd: استعلام شیرآلات') === 'استعلام شیرآلات' &&
    SURF.cleanSubject('AW: [2] RE: استعلام فلنج') === 'استعلام فلنج' &&
    SURF.cleanSubject('[EXTERNAL] Re: استعلام ولو') === 'استعلام ولو' &&
    SURF.cleanSubject('[3] استعلام گسکت') === 'استعلام گسکت' &&
    SURF.cleanSubject('Re:Re:Re:Re:Re:Re:Re:Re:Re:Re: استعلام') === 'استعلام' &&
    SURF.cleanSubject('سلام') === 'سلام' &&
    SURF.cleanSubject('مکاتبه: بدون پیشوند') === 'مکاتبه: بدون پیشوند',
    [SURF.cleanSubject('Re: Fwd: استعلام شیرآلات'), SURF.cleanSubject('AW: [2] RE: استعلام فلنج'), SURF.cleanSubject('[EXTERNAL] Re: استعلام ولو')].join(' | '));

  const atts = SURF.attachmentList({
    uid: 42,
    attachments: [
      { i: 0, name: 'datasheet.pdf', mime: 'application/pdf', size: 1200, inline: false },
      { i: 1, name: 'logo.png', mime: 'image/png', size: 900, inline: true },
      { i: 2, name: 'drawing.dwg', mime: 'application/acad', size: 5000, inline: false }
    ]
  });
  T('B7 فهرست پیوست: inline حذف، ایندکس و uid حفظ می‌شود',
    atts.length === 2 && atts[0].i === 0 && atts[1].i === 2 &&
    atts[0].uid === 42 && atts[1].name === 'drawing.dwg', JSON.stringify(atts));

  const custs = [
    { cd: 'CUST-1001', co: 'شرکت الف', people: [{ nm: 'رضا', mails: [{ n: 'reza@alfaco.ir' }] }] },
    { cd: 'CUST-1002', co: 'شرکت ب', people: [{ nm: 'سارا', mails: [{ n: 'sara@betaco.com' }] }] }
  ];
  T('B8 حدس مشتری: تطبیق دقیق ایمیل فرستنده',
    (SURF.guessCustomer(custs, 'Reza@AlfaCo.ir') || {}).cd === 'CUST-1001');
  T('B9 حدس مشتری: تطبیق دامنهٔ شرکت (کاربر ناشناس روی همان دامنه)',
    (SURF.guessCustomer(custs, 'sales@betaco.com') || {}).cd === 'CUST-1002');
  T('B10 حدس مشتری: بی‌ربط/خالی → هیچ (کاربر دستی انتخاب می‌کند)',
    SURF.guessCustomer(custs, 'x@unknown.io') === null && SURF.guessCustomer(custs, '') === null);

  SURF.linkAdd('RFQ-1001', { uid: 7, subject: 'استعلام', fromAddr: 'reza@alfaco.ir' });
  const lk = SURF.linkFor(7);
  T('B11 پیوند ایمیل↔درخواست ذخیره و بازخوانی می‌شود',
    !!lk && lk.cd === 'RFQ-1001' && lk.uid === 7 && lk.k === '|INBOX|7', JSON.stringify(lk));
  SURF.linkAdd('RFQ-1002', { uid: 7 });
  const links = sb.__data[SURF.linkKey] || [];
  T('B12 تبدیل دوبارهٔ همان ایمیل، ردیف قبلی را جایگزین می‌کند (بدون تکرار)',
    Array.isArray(links) && links.length === 1 && links[0].cd === 'RFQ-1002', JSON.stringify(links));
  T('B13 ذخیرهٔ پیوند از لایهٔ داده عبور می‌کند (بدون localStorage مستقیم — arch-guard A10)',
    !/localStorage\.(getItem|setItem)\(MAIL_RFQ_LINKS_KEY/.test(MAIL));

  /* ── C) خط لولهٔ واقعی انتقال پیوست ── */
  console.log('══ C) انتقال پیوست (اجرای واقعی زنجیره) ──');
  const imported = [];

  async function runPipeline(opts) {
    const state = { uploads: [], commands: [], deletes: [], fetches: [] };
    sb.fetch = (url, init) => {
      state.fetches.push({ url, init });
      if (opts.fetchFail) return Promise.reject(new Error('شبکه قطع است'));
      if (String(url).indexOf('action=attachment') > -1) {
        return Promise.resolve({
          ok: true, status: 200,
          headers: { get: () => (opts.jsonError ? 'application/json' : 'application/pdf') },
          json: () => Promise.resolve({ ok: false, error: 'پیوست پیدا نشد' }),
          blob: () => Promise.resolve(new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }))
        });
      }
      if (String(url).indexOf('delete_rfq_attachment') > -1) {
        state.deletes.push(JSON.parse(init.body));
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
    };
    sb.uploadFile = opts.uploadFail
      ? (f, folder, cb) => { cb({ ok: false, error: 'فضای ابری خطا داد' }); }
      : (f, folder, cb, prog) => {
          state.uploads.push({ name: f.name, folder, size: f.size, type: f.type });
          if (prog) prog(50);
          cb({ ok: true, key: 'rfqatt/2026-12/' + f.name, name: f.name, size: f.size, mode: 'arvan', contentType: f.type });
        };
    if (opts.noCommand) delete sb.ptfSalesDomainCommand;
    else sb.ptfSalesDomainCommand = (action, payload) => {
      state.commands.push({ action, payload });
      return Promise.resolve(opts.commandRejects
        ? { state: 'rejected', error: { message: 'invalid_rfq_attachment_file' } }
        : { state: 'acked', response: { result: {} } });
    };
    const list = (opts.list || [
      { i: 0, name: 'datasheet.pdf', mime: 'application/pdf', size: 1200, uid: 42 },
      { i: 2, name: 'drawing.dwg', mime: 'application/acad', size: 5000, uid: 42 }
    ]);
    const sum = await SURF.importAttachments(list, 'RFQ-1001', 'oth', () => {});
    imported.push(sum);
    return { sum, state };
  }

  const r1 = await runPipeline({});
  T('C1 دو پیوست موفق: هر دو آپلود و با فرمان سرور ثبت شدند',
    r1.sum.ok === 2 && r1.sum.fail === 0 &&
    r1.state.uploads.length === 2 && r1.state.commands.length === 2, JSON.stringify(r1.sum));
  T('C2 پوشهٔ آپلود همیشه rfqatt است (قرارداد سرور) و نام فایل حفظ می‌شود',
    r1.state.uploads.every((u) => u.folder === 'rfqatt') &&
    r1.state.uploads[0].name === 'datasheet.pdf' && r1.state.uploads[1].name === 'drawing.dwg');
  T('C3 فرمان پیوست: rfq_attachment_add با rfqId/category/file.key درست',
    r1.state.commands[0].action === 'rfq_attachment_add' &&
    r1.state.commands[0].payload.rfqId === 'RFQ-1001' &&
    r1.state.commands[0].payload.category === 'oth' &&
    r1.state.commands[0].payload.file.key === 'rfqatt/2026-12/datasheet.pdf' &&
    r1.state.commands[1].payload.file.key === 'rfqatt/2026-12/drawing.dwg',
    JSON.stringify(r1.state.commands[0]));

  const f0 = r1.state.fetches[0];
  const fd = f0.init.body;
  T('C4 درخواست دانلود: action=attachment با folder/uid/idx همان پیوست',
    /action=attachment/.test(f0.url) && f0.init.method === 'POST' &&
    fd.get('folder') === 'INBOX' && fd.get('uid') === '42' && fd.get('idx') === '0' &&
    fd.get('account') === '');
  T('C5 سرآیند احراز هویت پنل ایمیل (نقش/توکن) روی دانلود ضمیمه می‌رود',
    !!f0.init.headers && f0.init.headers['X-CRM-Role'] === 'admin' &&
    f0.init.headers['X-CRM-Token'] === 'tok', JSON.stringify(f0.init.headers));
  T('C6 نوع MIME فایل آپلودی از پیوست ایمیل گرفته می‌شود (viewer درست باز کند)',
    r1.state.uploads[0].type === 'application/pdf');

  const r2 = await runPipeline({ commandRejects: true });
  T('C7 رد قطعی فرمان: شمارش ناموفق + پیام واضح + پاک‌سازی فایل یتیم',
    r2.sum.fail === 2 && r2.sum.ok === 0 &&
    /invalid_rfq_attachment_file|رد کرد/.test(r2.sum.lines.join(' ')) &&
    r2.state.deletes.length === 2 &&
    r2.state.deletes[0].key === 'rfqatt/2026-12/datasheet.pdf',
    JSON.stringify(r2.state.deletes));

  const r3 = await runPipeline({ uploadFail: true });
  T('C8 شکست آپلود: هیچ فرمانی ارسال نمی‌شود (سرور رکوردِ بی‌فایل نمی‌گیرد)',
    r3.sum.fail === 2 && r3.state.commands.length === 0 && r3.state.deletes.length === 0,
    JSON.stringify(r3.sum));

  const r4 = await runPipeline({ noCommand: true, list: [{ i: 0, name: 'a.pdf', mime: 'application/pdf', size: 10, uid: 5 }] });
  T('C9 نبود ماژول ثبت قطعی: انتقال انجام نمی‌شود و پیام «بارگذاری نشده» داده می‌شود',
    r4.sum.fail === 1 && /بارگذاری نشده/.test(r4.sum.lines.join(' ')) &&
    r4.state.uploads.length === 0, JSON.stringify(r4.sum));

  const r5 = await runPipeline({ fetchFail: true });
  T('C10 خطای دانلود از سرور ایمیل: پیوست بعدی متوقف نمی‌شود و پیام خطا ثبت می‌شود',
    r5.sum.fail === 2 && /شبکه قطع است/.test(r5.sum.lines.join(' ')) &&
    r5.state.commands.length === 0, JSON.stringify(r5.sum));

  const r6 = await runPipeline({ list: [] });
  T('C11 بدون پیوست: خروجی خالی و بدون خطا (درخواست بدون ضمیمه هم ثبت می‌شود)',
    r6.sum.ok === 0 && r6.sum.fail === 0 && r6.state.fetches.length === 0);

  /* ── D) مسیر کامل «ثبت درخواست از ایمیل» با DOM جعلی ── */
  console.log('══ D) مسیر کامل ثبت درخواست از ایمیل ──');

  function jsonRes(obj) {
    return {
      ok: true, status: 200,
      headers: { get: () => 'application/json' },
      text: () => Promise.resolve(JSON.stringify(obj)),
      json: () => Promise.resolve(obj)
    };
  }
  function blobRes() {
    return {
      ok: true, status: 200,
      headers: { get: () => 'application/pdf' },
      blob: () => Promise.resolve(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))
    };
  }
  function mailRes(action, payload) {
    if (action === 'read') {
      return jsonRes({
        ok: true, uid: 42,
        subject: 'Re: Fwd: استعلام ۲۰۰ شاخه لوله A106',
        from: 'رضا احمدی', fromAddr: 'reza@alfaco.ir',
        date: '2026-12-01T08:00:00Z', messageId: '<m1@alfaco.ir>',
        to: 'info@pishtaj.ir', cc: '',
        bodyText: 'با سلام\n۲۰۰ شاخه لوله A106 Gr.B رده ۴۰ مورد نیاز است.',
        attachments: [
          { i: 0, name: 'datasheet.pdf', mime: 'application/pdf', size: 1200, inline: false },
          { i: 1, name: 'logo.png', mime: 'image/png', size: 90, inline: true }
        ]
      });
    }
    if (action === 'folders') return jsonRes({ ok: true, folders: [] });
    if (action === 'status') return jsonRes({ ok: true, configured: true, accounts: [{ id: 'acc', label: 'info@pishtaj.ir' }] });
    if (action === 'seen') return jsonRes({ ok: true, updated: 1 });
    return jsonRes({ ok: true });
  }
  async function settle(n) { for (let k = 0; k < (n || 25); k++) await new Promise((r) => setImmediate(r)); }

  async function bootSandbox(mutate) {
    const s2 = makeSandbox();
    const st = { saves: [], uploads: [], commands: [] };
    s2.__data['ptf_crm_customers'] = [
      { cd: 'CUST-1001', co: 'شرکت الف', people: [{ nm: 'رضا احمدی', mails: [{ n: 'reza@alfaco.ir' }] }] },
      { cd: 'CUST-1002', co: 'شرکت ب', people: [{ nm: 'سارا', mails: [{ n: 'sara@betaco.com' }] }] }
    ];
    s2.fetch = (url, init) => {
      const m = /[?&]action=([a-z_]+)/.exec(String(url));
      const action = m ? m[1] : '';
      if (action === 'attachment') { st.attachFetches = (st.attachFetches || 0) + 1; return Promise.resolve(blobRes()); }
      if (action === 'delete_rfq_attachment') { st.deletes = st.deletes || []; st.deletes.push(JSON.parse(init.body)); return Promise.resolve(jsonRes({ ok: true })); }
      return Promise.resolve(mailRes(action, init && init.body));
    };
    s2.uploadFile = (f, folder, cb) => {
      st.uploads.push({ name: f.name, folder: folder });
      cb({ ok: true, key: 'rfqatt/2026-12/' + f.name, name: f.name, size: f.size, mode: 'arvan', contentType: f.type });
    };
    s2.ptfSalesDomainCommand = (action, payload) => {
      st.commands.push({ action, payload });
      return Promise.resolve({ state: 'acked', response: { result: {} } });
    };
    if (mutate) mutate(s2, st);
    /* open the message through the real code path (api read → _selMsg) */
    s2.mailOpenUid(42);
    await settle(12);
    return { s2, st };
  }

  const D1 = await bootSandbox();
  D1.s2.__els['mailRfqBody'] = D1.s2.__el('mailRfqBody');
  D1.s2.mailConvertToRfq();
  const modalHtml = D1.s2.__created[0] || '';
  T('D1 مودال تبدیل با همهٔ فیلدهای لازم باز می‌شود و موضوع از پیشوند Re/Fwd پاک شده',
    /id="mailRfqCust"/.test(modalHtml) && /id="mailRfqCon"/.test(modalHtml) &&
    /id="mailRfqCat"/.test(modalHtml) && /id="mailRfqInq"/.test(modalHtml) &&
    /id="mailRfqSubj"/.test(modalHtml) && /id="mailRfqDueJ"/.test(modalHtml) &&
    /id="mailRfqText"/.test(modalHtml) && /id="mailRfqAttCat"/.test(modalHtml) &&
    modalHtml.indexOf('value="استعلام ۲۰۰ شاخه لوله A106"') > -1,
    modalHtml.slice(0, 200));
  T('D1b فقط پیوست غیر-inline در فهرست انتخاب است (لوگو/امضای inline نیست)',
    /id="mailRfqAtt_0"/.test(modalHtml) && modalHtml.indexOf('id="mailRfqAtt_1"') < 0,
    (modalHtml.match(/mailRfqAtt_\d+/g) || []).join(','));
  /* پرکردن فرم (همان idهایی که مودال واقعی می‌سازد) */
  D1.s2.__el('mailRfqCust').value = 'CUST-1001';
  D1.s2.__el('mailRfqCon').value = '0';
  D1.s2.__el('mailRfqCat').value = 'پایپینگ';
  D1.s2.__el('mailRfqInq').value = 'INQ-778';
  D1.s2.__el('mailRfqSubj').value = 'استعلام ۲۰۰ شاخه لوله A106';
  D1.s2.__el('mailRfqDueJ').value = '1405/04/19';
  D1.s2.__el('mailRfqText').value = 'متن استعلام تستی';
  D1.s2.__el('mailRfqAttCat').value = 'inq';
  D1.s2.__el('mailRfqAtt_0').checked = true;
  D1.s2.__el('mailRfqAtt_1').checked = true; /* ایندکس ۱ در فهرست فیلترشده وجود ندارد → نادیده */
  D1.s2.__el('mailRfqStatus');
  D1.s2.__el('mailRfqGo');
  /* رهگیری ذخیره */
  D1.s2.ptfEntitySaveCollection = (coll, arr, opts) => {
    D1.st.saves.push({ coll, rec: arr[0], opts });
    if (opts && opts.cb) opts.cb({ state: 'acked' });
    return { mode: 'command' };
  };
  D1.s2.mailRfqSubmit();
  await settle(60);

  const saved = D1.st.saves[0];
  T('D2 رکورد درخواست ساخته و از مسیر تأییدشدهٔ ptfEntitySaveCollection ذخیره شد',
    !!saved && saved.coll === 'ptf_crm_rfqs' && saved.rec.cd === 'RFQ-1001' && saved.opts.reason === 'mail-to-rfq',
    JSON.stringify(saved && saved.rec && saved.rec.cd));
  T('D3 مشخصات درخواست از ایمیل: مشتری/مخاطب/حوزه/شماره کارفرما/موضوع پاک‌شده/متنی/مهلت ISO',
    saved && saved.rec.custCd === 'CUST-1001' && saved.rec.co === 'شرکت الف' &&
    saved.rec.con === 'رضا احمدی' && saved.rec.ca === 'پایپینگ' &&
    saved.rec.inqNo === 'INQ-778' && saved.rec.subj === 'استعلام ۲۰۰ شاخه لوله A106' &&
    saved.rec.inqText === 'متن استعلام تستی' && saved.rec.dueISO === '2027-01-08' &&
    saved.rec.st === 'st1' && saved.rec.files && Array.isArray(saved.rec.files.oth),
    JSON.stringify(saved && saved.rec));
  T('D4 منبع رکورد و ردیابی ایمیل مبدأ ثبت شده است',
    saved && saved.rec.src === 'email' && saved.rec.emailFrom === 'reza@alfaco.ir' &&
    saved.rec.emailMsgId === '<m1@alfaco.ir>' && saved.rec.emailSubject.indexOf('استعلام') > -1);
  T('D5 پیوست inline (لوگوی امضا) انتقال داده نشد؛ فقط پیوست واقعی آپلود و ثبت شد',
    D1.st.uploads.length === 1 && D1.st.uploads[0].name === 'datasheet.pdf' &&
    D1.st.uploads[0].folder === 'rfqatt' &&
    D1.st.commands.length === 1 &&
    D1.st.commands[0].payload.rfqId === 'RFQ-1001' &&
    D1.st.commands[0].payload.category === 'inq' &&
    D1.st.commands[0].payload.file.key === 'rfqatt/2026-12/datasheet.pdf',
    JSON.stringify({ up: D1.st.uploads, cmd: D1.st.commands }));
  T('D6 پیوند ایمیل↔درخواست ذخیره شد (نشان در فهرست ایمیل) و audit ثبت شد',
    (D1.s2.__data['ptf_mail_rfq_links'] || []).some((x) => x && x.cd === 'RFQ-1001') &&
    D1.s2.__audit.some((a) => a.ref === 'RFQ-1001'));

  /* D7) گارد TMP: آفلاین نباید درخواست بسازد */
  const D2 = await bootSandbox((s3) => { s3.genCode = (p) => 'TMP-' + p + '-' + Date.now(); });
  D2.s2.__el('mailRfqCust').value = 'CUST-1001';
  D2.s2.__el('mailRfqCon').value = '';
  D2.s2.__el('mailRfqCat').value = 'پایپینگ';
  D2.s2.__el('mailRfqSubj').value = 'استعلام';
  D2.s2.__el('mailRfqText').value = '';
  D2.s2.__el('mailRfqStatus');
  D2.s2.__el('mailRfqGo');
  D2.s2.mailConvertToRfq();
  let saved2 = 0;
  D2.s2.ptfEntitySaveCollection = () => { saved2++; return { mode: 'command' }; };
  D2.s2.mailRfqSubmit();
  await settle(10);
  T('D7 بدون شمارهٔ رسمی سرور (TMP-RFQ) هیچ درخواستی ساخته نمی‌شود و دلیلش گفته می‌شود',
    saved2 === 0 && /شمارهٔ رسمی درخواست از سرور دریافت نشد/.test(D2.s2.__el('mailRfqStatus').innerHTML));

  /* D8) بدون مشتری نباید ثبت شود */
  const D3 = await bootSandbox();
  D3.s2.__els['mailRfqBody'] = D3.s2.__el('mailRfqBody');
  D3.s2.mailConvertToRfq();
  D3.s2.__el('mailRfqCust').value = '';
  D3.s2.__el('mailRfqSubj').value = 'استعلام';
  D3.s2.__el('mailRfqStatus');
  D3.s2.__el('mailRfqGo');
  let saved3 = 0;
  D3.s2.ptfEntitySaveCollection = () => { saved3++; return { mode: 'command' }; };
  D3.s2.mailRfqSubmit();
  await settle(8);
  T('D8 نبود مشتری: ثبت متوقف و پیام راهنما داده می‌شود',
    saved3 === 0 && /مشتری/.test(D3.s2.__el('mailRfqStatus').innerHTML));

  /* ─────────────── جمع‌بندی ─────────────── */
  console.log('');
  console.log('══ نتیجه: ' + pass + ' PASS / ' + fail + ' FAIL ══');
  if (fail) { console.log('❌ تستر ۷۲۷ قرمز است'); process.exit(1); }
  console.log('✅ tester727 — همهٔ چک‌ها سبز (MAIL-PAGE-10 + MAIL-TO-RFQ)');
})().catch((e) => {
  console.log('FAIL uncaught — ' + ((e && e.stack) || e));
  console.log('══ نتیجه: ' + pass + ' PASS / ' + (fail + 1) + ' FAIL ══');
  process.exit(1);
});
