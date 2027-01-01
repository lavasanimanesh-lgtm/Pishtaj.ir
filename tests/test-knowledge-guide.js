/* رگرسیون قراردادهای HTML، لینک‌های محلی و شاخص‌های SEO راهنماهای پایپینگ. */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { test, ok, eq, contains } = require('./lib/assert');
const { ROOT } = require('./lib/crm-env');

const originalPipe = 'knowledge-center/industrial-alloy-and-carbon-steel-pipes-guide.html';
const rels = [
  originalPipe,
  'knowledge-center/alloy-and-stainless-steel-pipes-guide.html',
  'knowledge-center/material-and-standards-of-flanges-and-fittings.html',
];

for (const rel of rels) {
  const file = path.join(ROOT, rel);
  const html = fs.readFileSync(file, 'utf8');
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  const pageUrl = 'https://pishtaj.ir/' + rel;
  const label = rel === originalPipe ? 'راهنمای پایپینگ موجود' : 'راهنمای ' + rel.split('/').pop();

  function localTarget(ref) {
    const clean = ref.split('#')[0].split('?')[0];
    if (!clean) return null;
    const target = clean.startsWith('/') ? path.join(ROOT, clean.slice(1)) : path.resolve(path.dirname(file), clean);
    return clean.endsWith('/') ? path.join(target, 'index.html') : target;
  }

  test(label + ': یک H1، canonical و متادیتای اجتماعی یکتا', () => {
    eq(doc.querySelectorAll('h1').length, 1, 'تعداد H1');
    eq(doc.querySelector('link[rel="canonical"]').href, pageUrl, 'canonical');
    ok(doc.querySelector('meta[name="description"]').content.length >= 80, 'description کافی است');
    eq(doc.querySelector('meta[property="og:url"]').content, pageUrl, 'og:url');
    eq(doc.querySelectorAll('meta[charset]').length, 1, 'charset تکراری نیست');
  });

  test(label + ': دادهٔ ساختاریافته و شناسه‌های یکتا', () => {
    const ids = [...doc.querySelectorAll('[id]')].map((el) => el.id);
    eq(new Set(ids).size, ids.length, 'شناسه تکراری');
    const blocks = [...doc.querySelectorAll('script[type="application/ld+json"]')];
    ok(blocks.length > 0, 'JSON-LD وجود دارد');
    const graph = blocks.flatMap((block) => {
      const data = JSON.parse(block.textContent);
      return data['@graph'] || [data];
    });
    const types = graph.flatMap((item) => Array.isArray(item['@type']) ? item['@type'] : [item['@type']]);
    for (const type of ['Article', 'BreadcrumbList', 'FAQPage']) ok(types.includes(type), type + ' موجود است');
  });

  test(label + ': لینک‌ها و لنگرهای محلی سالم‌اند', () => {
    const missing = [];
    const badAnchors = [];
    for (const el of doc.querySelectorAll('a[href], link[href], script[src], img[src]')) {
      const ref = el.getAttribute('href') || el.getAttribute('src');
      if (!ref || /^(?:https?:|mailto:|tel:|data:|\/\/)/.test(ref)) continue;
      if (ref.startsWith('#')) {
        if (!doc.getElementById(ref.slice(1))) badAnchors.push(ref);
        continue;
      }
      const target = localTarget(ref);
      if (target && !fs.existsSync(target)) missing.push(ref);
    }
    eq(missing.length, 0, 'لینک‌های محلی خراب: ' + missing.join(', '));
    eq(badAnchors.length, 0, 'لنگرهای خراب: ' + badAnchors.join(', '));
  });

  test(label + ': تصاویر و جداول واکنش‌گرا دارای قرارداد دسترسی‌اند', () => {
    for (const img of doc.querySelectorAll('img')) {
      ok(img.getAttribute('width') && img.getAttribute('height'), 'ابعاد تصویر: ' + img.getAttribute('src'));
      ok((img.getAttribute('alt') || '').trim().length > 0, 'alt تصویر: ' + img.getAttribute('src'));
    }
    const wrappedTables = doc.querySelectorAll('.guide-table-wrap > table');
    ok(wrappedTables.length >= 2, 'حداقل دو جدول داخل wrapper اسکرول است');
    const styles = [...doc.querySelectorAll('style')].map((el) => el.textContent).join('\n');
    contains(styles, '@media(max-width:680px)', 'breakpoint موبایل');
    contains(styles, 'overflow-x:auto', 'اسکرول جدول');
    ok(doc.querySelector('main#main-content article.guide-article'), 'main و article معنایی');
    if (rel !== originalPipe) {
      eq(doc.querySelectorAll('.guide-table-wrap[tabindex="0"][role="region"]').length, wrappedTables.length, 'جدول‌ها قابل فوکوس و region هستند');
      eq(doc.querySelectorAll('th:not([scope="col"])').length, 0, 'header ستون scope دارد');
    }
  });

  test(label + ': در نقشهٔ سایت و فهرست مرکز دانش ثبت شده است', () => {
    contains(fs.readFileSync(path.join(ROOT, 'sitemap-knowledge-center.xml'), 'utf8'), pageUrl, 'sitemap');
    contains(fs.readFileSync(path.join(ROOT, 'knowledge-center/index.html'), 'utf8'), rel.split('/').pop(), 'فهرست مرکز دانش');
  });
}

module.exports = {};
