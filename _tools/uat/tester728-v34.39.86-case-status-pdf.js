#!/usr/bin/env node
'use strict';
/* ══════════════════════════════════════════════════════════════════════════
   tester728 — v34.39.89 · CASE-STATUS-PDF (فرم وضعیت پرونده)

   درخواست کارفرما:
     «فرم وضعیت پرونده حاوی تمام اطلاعات پرونده برای هر پرونده فعال، طوری که
      وقتی به سراغ پرونده حتی در بایگانی می‌رویم با گرفتن آن PDF تمام اطلاعات
      آن پرونده به ما داده شود … تا هر زمان خواستیم بتوانیم پرینت بگیریم.»

   تصمیم‌های تاییدشدهٔ کارفرما (۱۴۰۵/۰۹/۱۶):
     ① خلاصه + کامل با یک دکمه        ② مبلغ به ارز خودش؛ ریال فقط با سند ریالی
     ③ کارشناس فروش هم فرم می‌گیرد، بدون قیمت خرید
     ④ هم شمارهٔ فاکتور فروش هم فاکتور خرید تامین‌کننده
     ⑤ پیش از «حذف قطعی» سند وضعیت گرفته شود
     ⑥ امضا: رئیس هیئت‌مدیره، مدیرعامل، مدیر بازرگانی

   بخش‌ها:
     A) قرارداد ایستا (اتصال، نسخه، گیت‌ها، فیلدهای کپی‌شده در بایگانی)
     B) اجرای واقعی crm/case-status.js در VM روی پروندهٔ فعال
     C) همان ماژول روی پروندهٔ بایگانی (snapshot برد + docSnap + dealCd)
     D) حریم نقش فروش (بدون قیمت خرید/سود)
     E) خروجی چاپ: سربرگ، بخش‌ها، امضاها، بنرها، نام فایل

   اجرا:
     node _tools/uat/tester728-v34.39.86-case-status-pdf.js
   ══════════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0, fail = 0;
function T(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 400) : '')); }
}

const CS = read('crm/case-status.js');
const SF = read('crm/salesfiles.js');
const PRJ = read('crm/projects.js');
const INDEX = read('crm/index.html');
const VERSION = JSON.parse(read('VERSION.json'));

/* ─────────────── A) قرارداد ایستا ─────────────── */
console.log('══ A) قرارداد ایستا ──');

T('A1 ماژول در سامانه بارگذاری شده و نسخهٔ کش هم‌تراز است',
  /<script defer src="case-status\.js\?v=34\.39\.89"><\/script>/.test(INDEX) &&
  VERSION.crm_version === 'v34.39.89');

T('A2 دکمهٔ فرم در کشوی پروندهٔ فعال و در مودال بایگانی هست',
  /sfCaseStatusPrint\(\\'' \+ ptfOnClickArg\(r\.cd\)/.test(SF) &&
  /sfCaseStatusPrint\(\\'' \+ ptfOnClickArg\(no\)/.test(PRJ));

T('A3 API عمومی: داده، چاپ، پیش‌نمایش (یک منبع برای هر دو پنل)',
  /window\.sfCaseStatusData = dataOf;/.test(CS) &&
  /window\.sfCaseStatusPrint = function \(ref, opts\)/.test(CS) &&
  /window\.sfCaseStatusPreview = function \(ref, opts\)/.test(CS));

T('A4 گیت «حذف قطعی»: چک‌باکس سند وضعیت + الزام در commit',
  /arcPurgeStatus/.test(CS) && /ptfCaseStatusPurgeGateOk/.test(CS) &&
  /ptfCaseStatusPurgeGateHtml\(no\)/.test(PRJ) &&
  /ptfCaseStatusPurgeGateOk\(\)\)\{alert/.test(PRJ));

T('A5 بایگانی، «تحویل تعهدی» را برای سند وضعیت کپی می‌کند (شکاف G1 بسته شد)',
  /dueISO: r\.dueISO \|\| '', dueFa: r\.dueFa \|\| ''/.test(SF));

T('A6 بدون localStorage مستقیم (قاعدهٔ A10 معماری)',
  !/localStorage\s*\.\s*(getItem|setItem|removeItem)\s*\(/.test(CS));

T('A7 محاسبهٔ مالی محلی ندارد؛ حقوق مالی از PTF.ar و سود از ptfProjectProfitIRR',
  /PTF\.ar\.caseState/.test(CS) && /ptfProjectProfitIRR/.test(CS));

T('A8 امضاهای خواسته‌شده: رئیس هیئت‌مدیره، مدیرعامل، مدیر بازرگانی',
  /رئیس هیئت‌مدیره/.test(CS) && /مدیرعامل/.test(CS) && /مدیر بازرگانی/.test(CS));

/* ─────────────── ساخت محیط VM ─────────────── */
function mkEnv(opts) {
  opts = opts || {};
  const store = opts.store || {};
  const writes = [];
  const sb = {
    console,
    setTimeout: (fn) => { try { fn(); } catch (e) { } return 0; },
    alert: (m) => { writes.push(String(m)); },
    alertMessages: writes,
    document: { getElementById: (id) => (opts.dom && opts.dom[id]) || null },
    getData: (k) => (store[k] || []),
    escP: (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    faDate: () => '۱۴۰۵/۰۹/۱۶',
    faDateTime: () => '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰',
    curSession: () => ({ name: 'کاربر تست' }),
    curRole: () => (opts.role || 'admin'),
    roleDef: () => ({ buyPrice: opts.buyPrice !== false, finance: true }),
    audit: () => { },
    ptfOnClickArg: (v) => String(v == null ? '' : v).replace(/'/g, "\\'"),
    ptfToast: () => { },
    PTF: { ar: { caseState: () => (opts.caseState || { billed: 0, returned: 0, paid: 0, open: 0, received: 0, allocated: 0, credit: 0, net: 0, receipts: [], invoices: [] }) } },
    ptfProjectProfitIRR: () => (opts.profit || { sellIrr: 2000, buyIrr: 800, profit: 1200, pct: 60, warnings: [] }),
    prjSupplierInvoices: () => (opts.supInvoices || []),
    prjDeliveryPct: () => 50,
    prjAllCosts: (p) => ((p.costEvents || []).concat(p.postArchiveCosts || [])),
    ptfDealVisibleCosts: (d) => (d.costEvents || []),
    ptfFreightAmt: (o) => (o && o.freight) || 0,
    ptfSalesFileOffers: () => (opts.offers || []),
    sfStageOf: () => 8,
    sfStageLabel: () => 'فاکتور صادر شده',
    PRJ_FOLDERS: [{ id: 'req', lb: 'اصل درخواست و ضمائم' }, { id: 'fin', lb: 'پیش‌فاکتور و اسناد مالی' }],
    SELLER_INFO: { logo: '/assets/images/ptf-logo.png', company: 'پیشرو تجهیز فرتاک', address: 'تهران', tel: '021', email: 'info@pishtaj.ir' },
    ptfPdfFileName: (parts) => parts.join('-'),
    /* v34.39.89: نرخ ارز «در زمان ساخت فرم» — کش‌های سامانه + پرسش از کاربر */
    Promise,
    sessionStorage: { getItem: () => null, setItem: () => { } },
    prompt: () => (opts.promptValue === undefined ? null : opts.promptValue),
    _ptfFxLive: ('fxFree' in opts)
      ? (opts.fxFree ? { ok: true, rates: opts.fxFree, t: '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰', src_market: 'tgju.org', cache: 'fresh' } : null)
      : { ok: true, rates: { usd_free: 1000000, eur_free: 1050000, cny_free: 150000 }, t: '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰', src_market: 'tgju.org', cache: 'fresh' },
    _ptfIceLive: ('fxIce' in opts)
      ? (opts.fxIce ? { ok: true, rates: opts.fxIce, t: '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰', src: 'ice.ir' } : null)
      : { ok: true, rates: { USD: 1100000, EUR: 1150000, CNY: 160000 }, t: '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰', src: 'ice.ir' },
    fetch: (url) => Promise.resolve({
      json: () => Promise.resolve(
        /ice-rate/.test(String(url))
          ? (opts.iceDown ? { ok: false, reason: 'unreachable' } : { ok: true, rates: opts.fxIce || { USD: 1100000, EUR: 1150000 }, t: '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰', src: 'ice.ir' })
          : (opts.freeDown ? { ok: false } : { ok: true, rates: opts.fxFree || { usd_free: 1000000, eur_free: 1050000 }, t: '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰', src_market: 'tgju.org' })
      )
    }),
    window: null,
    windowOpenCapture: null
  };
  sb.window = sb;
  sb.open = function () {
    const doc = { _html: '', write(s) { this._html += s; }, close() { } };
    sb.windowOpenCapture = doc;
    return { document: doc, focus() { }, print() { }, close() { doc._closed = true; } };
  };
  vm.createContext(sb);
  vm.runInContext(CS, sb, { filename: 'crm/case-status.js' });
  return sb;
}

const DEAL = {
  cd: 'DEAL-100', inqNo: 'INQ-77', buyerCo: 'پتروشیمی نمونه', wonOffer: 'CO-900', wonAt: '۱۴۰۵/۰۸/۱۲',
  st: 'open', t: '۱۴۰۵/۰۸/۰۱', dueISO: '۱۴۰۵/۱۰/۰۵',
  docs: [{ folder: 'req', name: 'درخواست کارفرما.pdf', t: '۱۴۰۵/۰۸/۰۱', by: 'کارشناس', key: 'k1' }],
  costEvents: [{ cd: 'CST-1', cat: 'shipping', amt: 1500000, desc: 'کرایه حمل', t: '۱۴۰۵/۰۹/۰۱', by: 'کارشناس' }],
  shipEvents: [{ type: 'delivered', dateISO: '۱۴۰۵/۱۰/۰۲', receiver: 'انبار کارفرما', no: 'PL-3' }],
  qcEvents: [{ type: 'test', conf: 'conform', desc: 'تست هیدرواستاتیک', t: '۱۴۰۵/۰۹/۲۰' }],
  timeline: [{ t: '۱۴۰۵/۰۸/۰۱', by: 'الف', tx: 'ایجاد' }, { t: '۱۴۰۵/۰۹/۰۲', by: 'ب', tx: 'فاکتور' }],
  awardDocs: [{
    kind: 'CO', no: 'CO-900', rev: 2, role: 'commercial', t: '۱۴۰۵/۰۸/۱۲',
    snap: {
      no: 'CO-900', rev: 2, currency: 'EUR', validUntil: '۱۴۰۵/۰۹/۰۵', freight: 500, terms: ['FOB بندرعباس'],
      items: [{ name: 'لوله استنلس ۳۱۶', model: 'ASTM A312', brand: 'Sandvik', qty: 10, unit: 'M', price: 100 }]
    }
  }]
};

const PRJ_ARCHIVE = {
  no: 'ARC-INQ-77', cd: 'ARC-1', dealCd: 'DEAL-100', buyerCo: 'پتروشیمی نمونه', inqNo: 'INQ-77',
  wonOffer: 'CO-900', offerNo: 'CO-900', offerNos: ['CO-900'], state: 'archived', origin: 'salesfile',
  closedAt: '۱۴۰۵/۱۰/۱۰', closeKind: 'settled', closeWhy: '', dueISO: '۱۴۰۵/۱۰/۰۵',
  t: '۱۴۰۵/۱۰/۱۰',
  docs: [{ folder: 'fin', name: 'فاکتور.pdf', t: '۱۴۰۵/۰۹/۰۲', by: 'حسابدار', key: 'k2' }],
  costEvents: [{ cd: 'CST-1', cat: 'shipping', amt: 1500000, desc: 'کرایه حمل', t: '۱۴۰۵/۰۹/۰۱', by: 'کارشناس' }],
  postArchiveCosts: [{ cd: 'PAC-1', cat: 'warranty', amt: 400000, desc: 'گارانتی', t: '۱۴۰۵/۱۰/۰۹', by: 'کارشناس' }],
  shipEvents: [{ type: 'delivered', dateISO: '۱۴۰۵/۱۰/۰۲', receiver: 'انبار', no: 'PL-3' }],
  qcEvents: [],
  awardDocs: DEAL.awardDocs,
  originTimeline: [{ t: '۱۴۰۵/۰۸/۰۱', by: 'الف', tx: 'ایجاد' }],
  timeline: [{ t: '۱۴۰۵/۱۰/۱۰', by: 'ب', tx: 'مختومه شد' }],
  docSnap: {
    offers: [{ no: 'CO-900', kind: 'CO', rev: 2 }],
    letters: [{ no: 'LT-1', subject: 'ابلاغ سفارش', t: '۱۴۰۵/۰۸/۱۲' }],
    invoices: [{ no: 'INV-5', offerNo: 'CO-900', amount: 2500000000, t: '۱۴۰۵/۰۹/۰۲' }],
    supply: [], misc: [{ name: 'درخواست.pdf', key: 'k1', t: '۱۴۰۵/۰۸/۰۱', by: 'کارشناس' }]
  }
};

const STORE_ACTIVE = {
  ptf_crm_deals: [DEAL],
  ptf_crm_projects: [],
  ptf_crm_offers: [{ no: 'CO-900', kind: 'CO', inqNo: 'INQ-77', currency: 'IRR', items: [{ name: 'نسخهٔ زنده', qty: 1, unit: 'NO', price: 999 }] }],
  ptf_crm_buycmp: [{ inqNo: 'INQ-77', items: [{ nm: 'لوله استنلس ۳۱۶' }], purchases: [{ idx: 0, qty: 10, sup: 'تامین‌کننده نمونه', price: 80, cur: 'IRR', pay: 'cash', t: '۱۴۰۵/۰۸/۱۵', financeLinked: true }] }],
  ptf_crm_packinglists: [{ no: 'PL-3', offerNo: 'CO-900', dateEn: '۱۴۰۵/۱۰/۰۲', lines: [{ name: 'لوله', qty: 10 }] }],
  ptf_crm_letters: [{ no: 'LT-9', prjNo: 'SF:INQ-77', subject: 'ابلاغ', t: '۱۴۰۵/۰۸/۱۲' }],
  ptf_crm_invoices: [{ no: 'INV-7', offerNo: 'CO-900', invDate: '۱۴۰۵/۰۹/۰۲', base: 1000, vat: 100, amount: 1100 }],
  ptf_crm_case_receipts: [{ caseId: 'DEAL-100', amountIRR: 500, receivedAt: '۱۴۰۵/۰۹/۱۰', method: 'bank_transfer', destinationAccount: 'بانک ملت', referenceNo: 'R-1', status: 'posted' }],
  ptf_crm_rfqs: [{ cd: 'INQ-77', inqNo: 'INQ-77', st: 'st7' }],
  ptf_crm_rfqsmart: [{ no: 'RFQS-1', srcRfq: 'INQ-77', t: '۱۴۰۵/۰۸/۰۵', items: [1, 2], targets: [{ st: 'replied' }, { st: 'sent' }] }]
};

const CASE_STATE = { billed: 1100, returned: 0, paid: 900, open: 200, received: 900, allocated: 900, credit: 0, net: 200, receipts: [], invoices: [] };

/* ─────────────── B) پروندهٔ فعال ─────────────── */
console.log('');
console.log('══ B) پروندهٔ فعال (VM) ──');
const envB = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE, supInvoices: [{ no: 'PI-11', amount: 7000, cur: 'IRR', invDate: '۱۴۰۵/۰۸/۲۰' }] });
const dB = envB.sfCaseStatusData('DEAL-100');

T('B1 دادهٔ سند برای پروندهٔ فعال ساخته می‌شود (شناسه/مشتری/وضعیت)',
  !!dB && dB.caseNo === 'DEAL-100' && dB.buyerCo === 'پتروشیمی نمونه' && dB.stateLabel === 'باز');

T('B2 پیش‌فاکتور از «سند قطعی برد» می‌آید نه از پیشنهاد زنده (تغییرناپذیر)',
  !!dB.proforma && dB.proforma.no === 'CO-900' && dB.proforma.fromSnapshot === true &&
  dB.proforma.items[0].name === 'لوله استنلس ۳۱۶' && dB.proforma.rev === 2);

T('B3 مبلغ پیش‌فاکتور به ارز خودش محاسبه می‌شود (اقلام + حمل، بدون تبدیل ریالی)',
  dB.proforma.cur === 'EUR' && dB.proforma.sum === 1000 && dB.proforma.freight === 500 && dB.proforma.total === 1500);

T('B4 تاریخ ابلاغ از wonAt می‌آید و تحویل تعهدی/واقعی هر دو هست',
  dB.wonAt === '۱۴۰۵/۰۸/۱۲' && dB.delivery.dueISO === '۱۴۰۵/۱۰/۰۵' &&
  !!dB.delivery.delivered && dB.delivery.delivered.receiver === 'انبار کارفرما');

T('B5 خرید واقعی: تعداد × قیمت واحد = جمع ردیف + تامین‌کننده',
  dB.purchases.length === 1 && dB.purchases[0].total === 800 && dB.purchases[0].sup === 'تامین‌کننده نمونه');

T('B6 فاکتور خرید تامین‌کننده از prjSupplierInvoices گرفته می‌شود',
  dB.supplierInvoices.length === 1 && dB.supplierInvoices[0].no === 'PI-11');

T('B7 استعلام‌های تامین (rfqsmart) با شمارش تامین‌کننده/پاسخ',
  dB.quotes.length === 1 && dB.quotes[0].targets.length === 2);

T('B8 هزینه‌های مستقیم و پیوست‌ها منتقل می‌شوند',
  dB.costs.deal.length === 1 && dB.costs.deal[0].amt === 1500000 && dB.costs.deal[0].cat === 'حمل/باربری');

T('B9 پکینگ‌لیست/HQC/درصد تحویل در بخش ارسال و کیفیت',
  dB.delivery.packingLists.length === 1 && dB.delivery.qc.length === 1 && dB.delivery.pct === 50);

T('B10 مالی مشتری: فاکتور فروش + دریافت قطعی + جمع‌های PTF.ar',
  dB.finance.invoices.length === 1 && dB.finance.receipts.length === 1 && dB.finance.state.billed === 1100 && dB.finance.state.net === 200);

T('B11 اسناد به تفکیک پوشه + مکاتبات پرونده',
  !!dB.docs.groups.req && dB.docs.groups.req.length === 1 && dB.docs.letters.length === 1);

T('B12 سود از ptfProjectProfitIRR می‌آید (نه محاسبهٔ محلی)',
  !!dB.profit && dB.profit.profit === 1200 && dB.perms.buyPrice === true);

T('B13 مرحلهٔ ۱۲گانه از sfStageOf خوانده می‌شود',
  dB.stage === 8 && dB.stageLabel === 'فاکتور صادر شده');

/* ─────────────── C) پروندهٔ بایگانی ─────────────── */
console.log('');
console.log('══ C) پروندهٔ بایگانی (VM) ──');
const STORE_ARCH = Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [], ptf_crm_projects: [PRJ_ARCHIVE] });
const envC = mkEnv({ store: STORE_ARCH, caseState: CASE_STATE });
const dC = envC.sfCaseStatusData('ARC-INQ-77');

T('C1 سند برای پروندهٔ بایگانی بدون هیچ رکورد فعالی ساخته می‌شود',
  !!dC && dC.caseNo === 'ARC-INQ-77' && dC.flags.archived === true && dC.stateLabel === 'بایگانی‌شده');

T('C2 پیش‌فاکتور از snapshot بردِ رکورد آرشیو (بدون اتکا به رکورد زنده)',
  !!dC.proforma && dC.proforma.no === 'CO-900' && dC.proforma.total === 1500 && dC.proforma.fromSnapshot === true);

T('C3 تاریخ ابلاغ از awardDocs.t و تاریخ/نوع بستن از رکورد آرشیو',
  dC.wonAt === '۱۴۰۵/۰۸/۱۲' && dC.closedAt === '۱۴۰۵/۱۰/۱۰' && dC.closeKind === 'settled');

T('C4 مالی مشتری با شناسهٔ dealCd حل می‌شود (دریافت‌ها گم نمی‌شوند)',
  dC.caseId === 'DEAL-100' && dC.finance.state.billed === 1100 && dC.finance.receipts.length === 1);

T('C5 هزینه‌های اجرا و پس‌از‌بایگانی دو جدول جدا می‌شوند (بدون جمع اشتباه)',
  dC.costs.deal.length === 1 && dC.costs.project.length === 1 && dC.costs.project[0].cat === 'گارانتی/خدمات پس از تحویل');

T('C6 اسناد بایگانی از docSnap خوانده می‌شوند (نامه/فاکتور/متفرقه)',
  dC.docs.letters.length === 1 && dC.docs.snapMisc.length === 1 && dC.finance.otherInvoices.length === 1);

T('C7 تحویل تعهدی بایگانی از فیلد کپی‌شدهٔ جدید خوانده می‌شود (G1)',
  dC.delivery.dueISO === '۱۴۰۵/۱۰/۰۵');

T('C8 تایم‌لاین بایگانی = originTimeline + timeline (جدیدترین اول)',
  dC.timeline.length === 2 && dC.timeline[0].tx === 'مختومه شد');

const PURGED = Object.assign({}, PRJ_ARCHIVE, { archivePurged: true, docs: [], docSnap: {} });
const envC2 = mkEnv({ store: Object.assign({}, STORE_ARCH, { ptf_crm_projects: [PURGED] }), caseState: CASE_STATE });
const dC2 = envC2.sfCaseStatusData('ARC-INQ-77');
T('C9 پروندهٔ حذف‌قطعیت‌شده پرچم purged می‌گیرد (بنر صریح در سند)',
  dC2.flags.purged === true && dC2.docs.snapMisc.length === 0);

/* ─────────────── D) حریم نقش فروش ─────────────── */
console.log('');
console.log('══ D) حریم نقش‌ها ──');
const envD = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE, role: 'sales', buyPrice: false, supInvoices: [{ no: 'PI-11', amount: 7000, cur: 'IRR' }] });
const dD = envD.sfCaseStatusData('DEAL-100');

T('D1 نقش فروش: خرید/تامین‌کننده و سود خالی می‌شود، پرچم نمایش نمی‌آید',
  dD.purchases.length === 0 && dD.supplierInvoices.length === 0 && dD.profit === null && dD.perms.buyPrice === false);

T('D2 پیش‌فاکتور و اسناد برای نقش فروش همچنان کامل است (فرم تجاری)',
  dD.proforma.total === 1500 && dD.docs.groups.req.length === 1);

/* ─────────────── E) خروجی چاپ ─────────────── */
console.log('');
console.log('══ E) خروجی چاپ ──');
const envE = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE, supInvoices: [{ no: 'PI-11', amount: 7000, cur: 'IRR', invDate: '۱۴۰۵/۰۸/۲۰' }] });
const retE = envE.sfCaseStatusPrint('DEAL-100');
const HTML_E = (envE.windowOpenCapture && envE.windowOpenCapture._html) || '';

T('E1 چاپ یک سند کامل تولید می‌کند و داده را برمی‌گرداند',
  !!retE && HTML_E.length > 3000);

T('E2 سربرگ شرکت + عنوان سند + شمارهٔ پرونده در سند',
  /Pishro Tajhiz Fartak/.test(HTML_E) && /CASE STATUS REPORT/.test(HTML_E) && /DEAL-100/.test(HTML_E));

T('E3 هر دو وجه خواسته‌شده: صفحهٔ خلاصه + جزئیات کامل با شکست صفحه',
  /خلاصهٔ وضعیت/.test(HTML_E) && /class="pgbrk"/.test(HTML_E) && /جزئیات|اسناد و مکاتبات/.test(HTML_E));

T('E4 بخش‌های ۱ تا ۹ سند موجودند',
  ['هویت پرونده', 'پیش‌فاکتور', 'تامین، قیمت خرید', 'سایر هزینه‌ها', 'ارسال، تحویل', 'فاکتور فروش و وصولی', 'سود و زیان', 'اسناد و مکاتبات', 'تاریخچهٔ رویدادها']
    .every((t) => HTML_E.indexOf(t) > -1));

T('E5 مبلغ پیش‌فاکتور به یورو و مبلغ فاکتور/وصولی به ریال چاپ می‌شود',
  /1,500 EUR/.test(HTML_E) && /1,100 IRR/.test(HTML_E) && /900 IRR/.test(HTML_E));

T('E6 شمارهٔ فاکتور فروش و فاکتور خرید تامین‌کننده هر دو در سند',
  /INV-7/.test(HTML_E) && /PI-11/.test(HTML_E));

T('E7 سه کادر امضا با نقش‌های خواسته‌شده',
  /class="sig"/.test(HTML_E) && /رئیس هیئت‌مدیره/.test(HTML_E) && /مدیرعامل/.test(HTML_E) && /مدیر بازرگانی/.test(HTML_E));

T('E8 نام فایل PDF از عنوان سند ساخته می‌شود (CASE-STATUS-…)',
  /<title>CASE-STATUS-DEAL-100/.test(HTML_E));

const envE2 = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE, role: 'sales', buyPrice: false });
envE2.sfCaseStatusPrint('DEAL-100');
const HTML_SALES = (envE2.windowOpenCapture && envE2.windowOpenCapture._html) || '';
T('E9 نقش فروش: در سند نه قیمت خرید هست نه سود، ولی هشدار حریم هست',
  HTML_SALES.indexOf('تامین‌کننده نمونه') === -1 && HTML_SALES.indexOf('1,200 IRR') === -1 &&
  /قیمت خرید، تامین‌کننده و سود برای نقش شما نمایش داده نمی‌شود/.test(HTML_SALES));

const envE3 = mkEnv({ store: STORE_ARCH, caseState: CASE_STATE });
envE3.sfCaseStatusPrint('ARC-INQ-77');
const HTML_ARCH = (envE3.windowOpenCapture && envE3.windowOpenCapture._html) || '';
T('E10 سند بایگانی با همان قالب و بدون خطای داده چاپ می‌شود',
  HTML_ARCH.length > 3000 && /ARC-INQ-77/.test(HTML_ARCH) && /گارانتی\/خدمات پس از تحویل/.test(HTML_ARCH));

/* ─────────────── F) گیت حذف قطعی ─────────────── */
console.log('');
console.log('══ F) گیت حذف قطعی ──');
const envF = mkEnv({ store: STORE_ARCH, caseState: CASE_STATE, dom: { arcPurgeStatus: { checked: false } } });
const gateHtml = envF.ptfCaseStatusPurgeGateHtml('ARC-INQ-77');
T('F1 گام ۰ با دکمهٔ چاپ سند در دیالوگ حذف قطعی درج می‌شود',
  /گام ۰/.test(gateHtml) && /sfCaseStatusPrint\('ARC-INQ-77'\)/.test(gateHtml) && /arcPurgeStatus/.test(gateHtml));

T('F2 بدون تایید گام ۰، گیت بسته است', envF.ptfCaseStatusPurgeGateOk() === false);
envF.document.getElementById = () => ({ checked: true });
T('F3 با تایید گام ۰، گیت باز می‌شود', envF.ptfCaseStatusPurgeGateOk() === true);

const DEFERRED = [];
/* ─────────────── G) مبلغ پیش‌فاکتور صفر نمی‌شود ─────────────── */
console.log('');
console.log('══ G) مبلغ پیش‌فاکتور (رفع «صفر») ──');

function dealWithSnap(snap, extra) {
  return Object.assign({}, DEAL, { awardDocs: [{ kind: 'CO', no: 'CO-900', rev: 2, role: 'commercial', t: '۱۴۰۵/۰۸/۱۲', snap }] }, extra || {});
}

/* G1 — سند بدون اقلام قیمت‌دار ولی با «جمع کل» صریح (علت اصلی صفر شدن) */
const snapDocTotal = { no: 'CO-900', rev: 2, currency: 'IRR', grandTotal: 2500000000, items: [{ name: 'لوله', qty: 10, unit: 'M' }] };
const envG1 = mkEnv({ store: Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [dealWithSnap(snapDocTotal)], ptf_crm_offers: [] }), caseState: CASE_STATE });
const dG1 = envG1.sfCaseStatusData('DEAL-100');
T('G1 سند با «جمع کل» صریح و بدون قیمت ردیف: مبلغ صفر نمی‌شود',
  !!dG1.proforma && dG1.proforma.total === 2500000000 && dG1.proforma.amountSource === 'doc' && dG1.proforma.amountMissing === false);

/* G2 — اعداد قالبی رشته‌ای («1,250» و 「۲」) در سند ذخیره شده‌اند */
const snapStr = { no: 'CO-900', rev: 2, currency: 'IRR', items: [{ name: 'شیر', qty: '۲', unit: 'NO', price: '1,250' }] };
const envG2 = mkEnv({ store: Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [dealWithSnap(snapStr)], ptf_crm_offers: [] }), caseState: CASE_STATE });
const dG2 = envG2.sfCaseStatusData('DEAL-100');
T('G2 اعداد رشته‌ای/فارسی/کاما‌دار درست خوانده می‌شوند (۲ × 1,250 = 2,500)',
  !!dG2.proforma && dG2.proforma.sum === 2500 && dG2.proforma.total === 2500);

/* G3 — سند هیچ مبلغی ندارد: به‌جای «۰»، «ثبت نشده» چاپ می‌شود */
const snapEmpty = { no: 'CO-900', rev: 2, currency: 'IRR', items: [{ name: 'قلم بدون قیمت', qty: 3 }] };
const envG3 = mkEnv({ store: Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [dealWithSnap(snapEmpty)], ptf_crm_offers: [] }), caseState: CASE_STATE });
const dG3 = envG3.sfCaseStatusData('DEAL-100');
T('G3 سند بدون مبلغ: پرچم amountMissing و پیام صریح (نه عدد صفر)',
  dG3.proforma.amountMissing === true && dG3.proforma.total === 0);

const envG3b = mkEnv({ store: Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [dealWithSnap(snapEmpty)], ptf_crm_offers: [] }), caseState: CASE_STATE });
envG3b.sfCaseStatusPrint('DEAL-100', { fxResolved: true });
const HTML_G3 = (envG3b.windowOpenCapture && envG3b.windowOpenCapture._html) || '';
const iG3 = HTML_G3.indexOf('مبلغ پیش‌فاکتور</span>');
const cellG3 = iG3 > -1 ? HTML_G3.slice(iG3, iG3 + 400) : '';
T('G3b در سند چاپی «مبلغ در سند ثبت نشده است» می‌آید، نه «0 IRR»',
  /مبلغ در سند ثبت نشده است/.test(cellG3) && !/<b>0 IRR<\/b>/.test(cellG3));

/* G4 — سند قطعی بدون مبلغ ولی پیشنهاد زندهٔ برنده مبلغ دارد → از پیشنهاد زنده */
const envG4 = mkEnv({
  store: Object.assign({}, STORE_ACTIVE, {
    ptf_crm_deals: [dealWithSnap(snapEmpty)],
    ptf_crm_offers: [{ no: 'CO-900', kind: 'CO', inqNo: 'INQ-77', currency: 'IRR', items: [{ name: 'زنده', qty: 2, price: 750 }] }]
  }), caseState: CASE_STATE
});
const dG4 = envG4.sfCaseStatusData('DEAL-100');
T('G4 اگر سند قطعی مبلغ ندارد، مبلغ پیشنهاد زنده با یادداشت شفاف استفاده می‌شود',
  !!dG4.proforma && dG4.proforma.total === 1500 && dG4.proforma.amountFallback === true && /سند قطعی برد مبلغ/.test(dG4.proforma.amountNote || ''));

/* G5 — اقلام با کلیدهای جایگزین (q/unitPrice) و ردیف با total ذخیره‌شده */
const snapAlt = { no: 'CO-900', rev: 1, currency: 'IRR', items: [{ name: 'الف', q: 2, unitPrice: 300 }, { name: 'ب', qty: 1, total: 900 }] };
const envG5 = mkEnv({ store: Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [dealWithSnap(snapAlt)], ptf_crm_offers: [] }), caseState: CASE_STATE });
const dG5 = envG5.sfCaseStatusData('DEAL-100');
T('G5 کلیدهای جایگزین ردیف (q / unitPrice / total) هم پشتیبانی می‌شوند',
  dG5.proforma.sum === 1500 && dG5.proforma.items.length === 2);

/* ─────────────── H) تسعیر ارزی در زمان ساخت فرم ─────────────── */
console.log('');
console.log('══ H) نرخ ارز زمان ساخت فرم (آزاد / آیس / کاربر) ──');

/* H1 — سند ارزی بدون نرخ ثبت‌شده: نیاز به نرخ «آیس» اعلام می‌شود (نه نرخ ساختگی) */
const envH1 = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE });
const dH1 = envH1.sfCaseStatusData('DEAL-100');
T('H1 سند ارزی توافقی: نیاز نرخ آیس اعلام می‌شود و عددی از خودش نمی‌سازد',
  dH1.proforma.cur === 'EUR' && dH1.proforma.fxNeeds && dH1.proforma.fxNeeds.want === 'ice' &&
  dH1.proforma.fxMissing === true && dH1.proforma.rialEquivalent === null && dH1.fxNeeds.length === 1);

/* H2 — نرخ آیس در همان نشست موجود است → معادل ریالی در داده و در سند */
const dH2 = envH1.sfCaseStatusData('DEAL-100', { fx: { EUR: { rate: 1150000, basis: 'ice', label: 'نرخ توافقی (آیس)', src: 'ice.ir', t: '۱۴۰۵/۰۹/۱۶ ۱۰:۰۰' } } });
T('H2 با نرخ آیس: معادل ریالی = مبلغ سند × نرخ (۱٬۵۰۰ × ۱٬۱۵۰٬۰۰۰)',
  dH2.proforma.rialEquivalent === 1725000000 && dH2.proforma.fxMissing === false && dH2.proforma.fxRateBasis.basis === 'ice');

const envH2 = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE });
envH2.sfCaseStatusPrint('DEAL-100');
const HTML_H2 = (envH2.windowOpenCapture && envH2.windowOpenCapture._html) || '';
T('H3 چاپ، نرخ را خودکار از کش آیس می‌گیرد و سند معادل ریالی + منبع را نشان می‌دهد',
  /1,725,000,000 IRR/.test(HTML_H2) && /نرخ توافقی \(آیس\)/.test(HTML_H2) && /ice\.ir/.test(HTML_H2));

/* H4 — سند با مبنای «آزاد» → نرخ آزاد همان لحظه */
const snapFree = Object.assign({}, DEAL.awardDocs[0].snap, { fxBasis: 'free' });
const envH4 = mkEnv({
  store: Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [dealWithSnap(snapFree)] }),
  caseState: CASE_STATE
});
const dH4 = envH4.sfCaseStatusData('DEAL-100');
T('H4 سند با مبنای آزاد: نرخ خواسته‌شده «free» است (نه آیس)',
  dH4.proforma.fxNeeds && dH4.proforma.fxNeeds.want === 'free');
envH4.sfCaseStatusPrint('DEAL-100');
const HTML_H4 = (envH4.windowOpenCapture && envH4.windowOpenCapture._html) || '';
T('H5 نرخ آزاد (۱٬۰۵۰٬۰۰۰) اعمال و با برچسب «نرخ آزاد روز» چاپ می‌شود',
  /1,575,000,000 IRR/.test(HTML_H4) && /نرخ آزاد روز/.test(HTML_H4));

/* H6 — آیس در دسترس نیست و کاربر نرخ نمی‌دهد → فرم ساخته نمی‌شود */
const envH6 = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE, fxIce: null, iceDown: true, fxFree: null, promptValue: null });
const retH6 = envH6.sfCaseStatusPrint('DEAL-100');
DEFERRED.push(() => {
  const h6 = (envH6.windowOpenCapture && envH6.windowOpenCapture._html) || '';
  T('H6 بدون نرخ (آیس قطع + انصراف کاربر) فرم ساخته نمی‌شود و پیام صریح می‌دهد',
    !/CASE STATUS REPORT/.test(h6) && /نرخ ارز فرم مشخص نشد/.test(envH6.alertMessages.join(' | ')) && !!retH6);
});

/* H7 — آیس قطع است ولی کاربر نرخ روز را وارد می‌کند → فرم با «نرخ ورودی کاربر» */
const envH7 = mkEnv({ store: STORE_ACTIVE, caseState: CASE_STATE, fxIce: null, iceDown: true, fxFree: null, promptValue: '1,200,000' });
envH7.sfCaseStatusPrint('DEAL-100');
DEFERRED.push(() => {
  const HTML_H7 = (envH7.windowOpenCapture && envH7.windowOpenCapture._html) || '';
  T('H7 نرخ پرسیده‌شده از کاربر اعمال می‌شود (۱٬۵۰۰ × ۱٬۲۰۰٬۰۰۰) و منبع «کاربر» در سند است',
    /1,800,000,000 IRR/.test(HTML_H7) && /نرخ ورودی کاربر/.test(HTML_H7));
});

/* H8 — نرخ ثبت‌شده در سند فقط اطلاع‌رسانی است و مبنای چاپ نرخ روز می‌ماند */
const snapRec = Object.assign({}, DEAL.awardDocs[0].snap, { fxBasis: 'agreed', fxRateRef: 900000 });
const envH8 = mkEnv({ store: Object.assign({}, STORE_ACTIVE, { ptf_crm_deals: [dealWithSnap(snapRec)] }), caseState: CASE_STATE });
envH8.sfCaseStatusPrint('DEAL-100');
const HTML_H8 = (envH8.windowOpenCapture && envH8.windowOpenCapture._html) || '';
T('H8 نرخ قدیمی سند مبنای چاپ نیست؛ نرخ روز آیس اعمال و نرخ سند ذکر می‌شود',
  /1,725,000,000 IRR/.test(HTML_H8) && /نرخ ثبت‌شدهٔ سند: 900,000/.test(HTML_H8));

/* H9 — قرارداد ایستای endpoint آیس */
const ICESRC = read('api/ice-rate.php');
T('H9 endpoint آیس: کش ۳۰دقیقه‌ای، تایم‌اوت، شکست صریح و راهنمای پرسش از کاربر',
  /ice-cache\.json/.test(ICESRC) && /\$TTL\s*=\s*1800/.test(ICESRC) &&
  /CURLOPT_TIMEOUT/.test(ICESRC) && /'ok' => false/.test(ICESRC) && /hint/.test(ICESRC));

T('H10 ماژول هیچ نرخ حدسی نمی‌سازد: بدون منبع، rialEquivalent خالی می‌ماند',
  dH1.proforma.rialEquivalent === null && /fxNeeds/.test(CS) && /askUserRate/.test(CS));

/* ─────────────── جمع‌بندی (پس از تکمیل مسیرهای async نرخ ارز) ─────────────── */
function summary() {
  console.log('');
  console.log('══ نتیجه: ' + pass + ' PASS / ' + fail + ' FAIL ══');
  if (fail) { console.log('❌ تستر ۷۲۸ قرمز است'); process.exit(1); }
  console.log('✅ tester728 — همهٔ چک‌ها سبز (CASE-STATUS-PDF)');
}
Promise.resolve()
  .then(() => new Promise((r) => setTimeout(r, 0)))
  .then(() => { DEFERRED.forEach((fn) => { try { fn(); } catch (e) { T('DEFERRED-CRASH', false, e && e.message); } }); summary(); })
  .catch((e) => { console.log('ERR', e && e.message); summary(); });
