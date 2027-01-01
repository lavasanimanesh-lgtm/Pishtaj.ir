/* tester729 — v34.39.88 (RFQ-DIRECT-OFFER)
   اجرای واقعی renderRfq و offerFromRfq در vm؛ دکمهٔ مستقیم باید همان فرم و
   ذخیرهٔ موجود پیشنهاد را باز کند، نه یک مسیر وضعیت/ذخیرهٔ موازی بسازد. */
require('./harness');
var fs = require('fs'), path = require('path'), vm = require('vm');
var BASE = path.resolve(__dirname, '../../crm');
var bridge = fs.readFileSync(path.join(BASE, 'bridge.js'), 'utf8');
var styles = fs.readFileSync(path.join(BASE, 'crm-styles.css'), 'utf8');
var offersSource = fs.readFileSync(path.join(BASE, 'offers.js'), 'utf8');
var domainSource = fs.readFileSync(path.join(BASE, 'sales-domain-v2.js'), 'utf8');
var serverSource = fs.readFileSync(path.join(BASE, '../api/sales-domain.php'), 'utf8');

function section(start, end) {
  var a = bridge.indexOf(start), b = bridge.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('bridge section not found: ' + start);
  return bridge.slice(a, b);
}
var helpersCode = section('  window.ptfRfqCanCreateOffer = function () {', '  window.renderRfq = function () {');
var renderCode = section('  window.renderRfq = function () {', '  /* ---- استعلام‌های سایت در انتظار تایید');
var offerCode = section('  window.offerFromRfq = function (cd, requestedKind) {', '  /* ============ US-139');

function fixture(canOffer, waiting) {
  var tb = { innerHTML: '' };
  var rfqs = [{ cd: 'RFQ-1', inqNo: 'INQ-1', co: 'پالایش تست', custCd: '', waiting: waiting === undefined ? 'TO' : waiting, st: 'st1' }];
  var customers = [{ cd: 'CUST-1', co: 'پالایش تست', coEn: '' }];
  var sandbox = {
    console: console,
    document: { getElementById: function (id) { return id === 'rTb' ? tb : null; } },
    getData: function (key) {
      if (key === 'ptf_crm_rfqs') return rfqs;
      if (key === 'ptf_crm_customers') return customers;
      if (key === 'ptf_crm_offers' || key === 'ptf_crm_projects' || key === 'ptf_crm_users') return [];
      return [];
    },
    setData: function () { sandbox._setDataCalls++; },
    _setDataCalls: 0,
    escP: global.escP,
    ptfOnClickArg: global.ptfOnClickArg,
    canPanel: function (id) { return canOffer && id === 'off'; },
    ptfSortState: { rfq: { key: 'dt', dir: 'desc' } },
    ptfSorted: function (key, rows) { return rows; },
    ptfRfqOfferInqSet: function () { return {}; },
    ptfRfqHasOffer: function () { return false; },
    rfqPaintOfferChips: function () {},
    ptfRfqApplyListFilter: function () {},
    updateStats: function () {},
    renderRfqPending: function () {},
    ptfRfqDueState: function () { return null; },
    ptfRfqAttachmentCount: function () { return 0; },
    ptfRfqAssigneeLabel: function () { return ''; },
    ptfRfqAssigneeHtml: function () { return ''; },
    ptfRfqIsAssignedToMe: function () { return false; },
    ptfRfqCloseInfo: function () { return ''; },
    rfqWaitBadge: function () { return ''; },
    _offState: null,
    _offerNewKind: '',
    _offerNewOptions: null,
    _offerFormCalls: 0,
    _formState: null,
    _toasts: [],
    offerNew: function (kind, options) {
      sandbox._offerNewKind = kind;
      sandbox._offerNewOptions = options || null;
      sandbox._offState = { kind: kind, inqNo: '', buyerCo: '', buyerCd: '' };
      sandbox.window._offState = sandbox._offState;
    },
    offerForm: function () {
      sandbox._offerFormCalls++;
      sandbox._formState = JSON.parse(JSON.stringify(sandbox._offState || {}));
    },
    ptfSetOffState: function (state) {
      sandbox._offState = state;
      sandbox.window._offState = state;
    },
    ptfToast: function (message, kind) { sandbox._toasts.push({ message: message, kind: kind }); },
    alert: function (message) { sandbox._toasts.push({ message: message, kind: 'alert' }); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(helpersCode + '\n' + renderCode + '\n' + offerCode, sandbox);
  return { sandbox: sandbox, tb: tb, rfqs: rfqs };
}

SECTION('RFQ-DIRECT-OFFER: دکمهٔ TO/CO در ردیف و RBAC');
var allowed = fixture(true);
allowed.sandbox.renderRfq();
T('دو دکمهٔ صریح TO و CO در ستون عملیات ردیف رندر می‌شوند', allowed.tb.innerHTML.indexOf('data-offer-kind="TO"') > -1 && allowed.tb.innerHTML.indexOf('data-offer-kind="CO"') > -1);
T('هر دکمه نوع سند را صریح به offerFromRfq می‌فرستد', allowed.tb.innerHTML.indexOf("offerFromRfq('RFQ-1','TO')") > -1 && allowed.tb.innerHTML.indexOf("offerFromRfq('RFQ-1','CO')") > -1);
T('دکمه‌ها حتی بدون waiting نیز در دسترس‌اند', (function () { var x = fixture(true, ''); x.sandbox.renderRfq(); return x.tb.innerHTML.indexOf('data-offer-kind="CO"') > -1; })());
var denied = fixture(false);
denied.sandbox.renderRfq();
T('نقش بدون پنل off هیچ دکمهٔ صدور را نمی‌بیند', denied.tb.innerHTML.indexOf('data-rfq-action="offerFromRfq"') === -1);

SECTION('RFQ-DIRECT-OFFER: prefill با فرم موجود');
var result = allowed.sandbox.offerFromRfq('RFQ-1', 'TO');
T('مسیر مستقیم نتیجهٔ موفق می‌دهد', result && result.ok === true);
T('offerNew با نوع TO فراخوانی شد', allowed.sandbox._offerNewKind === 'TO');
T('فرم و autodraft عمومی برای پیش‌پر RFQ به تأخیر افتادند', allowed.sandbox._offerNewOptions && allowed.sandbox._offerNewOptions.deferForm === true && allowed.sandbox._offerNewOptions.deferDraft === true);
T('inqNo از کد درخواست پیش‌پر شد', allowed.sandbox._offState.inqNo === 'RFQ-1');
T('نام کارفرما پیش‌پر شد', allowed.sandbox._offState.buyerCo === 'پالایش تست');
T('مشتری با نام درخواست حل و buyerCd شد', allowed.sandbox._offState.buyerCd === 'CUST-1');
T('فرم موجود بعد از prefill رندر شد', allowed.sandbox._offerFormCalls === 1 && allowed.sandbox._formState.inqNo === 'RFQ-1');
T('هیچ setData موازی یا تغییر وضعیت دستی انجام نشد', allowed.sandbox._setDataCalls === 0 && !/stTO\s*=|stCO\s*=/.test(offerCode));

SECTION('RFQ-DIRECT-OFFER: انتخاب CO، alias و گارد نقش');
var co = fixture(true, 'TO');
var coResult = co.sandbox.offerFromRfq('INQ-1', 'CO');
T('CO صریح حتی وقتی waiting=TO است باز می‌شود', coResult.ok === true && co.sandbox._offerNewKind === 'CO' && co.sandbox._offState.inqNo === 'RFQ-1');
var deniedCall = denied.sandbox.offerFromRfq('RFQ-1', 'CO');
T('فراخوانی مستقیم نقش غیرمجاز قبل از offerNew متوقف می‌شود', deniedCall.reason === 'rbac' && denied.sandbox._offerNewKind === '' && denied.sandbox._offerFormCalls === 0);
T('پیام denial به کاربر داده می‌شود', denied.sandbox._toasts.length > 0);
var noRbac = fixture(true);
delete noRbac.sandbox.canPanel;
noRbac.sandbox.renderRfq();
T('اگر RBAC بارگذاری نشده باشد دکمه fail-closed است', noRbac.tb.innerHTML.indexOf('data-rfq-action="offerFromRfq"') === -1);
T('فراخوانی مستقیم بدون RBAC هم fail-closed است', noRbac.sandbox.offerFromRfq('RFQ-1', 'TO').reason === 'rbac' && noRbac.sandbox._offerNewKind === '');
var forcedKind = allowed.sandbox.offerFromRfq('RFQ-1', 'CO');
T('نوع پیشنهاد صریح از آرگومان معتبر گرفته می‌شود', forcedKind.ok === true && forcedKind.kind === 'CO' && allowed.sandbox._offerNewKind === 'CO');
var invalidKind = allowed.sandbox.offerFromRfq('RFQ-1', 'BOGUS');
T('نوع نامعتبر به waiting معتبر fallback می‌شود نه مقدار دلخواه', invalidKind.ok === true && invalidKind.kind === 'TO');

SECTION('RFQ-DIRECT-OFFER: قرارداد UI و ذخیرهٔ موجود');
T('CSS نام دکمه را در موبایل پنهان/بریده نمی‌کند', styles.indexOf('button.rfq-create-offer') > -1 && styles.indexOf('white-space: normal !important') > -1);
T('offerFromRfq از offerNew و offerForm استفاده می‌کند', offerCode.indexOf('offerNew(_kind,') > -1 && offerCode.indexOf('offerForm();') > -1);
T('مسیر جدید offerSave را صدا نمی‌زند', offerCode.indexOf('offerSave(') === -1);
T('دکمهٔ ذخیرهٔ فرم موجود همان window.offerSave را فراخوانی می‌کند', /id="offSaveBtn"[^>]*onclick="window\.offerSave\(\)"/.test(offersSource));
T('wrapper واقعی ذخیره register_offer و createIntent را ارسال می‌کند', domainSource.indexOf("api('register_offer'") > -1 && domainSource.indexOf('createIntent:ret.idx<0') > -1);
var winRoles = serverSource.match(/const SD_WIN_ROLES = \[([^\]]+)\]/);
T('سرور register_offer با همان whitelist نقش‌های مجاز off گارد می‌شود', !!winRoles && ['admin', 'chairman', 'ceo', 'commercial', 'sales'].every(function (r) { return winRoles[1].indexOf("'" + r + "'") > -1; }) && /elseif \(\$action === 'register_offer'\) \{\s*sd_require_role\(SD_WIN_ROLES\)/.test(serverSource));
T('نقش‌های غیرمجاز در whitelist سرور نیستند', !!winRoles && ['buyer', 'accountant', 'collector'].every(function (r) { return winRoles[1].indexOf("'" + r + "'") === -1; }));
T('سرور نوع نامعتبر پیشنهاد را با 422 رد می‌کند', /invalid_offer_kind/.test(serverSource) && /\['TO','CO','TC'\]/.test(serverSource));

DONE('tester729-v34.39.88-rfq-direct-offer');
process.exit(RESULTS.fail ? 1 : 0);
