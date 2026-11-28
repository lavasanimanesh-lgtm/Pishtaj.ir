#!/usr/bin/env node
// _tools/seo_sprint2_enrich.js
// Deterministic, idempotent Sprint 2 SEO enrichment:
//  1) Extract visible Q&A on all 20 brands/*.html (+ brands/index.html) into valid FAQPage JSON-LD
//  2) Fix thin meta descriptions, add Reverse Silo commercial bridges + visible FAQ + FAQPage JSON-LD on all blog posts
//  3) Fix over-65 titles & duplicate/truncated meta descriptions across en/, ar/, tr/, de/, fr/, ru/, zh/ and suppliers/index.html
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function stripTags(s) {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function updateHeadMeta(html, newTitle, newDesc) {
  let out = html;
  if (newTitle) {
    out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${newTitle}</title>`);
    out = out.replace(/<meta\s+property=["']og:title["']\s+content=["'][^"']*["']\s*\/?>/i, `<meta property="og:title" content="${newTitle}" />`);
    out = out.replace(/<meta\s+name=["']twitter:title["']\s+content=["'][^"']*["']\s*\/?>/i, `<meta name="twitter:title" content="${newTitle}" />`);
  }
  if (newDesc) {
    out = out.replace(/<meta\s+name=["']description["']\s+content=["'][^"']*["']\s*\/?>/i, `<meta name="description" content="${newDesc}" />`);
    out = out.replace(/<meta\s+property=["']og:description["']\s+content=["'][^"']*["']\s*\/?>/i, `<meta property="og:description" content="${newDesc}" />`);
    out = out.replace(/<meta\s+name=["']twitter:description["']\s+content=["'][^"']*["']\s*\/?>/i, `<meta name="twitter:description" content="${newDesc}" />`);
  }
  return out;
}

function injectFaqJsonLd(html, marker, lang, qaList) {
  const reOld = new RegExp(`\\n?<script type="application/ld\\+json" data-ptf-faq="${marker}">[\\s\\S]*?<\\/script>`, 'g');
  let out = html.replace(reOld, '');
  if (/"@type"\s*:\s*"FAQPage"/.test(out)) return out; // already has FAQPage
  const obj = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: lang,
    mainEntity: qaList.map(qa => ({
      '@type': 'Question',
      name: qa.q,
      acceptedAnswer: { '@type': 'Answer', text: qa.a }
    }))
  };
  const tag = `\n<script type="application/ld+json" data-ptf-faq="${marker}">${JSON.stringify(obj)}</script>`;
  return out.replace(/<\/head>/i, tag + '\n</head>');
}

// 1. Enrich all brands/*.html + brands/index.html with FAQPage JSON-LD
function enrichBrands() {
  const dir = path.join(ROOT, 'brands');
  let count = 0;
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.html')).sort()) {
    const fp = path.join(dir, f);
    let html = fs.readFileSync(fp, 'utf8');
    if (/"@type"\s*:\s*"FAQPage"/.test(html) && !html.includes('data-ptf-faq="brand-v2"')) continue;

    if (f === 'index.html') {
      html = html.replace(/\n?<section class="ptf-brand-hub-faq"[\s\S]*?<\/section>/g, '');
      const qa = [
        { q: 'آیا پیشرو تجهیز فرتاک کالای برندهای بین‌المللی را با گواهی اصالت تامین می‌کند؟', a: 'بله؛ سورسینگ تمام برندهای صنعتی بر اساس پارت‌نامبر و مدل‌کد دقیق دیتاشیت همراه با گواهی انطباق (COC)، گواهی متریال (EN 10204 3.1 MTC) و امکان بازرسی شخص ثالث (TPI) انجام می‌شود.' },
        { q: 'چگونه برند مورد تایید وندورلیست کارفرما را استعلام کنیم؟', a: 'کافی است لیست اقلام (MTO)، دیتاشیت و وندورلیست مجاز پروژه (AVL) را در فرم آنلاین RFQ بارگذاری کنید تا پیشنهاد فنی و مالی منطبق با برندهای مجاز صادر شود.' },
        { q: 'آیا امکان تامین جایگزین فنی برای مدل‌های توقف‌تولیدشده (Obsolete) وجود دارد؟', a: 'بله؛ واحد مهندسی فروش مدل جایگزین هم‌تراز از نظر ابعاد نصب، پروتکل ارتباطی و کلاس حفاظتی را به همراه جدول انحراف فنی (Deviation List) جهت تایید کارفرما ارائه می‌دهد.' }
      ];
      const faqSec = `\n<section class="ptf-brand-hub-faq" style="max-width:1100px;margin:28px auto;padding:0 20px"><div style="background:#fff;border:1px solid #e2e8f0;border-radius:24px;padding:24px"><h2 style="margin:0 0 14px;color:#0f2744;font-size:21px">پرسش‌های متداول سورسینگ برندهای صنعتی</h2>` +
        qa.map(x => `<div style="border-top:1px solid #f1f5f9;padding:10px 0"><b style="color:#0f172a;display:block">${x.q}</b><p style="margin:4px 0 0;color:#475569;line-height:1.95;font-size:14px">${x.a}</p></div>`).join('') +
        `</div></section>`;
      const mainClose = html.lastIndexOf('</main>');
      if (mainClose > -1) html = html.slice(0, mainClose) + faqSec + html.slice(mainClose);
      html = injectFaqJsonLd(html, 'brand-v2', 'fa-IR', qa);
      fs.writeFileSync(fp, html);
      count++;
      continue;
    }

    // Extract visible <div class="box"><b>Q</b><p>A</p></div> after <h2>پرسش‌های متداول</h2>
    const faqIdx = html.indexOf('<h2>پرسش‌های متداول</h2>');
    const slice = faqIdx > -1 ? html.slice(faqIdx, faqIdx + 3500) : html;
    const qa = [];
    const reBox = /<div class="box">\s*<b>([\s\S]*?)<\/b>\s*<p>([\s\S]*?)<\/p>\s*<\/div>/gi;
    let m;
    while ((m = reBox.exec(slice)) && qa.length < 5) {
      const q = stripTags(m[1]);
      const a = stripTags(m[2]);
      if (q.includes('؟') || q.length > 10) qa.push({ q, a });
    }
    if (qa.length >= 2) {
      html = injectFaqJsonLd(html, 'brand-v2', 'fa-IR', qa);
      fs.writeFileSync(fp, html);
      count++;
    }
  }
  return count;
}

// 2. Blog metadata + Reverse Silo + FAQPage JSON-LD
const BLOG_CONFIG = {
  'compressors-air-systems/index.html': {
    desc: 'راهنمای مهندسی خرید و تامین کمپرسور اسکرو، کمپرسور رفت‌وبرگشتی و پکیج هوای فشرده ابزار دقیق (درایر و فیلتراسیون) برای پروژه‌های نفت، گاز و صنعت.',
    links: [['/services/products/screw-compressor.html', 'خرید کمپرسور اسکرو صنعتی'], ['/services/products/instrument-air-package.html', 'خرید پکیج هوای ابزار دقیق'], ['/brands/atlas-copco-compressed-air.html', 'تامین کمپرسور Atlas Copco']]
  },
  'electrical-equipment-epc/index.html': {
    desc: 'راهنمای جامع تامین تجهیزات برق صنعتی و اتوماسیون در پروژه‌های EPC؛ تابلو برق LV/MV، کلید قدرت، ترانسفورماتور، کابل صنعتی، UPS و سیستم ارتینگ.',
    links: [['/services/products/lv-mv-switchgear.html', 'خرید تابلو برق LV/MV'], ['/services/products/industrial-circuit-breakers.html', 'خرید کلید ACB/MCCB/VCB'], ['/services/products/earthing-lightning-protection.html', 'تجهیزات ارتینگ و صاعقه‌گیر']]
  },
  'industrial-valves-selection/index.html': {
    desc: 'راهنمای فنی انتخاب و خرید شیرآلات صنعتی (گیت ولو، بال ولو، گلوب ولو، باترفلای، چک ولو، کنترل ولو و پینچ ولو) بر اساس سیال، فشار و استاندارد API.',
    links: [['/services/products/ball-valve.html', 'خرید بال ولو API 6D'], ['/services/products/control-valve.html', 'خرید کنترل ولو صنعتی'], ['/services/products/pinch-valve.html', 'خرید پینچ ولو صنعتی'], ['/tools/control-valve-sizing/', 'ابزار سایزینگ کنترل ولو']]
  },
  'instrumentation-checklist/index.html': {
    desc: 'چک‌لیست مهندسی استعلام و خرید تجهیزات ابزار دقیق؛ ترانسمیتر فشار و دما، فلومتر، لول ترانسمیتر، لول گیج، دیافراگم سیل و مدارک کالیبراسیون و ATEX.',
    links: [['/services/products/rosemount-3051.html', 'خرید ترانسمیتر Rosemount 3051'], ['/services/products/level-gauge.html', 'خرید لول گیج صنعتی'], ['/services/products/diaphragm-seal.html', 'خرید دیافراگم سیل'], ['/tools/rfq-checklist/', 'ابزار ساخت چک‌لیست RFQ']]
  },
  'petrochemical-supply-chain/index.html': {
    desc: 'مدیریت زنجیره تامین تجهیزات پتروشیمی، پالایشگاهی و نیروگاهی؛ تطبیق با وندورلیست (AVL)، کنترل اصالت، بازرسی شخص ثالث (TPI) و تحویل با گواهی MTC 3.1.',
    links: [['/services/piping-supply.html', 'تامین تجهیزات پایپینگ پروژه'], ['/services/instrumentation-supply.html', 'تامین ابزار دقیق پروژه'], ['/tools/rfq-checklist/', 'چک‌لیست استاندارد استعلام فنی']]
  },
  'piping-equipment-procurement/index.html': {
    desc: 'راهنمای تخصصی تامین تجهیزات پایپینگ در پروژه‌های نفت و گاز؛ خرید لوله مانیسمان، لوله API 5L، فلنج جوشی، فیتینگ، گسکت و استادبولت با کنترل MTO و MTC.',
    links: [['/services/products/seamless-pipe.html', 'خرید لوله مانیسمان A106'], ['/services/products/welding-flanges.html', 'خرید فلنج جوشی ASME B16.5'], ['/tools/pipe-weight-calculator/', 'محاسبه‌گر آنلاین وزن لوله و رده'], ['/tools/flange-bolt-torque-calculator/', 'محاسبه‌گر استادبولت و گشتاور فلنج']]
  },
  'rfq-industrial-equipment/index.html': {
    desc: 'اصول تهیه درخواست استعلام قیمت (RFQ) بدون ابهام برای خرید تجهیزات صنعتی؛ مدارک فنی الزامی، جدول ارزیابی فنی (TBE)، شرایط بازرسی TPI و تحویل پروژه‌ای.',
    links: [['/rfq/', 'سامانه ثبت استعلام آنلاین (RFQ)'], ['/tools/rfq-checklist/', 'ابزار ساخت چک‌لیست استاندارد RFQ'], ['/services/products/', 'کاتالوگ جامع ۸۰ محصول صنعتی']]
  },
  'rfq-procurement-guide.html': {
    desc: 'راهنمای عملی نگارش استعلام فنی و مالی (RFQ) در پروژه‌های EPC صنعتی؛ جلوگیری از مغایرت دیتاشیت، کنترل مدارک EN 10204 3.1 MTC و مقایسه پیشنهاد فروشندگان.',
    links: [['/rfq/', 'ثبت استعلام قیمت آنلاین (RFQ)'], ['/tools/rfq-checklist/', 'ابزار چک‌لیست استعلام فنی'], ['/services/inspection-quality.html', 'خدمات بازرسی فنی و کنترل کیفیت']]
  }
};

function defaultBlogLinks(rel) {
  const s = rel.toLowerCase();
  if (/flange|fittings|gasket/.test(s)) {
    return [['/services/products/welding-flanges.html', 'خرید فلنج جوشی ASME B16.5'], ['/services/products/industrial-gaskets.html', 'خرید گسکت اسپیرال واند و RTJ'], ['/tools/flange-bolt-torque-calculator/', 'محاسبه‌گر استادبولت و گشتاور فلنج']];
  }
  if (/pipe|seamless/.test(s)) {
    return [['/services/products/seamless-pipe.html', 'خرید لوله مانیسمان A106'], ['/services/products/alloy-steel-pipe-a335.html', 'خرید لوله آلیاژی A335'], ['/tools/pipe-weight-calculator/', 'محاسبه‌گر آنلاین وزن لوله و جدول رده']];
  }
  if (/valve/.test(s)) {
    return [['/services/products/ball-valve.html', 'خرید بال ولو API 6D'], ['/services/products/gate-valve.html', 'خرید گیت ولو فولادی'], ['/services/products/pinch-valve.html', 'خرید پینچ ولو صنعتی']];
  }
  if (/boiler|steam|vessel/.test(s)) {
    return [['/services/products/steam-trap.html', 'خرید تله بخار (استیم ترپ)'], ['/services/products/deaerator-feedwater-system.html', 'خرید دی‌اریتور و آب تغذیه بویلر'], ['/services/products/pressure-vessel.html', 'خرید مخزن تحت فشار ASME']];
  }
  if (/pump/.test(s)) {
    return [['/services/products/api-610-centrifugal-pump.html', 'خرید پمپ سانتریفیوژ API 610'], ['/services/products/dosing-metering-pump.html', 'خرید دوزینگ پمپ صنعتی'], ['/brands/grundfos-pumps.html', 'تامین پمپ Grundfos']];
  }
  if (/pressure-transmitter|gas-detection/.test(s)) {
    return [['/services/products/rosemount-3051.html', 'خرید ترانسمیتر فشار Rosemount 3051'], ['/services/products/fixed-gas-detector.html', 'خرید دتکتور گاز صنعتی'], ['/services/products/diaphragm-seal.html', 'خرید دیافراگم سیل']];
  }
  if (/electrical|switchgear/.test(s)) {
    return [['/services/products/lv-mv-switchgear.html', 'خرید تابلو برق LV/MV'], ['/services/products/vfd-soft-starter.html', 'خرید درایو VFD و سافت‌استارتر'], ['/services/products/earthing-lightning-protection.html', 'سیستم ارتینگ و حفاظت صاعقه']];
  }
  return [['/services/products/', 'کاتالوگ محصولات صنعتی قابل تامین'], ['/tools/pipe-weight-calculator/', 'محاسبه‌گر وزن لوله و فلنج'], ['/rfq/', 'سامانه ثبت استعلام آنلاین (RFQ)']];
}

function enrichBlogs() {
  const blogDir = path.join(ROOT, 'blog');
  const entries = [];
  for (const e of fs.readdirSync(blogDir)) {
    const fp = path.join(blogDir, e);
    if (fs.statSync(fp).isDirectory()) {
      const idx = path.join(fp, 'index.html');
      if (fs.existsSync(idx)) entries.push({ rel: e + '/index.html', fp: idx });
    } else if (e.endsWith('.html')) {
      entries.push({ rel: e, fp });
    }
  }

  let updated = 0;
  for (const { rel, fp } of entries) {
    let html = fs.readFileSync(fp, 'utf8');
    if (/noindex/i.test(html)) continue;

    const cfg = BLOG_CONFIG[rel] || {};
    if (cfg.desc) {
      html = updateHeadMeta(html, null, cfg.desc);
    }

    if (rel === 'index.html') {
      const qaHub = [
        { q: 'مقالات وبلاگ پیشرو تجهیز فرتاک چه حوزه‌هایی را پوشش می‌دهد؟', a: 'راهنمای خرید و تطبیق استاندارد تجهیزات پایپینگ، شیرآلات صنعتی، ابزار دقیق، برق صنعتی، پمپ و کمپرسور و اصول بازرسی فنی (MTC / TPI) در پروژه‌های EPC.' },
        { q: 'چگونه پس از مطالعه راهنمای انتخاب تجهیز، استعلام قیمت ثبت کنیم؟', a: 'از طریق دکمه ثبت RFQ یا ابزارهای محاسباتی مهندسی می‌توانید مشخصات فنی، سایز و تعداد اقلام را مستقیم برای دریافت پیش‌فاکتور ارسال کنید.' }
      ];
      html = injectFaqJsonLd(html, 'blog-v2', 'fa-IR', qaHub);
      fs.writeFileSync(fp, html);
      updated++;
      continue;
    }

    const h1 = stripTags(((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || 'تجهیزات صنعتی'));
    const links = cfg.links || defaultBlogLinks(rel);

    const qa = [
      {
        q: `مهم‌ترین مدارک کیفی هنگام خرید و تحویل در حوزه «${h1}» چیست؟`,
        a: 'ارائه دیتاشیت تاییدشده، گواهی متریال و تست کارخانه (EN 10204 3.1 MTC)، گواهی اصالت (COC)، گزارش تست فشار/کالیبراسیون و انطباق با وندورلیست پروژه (AVL) الزامی است.'
      },
      {
        q: 'چگونه از مغایرت فنی بین پیشنهاد فروشندگان در ارزیابی فنی (TBE) جلوگیری کنیم؟',
        a: 'تمام پارامترهای کلیدی شامل استاندارد ساخت، کلاس فشاری، متریال قسمت‌های درگیر با سیال (Wetted Parts)، نوع اتصال و الزامات بازرسی شخص ثالث (TPI) باید به صورت دقیق در RFQ درج شود.'
      }
    ];

    html = html.replace(/\n?<section class="ptf-blog-silo-faq"[\s\S]*?<\/section>/g, '');
    if (!/"@type"\s*:\s*"FAQPage"/.test(html)) {
      const block = `\n<section class="ptf-blog-silo-faq" style="background:#f8fafc;border:1px solid #e2e8f0;border-right:4px solid #ef4b1a;border-radius:20px;padding:20px;margin:26px 0"><b style="display:block;color:#0f2744;font-size:16px;margin-bottom:10px">مسیر مستقیم استعلام قیمت و ابزارهای مهندسی مرتبط:</b><div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px">` +
        links.map(([u, lbl]) => `<a href="${u}" style="background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:7px 13px;color:#0f2744;font-weight:800;font-size:13px;text-decoration:none">${lbl} ←</a>`).join('') +
        `</div><b style="display:block;color:#0f2744;font-size:15px;margin-bottom:8px">پرسش‌های متداول خرید و کنترل کیفیت</b>` +
        qa.map(x => `<div style="border-top:1px dashed #cbd5e1;padding-top:8px;margin-top:8px"><b style="font-size:13.5px;color:#1e293b;display:block">${x.q}</b><p style="margin:4px 0 0;font-size:13.5px;color:#475569;line-height:1.95">${x.a}</p></div>`).join('') +
        `</section>`;
      const artClose = html.lastIndexOf('</article>');
      if (artClose > -1) {
        html = html.slice(0, artClose) + block + html.slice(artClose);
      }
      html = injectFaqJsonLd(html, 'blog-v2', 'fa-IR', qa);
    }
    fs.writeFileSync(fp, html);
    updated++;
  }
  return updated;
}

// 3. International & Supplier Hub Meta Hygiene (<=65 title, unique 110..158 desc)
const I18N_META = {
  'en/index.html': {
    title: 'EPC Piping, Valves & Instrumentation Supplier | PTF Iran',
    desc: 'Pishro Tajhiz Fartak supplies ASME/API piping, industrial valves, Rosemount/WIKA instrumentation & switchgear for oil, gas & power EPC projects with 3.1 MTC.'
  },
  'ar/index.html': {
    title: 'مورّد معدات النفط والغاز والبتروكيماويات | بيشرو تجهيز فرتاك',
    desc: 'توريد أنابيب ASME/API والصمامات الصناعية وأجهزة القياس الدقيقة والمعدات الكهربائية لمشاريع النفط والغاز والطاقة مع شهادات MTC 3.1 وفحص TPI.'
  },
  'ar/about.html': {
    title: 'من نحن — مورّد معدات مشاريع الطاقة والصناعة | PTF',
    desc: 'تعرّف على شركة بيشرو تجهيز فرتاك الحاصلة على ISO 9001 لتوريد الأنابيب والصمامات وأجهزة القياس الدقيقة لمشاريع EPC في النفط والغاز والبتروكيماويات.'
  },
  'ar/services.html': {
    title: 'خدمات التوريد والفحص الهندسي لمشاريع EPC | بيشرو تجهيز فرتاك',
    desc: 'خدمات التوريد الصناعي المتكامل لأنابيب العملية، الصمامات، أجهزة القياس والمعدات الكهربائية وفق قوائم المورّدين المعتمدة مع فحص طرف ثالث TPI.'
  },
  'ar/projects.html': {
    title: 'سجل المشاريع الصناعية والبتروكيماوية | بيشرو تجهيز فرتاك',
    desc: 'نماذج من مشاريع توريد الأنابيب والصمامات وأجهزة القياس الدقيقة والمعدات الكهربائية لمصافي النفط ومجمعات البتروكيماويات ومحطات الطاقة والصلب.'
  },
  'tr/index.html': {
    title: 'Petrol, Gaz ve Petrokimya Ekipman Tedarikçisi | PTF',
    desc: 'Pishro Tajhiz Fartak; petrol, gaz, petrokimya ve enerji EPC projeleri için ASME/API borulama, endüstriyel vana, enstrümantasyon ve elektrik ekipmanı sağlar.'
  },
  'tr/about.html': {
    title: 'Hakkımızda — ISO 9001 Endüstriyel Tedarikçi | PTF',
    desc: '2012 yılından bu yana enerji, rafineri, çelik ve petrokimya projelerine EN 10204 3.1 MTC ve TPI belgeli endüstriyel ekipman tedarik eden EPC çözüm ortağınız.'
  },
  'tr/services.html': {
    title: 'Endüstriyel Tedarik, Borulama, Vana ve Kalite Kontrol | PTF',
    desc: 'Onaylı tedarikçi listelerine (AVL) uygun boru, flanş, vana, Rosemount/WIKA enstrümantasyon ve şalt ekipmanı tedariki, fabrika testleri ve TPI denetimi.'
  },
  'tr/projects.html': {
    title: 'Referans EPC Projeleri — Enerji ve Petrokimya | PTF',
    desc: 'Petrol, doğalgaz, petrokimya, enerji santrali ve çelik tesisleri için tamamlanan borulama, vana ve enstrümantasyon tedarik projelerimizden seçmeler.'
  },
  'de/index.html': {
    title: 'Industrieausrüstung für Öl, Gas & Petrochemie | PTF',
    desc: 'Pishro Tajhiz Fartak liefert ASME/API-Rohrleitungen, Industriearmaturen, Messtechnik und Schaltanlagen für EPC-Projekte inklusive EN 10204 3.1 MTC & TPI.'
  },
  'de/about.html': {
    title: 'Über uns — ISO-zertifizierter EPC-Lieferant | PTF',
    desc: 'ISO 9001:2015 zertifizierter Beschaffungspartner für Rohrleitungen, Armaturen, Prozessmesstechnik und Elektrotechnik im Anlagenbau seit 2012.'
  },
  'de/services.html': {
    title: 'Beschaffung, Qualitätsprüfung & TPI-Inspektion | PTF',
    desc: 'Herstellerkonforme Lieferung nach Vendor-List (AVL) für Piping, Armaturen, Messtechnik und Elektropakete mit vollständiger Werkszeugnis-Dokumentation.'
  },
  'de/projects.html': {
    title: 'Referenzprojekte — Raffinerie, Kraftwerk & Stahl | PTF',
    desc: 'Ausgewählte EPC-Referenzprojekte in Öl- und Gasindustrie, Petrochemie, Kraftwerken und Stahlwerken mit geprüfter technischer Dokumentation.'
  },
  'fr/index.html': {
    title: 'Fournisseur d’Équipements Pétrole, Gaz & Pétrochimie | PTF',
    desc: 'Pishro Tajhiz Fartak fournit tuyauterie ASME/API, robinetterie industrielle, instrumentation et équipements électriques pour projets EPC avec certificats 3.1.'
  },
  'fr/about.html': {
    title: 'À propos — Partenaire Approvisionnement EPC ISO 9001 | PTF',
    desc: 'Société certifiée ISO 9001 spécialisée dans la fourniture de tuyauterie, vannes, instrumentation et équipements électriques pour l’énergie depuis 2012.'
  },
  'fr/services.html': {
    title: 'Services Sourcing Industriel, Contrôle Qualité & TPI | PTF',
    desc: 'Approvisionnement conforme aux Vendor Lists clients : tubes, brides, vannes API, transmetteurs et tableaux électriques avec inspection tierce partie TPI.'
  },
  'fr/projects.html': {
    title: 'Projets Réalisés — Pétrochimie, Énergie & Sidérurgie | PTF',
    desc: 'Références d’approvisionnement industriel pour raffineries, complexes pétrochimiques, centrales électriques et aciéries avec traçabilité documentaire.'
  },
  'ru/index.html': {
    title: 'Поставщик оборудования для нефтегаза и энергетики | PTF',
    desc: 'Pishro Tajhiz Fartak поставляет трубопроводы ASME/API, промышленную арматуру, КИПиА и электрооборудование для EPC-проектов с сертификатами MTC 3.1 и TPI.'
  },
  'ru/about.html': {
    title: 'О компании Pishro Tajhiz Fartak — EPC-поставщик ISO 9001',
    desc: 'Сертифицированный по ISO 9001 поставщик труб, фланцев, запорно-регулирующей арматуры, КИПиА и НКУ для нефтегазовой, нефтехимической и энергетической отраслей.'
  },
  'ru/services.html': {
    title: 'Комплексные поставки, инспекция качества TPI и КИПиА | PTF',
    desc: 'Подбор и поставка промышленного оборудования строго по вендор-листу заказчика: трубы, фланцы, арматура API, датчики давления и электрощитовое оборудование.'
  },
  'ru/projects.html': {
    title: 'Реализованные EPC-проекты в нефтехимии и энергетике | PTF',
    desc: 'Опыт комплектации нефтеперерабатывающих заводов, нефтехимических комплексов, электростанций и металлургических предприятий с полным пакетом документации.'
  },
  'zh/index.html': {
    title: '石油天然气与石化工业设备供应商 | Pishro Tajhiz Fartak (PTF)',
    desc: 'Pishro Tajhiz Fartak 为油气、石化、电力与钢铁 EPC 项目供应符合 ASME/API 标准的管道管件、工业阀门、过程仪表与电气设备，提供完整 EN 10204 3.1 MTC 与第三方检验 TPI 服务。'
  },
  'zh/about.html': {
    title: '关于我们 — ISO 9001 认证能源工程设备采购伙伴 | PTF',
    desc: '成立于 2012 年并通过 ISO 9001:2015 认证，专注于按照业主合格供应商名录 (AVL) 为中东大型能源与石化工厂提供可追溯的工业设备采购与质检技术支持。'
  },
  'zh/services.html': {
    title: '工业采购服务：管道、阀门、仪表及第三方检验 (TPI) | PTF',
    desc: '涵盖无缝钢管、锻钢法兰、API 工业阀门、Rosemount/WIKA 过程仪表及中低压配电柜的选型核对、原厂材质证明审核与装运前第三方检验服务。'
  },
  'zh/projects.html': {
    title: '工程业绩 — 炼油、石化、发电厂与钢铁项目供应案例 | PTF',
    desc: '展示我们在大型石化联合装置、天然气处理厂、火力发电站与钢铁厂项目中的工业管道、控制阀门、精密仪表及电气成套设备供应业绩与质量档案管理经验。'
  },
  'suppliers/index.html': {
    title: 'تامین‌کننده تجهیزات صنعتی نفت، گاز، پتروشیمی و نیروگاه | PTF',
    desc: 'پیشرو تجهیز فرتاک؛ تامین‌کننده تخصصی تجهیزات پایپینگ، شیرآلات، ابزار دقیق، برق صنعتی و پمپ مطابق وندورلیست پروژه‌های EPC همراه با گواهی MTC 3.1 و TPI.'
  }
};

function enrichI18nAndHubs() {
  let n = 0;
  for (const [rel, meta] of Object.entries(I18N_META)) {
    const fp = path.join(ROOT, rel);
    if (!fs.existsSync(fp)) continue;
    const minD = rel.startsWith('zh/') ? 65 : 95;
    if (meta.title.length > 65) throw new Error(`${rel} title > 65 (${meta.title.length})`);
    if (meta.desc.length < minD || meta.desc.length > 160) throw new Error(`${rel} desc out of ${minD}..160 (${meta.desc.length})`);
    let html = fs.readFileSync(fp, 'utf8');
    html = updateHeadMeta(html, meta.title, meta.desc);
    fs.writeFileSync(fp, html);
    n++;
  }

  // Add FAQPage JSON-LD to Arabic subpages, suppliers/index.html & comparisons/index.html
  const EXTRA_FAQS = {
    'ar/about.html': {
      lang: 'ar',
      qa: [
        { q: 'ما هي مجالات عمل شركة بيشرو تجهيز فرتاك؟', a: 'توريد أنابيب العملية، الصمامات الصناعية، أجهزة القياس الدقيقة والمعدات الكهربائية لمشاريع النفط والغاز والبتروكيماويات والطاقة وفق شهادة ISO 9001:2015.' },
        { q: 'هل توفرون وثائق الجودة والفحص من طرف ثالث (TPI)؟', a: 'نعم، جميع التوريدات مرفقة بشهادات المصنع EN 10204 3.1 MTC وشهادات المنشأ مع إمكانية الفحص الهندسي من طرف ثالث قبل الشحن.' }
      ]
    },
    'ar/services.html': {
      lang: 'ar',
      qa: [
        { q: 'كيف تتم مطابقة المعدات مع قائمة المورّدين المعتمدة (AVL)؟', a: 'يراجع مهندسونا بيانات الألواح وقائمة المورّدين المعتمدة للمشروع لتقديم عروض فنية ومالية متوافقة بالكامل مع متطلبات الاستشاري.' },
        { q: 'ما هي الوثائق المرفقة مع الشحنات الصناعية؟', a: 'تتضمن الحزمة الفنية بيانات الألواح المعتمدة، شهادات المواد MTC 3.1/3.2، تقارير الاختبار الهيدروستاتيكي والمعايرة وتقارير التفتيش TPI.' }
      ]
    },
    'ar/projects.html': {
      lang: 'ar',
      qa: [
        { q: 'في أي قطاعات صناعية نفذتم مشاريع توريد؟', a: 'نفذنا توريدات لأنظمة الأنابيب والصمامات وأجهزة القياس الدقيقة والمعدات الكهربائية في مصافي النفط، مجمعات البتروكيماويات، محطات الكهرباء ومصانع الصلب.' },
        { q: 'كيف يمكن طلب عرض أسعار لمشروع EPC جديد؟', a: 'يمكنكم إرسال جداول الكميات (MTO) وبيانات الألواح عبر نموذج طلب عرض الأسعار الإلكتروني (RFQ) للحصول على عرض مسعّر وجدول تسليم دقيق.' }
      ]
    },
    'suppliers/index.html': {
      lang: 'fa-IR',
      qa: [
        { q: 'چگونه پیشرو تجهیز فرتاک را در وندورلیست (AVL) پروژه ارزیابی کنیم؟', a: 'مستندات ارزیابی تامین‌کنندگان شامل گواهینامه ISO 9001:2015، سوابق تامین پروژه‌های نفت، گاز، پتروشیمی و فولاد و روش‌های اجرایی کنترل کیفیت (ITP / MTC / TPI) از طریق واحد مهندسی فروش قابل دریافت است.' },
        { q: 'آیا امکان تامین هم‌زمان اقلام مکانیکال، پایپینگ، ابزار دقیق و برق وجود دارد؟', a: 'بله؛ دپارتمان‌های تخصصی پایپینگ، شیرآلات، ابزار دقیق، برق صنعتی و تجهیزات دوار به صورت یکپارچه پیشنهاد فنی و مالی پکیج‌های پروژه را تدوین می‌کنند.' }
      ]
    },
    'comparisons/index.html': {
      lang: 'fa-IR',
      qa: [
        { q: 'مقایسه‌های مهندسی این بخش بر چه اساسی تدوین شده‌اند؟', a: 'بر پایه استانداردهای بین‌المللی ASME، API، IEC و ISO، حدود دما و فشار کاری، افت فشار، هزینه چرخه عمر (LCC) و الزامات نگهداری در واحدهای فرآیندی.' },
        { q: 'چگونه پس از انتخاب گزینه مناسب استعلام قیمت ثبت کنیم؟', a: 'در انتهای هر مقایسه می‌توانید مشخصات تجهیز انتخابی را مستقیم به فرم استعلام آنلاین (RFQ) منتقل کرده و پیشنهاد فنی و مالی دریافت کنید.' }
      ]
    }
  };

  for (const [rel, cfg] of Object.entries(EXTRA_FAQS)) {
    const fp = path.join(ROOT, rel);
    if (!fs.existsSync(fp)) continue;
    let html = fs.readFileSync(fp, 'utf8');
    html = injectFaqJsonLd(html, 'hub-v2', cfg.lang, cfg.qa);
    fs.writeFileSync(fp, html);
  }
  return n;
}

const bRes = enrichBrands();
const blogRes = enrichBlogs();
const i18nRes = enrichI18nAndHubs();
console.log(JSON.stringify({ ok: true, brandsFaq: bRes, blogsEnriched: blogRes, i18nMetaFixed: i18nRes }));
