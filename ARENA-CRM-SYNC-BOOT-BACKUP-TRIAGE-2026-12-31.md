# RCA و تریاژ سینک بوت، لیست ابری و بک‌آپ — 2026-12-31

## نتیجه

شش assertion قدیمی `tester70` با قراردادهای فعلی هم‌خوان نبودند. این موارد فقط با تطبیق
source assertion اصلاح شدند؛ رفتار اجرایی جداگانه با `tests/test-sync-resilience-boot.js`,
`tester724`, `tester618`, `tester619` و harnessهای PHP-WASM بررسی شد. سایر تسترهای
قرنطینه‌شده legacy دست‌نخورده ماندند.

## RCA شش مورد

1. **Restore و سپر حذف:** بازگردانی اکنون نقش ارشد را جدا بررسی می‌کند
   (`restore_permission_denied`) و استثنای آن در guard حذف انبوه صریح است. assertion
   قدیمی شرط دقیق `if (!$allow_wipe && !$restore)` را می‌جست.
2. **Bootstrap موفق:** مسیر token موجود و refresh-auth اکنون یک `onInitialSync` مشترک
   دارند. `bootstrapped` فقط در پاسخ موفق `pull` true می‌شود.
3. **Bootstrap ناموفق:** پاسخ auth/network/timeout، readiness کاذب نمی‌سازد و retry
   پلکانی دارد. سناریوی رفتاری «session بدون token» اضافه شد.
4. **ACK و dirty:** پاک‌سازی dirty با `savedKeys` و برابری همان نسخهٔ ارسال‌شده انجام
   می‌شود؛ تعارض/رد/کلید بی‌پاسخ dirty می‌ماند.
5. **Watermark:** `applyServerMeta` meta پر-key را با گارد revision کهنه اعمال می‌کند.
   assertion قدیمی `mm[k].rev` منسوخ بود.
6. **Quarantine:** تابع چرخش بک‌آپ با `return` قبل از نوشتن hourly خارج می‌شود؛ assertion
   قدیمی `echo json_encode` مربوط به نسخهٔ قبلی بود.

## بک‌آپ و فضای ابری

- اگر `hourly-latest` موجود ولی ناخوانا/نامعتبر باشد، candidate جدید با
  `previous_backup_invalid` قرنطینه می‌شود و تنها کپی قبلی بازنویسی نمی‌شود.
- list/usage و هرس ابری از `ptf_storage_parse_list_page` مشترک استفاده می‌کنند؛ XML
  namespace، malformed response و فهرست ناقص fail-closed هستند.
- هرس CRM فقط پس از آپلود موفق latest و monthly لازم اجرا می‌شود. شکست upload/list/delete
  با `cloud.ok=false` و HTTP 502 گزارش می‌شود؛ کپی محلی حفظ می‌شود.

## شواهد و محدودیت

- `node tests/run-all.js`: **84/84**
- `node _tools/uat/tester70-v150.js`: **40/0**
- PHP-WASM parser، legacy storage `4/4`، backup shrink/quarantine، cloud failure و corrupt
  previous-backup بررسی شدند.
- Chromium: سه تصویر محلی پس از scroll/wait بارگذاری شدند؛ `net::ERR_FAILED` فقط درخواست
  analytics عمداً abortشده بود.
- Apache و production/live deployment در این محیط تأیید نشده‌اند؛ هیچ deploy یا live
  replacement انجام نشده است.
