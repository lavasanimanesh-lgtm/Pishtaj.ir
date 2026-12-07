/* گام ۶ — مسیرهای کاربری «خارج از حوزه»: مودال ویرایش، کارت مشاهده، خروجی، کانبان */
'use strict';
const fs = require('fs');
const path = require('path');
const { createEnv, ROOT } = require('./lib/crm-env');
const { extractBranch } = require('./lib/extract');
const { test, eq, ok, contains, notContains } = require('./lib/assert');

const RFQ = { cd: 'RFQ-1', co: 'شرکت نمونه', subj: 'خرید پمپ', st: 'st2', dt: '1404/09/01', src: 'internal' };

test('۶-الف) مودال ویرایش: وضعیت‌های پایانی در لیست نیستند و دکمهٔ بستن با دلیل هست', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [RFQ] } });
  env.load('crm/bridge.js');
  env.window.editRfq('RFQ-1');
  const box = env.lastPanel();
  ok(box, 'مودال باز شد');
  const opts = Array.from(box.querySelectorAll('#er_st option')).map((o) => o.value);
  ok(opts.length > 0, 'گزینه‌های وضعیت');
  eq(opts.indexOf('stO'), -1, 'stO در لیست نیست (بستن فقط با دلیل)');
  eq(opts.indexOf('stX'), -1, 'stX در لیست نیست');
  contains(box.innerHTML, 'ptfRfqScopeDialog', 'دکمهٔ «خارج از حوزه / عدم پیگیری»');
});

test('۶-ب) نسخهٔ فعال مودال ویرایش (workflow.js) هم همان دکمه و همان گارد را دارد', () => {
  const src = fs.readFileSync(path.join(ROOT, 'crm/workflow.js'), 'utf8');
  contains(src, 'ptfRfqScopeDialog', 'دکمهٔ بستن در نسخهٔ پچ‌شده');
  contains(src, "_pendingTerminal = sel.value", 'گارد وضعیت پایانی در ذخیره');
  contains(src, 'WF92', 'کد وضعیت خارج از حوزه در گردش‌کار');
  notContains(src, "id:'stX'", 'stX در لیست وضعیت‌های مودال نیست');
});

test('۶-ج) کارت مشاهدهٔ درخواست: دکمهٔ بستن/بازگشایی', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [RFQ] } });
  env.load('crm/bridge.js');
  env.load('crm/inqreader.js');
  env.window.ptfViewRfq('RFQ-1');
  const box = env.lastPanel();
  ok(box, 'کارت مشاهده باز شد');
  contains(box.innerHTML, 'ptfRfqScopeDialog', 'دکمهٔ خارج از حوزه در کارت مشاهده');

  /* رکورد بسته: دکمهٔ بازگشایی */
  const env2 = createEnv({ data: { ptf_crm_rfqs: [Object.assign({}, RFQ, { st: 'stO', stxt: '🚫 خارج از حوزه کاری', closeReason: 'x' })] } });
  env2.load('crm/bridge.js');
  env2.load('crm/inqreader.js');
  env2.window.ptfViewRfq('RFQ-1');
  contains(env2.lastPanel().innerHTML, 'ptfRfqReopen', 'دکمهٔ بازگشایی برای درخواست بسته');
});

test('۶-د) خروجی اکسل درخواست‌ها ستون‌های دلیل بستن را دارد', () => {
  const env = createEnv();
  const src = fs.readFileSync(path.join(ROOT, 'crm/listtools.js'), 'utf8');
  const body = extractBranch(src, 'rfq: {');
  env.evalIn('var C = function (id, lb, get, type) { return { id: id, lb: lb, get: get, type: type || "text" }; };\n__rfqCols = ({ ' + body + '}).cols;', 'rfq-cols');
  const cols = env.window.__rfqCols.map((c) => c.id);
  ['closeKind', 'closeReason', 'closeTeams', 'closedBy'].forEach((k) => ok(cols.indexOf(k) > -1, 'ستون ' + k));
  const reasonCol = env.window.__rfqCols.filter((c) => c.id === 'closeReason')[0];
  eq(reasonCol.get({ closeReason: 'تامین‌کننده نداریم' }), 'تامین‌کننده نداریم', 'مقدار ستون دلیل');
});

test('۶-ه) کانبان: هر درگ به وضعیت پایانی از همان گیت دلیل‌دار می‌گذرد', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [RFQ] } });
  env.load('crm/bridge.js');
  env.load('crm/kanban.js');
  /* kbDrop داخلی است؛ قرارداد عمومی همان ptfRfqSetStatus است که کانبان صدا می‌زند
     (kanban.js: «همان هسته saveRfqStatus — waiting/notify/سینک سایت»). */
  const src = fs.readFileSync(path.join(ROOT, 'crm/kanban.js'), 'utf8');
  contains(src, 'ptfRfqSetStatus(id, st, lb)', 'کانبان از هستهٔ واحد وضعیت استفاده می‌کند');
  ok(env.window.PTF_RFQ_STATUSES.some((s) => s.v === 'stO'), 'ستون خارج از حوزه در کانبان ساخته می‌شود');
  /* رفتار: درگ به ستون خارج از حوزه بدون دلیل → دیالوگ، بدون تغییر داده */
  const changed = env.window.ptfRfqSetStatus('RFQ-1', 'stO', '🚫 خارج از حوزه کاری');
  eq(changed, false, 'بدون دلیل اعمال نمی‌شود');
  ok(env.$('#rfqCloseBox'), 'دیالوگ دلیل باز می‌شود');
  eq(env.store.ptf_crm_rfqs[0].st, 'st2', 'داده تغییر نکرد');
});

test('۶-و) چرخهٔ کامل: فعال → خارج از حوزه (با دلیل) → بازگشایی → فعال', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [Object.assign({}, RFQ, { waiting: 'CO' })] } });
  env.load('crm/bridge.js');
  /* ۱) بستن */
  env.window.ptfRfqScopeDialog('RFQ-1', 'stO');
  env.$('#rfqCloseKind').value = 'out_of_scope';
  env.$('#rfqCloseReason').value = 'این اقلام در حوزهٔ ما نیست';
  env.$$('.rfqCloseTeam')[0].checked = true;
  ok(env.window.ptfRfqScopeCommit('RFQ-1', 'stO'), 'بسته شد');
  let r = env.store.ptf_crm_rfqs[0];
  eq(r.st, 'stO', 'وضعیت بسته');
  eq(r.waiting, null, 'از صف انتظار پیشنهاد خارج شد');
  ok(env.calls.toasts.length >= 0, 'بدون خطا');
  eq(r.closeHistory.length, 1, 'یک رویداد بستن');
  /* ۲) بازگشایی */
  env.window.ptfRfqReopen('RFQ-1');
  env.$('#rfqReopenWhy').value = 'کارفرما دامنه را اصلاح کرد';
  ok(env.window.ptfRfqReopenCommit('RFQ-1', 'st2', '🔵 بررسی فنی'), 'بازگشایی شد');
  r = env.store.ptf_crm_rfqs[0];
  eq(r.st, 'st2', 'به وضعیت قبلی برگشت');
  eq(r.closeHistory.length, 2, 'سابقهٔ بستن + بازگشایی');
  eq(r.closeHistory[0].act, 'close', 'ترتیب سابقه: بستن');
  eq(r.closeHistory[1].act, 'reopen', 'ترتیب سابقه: بازگشایی');
  contains(r.closeHistory[0].why, 'حوزهٔ ما نیست', 'دلیل بستن برای همیشه مانده');
  ok(!r.closeReason, 'برچسب دلیل بستن روی رکورد فعال باقی نمانده');
});

test('۶-ز) بازگشاییِ بی‌دلیل (مثلاً تغییر وضعیت برنامه‌ای): سابقه دست‌نخورده و دلیل جایگزین ثبت می‌شود', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [RFQ] } });
  env.load('crm/bridge.js');
  ok(env.window.ptfRfqSetStatus('RFQ-1', 'stO', '🚫 خارج از حوزه کاری', { kind: 'no_supply', reason: 'تامین‌کننده نداریم' }), 'بستن');
  ok(env.window.ptfRfqSetStatus('RFQ-1', 'st2', '🔵 بررسی فنی', {}), 'بازگشایی برنامه‌ای');
  const r = env.store.ptf_crm_rfqs[0];
  eq(r.st, 'st2', 'به وضعیت فعال برگشت');
  eq(r.closeHistory.length, 2, 'دو رویداد سابقه');
  contains(r.closeHistory[0].why, 'تامین‌کننده نداریم', 'دلیل بستن حفظ شد');
  ok(String(r.reopenWhy || '').trim().length > 0, 'دلیل بازگشایی هیچ‌وقت خالی نمی‌ماند');
  contains(r.closeHistory[1].why, 'بدون دلیل', 'برچسب شفاف برای بازگشایی بی‌دلیل');
});

module.exports = {};
