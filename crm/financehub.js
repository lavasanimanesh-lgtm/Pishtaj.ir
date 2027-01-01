  /* v33.12.0 (بازخورد کارفرما): دارک‌مود برای باکس‌های با پس‌زمینهٔ روشن ثابت
     («تعهدات نقدینگی تأمین و چک‌های شرکت» و «برنامه‌ریزی فصلی مالیات») — در نمای شب
     پس‌زمینهٔ روشن قبلی متن را ناخوانا می‌کرد. */
  (function () {
    var css = document.createElement('style');
    css.textContent =
      'body.ptf-dark #slLiquidity{background:#1e293b !important;border-color:#334155 !important;color:#e2e8f0}' +
      'body.ptf-dark #slLiquidity b{color:#fbbf24}' +
      'body.ptf-dark #slLiquidity small,body.ptf-dark #slLiquidity span{color:#cbd5e1}' +
      'body.ptf-dark #slLiquidity .sc{background:#0f172a;border-color:#334155}' +
      'body.ptf-dark #ptfTaxPlannerBox{background:#0f172a !important;border-color:#334155 !important;color:#e2e8f0}' +
      'body.ptf-dark #ptfTaxPlannerBox h4,body.ptf-dark #ptfTaxPlannerBox label{color:#f1f5f9}' +
      'body.ptf-dark #ptfTaxPlannerBox input,body.ptf-dark #ptfTaxPlannerBox select{background:#1e293b;color:#e2e8f0;border-color:#334155}' +
      /* v34.39.77 (FIN-HUB-SEARCH): باکس جستجو پس‌زمینهٔ روشن ثابت داشت و در نمای شب می‌درخشید. */
      'body.ptf-dark #finHubSearchWrap{background:#0f172a !important;border-color:#334155 !important}' +
      'body.ptf-dark #finHubSearchWrap input,body.ptf-dark #finHubSearchWrap select{background:#1e293b !important;color:#e2e8f0 !important;border-color:#334155 !important}' +
      'body.ptf-dark #finHubSearchWrap label{color:#cbd5e1 !important}' +
      'body.ptf-dark #finHubSearchRes{color:#e2e8f0}' +
      'body.ptf-dark #finHubSearchRes small{color:#94a3b8 !important}';
    try { document.head.appendChild(css); } catch (e) {}
  })();

  /* =====================================================================
   PTF CRM — v31.9 + Phase 2 / Step 3 (جداسازی گزارشی رسمی/غیررسمی)
   Legacy UAT token: btn('quality', '🧪 کیفیت داده')
   US-429: هاب مالی مدیریتی R9 — تب‌بندی تنخواه/هزینه/سهامداران/سال مالی
   - بدون کلید داده جدید؛ فقط لایه نمایش و محرمانگی UX
   - برای admin/chairman؛ کاربران عادی همان تنخواه ساده را می‌بینند
   - Phase 2 / Step 3 (ر.ک: crm/DESIGN-OFFICIAL-UNOFFICIAL-SEPARATION-PHASE2.md):
     ① تب موجود «گزارش رسمی مالی» به «گزارش تجمیعی مالی» تغییر نام داد
        (فقط برچسب — منطق working-capital.js#ptfFinanceOfficialData دست‌نخورده
        است؛ این عدد از قبل هم تجمیعی محاسبه می‌شد، فقط نامش گمراه‌کننده بود).
     ② تب جدید «تراز رسمی/غیررسمی» اضافه شد (ر.ک: crm/ledger-report.js) —
        فقط‌خواندنی، همان ۴ نقش ارشد، هیچ فرمول موجودی را صدا نمی‌زند.
   ===================================================================== */
(function () {
  'use strict';
  function canHub() { try { return ['admin', 'chairman', 'ceo', 'commercial'].indexOf(curRole()) > -1; } catch (e) { return false; } }
  var FIN_HUB_TABS = ['petty', 'opex', 'share', 'fiscal', 'vat', 'supacc', 'custacc', 'workcap', 'ledger', 'treasury', 'commission', 'quality', 'cheque'];
  function validTab(id) { return FIN_HUB_TABS.indexOf(id) > -1 ? id : 'petty'; }
  function tab() { return validTab(window._finHubTab || 'petty'); }
  function finIcon(kind) {
    var p = {
      hub: '<path d="M4 20h16M6 20V9h12v11M4 9l8-5 8 5M9 13h2M13 13h2M9 17h2M13 17h2"/>',
      petty: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M17 7V5a1.5 1.5 0 00-1.8-1.4L4.2 6"/><circle cx="16" cy="13" r="1.3"/>',
      opex: '<path d="M5 21V4h14v17M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4"/>',
      share: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 20v-1.2A4.8 4.8 0 018.3 14h1.4a4.8 4.8 0 014.8 4.8V20"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16 14.3a4 4 0 014.5 4V20"/>',
      fiscal: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 9.5h16M8 3v4M16 3v4M8 14h3M8 17h6"/>',
      supplier: '<path d="M3 21V8l6 4V8l6 4V8l6 4v9z"/><path d="M7 21v-4h4v4"/>',
      customer: '<circle cx="12" cy="8.5" r="3.5"/><path d="M6.5 21v-2a5 5 0 015-5h1a5 5 0 015 5v2"/>',
      report: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
      ledger: '<path d="M4 4h16v16H4z"/><path d="M9 4v16M4 9h5M4 15h5M14 9h6M14 15h6"/>',
      quality: '<path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/><path d="M8.5 12l2.2 2.2 4.8-5"/>',
      treasury: '<rect x="3" y="10" width="18" height="10" rx="2"/><path d="M12 10V6M8 6h8"/>'
    };
    return '<span class="fin-hub-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + (p[kind] || p.report) + '</svg></span>';
  }
  function btn(id, lb, icon) {
    var on = tab() === id;
    /* MOB-036: متن tab باید حتی در grid موبایل قابل تشخیص باشد، نه یک chip
       با عرض محتوا که ردیف‌ها را نامتقارن/خارج از صفحه می‌کند. */
    return '<button type="button" class="fin-hub-tab' + (on ? ' active' : '') + '" data-fin-hub-tab="' + id + '" title="' + lb + '" aria-label="' + lb + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="finHubSet(\'' + id + '\')">' + finIcon(icon) + '<span class="fin-hub-tab-label">' + lb + '</span></button>';
  }
  /* ═══ v34.39.77 (FIN-HUB-SEARCH · فاز ۲): باکس جستجوی مالی در نوار هاب ═══
     «پیدا کردن یک هزینه‌کرد خاص» (قبض برق، پرداخت به یک تأمین‌کننده، چک با شماره
     صیاد) تا امروز فقط با گشتن در تب‌ها ممکن بود. این باکس روی ایندکس مشترک
     fin-search.js جستجو می‌کند و در همهٔ تب‌ها بالای محتوا می‌ماند. */
  function escA(s) {
    if (typeof window.escP === 'function') return window.escP(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function finSearchState() {
    var s = window._finHubSearch;
    if (!s || typeof s !== 'object') s = window._finHubSearch = { q: '', type: 'all', from: '', to: '', min: '', max: '', open: false };
    return s;
  }
  function finSearchRow() {
    var s = finSearchState();
    var types = (window.PTF_FIN_SEARCH_TYPES || []);
    var typeOpts = '<option value="all"' + (s.type === 'all' ? ' selected' : '') + '>همهٔ انواع</option>' + types.map(function (t) {
      return '<option value="' + escA(t.k) + '"' + (s.type === t.k ? ' selected' : '') + '>' + escA(t.ic + ' ' + t.lb) + '</option>';
    }).join('');
    var inputStyle = 'padding:7px 9px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;font-size:12px;background:#fff;color:#0f172a;min-width:0';
    return '<div id="finHubSearchWrap" style="margin-top:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:9px 10px">' +
      '<div style="display:flex;gap:7px;flex-wrap:wrap;align-items:center">' +
      '<input id="finHubSearch" type="text" autocomplete="off" value="' + escA(s.q) + '" oninput="ptfFinHubSearchType(this.value)" placeholder="🔍 جستجوی مالی: شرح، طرف حساب، شماره سند، مبلغ (45000000) یا ماه (1405/09)" style="' + inputStyle + ';flex:1 1 320px" aria-label="جستجوی مالی">' +
      '<select id="finHubType" onchange="ptfFinHubSearchApply()" style="' + inputStyle + ';max-width:190px" aria-label="نوع رکورد">' + typeOpts + '</select>' +
      '<input id="finHubFrom" type="text" value="' + escA(s.from) + '" onchange="ptfFinHubSearchApply()" placeholder="از تاریخ 1405/07/01" style="' + inputStyle + ';max-width:150px;direction:ltr">' +
      '<input id="finHubTo" type="text" value="' + escA(s.to) + '" onchange="ptfFinHubSearchApply()" placeholder="تا تاریخ" style="' + inputStyle + ';max-width:130px;direction:ltr">' +
      '<input id="finHubMin" type="text" value="' + escA(s.min) + '" onchange="ptfFinHubSearchApply()" placeholder="از مبلغ" style="' + inputStyle + ';max-width:120px;direction:ltr">' +
      '<input id="finHubMax" type="text" value="' + escA(s.max) + '" onchange="ptfFinHubSearchApply()" placeholder="تا مبلغ" style="' + inputStyle + ';max-width:120px;direction:ltr">' +
      '<label style="display:flex;align-items:center;gap:5px;font-size:12px;color:#334155"><input type="checkbox" id="finHubOpen" onchange="ptfFinHubSearchApply()"' + (s.open ? ' checked' : '') + '> فقط تسویه‌نشده</label>' +
      '<button type="button" class="bt" style="padding:6px 12px;font-size:12px" onclick="ptfFinHubSearchApply()">جستجو</button>' +
      '<button type="button" class="bt bt-o" style="padding:6px 12px;font-size:12px" onclick="ptfFinHubSearchReset()">پاک کردن</button>' +
      '<button type="button" class="bt bt-o" style="padding:6px 12px;font-size:12px" onclick="ptfFinHubSearchCsv()">⬇ CSV نتیجه</button>' +
      '</div>' +
      '<div id="finHubSearchRes" style="margin-top:8px"></div>' +
      '</div>';
  }
  function finSearchFilters() {
    var s = finSearchState();
    return { type: s.type, from: s.from, to: s.to, min: s.min, max: s.max, onlyOpen: !!s.open };
  }
  function finSearchMoney(v) { return Math.round(+v || 0).toLocaleString('fa-IR'); }
  window.ptfFinHubSearchRender = function () {
    var box = document.getElementById('finHubSearchRes');
    if (!box) return;
    var s = finSearchState();
    if (typeof window.ptfFinSearch !== 'function') {
      box.innerHTML = '<div style="font-size:12px;color:#b91c1c">⛔ موتور جستجوی مالی (fin-search.js) بارگذاری نشده است.</div>';
      return;
    }
    var active = !!(String(s.q || '').trim() || s.type !== 'all' || s.from || s.to || s.min || s.max || s.open);
    if (!active) {
      var st = window.ptfFinSearchStats ? window.ptfFinSearchStats() : { total: 0 };
      box.innerHTML = '<div style="font-size:12px;color:#475569;line-height:1.9">جستجو در <b>' + finSearchMoney(st.total) + ' رکورد مالی</b> (تنخواه، هزینه جاری، فاکتور و پرداخت تأمین‌کننده، فاکتور و وصول مشتری، چک صادره/وارده).<br>مثال: «برق»، «اجاره»، نام تأمین‌کننده، شماره صیاد، <b dir="ltr">45000000</b> یا <b dir="ltr">1405/09</b>.</div>';
      return;
    }
    var r = window.ptfFinSearch(s.q, finSearchFilters());
    window._finHubRes = r.items;
    if (!r.count) {
      box.innerHTML = '<div style="font-size:12.5px;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:9px;padding:8px 10px">موردی یافت نشد — بازه/مبلغ را گسترده‌تر کنید یا بخشی از شرح را جستجو کنید.</div>';
      return;
    }
    var chips = (window.PTF_FIN_SEARCH_TYPES || []).filter(function (t) { return r.byType[t.k]; }).map(function (t) {
      return '<button type="button" onclick="ptfFinHubSearchByType(\'' + t.k + '\')" title="فیلتر روی همین نوع" style="border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:3px 10px;font:inherit;font-size:11.5px;cursor:pointer">' +
        escA(t.ic + ' ' + t.lb) + ': <b>' + finSearchMoney(r.byType[t.k]) + '</b> مورد — <b>' + finSearchMoney(r.totals[t.k]) + '</b> ریال</button>';
    }).join(' ');
    var rows = r.items.map(function (it, i) {
      return '<tr>' +
        '<td style="white-space:nowrap;font-size:11.5px">' + escA(it.ic + ' ' + it.tl) + '</td>' +
        '<td style="white-space:nowrap;font-size:11.5px;direction:ltr">' + escA(it.dateFa || '—') + '</td>' +
        '<td style="white-space:nowrap;font-size:11.5px;direction:ltr"><b>' + finSearchMoney(it.amount) + '</b></td>' +
        '<td style="font-size:11.5px">' + escA(it.party || '—') + '</td>' +
        '<td style="font-size:12px">' + escA(it.title) + (it.sub ? '<br><small style="color:#64748b">' + escA(it.sub) + '</small>' : '') + '</td>' +
        '<td style="white-space:nowrap"><button type="button" class="bt bt-o" style="padding:3px 9px;font-size:11px" onclick="ptfFinHubSearchGo(' + i + ')">برو →</button></td>' +
        '</tr>';
    }).join('');
    box.innerHTML =
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;font-size:12.5px;margin-bottom:6px">' +
      '<span><b>' + finSearchMoney(r.count) + '</b> نتیجه — جمع <b style="color:#b45309">' + finSearchMoney(r.total) + '</b> ریال' + (r.truncated ? ' <small style="color:#b45309">(نمایش ' + r.items.length + ' ردیف اول؛ برای همه، فیلتر را محدود یا CSV بگیرید)</small>' : '') + '</span>' +
      '<small style="color:#64748b">کلیک روی «برو» به همان تب/رکورد می‌برد.</small></div>' +
      (chips ? '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:7px">' + chips + '</div>' : '') +
      '<div class="tb2" style="max-height:340px;overflow:auto"><table><thead><tr><th>نوع</th><th>تاریخ</th><th>مبلغ (ریال)</th><th>طرف حساب</th><th>عنوان / شرح</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  };
  var finSearchTimer = null;
  window.ptfFinHubSearchType = function (v) {
    finSearchState().q = String(v == null ? '' : v);
    if (finSearchTimer) clearTimeout(finSearchTimer);
    finSearchTimer = setTimeout(function () { finSearchTimer = null; window.ptfFinHubSearchRender(); }, 180);
  };
  window.ptfFinHubSearchApply = function () {
    var s = finSearchState();
    function val(id, dflt) { var el = document.getElementById(id); return el ? String(el.value == null ? '' : el.value) : dflt; }
    var qEl = document.getElementById('finHubSearch');
    if (qEl) s.q = String(qEl.value || '');
    s.type = val('finHubType', s.type) || 'all';
    s.from = val('finHubFrom', s.from).trim();
    s.to = val('finHubTo', s.to).trim();
    s.min = val('finHubMin', s.min).trim();
    s.max = val('finHubMax', s.max).trim();
    var oEl = document.getElementById('finHubOpen');
    s.open = !!(oEl && oEl.checked);
    window.ptfFinHubSearchRender();
  };
  window.ptfFinHubSearchByType = function (k) {
    finSearchState().type = k || 'all';
    var sel = document.getElementById('finHubType');
    if (sel) sel.value = finSearchState().type;
    window.ptfFinHubSearchRender();
  };
  window.ptfFinHubSearchReset = function () {
    window._finHubSearch = { q: '', type: 'all', from: '', to: '', min: '', max: '', open: false };
    window._finHubRes = [];
    ['finHubSearch', 'finHubFrom', 'finHubTo', 'finHubMin', 'finHubMax'].forEach(function (id) {
      var el = document.getElementById(id); if (el) el.value = '';
    });
    var sel = document.getElementById('finHubType'); if (sel) sel.value = 'all';
    var chk = document.getElementById('finHubOpen'); if (chk) chk.checked = false;
    window.ptfFinHubSearchRender();
  };
  window.ptfFinHubSearchGo = function (i) {
    var it = (window._finHubRes || [])[i];
    if (!it) {
      if (typeof window.ptfToast === 'function') window.ptfToast('⛔ رکورد در فهرست نتایج نیست؛ دوباره جستجو کنید', 'e');
      return;
    }
    window.ptfFinSearchGo(it);
  };
  window.ptfFinHubSearchCsv = function () {
    var s = finSearchState();
    if (typeof window.ptfFinSearch !== 'function') {
      if (typeof window.ptfToast === 'function') window.ptfToast('⛔ موتور جستجو بارگذاری نشده است', 'e');
      return;
    }
    var f = finSearchFilters(); f.limit = 5000;
    var r = window.ptfFinSearch(s.q, f);
    if (!r.count) {
      if (typeof window.ptfToast === 'function') window.ptfToast('⚠️ نتیجه‌ای برای خروجی نیست', 'info');
      return;
    }
    window.ptfFinSearchDownloadCsv(r.items, 'fin-search');
  };
  /* بارگذاری مجدد نوار هاب (outerHTML) محتوای نتایج را پاک می‌کند؛ این تابع وضعیت را برمی‌گرداند. */
  window.ptfFinHubSearchRestore = function () {
    var s = finSearchState();
    var active = !!(String(s.q || '').trim() || s.type !== 'all' || s.from || s.to || s.min || s.max || s.open);
    if (active) window.ptfFinHubSearchRender();
  };

  function bar() {
    if (!canHub()) { window._ptfFinHubOn = false; return ''; }
    window._ptfFinHubOn = true; /* v34.39.46 (FINHUB-PERF): مبنای دروازهٔ رندر تنبل */
    return '<div id="finHubBar" class="fin-hub-bar">' +
      '<div class="fin-hub-layout"><div class="fin-hub-heading"><b class="fin-hub-title">' + finIcon('hub') + '<span>هاب مالی مدیریتی</span></b><small>تنخواه، هزینه جاری، سهامداران، سال مالی، گزارش تجمیعی و تراز رسمی/غیررسمی — تب‌بندی شده برای کاهش شلوغی پنل</small></div>' +
      '<div class="fin-hub-tabs">' + btn('petty', 'تنخواه', 'petty') + btn('opex', 'هزینه جاری', 'opex') + btn('share', 'سهامداران', 'share') + btn('fiscal', 'سال مالی', 'fiscal') + btn('vat', 'ارزش افزوده', 'report') + btn('supacc', 'حساب تأمین‌کنندگان', 'supplier') + btn('custacc', 'حساب مشتریان', 'customer') + btn('workcap', 'گزارش تجمیعی مالی', 'report') + btn('ledger', 'تراز رسمی/غیررسمی', 'ledger') + btn('treasury', 'خزانه/بانک', 'treasury') + btn('commission', 'پورسانت فروش', 'report') + btn('quality', 'کیفیت داده', 'quality') + btn('cheque', '🧾 چک‌ها', 'cheque') + '</div></div>' +
      finSearchRow() + '</div>';
  }
  window.finHubSet = function (id) {
    if (FIN_HUB_TABS.indexOf(id) < 0) return false;
    window._finHubTab = id;
    finHubApply();
    return true;
  };

  /* ═══ v34.39.46 (FINHUB-PERF — گزارش کندی کارفرما): رندر تنبل تب‌ها ═══
     قبلاً دادهٔ همهٔ تب‌های سنگین (تراز، پورسانت، کیفیت داده، چک‌ها، حساب
     مشتریان/تأمین‌کنندگان، گزارش تجمیعی، سال مالی) همان لحظهٔ باز شدن پنل
     محاسبه می‌شد با اینکه فقط یک تب دیده می‌شود. حالا سازنده‌ها پوستهٔ خالی
     (data-finlazy="1") می‌سازند و محتوای هر تب فقط اولین باری که تبش فعال شود
     محاسبه می‌شود؛ دکمهٔ بازخوانی هر باکس همچنان محاسبهٔ کامل می‌کند. */
  window.ptfFinHubLazyGate = function (tabId) {
    if (!window._ptfFinHubOn) return false; /* بدون نوار هاب → رفتار قدیمی، بدون تنبل‌سازی */
    return tab() !== tabId;
  };
  function lazyFillOne(boxId, fn) {
    var el = document.getElementById(boxId);
    if (!el || el.getAttribute('data-finlazy') !== '1') return; /* قبلاً پر شده */
    try { if (typeof window[fn] === 'function') window[fn](); } catch (eLf) {}
  }
  window.ptfFinHubLazyFill = function (t) {
    t = validTab(t);
    var LAZY = {
      ledger: [['ledgerReportBox', 'ptfLedgerReportRender']],
      commission: [['commissionBox', 'ptfCommissionRefresh']],
      quality: [['qualityBox', 'ptfDataQualityRender']],
      cheque: [['chequeBox', 'ptfChequePanelRender']],
      custacc: [['cfFinanceHubBox', 'cfFinanceRender']],
      supacc: [['slLiquidity', 'slLiquidityRender'], ['slFinanceHubBox', 'slFinanceHubRender']],
      workcap: [['wcFinanceHubBox', 'wcRender']],
      fiscal: [['fiscalBox', 'ptfFiscalRender']]
    };
    (LAZY[t] || []).forEach(function (p) { lazyFillOne(p[0], p[1]); });
  };
  window.finHubApply = function () {
    if (!canHub()) return;
    var t = tab();
    /* این state برای رندرهای داخلی tabها نیز می‌ماند: بعضی renderها outerHTML
       را با style="display:none" بازسازی می‌کنند؛ CSS وابسته به این attribute
       tab فعال را پس از بازسازی قابل‌مشاهده نگه می‌دارد. */
    var panelRoot = document.getElementById('panels');
    if (panelRoot) panelRoot.setAttribute('data-fin-hub-active', t);
    /* .ph و .sb2 در CSS موبایل display:flex!important دارند. style.display='none'
       به‌تنهایی از آن ضعیف‌تر بود، پس toolbar تنخواه زیر همهٔ tabها باقی می‌ماند.
       برای پنهان‌سازی باید inline important بگذاریم؛ برای نمایش آن را کامل برمی‌داریم. */
    function show(id, on) {
      var el = document.getElementById(id);
      if (!el) return;
      if (on) el.style.removeProperty('display');
      else el.style.setProperty('display', 'none', 'important');
    }
    show('ptPettyHead', t === 'petty');
    ['ptToolbar', 'ptAccount', 'ptPeriods', 'ptSummary', 'ptWrap'].forEach(function (id) { show(id, t === 'petty'); });
    show('opexBox', t === 'opex');
    show('shareBox', t === 'share');
    show('fiscalBox', t === 'fiscal');
    /* v34.7.91 (VAT-LEDGER-001): باکس «ارزش افزوده فصلی» + تنظیم نرخ مصوب سال.
       فقط در تب جدید «ارزش افزوده» نمایش داده می‌شود و از سایر اطلاعات مالی جدا است. */
    show('vatBox', t === 'vat');
    if (t === 'vat' && typeof window.ptfVatQuarterlyRender === 'function') window.ptfVatQuarterlyRender();
    /* v33.12.0: «داشبورد برنامه‌ریزی فصلی مالیات» (ptfTaxPlannerBox) قبلاً در هیچ تبی
       مخفی نمی‌شد و در همهٔ تب‌ها دیده می‌شد → حالا فقط در تب «سال مالی». */
    show('ptfTaxPlannerBox', t === 'fiscal');
    /* v33.11.0: باکس «تعهدات نقدینگی تأمین و چک‌های شرکت» (slLiquidity) قبلاً در هیچ
       تبی مخفی نمی‌شد و در همهٔ تب‌ها دیده می‌شد → حالا فقط در تب حساب تأمین‌کنندگان. */
    show('slLiquidity', t === 'supacc');
    show('slFinanceHubBox', t === 'supacc');
    show('cfFinanceHubBox', t === 'custacc');
    show('wcFinanceHubBox', t === 'workcap');
    show('ledgerReportBox', t === 'ledger');
    show('treasuryBox', t === 'treasury');
    if (t === 'treasury' && typeof window.ptfTreasuryRender === 'function') window.ptfTreasuryRender();
    show('commissionBox', t === 'commission');
    show('qualityBox', t === 'quality');
    show('salesIntegrityQuality', t === 'quality');
    show('chequeBox', t === 'cheque');
    /* v34.39.46 (FINHUB-PERF): پر کردن پوستهٔ تنبل تب فعال — فقط بار اول */
    window.ptfFinHubLazyFill(t);
    var old = document.getElementById('finHubBar');
    if (old) old.outerHTML = bar();
    window.finHubOrder();
    /* v34.39.77: نوار هاب با outerHTML بازسازی می‌شود؛ نتایج جستجو باید برگردند. */
    try { window.ptfFinHubSearchRestore(); } catch (eFS) {}
  };
  /* v33.11.0 (بازخورد کارفرما — «هاب مالی وسط صفحه دیده می‌شود»):
     باکس‌های opexBox/slLiquidity توسط hook های قبلی قبل از نوار هاب چیده می‌شدند.
     این تابع ترتیب همهٔ باکس‌های هاب را بازمی‌چیند: نوار هاب اول، سپس باکس‌های تب‌ها. */
  window.finHubOrder = function () {
    try {
      var panels = document.getElementById('panels');
      var barEl = document.getElementById('finHubBar');
      if (!panels || !barEl) return;
      var ids = ['opexBox', 'slLiquidity', 'ptToolbar', 'ptAccount', 'ptPeriods', 'ptSummary', 'ptWrap',
        'shareBox', 'fiscalBox', 'ptfTaxPlannerBox', 'vatBox', 'slFinanceHubBox', 'cfFinanceHubBox', 'wcFinanceHubBox',
        'ledgerReportBox', 'treasuryBox', 'commissionBox', 'qualityBox', 'salesIntegrityQuality', 'chequeBox'];
      ids.forEach(function (id) {
        var el = document.getElementById(id);
        if (el && el.parentNode === panels) panels.appendChild(el);
      });
      panels.insertBefore(barEl, panels.firstChild);
    } catch (e) {}
  };
  function hook() {
    if (window._finHubHooked || typeof window.buildPetty !== 'function') return false;
    window._finHubHooked = true;
    var _bp = window.buildPetty;
    window.buildPetty = function () { return bar() + _bp() + (typeof window.ptfLedgerReportHtml === 'function' ? window.ptfLedgerReportHtml() : '') + (typeof window.ptfTreasuryHtml === 'function' ? window.ptfTreasuryHtml() : '') + (typeof window.ptfCommissionHtml === 'function' ? window.ptfCommissionHtml() : '') + (typeof ptfDataQualityHtml === 'function' ? ptfDataQualityHtml() : '') + (typeof window.ptfChequePanelHtml === 'function' ? window.ptfChequePanelHtml() : '') + (typeof window.ptfVatQuarterlyHtml === 'function' ? window.ptfVatQuarterlyHtml() : ''); };
    var _rp = window.renderPetty;
    if (typeof _rp === 'function') window.renderPetty = function () { _rp(); try { finHubApply(); window.finHubOrder(); } catch (e) {} };
    return true;
  }
  var n = 0;
  var it = setInterval(function () { n++; if (hook() || n > 60) clearInterval(it); }, 250);
  hook();
})();
