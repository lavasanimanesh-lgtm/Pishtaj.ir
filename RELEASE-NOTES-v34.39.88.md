# RELEASE NOTES — CRM v34.39.88

تاریخ: ۲۰۲۷-۰۱-۰۱  
دامنه: CRM و مسیرهای مرتبط با RFQ، پیشنهادات، هاب مالی و گزارش وضعیت پرونده  
وضعیت: release candidate برای regression؛ نسخهٔ سایت عمومی بدون تغییر `v34.39.14` باقی مانده است.

## تغییرات این نسخه

### ۱) حفظ state رابط در بازسازی پنل‌ها
- جستجو، نمای kanban/table و مرحلهٔ موبایل سرنخ‌ها در `_ptfLeadsUiState` فقط برای همان نشست نگهداری می‌شوند؛ بازسازی DOM و بازسازی پنل این مقادیر را صفر نمی‌کند و رکورد سرنخ یا storage سازمانی نوشته نمی‌شود.
- بخش باز accordion تنظیمات قبل از بازسازی capture و پس از آن با `data-set-title` بازگردانده می‌شود. state فقط در `_ptfSettingsUiState` است.

### ۲) پایداری هاب مالی
- `finHubSet` فقط شناسهٔ معتبر تب را می‌پذیرد و نتیجهٔ موفقیت/رد را برمی‌گرداند.
- `ptfFinHubLazyGate` از همان `tab()` مشترک استفاده می‌کند تا تب فعال و دروازهٔ رندر تنبل هم‌خوان بمانند.
- refresh داده/sync ناشی از `goPanel('petty')` تب فعال کاربر را reset نمی‌کند و history/hash را تغییر نمی‌دهد؛ ورود عادی همچنان از تب تنخواه شروع می‌شود.

### ۳) صدور صریح TO/CO از RFQ
- هر ردیف درخواست و صف انتظار، دو دکمهٔ صریح «ثبت TO» و «ثبت CO» دارد؛ `waiting` فقط fallback فراخوانی‌های قدیمی است.
- `offerFromRfq(cd, requestedKind)` با همان مسیر موجود `offerNew → offerForm → offerSave → register_offer` کار می‌کند. فرم و autodraft عمومی تا prefill به تأخیر می‌افتند تا پیش‌نویس بی‌ربط بازیابی نشود.
- RBAC کلاینت fail-closed است و فقط نقش‌های دارای پنل `off` دکمه را می‌بینند. سرور `register_offer` نیز `SD_WIN_ROLES` و whitelist نوع `TO/CO/TC` را اعمال می‌کند؛ نوع نامعتبر با `invalid_offer_kind` و 422 رد می‌شود.

### ۴) تفکیک ارز و ریال در گزارش وضعیت پرونده
- مبلغ پیش‌فاکتور، ردیف خرید و فاکتور تأمین‌کننده با ارز سند خود نمایش داده می‌شوند؛ هیچ جمع بین‌ارزی ساخته نمی‌شود.
- معادل ریالی فقط وقتی نمایش داده می‌شود که نرخ قطعی ذخیره‌شده و مبدأ آن معتبر باشند. `_ptfFxLive` و نرخ زنده/فرضی استفاده نمی‌شوند.
- `fxConvert.rate` و `fxRateRef` فقط از رکورد ذخیره‌شده خوانده می‌شوند و مبدأ نرخ در چاپ ذکر می‌شود. `advance.rate` به‌عنوان نرخ تبدیل کل سند استفاده نمی‌شود؛ این فیلد مخصوص ثبت پیش‌پرداخت است.
- اگر نسخهٔ ریالی همراه (`rialOf` + `fxConvert`) وجود داشته باشد، نرخ و `totalIrr` همان همراه معتبر است و با نرخ مرجع مبدأ مخلوط نمی‌شود. حمل جداگانه با همان نرخ تبدیل می‌شود تا دوبارشماری نشود.
- خرید canonical با `cur=IRR`، `srcCur` خارجی، `priceFx` و `rate` به‌درستی تفکیک می‌شود. اگر نرخ یا مبلغ مبدأ ناقص باشد، `irrTotal=null` و `fxMissing=true` است و مقدار خام ریالی در جمع قطعی لحاظ نمی‌شود.
- فاکتور ارزی بدون نرخ، حتی با `amountIrr`، معادل قطعی ساختگی نمی‌سازد. snapshot بایگانی از نرخ زندهٔ رکورد فعال fallback نمی‌گیرد.
- وقتی برخی ردیف‌ها ناقص‌اند، جمع ریالی فقط به‌صورت «قطعی موجود؛ نه کل خرید» برچسب می‌خورد و ردیف‌های ناقص جدا هشدار می‌گیرند.

## ماتریس RBAC صدور پیشنهاد

| نقش | UI | سرور register_offer |
|---|---|---|
| admin، chairman، ceo، commercial، sales | مجاز | مجاز |
| buyer، accountant، collector | دکمه مخفی / فراخوانی مستقیم fail-closed | `permission_denied` |

## acceptance و evidence

| الزام | تست / evidence |
|---|---|
| حفظ state سرنخ و تنظیمات | `tester730` سناریوهای VM واقعی توابع |
| قفل تب مالی در refresh | `tester730` + `tester687` |
| صدور TO/CO و پیش‌پر RFQ | `tester729` ۲۷ چک |
| RBAC سرور و whitelist نوع | `tester691` ۴۶ چک با PHP-WASM واقعی |
| تفکیک ارز/ریال و نرخ قطعی | `tester730` ۳۱ چک + `tester728` ۴۵ چک |
| رگرسیون قبلی UI/مالی/سینک | گیت CI کامل |

## اجرا و محدودیت evidence

- `node _tools/uat/tester729-v34.39.87-rfq-direct-offer.js` — ۲۷ PASS / 0 FAIL
- `node _tools/uat/tester730-v34.39.88-remaining-phases.js` — ۳۱ PASS / 0 FAIL
- `NODE_PATH=/tmp/ptf-php-wasm/node_modules node _tools/uat/tester691-v34.39.51-toCo-keeps-technical-offer.js` — ۴۶ PASS / 0 FAIL
- `node _tools/uat/tester728-v34.39.86-case-status-pdf.js` — ۴۵ PASS / 0 FAIL
- `NODE_PATH=/tmp/ptf-php-wasm/node_modules node _tools/uat/run-ci-gate.js` — **332 PASS / 0 FAIL**؛ خروجی: `/tmp/ptf-ci-gate-88-final.out`.
- `NODE_PATH=/tmp/ptf-test-run/node_modules node tests/run-all.js` — **95/95 تست موفق**؛ خروجی: `/tmp/ptf-node-tests-88.out`.
- `node _tools/arch/arch-guard.js` — **PASS**؛ نسخه و تمام گیت‌های معماری سالم.
- `NODE_PATH=/tmp/ptf-php-wasm/node_modules node _tools/uat/tester578-v34.29.7-cms-css-visibility.js` — ۱۷ PASS / 0 FAIL، شامل رفتار jsdom و computed style.

php-wasm و php-parser فقط در `/tmp/ptf-php-wasm` نصب شده‌اند و به Git اضافه نشده‌اند. ACK mock و PHP-WASM persistence اثبات deployment production نیستند؛ ادعای ثبت زنده در production بدون evidence مستقیم تولید نشده است.
