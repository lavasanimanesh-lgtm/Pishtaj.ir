<?php
/**
 * PTF CRM — ice-rate.php — v34.39.89
 * نرخ «توافقی» مرکز مبادله ارز و طلا (ice.ir) برای تسعیر پیش‌فاکتورهای ارزی در
 * «فرم وضعیت پرونده».
 *
 * چرا این فایل جدا از fx-rates.php است؟
 *   fx-rates.php فقط نرخ «آزاد» (TGJU) را می‌دهد و در v33.4.2 به دستور کارفرما
 *   تلاش برای سنا/ICE از آن حذف شد. کارفرما (۱۴۰۵/۱۰/۱۰) برای پیش‌فاکتورهایی که
 *   «نرخ توافقی» دارند، به‌صراحت نرخ سامانهٔ ice.ir را خواسته است؛ پس این منبع در
 *   یک endpoint مستقل با کش و تایم‌اوت کوتاه برمی‌گردد و هیچ چیزی در نرخ «آزاد»
 *   تغییر نمی‌کند.
 *
 * رفتار:
 *   GET ?action=rates            → {ok:true, rates:{USD,EUR,CNY,AED}, unit:'rial', t, src, cache}
 *   GET ?action=rates&force=1    → نادیده‌گرفتن کش
 *   GET ?action=rates&debug=1    → افزودن فهرست URLهای آزمایش‌شده و دلیل شکست
 *   اگر هیچ منبعی در دسترس نبود: {ok:false, reason, hint} با کد HTTP 200
 *   (کلاینت در این حالت نرخ روز را از کاربر می‌پرسد و سپس فرم را می‌سازد).
 *
 * نکتهٔ مهم: ice.ir گاهی ترافیک خارج از ایران را می‌بندد. این endpoint از سرور
 * خود سایت (داخل ایران) تلاش می‌کند؛ اگر باز هم نشد، شکست را صریح برمی‌گرداند و
 * هیچ نرخ حدسی/قدیمی به‌عنوان «نرخ روز» تحویل نمی‌دهد (کش منقضی فقط با
 * cache:"stale" و عمر دقیقه‌ای گزارش می‌شود تا در سند شفاف باشد).
 */
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, max-age=0');

$action = isset($_REQUEST['action']) ? $_REQUEST['action'] : 'rates';
if ($action !== 'rates') {
    echo json_encode(array('ok' => false, 'error' => 'action نامعتبر'), JSON_UNESCAPED_UNICODE);
    exit;
}
$debug = !empty($_GET['debug']);
$force = !empty($_GET['force']);

$data_dir = __DIR__ . '/../crm/data';
if (!is_dir($data_dir)) {
    @mkdir($data_dir, 0755, true);
    @file_put_contents($data_dir . '/.htaccess', "Deny from all\n");
}
$cache_file = $data_dir . '/ice-cache.json';
$TTL = 1800; // 30 دقیقه — نرخ توافقی روزانه منتشر می‌شود

$cached = null;
if (file_exists($cache_file)) {
    $tmp = json_decode(@file_get_contents($cache_file), true);
    if (is_array($tmp) && !empty($tmp['rates'])) {
        $cached = $tmp;
        if (!$force && isset($tmp['ts']) && (time() - (int)$tmp['ts']) < $TTL) {
            $tmp['ok'] = true;
            $tmp['cache'] = 'fresh';
            echo json_encode($tmp, JSON_UNESCAPED_UNICODE);
            exit;
        }
    }
}

/* ---------- کمکی‌ها ---------- */
function ice_digits($s)
{
    return strtr((string)$s, array(
        '۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4',
        '۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
        '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
        '٬' => ',', '،' => ',', '٫' => '.',
    ));
}

/** عدد خام (بدون واحد) از یک رشتهٔ سند */
function ice_num($v)
{
    $s = ice_digits(is_scalar($v) ? (string)$v : '');
    $s = preg_replace('/[^0-9.]/', '', $s === null ? '' : $s);
    if ($s === '' || !is_numeric($s)) return 0;
    $n = (float)$s;
    return $n > 0 ? $n : 0;
}

/**
 * نرمال‌سازی واحد: ICE نرخ را معمولاً به «ریال» می‌دهد، اما برخی صفحات «تومان»
 * منتشر می‌کنند. عدد کمتر از ۲۰۰٬۰۰۰ برای دلار یقیناً تومان است (دلار ریالی
 * میلیونی است)؛ در این حالت ×۱۰ می‌شود و در خروجی unit_note ثبت می‌گردد.
 */
function ice_to_rial($n, &$scaled)
{
    $n = (float)$n;
    if ($n > 0 && $n < 200000) { $scaled = true; return (int)round($n * 10); }
    return (int)round($n);
}

function ice_http_get($url, $timeout = 8)
{
    $do = function ($verify) use ($url, $timeout) {
        $ch = curl_init($url);
        if (!$ch) return null;
        curl_setopt_array($ch, array(
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_SSL_VERIFYPEER => $verify,
            CURLOPT_SSL_VERIFYHOST => $verify ? 2 : 0,
            CURLOPT_ENCODING => '',
            CURLOPT_HTTPHEADER => array(
                'Accept: application/json,text/html;q=0.9,*/*;q=0.8',
                'Accept-Language: fa-IR,fa;q=0.9,en;q=0.8',
                'Referer: https://ice.ir/',
            ),
            CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        ));
        $body = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return ($code >= 200 && $code < 300 && $body) ? $body : null;
    };
    $body = $do(true);
    if ($body !== null) return $body;
    return $do(false);
}

/** نگاشت نام/کد ارز به کلید استاندارد خودمان */
function ice_cur_key($s)
{
    $s = strtoupper(ice_digits($s));
    if (strpos($s, 'USD') !== false || strpos($s, 'دلار') !== false || strpos($s, 'DOLLAR') !== false) return 'USD';
    if (strpos($s, 'EUR') !== false || strpos($s, 'یورو') !== false || strpos($s, 'EURO') !== false) return 'EUR';
    if (strpos($s, 'CNY') !== false || strpos($s, 'یوان') !== false || strpos($s, 'YUAN') !== false || strpos($s, 'RMB') !== false) return 'CNY';
    if (strpos($s, 'AED') !== false || strpos($s, 'درهم') !== false || strpos($s, 'DIRHAM') !== false) return 'AED';
    return '';
}

/** تلاش برای خواندن JSON عمومی */
function ice_from_json($body, &$scaled)
{
    $j = json_decode($body, true);
    if (!is_array($j)) return array();
    $out = array();
    $walk = function ($node, $depth) use (&$walk, &$out, &$scaled) {
        if ($depth > 6 || !is_array($node)) return;
        $ctx = '';
        foreach (array('symbol', 'code', 'currency', 'iso', 'name', 'title', 'label') as $k) {
            if (isset($node[$k]) && is_scalar($node[$k])) { $ctx .= ' ' . $node[$k]; }
        }
        $key = ice_cur_key($ctx);
        if ($key && empty($out[$key])) {
            foreach (array('value', 'price', 'rate', 'close', 'last', 'sell', 'buy', 'amount', 'p') as $vk) {
                if (isset($node[$vk])) {
                    $n = ice_num($node[$vk]);
                    if ($n > 0) { $out[$key] = ice_to_rial($n, $scaled); break; }
                }
            }
        }
        foreach ($node as $child) { if (is_array($child)) $walk($child, $depth + 1); }
    };
    $walk($j, 0);
    return $out;
}

/** تلاش برای خواندن جدول HTML صفحهٔ ICE */
function ice_from_html($body, &$scaled)
{
    $out = array();
    if (stripos($body, '<tr') === false) return $out;
    if (!preg_match_all('/<tr\b[^>]*>(.*?)<\/tr>/is', $body, $m)) return $out;
    foreach ($m[1] as $row) {
        $text = trim(preg_replace('/\s+/u', ' ', strip_tags($row)));
        if ($text === '') continue;
        $key = ice_cur_key($text);
        if (!$key || !empty($out[$key])) continue;
        if (!preg_match_all('/\d[\d\.,]{2,}/', ice_digits($text), $nums)) continue;
        $best = 0;
        foreach ($nums[0] as $raw) {
            $n = ice_num($raw);
            if ($n > $best) $best = $n;
        }
        if ($best > 1000) $out[$key] = ice_to_rial($best, $scaled);
    }
    return $out;
}

/* ---------- تلاش‌ها ---------- */
$scaled = false;
$tried = array();
$rates = array();

$json_urls = array(
    'https://ice.ir/api/v1/currency/rates',
    'https://ice.ir/api/rates',
    'https://ice.ir/api/v1/rates',
);
foreach ($json_urls as $u) {
    $body = ice_http_get($u, 6);
    $tried[] = array('url' => $u, 'http' => $body === null ? 'fail' : 'ok');
    if ($body === null) continue;
    $got = ice_from_json($body, $scaled);
    foreach ($got as $k => $v) { if (empty($rates[$k])) $rates[$k] = $v; }
    if (count($rates) >= 2) break;
}

if (count($rates) < 2) {
    $pages = array('https://ice.ir/', 'https://ice.ir/currency');
    foreach ($pages as $u) {
        $body = ice_http_get($u, 8);
        $tried[] = array('url' => $u, 'http' => $body === null ? 'fail' : 'ok');
        if ($body === null) continue;
        $got = ice_from_html($body, $scaled);
        foreach ($got as $k => $v) { if (empty($rates[$k])) $rates[$k] = $v; }
        if (count($rates) >= 2) break;
    }
}

/* هیچ نرخی بدون منبع مصرف نمی‌شود؛ فقط کش تازه/کهنه با برچسب */
if (!$rates) {
    if ($cached) {
        $cached['ok'] = true;
        $cached['cache'] = 'stale';
        $cached['staleMin'] = (int)round((time() - (int)$cached['ts']) / 60);
        if ($debug) $cached['tried'] = $tried;
        echo json_encode($cached, JSON_UNESCAPED_UNICODE);
        exit;
    }
    $out = array(
        'ok' => false,
        'reason' => 'سامانهٔ ice.ir در دسترس نیست (احتمالاً محدودیت دسترسی از خارج ایران یا تغییر ساختار صفحه).',
        'hint' => 'نرخ توافقی همان روز را از ice.ir بگیرید و در پنجرهٔ پرسش نرخ وارد کنید؛ فرم با نرخ شما و ذکر منبع ساخته می‌شود.',
        'unit' => 'rial',
        't' => date('Y-m-d H:i'),
        'ts' => time(),
    );
    if ($debug) $out['tried'] = $tried;
    echo json_encode($out, JSON_UNESCAPED_UNICODE);
    exit;
}

$payload = array(
    'ok' => true,
    'rates' => $rates,
    'unit' => 'rial',
    'unit_note' => $scaled ? 'مقدار صفحه تومانی بود و ×۱۰ به ریال تبدیل شد' : '',
    'src' => 'ice.ir',
    'ts' => time(),
    't' => date('Y-m-d H:i'),
    'cache' => 'live',
);
@file_put_contents($cache_file, json_encode($payload, JSON_UNESCAPED_UNICODE), LOCK_EX);
if ($debug) $payload['tried'] = $tried;
echo json_encode($payload, JSON_UNESCAPED_UNICODE);
