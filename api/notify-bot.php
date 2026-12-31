<?php
/* =====================================================================
   PTF CRM — notify-bot.php — v13.5 — US-333
   ارسال اعلان به بات تلگرام و/یا بله شرکت
   کانفیگ: bot-config.php خارج از public_html (مثل sms-config.php)
   اکشن‌ها:
     ?action=status → بررسی کانفیگ و اتصال
     ?action=send   → POST {text} → ارسال به همه کانال‌های فعال
   ===================================================================== */
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
require_once __DIR__ . '/rfq-notify-lib.php';
require_once __DIR__ . '/auth.php';

/* Pairing challenges and personal chat bindings are server-side state. The
   browser may display a code, but it can never grant itself a chat_id. */
function bot_pair_file() {
    $dir = __DIR__ . '/../crm/data';
    if (!is_dir($dir)) @mkdir($dir, 0750, true);
    if (!file_exists($dir . '/.htaccess')) @file_put_contents($dir . '/.htaccess', "Deny from all\n");
    return $dir . '/bot_pairs.json';
}
function bot_pair_rows($file) {
    if (!is_file($file)) return [];
    $raw = @file_get_contents($file);
    $rows = json_decode((string)$raw, true);
    return is_array($rows) ? $rows : [];
}
function bot_pair_transact($callback) {
    $file = bot_pair_file();
    $lock = @fopen($file . '.lock', 'c+');
    if (!$lock || !@flock($lock, LOCK_EX)) {
        if ($lock) @fclose($lock);
        return false;
    }
    try {
        $rows = bot_pair_rows($file);
        $result = call_user_func_array($callback, [&$rows]);
        $tmp = $file . '.tmp.' . bin2hex(random_bytes(6));
        $json = json_encode($rows, JSON_UNESCAPED_UNICODE);
        if ($json === false || @file_put_contents($tmp, $json, LOCK_EX) === false || !@rename($tmp, $file)) {
            @unlink($tmp);
            return false;
        }
        return $result;
    } finally {
        @flock($lock, LOCK_UN);
        @fclose($lock);
    }
}
function bot_personal_pair_allowed($identity, $chatId, $app) {
    $user = (string)($identity['user'] ?? '');
    return (bool)bot_pair_transact(function (&$rows) use ($user, $chatId, $app) {
        foreach ($rows as $row) {
            if (empty($row['paired'])) continue;
            if ((string)($row['user'] ?? '') !== $user) continue;
            if ((string)($row['chat_id'] ?? '') !== (string)$chatId) continue;
            if ((string)($row['app'] ?? '') !== (string)$app) continue;
            return true;
        }
        return false;
    });
}
function bot_rate_limit($identity, $action) {
    $dir = __DIR__ . '/../crm/data';
    if (!is_dir($dir)) @mkdir($dir, 0750, true);
    $file = $dir . '/bot_rate.json';
    $lock = @fopen($file . '.lock', 'c+');
    if (!$lock || !@flock($lock, LOCK_EX)) {
        if ($lock) @fclose($lock);
        return false;
    }
    try {
        $now = time();
        $rows = is_file($file) ? (json_decode((string)@file_get_contents($file), true) ?: []) : [];
        if (!is_array($rows)) $rows = [];
        foreach ($rows as $key => $row) {
            if (!is_array($row) || $now - (int)($row['start'] ?? 0) > 3600) unset($rows[$key]);
        }
        $key = hash('sha256', (string)($identity['user'] ?? '') . '|' . ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . '|' . $action);
        if (!isset($rows[$key]) || !is_array($rows[$key])) $rows[$key] = ['n' => 0, 'start' => $now];
        $rows[$key]['n'] = (int)($rows[$key]['n'] ?? 0) + 1;
        $rows[$key]['t'] = $now;
        $json = json_encode($rows, JSON_UNESCAPED_UNICODE);
        if ($json === false || @file_put_contents($file, $json, LOCK_EX) === false) return false;
        return (int)$rows[$key]['n'] <= 30;
    } finally {
        @flock($lock, LOCK_UN);
        @fclose($lock);
    }
}

function bot_cfg() {
    $paths = [
        dirname(__DIR__, 2) . '/bot-config.php',
        dirname(__DIR__, 3) . '/bot-config.php',
        dirname(__DIR__) . '/bot-config.php', // fallback اضطراری
        __DIR__ . '/bot-config.php', // fallback داخل پوشه api
    ];
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    foreach ($paths as $p) {
        if (file_exists($p)) {
            $c = include $p;
            if (is_array($c)) {
                foreach (['telegram_token', 'telegram_chat_id', 'bale_token', 'bale_chat_id'] as $k) {
                    if (isset($c[$k]) && is_string($c[$k])) {
                        $c[$k] = trim(str_replace($fa, $en, $c[$k]));
                    }
                }
                return $c;
            }
        }
    }
    return null;
}

/* فقط از خود دامنه (همان الگوی امنیتی storage.php) — با پشتیبانی پورت‌های غیرستاندارد */
$ref = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';
$host = $_SERVER['HTTP_HOST'] ?? '';
if ($ref && $host) {
    $refHost = parse_url($ref, PHP_URL_HOST);
    $hostOnly = preg_replace('/:\d+$/', '', $host);
    if ($refHost && strcasecmp((string)$refHost, (string)$hostOnly) !== 0) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Cross-origin blocked']);
        exit;
    }
}

$action = $_GET['action'] ?? ($_POST['action'] ?? '');
$botIdentity = auth_verify_token(auth_get_header_token());
if (!$botIdentity) {
    http_response_code(401);
    echo json_encode(['ok' => false, 'error' => 'authentication_required', 'needLogin' => true], JSON_UNESCAPED_UNICODE);
    exit;
}
$botRole = strtolower((string)($botIdentity['role'] ?? ''));
$botAllRoles = ['admin', 'chairman', 'ceo', 'commercial', 'sales', 'buyer', 'accountant', 'collector'];
$botSeniorRoles = ['admin', 'chairman', 'ceo', 'commercial'];
if (!in_array($botRole, $botAllRoles, true)) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'permission_denied'], JSON_UNESCAPED_UNICODE);
    exit;
}
/* Health/queue details and messages to the company group are administrative. */
if ($action === 'status' && !in_array($botRole, $botSeniorRoles, true)) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'permission_denied'], JSON_UNESCAPED_UNICODE);
    exit;
}
$botInput = json_decode(file_get_contents('php://input'), true);
if (!is_array($botInput)) $botInput = [];
$botHasPersonalDestination = trim((string)($botInput['chat_id'] ?? '')) !== '';
if ($action === 'send' && !$botHasPersonalDestination && !in_array($botRole, $botSeniorRoles, true)) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'group_send_permission_denied'], JSON_UNESCAPED_UNICODE);
    exit;
}

$cfg = bot_cfg();
if (!$cfg) {
    http_response_code(503);
    echo json_encode(['ok' => false, 'error' => 'bot-config.php یافت نشد — طبق BOT-SETUP-GUIDE.md بسازید و خارج از public_html آپلود کنید'], JSON_UNESCAPED_UNICODE);
    exit;
}

function bot_post($url, $payload) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 12,
        CURLOPT_CONNECTTIMEOUT => 6,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
    ]);
    $res = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    return ['code' => $code, 'body' => $res, 'err' => $err];
}

/* v34.39.59 (BOT-MSG-P2): تلگرام/بله خطای منطقی را با HTTP 200 و بدنهٔ
   {"ok":false,...} برمی‌گردانند (مثلاً «chat not found» یا «bot was kicked»).
   پیش از این فقط کد HTTP چک می‌شد، پس CRM به کاربر «ارسال شد» می‌گفت در حالی که
   پیام هرگز به گروه نرسیده بود. حالا فقط ok===true در بدنهٔ JSON = ارسال موفق. */
function bot_delivered(array $res): bool {
    if ($res['code'] < 200 || $res['code'] >= 300) return false;
    $reply = is_string($res['body'] ?? null) ? json_decode($res['body'], true) : null;
    return is_array($reply) && ($reply['ok'] ?? false) === true;
}

switch ($action) {
    case 'status':
        $chans = [];
        if (!empty($cfg['telegram_token']) && !empty($cfg['telegram_chat_id'])) $chans[] = 'تلگرام';
        if (!empty($cfg['bale_token']) && !empty($cfg['bale_chat_id'])) $chans[] = 'بله';
        if (!$chans) { echo json_encode(['ok' => false, 'error' => 'هیچ کانالی در bot-config.php کامل نیست'], JSON_UNESCAPED_UNICODE); break; }
        $rfqAuto = ptf_rfq_notify_enabled();
        /* v34.39.60 (BOT-MSG-P1-6 — «بات وصل است ولی پیام نمی‌آید»): تا امروز وضعیت
           فقط می‌گفت «فعال»، هرچند پیام‌هایی در صف `uncertain`/`failed` مانده باشند.
           حالا شمارش صف هم برگردانده می‌شود تا «پیام نرسیده» قابل دیدن و پیگیری باشد
           (بدون متن پیام، بدون توکن). */
        $outbox = null;
        try { $outbox = ptf_rfq_notify_counts(); } catch (Throwable $e) { $outbox = null; }
        $healthParts = [];
        if (is_array($outbox)) {
            $stuck = (int)($outbox['uncertain'] ?? 0) + (int)($outbox['failed'] ?? 0);
            if ((int)($outbox['uncertain'] ?? 0) > 0) $healthParts[] = (int)$outbox['uncertain'] . ' پیام تأییدنشده (uncertain) — گروه را بررسی کنید';
            if ((int)($outbox['failed'] ?? 0) > 0) $healthParts[] = (int)$outbox['failed'] . ' پیام ناموفق (failed)';
            if ((int)($outbox['pending'] ?? 0) > 0) $healthParts[] = (int)$outbox['pending'] . ' پیام در صف';
            if ((int)($outbox['recoveryPending'] ?? 0) > 0) $healthParts[] = (int)$outbox['recoveryPending'] . ' فایل بازیابی در انتظار';
            /* v34.39.61 (BOT-MSG-P1-4): تغییر واقعی روی ردیفی با شناسهٔ تکراری اعلام
               نشد (حدس ممنوع) — این عدد جلوی «پیام نیامد ولی کسی خبر ندارد» را می‌گیرد. */
            if ((int)($outbox['ambiguousRows'] ?? 0) > 0) $healthParts[] = (int)$outbox['ambiguousRows'] . ' تغییر به‌خاطر شناسهٔ تکراری اعلام نشد (حدس ممنوع) — ردیف‌های تکراری CRM را ادغام کنید';
            /* v34.39.63 (BOT-MSG-P2-7): پیام‌های کهنه به گروه نمی‌روند — عمدی و دیدنی */
            if ((int)($outbox['expired'] ?? 0) > 0) $healthParts[] = (int)$outbox['expired'] . ' پیام کهنه منقضی شد و به گروه نرفت (رویداد قدیمی)';
            /* v34.39.63 (BOT-MSG-P2-8): «صف پاک نمی‌شود» = cron یا ترافیک کافی نیست */
            if ((int)($outbox['pending'] ?? 0) > 0 && (int)($outbox['oldestPendingAge'] ?? 0) > 120) {
                $mins = (int)floor(((int)$outbox['oldestPendingAge']) / 60);
                $healthParts[] = 'قدیمی‌ترین پیام در صف ' . $mins . ' دقیقه است خارج نشده — cron (`php api/rfq-notify-cron.php`) یا ترافیک سایت را بررسی کنید';
            }
            if ($stuck > 0) $healthParts[] = 'برای پیگیری: php api/rfq-notify-cron.php --status';
        }
        /* v34.39.63 (BOT-MSG-P2-16): کانال واقعی و دلیل خاموشی/هشدار پیکربندی */
        try {
            $channel = ptf_rfq_notify_channel();
            if (!$channel) {
                $issue = ptf_rfq_notify_config_issue();
                if ($issue !== '') $healthParts[] = 'اعلان خودکار درخواست‌ها کار نمی‌کند: ' . $issue;
            } elseif (!empty($channel['warning'])) {
                $healthParts[] = $channel['warning'];
            }
            $dups = ptf_rfq_notify_cfg_duplicates();
            if ($dups) $healthParts[] = 'چند فایل bot-config.php وجود دارد؛ نسخهٔ مصرف‌شده: ' . basename(dirname(ptf_rfq_notify_cfg_path())) . '/' . basename(ptf_rfq_notify_cfg_path()) . ' — بقیه را حذف کنید (' . count($dups) . ' فایل اضافی)';
        } catch (Throwable $eCfg) {}
        $health = $healthParts ? implode("\n", $healthParts) : 'صف ارسال سالم است — پیامی در انتظار نمانده';
        echo json_encode(['ok' => true, 'rfq_notifications' => $rfqAuto,
            'outbox' => $outbox, 'health' => $health,
            'info' => 'کانال‌های فعال: ' . implode('، ', $chans) . "\nاعلان خودکار درخواست‌ها در گروه تلگرام: " . ($rfqAuto ? 'فعال' : 'غیرفعال — تنظیمات گروه/ربات را بررسی کنید')], JSON_UNESCAPED_UNICODE);
        break;

    /* A random, expiring challenge is issued by the server and bound to the
       authenticated username. This prevents guessing or pairing another user. */
    case 'pair_start':
        try {
            $code = 'PTF-' . strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($botIdentity['user'] ?? ''))) . '-' . bin2hex(random_bytes(8));
        } catch (Throwable $e) {
            http_response_code(503);
            echo json_encode(['ok' => false, 'error' => 'pairing_unavailable'], JSON_UNESCAPED_UNICODE);
            break;
        }
        $expires = time() + 900;
        $user = (string)($botIdentity['user'] ?? '');
        $saved = bot_pair_transact(function (&$rows) use ($code, $user, $expires) {
            if ($user === '') return false;
            $rows[] = ['code' => $code, 'user' => $user, 'expires' => $expires, 'paired' => false, 'chat_id' => '', 'app' => '', 'name' => ''];
            return true;
        });
        if (!$saved) { http_response_code(503); echo json_encode(['ok' => false, 'error' => 'pairing_store_unavailable']); break; }
        echo json_encode(['ok' => true, 'code' => $code, 'expires' => $expires], JSON_UNESCAPED_UNICODE);
        break;

    case 'pair':
        $code = preg_replace('/[^A-Za-z0-9\-]/', '', $_GET['code'] ?? '');
        if (strlen($code) < 20) { echo json_encode(['ok' => false, 'error' => 'کد نامعتبر']); break; }
        $user = (string)($botIdentity['user'] ?? '');
        $challenge = bot_pair_transact(function (&$rows) use ($code, $user) {
            foreach ($rows as $i => $row) {
                if ((string)($row['code'] ?? '') !== $code) continue;
                if ((string)($row['user'] ?? '') !== $user) return ['error' => 'permission_denied'];
                if (!empty($row['paired'])) return ['error' => 'already_paired'];
                if ((int)($row['expires'] ?? 0) < time()) { unset($rows[$i]); return ['error' => 'expired']; }
                return ['index' => $i];
            }
            return ['error' => 'not_found'];
        });
        if (!is_array($challenge) || isset($challenge['error'])) {
            $message = is_array($challenge) ? ($challenge['error'] ?? 'not_found') : 'store_unavailable';
            http_response_code($message === 'permission_denied' ? 403 : 400);
            echo json_encode(['ok' => false, 'error' => $message], JSON_UNESCAPED_UNICODE);
            break;
        }
        $found = null;
        if (!empty($cfg['telegram_token'])) {
            $r = bot_post('https://api.telegram.org/bot' . $cfg['telegram_token'] . '/getUpdates', ['limit' => 100]);
            $j = json_decode($r['body'] ?: '', true);
            foreach (($j['result'] ?? []) as $u) {
                $msg = $u['message'] ?? null;
                if ($msg && isset($msg['text']) && strpos($msg['text'], $code) !== false && ($msg['chat']['type'] ?? '') === 'private') {
                    $found = ['chat_id' => (string)$msg['chat']['id'], 'name' => trim(($msg['chat']['first_name'] ?? '') . ' ' . ($msg['chat']['last_name'] ?? '')), 'app' => 'telegram'];
                }
            }
        }
        if (!$found && !empty($cfg['bale_token'])) {
            $r2 = bot_post('https://tapi.bale.ai/bot' . $cfg['bale_token'] . '/getUpdates', ['limit' => 100]);
            $j2 = json_decode($r2['body'] ?: '', true);
            foreach (($j2['result'] ?? []) as $u2) {
                $msg2 = $u2['message'] ?? null;
                if ($msg2 && isset($msg2['text']) && strpos($msg2['text'], $code) !== false && ($msg2['chat']['type'] ?? 'private') === 'private') {
                    $found = ['chat_id' => (string)$msg2['chat']['id'], 'name' => trim($msg2['chat']['first_name'] ?? ''), 'app' => 'bale'];
                }
            }
        }
        if (!$found) {
            echo json_encode(['ok' => false, 'error' => 'کد پیدا نشد — مطمئن شوید کد را برای بات فرستاده‌اید و دوباره بزنید'], JSON_UNESCAPED_UNICODE);
            break;
        }
        /* Commit the binding only if the same user's challenge is still valid. */
        $saved = bot_pair_transact(function (&$rows) use ($code, $user, $found) {
            foreach ($rows as $i => $row) {
                if ((string)($row['code'] ?? '') !== $code || (string)($row['user'] ?? '') !== $user || !empty($row['paired'])) continue;
                if ((int)($row['expires'] ?? 0) < time()) return false;
                $rows[$i]['chat_id'] = (string)$found['chat_id'];
                $rows[$i]['app'] = (string)$found['app'];
                $rows[$i]['name'] = (string)$found['name'];
                $rows[$i]['paired'] = true;
                $rows[$i]['paired_at'] = time();
                $rows[$i]['expires'] = 0;
                return true;
            }
            return false;
        });
        if (!$saved) { http_response_code(409); echo json_encode(['ok' => false, 'error' => 'challenge_expired_or_reused']); break; }
        echo json_encode(['ok' => true] + $found, JSON_UNESCAPED_UNICODE);
        break;

    case 'send':
        $in = $botInput;
        $text = trim(mb_substr((string)($in['text'] ?? ''), 0, 3500));
        if ($text === '') { echo json_encode(['ok' => false, 'error' => 'متن خالی']); break; }
        $sent = [];
        $errs = [];
        /* Personal destinations must be a pairing bound to this exact user. */
        $pChat = preg_replace('/[^\d\-]/', '', (string)($in['chat_id'] ?? ''));
        $pApp = (string)($in['app'] ?? 'telegram');
        if ($pChat !== '') {
            if (!in_array($pApp, ['telegram', 'bale'], true) || !bot_personal_pair_allowed($botIdentity, $pChat, $pApp)) {
                http_response_code(403);
                echo json_encode(['ok' => false, 'error' => 'personal_pairing_required'], JSON_UNESCAPED_UNICODE);
                break;
            }
            if (!bot_rate_limit($botIdentity, $action)) { http_response_code(429); echo json_encode(['ok' => false, 'error' => 'سقف ۳۰ پیام در ساعت'], JSON_UNESCAPED_UNICODE); break; }
            if ($pApp === 'telegram' && !empty($cfg['telegram_token'])) {
                $rp = bot_post('https://api.telegram.org/bot' . $cfg['telegram_token'] . '/sendMessage', ['chat_id' => $pChat, 'text' => $text]);
                if (bot_delivered($rp)) $sent[] = 'telegram-personal';
                else $errs[] = 'tg-p:' . $rp['code'] . (!empty($rp['err']) ? ' (' . $rp['err'] . ')' : '');
            }
            if ($pApp === 'bale' && !empty($cfg['bale_token'])) {
                $rp2 = bot_post('https://tapi.bale.ai/bot' . $cfg['bale_token'] . '/sendMessage', ['chat_id' => $pChat, 'text' => $text]);
                if (bot_delivered($rp2)) $sent[] = 'bale-personal';
                else $errs[] = 'bale-p:' . $rp2['code'] . (!empty($rp2['err']) ? ' (' . $rp2['err'] . ')' : '');
            }
            echo json_encode(['ok' => count($sent) > 0, 'sent' => $sent, 'errors' => $errs], JSON_UNESCAPED_UNICODE);
            break;
        }
        if (!in_array($botRole, $botSeniorRoles, true)) {
            http_response_code(403);
            echo json_encode(['ok' => false, 'error' => 'group_send_permission_denied'], JSON_UNESCAPED_UNICODE);
            break;
        }
        if (!bot_rate_limit($botIdentity, $action)) { http_response_code(429); echo json_encode(['ok' => false, 'error' => 'سقف ۳۰ پیام در ساعت'], JSON_UNESCAPED_UNICODE); break; }
        /* تلگرام: Bot API رسمی */
        if (!empty($cfg['telegram_token']) && !empty($cfg['telegram_chat_id'])) {
            $r = bot_post('https://api.telegram.org/bot' . $cfg['telegram_token'] . '/sendMessage',
                ['chat_id' => $cfg['telegram_chat_id'], 'text' => $text]);
            if (bot_delivered($r)) $sent[] = 'telegram';
            else $errs[] = 'telegram:' . $r['code'] . (!empty($r['err']) ? ' (' . $r['err'] . ')' : '');
        }
        /* بله: Bot API (سازگار با تلگرام — tapi.bale.ai) */
        if (!empty($cfg['bale_token']) && !empty($cfg['bale_chat_id'])) {
            $r = bot_post('https://tapi.bale.ai/bot' . $cfg['bale_token'] . '/sendMessage',
                ['chat_id' => $cfg['bale_chat_id'], 'text' => $text]);
            if (bot_delivered($r)) $sent[] = 'bale';
            else $errs[] = 'bale:' . $r['code'] . (!empty($r['err']) ? ' (' . $r['err'] . ')' : '');
        }
        echo json_encode(['ok' => count($sent) > 0, 'sent' => $sent, 'errors' => $errs], JSON_UNESCAPED_UNICODE);
        break;

    default:
        echo json_encode(['ok' => false, 'error' => 'action نامعتبر']);
}
