<?php
/**
 * PTF — پیکربندی پنل «ایمیل شرکت» داخل CRM (mail.php)
 * =====================================================
 * این پنل باعث می‌شود همکاران ایمیل شرکت را مستقیم داخل CRM ببینند و
 * بفرستند و دیگر نیازی به ست‌کردن ایمیل روی Outlook هر سیستم نباشد.
 *
 * 📌 نحوه فعال‌سازی (فقط یک‌بار، توسط ادمین):
 *  ۱. این فایل را با نام mail-config.php کپی کنید.
 *  ۲. مقادیر زیر را با اطلاعات واقعی صندوق ایمیل شرکت پر کنید.
 *  ۳. فایل mail-config.php را «خارج از public_html» آپلود کنید
 *     (همان جایی که sms-config.php / ptf-secrets.php هست — یک/دو پوشه بالاتر
 *      از ریشه سایت). ⚠️ هرگز این فایل را داخل webroot نگذارید و هرگز
 *      رمز را در چت/ایمیل/گیت نفرستید.
 *  ۴. از روی هاست با دستور «php -l mail-config.php» سلامت فایل را چک کنید.
 *  ۵. در CRM وارد پنل «📥 ایمیل شرکت» شوید و «🧪 آزمون اتصال» را بزنید.
 *
 * تا وقتی این فایل نباشد، پنل ایمیل فقط راهنمای تنظیمات را نشان می‌دهد
 * و هیچ خطایی در بقیه CRM ایجاد نمی‌کند.
 *
 * 🔌 این اتصال با پروتکل استاندارد IMAP/SMTP روی سوکت انجام می‌شود؛
 *    نیازی به پسوند imap در PHP هاست نیست (فقط openssl لازم است که
 *    برای پنل سرچ‌کنسول هم استفاده شده).
 */

/* مقادیر پیش‌فرضِ هر حساب: میزبان ایمیل روی همان هاست سی‌پنل سایت */
$ptf_mail_default = [
    // 'ssl' با پورت ۹۹۳ (IMAP) و ۴۶۵ (SMTP) — پیشنهاد ما؛ یا 'tls' با ۱۴۳/۵۸۷
    'encryption'     => 'ssl',
    'imap_port'      => 993,
    'smtp_port'      => 465,
    'smtp_encryption' => 'ssl',   // ssl | tls | none
    'ssl_verify'     => true,     // اگر گواهی سرور ایمیل معتبر نیست و اتصال رد شد، false کنید
];

return [
    /* نقش‌های مجاز به دیدن پنل ایمیل شرکت (نقش کاربر هنگام ورود از سرور خوانده می‌شود).
       پیش‌فرض: فقط مدیران ارشد — مثل پنل پیامک. برای بازکردن برای فروش مثلاً
       کافی است بنویسید: 'roles' => ['admin','chairman','ceo','commercial','sales'], */
    'roles' => ['admin', 'chairman', 'ceo', 'commercial'],

    /* صندوق‌های ایمیلی که در پنل نمایش داده می‌شوند. هر حساب = یک صندوق.
       نمونه‌ها:

       الف) ایمیل روی همان هاست سی‌پنل (info@pishtaj.ir):
         'host' => 'mail.pishtaj.ir'  (یا نام هاستِ ایمیل در سی‌پنل)

       ب) Google Workspace (Gmail شرکت):
         'host' => 'imap.gmail.com', 'imap_port' => 993,
         'smtp_host' => 'smtp.gmail.com', 'smtp_port' => 465,
         'username' => 'info@pishtaj.ir',
         'password' => 'رمزِ برنامه (App Password) شانزده‌رقمی — بدون فاصله'
         ⚠️ گوگل برای IMAP رمز معمولی را قبول نمی‌کند؛ یا باید از
           Google Account → Security → App passwords یک رمز برنامه بسازید
           (نیازمند فعال بودن تأیید دومرحله‌ای)، یا از OAuth استفاده شود.

       ج) Microsoft 365:
         'host' => 'outlook.office365.com', 'imap_port' => 993,
         'smtp_host' => 'smtp.office365.com', 'smtp_port' => 587, 'smtp_encryption' => 'tls',
         ⚠️ مایکروسافت در بسیاری از تننت‌ها Basic Auth برای IMAP/SMTP را بسته؛
           اگر خطای ورود گرفتید، یا Basic Auth را در تننت فعال کنید یا
           از مسیر OAuth (مرحله بعد) استفاده شود — راهنما در
           CRM-MAIL-PANEL-SETUP-FA.md آمده است.
    */
    'accounts' => [
        array_merge($ptf_mail_default, [
            'id'        => 'info',
            'label'     => '📥 ایمیل شرکت (info@pishtaj.ir)',
            'host'      => 'mail.pishtaj.ir',
            'username'  => 'info@pishtaj.ir',
            'password'  => '',   // ← رمز واقعی صندوق را اینجا بگذارید (فقط روی سرور، خارج از webroot)
            'from_name' => 'پیشرو تجهیز فرتاک',

            // SMTP (ارسال) — اگر خالی بماند از مقادیر IMAP استفاده می‌شود
            'smtp_host' => 'mail.pishtaj.ir',
            // 'smtp_username' / 'smtp_password' فقط اگر با ایمیل فرق دارند پر شوند
        ]),

        /* نمونه صندوق دوم (اختیاری) — خط‌های زیر را از کامنت دربیاورید:
        array_merge($ptf_mail_default, [
            'id'        => 'sales',
            'label'     => '📥 فروش (sales@pishtaj.ir)',
            'host'      => 'mail.pishtaj.ir',
            'username'  => 'sales@pishtaj.ir',
            'password'  => '',
            'from_name' => 'واحد فروش — پیشرو تجهیز فرتاک',
            'smtp_host' => 'mail.pishtaj.ir',
        ]),
        */
    ],
];
