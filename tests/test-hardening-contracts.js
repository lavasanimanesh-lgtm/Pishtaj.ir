/* قراردادهای منبع برای رفع‌های امنیتی؛ این تست‌ها جای تست runtime سرور نیستند. */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, ok, notContains } = require('./lib/assert');
const { ROOT } = require('./lib/crm-env');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('P0: بات بدون نشست معتبر نمی‌تواند status/pair/send را اجرا کند', () => {
  const src = read('api/notify-bot.php');
  ok(src.includes('auth_verify_token(auth_get_header_token())'), 'بررسی توکن سروری');
  ok(src.includes("authentication_required"), 'پاسخ 401 برای نشست نامعتبر');
  ok(src.includes('botSeniorRoles'), 'محدودیت نقش برای عملیات مدیریتی');
  ok(src.includes('bot_personal_pair_allowed'), 'مقصد شخصی باید جفت‌شده باشد');
  ok(src.includes("case 'pair_start'"), 'کد جفت‌سازی سمت سرور صادر می‌شود');
  notContains(src, "sys_get_temp_dir() . '/ptf_bot_rl.json'", 'فایل نرخ جهانی قدیمی');
});

test('P0/P1: حذف خودکار KC و سپرهای بک‌آپ از ورودی کلاینت مستقل شده‌اند', () => {
  const src = read('api/crm.php');
  notContains(src, 'foreach (glob($kc_dir', 'cleanup HTTP glob/unlink');
  ok(src.includes("wipe_permission_denied"), 'allow_wipe فقط برای نقش‌های بالا');
  ok(src.includes('$allow_shrink = false;'), 'shrink فقط تصمیم سرور');
  ok(src.includes('function ptf_backup_counts'), 'شمارش بک‌آپ از دادهٔ واقعی بازمحاسبه می‌شود');
  ok(src.includes('previous_backup_invalid'), 'بک‌آپ پایه ناخوانا نیز قرنطینه می‌شود');
  notContains(src, "$newC = is_array($j['counts']", 'شمارش جعلی کلاینت مبنای سپر نیست');
  const backupCases = src.slice(src.indexOf("case 'save_backup':"), src.indexOf("case 'get_backup':"));
  ok((backupCases.match(/role_guard\('users_write'\)/g) || []).length >= 3, 'نوشتن/دلتا/فهرست بک‌آپ نقش‌دار');
});

test('P1: بک‌آپ ابری Host-middleware و توکن مرورگر ندارد', () => {
  const crm = read('api/crm.php');
  const rotate = crm.slice(crm.indexOf('function ptf_rotate_backup'), crm.indexOf('/* ═══ v34.39.79', crm.indexOf('function ptf_rotate_backup')));
  notContains(rotate, 'HTTP_HOST', 'Host-derived internal URL');
  notContains(rotate, 'curl_init($base', 'internal HTTP storage call');
  ok(rotate.includes('ptf_storage_put_string'), 'آپلود مستقیم S3');
  const lib = read('api/storage-lib.php');
  for (const fn of ['ptf_storage_s3_request', 'ptf_storage_put_string', 'ptf_storage_parse_list_page', 'ptf_storage_list_objects', 'ptf_storage_delete_object']) ok(lib.includes('function ' + fn), fn);
  ok(lib.includes('CURLOPT_SSL_VERIFYPEER => true'), 'تأیید TLS');
  ok(lib.includes('ksort($params, SORT_STRING)'), 'ترتیب canonical query برای SigV4');
  ok(lib.includes("if ($truncated && $next === '')"), 'فهرست ناقص هرس نمی‌شود');
  ok(lib.includes('local-name()'), 'XML namespaceهای S3 پشتیبانی می‌شوند');
  ok(lib.includes("$truncatedValue !== 'true' && $truncatedValue !== 'false'"), 'مقدار نامعتبر IsTruncated fail-closed است');
  const legacy = read('api/storage.php');
  ok(legacy.includes("require_once __DIR__ . '/storage-lib.php'"), 'legacy prune از helper مشترک استفاده می‌کند');
  ok(legacy.includes("ptf_storage_list_objects('backups/')"), 'legacy prune صفحه‌بندی و namespace را پوشش می‌دهد');
  ok(legacy.includes('!empty($list[\'truncated\'])'), 'legacy prune روی فهرست ناقص حذف نمی‌کند');
  ok(legacy.includes("ptf_storage_parse_list_page($r['body'])"), 'list و usage از همان parser XML استفاده می‌کنند');
  ok(rotate.includes("$cloud['ok'] = !empty($monthlyPut['ok']);"), 'هرس فقط پس از آپلود موفق ماهانه اجرا می‌شود');
  ok(rotate.includes("$cloud['prune']['failed']++"), 'شکست حذف ابری ثبت می‌شود');
  ok(rotate.includes('http_response_code(502)'), 'نتیجه ناموفق ابری با HTTP 502 گزارش می‌شود');
});

test('P1: counter و کلاینت‌های CRM قرارداد احراز هویت را حفظ کرده‌اند', () => {
  const codegen = read('api/codegen.php');
  ok(codegen.includes('if(!$info)'), 'همه counterها نیازمند نشست');
  ok(codegen.includes("$lock=@fopen($file.'.lock'"), 'قفل نرخ counter');
  const client = read('crm/messengers.js');
  ok(client.includes('ptfBotAuthHeaders'), 'هدر توکن بات');
  ok(client.includes('action=pair_start'), 'شروع جفت‌سازی احرازشده');
  const backup = read('crm/backup.js');
  ok(backup.includes('canManageBackups'), 'هماهنگی نقش کلاینت بک‌آپ');
});

test('P1: deployment markers هستند، اما سایر text artifacts مسدود می‌مانند', () => {
  const htaccess = read('.htaccess');
  const match = htaccess.match(/<FilesMatch "([^"]+)"/);
  ok(!!match, 'قاعدهٔ FilesMatch ریشه موجود است');
  if (!match) return;
  const rule = new RegExp(match[1]);
  for (const name of ['__deploy__.txt', '__diag__.txt', 'manifest.json', 'robots.txt', 'llms.txt']) {
    ok(!rule.test(name), name + ' باید برای عملیات/SEO قابل‌خواندن باشد');
  }
  for (const name of ['private.txt', 'backup.json', 'error_log.txt']) {
    ok(rule.test(name), name + ' باید همچنان مسدود باشد');
  }
});

module.exports = {};
