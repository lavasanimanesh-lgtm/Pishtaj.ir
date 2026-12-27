#!/usr/bin/env node
'use strict';
/* تست دودی رابط کاربری (jsdom) — همه ابزارها باز و محاسبه می‌شوند.
   اجرا: node tests/ui-smoke.js   (نیازمند: npm install --prefix tests jsdom) */

const path = require('path');
const fs = require('fs');
const { JSDOM } = require('jsdom');

const WWW = path.join(__dirname, '../app/assets/www');
const html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name, detail === undefined ? '' : '→ ' + detail); }
}

const dom = new JSDOM(html, {
  url: 'http://localhost/app/',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  resources: undefined,
  beforeParse(win) {
    win.scrollTo = () => {};
    win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
    // فونت‌ها و CSS در jsdom بارگذاری نمی‌شوند — بی‌اثر است
  }
});

const win = dom.window;
// اسکریپت‌ها به‌صورت فایل جدا هستند؛ دستی تزریق می‌کنیم (jsdom منابع را نمی‌خواند)
['engine.js', 'app.js'].forEach(f => {
  const code = fs.readFileSync(path.join(WWW, f), 'utf8');
  const el = win.document.createElement('script');
  el.textContent = code;
  win.document.body.appendChild(el);
});
win.document.dispatchEvent(new win.Event('DOMContentLoaded'));

const X = win.PTFX;
ok('موتور محاسبات بارگذاری شد', !!X, 'PTFX موجود نیست');
ok('نسخه موتور ۱٫۲٫۰', X && X.version === '1.2.0', X && X.version);

// فهرست ابزارها از صفحه اصلی
win.location.hash = '#/';
win.dispatchEvent(new win.Event('hashchange'));
const cards = win.document.querySelectorAll('#view .card');
ok('کارت ابزارها رندر شد (>۰)', cards.length > 0, cards.length);

const ids = Array.from(cards).map(c => (c.getAttribute('href') || '').replace('#/tool/', ''));
ok('۲۱ ابزار در فهرست وجود دارد', ids.length === 21, 'found ' + ids.length + ': ' + ids.join(','));

const mustHave = ['wallthk', 'hydrotest', 'inchdia', 'supportspan', 'expansion', 'flangept', 'steam', 'erosion', 'psvline'];
mustHave.forEach(id => ok('ابزار جدید موجود است: ' + id, ids.indexOf(id) > -1));

// باز کردن هر ابزار و بررسی رندر نتایج
let withKpi = 0, withErr = [];
ids.forEach(id => {
  win.location.hash = '#/tool/' + id;
  win.dispatchEvent(new win.Event('hashchange'));
  const custom = (id === 'mto' || id === 'units');   // این دو نمای اختصاصی دارند
  const res = win.document.getElementById('results');
  const hasKpi = !!(res && res.querySelector('.kpi'));
  const bad = !!(res && res.querySelector('.alert.bad'));
  if (hasKpi) withKpi++;
  if (bad) withErr.push(id + '(err)');
  else if (!custom && !hasKpi) withErr.push(id + '(empty)');
});
ok('همه ابزارها با مقادیر پیش‌فرض نتیجه می‌دهند', withErr.length === 0, withErr.join(', '));
ok('حداقل ۱۹ ابزار KPI دارند', withKpi >= 19, 'kpi tools=' + withKpi);

// نمایش محاسبه گام‌به‌گام
win.location.hash = '#/tool/hydrotest';
win.dispatchEvent(new win.Event('hashchange'));
ok('بلوک «نمایش محاسبه» برای ابزارهای جدید رندر می‌شود', !!win.document.querySelector('details.steps .step'));

// تاریخچه و درباره
win.location.hash = '#/about';
win.dispatchEvent(new win.Event('hashchange'));
const about = win.document.body.innerHTML;
ok('صفحه درباره نسخه ۱٫۲٫۰ را نشان می‌دهد', about.indexOf('۱٫۲٫۰') > -1);
ok('صفحه درباره هیچ خطای اسکریپت ندارد', !win.__err, win.__err);

console.log('\n=== ui-smoke: ' + pass + ' PASS / ' + fail + ' FAIL ===');
process.exit(fail ? 1 : 0);
