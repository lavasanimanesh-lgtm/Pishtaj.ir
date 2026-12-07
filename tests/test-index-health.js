/* گیت سلامت: هر بلوک <script> درون‌خطی crm/index.html باید از نظر نحوی معتبر باشد
   و شناسه‌های تازهٔ فیلد صنعت/سایر باید در هر دو مودال وجود داشته باشند.
   این تست جلوی «شکستن کل CRM با یک کاراکتر» را می‌گیرد. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, eq, ok, contains } = require('./lib/assert');
const { ROOT } = require('./lib/crm-env');

const HTML = fs.readFileSync(path.join(ROOT, 'crm/index.html'), 'utf8');

function inlineScripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    if (/type\s*=\s*["'](?!text\/javascript|module)/i.test(attrs)) continue;
    out.push({ attrs, code: m[2], index: m.index });
  }
  return out;
}

test('۰-الف) همهٔ بلوک‌های اسکریپت درون‌خطی index.html از نظر نحوی معتبرند', () => {
  const blocks = inlineScripts(HTML);
  ok(blocks.length > 0, 'بلوک اسکریپت پیدا شد');
  let n = 0;
  blocks.forEach((b, i) => {
    try {
      new vm.Script(b.code, { filename: 'index.html#inline' + i });
      n++;
    } catch (e) {
      throw new Error('بلوک #' + i + ' (کاراکتر ' + b.index + '): ' + e.message);
    }
  });
  eq(n, blocks.length, 'همهٔ ' + blocks.length + ' بلوک معتبر');
});

test('۰-ب) شناسه‌های صنعت/سایر در مودال قدیمی و جدید هر دو موجودند', () => {
  contains(HTML, 'id="nCInd"', 'سلکت صنعت مودال قدیمی');
  contains(HTML, 'id="nCIndOther"', 'فیلد متنی سایر — مودال قدیمی');
  const offers = fs.readFileSync(path.join(ROOT, 'crm/offers.js'), 'utf8');
  contains(offers, 'id="nC2Ind"', 'سلکت صنعت مودال اصلی');
  contains(offers, 'id="nC2IndOther"', 'فیلد متنی سایر — مودال اصلی');
});

test('۰-ج) نسخهٔ اسکریپت‌ها (cache-busting) با PTF_CRM_RELEASE هم‌خوان است', () => {
  const m = HTML.match(/window\.PTF_CRM_RELEASE\s*=\s*'([^']+)'/);
  ok(m, 'PTF_CRM_RELEASE تعریف شده');
  const ver = String(m[1]).replace(/^v/, '');   /* تگ اسکریپت‌ها بدون پیشوند v است */
  const stale = [];
  HTML.replace(/<script[^>]+src="([^"?]+)\?v=([^"]+)"/g, (all, src, v) => {
    if (String(v).replace(/^v/, '') !== ver) stale.push(src + '?v=' + v);
    return all;
  });
  eq(stale.length, 0, 'فایل‌های با نسخهٔ کهنه: ' + stale.slice(0, 5).join(', '));
});
