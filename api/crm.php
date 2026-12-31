<?php
/* Numerical knowledge-center cleanup is deliberately not run during HTTP requests.
   A migration that deletes files must be an explicit, audited CLI/deployment step;
   running glob+unlink before authentication could delete content on the first request. */

// API سامانه مدیریت یکپارچه استعلامات (CRM API) — نسخه اسپرینت ۶۹
// پل ارتباطی سایت ↔ CRM: ثبت تامین‌کننده/استعلام از سایت + رهگیری + رویدادهای لحظه‌ای
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
/* v34.39.40 (CONTACT-SYNC-DIAG-2 / R2): پاسخ‌های این API هرگز نباید کش شوند —
   نه توسط مرورگر (کش هیوریستیک GET) و نه توسط هیچ واسطی (LiteSpeed/CDN).
   گزارش کارفرما: «ثبت روی سرور زدم ولی تشخیص دوباره همان پیام قدیمی را از
   پاسخ کش‌شدهٔ اجرای قبل نشان داد». data_pull/data_push/data_manifest و همهٔ
   اکشن‌های احراز‌هویت‌شده با این دو هدر برای هر لایه‌ای غیرقابل‌کش می‌شوند. */
header('Cache-Control: no-store, no-cache, must-revalidate, private');
header('Pragma: no-cache');
require_once __DIR__ . '/storage-lib.php';
require_once __DIR__ . '/auth.php';

// v31.7.4 BUG-AUDIT-005 FIXED: Load secrets from centralized config file outside webroot
// Hardcoded secrets are a security risk. This function loads them from a config file.
require_once __DIR__ . '/secrets.php';

// Simple HMAC-based token verification
function verify_request() {
    // v31.7.7 HOTFIX-AUTH: Restored JWT-based token verification compatible with auth.php.
    // v31.7.4 BUG-AUDIT-003 had replaced JWT with static HMAC(IP,secret) which was incompatible
    // with the frontend's JWT tokens from auth_generate_token() — causing 401 on every API call.
    $action = $_REQUEST['action'] ?? '';
    
    // Public actions that don't need verification
    // v31.7.7 HOTFIX: Added 'users_get' — needed during login before token exists.
    // users_get only returns safe fields (no passhash) since BUG-AUDIT-004.
    $public_actions = ['captcha_new', 'add_rfq_site', 'add_supplier', 'track', 'prefill_from', 'auth_login', 'auth_login_otp', 'sms_status', 'upload_limits', 'users_get', 'chat_lead']; /* v34.8.46: auth_login_otp = مرحلهٔ دوم ورود دومرحله‌ای */ /* v34.38.0: upload_limits = فقط اعداد پیکربندی آپلود میزبان برای فرم‌های عمومی */
    if (in_array($action, $public_actions)) {
        return true;
    }
    
    // Verify JWT token from auth.php (same token the frontend sends)
    $token = auth_get_header_token();
    
    if (empty($token)) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'error' => 'Authentication required', 'needLogin' => true]);
        exit;
    }
    
    $info = auth_verify_token($token);
    if (!$info) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'error' => 'Invalid or expired token - please login again', 'needLogin' => true]);
        exit;
    }
    
    // Server-authoritative role from token
    global $client_role;
    if (isset($info['role'])) {
        $client_role = $info['role'];
    }
    
    return true;
}

$action = $_REQUEST['action'] ?? '';

// US-275 / TECHDEBT-001: Server HMAC verification for sensitive financial & administrative actions
$SENSITIVE_ACTIONS_HMAC = ['delete_batch', 'purge_cloud', 'update_role', 'delete_user'];
if (in_array($action, $SENSITIVE_ACTIONS_HMAC)) {
    $token = $_SERVER['HTTP_X_PTF_SECRET'] ?? $_REQUEST['token'] ?? '';
    $sensitiveSecret = load_ptf_secret('sensitive_action_key', '');
    if (strlen($sensitiveSecret) < 32 || $token === '') {
        http_response_code(503);
        echo json_encode(['ok' => false, 'error' => 'Sensitive action is not configured']);
        exit;
    }
    $expected = hash_hmac('sha256', $action . '|' . ($_SERVER['REMOTE_ADDR'] ?? 'local'), $sensitiveSecret);
    if (!hash_equals($expected, $token)) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'error' => '⛔ دسترسی غیرمجاز: توکن امنیتی سرور نامعتبر است (US-275)']);
        exit;
    }
}


// ===== US-145 AC3: rate-limit سروری روی اکشن‌های عمومی =====
$PUBLIC_LIMITED = ['add_supplier' => 10, 'add_rfq_site' => 10, 'track' => 60, 'prefill_from' => 30, 'chat_lead' => 10];
if (isset($PUBLIC_LIMITED[$action])) {
    $rl_dir = __DIR__ . '/../crm/data';
    if (!is_dir($rl_dir)) { mkdir($rl_dir, 0755, true); file_put_contents($rl_dir . '/.htaccess', "Deny from all\n"); }
    $rl_file = $rl_dir . '/ratelimit.json';
    $rl = file_exists($rl_file) ? (json_decode(file_get_contents($rl_file), true) ?: []) : [];
    $ip_key = hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? 'x') . '|' . $action);
    $hour = date('YmdH');
    // پاکسازی ساعت‌های قدیمی
    foreach ($rl as $k => $v) { if (($v['h'] ?? '') !== $hour) unset($rl[$k]); }
    $rl[$ip_key] = ['h' => $hour, 'n' => ($rl[$ip_key]['n'] ?? 0) + 1];
    file_put_contents($rl_file, json_encode($rl), LOCK_EX);
    if ($rl[$ip_key]['n'] > $PUBLIC_LIMITED[$action]) {
        http_response_code(429);
        echo json_encode(['ok' => false, 'error' => 'تعداد درخواست بیش از حد مجاز — لطفاً بعداً تلاش کنید'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    // سقف حجم ورودی POST برای فرم‌های عمومی
    if (($_SERVER['CONTENT_LENGTH'] ?? 0) > 20 * 1048576) {
        http_response_code(413);
        echo json_encode(['ok' => false, 'error' => 'حجم درخواست بیش از حد مجاز']);
        exit;
    }
}

// ===== US-149 AC1: کپچای سروری (چالش ریاضی + توکن HMAC انقضادار) =====
// v32.0.2 US-440-fix: captcha_key only required when captcha/OTP actions are invoked — not a global blocker
$CAPTCHA_SECRET = load_ptf_secret('captcha_key', '');
function captcha_token($sum, $ts) {
    global $CAPTCHA_SECRET;
    if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) return ''; /* cannot generate captcha — captcha_key missing or too short */
    return base64_encode($ts . '|' . hash_hmac('sha256', $sum . '|' . $ts, $CAPTCHA_SECRET));
}
function captcha_ok() {
    global $CAPTCHA_SECRET;
    if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) return false; /* captcha_key missing — reject silently */
    $tok = $_POST['captcha_token'] ?? '';
    $ans = trim($_POST['captcha_answer'] ?? '');
    if (!$tok || $ans === '' || !is_numeric($ans)) return false;
    $raw = base64_decode($tok, true);
    if (!$raw || strpos($raw, '|') === false) return false;
    list($ts, $sig) = explode('|', $raw, 2);
    if (!ctype_digit($ts)) return false;
    $captchaAge = time() - (int)$ts;
    if ($captchaAge < 0 || $captchaAge > 900) return false; // آینده نامعتبر؛ انقضا: ۱۵ دقیقه
    return hash_equals(hash_hmac('sha256', ((int)$ans) . '|' . $ts, $CAPTCHA_SECRET), $sig);
}
function require_captcha() {
    global $CAPTCHA_SECRET;
    if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) {
        http_response_code(503);
        echo json_encode(['ok' => false, 'error' => 'captcha_not_configured'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    if (!captcha_ok()) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'captcha', 'message' => 'تایید «من ربات نیستم» انجام نشده یا منقضی شده است'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// ===== US-149 AC2..AC4: تایید پیامکی شماره تلفن (OTP) =====
function sms_cfg() {
    $paths = [
        dirname(__DIR__, 2) . '/sms-config.php',
        dirname(__DIR__, 3) . '/sms-config.php',
        dirname(__DIR__) . '/sms-config.php',
    ];
    foreach ($paths as $p) {
        if (file_exists($p)) {
            $c = include $p;
            if (is_array($c)) {
                // پاکسازی خودکار: اعداد فارسی/عربی → لاتین، حذف فاصله و خط تیره از خط و کلید
                $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
                $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
                foreach (['line', 'api_key', 'username'] as $k) {
                    if (isset($c[$k])) $c[$k] = str_replace([' ', '-', '‌'], '', str_replace($fa, $en, trim((string)$c[$k])));
                }
            }
            return $c;
        }
    }
    return null;
}
function sms_enabled() { $c = sms_cfg(); return $c && !empty($c['api_key']); }
// نگاشت کدهای خطای کاوه‌نگار به پیام فارسی قابل فهم (US-150 عیب‌یابی)
function kavenegar_err($status) {
    $map = [
        400 => 'پارامترهای ارسال ناقص است',
        401 => 'حساب کاوه‌نگار غیرفعال است',
        402 => 'عملیات ناموفق — حساب را در پنل چک کنید',
        403 => 'کلید API نامعتبر است — دوباره از پنل کپی کنید',
        406 => 'پارامتر اجباری خالی است',
        411 => 'شماره گیرنده نامعتبر است',
        412 => 'خط ارسال‌کننده نامعتبر یا هنوز تایید نشده است (احراز هویت/خط در حال بررسی)',
        413 => 'متن پیام خالی یا بیش از حد بلند است',
        418 => 'اعتبار حساب کاوه‌نگار کافی نیست — پنل را شارژ کنید',
        422 => 'متن پیام دارای کاراکتر غیرمجاز است',
        424 => 'الگوی پیام یافت نشد',
        426 => 'این متد نیازمند سرویس پیشرفته است',
        451 => 'تعداد فراخوانی بیش از حد — کمی صبر کنید',
    ];
    return $map[$status] ?? ('خطای کاوه‌نگار (کد ' . $status . ')');
}

function sms_send($phone, $text, &$errOut = null) {
    $c = sms_cfg();
    if (!$c) { $errOut = 'کانفیگ پیامک یافت نشد'; return false; }
    $provider = $c['provider'] ?? 'kavenegar';
    if ($provider === 'kavenegar') {
        // تلاش ۱: با خط تعیین‌شده در کانفیگ | تلاش ۲ (در صورت 412): بدون sender → خط پیش‌فرض پنل
        $attempts = [];
        $line = trim($c['line'] ?? '');
        if ($line !== '') $attempts[] = $line;
        $attempts[] = null; // خط پیش‌فرض پنل کاوه‌نگار
        $lastErr = '';
        foreach ($attempts as $i => $sender) {
            $url = 'https://api.kavenegar.com/v1/' . rawurlencode($c['api_key']) . '/sms/send.json?receptor=' . rawurlencode($phone) . '&message=' . rawurlencode($text) . ($sender !== null ? '&sender=' . rawurlencode($sender) : '');
            $ch = curl_init($url);
            curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12]);
            $res = curl_exec($ch);
            $curlErr = curl_error($ch);
            curl_close($ch);
            if ($res === false) { $errOut = 'عدم دسترسی سرور هاست به api.kavenegar.com' . ($curlErr ? ' — ' . $curlErr : ''); return false; }
            $j = json_decode($res, true);
            $st = (int)($j['return']['status'] ?? 0);
            if ($st === 200) {
                if ($sender === null && $line !== '') {
                    // با خط پیش‌فرض رفت ولی خط کانفیگ رد شد → به کاربر بگو کانفیگ را اصلاح کند
                    $errOut = 'sent-default-line';
                }
                return true;
            }
            $lastErr = kavenegar_err($st) . (!empty($j['return']['message']) ? ' | ' . $j['return']['message'] : '');
            // فقط اگر مشکل از خط بود (412) با خط پیش‌فرض دوباره تلاش کن؛ خطاهای دیگر → توقف
            if ($st !== 412) break;
        }
        $errOut = $lastErr;
        return false;
    }
    if ($provider === 'melipayamak') {
        $ch = curl_init('https://rest.payamak-panel.com/api/SendSMS/SendSMS');
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12, CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => http_build_query(['username' => $c['username'] ?? '', 'password' => $c['api_key'], 'to' => $phone, 'from' => $c['line'] ?? '', 'text' => $text])]);
        $res = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($res !== false && $code >= 200 && $code < 300) return true;
        $errOut = $res === false ? 'عدم دسترسی به پنل' : 'HTTP ' . $code;
        return false;
    }
    $errOut = 'provider نامعتبر';
    return false;
}
/* ===== اعلان ثبت استعلام/تامین‌کننده از سایت: پیامک به مدیر + پیام بات در گروه شرکت =====
   شماره گیرنده را می‌توان در sms-config.php با کلید 'site_alert_mobiles' (آرایه) تغییر داد.
   بات: همان bot-config.php ماژول notify-bot.php (telegram_token/telegram_chat_id و/یا bale_token/bale_chat_id).
   ارسال پس از بازگرداندن پاسخ به کاربر انجام می‌شود تا فرم سایت کند نشود؛ خطا فقط لاگ می‌شود. */
function ptf_bot_cfg() {
    $paths = [
        dirname(__DIR__, 2) . '/bot-config.php',
        dirname(__DIR__, 3) . '/bot-config.php',
        dirname(__DIR__) . '/bot-config.php',
        __DIR__ . '/bot-config.php',
    ];
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    foreach ($paths as $p) {
        if (!file_exists($p)) continue;
        $c = include $p;
        if (!is_array($c)) continue;
        foreach (['telegram_token', 'telegram_chat_id', 'bale_token', 'bale_chat_id'] as $k) {
            if (isset($c[$k]) && is_string($c[$k])) $c[$k] = trim(str_replace($fa, $en, $c[$k]));
        }
        return $c;
    }
    return null;
}
function ptf_bot_group_send($text, &$errs = [], $skipTelegram = false) {
    $cfg = ptf_bot_cfg();
    if (!$cfg) { $errs[] = 'bot-config.php یافت نشد'; return false; }
    $targets = [];
    if (!$skipTelegram && !empty($cfg['telegram_token']) && !empty($cfg['telegram_chat_id'])) $targets[] = ['https://api.telegram.org/bot' . $cfg['telegram_token'] . '/sendMessage', $cfg['telegram_chat_id'], 'telegram'];
    if (!empty($cfg['bale_token']) && !empty($cfg['bale_chat_id'])) $targets[] = ['https://tapi.bale.ai/bot' . $cfg['bale_token'] . '/sendMessage', $cfg['bale_chat_id'], 'bale'];
    $ok = false;
    foreach ($targets as $t) {
        $ch = curl_init($t[0]);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 12, CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode(['chat_id' => $t[1], 'text' => $text], JSON_UNESCAPED_UNICODE)]);
        curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $cerr = curl_error($ch);
        curl_close($ch);
        if ($code >= 200 && $code < 300) $ok = true; else $errs[] = $t[2] . ':' . $code . ($cerr ? ' (' . $cerr . ')' : '');
    }
    if (!$targets && !$skipTelegram) $errs[] = 'هیچ کانال باتی در bot-config.php کامل نیست';
    return $ok;
}
function ptf_site_alert($smsText, $botText, $telegramHandled = false) {
    /* صف + یک shutdown؛ ptf_site_alert_flush یک‌بار مصرف است (idempotent) */
    if (!isset($GLOBALS['__ptf_site_alerts'])) {
        $GLOBALS['__ptf_site_alerts'] = [];
        register_shutdown_function(function () {
            if (empty($GLOBALS['__ptf_site_alerts'])) return;
            if (function_exists('fastcgi_finish_request')) @fastcgi_finish_request();
            ptf_site_alert_flush();
        });
    }
    $GLOBALS['__ptf_site_alerts'][] = [$smsText, $botText, $telegramHandled];
}
function ptf_site_alert_flush() {
    $queue = $GLOBALS['__ptf_site_alerts'] ?? [];
    $GLOBALS['__ptf_site_alerts'] = [];
    foreach ($queue as $item) {
        list($smsText, $botText) = $item;
        $log = [];
        try {
            $c = sms_cfg();
            if (is_array($c) && !empty($c['api_key'])) {
                $mobiles = (!empty($c['site_alert_mobiles']) && is_array($c['site_alert_mobiles'])) ? $c['site_alert_mobiles'] : ['09126473290'];
                foreach ($mobiles as $m) {
                    $e = null;
                    if (!sms_send((string)$m, $smsText, $e)) $log[] = 'sms ' . $m . ': ' . $e;
                }
            } else {
                $log[] = 'sms: sms-config.php یافت نشد یا api_key ندارد';
            }
        } catch (Throwable $t) { $log[] = 'sms: ' . $t->getMessage(); }
        /* RFQ Telegram is already in the durable outbox; keep existing SMS/Bale,
           and do not send a second Telegram message for the same registration. */
        try { $be = []; ptf_bot_group_send($botText, $be, !empty($item[2])); if ($be) $log[] = 'bot: ' . implode(' | ', $be); }
        catch (Throwable $t) { $log[] = 'bot: ' . $t->getMessage(); }
        if ($log) error_log('PTF site alert: ' . implode(' ; ', $log));
    }
}
function otp_store_load() {
    global $data_dir_early;
    $f = $data_dir_early . '/otp.json';
    return file_exists($f) ? (json_decode(file_get_contents($f), true) ?: []) : [];
}
function otp_store_save($s) {
    global $data_dir_early;
    // پاکسازی رکوردهای منقضی
    foreach ($s as $k => $v) {
        if (!empty($v['lockUntil']) && $v['lockUntil'] < time()) unset($s[$k]);
        elseif (!empty($v['ts']) && time() - $v['ts'] > 3600 && empty($v['lockUntil'])) unset($s[$k]);
    }
    file_put_contents($data_dir_early . '/otp.json', json_encode($s), LOCK_EX);
}
function otp_token_make($phone) {
    global $CAPTCHA_SECRET;
    if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) return ''; /* captcha_key missing for OTP — cannot generate secure token */
    $ts = time();
    return base64_encode($ts . '|' . $phone . '|' . hash_hmac('sha256', 'otp|' . $phone . '|' . $ts, $CAPTCHA_SECRET));
}
function otp_token_ok($token, $phone) {
    global $CAPTCHA_SECRET;
    /* گارد باید هم در تولید و هم در اعتبارسنجی باشد؛ فقط guard کردن make کافی نبود و
       مهاجم می‌توانست با secret خالی/کوتاه توکن HMAC دلخواه بسازد. */
    if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) return false;
    $raw = base64_decode($token, true);
    if (!$raw) return false;
    $parts = explode('|', $raw, 3);
    if (count($parts) !== 3) return false;
    list($ts, $ph, $sig) = $parts;
    if (!ctype_digit($ts)) return false;
    $otpAge = time() - (int)$ts;
    if ($otpAge < 0 || $otpAge > 1800) return false; // آینده نامعتبر؛ اعتبار ۳۰ دقیقه
    if ($ph !== $phone) return false;
    return hash_equals(hash_hmac('sha256', 'otp|' . $ph . '|' . $ts, $CAPTCHA_SECRET), $sig);
}
/* v34.39.57 (WRONG-FORM-REDIRECT — گزارش کارفرما): تامین‌کننده گاهی اشتباهی در فرم
   «استعلام هوشمند» ثبت می‌کند (و برعکس). تبدیل خام رکورد ممکن/درست نیست (OTP و
   شرایط پرداخت و مدارکِ فرم مقصد را ندارد)؛ مسیر درست «هدایت با لینک اختصاصی» است:
   کارشناس دکمهٔ هدایت را می‌زند، پیامک با لینک فرم درست می‌رود و فرم مقصد با این
   توکنِ امضاشده فیلدهای مشترک را از رکورد قبلی پیش‌پر می‌کند. توکن به شماره تلفن
   گره نمی‌خورد (تلفن فرم استعلام ممکن است ثابت باشد) ولی به type+code قفل است. */
function ptf_wrongform_token_make($type, $code) {
    global $CAPTCHA_SECRET;
    if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) return '';
    $ts = time();
    return base64_encode($ts . '|' . $type . '|' . $code . '|' . hash_hmac('sha256', 'wrongform|' . $type . '|' . $code . '|' . $ts, $CAPTCHA_SECRET));
}
function ptf_wrongform_token_ok($token, $type, $code) {
    global $CAPTCHA_SECRET;
    if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) return false;
    $raw = base64_decode((string)$token, true);
    if (!$raw) return false;
    $parts = explode('|', $raw, 4);
    if (count($parts) !== 4) return false;
    list($ts, $tp, $cd, $sig) = $parts;
    if (!ctype_digit($ts)) return false;
    $age = time() - (int)$ts;
    if ($age < 0 || $age > 2592000) return false; // اعتبار ۳۰ روز — لینک پیامک دیر هم برسد کار کند
    if ($tp !== $type || $cd !== $code) return false;
    return hash_equals(hash_hmac('sha256', 'wrongform|' . $tp . '|' . $cd . '|' . $ts, $CAPTCHA_SECRET), $sig);
}
/* لینک مطلق فرم «درست» برای رکورد ثبت‌شده در فرم اشتباه ($fromType = نوع رکورد فعلی) */
function ptf_wrongform_url($fromType, $code) {
    $host = preg_replace('/[^a-zA-Z0-9.\-]/', '', (string)($_SERVER['HTTP_HOST'] ?? ''));
    if ($host === '' || $host === 'localhost') $host = 'pishtaj.ir';
    $path = $fromType === 'supplier' ? '/rfq/' : '/supplier/';
    $tok = ptf_wrongform_token_make($fromType, $code);
    return 'https://' . $host . $path . '?from=' . urlencode($code) . ($tok !== '' ? '&t=' . urlencode($tok) : '');
}
// پوشه داده باید قبل از سوییچ آماده باشد (برای otp)
$data_dir_early = __DIR__ . '/../crm/data';
if (!is_dir($data_dir_early)) { mkdir($data_dir_early, 0755, true); file_put_contents($data_dir_early . '/.htaccess', "Deny from all\n"); }

// ===== RBAC (US-122 / AC6): گارد نقش سمت سرور =====
$ROLE_ACL = [
    'finance_read'  => ['admin','chairman','ceo','commercial'],
    'finance_write' => ['admin','chairman','ceo','commercial'],
    /* Sync transport is role-scoped by key in sync_allowed_keys_for_role().
       These gates only permit authenticated CRM roles to reach the transport. */
    'sync_read'    => ['admin','chairman','ceo','commercial','sales','buyer','accountant','collector'],
    'sync_write'   => ['admin','chairman','ceo','commercial','sales','buyer','accountant','collector'],
    'users_write'   => ['admin','chairman','ceo','commercial'],
    'buyprice_read' => ['admin','chairman','ceo','commercial','buyer'],
    'sellprice_read'=> ['admin','chairman','ceo','commercial','sales','accountant'],
    'approve_write' => ['admin','chairman','ceo','commercial'],
];
$client_role = 'anonymous';
/* v33.2.1: نگاشت نقش فارسی → لاتین — ریشه باگ «دستگاه مشکل‌دار»
   اگر roleId خالی یا فارسی باشد، preg_replace('/[^a-z]/') همه را حذف
   و نقش به 'sales' تقلیل می‌یافت. این تابع ابتدا نگاشت فارسی را بررسی
   می‌کند و فقط در صورت عدم تطابق به fallback متوسل می‌شود. */
$ROLE_PERSIAN_MAP = [
    'مدیر کل سیستم' => 'admin', 'مدیرکل سیستم' => 'admin',
    'رییس هیات مدیره' => 'chairman', 'رئیس هیات مدیره' => 'chairman', 'رییس هیأت مدیره' => 'chairman', 'رئیس هیأت مدیره' => 'chairman',
    'مدیرعامل' => 'ceo', 'مدیر عامل' => 'ceo',
    'مدیر بازرگانی' => 'commercial', 'مدیربازرگانی' => 'commercial',
    'کارشناس فروش' => 'sales', 'فروش' => 'sales',
    'کارشناس خرید' => 'buyer', 'خرید' => 'buyer',
    'حسابدار' => 'accountant',
    'تحصیلدار' => 'collector',
];
function normalize_role($roleId, $role) {
    global $ROLE_PERSIAN_MAP;
    $valid = ['admin','chairman','ceo','commercial','sales','buyer','accountant','collector'];
    // ۱) اگر roleId لاتین معتبر است
    $clean = preg_replace('/[^a-z]/', '', (string)$roleId);
    if (in_array($clean, $valid, true)) return $clean;
    // ۲) نگاشت نقش فارسی
    $roleTrimmed = trim((string)$role);
    if (isset($ROLE_PERSIAN_MAP[$roleTrimmed])) return $ROLE_PERSIAN_MAP[$roleTrimmed];
    // ۳) fallback: latin roleId بدون حروف فارسی
    if ($clean !== '') return $clean;
    return 'sales';
}
/* v33.2.1: نگاشت معکوس — roleId لاتین → نام فارسی نقش */
$ROLE_LATIN_TO_PERSIAN = [
    'admin' => 'مدیر کل سیستم',
    'chairman' => 'رییس هیات مدیره',
    'ceo' => 'مدیرعامل',
    'commercial' => 'مدیر بازرگانی',
    'sales' => 'کارشناس فروش',
    'buyer' => 'کارشناس خرید',
    'accountant' => 'حسابدار',
    'collector' => 'تحصیلدار',
];
function role_persian_label($roleId) {
    global $ROLE_LATIN_TO_PERSIAN;
    return $ROLE_LATIN_TO_PERSIAN[$roleId] ?? $roleId;
}
function role_guard($action_key) {
    global $ROLE_ACL, $client_role;
    if (!isset($ROLE_ACL[$action_key])) return true;
    if (!in_array($client_role, $ROLE_ACL[$action_key], true)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Forbidden: role not allowed for ' . $action_key]);
        exit;
    }
    return true;
}
$SENSITIVE = ['get_finance'=>'finance_read','save_finance'=>'finance_write','save_user'=>'users_write','del_user'=>'users_write','users_sync'=>'users_write','get_buyquotes'=>'buyprice_read','set_status'=>'approve_write','del_supplier_site'=>'approve_write','data_push'=>'sync_write','data_pull'=>'sync_read','data_manifest'=>'sync_read','data_chunk'=>'sync_read','auth_login'=>'none'];

/* v34.38.11 (ATOMIC-PULL-COMPLETION): اندازهٔ برش بایتیِ chunk اتمیک.
   ۲۵۶KB پیش‌فرض (چند رفت‌وبرگشت برای بزرگ‌ترین collection، بدون فشار حافظه روی
   میزبان اشتراکی) و سقف ۱MB برای کلاینتی که صریحاً درخواست بزرگ‌تر می‌دهد. */
if (!defined('SYNC_CHUNK_BYTES')) define('SYNC_CHUNK_BYTES', 262144);
if (!defined('SYNC_CHUNK_BYTES_MAX')) define('SYNC_CHUNK_BYTES_MAX', 1048576);

/* v31.6.26 BUG-SYNC-ROLE-ACL: CRM synchronization is not the same as
   finance_read/finance_write. Filter keys server-side so ordinary CRM roles
   can converge without receiving invoices/payables/cheques they are not
   allowed to see. All four senior CRM roles (admin/chairman/ceo/commercial) keep
   the full company dataset. Destructive operations remain separately guarded. */
function sync_all_keys() {
    return ['ptf_crm_rfqs','ptf_crm_suppliers','ptf_crm_customers','ptf_crm_products','ptf_crm_catalog_reviews','ptf_crm_catalog_merges','ptf_crm_offers','ptf_crm_leads','ptf_crm_reminders','ptf_crm_buyquotes','ptf_crm_invoices','ptf_crm_surplus','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_audit','ptf_crm_inqitems','ptf_crm_deals','ptf_crm_projects','ptf_crm_packinglists','ptf_crm_letters','ptf_crm_contracts','ptf_crm_sigprofiles','ptf_crm_smsbook','ptf_crm_rfqsmart','ptf_crm_settings','ptf_crm_finance','ptf_crm_order_prices','ptf_crm_notifprefs','ptf_crm_trash','ptf_crm_petty','ptf_crm_perms','ptf_crm_avatars','ptf_crm_buycmp','ptf_crm_inqreads','ptf_crm_cheques_issued','ptf_crm_cheques_received','ptf_crm_cheque_books','ptf_crm_msgtpls','ptf_crm_deleted_archive','ptf_crm_tax_returns','ptf_crm_sales_returns','ptf_crm_payables','ptf_crm_supplier_finance','ptf_crm_opex','ptf_crm_petty_tx','ptf_crm_petty_periods','ptf_crm_shareholders','ptf_crm_sharetx','ptf_crm_fiscal_snapshots','ptf_crm_techcases','ptf_crm_calc_runs','ptf_crm_techproposals','ptf_crm_leadfinder_jobs','ptf_crm_leadfinder_sources','ptf_crm_management_actions','ptf_crm_management_reports','ptf_crm_commission_records','ptf_crm_fin_events','ptf_crm_bank_recon','ptf_crm_treasury_calls','ptf_crm_case_receipts','ptf_crm_receipt_allocations','ptf_crm_fin_attachments','ptf_crm_corrections','ptf_crm_fin_findings','ptf_crm_personal_cheques'];
}
function sync_allowed_keys_for_role($role) {
    $role = preg_replace('/[^a-z0-9]/', '', strtolower(trim((string)$role)));
    $all = sync_all_keys();
    if (in_array($role, ['admin','chairman','ceo','commercial'], true) || strpos($role, 'commercial') !== false || strpos($role, 'manager') !== false) return $all;
    $crm = ['ptf_crm_rfqs','ptf_crm_suppliers','ptf_crm_customers','ptf_crm_products','ptf_crm_catalog_reviews','ptf_crm_catalog_merges','ptf_crm_offers','ptf_crm_leads','ptf_crm_reminders','ptf_crm_buyquotes','ptf_crm_surplus','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_inqitems','ptf_crm_deals','ptf_crm_projects','ptf_crm_packinglists','ptf_crm_letters','ptf_crm_contracts','ptf_crm_sigprofiles','ptf_crm_rfqsmart','ptf_crm_notifprefs','ptf_crm_avatars','ptf_crm_buycmp','ptf_crm_inqreads','ptf_crm_msgtpls','ptf_crm_deleted_archive','ptf_crm_personal_cheques'];
    /* ↑ v34.8.36 (SYNC-RBAC-PARITY — RCA نوار زرد پایدار personal_cheques 2026-08-28):
       کلید مشترک چک شخصی از v34.8.29 در ماتریس کلاینت (SYNC_ROLE_KEYS) و رجیستری
       فرمانی سرور برای «هر ۸ نقش» مجاز است ولی این ماتریس push/pull جا مانده بود؛
       نتیجه: push کلید از sales/buyer/collector همیشه forbidden → بن‌بست ابدی نوار زرد. */
    $accountant = ['ptf_crm_rfqs','ptf_crm_customers','ptf_crm_products','ptf_crm_catalog_reviews','ptf_crm_catalog_merges','ptf_crm_offers','ptf_crm_reminders','ptf_crm_invoices','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_inqitems','ptf_crm_deals','ptf_crm_projects','ptf_crm_letters','ptf_crm_contracts','ptf_crm_rfqsmart','ptf_crm_finance','ptf_crm_payables','ptf_crm_supplier_finance','ptf_crm_opex','ptf_crm_petty','ptf_crm_petty_tx','ptf_crm_petty_periods','ptf_crm_cheques_issued','ptf_crm_cheques_received','ptf_crm_cheque_books','ptf_crm_fiscal_snapshots','ptf_crm_notifprefs','ptf_crm_avatars','ptf_crm_msgtpls','ptf_crm_deleted_archive','ptf_crm_tax_returns','ptf_crm_sales_returns','ptf_crm_fin_events','ptf_crm_bank_recon','ptf_crm_commission_records','ptf_crm_case_receipts','ptf_crm_receipt_allocations','ptf_crm_fin_attachments','ptf_crm_corrections','ptf_crm_fin_findings','ptf_crm_personal_cheques'];
    $collector = ['ptf_crm_customers','ptf_crm_offers','ptf_crm_invoices','ptf_crm_reminders','ptf_crm_notifs','ptf_crm_sendqueue','ptf_crm_deals','ptf_crm_projects','ptf_crm_cheques_issued','ptf_crm_cheques_received','ptf_crm_notifprefs','ptf_crm_avatars','ptf_crm_personal_cheques']; /* v34.8.36 (SYNC-RBAC-PARITY): هم‌تراز با کلاینت/رجیستری فرمانی */
    if ($role === 'accountant') return $accountant;
    if ($role === 'collector') return $collector;
    /* v34.6.1: کارشناس خرید فقط زیر‌دفتر تأمین/تعهد خرید را علاوه بر داده CRM
       می‌گیرد تا خرید نقدی را با فاکتور و پرداخت تخصیص‌یافته ثبت کند. */
    if ($role === 'buyer') return array_values(array_unique(array_merge($crm, ['ptf_crm_buycmp','ptf_crm_supplier_finance','ptf_crm_payables'])));
    return $crm; // sales and unknown roles get CRM-only sync, never finance keys
}
/* v34.8.7 SHARED-KEY-CONVERGENCE: ptf_crm_audit و ptf_crm_avatars کلیدهای مشترکِ
   پرنویس‌اند — همهٔ کاربران آنلاین به آنها می‌نویسند. push به سبک replace با base
   قدیمی هرگز همگرا نمی‌شد (حلقهٔ تعارض؛ در مسیر فاز B بن‌بست کامل). این دو کلید
   سمت سرور union-merge می‌شوند: audit = لاگ append-only (اجماع ردیف‌ها، سقف ۴۰۰۰)،
   avatars = map (مقدار incoming برای هر کلید برنده است). push این کلیدها همیشه
   ACK می‌شود و سپر داده‌صفر آن را رد نمی‌کند (incoming خالی، ردیف‌های سرور را نگه
   می‌دارد و پاک‌سازی حساب نمی‌شود). */
function sync_shared_union_key($key) {
    /* v34.8.21 (NOTIFS-UNION): notifs هم اضافه شد — گزارش ۱۴۰۵/۰۶/۰۵: نوار زرد پایدار
       [notifs]. ریشه: notifs از مسیر base-merge معمولی می‌رفت؛ فرم ذخیره‌شدهٔ سرور با
       فرم کانونیکال ptfSmartMerge کلاینت (dedupe cd + مرتب‌سازی iso نزولی) هرگز برابر
       نمی‌شد ⇒ چرخهٔ بی‌پایان conflict/dirty. union صادقانه مثل audit/avatars. */
    return in_array($key, ['ptf_crm_audit','ptf_crm_avatars','ptf_crm_notifs'], true);
}
function sync_union_merge_shared_key($key, $incomingJson, $serverJson) {
    $inc = json_decode((string)$incomingJson, true);
    if (!is_array($inc)) return null; /* payload نامعتبر → همان مسیر عادی اعتبارسنجی */
    if ($serverJson === null) return $incomingJson;
    $srv = json_decode((string)$serverJson, true);
    if (!is_array($srv)) return $incomingJson;
    if ($key === 'ptf_crm_avatars') {
        /* v34.8.8: قرارداد v31.7.11 BUG-AVATAR-001 — مقدار هر کاربر یا رشتهٔ legacy است
           یا {v, ts} نسخه‌دار (v:null = tombstone حذف). برندهٔ هر کلید، ورودی با ts
           جدیدتر است (نسخه‌دار بر رشتهٔ legacy می‌چربد)؛ tombstone بیش از ۳۰ روز
           حذف می‌شود — دقیقاً همان ptfSmartMerge کلاینت. نسخهٔ v34.8.7 ورودی‌های
           غیررشته‌ای را پاک می‌کرد و حلقهٔ dirty بی‌نهایت می‌ساخت. */
        $tsOf = function ($e) { return (is_array($e) && isset($e['ts']) && is_string($e['ts'])) ? $e['ts'] : ''; };
        $valid = function ($e) { return is_string($e) || (is_array($e) && array_key_exists('v', $e) && (is_string($e['v']) || $e['v'] === null) && isset($e['ts']) && is_string($e['ts'])); };
        $out = [];
        $users = array_unique(array_merge(array_keys($srv), array_keys($inc)));
        foreach ($users as $u) {
            $sv = array_key_exists($u, $srv) ? $srv[$u] : null;
            $iv = array_key_exists($u, $inc) ? $inc[$u] : null;
            if ($sv !== null && !$valid($sv)) $sv = null;
            if ($iv !== null && !$valid($iv)) $iv = null;
            if ($sv === null && $iv === null) continue;
            if ($iv === null) $winner = $sv;
            elseif ($sv === null) $winner = $iv;
            else $winner = (strcmp((string)$tsOf($iv), (string)$tsOf($sv)) >= 0) ? $iv : $sv;
            if (is_array($winner) && array_key_exists('v', $winner) && $winner['v'] === null) {
                $t = (string)($winner['ts'] ?? '');
                $stale = false;
                try { $stale = ($t !== '' && (time() - (new DateTimeImmutable($t))->getTimestamp()) > 30 * 86400); } catch (Throwable $eTs) { $stale = false; }
                if ($stale) continue; /* همان سقف ۳۰ روزهٔ کلاینت */
            }
            $out[$u] = $winner;
        }
        return json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    if ($key === 'ptf_crm_notifs') {
        /* v34.8.21 (NOTIFS-UNION): merge کانونیکال — دقیقاً همان قرارداد ptfSmartMerge
           کلاینت: dedupe با cd، اتحاد readBy/done، repeat بزرگ‌تر برنده، dedupe ارجاع با
           dkey، مرتب‌سازی نزولی iso. خروجی سرور == خروجی کلاینت ⇒ ACK صادقانه، dirty پاک،
           pull بدون تغییر کاذب. */
        $byCd = [];
        foreach ($srv as $row) { if (is_array($row) && isset($row['cd'])) $byCd[$row['cd']] = $row; }
        foreach ($inc as $row) {
            if (!is_array($row) || !isset($row['cd'])) continue;
            $cd = $row['cd'];
            if (!isset($byCd[$cd])) { $byCd[$cd] = $row; continue; }
            $ex = $byCd[$cd];
            $rb = [];
            foreach ((isset($ex['readBy']) && is_array($ex['readBy']) ? $ex['readBy'] : []) as $u) { if ($u) $rb[$u] = 1; }
            foreach ((isset($row['readBy']) && is_array($row['readBy']) ? $row['readBy'] : []) as $u) { if ($u) $rb[$u] = 1; }
            $ex['readBy'] = array_values(array_keys($rb));
            $ex['done'] = !empty($ex['done']) || !empty($row['done']);
            /* v34.38.24 (NOTIF-FRESH): پرچم بایگانی سنی هم اتحاد می‌شود — قاعدهٔ همسان کلاینت */
            if (!empty($row['ageArchived']) && empty($ex['ageArchived'])) {
                $ex['ageArchived'] = 1;
                if (!empty($row['ageArchivedAt'])) { $ex['ageArchivedAt'] = $row['ageArchivedAt']; }
            }
            $ir = isset($row['repeat']) ? $row['repeat'] : 1; $xr = isset($ex['repeat']) ? $ex['repeat'] : 1;
            if ($ir > $xr) {
                $ex['repeat'] = $ir;
                $ex['lastT'] = isset($row['lastT']) ? $row['lastT'] : (isset($ex['lastT']) ? $ex['lastT'] : '');
                $ex['lastISO'] = isset($row['lastISO']) ? $row['lastISO'] : (isset($ex['lastISO']) ? $ex['lastISO'] : '');
            }
            $byCd[$cd] = $ex;
        }
        $nOut = array_values($byCd);
        $byTask = []; $nDedup = [];
        foreach ($nOut as $item) {
            $dk = (string)(isset($item['dkey']) ? $item['dkey'] : '');
            $isRef = (isset($item['kind']) && $item['kind'] === 'referral') && preg_match('/^referral\|/', $dk);
            if (!$isRef || !isset($byTask[$dk])) { if ($isRef) $byTask[$dk] = $item; $nDedup[] = $item; continue; }
            $keep = $byTask[$dk];
            $rb2 = [];
            foreach ((isset($keep['readBy']) && is_array($keep['readBy']) ? $keep['readBy'] : []) as $u) { if ($u) $rb2[$u] = 1; }
            foreach ((isset($item['readBy']) && is_array($item['readBy']) ? $item['readBy'] : []) as $u) { if ($u) $rb2[$u] = 1; }
            $keep['readBy'] = array_values(array_keys($rb2));
            $keep['done'] = !empty($keep['done']) || !empty($item['done']);
            if (!empty($item['ageArchived']) && empty($keep['ageArchived'])) { $keep['ageArchived'] = 1; if (!empty($item['ageArchivedAt'])) { $keep['ageArchivedAt'] = $item['ageArchivedAt']; } } /* v34.38.24 */
            $iIso = (string)(isset($item['iso']) ? $item['iso'] : ''); $kIso = (string)(isset($keep['iso']) ? $keep['iso'] : '');
            if ($iIso !== '' && ($kIso === '' || $iIso < $kIso)) { $keep['t'] = isset($item['t']) ? $item['t'] : ''; $keep['iso'] = $item['iso']; }
            $byTask[$dk] = $keep;
        }
        /* v34.8.21: ترتیب دقیق کلاینت — dedupe ارجاع «قبل از» sort (بازمانده = رکورد
           سرور، به ترتیب درج)؛ sort نزولی iso در انتها. */
        usort($nDedup, function ($a, $b) { return strcmp((string)(isset($b['iso']) ? $b['iso'] : ''), (string)(isset($a['iso']) ? $a['iso'] : '')); });
        if (count($nDedup) > 4000) $nDedup = array_slice($nDedup, 0, 4000);
        return json_encode($nDedup, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    $seen = [];
    $out = [];
    foreach ($srv as $row) { $sig = md5(json_encode($row, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)); if (isset($seen[$sig])) continue; $seen[$sig] = true; $out[] = $row; }
    foreach ($inc as $row) { $sig = md5(json_encode($row, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)); if (isset($seen[$sig])) continue; $seen[$sig] = true; $out[] = $row; }
    if (count($out) > 4000) $out = array_slice($out, -4000);
    return json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}
/* v31.7.97 BUG-SYNC-TOMBSTONE-001: server-side deletion tombstones.
   A stale browser must not resurrect a record that another user deleted. */
function sync_tombstone_kinds_for_key($key) {
    $map = [
        'ptf_crm_offers' => ['offer','offers','to','co','tc'],
        'ptf_crm_rfqs' => ['rfq','request','inq','inquiry'],
        'ptf_crm_customers' => ['customer','customers','cust'],
        'ptf_crm_suppliers' => ['supplier','suppliers','sup'],
        'ptf_crm_products' => ['product','products','prod'],
        'ptf_crm_leads' => ['lead','leads'],
        'ptf_crm_invoices' => ['invoice','invoices','inv'],
        'ptf_crm_payables' => ['payable','payables','pay'],
        'ptf_crm_cheques' => ['cheque','check','chq'],
        'ptf_crm_deals' => ['deal','deals','salesfile'],
        'ptf_crm_projects' => ['project','projects','salesfile'],
        'ptf_crm_letters' => ['letter','letters'],
        'ptf_crm_contracts' => ['contract','contracts'],
        'ptf_crm_rfqsmart' => ['rfqsmart','supplyrfq'],
        'ptf_crm_buycmp' => ['buycmp','buycompare'],
        'ptf_crm_inqitems' => ['inqitem','inqitems','iqi'],
        'ptf_crm_case_receipts' => ['receipt','case_receipt','rpay'],
        'ptf_crm_receipt_allocations' => ['allocation','receipt_allocation'],
        'ptf_crm_fin_attachments' => ['attachment','financial_attachment'],
        /* Finance rows require explicit tombstones as well; omission from a browser
           snapshot is never a delete for these collections. */
        'ptf_crm_sharetx' => ['sharetx','share_transaction','shareholder_salary','chair_in','chair_out','draw','salary','salary_payment'],
        'ptf_crm_opex' => ['opex','expense','recurring_opex','shareholder_salary'],
        'ptf_crm_shareholders' => ['shareholder','shareholders'],
        'ptf_crm_corrections' => ['correction'],
    ];
    return $map[$key] ?? [];
}
/* ═══ v34.38.12 (MASS-DELETE-SHIELD — RCA «۶۸ درخواست تأمین به ۱ رکورد رسید») ═══
   حادثهٔ ۱۴۰۵/۰۶/۱۷: کلید ptf_crm_rfqsmart روی سرور از ۶۸ به ۱ ردیف رسید، بدون هیچ
   سنگ‌قبری در بایگانی حذف. مسیر: مرورگری که bootstrap‌اش شکست خورده بود (آینهٔ IDB
   آب‌رسانی نشده ⇒ getData برابر []) یک ردیف تازه ساخت و همان آرایهٔ یک‌عنصری را push
   کرد. سپر قدیمی فقط آرایهٔ «خالی» را می‌گرفت، پس ۶۸→۱ از آن رد شد.

   قرارداد جدید — «حذف انبوهِ بی‌سنگ‌قبر پذیرفته نمی‌شود»:
   ردیفی که روی سرور هست، در payload نیست و هیچ سنگ‌قبری هم ندارد = «گم‌شده».
   اگر گم‌شده‌ها هم‌زمان بیش از ۳ ردیف و بیش از ۲۵٪ مجموعه باشند، push آن کلید
   رد و به‌عنوان conflict برگردانده می‌شود؛ کلاینت merge می‌کند و اجتماع را دوباره
   می‌فرستد. حذف‌های عادی (تک‌رکوردی یا سنگ‌قبردار) دقیقاً مثل قبل کار می‌کنند. */
function sync_tombstone_id_set($key, $serverArchiveJson, $incomingArchiveJson) {
    $kindSet = array_fill_keys(array_map('strtolower', sync_tombstone_kinds_for_key($key)), true);
    $ids = [];
    foreach (array_merge(sync_decode_archive($serverArchiveJson), sync_decode_archive($incomingArchiveJson)) as $d) {
        if (!is_array($d)) continue;
        $kind = strtolower((string)($d['kind'] ?? ''));
        if ($kind === 'archive_purge') {
            if (is_array($d['identities'][$key] ?? null)) foreach ($d['identities'][$key] as $pid) { $pid = trim((string)$pid); if ($pid !== '') $ids[$pid] = true; }
            if (trim((string)($d['collection'] ?? '')) === '' && is_array($d['aliases'] ?? null)) $ids['__alias_purge__'] = true;
            continue;
        }
        if (!isset($kindSet[$kind])) continue;
        $id = trim((string)($d['id'] ?? $d['no'] ?? $d['cd'] ?? ''));
        if ($id !== '') $ids[$id] = true;
    }
    return $ids;
}
/* ═══ v34.39.17 (SF-PAYMENT-LOST — RCA «پرداخت تأمین صفر شد / حذف شد») ═══
   ریشه: ptf_crm_supplier_finance یک OBJECT با buckets تو‌در‌تو (invoices/payments/adjustments)
   است. data_push کل blob را جایگزین می‌کند؛ سپر mass-deletion فقط list-top-level را می‌بیند
   ⇒ snapshot کهنهٔ دستگاه B می‌تواند یک SFPAY فعال سرور را بی‌صدا پاک کند.
   درمان: ① merge سطری server∪incoming با void-wins ② سپر حذف تو‌در‌توی payments/invoices. */
function sync_sf_row_ts($r) {
    if (!is_array($r)) return '0';
    $iso = trim((string)($r['updatedAtISO'] ?? ''));
    if ($iso !== '' && preg_match('/^\d{4}-\d{2}-\d{2}/', $iso)) return '2' . $iso;
    foreach (['createdAtISO','createdAt','dateISO'] as $f) {
        $v = trim((string)($r[$f] ?? ''));
        if ($v !== '' && preg_match('/^\d{4}-\d{2}-\d{2}/', $v)) return '2' . $v;
    }
    $raw = trim((string)($r['updatedAt'] ?? $r['t'] ?? $r['voidAt'] ?? $r['dateFa'] ?? ''));
    if ($raw === '') return '0';
    /* ارقام فارسی/عربی → لاتین برای مقایسهٔ پایدار */
    $map = ['۰'=>'0','۱'=>'1','۲'=>'2','۳'=>'3','۴'=>'4','۵'=>'5','۶'=>'6','۷'=>'7','۸'=>'8','۹'=>'9',
            '٠'=>'0','١'=>'1','٢'=>'2','٣'=>'3','٤'=>'4','٥'=>'5','٦'=>'6','٧'=>'7','٨'=>'8','٩'=>'9'];
    $latin = strtr($raw, $map);
    return '1' . $latin;
}
function sync_sf_is_void($r) {
    if (!is_array($r)) return false;
    $st = strtolower(trim((string)($r['status'] ?? $r['st'] ?? '')));
    return $st === 'void' || $st === 'voided_transfer' || !empty($r['void']);
}
function sync_sf_merge_bucket($serverRows, $incomingRows) {
    $mm = [];
    foreach ((array)$serverRows as $it) {
        if (!is_array($it)) continue;
        $cd = trim((string)($it['cd'] ?? $it['_id'] ?? ''));
        if ($cd === '') continue;
        $mm[$cd] = $it;
    }
    foreach ((array)$incomingRows as $it) {
        if (!is_array($it)) continue;
        $cd = trim((string)($it['cd'] ?? $it['_id'] ?? ''));
        if ($cd === '') continue;
        if (!isset($mm[$cd])) { $mm[$cd] = $it; continue; }
        $srv = $mm[$cd];
        $sVoid = sync_sf_is_void($srv); $iVoid = sync_sf_is_void($it);
        if ($sVoid && !$iVoid) { $winner = $srv; $loser = $it; }
        elseif ($iVoid && !$sVoid) { $winner = $it; $loser = $srv; }
        else {
            $st = sync_sf_row_ts($srv); $it_ts = sync_sf_row_ts($it);
            if ($it_ts >= $st) { $winner = $it; $loser = $srv; }
            else { $winner = $srv; $loser = $it; }
        }
        $rec = $winner;
        /* union files */
        $hasFiles = is_array($winner['files'] ?? null) || is_array($loser['files'] ?? null);
        if ($hasFiles) {
            $files = []; $seen = [];
            foreach (array_merge(
                is_array($winner['files'] ?? null) ? $winner['files'] : [],
                is_array($loser['files'] ?? null) ? $loser['files'] : []
            ) as $f) {
                if (!is_array($f)) continue;
                $fid = trim((string)($f['key'] ?? $f['id'] ?? ''));
                if ($fid === '') $fid = hash('sha256', json_encode($f, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
                if (isset($seen[$fid])) continue;
                $seen[$fid] = true; $files[] = $f;
            }
            $rec['files'] = $files;
        }
        /* union allocations by invoiceCd|legacyCd */
        if (is_array($winner['allocations'] ?? null) || is_array($loser['allocations'] ?? null)) {
            $alloc = []; $seenA = [];
            foreach (array_merge(
                is_array($winner['allocations'] ?? null) ? $winner['allocations'] : [],
                is_array($loser['allocations'] ?? null) ? $loser['allocations'] : []
            ) as $a) {
                if (!is_array($a)) continue;
                $aid = trim((string)($a['invoiceCd'] ?? '')) !== ''
                    ? 'i:' . trim((string)$a['invoiceCd'])
                    : ('l:' . trim((string)($a['legacyCd'] ?? '')) . '|' . (string)($a['amount'] ?? ''));
                if ($aid === 'i:' || $aid === 'l:|') $aid = hash('sha256', json_encode($a, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
                if (isset($seenA[$aid])) continue;
                $seenA[$aid] = true; $alloc[] = $a;
            }
            $rec['allocations'] = $alloc;
            if (isset($rec['amount'])) {
                $sum = 0; foreach ($alloc as $a) $sum += (float)($a['amount'] ?? 0);
                $rec['unallocated'] = max(0, (float)$rec['amount'] - $sum);
            }
        }
        if (sync_sf_is_void($winner)) {
            $rec['status'] = $winner['status'] ?? 'void';
            if (isset($winner['voidAt'])) $rec['voidAt'] = $winner['voidAt'];
            if (isset($winner['voidBy'])) $rec['voidBy'] = $winner['voidBy'];
        }
        $mm[$cd] = $rec;
    }
    return array_values($mm);
}
function sync_merge_supplier_finance_snapshot($incomingJson, $serverJson) {
    $inc = json_decode((string)$incomingJson, true);
    $srv = json_decode((string)$serverJson, true);
    if (!is_array($inc)) return null;
    if (!is_array($srv)) $srv = ['schema' => 1, 'invoices' => [], 'payments' => []];
    /* list-shaped accidental payload: keep server */
    if ($srv !== [] && array_keys($srv) === range(0, count($srv) - 1)) return is_string($serverJson) ? $serverJson : json_encode($srv, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($inc !== [] && array_keys($inc) === range(0, count($inc) - 1)) return is_string($serverJson) ? $serverJson : json_encode($srv, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $out = is_array($srv) ? $srv : [];
    foreach ($inc as $k => $v) {
        if ($k === 'invoices' || $k === 'payments' || $k === 'adjustments') continue;
        if (!array_key_exists($k, $out) || $out[$k] === null || $out[$k] === '') $out[$k] = $v;
        elseif ($v !== null && $v !== '') $out[$k] = $v; /* non-bucket scalars: prefer incoming when present */
    }
    foreach (['invoices', 'payments', 'adjustments'] as $bucket) {
        $sRows = is_array($srv[$bucket] ?? null) ? $srv[$bucket] : [];
        $iRows = is_array($inc[$bucket] ?? null) ? $inc[$bucket] : [];
        $out[$bucket] = sync_sf_merge_bucket($sRows, $iRows);
    }
    if (!isset($out['schema'])) $out['schema'] = 1;
    $enc = json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return is_string($enc) ? $enc : null;
}
function sync_sf_nested_mass_deletion_report($incomingJson, $serverJson, $serverArchiveJson, $incomingArchiveJson) {
    $inc = json_decode((string)$incomingJson, true);
    $srv = json_decode((string)$serverJson, true);
    if (!is_array($inc) || !is_array($srv)) return null;
    if (($srv !== [] && array_keys($srv) === range(0, count($srv) - 1))
        || ($inc !== [] && array_keys($inc) === range(0, count($inc) - 1))) return null;
    $tomb = sync_tombstone_id_set('ptf_crm_supplier_finance', $serverArchiveJson, $incomingArchiveJson);
    if (isset($tomb['__alias_purge__'])) return null;
    $report = ['lost' => 0, 'serverCount' => 0, 'incomingCount' => 0, 'sample' => [], 'buckets' => []];
    foreach (['payments', 'invoices', 'adjustments'] as $bucket) {
        $sRows = is_array($srv[$bucket] ?? null) ? $srv[$bucket] : [];
        $iRows = is_array($inc[$bucket] ?? null) ? $inc[$bucket] : [];
        $srvCount = count($sRows);
        if ($srvCount < 2) continue; /* آستانهٔ پایین‌تر از list-top: حتی ۱-۲ پرداخت مهم‌اند؛ از ۲ به بالا */
        $incIds = [];
        foreach ($iRows as $r) {
            if (!is_array($r)) continue;
            $id = trim((string)($r['cd'] ?? $r['_id'] ?? ''));
            if ($id !== '') $incIds[$id] = true;
        }
        $missing = [];
        foreach ($sRows as $r) {
            if (!is_array($r)) continue;
            $id = trim((string)($r['cd'] ?? $r['_id'] ?? ''));
            if ($id === '' || isset($incIds[$id]) || isset($tomb[$id])) continue;
            /* void on server still "exists"; omission is still a hard delete of history */
            $missing[] = $id;
        }
        $lost = count($missing);
        /* هر پرداخت/فاکتور فعال غایب بدون سنگ‌قبر = خطر؛ آستانه: lost>=1 و (lost>=2 یا ≥25٪) */
        if ($lost <= 0) continue;
        if ($lost < 2 && $lost < max(1, (int)ceil($srvCount * 0.25))) {
            /* یک مورد تنها وقتی خطرناک است که آن ردیف void نباشد (پرداخت زنده) */
            $liveLost = 0;
            foreach ($sRows as $r) {
                if (!is_array($r)) continue;
                $id = trim((string)($r['cd'] ?? $r['_id'] ?? ''));
                if ($id === '' || isset($incIds[$id]) || isset($tomb[$id])) continue;
                if (!sync_sf_is_void($r)) $liveLost++;
            }
            if ($liveLost <= 0) continue;
            /* حتی ۱ پرداخت زندهٔ غایب را block می‌کنیم */
        }
        $report['lost'] += $lost;
        $report['serverCount'] += $srvCount;
        $report['incomingCount'] += count($iRows);
        $report['sample'] = array_slice(array_merge($report['sample'], $missing), 0, 10);
        $report['buckets'][$bucket] = ['lost' => $lost, 'serverCount' => $srvCount, 'incomingCount' => count($iRows)];
    }
    if ($report['lost'] <= 0) return null;
    return $report;
}

function sync_mass_deletion_report($key, $incomingJson, $serverJson, $serverArchiveJson, $incomingArchiveJson) {
    $inc = json_decode((string)$incomingJson, true);
    $srv = json_decode((string)$serverJson, true);
    if (!is_array($inc) || !is_array($srv)) return null;
    /* فقط مجموعه‌های فهرستی؛ کلیدهای آبجکتی (settings/perms/…) قرارداد خودشان را دارند */
    if ($srv !== [] && array_keys($srv) !== range(0, count($srv) - 1)) return null;
    if ($inc !== [] && array_keys($inc) !== range(0, count($inc) - 1)) return null;
    $srvCount = count($srv);
    if ($srvCount < 4) return null;
    $tomb = sync_tombstone_id_set($key, $serverArchiveJson, $incomingArchiveJson);
    if (isset($tomb['__alias_purge__'])) return null; /* پاک‌سازی گراف پروژه: حذف عمدی و گسترده */
    $incIds = [];
    foreach ($inc as $r) { $id = sync_record_id_for_key($key, $r); if ($id !== '') $incIds[$id] = true; }
    $missing = [];
    foreach ($srv as $r) {
        $id = sync_record_id_for_key($key, $r);
        if ($id === '' || isset($incIds[$id]) || isset($tomb[$id])) continue;
        $missing[] = $id;
    }
    $lost = count($missing);
    if ($lost <= 3 || $lost < $srvCount * 0.25) return null;
    return ['lost' => $lost, 'serverCount' => $srvCount, 'incomingCount' => count($inc), 'sample' => array_slice($missing, 0, 10)];
}
/* ═══ v34.39.62 (BOT-MSG-P2-9/P2-10 — «push کهنهٔ بدون base ردیف را می‌بلعد») ═══
   سناریوی بازتولیدشده (probe4-C1/D2): دستگاهی که نسخهٔ قدیمی/ناقص فهرست را دارد
   (بدون base — کلاینت قدیمی، تبِ بازِ قدیمی، snapshot نیمه‌کاره) فهرست خودش را
   push می‌کند؛ سرور ردیف‌هایی را که در آن فهرست نیستند حذف می‌کند، در حالی که
   کاربر هیچ حذفی انجام نداده و حتی آن ردیف‌ها را ندیده است. سپس push بعدیِ دستگاه
   سالم همان ردیف را برمی‌گرداند و پیام گروه «📥 ثبت درخواست جدید» برای رکوردی که
   هرگز حذف نشده بود می‌فرستد.
   قاعده: در CRM حذف همیشه «سنگ‌قبر» دارد (ptf_crm_deleted_archive / entity_delete).
   پس push بدون شاهد نسخه (بدون base برای این کلید) اجازهٔ حذف ندارد: ردیف‌های
   غایبِ بدون سنگ‌قبر از نسخهٔ سرور برگردانده می‌شوند (UNION) و شناسه‌شان در پاسخ
   به‌عنوان staleKept گزارش می‌شود تا کلاینت ادغام کند. restore/allow_wipe و
   پاک‌سازی گراف (archive_purge بدون collection) مثل قبل مستثنا هستند. */
/* شناسهٔ نمایشی برای گزارش به کاربر (شمارهٔ درخواست/پیشنهاد، نه _id داخلی) */
function sync_report_id_for_key($key, $r) {
    if (!is_array($r)) return '';
    if ($key === 'ptf_crm_offers') return trim((string)($r['no'] ?? $r['cd'] ?? $r['_id'] ?? ''));
    return trim((string)($r['cd'] ?? $r['code'] ?? $r['inqNo'] ?? $r['_id'] ?? $r['no'] ?? ''));
}
function sync_stale_push_keep_missing($key, $incomingJson, $serverJson, $serverArchiveJson, $incomingArchiveJson) {
    /* مخزن سنگ‌قبر و کلیدهای آبجکتی/مالی قرارداد خودشان را دارند */
    if (in_array($key, ['ptf_crm_deleted_archive','ptf_crm_opex','ptf_crm_sharetx','ptf_crm_shareholders'], true)) return null;
    $inc = json_decode((string)$incomingJson, true);
    $srv = json_decode((string)$serverJson, true);
    if (!is_array($inc) || !is_array($srv) || !$srv) return null;
    if (array_keys($srv) !== range(0, count($srv) - 1)) return null;
    if ($inc !== [] && array_keys($inc) !== range(0, count($inc) - 1)) return null;
    $tomb = sync_tombstone_id_set($key, $serverArchiveJson, $incomingArchiveJson);
    if (isset($tomb['__alias_purge__'])) return null; /* پاک‌سازی گراف پروژه: حذف عمدی و گسترده */
    $incIds = [];
    foreach ($inc as $r) { $id = sync_record_id_for_key($key, $r); if ($id !== '') $incIds[$id] = true; }
    $kept = [];
    foreach ($srv as $r) {
        $id = sync_record_id_for_key($key, $r);
        if ($id === '' || isset($incIds[$id]) || isset($tomb[$id])) continue;
        $inc[] = $r;
        $kept[] = sync_report_id_for_key($key, $r) ?: $id;
    }
    if (!$kept) return null;
    $json = json_encode($inc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return is_string($json) ? ['json' => $json, 'ids' => $kept] : null;
}
function sync_log_blocked_deletion($sdir, $key, $report, $by) {
    try {
        $line = json_encode(['t' => date('c'), 'key' => $key, 'by' => (string)$by] + $report, JSON_UNESCAPED_UNICODE);
        $f = $sdir . '/mass_deletion_blocked.log';
        if (is_file($f) && filesize($f) > 512 * 1024) @unlink($f);
        @file_put_contents($f, $line . "\n", FILE_APPEND | LOCK_EX);
    } catch (Throwable $e) {}
}
function sync_record_id_for_key($key, $r) {
    if (!is_array($r)) return '';
    if ($key === 'ptf_crm_offers') return trim((string)($r['no'] ?? $r['cd'] ?? $r['id'] ?? ''));
    return trim((string)($r['_id'] ?? $r['cd'] ?? $r['no'] ?? $r['id'] ?? $r['code'] ?? $r['invoiceCd'] ?? ''));
}

/* ═══ v34.39.30 (CONTACT-ROOTS R7 — RECORD-LEVEL CONTACT MERGE در data_push) ═══
   flush عادی فاز B همین مسیر blob است (نه entity_upsert). گارد R6 فقط کلیدهای
   «غایب» را پر می‌کرد؛ رکورد کهنهٔ دستگاه (krevs تازه + دادهٔ کهنه، restore محلی،
   desync آینه، sendBeacon، کلاینت قدیمی بدون base) کلید «حاضر اما کهنه» را با
   بازنویسیِ wholesale پاک می‌کرد — RCA «شماره دوباره اضافه شد ولی نمایش داده
   نمی‌شود». حالا رکوردبه‌رکورد با همان semantics مشترکِ cm_contact_merge_record:
   کلید غایب پر می‌شود (R6)؛ رکورد تازه (مبنای فعلی + ویرایش تازه) LWW؛ هر
   مبنای کهنه/نامشخص UNION — کانالِ فقط-سرور هرگز حذف نمی‌شود؛ _ccClear کهنه
   نادیده گرفته می‌شود. (تابع R6 قبلی حذف شد — جایگزین کامل همین تابع است.) */
function sync_contact_records_merge($incomingJson, $serverJson) {
    $inc = json_decode((string)$incomingJson, true);
    $srv = json_decode((string)$serverJson, true);
    if (!is_array($inc) || !is_array($srv) || !$inc || !$srv) return null;
    $srvById = [];
    foreach ($srv as $r) {
        if (!is_array($r)) continue;
        $id = sync_record_id_for_key('', $r);
        if ($id !== '') $srvById[$id] = $r;
    }
    $changed = false;
    $stats = [];
    foreach ($inc as $i => $r) {
        if (!is_array($r)) continue;
        $id = sync_record_id_for_key('', $r);
        if ($id === '' || !isset($srvById[$id])) continue;
        $srvRec = $srvById[$id];
        $ccClear = !empty($r['_ccClear']);
        // v34.39.41: incoming may carry _ccBaseAt-based freshness — accept ISO or legacy updatedAt
        $inAt = trim((string)($r['updatedAtISO'] ?? $r['updatedAt'] ?? ''));
        $srvAt = trim((string)($srvRec['updatedAt'] ?? $srvRec['updatedAtISO'] ?? ''));
        $fresh = ($inAt !== '' && $srvAt !== '' && strcmp($inAt, $srvAt) > 0);
        $merged = cm_contact_merge_record($r, $srvRec, $stats, $ccClear, $fresh);
        if ($merged !== $r) { $inc[$i] = $merged; $changed = true; }
    }
    if (!$changed) return null;
    $out = json_encode($inc, JSON_UNESCAPED_UNICODE);
    return is_string($out) ? $out : null;
}
/* v31.8 BUG-OFFER-SYNC-INTEGRITY-001: server-side last line of defence.
   We do not silently repair existing commercial documents. Instead, a payload
   that would increase exact duplicate offer lines compared with the server
   snapshot is rejected and the authoritative snapshot is returned as conflict. */
function sync_offer_item_signature($item) {
    if (!is_array($item)) return '';
    $lineId = trim((string)($item['lineId'] ?? ''));
    if ($lineId !== '') return 'id:' . $lineId;
    return 'exact:' . hash('sha256', json_encode($item, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}
function sync_offer_duplicate_count($offers) {
    if (!is_array($offers)) return 0;
    $duplicates = 0;
    foreach ($offers as $offer) {
        if (!is_array($offer) || !is_array($offer['items'] ?? null)) continue;
        $seen = [];
        foreach ($offer['items'] as $item) {
            $sig = sync_offer_item_signature($item);
            if ($sig === '') continue;
            if (isset($seen[$sig])) $duplicates++; else $seen[$sig] = true;
        }
    }
    return $duplicates;
}
function sync_offers_payload_introduces_duplicates($incomingJson, $serverJson) {
    $incoming = json_decode((string)$incomingJson, true);
    $server = json_decode((string)$serverJson, true);
    if (!is_array($incoming)) return false;
    return sync_offer_duplicate_count($incoming) > sync_offer_duplicate_count(is_array($server) ? $server : []);
}
/* v34.7.39: data_push عمومی حق ایجاد پیشنهاد تازه یا انتشار draft فرمان را ندارد.
   رکورد تازه باید ابتدا از register_offer شناسه/مهر سرور بگیرد. */
function sync_offers_payload_has_unregistered_new($incomingJson, $serverJson, $extraNos = []) {
    $incoming=json_decode((string)$incomingJson,true);$server=json_decode((string)$serverJson,true);
    if(!is_array($incoming))return true;if(!is_array($server))$server=[];
    $serverNos=[];foreach($server as $offer)if(is_array($offer)&&trim((string)($offer['no']??''))!=='')$serverNos[trim((string)$offer['no'])]=true;
    /* v34.39.66 (RIAL-COMPANION-ADOPT): شماره‌هایی که همین push به‌صورت «همراهِ ثبت‌شدهٔ
       پدر» پذیرفته شد (sync_offers_adopt_companions) از نظر این گارد ثبت‌شده‌اند. */
    if(is_array($extraNos))foreach($extraNos as $xn){$xn=trim((string)$xn);if($xn!=='')$serverNos[$xn]=true;}
    $seen=[];
    foreach($incoming as $offer){
        if(!is_array($offer))continue;$no=trim((string)($offer['no']??''));if($no==='')continue;
        if(isset($seen[$no]))return true;$seen[$no]=true;
        if(isset($offer['_serverState'])||isset($offer['_serverOpId']))return true;
        /* فقط snapshot فعلی سرور authoritative است؛ مهر client قابل جعل است. */
        if(!isset($serverNos[$no]))return true;
    }
    return false;
}

/* ═══ v34.39.66 (RIAL-COMPANION-ADOPT — RCA 2026-10-26) ═══
   نشانهٔ کارفرما: «دیروز روی پیشنهاد ارزی 💱 زدم و نسخهٔ ریالی در کادر سبز آمد،
   امروز نیست.»  ریشه: نسخهٔ همراه (rialOf/fxOf) فقط با setData محلی ساخته
   می‌شد و register_offer را صدا نمی‌زد؛ پس شماره‌اش روی سرور نبود و push
   مجموعه‌ای به‌خاطر همین یک ردیف، **کل** کلید ptf_crm_offers را رد می‌کرد.
   حالا ردیفِ همراهی که:
     ①no یکتا دارد، ②روی سرور نیست، ③مهر «در پرواز فرمان» (_serverState/
     _serverOpId) یا مهر سرور جعلی ندارد، ④rialOf/fxOf دارد و پدرش **روی سرور
     ثبت است**، ⑤fxConvert (مبنای تبدیل) دارد
   همین‌جا مهر سرور می‌گیرد و پذیرفته می‌شود. هیچ ردیف غیرهمراه یا بی‌پدری از این
   مسیر عبور نمی‌کند؛ گارد قبلی برای آن‌ها دست‌نخورده می‌ماند. */
function sync_offer_companion_parent($offer) {
    if (!is_array($offer)) return '';
    foreach (['rialOf', 'fxOf'] as $f) {
        $v = trim((string)($offer[$f] ?? ''));
        if ($v !== '') return $v;
    }
    return '';
}
function sync_offers_adopt_companions($incomingJson, $serverJson, $by = '') {
    $incoming = json_decode((string)$incomingJson, true);
    $server = json_decode((string)$serverJson, true);
    if (!is_array($incoming)) return null;
    if (!is_array($server)) $server = [];
    $serverNos = [];
    foreach ($server as $offer) {
        if (!is_array($offer)) continue;
        $n = trim((string)($offer['no'] ?? ''));
        if ($n !== '') $serverNos[$n] = true;
    }
    $now = gmdate('Y-m-d\TH:i:s\Z');
    $actor = trim((string)$by);
    if ($actor === '') $actor = 'sync-adopt';
    $adopted = [];
    $changed = false;
    foreach ($incoming as $i => $offer) {
        if (!is_array($offer)) continue;
        $no = trim((string)($offer['no'] ?? ''));
        if ($no === '' || isset($serverNos[$no])) continue;
        if (isset($offer['_serverState']) || isset($offer['_serverOpId']) || isset($offer['serverRegisteredAt'])) continue;
        $parent = sync_offer_companion_parent($offer);
        if ($parent === '' || $parent === $no) continue;
        if (!isset($serverNos[$parent])) continue;              /* پدر ثبت‌شده لازم است */
        if (!is_array($offer['fxConvert'] ?? null)) continue;   /* فقط سندِ همراهِ تبدیل */
        $hash = hash('sha256', $no . '|' . $parent . '|' . json_encode($offer, JSON_UNESCAPED_UNICODE));
        if (empty($offer['_id'])) {
            try { $rnd = bin2hex(random_bytes(16)); }
            catch (Throwable $eRnd) { $rnd = hash('sha256', uniqid('', true) . mt_rand()); }
            $offer['_id'] = 'OFR-' . substr($rnd, 0, 8) . '-' . substr($rnd, 8, 4) . '-' . substr($rnd, 12, 4) . '-' . substr($rnd, 16, 12);
        }
        $offer['serverRegisteredAt'] = $now;
        $offer['serverRegisteredBy'] = $actor;
        $offer['serverOperationId'] = 'ADOPT-' . substr($hash, 0, 20);
        $offer['serverRequestHash'] = $hash;
        if (trim((string)($offer['updatedAtISO'] ?? '')) === '') $offer['updatedAtISO'] = $now;
        $incoming[$i] = $offer;
        $serverNos[$no] = true;
        $adopted[] = $no;
        $changed = true;
    }
    if (!$changed) return null;
    return ['json' => json_encode($incoming, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 'adopted' => $adopted];
}

/* v34.8.5 — whole-array sync remains available for manual finance rows, but omission
   is never a deletion instruction for OPEX/share transactions. Recurring salary and
   template identities are created/voided only by sales-domain commands. This guard is
   also applied to legacy clients that do not send a per-key base revision. */
function sync_recurring_aliases($key, $row) {
    if (!is_array($row)) return [];
    /* Physical identity must precede the migration fallback. recurringKey is a
       business grouping key and is intentionally non-unique when legacy/duplicate
       rows are present (for example two salary rows for one shareholder/month). */
    $fields = $key === 'ptf_crm_opex'
        ? ['_opexRowId','cd','recurringKey']
        : ['cd','recurringKey'];
    $out = [];
    foreach ($fields as $field) {
        $value = trim((string)($row[$field] ?? ''));
        if ($value !== '') $out[] = $field . ':' . $value;
    }
    return array_values(array_unique($out));
}
function sync_protected_identity_index(string $key, array $row): array {
    if (!is_array($row)) return [];
    /* Only an exact physical identity is safe for a normal snapshot merge. */
    $fields = $key === 'ptf_crm_opex' ? ['_opexRowId','cd'] : ['cd'];
    $out = [];
    foreach ($fields as $field) {
        $value = trim((string)($row[$field] ?? ''));
        if ($value !== '') $out[] = $field . ':' . $value;
    }
    return array_values(array_unique($out));
}
function sync_is_recurring_owned($key, $row) {
    if (!is_array($row)) return false;
    $recurringKey = trim((string)($row['recurringKey'] ?? ''));
    if ($key === 'ptf_crm_shareholders') return false;
    if ($key === 'ptf_crm_sharetx') return $recurringKey !== '' || strtolower(trim((string)($row['type'] ?? ''))) === 'salary';
    return $recurringKey !== '' || !empty($row['serverMaterialized']) || !empty($row['serverReconciled']) ||
        !empty($row['shareholderSalary']) || !empty($row['autoApplied']) || trim((string)($row['tplId'] ?? '')) !== '';
}
function sync_is_terminal_recurring_row($row) {
    if (!is_array($row)) return false;
    $states = ['void','voided','cancelled','deleted','replaced','superseded'];
    return in_array(strtolower(trim((string)($row['status'] ?? ''))), $states, true) ||
        in_array(strtolower(trim((string)($row['st'] ?? ''))), $states, true) || !empty($row['voided']) || !empty($row['deleted']);
}
function sync_merge_finance_files($server, $incoming, array $merged): array {
    $hasFiles = is_array($server['files'] ?? null) || is_array($incoming['files'] ?? null);
    if (!$hasFiles) return $merged;
    $files = []; $seen = [];
    foreach (array_merge(
        is_array($server['files'] ?? null) ? $server['files'] : [],
        is_array($incoming['files'] ?? null) ? $incoming['files'] : []
    ) as $file) {
        if (!is_array($file)) continue;
        $id = trim((string)($file['key'] ?? $file['id'] ?? ''));
        if ($id === '') $id = hash('sha256', json_encode($file, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        if (isset($seen[$id])) continue;
        $seen[$id] = true; $files[] = $file;
    }
    $merged['files'] = $files;
    return $merged;
}
function sync_merge_server_owned_recurring_row($key, $server, $incoming, $serverIndex = -1) {
    $merged = array_replace(is_array($server) ? $server : [], is_array($incoming) ? $incoming : []);
    /* Client annotations (documents, the initial settlement and deal links) intentionally
       survive; cheque linkage is protected separately below. Identity, amount, eligibility,
       canonical metadata and tombstone state do not become writable merely because they
       arrived inside a full browser snapshot. */
    $core = $key === 'ptf_crm_opex'
        ? ['_opexRowId','serverOwnedIdentity','cd','recurringKey','tplId','shareTx','shareholderSalary','cat','amt','month','desc','isOfficial','serverMaterialized','serverReconciled','autoApplied','by','t','createdAt','createdAtISO','createdT','createdBy','updatedAt','updatedAtISO','updatedT','updatedBy']
        : ['cd','recurringKey','type','shCd','shName','amt','month','desc','serverMaterialized','serverReconciled','by','t','createdAt','createdAtISO','createdT','createdBy','updatedAt','updatedAtISO','updatedT','updatedBy'];
    foreach ($core as $field) {
        if (array_key_exists($field, $server)) $merged[$field] = $server[$field]; else unset($merged[$field]);
    }
    $terminalFields = ['status','voided','voidAt','voidedAt','voidBy','voidedBy','voidReason','deleted','deletedAt','deletedBy','deleteReason','explicitDeletion','manualVoid','voidIntent','eligibilityVoid','restoreIntent','restoredAt','restoredBy','restoreReason'];
    foreach ($terminalFields as $field) {
        if (array_key_exists($field, $server)) $merged[$field] = $server[$field]; else unset($merged[$field]);
    }
    /* A cheque relationship is authored atomically by schedule_recurring_opex_cheque.
       Generic snapshots may neither forge it nor clear it after that command commits. */
    $serverChequeLinked = trim((string)($server['chequeCd'] ?? '')) !== '' || !empty($server['fromCheque']) || strtolower(trim((string)($server['payHow'] ?? ''))) === 'cheque';
    $incomingChequeLinked = trim((string)($incoming['chequeCd'] ?? '')) !== '' || !empty($incoming['fromCheque']) || strtolower(trim((string)($incoming['payHow'] ?? ''))) === 'cheque';
    if ($serverChequeLinked || $incomingChequeLinked) {
        foreach (['chequeCd','payHow','fromCheque'] as $field) {
            if (array_key_exists($field, $server)) $merged[$field] = $server[$field]; else unset($merged[$field]);
        }
    }
    /* `st=settled` is initially a client-authored payment annotation, but once the
       server has accepted it a stale browser may not reopen the expense or rewrite its
       evidence. Every lifecycle-terminal st is likewise server-owned here. */
    $serverSettled = strtolower(trim((string)($server['st'] ?? ''))) === 'settled';
    $incomingSettled = strtolower(trim((string)($incoming['st'] ?? ''))) === 'settled';
    if ($serverSettled) {
        foreach (['st','settleDoc','settledBy','settledT','settleISO','payHow','acctTx'] as $field) {
            if (array_key_exists($field, $server)) $merged[$field] = $server[$field]; else unset($merged[$field]);
        }
    } elseif (sync_is_terminal_recurring_row($server)) {
        if (array_key_exists('st', $server)) $merged['st'] = $server['st']; else unset($merged['st']);
    } elseif (sync_is_terminal_recurring_row($incoming)) {
        if (array_key_exists('st', $server)) $merged['st'] = $server['st']; else unset($merged['st']);
    }
    /* Evidence is append-only for every financial row, not only settled rows. */
    $merged = sync_merge_finance_files($server, $incoming, $merged);
    /* Legacy recurring rows need a server-issued row identity. Simply stripping a
       browser backfill would make opexEnsureRowIds generate/push a fresh random ID on
       every render. The server index only disambiguates truly duplicate legacy rows;
       once written, this value is preserved as ordinary server-owned identity. */
    if ($key === 'ptf_crm_opex') {
        if (trim((string)($merged['_opexRowId'] ?? '')) === '') {
            $seed = trim((string)($server['recurringKey'] ?? '')) . '|' . trim((string)($server['cd'] ?? '')) . '|' . (int)$serverIndex;
            $merged['_opexRowId'] = 'OPXR-SRV-' . strtoupper(substr(hash('sha256', $seed), 0, 24));
        }
        /* Marks even a preserved legacy row ID as an identity accepted by the server.
           The projection merger may alias an uncommitted browser ID once, but must not
           collapse two accepted duplicate rows that share recurringKey. */
        $merged['serverOwnedIdentity'] = true;
    }
    return $merged;
}
function sync_merge_protected_finance_snapshot($key, $incomingJson, $serverJson) {
    $incoming = json_decode((string)$incomingJson, true); $server = json_decode((string)$serverJson, true);
    if (!is_array($incoming) || !is_array($server)) return null;
    /* Start from server so omission is never a deletion instruction. */
    $out = array_values($server); $aliases = [];
    foreach ($out as $index => $row) {
        if (sync_is_recurring_owned($key, $row)) $out[$index] = sync_merge_server_owned_recurring_row($key, $row, $row, $index);
        foreach (sync_recurring_aliases($key, $out[$index]) as $alias) {
            if (!isset($aliases[$alias])) $aliases[$alias] = [];
            $aliases[$alias][] = (int)$index;
        }
    }
    foreach ($incoming as $row) {
        if (!is_array($row)) continue;
        $at = -1;
        $physical = sync_protected_identity_index($key, $row);
        /* A supplied physical identity is authoritative for matching. A different
           cd/row ID must create a separate physical row, never collapse into a sibling
           solely because recurringKey is shared. */
        foreach ($physical as $alias) {
            if (isset($aliases[$alias]) && count($aliases[$alias]) === 1) {
                $at = (int)$aliases[$alias][0];
                break;
            }
        }
        /* Only truly legacy rows without a physical identity may use recurringKey,
           and an ambiguous recurringKey is fail-closed (the signature then returns a
           conflict to the client rather than choosing a row). */
        if ($at < 0 && !$physical) {
            foreach (sync_recurring_aliases($key, $row) as $alias) {
                if (strpos($alias, 'recurringKey:') !== 0) continue;
                if (isset($aliases[$alias]) && count($aliases[$alias]) === 1) {
                    $at = (int)$aliases[$alias][0];
                    break;
                }
            }
        }
        if ($at < 0) {
            /* A new recurring identity must originate from the locked command path;
               manual/non-recurring rows with a stable cd remain appendable. */
            if (sync_is_recurring_owned($key, $row)) continue;
            $out[] = $row; $at = count($out) - 1;
        } elseif (sync_is_recurring_owned($key, $out[$at]) || sync_is_recurring_owned($key, $row)) {
            $out[$at] = sync_merge_server_owned_recurring_row($key, $out[$at], $row, $at);
        } else {
            $out[$at] = sync_merge_finance_files($out[$at], $row, array_replace($out[$at], $row));
        }
        foreach (sync_recurring_aliases($key, $out[$at]) as $alias) {
            if (!isset($aliases[$alias])) $aliases[$alias] = [];
            if (!in_array($at, $aliases[$alias], true)) $aliases[$alias][] = $at;
        }
    }
    return json_encode(array_values($out), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}
function sync_normalize_for_compare($value) {
    if (!is_array($value)) return $value;
    $isList = array_keys($value) === range(0, count($value) - 1);
    if ($isList) { $out=[]; foreach($value as $item)$out[]=sync_normalize_for_compare($item); return $out; }
    ksort($value); foreach($value as $key=>$item)$value[$key]=sync_normalize_for_compare($item); return $value;
}
function sync_finance_snapshot_signature($json) {
    $rows=json_decode((string)$json,true);if(!is_array($rows))return '';$encoded=[];
    /* Top-level row order is a presentation choice; nested arrays (e.g. files) retain
       order. This avoids a permanent conflict loop when two browsers sort OPEX rows. */
    foreach($rows as $row)$encoded[]=json_encode(sync_normalize_for_compare($row),JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
    sort($encoded,SORT_STRING);return hash('sha256',json_encode($encoded,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES));
}

function sync_decode_archive($json) {
    /* v34.39.78 (ARCHIVE-DECODE-MEMO): در یک درخواست، همین رشتهٔ آرشیو ده‌ها بار
       (یک بار به‌ازای هر کلید در data_pull/data_push) decode می‌شد؛ روی دیتاست
       سنگین این تنها هزینهٔ CPU قابل‌توجه سرور بود و پاسخ را به مرز تایم‌اوت
       می‌برد. کش فقط در طول همان درخواست است (کلید = هش رشته) و هیچ‌گاه از
       دادهٔ تغییرکرده استفاده نمی‌کند. */
    static $memo = [];
    $raw = (string)$json;
    if ($raw === '') return [];
    $sig = 'h' . strlen($raw) . ':' . md5($raw);
    if (array_key_exists($sig, $memo)) return $memo[$sig];
    $a = json_decode($raw, true);
    $memo[$sig] = is_array($a) ? $a : [];
    if (count($memo) > 8) { $memo = [$sig => $memo[$sig]]; } /* سقف حافظهٔ درخواست */
    return $memo[$sig];
}
/* ═══ v34.37.0 (TOMBSTONE-SCOPE — RCA «مشتری تازه پاک می‌شود») ═══
   سه ضعف سنگ‌قبرها که با هم یک باگ P0 از دست رفتن داده می‌ساختند:
   ① سنگ‌قبر تاریخ نداشت ⇒ رکوردی که «بعد از» حذف ساخته شده بود هم قربانی می‌شد.
      چون مولد کد کلاینت پس از حذفِ آخرین مشتری همان cd را دوباره صادر می‌کند،
      مشتری کاملاً جدید در اولین data_push/data_pull پاک می‌شد.
   ② aliases با strpos روی کل JSON ردیف تطبیق می‌خورد ⇒ هر رکورد بی‌ربطی که آن کد
      را در توضیحاتش ذکر کرده بود هم پاک می‌شد.
   ③ تفکیکی بین «سنگ‌قبر یک رکورد» (entity_delete/packinglist — دارای collection)
      و «پاک‌سازی کل گراف پروژه» (sd_archive_purge_plan_data — بدون collection)
      نبود؛ در حالی که تطبیق زیررشته‌ای فقط برای دومی معنا دارد.
   قرارداد جدید — فقط و فقط رکوردی نجات پیدا می‌کند که «اثبات‌پذیر» تازه‌تر باشد:
   اگر تاریخ سنگ‌قبر یا تاریخ ساخت رکورد ناخوانا باشد، رفتار دقیقاً مثل قبل است. */
function sync_tombstone_epoch($d) {
    if (!is_array($d)) return 0;
    foreach (['deletedAt','purgedAt','iso','at','ts'] as $f) {
        $v = trim((string)($d[$f] ?? ''));
        if ($v !== '' && preg_match('/^\d{4}-\d{2}-\d{2}[T ]/', $v)) { $t = strtotime($v); if ($t) return (int)$t; }
    }
    return 0;
}
function sync_row_created_epoch($r) {
    if (!is_array($r)) return 0;
    foreach (['createdAt','createdAtISO','crAtISO','createdISO','iso'] as $f) {
        $v = trim((string)($r[$f] ?? ''));
        if ($v !== '' && preg_match('/^\d{4}-\d{2}-\d{2}[T ]/', $v)) { $t = strtotime($v); if ($t) return (int)$t; }
    }
    return 0;
}
/* true = این سنگ‌قبر حق حذف این ردیف را دارد. */
function sync_tombstone_outranks_row($tombEpoch, $row) {
    if ($tombEpoch <= 0) return true;                 /* سنگ‌قبر قدیمی بدون تاریخ → رفتار قبلی */
    $rowEpoch = sync_row_created_epoch($row);
    if ($rowEpoch <= 0) return true;                  /* ردیف بدون تاریخ ساخت → رفتار قبلی */
    return $rowEpoch <= $tombEpoch;                   /* فقط ردیفِ اثبات‌پذیر تازه‌تر نجات می‌یابد */
}
/* ثبت یک شناسه در نقشهٔ سنگ‌قبرها: ۰ (تاریخ‌ناشناس) همیشه می‌چربد؛ وگرنه تازه‌ترین تاریخ. */
function sync_tombstone_mark(array &$ids, $id, $epoch) {
    $id = trim((string)$id);
    if ($id === '') return;
    $epoch = (int)$epoch;
    if (!array_key_exists($id, $ids)) { $ids[$id] = $epoch; return; }
    if ($ids[$id] === 0 || $epoch === 0) { $ids[$id] = 0; return; }
    if ($epoch > $ids[$id]) $ids[$id] = $epoch;
}
function sync_apply_tombstones($key, $json, $serverArchiveJson = '', $incomingArchiveJson = '') {
    if ($key === 'ptf_crm_deleted_archive') {
        /* v34.39.22 (RESTORE-TOMBSTONE-REKILL — هم‌راستا با قرارداد v34.37.0 ③): alias-strip
           فقط برای «پاک‌سازی گراف کل پروژه» (archive_purge بدون collection)؛ خودِ سنگ‌قبرها +
           ردیف‌های restored: + recycle هرگز قربانی strpos زیررشته‌ای نمی‌شوند. پیش از این
           alias سنگ‌قبرهای تک‌رکوردی (entity_delete بایگانی) هم جمع می‌شد و ردیف‌های
           خنثی‌شده/بازیافتیِ حاوی کد پرونده در همان push می‌سوختند — ریشهٔ «پرونده پس از به
           جریان افتادن، بعد از مدتی کامل پاک می‌شد» (پیشنهاد بدون پرونده + حذف بی‌اثر). */
        $purgeAliases=[];foreach(array_merge(sync_decode_archive($serverArchiveJson),sync_decode_archive($incomingArchiveJson))as $d)if(is_array($d)&&strtolower((string)($d['kind']??''))==='archive_purge'&&(trim((string)($d['collection']??''))===''))foreach(($d['aliases']??[])as $alias){$alias=trim((string)$alias);if(strlen($alias)>=6)$purgeAliases[$alias]=true;}
        if(!$purgeAliases)return$json;$rows=sync_decode_archive($json);$out=[];foreach($rows as $row){if(!is_array($row))continue;$rkind=strtolower((string)($row['kind']??''));if($rkind==='archive_purge'){$out[]=$row;continue;}if(strpos($rkind,'restored:')===0){$out[]=$row;continue;}if($rkind==='recycle'){$out[]=$row;continue;}$encoded=json_encode($row,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);$purged=false;foreach($purgeAliases as $alias=>$_)if(strpos((string)$encoded,(string)$alias)!==false){$purged=true;break;}if(!$purged)$out[]=$row;}return json_encode(array_values($out),JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
    }
    $kinds = sync_tombstone_kinds_for_key($key);
    $kindSet = array_fill_keys(array_map('strtolower', $kinds), true);
    /* $ids[id] = تازه‌ترین epoch سنگ‌قبرِ آن شناسه (۰ = تاریخ‌ناشناس ⇒ رفتار قبلی) */
    $ids = []; $purgeAliases = [];
    foreach (array_merge(sync_decode_archive($serverArchiveJson), sync_decode_archive($incomingArchiveJson)) as $d) {
        if (!is_array($d)) continue;
        $kind = strtolower((string)($d['kind'] ?? ''));
        $tombEpoch = sync_tombstone_epoch($d);
        if ($kind === 'archive_purge' && is_array($d['identities'][$key] ?? null)) {
            foreach ($d['identities'][$key] as $purgedId) sync_tombstone_mark($ids, $purgedId, $tombEpoch);
            /* v34.37.0 (③): تطبیق زیررشته‌ای alias فقط برای پاک‌سازی گرافِ کل پروژه
               معنا دارد (سنگ‌قبر بدون فیلد collection). سنگ‌قبرِ «یک رکورد» — که
               entity_delete و حذف پکینگ‌لیست می‌سازند و collection دارد — نباید هیچ
               ردیف دیگری را صرفاً به‌خاطر ذکر شدن آن کد در متنش پاک کند. */
            if (trim((string)($d['collection'] ?? '')) === '' && is_array($d['aliases'] ?? null)) {
                foreach ($d['aliases'] as $alias) {
                    $alias = trim((string)$alias);
                    if (strlen($alias) >= 6) sync_tombstone_mark($purgeAliases, $alias, $tombEpoch);
                }
            }
        }
        if (!isset($kindSet[$kind])) continue;
        sync_tombstone_mark($ids, (string)($d['id'] ?? $d['no'] ?? $d['cd'] ?? ''), $tombEpoch);
    }
    if (!$ids && !$purgeAliases) return $json;
    $arr = json_decode((string)$json, true);
    if (!is_array($arr)) return $json;
    if ($key === 'ptf_crm_supplier_finance' && (isset($arr['invoices']) || isset($arr['payments']) || isset($arr['schema']))) {
        foreach(['invoices','payments','adjustments']as $bucket){if(!is_array($arr[$bucket]??null))continue;$arr[$bucket]=array_values(array_filter($arr[$bucket],function($r)use($ids){if(!is_array($r))return true;$id=trim((string)($r['cd']??$r['_id']??''));return$id===''||!isset($ids[$id])||!sync_tombstone_outranks_row((int)$ids[$id],$r);}));}
        foreach($arr['payments']??[]as &$payment)if(is_array($payment)&&is_array($payment['allocations']??null))$payment['allocations']=array_values(array_filter($payment['allocations'],function($a)use($ids){return!is_array($a)||!isset($ids[trim((string)($a['invoiceCd']??''))]);}));unset($payment);
        return json_encode($arr,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
    }
    $out = [];
    foreach ($arr as $r) {
        $id = sync_record_id_for_key($key, $r);
        $purged = ($id !== '' && isset($ids[$id]) && sync_tombstone_outranks_row((int)$ids[$id], $r));
        if (!$purged && $purgeAliases && is_array($r)) {
            /* v34.37.0 (②): تطبیق زیررشته‌ای فقط برای «پاک‌سازی گراف کل پروژه» باقی می‌ماند
               (سنگ‌قبر بدون collection) — آنجا هدف صراحتاً حذف هر رکوردِ وابسته است، حتی
               روی دستگاهی که سرور هرگز ندیده. سنگ‌قبر تک‌رکوردی اصلاً به اینجا نمی‌رسد
               (aliasهایش بالاتر جمع نشده‌اند)، پس دیگر مشتریِ بی‌ربطی که فقط کد را در
               توضیحاتش ذکر کرده قربانی نمی‌شود. گاردِ تاریخ روی این مسیر هم اعمال است. */
            $encoded = json_encode($r, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            foreach ($purgeAliases as $alias => $aliasEpoch) {
                if (strpos((string)$encoded, (string)$alias) !== false && sync_tombstone_outranks_row((int)$aliasEpoch, $r)) { $purged = true; break; }
            }
        }
        if (!$purged) $out[] = $r;
    }
    return json_encode(array_values($out), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

// v30.1 FIN-WF-001 کامل: توکن اجباری برای تمام مالی
$auth_token = auth_get_header_token();
$auth_info = $auth_token ? auth_verify_token($auth_token) : false;
// برای actions مالی، توکن الزامی
$FINANCIAL_ACTIONS = ['data_push','data_pull','get_finance','save_finance','save_user','del_user','get_buyquotes','set_status','auth_login'];
// v31.2 FIN-WF-001 کامل: برای تمام data_push/pull و مالی، توکن الزامی و role فقط از توکن
if(in_array($action, ['data_push','data_pull']) || (isset($SENSITIVE[$action]) && $SENSITIVE[$action] !== 'none')){
    if(!$auth_info){
        http_response_code(401);
        echo json_encode(['ok'=>false,'error'=>'token required - please login again (v31.2 FIN-WF-001 complete)','needLogin'=>true], JSON_UNESCAPED_UNICODE);
        exit;
    }
    // server authoritative role - X-CRM-Role header نادیده گرفته می‌شود
    if(isset($auth_info['role'])){
        $client_role = $auth_info['role'];
    }
} else {
    if($auth_token && !$auth_info){
        http_response_code(401);
        echo json_encode(['ok'=>false,'error'=>'invalid token - please login again']);
        exit;
    }
    if($auth_info && isset($auth_info['role'])){
        $client_role = $auth_info['role'];
    }
}
if (isset($SENSITIVE[$action])) { role_guard($SENSITIVE[$action]); }


// US-145 AC2: لاگ به پوشه محافظت‌شده منتقل شد (قبلاً crm/api_log.txt در webroot افشا می‌شد)
$log_dir = __DIR__ . '/../crm/data';
if (!is_dir($log_dir)) { mkdir($log_dir, 0755, true); file_put_contents($log_dir . '/.htaccess', "Deny from all\n"); }
$log_file = $log_dir . '/api_log.txt';
// حذف فایل لاگ قدیمیِ افشاشده در صورت وجود
$old_log = __DIR__ . '/../crm/api_log.txt';
if (file_exists($old_log)) @unlink($old_log);
/* پول/rev هر چند ثانیه تکرار می‌شود — خواندن+بازنویسی کل لاگ روی هر درخواست، خودِ بار را سنگین می‌کرد. */
$SKIP_API_LOG = ['data_pull', 'data_rev', 'data_manifest', 'data_chunk', 'get_events', 'sms_status', 'role_verify']; /* v34.38.11: chunkهای اتمیک پرتکرارند و نباید لاگ را بچرخانند */
if (!in_array($action, $SKIP_API_LOG, true)) {
    $log_entry = date('Y-m-d H:i:s') . " | " . ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . " | $action\n";
    @file_put_contents($log_file, $log_entry, FILE_APPEND | LOCK_EX);
    clearstatcache(true, $log_file);
    if (@filesize($log_file) > 12000) {
        $tail = @file_get_contents($log_file, false, null, -6000);
        if ($tail !== false) @file_put_contents($log_file, $tail, LOCK_EX);
    }
}

// Data file paths (JSON-based storage)
$data_dir = __DIR__ . '/../crm/data';
if (!is_dir($data_dir)) {
    mkdir($data_dir, 0755, true);
    file_put_contents($data_dir . '/.htaccess', "Deny from all\n");
}

/* ===== DB-MIG-001 (فاز A — v33.17.0): لایهٔ MySQL (اختیاری) =====
   وقتی db-lib.php موجود باشد و پیکربندی کامل شده باشد:
   - حالت dual (دورهٔ مهاجرت): نوشتن هم در فایل و هم در دیتابیس (خطای دیتابیس هرگز مسیر فایل را نمی‌شکند).
   - حالت mysql (پس از سوییچ نهایی): خواندن از دیتابیس (منبع حقیقت) با fallback به فایل. */
require_once __DIR__ . '/db-lib.php';
require_once __DIR__ . '/contact-merge-lib.php'; /* v34.39.30 (CONTACT-ROOTS R7): semantics مشترک اتحاد فیلدهای تماس */
require_once __DIR__ . '/rfq-notify-lib.php'; /* RFQ events after a successful server write, not browser refresh */

function load_data($key) {
    global $data_dir;
    /* در حالت mysql ابتدا از دیتابیس (منبع حقیقت) — v33.22.3 (P1-ATTACH-STALE-DB):
       با گارد تازگی؛ اگر ردیف DB کهنه‌تر از فایل باشد، فایل سرو و ردیف خودترمیم می‌شود. */
    if (ptf_db_mode() === 'mysql') {
        $v = ptf_db_read_fresh($key, "$data_dir/$key.json");
        if ($v !== null) {
            $d = json_decode($v, true);
            if (is_array($d)) return $d;
        }
    }
    $file = "$data_dir/$key.json";
    if (!file_exists($file)) return [];
    $data = file_get_contents($file);
    return json_decode($data, true) ?: [];
}

function save_data($key, $data) {
    global $data_dir, $action, $auth_info;
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    if ($json === false) return false;
    /* Keep the existing non-RFQ storage contract. */
    $file = "$data_dir/$key.json";
    if ($key !== 'rfqs') {
        $written = file_put_contents($file, $json, LOCK_EX);
        ptf_db_write($key, $json);
        return $written !== false;
    }
    /* Compare the actual previous site record under a write lock, not a browser
       snapshot. Repeating set_status/refresh must not create a second notice. */
    $lock = @fopen($file . '.lock', 'c+');
    if (!$lock || !flock($lock, LOCK_EX)) { if (is_resource($lock)) fclose($lock); return false; }
    try {
        $before = load_data($key);
        if (file_put_contents($file, $json, LOCK_EX) === false) return false;
        ptf_db_write($key, $json);
        if (is_array($data) && ptf_rfq_notify_enabled() && in_array($action, ['add_rfq_site','add_rfq','update_rfq','set_status'], true)) {
            /* v34.39.59 (BOT-MSG-P0-2 — «منبع/انجام‌دهندهٔ غلط در پیام»): پیش از این
               منبع همیشه «سایت» و انجام‌دهنده username خامِ توکن بود، حتی وقتی کاربر
               CRM از کانبان/دراپ‌داون/صف تایید وضعیت را عوض می‌کرد (set_status فقط با
               توکن معتبر اجرا می‌شود ⇒ هرگز «فرم سایت» نیست).
               ① منبع از وجود نشست تعیین می‌شود، نه از ثابت.
               ② انجام‌دهنده با «نام نمایشی» همان کاربر از فهرست کاربران سرور.
               ③ set_status برای RFQ آینهٔ رهگیری سایت است (نوشتن مرجع همان
                  entity_upsert/data_push است) ⇒ کانال mirror تا صف دو پیام نسازد. */
            $notifySource = $auth_info ? 'crm' : 'site';
            static $notifyUsersCache = null;
            if ($auth_info && $notifyUsersCache === null) $notifyUsersCache = load_all_crm_users_sources();
            $notifyActor = $auth_info
                ? ptf_rfq_notify_resolve_actor((string)($auth_info['user'] ?? ''), is_array($notifyUsersCache) ? $notifyUsersCache : [])
                : 'سایت';
            if ($notifyActor === '') $notifyActor = 'سایت';
            $notifyChannel = ($key === 'rfqs' && $action === 'set_status') ? 'mirror' : 'canonical';
            $events = ptf_rfq_notify_events($before, $data, $notifySource, $notifyActor,
                'site-write:' . bin2hex(random_bytes(16)), true, $notifyChannel);
            ptf_rfq_notify_enqueue($events);
        }
        return true;
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}

/* ===== v33.22.0 (P1-MySQL-WIRE — سیم‌کشی مسیر سینک به MySQL همان هاست) =====
   حالت‌ها (mode در ptf-db-config.php — ساختهٔ migrate.php):
     off   → فقط فایل؛ رفتار دقیقاً مثل امروز (حالت پیش‌فرض بدون دیتابیس/کانفیگ)
     dual  → فایل منبع خواندن + آینهٔ نوشتن MySQL (دورهٔ مهاجرت؛ خطای MySQL بی‌صدا)
     mysql → MySQL منبع حقیقت خواندن (با fallback به فایل) + نوشتن همزمان فایل (بکاپ گرم؛
             شکست نوشتن DB به فراخوان گزارش می‌شود تا کلاینت صف را نگه دارد و retry کند —
             وگرنه rev افزایش می‌یافت ولی pull مقدار کهنه می‌خواند)
   توجه: دفتر rev (meta.json) در هر سه حالت دست‌نخورده باقی می‌ماند (کوچک و سبک).
   مهم: این دو تابع باید top-level باشند (داخل switch تعریف شرطی می‌شود و در caseها
   undefined است) — کنار load_data/save_data نگهداری می‌شوند. */
/* ═══ v34.8.46 (R6/T7-ب — LOGIN-2FA + SESSIONS): ورود دومرحله‌ای پیامکی نقش‌های مالی و مدیریت نشست‌ها ═══ */
function twofa_store_file() { global $data_dir; return $data_dir . '/auth_2fa.json'; }
function twofa_store_load() { $f = twofa_store_file(); return is_file($f) ? (json_decode((string)@file_get_contents($f), true) ?: []) : []; }
function twofa_store_save($st) {
    $f = twofa_store_file();
    $tmp = $f . '.tmp.' . bin2hex(random_bytes(4));
    if (@file_put_contents($tmp, json_encode($st), LOCK_EX) !== false) @rename($tmp, $f);
}
function twofa_log($event, $user, $detail = '') {
    /* ۸۰ رویداد آخر — مبنای پایش «چند بار fail-open شد» توسط ادمین */
    global $data_dir;
    $f = $data_dir . '/auth_2fa_log.json';
    $log = is_file($f) ? (json_decode((string)@file_get_contents($f), true) ?: []) : [];
    $log[] = ['at' => date('Y-m-d H:i:s'), 'event' => (string)$event, 'user' => (string)$user, 'detail' => (string)$detail, 'ip' => (string)($_SERVER['REMOTE_ADDR'] ?? '')];
    if (count($log) > 80) $log = array_slice($log, -80);
    $tmp = $f . '.tmp.' . bin2hex(random_bytes(4));
    if (@file_put_contents($tmp, json_encode($log, JSON_UNESCAPED_UNICODE), LOCK_EX) !== false) @rename($tmp, $f);
}
function twofa_cfg() {
    $s = load_data('settings');
    $roles = ['accountant']; /* پیش‌فرض T7: نقش مالی متمرکز */
    if (is_array($s['twofa_roles'] ?? null)) {
        $r = [];
        foreach ($s['twofa_roles'] as $x) { $x = normalize_role((string)$x, (string)$x); if ($x !== '') $r[] = $x; }
        if ($r) $roles = array_values(array_unique($r));
    }
    /* v34.8.49 (درخواست مالک ۱۴۰۵/۶/۷): پیامک ورود دومرحله‌ای به‌صورت پیش‌فرض خاموش است —
       فقط با settings.twofa_enabled=true (از پنل تنظیمات) روشن می‌شود. */
    return ['enabled' => ($s['twofa_enabled'] ?? false) === true, 'roles' => $roles, 'strict' => !empty($s['twofa_required'])];
}
function twofa_user_mobile($found) {
    $m = preg_replace('/\D/', '', (string)($found['mobile'] ?? ''));
    return preg_match('/^09\d{9}$/', $m) ? $m : '';
}

/* پاسخ JSON بزرگ (data_pull) را در صورت پشتیبانی مرورگر gzip می‌کنیم — بدون تعویض هاست حجم روی سیم کم می‌شود. */
function ptf_echo_json($payload, $flags = 0) {
    $raw = is_string($payload) ? $payload : json_encode($payload, $flags | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($raw === false) { echo '{"ok":false,"error":"json"}'; return; }
    if (!headers_sent()) {
        $ae = (string)($_SERVER['HTTP_ACCEPT_ENCODING'] ?? '');
        $zlibOn = filter_var(ini_get('zlib.output_compression'), FILTER_VALIDATE_BOOLEAN);
        if (!$zlibOn && strlen($raw) > 2048 && function_exists('gzencode') && stripos($ae, 'gzip') !== false) {
            header('Content-Encoding: gzip');
            header('Vary: Accept-Encoding');
            echo gzencode($raw, 5);
            return;
        }
    }
    echo $raw;
}

function sync_key_read($sdir, $k) {
    $f = $sdir . '/' . $k . '.json';
    /* v33.22.3 (P1-ATTACH-STALE-DB): گارد تازگی — در mode=mysql اگر ردیف DB کهنه‌تر از فایل
       باشد (ماندهٔ مهاجرت ناقص/ردشده)، فایل تازه سرو و ردیف همان‌جا خودترمیم می‌شود؛
       در نتیجه خواندن سینک هرگز از فایل عقب‌تر نمی‌ماند. */
    $v = ptf_db_read_fresh($k, $f);
    if ($v !== null) return $v;
    return file_exists($f) ? file_get_contents($f) : null;
}
/* v34.38.10 (SYNC-SNAPSHOT-INTEGRITY): آمار payload قبل از انتشار به کلاینت.
   کلاینت با این قرارداد می‌تواند پاسخ ناقص/بریده یا projection نامعتبر را قبل از
   هر write رد کند؛ «نبودن یک کلید در delta» هرگز با آرایهٔ خالی اشتباه نمی‌شود. */
function sync_payload_stats($json, $wantCanonical = true) {
    $raw = (string)$json;
    $value = json_decode($raw, true);
    $kind = 'invalid'; $count = null;
    if (json_last_error() === JSON_ERROR_NONE) {
        if (is_array($value)) {
            $isList = ($value === []) || array_keys($value) === range(0, count($value) - 1);
            $kind = $isList ? 'array' : 'object';
            /* v34.39.78 (STATS-OBJECT-01): json_decode('{}', true) === []، پس رکورد
               «آرایهٔ {}» به‌اشتباه kind=array/0 گزارش می‌شد و عیب‌یابی «کلید {}»
               را از «آرایهٔ خالی سالم» جدا نمی‌کرد. شکل اصلی از متن مشخص است. */
            $trimmed = ltrim($raw);
            if ($kind === 'array' && $count === 0 && isset($trimmed[0]) && $trimmed[0] === '{') $kind = 'object';
            $count = count($value);
        } elseif (is_object($value)) {
            $kind = 'object'; $count = count((array)$value);
        } else {
            $kind = gettype($value);
        }
    }
    /* v34.38.11: بازتولید canonical گران است (decode+encode کل payload). فقط جایی
       محاسبه می‌شود که واقعاً منتشر می‌شود؛ chunkها آن را لازم ندارند و نباید در هر
       رفت‌وبرگشت کل مجموعه را دوباره کدگذاری کنند. */
    $canonical = (!$wantCanonical || $kind === 'invalid') ? null : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return [
        'kind' => $kind,
        'count' => $count,
        'bytes' => strlen($raw),
        'sha256' => hash('sha256', $raw),
        'canonical' => ($canonical === false) ? null : $canonical,
        'canonicalSha256' => $canonical === false || $canonical === null ? null : hash('sha256', $canonical)
    ];
}
function sync_snapshot_checksum($payloads) {
    $parts = [];
    foreach ((array)$payloads as $k => $v) $parts[(string)$k] = (string)$v;
    ksort($parts, SORT_STRING);
    $raw = '';
    foreach ($parts as $k => $v) $raw .= $k . "\\0" . $v . "\\0";
    return hash('sha256', $raw);
}
function sync_key_write($sdir, $k, $v, $rev = 0) {
    /* فایل همیشه نوشته می‌شود (بکاپ گرم + مسیر rollback — طبق وعدهٔ راهنمای مهاجرت) */
    $okFile = file_put_contents($sdir . '/' . $k . '.json', $v, LOCK_EX) !== false;
    $mode = ptf_db_mode();
    if ($mode === 'dual' || $mode === 'mysql') {
        $okDb = ptf_db_write_rev($k, $v, $rev);
        if ($mode === 'mysql' && !$okDb) return false;
    }
    return $okFile;
}

/* Counts are derived from the actual backup payload, never trusted from a client. */
function ptf_backup_counts($data) {
    $counts = [];
    if (!is_array($data)) return $counts;
    foreach ($data as $key => $value) {
        $decoded = is_array($value) ? $value : json_decode((string)$value, true);
        $counts[$key] = is_array($decoded) ? count($decoded) : 1;
    }
    return $counts;
}

/* ===== v33.16.0 (فاز ۲ بکاپ): چرخش بک‌آپ مشترک (سپر shrink + چرخش + آروان) =====
   هم برای بک‌آپ کامل (save_backup) و هم برای بک‌آپ دلتا (save_backup_delta) استفاده می‌شود. */
function ptf_rotate_backup($bdir, $raw, $j) {
    if (is_array($j['data'] ?? null)) {
        $j['counts'] = ptf_backup_counts($j['data']);
        $normalized = json_encode($j, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (is_string($normalized)) $raw = $normalized;
    }
    $canGz = function_exists('gzencode');
    $blob = $canGz ? gzencode($raw, 6) : $raw;
    $ext  = $canGz ? '.json.gz' : '.json';
    /* v15.0 (US-384 — سپر بک‌آپ): اگر شمار رکوردهای کلیدهای حیاتی نسبت به بک‌آپ موجود
       >۵۰٪ افت کرده باشد، نسخه جدید «قرنطینه» می‌شود و چرخشی‌ها دست نمی‌خورند. */
    /* The shrink safeguard is server-authoritative. A backup writer must not be
       able to disable it by adding allow_shrink to the request payload. */
    $allow_shrink = false;
    $suspect = [];
    if (!$allow_shrink) {
        $exF = null;
        foreach (['/hourly-latest.json.gz', '/hourly-latest.json'] as $cand) { if (file_exists($bdir . $cand)) { $exF = $bdir . $cand; break; } }
        if ($exF) {
            $exRaw = (substr($exF, -3) === '.gz' && function_exists('gzdecode')) ? @gzdecode(@file_get_contents($exF)) : @file_get_contents($exF);
            $ex = $exRaw ? json_decode($exRaw, true) : null;
            if (!is_array($ex) || !is_array($ex['data'] ?? null)) {
                /* An unreadable previous snapshot is not a reason to overwrite
                   the only copy. Quarantine the new candidate for inspection. */
                $suspect[] = 'previous_backup_invalid';
            } else {
                /* Recalculate both sides from stored data; forged counts cannot hide a drop. */
                $exC = ptf_backup_counts($ex['data']);
                $newC = ptf_backup_counts($j['data'] ?? []);
                /* v34.38.12: فهرست دستیِ ۸ کلیدی، ptf_crm_rfqsmart را نمی‌پایید و افت ۶۸→۱
                   بدون قرنطینه در همهٔ بک‌آپ‌های چرخشی نشست. حالا هر مجموعه‌ای که در بک‌آپ
                   قبلی شمارش دارد پایش می‌شود (کلیدهای جدید خودکار پوشش داده می‌شوند). */
                $guardKeys = [];
                foreach (array_keys($exC) as $gk) if (is_string($gk) && strpos($gk, 'ptf_crm_') === 0) $guardKeys[$gk] = true;
                foreach (['ptf_crm_customers','ptf_crm_rfqs','ptf_crm_offers','ptf_crm_suppliers','ptf_crm_products','ptf_crm_invoices','ptf_crm_deals','ptf_crm_projects'] as $gk) $guardKeys[$gk] = true;
                foreach (array_keys($guardKeys) as $gk) {
                    $pv = (int)($exC[$gk] ?? 0); $nv = (int)($newC[$gk] ?? 0);
                    if ($pv >= 4 && $nv < $pv / 2) $suspect[] = $gk;
                }
            }
        }
    }
    if ($suspect) {
        file_put_contents($bdir . '/suspect-' . date('Y-m-d-His') . $ext, $blob, LOCK_EX);
        $sfiles = array_merge(glob($bdir . '/suspect-*.json') ?: [], glob($bdir . '/suspect-*.json.gz') ?: []);
        if (count($sfiles) > 3) { sort($sfiles); foreach (array_slice($sfiles, 0, count($sfiles) - 3) as $f) @unlink($f); }
        return ['ok' => true, 'mode' => 'quarantined', 'suspect' => $suspect, 't' => date('Y-m-d H:i:s')];
    }
    // ساعتی: همیشه جایگزین
    file_put_contents($bdir . '/hourly-latest' . $ext, $blob, LOCK_EX);
    if ($canGz) @unlink($bdir . '/hourly-latest.json');
    // روزانه: یک فایل per روز، فقط ۳ روز اخیر
    file_put_contents($bdir . '/daily-' . date('Y-m-d') . $ext, $blob, LOCK_EX);
    $files = array_merge(glob($bdir . '/daily-*.json') ?: [], glob($bdir . '/daily-*.json.gz') ?: []);
    if ($files && count($files) > 3) { sort($files); foreach (array_slice($files, 0, count($files) - 3) as $f) @unlink($f); }
    // هفتگی: فقط اگر هفته عوض شده
    $wk = $bdir . '/weekly-latest' . $ext;
    if (!file_exists($wk) || date('oW', filemtime($wk)) !== date('oW')) file_put_contents($wk, $blob, LOCK_EX);
    // ماهانه: فقط اول هر ماه
    $mo = $bdir . '/monthly-latest' . $ext;
    $isNewMonth = !file_exists($mo) || date('Y-m', filemtime($mo)) !== date('Y-m');
    if ($isNewMonth) file_put_contents($mo, $blob, LOCK_EX);
    // آپلود ابری با کلید ثابت + هرس
    /* Upload directly with the server-side S3 credentials. Calling storage.php
       over HTTP would require a user token and a Host-derived URL; neither is
       safe or reliable for a scheduled/server-to-server backup job. */
    $arvan = 'local-only';
    $cloud = ['configured' => false, 'ok' => true, 'uploads' => [], 'prune' => ['ok' => true, 'deleted' => 0, 'failed' => 0]];
    $cloudConfigured = (bool)ptf_storage_normalize_cfg(ptf_storage_load_cfg());
    $cloud['configured'] = $cloudConfigured;
    $latestName = 'crm-backup-latest' . $ext;
    $monthlyName = 'crm-backup-monthly' . $ext;
    if ($cloudConfigured) {
        $put = ptf_storage_put_string($blob, 'backups/' . $latestName);
        $cloud['uploads']['latest'] = ['ok' => !empty($put['ok']), 'http' => (int)($put['code'] ?? $put['http'] ?? 0), 'error' => $put['error'] ?? ''];
        if (!empty($put['ok'])) {
            $arvan = 'arvan';
            if ($isNewMonth) {
                $monthlyPut = ptf_storage_put_string($blob, 'backups/' . $monthlyName);
                $cloud['uploads']['monthly'] = ['ok' => !empty($monthlyPut['ok']), 'http' => (int)($monthlyPut['code'] ?? $monthlyPut['http'] ?? 0), 'error' => $monthlyPut['error'] ?? ''];
                /* Never delete the previous monthly object when its replacement
                   was not uploaded. Pruning is only safe after every required
                   upload has succeeded. */
                $cloud['ok'] = !empty($monthlyPut['ok']);
            }
            if (!empty($cloud['ok'])) {
                $list = ptf_storage_list_objects('backups/');
                if (empty($list['ok']) || !empty($list['truncated'])) {
                    $cloud['ok'] = false;
                    $cloud['prune']['ok'] = false;
                    $cloud['prune']['error'] = $list['error'] ?? 'فهرست فضای ابری ناقص است';
                } else {
                    $keep = ['backups/crm-backup-latest.json.gz', 'backups/crm-backup-monthly.json.gz',
                             'backups/crm-backup-latest.json', 'backups/crm-backup-monthly.json'];
                    foreach ($list['objects'] as $object) {
                        $key = (string)($object['key'] ?? '');
                        if (strpos($key, 'backups/') !== 0 || in_array($key, $keep, true)) continue;
                        $deleted = ptf_storage_delete_object($key);
                        if (!empty($deleted['ok'])) $cloud['prune']['deleted']++;
                        else {
                            $cloud['prune']['failed']++;
                            $cloud['prune']['ok'] = false;
                            $cloud['prune']['error'] = $deleted['error'] ?? ('حذف ' . $key . ' ناموفق بود');
                        }
                    }
                    $cloud['ok'] = empty($cloud['prune']['failed']);
                }
            }
        } else {
            $cloud['ok'] = false;
        }
    }
    $result = ['ok' => true, 'mode' => $arvan, 't' => date('Y-m-d H:i:s'), 'cloud' => $cloud];
    if ($cloudConfigured && empty($cloud['ok'])) {
        /* The local hourly/daily copies are already safely written. Do not
           report the requested server+cloud backup as successful, and do not
           mark delta keys as sent in the browser. */
        $result['ok'] = false;
        $result['error'] = 'بک‌آپ محلی ثبت شد، اما عملیات فضای ابری کامل نشد';
        if (!empty($cloud['prune']['error'])) $result['error'] .= '؛ ' . $cloud['prune']['error'];
        elseif (!empty($cloud['uploads']['monthly']['error'])) $result['error'] .= '؛ ' . $cloud['uploads']['monthly']['error'];
        elseif (!empty($cloud['uploads']['latest']['error'])) $result['error'] .= '؛ ' . $cloud['uploads']['latest']['error'];
        http_response_code(502);
    }
    return $result;
}

/* ═══ v34.39.79 (USER-DELETE-GHOST-001 — «کاربر حذف‌شده بازمی‌گردد») ═══
   گزارش کارفرما: «یک کاربر حسابدار تعریف کردیم، حذفش کردم، ولی هر بار ورود پیامی
   می‌آید که این کاربر همگام نیست و همین‌طور تکرار می‌شود».

   ریشهٔ اثبات‌شده: مرجع کاربران روی سرور «اتحاد سه مخزن» است
   (crm_users.json + users.json + sync/ptf_crm_users.json) و auth_login هم از همین
   اتحاد می‌خواند؛ ولی حذف کاربر (delUser2 → action=users_sync) فقط crm_users.json را
   بازنویسی می‌کرد. پس رکوردِ حذف‌شده در هر مخزن کهنه‌ای که مانده باشد برای همیشه
   زنده می‌ماند:
     ① users_get (اکشن عمومی، همان چیزی که صفحهٔ ورود صدا می‌زند) او را برمی‌گرداند،
     ② کلاینت طبق قرارداد «کاربران فقط-محلی حفظ شوند» او را در ptf_crm_users محلی
        دوباره می‌سازد،
     ③ seed خودکار همان فهرست را به users_sync برمی‌گرداند و چون آن رکوردِ واردشده
        passhash ندارد، سرور او را در dropped می‌گذارد ⇒ هر ورود یک پیام
        «کاربر بدون رمز قابل همگام‌سازی نبود» با همان نام، برای همیشه.
   (بدتر: اگر هشش در یکی از مخزن‌ها مانده باشد، آن کاربر حذف‌شده هنوز می‌تواند وارد شود.)

   رفع: «سنگ‌قبر» سروری. حذف‌شدن یک نام در users_sync ثبت می‌شود و از آن پس
   load_all_crm_users_sources (و در نتیجه users_get/auth_login/اعلان‌ها) آن نام را
   فیلتر می‌کند؛ seed دستگاهِ کهنه هم نمی‌تواند زنده‌اش کند. تعریف مجددِ آگاهانهٔ همان
   نام با پارامتر resurrect انجام می‌شود (فرم «تعریف کاربر» آن را می‌فرستد).
   سپر حذف انبوه: فهرست تهی یا حذف بیش از نیمی از کاربران (وقتی ≥۳ کاربر هست) رد
   می‌شود تا یک لیست ناقص/خراب همه را سنگ‌قبر نکند. 'admin' هرگز سنگ‌قبر نمی‌شود. */
function ptf_users_tombstones_file() {
    global $data_dir;
    return $data_dir . '/crm_users_tombstones.json';
}
function ptf_users_tombstones() {
    $out = [];
    $f = ptf_users_tombstones_file();
    if (is_file($f)) {
        $j = json_decode((string)file_get_contents($f), true);
        if (is_array($j)) {
            foreach ($j as $row) {
                $name = is_array($row) ? ($row['username'] ?? '') : $row;
                $name = strtolower(trim((string)$name));
                if ($name === '') continue;
                $out[$name] = is_array($row) ? $row : ['username' => $name];
            }
        }
    }
    return $out;
}
function ptf_users_tombstone_write(array $map) {
    $f = ptf_users_tombstones_file();
    $rows = [];
    foreach ($map as $name => $row) {
        $name = strtolower(trim((string)$name));
        if ($name === '' || $name === 'admin') continue;
        $rows[] = ['username' => $name, 'deletedAt' => (string)($row['deletedAt'] ?? date('Y-m-d H:i:s')), 'deletedBy' => (string)($row['deletedBy'] ?? '')];
    }
    $json = json_encode($rows, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    if ($json === false) return false;
    return file_put_contents($f, $json, LOCK_EX) !== false;
}
function ptf_users_tombstone_add(array $names, $by = '') {
    $map = ptf_users_tombstones();
    $changed = false;
    foreach ($names as $n) {
        $n = strtolower(trim((string)$n));
        if ($n === '' || $n === 'admin') continue;
        if (!isset($map[$n])) { $map[$n] = ['username' => $n, 'deletedAt' => date('Y-m-d H:i:s'), 'deletedBy' => (string)$by]; $changed = true; }
    }
    if (!$changed) return 0;
    ptf_users_tombstone_write($map);
    return count($names);
}
function ptf_users_tombstone_remove(array $names) {
    $map = ptf_users_tombstones();
    $changed = false;
    foreach ($names as $n) {
        $n = strtolower(trim((string)$n));
        if ($n !== '' && isset($map[$n])) { unset($map[$n]); $changed = true; }
    }
    if ($changed) ptf_users_tombstone_write($map);
    return $changed;
}
function ptf_user_is_tombstoned($name) {
    $name = strtolower(trim((string)$name));
    if ($name === '') return false;
    $t = ptf_users_tombstones();
    return isset($t[$name]);
}

// v31.7.68 BUG-AUTH-MOBILE-USER-001: merge all possible user stores.
// Root cause: mobile login relied on users_get, but users_get/auth_login used the
// first non-empty source only (users OR crm_users OR sync). If one source was stale,
// an existing user could be missed even though another server source had it.
function load_all_crm_users_sources() {
    global $data_dir;
    $sources = [];
    $sources[] = load_data('users');
    $sources[] = load_data('crm_users');
    $syncFile = $data_dir . '/sync/ptf_crm_users.json';
    if (file_exists($syncFile)) {
        $syncUsers = json_decode(file_get_contents($syncFile), true);
        if (is_array($syncUsers)) $sources[] = $syncUsers;
    }
    $by = [];
    foreach ($sources as $list) {
        if (!is_array($list)) continue;
        foreach ($list as $u) {
            if (!is_array($u) || empty($u['username'])) continue;
            $key = strtolower(trim((string)$u['username']));
            if ($key === '') continue;
            $prev = $by[$key] ?? [];
            $next = array_merge($prev, $u);
            $next['username'] = $key;
            if (empty($next['passhash']) && !empty($prev['passhash'])) $next['passhash'] = $prev['passhash'];
            if (empty($next['password_hash']) && !empty($prev['password_hash'])) $next['password_hash'] = $prev['password_hash'];
            if (empty($next['roleId']) && !empty($next['role'])) $next['roleId'] = normalize_role('', $next['role']);
            // v33.2.1: اگر role فارسی نیست (یا خالی)، از roleId نگاشت فارسی بگیر
            $isPersian = (bool)preg_match('/[\x{0600}-\x{06FF}]/u', (string)($next['role'] ?? ''));
            if (!$isPersian && !empty($next['roleId'])) $next['role'] = role_persian_label($next['roleId']);
            $by[$key] = $next;
        }
    }
    /* v34.39.79: سنگ‌قبر حذف، برندهٔ نهایی است — نامِ حذف‌شده از هیچ مخزن کهنه‌ای زنده نمی‌شود */
    $tomb = ptf_users_tombstones();
    if ($tomb) {
        foreach ($tomb as $tn => $_) { if (isset($by[$tn])) unset($by[$tn]); }
    }
    return array_values($by);
}

/* کد رهگیری عمومی غیرقابل‌حدس: ۱۰ نویسه از الفبای بدون 0/O/1/I (~۵۰ بیت entropy).
   prefix فقط نوع پرونده را مشخص می‌کند؛ هیچ سال/ترتیب/تعداد ثبت‌نام از کد نشت نمی‌کند.
   داده‌های ترتیبی قبلی همچنان در track قابل جستجو باقی می‌مانند. */
function public_tracking_code($kind) {
    $kind = strtoupper(trim((string)$kind));
    if (!in_array($kind, ['RFQ', 'VEN'], true)) throw new InvalidArgumentException('tracking_kind');
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $used = [];
    foreach (array_merge(load_data('rfqs'), load_data('suppliers')) as $row) {
        $old = strtoupper(trim((string)($row['code'] ?? '')));
        if ($old !== '') $used[$old] = true;
    }
    $max = strlen($alphabet) - 1;
    for ($attempt = 0; $attempt < 20; $attempt++) {
        $token = '';
        for ($i = 0; $i < 10; $i++) $token .= $alphabet[random_int(0, $max)];
        $code = 'PTF-' . $kind . '-' . substr($token, 0, 5) . '-' . substr($token, 5, 5);
        if (!isset($used[$code])) return $code;
    }
    throw new RuntimeException('tracking_code_generation_failed');
}

function clean($v, $max = 500) {
    $v = trim(strip_tags((string)$v));
    if (function_exists('mb_substr')) return mb_substr($v, 0, $max, 'UTF-8');
    return substr($v, 0, $max);
}

function ptf_is_password_hash($h) {
    return is_string($h) && strlen($h) >= 50 && isset($h[0]) && $h[0] === '$';
}

/* v33: login rate limiting and controlled migration from legacy SHA-256 records.
   Legacy hashes remain only long enough to authenticate once over HTTPS and are
   immediately upgraded to PHP password_hash in the canonical crm_users store. */
/* v34.39.78 (LOGIN-RATE-ONLY-FAILURES): نسخهٔ قبلی هر تلاش را — حتی ورودِ موفق —
   می‌شمرد. کاربری که چند بار پشت سر هم وارد می‌شد (چند دستگاه/رفرش/تست) بعد از
   ۹ بار، ۱۵ دقیقه از ورود محروم می‌شد در حالی که UI می‌گفت «۶۰ ثانیه». حالا:
     • login_rate_state()   فقط می‌خواند (هیچ شمارشی انجام نمی‌دهد)
     • login_rate_note_failure()  فقط روی تلاش ناموفق شمرده می‌شود
     • login_rate_reset()   پس از ورود موفق، شمارنده همان کاربر/IP صفر می‌شود
   حساب‌های موفق هرگز به سقف نمی‌رسند؛ تلاش‌های ناموفق همان سقف قبلی را دارند.
   login_rate_allowed() فقط برای سازگاری عقب‌رو نگه داشته شده و «فقط-خواندن» است. */
function login_rate_key($username) {
    return hash('sha256', strtolower((string)$username) . '|' . ($_SERVER['REMOTE_ADDR'] ?? ''));
}
function login_rate_file() {
    global $data_dir;
    return $data_dir . '/login_ratelimit.json';
}
function login_rate_load() {
    $file = login_rate_file();
    $now = time();
    $all = file_exists($file) ? (json_decode((string)file_get_contents($file), true) ?: []) : [];
    if (!is_array($all)) $all = [];
    foreach ($all as $k => $row) if (($row['until'] ?? 0) < $now && ($row['t'] ?? 0) < $now - 900) unset($all[$k]);
    return is_array($all) ? $all : [];
}
function login_rate_state($username) {
    $now = time();
    $all = login_rate_load();
    $row = $all[login_rate_key($username)] ?? null;
    if (!$row) return ['blocked' => false, 'retryAfter' => 0];
    $until = (int)($row['until'] ?? 0);
    if ($until > $now) return ['blocked' => true, 'retryAfter' => $until - $now];
    return ['blocked' => false, 'retryAfter' => 0];
}
function login_rate_allowed($username) {
    $st = login_rate_state($username);
    return !$st['blocked'];
}
function login_rate_note_failure($username) {
    $file = login_rate_file();
    $now = time();
    $all = login_rate_load();
    $key = login_rate_key($username);
    $row = $all[$key] ?? ['n' => 0, 't' => $now, 'until' => 0];
    if ($now - (int)($row['t'] ?? $now) > 300) $row = ['n' => 0, 't' => $now, 'until' => 0];
    $row['n'] = (int)($row['n'] ?? 0) + 1;
    $row['t'] = $now;
    if ((int)$row['n'] > 8) $row['until'] = $now + 900;
    $all[$key] = $row;
    @file_put_contents($file, json_encode($all), LOCK_EX);
    return ['blocked' => ((int)($row['until'] ?? 0) > $now), 'retryAfter' => max(0, (int)($row['until'] ?? 0) - $now)];
}
function login_rate_reset($username) {
    $file = login_rate_file();
    if (!file_exists($file)) return true;
    $all = login_rate_load();
    $key = login_rate_key($username);
    if (!isset($all[$key])) return true;
    unset($all[$key]);
    return @file_put_contents($file, json_encode($all), LOCK_EX) !== false;
}

function migrate_legacy_password_hash($user, $plainPassword) {
    global $data_dir;
    $username = strtolower(trim((string)($user['username'] ?? '')));
    if ($username === '') return;
    $file = $data_dir . '/crm_users.json';
    $rows = file_exists($file) ? (json_decode((string)file_get_contents($file), true) ?: []) : [];
    if (!is_array($rows)) $rows = [];
    $updated = false;
    foreach ($rows as &$row) {
        if (strtolower((string)($row['username'] ?? '')) !== $username) continue;
        $row['password_hash'] = password_hash($plainPassword, PASSWORD_DEFAULT);
        unset($row['passhash'], $row['password']);
        $updated = true;
        break;
    }
    unset($row);
    if (!$updated) {
        $row = [
            'username' => $username,
            'password_hash' => password_hash($plainPassword, PASSWORD_DEFAULT),
            'name' => clean($user['name'] ?? $username, 80),
            'nameEn' => clean($user['nameEn'] ?? '', 80),
            'role' => clean($user['role'] ?? ($user['roleId'] ?? 'sales'), 80),
            'roleId' => normalize_role($user['roleId'] ?? '', $user['role'] ?? ''),
            'mobile' => preg_replace('/\D/', '', (string)($user['mobile'] ?? '')),
            'email' => clean($user['email'] ?? '', 80),
            'migratedAt' => date('c')
        ];
        $rows[] = $row;
    }
    save_data('crm_users', $rows);
}

/* v34.7.70 (SUP-DEDUP-001): جلوگیری از ثبت تکراری تامین‌کننده — نرمال‌سازی سروری.
   هم‌ارز dedupNorm/dedupNormPhone سمت کلاینت (dedup.js) برای منبع حقیقت سرور. */
function ptf_dedup_norm($s) {
    $s = (string)($s ?? '');
    $fa = '۰۱۲۳۴۵۶۷۸۹'; $ar = '٠١٢٣٤٥٦٧٨٩';
    $out = '';
    for ($i = 0; $i < mb_strlen($s); $i++) {
        $ch = mb_substr($s, $i, 1);
        $fi = mb_strpos($fa, $ch); $ai = mb_strpos($ar, $ch);
        if ($fi !== false) $ch = (string)$fi;
        elseif ($ai !== false) $ch = (string)$ai;
        $out .= $ch;
    }
    $out = str_replace(['ي','ئ','ى'], 'ی', $out);
    $out = str_replace('ك', 'ک', $out);
    $out = str_replace(['أ','إ','آ'], 'ا', $out);
    $out = str_replace('ة', 'ه', $out);
    $out = preg_replace('/[\x{200c}\x{200f}\x{200e}\x{064b}-\x{0652}]/u', '', $out);
    $out = preg_replace('/[\s\-_.،,؛;()\/\\\\]/u', '', $out);
    return mb_strtolower($out);
}
function ptf_dedup_phone($s) {
    $d = preg_replace('/\D/', '', ptf_digits_en(ptf_dedup_norm((string)($s ?? ''))));
    if (strpos($d, '0098') === 0) $d = '0' . substr($d, 4);
    elseif (strpos($d, '98') === 0 && strlen($d) === 12) $d = '0' . substr($d, 2);
    return $d;
}
/* v34.38.0 (SUP-PHONE-001): ارقام فارسی/عربی → لاتین. بدون این، شمارهٔ «۰۹۱۲…» در
   تشخیص تکراری و تایید پیامکی به '' یا رکورد ناهمگون تبدیل می‌شد. */
function ptf_digits_en($s) {
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    return str_replace($fa, $en, (string)$s);
}
function ptf_normalize_phone($s) {
    $d = preg_replace('/\D/', '', ptf_digits_en((string)($s ?? '')));
    if (strpos($d, '0098') === 0) $d = '0' . substr($d, 4);
    elseif (strpos($d, '98') === 0 && strlen($d) === 12) $d = '0' . substr($d, 2);
    return $d;
}

/* ═══ v34.36.2 (SUP-UPLOAD-RCA): تشخیص و گزارش دقیق «فایل به سرور نرسید» ═══
   RCA: در صفحهٔ ثبت‌نام تامین‌کنندگان، فایل انتخاب‌شده گاهی هرگز در $_FILES سرور
   ظاهر نمی‌شد و save_attachment «بی‌صدا» null برمی‌گرداند: ثبت‌نام سبز موفق می‌شد،
   هیچ هشداری نشان داده نمی‌شد و در CRM «بدون ضمیمه» بود. سه علت ممکن روی میزبان:
   ۱) file_uploads=Off ۲) بزرگ‌تر بودن بدنه از post_max_size (PHP کل $_POST/$_FILES
   را دور می‌ریزد) ۳) پروکسی/CDN/فیلتر امنیتی که بخش فایلِ multipart را می‌برد.
   اکنون کلاینت نام و حجم فایل انتخاب‌شده را هم می‌فرستد (attachment_name/size) تا
   «فایل اعلام‌شده ولی نرسیده» از «اصلاً فایلی انتخاب نشده» جدا شود و علت واقعی
   (با عدد و نام محدودیت میزبان) به کاربر و CRM برگردد. */
function ptf_ini_bytes($v) {
    $v = trim((string)$v);
    if ($v === '' || $v === '-1') return ($v === '-1') ? -1 : 0;
    $n = (int)$v;
    $u = strtoupper(substr($v, -1));
    if ($u === 'G') $n *= 1024 * 1024 * 1024;
    elseif ($u === 'M') $n *= 1024 * 1024;
    elseif ($u === 'K') $n *= 1024;
    return (int)$n;
}

function ptf_uploads_enabled() {
    $v = strtolower(trim((string)ini_get('file_uploads')));
    return !($v === '' || $v === '0' || $v === 'off' || $v === 'false' || $v === 'no');
}

/* نقشهٔ کدهای خطای آپلود PHP → پیام فارسی عملیاتی (هم‌ادبیات با api/storage.php) */
function ptf_upload_error_fa($code) {
    $code = (int)$code;
    $map = [
        UPLOAD_ERR_INI_SIZE   => 'حجم فایل از upload_max_filesize میزبان بیشتر است (اکنون: ' . (string)ini_get('upload_max_filesize') . ') — فایل کوچک‌تر بفرستید یا از پشتیبانی هاست بخواهید این مقدار را بالا ببرد',
        UPLOAD_ERR_FORM_SIZE  => 'حجم فایل از سقف مجاز فرم بیشتر است',
        UPLOAD_ERR_PARTIAL    => 'فایل ناقص به سرور رسید (قطع ارتباط) — دوباره تلاش کنید',
        UPLOAD_ERR_NO_FILE    => 'هیچ فایلی همراه درخواست به سرور نرسید',
        UPLOAD_ERR_NO_TMP_DIR => 'پوشهٔ موقت آپلود روی میزبان وجود ندارد (upload_tmp_dir) — با پشتیبانی هاست تماس بگیرید',
        UPLOAD_ERR_CANT_WRITE => 'میزبان نتوانست فایل موقت را روی دیسک بنویسد — با پشتیبانی هاست تماس بگیرید',
        UPLOAD_ERR_EXTENSION  => 'یک افزونهٔ PHP آپلود را متوقف کرد — با پشتیبانی هاست تماس بگیرید',
    ];
    return $map[$code] ?? ('خطای آپلود PHP (کد ' . $code . ')');
}

/* تصویر محدودیت‌های آپلود میزبان برای تشخیص (بدون هیچ دادهٔ حساس) */
function ptf_upload_limits_diag() {
    return [
        'file_uploads' => (string)ini_get('file_uploads'),
        'upload_max_filesize' => (string)ini_get('upload_max_filesize'),
        'post_max_size' => (string)ini_get('post_max_size'),
        'max_file_uploads' => (string)ini_get('max_file_uploads'),
        'content_type' => (string)($_SERVER['CONTENT_TYPE'] ?? ''),
        'content_length' => (int)($_SERVER['CONTENT_LENGTH'] ?? 0),
        'post_count' => count($_POST),
        'files_count' => count($_FILES),
    ];
}

/* v34.38.0 (SUP-ATTACH-011): گارد بدنهٔ فرم‌های عمومی — ریشهٔ مشترک «فایل اتچ نمی‌شود».
   وقتی حجم multipart از post_max_size میزبان بیشتر شود، PHP بی‌صدا کل $_POST/$_FILES را
   دور می‌ریزد؛ فرم تامین‌کننده پیش از این فقط «کپچا نامعتبر» نشان می‌داد (چون کپچا هم
   در همان بدنه بود) و کاربر در حلقهٔ «دوباره تیک بزن» می‌ماند — یا در نسخه‌های قدیمی‌تر
   بدون هشدار، رکوردِ بدون فایل و بدون فیلد ساخته می‌شد. حالا پیش از هر پردازش، بدنهٔ
   حذف‌شده با اعداد دقیق (پست‌افزار/فیلتر امنیتی) شناسایی و گزارش می‌شود. */
function public_body_guard() {
    $cl = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    $ct = (string)($_SERVER['CONTENT_TYPE'] ?? '');
    $pm = ptf_ini_bytes((string)ini_get('post_max_size'));
    if ($cl > 0 && $pm > 0 && $cl > $pm) {
        http_response_code(413);
        echo json_encode(['ok' => false, 'error' => 'request_too_large', 'message' => 'حجم درخواست ارسالی (' . round($cl / 1048576, 2) . ' مگابایت) از سقف post_max_size میزبان (' . (string)ini_get('post_max_size') . ') بیشتر است؛ PHP کل بدنه را دور ریخته است. فایل پیوست را کوچک‌تر یا zip کنید و دوباره بفرستید.'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    /* بدنهٔ multipart اعلام شده (بیش از یک بافر خالی) ولی هیچ فیلد/فایلی به PHP نرسید
       → پروکسی/CDN/فیلتر امنیتی بدنه را برده یا PHP آن را دور ریخته است. این فرم‌ها هرگز
       با $_POST خالی درخواستِ موجه ندارند. */
    if ($cl > 256 && strpos($ct, 'multipart/form-data') !== false && count($_POST) === 0 && count($_FILES) === 0) {
        http_response_code(413);
        echo json_encode(['ok' => false, 'error' => 'post_body_dropped', 'message' => 'بدنهٔ درخواست به سرور نرسید (Content-Length: ' . $cl . ' بایت با فرض multipart، ولی بدون هیچ فیلدی) — احتمالاً فیلتر امنیتی/CDN یا محدودیت میزبان. فایل را کوچک‌تر/zip کنید یا از مسیر دیگر ارسال کنید.'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

/* v34.38.0 (SUP-ATTACH-014): اعلام محدودیت‌های آپلود میزبان به فرم‌های عمومی — فقط اعداد
   پیکربندی (غیرحساس) تا کلاینت پیش از آپلود سقف واقعی را به کاربر نشان دهد. */
function public_upload_limits() {
    $u = ptf_ini_bytes((string)ini_get('upload_max_filesize'));
    $p = ptf_ini_bytes((string)ini_get('post_max_size'));
    return [
        'ok' => true,
        'file_uploads' => ptf_uploads_enabled(),
        'upload_max_filesize' => (string)ini_get('upload_max_filesize'),
        'upload_max_filesize_bytes' => $u,
        'post_max_size' => (string)ini_get('post_max_size'),
        'post_max_size_bytes' => $p,
        'max_file_uploads' => (string)ini_get('max_file_uploads'),
    ];
}

/* v34.36.2 (SUP-INBOX-ORDER): رکوردهای ثبت‌نام سایت در suppliers.json به ترتیبِ ثبت
   (قدیمی‌ترین اول) ذخیره می‌شوند. با صفحه‌بندی ۵۰تاییِ get_inbox، ثبت‌نامِ تازه — و
   پیوست تازهٔ آن — در صفحهٔ آخر می‌افتاد و مدیر تا کلیک‌های مکرر «نمایش بیشتر» آن را
   نمی‌دید (یک علت رایجِ «فایل آپلود نشد!»). اکنون فهرست پیش از صفحه‌بندی بر اساس
   تاریخ، جدیدترین اول، مرتب می‌شود؛ ترتیب در «نمایش بیشتر» هم پایدار می‌ماند. */
function ptf_rows_newest_first($rows) {
    if (!is_array($rows)) return [];
    $rows = array_values($rows);
    usort($rows, function ($a, $b) {
        $da = is_array($a) ? (string)($a['date'] ?? '') : '';
        $db = is_array($b) ? (string)($b['date'] ?? '') : '';
        if ($da === $db) return 0;
        return strcmp($db, $da); /* نزولی: جدیدترین اول */
    });
    return $rows;
}

/* پیوست فرم‌های عمومی: فقط فضای ابری.
   PHP فقط از فایل موقت upload request به S3 stream می‌کند؛ هیچ فایل پیوستی در
   crm/data/uploads یا مسیر دائمیِ هاست نوشته نمی‌شود.
   v34.36.2: پارامتر چهارم $diag تصویر محدودیت‌های میزبان را برمی‌گرداند و در حالت
   «فایل اعلام‌شده ولی نرسیده» به‌جای nullِ بی‌صدا، $error با علت دقیق پر می‌شود. */
function save_attachment($field, $prefix, &$error = null, &$diag = null) {
    $error = '';
    $diag = null;
    $declName = trim((string)($_POST[$field . '_name'] ?? ''));
    $declSize = (int)($_POST[$field . '_size'] ?? 0);
    $got = isset($_FILES[$field]) && is_array($_FILES[$field])
        && ((string)($_FILES[$field]['name'] ?? '') !== '' || (int)($_FILES[$field]['error'] ?? 0) !== 0);
    if (!$got) {
        if ($declName === '' && $declSize <= 0) return null; /* کاربر اصلاً فایلی انتخاب نکرده */
        $diag = ptf_upload_limits_diag();
        $errCode = (int)($_FILES[$field]['error'] ?? 0);
        if ($errCode !== 0 && $errCode !== UPLOAD_ERR_NO_FILE) { $error = ptf_upload_error_fa($errCode); return null; }
        if (!ptf_uploads_enabled()) { $error = 'آپلود فایل در PHP میزبان غیرفعال است (file_uploads=Off) — از پشتیبانی هاست بخواهید فعال کند'; return null; }
        $ct = (string)($_SERVER['CONTENT_TYPE'] ?? '');
        if (strpos($ct, 'multipart/form-data') === false) {
            $error = 'بدنهٔ درخواست به‌صورت multipart به سرور نرسید' . ($ct !== '' ? ' (Content-Type: ' . $ct . ')' : '') . ' — احتمالاً پروکسی/CDN یا فیلتر امنیتی فایل را برده است';
            return null;
        }
        $pm = ptf_ini_bytes((string)ini_get('post_max_size'));
        $cl = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
        $sent = max($cl, $declSize);
        if ($pm > 0 && $sent > $pm) {
            $error = 'حجم درخواست (' . round($sent / 1048576, 2) . 'MB) از سقف post_max_size میزبان (' . (string)ini_get('post_max_size') . ') بیشتر است — PHP کل بدنهٔ درخواست را دور ریخت؛ فایل کوچک‌تر بفرستید یا سقف را در هاست بالا ببرید';
            return null;
        }
        if (count($_POST) === 0) { $error = 'بدنهٔ POST به PHP نرسید (post_max_size یا فیلتر امنیتی میزبان)'; return null; }
        $error = 'فایل «' . $declName . '» در مرورگر انتخاب شده بود ولی در $_FILES سرور خالی است — علت معمولاً محدودیت آپلود میزبان یا فیلتر امنیتی/CDN است';
        return null;
    }
    $errCode = (int)($_FILES[$field]['error'] ?? 0);
    if ($errCode !== UPLOAD_ERR_OK) { $error = ptf_upload_error_fa($errCode); $diag = ptf_upload_limits_diag(); return null; }
    if (!is_uploaded_file($_FILES[$field]['tmp_name'] ?? '')) { $error = 'فایل پیوست به‌درستی دریافت نشد'; $diag = ptf_upload_limits_diag(); return null; }
    $size = (int)($_FILES[$field]['size'] ?? 0);
    if ($size < 1 || $size > 15 * 1048576) { $error = 'حجم فایل پیوست باید بین ۱ کیلوبایت و ۱۵ مگابایت باشد (فایل شما: ' . round($size / 1048576, 2) . 'MB)'; return null; }
    $allowed = ['pdf','doc','docx','xls','xlsx','jpg','jpeg','png','webp','zip','rar'];
    $original = (string)$_FILES[$field]['name'];
    $ext = strtolower(pathinfo($original, PATHINFO_EXTENSION));
    if (!in_array($ext, $allowed, true)) { $error = 'فرمت فایل پیوست مجاز نیست (فقط: ' . implode(', ', $allowed) . ')'; return null; }
    $key = ptf_storage_object_key('site-' . $prefix, $original);
    $put = ptf_storage_put_uploaded_file($_FILES[$field]['tmp_name'], $key);
    if (empty($put['ok'])) {
        $error = $put['error'] ?? 'آپلود فضای ابری ناموفق بود';
        /* v34.36.2: شکست فضای ابری هم قابل تشخیص باشد — بدون لو دادن کلید/رمز */
        $cfgReady = false;
        if (function_exists('ptf_storage_load_cfg') && function_exists('ptf_storage_normalize_cfg')) {
            $cfgReady = (ptf_storage_normalize_cfg(ptf_storage_load_cfg()) !== null);
        }
        $diag = ['storage' => true, 'storageError' => (string)$error, 'storageConfigReady' => $cfgReady, 'curl' => function_exists('curl_init')];
        return null;
    }
    return ['key' => $key, 'name' => $original, 'size' => $size, 'mode' => 'arvan', 'uploadedAt' => date('c')];
}

// ثبت رویداد سراسری (US-138: صندوق پیام لحظه‌ای — CRM هر چند ثانیه poll می‌کند)
function push_event_rec($kind, $title, $data = []) {
    $ev = load_data('events');
    $last = count($ev) ? $ev[count($ev) - 1]['id'] : 0;
    $ev[] = [
        'id' => $last + 1,
        'kind' => $kind,
        'title' => $title,
        'data' => $data,
        'ts' => date('c')
    ];
    if (count($ev) > 300) $ev = array_slice($ev, -300);
    save_data('events', $ev);
    return $last + 1;
}

switch($action) {

    // ===== US-149 AC1: صدور چالش کپچا =====
    case 'captcha_new':
        if (!is_string($CAPTCHA_SECRET) || strlen($CAPTCHA_SECRET) < 32) {
            http_response_code(503);
            echo json_encode(['ok' => false, 'error' => 'captcha_not_configured', 'message' => 'captcha_key is missing or shorter than 32 characters'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $a = random_int(2, 9); $b = random_int(2, 9);
        $ts = time();
        echo json_encode(['ok' => true, 'q' => "$a + $b", 'a' => $a, 'b' => $b, 'token' => captcha_token($a + $b, $ts)], JSON_UNESCAPED_UNICODE);
        break;

    case 'sms_status':
        echo json_encode(['ok' => true, 'enabled' => sms_enabled()]);
        break;

    // ===== v34.38.1 (SUP-ATTACH-014): محدودیت‌های آپلود میزبان برای فرم‌های عمومی =====
    case 'upload_limits':
        echo json_encode(public_upload_limits(), JSON_UNESCAPED_UNICODE);
        break;

    // ===== US-150: ارسال پیامک (انبوه/تکی) — فقط نقش‌های مجاز =====
    case 'sms_bulk':
        verify_request();
        role_guard('approve_write'); // admin/chairman/ceo/commercial
        $recipients = json_decode($_POST['recipients'] ?? '[]', true) ?: [];
        $text = clean($_POST['text'] ?? '', 900);
        $kind = clean($_POST['kind'] ?? 'bulk', 20);
        if (!$recipients || !$text) { echo json_encode(['ok' => false, 'error' => 'گیرنده یا متن خالی است'], JSON_UNESCAPED_UNICODE); break; }
        if (count($recipients) > 500) { echo json_encode(['ok' => false, 'error' => 'حداکثر ۵۰۰ گیرنده در هر ارسال'], JSON_UNESCAPED_UNICODE); break; }
        if (!sms_enabled()) { echo json_encode(['ok' => false, 'queued' => true, 'error' => 'sms_off'], JSON_UNESCAPED_UNICODE); break; }
        // پیامک تبلیغاتی/انبوه: لغو11 الزامی (AC5 US-132)
        $suffix = ($kind === 'bulk' && mb_strpos($text, 'لغو11') === false) ? "\nلغو11" : '';
        $sent = 0; $failed = 0;
        $lastErr = '';
        foreach ($recipients as $r) {
            /* مرورگر/بک‌آپ قدیمی ممکن است موبایل را با ارقام فارسی/عربی بفرستد.
               transport باید هر دو را بپذیرد؛ در غیر این صورت preg_replace همه رقم‌ها
               را حذف و صف پیامک بی‌دلیل نامعتبر می‌شد. */
            $rawMob = strtr((string)($r['mob'] ?? ''), ['۰'=>'0','۱'=>'1','۲'=>'2','۳'=>'3','۴'=>'4','۵'=>'5','۶'=>'6','۷'=>'7','۸'=>'8','۹'=>'9','٠'=>'0','١'=>'1','٢'=>'2','٣'=>'3','٤'=>'4','٥'=>'5','٦'=>'6','٧'=>'7','٨'=>'8','٩'=>'9']);
            $mob = preg_replace('/\D/', '', $rawMob);
            if (preg_match('/^9\d{9}$/', $mob)) $mob = '0' . $mob;
            if (!preg_match('/^09\d{9}$/', $mob)) { $failed++; $lastErr = 'شماره گیرنده نامعتبر: ' . $mob; continue; }
            $body = str_replace('{نام}', $r['nm'] ?? '', $text) . $suffix;
            $e = null;
            if (sms_send($mob, $body, $e)) { $sent++; if ($e === 'sent-default-line') $lastErr = $e; } else { $failed++; if ($e) $lastErr = $e; }
            if ($sent + $failed >= 500) break;
        }
        // لاگ ارسال (AC4 US-132)
        $slog = load_data('sms_log');
        $slog[] = ['t' => date('Y-m-d H:i:s'), 'by' => clean($_POST['by'] ?? '', 80), 'kind' => $kind, 'n' => count($recipients), 'sent' => $sent, 'failed' => $failed, 'err' => $lastErr, 'text' => mb_substr($text, 0, 200)];
        if (count($slog) > 500) $slog = array_slice($slog, -500);
        save_data('sms_log', $slog);
        echo json_encode(['ok' => true, 'sent' => $sent, 'failed' => $failed, 'reason' => $lastErr], JSON_UNESCAPED_UNICODE);
        break;

    // ===== US-149 AC2/AC3: ارسال رمز پیامکی =====
    case 'otp_send':
        require_captcha(); // بدون کپچا رمز هم ارسال نمی‌شود
        $phone = ptf_normalize_phone($_POST['phone'] ?? ''); // v34.38.0: ارقام فارسی/عربی → لاتین
        if (!preg_match('/^09\d{9}$/', $phone)) {
            echo json_encode(['ok' => false, 'error' => 'شماره موبایل معتبر نیست (09xxxxxxxxx)'], JSON_UNESCAPED_UNICODE); break;
        }
        $ipk = hash('sha256', 'otp|' . ($_SERVER['REMOTE_ADDR'] ?? 'x'));
        $store = otp_store_load();
        $rec = $store[$ipk] ?? ['n' => 0, 'ts' => time()];
        // AC3: قفل IP پس از ۵ ارسال
        if (!empty($rec['lockUntil']) && $rec['lockUntil'] > time()) {
            http_response_code(429);
            echo json_encode(['ok' => false, 'error' => 'locked', 'message' => 'به دلیل درخواست‌های مکرر، امکان ثبت‌نام از این آدرس تا ۲۴ ساعت مسدود است'], JSON_UNESCAPED_UNICODE); break;
        }
        if (($rec['n'] ?? 0) >= 5) {
            $rec['lockUntil'] = time() + 86400;
            $store[$ipk] = $rec;
            otp_store_save($store);
            http_response_code(429);
            echo json_encode(['ok' => false, 'error' => 'locked', 'message' => 'سقف ۵ بار ارسال رمز پر شد — این آدرس ۲۴ ساعت مسدود است'], JSON_UNESCAPED_UNICODE); break;
        }
        if (!sms_enabled()) {
            echo json_encode(['ok' => false, 'error' => 'sms_off', 'message' => 'سامانه پیامکی هنوز پیکربندی نشده — ثبت‌نام بدون تایید پیامکی انجام می‌شود'], JSON_UNESCAPED_UNICODE); break;
        }
        $code = str_pad((string)random_int(0, 99999), 5, '0', STR_PAD_LEFT);
        $rec['n'] = ($rec['n'] ?? 0) + 1;
        $rec['ts'] = time();
        $rec['phone'] = $phone;
        $rec['hash'] = password_hash($code, PASSWORD_DEFAULT);
        $rec['exp'] = time() + 120;
        $store[$ipk] = $rec;
        otp_store_save($store);
        $otpErr = null;
        $sent = sms_send($phone, 'پیشرو تجهیز فرتاک' . "\n" . 'رمز تایید شماره شما: ' . $code . "\n" . 'اعتبار: ۲ دقیقه' . "\n" . 'لغو11', $otpErr);
        if (!$sent) {
            /* v31.7.42 BUG-SUP-OTP-001: اگر پنل پیامک config دارد ولی ارسال واقعی fail شود
               (اعتبار/خط/اختلال provider)، فرم تامین‌کننده نباید بن‌بست شود. با کپچای معتبر و
               rate-limit، یک توکن degraded امضا شده برای همین شماره صادر می‌شود تا ثبت‌نام انجام شود
               و تیم بازرگانی بعداً تلفنی تایید کند. */
            echo json_encode(['ok' => true, 'degraded' => true, 'otp_token' => otp_token_make($phone), 'ttl' => 0, 'left' => 5 - $rec['n'],
                'message' => 'سامانه پیامک موقتاً ارسال نکرد؛ ثبت‌نام با تایید کپچا ادامه می‌یابد و شماره تلفن توسط تیم بازرگانی بررسی می‌شود.',
                'sms_error' => ($otpErr ?: 'send_failed')], JSON_UNESCAPED_UNICODE);
            break;
        }
        echo json_encode(['ok' => true, 'ttl' => 120, 'left' => 5 - $rec['n']], JSON_UNESCAPED_UNICODE);
        break;

    case 'otp_verify':
        $phone = ptf_normalize_phone($_POST['phone'] ?? ''); // v34.38.0: ارقام فارسی/عربی → لاتین
        $code = trim($_POST['code'] ?? '');
        $ipk = hash('sha256', 'otp|' . ($_SERVER['REMOTE_ADDR'] ?? 'x'));
        $store = otp_store_load();
        $rec = $store[$ipk] ?? null;
        if (!$rec || ($rec['phone'] ?? '') !== $phone || empty($rec['hash'])) {
            echo json_encode(['ok' => false, 'error' => 'رمزی برای این شماره ارسال نشده']); break;
        }
        if (($rec['exp'] ?? 0) < time()) { echo json_encode(['ok' => false, 'error' => 'رمز منقضی شده — ارسال مجدد بزنید'], JSON_UNESCAPED_UNICODE); break; }
        if (($rec['tries'] ?? 0) >= 6) { echo json_encode(['ok' => false, 'error' => 'تلاش بیش از حد']); break; }
        $rec['tries'] = ($rec['tries'] ?? 0) + 1;
        $store[$ipk] = $rec;
        otp_store_save($store);
        if (!password_verify($code, $rec['hash'])) { echo json_encode(['ok' => false, 'error' => 'رمز نادرست است'], JSON_UNESCAPED_UNICODE); break; }
        echo json_encode(['ok' => true, 'otp_token' => otp_token_make($phone)], JSON_UNESCAPED_UNICODE);
        break;

    case 'get_all':
        verify_request();
        echo json_encode([
            'ok' => true,
            'rfqs' => load_data('rfqs'),
            'suppliers' => load_data('suppliers'),
            'customers' => load_data('customers'),
            'users' => load_data('users'),
            'settings' => load_data('settings') ?: new stdClass()
        ], JSON_UNESCAPED_UNICODE);
        break;

    // ===== US-133: ثبت استعلام هوشمند سایت → CRM (جایگزین ایمیل) =====
    case 'add_rfq_site':
        verify_request();
        public_body_guard(); // v34.38.0: تشخیص بدنهٔ دورریخته‌شده (post_max_size/فیلتر) پیش از کپچا
        require_captcha(); // US-149 AC1
        try { $code = public_tracking_code('RFQ'); }
        catch (Throwable $e) { http_response_code(503); echo json_encode(['ok'=>false,'error'=>'tracking_code_unavailable'], JSON_UNESCAPED_UNICODE); break; }
        $attachmentError = '';
        $attachment = save_attachment('attachment', 'rfq', $attachmentError);
        if ($attachmentError) { http_response_code(503); echo json_encode(['ok' => false, 'error' => 'attachment_cloud', 'message' => $attachmentError], JSON_UNESCAPED_UNICODE); break; }
        $rfqs = load_data('rfqs');
        $rfqs[] = [
            'code' => $code,
            'src' => 'site',
            'company' => clean($_POST['company'] ?? ''),
            'contact' => clean($_POST['name'] ?? ''),
            'phone' => clean($_POST['phone'] ?? ''),
            'email' => clean($_POST['email'] ?? ''),
            'category' => clean($_POST['category'] ?? ''),
            'subject' => clean($_POST['subject'] ?? ''),
            'standard' => clean($_POST['techStandard'] ?? ''),
            'vendors' => clean($_POST['vendorInput'] ?? ''),
            'message' => clean($_POST['message'] ?? '', 3000),
            'attachment' => $attachment,
            'status' => 'pending',
            'statusText' => 'در انتظار تایید مدیران',
            'date' => date('Y-m-d H:i'),
            'approvedBy' => null,
            /* v34.39.57: انتساب تبدیلِ «فرم اشتباه» — کد رکورد مبدأ (یا gate) برای سنجش اثر هدایت */
            'fromCode' => clean($_POST['fromCode'] ?? '', 60)
        ];
        if (!save_data('rfqs', $rfqs)) {
            http_response_code(503);
            echo json_encode(['ok'=>false, 'error'=>'rfq_write_failed'], JSON_UNESCAPED_UNICODE);
            break;
        }
        push_event_rec('rfq_site', 'یک استعلام هوشمند از سایت ثبت شد: ' . clean($_POST['company'] ?? '') . ' (' . $code . ')', ['code' => $code]);
        ptf_site_alert(
            "پیشرو تجهیز فرتاک\nاستعلام جدید از سایت ثبت شد\nکد: " . $code . "\nشرکت: " . mb_substr(clean($_POST['company'] ?? ''), 0, 60) . "\nتلفن: " . clean($_POST['phone'] ?? ''),
            "📥 استعلام جدید از سایت\nکد پیگیری: " . $code . "\nشرکت: " . clean($_POST['company'] ?? '') . "\nنام: " . clean($_POST['name'] ?? '') . "\nتلفن: " . clean($_POST['phone'] ?? '') . "\nموضوع: " . clean($_POST['subject'] ?? '') . "\nحوزه: " . clean($_POST['category'] ?? '') . "\n⏳ در انتظار بررسی در CRM",
            true /* Telegram handled by the RFQ outbox after successful save */
        );
        echo json_encode(['ok' => true, 'code' => $code], JSON_UNESCAPED_UNICODE);
        break;

    // (فرم استعلام سریع صفحه اصلی)
    case 'add_rfq':
        verify_request();
        require_captcha(); // US-149 AC1
        $rfqs = load_data('rfqs');
        try { $code = public_tracking_code('RFQ'); }
        catch (Throwable $e) { http_response_code(503); echo json_encode(['ok'=>false,'error'=>'tracking_code_unavailable'], JSON_UNESCAPED_UNICODE); break; }
        $rfqs[] = [
            'code' => $code,
            'company' => clean($_POST['company'] ?? ''),
            'contact' => clean($_POST['contact'] ?? ''),
            'category' => clean($_POST['category'] ?? ''),
            'status' => clean($_POST['status'] ?? 'st1'),
            'statusText' => clean($_POST['statusText'] ?? 'دریافت اولیه'),
            'date' => date('Y/m/d')
        ];
        if (!save_data('rfqs', $rfqs)) {
            http_response_code(503);
            echo json_encode(['ok'=>false, 'error'=>'rfq_write_failed'], JSON_UNESCAPED_UNICODE);
            break;
        }
        echo json_encode(['ok' => true, 'code' => $code], JSON_UNESCAPED_UNICODE);
        break;

    case 'update_rfq':
        verify_request();
        $rfqs = load_data('rfqs');
        foreach ($rfqs as &$r) {
            if ($r['code'] === ($_POST['code'] ?? '')) {
                $r['status'] = clean($_POST['status'] ?? $r['status']);
                $r['statusText'] = clean($_POST['statusText'] ?? $r['statusText']);
            }
        }
        if (!save_data('rfqs', $rfqs)) {
            http_response_code(503);
            echo json_encode(['ok'=>false, 'error'=>'rfq_write_failed'], JSON_UNESCAPED_UNICODE);
            break;
        }
        echo json_encode(['ok' => true]);
        break;

    // ===== US-133: ثبت‌نام تامین‌کننده سایت → CRM با شماره یکتا =====
    case 'add_supplier':
        verify_request();
        public_body_guard(); // v34.38.0: تشخیص بدنهٔ دورریخته‌شده (post_max_size/فیلتر) پیش از کپچا
        require_captcha(); // US-149 AC1
        // v34.38.0 (SUP-PHONE-001): نرمال‌سازی ارقام فارسی/عربی و 0098/98 → 09 + اعتبارسنجی سخت.
        // پیش از این، سمت سرور اصلاً شماره را اعتبارسنجی نمی‌کرد و «۰۹۱۲…»/«۱۲۳» هم ثبت می‌شد.
        $sup_phone = ptf_normalize_phone($_POST['phone'] ?? '');
        if (!preg_match('/^09\d{9}$/', $sup_phone)) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'invalid_phone', 'message' => 'شماره موبایل معتبر نیست — باید ۱۱ رقم و با 09 شروع شود (مثلاً 09123456789).'], JSON_UNESCAPED_UNICODE);
            break;
        }
        // US-149 AC4: اگر پیامک فعال است، توکن OTP تاییدشده الزامی است
        if (sms_enabled()) {
            $otok = $_POST['otp_token'] ?? '';
            if (!$otok || !otp_token_ok($otok, $sup_phone)) {
                http_response_code(403);
                echo json_encode(['ok' => false, 'error' => 'otp', 'message' => 'شماره تلفن با پیامک تایید نشده است'], JSON_UNESCAPED_UNICODE);
                exit;
            }
        }
        try { $code = public_tracking_code('VEN'); }
        catch (Throwable $e) { http_response_code(503); echo json_encode(['ok'=>false,'error'=>'tracking_code_unavailable'], JSON_UNESCAPED_UNICODE); break; }
        /* v34.7.70 (SUP-DEDUP-001) + v34.7.71 (SUP-RESUBMIT-001):
           جلوگیری از ثبت تکراری — نام شرکت یا شماره تماس (نرمال‌شده) در برابر ثبت‌نام‌های
           سایت (pending/rejected) و فهرست تاییدشده CRM. اگر رکورد تکراری «ردشده با دلیل
           نقصان مدارک» باشد، به‌جای بلاک، همان رکورد باز و مدارک تکمیل می‌شود. */
        $supCompanyRaw = clean($_POST['company'] ?? '');
        $supNameNorm = ptf_dedup_norm($supCompanyRaw);
        $supPhoneNorm = ptf_dedup_phone($sup_phone);
        /* v34.7.79 (SUP-PAY-TERMS): شرایط پرداخت — نقدی/تعهدی + بازهٔ اعتبار + امتیاز.
           allowlist سخت‌گیرانه؛ payScore از دید جریان نقدی خریدار (نرم بازار ایران):
           تعهدی ۱–۳ ماهه مطلوب‌ترین است؛ نقدی میانی؛ بیش از ۳ ماه ریسک نکول/تورم می‌گیرد. */
        $supPayTerms = clean($_POST['payTerms'] ?? '', 20);
        $supCreditRange = clean($_POST['creditRange'] ?? '', 10);
        $supPayScore = 0;
        if ($supPayTerms === 'cash') {
            $supCreditRange = '';
            $supPayScore = 10;
        } elseif ($supPayTerms === 'credit') {
            if (!in_array($supCreditRange, ['30', '60', '90', '120', '180', '365'], true)) {
                http_response_code(400);
                echo json_encode(['ok' => false, 'error' => 'invalid_pay_terms', 'message' => 'بازهٔ اعتبار انتخاب‌شده معتبر نیست.'], JSON_UNESCAPED_UNICODE);
                break;
            }
            $supPayScoreMap = ['30' => 12, '60' => 15, '90' => 18, '120' => 14, '180' => 8, '365' => 2];
            $supPayScore = $supPayScoreMap[$supCreditRange];
        } else {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'invalid_pay_terms', 'message' => 'روش همکاری (نقدی/تعهدی) را انتخاب کنید.'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $dupFound = null;
        /* v34.7.71 (SUP-RESUBMIT-001): اگر با ?code= آمده باشد و آن رکورد «ردشده + باز»
           باشد، مستقیماً همان رکورد باز می‌شود (مستقل از تطابق نام/شماره). */
        $resubmitCode = strtoupper(clean($_POST['code'] ?? '', 60));
        if ($resubmitCode !== '') {
            foreach (load_data('suppliers') as $idx => $row) {
                if (is_array($row) && ($row['code'] ?? '') === $resubmitCode && ($row['status'] ?? '') === 'rejected' && !empty($row['reopen'])) {
                    $dupFound = ['list'=>'suppliers','idx'=>$idx,'code'=>$resubmitCode,'co'=>($row['company'] ?? ''),'why'=>'کد رهگیری','row'=>$row];
                    break;
                }
            }
        }
        if (!$dupFound && ($supNameNorm !== '' || $supPhoneNorm !== '')) {
            /* v34.37.0 (SUP-DEDUP-BEST): پیش از این حلقه روی «اولین تطابق» می‌شکست.
               اگر همان شرکت دو ثبت‌نام داشت و اولی پیوست داشت، رکورد دومِ بی‌پیوست
               هرگز شانس بازیابی پیوست نمی‌گرفت. حالا همهٔ تطابق‌ها جمع می‌شوند و
               رکوردِ «در انتظار/ردشده و بدون پیوست» ترجیح داده می‌شود. */
            $supMatches = [];
            foreach (load_data('suppliers') as $idx => $row) {
                if (!is_array($row)) continue;
                $rcode = (string)($row['code'] ?? '');
                $why = '';
                if ($supNameNorm !== '' && ptf_dedup_norm($row['company'] ?? '') === $supNameNorm) {
                    $why = 'نام شرکت/فروشگاه';
                } else {
                    foreach ([$row['phone'] ?? '', $row['ph'] ?? '', $row['mob'] ?? ''] as $rp) {
                        if (is_array($rp)) continue;
                        $rpN = ptf_dedup_phone($rp);
                        if ($supPhoneNorm !== '' && $rpN !== '' && $rpN === $supPhoneNorm) { $why = 'شماره تماس'; break; }
                    }
                }
                if ($why === '') continue;
                $supMatches[] = ['list'=>'suppliers','idx'=>$idx,'code'=>$rcode,'co'=>($row['company'] ?? ''),'why'=>$why,'row'=>$row];
            }
            foreach ($supMatches as $m) {
                if (in_array(($m['row']['status'] ?? ''), ['pending','rejected'], true) && empty($m['row']['attachment'])) { $dupFound = $m; break; }
            }
            if (!$dupFound && $supMatches) $dupFound = $supMatches[0];
            if (!$dupFound) {
                foreach (load_data('ptf_crm_suppliers') as $idx => $row) {
                    if (!is_array($row)) continue;
                    $rcode = (string)($row['cd'] ?? '');
                    if ($supNameNorm !== '' && ptf_dedup_norm($row['co'] ?? '') === $supNameNorm) {
                        $dupFound = ['list'=>'ptf_crm_suppliers','idx'=>$idx,'code'=>$rcode,'co'=>($row['co'] ?? ''),'why'=>'نام شرکت/فروشگاه','row'=>$row]; break;
                    }
                    $rowPhones = [$row['ph'] ?? '', $row['mob'] ?? '', $row['coTels'] ?? ''];
                    foreach ($rowPhones as $rp) {
                        if (is_array($rp)) continue;
                        $rpN = ptf_dedup_phone($rp);
                        if ($supPhoneNorm !== '' && $rpN !== '' && $rpN === $supPhoneNorm) {
                            $dupFound = ['list'=>'ptf_crm_suppliers','idx'=>$idx,'code'=>$rcode,'co'=>($row['co'] ?? ''),'why'=>'شماره تماس','row'=>$row]; break 2;
                        }
                    }
                }
            }
        }
        /* ═══ v34.37.0 (SUP-UPLOAD-ORDER + SUP-ATTACH-PHONE) ═══
           ریشهٔ «فایلم رفت و هیچ‌جا نیست»: save_attachment پیش از شاخهٔ duplicate اجرا
           می‌شد، پس فایل واقعاً روی فضای ابری نوشته می‌شد و بعد پاسخ ok:false duplicate
           صادر می‌شد بدون آنکه هیچ رکوردی به آن آبجکت اشاره کند — هم آبجکتِ یتیمِ
           پولی روی آروان، هم مدرکِ گم‌شده از دید تامین‌کننده.
           حالا پیش از هر آپلودی مشخص می‌شود که این درخواست اصلاً «مقصدی» دارد یا نه.
           SUP-ATTACH-PHONE: گاردِ بازیابی فقط فیلد phone را می‌سنجید، در حالی که تشخیصِ
           تکراری روی phone/ph/mob انجام می‌شود؛ پس اگر تطابق روی ph یا mob بود، دکمهٔ
           «ارسال دوبارهٔ فایل» همیشه duplicate می‌گرفت. حالا هر سه فیلد سنجیده می‌شود. */
        $supDupRow = is_array($dupFound['row'] ?? null) ? $dupFound['row'] : [];
        $supReopenEligible = ($dupFound
            && ($supDupRow['status'] ?? '') === 'rejected'
            && !empty($supDupRow['reopen'])
            && ($dupFound['list'] ?? '') === 'suppliers');
        $supPhoneMatchesDup = false;
        if ($supPhoneNorm !== '') {
            foreach ([$supDupRow['phone'] ?? '', $supDupRow['ph'] ?? '', $supDupRow['mob'] ?? ''] as $dp) {
                if (is_array($dp)) continue;
                if (ptf_dedup_phone($dp) === $supPhoneNorm) { $supPhoneMatchesDup = true; break; }
            }
        }
        $supRecoveryEligible = ($dupFound
            && ($dupFound['list'] ?? '') === 'suppliers'
            && in_array(($supDupRow['status'] ?? ''), ['pending', 'rejected'], true)
            && empty($supDupRow['attachment'])
            && $supPhoneMatchesDup);
        $supWillReject = ($dupFound && !$supReopenEligible && !$supRecoveryEligible);
        $attachmentError = '';
        $attachmentDiag = null;
        $attachment = null;
        if (!$supWillReject) {
            $attachment = save_attachment('attachment', 'ven', $attachmentError, $attachmentDiag);
        }
        /* v34.36.2 (SUP-UPLOAD-RCA): اگر کاربر در مرورگر فایل انتخاب کرده (کلاینت نام/حجم
           را اعلام می‌کند) ولی پیوست ذخیره نشد، «موفقیت بی‌صدا» ممنوع است — علت دقیق
           در warning و attachmentError به کاربر و CRM برمی‌گردد. */
        $supDeclFile = (trim((string)($_POST['attachment_name'] ?? '')) !== '' || (int)($_POST['attachment_size'] ?? 0) > 0);
        if ($attachment === null && $supDeclFile && $attachmentError === '' && !$supWillReject) {
            $attachmentError = 'فایل انتخاب‌شده به سرور نرسید';
        }
        /* v34.37.0 (SUP-UPLOAD-TRACE): تا امروز تنها ردِ خطا روی خودِ رکورد می‌نشست؛
           اگر رکورد به‌خاطر duplicate ساخته نمی‌شد هیچ ردی نمی‌ماند و پشتیبانی نمی‌توانست
           تیکت را بازتولید کند. لاگ سروری فقط متادیتای محدودیت‌های میزبان دارد. */
        if ($attachmentError !== '') {
            @error_log('[PTF supplier-attach] ' . $attachmentError . ' | ' . json_encode(
                is_array($attachmentDiag) ? $attachmentDiag : ptf_upload_limits_diag(),
                JSON_UNESCAPED_UNICODE
            ));
        }
        $attachmentWarning = $attachmentError ? ('پیوست ذخیره نشد: ' . $attachmentError) : '';
        $attachmentReceipt = $attachment
            ? ['key' => (string)$attachment['key'], 'name' => (string)$attachment['name'], 'size' => (int)$attachment['size'], 'uploadedAt' => (string)($attachment['uploadedAt'] ?? '')]
            : null;
        /* v34.7.71 (SUP-RESUBMIT-001): تکمیل مدارک — رکورد ردشده با دلیل نقصان مدارک
           به‌جای ساخت رکورد تکراری، باز می‌شود و مدارک جدید جایگزین/پیوست می‌شود. */
        if ($supReopenEligible) {
            $suppliers = load_data('suppliers');
            $oldCode = (string)($dupFound['row']['code'] ?? $dupFound['code']);
            $suppliers[$dupFound['idx']] = [
                'code' => $oldCode,
                'src' => 'site',
                'company' => clean($_POST['company'] ?? ''),
                'name' => clean($_POST['name'] ?? ''),
                'phone' => $sup_phone,
                'category' => clean($_POST['category'] ?? ''),
                'type' => clean($_POST['type'] ?? ''),
                'brands' => clean($_POST['brands'] ?? ''),
                'email' => clean($_POST['email'] ?? ''),
                'message' => clean($_POST['message'] ?? '', 2000),
                'attachment' => ($attachment ?: ($dupFound['row']['attachment'] ?? null)),
                'attachmentError' => (($attachment ?: ($dupFound['row']['attachment'] ?? null)) ? '' : (string)$attachmentError),
                'attachmentDiag' => (($attachment ?: ($dupFound['row']['attachment'] ?? null)) ? null : $attachmentDiag),
                'payTerms' => $supPayTerms,
                'creditRange' => $supCreditRange,
                'payScore' => $supPayScore,
                'status' => 'pending',
                'statusText' => 'مدارک تکمیل شد — در انتظار بررسی مجدد',
                'date' => date('Y-m-d H:i'),
                'approvedBy' => null
            ];
            save_data('suppliers', $suppliers);
            push_event_rec('supplier_site', 'تکمیل مدارک ثبت‌نام تامین‌کننده: ' . clean($_POST['company'] ?? '') . ' (' . $oldCode . ')', ['code' => $oldCode]);
            echo json_encode(['ok' => true, 'code' => $oldCode, 'reopened' => true, 'warning' => $attachmentWarning, 'attachment' => $attachmentReceipt, 'attachmentError' => $attachmentError, 'attachmentDiag' => $attachmentDiag], JSON_UNESCAPED_UNICODE);
            break;
        }
        /* v34.36.2 (SUP-ATTACH-RECOVERY): ثبت‌نام «در انتظار بررسی» که پیوست ندارد.
           پیش‌تر ارسال مجدد همان شرکت/شماره فقط خطای duplicate می‌داد، یعنی اگر فایل
           بار اول به سرور نمی‌رسید هیچ راهی برای رساندنش نبود. اکنون اگر (۱) فایل جدید
           سالم ذخیره شده باشد، (۲) رکورد موجود هیچ پیوستی نداشته باشد (جایگزینی/بازنویسی
           ممنوع) و (۳) شمارهٔ تماس با همان رکورد یکی باشد (اثبات هویت ساده در برابر
           سواستفاده)، پیوست به همان رکورد اضافه می‌شود — بدون ساخت رکورد تکراری. */
        if ($supRecoveryEligible && $attachment !== null) {
            $suppliers = load_data('suppliers');
            $ai = (int)$dupFound['idx'];
            if (isset($suppliers[$ai]) && is_array($suppliers[$ai])) {
                $suppliers[$ai]['attachment'] = $attachment;
                $suppliers[$ai]['attachmentAddedAt'] = date('c');
                $suppliers[$ai]['attachmentError'] = '';   /* v34.36.2: علت قبلی پاک می‌شود — فایل رسید */
                $suppliers[$ai]['attachmentDiag'] = null;
                save_data('suppliers', $suppliers);
                $ac = (string)($suppliers[$ai]['code'] ?? '');
                push_event_rec('supplier_site', 'پیوست ثبت‌نام تامین‌کننده تکمیل شد: ' . (string)($suppliers[$ai]['company'] ?? '') . ' (' . $ac . ')', ['code' => $ac]);
                echo json_encode([
                    'ok' => true, 'code' => $ac, 'attached' => true,
                    'message' => 'فایل شما به ثبت‌نام قبلی همین شرکت اضافه شد',
                    'attachment' => $attachmentReceipt,
                    'attachmentError' => '', 'attachmentDiag' => null, 'warning' => ''
                ], JSON_UNESCAPED_UNICODE);
                break;
            }
        }
        if ($dupFound) {
            /* v34.37.0: اگر کاربر فایلی همراه کرده بود، صریح بگو که ذخیره نشد و چرا —
               پیش از این فایل بی‌صدا آپلود و دور ریخته می‌شد و کاربر فکر می‌کرد رسیده. */
            $dupMsg = 'این تامین‌کننده قبلاً با ' . $dupFound['why'] . ' در سیستم ثبت شده است' .
                ($dupFound['co'] ? ' («' . $dupFound['co'] . '»' . ($dupFound['code'] ? ' — ' . $dupFound['code'] : '') . ')' : '') .
                '. اگر رکورد متعلق به شماست، نیازی به ثبت مجدد نیست؛ کارشناسان ما با شما تماس می‌گیرند.';
            if ($supDeclFile) {
                $dupMsg .= ' ⚠️ فایل پیوست شما ذخیره نشد' .
                    ($supRecoveryEligible ? '' : ($dupFound['list'] === 'suppliers' && !$supPhoneMatchesDup
                        ? ' (شمارهٔ تماس این ارسال با شمارهٔ ثبت‌نام قبلی یکی نیست؛ با همان شمارهٔ قبلی دوباره تلاش کنید)'
                        : ' (برای این رکورد از قبل مدرک ثبت شده یا در فهرست تاییدشدهٔ CRM است)')) .
                    ' — فایل را با ذکر کد ' . ($dupFound['code'] ?: 'شرکت') . ' برای واحد سورسینگ ایمیل/واتساپ کنید.';
            }
            echo json_encode([
                'ok' => false, 'error' => 'duplicate',
                'message' => $dupMsg,
                'attachmentStored' => false,
                'declaredFile' => $supDeclFile
            ], JSON_UNESCAPED_UNICODE);
            break;
        }
        $suppliers = load_data('suppliers');
        $suppliers[] = [
            'code' => $code,
            'src' => 'site',
            'company' => clean($_POST['company'] ?? ''),
            'name' => clean($_POST['name'] ?? ''),
            'phone' => $sup_phone,
            'category' => clean($_POST['category'] ?? ''),
            'type' => clean($_POST['type'] ?? ''),
            'brands' => clean($_POST['brands'] ?? ''),
            'email' => clean($_POST['email'] ?? ''),
            'message' => clean($_POST['message'] ?? '', 2000),
            'attachment' => $attachment,
            /* v34.36.2 (SUP-UPLOAD-RCA): علت نرسیدن پیوست روی خود رکورد می‌ماند تا مدیر
               در CRM «⚠️ پیوست نرسید» + علت + محدودیت‌های میزبان را ببیند (نه «بدون ضمیمه»). */
            'attachmentError' => ($attachment ? '' : (string)$attachmentError),
            'attachmentDiag' => ($attachment ? null : $attachmentDiag),
            'payTerms' => $supPayTerms,
            'creditRange' => $supCreditRange,
            'payScore' => $supPayScore,
            'status' => 'pending',
            'statusText' => 'ثبت‌نام شده — در انتظار بررسی و تایید مدیران',
            'date' => date('Y-m-d H:i'),
            'approvedBy' => null,
            /* v34.39.57: انتساب تبدیلِ «فرم اشتباه» (کد استعلام مبدأ یا gate) */
            'fromCode' => clean($_POST['fromCode'] ?? '', 60)
        ];
        save_data('suppliers', $suppliers);
        push_event_rec('supplier_site', 'یک تامین‌کننده در سایت ثبت‌نام کرد و منتظر بررسی است: ' . clean($_POST['company'] ?? '') . ' (' . $code . ')', ['code' => $code]);
        ptf_site_alert(
            "پیشرو تجهیز فرتاک\nتامین‌کننده جدید در سایت ثبت‌نام کرد\nکد: " . $code . "\nشرکت: " . mb_substr(clean($_POST['company'] ?? ''), 0, 60) . "\nتلفن: " . $sup_phone,
            "🏭 ثبت‌نام تامین‌کننده جدید در سایت\nکد: " . $code . "\nشرکت: " . clean($_POST['company'] ?? '') . "\nنام: " . clean($_POST['name'] ?? '') . "\nتلفن: " . $sup_phone . "\nحوزه: " . clean($_POST['category'] ?? '') . "\nبرندها: " . clean($_POST['brands'] ?? '') . "\n⏳ در انتظار بررسی در CRM"
        );
        echo json_encode(['ok' => true, 'code' => $code, 'warning' => $attachmentWarning, 'attachment' => $attachmentReceipt, 'attachmentError' => $attachmentError, 'attachmentDiag' => $attachmentDiag, 'declaredFile' => $supDeclFile], JSON_UNESCAPED_UNICODE);
        break;


    // ===== v34.7.67 (CHAT-LEAD-001): «ارسال گفتگو به کارشناس» از ویجت چت → لید واقعی CRM =====
    case 'chat_lead':
        $leadName = clean($_POST['name'] ?? '', 120);
        $leadPhone = preg_replace('/\D/', '', (string)($_POST['phone'] ?? ''));
        $leadSummary = clean($_POST['summary'] ?? '', 1200);
        if ($leadName === '' || $leadPhone === '') { echo json_encode(['ok' => false, 'error' => 'نام و شماره تماس الزامی است'], JSON_UNESCAPED_UNICODE); break; }
        $leads = load_data('ptf_crm_leads');
        $leads[] = [
            'cd' => 'LEAD-' . strtoupper(substr(hash('sha256', uniqid('', true) . $leadPhone), 0, 8)),
            'co' => $leadName, 'person' => $leadName, 'mob' => $leadPhone, 'tel' => '',
            'ind' => 'سایر', 'src' => 'چت هوشمند',
            'firstISO' => date('Y-m-d'), 'firstFa' => date('Y/m/d'),
            'need' => 'گفتگوی چت هوشمند سایت:' . "\n" . $leadSummary,
            'stage' => 'new', 'createdFa' => date('Y/m/d')
        ];
        save_data('ptf_crm_leads', $leads);
        echo json_encode(['ok' => true], JSON_UNESCAPED_UNICODE);
        break;

    // ===== US-134: رهگیری دوبخشی (استعلام + ثبت‌نام تامین‌کننده) =====
    /* v34.39.57 (WRONG-FORM-REDIRECT): پیش‌پرکردن فرم درست از رکورد فرم اشتباه.
       فقط با توکن امضاشدهٔ همان رکورد (لینک پیامک/رهگیری) و فقط فیلدهای عمومی فرم. */
    case 'prefill_from':
        $pfType = clean($_REQUEST['type'] ?? '', 20); /* نوع رکورد مبدأ: rfq | supplier */
        $pfCode = strtoupper(clean($_REQUEST['code'] ?? '', 60));
        $pfTok  = (string)($_REQUEST['t'] ?? '');
        if (!in_array($pfType, ['rfq', 'supplier'], true) || $pfCode === '' || !ptf_wrongform_token_ok($pfTok, $pfType, $pfCode)) {
            http_response_code(403);
            echo json_encode(['ok' => false, 'error' => 'bad_token'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $pfRow = null;
        foreach (load_data($pfType === 'supplier' ? 'suppliers' : 'rfqs') as $row) {
            if (is_array($row) && strtoupper((string)($row['code'] ?? '')) === $pfCode) { $pfRow = $row; break; }
        }
        if (!$pfRow) { http_response_code(404); echo json_encode(['ok' => false, 'error' => 'notfound'], JSON_UNESCAPED_UNICODE); break; }
        echo json_encode(['ok' => true, 'fields' => [
            'company'  => (string)($pfRow['company'] ?? ''),
            'name'     => (string)($pfRow['contact'] ?? ($pfRow['name'] ?? '')),
            'phone'    => (string)($pfRow['phone'] ?? ''),
            'email'    => (string)($pfRow['email'] ?? ''),
            'category' => (string)($pfRow['category'] ?? ''),
            'brands'   => (string)($pfRow['vendors'] ?? ($pfRow['brands'] ?? '')),
            'message'  => (string)($pfRow['message'] ?? '')
        ]], JSON_UNESCAPED_UNICODE);
        break;

    case 'track':
        $code = strtoupper(clean($_REQUEST['code'] ?? '', 60));
        if (!$code) { echo json_encode(['ok' => false, 'error' => 'کد رهگیری وارد نشده']); break; }
        $found = null; $type = '';
        foreach (load_data('rfqs') as $r) {
            if (strtoupper($r['code'] ?? '') === $code) { $found = $r; $type = 'rfq'; break; }
        }
        if (!$found) {
            foreach (load_data('suppliers') as $s) {
                if (strtoupper($s['code'] ?? '') === $code) { $found = $s; $type = 'supplier'; break; }
            }
        }
        if (!$found) { echo json_encode(['ok' => false, 'error' => 'notfound'], JSON_UNESCAPED_UNICODE); break; }
        /* v31.7.30 US-RFQ-TRACK-POLISH: نگاشت وضعیت داخلی CRM به پیام مشتری‌پسند —
           متن‌های عملیاتی داخلی (تامین/آماده‌سازی/...) همان‌طور که هست به مشتری نشت نکند. */
        if ($type === 'rfq') {
            $st = $found['status'] ?? '';
            $pubMap = [
                'pending'  => 'ثبت شد — در انتظار بررسی کارشناسان',
                'approved' => 'تایید شد — در حال بررسی فنی و تامین',
                /* v34.39.57: فرم اشتباه — متن + دکمهٔ فرم درست در صفحهٔ رهگیری */
                'redirected' => 'همکار گرامی، ثبت شما در فرم استعلام خرید انجام شده است. اگر تامین‌کننده/فروشنده هستید، از دکمهٔ زیر در سامانهٔ تامین‌کنندگان ثبت‌نام کنید؛ اطلاعاتتان خودکار منتقل می‌شود.',
                'rejected' => $found['statusText'] ?? 'مختومه',
                'st1' => 'دریافت شد — در حال بررسی اولیه',
                'st2' => 'در حال بررسی فنی',
                'stTO' => 'در حال تهیه پیشنهاد فنی',
                'stCO' => 'در حال تهیه پیشنهاد مالی',
                'st3' => 'پیشنهاد ارسال شد — در انتظار نظر شما',
                'st4' => 'پیش‌فاکتور صادر شد',
                'st5' => 'سفارش شما ابلاغ شد — در حال اجرا',
                'st8' => 'سفارش در حال تامین است',
                'st9' => 'کالا تامین شد — در حال آماده‌سازی',
                'st6' => 'در حال آماده‌سازی و ارسال',
                'st7' => 'تحویل شد — با سپاس از اعتماد شما',
                /* v34.39.70 (RFQ-SCOPE-OUT): بستن به‌خاطر «خارج از حوزه» نباید برای مشتری
                   مثل «مختومه/رد» خوانده شود؛ پیام محترمانه و روشن. */
                'stO' => 'این درخواست در حوزهٔ تخصصی ما نبود — برای اقلام دیگر در خدمت شما هستیم',
                'stX' => 'مختومه'
            ];
            if (isset($pubMap[$st])) $found['statusText'] = $pubMap[$st];
        }
        /* v34.7.67 (CHAT-PUBLIC-STATUS): وضعیت سفارش ابلاغ‌شده — فقط مرحلهٔ عمومی، بدون نشت مبلغ/نام/تاریخ مالی. */
        $order = null;
        if ($type === 'rfq') {
            $wonCO = null;
            foreach (load_data('ptf_crm_offers') as $o) {
                if (($o['kind'] ?? '') === 'CO' && ($o['st'] ?? '') === 'won' && in_array($code, [($o['inqNo'] ?? ''), ($o['srcRfq'] ?? '')], true)) { $wonCO = $o; break; }
            }
            if ($wonCO) {
                $deal = null;
                foreach (load_data('ptf_crm_deals') as $d) {
                    if (($d['offerNo'] ?? '') === ($wonCO['no'] ?? '')) { $deal = $d; break; }
                }
                $orderStages = [
                    'won' => 'سفارش شما ابلاغ شد — در حال آماده‌سازی',
                    'ship' => 'در حال حمل / ارسال کالا',
                    'invoice' => 'فاکتور صادر شد — در حال تحویل / ترخیص',
                    'settle' => 'تحویل و تسویه انجام شد — با سپاس از اعتماد شما'
                ];
                $cur = 'won';
                if ($deal) {
                    foreach ((array)($deal['events'] ?? []) as $e) {
                        $stp = $e['step'] ?? '';
                        if (isset($orderStages[$stp])) $cur = $stp;
                    }
                }
                $keys = array_keys($orderStages);
                $idx = array_search($cur, $keys, true);
                $order = ['stageKey' => $cur, 'stage' => $orderStages[$cur], 'stages' => array_values($orderStages), 'currentIndex' => ($idx === false ? 0 : $idx)];
            }
        }
        $reopen = false; $rejectType = ''; $note = '';
        if ($type === 'supplier') {
            $reopen = !empty($found['reopen']);
            $rejectType = (string)($found['rejectType'] ?? '');
            $note = (string)($found['note'] ?? '');
        }
        /* v34.39.57: کانال دوم هدایت — اگر پیامک نرسید، رهگیری همان لینک را می‌دهد */
        $isRedirected = (($found['status'] ?? '') === 'redirected');
        echo json_encode([
            'ok' => true, 'type' => $type,
            'code' => $found['code'],
            'company' => $found['company'] ?? '',
            'category' => $found['category'] ?? '',
            'status' => $found['status'] ?? '',
            'statusText' => $found['statusText'] ?? '',
            'date' => $found['date'] ?? '',
            'order' => $order,
            'reopen' => $reopen, 'rejectType' => $rejectType, 'note' => $note,
            'redirectUrl' => $isRedirected ? ptf_wrongform_url($type, (string)$found['code']) : '',
            'redirectTo' => $isRedirected ? ($type === 'supplier' ? 'rfq' : 'supplier') : ''
        ], JSON_UNESCAPED_UNICODE);
        break;

    // ===== US-133: صندوق ورودی سرور برای CRM (merge در مرورگر ادمین) =====
    /* v34.7.81 (SUP-PERF-001): صندوق ورودی «ثبت‌نام‌شده از سایت» هر ۴۵ ثانیه و هر بوت
       خوانده می‌شود. دو بهینه:
       ۱) پاسخ با ptf_echo_json ارسال می‌شود (gzip در صورت پشتیبانی مرورگر) — قبلاً
          بدون فشرده‌سازی بود و با رشد suppliers.json حجمش روی سیم زیاد می‌شد.
       ۲) کلاینت یک امضای ارزان (mtime+size دو فایل) می‌فرستد؛ اگر هیچ چیزی تغییر
          نکرده باشد فقط {fresh:true} برمی‌گردد و دانلود کامل صندوق تکرار نمی‌شود. */
    case 'get_inbox':
        verify_request();
        $supFile = $data_dir . '/suppliers.json';
        $rfqFile = $data_dir . '/rfqs.json';
        $sig = (int)(is_file($supFile) ? @filemtime($supFile) : 0) . ':' . (int)(is_file($supFile) ? @filesize($supFile) : 0)
             . '::' . (int)(is_file($rfqFile) ? @filemtime($rfqFile) : 0) . ':' . (int)(is_file($rfqFile) ? @filesize($rfqFile) : 0);
        /* v34.7.85 (SUP-PERF-004) + v34.7.86 (SUP-PERF-005): صفحه‌بندی اختیاری.
           fresh فقط وقتی مجاز است که صفحه‌بندی درخواست نشده باشد؛ وگرنه درخواست
           صفحهٔ بعدی با همان since به‌درستی دادهٔ صفحه را برمی‌گرداند. */
        $limit = (int)($_REQUEST['limit'] ?? 0);
        $offset = max(0, (int)($_REQUEST['offset'] ?? 0));
        $since = trim((string)($_REQUEST['since'] ?? ''));
        if ($limit === 0 && $offset === 0 && $since !== '' && hash_equals($since, $sig)) {
            ptf_echo_json(['ok' => true, 'fresh' => true, 'since' => $sig]);
            break;
        }
        /* v34.36.2: جدیدترین اول — ثبت‌نام/استعلام تازه همیشه در صفحهٔ اول دیده می‌شود */
        $allSuppliers = ptf_rows_newest_first(load_data('suppliers'));
        $siteRfqs = ptf_rows_newest_first(array_values(array_filter(load_data('rfqs'), function ($r) { return ($r['src'] ?? '') === 'site'; })));
        $supTotal = count($allSuppliers);
        $rfqTotal = count($siteRfqs);
        if ($limit > 0) {
            $allSuppliers = array_slice($allSuppliers, $offset, $limit);
            /* rfqs مثل قبل کامل می‌ماند؛ pagination فقط برای suppliers است. */
        }
        ptf_echo_json([
            'ok' => true,
            'since' => $sig,
            'suppliers' => $allSuppliers,
            'rfqs' => $siteRfqs,
            'limit' => $limit > 0 ? $limit : $supTotal,
            'offset' => $offset,
            'supTotal' => $supTotal,
            'rfqTotal' => $rfqTotal
        ]);
        break;

    // ===== US-133: به‌روزرسانی وضعیت از CRM (تایید/رد) → بازتاب در رهگیری سایت =====
    case 'set_status':
        verify_request();
        $type = $_POST['type'] ?? '';
        $code = clean($_POST['code'] ?? '', 60);
        $status = clean($_POST['status'] ?? '', 40);
        $statusText = clean($_POST['statusText'] ?? '', 200);
        $by = clean($_POST['by'] ?? '', 100);
        $rejectType = clean($_POST['rejectType'] ?? '', 40);
        $note = clean($_POST['note'] ?? '', 300);
        $reopen = ($_POST['reopen'] ?? '') === '1' || ($_POST['reopen'] ?? '') === 'true';
        $key = $type === 'supplier' ? 'suppliers' : 'rfqs';
        $items = load_data($key);
        $done = false;
        $smsPhone = ''; $smsStatus = ''; $smsRejectType = '';
        foreach ($items as &$it) {
            if (($it['code'] ?? '') === $code) {
                $it['status'] = $status ?: $it['status'];
                $it['statusText'] = $statusText ?: $it['statusText'];
                if ($by) $it['approvedBy'] = $by;
                if ($status === 'rejected') {
                    $it['reopen'] = $reopen;
                    $it['rejectType'] = $rejectType;
                    if ($note !== '') $it['note'] = $note;
                }
                /* v34.39.57 (WRONG-FORM-REDIRECT): خروج از صف بدون تایید/رد — شخص با
                   پیامک + رهگیری به فرم درست هدایت می‌شود و رکورد برای انتساب می‌ماند. */
                if ($status === 'redirected') {
                    $it['rejectType'] = 'wrong_form';
                    $it['reopen'] = false;
                    $it['redirectedAt'] = date('Y-m-d H:i');
                    $it['redirectedBy'] = $by;
                    $it['redirectTo'] = $type === 'supplier' ? 'rfq' : 'supplier';
                    if ($note !== '') $it['note'] = $note;
                }
                if ($status === 'approved' && $note !== '') $it['apprNote'] = $note;
                $smsPhone = preg_replace('/\D/', '', (string)($it['phone'] ?? ($it['ph'] ?? '')));
                $smsStatus = $status;
                $smsRejectType = $rejectType;
                $done = true;
            }
        }
        if ($done && !save_data($key, $items)) {
            http_response_code(503);
            echo json_encode(['ok'=>false, 'error'=>'status_write_failed'], JSON_UNESCAPED_UNICODE);
            break;
        }
        /* v34.7.71 (SUP-SMS-001): پیامک ثبت/رد تامین‌کننده */
        $smsSent = false;
        /* v34.39.57 (WRONG-FORM-REDIRECT): پیامک هدایت برای هر دو جهت — قبلاً برای
           نوع rfq اصلاً پیامکی در کار نبود و شخص بی‌خبر می‌ماند. فقط موبایل معتبر؛
           تلفن ثابت/ناقص بی‌صدا رد می‌شود و مسیر دوم «رهگیری» همان لینک را نشان می‌دهد. */
        if ($done && $smsStatus === 'redirected' && sms_enabled()) {
            $wfMobile = ptf_normalize_phone($smsPhone);
            if (preg_match('/^09\d{9}$/', $wfMobile)) {
                $wfUrl = ptf_wrongform_url($type === 'supplier' ? 'supplier' : 'rfq', $code);
                $smsSent = $type === 'supplier'
                    ? sms_send($wfMobile, "پیشرو تجهیز فرتاک\nثبت شما در فرم تامین‌کنندگان انجام شده، اما به‌نظر می‌رسد متقاضی خرید تجهیزات هستید. برای ثبت استعلام خرید (اطلاعاتتان از قبل پر می‌شود):\n" . $wfUrl . "\n021-46087679")
                    : sms_send($wfMobile, "پیشرو تجهیز فرتاک\nثبت شما در فرم استعلام خرید انجام شده، اما به‌نظر می‌رسد تامین‌کننده/فروشنده هستید. برای ثبت‌نام تامین‌کنندگان (اطلاعاتتان از قبل پر می‌شود):\n" . $wfUrl . "\n021-46087679");
            }
        }
        if ($done && $type === 'supplier' && $smsPhone !== '' && sms_enabled()) {
            if ($smsStatus === 'approved') {
                $smsSent = sms_send($smsPhone, "پیشرو تجهیز فرتاک\nدرخواست ثبت‌نام تامین‌کنندگی شما تایید شد؛ به‌زودی کارشناسان ما با شما تماس می‌گیرند.\n021-46087679");
            } elseif ($smsStatus === 'rejected') {
                if ($smsRejectType === 'docs') {
                    $smsSent = sms_send($smsPhone, "پیشرو تجهیز فرتاک\nمدارک شما ناقص است؛ لطفاً مدارک را تکمیل و دوباره از سایت ثبت‌نام کنید.\n021-46087679");
                } else {
                    $smsSent = sms_send($smsPhone, "پیشرو تجهیز فرتاک\nدرخواست شما در این مرحله پذیرفته نشد" . ($note ? '.\n' . mb_substr($note, 0, 120) : '.') . "\n021-46087679");
                }
            }
        }
        echo json_encode(['ok' => $done, 'sms' => $smsSent], JSON_UNESCAPED_UNICODE);
        break;

    // ===== v34.7.74 (SUP-SITE-DELETE): حذف رکورد ثبت‌نام تامین‌کنندهٔ سایت =====
    case 'del_supplier_site':
        verify_request();
        role_guard('approve_write'); // فقط مدیران ارشد
        $type = $_POST['type'] ?? 'supplier';
        $code = clean($_POST['code'] ?? '', 60);
        /* فقط صندوق ثبت‌نام سایت قابل حذف است؛ نه فهرست تاییدشدهٔ CRM */
        $key = $type === 'supplier' ? 'suppliers' : 'rfqs';
        $items = load_data($key);
        $before = count($items);
        $items = array_values(array_filter($items, function ($it) use ($code) {
            return (($it['code'] ?? '') !== $code);
        }));
        $removed = count($items) < $before;
        if ($removed) save_data($key, $items);
        echo json_encode(['ok' => $removed, 'removed' => $removed ? 1 : 0], JSON_UNESCAPED_UNICODE);
        break;

    // ===== US-138: رویدادهای لحظه‌ای (پیام‌رسانی بین کاربران CRM) =====
    case 'push_event':
        verify_request();
        $id = push_event_rec(
            clean($_POST['kind'] ?? 'info', 40),
            clean($_POST['title'] ?? '', 300),
            json_decode($_POST['data'] ?? '{}', true) ?: []
        );
        echo json_encode(['ok' => true, 'id' => $id]);
        break;

    case 'get_events':
        verify_request();
        $since = (int)($_REQUEST['since'] ?? 0);
        $ev = array_values(array_filter(load_data('events'), function ($e) use ($since) { return ($e['id'] ?? 0) > $since; }));
        $last = count($ev) ? $ev[count($ev) - 1]['id'] : $since;
        echo json_encode(['ok' => true, 'events' => $ev, 'last' => $last], JSON_UNESCAPED_UNICODE);
        break;

    // ===== US-146: بک‌آپ خودکار ساعتی (ذخیره سروری + تلاش آپلود آروان) =====
    case 'save_backup':
        verify_request();
        role_guard('users_write'); // فقط نقش‌های مدیریتی مجاز به جایگزینی بک‌آپ‌اند
        $raw = file_get_contents('php://input');
        if (strlen($raw) > 50 * 1048576) { echo json_encode(['ok' => false, 'error' => 'حجم بک‌آپ بیش از حد']); break; }
        $j = json_decode($raw, true);
        if (!$j || empty($j['data'])) { echo json_encode(['ok' => false, 'error' => 'ساختار بک‌آپ نامعتبر']); break; }
        $bdir = $data_dir . '/backups';
        if (!is_dir($bdir)) { mkdir($bdir, 0755, true); file_put_contents($bdir . '/.htaccess', "Deny from all\n"); }
        /* v33.16.0: چرخش مشترک (سپر + gzip + ساعتی/روزانه/هفتگی/ماهانه + آروان) */
        echo json_encode(ptf_rotate_backup($bdir, $raw, $j), JSON_UNESCAPED_UNICODE);
        break;

    case 'save_backup_delta':
        /* v33.16.0 (فاز ۲ بکاپ): دریافت فقط کلیدهای تغییرکرده و ادغام با آخرین بکاپ کامل —
           حجم ارسال و زمان پردازش به‌شدت کاهش می‌یابد؛ فایل نهایی همچنان کامل است. */
        verify_request();
        role_guard('users_write'); // دلتا نیز می‌تواند آخرین بک‌آپ کامل را جایگزین کند
        $raw = file_get_contents('php://input');
        if (strlen($raw) > 30 * 1048576) { echo json_encode(['ok' => false, 'error' => 'حجم دلتا بیش از حد']); break; }
        $j = json_decode($raw, true);
        if (!$j || empty($j['delta']) || !is_array($j['delta'])) { echo json_encode(['ok' => false, 'error' => 'ساختار دلتا نامعتبر']); break; }
        $bdir = $data_dir . '/backups';
        if (!is_dir($bdir)) { mkdir($bdir, 0755, true); file_put_contents($bdir . '/.htaccess', "Deny from all\n"); }
        /* لود آخرین بک‌آپ کامل به‌عنوان پایه */
        $exF = null;
        foreach (['/hourly-latest.json.gz', '/hourly-latest.json'] as $cand) { if (file_exists($bdir . $cand)) { $exF = $bdir . $cand; break; } }
        if (!$exF) { echo json_encode(['ok' => false, 'error' => 'ابتدا یک بک‌آپ کامل بفرستید', 'needFull' => true]); break; }
        $exRaw = (substr($exF, -3) === '.gz' && function_exists('gzdecode')) ? @gzdecode(@file_get_contents($exF)) : @file_get_contents($exF);
        $ex = $exRaw ? json_decode($exRaw, true) : null;
        if (!$ex || empty($ex['data']) || !is_array($ex['data'])) { echo json_encode(['ok' => false, 'error' => 'بک‌آپ پایه خراب است — بک‌آپ کامل بفرستید', 'needFull' => true]); break; }
        /* اپلای دلتا */
        foreach ($j['delta'] as $k => $v) { $ex['data'][$k] = $v; }
        if (!empty($j['removed']) && is_array($j['removed'])) { foreach ($j['removed'] as $k) { unset($ex['data'][$k]); } }
        /* بازمحاسبه counts از دادهٔ واقعی، نه از مقدار ارسالی کلاینت */
        $ex['counts'] = ptf_backup_counts($ex['data']);
        $ex['t'] = date('Y-m-d H:i:s');
        if (!empty($j['tFa'])) $ex['tFa'] = $j['tFa'];
        if (!empty($j['by'])) $ex['by'] = $j['by'];
        $newRaw = json_encode($ex, JSON_UNESCAPED_UNICODE);
        if (!$newRaw || strlen($newRaw) > 50 * 1048576) { echo json_encode(['ok' => false, 'error' => 'بک‌آپ تلفیقی نامعتبر']); break; }
        $res = ptf_rotate_backup($bdir, $newRaw, $ex);
        $res['delta'] = count($j['delta']);
        echo json_encode($res, JSON_UNESCAPED_UNICODE);
        break;

    case 'list_backups':
        verify_request();
        role_guard('users_write'); // فهرست بک‌آپ نیز بخشی از مدیریت بازیابی است
        $bdir = $data_dir . '/backups';
        $out = [];
        if (is_dir($bdir)) {
            foreach (array_merge(glob($bdir . '/*.json') ?: [], glob($bdir . '/*.json.gz') ?: []) as $f) {
                $out[] = ['name' => basename($f), 'size' => filesize($f), 't' => date('Y-m-d H:i:s', filemtime($f))];
            }
        }
        usort($out, function($a,$b){ return strcmp((string)($b['t']??''),(string)($a['t']??'')); });
        echo json_encode(['ok' => true, 'backups' => $out], JSON_UNESCAPED_UNICODE);
        break;

    case 'sync_stats':
        /* v34.8.12 (PHASE-C1): گزارش تله‌متری push به تفکیک کلید — فقط-خواندنی.
           ترتیب: بیشترین تعداد push اول؛ مبنای اولویت‌بندی «نازک‌سازی» (فاز C3). */
        verify_request();
        role_guard('users_write'); // فقط ادمین/رییس
        $statsFile = $data_dir . '/sync/push_stats.json';
        $stats = is_file($statsFile) ? (json_decode((string)file_get_contents($statsFile), true) ?: []) : [];
        $rows = [];
        $win7From = date('Y-m-d', strtotime('-6 days'));
        foreach ($stats as $key => $row) {
            if (!is_array($row)) continue;
            /* v34.8.42 (R4-گام۱): win7 = مجموع push توده‌ای در ۷ روز آخر (۷ سطل)؛
               null یعنی تله‌متری روزانه هنوز جمع نشده (ردیف قدیمی) → شواهد ناکافی. */
            $win7 = null; $win7Days = 0;
            if (is_array($row['d'] ?? null)) {
                $win7 = 0;
                foreach ($row['d'] as $dk => $dn) { if ($dk >= $win7From) { $win7 += (int)$dn; $win7Days++; } }
            }
            $rows[] = [
                'key' => (string)$key,
                'win7' => $win7,
                'win7Days' => $win7Days,
                'pushes' => (int)($row['n'] ?? 0),
                'bytesTotal' => (int)($row['bytes'] ?? 0),
                'avgBytes' => ((int)($row['n'] ?? 0) > 0) ? (int)round(((int)($row['bytes'] ?? 0)) / max(1,(int)($row['n'] ?? 1))) : 0,
                'conflicts' => (int)($row['conflicts'] ?? 0),
                'rejects' => (int)($row['rejects'] ?? 0),
                'lastAt' => (string)($row['lastAt'] ?? ''),
                'lastBy' => (string)($row['lastBy'] ?? '')
            ];
        }
        usort($rows, function($a,$b){ return ($b['pushes'] <=> $a['pushes']) ?: ($b['conflicts'] <=> $a['conflicts']); });
        echo json_encode(['ok' => true, 'since' => 'v34.8.12', 'win7From' => $win7From, 'keys' => count($rows), 'stats' => $rows], JSON_UNESCAPED_UNICODE);
        break;

    case 'sync_engine_flags':
        /* v34.8.42 (R4-گام۱ — RETIRE-LEGACY-SYNC): وضعیت پرچم‌های بازنشستگی موتور
           سینک legacy — فقط‌خواندنی؛ ادمین/رئیس. کلاینت این JSON را با TTL کش می‌کند. */
        verify_request();
        role_guard('users_write');
        $flagsFile = $data_dir . '/sync/engine_flags.json';
        $flagsPayload = is_file($flagsFile) ? (json_decode((string)file_get_contents($flagsFile), true) ?: []) : [];
        $offNow = is_array($flagsPayload['legacyPushOff'] ?? null) ? $flagsPayload['legacyPushOff'] : [];
        echo json_encode(['ok' => true, 'legacyPushOff' => $offNow, 'since' => 'v34.8.42'], JSON_UNESCAPED_UNICODE);
        break;

    case 'sync_engine_flag_set':
        /* v34.8.42 (R4-گام۱ — RETIRE-LEGACY-SYNC): کلید قطع PTF_LEGACY_PUSH_OFF برای
           یک کلید سینک. گیت شواهد: خاموش‌کردن push توده‌ای فقط با پنجرهٔ ۷روزهٔ ≈ صفر
           (win7 ≤ 3) یا force صریح + دلیل؛ هر تغییر با کاربر/زمان/دلیل ثبت و کاملاً
           بازگشت‌پذیر است (off=0). اثر گام ۱ = صفر به‌صورت پیش‌فرض (fail-open کلاینت). */
        verify_request();
        role_guard('users_write');
        $fkey = clean($_POST['key'] ?? '', 80);
        $off = (($_POST['off'] ?? '') === '1');
        $reason = clean($_POST['reason'] ?? '', 200);
        $force = (($_POST['force'] ?? '') === '1');
        $by = clean($_POST['by'] ?? '', 80);
        if ($fkey === '' || !in_array($fkey, sync_all_keys(), true)) { echo json_encode(['ok' => false, 'error' => 'کلید خارج از دامنهٔ سینک است'], JSON_UNESCAPED_UNICODE); break; }
        $sdirEng = $data_dir . '/sync';
        if (!is_dir($sdirEng)) { mkdir($sdirEng, 0755, true); file_put_contents($sdirEng . '/.htaccess', "Deny from all\n"); }
        $statsEng = is_file($sdirEng . '/push_stats.json') ? (json_decode((string)file_get_contents($sdirEng . '/push_stats.json'), true) ?: []) : [];
        $win7now = null;
        if (isset($statsEng[$fkey]) && is_array($statsEng[$fkey]['d'] ?? null)) {
            $win7now = 0; $fromEng = date('Y-m-d', strtotime('-6 days'));
            foreach ($statsEng[$fkey]['d'] as $dkE => $dnE) { if ($dkE >= $fromEng) $win7now += (int)$dnE; }
        }
        if ($off && !$force && ($win7now === null || $win7now > 3)) {
            echo json_encode(['ok' => false, 'win7' => $win7now, 'error' => ($win7now === null
                ? 'شواهد پنجرهٔ ۷روزه برای این کلید موجود نیست (تله‌متری روزانه از v34.8.42 جمع می‌شود) — برای عبور، force همراه دلیل لازم است'
                : 'پنجرهٔ ۷روزهٔ push توده‌ای این کلید صفر نیست (' . $win7now . ' بار) — برای عبور، force همراه دلیل لازم است')], JSON_UNESCAPED_UNICODE);
            break;
        }
        if ($off && $force && mb_strlen($reason) < 5) { echo json_encode(['ok' => false, 'error' => 'عبور اجباری نیازمند دلیل ثبت‌شدنی است (حداقل ۵ نویسه)'], JSON_UNESCAPED_UNICODE); break; }
        $flagsFileEng = $sdirEng . '/engine_flags.json';
        $payloadEng = is_file($flagsFileEng) ? (json_decode((string)file_get_contents($flagsFileEng), true) ?: []) : [];
        if (!is_array($payloadEng['legacyPushOff'] ?? null)) $payloadEng['legacyPushOff'] = [];
        if ($off) $payloadEng['legacyPushOff'][$fkey] = ['at' => date('Y-m-d H:i:s'), 'by' => $by, 'reason' => $reason, 'win7AtSet' => $win7now];
        else unset($payloadEng['legacyPushOff'][$fkey]);
        $payloadEng['updatedAt'] = date('Y-m-d H:i:s');
        $tmpEng = $flagsFileEng . '.tmp.' . bin2hex(random_bytes(4));
        if (@file_put_contents($tmpEng, json_encode($payloadEng, JSON_UNESCAPED_UNICODE), LOCK_EX) === false) { @unlink($tmpEng); echo json_encode(['ok' => false, 'error' => 'نوشتن فایل پرچم ناموفق بود'], JSON_UNESCAPED_UNICODE); break; }
        @rename($tmpEng, $flagsFileEng);
        echo json_encode(['ok' => true, 'key' => $fkey, 'off' => $off, 'win7' => $win7now, 'legacyPushOff' => $payloadEng['legacyPushOff']], JSON_UNESCAPED_UNICODE);
        break;

    case 'sessions_list':
        /* v34.8.46 (R6/T7-ب): نشست‌های فعال — فقط متادیتا (بدون مقدار توکن)؛ ادمین/رئیس */
        verify_request();
        role_guard('users_write');
        $sessNow = time();
        $sessRows = [];
        foreach (auth_load_tokens() as $tS => $iS) {
            if (!is_array($iS) || (int)($iS['exp'] ?? 0) < $sessNow) continue;
            $sessRows[] = [
                'user' => (string)($iS['user'] ?? ''),
                'role' => (string)($iS['role'] ?? ''),
                'iat' => (int)($iS['iat'] ?? 0),
                'exp' => (int)($iS['exp'] ?? 0),
                'ip' => (string)($iS['ip'] ?? ''),
                'current' => hash_equals((string)$tS, auth_get_header_token()),
            ];
        }
        usort($sessRows, function ($a, $b) { return strcmp((string)$b['iat'], (string)$a['iat']); });
        echo json_encode(['ok' => true, 'sessions' => $sessRows, 'count' => count($sessRows)], JSON_UNESCAPED_UNICODE);
        break;

    case 'sessions_revoke':
        /* v34.8.46 (R6/T7-ب): ابطال گروهی توکن‌ها — «همه» یا یک کاربر؛
           نشست همین ادمین (توکن درخواست‌کننده) همیشه زنده می‌ماند تا خودش لاک‌اوت نشود. */
        verify_request();
        role_guard('users_write');
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
            http_response_code(405);
            echo json_encode(['ok' => false, 'error' => 'method_not_allowed']);
            break;
        }
        $revTarget = clean($_POST['user'] ?? 'all', 80);
        $revKeep = auth_get_header_token();
        $revMe = auth_verify_token($revKeep);
        $revUser = is_array($revMe) ? (string)($revMe['user'] ?? '') : '(unknown)';
        $revTokens = auth_load_tokens();
        $revNow = time();
        $revokedN = 0;
        foreach ($revTokens as $tR => $iR) {
            if ($tR === $revKeep) continue;
            if (!is_array($iR) || (int)($iR['exp'] ?? 0) < $revNow) continue;
            if ($revTarget !== 'all' && strcasecmp((string)($iR['user'] ?? ''), $revTarget) !== 0) continue;
            unset($revTokens[$tR]);
            $revokedN++;
        }
        auth_save_tokens($revTokens);
        twofa_log('sessions_revoked', $revUser, ($revTarget === 'all' ? 'all' : $revTarget) . ' — ' . $revokedN . ' token(s)');
        echo json_encode(['ok' => true, 'revoked' => $revokedN, 'target' => $revTarget], JSON_UNESCAPED_UNICODE);
        break;

    case 'get_backup':
        verify_request();
        role_guard('users_write'); // فقط ادمین/رییس
        $name = basename(clean($_REQUEST['name'] ?? '', 80));
        if (!preg_match('/^(hourly-latest|weekly-latest|monthly-latest|daily-\d{4}-\d{2}-\d{2}|suspect-\d{4}-\d{2}-\d{2}-\d{6})\.json(\.gz)?$/', $name)) { /* v15.0 US-384: suspect برای بررسی ادمین */
            echo json_encode(['ok' => false, 'error' => 'نام فایل نامعتبر']); break;
        }
        $f = $data_dir . '/backups/' . $name;
        if (!file_exists($f)) { echo json_encode(['ok' => false, 'error' => 'یافت نشد']); break; }
        // v122.3: فایل‌های gz به‌صورت شفاف باز می‌شوند — کلاینت همیشه JSON خام می‌گیرد
        if (substr($name, -3) === '.gz' && function_exists('readgzfile')) readgzfile($f);
        else readfile($f);
        break;

    // ===== US-151 فاز ۲: همگام‌سازی کل داده CRM بین دستگاه‌ها =====
    // مدل: هر کلید یک فایل + نسخه (rev) سراسری؛ آخرین نویسنده می‌برد + ثبت زمان/کاربر
    case 'data_push':
        // v31.7.4 BUG-AUDIT-009 FIXED: verify_request is redundant here because
        // token verification is already done above for all sensitive actions including data_push.
        // Removing redundant call to avoid confusion.
        // verify_request(); // REMOVED - already verified above
        // همه نقش‌های CRM می‌نویسند (حسابدار فاکتور، فروش لید و…)؛ session سروری کامل در فاز ۳
        $raw = file_get_contents('php://input');
        if (strlen($raw) > 40 * 1048576) { echo json_encode(['ok' => false, 'error' => 'حجم بیش از حد']); break; }
        $j = json_decode($raw, true);
        if (!$j || !isset($j['data']) || !is_array($j['data'])) { echo json_encode(['ok' => false, 'error' => 'ساختار نامعتبر']); break; }
        $allowed_keys = sync_all_keys();
        $role_sync_keys = sync_allowed_keys_for_role($client_role);
        $forbidden_keys = [];
        $sdir = $data_dir . '/sync';
        if (!is_dir($sdir)) { mkdir($sdir, 0755, true); file_put_contents($sdir . '/.htaccess', "Deny from all\n"); }
        $meta_file = $sdir . '/meta.json';
        $meta = file_exists($meta_file) ? (json_decode(file_get_contents($meta_file), true) ?: []) : [];
        $saved = 0;
        /* ACK per-key: کلاینت فقط کلیدی را از صف محلی حذف می‌کند که سرور صراحتاً
           تأیید کرده است. صرف ok بودن پاسخ کافی نیست؛ ممکن است کلید به‌دلیل سپر
           داده‌صفر، نقش، یا payload نامعتبر ذخیره نشده باشد. */
        $saved_keys = [];
        $skipped_keys = [];
        $dbWriteFailed = false; /* v33.22.0: شکست نوشتن DB در mode=mysql → کل پاسخ ناموفق + retry */
        $rejected = []; /* v14.7 US-382 */
        /* v34.39.78 (REJECT-REASONS): دلیل دقیق هر رد/ردیف‌شدن به کلاینت برمی‌گردد تا
           «تلاش مجدد» بتواند تصمیم درست بگیرد (تکرار بی‌پایان vs. تسلیم آگاهانه) و
           کاربر در پنل عیب‌یابی ببیند چرا کلیدش تأیید نمی‌شود. */
        $rejectReasons = [];
        $skipReasons = [];
        $conflicts = []; $conflictData = []; $protectedConflicts = []; $krevs = []; /* v15.0 US-384 + v34.8.5 finance protection */
        $massBlocked = []; /* v34.38.12 MASS-DELETE-SHIELD: کلید ⇒ گزارش حذف انبوهِ مسدودشده */
        $staleKept = []; /* v34.39.62 STALE-PUSH: کلید ⇒ شناسه‌هایی که push بدون base می‌خواست بی‌سنگ‌قبر حذف کند */
        $offersAdopted = []; /* v34.39.66 RIAL-COMPANION-ADOPT: کلید ⇒ شمارهٔ همراه‌هایی که مهر سرور گرفتند */
        /* A client can never turn off the data-loss safeguards by setting this flag.
           Only the two top administrative roles may explicitly request a wipe. */
        $allow_wipe = !empty($j['allow_wipe']);
        if ($allow_wipe && !in_array($client_role, ['admin','chairman'], true)) {
            http_response_code(403);
            echo json_encode(['ok'=>false,'error'=>'wipe_permission_denied'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $restore = !empty($j['restore']); /* بازگردانی کامل سرور */
        if ($restore && !in_array($client_role, ['admin','chairman'], true)) { http_response_code(403); echo json_encode(['ok'=>false,'error'=>'restore_permission_denied']); break; }
        $base = (isset($j['base']) && is_array($j['base'])) ? $j['base'] : null; /* v15.0: نسخه‌ای که کلاینت از هر کلید می‌شناسد */
        /* ===== v31.7.3 BUG-AUDIT-001-SYNC-RACE: flock برای meta.json =====
           جلوگیری از race condition بین دو data_push همزمان. بدون flock:
           Device A و B هر دو meta را rev=5 می‌خوانند → هر دو rev=6 می‌نویسند → lost update.
           با flock: دومی منتظر می‌ماند تا اولی تمام شود و rev واقعی را می‌بیند. */
        $metaLock = @fopen($meta_file . '.lock', 'c+');
        if (!$metaLock || !@flock($metaLock, LOCK_EX)) {
            if ($metaLock) @fclose($metaLock);
            http_response_code(503);
            echo json_encode(['ok'=>false,'error'=>'sync_lock_unavailable','needRetry'=>true], JSON_UNESCAPED_UNICODE);
            break;
        }
        /* re-read meta only after the shared lock is definitely held */
        $meta = file_exists($meta_file) ? (json_decode(file_get_contents($meta_file), true) ?: []) : [];
        /* v34.8.6/F0-1: همهٔ کلیدهای موفق یک data_push یک watermark مشترک می‌گیرند.
           پیش از این هر کلید با rev قبلی خودش +۱ نوشته می‌شد و global rev جداگانه
           جلو می‌رفت؛ نتیجه همان ناهماهنگی مشاهده‌شده بین global و krevs کلاینت بود. */
        $pushNextRev = (int)($meta['_global']['rev'] ?? 0) + 1;
        /* v34.7.43: اگر process فرمان فروش پس از انتشار بخشی از projectionها قطع شده
           باشد، WAL باید ابتدا توسط همان sales-domain و زیر همین lock بازیابی شود.
           data_push عمومی حق ندارد snapshot کامل دیگری را روی تراکنش نیمه‌تمام بنویسد. */
        $pendingSalesTx = glob($sdir . '/.sales-tx-*.json') ?: [];
        if ($pendingSalesTx) {
            if ($metaLock) { @flock($metaLock, LOCK_UN); @fclose($metaLock); }
            http_response_code(503);
            echo json_encode(['ok'=>false,'error'=>'pending_sales_transaction_recovery','needRetry'=>true], JSON_UNESCAPED_UNICODE);
            break;
        }
        /* v33.22.0: خواندن از مسیر یکپارچه (در mode=mysql از دیتابیس) */
        $serverArchiveJson = sync_key_read($sdir, 'ptf_crm_deleted_archive');
        if ($serverArchiveJson === null) $serverArchiveJson = '[]';
        $incomingArchiveJson = isset($j['data']['ptf_crm_deleted_archive']) && is_string($j['data']['ptf_crm_deleted_archive']) ? $j['data']['ptf_crm_deleted_archive'] : '[]';
        /* v34.39.56 (OFFER-STATUS-WF): مبنای «پیش از push» برای دو کار: ① پیام گروه فقط
           یک‌بار و بعد از پایان حلقه صادر شود (نه وسط حلقه و نه از روی اسنپ‌شات
           کلاینت) ② مشخص شود کدام پیشنهاد در همین push تغییری کرده تا خط «رویداد»
           پیام بتواند همان پیشنهاد را نام ببرد. restore/allow_wipe مثل قبل مستثنا. */
        $wfPushKeysTouched = (isset($j['data']['ptf_crm_rfqs']) || isset($j['data']['ptf_crm_offers'])) && !$restore && !$allow_wipe;
        $rfqBeforePush = null; $offersBeforePush = [];
        if ($wfPushKeysTouched && ptf_rfq_notify_enabled()) {
            $rfqBeforePush = json_decode((string)(sync_key_read($sdir, 'ptf_crm_rfqs') ?? '[]'), true);
            if (!is_array($rfqBeforePush)) $rfqBeforePush = null;
            $tmpOff = json_decode((string)(sync_key_read($sdir, 'ptf_crm_offers') ?? '[]'), true);
            if (is_array($tmpOff)) foreach ($tmpOff as $bo) if (is_array($bo) && (string)($bo['no'] ?? '') !== '')
                $offersBeforePush[(string)$bo['no']] = strtolower(trim((string)($bo['st'] ?? ''))) . '|' . strtolower(trim((string)($bo['tst'] ?? '')));
        }
        foreach ($j['data'] as $k => $v) {
            if (!in_array($k, $allowed_keys, true)) { $skipped_keys[] = $k; $skipReasons[$k] = 'not_syncable_key'; continue; }
            if (!in_array($k, $role_sync_keys, true)) { $forbidden_keys[] = $k; continue; }
            if (!is_string($v) || strlen($v) > 8 * 1048576) { $skipped_keys[] = $k; $skipReasons[$k] = (is_string($v) ? 'payload_too_large' : 'payload_not_string'); continue; }
            /* Restore تاییدشده باید snapshot انتخابی را authoritative کند؛ tombstone جدیدتر
               سرور نباید رکوردهای همان بک‌آپ را دوباره حذف کند. */
            $v = sync_apply_tombstones($k, $v, $restore ? '' : $serverArchiveJson, $incomingArchiveJson);
            /* ═══ v34.39.30 (CONTACT-ROOTS R7): اتحاد رکوردبه‌رکوردِ فیلدهای تماس —
               کلید غایب پر می‌شود (R6) و رکوردِ کهنهٔ «کلید حاضر» دیگر شماره‌های
               تازهٔ سرور را با بازنویسیِ wholesale پاک نمی‌کند (UNION/LWW بر اساس
               تازگی و مبنای رکورد؛ هم‌معنای entity_upsert). */
            if (!$restore && !$allow_wipe && ($k === 'ptf_crm_customers' || $k === 'ptf_crm_suppliers')) {
                $cfMerged = sync_contact_records_merge($v, sync_key_read($sdir, $k) ?: '[]');
                if ($cfMerged !== null) $v = $cfMerged;
            }
            /* v34.8.7: کلیدهای مشترکِ union پیش از بررسی base merge سروری می‌گیرند؛
               تعارضِ base برای آنها بی‌معناست چون نتیجهٔ merge نویسندهٔ هیچ دستگاهی را
               نمی‌پاکاند و ACK صادقانه است. */
            $isSharedUnion = (!$restore && !$allow_wipe && sync_shared_union_key($k));
            if ($isSharedUnion) {
                $serverUnionJson = sync_key_read($sdir, $k);
                $mergedUnionJson = sync_union_merge_shared_key($k, $v, $serverUnionJson);
                if ($mergedUnionJson !== null) $v = $mergedUnionJson;
            }
            /* v34.38.12 (MASS-DELETE-SHIELD): حذف انبوهِ بدون سنگ‌قبر = تعارض، نه ذخیره.
               نسخهٔ سرور برگردانده می‌شود تا کلاینت merge کند و اجتماع را بفرستد. */
            if (!$restore && !$allow_wipe && !$isSharedUnion) {
                $mdExisting = sync_key_read($sdir, $k);
                if ($mdExisting !== null) {
                    $mdReport = sync_mass_deletion_report($k, $v, $mdExisting, $serverArchiveJson, $incomingArchiveJson);
                    /* v34.39.17: سپر تو‌در‌تو برای object تأمین — پرداخت/فاکتور غایب بدون سنگ‌قبر */
                    if ($mdReport === null && $k === 'ptf_crm_supplier_finance') {
                        $mdReport = sync_sf_nested_mass_deletion_report($v, $mdExisting, $serverArchiveJson, $incomingArchiveJson);
                    }
                    if ($mdReport !== null) {
                        sync_log_blocked_deletion($sdir, $k, $mdReport, $j['by'] ?? '');
                        $massBlocked[$k] = $mdReport;
                        $rejected[] = $k;
                        $rejectReasons[$k] = 'mass_deletion_shield';
                        $conflicts[] = $k;
                        /* برای SF: conflict data = merge محفوظ server∪incoming تا پرداخت زنده نماند گم */
                        if ($k === 'ptf_crm_supplier_finance') {
                            $sfMerged = sync_merge_supplier_finance_snapshot($v, $mdExisting);
                            $conflictData[$k] = sync_apply_tombstones($k, $sfMerged !== null ? $sfMerged : $mdExisting, $serverArchiveJson, $incomingArchiveJson);
                        } else {
                            $conflictData[$k] = sync_apply_tombstones($k, $mdExisting, $serverArchiveJson, $incomingArchiveJson);
                        }
                        $krevs[$k] = (int)($meta[$k]['rev'] ?? 0);
                        continue;
                    }
                }
            }
            /* v34.39.62 (BOT-MSG-P2-9): push بدون شاهد نسخه حق حذف ندارد — ردیف‌های
               غایب از سرور برمی‌گردند (جزئیات در sync_stale_push_keep_missing). */
            if (!$restore && !$allow_wipe && !$isSharedUnion && ($base === null || !array_key_exists($k, $base))) {
                $staleExisting = sync_key_read($sdir, $k);
                if ($staleExisting !== null) {
                    $staleKeptRows = sync_stale_push_keep_missing($k, $v, $staleExisting, $serverArchiveJson, $incomingArchiveJson);
                    if ($staleKeptRows !== null) {
                        $v = $staleKeptRows['json'];
                        $staleKept[$k] = $staleKeptRows['ids'];
                    }
                }
            }
            /* v31.8 BUG-OFFER-SYNC-INTEGRITY-001: do not accept a stale client
               payload that increases duplicate offer lines. Existing corrupted
               records are deliberately not auto-mutated here; repair is explicit. */
            if (!$restore && $k === 'ptf_crm_offers') {
                /* v33.22.0: مسیر یکپارچه (mysql → DB) */
                $serverOffersJson = sync_key_read($sdir, 'ptf_crm_offers');
                if ($serverOffersJson === null) $serverOffersJson = '[]';
                /* v34.39.66 (RIAL-COMPANION-ADOPT): پیش از گارد یکپارچگی، همراه‌های
                   بی‌مهرِ پدرثبت‌شده را همین‌جا رسمی می‌کنیم؛ وگرنه یک ردیف همراه،
                   کل پیشنهادهای دستگاه را برای همیشه از سینک خارج می‌کرد و
                   پروجکشن بعدی فرمان، آن را بی‌صدا حذف می‌کرد. */
                $adoptedNos = [];
                $adoptRows = sync_offers_adopt_companions($v, $serverOffersJson, (string)($j['by'] ?? ''));
                if (is_array($adoptRows) && !empty($adoptRows['adopted'])) {
                    $v = $adoptRows['json'];
                    $adoptedNos = $adoptRows['adopted'];
                    $offersAdopted[$k] = $adoptedNos;
                    try { @error_log('[PTF] offers_adopt key=' . $k . ' nos=' . implode(',', $adoptedNos) . ' by=' . (string)($j['by'] ?? '')); } catch (Throwable $eAdoptLog) {}
                }
                if (sync_offers_payload_introduces_duplicates($v, $serverOffersJson) || sync_offers_payload_has_unregistered_new($v, $serverOffersJson, $adoptedNos)) {
                    $rejected[] = $k;
                    $rejectReasons[$k] = 'offers_integrity_conflict';
                    $conflicts[] = $k;
                    $conflictData[$k] = $serverOffersJson;
                    $krevs[$k] = (int)($meta[$k]['rev'] ?? 0);
                    continue;
                }
            }
            /* ===== v15.0 (US-384 — رفع ریشه‌ای Lost Update، کیس استادی «حذف پیش‌نویس با رفرش کاربر دوم»):
               اگر کلاینت نسخه‌ای قدیمی‌تر از سرور را مبنا گرفته باشد (دستگاه دیگری بعد از او نوشته)،
               نوشتن کورکورانه رد می‌شود؛ نسخه فعلی سرور برگردانده می‌شود تا کلاینت با ptfSmartMerge
               ادغام و دوباره ارسال کند — هیچ رکوردی از هیچ دستگاهی گم نمی‌شود.
               (کلاینت‌های قدیمی بدون base مثل قبل پذیرفته می‌شوند — سازگاری عقب‌رو دوره گذار) ===== */
            $curRev = (int)($meta[$k]['rev'] ?? 0);
            $isProtectedFinanceKey = in_array($k, ['ptf_crm_opex','ptf_crm_sharetx','ptf_crm_shareholders'], true);
            if (!$isSharedUnion && !$restore && !$allow_wipe && $base !== null && array_key_exists($k, $base) && (int)$base[$k] < $curRev) {
                $conflicts[] = $k;
                /* v33.22.0: مسیر یکپارچه (mysql → DB) */
                $cfVal = sync_key_read($sdir, $k);
                if ($isProtectedFinanceKey) {
                    /* A stale finance writer must receive the protected merge immediately.
                       Sending the raw server value through generic timestamp merge first can
                       keep forged server-owned fields in the local retry for one more cycle. */
                    $protectedConflicts[] = $k;
                    $protectedConflictJson = sync_merge_protected_finance_snapshot($k, $v, $cfVal === null ? '[]' : $cfVal);
                    if ($protectedConflictJson === null) {
                        $rejected[] = $k;
                        $rejectReasons[$k] = 'protected_finance_merge';
                        $protectedConflictJson = $cfVal === null ? '[]' : $cfVal;
                    }
                    $conflictData[$k] = sync_apply_tombstones($k, $protectedConflictJson, $serverArchiveJson, $incomingArchiveJson);
                } elseif ($k === 'ptf_crm_supplier_finance' && $cfVal !== null) {
                    /* v34.39.17: conflict SF → merge محفوظ تا پرداخت دستگاه stale از بین نرود و پرداخت سرور حفظ شود */
                    $sfCf = sync_merge_supplier_finance_snapshot($v, $cfVal);
                    $conflictData[$k] = sync_apply_tombstones($k, $sfCf !== null ? $sfCf : $cfVal, $serverArchiveJson, $incomingArchiveJson);
                } elseif ($cfVal !== null) {
                    $conflictData[$k] = sync_apply_tombstones($k, $cfVal, $serverArchiveJson, $incomingArchiveJson); /* legacy UAT token: $conflictData[$k] = file_get_contents($cf); */
                }
                $krevs[$k] = $curRev;
                continue;
            }
            /* OPEX/sharetx use merge-on-server even when the caller is a legacy client
               without `base`. If protection changes the submitted snapshot, return a
               conflict instead of silently ACKing a local cache that still lacks rows. */
            if (!$restore && !$allow_wipe && $isProtectedFinanceKey) {
                $serverFinanceJson = sync_key_read($sdir, $k);
                if ($serverFinanceJson === null) $serverFinanceJson = '[]';
                $protectedFinanceJson = sync_merge_protected_finance_snapshot($k, $v, $serverFinanceJson);
                if ($protectedFinanceJson === null) {
                    $rejected[] = $k; $rejectReasons[$k] = 'protected_finance_merge'; $krevs[$k] = $curRev; continue;
                }
                if (!hash_equals(sync_finance_snapshot_signature($v), sync_finance_snapshot_signature($protectedFinanceJson))) {
                    $conflicts[] = $k; $protectedConflicts[] = $k; $conflictData[$k] = $protectedFinanceJson; $krevs[$k] = $curRev; continue;
                }
                $v = $protectedFinanceJson;
            }
            /* v34.9.2 (RCA حذف بی‌صدای opexTpl — ۲۰۲۶-۰۸-۳۰): تنظیمات یکجا replace می‌شود؛
               کلاینتی که opexTpl را ندارد (قدیمی/ناقص) نباید قالب‌های تکرارشوندهٔ سرور را
               بی‌صدا صفر کند. incomingِ فاقد/خالیِ opexTpl ⇒ حفظ نسخهٔ سرور. */
            /* v34.39.17 (SF-PAYMENT-LOST): supplier_finance هرگز full-replace خام نیست —
               حتی با base سالم، union سطری با سرور جلوی lost-update تک‌پرداخت را می‌گیرد. */
            if (!$restore && !$allow_wipe && $k === 'ptf_crm_supplier_finance') {
                $serverSfJson = sync_key_read($sdir, $k);
                if ($serverSfJson !== null) {
                    $mergedSf = sync_merge_supplier_finance_snapshot($v, $serverSfJson);
                    if ($mergedSf !== null) {
                        /* tombstone پس از merge — وگرنه purge آرشیو می‌تواند با ردیف سرور برگردد */
                        $v = sync_apply_tombstones($k, $mergedSf, $restore ? '' : $serverArchiveJson, $incomingArchiveJson);
                    }
                }
            }
            if ($k === 'ptf_crm_settings') {
                $incSettings = json_decode($v, true);
                if (is_array($incSettings) && empty($incSettings['opexTpl'])) {
                    $srvSettingsJson = sync_key_read($sdir, 'ptf_crm_settings');
                    if ($srvSettingsJson !== null) {
                        $srvSettings = json_decode($srvSettingsJson, true);
                        if (is_array($srvSettings) && !empty($srvSettings['opexTpl'])) {
                            $incSettings['opexTpl'] = $srvSettings['opexTpl'];
                            $patched = json_encode($incSettings, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                            if (is_string($patched)) $v = $patched;
                        }
                    }
                }
            }
            /* ===== v14.7 (US-382 — سپر ضد داده‌صفر): فهرست خالی روی داده ناخالی هرگز پذیرفته نمی‌شود
               مگر با فلگ صریح allow_wipe (Go-Live) یا restore (بازگردانی ادمین). ===== */
            if (!$allow_wipe && !$restore && !$isSharedUnion) { /* v34.9.2 (RCA avatars): union-merge خروجی خالی را «پاک‌سازی» حساب نمی‌کند؛ سپر نباید ACK همگرایی را برای همیشه ببندد */
                $newArr = json_decode($v, true);
                if (is_array($newArr) && count($newArr) === 0) {
                    /* v33.22.0: مسیر یکپارچه (mysql → DB) */
                    $exVal = sync_key_read($sdir, $k);
                    if ($exVal !== null) {
                        $exArr = json_decode($exVal, true);
                        if (is_array($exArr) && count($exArr) > 0) { $rejected[] = $k; $rejectReasons[$k] = 'empty_array_shield'; continue; }
                    }
                }
            }
            /* v33.22.0: نوشتن یکپارچه (فایل همیشه + MySQL با توجه به mode).
               در mode=mysql شکست DB یعنی منبع حقیقت ذخیره نشده → کل پاسخ ناموفق + retry کلاینت. */
/* v34.39.55 (RFQ-PHANTOM-NOTIFY): snapshot کامل کلاینت ممکن است کهنه باشد؛ پیش از
نوشتن، فیلدهای مشتق گردش کار (wf/stxt/wfUpdatedAtISO/wfLog) ردیف‌هایی که سرور نسخهٔ
تازه‌ترشان را دارد از نسخهٔ سرور بازگردانده می‌شود. بدون این، همان واگرداییِ کهنه
به‌عنوان «تغییر وضعیت» به نام کاربرِ push به گروه اعلام می‌شد. قاعدهٔ مشترک با
entity_upsert در rfq-notify-lib.php است. restore/allow_wipe صریحاً مستثنا هستند. */
if ($k === 'ptf_crm_rfqs' && !$restore && !$allow_wipe) {
$wfServerRows = json_decode((string)(sync_key_read($sdir, $k) ?? '[]'), true);
$wfIncomingRows = json_decode($v, true);
if (is_array($wfServerRows) && is_array($wfIncomingRows)) {
$wfMergedRows = ptf_rfq_workflow_merge_snapshot($wfIncomingRows, $wfServerRows);
if ($wfMergedRows !== null) {
$wfMergedJson = json_encode($wfMergedRows, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if (is_string($wfMergedJson)) $v = $wfMergedJson;
}
}
}
/* v34.39.56 (OFFER-STATUS-WF): اعلانِ وسط این حلقه حذف شد — پیام از روی «اسنپ‌شات
   کلاینت» صادر می‌شد، پیش از آن‌که کلید offers همان push نشسته باشد و بدون هیچ
   بازخوانی سروریٔ گردش‌کار. حالا بعد از پایان حلقه، از وضعیت نهایی و از مبنای
   پیش از push صادر می‌شود (پست‌پاس پایین). */
            if (!sync_key_write($sdir, $k, $v, $pushNextRev)) { $dbWriteFailed = true; break; }
            $meta[$k] = ['rev' => $pushNextRev, 't' => date('Y-m-d H:i:s'), 'by' => clean($j['by'] ?? '', 60)];
            $krevs[$k] = $pushNextRev;
            /* v34.39.62: ردیف‌هایی که به‌خاطر push کهنه حفظ شدند باید به همان دستگاه هم
               برگردند؛ نسخهٔ ذخیره‌شده مثل الگوی سپر حذف انبوه در conflictData می‌آید تا
               کلاینت merge کند و dirty نماند (وگرنه آن دستگاه بی‌خبر عقب می‌ماند). */
            if (isset($staleKept[$k]) && !isset($conflictData[$k])) { $conflictData[$k] = $v; $conflicts[] = $k; }
            $saved_keys[] = $k;
            $saved++;
        }
        /* v34.39.56 (OFFER-STATUS-WF) — پست‌پاس گردش‌کار روی اسنپ‌شات «نهایی» همین push:
           تا امروز data_push فقط فیلدهای wf را از دستکاری اسنپ‌شات کهنه محافظت می‌کرد
           (v34.39.55) ولی هرگز از وضعیت تازهٔ پیشنهادها بازخوانی نمی‌کرد؛ تغییر وضعیت
           پیشنهاد از مسیر legacy (مسیر واقعی دراپ‌داون) روی سرور می‌نشست اما وضعیت
           درخواست تا یک نوشتنِ نامرتبطِ بعدی همان قبلی می‌ماند — و آن نوشتنِ بعدی با
           محاسبهٔ غلطِ کلاینت (WF10) به نام هر کسی که بود اعلام می‌شد. حالا:
           ① wf هر درخواست با موتور واحد از پیشنهادهای نهایی بازخوانی می‌شود
           ② پیام گروه یک‌بار، از مبنای پیش از push و به نام فرستندهٔ همین push
              (کاربر توکن واکشی‌شده، به‌نام نمایشی) صادر می‌شود. */
        if ($wfPushKeysTouched && empty($dbWriteFailed)) {
            try {
                $finalRfqs = json_decode((string)(sync_key_read($sdir, 'ptf_crm_rfqs') ?? '[]'), true);
                if (is_array($finalRfqs)) {
                    $wfUsers = json_decode((string)(sync_key_read($sdir, 'ptf_crm_users') ?? '[]'), true);
                    $wfActor = ptf_rfq_notify_resolve_actor((string)($auth_info['user'] ?? ''), is_array($wfUsers) ? $wfUsers : []);
                    /* v34.39.62 (BOT-MSG-P2-9): پیشنهادها هم گردش‌کار را می‌سازند. پیش از این
                       بازخوانی فقط با حضور ptf_crm_rfqs در همان push انجام می‌شد؛ push ای که
                       فقط وضعیت پیشنهاد را عوض می‌کرد، wf را روی مقدار کهنه می‌گذاشت و
                       «وضعیت قبلی» همهٔ پیام‌های بعدی همان درخواست غلط می‌شد. */
                    if (in_array('ptf_crm_rfqs', $saved_keys, true) || in_array('ptf_crm_offers', $saved_keys, true)) {
                        $finalOffers = json_decode((string)(sync_key_read($sdir, 'ptf_crm_offers') ?? '[]'), true);
                        if (is_array($finalOffers)) {
                            $wfNeedDelivery = false;
                            foreach ($finalOffers as $wo) if (is_array($wo) && strtolower(trim((string)($wo['st'] ?? ''))) === 'won') { $wfNeedDelivery = true; break; }
                            $wfProjects = $wfNeedDelivery ? (json_decode((string)(sync_key_read($sdir, 'ptf_crm_projects') ?? '[]'), true) ?: []) : [];
                            $wfInvoices = $wfNeedDelivery ? (json_decode((string)(sync_key_read($sdir, 'ptf_crm_invoices') ?? '[]'), true) ?: []) : [];
                            /* رویداد مولّد هر درخواست: اولین پیشنهادِ همین push که وضعیتش عوض شده */
                            $wfOfferEvent = function (array $rfq) use ($finalOffers, $offersBeforePush) {
                                $aliases = ptf_rfq_workflow_aliases($rfq);
                                $stL = ['draft'=>'پیش‌نویس','registered'=>'ثبت‌شده','sent'=>'ارسال‌شده','approved'=>'تاییدشده','rejected'=>'رد شده','revise'=>'نیاز به اصلاح','won'=>'برنده','lost'=>'بازنده'];
                                foreach ($finalOffers as $fo) {
                                    if (!is_array($fo)) continue;
                                    $inq = trim((string)($fo['inqNo'] ?? ''));
                                    if ($inq === '' || !in_array($inq, $aliases, true)) continue;
                                    $nowSt = strtolower(trim((string)($fo['st'] ?? ''))) . '|' . strtolower(trim((string)($fo['tst'] ?? '')));
                                    $no = (string)($fo['no'] ?? '');
                                    if ($no !== '' && ($offersBeforePush[$no] ?? null) !== $nowSt) {
                                        $eff = strtolower(trim((string)(($fo['tst'] ?? '') !== '' ? $fo['tst'] : ($fo['st'] ?? ''))));
                                        return 'تغییر وضعیت پیشنهاد ' . $no . ' ← ' . ($stL[$eff] ?? $eff);
                                    }
                                }
                                return 'بازخوانی خودکار گردش‌کار از وضعیت پیشنهادها';
                            };
                            $wfNow = gmdate('Y-m-d\TH:i:s\Z');
                            $wfAny = false;
                            foreach ($finalRfqs as &$wfRowRef) {
                                if (!is_array($wfRowRef)) continue;
                                /* ردیف میراثیِ بدون wf یعنی WF10 — نرمال‌سازی خاموش، بدون لاگ/پیامِ جعلی */
                                if (trim((string)($wfRowRef['wf'] ?? '')) === '') $wfRowRef['wf'] = 'WF10';
                                if (ptf_rfq_workflow_apply_row($wfRowRef, $finalOffers, $wfProjects, $wfInvoices, $wfActor, $wfOfferEvent($wfRowRef), $wfNow)) $wfAny = true;
                            }
                            unset($wfRowRef);
                            if ($wfAny) {
                                $finalJson = json_encode($finalRfqs, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                                if (is_string($finalJson) && sync_key_write($sdir, 'ptf_crm_rfqs', $finalJson, $pushNextRev)) {
                                    $meta['ptf_crm_rfqs'] = ['rev' => $pushNextRev, 't' => date('Y-m-d H:i:s'), 'by' => clean($j['by'] ?? '', 60)];
                                    $krevs['ptf_crm_rfqs'] = $pushNextRev;
                                }
                            }
                        }
                    }
                    if (is_array($rfqBeforePush) && ptf_rfq_notify_enabled()) {
                        $wfFinalJson = json_encode($finalRfqs, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                        ptf_rfq_notify_enqueue(ptf_rfq_notify_events($rfqBeforePush, $finalRfqs, 'crm',
                            $wfActor, 'sync:' . $pushNextRev . ':' . hash('sha256', is_string($wfFinalJson) ? $wfFinalJson : '')));
                    }
                }
            } catch (Throwable $eWfPost) {}
        }
        if (!empty($dbWriteFailed)) {
            /* idempotent: meta نفرستاده می‌شود؛ کلاینت همان صف را دوباره می‌فرستد و مقادیر همان بازنویسی می‌شوند */
            if ($metaLock) { @flock($metaLock, LOCK_UN); @fclose($metaLock); }
            echo json_encode(['ok' => false, 'error' => 'خطا در ذخیره‌سازی دیتابیس — لطفاً دوباره تلاش کنید', 'needRetry' => true], JSON_UNESCAPED_UNICODE);
            break;
        }
        /* Do not advance the global watermark for an entirely rejected/skipped push. */
        if ($saved > 0) $meta['_global'] = ['rev' => $pushNextRev, 't' => date('Y-m-d H:i:s')];
        file_put_contents($meta_file, json_encode($meta, JSON_UNESCAPED_UNICODE), LOCK_EX);
        /* v34.8.12 (PHASE-C1 — اندازه‌گیری): تله‌متری push به تفکیک کلید زیر همان flock.
           مبنای اولویت‌بندی مهاجرت فاز C3 («نازک‌سازی») بر دادهٔ واقعی، نه حدس. */
        try {
            $statsFile = $sdir . '/push_stats.json';
            $stats = is_file($statsFile) ? (json_decode((string)file_get_contents($statsFile), true) ?: []) : [];
            $byUser = clean($j['by'] ?? '', 60);
            foreach (array_unique(array_merge($saved_keys, $rejected, $conflicts)) as $sk) {
                if (!is_string($sk) || $sk === '') continue;
                $row = $stats[$sk] ?? ['n'=>0,'bytes'=>0,'conflicts'=>0,'rejects'=>0];
                $row['n'] = (int)($row['n'] ?? 0) + 1;
                /* v34.8.42 (R4-گام۱ — RETIRE-LEGACY-SYNC): سطل روزانه برای پنجرهٔ
                   ۷روزهٔ تصمیمِ بازنشستگی موتور legacy؛ هرس به ۱۴ روز آخر. */
                $_today = date('Y-m-d');
                $_d = is_array($row['d'] ?? null) ? $row['d'] : [];
                $_d[$_today] = (int)($_d[$_today] ?? 0) + 1;
                $_cut = date('Y-m-d', strtotime('-13 days'));
                foreach ($_d as $_dk => $_dn) { if ($_dk < $_cut) unset($_d[$_dk]); }
                $row['d'] = $_d;
                if (isset($j['data'][$sk]) && is_string($j['data'][$sk])) $row['bytes'] = (int)($row['bytes'] ?? 0) + strlen($j['data'][$sk]);
                if (in_array($sk, $conflicts, true)) $row['conflicts'] = (int)($row['conflicts'] ?? 0) + 1;
                if (in_array($sk, $rejected, true)) $row['rejects'] = (int)($row['rejects'] ?? 0) + 1;
                $row['lastAt'] = date('Y-m-d H:i:s');
                $row['lastBy'] = $byUser;
                $stats[$sk] = $row;
            }
            if ($stats) {
                $tmpS = $statsFile . '.tmp.' . bin2hex(random_bytes(4));
                if (@file_put_contents($tmpS, json_encode($stats, JSON_UNESCAPED_UNICODE), LOCK_EX) !== false) @rename($tmpS, $statsFile);
            }
        } catch (Throwable $ePushStats) {}
        if ($metaLock) { @flock($metaLock, LOCK_UN); @fclose($metaLock); }
        $reportedRev = (int)($meta['_global']['rev'] ?? 0);
        echo json_encode(['ok' => true, 'saved' => $saved, 'savedKeys' => array_values(array_unique($saved_keys)), 'rev' => $reportedRev, 'rejected' => array_values(array_unique($rejected)),
            'skipped' => array_values(array_unique($skipped_keys)), 'forbidden' => array_values(array_unique($forbidden_keys)), 'role' => $client_role,
            'conflicts' => $conflicts, 'protectedConflicts' => array_values(array_unique($protectedConflicts)), 'serverData' => $conflictData, 'krevs' => $krevs,
            'rejectedReasons' => (object)$rejectReasons,
            'skippedReasons' => (object)$skipReasons,
            'massDeletionBlocked' => $massBlocked,
            'staleKept' => $staleKept,
            'offersAdopted' => $offersAdopted], JSON_UNESCAPED_UNICODE); /* v34.39.66: همراه‌های ریالی/ارزی که همین push مهر سرور گرفتند */ /* v34.39.62: ردیف‌های حفظ‌شده در برابر push کهنه */ /* v14.7 US-382 + v15.0 US-384 + per-key ACK + v34.38.12 سپر حذف انبوه */
        break;

    case 'data_pull':
        verify_request();
        $sdir = $data_dir . '/sync';
        $meta_file = $sdir . '/meta.json';
        $meta = file_exists($meta_file) ? (json_decode(file_get_contents($meta_file), true) ?: []) : [];
        $since = (int)($_REQUEST['since'] ?? 0);
        $globalRev = $meta['_global']['rev'] ?? 0;
        // اگر کلاینت به‌روز است، فقط rev برگردان (سبک برای polling)
        if ($since >= $globalRev) {
            /* Return metadata even for a fresh global response. A command response can
               stamp a global revision into client krevs while the server's per-key
               watermark remains lower; the client needs this authoritative map to
               repair its cursor without downloading payloads. */
            ptf_echo_json([
                'ok' => true,
                'rev' => $globalRev,
                'revision' => (int)$globalRev,
                'snapshotId' => 'S-' . (int)$globalRev,
                'fresh' => true,
                'meta' => $meta,
                'contract' => 'ptf-sync-v2',
                'snapshot' => [
                    'id' => 'S-' . (int)$globalRev,
                    'rev' => (int)$globalRev,
                    'delta' => false,
                    'complete' => true,
                    'keyList' => [],
                    'count' => 0,
                    'recordCount' => 0,
                    'bytes' => 0,
                    'checksum' => hash('sha256', ''),
                    'keys' => []
                ]
            ]);
            break;
        }
        /* ===== v33.21.0 (PTF-SCALE-P0 — سینک دلتا به‌ازای هرکلید، برای افزایش تعداد کاربران):
           کلاینت نقشهٔ rev هرکلید خود را با پارامتر krevs می‌فرستد؛ فقط کلیدهایی که روی سرور
           جدیدترند برمی‌گردند. پیش‌تر با بالارفتن rev سراسری «اسنپ‌شات کامل (~۴MB)» برای همه
           می‌رفت و ترافیک/CPU با تعداد کاربر خطی منفجر می‌شد.
           کلاینت قدیمی (بدون krevs) → رفتار قبلی (اسنپ‌شات کامل) — ۱۰۰٪ سازگار با عقب. ===== */
        $krevs = null;
        if (isset($_REQUEST['krevs']) && is_string($_REQUEST['krevs']) && $_REQUEST['krevs'] !== '') {
            $krj = json_decode($_REQUEST['krevs'], true);
            if (is_array($krj)) $krevs = $krj;
        }
        $out = [];
        $integrity = [];
        $integrityInvalid = null;
        $allowed_keys = sync_all_keys();
        $role_sync_keys = sync_allowed_keys_for_role($client_role);
        $serverArchiveJson = null; /* v33.21.0: خواندن تنبَل آرشیو — پول دلتای بدون‌تغییر دیگر فایل آرشیو را نمی‌خواند */
        foreach ($meta as $k => $m) {
            if ($k === '_global') continue;
            if (!in_array($k, $allowed_keys, true) || !in_array($k, $role_sync_keys, true)) continue;
            /* دلتا: کلیدی که rev سرورش از rev اعلامی کلاینت بزرگ‌تر نیست، دوباره فرستاده نمی‌شود */
            if ($krevs !== null && (int)($krevs[$k] ?? -1) >= (int)($m['rev'] ?? 0)) continue;
            /* v33.22.0: مسیر یکپارچه (در mode=mysql مقدار از دیتابیس خوانده می‌شود) */
            $kv = sync_key_read($sdir, $k);
            if ($kv === null) continue;
            if ($serverArchiveJson === null) { $tmpA = sync_key_read($sdir, 'ptf_crm_deleted_archive'); $serverArchiveJson = ($tmpA === null) ? '[]' : $tmpA; }
            $out[$k] = sync_apply_tombstones($k, $kv, $serverArchiveJson, '[]');
            $integrity[$k] = sync_payload_stats($out[$k]);
            unset($integrity[$k]['canonical']); /* رشتهٔ کمکی؛ منتشر نمی‌شود */
            /* یک payload معتبر باید حداقل JSON قابل‌parse باشد؛ دادهٔ خراب هرگز
               با ACK موفق به کلاینت ارسال نمی‌شود. */
            if ($integrity[$k]['kind'] === 'invalid') {
                $integrityInvalid = $k;
                unset($out[$k], $integrity[$k]);
            }
        }
        if ($integrityInvalid !== null) {
            ptf_echo_json(['ok' => false, 'error' => 'invalid_server_payload', 'key' => $integrityInvalid, 'rev' => $globalRev]);
            break;
        }
        $pullBytes = 0;
        $pullRecords = 0;
        foreach ($integrity as $pullStat) {
            $pullBytes += (int)($pullStat['bytes'] ?? 0);
            $pullRecords += (int)($pullStat['count'] ?? 0);
        }
        $pullSnapshot = [
            'id' => 'S-' . (int)$globalRev,
            'rev' => (int)$globalRev,
            'delta' => ($krevs !== null),
            'complete' => true,
            'keyList' => array_keys($integrity),
            'count' => count($integrity),
            'recordCount' => $pullRecords,
            'bytes' => $pullBytes,
            'checksum' => sync_snapshot_checksum($out),
            'keys' => $integrity
        ];
        ptf_echo_json([
            'ok' => true,
            'rev' => $globalRev,
            'revision' => (int)$globalRev,
            'snapshotId' => 'S-' . (int)$globalRev,
            'data' => $out,
            'meta' => $meta,
            'delta' => ($krevs !== null),
            'contract' => 'ptf-sync-v2',
            'snapshot' => $pullSnapshot
        ]);
        break;

    /* ===== v34.38.10 (SYNC-SNAPSHOT): manifest و chunkهای قابل ادامه =====
       این مسیر برای pull کامل اتمیک است؛ data_pull دلتا برای polling روزمره حفظ می‌شود.
       snapshot با rev سراسری pin می‌شود؛ اگر بین دو chunk سرور جلو برود، کلاینت
       snapshot را commit نمی‌کند و از ابتدا با rev تازه retry می‌نماید. */
    /* v34.38.11 (ATOMIC-PULL-COMPLETION — RCA «دریافت کامل CRM انجام نشد»):
       manifest دیگر «همه یا هیچ» نیست. کلید ناخوانا/غایب از فهرست snapshot خارج و
       در unavailable گزارش می‌شود؛ کلاینت بقیه را کامل می‌گیرد و برای آن کلید آخرین
       نسخهٔ سالم محلی را نگه می‌دارد (به‌جای شکست کل bootstrap به‌خاطر یک کلید).
       ضمناً payloadSha256/bytes همان رشتهٔ دقیقی است که chunkها بایت‌به‌بایت می‌دهند،
       بنابراین صحت‌سنجی کلاینت دیگر به هم‌ارزی json_encode پی‌اچ‌پی و JSON.stringify
       مرورگر وابسته نیست (ریشهٔ snapshot_checksum_mismatch). */
    case 'data_manifest':
        verify_request();
        $dm_sdir = $data_dir . '/sync';
        $dm_meta_file = $dm_sdir . '/meta.json';
        $dm_meta = file_exists($dm_meta_file) ? (json_decode(file_get_contents($dm_meta_file), true) ?: []) : [];
        $dm_rev = (int)($dm_meta['_global']['rev'] ?? 0);
        $dm_archiveRev = (int)($dm_meta['ptf_crm_deleted_archive']['rev'] ?? 0);
        $dm_allowed = sync_allowed_keys_for_role($client_role);
        $dm_archive = null;
        $dm_keys = [];
        $dm_unavailable = [];
        $dm_payloads = [];
        $dm_canonicalPayloads = [];
        foreach ($dm_allowed as $dm_k) {
            if (!isset($dm_meta[$dm_k]) || !is_array($dm_meta[$dm_k])) continue;
            $dm_keyRev = (int)($dm_meta[$dm_k]['rev'] ?? 0);
            $dm_raw = sync_key_read($dm_sdir, $dm_k);
            if ($dm_raw === null) {
                $dm_unavailable[$dm_k] = ['reason' => 'payload_missing', 'rev' => $dm_keyRev];
                continue;
            }
            if ($dm_archive === null) { $dm_a = sync_key_read($dm_sdir, 'ptf_crm_deleted_archive'); $dm_archive = ($dm_a === null) ? '[]' : $dm_a; }
            $dm_payload = sync_apply_tombstones($dm_k, $dm_raw, $dm_archive, '[]');
            $dm_stats = sync_payload_stats($dm_payload);
            if ($dm_stats['kind'] === 'invalid' || $dm_stats['canonicalSha256'] === null) {
                /* JSON خراب یا UTF-8 نامعتبر: هرگز به‌عنوان «داده» منتشر نمی‌شود و
                   هرگز هم کل snapshot را از کار نمی‌اندازد. */
                $dm_unavailable[$dm_k] = ['reason' => ($dm_stats['kind'] === 'invalid' ? 'payload_unparsable' : 'payload_not_encodable'), 'rev' => $dm_keyRev];
                continue;
            }
            $dm_payloads[$dm_k] = $dm_payload;
            $dm_canonicalPayloads[$dm_k] = (string)$dm_stats['canonical'];
            unset($dm_stats['canonical']);
            $dm_stats['available'] = true;
            $dm_stats['rev'] = $dm_keyRev;
            $dm_stats['chunkSize'] = 500;                 /* سازگاری عقب‌رو: مسیر ردیفی */
            $dm_stats['chunkBytes'] = SYNC_CHUNK_BYTES;   /* مسیر بایتیِ دقیق (v34.38.11) */
            $dm_stats['payloadSha256'] = $dm_stats['sha256'];
            $dm_keys[$dm_k] = $dm_stats;
        }
        ptf_echo_json([
            'ok' => true,
            'contract' => 'ptf-sync-v2',
            'byteChunks' => true,
            'revision' => $dm_rev,
            'snapshotId' => 'S-' . $dm_rev,
            'snapshot' => [
                'id' => 'S-' . $dm_rev,
                'rev' => $dm_rev,
                'archiveRev' => $dm_archiveRev,
                'complete' => true,
                'degraded' => count($dm_unavailable) > 0,
                'unavailable' => $dm_unavailable,
                'chunkBytes' => SYNC_CHUNK_BYTES,
                'keyList' => array_keys($dm_keys),
                'count' => count($dm_keys),
                'recordCount' => array_sum(array_map(function ($s) { return (int)($s['count'] ?? 0); }, $dm_keys)),
                'bytes' => array_sum(array_map(function ($s) { return (int)($s['bytes'] ?? 0); }, $dm_keys)),
                'checksum' => sync_snapshot_checksum($dm_canonicalPayloads),
                'keys' => $dm_keys
            ],
            'meta' => $dm_meta,
            'role' => $client_role
        ]);
        break;

    case 'data_chunk':
        verify_request();
        $dc_collection = trim((string)($_REQUEST['collection'] ?? ''));
        $dc_snapshot = trim((string)($_REQUEST['snapshot'] ?? ''));
        $dc_mode = strtolower(trim((string)($_REQUEST['mode'] ?? 'rows')));
        $dc_allowed = sync_allowed_keys_for_role($client_role);
        if (!in_array($dc_collection, $dc_allowed, true)) { http_response_code(403); echo json_encode(['ok'=>false,'error'=>'collection_forbidden']); break; }
        $dc_sdir = $data_dir . '/sync';
        $dc_meta_file = $dc_sdir . '/meta.json';
        $dc_meta = file_exists($dc_meta_file) ? (json_decode(file_get_contents($dc_meta_file), true) ?: []) : [];
        $dc_rev = (int)($dc_meta['_global']['rev'] ?? 0);
        $dc_keyRev = (int)($dc_meta[$dc_collection]['rev'] ?? 0);
        $dc_archiveRev = (int)($dc_meta['ptf_crm_deleted_archive']['rev'] ?? 0);
        $dc_drift = false;
        /* v34.38.11 (SNAPSHOT-DRIFT-TOLERANCE — ریشهٔ livelock): rev سراسری روی یک CRM
           شلوغ در فاصلهٔ دو chunk تقریباً همیشه جلو می‌رود (حتی با نوشتن یک لاگ audit
           توسط کاربر دیگر) و نسخهٔ قبلی همهٔ chunkها را 409 می‌کرد؛ نتیجه: pull اتمیک
           هرگز تمام نمی‌شد و پیام «دریافت کامل CRM انجام نشد» هر چند ثانیه تکرار می‌شد.
           منبع حقیقتِ یک collection فقط rev خودش و rev بایگانی سنگ‌قبر است: اگر این دو
           از زمان manifest تغییر نکرده باشند، بایت‌های payload قطعاً همان‌اند و chunk با
           snapshot قدیمی هم دقیقاً همان داده را می‌دهد (drift). فقط تغییرِ واقعیِ همان
           collection (یا بایگانی) 409 می‌گیرد تا کلاینت manifest تازه بگیرد. */
        if ($dc_snapshot !== '' && $dc_snapshot !== 'S-' . $dc_rev) {
            $dc_pinKey = array_key_exists('keyRev', $_REQUEST) ? (int)$_REQUEST['keyRev'] : -1;
            $dc_pinArchive = array_key_exists('archiveRev', $_REQUEST) ? (int)$_REQUEST['archiveRev'] : -1;
            $dc_stable = ($dc_pinKey >= 0 && $dc_pinKey === $dc_keyRev && $dc_pinArchive >= 0 && $dc_pinArchive === $dc_archiveRev);
            if (!$dc_stable) {
                http_response_code(409);
                echo json_encode([
                    'ok'=>false,'error'=>'snapshot_changed','rev'=>$dc_rev,'snapshot'=>'S-' . $dc_rev,
                    'collection'=>$dc_collection,'keyRev'=>$dc_keyRev,'archiveRev'=>$dc_archiveRev,
                    'changed'=>($dc_pinKey >= 0 && $dc_pinKey !== $dc_keyRev) ? 'collection' : (($dc_pinArchive >= 0 && $dc_pinArchive !== $dc_archiveRev) ? 'archive' : 'global')
                ]);
                break;
            }
            $dc_drift = true;
        }
        $dc_raw = sync_key_read($dc_sdir, $dc_collection);
        if ($dc_raw === null) { http_response_code(409); echo json_encode(['ok'=>false,'error'=>'collection_missing','collection'=>$dc_collection]); break; }
        $dc_archive = sync_key_read($dc_sdir, 'ptf_crm_deleted_archive');
        $dc_payload = sync_apply_tombstones($dc_collection, $dc_raw, $dc_archive === null ? '[]' : $dc_archive, '[]');
        $dc_offset = max(0, (int)($_REQUEST['offset'] ?? 0));
        $dc_dec = null;
        if ($dc_mode === 'bytes') {
            /* حالت بایتی به decode نیاز ندارد: کلاینت خودش پس از الحاق، shape/count را
               با manifest می‌سنجد. این مسیر در هر chunk اجرا می‌شود و باید سبک بماند. */
            $dc_stats = ['kind' => null, 'count' => null, 'bytes' => strlen($dc_payload), 'sha256' => hash('sha256', $dc_payload)];
        } else {
            $dc_dec = json_decode($dc_payload, true);
            $dc_stats = sync_payload_stats($dc_payload, false);
            unset($dc_stats['canonical']);
        }
        $dc_pinned = $dc_drift ? $dc_snapshot : ('S-' . $dc_rev);
        $dc_common = [
            'ok'=>true,'contract'=>'ptf-sync-v2','snapshot'=>$dc_pinned,'snapshotId'=>$dc_pinned,
            'serverSnapshot'=>'S-' . $dc_rev,'drift'=>$dc_drift,'revision'=>$dc_rev,
            'collection'=>$dc_collection,'rev'=>$dc_keyRev,'keyRev'=>$dc_keyRev,'archiveRev'=>$dc_archiveRev,
            'kind'=>$dc_stats['kind'],'count'=>$dc_stats['count'],
            'sha256'=>$dc_stats['sha256'],'payloadSha256'=>$dc_stats['sha256'],'bytesTotal'=>$dc_stats['bytes']
        ];
        /* v34.38.11 — mode=bytes: برش دقیقِ همان رشته‌ای که data_pull می‌فرستد.
           کلاینت فقط رشته‌ها را به‌هم می‌چسباند و sha256 می‌گیرد؛ هیچ re-encode بین
           PHP و JS در میان نیست، پس نه اختلاف 1.0 در برابر 1، نه {} در برابر []،
           و نه فرارِ اسلش می‌تواند pull سالم را رد کند یا شکل داده را عوض کند. */
        if ($dc_mode === 'bytes') {
            $dc_total = strlen($dc_payload);
            $dc_limit = min(SYNC_CHUNK_BYTES_MAX, max(4096, (int)($_REQUEST['limit'] ?? SYNC_CHUNK_BYTES)));
            if ($dc_offset > $dc_total) { http_response_code(400); echo json_encode(['ok'=>false,'error'=>'offset_out_of_range','bytesTotal'=>$dc_total]); break; }
            $dc_part = substr($dc_payload, $dc_offset, $dc_limit);
            if ($dc_part === false) $dc_part = '';
            $dc_partLen = strlen($dc_part);
            /* مرز UTF-8: هرگز وسط یک کاراکتر چندبایتی نبُریم، وگرنه JSON پاسخ خراب می‌شود. */
            if ($dc_offset + $dc_partLen < $dc_total && $dc_partLen > 0) {
                $dc_trim = 0;
                for ($dc_i = $dc_partLen - 1; $dc_i >= 0 && $dc_i >= $dc_partLen - 4; $dc_i--) {
                    $dc_b = ord($dc_part[$dc_i]);
                    if (($dc_b & 0xC0) === 0x80) { $dc_trim++; continue; }
                    $dc_need = (($dc_b & 0x80) === 0x00) ? 1 : ((($dc_b & 0xE0) === 0xC0) ? 2 : ((($dc_b & 0xF0) === 0xE0) ? 3 : ((($dc_b & 0xF8) === 0xF0) ? 4 : 1)));
                    $dc_trim = ($dc_need > $dc_trim + 1) ? ($dc_trim + 1) : 0;
                    break;
                }
                if ($dc_trim > 0 && $dc_trim < $dc_partLen) { $dc_part = substr($dc_part, 0, $dc_partLen - $dc_trim); $dc_partLen = strlen($dc_part); }
            }
            $dc_next = $dc_offset + $dc_partLen;
            /* gzip مثل data_pull: chunk ۲۵۶کیلوبایتی بدون فشرده‌سازی، پهنای باند bootstrap
               را چند برابر می‌کرد. */
            ptf_echo_json(array_merge($dc_common, [
                'mode'=>'bytes','offset'=>$dc_offset,'limit'=>$dc_limit,'part'=>$dc_part,
                'partBytes'=>$dc_partLen,'nextOffset'=>$dc_next,'done'=>($dc_next >= $dc_total)
            ]));
            break;
        }
        $dc_limit = min(500, max(1, (int)($_REQUEST['limit'] ?? 500)));
        if (is_array($dc_dec) && (($dc_dec === []) || array_keys($dc_dec) === range(0, count($dc_dec) - 1))) {
            $dc_rows = array_slice($dc_dec, $dc_offset, $dc_limit);
            $dc_next = $dc_offset + count($dc_rows);
            ptf_echo_json(array_merge($dc_common, ['mode'=>'rows','offset'=>$dc_offset,'limit'=>$dc_limit,'total'=>count($dc_dec),'rows'=>$dc_rows,'nextOffset'=>$dc_next,'done'=>$dc_next >= count($dc_dec)]));
        } else {
            ptf_echo_json(array_merge($dc_common, ['mode'=>'value','value'=>$dc_payload,'total'=>$dc_stats['count'],'done'=>true]));
        }
        break;

    /* ===== v34.8.31 (T3-1 — ROADMAP-THIN-CLIENT): خواندن سرور-محور =====
       collection_query: فیلتر/مرتب‌سازی/صفحه‌بندی سمت سرور روی فروشگاه sync.
       مصرف اصلی: بوت دستگاه جدید (بدون دانلود کل دیتاست) + پنل‌های فهرست‌محور.
       پارامترها: collection, q (جستجوی آزاد روی فیلدهای رشته‌ای), field/eq,
       sortBy/sortDir, page/pageSize (سقف ۱۰۰)، fields (پروجکشن CSV اختیاری). */
    case 'collection_query':
        verify_request();
        $cq_collection = trim((string)($_REQUEST['collection'] ?? ''));
        $cq_allowed = sync_allowed_keys_for_role($client_role);
        if (!in_array($cq_collection, $cq_allowed, true)) { http_response_code(403); echo json_encode(['ok'=>false,'error'=>'collection_forbidden','collection'=>$cq_collection]); break; }
        $cq_meta_file = $data_dir . '/sync/meta.json';
        $cq_meta = file_exists($cq_meta_file) ? (json_decode(file_get_contents($cq_meta_file), true) ?: []) : [];
        $cq_metaEntry = $cq_meta[$cq_collection] ?? [];
        $cq_rows = [];
        $cq_kv = sync_key_read($data_dir . '/sync', $cq_collection);
        if (is_string($cq_kv)) { $cq_dec = json_decode($cq_kv, true); if (is_array($cq_dec)) $cq_rows = array_values($cq_dec); }
        /* فیلتر تساوی ساده: هر کلید query به‌جز رزروشده‌ها = eq.
           v34.38.10: action خودِ route است و نباید به‌عنوان فیلتر فیلد رکورد
           تعبیر شود؛ نسخهٔ قبلی همهٔ collectionها را بی‌دلیل صفر می‌کرد. */
        $cq_reserved = ['action','collection','q','sortBy','sortDir','page','pageSize','fields'];
        foreach ($_REQUEST as $cq_f => $cq_v) {
            if (in_array($cq_f, $cq_reserved, true)) continue;
            if (strpos($cq_f, '_') === 0) continue;
            $cq_v = trim((string)$cq_v);
            if ($cq_v === '') continue;
            $cq_rows = array_values(array_filter($cq_rows, function ($r) use ($cq_f, $cq_v) {
                if (!is_array($r)) return false;
                if (array_key_exists($cq_f, $r)) return (string)$r[$cq_f] === $cq_v;
                return false;
            }));
        }
        /* جستجوی آزاد روی فیلدهای رشته‌ای (case-insensitive، حداکثر ۳۰۰۰ رکورد اسکن) */
        $cq_q = trim((string)($_REQUEST['q'] ?? ''));
        if ($cq_q !== '') {
            $cq_qL = mb_strtolower($cq_q, 'UTF-8');
            $cq_rows = array_values(array_filter(array_slice($cq_rows, 0, 3000), function ($r) use ($cq_qL) {
                if (!is_array($r)) return false;
                foreach ($r as $v) { if (is_string($v) && mb_strpos(mb_strtolower($v, 'UTF-8'), $cq_qL) !== false) return true; }
                return false;
            }));
        }
        /* مرتب‌سازی: sortBy روی فیلد (پیش‌فرض cd)؛ sortDir=asc|desc */
        $cq_sortBy = trim((string)($_REQUEST['sortBy'] ?? 'cd'));
        $cq_sortDir = strtolower(trim((string)($_REQUEST['sortDir'] ?? 'asc'))) === 'desc' ? -1 : 1;
        usort($cq_rows, function ($a, $b) use ($cq_sortBy, $cq_sortDir) {
            $av = is_array($a) ? (string)($a[$cq_sortBy] ?? '') : '';
            $bv = is_array($b) ? (string)($b[$cq_sortBy] ?? '') : '';
            $cmp = strcmp($av, $bv);
            return $cmp * $cq_sortDir;
        });
        /* صفحه‌بندی */
        $cq_page = max(1, (int)($_REQUEST['page'] ?? 1));
        $cq_pageSize = min(100, max(1, (int)($_REQUEST['pageSize'] ?? 50)));
        $cq_total = count($cq_rows);
        $cq_pageRows = array_slice($cq_rows, ($cq_page - 1) * $cq_pageSize, $cq_pageSize);
        /* پروجکشن CSV اختیاری */
        $cq_fields = trim((string)($_REQUEST['fields'] ?? ''));
        if ($cq_fields !== '') {
            $cq_want = array_filter(array_map('trim', explode(',', $cq_fields)));
            $cq_pageRows = array_map(function ($r) use ($cq_want) {
                $o = [];
                foreach ($cq_want as $wf) { if (array_key_exists($wf, $r)) $o[$wf] = $r[$wf]; }
                return $o;
            }, $cq_pageRows);
        }
        echo json_encode([
            'ok' => true, 'collection' => $cq_collection, 'rev' => $cq_metaEntry['rev'] ?? 0,
            'total' => $cq_total, 'page' => $cq_page, 'pageSize' => $cq_pageSize,
            'pages' => (int)ceil($cq_total / $cq_pageSize), 'rows' => $cq_pageRows
        ], JSON_UNESCAPED_UNICODE);
        break;

    case 'data_rev':
        verify_request();
        $meta_file = $data_dir . '/sync/meta.json';
        $meta = file_exists($meta_file) ? (json_decode(file_get_contents($meta_file), true) ?: []) : [];
        echo json_encode(['ok' => true, 'rev' => $meta['_global']['rev'] ?? 0]);
        break;

    // ===== US-151 فاز ۱: کاربران سروری (رفع باگ «ورود فقط از مرورگر تعریف‌کننده») =====
    case 'users_sync':
        verify_request();
        role_guard('users_write'); // فقط ادمین/رییس
        $users = json_decode($_POST['users'] ?? '[]', true);
        if (!is_array($users)) { echo json_encode(['ok' => false, 'error' => 'ساختار نامعتبر']); break; }
        if (count($users) > 100) { echo json_encode(['ok' => false, 'error' => 'حداکثر ۱۰۰ کاربر']); break; }
        /* v34.39.79 (USER-DELETE-GHOST-001): فهرست ورودی، «مرجع کامل» است — هر نامی که
           نباشد حذف شده حساب می‌شود (سنگ‌قبر)، و هر نام سنگ‌قبری فقط با resurrect
           آگاهانه برمی‌گردد. سپر حذف انبوه پایین‌تر جلوی لیست ناقص را می‌گیرد. */
        $incoming_names = [];
        foreach ($users as $iu) {
            if (is_array($iu) && !empty($iu['username'])) $incoming_names[strtolower(trim((string)$iu['username']))] = true;
        }
        $resurrect = [];
        foreach (explode(',', (string)($_POST['resurrect'] ?? '')) as $rs) {
            $rs = strtolower(trim($rs));
            if ($rs !== '') $resurrect[$rs] = true;
        }
        if ($resurrect) ptf_users_tombstone_remove(array_keys($resurrect));
        $blocked_tombstoned = [];
        if (count($incoming_names) === 0 && count(load_all_crm_users_sources()) > 0) {
            echo json_encode(['ok' => false, 'error' => 'لیست کاربران خالی است — برای جلوگیری از حذف همهٔ کاربران، همگام‌سازی رد شد'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $clean = [];
        /* v31.7.14 BUG-USERS-VANISH-001: users_get از v31.7.4 دیگر passhash نمی‌دهد؛
           مرورگر همان لیست بدون passhash را در auto-seed به users_sync برمی‌گرداند و
           این حلقه کاربر بدون passhash را بی‌صدا حذف می‌کرد → کاربران (مثل حسابدار)
           از سرور ناپدید می‌شدند. حالا passhash موجودِ سرور برای همان username حفظ می‌شود. */
        $existing_by_name = [];
        $existing_srv = load_all_crm_users_sources();
        if (is_array($existing_srv)) {
            foreach ($existing_srv as $eu) {
                if (!empty($eu['username'])) $existing_by_name[strtolower($eu['username'])] = $eu;
            }
        }
        $dropped = [];
        foreach ($users as $u) {
            if (empty($u['username'])) continue;
            $prev = $existing_by_name[strtolower($u['username'])] ?? null;
            $ph = preg_replace('/[^a-f0-9]/', '', $u['passhash'] ?? '');
            $pwh = '';
            if (!empty($prev['password_hash']) && ptf_is_password_hash($prev['password_hash'])) $pwh = $prev['password_hash'];
            elseif (!empty($u['password_hash']) && ptf_is_password_hash($u['password_hash'])) $pwh = $u['password_hash'];
            if ($ph === '' && $pwh === '') {
                if ($prev && !empty($prev['passhash'])) {
                    $ph = preg_replace('/[^a-f0-9]/', '', $prev['passhash']);
                } else {
                    $dropped[] = $u['username'];
                    continue;
                }
            }
            $row = [
                'username' => clean($u['username'], 40),
                'name'     => clean($u['name'] ?? '', 80),
                'nameEn'   => clean($u['nameEn'] ?? '', 80),
                'role'     => clean($u['role'] ?? '', 80),
                'roleId'   => normalize_role($u['roleId'] ?? '', $u['role'] ?? ''),
                'mobile'   => preg_replace('/\D/', '', $u['mobile'] ?? ''),
                'email'    => clean($u['email'] ?? '', 80),
                'createdFa'=> clean($u['createdFa'] ?? '', 20),
                'createdBy'=> clean($u['createdBy'] ?? '', 80),
            ];
            if ($ph !== '') $row['passhash'] = $ph;
            if ($pwh !== '') $row['password_hash'] = $pwh;
            $clean[] = $row;
        }
        /* سنگ‌قبری که با resurrect نیامده، در ورودی نادیده گرفته می‌شود */
        $kept = [];
        foreach ($clean as $cu) {
            $cn = strtolower(trim((string)$cu['username']));
            if (ptf_user_is_tombstoned($cn) && !isset($resurrect[$cn])) { $blocked_tombstoned[] = $cn; continue; }
            $kept[] = $cu;
        }
        $clean = $kept;
        /* حذف‌ها: نام‌هایی که روی سرور بودند ولی در فهرست ورودی نیستند ⇒ سنگ‌قبر */
        $removed = [];
        foreach (array_keys($existing_by_name) as $en) {
            $en = strtolower(trim((string)$en));
            if ($en === '' || $en === 'admin') continue;
            if (!isset($incoming_names[$en])) $removed[] = $en;
        }
        /* سپر حذف انبوه: لیست ناقص نباید همه را سنگ‌قبر کند */
        $tomb_shield = false;
        $existingCount = count($existing_by_name);
        if (count($removed) > 0 && $existingCount >= 3 && count($removed) * 2 > $existingCount) {
            $tomb_shield = true;
            $removed = [];
        }
        $deleted_now = [];
        if ($removed) {
            $by = (string)($auth_info['user'] ?? '');
            ptf_users_tombstone_add($removed, $by);
            $deleted_now = $removed;
        }
        save_data('crm_users', $clean);
        echo json_encode(['ok' => true, 'count' => count($clean), 'dropped' => $dropped,
            'deleted' => $deleted_now, 'blocked' => $blocked_tombstoned, 'tombstoneShield' => $tomb_shield,
            'tombstones' => array_keys(ptf_users_tombstones())], JSON_UNESCAPED_UNICODE);
        break;


    case 'auth_logout':
        /* v34.8.6 (AUTH-LOGOUT-REVOKE): خروج، توکنِ همین نشست را روی سرور باطل می‌کند
           (توکن سایر دستگاه‌های همان کاربر دست‌نخورده می‌ماند). همیشه ok برمی‌گرداند تا
           خروج آفلاین هم گیر نکند. */
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
            http_response_code(405);
            echo json_encode(['ok' => false, 'error' => 'method_not_allowed']);
            break;
        }
        $logoutToken = auth_get_header_token();
        if ($logoutToken !== '') {
            $info = auth_verify_token($logoutToken);
            if ($info) auth_revoke_token($logoutToken);
        }
        /* v34.8.28 (T4-1a): کوکی نشست هم هنگام خروج پاک می‌شود */
        /* v34.8.43 (R5/T4-1b): نشانگر غیرمحرم هم پاک شود — وگرنه کلاینت به‌کذب «نشست دارد» */
        setcookie('ptf_token_flag', '', ['expires' => time() - 3600, 'path' => '/', 'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'), 'httponly' => false, 'samesite' => 'Strict']);
        if (isset($_COOKIE['ptf_token'])) {
            setcookie('ptf_token', '', ['expires' => time() - 3600, 'path' => '/', 'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'), 'httponly' => true, 'samesite' => 'Strict']);
            unset($_COOKIE['ptf_token']);
        }
        echo json_encode(['ok' => true, 'revoked' => $logoutToken !== '']);
        break;

    /* ═══ v34.8.46 (R6/T7-ب — LOGIN-2FA): ورود دومرحله‌ای پیامکی نقش‌های مالی ═══
       طراحی: مرحلهٔ ۱ (auth_login) بعد از تأیید رمز، برای نقش‌های مالیِ پیکربندی‌شده
       (پیش‌فرض: accountant) کد ۶رقمی با SMS می‌فرستد و به‌جای توکن، otp_challenge
       برمی‌گرداند؛ مرحلهٔ ۲ (auth_login_otp) با کد، توکن نشست صادر می‌کند.
       سیاست fail-open: اگر SMS پیکربندی نباشد/موبایل نباشد/ارسال شکست بخورد، ورود
       ادامه می‌یابد و رویداد در auth_2fa_log ثبت می‌شود — مگر اینکه ادمین
       settings.twofa_required = true کرده باشد (آنگاه fail-closed). */
    case 'auth_login':
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
            http_response_code(405);
            echo json_encode(['ok' => false, 'error' => 'method_not_allowed']);
            break;
        }
        if (!auth_is_configured()) {
            http_response_code(503);
            echo json_encode(['ok' => false, 'error' => 'auth_not_configured', 'message' => 'سامانه احراز هویت پیکربندی نشده است'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $username = strtolower(trim((string)($_POST['username'] ?? '')));
        $password = (string)($_POST['password'] ?? '');
        /* v33.0.2 AUTH-LEGACY-PASSWORD-LEN: existing CRM users/admin were created
           under the UI policy of minimum 6 chars. v33.0.1 rejected those passwords
           with HTTP 400 before hash verification, so admin could not obtain token.
           Keep rate-limit + server-side hash verification; align transport minimum
           with the stored-account policy. */
        if (!preg_match('/^[a-z0-9._-]{3,40}$/', $username) || strlen($password) < 6 || strlen($password) > 256) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'invalid_credentials']);
            break;
        }
        /* v34.39.78: چک «فقط-خواندنی» + هدر Retry-After تا کلاینت بتواند دقیقاً
           همان ثانیه‌ای را نشان دهد که سرور می‌گوید (پیش‌تر UI عدد ثابت ۶۰ می‌گفت). */
        $rate = login_rate_state($username);
        if (!empty($rate['blocked'])) {
            http_response_code(429);
            header('Retry-After: ' . (int)max(1, $rate['retryAfter']));
            echo json_encode(['ok' => false, 'error' => 'too_many_attempts', 'retryAfter' => (int)max(1, $rate['retryAfter'])]);
            break;
        }
        $found = null;
        /* v33.0.1 SEC-AUTH-ADMIN-SERVER: admin must also receive a real server token.
           The previous browser-only admin login rendered the CRM but could not data_pull.
           Admin password hash is read from ptf-secrets.php outside webroot. */
        if ($username === 'admin') {
            $adminBcrypt = (string)load_ptf_secret('admin_password_hash', '');
            if ($adminBcrypt !== '' && ptf_is_password_hash($adminBcrypt) && password_verify($password, $adminBcrypt)) {
                $found = [
                    'username' => 'admin',
                    'name' => 'مدیر ارشد سیستم',
                    'roleId' => 'admin',
                    'role' => 'admin'
                ];
            }
            if (!$found) {
                $adminHash = strtolower(load_ptf_secret('admin_sha256', load_ptf_secret('default_admin_hash', '')));
                if ($adminHash !== '' && preg_match('/^[a-f0-9]{64}$/', $adminHash) && hash_equals($adminHash, hash('sha256', $password))) {
                    $found = [
                        'username' => 'admin',
                        'name' => 'مدیر ارشد سیستم',
                        'roleId' => 'admin',
                        'role' => 'admin'
                    ];
                }
            }
        }
        $legacy = false;
        if (!$found) {
            foreach (load_all_crm_users_sources() as $u) {
                if (strtolower((string)($u['username'] ?? '')) !== $username) continue;
                if (!empty($u['password_hash']) && password_verify($password, (string)$u['password_hash'])) {
                    $found = $u;
                    break;
                }
                if (!empty($u['passhash']) && hash_equals(strtolower((string)$u['passhash']), hash('sha256', $password))) {
                    $found = $u;
                    $legacy = true;
                    break;
                }
            }
        }
        if (!$found) {
            /* v34.39.78: فقط تلاش ناموفق شمرده می‌شود (قبلاً ورود موفق هم شمرده می‌شد). */
            $rateAfter = login_rate_note_failure($username);
            http_response_code(401);
            echo json_encode(['ok' => false, 'error' => 'invalid_credentials', 'retryAfter' => (int)($rateAfter['retryAfter'] ?? 0)]);
            break;
        }
        /* v34.39.78: رمز درست ⇒ شمارندهٔ ناموفق‌های همان کاربر/IP صفر می‌شود تا
           کاربر عادی هرگز به سقف «۹ تلاش / ۱۵ دقیقه» نرسد. */
        login_rate_reset($username);
        if ($legacy) migrate_legacy_password_hash($found, $password);
        $role = normalize_role($found['roleId'] ?? '', $found['role'] ?? '');
        /* v34.8.46 (R6/T7-ب — LOGIN-2FA): نقش مالی + SMS فعال → کد پیامکی قبل از صدور توکن */
        $twofaSkipped = null;
        $cfg2fa = twofa_cfg();
        if ($cfg2fa['enabled'] && in_array($role, $cfg2fa['roles'], true)) {
            $mob2fa = twofa_user_mobile($found);
            if (!sms_enabled() || $mob2fa === '') {
                $why2fa = !sms_enabled() ? 'sms_off' : 'no_mobile';
                twofa_log('skipped', $found['username'], $why2fa);
                if ($cfg2fa['strict']) {
                    http_response_code(503);
                    echo json_encode(['ok' => false, 'error' => 'twofa_unavailable', 'message' => 'ورود دومرحله‌ای برای نقش شما الزامی است اما سامانه پیامک ' . ($why2fa === 'sms_off' ? 'پیکربندی نشده است' : 'شماره موبایل شما را ندارد') . ' — با مدیر سیستم تماس بگیرید'], JSON_UNESCAPED_UNICODE);
                    break;
                }
                $twofaSkipped = $why2fa; /* fail-open + ثبت رویداد */
            } else {
                $st2fa = twofa_store_load();
                $uk2fa = strtolower($found['username']);
                $rec2fa = $st2fa[$uk2fa] ?? null;
                $window2fa = ($rec2fa && (time() - (int)($rec2fa['first'] ?? 0)) < 600);
                if ($rec2fa && $window2fa && (int)($rec2fa['sent'] ?? 0) >= 3) {
                    http_response_code(429);
                    echo json_encode(['ok' => false, 'error' => 'twofa_rate_limited', 'message' => 'تعداد درخواست کد زیاد است — چند دقیقه بعد تلاش کنید'], JSON_UNESCAPED_UNICODE);
                    break;
                }
                $code2fa = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
                $chal2fa = bin2hex(random_bytes(16));
                $st2fa[$uk2fa] = [
                    'hash' => password_hash($code2fa, PASSWORD_DEFAULT),
                    'chal' => $chal2fa, 'exp' => time() + 180, 'tries' => 0,
                    'sent' => ($window2fa ? (int)($rec2fa['sent'] ?? 0) : 0) + 1,
                    'first' => $window2fa ? (int)($rec2fa['first'] ?? time()) : time(),
                    'user' => $found['username'], 'role' => $role,
                    'name' => (string)($found['name'] ?? $found['username']),
                    'mobile_last4' => substr($mob2fa, -4),
                ];
                twofa_store_save($st2fa);
                $err2fa = null;
                $sent2fa = sms_send($mob2fa, 'پیشرو تجهیز فرتاک' . "\n" . 'رمز ورود دومرحله‌ای: ' . $code2fa . "\n" . 'اعتبار: ۳ دقیقه', $err2fa);
                if (!$sent2fa) {
                    twofa_log('sms_failed', $found['username'], (string)($err2fa ?: 'send_failed'));
                    if ($cfg2fa['strict']) {
                        http_response_code(503);
                        echo json_encode(['ok' => false, 'error' => 'twofa_sms_failed', 'message' => 'ارسال پیامک دومرحله‌ای ناموفق بود — دوباره تلاش کنید'], JSON_UNESCAPED_UNICODE);
                        break;
                    }
                    $twofaSkipped = 'sms_failed'; /* fail-open + ثبت رویداد */
                } else {
                    twofa_log('sent', $found['username'], 'mobile:***' . substr($mob2fa, -4));
                    echo json_encode(['ok' => true, 'otp_required' => true, 'otp_challenge' => $chal2fa, 'mobile_last4' => substr($mob2fa, -4), 'ttl' => 180], JSON_UNESCAPED_UNICODE);
                    break;
                }
            }
        }
        $token = auth_generate_token($found['username'], $role);
        if (!$token) {
            http_response_code(503);
            echo json_encode(['ok' => false, 'error' => 'token_issue_failed']);
            break;
        }
        /* v34.8.28 (T4-1a COOKIE-AUTH): نشست روی کوکی HttpOnly هم می‌نشیند — کلاینت
           بدون خواندن JS توکن هم احراز می‌شود (fallback هدر باقی است برای سازگاری). */
        auth_emit_session_cookie($token, ($role === 'accountant') ? 8 * 3600 : 24 * 3600); /* S5 */
        /* v34.8.43 (R5/T4-1b — SESSION-OUT-OF-LS): نشانگر غیرمحرمِ حضور کوکی — JS فقط
           «نشست سروری موجود است» را می‌فهمد، نه خود توکن را؛ مبنای ptfAuthCookieOk و
           بازسازی نشست تبِ تازه (role_verify) در نبود توکنِ JS. */
        $ttlFlag = ($role === 'accountant') ? 8 * 3600 : 24 * 3600;
        $secureFlag = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') || (($_SERVER['SERVER_PORT'] ?? '') == 443);
        setcookie('ptf_token_flag', '1', ['expires' => time() + $ttlFlag, 'path' => '/', 'secure' => (bool)$secureFlag, 'httponly' => false, 'samesite' => 'Strict']);
        echo json_encode(['ok' => true, 'token' => $token, 'role' => $role, 'user' => $found['username'], 'name' => $found['name'] ?? $found['username'], 'twofa_skipped' => $twofaSkipped], JSON_UNESCAPED_UNICODE);
        break;

    case 'auth_login_otp':
        /* v34.8.46 (R6/T7-ب): مرحلهٔ دوم ورود دومرحله‌ای — کد پیامکی ↔ توکن نشست.
           challenge فقط بعد از رمز درست صادر شده و به username مقید است (عمر ۳دقیقه). */
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
            http_response_code(405);
            echo json_encode(['ok' => false, 'error' => 'method_not_allowed']);
            break;
        }
        $uOtp = strtolower(clean($_POST['username'] ?? '', 80));
        $chalOtp = clean($_POST['otp_challenge'] ?? '', 64);
        $codeOtp = preg_replace('/\D/', '', (string)($_POST['code'] ?? ''));
        if ($uOtp === '' || $chalOtp === '' || strlen($codeOtp) !== 6) {
            http_response_code(422);
            echo json_encode(['ok' => false, 'error' => 'twofa_input_invalid'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $stOtp = twofa_store_load();
        $recOtp = $stOtp[$uOtp] ?? null;
        if (!$recOtp || !hash_equals((string)($recOtp['chal'] ?? ''), $chalOtp)) {
            http_response_code(401);
            echo json_encode(['ok' => false, 'error' => 'twofa_challenge_invalid'], JSON_UNESCAPED_UNICODE);
            break;
        }
        if ((int)($recOtp['exp'] ?? 0) < time()) {
            unset($stOtp[$uOtp]); twofa_store_save($stOtp);
            http_response_code(401);
            echo json_encode(['ok' => false, 'error' => 'twofa_code_expired', 'message' => 'کد منقضی شده است — دوباره وارد شوید'], JSON_UNESCAPED_UNICODE);
            break;
        }
        if ((int)($recOtp['tries'] ?? 0) >= 5) {
            unset($stOtp[$uOtp]); twofa_store_save($stOtp);
            http_response_code(429);
            echo json_encode(['ok' => false, 'error' => 'twofa_locked'], JSON_UNESCAPED_UNICODE);
            break;
        }
        if (!password_verify($codeOtp, (string)($recOtp['hash'] ?? ''))) {
            $recOtp['tries'] = (int)($recOtp['tries'] ?? 0) + 1;
            $stOtp[$uOtp] = $recOtp; twofa_store_save($stOtp);
            twofa_log('wrong_code', (string)($recOtp['user'] ?? $uOtp), 'try ' . $recOtp['tries']);
            http_response_code(401);
            echo json_encode(['ok' => false, 'error' => 'twofa_code_invalid', 'message' => 'کد نادرست است'], JSON_UNESCAPED_UNICODE);
            break;
        }
        unset($stOtp[$uOtp]); twofa_store_save($stOtp);
        $tokenOtp = auth_generate_token((string)$recOtp['user'], (string)$recOtp['role']);
        if (!$tokenOtp) { http_response_code(503); echo json_encode(['ok' => false, 'error' => 'token_issue_failed']); break; }
        auth_emit_session_cookie($tokenOtp, ((string)$recOtp['role'] === 'accountant') ? 8 * 3600 : 24 * 3600);
        $ttlFlagOtp = ((string)$recOtp['role'] === 'accountant') ? 8 * 3600 : 24 * 3600;
        $secureFlagOtp = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') || (($_SERVER['SERVER_PORT'] ?? '') == 443);
        setcookie('ptf_token_flag', '1', ['expires' => time() + $ttlFlagOtp, 'path' => '/', 'secure' => (bool)$secureFlagOtp, 'httponly' => false, 'samesite' => 'Strict']);
        twofa_log('verified', (string)$recOtp['user'], '');
        echo json_encode(['ok' => true, 'token' => $tokenOtp, 'role' => (string)$recOtp['role'], 'user' => (string)$recOtp['user'], 'name' => (string)($recOtp['name'] ?? $recOtp['user'])], JSON_UNESCAPED_UNICODE);
        break;

    case 'users_get':
        // v31.7.4 BUG-AUDIT-004 FIXED: only return safe fields, never passhash
        // v34.0.6-alpha D-02 (PII): users_get در لیست اکشن‌های عمومی است و پیش از لاگین
        //   برای پینگ/پیش‌بار کاربران فراخوانی می‌شود. فیلدهای حساس (mobile/email) دیگر
        //   بدون توکن بازنمی‌گردند — «حداقل‌سازی فیلدهای خروجی پیش از لاگین» طبق ارزیابی.
        //   با توکن معتبر، مجموعهٔ کامل (بدون passhash) برای مدیریت کاربران برمی‌گردد.
        verify_request();
        global $client_role;
        /* v34.8.16 (T1-1 / PII-GUARD): ریشهٔ نشت موبایل/ایمیل بدون لاگین — مقداردهی اولیهٔ
           '$client_role = 'anonymous'' (خط ~۲۹۵) باعث می‌شد !empty($client_role) همیشه true
           باشد و گارد D-02 کد مرج شود. تأیید زنده روی هر دو محیط (۲۰۲۶-۰۸-۲۷). */
        $authenticated = !empty($client_role) && $client_role !== 'anonymous';
        $all_users = load_all_crm_users_sources();
        $safe_users = array_map(function($u) use ($authenticated) {
            $row = [
                'username' => $u['username'] ?? '',
                'name'     => $u['name'] ?? '',
                'nameEn'   => $u['nameEn'] ?? '',
                'roleId'   => $u['roleId'] ?? 'sales',
                'role'     => $u['role'] ?? '',
            ];
            if ($authenticated) {
                $row['mobile'] = $u['mobile'] ?? '';
                $row['email']  = $u['email'] ?? '';
            }
            return $row;
        }, $all_users);
        echo json_encode(['ok' => true, 'users' => $safe_users, 'deleted' => array_keys(ptf_users_tombstones())], JSON_UNESCAPED_UNICODE);
        break;

    // v33.2.1: کلاینت نقش معتبر سرور را بپرسد — جلوگیری از ورود با نقش منقضی/اشتباه
    case 'role_verify':
        verify_request();
        /* v34.8.43 (R5/T4-1b): user/name هم برمی‌گردد — تبِ تازه نشست JS خود را از
           کوکی HttpOnly بازسازی می‌کند («کلاینت بدون توکن»). فقط-خواندنی و بدون حساسه. */
        $rvInfo = auth_verify_token(auth_get_header_token());
        $rvUser = is_array($rvInfo) ? (string)($rvInfo['user'] ?? '') : '';
        $rvName = $rvUser;
        try {
            $rvUsers = load_data('crm_users');
            if (is_array($rvUsers)) {
                foreach ($rvUsers as $rvU) {
                    if (is_array($rvU) && strcasecmp((string)($rvU['username'] ?? ''), $rvUser) === 0) { $rvName = (string)($rvU['name'] ?? $rvUser) ?: $rvUser; break; }
                }
            }
        } catch (Throwable $eRvName) {}
        echo json_encode(['ok' => true, 'role' => $client_role, 'user' => $rvUser, 'name' => $rvName], JSON_UNESCAPED_UNICODE);
        break;

    case 'add_customer':
        verify_request();
        $customers = load_data('customers');
        $customers[] = [
            'code' => 'CUST-' . rand(10000, 99999),
            'company' => clean($_POST['company'] ?? ''),
            'industry' => clean($_POST['industry'] ?? ''),
            'contact' => clean($_POST['contact'] ?? ''),
            'phone' => clean($_POST['phone'] ?? ''),
            'email' => clean($_POST['email'] ?? ''),
            'date' => date('Y/m/d')
        ];
        save_data('customers', $customers);
        echo json_encode(['ok' => true]);
        break;

    case 'add_user':
        // v31.7.4 BUG-AUDIT-001 FIXED: deprecated - use users_sync instead
        // Legacy add_user stored plaintext passwords. Now requires proper authentication
        // and uses passhash instead of plaintext password.
        verify_request();
        role_guard('users_write'); // Only admin/chairman can add users
        
        $username = clean($_POST['username'] ?? '', 40);
        $passhash = preg_replace('/[^a-f0-9]/', '', $_POST['passhash'] ?? '');
        $plain = (string)($_POST['password'] ?? '');
        $pwh = '';
        if (strlen($plain) >= 6 && strlen($plain) <= 256) $pwh = password_hash($plain, PASSWORD_DEFAULT);
        $name = clean($_POST['name'] ?? '', 80);
        $roleId = normalize_role($_POST['roleId'] ?? '', $_POST['role'] ?? '');
        
        if (empty($username) || ($passhash === '' && $pwh === '')) {
            echo json_encode(['ok' => false, 'error' => 'username and password required'], JSON_UNESCAPED_UNICODE);
            break;
        }
        
        // Check if user already exists
        $existing_users = load_data('crm_users');
        foreach ($existing_users as $u) {
            if (strtolower($u['username'] ?? '') === strtolower($username)) {
                echo json_encode(['ok' => false, 'error' => 'user already exists'], JSON_UNESCAPED_UNICODE);
                break 2;
            }
        }
        
        $nu = [
            'username' => $username,
            'name' => $name,
            'roleId' => $roleId,
            'mobile' => clean($_POST['mobile'] ?? '', 20),
            'email' => clean($_POST['email'] ?? '', 80),
            'createdFa' => clean($_POST['createdFa'] ?? '', 20),
            'createdBy' => clean($_POST['createdBy'] ?? '', 80),
        ];
        if ($passhash !== '') $nu['passhash'] = $passhash;
        if ($pwh !== '') $nu['password_hash'] = $pwh;
        $existing_users[] = $nu;
        save_data('crm_users', $existing_users);
        echo json_encode(['ok' => true]);
        break;

    case 'save_settings':
        // v31.7.4 BUG-AUDIT-002 FIXED: merge with existing settings instead of overwrite
        // Previous code replaced ALL settings, which could wipe adminHash and lock out admin
        verify_request();
        role_guard('users_write'); // Only admin/chairman can change settings
        
        $existing_settings = load_data('settings');
        if (!is_array($existing_settings)) $existing_settings = [];
        
        // Merge new values with existing
        $existing_settings['email'] = clean($_POST['adminEmail'] ?? '');
        $existing_settings['sms'] = clean($_POST['smsLine'] ?? '');
        $existing_settings['template_st3'] = clean($_POST['smsTemplateSt3'] ?? '');
        $existing_settings['template_st4'] = clean($_POST['smsTemplateSt4'] ?? '');
        
        save_data('settings', $existing_settings);
        echo json_encode(['ok' => true]);
        break;

    default:
        echo json_encode(['ok' => false, 'error' => 'Invalid action']);
}
