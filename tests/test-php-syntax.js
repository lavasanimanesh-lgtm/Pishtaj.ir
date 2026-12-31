/* گیت سلامت PHP: فایل‌های سروریِ دست‌خورده باید از نظر نحوی معتبر باشند.
   (در محیط بدون PHP، از پارسر PHP نوشته‌شده به JS استفاده می‌شود.) */
'use strict';
const fs = require('fs');
const path = require('path');
const parser = require('php-parser');
const { test } = require('./lib/assert');
const { ROOT } = require('./lib/crm-env');

const ENGINE = new parser({ parser: { extractDoc: true, php7: true }, ast: { withPositions: true } });
const FILES = ['api/rfq-notify-lib.php', 'api/crm.php', 'api/notify-bot.php', 'api/codegen.php', 'api/storage-lib.php', 'api/storage.php'];

test('۰-د-۱) قرارداد «خارج از حوزه» در موتور سروری وجود دارد', () => {
  const src = fs.readFileSync(path.join(ROOT, 'api/rfq-notify-lib.php'), 'utf8');
  const musts = [
    ["if ($manualSt === 'stO') return 'WF92';", 'گارد وضعیت پایانی دستی در موتور'],
    ["string \$manualSt = ''", 'پارامتر وضعیت دستی (سازگار با فراخوانی‌های قبلی)'],
    ["ptf_rfq_workflow_compute(ptf_rfq_workflow_aliases($rfq), $offers, $projects, $invoices, (string)($rfq['st'] ?? ''))", 'پاس‌دادن st در apply_row'],
    ["'WF92'=>'🚫 بایگانی — خارج از حوزه کاری'", 'برچسب WF92'],
    ["'stO'=>'خارج از حوزه کاری'", 'برچسب وضعیت stO برای پیام/رهگیری']
  ];
  musts.forEach(([needle, label]) => {
    if (src.indexOf(needle) < 0) throw new Error(label + ' — پیدا نشد: ' + needle.slice(0, 60));
  });
});

test('۰-د-۲) پیام رهگیری مشتری برای درخواست خارج از حوزه محترمانه و جدا از «مختومه» است', () => {
  const src = fs.readFileSync(path.join(ROOT, 'api/crm.php'), 'utf8');
  if (src.indexOf("'stO' => 'این درخواست در حوزهٔ تخصصی ما نبود") < 0) throw new Error('نگاشت پیام عمومی stO پیدا نشد');
});

test('۰-د) فایل‌های PHP دست‌خورده از نظر نحوی معتبرند', () => {
  FILES.forEach((rel) => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    try {
      ENGINE.parseCode(src, rel);
    } catch (e) {
      throw new Error(rel + ' — خط ' + (e.lineNumber || '?') + ': ' + e.message);
    }
  });
});

module.exports = {};
