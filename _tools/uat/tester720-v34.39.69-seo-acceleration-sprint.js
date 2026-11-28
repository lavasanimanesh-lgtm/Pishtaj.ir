#!/usr/bin/env node
'use strict';
/**
 * _tools/uat/tester720-v34.39.69-seo-acceleration-sprint.js
 * Permanent SEO Acceleration Sprint Regression Gate:
 *  1) RFC 9309 single-group robots.txt (AI bots share Disallow rules)
 *  2) IndexNow key + CLI dry-run + zero-404 llms.txt verification
 *  3) 80/80 product title (<=65) & description (<=165) bounds + GSC exact query tokens + en/about CTR fix + Products Hub 80/80 coverage
 *  4) Reverse Silo internal link graph (0 starved products, 0 starved brands) + /tools/pipe-weight-calculator/ behavioral & schema verification
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
let pass = 0;
let fail = 0;

function T(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('PASS ' + name);
  } else {
    fail++;
    console.error('FAIL ' + name + (detail ? ' — ' + detail : ''));
  }
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// 1. robots.txt RFC 9309 single-group check
const robots = read('robots.txt');
const nonCommentLines = robots
  .split(/\r?\n/)
  .map(l => l.replace(/#.*$/, '').trim())
  .filter(Boolean);
// Ensure no Allow/Disallow appears before the last User-agent line (single shared rule group!)
let lastUaIdx = -1;
let firstRuleIdx = Infinity;
nonCommentLines.forEach((l, idx) => {
  if (/^User-agent:/i.test(l)) lastUaIdx = idx;
  if (/^(Allow|Disallow):/i.test(l) && idx < firstRuleIdx) firstRuleIdx = idx;
});
T('ROBOTS-RFC9309-SINGLE-GROUP: همه User-agentها پیش از قوانین Allow/Disallow در یک گروه مشترک‌اند', lastUaIdx > -1 && lastUaIdx < firstRuleIdx, `lastUa=${lastUaIdx}, firstRule=${firstRuleIdx}`);
T('ROBOTS-AI-BOTS-PROTECTED: بات‌های AI و عمومی هم‌زمان به Disallow مسیرهای خصوصی مقیدند',
  /User-agent:\s*\*/i.test(robots) &&
  /User-agent:\s*GPTBot/i.test(robots) &&
  /User-agent:\s*PerplexityBot/i.test(robots) &&
  /Disallow:\s*\/crm\//i.test(robots) &&
  /Disallow:\s*\/api\//i.test(robots) &&
  /Disallow:\s*\/_tools\//i.test(robots)
);

// 2. IndexNow & llms.txt verification
const indexNowKey = 'f8a3c91e74d205b69e1c4a82d70f35b1';
T('INDEXNOW-KEY-FILE: فایل کلید IndexNow در ریشه با محتوای دقیق وجود دارد',
  fs.existsSync(path.join(ROOT, indexNowKey + '.txt')) && read(indexNowKey + '.txt').trim() === indexNowKey
);
let dryOut = {};
try {
  dryOut = JSON.parse(execFileSync('python3', [path.join(ROOT, '_tools/seo_indexnow_submit.py'), '--dry-run'], { encoding: 'utf8' }));
} catch (e) {
  dryOut = { ok: false, err: String(e) };
}
T('INDEXNOW-CLI-DRYRUN: اسکریپت IndexNow همه URLهای نقشه سایت را استخراج می‌کند', dryOut.ok === true && dryOut.totalUrls >= 650, JSON.stringify(dryOut));

const llms = read('llms.txt');
const llmsUrls = [...llms.matchAll(/https:\/\/pishtaj\.ir(\/[^\s)#]*)/g)].map(m => m[1]);
const brokenLlms = llmsUrls.filter(u => {
  const clean = u.replace(/\/$/, '/index.html');
  const rel = clean === '/index.html' ? 'index.html' : clean.replace(/^\//, '');
  return !fs.existsSync(path.join(ROOT, rel));
});
T('LLMS-ZERO-404: همه پیوندهای درون llms.txt به فایل واقعی روی دیسک اشاره می‌کنند', llmsUrls.length >= 45 && brokenLlms.length === 0, brokenLlms.join(', '));

// 3. 80/80 Product Metadata Bounds + Exact Query Alignment + Hub Coverage
const prodDir = path.join(ROOT, 'services/products');
const prodFiles = fs.readdirSync(prodDir).filter(f => f.endsWith('.html') && f !== 'index.html').sort();
const overTitle = [];
const overDesc = [];
for (const f of prodFiles) {
  const s = read('services/products/' + f);
  const t = ((s.match(/<title>([^<]*)<\/title>/i) || [])[1] || '').trim();
  const d = ((s.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [])[1] || '').trim();
  if (!t || t.length > 65) overTitle.push(`${f}(${t.length})`);
  if (!d || d.length > 165) overDesc.push(`${f}(${d.length})`);
}
T('PRODUCTS-TITLE-65: عنوان سئوی هر ۸۰ صفحه محصول ≤ ۶۵ کاراکتر است', prodFiles.length === 80 && overTitle.length === 0, overTitle.join(', '));
T('PRODUCTS-DESC-165: متادیسکریپشن هر ۸۰ صفحه محصول ≤ ۱۶۵ کاراکتر است', overDesc.length === 0, overDesc.join(', '));

const exactChecks = [
  ['services/products/pinch-valve.html', 'پینچ ولو'],
  ['knowledge-center/pinch-valve-guide.html', 'پینچ ولو'],
  ['services/products/a333-low-temperature-pipe.html', 'لوله A333'],
  ['services/products/alloy-steel-pipe-a335.html', 'لوله A335'],
  ['services/products/steam-trap.html', 'استیم ترپ'],
  ['services/products/welding-flanges.html', 'فلنج جوشی'],
  ['services/products/stud-bolts-nuts.html', 'استاد بولت'],
  ['services/products/forged-fittings.html', 'فیتینگ فورج']
];
for (const [rel, token] of exactChecks) {
  const t = ((read(rel).match(/<title>([^<]*)<\/title>/i) || [])[1] || '');
  T(`QUERY-ALIGN (${path.basename(rel)}): شامل «${token}» در <title>`, t.includes(token), t);
}

const kcPinch = read('knowledge-center/pinch-valve-guide.html');
const kcPinchTitle = ((kcPinch.match(/<title>([^<]*)<\/title>/i) || [])[1] || '');
T('INTENT-SPLIT-PINCH: راهنمای مرکز دانش آموزشی است (بدون واژه خرید در title) و به صفحه خرید پینچ ولو لینک دارد',
  !kcPinchTitle.includes('خرید') && kcPinch.includes('../services/products/pinch-valve.html')
);

const enAbout = read('en/about.html');
const enDesc = ((enAbout.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [])[1] || '');
T('EN-ABOUT-CTR: متادیسکریپشن en/about.html بدون برش (۱۲۰ تا ۱۶۰ کاراکتر) و دارای سیگنال ISO/MTC/RFQ است',
  enDesc.length >= 120 && enDesc.length <= 160 && /ISO 9001/i.test(enDesc) && /RFQ/i.test(enDesc), `len=${enDesc.length}`
);

const prodHub = read('services/products/index.html');
const missingFromHub = prodFiles.filter(f => !prodHub.includes(`href="${f}"`));
T('PRODUCTS-HUB-80: صفحه هاب services/products/index.html به هر ۸۰ صفحه محصول لینک ایستا دارد', missingFromHub.length === 0, missingFromHub.join(', '));

// 4. Reverse Silo Internal Link Graph & Pipe Weight Calculator
function walkHtml(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '_tools', '_audit', '_human_test', '_personas', 'crm', 'api', 'ptf-snapshots', 'docs-deploy'].includes(e.name)) continue;
    const fp = path.join(dir, e.name);
    if (e.isDirectory()) walkHtml(fp, out);
    else if (e.isFile() && e.name.endsWith('.html')) out.push(fp);
  }
  return out;
}
const allHtml = walkHtml(ROOT);
const inbound = new Map();
for (const fp of allHtml) {
  let s = fs.readFileSync(fp, 'utf8');
  if (/noindex/i.test(s) || /http-equiv=["']refresh["']/i.test(s)) continue;
  s = s.replace(/<header[\s\S]*?<\/header>/gi, '').replace(/<footer[\s\S]*?<\/footer>/gi, '').replace(/<nav[^>]*class="[^"]*ptf-bc[^"]*"[\s\S]*?<\/nav>/gi, '');
  const dir = path.dirname(fp);
  const re = /href=["']([^"'#?]+)["']/gi;
  const seen = new Set();
  let m;
  while ((m = re.exec(s))) {
    let u = m[1].trim();
    if (!u || /^(https?:|mailto:|tel:|javascript:)/i.test(u)) {
      if (u.startsWith('https://pishtaj.ir/')) u = u.slice('https://pishtaj.ir'.length);
      else continue;
    }
    let resolved = u.startsWith('/') ? path.normalize(path.join(ROOT, u)) : path.normalize(path.join(dir, u));
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) resolved = path.join(resolved, 'index.html');
    const relTarget = path.relative(ROOT, resolved).replace(/\\/g, '/');
    const relSelf = path.relative(ROOT, fp).replace(/\\/g, '/');
    if (relTarget !== relSelf && !seen.has(relTarget)) {
      seen.add(relTarget);
      inbound.set(relTarget, (inbound.get(relTarget) || 0) + 1);
    }
  }
}
const starvedProds = prodFiles.filter(f => (inbound.get('services/products/' + f) || 0) <= 3);
const brandFiles = fs.readdirSync(path.join(ROOT, 'brands')).filter(f => f.endsWith('.html') && f !== 'index.html');
const starvedBrands = brandFiles.filter(f => (inbound.get('brands/' + f) || 0) <= 3);
T('REVERSE-SILO-PRODUCTS: هیچ‌یک از ۸۰ صفحه محصول ≤ ۳ لینک داخلی متنی ندارد', starvedProds.length === 0, starvedProds.join(', '));
T('REVERSE-SILO-BRANDS: هیچ‌یک از ۲۰ صفحه برند صنعتی ≤ ۳ لینک داخلی متنی ندارد', starvedBrands.length === 0, starvedBrands.join(', '));
T('REVERSE-SILO-PINCH: صفحه خرید پینچ ولو حداقل ۱۵ لینک داخلی متنی دریافت می‌کند', (inbound.get('services/products/pinch-valve.html') || 0) >= 15);

// Pipe Weight Calculator behavioral & SEO check
const calcRel = 'tools/pipe-weight-calculator/index.html';
const calcHtml = read(calcRel);
const calcWords = calcHtml.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length;
T('PIPE-CALC-SEO: صفحه محاسبه‌گر وزن لوله در نقشه سایت ثبت شده و محتوای ≥ ۶۰۰ کلمه و اسکیمای WebApplication+FAQPage دارد',
  read('sitemap-misc.xml').includes('https://pishtaj.ir/tools/pipe-weight-calculator/') &&
  calcWords >= 600 &&
  calcHtml.includes('"WebApplication"') &&
  calcHtml.includes('"FAQPage"') &&
  calcHtml.includes('"BreadcrumbList"'),
  `words=${calcWords}`
);

// Execute inline calculator script in sandboxed DOM stub to verify ASME B36.10M math
const inlineScripts = [...calcHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const calcScript = inlineScripts[inlineScripts.length - 1];
const els = {};
function makeEl(id) {
  return {
    id,
    value: id === 'pwMat' ? '7.85|Carbon Steel' : id === 'pwUnit' ? '6' : id === 'pwQty' ? '10' : id === 'flNps' ? '4' : id === 'flType' ? 'WN' : id === 'flClass' ? '150' : id === 'flMat' ? '1.00|ASTM A105N' : id === 'flQty' ? '8' : '',
    textContent: '',
    innerHTML: '',
    href: '',
    style: {},
    options: [],
    selectedIndex: 0,
    appendChild(ch) {
      this.options.push(ch);
      if (ch.selected || !this.value) this.value = ch.value;
    }
  };
}
const sandbox = {
  window: {},
  Math, Number, String, Object, Array, parseFloat, parseInt, encodeURIComponent,
  navigator: {},
  document: {
    cookie: '',
    documentElement: { classList: { add() {} } },
    getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
    createElement(tag) { return { tag, style: {}, value: '', textContent: '', selected: false }; },
    body: { appendChild() {}, removeChild() {} }
  }
};
vm.runInNewContext(calcScript, sandbox);
// Default selected is NPS 6" SCH STD/40 (OD 168.28, WT 7.11 -> ~28.26 kg/m, 10 * 6m = 60m -> ~1695.7 kg)
sandbox.window.ptfPwAddPipeMto();
T('PIPE-CALC-ASME-MATH: محاسبه وزن لوله ۶ اینچ رده ۴۰ کربن استیل دقیقاً مطابق ASME B36.10M (28.26 kg/m) و افزودن به MTO و لینک RFQ کار می‌کند',
  els.resKgM.textContent === '28.26 kg/m' &&
  els.mtoRfqLink.href.includes('rfq/?source=pipe-weight-calculator&item=') &&
  els.mtoGrandTotal.textContent.includes('1695.')
  , `kgM=${els.resKgM.textContent}, mto=${els.mtoGrandTotal.textContent}`
);

// 5. Sprint 2 — Flange Bolt, Wrench Size & Torque Calculator (ASME B16.5 / PCC-1)
const btRel = 'tools/flange-bolt-torque-calculator/index.html';
const btHtml = read(btRel);
const btWords = btHtml.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length;
T('FLANGE-BOLT-CALC-SEO: صفحه محاسبه‌گر استادبولت و گشتاور فلنج در نقشه سایت، llms.txt و هاب ابزارها ثبت شده و ≥ ۶۰۰ کلمه و اسکیمای کامل دارد',
  read('sitemap-misc.xml').includes('https://pishtaj.ir/tools/flange-bolt-torque-calculator/') &&
  read('llms.txt').includes('https://pishtaj.ir/tools/flange-bolt-torque-calculator/') &&
  read('tools/index.html').includes('flange-bolt-torque-calculator/') &&
  btWords >= 600 &&
  btHtml.includes('"WebApplication"') &&
  btHtml.includes('"FAQPage"') &&
  btHtml.includes('"BreadcrumbList"'),
  `words=${btWords}`
);

const btScripts = [...btHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const btEls = {};
function makeBtEl(id) {
  return {
    id,
    value: id === 'btNps' ? '8' : id === 'btClass' ? '300' : id === 'btFace' ? 'RF' : id === 'btGrade' ? '345|ASTM A193 Gr.B7' : id === 'btLub' ? '0.15' : id === 'btJoints' ? '5' : '',
    textContent: '',
    innerHTML: '',
    href: '',
    style: {},
    options: [],
    selectedIndex: 0,
    appendChild(ch) { this.options.push(ch); }
  };
}
const btSandbox = {
  window: {},
  Math, Number, String, Object, Array, parseFloat, parseInt, encodeURIComponent,
  navigator: {},
  document: {
    cookie: '',
    documentElement: { classList: { add() {} } },
    getElementById(id) { if (!btEls[id]) btEls[id] = makeBtEl(id); return btEls[id]; },
    createElement(tag) { return { tag, style: {}, value: '', textContent: '', selected: false }; },
    body: { appendChild() {}, removeChild() {} }
  }
};
vm.runInNewContext(btScripts[btScripts.length - 1], btSandbox);
// 8" Class 300 RF per ASME B16.5 = 12 bolts, 7/8" dia, 140 mm length, Heavy Hex Wrench 1-7/16", 5 joints = 60 bolts
btSandbox.window.ptfBtAddMto();
T('FLANGE-BOLT-ASME-MATH: محاسبه استادبولت فلنج ۸ اینچ کلاس ۳۰۰ RF دقیقاً مطابق ASME B16.5 (۱۲ پیچ ۷/۸ اینچ × ۱۴۰ میلی‌متر، آچار 1-7/16) و انتقال به MTO/RFQ کار می‌کند',
  btEls.resBtCount.textContent.includes('12') &&
  btEls.resBtDia.textContent.includes('7/8"') &&
  btEls.resBtLen.textContent.includes('140 mm') &&
  btEls.resBtWrench.textContent.includes('1-7/16"') &&
  btEls.resTotalBolts.textContent.includes('60') &&
  btEls.btMtoRfqLink.href.includes('rfq/?product=stud-bolts-nuts&source=flange-bolt-torque-calculator&item='),
  `count=${btEls.resBtCount.textContent}, dia=${btEls.resBtDia.textContent}, len=${btEls.resBtLen.textContent}, wrench=${btEls.resBtWrench.textContent}`
);

// 6. Sprint 2 — 100% FAQPage Rich Results across all Brands & Blog Articles
const allBrandPages = fs.readdirSync(path.join(ROOT, 'brands')).filter(f => f.endsWith('.html'));
const brandsNoFaq = allBrandPages.filter(f => !/"@type"\s*:\s*"FAQPage"/.test(read('brands/' + f)));
T('BRANDS-FAQ-100PCT: هر ۲۱ صفحه برند صنعتی (شامل هاب برندها) دارای اسکیمای معتبر FAQPage هستند', brandsNoFaq.length === 0, brandsNoFaq.join(', '));

const blogDir = path.join(ROOT, 'blog');
const blogPages = [];
for (const e of fs.readdirSync(blogDir)) {
  const fp = path.join(blogDir, e);
  if (fs.statSync(fp).isDirectory() && fs.existsSync(path.join(fp, 'index.html'))) blogPages.push('blog/' + e + '/index.html');
  else if (e.endsWith('.html')) blogPages.push('blog/' + e);
}
const blogIssues = [];
for (const rel of blogPages) {
  const h = read(rel);
  if (/noindex/i.test(h)) continue;
  const d = ((h.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [])[1] || '').trim();
  if (!/"@type"\s*:\s*"FAQPage"/.test(h)) blogIssues.push(`${rel}:no_faq`);
  if (d.length < 95 || d.length > 165) blogIssues.push(`${rel}:desc=${d.length}`);
}
T('BLOG-FAQ-META-100PCT: تمام ۲۲ صفحه ایندکس‌پذیر وبلاگ دارای FAQPage و متا دیسکریپشن ۹۵ تا ۱۶۵ کاراکتر هستند', blogIssues.length === 0, blogIssues.join(', '));

// 7. Sprint 2 — Multilingual Portals & Hub Meta Uniqueness + Length Caps
const i18nLangs = ['en', 'ar', 'tr', 'de', 'fr', 'ru', 'zh'];
const i18nIssues = [];
for (const lg of i18nLangs) {
  const descs = new Set();
  for (const sub of ['index.html', 'about.html', 'services.html', 'projects.html']) {
    const rel = `${lg}/${sub}`;
    const fp = path.join(ROOT, rel);
    if (!fs.existsSync(fp)) continue;
    const h = read(rel);
    if (/noindex/i.test(h)) continue;
    const t = ((h.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/&amp;/g, '&').trim();
    const d = ((h.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [])[1] || '').trim();
    if (t.length > 65) i18nIssues.push(`${rel}:title=${t.length}`);
    const minD = lg === 'zh' ? 65 : 95;
    if (d.length < minD || d.length > 165) i18nIssues.push(`${rel}:desc=${d.length}`);
    if (descs.has(d)) i18nIssues.push(`${rel}:duplicate_desc`);
    descs.add(d);
  }
}
T('I18N-META-UNIQUE: تمام ۲۸ صفحه چندزبانه (en/ar/tr/de/fr/ru/zh) عنوان ≤ ۶۵ و متا دیسکریپشن یکتا بدون تکرار دارند', i18nIssues.length === 0, i18nIssues.join(', '));

// 8. Sprint 2 — CRM & API IndexNow Push Automation
const cmsPhp = read('api/cms.php');
const cmsJs = read('crm/cms.js');
T('CRM-INDEXNOW-AUTOMATION: اکشن indexnow_push در api/cms.php و دکمه و پینگ خودکار cmsIndexNowPush در crm/cms.js پیاده‌سازی شده است',
  cmsPhp.includes("case 'indexnow_push':") &&
  cmsPhp.includes('https://api.indexnow.org/indexnow') &&
  cmsPhp.includes("cms_log('indexnow_push'") &&
  cmsJs.includes('window.cmsIndexNowPush = function') &&
  cmsJs.includes("api('indexnow_push'") &&
  cmsJs.includes('cmsIndexNowPush(')
);

console.log(`=== tester720: ${pass} PASS / ${fail} FAIL ===`);
process.exit(fail > 0 ? 1 : 0);
