#!/usr/bin/env node
'use strict';
/* ══════════════════════════════════════════════════════════════════════════
   tester728 — v34.39.86 · CASE-STATUS-PDF (فرم وضعیت پرونده)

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
  /<script defer src="case-status\.js\?v=34\.39\.86"><\/script>/.test(INDEX) &&
  VERSION.crm_version === 'v34.39.86');

T('A2 دکمهٔ فرم در کشوی پروندهٔ فعال و در مودال بایگانی هست',
  /sfCaseStatusPrint\(\\'' \+ ptfOnClickArg\(r\.cd\)/.test(SF) &&
  /sfCaseStatusPrint\(\\'' \+ ptfOnClickArg\(no\)/.test(PRJ));

T('A3 API عمومی: داده، چاپ، پیش‌نمایش (یک منبع برای هر دو پنل)',
  /window\.sfCaseStatusData = dataOf;/.test(CS) &&
  /window\.sfCaseStatusPrint = function \(ref, opts\)/.test(CS) &&
  /window\.sfCaseStatusPreview = function \(ref\)/.test(CS));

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
    window: null,
    windowOpenCapture: null
  };
  sb.window = sb;
  sb.open = function () {
    const doc = { _html: '', write(s) { this._html += s; }, close() { } };
    sb.windowOpenCapture = doc;
    return { document: doc, focus() { }, print() { } };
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

/* ─────────────── جمع‌بندی ─────────────── */
console.log('');
console.log('══ نتیجه: ' + pass + ' PASS / ' + fail + ' FAIL ══');
if (fail) { console.log('❌ تستر ۷۲۸ قرمز است'); process.exit(1); }
console.log('✅ tester728 — همهٔ چک‌ها سبز (CASE-STATUS-PDF)');
