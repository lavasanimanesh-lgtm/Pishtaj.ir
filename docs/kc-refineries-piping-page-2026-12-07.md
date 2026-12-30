# بازسازی صفحهٔ «لوله‌ها و متریال‌های تخصصی پالایشگاهی» — ۲۰۲۶-۱۲-۰۷ (v34.39.86)

## درخواست

کارفرما درخواست کرد صفحهٔ
`https://pishtaj.ir/knowledge-center/specialized-pipes-and-materials-for-refineries.html`
«اصلاح و برای سئو بهینه» شود.

## یافتهٔ کلیدی: صفحه در مخزن وجود نداشت

- `git log --all -- '*specialized-pipes-and-materials-for-refineries*'` روی بازبینی‌ها نتیجه‌ای
  نداشت و `git grep` هم نشانی را در هیچ کامیتی پیدا نکرد.
- در `.htaccess` (۱۵۹۲ خط) هم قاعده‌ای برای این اسلاگ نبود.
- نتیجه: صفحه فقط به‌صورت یک نسخهٔ متنی/بی‌ساختار روی دامنه منتشر شده و در مخزن مبدأ ندارد؛
  بنابراین «اصلاح» عملاً به «ایجاد نسخهٔ کامل و استاندارد» تبدیل شد.

## ایرادهای نسخهٔ منتشرشده

| # | ایراد | پیامد |
|---|---|---|
| 1 | بدون `meta description` و بدون Open Graph/Twitter | نرخ کلیک پایین، پیش‌نمایش بی‌متن در شبکه‌های اجتماعی |
| 2 | بدون canonical و بدون `hreflang` | خطر محتوای تکراری و از دست رفتن سیگنال نسخهٔ فارسی |
| 3 | بدون JSON-LD (`TechArticle`/`BreadcrumbList`/`FAQPage`) | از دست رفتن نتایج غنی و کاهش شانس نمایش |
| 4 | بدون breadcrumb و بدون فهرست مطالب (TOC) | تجربهٔ کاربری ضعیف، بدون لینک لنگر برای sitelink |
| 5 | بدون FAQ | از دست رفتن بخش بزرگی از کوئری‌های طولانی (long-tail) |
| 6 | هیچ لینک داخلی نداشت (orphan) | انتقال اعتبار داخلی صفر، ایندکس دشوار |
| 7 | در `sitemap-knowledge-center.xml` و در فهرست `knowledge-center/index.html` نبود | کشف‌شدگی بسیار ضعیف |
| 8 | جدول مقایسه با سبک سایت هم‌خوان نبود | ناهمگونی بصری |
| 9 | غلط تایپی «محمودهٔ دمایی» | افت کیفیت/اعتماد (E-E-A-T) |
| 10 | بلوک B16.11 به «اتصالات چدنی» تعبیر شده بود | خطای فنی: B16.11 مخصوص اتصالات **فورج‌شدهٔ** سوکت‌ولد/رزوه‌ای است |

## کارهای انجام‌شده (فایل جدید)

`knowledge-center/specialized-pipes-and-materials-for-refineries.html`

- `<title>` هدفمند + `meta description` (≈۱۵۰ کاراکتر) + `robots index,follow,max-image-preview:large`.
- `canonical` + `hreflang fa-IR` + `x-default` + OG (locale/type/url/image) + Twitter card.
- سه بلوک JSON-LD: `TechArticle`+`Article`، `BreadcrumbList`، `FAQPage` (پرسش‌ها دقیقاً منطبق بر
  متن دیده‌شده در صفحه — الزام گایدلاین گوگل).
- اسکلت استاندارد مرکز دانش: `article-hero`، `kc-byline` (نویسنده/تاریخ/زمان مطالعه)،
  `kc-toc` با ۱۰ لنگر `#kc-sec-1..10`، breadcrumb قابل مشاهده، هدر/فوتر مشترک سایت.
- بازنویسی فنی محتوا: مرزهای ASME B31.3، تفکیک A106/A53/A333/A312/A335، API 5L در دو سطح
  PSL1/PSL2، الزام NACE MR0175/ISO 15156 برای سرویس ترش، PWHT در Cr-Mo،
  PMI، MTC سطح 3.1/3.2، تطبیق Heat Number با بدنهٔ لوله.
- رفع غلط تایپی و اصلاح خطای B16.11؛ حذف عبارت گمراه‌کنندهٔ «اتصالات چدنی».
- جدول ۷ ستونی با سبک `#f79400` سایت و `overflow-x:auto` برای موبایل + یادداشت محدودیت دما
  (مسئولیت فنی: «محدودهٔ تقریبی»، تصمیم نهایی با ASME B31.3).
- FAQ با ۵ پرسش در `<details>` (بدون نیاز به JS).
- ۳۵ لینک داخلی یکتا در متن مقاله (۱۰ محصول پایپینگ، ۱۰ مقالهٔ مرکز دانش، صنعت نفت و گاز،
  صفحهٔ تأمین‌کننده و RFQ)؛ همهٔ ۱۲۰ نشانی صفحه (با هدر و فوتر) با اسکریپت بررسی شد و
  **هیچ لینک شکسته‌ای وجود ندارد**.

## اتصال به ساختار سایت

- `sitemap-knowledge-center.xml`: افزودن `<url>` با `lastmod=2026-12-07`، `priority=0.9`.
- `knowledge-center/index.html`: افزودن آیتم فهرست الفبایی (جایگاه درست پیش از `socket-weld-threaded`).
- لینک ورودی (inlink) از سه صفحهٔ مرتبط تا صفحه orphan نماند:
  - `knowledge-center/kc-oil-refinery-equipment.html`
  - `knowledge-center/kc-refinery-distillation-column-tray-design.html`
  - `suppliers/refinery-supplier.html`
- `_tools/site-shell/preservation.json`: ثبت هش محتوای محافظت‌شدهٔ صفحهٔ جدید (الزام
  `tools/test_site_shell.py`؛ «صفحات عمومی جدید باید آگاهانه ثبت شوند»).
- `_tools/site-shell/content-revisions.json`: ثبت هش جدید ۴ صفحهٔ ویرایش‌شده با تاریخ، دلیل و همین گزارش
  (هدر/فوتر مشترک دست‌نخورده است).

## کنترل کیفیت

| بررسی | نتیجه |
|---|---|
| تعادل تگ‌های HTML (parser) | بدون خطا، بدون تگ باز |
| اعتبار ۳ بلوک JSON-LD | هر سه `json.loads` موفق |
| لینک‌های داخلی (۱۲۰ نشانی) | ۰ لینک شکسته |
| `render()` / idempotence هدر‑فوتر | هدر و فوتر مشترک دقیقاً همان الگوی صفحات موجود |

## نکتهٔ باقی‌مانده (از قبل موجود، خارج از دامنهٔ این تغییر)

`tools/test_site_shell.py` پیش از این تغییر هم به‌دلیل چهار مسیر ناموجود در
`preservation.json` (`knowledge-center/article-001.html`، `article-010.html`،
`incoterms-industrial-trade-guide.html`، `nace-mr0175-sour-service-guide.html`) در
`setUpClass` متوقف می‌شود. این نقص به این تغییر مربوط نیست و باید جداگانه پاک‌سازی شود.

## ثبت‌ها و قفل‌های آزمون

- `_tools/sitemap-lastmod.json`: `2026-12-07` هم‌تراز با `lastmod` نقشه (قفل tester608 §۶.۱).
- `assets/data/search-index.json`: یک ردیف برای جست‌وجوی داخلی سایت.
- `llms.txt`: یک خط زیر «منابع مرجع مهندسی».
- `tester608` (KC-PHASE1): دامنهٔ ایندکس‌پذیر از **۴۱۷ → ۴۱۸** مقاله؛ نتیجه **۲۳ PASS / ۰ FAIL**.
- گیت CI کامل: **۳۳۰ PASS / ۰ FAIL**؛ `arch-guard`: **PASS**.
