/* گام ۳ — سرنخ‌ها: همان قاعدهٔ «سایر + متن» (crm/leads.js — v34.39.70) */
'use strict';
const { createEnv } = require('./lib/crm-env');
const { test, eq, ok, contains } = require('./lib/assert');

function bootLeads(data) {
  const env = createEnv({ data: data || {}, confirm: true });
  env.load('crm/offers.js');   /* منبع واحد PTF_CUST_INDS + توابع نرمال‌سازی */
  env.load('crm/leads.js');
  return env;
}

test('۳-الف) مودال لید: ۷ صنعت + فیلد متنی سایر (پنهان در حالت پیش‌فرض)', () => {
  const env = bootLeads();
  env.window.showLeadModal();
  const sel = env.$('#nLInd');
  eq(sel.options.length, 7, 'تعداد گزینه‌ها');
  eq(sel.options[sel.options.length - 1].value, 'سایر', 'آخرین گزینه سایر است');
  ok(env.$('#nLIndOther'), 'فیلد متنی ساخته شد');
  eq(env.$('#nLIndOtherFld').style.display, 'none', 'پنهان است');
});

test('۳-ب) ذخیره لید با «سایر» و بدون متن مسدود می‌شود', () => {
  const env = bootLeads();
  env.window.showLeadModal();
  env.$('#nLCo').value = 'لید آزمایشی';
  env.$('#nLInd').value = 'سایر';
  env.window.saveLead(null);
  eq((env.store.ptf_crm_leads || []).length, 0, 'لید ذخیره نشد');
  ok(env.calls.alerts.some((a) => a.indexOf('سایر') > -1), 'پیام اعتبارسنجی');
});

test('۳-ج) ذخیره لید با «سایر + متن» هر دو مقدار را نگه می‌دارد', () => {
  const env = bootLeads();
  env.window.showLeadModal();
  env.$('#nLCo').value = 'لید آزمایشی';
  env.$('#nLInd').value = 'سایر';
  env.$('#nLIndOther').value = 'کاشی و سرامیک';
  env.window.saveLead(null);
  const l = env.store.ptf_crm_leads[0];
  ok(l, 'لید ذخیره شد');
  eq(l.ind, 'سایر', 'ind');
  eq(l.indOther, 'کاشی و سرامیک', 'indOther');
});

test('۳-د) ویرایش لید: مقدار سایر و متن بازیابی می‌شوند', () => {
  const env = bootLeads({ ptf_crm_leads: [{ cd: 'LEAD-1', co: 'لید', stage: 'new', ind: 'سایر', indOther: 'نساجی', hist: [], firstISO: '2026-12-01' }] });
  env.window.showLeadModal('LEAD-1');
  eq(env.$('#nLInd').value, 'سایر', 'سلکت');
  eq(env.$('#nLIndOther').value, 'نساجی', 'متن');
  eq(env.$('#nLIndOtherFld').style.display, '', 'فیلد باز');
});

test('۳-ه) تبدیل لید به مشتری: ind و indOther منتقل می‌شوند', () => {
  const env = bootLeads({ ptf_crm_leads: [{ cd: 'LEAD-2', co: 'شرکت کاشی', stage: 'won', ind: 'سایر', indOther: 'کاشی', person: 'آقای الف', hist: [], firstISO: '2026-12-01' }] });
  env.window.renderLeads = function () {};
  env.window.leadConvert('LEAD-2');
  const c = (env.store.ptf_crm_customers || [])[0];
  ok(c, 'مشتری ساخته شد');
  eq(c.ind, 'سایر', 'ind منتقل شد');
  eq(c.indOther, 'کاشی', 'indOther منتقل شد (قبلاً گم می‌شد)');
});

module.exports = {};
