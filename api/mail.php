<?php
/**
 * PTF — پنل «ایمیل شرکت» داخل CRM (v34.39.83)
 * ============================================
 * مشاهده/ارسال ایمیل شرکت مستقیم از داخل CRM — بدون نیاز به ست‌کردن
 * ایمیل روی Outlook هر سیستم.
 *
 * روش کار: سرورِ CRM با پروتکل IMAP (خواندن) و SMTP (ارسال) روی سوکتِ
 * امن (SSL/STARTTLS) به صندوق ایمیل شرکت وصل می‌شود. رمز صندوق فقط در
 * فایل تنظیماتِ خارج از webroot است (mail-config.php — نمونه:
 * mail-config.sample.php) و هرگز به مرورگر ارسال نمی‌شود.
 * نیازی به پسوند imap در PHP نیست؛ فقط openssl.
 *
 * امنیت:
 *  - همه اکشن‌ها نیازمند توکن معتبر CRM (JWT — همان auth.php) هستند.
 *  - نقش مجاز از mail-config خوانده می‌شود (پیش‌فرض: مدیران ارشد).
 *  - متن HTML ایمیل قبل از نمایش ضداسکریپت می‌شود و در فرانت داخل
 *    iframe با sandbox (بدون اسکریپت) رندر می‌شود.
 *
 * اکشن‌ها (POST، خروجی JSON مگر attachment):
 *  status    وضعیت تنظیمات + فهرست حساب‌ها (بدون رمز)
 *  selftest  آزمون اتصال واقعی به سرور ایمیل (LOGIN + LIST + STATUS)
 *  folders   پوشه‌ها با شمارش کل/خوانده‌نشده
 *  list      فهرست پیام‌های یک پوشه (جدیدترین اول) + جستجو
 *  read      متن کامل یک ایمیل + فهرست ضمیمه‌ها (و علامت «خوانده شد»)
 *  attachment دانلود یک ضمیمه (باینری)
 *  seen      علامت خوانده/ناخوانده
 *  trash     انتقال به زباله‌دان (یا حذف مستقیم اگر پوشه زباله نباشد)
 *  send      ارسال ایمیل جدید/پاسخ (SMTP) + ذخیره نسخه در پوشه ارسال‌شده‌ها
 *            (v34.39.83: با پیوست files[]=… آپلود چندفایلی و signatureId=…
 *             امضای کاربر؛ در فوروارد با origUid/origFolder ضمیمه‌های اصلی
 *             دوباره پیوست می‌شوند؛ خروجی multipart/mixed واقعی)
 *  sig_list / sig_save / sig_delete / sig_default
 *            امضاهای ایمیل کاربر جاری (v34.39.83؛ ذخیره سرور در
 *            crm/data/mail-signatures.json، جدا برای هر کاربر؛ تصاویر با cid)
 */
ini_set('display_errors', '0');
@set_time_limit(120);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Cache-Control: no-store, no-cache, must-revalidate, private');

require_once __DIR__ . '/auth.php';

$MAIL_RESPONDED = false;
$MAIL_STAGE = 'init'; /* v34.39.83: آخرین مرحله اجرا — در mail_fatal نشان داده می‌شود */
/* v34.39.83 (MAIL-STAGE-FIX): در PHP 8، mb_convert_encoding/iconv با نام
   کدگذاری ناشناختهٔ داخل هدر ایمیل (مثلاً unknown-8bit) استثنای ValueError
   می‌دهند؛ @ جلوی Exception را نمی‌گیرد و کل درخواست با خطای مهلک می‌خوابید
   (علت محتمل mail_fatal هنگام بازکردن صندوق دریافت واقعی). این helperها
   همه تبدیل‌ها را امن می‌کنند. */
function mail_safe_mb_convert($s, $to, $from) {
    if (!function_exists('mb_convert_encoding')) return false;
    try { return @mb_convert_encoding((string)$s, (string)$to, (string)$from); }
    catch (Throwable $e) { return false; }
}
function mail_safe_iconv($from, $to, $s) {
    if (!function_exists('iconv')) return false;
    try { return @iconv((string)$from, (string)$to, (string)$s); }
    catch (Throwable $e) { return false; }
}
/* v34.39.83 (MAIL-UTF8-FIX): متن بعضی ایمیل‌های واقعی (هدر/بدنه با windows-1256
   یا بایت‌های نامعتبر UTF-8) باعث می‌شد json_encode کل پاسخ را false و خالی
   برگرداند و فرانت پیام عمومی خطا نشان دهد. خروجی همیشه پاک‌سازی و با
   JSON_INVALID_UTF8_SUBSTITUTE کد می‌شود تا پاسخ هیچ‌وقت خالی نماند. */
function mail_clean_utf8_str($s) {
    $s = (string)$s;
    if ($s === '' || preg_match('//u', $s) === 1) return $s;
    foreach (['Windows-1256', 'Windows-1252'] as $cs) {
        $conv = false;
        if (function_exists('iconv')) $conv = mail_safe_iconv($cs, 'UTF-8', $s);
        if (($conv === false || $conv === '') && function_exists('mb_convert_encoding')) $conv = mail_safe_mb_convert($s, 'UTF-8', $cs);
        if ($conv !== false && $conv !== '' && preg_match('//u', $conv) === 1) return $conv;
    }
    if (function_exists('iconv')) {
        $stripped = mail_safe_iconv('UTF-8', 'UTF-8//IGNORE', $s);
        if ($stripped !== false) return $stripped;
    }
    if (function_exists('mb_convert_encoding')) {
        $conv = mail_safe_mb_convert($s, 'UTF-8', 'UTF-8');
        if ($conv !== false && preg_match('//u', $conv) === 1) return $conv;
    }
    /* آخرین راه: حذف بایت‌های بالای ۱۲۷ تا خروجی حتماً JSON معتبر بماند */
    return preg_replace('/[\x80-\xFF]/', '', $s);
}
function mail_clean_utf8($v) {
    if (is_string($v)) return mail_clean_utf8_str($v);
    if (is_array($v)) {
        $out = [];
        foreach ($v as $k => $val) $out[$k] = mail_clean_utf8($val);
        return $out;
    }
    return $v;
}
function mail_json_flags() {
    return JSON_UNESCAPED_UNICODE | (defined('JSON_INVALID_UTF8_SUBSTITUTE') ? JSON_INVALID_UTF8_SUBSTITUTE : 0);
}
function mail_json_out($data) {
    global $MAIL_RESPONDED;
    $MAIL_RESPONDED = true;
    $json = json_encode(mail_clean_utf8($data), mail_json_flags());
    if ($json === false) {
        if (!headers_sent()) http_response_code(500);
        $json = '{"ok":false,"error":"mail_encode_failed: پاسخ سرور ساخته نشد (مشکل کدگذاری متن ایمیل)."}';
    }
    echo $json;
}
function mail_jerr($code, $msg, $http = 0) {
    if ($http) http_response_code($http);
    mail_json_out(['ok' => false, 'error' => $msg]);
    exit;
}
function mail_jok($extra = []) {
    mail_json_out(array_merge(['ok' => true], $extra));
    exit;
}
/* v34.39.83: خطای مهلک PHP (مثلاً تایم‌اوت/حافظه روی هاست) نباید صفحهٔ خالی ۵۰۰
   بدهد؛ پاسخ JSON خوانا برگردان تا فرانت علت واقعی را نشان دهد. */
register_shutdown_function(function () {
    global $MAIL_RESPONDED, $MAIL_STAGE;
    if ($MAIL_RESPONDED) return;
    $e = error_get_last();
    if (!$e || !in_array($e['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) return;
    @error_log('[mail.php] fatal stage=' . $MAIL_STAGE . ': ' . $e['message'] . ' in ' . $e['file'] . ':' . $e['line']);
    if (!headers_sent()) http_response_code(500);
    echo json_encode([
        'ok' => false,
        'error' => 'mail_fatal: خطای داخلی سرور هنگام پردازش درخواست ایمیل رخ داد؛ لطفاً لحظاتی بعد دوباره تلاش کنید و اگر ادامه داشت این پیام و ساعت خطا را به ادمین بدهید تا لاگ هاست بررسی شود.',
        'detail' => basename((string)$e['file']) . ':' . $e['line'] . ' stage=' . $MAIL_STAGE,
    ], mail_json_flags());
});

/* ---------- احراز هویت (همان الگوی gsc.php) ---------- */
$mailToken = auth_get_header_token();
$mailIdentity = auth_verify_token($mailToken);
if (!$mailIdentity) {
    mail_jerr(401, 'نشست شما نامعتبر یا منقضی شده است (عمر نشست ۲۴ ساعت). یک‌بار از CRM خارج شوید و دوباره وارد شوید، سپس دوباره تلاش کنید.', 401);
}
$MAIL_ROLE = strtolower((string)($mailIdentity['role'] ?? ''));
$MAIL_USER = trim((string)($mailIdentity['user'] ?? '')); /* v34.39.83: کلید امضاهای هر کاربر */

/* ---------- تنظیمات (همان الگوی sms_cfg/gsc_cfg) ---------- */
function mail_cfg(&$state = null, &$detail = null) {
    $state = null; $detail = null;
    $paths = [
        dirname(__DIR__, 2) . '/mail-config.php',
        dirname(__DIR__, 3) . '/mail-config.php',
        __DIR__ . '/mail-config.php',
    ];
    $f = null;
    foreach ($paths as $p) { if (is_file($p)) { $f = $p; break; } }
    if (!$f) { $state = 'missing'; return null; }
    try {
        ob_start();
        try { $c = require $f; } finally { $noise = (string)ob_get_clean(); }
    } catch (Throwable $e) {
        $noise = trim($e->getMessage());
        $bad = $f . '.broken-' . date('Ymd-His');
        $detail = @rename($f, $bad)
            ? 'فایل تنظیمات خراب بود و خودکار قرنطینه شد (' . basename($bad) . '): ' . $noise
            : 'خطای نحوی در فایل تنظیمات: ' . $noise;
        $state = 'syntax';
        return null;
    }
    if (!is_array($c)) { $state = 'not_array'; return null; }
    if (!extension_loaded('openssl')) { $state = 'no_openssl'; $detail = 'پسوند openssl روی هاست فعال نیست؛ اتصال امن به سرور ایمیل ممکن نیست.'; return $c; }
    $state = 'ok';
    return $c;
}

$MAIL_CFG_STATE = null; $MAIL_CFG_DETAIL = null;
$MAIL_CFG = mail_cfg($MAIL_CFG_STATE, $MAIL_CFG_DETAIL);
$MAIL_ROLES = ['admin', 'chairman', 'ceo', 'commercial'];
if (is_array($MAIL_CFG) && !empty($MAIL_CFG['roles']) && is_array($MAIL_CFG['roles'])) {
    $MAIL_ROLES = array_map(function ($r) { return strtolower(trim((string)$r)); }, $MAIL_CFG['roles']);
}
if (!in_array($MAIL_ROLE, $MAIL_ROLES, true)) {
    mail_jerr(403, 'دسترسی به پنل ایمیل شرکت فقط برای نقش‌های مجاز تعریف‌شده در تنظیمات سرور (' . implode('، ', $MAIL_ROLES) . ') است؛ نقش فعلی شما «' . $MAIL_ROLE . '» است. اگر باید دسترسی داشته باشید، از ادمین بخواهید نقش‌تان را به فهرست roles در mail-config.php اضافه کند.', 403);
}

function mail_accounts() {
    global $MAIL_CFG;
    if (!is_array($MAIL_CFG) || empty($MAIL_CFG['accounts']) || !is_array($MAIL_CFG['accounts'])) return [];
    $out = [];
    foreach ($MAIL_CFG['accounts'] as $a) {
        if (!is_array($a)) continue;
        $def = [
            'id' => trim((string)($a['id'] ?? '')),
            'label' => trim((string)($a['label'] ?? '')),
            'host' => trim((string)($a['host'] ?? '')),
            'imap_port' => (int)($a['imap_port'] ?? 993),
            'encryption' => strtolower(trim((string)($a['encryption'] ?? 'ssl'))),
            'username' => trim((string)($a['username'] ?? '')),
            'password' => (string)($a['password'] ?? ''),
            'from_name' => trim((string)($a['from_name'] ?? '')),
            'smtp_host' => trim((string)($a['smtp_host'] ?? '')),
            'smtp_port' => (int)($a['smtp_port'] ?? 465),
            'smtp_encryption' => strtolower(trim((string)($a['smtp_encryption'] ?? 'ssl'))),
            'smtp_username' => trim((string)($a['smtp_username'] ?? '')),
            'smtp_password' => (string)($a['smtp_password'] ?? ''),
            'ssl_verify' => array_key_exists('ssl_verify', $a) ? (bool)$a['ssl_verify'] : true,
        ];
        if ($def['id'] === '') $def['id'] = $def['username'] !== '' ? $def['username'] : 'acc' . (count($out) + 1);
        if ($def['label'] === '') $def['label'] = $def['username'];
        if ($def['from_name'] === '') $def['from_name'] = $def['username'];
        if ($def['smtp_host'] === '') $def['smtp_host'] = $def['host'];
        if ($def['smtp_username'] === '') $def['smtp_username'] = $def['username'];
        if ($def['smtp_password'] === '') $def['smtp_password'] = $def['password'];
        if ($def['smtp_port'] <= 0) $def['smtp_port'] = $def['smtp_encryption'] === 'tls' ? 587 : 465;
        $out[] = $def;
    }
    return $out;
}
function mail_account($id) {
    $all = mail_accounts();
    if (!$all) mail_jerr(503, 'mail_not_configured: هیچ حساب ایمیلی تنظیم نشده است.', 502);
    $id = trim((string)$id);
    foreach ($all as $a) { if ($id === '' || $a['id'] === $id) return $a; }
    mail_jerr(400, 'mail_account_unknown: حساب ایمیل انتخاب‌شده پیدا نشد.', 400);
}
function mail_require_configured() {
    global $MAIL_CFG, $MAIL_CFG_STATE, $MAIL_CFG_DETAIL;
    if ($MAIL_CFG_STATE === 'missing') mail_jerr(503, 'mail_not_configured: فایل mail-config.php روی سرور نیست. راهنمای فعال‌سازی در پنل ایمیل (حالت «تنظیم نشده») و فایل CRM-MAIL-PANEL-SETUP-FA.md آمده است.', 502);
    if ($MAIL_CFG_STATE === 'syntax') mail_jerr(503, 'mail_config_broken: ' . ($MAIL_CFG_DETAIL ?: 'فایل تنظیمات خطای نحوی دارد.'), 502);
    if ($MAIL_CFG_STATE !== 'ok' || !is_array($MAIL_CFG)) mail_jerr(503, 'mail_config_broken: فایل تنظیمات معتبر نیست (باید آرایه برگرداند؛ نمونه: api/mail-config.sample.php).', 502);
    $acc = mail_accounts();
    if (!$acc) mail_jerr(503, 'mail_not_configured: در mail-config.php هیچ حسابی در بخش accounts تعریف نشده است.', 502);
    foreach ($acc as $a) {
        if ($a['host'] === '' || $a['username'] === '' || $a['password'] === '') {
            mail_jerr(503, 'mail_incomplete: اطلاعات حساب «' . $a['label'] . '» ناقص است (host/username/password). رمز واقعی صندوق را فقط در mail-config.php روی سرور وارد کنید.', 502);
        }
    }
    return $acc;
}

/* ---------- ابزارهای تبدیل کدگذاری ---------- */
function mail_to_utf8($s, $charset = '') {
    $s = (string)$s;
    $cs = strtolower(trim((string)$charset));
    if ($cs === '' || $cs === 'utf-8' || $cs === 'utf8' || $cs === 'us-ascii' || $cs === 'ascii') {
        if (preg_match('//u', $s) === 1) return $s;
        /* v34.39.83: بایت‌های نامعتبر واقعی (ایمیل فارسی معمولاً windows-1256 است
           حتی اگر charset اشتباه/خالی اعلام شده باشد) — اول تبدیل، بعد حذف. */
        foreach (['Windows-1256', 'Windows-1252'] as $tryCs) {
            $conv = false;
            if (function_exists('iconv')) $conv = mail_safe_iconv($tryCs, 'UTF-8', $s);
            if (($conv === false || $conv === '') && function_exists('mb_convert_encoding')) $conv = mail_safe_mb_convert($s, 'UTF-8', $tryCs);
            if ($conv !== false && $conv !== '' && preg_match('//u', $conv) === 1) return $conv;
        }
        if (function_exists('iconv')) {
            $stripped = mail_safe_iconv('UTF-8', 'UTF-8//IGNORE', $s);
            if ($stripped !== false) return $stripped;
        }
        if (function_exists('mb_convert_encoding')) {
            $conv = mail_safe_mb_convert($s, 'UTF-8', 'UTF-8');
            if ($conv !== false && preg_match('//u', $conv) === 1) return $conv;
        }
        return preg_replace('/[\x80-\xFF]/', '', $s);
    }
    $aliases = ['windows-1256' => 'Windows-1256', 'iso-8859-6' => 'ISO-8859-6', 'windows-1252' => 'Windows-1252', 'koi8-r' => 'KOI8-R', 'iso-8859-1' => 'ISO-8859-1', 'x-user-defined' => 'Windows-1252'];
    $csUse = $aliases[$cs] ?? $cs;
    if (function_exists('mb_convert_encoding')) {
        $r = mail_safe_mb_convert($s, 'UTF-8', $csUse);
        if ($r !== false && $r !== '') return $r;
    }
    if (function_exists('iconv')) {
        $r = mail_safe_iconv($csUse, 'UTF-8//IGNORE', $s);
        if ($r !== false && $r !== '') return $r;
    }
    /* v34.39.83: هیچ‌وقت بایت نامعتبر خام برنگردان (JSON را می‌شکست) */
    return mail_clean_utf8_str($s);
}
/* رمزگشایی Encoded-Word در هدرها (=?UTF-8?B?...?=) */
function mail_decode_header($v) {
    $v = (string)$v;
    /* v34.39.83: خطای تبدیل یک هدر فقط همان هدر را بی‌اثر می‌کند */
    try {
        $out = preg_replace_callback('/=\?([^?\s]+)\?([bBqQ])\?([^?]*)\?=/', function ($m) {
            $cs = $m[1]; $bytes = '';
            if (strtoupper($m[2]) === 'B') $bytes = base64_decode($m[3], true);
            else $bytes = quoted_printable_decode(str_replace('_', ' ', $m[3]));
            if ($bytes === false) $bytes = '';
            return mail_to_utf8($bytes, $cs);
        }, $v);
        return $out === null ? $v : $out;
    } catch (Throwable $e) { return mail_clean_utf8_str($v); }
}
/* رمزگشایی نام پوشه‌ها (Modified UTF-7 مخصوص IMAP) */
function mail_utf7_decode($s) {
    $s = (string)$s;
    if (strpos($s, '&') === false) return $s;
    $out = ''; $len = strlen($s);
    for ($i = 0; $i < $len;) {
        if ($s[$i] !== '&') { $out .= $s[$i]; $i++; continue; }
        $end = strpos($s, '-', $i);
        if ($end === false) { $out .= '&'; $i++; continue; }
        $b64 = substr($s, $i + 1, $end - $i - 1);
        if ($b64 === '') $out .= '&';
        else {
            $b64p = strtr($b64, ',', '/');
            $pad = (4 - (strlen($b64p) % 4)) % 4;
            $bin = base64_decode($b64p . str_repeat('=', $pad), true);
            if ($bin !== false && $bin !== '') {
                $u = function_exists('mb_convert_encoding') ? mail_safe_mb_convert($bin, 'UTF-8', 'UTF-16BE') : false;
                if (($u === false || $u === '') && function_exists('iconv')) $u = mail_safe_iconv('UTF-16BE', 'UTF-8//IGNORE', $bin);
                $out .= ($u === false ? '' : $u);
            }
        }
        $i = $end + 1;
    }
    return $out;
}
function mail_imap_quote($s) {
    return '"' . str_replace(['\\', '"'], ['\\\\', '\\"'], (string)$s) . '"';
}
function mail_parse_imap_string($rest) {
    $rest = ltrim((string)$rest);
    if ($rest === '') return ['', ''];
    if ($rest[0] === '"') {
        $out = ''; $len = strlen($rest);
        for ($i = 1; $i < $len; $i++) {
            $ch = $rest[$i];
            if ($ch === '\\' && $i + 1 < $len) { $out .= $rest[$i + 1]; $i++; continue; }
            if ($ch === '"') return [$out, substr($rest, $i + 1)];
            $out .= $ch;
        }
        return [$out, ''];
    }
    $sp = strpos($rest, ' ');
    if ($sp === false) return [$rest, ''];
    return [substr($rest, 0, $sp), substr($rest, $sp + 1)];
}
function mail_parse_address($v) {
    $v = trim(mail_decode_header((string)$v));
    $addr = ''; $name = '';
    if (preg_match('/<([^<>]+)>/', $v, $m)) {
        $addr = trim($m[1]);
        $name = trim(str_replace($addr, '', str_replace(['<', '>'], ' ', $v)));
        $name = trim(preg_replace('/^"|"$/', '', trim($name)));
    } else if (preg_match('/([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})/', $v, $m)) {
        $addr = $m[1];
        $name = trim(str_replace($addr, '', $v));
        $name = trim(preg_replace('/^\(|\)$/', '', trim($name)));
    } else {
        $name = $v;
    }
    return ['name' => $name, 'addr' => $addr, 'display' => $name !== '' ? $name : $addr];
}
function mail_extract_emails($s) {
    if (!preg_match_all('/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/', (string)$s, $m)) return [];
    return array_values(array_unique($m[0]));
}
function mail_encode_phrase($s) {
    $s = (string)$s;
    if (!preg_match('/[^\x20-\x7E]/', $s) && !preg_match('/["(),:;<>@\[\]\\]/', $s)) return $s;
    if (!preg_match('/[^\x20-\x7E]/', $s)) return '"' . str_replace(['\\', '"'], ['\\\\', '\\"'], $s) . '"';
    $words = []; $chunk = ''; $len = strlen($s);
    for ($i = 0; $i < $len;) {
        $b = ord($s[$i]);
        $cl = $b >= 0xF0 ? 4 : ($b >= 0xE0 ? 3 : ($b >= 0xC0 ? 2 : 1));
        if ($i + $cl > $len) $cl = $len - $i;
        $piece = substr($s, $i, $cl);
        if (strlen($chunk) + strlen($piece) > 45 && $chunk !== '') { $words[] = $chunk; $chunk = ''; }
        $chunk .= $piece; $i += $cl;
    }
    if ($chunk !== '') $words[] = $chunk;
    return implode("\r\n ", array_map(function ($w) { return '=?UTF-8?B?' . base64_encode($w) . '?='; }, $words));
}
function mail_iso_date($v) {
    $v = trim((string)$v);
    if ($v === '') return null;
    /* v34.39.83: تاریخ خراب/عجیب هدر نباید کل فهرست را بیندازد */
    try { $ts = @strtotime($v); } catch (Throwable $e) { return null; }
    if ($ts === false) return null;
    try { $r = date('c', $ts); } catch (Throwable $e) { return null; }
    return $r === false ? null : $r;
}

/* ---------- کلاینت IMAP روی سوکت ---------- */
class PtfImap {
    private $sock = null;
    private $n = 0;
    public $error = '';
    public function __construct() {}
    public function close() {
        if ($this->sock) { @fclose($this->sock); $this->sock = null; }
    }
    public function connect($acc) {
        $host = $acc['host']; $port = (int)$acc['imap_port']; $enc = $acc['encryption'];
        $remote = ($enc === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
        $ctx = stream_context_create(['ssl' => [
            'verify_peer' => !empty($acc['ssl_verify']),
            'verify_peer_name' => !empty($acc['ssl_verify']),
            'allow_self_signed' => empty($acc['ssl_verify']),
            'SNI_enabled' => true,
            'peer_name' => $host,
        ]]);
        $errno = 0; $errstr = '';
        $this->sock = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
        if (!$this->sock) {
            $this->error = 'اتصال به سرور ایمیل (' . $host . ':' . $port . ') برقرار نشد' . ($errstr !== '' ? ' — ' . $errstr : '') . '. پورت‌های IMAP/SMTP را روی هاست بررسی کنید؛ گاهی میزبان خروجی به این پورت‌ها را مسدود می‌کند.';
            return false;
        }
        stream_set_timeout($this->sock, 20);
        $greeting = $this->readUntil(null);
        if ($greeting === false || strpos($greeting, '* OK') !== 0 && strpos($greeting, '* PREAUTH') !== 0) {
            // شاید خوشامد چندخطی باشد؛ اولین خط را ملاک بگیر
            $first = strtok((string)$greeting, "\r\n");
            if ($first === false || (strpos($first, '* OK') !== 0 && strpos($first, '* PREAUTH') !== 0)) {
                $this->error = 'سرور پاسخ معتبر نداد (احتمالاً پورت/رمزگذاری اشتباه است — برای IMAP امن از ۹۹۳ و ssl استفاده کنید).';
                $this->close();
                return false;
            }
        }
        if ($enc === 'tls' || $enc === 'starttls') {
            $r = $this->cmd('STARTTLS');
            if (!$r['ok']) { $this->error = 'STARTTLS توسط سرور پذیرفته نشد: ' . $r['text']; $this->close(); return false; }
            if (!@stream_socket_enable_crypto($this->sock, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                $this->error = 'فعال‌سازی TLS روی اتصال ناموفق بود.';
                $this->close(); return false;
            }
        }
        $r = $this->cmd('LOGIN ' . mail_imap_quote($acc['username']) . ' ' . mail_imap_quote($acc['password']));
        if (!$r['ok']) {
            $this->error = 'ورود به صندوق ایمیل رد شد (نام کاربری/رمز یا روش ورود). برای Gmail از «رمز برنامه (App Password)» استفاده کنید و برای Microsoft 365 محدودیت Basic Auth را در راهنما ببینید. جزئیات سرور: ' . $r['text'];
            $this->close();
            return false;
        }
        return true;
    }
    private function readUntil($tag) {
        $buf = '';
        while (true) {
            $line = @fgets($this->sock, 16384);
            if ($line === false) { $this->error = 'ارتباط با سرور ایمیل قطع شد (تایم‌اوت).'; return false; }
            $buf .= $line;
            $t = rtrim($line, "\r\n");
            if (preg_match('/\{(\d+)\}\s*$/', $t, $m)) {
                $len = (int)$m[1]; $chunk = '';
                while (strlen($chunk) < $len) {
                    $part = @fread($this->sock, min(16384, $len - strlen($chunk)));
                    if ($part === false || $part === '') break;
                    $chunk .= $part;
                }
                $buf .= $chunk;
                continue;
            }
            if ($tag !== null && strpos($line, $tag . ' ') === 0) break;
            if ($tag === null && (strpos($line, '* OK') === 0 || strpos($line, '* PREAUTH') === 0)) break;
        }
        return $buf;
    }
    public function cmd($str) {
        $this->n++;
        $tag = 'a' . $this->n;
        if (@fwrite($this->sock, $tag . ' ' . $str . "\r\n") === false) {
            $this->error = 'ارسال دستور به سرور ایمیل ناموفق بود.';
            return ['ok' => false, 'text' => $this->error, 'raw' => ''];
        }
        $raw = $this->readUntil($tag);
        if ($raw === false) return ['ok' => false, 'text' => $this->error, 'raw' => ''];
        $ok = false; $text = '';
        foreach (explode("\n", $raw) as $ln) {
            if (strpos($ln, $tag . ' OK') === 0) { $ok = true; $text = trim($ln); break; }
            if (strpos($ln, $tag . ' NO') === 0 || strpos($ln, $tag . ' BAD') === 0) { $text = trim($ln); break; }
        }
        if (!$ok && $text === '') $text = trim(substr($raw, -300));
        return ['ok' => $ok, 'text' => $text, 'raw' => $raw];
    }
    public function logout() {
        if ($this->sock) { @$this->cmd('LOGOUT'); $this->close(); }
    }
    /* APPEND با پیام آماده (برای کپی در پوشه ارسال‌شده‌ها) */
    public function append($folder, $messageBytes) {
        $this->n++;
        $tag = 'a' . $this->n;
        $head = $tag . ' APPEND ' . mail_imap_quote($folder) . ' (\Seen) {' . strlen($messageBytes) . "}\r\n";
        if (@fwrite($this->sock, $head) === false) return false;
        // منتظر اعلام آمادگی سرور (+ ...) بمانید
        $ready = false; $guard = 0;
        while ($guard++ < 50) {
            $line = @fgets($this->sock, 16384);
            if ($line === false) return false;
            if (strpos($line, '+') === 0) { $ready = true; break; }
            if (strpos($line, $tag . ' ') === 0) break;
        }
        if (!$ready) return false;
        @fwrite($this->sock, $messageBytes . "\r\n");
        $raw = $this->readUntil($tag);
        return $raw !== false && strpos($raw, $tag . ' OK') !== false;
    }
}
function mail_imap_connect($acc) {
    $c = new PtfImap();
    if (!$c->connect($acc)) mail_jerr(502, 'mail_connect_failed: ' . $c->error, 502);
    return $c;
}
function mail_imap_folders($imap) {
    $r = $imap->cmd('LIST "" "*"');
    if (!$r['ok']) mail_jerr(502, 'mail_list_failed: خواندن فهرست پوشه‌ها ناموفق بود: ' . $r['text'], 502);
    $out = [];
    foreach (explode("\n", $r['raw']) as $ln) {
        $ln = rtrim($ln, "\r");
        if (strpos($ln, '* LIST ') !== 0) continue;
        $rest = trim(substr($ln, 7));
        // flags داخل پرانتز
        if (isset($rest[0]) && $rest[0] === '(') {
            $depth = 0; $end = -1;
            for ($i = 0; $i < strlen($rest); $i++) {
                if ($rest[$i] === '(') $depth++;
                else if ($rest[$i] === ')') { $depth--; if ($depth === 0) { $end = $i; break; } }
            }
            if ($end < 0) continue;
            $rest = trim(substr($rest, $end + 1));
        }
        list($delim, $rest2) = mail_parse_imap_string($rest);
        list($name, $tail) = mail_parse_imap_string(trim($rest2));
        if ($name === '') continue;
        $label = mail_utf7_decode($name);
        $low = strtolower($label);
        $special = '';
        if ($low === 'inbox' || substr($low, -6) === '/inbox' || substr($low, -6) === '.inbox') $special = 'inbox';
        else if (strpos($low, 'sent') !== false || strpos($label, 'ارسال') !== false) $special = 'sent';
        else if (strpos($low, 'draft') !== false || strpos($label, 'پیش‌نویس') !== false) $special = 'drafts';
        else if (strpos($low, 'trash') !== false || strpos($low, 'deleted') !== false || strpos($label, 'زباله') !== false) $special = 'trash';
        else if (strpos($low, 'spam') !== false || strpos($low, 'junk') !== false || strpos($label, 'هرزنامه') !== false) $special = 'spam';
        else if (strpos($low, 'archive') !== false || strpos($label, 'بایگانی') !== false) $special = 'archive';
        $out[] = ['name' => $name, 'label' => $label, 'special' => $special, 'messages' => null, 'unseen' => null];
    }
    // مرتب‌سازی: INBOX اول، بعد ارسال‌شده/پیش‌نویس/زباله/هرزنامه
    $rank = ['inbox' => 0, 'sent' => 1, 'drafts' => 2, 'trash' => 3, 'spam' => 4, 'archive' => 5, '' => 9];
    usort($out, function ($a, $b) use ($rank) {
        $ra = $rank[$a['special']] ?? 9; $rb = $rank[$b['special']] ?? 9;
        if ($ra !== $rb) return $ra - $rb;
        return strnatcasecmp($a['label'], $b['label']);
    });
    return $out;
}
function mail_folder_status($imap, $folders) {
    $out = [];
    $count = 0;
    foreach ($folders as $f) {
        if ($count++ >= 40) { $out[] = $f; continue; }
        $r = $imap->cmd('STATUS ' . mail_imap_quote($f['name']) . ' (MESSAGES UNSEEN)');
        if ($r['ok'] && preg_match('/MESSAGES\s+(\d+)/i', $r['raw'], $m1) && preg_match('/UNSEEN\s+(\d+)/i', $r['raw'], $m2)) {
            $f['messages'] = (int)$m1[1]; $f['unseen'] = (int)$m2[1];
        }
        $out[] = $f;
    }
    return $out;
}
function mail_find_folder($folders, $special) {
    foreach ($folders as $f) { if ($f['special'] === $special) return $f; }
    return null;
}
/* استخراج اولین literal از یک بلوک FETCH */
function mail_first_literal($block) {
    if (!preg_match('/\{(\d+)\}\r?\n/', $block, $m, PREG_OFFSET_CAPTURE)) return null;
    $start = $m[0][1] + strlen($m[0][0]);
    return substr($block, $start, (int)$m[1][0]);
}
function mail_parse_fetch_blocks($raw) {
    $items = [];
    $parts = preg_split('/(?=\* \d+ FETCH \()/', $raw);
    foreach ($parts as $p) {
        if (!preg_match('/^\* (\d+) FETCH \(/', $p)) continue;
        $it = ['uid' => 0, 'flags' => [], 'seen' => false, 'internalDate' => null, 'size' => null, 'literal' => null];
        if (preg_match('/\bUID (\d+)/', $p, $m)) $it['uid'] = (int)$m[1];
        if (preg_match('/FLAGS \(([^)]*)\)/', $p, $m)) {
            $it['flags'] = array_filter(explode(' ', trim($m[1])));
            $it['seen'] = in_array('\Seen', $it['flags'], true);
        }
        if (preg_match('/INTERNALDATE "([^"]+)"/', $p, $m)) $it['internalDate'] = $m[1];
        if (preg_match('/RFC822\.SIZE (\d+)/', $p, $m)) $it['size'] = (int)$m[1];
        $it['literal'] = mail_first_literal($p);
        $items[] = $it;
    }
    return $items;
}

/* ---------- تجزیه MIME ---------- */
function mail_split_head_body($raw) {
    $raw = (string)$raw;
    $pos = strpos($raw, "\r\n\r\n");
    $sepLen = 4;
    if ($pos === false) { $pos = strpos($raw, "\n\n"); $sepLen = 2; }
    if ($pos === false) return [$raw, ''];
    return [substr($raw, 0, $pos), substr($raw, $pos + $sepLen)];
}
function mail_parse_headers($head) {
    $head = str_replace("\r\n", "\n", (string)$head);
    // unfold
    $head = preg_replace("/\n[ \t]+/", ' ', $head);
    $out = [];
    foreach (explode("\n", $head) as $ln) {
        if (!preg_match('/^([^:\s]+):\s?(.*)$/', $ln, $m)) continue;
        $k = strtolower(trim($m[1]));
        if (!isset($out[$k])) $out[$k] = trim($m[2]);
    }
    return $out;
}
function mail_param($value, $name) {
    $value = (string)$value;
    $name = strtolower($name);
    // RFC2231 تک‌تکه: name*=charset'lang'%XX
    if (preg_match('/(?:^|;)\s*' . preg_quote($name, '/') . '\*\s*=\s*([^;]+)/i', $value, $m)) {
        $v = trim($m[1], "\" \t");
        $parts = explode("'", $v, 3);
        if (count($parts) === 3) {
            $cs = $parts[0] !== '' ? $parts[0] : 'UTF-8';
            $dec = rawurldecode($parts[2]);
            return mail_decode_header(mail_to_utf8($dec, $cs));
        }
        return mail_decode_header(rawurldecode($v));
    }
    if (preg_match('/(?:^|;)\s*' . preg_quote($name, '/') . '\s*=\s*"((?:[^"\\]|\\.)*)"/i', $value, $m)) {
        return mail_decode_header(stripslashes($m[1]));
    }
    if (preg_match('/(?:^|;)\s*' . preg_quote($name, '/') . '\s*=\s*([^;]+)/i', $value, $m)) {
        return mail_decode_header(trim($m[1], "\" \t"));
    }
    return null;
}
function mail_decode_body($headers, $body) {
    $cte = strtolower(trim((string)($headers['content-transfer-encoding'] ?? '7bit')));
    $charset = mail_param($headers['content-type'] ?? '', 'charset') ?: 'utf-8';
    if ($cte === 'base64') $data = base64_decode(preg_replace('/\s+/', '', $body), true);
    else if ($cte === 'quoted-printable') $data = quoted_printable_decode($body);
    else $data = $body;
    if ($data === false) $data = $body;
    return [mail_to_utf8($data, $charset), $data];
}
function mail_parse_mime($raw) {
    list($headStr, $body) = mail_split_head_body($raw);
    $headers = mail_parse_headers($headStr);
    $result = ['headers' => $headers, 'text' => '', 'html' => '', 'attachments' => []];
    mail_parse_part($headers, $body, $result);
    return $result;
}
function mail_parse_part($headers, $body, &$result) {
    $ctypeRaw = (string)($headers['content-type'] ?? 'text/plain');
    $ctype = strtolower(trim(explode(';', $ctypeRaw)[0]));
    if ($ctype === '') $ctype = 'text/plain';
    $disp = strtolower(trim(explode(';', (string)($headers['content-disposition'] ?? ''))[0]));
    if (strpos($ctype, 'multipart/') === 0) {
        $boundary = mail_param($ctypeRaw, 'boundary');
        if ($boundary === null || $boundary === '') {
            mail_collect_leaf($headers, $body, $result);
            return;
        }
        $delim = '--' . $boundary;
        $chunks = explode("\n", str_replace("\r\n", "\n", (string)$body));
        $parts = []; $cur = null;
        foreach ($chunks as $ln) {
            $t = rtrim($ln, " \t");
            if ($t === $delim || $t === $delim . '--') {
                if ($cur !== null) $parts[] = $cur;
                $cur = ($t === $delim) ? '' : null;
                if ($t === $delim . '--') break;
                continue;
            }
            if ($cur !== null) $cur .= $ln . "\n";
        }
        if ($cur !== null && $cur !== '') $parts[] = $cur;
        foreach ($parts as $p) {
            list($hStr, $bStr) = mail_split_head_body($p);
            mail_parse_part(mail_parse_headers($hStr), $bStr, $result);
        }
        return;
    }
    mail_collect_leaf($headers, $body, $result, $ctype, $disp);
}
function mail_collect_leaf($headers, $body, &$result, $ctype = null, $disp = null) {
    $ctypeRaw = (string)($headers['content-type'] ?? 'text/plain');
    if ($ctype === null) $ctype = strtolower(trim(explode(';', $ctypeRaw)[0])) ?: 'text/plain';
    if ($disp === null) $disp = strtolower(trim(explode(';', (string)($headers['content-disposition'] ?? ''))[0]));
    list($textData, $rawData) = mail_decode_body($headers, (string)$body);
    $fname = mail_param((string)($headers['content-disposition'] ?? ''), 'filename');
    if ($fname === null) $fname = mail_param($ctypeRaw, 'name');
    $isAttach = ($disp === 'attachment') || ($fname !== null && $fname !== '' && $ctype !== 'text/plain' && $ctype !== 'text/html');
    if ($isAttach) {
        $result['attachments'][] = [
            'name' => $fname !== null && $fname !== '' ? $fname : 'attachment',
            'mime' => $ctype,
            'data' => $rawData,
            'size' => strlen($rawData),
            'cid' => isset($headers['content-id']) ? trim($headers['content-id'], '<>') : null,
            'inline' => ($disp === 'inline'),
        ];
        return;
    }
    if ($ctype === 'text/html') {
        if ($result['html'] === '') $result['html'] = $textData;
        return;
    }
    if ($ctype === 'text/plain' || strpos($ctype, 'text/') === 0) {
        if ($result['text'] === '') $result['text'] = $textData;
        else $result['text'] .= "\n" . $textData;
        return;
    }
    // هر نوع دیگری ضمیمه محسوب می‌شود
    $result['attachments'][] = [
        'name' => $fname !== null && $fname !== '' ? $fname : 'attachment',
        'mime' => $ctype,
        'data' => $rawData,
        'size' => strlen($rawData),
        'cid' => isset($headers['content-id']) ? trim($headers['content-id'], '<>') : null,
        'inline' => false,
    ];
}
function mail_sanitize_html($html, $allowStyle = false) {
    $html = (string)$html;
    // حذف کامل بلاک‌های خطرناک همراه محتوا
    $html = preg_replace('/<(script|style|iframe|object|embed|form|noscript|template|svg|math)\b[^>]*>.*?<\/\1\s*>/is', '', $html);
    $html = preg_replace('/<(script|style|iframe|object|embed|form|noscript|template|svg|math|link|meta|base|input|button|select|textarea|title)\b[^>]*\/?>/is', '', $html);
    $allowed = '<a><b><strong><i><em><u><s><p><br><div><span><table><thead><tbody><tfoot><tr><td><th><ul><ol><li><img><h1><h2><h3><h4><h5><h6><blockquote><pre><code><small><sub><sup><hr><figure><figcaption><dl><dt><dd><font><center>';
    $html = strip_tags($html, $allowed);
    // حذف handlerها و style خطرناک و آدرس‌های اسکریپتی
    $html = preg_replace('/\son\w+\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $html);
    if (!$allowStyle) {
        $html = preg_replace('/\sstyle\s*=\s*("[^"]*"|\'[^\']*\')/i', '', $html);
    } else {
        /* v34.39.83 (امضا): استایل‌های نمایشی (رنگ/تراز/فونت) مجازند؛
           فقط استایل‌های اسکریپتی/شبکه‌ای حذف می‌شوند. */
        $html = preg_replace_callback('/\sstyle\s*=\s*("[^"]*"|\'[^\']*\')/i', function ($m) {
            return preg_match('/expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:|-moz-binding|url\s*\(/i', $m[0]) ? '' : $m[0];
        }, $html);
    }
    $html = preg_replace('/(href|src|xlink:href)\s*=\s*"\s*(javascript:|vbscript:|data\s*:\s*text\/html)[^"]*"/i', '$1="#"', $html);
    $html = preg_replace("/(href|src|xlink:href)\\s*=\\s*'\\s*(javascript:|vbscript:)[^']*'/i", '$1="#"', $html);
    return $html;
}
function mail_inline_cids($html, $attachments) {
    foreach ($attachments as $a) {
        if (!$a['inline'] && empty($a['cid'])) continue;
        if (empty($a['cid']) || strpos($a['mime'], 'image/') !== 0) continue;
        if (($a['size'] ?? 0) > 2097152) continue;
        $uri = 'data:' . $a['mime'] . ';base64,' . base64_encode($a['data']);
        $html = str_replace('cid:' . $a['cid'], $uri, $html);
    }
    return $html;
}
function mail_fetch_full($imap, $uid) {
    $r = $imap->cmd('UID FETCH ' . (int)$uid . ' (UID BODY.PEEK[])');
    if (!$r['ok']) return null;
    $blocks = mail_parse_fetch_blocks($r['raw']);
    foreach ($blocks as $b) { if ($b['literal'] !== null) return $b['literal']; }
    return null;
}

/* ---------- v34.39.83: امضاهای ایمیل هر کاربر (شبیه Outlook) ----------
   ذخیره سمت سرور در crm/data/mail-signatures.json — مثل کش gsc.
   ساختار: { users: {username: [ {id,name,html,images:[{cid,mime,filename,data}],updated} ]},
             defaults: {username: sigId} }
   تصاویر امضا به‌صورت base64 جدا نگه داشته می‌شوند و در HTML با cid: ارجاع داده می‌شوند
   (در ایمیل ارسالی به‌صورت MIME inline واقعی فرستاده می‌شوند — data URI در ایمیل کار نمی‌کند). */
function mail_sig_store_file() {
    $dir = __DIR__ . '/../crm/data';
    if (!is_dir($dir)) { @mkdir($dir, 0755, true); @file_put_contents($dir . '/.htaccess', "Deny from all\n"); }
    return $dir . '/mail-signatures.json';
}
function mail_sigs_load() {
    $f = mail_sig_store_file();
    $empty = ['users' => [], 'defaults' => []];
    if (!is_file($f)) return $empty;
    $raw = @file_get_contents($f);
    if ($raw === false || trim((string)$raw) === '') return $empty;
    $d = json_decode((string)$raw, true);
    if (!is_array($d) || !isset($d['users']) || !is_array($d['users'])) {
        @rename($f, $f . '.corrupt.' . date('YmdHis'));
        return $empty;
    }
    if (!isset($d['defaults']) || !is_array($d['defaults'])) $d['defaults'] = [];
    return $d;
}
function mail_sigs_save($store) {
    $f = mail_sig_store_file();
    $tmp = $f . '.tmp.' . bin2hex(function_exists('random_bytes') ? random_bytes(4) : uniqid('', true));
    $json = json_encode($store, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    if ($json === false || @file_put_contents($tmp, $json, LOCK_EX) === false) return false;
    return @rename($tmp, $f);
}
function mail_sigs_for_user($store, $user) {
    return isset($store['users'][$user]) && is_array($store['users'][$user]) ? $store['users'][$user] : [];
}
function mail_sig_find($store, $user, $id) {
    foreach (mail_sigs_for_user($store, $user) as $s) {
        if (($s['id'] ?? '') === $id) return $s;
    }
    return null;
}
function mail_sig_sanitize_images($rawImages) {
    $out = []; $total = 0;
    $allowedMime = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!is_array($rawImages)) return [$out, ''];
    foreach ($rawImages as $im) {
        if (!is_array($im)) continue;
        $cid = trim((string)($im['cid'] ?? ''));
        $mime = strtolower(trim((string)($im['mime'] ?? '')));
        $dataB64 = preg_replace('/\s+/', '', (string)($im['data'] ?? ''));
        if (!preg_match('/^[A-Za-z0-9._-]{1,80}$/', $cid)) return [null, 'شناسه تصویر امضا معتبر نیست.'];
        if (!in_array($mime, $allowedMime, true)) return [null, 'فرمت تصویر امضا پشتیبانی نمی‌شود (فقط PNG/JPG/GIF/WEBP).'];
        $bytes = base64_decode($dataB64, true);
        if ($bytes === false || $bytes === '') return [null, 'داده تصویر امضا خراب است؛ تصویر را دوباره درج کنید.'];
        $sz = strlen($bytes);
        if ($sz > 1048576) return [null, 'حجم هر تصویر امضا حداکثر ۱ مگابایت است (تصویر کوچک‌تر/فشرده‌تر انتخاب کنید).'];
        $total += $sz;
        if ($total > 3145728) return [null, 'مجموع حجم تصاویر امضا حداکثر ۳ مگابایت است.'];
        $fname = basename(str_replace(['\\', '/'], '/', (string)($im['filename'] ?? 'image')));
        $fname = preg_replace('/[\r\n"]+/', '_', $fname);
        if ($fname === '' || $fname === '.') $fname = 'image';
        $out[] = ['cid' => $cid, 'mime' => $mime, 'filename' => $fname, 'data' => base64_encode($bytes)];
        if (count($out) > 5) return [null, 'در هر امضا حداکثر ۵ تصویر می‌توان گذاشت.'];
    }
    return [$out, ''];
}
function mail_sig_clean_html($html, $images) {
    $html = mail_sanitize_html($html, true);
    $cids = [];
    foreach ((array)$images as $im) $cids[$im['cid']] = 1;
    // هر <img> با cid ناشناخته یا data URI باقی‌مانده حذف شود تا در ایمیل گیرنده تصویر خراب نماند
    $html = preg_replace_callback('/<img\b[^>]*>/i', function ($m) use ($cids) {
        $tag = $m[0];
        if (preg_match('/\bsrc\s*=\s*"cid:([^"]+)"/i', $tag, $mm)) {
            return isset($cids[trim($mm[1])]) ? $tag : '';
        }
        if (preg_match('/\bsrc\s*=\s*\'cid:([^\']+)\'/i', $tag, $mm)) {
            return isset($cids[trim($mm[1])]) ? $tag : '';
        }
        if (preg_match('/\bsrc\s*=\s*"data:/i', $tag)) return '';
        return $tag;
    }, $html);
    return $html === null ? '' : $html;
}
function mail_text_to_html($text) {
    $text = str_replace(["\r\n", "\r"], "\n", (string)$text);
    $paras = preg_split("/\n{2,}/", trim($text));
    $out = [];
    foreach ($paras as $p) {
        if (trim($p) === '') continue;
        $out[] = '<p>' . str_replace("\n", '<br>', htmlspecialchars($p, ENT_QUOTES, 'UTF-8')) . '</p>';
    }
    return implode("\n", $out);
}
function mail_b64_block($bytes) {
    return rtrim(chunk_split(base64_encode((string)$bytes), 76, "\r\n"), "\r\n");
}
function mail_mime_boundary($tag) {
    $r = function_exists('random_bytes') ? bin2hex(random_bytes(8)) : preg_replace('/[^A-Za-z0-9]/', '', uniqid('', true));
    return '=_ptf_' . $tag . '_' . $r . '_=';
}
function mail_filename_param($name, $param = 'filename') {
    $raw = basename(str_replace(['\\', '/'], '/', (string)$name));
    $raw = preg_replace('/[\r\n"]+/', '_', $raw);
    if ($raw === '' || $raw === '.') $raw = 'file';
    $ascii = preg_replace('/[^\x20-\x7E]/', '_', $raw);
    $ascii = str_replace(['\\', '"'], '_', $ascii);
    $param = $param === 'name' ? 'name' : 'filename';
    return $param . '="' . $ascii . '"; ' . $param . '*=UTF-8\'\'' . rawurlencode($raw);
}

/* ---------- کلاینت SMTP روی سوکت ---------- */
class PtfSmtp {
    private $sock = null;
    public $error = '';
    private function readResp() {
        $text = ''; $code = 0;
        while (true) {
            $line = @fgets($this->sock, 16384);
            if ($line === false) { $this->error = 'قطع اتصال از سرور ارسال ایمیل (SMTP).'; return [0, $text]; }
            $text .= $line;
            if (strlen($line) >= 4 && $line[3] === ' ') { $code = (int)substr($line, 0, 3); break; }
            if (strlen($line) < 4) { $code = (int)substr($line, 0, 3); break; }
        }
        return [$code, $text];
    }
    private function sendLine($s) { return @fwrite($this->sock, $s . "\r\n") !== false; }
    public function send($acc, $fromAddr, $rcpts, $message) {
        $host = $acc['smtp_host']; $port = (int)$acc['smtp_port']; $enc = $acc['smtp_encryption'];
        $remote = ($enc === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
        $ctx = stream_context_create(['ssl' => [
            'verify_peer' => !empty($acc['ssl_verify']),
            'verify_peer_name' => !empty($acc['ssl_verify']),
            'allow_self_signed' => empty($acc['ssl_verify']),
            'SNI_enabled' => true,
            'peer_name' => $host,
        ]]);
        $errno = 0; $errstr = '';
        $this->sock = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
        if (!$this->sock) {
            $this->error = 'اتصال به سرور ارسال ایمیل (' . $host . ':' . $port . ') برقرار نشد' . ($errstr !== '' ? ' — ' . $errstr : '') . '؛ پورت SMTP روی هاست را بررسی کنید.';
            return false;
        }
        stream_set_timeout($this->sock, 20);
        list($code, $txt) = $this->readResp();
        if ($code !== 220) { $this->error = 'سرور ارسال ایمیل پاسخ درست نداد: ' . trim($txt); $this->close(); return false; }
        $this->sendLine('EHLO [127.0.0.1]');
        list($code, $txt) = $this->readResp();
        if ($enc === 'tls') {
            $this->sendLine('STARTTLS');
            list($code, $txt) = $this->readResp();
            if ($code !== 220) { $this->error = 'STARTTLS روی سرور ارسال پذیرفته نشد: ' . trim($txt); $this->close(); return false; }
            if (!@stream_socket_enable_crypto($this->sock, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                $this->error = 'فعال‌سازی TLS روی اتصال ارسال ناموفق بود.'; $this->close(); return false;
            }
            $this->sendLine('EHLO [127.0.0.1]');
            list($code, $txt) = $this->readResp();
        }
        $this->sendLine('AUTH LOGIN');
        list($code, $txt) = $this->readResp();
        if ($code !== 334) { $this->error = 'AUTH LOGIN توسط سرور ارسال پذیرفته نشد (ممکن است ارسال بدون احراز یا با روش دیگری باشد): ' . trim($txt); $this->close(); return false; }
        $this->sendLine(base64_encode($acc['smtp_username']));
        list($code, $txt) = $this->readResp();
        if ($code !== 334) { $this->error = 'نام کاربری ارسال ایمیل رد شد: ' . trim($txt); $this->close(); return false; }
        $this->sendLine(base64_encode($acc['smtp_password']));
        list($code, $txt) = $this->readResp();
        if ($code !== 235) { $this->error = 'رمز ارسال ایمیل رد شد: ' . trim($txt); $this->close(); return false; }
        $this->sendLine('MAIL FROM:<' . $fromAddr . '>');
        list($code, $txt) = $this->readResp();
        if ($code !== 250) { $this->error = 'MAIL FROM رد شد: ' . trim($txt); $this->close(); return false; }
        foreach ($rcpts as $rc) {
            $this->sendLine('RCPT TO:<' . $rc . '>');
            list($code, $txt) = $this->readResp();
            if ($code !== 250 && $code !== 251) { $this->error = 'گیرنده «' . $rc . '» توسط سرور رد شد: ' . trim($txt); $this->close(); return false; }
        }
        $this->sendLine('DATA');
        list($code, $txt) = $this->readResp();
        if ($code !== 354) { $this->error = 'شروع ارسال متن رد شد: ' . trim($txt); $this->close(); return false; }
        // dot-stuffing
        $message = str_replace("\r\n.", "\r\n..", $message);
        if (strpos($message, "\r\n") !== 0) $message = '.' === substr($message, 0, 1) ? '.' . $message : $message;
        @fwrite($this->sock, $message . "\r\n.\r\n");
        list($code, $txt) = $this->readResp();
        if ($code !== 250) { $this->error = 'سرور ارسال، پیام را نپذیرفت: ' . trim($txt); $this->close(); return false; }
        $this->sendLine('QUIT');
        $this->close();
        return true;
    }
    public function close() { if ($this->sock) { @fclose($this->sock); $this->sock = null; } }
}

/* ---------- اکشن‌ها ---------- */
$action = (string)($_REQUEST['action'] ?? '');

if ($action === 'status') {
    $accs = mail_accounts();
    $meta = [];
    foreach ($accs as $a) {
        $meta[] = ['id' => $a['id'], 'label' => $a['label'], 'username' => $a['username'], 'from_name' => $a['from_name'],
            'has_password' => $a['password'] !== ''];
    }
    mail_jok([
        'configured' => $MAIL_CFG_STATE === 'ok' && count($accs) > 0,
        'state' => $MAIL_CFG_STATE,
        'detail' => $MAIL_CFG_DETAIL,
        'roles' => $MAIL_ROLES,
        'accounts' => $meta,
    ]);
}

if ($action === '') mail_jerr(400, 'action لازم است (status/selftest/folders/list/read/attachment/seen/trash/send).', 400);

/* ---------- v34.39.83: اکشن‌های امضاهای کاربر (قبل از نیاز به کانفیگ صندوق) ---------- */
if (in_array($action, ['sig_list', 'sig_save', 'sig_delete', 'sig_default'], true)) {
    if ($MAIL_USER === '') mail_jerr(401, 'نام کاربر جاری از توکن خوانده نشد؛ یک‌بار خارج و دوباره وارد شوید.', 401);
    $store = mail_sigs_load();
    if ($action === 'sig_list') {
        mail_jok([
            'signatures' => mail_sigs_for_user($store, $MAIL_USER),
            'defaultId' => $store['defaults'][$MAIL_USER] ?? '',
        ]);
    }
    if ($action === 'sig_save') {
        $id = trim((string)($_REQUEST['id'] ?? ''));
        $name = trim((string)($_REQUEST['name'] ?? ''));
        $html = (string)($_REQUEST['html'] ?? '');
        $makeDefault = (($_REQUEST['makeDefault'] ?? '0') === '1');
        if ($name === '') mail_jerr(400, 'نام امضا را بنویسید (مثلاً: امضای شرکت).', 400);
        $nameLen = function_exists('mb_strlen') ? mb_strlen($name, 'UTF-8') : strlen($name);
        if ($nameLen > 60) mail_jerr(400, 'نام امضا حداکثر ۶۰ نویسه است.', 400);
        if (strlen($html) > 200000) mail_jerr(400, 'متن امضا زیادی طولانی است.', 400);
        $rawImages = json_decode((string)($_REQUEST['images'] ?? '[]'), true);
        if ($rawImages === null && trim((string)($_REQUEST['images'] ?? '')) !== '' && trim((string)($_REQUEST['images'] ?? '')) !== '[]') {
            mail_jerr(400, 'داده تصاویر امضا خراب است؛ صفحه را تازه و دوباره ذخیره کنید.', 400);
        }
        list($images, $imgErr) = mail_sig_sanitize_images(is_array($rawImages) ? $rawImages : []);
        if ($images === null) mail_jerr(400, $imgErr !== '' ? $imgErr : 'تصاویر امضا معتبر نیستند.', 400);
        $cleanHtml = mail_sig_clean_html($html, $images);
        if (trim(strip_tags($cleanHtml)) === '' && !preg_match('/<img\b/i', $cleanHtml)) {
            mail_jerr(400, 'متن امضا خالی است؛ چیزی بنویسید یا تصویر بگذارید.', 400);
        }
        $list = mail_sigs_for_user($store, $MAIL_USER);
        $existingIdx = -1;
        foreach ($list as $i => $s) { if (($s['id'] ?? '') === $id && $id !== '') { $existingIdx = $i; break; } }
        if ($existingIdx < 0) {
            if (count($list) >= 20) mail_jerr(400, 'حداکثر ۲۰ امضا می‌توان ساخت؛ یکی از قبلی‌ها را حذف کنید.', 400);
            $id = 'sig' . time() . (function_exists('random_bytes') ? bin2hex(random_bytes(3)) : substr(uniqid('', true), -6));
            $existingIdx = count($list);
        }
        $list[$existingIdx] = [
            'id' => $id, 'name' => $name, 'html' => $cleanHtml,
            'images' => $images, 'updated' => date('c'),
        ];
        if (!isset($store['users'][$MAIL_USER]) || !is_array($store['users'][$MAIL_USER])) $store['users'][$MAIL_USER] = [];
        $store['users'][$MAIL_USER] = array_values($list);
        if ($makeDefault) $store['defaults'][$MAIL_USER] = $id;
        if (!mail_sigs_save($store)) mail_jerr(502, 'mail_sig_save_failed: ذخیره امضا روی سرور ناموفق بود (دسترسی نوشتن به crm/data را بررسی کنید).', 502);
        mail_jok(['saved' => true, 'id' => $id, 'defaultId' => $store['defaults'][$MAIL_USER] ?? '']);
    }
    if ($action === 'sig_delete') {
        $id = trim((string)($_REQUEST['id'] ?? ''));
        if ($id === '') mail_jerr(400, 'شناسه امضا لازم است.', 400);
        $list = mail_sigs_for_user($store, $MAIL_USER);
        $kept = [];
        foreach ($list as $s) { if (($s['id'] ?? '') !== $id) $kept[] = $s; }
        if (!isset($store['users'][$MAIL_USER])) $store['users'][$MAIL_USER] = [];
        $store['users'][$MAIL_USER] = $kept;
        if (($store['defaults'][$MAIL_USER] ?? '') === $id) $store['defaults'][$MAIL_USER] = '';
        if (!mail_sigs_save($store)) mail_jerr(502, 'mail_sig_delete_failed: حذف امضا روی سرور ناموفق بود.', 502);
        mail_jok(['deleted' => true, 'id' => $id]);
    }
    if ($action === 'sig_default') {
        $id = trim((string)($_REQUEST['id'] ?? ''));
        if ($id !== '' && !mail_sig_find($store, $MAIL_USER, $id)) {
            mail_jerr(404, 'mail_sig_not_found: این امضا پیدا نشد (شاید حذف شده است).', 404);
        }
        if (!isset($store['defaults']) || !is_array($store['defaults'])) $store['defaults'] = [];
        $store['defaults'][$MAIL_USER] = $id;
        if (!mail_sigs_save($store)) mail_jerr(502, 'mail_sig_default_failed: ذخیره امضای پیش‌فرض ناموفق بود.', 502);
        mail_jok(['defaultId' => $id]);
    }
}

/* از اینجا به بعد تنظیمات کامل لازم است */
mail_require_configured();
$accountId = (string)($_REQUEST['account'] ?? '');

if ($action === 'selftest') {
    $acc = mail_account($accountId);
    $imap = new PtfImap();
    if (!$imap->connect($acc)) mail_jerr(502, 'mail_connect_failed: ' . $imap->error, 502);
    $folders = mail_imap_folders($imap);
    $st = mail_folder_status($imap, array_slice($folders, 0, 5));
    $inbox = null;
    foreach ($st as $f) { if ($f['special'] === 'inbox') { $inbox = $f; break; } }
    $imap->logout();
    mail_jok([
        'account' => ['id' => $acc['id'], 'label' => $acc['label'], 'username' => $acc['username']],
        'folderCount' => count($folders),
        'inbox' => $inbox ? ['messages' => $inbox['messages'], 'unseen' => $inbox['unseen']] : null,
        'message' => 'اتصال به سرور ایمیل برقرار شد ✅ — ' . count($folders) . ' پوشه پیدا شد' . ($inbox ? ' و صندوق ورودی ' . $inbox['messages'] . ' ایمیل (' . $inbox['unseen'] . ' خوانده‌نشده) دارد.' : '.'),
    ]);
}

if ($action === 'folders') {
    $acc = mail_account($accountId);
    $imap = mail_imap_connect($acc);
    $folders = mail_folder_status($imap, mail_imap_folders($imap));
    $imap->logout();
    mail_jok(['folders' => $folders]);
}

if ($action === 'list') {
    $acc = mail_account($accountId);
    $folder = trim((string)($_REQUEST['folder'] ?? 'INBOX'));
    if ($folder === '' || preg_match('/[\r\n]/', $folder)) mail_jerr(400, 'نام پوشه معتبر نیست.', 400);
    $limit = max(1, min(50, (int)($_REQUEST['limit'] ?? 30)));
    $offset = max(0, (int)($_REQUEST['offset'] ?? 0));
    $q = trim((string)($_REQUEST['q'] ?? ''));
    $MAIL_STAGE = 'list:examine';
    $imap = mail_imap_connect($acc);
    $sel = $imap->cmd('EXAMINE ' . mail_imap_quote($folder));
    if (!$sel['ok']) { $imap->logout(); mail_jerr(502, 'mail_folder_failed: بازکردن پوشه «' . $folder . '» ناموفق بود: ' . $sel['text'], 502); }
    $crit = 'ALL';
    if ($q !== '') {
        /* v34.39.83: mb_substr روی همه هاست‌ها نیست؛ بدون گارد، جستجو ۵۰۰ می‌داد */
        $qCut = function_exists('mb_substr') ? mb_substr($q, 0, 80) : substr($q, 0, 80);
        $esc = str_replace(['\\', '"', "\r", "\n"], ['\\\\', '\\"', '', ''], $qCut);
        $crit = 'OR OR FROM "' . $esc . '" SUBJECT "' . $esc . '" TEXT "' . $esc . '"';
    }
    $MAIL_STAGE = 'list:search';
    $sr = $imap->cmd('SEARCH ' . $crit);
    if (!$sr['ok']) { $imap->logout(); mail_jerr(502, 'mail_search_failed: جستجو/خواندن فهرست پیام‌ها ناموفق بود: ' . $sr['text'], 502); }
    $uids = [];
    if (preg_match('/\* SEARCH(.*)/', $sr['raw'], $mm)) {
        $nums = preg_split('/\s+/', trim($mm[1]));
        foreach ($nums as $n) { if ($n !== '' && ctype_digit($n)) $uids[] = (int)$n; }
    }
    rsort($uids, SORT_NUMERIC);
    $total = count($uids);
    $slice = array_slice($uids, $offset, $limit);
    $msgs = []; $skipped = 0;
    if ($slice) {
        $set = implode(',', $slice);
        $MAIL_STAGE = 'list:fetch';
        $fr = $imap->cmd('UID FETCH ' . $set . ' (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER.FIELDS (SUBJECT FROM TO DATE MESSAGE-ID)])');
        if ($fr['ok']) {
            $byUid = [];
            foreach (mail_parse_fetch_blocks($fr['raw']) as $b) if ($b['uid']) $byUid[$b['uid']] = $b;
            $MAIL_STAGE = 'list:parse';
            foreach ($slice as $uid) {
              /* v34.39.83: یک ایمیل خراب فقط خودش رد می‌شود، کل صندوق نه */
              try {
                $b = $byUid[$uid] ?? null;
                if (!$b) continue;
                $hdrs = $b['literal'] !== null ? mail_parse_headers(mail_split_head_body($b['literal'])[0]) : [];
                $from = mail_parse_address($hdrs['from'] ?? '');
                $msgs[] = [
                    'uid' => $uid,
                    'seen' => !empty($b['seen']),
                    'flags' => array_values($b['flags']),
                    'size' => $b['size'],
                    'date' => mail_iso_date($hdrs['date'] ?? '') ?: mail_iso_date($b['internalDate'] ?: ''),
                    'subject' => isset($hdrs['subject']) ? mail_decode_header($hdrs['subject']) : '(بدون عنوان)',
                    'from' => $from['display'],
                    'fromAddr' => $from['addr'],
                    'to' => isset($hdrs['to']) ? mail_decode_header($hdrs['to']) : '',
                    'messageId' => $hdrs['message-id'] ?? '',
                ];
              } catch (Throwable $e) { $skipped++; @error_log('[mail.php] list msg skipped uid=' . $uid . ': ' . $e->getMessage()); continue; }
            }
        }
    }
    $MAIL_STAGE = 'list:output';
    $imap->logout();
    mail_jok(['folder' => $folder, 'total' => $total, 'offset' => $offset, 'limit' => $limit, 'messages' => $msgs, 'skipped' => $skipped]);
}

if ($action === 'read') {
    $acc = mail_account($accountId);
    $folder = trim((string)($_REQUEST['folder'] ?? 'INBOX'));
    $uid = (int)($_REQUEST['uid'] ?? 0);
    if ($uid <= 0 || preg_match('/[\r\n]/', $folder)) mail_jerr(400, 'پارامترهای خواندن ایمیل ناقص است.', 400);
    $markSeen = (($_REQUEST['markSeen'] ?? '1') !== '0');
    $MAIL_STAGE = 'read:select';
    $imap = mail_imap_connect($acc);
    $sel = $imap->cmd('SELECT ' . mail_imap_quote($folder));
    if (!$sel['ok']) { $imap->logout(); mail_jerr(502, 'mail_folder_failed: بازکردن پوشه ناموفق بود: ' . $sel['text'], 502); }
    $MAIL_STAGE = 'read:fetch';
    $raw = mail_fetch_full($imap, $uid);
    if ($raw === null || $raw === '') { $imap->logout(); mail_jerr(404, 'mail_not_found: این ایمیل پیدا نشد (شاید حذف شده است).', 404); }
    $MAIL_STAGE = 'read:parse';
    try { $parsed = mail_parse_mime($raw); }
    catch (Throwable $e) {
        /* v34.39.83: ایمیل خراب را با متن خام نشان بده، خطای مهلک نده */
        @error_log('[mail.php] read parse fallback uid=' . $uid . ': ' . $e->getMessage());
        list($fbHead, $fbBody) = mail_split_head_body($raw);
        $parsed = ['headers' => mail_parse_headers($fbHead), 'text' => $fbBody, 'html' => '', 'attachments' => []];
    }
    $h = $parsed['headers'];
    $from = mail_parse_address($h['from'] ?? '');
    $replyTo = isset($h['reply-to']) ? mail_parse_address($h['reply-to']) : null;
    if ($markSeen) $imap->cmd('UID STORE ' . $uid . ' +FLAGS (\Seen)');
    $imap->logout();
    $attsMeta = [];
    foreach ($parsed['attachments'] as $i => $a) {
        $attsMeta[] = ['i' => $i, 'name' => $a['name'], 'mime' => $a['mime'], 'size' => $a['size'], 'inline' => !empty($a['inline'])];
    }
    $MAIL_STAGE = 'read:render';
    $html = '';
    if ($parsed['html'] !== '') {
        try { $html = mail_sanitize_html(mail_inline_cids($parsed['html'], $parsed['attachments'])); }
        catch (Throwable $e) { @error_log('[mail.php] read sanitize fallback uid=' . $uid . ': ' . $e->getMessage()); $html = ''; }
    }
    $MAIL_STAGE = 'read:output';
    mail_jok([
        'uid' => $uid,
        'subject' => isset($h['subject']) ? mail_decode_header($h['subject']) : '(بدون عنوان)',
        'from' => $from['display'],
        'fromAddr' => $from['addr'],
        'replyToAddr' => $replyTo ? $replyTo['addr'] : '',
        'to' => isset($h['to']) ? mail_decode_header($h['to']) : '',
        'cc' => isset($h['cc']) ? mail_decode_header($h['cc']) : '',
        'date' => mail_iso_date($h['date'] ?? ''),
        'messageId' => $h['message-id'] ?? '',
        'references' => $h['references'] ?? '',
        'bodyText' => $parsed['text'],
        'bodyHtml' => $html,
        'attachments' => $attsMeta,
    ]);
}

if ($action === 'attachment') {
    $acc = mail_account($accountId);
    $folder = trim((string)($_REQUEST['folder'] ?? 'INBOX'));
    $uid = (int)($_REQUEST['uid'] ?? 0);
    $idx = (int)($_REQUEST['idx'] ?? -1);
    if ($uid <= 0 || $idx < 0 || preg_match('/[\r\n]/', $folder)) mail_jerr(400, 'پارامترهای ضمیمه ناقص است.', 400);
    $imap = mail_imap_connect($acc);
    $sel = $imap->cmd('EXAMINE ' . mail_imap_quote($folder));
    if (!$sel['ok']) { $imap->logout(); mail_jerr(502, 'mail_folder_failed: بازکردن پوشه ناموفق بود.', 502); }
    $raw = mail_fetch_full($imap, $uid);
    $imap->logout();
    if ($raw === null || $raw === '') mail_jerr(404, 'mail_not_found: ایمیل پیدا نشد.', 404);
    $parsed = mail_parse_mime($raw);
    if (!isset($parsed['attachments'][$idx])) mail_jerr(404, 'mail_attachment_not_found: این ضمیمه پیدا نشد.', 404);
    $a = $parsed['attachments'][$idx];
    $fname = preg_replace('/[\r\n"]+/', '_', (string)$a['name']);
    if ($fname === '') $fname = 'attachment';
    header('Content-Type: ' . $a['mime']);
    header('Content-Length: ' . strlen($a['data']));
    header('Content-Disposition: attachment; filename="' . $fname . '"; filename*=UTF-8\'\'' . rawurlencode($fname));
    header('Cache-Control: no-store');
    echo $a['data'];
    exit;
}

if ($action === 'seen') {
    $acc = mail_account($accountId);
    $folder = trim((string)($_REQUEST['folder'] ?? 'INBOX'));
    $uidsRaw = (string)($_REQUEST['uids'] ?? '');
    $seen = (($_REQUEST['seen'] ?? '1') === '1');
    $uids = [];
    foreach (explode(',', $uidsRaw) as $x) { $x = (int)trim($x); if ($x > 0) $uids[] = $x; }
    $uids = array_slice(array_unique($uids), 0, 50);
    if (!$uids || preg_match('/[\r\n]/', $folder)) mail_jerr(400, 'پارامترهای تغییر وضعیت خوانده‌شدن ناقص است.', 400);
    $imap = mail_imap_connect($acc);
    $sel = $imap->cmd('SELECT ' . mail_imap_quote($folder));
    if (!$sel['ok']) { $imap->logout(); mail_jerr(502, 'mail_folder_failed: بازکردن پوشه ناموفق بود.', 502); }
    $r = $imap->cmd('UID STORE ' . implode(',', $uids) . ' ' . ($seen ? '+FLAGS' : '-FLAGS') . ' (\Seen)');
    $imap->logout();
    if (!$r['ok']) mail_jerr(502, 'mail_seen_failed: تغییر وضعیت خوانده‌شدن ناموفق بود: ' . $r['text'], 502);
    mail_jok(['updated' => count($uids), 'seen' => $seen]);
}

if ($action === 'trash') {
    $acc = mail_account($accountId);
    $folder = trim((string)($_REQUEST['folder'] ?? 'INBOX'));
    $uid = (int)($_REQUEST['uid'] ?? 0);
    if ($uid <= 0 || preg_match('/[\r\n]/', $folder)) mail_jerr(400, 'پارامترهای حذف ناقص است.', 400);
    $imap = mail_imap_connect($acc);
    $folders = mail_imap_folders($imap);
    $trashF = mail_find_folder($folders, 'trash');
    $sel = $imap->cmd('SELECT ' . mail_imap_quote($folder));
    if (!$sel['ok']) { $imap->logout(); mail_jerr(502, 'mail_folder_failed: بازکردن پوشه ناموفق بود: ' . $sel['text'], 502); }
    $moved = false;
    if ($trashF && $trashF['name'] !== $folder) {
        $cp = $imap->cmd('UID COPY ' . $uid . ' ' . mail_imap_quote($trashF['name']));
        $moved = $cp['ok'];
        if ($moved) $imap->cmd('UID STORE ' . $uid . ' +FLAGS (\Deleted)');
    } else {
        $imap->cmd('UID STORE ' . $uid . ' +FLAGS (\Deleted)');
        $moved = true;
    }
    $exp = $imap->cmd('EXPUNGE');
    $imap->logout();
    if (!$moved) mail_jerr(502, 'mail_trash_failed: انتقال به زباله‌دان ناموفق بود.', 502);
    mail_jok(['trashed' => true, 'expunged' => $exp['ok'], 'toTrashFolder' => $trashF ? $trashF['label'] : null]);
}

if ($action === 'send') {
    $acc = mail_account($accountId);
    $to = mail_extract_emails((string)($_REQUEST['to'] ?? ''));
    $cc = mail_extract_emails((string)($_REQUEST['cc'] ?? ''));
    $subject = trim((string)($_REQUEST['subject'] ?? ''));
    $body = (string)($_REQUEST['body'] ?? '');
    $inReplyTo = trim((string)($_REQUEST['inReplyTo'] ?? ''));
    $references = trim((string)($_REQUEST['references'] ?? ''));
    if (!$to) mail_jerr(400, 'گیرنده معتبر نیست. یک یا چند آدرس ایمیل درست بنویسید (با کاما جدا کنید).', 400);
    $bodyLen = function_exists('mb_strlen') ? mb_strlen($body, 'UTF-8') : strlen($body);
    if ($bodyLen > 100000) mail_jerr(400, 'متن ایمیل خیلی طولانی است.', 400);
    /* v34.39.83: بدنه HTML، امضای انتخاب‌شده و پیوست فایل‌ها */
    $bodyHtmlIn = (string)($_REQUEST['bodyHtml'] ?? '');
    if (strlen($bodyHtmlIn) > 500000) mail_jerr(400, 'بدنه HTML ایمیل زیادی طولانی است.', 400);
    $signatureId = trim((string)($_REQUEST['signatureId'] ?? ''));
    $origUid = (int)($_REQUEST['origUid'] ?? 0);
    $origFolder = trim((string)($_REQUEST['origFolder'] ?? ''));
    $sigHtml = ''; $inlineImages = []; $sigNameUsed = '';
    if ($signatureId !== '') {
        if ($MAIL_USER === '') mail_jerr(401, 'نام کاربر جاری از توکن خوانده نشد؛ یک‌بار خارج و دوباره وارد شوید.', 401);
        $sigStore = mail_sigs_load();
        $sig = mail_sig_find($sigStore, $MAIL_USER, $signatureId);
        if (!$sig) mail_jerr(400, 'mail_sig_not_found: امضای انتخاب‌شده پیدا نشد؛ در فرم ارسال امضای دیگری انتخاب کنید.', 400);
        $sigNameUsed = (string)($sig['name'] ?? '');
        $sigHtml = mail_sig_clean_html((string)($sig['html'] ?? ''), $sig['images'] ?? []);
        foreach (($sig['images'] ?? []) as $im) {
            if (strpos($sigHtml, 'cid:' . $im['cid']) === false) continue; /* استفاده‌نشده‌ها فرستاده نشوند */
            $bytes = base64_decode((string)($im['data'] ?? ''), true);
            if ($bytes === false) continue;
            $inlineImages[] = ['cid' => $im['cid'], 'mime' => $im['mime'], 'filename' => $im['filename'] !== '' ? $im['filename'] : 'image', 'data' => $bytes];
        }
    }
    /* پیوست‌های آپلودشده در فرم ارسال */
    $MAX_FILE = 10 * 1048576; $MAX_TOTAL = 15 * 1048576; $totalAtt = 0;
    $attachments = [];
    if (!empty($_FILES['files'])) {
        $F = $_FILES['files'];
        $norm = function ($k) use ($F) { return isset($F[$k]) && is_array($F[$k]) ? $F[$k] : (isset($F[$k]) ? [$F[$k]] : []); };
        $fnames = $norm('name'); $ferrs = $norm('error'); $fsizes = $norm('size'); $ftmps = $norm('tmp_name');
        foreach ($fnames as $i => $fnameRaw) {
            $ferr = isset($ferrs[$i]) ? (int)$ferrs[$i] : UPLOAD_ERR_NO_FILE;
            if ($ferr === UPLOAD_ERR_NO_FILE) continue;
            $fnameClean = basename(str_replace(['\\', '/'], '/', (string)$fnameRaw));
            $fnameClean = preg_replace('/[\r\n"]+/', '_', $fnameClean);
            if ($ferr !== UPLOAD_ERR_OK) mail_jerr(400, 'آپلود فایل «' . $fnameClean . '» ناموفق بود (خطای سرور ' . $ferr . '). اگر فایل بزرگ است، آن را فشرده و کوچک‌تر کنید.', 400);
            $fsize = isset($fsizes[$i]) ? (int)$fsizes[$i] : (isset($ftmps[$i]) ? (int)@filesize($ftmps[$i]) : 0);
            if ($fsize > $MAX_FILE) mail_jerr(400, 'حجم فایل «' . $fnameClean . '» بیش از حد مجاز (۱۰ مگابایت) است.', 400);
            if ($totalAtt + $fsize > $MAX_TOTAL) mail_jerr(400, 'مجموع حجم پیوست‌ها حداکثر ۱۵ مگابایت است.', 400);
            $bytes = isset($ftmps[$i]) ? @file_get_contents($ftmps[$i]) : false;
            if ($bytes === false) mail_jerr(400, 'خواندن فایل پیوست «' . $fnameClean . '» ناموفق بود.', 400);
            $mimeF = function_exists('mime_content_type') ? @mime_content_type($ftmps[$i]) : false;
            $attachments[] = ['name' => $fnameClean !== '' ? $fnameClean : 'file', 'mime' => $mimeF ? $mimeF : 'application/octet-stream', 'data' => $bytes];
            $totalAtt += strlen($bytes);
        }
    }
    /* فوروارد: ضمیمه‌های ایمیل اصلی هم دوباره پیوست شوند (بهترین تلاش) */
    $origAttached = 0;
    if ($origUid > 0 && $origFolder !== '' && !preg_match('/[\r\n]/', $origFolder)) {
        try {
            $imap0 = new PtfImap();
            if ($imap0->connect($acc)) {
                $sel0 = $imap0->cmd('SELECT ' . mail_imap_quote($origFolder));
                if ($sel0['ok']) {
                    $raw0 = mail_fetch_full($imap0, $origUid);
                    if ($raw0 !== null && $raw0 !== '') {
                        $p0 = mail_parse_mime($raw0);
                        foreach ($p0['attachments'] as $a0) {
                            if (!empty($a0['inline'])) continue;
                            $d0 = (string)$a0['data'];
                            if (strlen($d0) > $MAX_FILE || $totalAtt + strlen($d0) > $MAX_TOTAL) continue;
                            $attachments[] = ['name' => $a0['name'] !== '' ? $a0['name'] : 'file', 'mime' => $a0['mime'] !== '' ? $a0['mime'] : 'application/octet-stream', 'data' => $d0];
                            $totalAtt += strlen($d0); $origAttached++;
                        }
                    }
                }
                $imap0->logout();
            }
        } catch (Throwable $e0) { /* نبود پیوست اصلی ارسال را خراب نمی‌کند */ }
    }
    /* بدنه HTML نهایی: متن کاربر (+ امضا در انتها، مثل Outlook) */
    $htmlBody = '';
    if ($bodyHtmlIn !== '') $htmlBody = mail_sanitize_html($bodyHtmlIn, true);
    if ($sigHtml !== '' || $attachments) {
        if ($htmlBody === '') $htmlBody = mail_text_to_html($body);
        if ($sigHtml !== '') $htmlBody .= "\n<br>\n" . $sigHtml;
    }
    $fromAddr = $acc['username'];
    $hostPart = strpos($fromAddr, '@') !== false ? substr($fromAddr, strpos($fromAddr, '@') + 1) : 'pishtaj.ir';
    $rand = function_exists('random_bytes') ? bin2hex(random_bytes(8)) : uniqid('', true);
    $msgId = '<' . time() . '.' . $rand . '@' . $hostPart . '>';
    $rcpts = array_values(array_unique(array_merge($to, $cc)));
    $lines = [];
    $lines[] = 'From: ' . mail_encode_phrase($acc['from_name']) . ' <' . $fromAddr . '>';
    $lines[] = 'To: ' . implode(', ', $to);
    if ($cc) $lines[] = 'Cc: ' . implode(', ', $cc);
    $lines[] = 'Subject: ' . mail_encode_phrase($subject !== '' ? $subject : '(بدون عنوان)');
    $lines[] = 'Date: ' . date('r');
    $lines[] = 'Message-ID: ' . $msgId;
    if ($inReplyTo !== '' && preg_match('/<[^>]+>/', $inReplyTo)) $lines[] = 'In-Reply-To: ' . $inReplyTo;
    if ($references !== '' && preg_match('/<[^>]+>/', $references)) $lines[] = 'References: ' . trim(preg_replace('/[\r\n]+/', ' ', $references));
    $lines[] = 'MIME-Version: 1.0';
    /* v34.39.83: ساخت MIME چندبخشی — متن ساده + HTML [+ تصاویر inline امضا] [+ پیوست‌ها] */
    $makePlainPart = function () use ($body) {
        return "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . mail_b64_block($body);
    };
    $makeHtmlPart = function () use ($htmlBody) {
        return "Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . mail_b64_block($htmlBody);
    };
    $hasHtml = ($htmlBody !== '');
    $hasInline = !empty($inlineImages);
    $hasAtt = !empty($attachments);
    if (!$hasHtml && !$hasInline && !$hasAtt) {
        $lines[] = 'Content-Type: text/plain; charset=UTF-8';
        $lines[] = 'Content-Transfer-Encoding: base64';
        $message = implode("\r\n", $lines) . "\r\n\r\n" . mail_b64_block($body);
    } else {
        /* بخش بدنه: alternative (plain+html) یا plain؛ در صورت وجود تصویر امضا داخل related می‌رود */
        if ($hasHtml) {
            $bAlt = mail_mime_boundary('alt');
            $altBody = '--' . $bAlt . "\r\n" . $makePlainPart() . "\r\n"
                . '--' . $bAlt . "\r\n" . $makeHtmlPart() . "\r\n"
                . '--' . $bAlt . '--';
            $innerType = 'multipart/alternative; boundary="' . $bAlt . '"';
        } else {
            $altBody = $makePlainPart();
            $innerType = 'text/plain; charset=UTF-8';
        }
        if ($hasInline) {
            $bRel = mail_mime_boundary('rel');
            $relBody = '--' . $bRel . "\r\n"
                . 'Content-Type: ' . $innerType . "\r\n\r\n" . $altBody . "\r\n";
            foreach ($inlineImages as $im) {
                $relBody .= '--' . $bRel . "\r\n"
                    . 'Content-Type: ' . $im['mime'] . '; ' . mail_filename_param($im['filename'], 'name') . "\r\n"
                    . 'Content-Transfer-Encoding: base64' . "\r\n"
                    . 'Content-ID: <' . preg_replace('/[<>\s]/', '_', (string)$im['cid']) . '>' . "\r\n"
                    . 'Content-Disposition: inline; ' . mail_filename_param($im['filename']) . "\r\n\r\n"
                    . mail_b64_block($im['data']) . "\r\n";
            }
            $relBody .= '--' . $bRel . '--';
            $innerType = 'multipart/related; boundary="' . $bRel . '"';
            $altBody = $relBody;
        }
        if ($hasAtt) {
            $bMix = mail_mime_boundary('mix');
            $lines[] = 'Content-Type: multipart/mixed; boundary="' . $bMix . '"';
            $message = implode("\r\n", $lines) . "\r\n\r\n"
                . '--' . $bMix . "\r\n"
                . 'Content-Type: ' . $innerType . "\r\n\r\n" . $altBody . "\r\n";
            foreach ($attachments as $at) {
                $message .= '--' . $bMix . "\r\n"
                    . 'Content-Type: ' . $at['mime'] . '; ' . mail_filename_param($at['name']) . "\r\n"
                    . 'Content-Transfer-Encoding: base64' . "\r\n"
                    . 'Content-Disposition: attachment; ' . mail_filename_param($at['name']) . "\r\n\r\n"
                    . mail_b64_block($at['data']) . "\r\n";
            }
            $message .= '--' . $bMix . '--';
        } elseif ($hasInline) {
            $lines[] = 'Content-Type: ' . $innerType;
            $message = implode("\r\n", $lines) . "\r\n\r\n" . $altBody;
        } else {
            $lines[] = 'Content-Type: ' . $innerType;
            $message = implode("\r\n", $lines) . "\r\n\r\n" . $altBody;
        }
    }
    $smtp = new PtfSmtp();
    if (!$smtp->send($acc, $fromAddr, $rcpts, $message)) {
        mail_jerr(502, 'mail_send_failed: ارسال ایمیل ناموفق بود — ' . $smtp->error, 502);
    }
    // نسخه در پوشه «ارسال‌شده‌ها» (بهترین تلاش؛ نبودنش ارسال را خراب نمی‌کند)
    $saved = false;
    try {
        $imap = new PtfImap();
        if ($imap->connect($acc)) {
            $folders = mail_imap_folders($imap);
            $sentF = mail_find_folder($folders, 'sent');
            if ($sentF) $saved = $imap->append($sentF['name'], $message);
            $imap->logout();
        }
    } catch (Throwable $e) { $saved = false; }
    mail_jok(['sent' => true, 'to' => $to, 'cc' => $cc, 'savedCopy' => $saved, 'messageId' => $msgId, 'attachments' => count($attachments), 'origAttachments' => $origAttached, 'signature' => $sigNameUsed]);
}

mail_jerr(400, 'اکشن ناشناخته است: ' . $action, 400);
