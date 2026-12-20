# بررسی عمیق (RCA) — «ورود کند» و «تغییرات روی سرور تأیید نمی‌شود»

**تاریخ:** ۱۴۰۵/۰۹/۱۶ (۲۰۲۶-۱۲-۰۷) · **نسخهٔ بررسی‌شده:** `v34.39.77` (کامیت `1cfdf2d`) · **شاخه:** `arena/a7dad16b-pishtaj-ir`
**نوع سند:** فقط تحلیل و پیشنهاد — **هیچ خطی از کد تغییر نکرده است.** تنها خروجی همین فایل است.

---

## ۰) خلاصهٔ مدیریتی

هر دو شکایت از یک ناحیه می‌آیند: **مسیر بوت (pull + مهاجرت خودکار) و مسیر ارسال (dirty/queue → data_push)**. سه یافتهٔ اصلی:

1. **ورود کند، چون پردهٔ «آماده‌سازی» تا پایان یک «انتقال یک‌بارهٔ کامل» بسته نمی‌شود** و آن انتقال برای **هر کاربر روی هر دستگاه** جدا شمرده می‌شود (نه هر دستگاه). اگر یک کلید روی سرور پذیرفته نشود، نشانگر «انجام شد» هرگز ثبت نمی‌شود و این انتقال **در هر ورود، تا سقف ۴۰ ثانیه** تکرار می‌شود.
2. **دکمهٔ «تلاش مجدد» در بسیاری از موارد واقعاً کاری نمی‌کند** — کد آن در حالت «درخواست در جریان» عمداً `false` برمی‌گرداند و فقط تایمر ۴۵ ثانیه‌ای را از نو مسلح می‌کند. چون هیچ‌کدام از درخواست‌های `sync.js` **تایم‌اوت/Abort** ندارند، یک اتصال نیمه‌بازِ TCP می‌تواند قفلِ `state.pushing / state.pullRequesting` را برای همیشه روشن نگه دارد.
3. **کلیدها «گیر» می‌کنند چون یک ردِ قطعی سرور (سپر داده‌صفر / بالای ۸MB / نقش)، هیچ‌وقت «تأیید» نمی‌شود و هیچ‌وقت هم «رها» نمی‌شود**؛ کلاینت آن را برای همیشه dirty نگه می‌دارد و (در دستگاه‌های فاز B غیرفعال) **هر ۴ ثانیه** کل مجموعهٔ dirty را دوباره می‌فرستد. همین «طوفان push» قفل نوشتن سرور (`flock`) را می‌گیرد و push/pull سایر دستگاه‌ها را با ۵۰۳ برمی‌گرداند — یعنی «تغییرات دستگاه من روی سرور تأیید نشد».

| # | علت | اثر کاربری | وضعیت شاهد | اقدام پیشنهادی |
|---|---|---|---|---|
| A | مهاجرت خودکار روی پردهٔ ورود، با نشانگر **per-user** | ورود ۱۰–۴۰ ثانیه؛ تکرار در هر ورود | ✅ کد | P0-۱ |
| B | شکست **دائمی** pull (یک کلیدِ ناخوانا / `{}` / مسیر اتمیک خاموش) | «تلاش مجدد» هم فایده ندارد | ✅ کد (احتمال بالا) | P0-۲ |
| C | «تلاش مجدد» در حالت in-flight نادیده می‌شود + نبود تایم‌اوت | دکمه بی‌اثر / قفل کامل همگام‌سازی | ✅ کد | P0-۳ |
| D | محدودکنندهٔ نرخ ورود، **ورودهای موفق را هم می‌شمارد** | قفل ۱۵ دقیقه‌ای در حالی که UI «۶۰ ثانیه» می‌گوید | ✅ کد | P1-۱ |
| E | `refreshAuthToken` نمی‌تواند توکن را تازه کند و همیشه reload به صفحهٔ ورود می‌زند | حلقهٔ ورود مجدد + دانلود دوبارهٔ ۱۱۴ اسکریپت | ✅ کد | P1-۲ |
| F | حجم بوت: ۱۱۴ اسکریپت `defer`، ۶.۷MB JS؛ SW برای shell **network-first** است | ورود کند روی اینترنت ضعیف؛ بدتر پس از هر انتشار | ✅ کد (زمان نیاز به سنجش) | P2-۱ |
| G | ردهای قطعی سرور بدون `krevs` و بدون مسیر «رهاسازی» | کلید گیرکرده + نوار زرد دائمی + حلقهٔ ۴ثانیه‌ای | ✅ کد | P0-۴ |
| H | کورسور (`ptf_sync_rev`) می‌تواند از سرور جلو بزند؛ `since>=rev` پاسخ خالی می‌دهد | دستگاه هرگز دلتا نمی‌گیرد (دادهٔ کهنه) | ✅ کد + کامنت خودِ تیم | P1-۳ |
| I | batch بی‌سقفِ بایت + نبود backoff برای ۵۰۳ + نگه‌داشتن flock در کل درخواست | batchهای بزرگ/کند ⇒ شکست کل دسته، ۵۰۳ برای بقیه | ✅ کد | P2-۲ |

---

## ۱) روش کار و مرز «تأییدشده با کد» و «نیازمند شاهد زمان‌اجرا»

- همهٔ ادعاهای این سند با **خواندن کد همین نسخه** و ارجاع `file:line` آمده‌اند. هیچ ادعایی بر پایهٔ حدسِ رفتار مرورگر نیست، مگر جایی که صریحاً «فرضیه» علامت خورده باشد.
- اعداد زمان‌بندی (چند ثانیه طول می‌کشد) **در این محیط قابل اندازه‌گیری نیست**؛ آن‌ها را باید با ابزارهای بخش ۵ روی دستگاه واقعی و سرور واقعی گرفت.
- مستثنی شد (با grep تأیید شد): قفلِ session در PHP (`session_start` در `api/*.php` صفر است) ⇒ **علت کندی، قفلِ سروریِ نشست نیست**.
- مستثنی شد: `bcrypt` (هزینهٔ ~۵۰–۱۰۰ms؛ در ورودهای بعدی فقط برای کاربران legacy یک‌بار مهاجرت می‌شود — `api/crm.php:1789`).

---

## ۲) مسئلهٔ ۱ — «بعد از زدن رمز، دیر وارد می‌شود و بیشتر وقت‌ها باید تلاش مجدد بزنم»

### ۲.۱ توالی واقعی ورود (از کلیک تا آماده‌شدن)

| مرحله | محل | نکتهٔ مهم |
|---|---|---|
| ۱ | `crm/index.html:2019` `doLogin()` | `lock` محلی → `sha256Hex` → `ptfServerLogin` (`:1952`) |
| ۲ | `index.html:2041-2056` | موفق ⇒ `ptfAuthLoginWrite` + `usersPullFromServer` (غیرمسدودکننده) + `showCrm()` |
| ۳ | `index.html:2195` `showCrm()` | ریشهٔ CRM نمایش داده می‌شود و **پردهٔ آماده‌سازی روشن می‌شود** (`:2225`) |
| ۴ | `crm/sync.js:2814` | `showCrm` پیچیده می‌شود: `setTimeout(boot, 900)` |
| ۵ | `sync.js:2605` `boot()` → `initialSync()` (`:2502`) | دروازهٔ آب‌رسانی IDB تا ۲ ثانیه (`:1874-1884`)، سپس `pullCheck()` |
| ۶ | `sync.js:1869` → `1987` `fetch(pullUrl)` | **بدون تایم‌اوت**؛ پاسخ کامل → `ptfValidatePullPayload` (`:1614`) |
| ۷ | `sync.js:2575` `finishReady()` | فقط از این‌جا `ptfBootSplashReady` صدا می‌شود |
| ۸ | `sync.js:2575-2589` | **اگر انتقال یک‌باره لازم باشد، مرحلهٔ ۷ تا پایان آن به تأخیر می‌افتد (failsafe ۴۰ ثانیه)** |

نکتهٔ کلیدی: پرده با «ورود موفق» بسته نمی‌شود؛ با **`ptfBootSplashReady`** بسته می‌شود. یعنی «کندی ورود» = «کندی pull + مهاجرت»، نه «کندی احراز هویت».

### ۲.۲ علت A (اصلی‌ترین) — انتقال یک‌باره روی مسیر ورود، با نشانگر per-user

```js
// crm/client-server.js:61-73  — نشانگرها به نام کاربر‌اند، نه دستگاه
function flushKey()  { return 'ptf_b_flushed_' + (u || '_'); }
function syncedKey() { return 'ptf_b_synced_'  + (u || '_'); }
function isSynced()  { return localStorage.getItem(syncedKey()) === '1'; }
```

```js
// crm/sync.js:2581-2587
if (window.ptfBMigrationNeeded()) {           // = flushRequired() || !isSynced()
  ptfBootSplashStep('migrate', {});           // پیام «در حال انتقال و همگرایی…»
  setTimeout(finishReady, 40000);             // failsafe
  window.ptfBAutoMigrate({ source:'login', cb: finishReady });
}
```

و `ptfBFinalize` (`client-server.js:983-1040`) در مسیر `autoBoot` **کل مجموعهٔ محلی را** (نه فقط dirty) می‌فرستد:

```js
var keys = bKeys();                       // = SYNC_KEYS ⇒ ۶۶ کلید (api/crm.php:484-485)
readQueuePayload(keys, function (payload) { ... convergeMigration(payload, ...) });
```

پیامدهای قابل‌اثبات:

1. **هر کاربر جدید روی همان دستگاه** (حتی اگر دستگاه مدت‌ها پیش همگرا شده باشد) «انتقال‌نشده» حساب می‌شود ⇒ در هر ورود، یک **آپلود کامل ۶۶ کلیدی** (۴ دستهٔ ۲۰تایی، `client-server.js:652`) قبل از بسته‌شدن پرده.
2. اگر **حتی یک** کلید با `forbidden` / `skipped` / `rejected` برگردد، `unresolved.length` صفر نمی‌شود (`client-server.js:1053-1127`) ⇒ `markFlushed()/markSynced()` هرگز اجرا نمی‌شود ⇒ **هر ورود بعدی همان آپلود کامل را تکرار می‌کند**، تا ابد، با سقف ۴۰ ثانیه.
   - نمونهٔ محتمل: کاربر با نقش `sales` روی دستگاهی که کلیدهای مالی هم دارد → کلیدهای مالی `forbidden` می‌شوند (`api/crm.php:3136`).
3. بدترین حالت زمان: هر دسته ۲۰ کلیدی می‌تواند چند مگابایت باشد و هر دسته **سقف ۲۰ ثانیه** دارد (`client-server.js:493`). ۴ دسته ⇒ تا ۸۰ ثانیه > failsafe ۴۰ ثانیه ⇒ پرده در ثانیهٔ ۴۰ باز می‌شود، ولی push در پس‌زمینه ادامه دارد و **همان دستگاه در هر ورود دوباره از صفر شروع می‌کند**.
4. `hasLocalBusinessPayload()` در مسیر `autoBoot` **بی‌اثر** است (`client-server.js:999`) — یعنی محافظت «دستگاه داده‌دار را خودکار push نکن» در ورود فعال نیست.

> **چرا این علت با شکایت شما جور است:** «بعد از رمز، مدت‌ها طول می‌کشد» + «پیام انتقال/همگرایی» + «بیشتر وقت‌ها روی همان دستگاه».

**شاهد زمان‌اجرا (۳۰ ثانیه):** در کنسول پس از ورود:

```js
ptfBAutoMigState();        // آخرین نتیجهٔ انتقال خودکار: {ok, reason, at}
ptfBStatus();              // {enabled, synced, queue …}  (client-server.js:1446)
Object.keys(localStorage).filter(k => /^ptf_b_(flushed|synced)_/.test(k));   // کاربران همگراشده روی این دستگاه
```

اگر `reason` چیزی مثل `blocked`, `forbidden`, `rejected`, `skipped` بود یا `ok:false`، علت A تأیید می‌شود. اگر کلیدهای `ptf_b_flushed_*` برای چند کاربر وجود داشت، بند ۱ هم تأیید می‌شود.

### ۲.۳ علت B — شکستِ **دائمیِ** pull (به‌جای شکست گذرا): چرا «تلاش مجدد» گاهی هرگز جواب نمی‌دهد

سه سازوکار مستقل که همه به «شکست کل pull» ختم می‌شوند:

1. **یک کلید ناخوانا، کل پاسخ را باطل می‌کند** — `api/crm.php:3535`:
   ```php
   if ($integrityInvalid !== null) {
       ptf_echo_json(['ok'=>false,'error'=>'invalid_server_payload','key'=>$integrityInvalid,'rev'=>$globalRev]);
       break;
   }
   ```
   و مسیر «متحمل‌خطا» (`data_manifest/data_chunk`) در این نسخه **خاموش** است:
   `crm/index.html:2356` ⇒ `window.PTF_CRM_SNAPSHOT_V2 = false;` (نگاه کنید به `sync.js:1914`).
   ⇒ اگر یک فایل `data/sync/*.json` خراب/بریده باشد، **هر ورود** با پردهٔ ۴۵ ثانیه شکست می‌خورد و «تلاش مجدد» همان را تکرار می‌کند.

2. **ناسازگاری شکل `{}` بین PHP و JS** — سرور:
   ```php
   // api/crm.php:1572-1578
   $value = json_decode($raw, true);          // '{}' ⇒ []  (آرایهٔ خالی!)
   $isList = ($value === []) || ...;
   $kind = $isList ? 'array' : 'object';
   ```
   کلاینت:
   ```js
   // crm/sync.js:1595-1598
   if (Array.isArray(value)) return { kind:'array', count:value.length };
   if (value && typeof value==='object') return { kind:'object', count:Object.keys(value).length };
   ```
   ⇒ برای هر کلیدی که مقدارش **دقیقاً `{}`** باشد: سرور `array/0`، مرورگر `object/0` ⇒ `bad = 'k:integrity-mismatch'` (`sync.js:1644-1648`) ⇒ **کل snapshot رد می‌شود** (`sync.js:2013` → `finishPull({ok:false, reason:'integrity'})`).
   **تست ۱۰ ثانیه‌ای روی سرور:** `grep -l '^{}$' data/sync/*.json` — اگر خروجی داشت، این علت قطعی است.
   (کلیدهای شیئی محتمل: `ptf_crm_perms` `crm/perms.js:22`، `ptf_crm_notifprefs`، `ptf_crm_settings`، `ptf_crm_finance`.)

3. **شکست اعتبارسنجی به‌خاطر اختلاف `bytes`**: `expected.bytes !== ptfUtf8Bytes(data[k])` (`sync.js:1646`) — اگر سرور بایتِ رشتهٔ بازکد‌شده (`sync_apply_tombstones` روی کلید تماس/آرشیو) را گزارش کند و کلاینت همان رشته را بگیرد، معادل است؛ **اما** هر تغییری در مسیر بازکد‌گذاری سرور بدون همگام‌سازی نسخه، دوباره به همین بن‌بست می‌رسد. (فرضیه؛ با همان تست بخش ۵ سنجیده شود.)

> **چرا این علت با شکایت شما جور است:** «بیشتر وقت‌ها باید تلاش مجدد بزنم» و «بعضی وقت‌ها اصلاً وارد نمی‌شود» — شکستِ قطعی، با تلاش مجدد بهتر نمی‌شود.

### ۲.۴ علت C — دکمهٔ «تلاش مجدد» در حالت in-flight **عمداً** کاری نمی‌کند

```js
// crm/boot-splash.js:423-449
function onRetry() {
  ...
  armTimers();                    // تایمر ۴۵ثانیه‌ای از نو
  var verdict = window.ptfSyncRetryBootstrap();
  if (verdict === 'reload') location.reload();
  else if (!verdict) setMsg('درخواست قبلی هنوز در جریان است…');
}
```

```js
// crm/sync.js:2277-2283
window.ptfSyncRetryBootstrap = function () {
  if (state.bootstrapped || state.pushing || state.pullRequesting) return false;  // ← هیچ کاری نمی‌کند
  initialSync();
};
```

و `initialSync` هم اگر pull دیگری در جریان باشد از `pullCheck` پاسخ `busy` می‌گیرد (`sync.js:1885`). حالا مهم‌ترین بخش:

**در سراسر `crm/sync.js` هیچ `AbortController`/تایم‌اوتِ درخواست وجود ندارد** (grep روی `AbortController|signal:`: صفر مورد، در برابر ۸ فراخوانی `fetch`). برخلاف آن، مسیر فاز B تایم‌اوت ۲۰ ثانیه دارد (`crm/client-server.js:491-493`). نتیجه: یک اتصال که پاسخش هرگز نمی‌آید (شبکهٔ موبایل/ADSL، پروکسی، PHP کند) ⇒ `state.pullRequesting` یا `state.pushing` **برای همیشه** `true` می‌ماند ⇒
- هیچ pull بعدی اجرا نمی‌شود («busy»)،
- هیچ push بعدی اجرا نمی‌شود (`pushDirty:1304` و `pushViaPhaseB:1253`)،
- دکمهٔ تلاش مجدد هم `false` می‌گیرد،
- کاربر فقط با **رفرش** نجات پیدا می‌کند.

> این تنها علتی است که هم «ورود گیر می‌کند» و هم «تغییرات دیگر ارسال نمی‌شود» و هم «دکمه کار نمی‌کند» را با یک مکانیزم توضیح می‌دهد.

### ۲.۵ علت D — محدودکنندهٔ نرخ ورود، **ورودهای موفق** را هم می‌شمارد (قفل ۱۵ دقیقه‌ای)

```php
// api/crm.php:1771-1787
function login_rate_allowed($username) {
    ...
    $row['n'] = (int)($row['n'] ?? 0) + 1;      // ← پیش از بررسی رمز، هر تلاش شمرده می‌شود
    if ($row['n'] > 8) $row['until'] = $now + 900;   // ⇒ ۱۵ دقیقه قفل
    file_put_contents($file, json_encode($all), LOCK_EX);
}
// :3936
if (!login_rate_allowed($username)) { http_response_code(429); echo ...'too_many_attempts'; }
```

- شمارنده هرگز با ورود موفق صفر نمی‌شود.
- در مسیر جایگزین، `doLogin` در بدترین حالت **تا سه بار** `auth_login` می‌زند (`index.html:2034`, `:2128`, `:2160`) ⇒ شمارنده تا سه برابر.
- کلاینت روی `too_many_attempts` فقط پیام «تعداد تلاش بیش از حد» می‌دهد (`index.html:2079-2085`)، در حالی که قفل محلی خودش `5/60s` است (`loginLockState`) ⇒ **UI و سرور دو چیز متفاوت می‌گویند**.
- در عمل: کاربری که چند بار پشت سر هم وارد می‌شود (مثلاً برای تست این مشکل) بعد از ۹ تلاش، ۱۵ دقیقه قفل می‌شود — تجربه‌اش «ورود خراب است».

### ۲.۶ علت E — `refreshAuthToken` نمی‌تواند توکن را تازه کند؛ همیشه reload به صفحهٔ ورود

```js
// crm/sync.js:1199-1220
function refreshAuthToken(cb) {
  ptfAuthClear(); localStorage.removeItem('ptf_crm_token'); ...
  setTimeout(function(){ location.href = 'index.html?reauth=' + Date.now(); }, 800);
  if (cb) cb(false);
}
```

`retryPullAfterAuth` (`sync.js:1221-1231`) تا ۳ بار همین را صدا می‌زند. هر ۴۰۱ در بوت = **reload کامل** (۳۷۵KB HTML + ۱۱۴ اسکریپت + ورود مجدد). اگر `ptf_token` (کوکی HttpOnly، TTL ۲۴ ساعت — `api/auth.php:86-90`) منقضی شده باشد، این چرخه دیده می‌شود. مسیر «refresh واقعی» موجود است (`role_verify` با کوکی، `crm.php:4145`) ولی این‌جا استفاده نمی‌شود.

### ۲.۷ علت F — وزن بوت: ۱۱۴ اسکریپت، ۶.۷MB، و SW که shell را network-first می‌آورد

اندازه‌گیری‌های همین مخزن:

| سنجه | مقدار |
|---|---|
| `crm/index.html` | ۳۷۵KB (۴۸۲۵ خط) — ≈۸۳KB با gzip |
| تعداد `<script defer>` | **۱۱۴** (+`xlsx.min.js` با `async`) |
| مجموع `crm/*.js` | **۶٫۷MB** خام (۱۲۲ فایل) — ≈۱٫۷۶MB با gzip |
| سه فایل سنگین | `offers.js` 390KB · `xlsx.min.js` 280KB · `sync.js` 258KB |

- **`sync.js` جایگاه ۱۰۳ از ۱۱۴ است** (`index.html:4768`؛ `client-server.js` پس از آن و ۱۱ اسکریپت دیگر تا `:4787`). چون اجرای `defer` **به‌ترتیب** است، یک فایل کند یا خطادار در ابتدای زنجیره، اجرای `sync.js` — و بنابراین نصب گارد `window.setData` (`sync.js:415`) و شروع `boot` — را عقب می‌اندازد؛ و **نوشتن‌هایی که پیش از نصب این گارد انجام شوند، dirty نمی‌شوند** (خودِ کد در `sync.js:2103` به همین ریسک اشاره دارد). پوشش جایگزین: poller `sync.js:2815-2820` (۶۰ × ۴۰۰ms).
- `crm/sw.js:178-197`: shell (همهٔ همان ۱۱۴ فایل) **network-first** است و کش فقط در `catch` استفاده می‌شود ⇒ کش عملاً فقط حالت آفلاین را می‌پوشاند؛ هر ورود = ۱۱۴ درخواست به شبکه (با HTTP/1.1 حداکثر ۶ همزمان ⇒ ~۱۹ موج RTT).
  ⚠️ اگر هدر کش مرورگر معتبر باشد، بعضی از این‌ها از کش پاسخ می‌گیرند؛ ولی `.htaccess` ریشه هیچ `Cache-Control`/`Expires` صریحی برای `*.js` ندارد، پس در عمل انتظار «revalidate/۲۰۰» منطقی است — این را با ستون Size در بخش ۵.۲ قطعی کنید.
- در `install` هم `cache.add` برای همان ۱۱۴ فایل اجرا می‌شود (`sw.js:134-139`) ⇒ **بعد از هر bump نسخه، دو بار دانلود کامل**.

### ۲.۸ علت (سمت سرور) — هزینهٔ CPU در pull (تشکیل‌دهندهٔ «کندی ورود» و «تایم‌اوت push»)

- `sync_apply_tombstones` برای **هر کلید**، رشتهٔ کل آرشیوِ سنگ‌قبر را از نو `json_decode` می‌کند (`api/crm.php:1261-1264` و `:1324`) — بدون هیچ کش در سطح درخواست.
- `sync_payload_stats` هم برای هر کلید، payload را decode و **دوباره encode** و دو بار hash می‌کند (`crm.php:1570-1596`)، و `data_pull` آن را با `$wantCanonical = true` صدا می‌زند (`:3525`).
- `data_push` برای هر کلید: tombstone merge + `sync_mass_deletion_report` + (برای SF/rfqs/offers) mergeهای اضافی — همه زیر **یک `flock` سراسری** برای کل درخواست (`crm.php:3094-3116`).

⇒ برای دیتاست چندمگابایتی، هر pull/bootstrap چند برابر شدن تعداد کلیدها هزینهٔ CPU دارد و هر push کل قفل نوشتن را بلوکه می‌کند. روی هاست اشتراکی این به‌راحتی از `max_execution_time` می‌گذرد ⇒ پاسخ ۵۰۰/بریده ⇒ دقیقاً «تایم‌اوت» و «کندی». (عدد دقیق: نیازمند اندازه‌گیری بخش ۵.)

---

## ۳) مسئلهٔ ۲ — «ثبت در دستگاه‌های مختلف روی سرور تأیید نمی‌شود، کلیدها گیر می‌کنند، ارسال مجدد کاری نمی‌کند»

### ۳.۱ چرخهٔ عمر یک نوشته (تا کجا سالم است)

```
setData(k,d)                     sync.js:408   ← پیچیده روی setData اصلی
 ├─ نقش غیرمجاز ⇒ noteWriteFailure + return false      :421-423  (بنر قرمز، نوشتن محلی هم انجام نمی‌شود)
 ├─ تفاوت واقعی ⇒ ptfSyncNotifyDirty(k)                 :444
 │    ├─ held (فرمان در جریان) ⇒ dirty می‌ماند، ارسال نمی‌شود  :369-376
 │    └─ فاز B فعال ⇒ ptfBEnqueueKeys + (timer)           :388-391
 └─ schedulePush(): فاز B ⇒ flush 500ms | legacy ⇒ 500ms/4000ms   :448-469
```

- **legacy:** `pushDirty()` → `data_push` با **همهٔ** کلیدهای dirty + `base` هر کلید (`sync.js:1368-1380`). ACK فقط از `savedKeys` (`:1409-1425`).
- **فاز B:** `ptfBFlushQueue` → `ptfBPushBatch` (۲۰ کلید/دسته) و پاک‌سازی صف فقط برای `savedKeys ∩ payload` (`client-server.js:810-830`).

تا این‌جا منطق درست است. مشکل در **سه دستهٔ پاسخ** است که هرگز به ACK نمی‌رسند: `rejected`, `skipped`, `forbidden`.

### ۳.۲ علت G (اصلی) — ردِ قطعی سرور = dirty ابدی + حلقهٔ ۴ثانیه‌ای

```php
// api/crm.php:3135-3137  ← خارج از allowlist کلید/نقش و حجم
if (!in_array($k, $allowed_keys, true)) { $skipped_keys[] = $k; continue; }
if (!in_array($k, $role_sync_keys, true)) { $forbidden_keys[] = $k; continue; }
if (!is_string($v) || strlen($v) > 8 * 1048576) { $skipped_keys[] = $k; continue; }
```

```php
// api/crm.php:3300-3310  ← سپر ضد داده‌صفر
if (!$allow_wipe && !$restore && !$isSharedUnion) {
    $newArr = json_decode($v, true);
    if (is_array($newArr) && count($newArr) === 0) {
        $exVal = sync_key_read($sdir, $k);
        if ($exVal !== null) { $exArr = json_decode($exVal, true);
            if (is_array($exArr) && count($exArr) > 0) { $rejected[] = $k; continue; } }   // ← بدون krevs
    }
}
```

**دو نکتهٔ حیاتی:**
1. در ردِ سپر داده‌صفر هیچ `$krevs[$k]` ست نمی‌شود ⇒ کلاینت نه ACK می‌گیرد، نه نسخهٔ سرور را (برخلاف مسیر «تعارض» که `conflictData` می‌فرستد) ⇒ **همان درخواست عیناً تکرار می‌شود**.
2. کلاینت عمداً کلید رد‌شده را dirty نگه می‌دارد و **دوباره زمان‌بندی می‌کند**:
   ```js
   // crm/sync.js:1455-1459
   } else if (rejected.length || skipped.length || unacknowledged.length) {
       setSyncBadge('warn');
       ptfToast('⚠️ N تغییر هنوز روی سرور تأیید نشده است؛ تب را نبندید…');
       schedulePush();                     // ← ۴ ثانیهٔ بعد، همان payload، همان base
   }
   ```
   ⇒ در دستگاه legacy: **هر ۴ ثانیه یک `data_push` کامل**، تا وقتی تب بسته شود.

پیامدها:
- «کلید گیر کرده» با نوار زرد دائمی و سن فزاینده (`ptfSyncDirtyInfo`, `sync.js:266`).
- تنها راه «رها کردن» در UI برای **سه** کلید لاگ/اعلان است (`sync.js:280-285`) — برای کلید کسب‌وکاری هیچ راهی نیست.
- مصرف پهنای باند و CPU سرور ⇒ همین «طوفان» منشأ ۵۰۳ برای دستگاه‌های دیگر می‌شود (زیر).

**نمونهٔ واقعی و مستند در همین کد:** `personal_cheques` (کامنت `crm.php:492-496`) دقیقاً همین الگو بود: `forbidden` دائمی ⇒ نوار زرد ابدی؛ راه‌حل، «drop» صریح در کلاینت بود (`ptfSyncDropForbiddenKeys`). **همان الگو باید برای `rejected/skipped` هم وجود داشته باشد — الان ندارد.**

### ۳.۳ چرا «⬆ تلاش مجدد ارسال» در «بک‌آپ و بازگردانی» کار نمی‌کند

مسیر دکمه:

```
crm/backup.js:914  →  crm/sync.js:725-733 (HTML دکمه)
      onclick  →  ptfSyncFlushNow(cb)   sync.js:1488
        ├─ فاز B فعال  →  pushViaPhaseB()  :1232
        │     ├─ !bootstrapped  ⇒ enqueue + schedulePush + cb(false,'awaiting-bootstrap')   :1241-1246
        │     ├─ enqueue ناموفق (IDB/quota) ⇒ noteWriteFailure + cb(false)                 :1248-1252
        │     └─ ptfBFlushQueue ⇒ همان رد سرور ⇒ result.ok=false                          :1258-1262
        └─ legacy ⇒ if (!Object.keys(state.dirty).length) notifyPushWaiters(true,{empty:true})  :1499
```

سه حالت که «هیچ اتفاقی نمی‌افتد»:

| حالت | چه می‌شود | چرا کاربر «هیچ» می‌بیند |
|---|---|---|
| کلیدها `held` هستند (فرمان دامنه در جریان) | `pushDirty` آن‌ها را حذف می‌کند (`:1281`) ⇒ `keys.length===0` ⇒ `notifyPushWaiters(true,{empty:true})` | توست سبز «همهٔ تغییرات ارسال شد» می‌آید ولی چیزی ارسال نشده! |
| رد قطعی (سپر داده‌صفر/۸MB) | دوباره همان درخواست؛ پاسخ همان `rejected` | توست فقط می‌گوید «هنوز در صف است» — ظاهر صفحه تغییری نمی‌کند |
| `state.pushing` قفل‌شده (بند ۲.۴) یا صف در IDB پایدار نشده | `cb(false)` فوری یا در انتظار بی‌پایان | دکمه بی‌واکنش |

اضافه کنید: `ptfToast` در «پنجرهٔ سکوت بوت» سرکوب/صف می‌شود (`boot-splash.js` + `window.ptfBootQuiet`)، پس حتی همان پیام کوچک هم ممکن است دیده نشود.

### ۳.۴ علت (زنجیرهٔ تشدید) — طوفان push ⇒ قفل سراسری ⇒ ۵۰۳ ⇒ «تغییر دستگاه دیگران ثبت نشد»

```php
// api/crm.php:3094-3116
$metaLock = @fopen($meta_file . '.lock', 'c+');
if (!$metaLock || !@flock($metaLock, LOCK_EX)) { http_response_code(503); echo 'sync_lock_unavailable' ... }
$pendingSalesTx = glob($sdir . '/.sales-tx-*.json') ?: [];
if ($pendingSalesTx) { http_response_code(503); echo 'pending_sales_transaction_recovery' ... }
```

- قفل برای **کل درخواست** گرفته می‌شود و pushهای ۲۰کلیدی/چندمگابایتی همان قفل را طولانی نگه می‌دارند.
- کلاینت روی `d.ok===false` **هیچ backoff ندارد**: `addUnique(failed, batchKeys); step(idx+1)` (`client-server.js:712`) و در legacy `schedulePush()` بی‌درنگ (`sync.js:1473`).
- نتیجه: چند دستگاه + یک دستگاه «گیرکرده» ⇒ صف انتظار روی قفل ⇒ ۵۰۳ برای بقیه ⇒ `needRetry` ⇒ retry بی‌فاصله ⇒ حلقه.

### ۳.۵ علت I — کورسور می‌تواند از سرور «جلو» بزند و آن‌وقت دلتا برای همیشه خالی می‌شود

```php
// api/crm.php:3469-3472
$globalRev = $meta['_global']['rev'] ?? 0;
if ($since >= $globalRev) { ptf_echo_json([... 'fresh'=>true, 'data'=>[] ...]); break; }   // بدون هیچ داده
```

```js
// crm/client-server.js:349-370  (کامنت خودِ تیم، مشاهدهٔ واقعی)
/* ... left a client watermark above server meta forever
   (observed: local sharetx=10480, server sharetx=10209) and caused future deltas to be skipped. */
if (gr > currentGlobal) localStorage.setItem('ptf_sync_rev', String(gr));   // ← هرگز عقب نمی‌آید
```

اگر `ptf_sync_rev` یک دستگاه از `_global.rev` سرور جلو بزند (مثلاً پاسخِ یک فرمان دامنه، یا بازگردانی متا/بک‌آپ)، آن دستگاه **همیشه** پاسخ `fresh` خالی می‌گیرد و هیچ‌وقت تغییر دستگاه‌های دیگر را نمی‌بیند؛ برعکس، `applyKrevs(d.krevs)` (`sync.js:190-195`) watermark کلیدهای **در تعارض/رد‌شده** را هم جلو می‌برد ⇒ دفعهٔ بعد حتی «تعارض» هم تشخیص داده نمی‌شود و کپی محلیِ کهنه روی سرور می‌نشیند.
(پذیرش: نیازمند شاهد — `ptfSyncKrevs()` در برابر `meta.json` سرور؛ دستور در بخش ۵.)

### ۳.۶ علت I — دسته‌بندی بدون سقف بایت، و شکست کل دسته

```js
// crm/client-server.js:652-660
var BATCH_SIZE = 20;                      // فقط «تعداد» — نه بایت
for (var i = 0; i < keys.length; i += BATCH_SIZE) batches.push(keys.slice(i, i + BATCH_SIZE));
var batchBase = options.base || bPullRevs();   // یک base برای کل رشته
```

- یک `ptf_crm_offers` سنگین + ۱۹ کلید سالم در یک دسته ⇒ اگر از `post_max_size`/`max_input` سرور بگذرد، `php://input` خالی می‌شود و `data_push` پاسخ «ساختار نامعتبر» می‌دهد (`crm.php:3066`) ⇒ **۱۹ کلید سالم هم ذخیره نمی‌شوند** و همه `failed` می‌شوند.
- سقف ۴۰MB سرور (`crm.php:3063`) و سقف ۸MB هر کلید (`:3137`) هم‌زمان با هم یعنی «یک کلید بزرگ می‌تواند یک دستهٔ سالم را گروگان بگیرد».
- تایم‌اوت ۲۰ ثانیهٔ هر دسته (`client-server.js:493`) روی شبکهٔ کند ⇒ `failed` ⇒ همان مسیر.

### ۳.۷ علت مکمل — کلیدهای held و قفل شدن latch

- `ptfSyncHoldCommandKeys` فقط در حافظه است (`sync.js:212`) و در `finally`-های `shareholders.js:80-97` و `treasury.js:589-616` آزاد می‌شود. اگر `ptfSalesDomainCommand` هیچ‌وقت settle نشود، کلید **تا پایان همان نشست** از هر دو مسیر push/flush حذف می‌شود (`sync.js:1281` و `client-server.js:798-806`).
- قفل `state.pushing` (بند ۲.۴) مسیر legacy را کاملاً می‌خواباند.

### ۳.۸ جمع‌بندی: کدام «علت» را با چه شواهدی باید تأیید کرد

| شکایت | علت‌های سازگار | شاهد تعیین‌کننده |
|---|---|---|
| «ثبت در دستگاه دیگر روی سرور نیست» | G (رد قطعی)، J (شکست دسته)، C/latch | `ptfSyncDiagnosticsSnapshot().lastPushResult` و `rejected/skipped/failed` |
| «کلیدها گیر می‌کنند» | G، skipped>8MB، forbidden | `ptfSyncDirtyInfo()` (سن) + `lastPushResult` |
| «ارسال مجدد کاری نمی‌کند» | C/latch، held، رد قطعی | `ptfSyncPendingKeys()` قبل/بعد از کلیک؛ `state.pushing` |
| «دستگاه دیگر داده را نمی‌بیند» | H (کورسور)، B (pull شکسته) | `ptfSyncKrevs()` vs `meta.json` سرور، `lastPullResult` |

---

## ۴) راهکارها (اولویت‌بندی‌شده، کم‌ریسک) — پیشنهاد، نه اجرا

> همهٔ موارد زیر **پیشنهاد** هستند و در این بررسی اجرا نشده‌اند. ترتیب = نسبت «اثر ÷ ریسک».

> **وضعیت اجرا (v34.39.78 — SYNC-RESILIENCE-001):** این بخش پیاده شد. نگاشت ۱:۱:
> P0-۱ → `sync.js` (`finishReady` فوری + مهاجرت `login-background` + `migrationGate`) و
> `client-server.js` (`ptfBDeviceConverged`/`ptfBMarkDeviceConverged`)؛
> P0-۲ → `sync.php` (`sync_payload_stats` شکل `{}`) + مسیر `unavailable` موجود (v34.38.16)؛
> P0-۳ → `sync-resilience.js` + `creepGuard`/`syncLatchWatchdog` + سه حکم `ptfSyncRetryBootstrap`؛
> P0-۴ → `rejectedReasons`/`skippedReasons` سرور + `classifyPushResult` + بخش «دلیل تأییدنشدن کلیدها» در تشخیص؛
> P1-۱..۴ → `login_rate_state|note_failure|reset` (+`Retry-After`)، `ptfAuthSessionRestore`،
> `cursorResetDecision` + `applyKrevs` محدود، بازگشت فاز B به legacy؛
> P2-۲ → کش `sync_decode_archive`، بودجهٔ بایت دسته‌ها، backoff ۵۰۳/شبکه.
> موارد اجرانشده (با دلیل) در `RELEASE-NOTES-v34.39.78.md` §۶ آمده است. تستر: `_tools/uat/tester724-v34.39.78-sync-resilience.js`.

### P0 — بیشترین اثر، کمترین ریسک (توصیه به‌عنوان بستهٔ بعدی)

**P0-۱ · مهاجرت را از مسیر «آماده‌شدن ورود» جدا کنید**
- *چه:* `ptfBootSplashReady` را **قبل** از `ptfBAutoMigrate` صدا بزنید (پرده بسته شود، سپس مهاجرت در پس‌زمینه با همان موتور و همان گاردها). حالت «migrate» پرده فقط برای دستگاه‌های واقعاً تازه (بدون هیچ دادهٔ محلی) بماند.
- *کجا:* `crm/sync.js:2575-2589`.
- *ریسک:* کم — هیچ گارد داده‌ای برداشته نمی‌شود؛ فقط ترتیب نمایش. تنها ریسک ظاهری: کاربر ممکن است پیش از پایان انتقال چیزی بنویسد؛ چون `state.bootstrapped` قبلاً `true` شده و صف پایدار است، ریسک گم‌شدن داده ندارد.
- *اثر انتظاری:* حذف ۱۰–۴۰ ثانیه از زمان ورود در همهٔ دستگاه‌های «انتقال‌نشده».
- *همراه (ضروری):* نشانگرها را **دستگاهی** کنید (مثلاً `ptf_b_flushed@<deviceId>` یا کلید سراسری دستگاه + فهرست کاربران) تا کاربر دوم روی همان دستگاه آپلود کامل تکراری نکند. (`client-server.js:61-73`)

**P0-۲ · شکست pull را «گذرا» نکنید، «مشخص» کنید**
- `data_pull` به‌جای `ok:false` کلی برای یک کلید ناخوانا، الگوی `data_manifest` را بگیرد: آن کلید را در `unavailable` بگذارد و بقیه را بفرستد (`crm.php:3535` + الگوی `data_manifest` در `:3580-3645`).
- و/یا `window.PTF_CRM_SNAPSHOT_V2 = true` شود تا مسیر اتمیک متحمل‌خطا فعال گردد (`index.html:2356`، `sync.js:1914`).
- ناسازگاری `{}`: در `sync_payload_stats` برای آرایهٔ خالیِ حاصل از `{}` باید `kind='object', count=0` گزارش شود (تشخیص با `strpos($raw,'{')` یا `json_decode($raw)` بدون `true`). یک تغییر ۲ خطی در `crm.php:1575-1578`.
- *اثر:* ورودِ «همیشه شکست‌خورده» به ورودِ موفق + بنر «N بخش روی سرور خوانده نشد» تبدیل می‌شود (همان UX موجود در `sync.js:2559-2565`).

**P0-۳ · تایم‌اوت + نگهبان latch**
- برای هر `fetch` در `sync.js` یک `AbortController` با سقف ۲۵ ثانیه (pull) و ۲۰ ثانیه (push) — همان الگوی `client-server.js:491-493` که در همین کد موجود و آزموده است.
- نگهبان: اگر `state.pushing || state.pullRequesting` بیش از ۶۰ ثانیه روشن ماند، آن را صفر و `noteSyncError` ثبت کند (نه reload).
- `ptfSyncRetryBootstrap` در حالت in-flight به‌جای `false` صرف، **یک pull تازه را جایگزین** کند (abort قبلی + شروع جدید) یا حداقل `{retrying:false, reason}` به UI بدهد تا دکمه بگوید «درخواست قبلی لغو و دوباره ارسال شد».
- *اثر:* پایان «قفل ابدی» و پایان «دکمهٔ بی‌اثر».

**P0-۴ · هر رد را قابل‌دیدن و قابل‌رفع کنید**
- سرور برای `rejected` هم `krevs[$k]` (نسخهٔ فعلی سرور) و `reason` بفرستد (`anti_zero_empty`) — الگوی `protectedConflicts`.
- کلاینت: کلاس `rejected`/`skipped` مثل `conflicts` یک «نجات» ترتیب دهد: مقدار سرور را محلی کند و dirty را پاک کند (درست همان چیزی که برای `conflicts` در `rescueConflictedKeys` هست، `client-server.js:913-950`).
- در «تشخیص همگام‌سازی» برای هر کلید گیرکرده، علت + دکمهٔ «رها کردن با تأیید» (منطبق با نقش/audit) اضافه شود — همان الگوی `ptfSyncDropDirtyKey` که امروز محدود به ۳ کلید است (`sync.js:280-285`).
- *اثر:* پایان حلقهٔ ۴ثانیه‌ای، پایان نوار زرد دائمی، و کاهش بار سرور.

### P1 — مهم ولی با تغییرات کوچک‌تر/موضعی

**P1-۱ · محدودکنندهٔ نرخ ورود:** فقط **تلاش‌های ناموفق** شمرده شود (شمارنده پس از احراز موفق صفر شود) و قفل سرور با قفل کلاینت هم‌تراز شود (`loginLockState`). پیام ۴۲۹ هم دقیقاً مدت واقعی را بگوید (`api/crm.php:1771-1787`, `:3936`, `index.html:2079`).
**P1-۲ · ورود مجدد بدون reload:** `refreshAuthToken` به‌جای پاک‌کردن، با `role_verify` (کوکی HttpOnly، `crm.php:4145`) نشست را بازسازی کند؛ reload فقط اگر `role_verify` هم شکست خورد (`sync.js:1199-1230`, `index.html:2198-2214`).
**P1-۳ · کورسور:** اگر پاسخ `fresh:true` است ولی `snapshot.keyList` خالی و `rev` سرور **کمتر از** `ptf_sync_rev` محلی است، کورسور محلی را روی مقدار سرور «بازنشانی» کنید (در سطح rev سراسری، نه per-key). همچنین `applyKrevs` نباید برای کلیدهای `rejected` (که مقدارشان اعمال نشده) watermark را جلو ببرد (`sync.js:190-195`, `crm.php:3471`).
**P1-۴ · فاز B روی دستگاه‌های بی‌IDB:** اگر `ptfStorageIdbSet` پایدار نمی‌کند، مسیر push به legacy برگردد (به‌جای `phase-b-queue-persist-failed`) تا داده بدون IDB هم قابل ارسال بماند (`client-server.js:603-616`, `sync.js:1248-1252`).

### P2 — بهینه‌سازی (زمان‌برتر، ولی اثر بلندمدت)

**P2-۱ · بودجهٔ اسکریپت بوت:** (الف) `sync.js`/`client-server.js` زودتر بارگذاری شوند (حداقل پیش از `backup.js`) یا با `preload`؛ (ب) فایل‌های سنگین غیرمسیر-ورود (`offers.js`, `salesfiles.js`, `cms.js`, `letters.js`, `xlsx.min.js`) با `import()`/`defer` تأخیری؛ (پ) SW برای URLهای `?v=` **cache-first** شود (`sw.js:178-197`)؛ (ت) `cache.addAll` با یک‌بار دانلود (نه دو بار) و پیش‌کش پس از `requestIdleCallback`.
**P2-۲ · سرور:**
- کش درخواستی برای `sync_decode_archive` (یک `json_decode` به‌ازای هر درخواست، نه هر کلید) — `crm.php:1261`.
- در `data_pull` برای دلتا `$wantCanonical=false` (hash بایت‌ها کافی است) — `:3525`.
- سقف بایت برای هر دسته (مثلاً ۲MB) به‌جای فقط ۲۰ کلید — `client-server.js:652`.
- backoff نمایی برای ۵۰۳ (`needRetry`) در کلاینت + `Retry-After` در سرور — `client-server.js:712`.
- در `data_push`، قفل را برای کلیدهای بدون تغییر طول ندهید (skip قبل از گرفتن قفل ممکن نیست، ولی می‌توان پیکربندی «همهٔ کلیدها ACK شوند حتی اگر مقدار تغییری نکرده» را برای کاهش retry اضافه کرد).

---

## ۵) طرح تأیید (۱۰ دقیقه، بدون تغییر کد)

### ۵.۱ کلاینت (کنسول مرورگر، بعد از ورود)

```js
// ۱) آیا مهاجرت خودکار در این ورود اجرا شده و چرا ناتمام مانده؟
ptfBAutoMigState();
// ۲) وضعیت کامل همگام‌سازی (dirty/queue/watermark/lastError)
ptfSyncDiagnosticsSnapshot();
// ۳) کلیدهای گیرکرده با سن
ptfSyncDirtyInfo();
// ۴) نقشهٔ revها (برای مقایسه با سرور)
ptfSyncKrevs();
// ۵) قفل‌های احتمالی
JSON.parse(localStorage.getItem('ptf_sync_dirty')||'{}'); localStorage.getItem('ptf_sync_rev');
```

تفسیر: `lastPushResult.rejected/skipped` غیرخالی ⇒ علت G؛ `lastPullResult.reason:'integrity'` ⇒ علت B؛ `debugger` روی `state.pushing` در `pushDirty` (اگر بیش از ۳۰ ثانیه `true` ماند) ⇒ علت C.

### ۵.۲ شبکه (DevTools → Network، فیلتر `crm.php` و `*.js`)

- زمان `data_pull` در ورود (اگر >۵ ثانیه ⇒ علت G سرور/CPU).
- تعداد درخواست‌های `data_push` در یک دقیقه: اگر >۱۵ ⇒ حلقهٔ ۴ثانیه‌ای (علت G) و طوفان.
- ستون Size برای ۱۱۴ فایل JS (اگر همه از شبکه با ۲۰۰/۳۰۴ می‌آیند ⇒ علت F).

### ۵.۳ سرور

```bash
# کلیدهای با مقدار دقیقاً {} (علت B-۲)
grep -l '^{}$' data/sync/*.json
# نسخه‌ها و اندازه‌ها
php -r '$m=json_decode(file_get_contents("data/sync/meta.json"),true); echo json_encode($m["_global"]),"\n"; print_r(array_slice($m,0,5));'
# آمار push هر کلید (bytes/conflicts/rejects/آخرین کاربر)
cat data/sync/push_stats.json | head -c 2000
# قفل‌ها/تراکنش‌های نیمه‌کاره
ls -la data/sync/.sales-tx-*.json 2>/dev/null; ls -la data/sync/meta.json.lock
# خطاهای PHP (تایم‌اوت‌ها)
tail -100 error_log | grep -i -E "max execution|fatal|timeout"
# نرخ محدودیت ورود
cat data/login_ratelimit.json
```

### ۵.۴ جدول تصمیم

| مشاهده | نتیجه |
|---|---|
| `ptf_b_flushed_*` برای بیش از یک کاربر | علت A تأیید ⇒ P0-۱ |
| `grep '^{}$'` خروجی دارد | علت B تأیید ⇒ P0-۲ |
| `data_pull` >۵s یا خطای CPU در error_log | علت G سرور ⇒ P2-۲ |
| >۱۵ `data_push` در دقیقه | علت G ⇒ P0-۴ |
| `state.pushing` قفل‌شده | علت C ⇒ P0-۳ |
| `login_ratelimit.json` با `n>8` | علت D ⇒ P1-۱ |
| `ptf_sync_rev` > `_global.rev` | علت H ⇒ P1-۳ |

---

## ۶) چیزهایی که عمداً پیشنهاد **نمی‌شود**

- **حذف سپر داده‌صفر / حذف ۸MB / حذف allowlist نقش:** این‌ها حفاظت داده‌اند؛ مشکل «بی‌پاسخ ماندن» است، نه وجودشان. راه‌حل = ACK صریح + مسیر رهاسازی با تأیید، نه حذف گارد.
- **بالا بردن `PTF_CRM_SNAPSHOT_V2=true` بدون تست روی دادهٔ واقعی:** مسیر اتمیک بالغ است، ولی روی دادهٔ چندمگابایتی باید با دستگاه واقعی سنجیده شود (بخش ۵).
- **کاهش تعداد کلیدهای sync:** تغییر معماری است و ریسک گم‌شدن داده دارد؛ ابتدا P0ها.
- **دست‌زدن به `flock`:** قفل، سپر lost-update است؛ فقط مدت نگه‌داشتن آن باید کوتاه شود (P2-۲).

---

## ۷) پیوست — ثابت‌های زمانی مؤثر بر «ورود» (برای مرجع سریع)

| ثابت | مقدار | محل |
|---|---|---|
| تأخیر شروع boot پس از `showCrm` | ۹۰۰ms | `sync.js:2814` |
| poller جایگزین برای boot دیرهنگام | ۶۰×۴۰۰ms = ۲۴s | `sync.js:2815-2820` |
| دروازهٔ آب‌رسانی IDB | تا ۲۰۰۰ms | `sync.js:1874` |
| نردبان تلاش pull در بوت | ۵/۱۰/۲۰/۳۰s | `sync.js:2545-2546` |
| تلاش مجدد pull پس از شکست (پس از bootstrap) | ۱→۲→۴…→۶۰s، سقف ۶ | `sync.js:1969-1977` |
| failsafe انتقال یک‌باره | ۴۰۰۰۰ms | `sync.js:2586` |
| پرده: راهنمای «کند» / «مشکل واقعی» | ۱۲s / ۴۵s | `boot-splash.js:379-402` |
| سقف سکوت پیام‌ها | ۷۵s | `boot-splash.js` (`QUIET_CAP_MS`) |
| تایم‌اوت هر دستهٔ push (فاز B) | ۲۰s | `client-server.js:493` |
| دسته‌بندی push | ۲۰ کلید | `client-server.js:652` |
| debounce push | ۵۰۰ms (کلید فوری) / ۴۰۰۰ms | `sync.js:469` |
| تلاش مجدد خودکار پس از شکست شبکه (legacy) | ۱۵s | `sync.js:1484` |
| TTL توکن | ۲۴h (حسابدار ۸h) | `api/auth.php:86-90` |
| قفل ورود محلی | ۵ تلاش / ۶۰s | `index.html` (`loginLockState`) |
| قفل ورود سروری | >۸ تلاش / ۵ دقیقه ⇒ ۱۵ دقیقه | `api/crm.php:1783` |

---

## ۸) نتیجهٔ یک‌خطی برای هر شکایت

- **«ورود کند»:** احراز هویت سریع است؛ آنچه کند است `initialSync → data_pull` و سپس **انتقال یک‌بارهٔ خودکاری است که برای هر کاربر/هر دستگاه جدا محاسبه می‌شود و تا ۴۰ ثانیه پرده را نگه می‌دارد**؛ اگر یک کلید پذیرفته نشود، این چرخه در هر ورود تکرار می‌شود (A). روی شبکهٔ ضعیف/پس از هر انتشار، ۱۱۴ اسکریپت و SW با استراتژی network-first هم چند ثانیه اضافه می‌کنند (F).
- **«تغییرات تأیید نمی‌شود / کلید گیر می‌کند / ارسال مجدد بی‌اثر است»:** هر ردِ قطعی سرور (`rejected/skipped/forbidden`) برای همیشه روی کلاینت dirty می‌ماند و در دستگاه legacy **هر ۴ ثانیه** کل مجموعه دوباره فرستاده می‌شود؛ همین طوفان قفل نوشتن سرور را می‌گیرد و ۵۰۳ را به دستگاه‌های دیگر می‌دهد. دکمهٔ «تلاش مجدد» فقط همان مسیر را دوباره طی می‌کند و در حالت in-flight (که به‌خاطر نبود تایم‌اوت می‌تواند دائمی شود) هیچ کاری نمی‌کند.

**بدون تغییر کد، ترتیب درست اقدام:** بخش ۵ را اجرا کنید (۱۵ دقیقه) → با جدول ۵.۴ علت را قطعی کنید → بستهٔ P0 (چهار مورد) → اندازه‌گیری مجدد با همان ابزارها.
