/* گام ۴ — مصرف‌کننده‌های صنعت: خلاصهٔ مشتری، ادغام، خروجی، کارت ویزیت AI، فرم سایت */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { test, eq, ok, contains } = require('./lib/assert');

test('۴-الف) خلاصهٔ مشتری (customer-summary) برچسب کامل را می‌سازد', () => {
  const env = createEnv({ data: { ptf_crm_customers: [{ cd: 'CUST-9', co: 'داروسازی', ind: 'سایر', indOther: 'داروسازی', people: [] }] } });
  env.window.ptfCanAccess = function () { return true; };  /* دسترسی کامل خواندن (نقش admin) */
  env.window.roleDef = function () { return { sellPrice: true }; };
  env.load('crm/offers.js');
  env.load('crm/customer-summary.js');
  const api = env.window.PTF && env.window.PTF.customerSummary;
  ok(api && typeof api.build === 'function', 'API خلاصه بارگذاری شد');
  const m = api.build('CUST-9');
  eq(m.ok, true, 'ساخت خلاصه موفق');
  eq(m.customer.industry, 'سایر — داروسازی', 'صنعت با متن');
});

test('۴-ب) ادغام مشتریان: فیلد متن صنعت در ویزارد هست و برچسب بی‌متن نمی‌ماند', () => {
  const env = createEnv();
  env.load('crm/offers.js');
  env.window.canMerge = function () { return true; };
  env.load('crm/custmerge.js');
  ok(env.window.ptfMergeWizard, 'ویزارد ادغام بارگذاری شد');
  const custs = env.store.ptf_crm_customers = [
    { cd: 'C1', co: 'مقصد', ind: 'سایر', indOther: '', people: [] },
    { cd: 'C2', co: 'مبدأ', ind: 'سایر', indOther: 'کاشی', people: [] }
  ];
  env.window.ptfMergeWizard('C1', 'C2');
  const wiz = env.lastPanel();
  ok(wiz, 'ویزارد باز شد');
  contains(wiz.innerHTML, 'متن صنعت', 'فیلد متن صنعت در ویزارد');
  env.window.ptfMergeCommit();
  const keep = custs.filter((c) => c.cd === 'C1')[0];
  eq(keep.ind, 'سایر', 'صنعت مقصد');
  eq(keep.indOther, 'کاشی', 'متن از رکورد ادغام‌شونده به ارث رسید');
});

test('۴-ج) خروجی فهرست: ستون صنعت تمام رکوردها را با برچسب کامل می‌گیرد', () => {
  const env = createEnv({ data: { ptf_crm_customers: [
    { cd: 'C1', co: 'الف', ind: 'سایر', indOther: 'داروسازی' },
    { cd: 'C2', co: 'ب', ind: 'فولاد' }
  ] } });
  env.load('crm/offers.js');
  const src = require('fs').readFileSync(require('path').join(require('./lib/crm-env').ROOT, 'crm/listtools.js'), 'utf8');
  const body = require('./lib/extract').extractBranch(src, 'cust: {');
  env.evalIn('var C = function (id, lb, get, type) { return { id: id, lb: lb, get: get, type: type || "text" }; };\n__custCols = ({ ' + body + '}).cols;', 'listtools-cols');
  const cols = env.window.__custCols;
  const ind = cols.filter((c) => c.id === 'ind')[0];
  ok(ind, 'ستون صنعت پیدا شد');
  eq(ind.get(env.store.ptf_crm_customers[0]), 'سایر — داروسازی', 'ردیف سایر');
  eq(ind.get(env.store.ptf_crm_customers[1]), 'فولاد', 'ردیف استاندارد');
});

test('۴-د) نگاشت متن آزاد به جفت صنعت (کارت ویزیت / فرم سایت)', () => {
  const env = createEnv();
  env.load('crm/offers.js');
  const p1 = env.window.ptfBizIndPair('داروسازی');
  eq(p1.ind, 'سایر', 'متن آزاد → سایر');
  eq(p1.indOther, 'داروسازی', 'متن در indOther');
  const p2 = env.window.ptfBizIndPair('پتروشیمی');
  eq(p2.ind, 'پتروشیمی', 'مقدار استاندارد');
  eq(p2.indOther, '', 'بدون متن اضافه');
  const p3 = env.window.ptfBizIndPair('', 'آب');
  eq(p3.ind, 'آب', 'fallback');
  const p4 = env.window.ptfBizIndPair('');
  eq(p4.ind, 'سایر', 'پیش‌فرض نهایی');
});

module.exports = {};
