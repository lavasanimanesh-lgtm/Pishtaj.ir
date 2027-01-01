/* tester729 — v34.39.87 (RFQ-DIRECT-OFFER)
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
var offerCode = section('  window.offerFromRfq = function (cd) {', '  /* ============ US-139');

function fixture(canOffer, waiting) {
  var tb = { innerHTML: '' };
  var rfqs = [{ cd: 'RFQ-1', inqNo: 'INQ-1', co: 'پالایش تست', custCd: '', waiting: waiting || 'TO', st: 'st1' }];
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
    _offerFormCalls: 0,
    _formState: null,
    _toasts: [],
    offerNew: function (kind) {
      sandbox._offerNewKind = kind;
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

SECTION('RFQ-DIRECT-OFFER: دکمه در ردیف و RBAC');
var allowed = fixture(true);
allowed.sandbox.renderRfq();
T('دکمهٔ متن‌دار «ثبت پیشنهاد» در ستون عملیات ردیف رندر می‌شود', allowed.tb.innerHTML.indexOf('data-rfq-action="offerFromRfq"') > -1 && allowed.tb.innerHTML.indexOf('>ثبت پیشنهاد</button>') > -1);
T('نوع پیشنهاد از waiting درخواست گرفته می‌شود', allowed.tb.innerHTML.indexOf('data-offer-kind="TO"') > -1);
T('onclick دکمه همان offerFromRfq موجود را فراخوانی می‌کند', allowed.tb.innerHTML.indexOf("onclick=\"offerFromRfq('RFQ-1')\"") > -1);
var denied = fixture(false);
denied.sandbox.renderRfq();
T('نقش بدون پنل off دکمهٔ صدور را نمی‌بیند', denied.tb.innerHTML.indexOf('data-rfq-action="offerFromRfq"') === -1);

SECTION('RFQ-DIRECT-OFFER: prefill با فرم موجود');
var result = allowed.sandbox.offerFromRfq('RFQ-1');
T('مسیر مستقیم نتیجهٔ موفق می‌دهد', result && result.ok === true);
T('offerNew با نوع TO فراخوانی شد', allowed.sandbox._offerNewKind === 'TO');
T('inqNo از کد درخواست پیش‌پر شد', allowed.sandbox._offState.inqNo === 'RFQ-1');
T('نام کارفرما پیش‌پر شد', allowed.sandbox._offState.buyerCo === 'پالایش تست');
T('مشتری با نام درخواست حل و buyerCd شد', allowed.sandbox._offState.buyerCd === 'CUST-1');
T('فرم موجود بعد از prefill رندر شد', allowed.sandbox._offerFormCalls === 1 && allowed.sandbox._formState.inqNo === 'RFQ-1');
T('هیچ setData موازی یا تغییر وضعیت دستی انجام نشد', allowed.sandbox._setDataCalls === 0 && !/stTO\s*=|stCO\s*=/.test(offerCode));

SECTION('RFQ-DIRECT-OFFER: CO، alias و گارد نقش');
var co = fixture(true, 'CO');
var coResult = co.sandbox.offerFromRfq('INQ-1');
T('درخواست با waiting=CO و alias کارفرما، CO پیش‌پر می‌کند', coResult.ok === true && co.sandbox._offerNewKind === 'CO' && co.sandbox._offState.inqNo === 'RFQ-1');
var deniedCall = denied.sandbox.offerFromRfq('RFQ-1');
T('فراخوانی مستقیم نقش غیرمجاز قبل از offerNew متوقف می‌شود', deniedCall.reason === 'rbac' && denied.sandbox._offerNewKind === '' && denied.sandbox._offerFormCalls === 0);
T('پیام denial به کاربر داده می‌شود', denied.sandbox._toasts.length > 0);
var noRbac = fixture(true);
delete noRbac.sandbox.canPanel;
noRbac.sandbox.renderRfq();
T('اگر RBAC بارگذاری نشده باشد دکمه fail-closed است', noRbac.tb.innerHTML.indexOf('data-rfq-action="offerFromRfq"') === -1);
T('فراخوانی مستقیم بدون RBAC هم fail-closed است', noRbac.sandbox.offerFromRfq('RFQ-1').reason === 'rbac' && noRbac.sandbox._offerNewKind === '');
var forcedKind = allowed.sandbox.offerFromRfq('RFQ-1', 'CO');
T('نوع پیشنهاد فقط از waiting گرفته می‌شود، نه آرگومان فراخوان', forcedKind.ok === true && forcedKind.kind === 'TO' && allowed.sandbox._offerNewKind === 'TO');

SECTION('RFQ-DIRECT-OFFER: قرارداد UI و ذخیرهٔ موجود');
T('CSS نام دکمه را در موبایل پنهان/بریده نمی‌کند', styles.indexOf('button.rfq-create-offer') > -1 && styles.indexOf('white-space: normal !important') > -1);
T('offerFromRfq از offerNew و offerForm استفاده می‌کند', offerCode.indexOf('offerNew(_kind)') > -1 && offerCode.indexOf('offerForm();') > -1);
T('مسیر جدید offerSave را صدا نمی‌زند', offerCode.indexOf('offerSave(') === -1);
T('دکمهٔ ذخیرهٔ فرم موجود همان window.offerSave را فراخوانی می‌کند', /id="offSaveBtn"[^>]*onclick="window\.offerSave\(\)"/.test(offersSource));
T('wrapper واقعی ذخیره register_offer و createIntent را ارسال می‌کند', domainSource.indexOf("api('register_offer'") > -1 && domainSource.indexOf('createIntent:ret.idx<0') > -1);
var winRoles = serverSource.match(/const SD_WIN_ROLES = \[([^\]]+)\]/);
T('سرور register_offer با همان whitelist نقش‌های مجاز off گارد می‌شود', !!winRoles && ['admin', 'chairman', 'ceo', 'commercial', 'sales'].every(function (r) { return winRoles[1].indexOf("'" + r + "'") > -1; }) && /elseif \(\$action === 'register_offer'\) \{\s*sd_require_role\(SD_WIN_ROLES\)/.test(serverSource));
T('نقش‌های غیرمجاز در whitelist سرور نیستند', !!winRoles && ['buyer', 'accountant', 'collector'].every(function (r) { return winRoles[1].indexOf("'" + r + "'") === -1; }));

DONE('tester729-v34.39.87-rfq-direct-offer');
process.exit(RESULTS.fail ? 1 : 0);
