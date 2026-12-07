/* گام ۲ — هم‌سانی مسیر قدیمی (crm/index.html): مودال cMd، saveCust، سورت، فهرست، ورود اکسل */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { read, extractFunction, extractBranch } = require('./lib/extract');
const { test, eq, ok, contains, notContains } = require('./lib/assert');

const HTML = read('crm/index.html');

function envWith(extraStubs) {
  const env = createEnv();
  Object.keys(extraStubs || {}).forEach((k) => { env.window[k] = extraStubs[k]; });
  return env;
}

/* توابع کمکی صنعت در offers.js تعریف شده‌اند و در صفحهٔ واقعی همیشه بارگذاری می‌شوند؛
   پس محیط تست هم ابتدا همان فایل را بار می‌کند تا تست، رفتار واقعی صفحه را بسنجد. */
function loadLegacy(env, names) {
  env.load('crm/offers.js');
  const src = names.map((n) => extractFunction(HTML, n)).join('\n');
  env.evalIn(src, 'legacy-funcs');
  return env;
}

test('۲-الف) مودال قدیمی cMd: هفت صنعت + فیلد متنی «سایر»', () => {
  const env = createEnv();
  const body = extractBranch(HTML, "else if (id === 'cMd')");
  env.evalIn('__cMdHtml = function(){ var html = ""; ' + body + ' return html; };', 'cMd');
  const html = env.window.__cMdHtml();
  const dom = env.document.createElement('div');
  dom.innerHTML = html;
  const sel = dom.querySelector('#nCInd');
  ok(sel, 'سلکت nCInd ساخته شد');
  eq(sel.options.length, 7, 'تعداد گزینه‌های صنعت در مودال قدیمی');
  ok(Array.from(sel.options).some((o) => o.value === 'سایر'), 'گزینه سایر وجود دارد');
  ok(dom.querySelector('#nCIndOther'), 'فیلد متنی سایر در مودال قدیمی');
  contains(sel.getAttribute('onchange'), "ptfIndOtherToggle('nCInd','nCIndOtherFld')", 'onchange به toggle عمومی وصل است');
});

test('۲-ب) saveCust قدیمی: «سایر» بدون متن مسدود، با متن ثبت می‌شود', () => {
  const env = createEnv();
  env.window.ptfAllocCustCode = function () { return 'CUST-X'; };
  env.window.ptfIndNorm = undefined; /* مسیر fallback هم باید کار کند */
  loadLegacy(env, ['saveCust']);
  env.evalIn('document.body.insertAdjacentHTML("beforeend", \'<input id="nCComp"><input id="nCEn"><select id="nCInd"><option>سایر</option></select><input id="nCIndOther"><input id="nCCon"><input id="nCPh">\');');
  env.$('#nCComp').value = 'شرکت قدیمی';
  env.$('#nCInd').value = 'سایر';
  env.$('#nCIndOther').value = '';
  env.window.saveCust();
  eq(env.store.ptf_crm_customers.length, 0, 'بدون متن، ثبت نشد');
  eq(env.calls.alerts.length, 1, 'پیام اعتبارسنجی داده شد');
  env.$('#nCIndOther').value = 'کاشی و سرامیک';
  env.window.saveCust();
  const c = env.store.ptf_crm_customers[0];
  ok(c, 'با متن ثبت شد');
  eq(c.ind, 'سایر', 'ind');
  eq(c.indOther, 'کاشی و سرامیک', 'indOther');
});

test('۲-ج) سورت صنعت روی برچسب نمایشی و شامل متن «سایر» است', () => {
  const env = createEnv();
  loadLegacy(env, ['ptfCustSortVal']);
  const a = env.window.ptfCustSortVal({ ind: 'سایر', indOther: 'داروسازی' }, 'ind');
  const b = env.window.ptfCustSortVal({ ind: 'سایر', indOther: 'کاشی' }, 'ind');
  const c = env.window.ptfCustSortVal({ ind: 'فولاد' }, 'ind');
  eq(a, 'سایر — داروسازی', 'برچسب ترکیبی');
  ok(a.localeCompare(b, 'fa') < 0, 'تفکیک داخل گروه سایر');
  ok(c !== a && c !== b, 'صنعت استاندارد برچسب ترکیبی ندارد');
  /* همهٔ «سایر»ها در سورت کنار هم می‌مانند (گروه پایدار) */
  env.evalIn(extractFunction(HTML, 'ptfCustSortBy'), 'sortBy');
  var list = env.window.ptfCustSortBy([{ ind: 'فولاد' }, { ind: 'سایر', indOther: 'کاشی' }, { ind: 'سایر', indOther: 'داروسازی' }], 'ind', 'asc');
  var inds = list.map(function (x) { return x.ind; });
  var firstOther = inds.indexOf('سایر');
  ok(firstOther >= 0, 'رکوردهای سایر در سورت هستند');
  eq(inds[firstOther + 1], 'سایر', 'ردیف‌های سایر مجاورند');
});

test('۲-د) فهرست قدیمی مشتریان: جستجو با متن سایر و نمایش برچسب کامل', () => {
  const env = createEnv({ data: { ptf_crm_customers: [{ cd: 'C-1', co: 'داروسازی نمونه', ind: 'سایر', indOther: 'داروسازی', con: 'الف', ph: '021' }] } });
  env.window.ptfCustSortNewest = function (l) { return l; };
  env.window.ptfVendorStatusBadge = function () { return ''; };
  env.window.ptfCustDualName = function (c) { return c.co; };
  env.window.ptfCustSortMarks = function () {};
  loadLegacy(env, ['ptfCustSortVal', 'renderCustomers']);
  env.$('#cSrch').value = 'داروسازی';
  env.window.renderCustomers();
  contains(env.$('#cTb').innerHTML, 'داروسازی نمونه', 'جستجو با متن سایر نتیجه داد');
  contains(env.$('#cTb').innerHTML, 'سایر — داروسازی', 'برچسب کامل در ستون صنعت');
});

test('۲-ه) ورود اکسل: صنعت غیراستاندارد به «سایر + متن» نگاشت می‌شود', () => {
  const env = createEnv();
  env.load('crm/offers.js');
  env.evalIn(extractFunction(HTML, 'ptfXlsInd'), 'ptfXlsInd');
  const std = env.window.ptfXlsInd('فولاد');
  eq(std.ind, 'فولاد', 'مقدار استاندارد دست‌نخورده');
  eq(std.indOther, '', 'متن اضافه ندارد');
  const free = env.window.ptfXlsInd('  صنایع غذایی  ');
  eq(free.ind, 'سایر', 'مقدار آزاد به سایر نگاشت شد');
  eq(free.indOther, 'صنایع غذایی', 'متن آزاد در indOther');
  const empty = env.window.ptfXlsInd('', 'نفت و گاز');
  eq(empty.ind, 'نفت و گاز', 'پیش‌فرض ستون خالی');
});

module.exports = {};
