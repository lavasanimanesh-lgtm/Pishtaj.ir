# بهینه‌سازی دو راهنمای پایپینگ مرکز دانش — ۲۰۲۶-۱۲-۳۱

## درخواست و دامنه

دو URL دقیق زیر بر اساس استانداردهای صفحه‌های مرکز دانش و اصول سئو بازبینی و تکمیل شدند:

- `https://pishtaj.ir/knowledge-center/alloy-and-stainless-steel-pipes-guide.html`
- `https://pishtaj.ir/knowledge-center/material-and-standards-of-flanges-and-fittings.html`

هر دو فایل HTML در مبدأ مخزن وجود نداشتند. بنابراین نسخهٔ کامل و قابل استقرار با همان مسیرها ایجاد شد؛ هیچ‌یک از راهنماهای شبیه‌نام جایگزین نشده‌اند. محتوای مرئی تولیدی هر دو URL نیز برای بازبینی فنی و حفظ موضوعات مهم بررسی شد.

## تغییرات صفحات

### metadata و canonical

- عنوان، description، `robots`، canonical، `hreflang`، Open Graph و Twitter card برای هر URL یکتا شدند.
- `og:image` و `twitter:image` به تصویر محلی موجود و ابعاد واقعی ۹۶۰×۶۴۰ اشاره می‌کنند؛ `og:image:alt` و `twitter:image:alt` نیز اضافه شدند.
- تصویر اصلی preload شد و تصاویر محتوایی `width`، `height`، `alt` و lazy/eager مناسب دارند.
- canonical و URLهای JSON-LD دقیقاً با مسیر درخواست‌شده یکسان‌اند.

### HTML معنایی و تجربهٔ کاربری

- هدر/فوتر و دارایی‌های shared shell سایت اعمال شدند و رندر مشترک idempotent است.
- breadcrumb مرئی با ساختار صحیح `ol/li`، یک H1، `main#main-content`، `article`، byline، TOC با لنگرهای سالم و بخش‌های H2/H3 ساخته شد.
- جدول‌های فنی داخل wrapper با `overflow-x:auto`، `tabindex="0"`، `role="region"` و `aria-label` قرار گرفتند؛ headerها `scope="col"` دارند.
- FAQ با `<details>` بدون وابستگی به JavaScript ارائه شده است. دادهٔ FAQPage فقط پرسش/پاسخ‌های مرئی را بازتاب می‌دهد؛ هیچ ادعای رتبه یا rich result داده نمی‌شود.

### دادهٔ ساختاریافته

برای هر صفحه JSON-LD با گراف شامل `TechArticle`/`Article`، `BreadcrumbList` و `FAQPage` وجود دارد. URL، تصویر، عنوان و پرسش‌ها با محتوای مرئی تطبیق داده شده‌اند.

تاریخ انتشار اولیهٔ صفحات تولیدی در منبع مخزن در دسترس نبود و حدس زده نشد. بنابراین `datePublished` و `article:published_time` فرضی اضافه نشده‌اند؛ تاریخ بازبینی و به‌روزرسانی مرئی و `dateModified` به ۲۰۲۶-۱۲-۳۱ ثبت شده است.

### محتوا و لینک داخلی

- راهنمای لوله: تفکیک کربن‌استیل/آلیاژی/استنلس، A312/A335، گریدهای آستنیتی و داپلکس، NACE/ISO برای سرویس ترش، ASME B31.3، NPS/Schedule، روش ساخت، MTC/MTR و چک‌لیست استعلام.
- راهنمای فلنج: B16.5/B16.47/B16.9/B16.11، کلاس و جدول فشار-دما، A105/A350/A182/A694/A234/A403، نوع فلنج و سطح آب‌بندی، گسکت/پیچ، بازرسی و انبارش.
- از تکرار اعداد حداکثر دمای قطعی بدون مرجع خودداری شد؛ انتخاب نهایی به کد طراحی، متریال و مشخصات پروژه وابسته است.
- لینک متقابل بین دو راهنما و لینک‌های مرتبط به صفحه‌های موجود اضافه شد.
- لینک ورودی از `knowledge-center/index.html`، `knowledge-center/astm-piping-standards-guide.html` و `knowledge-center/flange-types-complete-guide.html` ثبت شد تا صفحات orphan نباشند.

## ثبت‌های کشف‌پذیری

- `sitemap-knowledge-center.xml`: دو URL با `lastmod=2026-12-31` و `priority=0.9`.
- `_tools/sitemap-lastmod.json`: دو مقدار هم‌تراز با نقشه.
- `knowledge-center/index.html`: دو مدخل در فهرست الفبایی.
- `assets/data/search-index.json`: دو ردیف جست‌وجوی داخلی؛ مجموع به ۶۱۲ رسید.
- `llms.txt`: دو منبع مرجع مهندسی.
- `_tools/site-shell/preservation.json`: هش محتوای محافظت‌شدهٔ دو صفحهٔ جدید.
- `_tools/site-shell/content-revisions.json`: ثبت عمدی سه صفحهٔ موجود ویرایش‌شده با تاریخ، دلیل و همین گزارش.
- `_tools/uat/tester608-v34.38.1-kc-phase1-structure.js`: دامنهٔ مقالات از ۴۱۹ به ۴۲۱ به‌روز شد. نقشهٔ XML ۴۲۲ URL شامل هاب و ۴۲۱ مقاله دارد.

## کنترل کیفیت

- بررسی متمرکز محلی metadata، لینک‌های محلی، لنگرها، تصاویر، جداول، JSON-LD، هش‌ها و ثبت‌ها: PASS.
- `node _tools/uat/tester608-v34.38.1-kc-phase1-structure.js`: **۲۳ PASS / ۰ FAIL**.
- `node _tools/uat/tester649-v34.38.20-kc-structure-hygiene.js`: **۲۸۶ PASS / ۰ FAIL**.
- `node tests/run-all.js test-knowledge-guide`: **۱۵/۱۵ تست موفق** برای صفحهٔ قبلی و هر دو صفحهٔ جدید.
- `node tests/run-all.js`: **۹۵/۹۵ تست موفق** در کل مجموعهٔ Node.

## محدودیت‌های از قبل موجود و انتشار

`tools/test_site_shell.py` پیش از این کار نیز در `setUpClass` به دلیل مسیرهای ثبت‌شدهٔ ناموجود (`article-001.html`، `article-010.html`، `incoterms-industrial-trade-guide.html` و `nace-mr0175-sour-service-guide.html`) متوقف می‌شود. همچنین `sync_site_shell.py --check` از قبل «Shared stylesheet is stale» گزارش می‌دهد. این موارد به تغییر حاضر ربط داده نشده و اصلاح نشده‌اند.

هیچ deployment production انجام نشده است. این تغییرات برای بازبینی از طریق PR آماده شده‌اند؛ `.github/workflows/deploy-production.yml` برای انتشار نیازمند ref معتبر `main` یا version tag و تأیید دستی است.
