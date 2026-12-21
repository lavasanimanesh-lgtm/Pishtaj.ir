#!/usr/bin/env node
'use strict';
/* =====================================================================
   tester725 — v34.39.79 · DEPLOY-CONFIRM-ROBUST (دروازهٔ تأیید استقرار پروداکشن)

   چرا این تستر وجود دارد (RCA با شاهدِ ران):
   ران 50638592948 (Deploy to Production، کامیت 07c5e7e = v34.39.79) قرمز شد و
   annotation آن این بود: «باید عبارت DEPLOY وارد شود». هیچ گامی پس از آن اجرا
   نشد (Checkout…FTP همه skipped) — یعنی دروازهٔ ایمنی درست عمل کرد و هیچ فایلی
   منتقل نشد؛ ولی خودِ دروازه دو ضعف واقعی داشت:
     ① مقایسهٔ خام و حساس به حرف‌بزرگ/کوچک، فاصلهٔ اضافه و CRLFِ چسبیده به ورودی
        ⇒ «deploy»، «DEPLOY » یا کپی‌شده از ویندوز همه قرمز می‌شدند.
     ② پیام نمی‌گفت کدام فیلد را پر کنید؛ اگر کاربر «DEPLOY» را در فیلد ref
        (فیلد همسایه) وارد می‌کرد، هیچ راهنمایی نمی‌گرفت.
     ③ ورودی مستقیماً داخل بدنهٔ shell درج می‌شد (`[ "${{ … }}" = "DEPLOY" ]`)
        که با هر نقل‌قول در ورودی، خودِ اسکریپت را می‌شکست.

   این تستر بلوکِ واقعیِ `run:` را از دلِ YAML بیرون می‌کشد و **اجرا** می‌کند
   (نه بازنویسی) با bash؛ برای هر ورودی، همان کدی سنجیده می‌شود که در CI اجرا
   خواهد شد. قرارداد:
     DEPLOY / deploy / « DEPLOY » / DEPLOY\r  → سبز
     خالی / DEPLOYX / هر چیز دیگر             → قرمز (fail-closed، هرگز استقرار ناخواسته)
     تأییدِ نادرست + ref=DEPLOY              → قرمز با راهنمای «فیلد اشتباه»
   ===================================================================== */
var fs = require('fs'), path = require('path');
var spawnSync = require('child_process').spawnSync;
var ROOT = path.resolve(__dirname, '../..');
var p = 0, f = 0;
function T(n, c, d) { if (c) { p++; console.log('PASS', n); } else { f++; console.error('FAIL', n, d === undefined ? '' : d); } }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

var WF = '.github/workflows/deploy-production.yml';
var STEP_NAME = 'Verify confirmation (safety gate)';
var yml = read(WF);

/* ───────────── استخراج بلوکِ run از YAML (همان الگوی tester592) ───────────── */
function extractRun(text, stepName) {
  var lines = text.split('\n');
  var i = -1;
  for (var k = 0; k < lines.length; k++) if (lines[k].indexOf('- name: ' + stepName) > -1) { i = k; break; }
  if (i < 0) throw new Error('گام پیدا نشد: ' + stepName);
  var j = i;
  while (j < lines.length && !/^\s*run:\s*\|/.test(lines[j])) j++;
  if (j >= lines.length) throw new Error('run: | برای ' + stepName + ' پیدا نشد');
  var body = [];
  for (var m = j + 1; m < lines.length; m++) {
    var l = lines[m];
    if (l.trim() === '') { body.push(''); continue; }
    if (!/^ {10}/.test(l)) break;
    body.push(l.slice(10));
  }
  return body.join('\n');
}

var SCRIPT = '';
try { SCRIPT = extractRun(yml, STEP_NAME); } catch (e) { console.error('FAIL استخراج: ' + e.message); process.exit(1); }

/* ───────────── اجرای واقعی دروازه با bash ───────────── */
function runGate(confirm, ref) {
  var env = Object.assign({}, process.env, { CONFIRM_INPUT: confirm, REF_INPUT: ref === undefined ? 'main' : ref });
  var r = spawnSync('bash', ['-c', SCRIPT], { env: env, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

/* ───────────── ۱) ساختار: ورودی از env می‌آید، نه از درجِ خام ───────────── */
T('۱ ساختار: گام «Verify confirmation (safety gate)» در workflow پروداکشن هست', /- name: Verify confirmation \(safety gate\)/.test(yml));
T('۲ ساختار: ورودی‌ها از env پاس داده می‌شوند (CONFIRM_INPUT/REF_INPUT)',
  /CONFIRM_INPUT:\s*\$\{\{\s*github\.event\.inputs\.confirm\s*\}\}/.test(yml) &&
  /REF_INPUT:\s*\$\{\{\s*github\.event\.inputs\.ref\s*\}\}/.test(yml));
T('۳ ساختار: بدنهٔ اسکریپت هیچ عبارت ${{ }} ندارد (درجِ خام ⇒ شکستنِ نقل‌قول)',
  SCRIPT.indexOf('${{') < 0, (SCRIPT.match(/\$\{\{[^}]*\}\}/g) || []).join(','));
T('۴ ساختار: قالبِ _tools/ci/workflow-templates با workflow زنده یکی است',
  read('_tools/ci/workflow-templates/deploy-production.yml') === yml);

/* ───────────── ۲) ورودی‌های پذیرفته‌شده (سبز) ───────────── */
var okCases = [
  ['DEPLOY', 'DEPLOY', 'دقیق'],
  ['deploy', 'DEPLOY', 'حروف کوچک'],
  ['  DEPLOY  ', 'DEPLOY', 'فاصلهٔ اضافه'],
  ['DEPLOY\r', 'DEPLOY', 'CRLF (کپی از ویندوز)'],
  ['DePlOy\n', 'DEPLOY', 'حالت مخلوط + پایان‌خط']
];
okCases.forEach(function (c, idx) {
  var r = runGate(c[0]);
  T('۵-' + (idx + 1) + ' پذیرش ' + c[2] + ' ⇒ سبز', r.code === 0 && r.out.indexOf('confirmation OK') > -1,
    'exit=' + r.code + ' out=' + r.out.trim().slice(0, 80));
});

/* ───────────── ۳) ورودی‌های رد‌شده (قرمز، fail-closed) ───────────── */
var badCases = [
  ['', 'خالی (فراموشی فیلد)'],
  ['   ', 'فقط فاصله'],
  ['DEPLOYX', 'عبارت اشتباه'],
  ['DEPLOY!', 'کاراکتر اضافه'],
  ['"DEPLOY"', 'نقل‌قول چسبیده']
];
badCases.forEach(function (c, idx) {
  var r = runGate(c[0]);
  T('۶-' + (idx + 1) + ' رد ' + c[1] + ' ⇒ قرمز', r.code === 1, 'exit=' + r.code);
});

/* ───────────── ۴) پیامِ خطا: راهنما و تشخیصِ فیلدِ اشتباه ───────────── */
var miss = runGate('');
T('۷ پیام رد: عنوان ::error دارد', /::error title=/.test(miss.out), miss.out.slice(0, 120));
T('۸ پیام رد: فرمان دقیق gh را نشان می‌دهد',
  /gh workflow run deploy-production\.yml -f confirm=DEPLOY -f ref=main/.test(miss.out));
T('۹ پیام رد: می‌گوید هیچ فایلی منتقل نشد (خبرِ صادقانه، نه قرمزیِ مبهم)',
  /هیچ فایلی منتقل نشد/.test(miss.out));
var wrongField = runGate('', 'DEPLOY');
T('۱۰ اگر DEPLOY در فیلد ref وارد شده باشد، همان تشخیص داده می‌شود',
  wrongField.code === 1 && /فیلد ref/.test(wrongField.out), wrongField.out.slice(0, 200));
T('۱۱ در حالت عادی (ref=main) هشدار «فیلد اشتباه» داده نمی‌شود',
  miss.out.indexOf('فیلد ref') < 0);

/* ───────────── ۵) دروازه پس از تأیید، جلوی چیزی را نمی‌گیرد ───────────── */
T('۱۲ هیچ گامی پیش از این دروازه‌ها نیست که با تأییدِ درست رد شود',
  (function () {
    var lines = yml.split('\n');
    var iGate = -1, iCheckout = -1;
    lines.forEach(function (l, i) {
      if (l.indexOf('- name: ' + STEP_NAME) > -1) iGate = i;
      if (iGate < 0 && l.indexOf('- name: Checkout target ref') > -1) iCheckout = i;
    });
    return iGate > -1 && iGate < (iCheckout === -1 ? Infinity : iCheckout);
  })());

console.log('\n— tester725 (v34.39.79: DEPLOY-CONFIRM-ROBUST — دروازهٔ تأیید پروداکشن) —');
process.exit(f ? 1 : 0);
