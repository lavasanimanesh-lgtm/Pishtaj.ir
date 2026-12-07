/* گام ۵ — «خارج از حوزه کاری» برای درخواست‌ها (v34.39.70 RFQ-SCOPE-OUT)
   هستهٔ وضعیت در crm/bridge.js، موتور گردش‌کار در crm/workflow.js */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { test, eq, ok, contains, notContains } = require('./lib/assert');

const RFQ = { cd: 'RFQ-1', co: 'شرکت نمونه', subj: 'خرید پمپ', st: 'st2', dt: '1404/09/01', src: 'internal', custCd: 'C1' };

function bootBridge(data) {
  const env = createEnv({ data: Object.assign({ ptf_crm_rfqs: [JSON.parse(JSON.stringify(RFQ))] }, data || {}) });
  env.load('crm/bridge.js');
  return env;
}

test('۵-الف) وضعیت «خارج از حوزه» در منبع واحد وضعیت‌ها ثبت شده است', () => {
  const env = bootBridge();
  const st = env.window.PTF_RFQ_STATUSES;
  ok(Array.isArray(st), 'PTF_RFQ_STATUSES موجود است');
  const scope = st.filter((s) => s.v === 'stO')[0];
  ok(scope, 'کد stO وجود دارد');
  contains(scope.t, 'خارج از حوزه', 'برچسب گویا');
  eq(env.window.PTF_RFQ_TERMINAL.join('|'), 'stO|stX', 'وضعیت‌های پایانی');
  ok(env.window.PTF_RFQ_CLOSE_KINDS.length >= 6, 'فهرست دلایل بستن');
});

test('۵-ب) تغییر وضعیت به «خارج از حوزه» بدون دلیل انجام نمی‌شود (دیالوگ باز می‌شود)', () => {
  const env = bootBridge();
  const res = env.window.ptfRfqSetStatus('RFQ-1', 'stO', '🚫 خارج از حوزه کاری');
  eq(res, false, 'تغییر وضعیت رد شد');
  eq(env.store.ptf_crm_rfqs[0].st, 'st2', 'وضعیت دست‌نخورده ماند');
  const box = env.$('#rfqCloseBox');
  ok(box, 'دیالوگ دلیل باز شد');
  ok(env.$('#rfqCloseReason'), 'فیلد توضیح');
  ok(env.$('#rfqCloseKind'), 'انتخاب دلیل');
  eq(env.$$('.rfqCloseTeam').length, env.window.PTF_RFQ_REVIEW_TEAMS.length, 'چک‌باکس تیم‌ها');
});

test('۵-ج) ثبت دلیل ناقص رد می‌شود و خطای دیدنی می‌دهد', () => {
  const env = bootBridge();
  env.window.ptfRfqScopeDialog('RFQ-1', 'stO');
  env.$('#rfqCloseReason').value = '  ';
  const res = env.window.ptfRfqScopeCommit('RFQ-1', 'stO');
  eq(res, false, 'ثبت نشد');
  eq(env.store.ptf_crm_rfqs[0].st, 'st2', 'وضعیت تغییر نکرد');
  eq(env.$('#rfqCloseErr').style.display, '', 'خطا نمایش داده شد');
});

test('۵-د) بستن با دلیل: متادیتا، سابقه، عدم ساخت فرصت و خروج از صف انتظار', () => {
  const env = bootBridge();
  env.window.ptfRfqScopeDialog('RFQ-1', 'stO');
  env.$('#rfqCloseKind').value = 'no_supply';
  env.$('#rfqCloseReason').value = 'تامین‌کننده‌ای برای این رنج پیدا نشد';
  const teams = env.$$('.rfqCloseTeam');
  teams[0].checked = true; teams[2].checked = true;
  const res = env.window.ptfRfqScopeCommit('RFQ-1', 'stO');
  ok(res, 'ثبت شد');
  const r = env.store.ptf_crm_rfqs[0];
  eq(r.st, 'stO', 'وضعیت');
  eq(r.closeKind, 'no_supply', 'دلیل');
  contains(r.closeReason, 'تامین‌کننده‌ای', 'توضیح');
  eq(r.closeTeams.join('،'), 'فنی،خرید/تامین', 'تیم‌های بررسی');
  eq(r.closedFromSt, 'st2', 'وضعیت پیش از بستن');
  ok(r.closedAtISO && r.closedBy, 'زمان و ثبت‌کننده');
  eq(r.scopeOut, 1, 'پرچم خارج از حوزه');
  eq(r.waiting, null, 'از صف انتظار پیشنهاد بیرون آمد');
  ok((r.closeHistory || []).length === 1, 'سابقهٔ بستن ثبت شد');
  eq(r.closeHistory[0].act, 'close', 'نوع رویداد');
  ok(!env.$('#rfqCloseBox'), 'دیالوگ بسته شد');
  ok(env.calls.audits.length > 0, 'در audit ثبت شد');
});

test('۵-ه) موتور گردش‌کار: وضعیت پایانی بر وضعیت مشتق مقدم است (WF92)', () => {
  const env = createEnv({ data: {
    ptf_crm_rfqs: [{ cd: 'RFQ-1', co: 'شرکت نمونه', st: 'stO', wf: 'WF10' }],
    ptf_crm_offers: [], ptf_crm_projects: [], ptf_crm_invoices: []
  } });
  env.load('crm/workflow.js');
  eq(env.window.wfCompute(env.store.ptf_crm_rfqs[0]), 'WF92', 'کد وضعیت خارج از حوزه');
  contains(env.window.PTF_WF.WF92.lb, 'خارج از حوزه', 'برچسب WF92');
  /* رکورد فعال مثل قبل مشتق می‌شود */
  eq(env.window.wfCompute({ cd: 'X', st: 'st1' }), 'WF10', 'رفتار قبلی حفظ شد');
  /* stX مثل قبل مشتق می‌ماند (تغییر رفتار ناخواسته) */
  eq(env.window.wfCompute({ cd: 'Y', st: 'stX' }), 'WF10', 'stX همان مسیر قبلی');
});

test('۵-و) ردیف فهرست: پرچم‌های فیلتر، دکمهٔ دلیل و اقدام‌های بستن/بازگشایی', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [
    Object.assign({}, RFQ, { cd: 'RFQ-A', st: 'st1', stxt: 'دریافت اولیه' }),
    Object.assign({}, RFQ, { cd: 'RFQ-B', st: 'stO', stxt: '🚫 خارج از حوزه کاری', closeKind: 'out_of_scope', closeReason: 'حوزهٔ ما نیست', closeTeams: ['فنی'], closedBy: 'مدیر' }),
    Object.assign({}, RFQ, { cd: 'RFQ-C', st: 'stX', stxt: 'لغو / مختومه', closeReason: 'لغو کارفرما' })
  ] } });
  env.load('crm/bridge.js');
  /* پنل واقعی درخواست‌ها (نوار فیلتر/تب‌ها در HTML همین تابع ساخته می‌شود) */
  env.$('#panels').innerHTML = env.window.buildRfq();
  env.window.renderRfq();
  const html = env.$('#rTb').innerHTML;
  contains(html, 'data-scopeout="1"', 'پرچم خارج از حوزه روی ردیف');
  contains(html, 'data-closed="1"', 'پرچم بسته‌شده');
  contains(html, 'ptfRfqCloseInfoOpen', 'دکمهٔ دلیل');
  contains(html, 'ptfRfqReopen', 'دکمهٔ بازگشایی برای بسته');
  contains(html, 'ptfRfqScopeDialog', 'دکمهٔ بستن برای فعال');
  /* جستجو با متن دلیل بستن هم ردیف را پیدا می‌کند */
  contains(env.$('#rTb').innerHTML, 'حوزهٔ ما نیست', 'متن دلیل در data-search ردیف هست');
  const sel = env.$('#rOfferFlt');
  ok(sel, 'سلکت فیلتر');
  const vals = Array.from(sel.options).map((o) => o.value);
  ['open', 'closed', 'scopeout'].forEach((v) => ok(vals.indexOf(v) > -1, 'گزینهٔ فیلتر ' + v));
});

test('۵-ز) فیلتر «خارج از حوزه» فقط ردیف‌های مربوط را نشان می‌دهد', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [
    Object.assign({}, RFQ, { cd: 'RFQ-A', st: 'st1' }),
    Object.assign({}, RFQ, { cd: 'RFQ-B', st: 'stO', closeKind: 'out_of_scope', closeReason: 'x' })
  ] } });
  env.load('crm/bridge.js');
  env.$('#panels').innerHTML = env.window.buildRfq();
  env.window.renderRfq();
  eq(env.$('#rOfferFlt').getAttribute('onchange'), 'ptfRfqOfferFlt(this.value)', 'وصل‌شدن سلکت به مسیر state');
  env.$('#rOfferFlt').value = 'scopeout';
  env.window.ptfRfqOfferFlt(env.$('#rOfferFlt').value);
  eq(env.window._rOfferFlt, 'scopeout', 'state فیلتر ثبت شد');
  const rows = env.$$('#rTb tr[data-has-offer]');
  const visible = rows.filter((tr) => tr.getAttribute('data-scopeout') === '1');
  eq(visible.length, 1, ' فقط یک ردیف خارج از حوزه');
  /* پنهان‌سازی از مسیر ptfSetRowVisible/class/hidden انجام می‌شود (نه لزوماً style) */
  const hidden = rows.filter((tr) => tr.getAttribute('data-scopeout') !== '1')
    .filter((tr) => tr.hidden === true || tr.style.display === 'none' || tr.classList.contains('ptf-filter-hidden'));
  eq(hidden.length, 1, 'ردیف فعال پنهان شد');
});

test('۵-ح) بازگشایی با دلیل: وضعیت برمی‌گردد، سابقه می‌ماند و برچسب‌ها پاک می‌شوند', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [Object.assign({}, RFQ, {
    st: 'stO', closeKind: 'out_of_scope', closeReason: 'حوزهٔ ما نبود', closeTeams: ['فنی'],
    closedBy: 'مدیر', closedAtISO: '2026-12-01T10:00:00Z', closedFromSt: 'st2', scopeOut: 1,
    closeHistory: [{ t: '2026-12-01T10:00:00Z', by: 'مدیر', act: 'close', st: 'stO', kind: 'out_of_scope', why: 'حوزهٔ ما نبود' }]
  })] } });
  env.load('crm/bridge.js');
  env.window.ptfRfqReopen('RFQ-1');
  ok(env.$('#rfqReopenBox'), 'دیالوگ بازگشایی');
  env.$('#rfqReopenWhy').value = 'کارفرما مشخصات را اصلاح کرد';
  ok(env.window.ptfRfqReopenCommit('RFQ-1', 'st2', '🔵 بررسی فنی'), 'بازگشایی ثبت شد');
  const r = env.store.ptf_crm_rfqs[0];
  eq(r.st, 'st2', 'وضعیت قبلی برگشت');
  eq(r.closeKind, '', 'دلیل بستن پاک شد');
  eq(r.closeReason, '', 'توضیح پاک شد');
  eq(r.closeTeams.length, 0, 'تیم‌ها پاک شدند');
  eq(r.scopeOut, undefined, 'پرچم خارج از حوزه برداشته شد');
  contains(r.reopenWhy, 'اصلاح', 'دلیل بازگشایی');
  eq(r.closeHistory.length, 2, 'سابقهٔ بستن حفظ و بازگشایی اضافه شد');
  eq(r.closeHistory[1].act, 'reopen', 'نوع رویداد دوم');
});

test('۵-ط) مودال دلیل بستن: اطلاعات کامل و دکمهٔ بازگشایی', () => {
  const env = createEnv({ data: { ptf_crm_rfqs: [Object.assign({}, RFQ, {
    st: 'stO', stxt: '🚫 خارج از حوزه کاری', closeKind: 'policy', closeReason: 'ریسک تحریم',
    closeTeams: ['بازرگانی', 'مدیریت'], closedBy: 'مدیرعامل', closedAtISO: '2026-12-02T09:30:00Z', closedFromSt: 'st2'
  })] } });
  env.load('crm/bridge.js');
  env.window.ptfRfqCloseInfoOpen('RFQ-1');
  const box = env.$('#rfqCloseInfoBox');
  ok(box, 'کارت دلیل باز شد');
  contains(box.innerHTML, 'مغایر با سیاست شرکت', 'دلیل خوانا');
  contains(box.innerHTML, 'ریسک تحریم', 'توضیح');
  contains(box.innerHTML, 'بازرگانی، مدیریت', 'تیم‌ها');
  contains(box.innerHTML, 'مدیرعامل', 'ثبت‌کننده');
  contains(box.innerHTML, 'ptfRfqReopen', 'دکمهٔ بازگشایی');
});


test('۵-ی) یادآور/مهلت و مصرف‌کننده‌های «بسته» درخواست خارج از حوزه را بسته می‌بینند', () => {
  const fs = require('fs');
  const path = require('path');
  const { ROOT } = require('./lib/crm-env');
  const env = createEnv({ data: { ptf_crm_rfqs: [Object.assign({}, RFQ, { st: 'stO', dueISO: '2026-12-01' })] } });
  env.load('crm/bridge.js');
  eq(env.window.ptfRfqDueState(env.store.ptf_crm_rfqs[0]), null, 'بج مهلت برای درخواست بسته ساخته نمی‌شود');
  const musts = [
    ['crm/oppo.js', "rfq.st === 'stO'", 'موتور فرصت‌ها'],
    ['crm/salesfiles.js', "rfq.st === 'stO'", 'پروندهٔ فروش (تشخیص لغو)'],
    ['crm/salesfiles.js', "'stX', 'stO'", 'پروندهٔ فروش (وضعیت هدف)'],
    ['crm/scoring.js', "'stX', 'stO'", 'امتیازدهی'],
    ['crm/buycompare.js', "'stX','stO'", 'مقایسهٔ خرید'],
    ['crm/customer-summary.js', "'stX', 'stO'", 'خلاصهٔ مشتری (رنگ وضعیت)']
  ];
  musts.forEach(([file, needle, label]) => {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (src.indexOf(needle) < 0) throw new Error(label + ' — وضعیت stO در ' + file + ' لحاظ نشده');
  });
});

module.exports = {};
