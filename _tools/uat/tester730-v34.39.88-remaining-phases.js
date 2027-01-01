#!/usr/bin/env node
'use strict';
/* tester730 — v34.39.89
   Acceptanceهای فازهای باقی‌مانده: state رابط، قفل تب مالی، مختلط‌ارزی
   گزارش پرونده و قرارداد امنیتی ثبت پیشنهاد. رفتار توابع واقعی در VM اجرا می‌شود. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
function T(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 500) : '')); }
}
function between(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a < 0 ? 0 : a);
  if (a < 0 || b < 0) throw new Error('section not found: ' + start);
  return src.slice(a, b);
}
const VERSION = JSON.parse(read('VERSION.json'));
T('CRM release هواخوان است', VERSION.crm_version === 'v34.39.89' && VERSION.site_public_version === 'v34.39.14');

/* ---------- ۱) state سرنخ‌ها: جستجو، نما و مرحله پس از بازسازی DOM ---------- */
const leadsSrc = read('crm/leads.js');
const leadCode = between(leadsSrc, 'var LEAD_STAGES = [', 'function leadBoardCardHtml') + '\n' +
  between(leadsSrc, 'function renderLeads() {', 'window.ptfLeadSelectStage = function') + '\n' +
  between(leadsSrc, 'window.ptfLeadSelectStage = function', 'window.ptfLeadStageKeydown = function');
const leadEls = {
  ldWrap: { innerHTML: '' },
  ldSrch: { value: '' },
  ldView: { value: 'kanban' }
};
let leadWrites = 0;
const leadSb = {
  console,
  document: { getElementById: (id) => leadEls[id] || null, querySelector: () => null },
  getData: (k) => k === 'ptf_crm_leads' ? [
    { cd: 'L1', co: 'شرکت نمونه', person: 'علی', stage: 'new' },
    { cd: 'L2', co: 'شرکت دیگر', person: 'رضا', stage: 'won' }
  ] : [],
  setData: () => { leadWrites++; },
  escP: (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  ptfOnClickArg: (v) => String(v || '').replace(/'/g, "\\'"),
  updateLeadBadge: () => {},
  leadKanbanHtml: (rows) => '<div data-view="kanban">' + rows.length + '</div>',
  renderLeadsTable: (el, rows) => { el.innerHTML = '<table data-view="table">' + rows.length + '</table>'; },
  requestAnimationFrame: (fn) => fn()
};
leadSb.window = leadSb;
vm.createContext(leadSb);
vm.runInContext(leadCode, leadSb, { filename: 'crm/leads.js#state' });
leadEls.ldSrch.value = 'نمونه';
leadEls.ldView.value = 'table';
leadSb.renderLeads();
T('search و view در state جلسه ثبت می‌شوند', leadSb._ptfLeadsUiState.q === 'نمونه' && leadSb._ptfLeadsUiState.view === 'table');
T('فیلتر جستجو واقعاً روی رکوردها اعمال می‌شود', leadEls.ldWrap.innerHTML.indexOf('data-view="table"') > -1 && leadEls.ldWrap.innerHTML.indexOf('>1</table>') > -1);
const rebuiltLeadHtml = leadSb.buildLeads();
T('بازسازی پنل مقدار جستجو و نمای جدول را حفظ می‌کند', rebuiltLeadHtml.indexOf('value="نمونه"') > -1 && /value="table" selected/.test(rebuiltLeadHtml));
leadEls.ldSrch = null; leadEls.ldView = null;
const rebuiltWithoutDom = leadSb.buildLeads();
T('حتی بدون DOM قبلی state از بین نمی‌رود', rebuiltWithoutDom.indexOf('value="نمونه"') > -1 && /value="table" selected/.test(rebuiltWithoutDom));
leadSb.ptfLeadSelectStage('nego');
T('مرحلهٔ فعال سرنخ در state جلسه حفظ می‌شود', leadSb.LEAD_MOBILE_STAGE === 'nego' && leadSb._ptfLeadsUiState.stage === 'nego');
T('state رابط هیچ write داده‌ای نمی‌سازد', leadWrites === 0);

/* ---------- ۲) state accordion تنظیمات و capture واقعی ---------- */
const settingsSrc = read('crm/settings-accordion.js');
const settingsStateCode = between(settingsSrc, '  function settingsUiState() {', '  function captureOpenSection') + '\n' +
  between(settingsSrc, '  function captureOpenSection', '  window.ptfSettingsUiState = settingsUiState;');
const settingsSb = { console }; settingsSb.window = settingsSb;
vm.createContext(settingsSb);
vm.runInContext(settingsStateCode + '\nthis.getSettingsState = settingsUiState; this.captureSettings = captureOpenSection;', settingsSb);
const openRow = { getAttribute: () => 'پروفایل و هویت' };
const settingsRoot = {
  getAttribute: () => '1',
  querySelector: (sel) => sel === '.ptf-set-row' ? {} : (sel === '.ptf-set-row[open]' ? openRow : null)
};
settingsSb.captureSettings(settingsRoot);
T('بخش باز accordion قبل از بازسازی capture می‌شود', settingsSb.getSettingsState().openTitle === 'پروفایل و هویت');
T('بازسازی accordion از همان state استفاده می‌کند', settingsSrc.indexOf('det.open = settingsUiState().openTitle === title') > -1 && settingsSrc.indexOf('captureOpenSection(root)') > -1);

/* ---------- ۳) هاب مالی: تب معتبر، refresh و reset ورود ---------- */
const financeSrc = read('crm/financehub.js');
const financeSb = {
  console,
  curRole: () => 'admin',
  document: {
    createElement: () => ({ style: {} }),
    head: { appendChild: () => {} },
    getElementById: () => null,
    querySelectorAll: () => []
  },
  setInterval: () => 0,
  clearInterval: () => {},
  buildPetty: () => '',
  renderPetty: () => {}
};
financeSb.window = financeSb;
vm.createContext(financeSb);
vm.runInContext(financeSrc, financeSb, { filename: 'crm/financehub.js' });
T('شناسهٔ نامعتبر تب مالی رد می‌شود', financeSb.finHubSet('not-a-tab') === false && financeSb._finHubTab !== 'not-a-tab');
T('تب معتبر هاب مالی فعال می‌شود', financeSb.finHubSet('ledger') === true && financeSb._finHubTab === 'ledger');
financeSb._ptfFinHubOn = true; /* نوار هاب در DOM مصنوعی رندر نشده است */
T('دروازهٔ lazy با همان تب فعال هم‌خوان است', financeSb.ptfFinHubLazyGate('ledger') === false && financeSb.ptfFinHubLazyGate('petty') === true);

const pettySrc = read('crm/petty.js');
const routingCode = between(pettySrc, '  var _go = window.goPanel;', '\n})();');
let historyPushes = 0;
const routeSb = {
  console,
  window: null,
  goPanel: () => {},
  document: {
    querySelectorAll: () => [],
    getElementById: (id) => id === 'panels' ? { innerHTML: '' } : { textContent: '' }
  },
  history: { pushState: () => { historyPushes++; } },
  scrollTo: () => {},
  buildPetty: () => '<div>hub</div>',
  renderPetty: () => {}
};
routeSb.window = routeSb;
vm.createContext(routeSb);
vm.runInContext(routingCode, routeSb, { filename: 'crm/petty.js#routing' });
routeSb._finHubTab = 'ledger';
routeSb._ptfNavIsRefresh = true;
routeSb.goPanel('petty');
T('refresh داده/sync تب فعال مالی را reset نمی‌کند', routeSb._finHubTab === 'ledger' && historyPushes === 0);
routeSb._ptfNavIsRefresh = false;
routeSb.goPanel('petty');
T('ورود عادی به هاب مالی به تب petty برمی‌گردد', routeSb._finHubTab === 'petty' && historyPushes === 1);

/* ---------- ۴) گزارش پرونده: معادل ریالی و هشدار نرخ ناقص ---------- */
const caseSrc = read('crm/case-status.js');
function caseEnv(store, snapExtra, supplierInvoices, fxRates) {
  const deal = {
    cd: 'D-FX', inqNo: 'INQ-FX', buyerCo: 'کارفرمای ارزی', wonOffer: 'CO-FX', wonAt: '۱۴۰۵/۰۹/۰۱',
    costEvents: [{ cd: 'C1', cat: 'shipping', amt: 100 }],
    awardDocs: [{ kind: 'CO', no: 'CO-FX', role: 'commercial', snap: Object.assign({
      no: 'CO-FX', currency: 'EUR', items: [{ name: 'قلم', qty: 2, price: 100 }], freight: 0
    }, snapExtra || {}) }]
  };
  const data = Object.assign({ ptf_crm_deals: [deal], ptf_crm_projects: [], ptf_crm_offers: [], ptf_crm_buycmp: [], ptf_crm_rfqs: [], ptf_crm_rfqsmart: [] }, store || {});
  const sb = {
    console,
    document: { getElementById: () => null },
    getData: (k) => data[k] || [],
    escP: (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    faDate: () => '۱۴۰۵/۰۹/۰۱', faDateTime: () => '۱۴۰۵/۰۹/۰۱ ۱۰:۰۰',
    curSession: () => ({ name: 'تست' }), curRole: () => 'admin', roleDef: () => ({ buyPrice: true, finance: true }),
    audit: () => {}, ptfOnClickArg: (v) => String(v || ''),
    PTF: { ar: { caseState: () => ({ billed: 0, returned: 0, paid: 0, open: 0, received: 0, allocated: 0, credit: 0, net: 0, receipts: [], invoices: [] }) } },
    ptfProjectProfitIRR: () => ({ sellIrr: 1000, buyIrr: 500, profit: 500, pct: 50, warnings: [] }),
    prjSupplierInvoices: () => supplierInvoices || [], prjDeliveryPct: () => 0, prjAllCosts: () => [], ptfDealVisibleCosts: (d) => d.costEvents || [],
    ptfFreightAmt: (o) => (o && o.freight) || 0,
    ptfSalesFileOffers: () => [], sfStageOf: () => 1, sfStageLabel: () => 'باز',
    PRJ_FOLDERS: [], SELLER_INFO: { logo: '', company: 'PTF', address: '', tel: '', email: '' },
    ptfPdfFileName: (parts) => parts.join('-'), windowOpenCapture: null,
    _ptfFxLive: { rates: { eur_free: 999999 } },
    /* v34.39.89: تسعیر با نرخ «زمان ساخت فرم» (آیس/آزاد/کاربر) */
    Promise,
    sessionStorage: { getItem: () => null, setItem: () => { } },
    prompt: () => null,
    alertMessages: [],
    _ptfIceLive: fxRates ? { ok: true, rates: fxRates, t: '۱۴۰۵/۰۹/۰۱ ۱۰:۰۰', src: 'ice.ir' } : null
  };
  sb.alert = (m) => { sb.alertMessages.push(String(m)); };
  sb.window = sb;
  sb.open = function () {
    const doc = { _html: '', write(s) { this._html += s; }, close() {} };
    sb.windowOpenCapture = doc;
    return { document: doc, focus() {}, print() {} };
  };
  vm.createContext(sb);
  vm.runInContext(caseSrc, sb, { filename: 'crm/case-status.js#fx' });
  return sb;
}
const fxStore = {
  ptf_crm_buycmp: [{ inqNo: 'INQ-FX', items: [{ nm: 'A' }, { nm: 'B' }, { nm: 'C' }], purchases: [
    { idx: 0, qty: 2, price: 100, cur: 'IRR', sup: 'ریالی' },
    { idx: 1, qty: 3, price: 1000, cur: 'IRR', srcCur: 'USD', priceFx: 50, rate: 20, sup: 'دلاری' },
    { idx: 2, qty: 1, price: 500, cur: 'EUR', sup: 'بدون‌نرخ' }
  ] }]
};
const fxEnv = caseEnv(fxStore, { fxRateRef: 100 });
const fxData = fxEnv.sfCaseStatusData('D-FX');
T('پیش‌فاکتور ارزی با نرخ «زمان ساخت فرم» تسعیر می‌شود (نرخ سند فقط اطلاع‌رسانی)',
  fxData.proforma.rialEquivalent === null && !!fxData.proforma.fxNeeds && fxData.proforma.fxNeeds.want === 'ice' &&
  !!fxData.proforma.recordedFx && fxData.proforma.recordedFx.rate === 100);
T('خرید ارزی مبلغ سند و معادل ریالی جدا نگه می‌دارد', fxData.purchases[1].cur === 'USD' && fxData.purchases[1].total === 150 && fxData.purchases[1].irrTotal === 3000);
T('خرید ارزی بدون نرخ پرچم ناقص می‌گیرد', fxData.purchases[2].fxMissing === true && fxData.purchases[2].irrTotal === null && fxData.flags.fxMissing === true);
const fxPrintEnv = caseEnv(fxStore, { fxRateRef: 100 }, undefined, { EUR: 120, USD: 120 });
fxPrintEnv.sfCaseStatusPrint('D-FX');
const fxHtml = fxPrintEnv.windowOpenCapture._html;
T('چاپ گزارش هر دو مبلغ ارزی و معادل ریالی را نشان می‌دهد', fxHtml.indexOf('200 EUR') > -1 && fxHtml.indexOf('24,000 IRR') > -1 && fxHtml.indexOf('150 USD') > -1 && fxHtml.indexOf('500 EUR') > -1);
T('جمع مختلط بدون احتساب مبلغ بی‌نرخ انجام نمی‌شود', fxHtml.indexOf('3,200 IRR') > -1 && fxHtml.indexOf('قطعی موجود؛ نه کل خرید') > -1 && fxHtml.indexOf('نرخ تسعیر قطعی ثبت نشده است') > -1);
const missingEnv = caseEnv(fxStore, {});
const missingData = missingEnv.sfCaseStatusData('D-FX');
missingEnv.sfCaseStatusPrint('D-FX');
const missingHtml = missingEnv.windowOpenCapture._html;
T('بدون نرخ، معادل ساختگی ساخته نمی‌شود و فرم تا دریافت نرخ ساخته نمی‌شود',
  missingData.proforma.fxMissing === true && missingData.proforma.rialEquivalent === null &&
  missingHtml.indexOf('CASE STATUS REPORT') === -1 &&
  missingHtml.indexOf('999999') === -1);

/* ---------- سناریوهای قطعیِ نرخ و عدم دوبارشماری ---------- */
const companionStore = Object.assign({}, fxStore, {
  ptf_crm_offers: [{
    no: 'RIAL-FX', kind: 'CO', currency: 'IRR', rialOf: 'CO-FX', inqNo: 'INQ-FX',
    fxConvert: { from: 'CO-FX', cur: 'EUR', rate: 120, totalFx: 200, totalIrr: 24000 }
  }]
});
const companionEnv = caseEnv(companionStore, { fxRateRef: 100 });
const companionData = companionEnv.sfCaseStatusData('D-FX');
T('نرخ مستقل نسخهٔ ریالی همراه بر نرخ مرجع مبدأ مقدم است', companionData.proforma.fxRate === 120 && companionData.proforma.rialEquivalent === 24000 && companionData.proforma.fxRateBasis.documentNo === 'RIAL-FX');
companionEnv.sfCaseStatusPrint('D-FX');
const companionHtml = companionEnv.windowOpenCapture._html;
T('مبدأ نرخ در سند چاپی نام نسخهٔ ریالی را نشان می‌دهد', companionHtml.indexOf('مبدأ نرخ') > -1 && companionHtml.indexOf('RIAL-FX') > -1 && companionHtml.indexOf('120 IRR/EUR') > -1);

const noRateEnv = caseEnv(fxStore, { fxRateRef: 0, advance: { rate: 777 } });
const noRateData = noRateEnv.sfCaseStatusData('D-FX');
T('advance.rate به‌عنوان نرخ تبدیل کل پیش‌فاکتور استفاده نمی‌شود', noRateData.proforma.fxMissing === true && noRateData.proforma.rialEquivalent === null);
noRateEnv.sfCaseStatusPrint('D-FX');
const noRateHtml = noRateEnv.windowOpenCapture._html || '';
T('بدون نرخ قطعی معادل ریالی ساختگی چاپ نمی‌شود و فرم ساخته نمی‌شود',
  noRateData.proforma.rialEquivalent === null && noRateHtml.indexOf('155,400 IRR') === -1 && noRateHtml.indexOf('CASE STATUS REPORT') === -1);

const canonicalMissingStore = Object.assign({}, fxStore, {
  ptf_crm_buycmp: [{ inqNo: 'INQ-FX', items: [{ nm: 'A' }, { nm: 'B' }], purchases: [
    { idx: 0, qty: 2, price: 100, cur: 'IRR', sup: 'ریالی' },
    { idx: 1, qty: 3, price: 1000, cur: 'IRR', srcCur: 'USD', priceFx: 50, rate: 0, sup: 'دلاری' }
  ] }]
});
const canonicalMissingEnv = caseEnv(canonicalMissingStore, { fxRateRef: 100 }, undefined, { EUR: 120 });
const canonicalMissingData = canonicalMissingEnv.sfCaseStatusData('D-FX');
T('خرید canonical بدون نرخ، معادل ریالی ذخیره‌شده را قطعی نمی‌کند', canonicalMissingData.purchases[1].sourceTotal === 150 && canonicalMissingData.purchases[1].irrTotal === null && canonicalMissingData.purchases[1].fxMissing === true);
canonicalMissingEnv.sfCaseStatusPrint('D-FX');
const canonicalMissingHtml = canonicalMissingEnv.windowOpenCapture._html;
T('مبلغ ریالی خام خرید بی‌نرخ در جمع قطعی لحاظ نمی‌شود', canonicalMissingHtml.indexOf('150 USD') > -1 && canonicalMissingHtml.indexOf('3,000 IRR') === -1 && canonicalMissingHtml.indexOf('نه کل خرید') > -1);

const supplierMissingEnv = caseEnv(fxStore, { fxRateRef: 100 }, [{ no: 'PI-FX', amount: 500, cur: 'EUR', rate: 0, amountIrr: 60000 }]);
const supplierMissingData = supplierMissingEnv.sfCaseStatusData('D-FX');
T('فاکتور ارزی بدون نرخ، مبلغ amountIrr را به‌عنوان معادل قطعی نمی‌پذیرد',
  supplierMissingData.flags.fxMissing === true && supplierMissingData.proforma.rialEquivalent === null);
const supplierMissingEnv2 = caseEnv(fxStore, { fxRateRef: 100 }, [{ no: 'PI-FX', amount: 500, cur: 'EUR', rate: 0, amountIrr: 60000 }], { EUR: 120 });
supplierMissingEnv2.sfCaseStatusPrint('D-FX');
const supplierMissingHtml = supplierMissingEnv2.windowOpenCapture._html;
T('فاکتور بی‌نرخ هشدار می‌گیرد و معادل ساختگی ندارد', supplierMissingHtml.indexOf('60,000 IRR') === -1 && supplierMissingHtml.indexOf('نرخ تسعیر قطعی ثبت نشده') > -1);

const supplierValidEnv = caseEnv(fxStore, { fxRateRef: 100 }, [{ no: 'PI-FX', amount: 500, cur: 'EUR', rate: 120, amountIrr: 60000 }], { EUR: 120 });
supplierValidEnv.sfCaseStatusData('D-FX');
supplierValidEnv.sfCaseStatusPrint('D-FX');
const supplierValidHtml = supplierValidEnv.windowOpenCapture._html;
T('فاکتور ارزی با نرخ ثبت‌شده معادل و مبدأ نرخ را نشان می‌دهد', supplierValidHtml.indexOf('60,000 IRR') > -1 && supplierValidHtml.indexOf('PI-FX') > -1 && supplierValidHtml.indexOf('120 IRR/EUR') > -1);

const freightEnv = caseEnv(companionStore, { fxRateRef: 100, freight: 50 });
const freightData = freightEnv.sfCaseStatusData('D-FX');
T('حمل با همان نرخ قطعی جدا محاسبه می‌شود و در اقلام دوبارشماری نمی‌شود', freightData.proforma.rialEquivalentSum === 24000 && freightData.proforma.rialEquivalentFreight === 6000 && freightData.proforma.rialEquivalent === 30000);

const archivedLiveStore = Object.assign({}, fxStore, {
  ptf_crm_offers: [{ no: 'CO-FX', kind: 'CO', currency: 'EUR', inqNo: 'INQ-FX', fxRateRef: 555, items: [{ name: 'قلم', qty: 2, price: 100 }] }]
});
const archivedLiveEnv = caseEnv(archivedLiveStore, {});
const archivedLiveData = archivedLiveEnv.sfCaseStatusData('D-FX');
T('snapshot بایگانی از نرخ زندهٔ رکورد فعال استفاده نمی‌کند', archivedLiveData.proforma.fromSnapshot === true && archivedLiveData.proforma.fxMissing === true && archivedLiveData.proforma.rialEquivalent === null);

console.log('\n=== tester730: ' + pass + ' PASS / ' + fail + ' FAIL ===');
process.exit(fail ? 1 : 0);
