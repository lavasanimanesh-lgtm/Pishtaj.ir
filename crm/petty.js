/* =====================================================================
   PTF CRM — v17.8
   US-171: تنخواه گردان — ثبت هزینه توسط همه، دید مدیریتی + تسویه
   US-422: حساب تنخواه کامل — موجودی/شارژ/پرداخت مستقیم/تسویه/گزارش دوره/ارجاع حسابدار
   US-170 AC2: پیش‌پرداخت CO برنده → مطالبات
   ===================================================================== */
(function () {
  'use strict';
  var MANAGERS = ['admin', 'chairman', 'ceo', 'commercial']; /* v33.1.0: سهامداران کامل (رییس هیات مدیره، مدیرعامل، مدیر بازرگانی)؛ سایر کاربران فقط ثبت هزینه خود */
  function isMgr() { return MANAGERS.indexOf(curRole()) > -1; }
  function isAccountant() { return curRole() === 'accountant'; }
  function stObj() { var s = getData('ptf_crm_settings'); return (s && !Array.isArray(s) && typeof s === 'object') ? s : {}; }
  function saveSt(s) { if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_settings', s || {}, { reason: 'w4' }); else setData('ptf_crm_settings', s || {}); }
  function treasurerRole() { return stObj().pettyTreasurerRole || 'chairman'; }
  function isTreasurer() { return curRole() === 'admin' || curRole() === treasurerRole(); }
  function canAll() { return isMgr() || isTreasurer(); }

  function isFiscalLocked(year){
    try{
      var snaps=getData('ptf_crm_fiscal_snapshots')||[];
      return snaps.some(function(s){ return String(s.year)===String(year) && s.locked; });
    }catch(e){ return false; }
  }

  var CATS = ['حمل و نقل', 'پیک', 'تست و بازرسی', 'خرید اداری', 'پذیرایی', 'ماموریت', 'سایر'];
  /* فاز ۲ / گام ۶ (crm/DESIGN-OFFICIAL-UNOFFICIAL-SEPARATION-PHASE2.md):
     طبق تایید کارفرما، تمام دسته‌های تنخواه (شامل «سایر») قابل‌قبول مالیاتی
     محسوب می‌شوند. این ثابت صرفاً برای مستندسازی صریح این قاعده است — همان
     CATS بالا را منعکس می‌کند تا اگر در آینده یک دسته‌ی غیرقابل‌قبول اضافه
     شد، محل تغییرش مشخص باشد. هیچ فیلتری بر اساس این ثابت اعمال نمی‌شود. */
  window.PTF_PETTY_TAX_DEDUCTIBLE_CATS = CATS.slice();
  var PETTY_KEY = 'ptf_crm_petty', TX_KEY = 'ptf_crm_petty_tx', PERIOD_KEY = 'ptf_crm_petty_periods';

  function txAll() { var a = getData(TX_KEY); return Array.isArray(a) ? a : []; }
  function txSave(a) { setData(TX_KEY, a || []); }
  function prAll() { var a = getData(PERIOD_KEY); return Array.isArray(a) ? a : []; }
  function prSave(a) { setData(PERIOD_KEY, a || []); }
  function money(v) { return (+v || 0).toLocaleString('fa-IR') + ' ریال'; }
  function toNum(v) { return +String(v == null ? '' : v).replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[^\d.-]/g, '') || 0; }
  function isoNow() { try { return new Date().toISOString(); } catch (e) { return ''; } }
  function faMonthNow() { try { var s = new Intl.DateTimeFormat('fa-IR-u-nu-latn', { year: 'numeric', month: '2-digit' }).format(new Date()); return s.replace(/\s/g, '').replace('-', '/'); } catch (e) { return (faDate ? faDate().slice(0, 7) : ''); } }
  /* v34.1 BUG-PETTY-PERIOD: لاتین‌سازی ارقام فارسی قبل از slice */
  function toLatinDigits(s) { return String(s||'').replace(/[۰-۹]/g,function(d){return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d);}).replace(/[٠-٩]/g,function(d){return '٠١٢٣٤٥٦٧٨٩'.indexOf(d);}); }
  function recMonth(x) { return toLatinDigits(x.month) || toLatinDigits(x.t || '').slice(0, 7) || faMonthNow(); }
  function userName() { return (curSession() || {}).name || (curSession() || {}).user || ''; }
  function userToUsername(name) { return ((getData('ptf_crm_users') || []).filter(function (u) { return u.name === name; })[0] || {}).username || ''; }
  function accountants() { return (getData('ptf_crm_users') || []).filter(function (u) { return u.roleId === 'accountant'; }); }

  window.ptfPettyBalance = function () {
    return txAll().reduce(function (s, x) {
      var a = +x.amt || 0;
      if (x.type === 'charge') return s + a;
      if (x.type === 'direct' || x.type === 'settle') return s - a;
      return s;
    }, 0);
  };
  window.ptfPettyPendingByUser = function () {
    var per = {};
    (getData(PETTY_KEY) || []).forEach(function (x) {
      /* فاز ۲ / گام ۸: رکورد ابطال‌شده (st==='void') نباید به‌عنوان مطالبه‌ی
         معلق حساب شود — قبلاً فقط st!=='settled' چک می‌شد که 'void' را هم
         اشتباهاً «معلق» می‌شمرد. */
      if (x.st !== 'settled' && x.st !== 'void') per[x.by] = (per[x.by] || 0) + (+x.amt || 0);
    });
    return per;
  };
  function addTx(type, amt, desc, ref, extra) {
    var r = Object.assign({ cd: genCode('PTX'), type: type, amt: +amt || 0, desc: desc || '', ref: ref || '', by: userName(), t: faDateTime(), iso: isoNow(), month: faMonthNow() }, extra || {});
    var a = txAll(); a.unshift(r); txSave(a); return r;
  }
  function ensureBalance(amt) {
    var bal = window.ptfPettyBalance();
    if (bal < (+amt || 0)) { alert('⛔ موجودی حساب تنخواه کافی نیست. موجودی فعلی: ' + money(bal) + '\nابتدا شارژ حساب تنخواه را ثبت کنید.'); return false; }
    return true;
  }

  /* MOB-041: کنترل‌های تنخواه در موبایل پیش‌تر به آیکون‌های مبهم 44px تبدیل
     می‌شدند. هر action اکنون icon/label جدا، title و aria-label دارد. */
  function pettyToolbarAction(kind, icon, label, title, onClick, primary) {
    return '<button type="button" class="bt' + (primary ? '' : ' bt-o') + ' petty-toolbar-action petty-toolbar-' + kind + '" data-petty-action="' + kind + '" title="' + escP(title || label) + '" aria-label="' + escP(title || label) + '" onclick="' + onClick + '">' +
      '<span class="petty-toolbar-icon" aria-hidden="true">' + icon + '</span><span class="petty-toolbar-label">' + label + '</span></button>';
  }
  window.buildPetty = function () {
    /* id برای اینکه financehub بتواند header/فیلتر تنخواه را در تب‌های دیگر
       واقعاً پنهان کند؛ wrapper مستقل، با rule عمومی .sb2 تداخل ندارد. */
    var filters = (isMgr() ? '<select id="ptFilter" onchange="renderPetty()" aria-label="فیلتر ثبت‌کننده تنخواه"><option value="">همه کاربران</option></select>' : '') +
      (typeof window.ptfSortSelectHtml === 'function' ? window.ptfSortSelectHtml('petty', [
        { key: 't', dir: 'desc', lb: '🕒 جدیدترین' }, { key: 't', dir: 'asc', lb: '🕒 قدیمی‌ترین' },
        { key: 'amt', dir: 'desc', lb: '💰 بیشترین مبلغ' }, { key: 'amt', dir: 'asc', lb: '💰 کمترین مبلغ' },
        { key: 'by', dir: 'asc', lb: '👤 ثبت‌کننده' }
      ]) : '');
    var actions = pettyToolbarAction('report', '📊', 'گزارش دوره', 'گزارش تنخواه با بازهٔ دلخواه', 'ptfPettyPeriodReportDialog()', false) +
      pettyToolbarAction('add', '➕', 'ثبت هزینه', 'ثبت هزینهٔ جدید تنخواه', 'pettyAdd()', true) +
      (isTreasurer() ? pettyToolbarAction('direct', '💳', 'پرداخت مستقیم', 'ثبت پرداخت مستقیم از حساب تنخواه', 'pettyDirectPay()', true) +
        pettyToolbarAction('charge', '💰', 'شارژ حساب', 'شارژ حساب تنخواه', 'pettyCharge()', true) +
        pettyToolbarAction('refer', '📨', 'ارجاع دوره', 'ارجاع دورهٔ تنخواه به حسابداری', 'pettyClosePeriod()', false) : '');
    return '<div class="ph" id="ptPettyHead"><h3>🏛 هاب مالی</h3>' +
      '<div class="pt-petty-toolbar" id="ptToolbar"><div class="pt-petty-filters">' + filters + '</div><div class="pt-petty-actions" role="group" aria-label="عملیات تنخواه">' + actions + '</div></div></div>' +
      '<div id="ptAccount" style="margin-bottom:10px"></div><div id="ptPeriods" style="margin-bottom:10px"></div>' +
      '<div id="ptSummary" style="margin-bottom:10px"></div><div id="ptWrap"></div>';
  };

  function renderAccountBox() {
    var el = document.getElementById('ptAccount'); if (!el) return;
    var bal = window.ptfPettyBalance();
    var tx = txAll();
    var charge = tx.reduce(function (s, x) { return s + (x.type === 'charge' ? +x.amt || 0 : 0); }, 0);
    var direct = tx.reduce(function (s, x) { return s + (x.type === 'direct' ? +x.amt || 0 : 0); }, 0);
    var settle = tx.reduce(function (s, x) { return s + (x.type === 'settle' ? +x.amt || 0 : 0); }, 0);
    /* v34.39.46 (FINHUB-PERF): قبلاً به تعداد کاربران +۱ بار صدا زده می‌شد (هر بار
       پارس کامل تنخواه)؛ حالا یک بار و کش محلی. */
    var perMap = window.ptfPettyPendingByUser();
    var pending = Object.keys(perMap).reduce(function (s, k) { return s + perMap[k]; }, 0);
    var roleCtl = '';
    if (curRole() === 'admin' || curRole() === 'chairman') roleCtl = '<button class="bt bt-o" style="padding:5px 10px;font-size:12px" onclick="pettySetTreasurerRole()">تنخواه‌گردان: ' + escP(treasurerRole()) + '</button>';
    el.innerHTML = '<div style="background:linear-gradient(135deg,#ecfdf5,#f0f9ff);border:1px solid #a7f3d0;border-radius:14px;padding:12px 14px">' +
      '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><div><b style="font-size:16px;color:#065f46">موجودی ثبت‌شده حساب تنخواه: ' + money(bal) + '</b><br><small style="color:#64748b">شارژ: ' + money(charge) + ' | پرداخت مستقیم: ' + money(direct) + ' | تسویه اشخاص: ' + money(settle) + ' | مطالبات باز: ' + money(pending) + '</small></div>' + roleCtl + '</div></div>';
  }

  /* ═══ v34.39.51 (PERIOD-VISIBILITY): رفع محدودیت ۸ دوره + فیلتر بر اساس نقش
     گزارش کارفرما: «حسابدار دورهٔ ارجاع‌شده را نمی‌دید». ریشه:
     ۱) slice(0,8) فقط ۸ دورهٔ اول (جدیدترین) را نشان می‌داد
     ۲) هیچ فیلتری بر اساس نقش وجود نداشت
     ۳) فیلد assignedTo وجود نداشت — مشخص نبود دوره به کدام حسابدار ارجاع شده
     رفتار جدید (کاملاً backward-compatible با دوره‌های قدیمی بدون assignedTo):
     - مدیران/تنخواه‌گردان: همهٔ دوره‌ها
     - حسابدار: فقط دوره‌های referred/registered (با ارجاع به او یا بدون assignedTo)
     - سایر نقش‌ها: فقط دوره‌های ثبت‌شده توسط خودشان
     - صفحه‌بندی ۵۰ تایی برای جلوگیری از فریز UI در مقیاس بالا
     ═══ */
  function renderPeriods() {
    var el = document.getElementById('ptPeriods'); if (!el) return;
    var allPeriods = prAll();
    var role = curRole();
    var me = curSession();
    var filtered;
    if (role === 'accountant') {
      /* حسابدار فقط دوره‌های ارجاع‌شده/ثبت‌شده را ببیند.
         backward-compat: دوره‌های قدیمی بدون assignedTo به همهٔ حسابدارها نمایش داده می‌شوند. */
      filtered = allPeriods.filter(function (p) {
        if (p.st !== 'referred' && p.st !== 'registered') return false;
        if (p.assignedTo && p.assignedTo !== me.user) return false;
        return true;
      });
    } else if (isMgr() || isTreasurer()) {
      filtered = allPeriods.slice();
    } else {
      /* سایر نقش‌ها: فقط دوره‌هایی که خودشان ثبت‌کرده‌اند */
      filtered = allPeriods.filter(function (p) { return p.by === me.name; });
    }
    /* مرتب‌سازی: جدیدترین اول (بر اساس createdAt یا cd) */
    filtered.sort(function (a, b) {
      var aTime = a.createdAtISO || a.iso || a.cd || '';
      var bTime = b.createdAtISO || b.iso || b.cd || '';
      return bTime.localeCompare(aTime);
    });
    /* صفحه‌بندی ۵۰ تایی */
    var PER_PERIOD_PAGE = 50;
    var periodPage = window._ptfPeriodPage || 0;
    var shownPeriods = filtered.slice(0, (periodPage + 1) * PER_PERIOD_PAGE);
    if (!shownPeriods.length && !isTreasurer() && !isAccountant()) { el.innerHTML = ''; return; }
    var rows = shownPeriods.map(function (p) {
      var files = (typeof window.ptfPettyRecordFiles === 'function' ? window.ptfPettyRecordFiles(p) : (p.files || [])).map(function (f) { return f.key ? '<a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key) + '\')">📎' + escP(f.name || 'فایل') + '</a>' : (f.url ? '<a href="javascript:void(0)" onclick="ptfPettyOpenLegacyUrl(\'' + ptfOnClickArg(f.url) + '\')">📎' + escP(f.name || 'سند قدیمی') + '</a>' : ''); }).join(' ');
      /* UR-11: دوره‌های جدید بازه [from,to] دارند؛ قدیمی‌ها فقط month (سازگاری) */
      var rng = (p.from && p.to) ? ('از ' + p.from + ' تا ' + p.to) : ('ماه ' + (p.month || '-'));
      var arg = (p.from && p.to) ? (escP(p.from) + '|' + escP(p.to)) : escP(p.month || '');
      var acts = '<button class="bt bt-o" style="padding:4px 10px;font-size:12px" onclick="ptfPettyPeriodReport(\'' + arg + '\')">📊 گزارش دوره</button>' +
        '<button class="bt bt-o" style="padding:4px 10px;font-size:12px;color:#1d4ed8" onclick="ptfPettyPeriodCombinedPdf(\'' + arg + '\')" title="گزارش + رسیدها در یک PDF با شناسهٔ هر رسید">📎 PDF تلفیقی</button>';
      if (isAccountant() && p.st === 'referred') acts += '<button class="bt" style="padding:4px 10px;font-size:12px;background:#059669" onclick="pettyPeriodRegistered(\'' + p.cd + '\')">ثبت در حسابداری</button>';
      if (isTreasurer() && p.st === 'referred') acts += '<button class="bt bt-o" style="padding:4px 10px;font-size:12px" onclick="pettyAttachBank(\'' + p.cd + '\')">پیوست صورتحساب</button>';
      var st = p.st === 'registered' ? '<span class="bd b-st4">ثبت‌شده</span>' : '<span class="bd" style="background:#dbeafe;color:#1d4ed8">ارجاع‌شده</span>';
      return '<div style="background:#fff;border:1px solid var(--brd);border-radius:12px;padding:9px 12px;margin-bottom:6px;font-size:12.5px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><span><b>دوره ' + escP(rng) + '</b> — ' + st + '<br><small style="color:#64748b">گردش: ' + money(p.totalOut || 0) + ' | شارژ: ' + money(p.charges || 0) + ' | مانده: ' + money(p.balance || 0) + ' | ' + escP(p.t || '') + '</small>' + (files ? '<br><small>' + files + '</small>' : '') + '</span><span>' + acts + '</span></div>';
    }).join('');
    el.innerHTML = '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:14px;padding:10px 12px"><b style="font-size:13px"> دوره‌های گزارش تنخواه</b>' +
      (role === 'accountant' ? '<small style="color:#64748b;margin-right:8px;font-size:11px">فقط دوره‌های ارجاع‌شده به شما</small>' : '') +
      '<div style="margin-top:8px">' + (rows || '<small style="color:#94a3b8">دوره‌ای ارجاع نشده</small>') + '</div>' +
      (filtered.length > shownPeriods.length
        ? '<div style="text-align:center;margin-top:8px"><button class="bt bt-o" style="font-size:12px;color:#b45309;border-color:#fde68a" onclick="ptfPettyMorePeriods()"> نمایش ' + Math.min(PER_PERIOD_PAGE, filtered.length - shownPeriods.length) + ' دورهٔ دیگر (' + shownPeriods.length + ' از ' + filtered.length + ')</button></div>'
        : '') +
      '</div>';
  }
  window.ptfPettyMorePeriods = function () { window._ptfPeriodPage = (window._ptfPeriodPage || 0) + 1; renderPeriods(); };

  window.renderPetty = function () {
    renderAccountBox(); renderPeriods();
    var el = document.getElementById('ptWrap');
    if (!el) return;
    var me = curSession();
    var all = getData(PETTY_KEY);
    var sel = document.getElementById('ptFilter');
    if (sel && sel.options.length <= 1) {
      var names = {};
      all.forEach(function (x) { names[x.by] = true; });
      Object.keys(names).forEach(function (n) { sel.insertAdjacentHTML('beforeend', '<option value="' + escP(n) + '">' + escP(n) + '</option>'); });
    }
    var filter = sel ? sel.value : '';
    var list = all.filter(function (x) {
      if (!canAll()) return x.by === me.name;
      return !filter || x.by === filter;
    });
    /* UR-2026-08-01-07: سورت تنخواه (تاریخ/مبلغ/ثبت‌کننده) */
    if (window.ptfRegisterSortable) window.ptfRegisterSortable('petty', {
      getters: { t: function (x) { return x.t || ''; }, amt: function (x) { return +x.amt || 0; }, by: function (x) { return x.by || ''; } },
      render: renderPetty
    });
    list = (typeof window.ptfSorted === 'function') ? window.ptfSorted('petty', list) : list;
    var sm = document.getElementById('ptSummary');
    if (sm) {
      if (isMgr() || isTreasurer()) {
        var per = window.ptfPettyPendingByUser();
        var chips = Object.keys(per).map(function (n) { return '<span style="background:#fff7ed;border:1px solid #fdba74;border-radius:999px;padding:5px 12px;font-size:12px"><b>' + escP(n) + '</b>: ' + money(per[n]) + '</span>'; }).join(' ');
        var tot = Object.keys(per).reduce(function (s, n) { return s + per[n]; }, 0);
        sm.innerHTML = '<div style="background:#fff;border:1px solid var(--brd);border-radius:12px;padding:10px 14px"><b style="font-size:13px">مطالبات تنخواه تسویه‌نشده: ' + money(tot) + '</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' + (chips || '<span style="color:#94a3b8;font-size:12px">موردی نیست</span>') + '</div></div>';
      } else {
        var mine = all.filter(function (x) { return x.by === me.name && x.st !== 'settled' && x.st !== 'void'; }).reduce(function (s, x) { return s + (+x.amt || 0); }, 0);
        sm.innerHTML = '<div style="background:#fff;border:1px solid var(--brd);border-radius:12px;padding:10px 14px;font-size:13px">💰 مطالبات تنخواه شما (در انتظار تسویه): <b>' + money(mine) + '</b></div>';
      }
    }
    /* v34.39.46 (FINHUB-PERF — گزارش کندی کارفرما): صفحه‌بندی فهرست تنخواه — ۵۰ رکورد
       در هر گام (هم‌خانواده فهرست تأمین‌کنندگان، v34.7.91). در مقیاس صدها/هزاران رکورد،
       رندر یکجای همهٔ کارت‌ها پنل را فریز می‌کرد. تغییر فیلتر/جستجو صفحه را صفر می‌کند. */
    var _sortSig = '';
    try { var _ss = (window.ptfSortState || {}).petty; if (_ss && _ss.key) _sortSig = _ss.key + ':' + _ss.dir; } catch (eSrt) {}
    var _pageSig = filter + '|' + _sortSig; /* تغییر فیلتر یا سورت → بازگشت به صفحهٔ اول */
    if (_pageSig !== window._pttyPageSig) { window._pttyPage = 0; window._pttyPageSig = _pageSig; }
    var per = 50;
    var page = window._pttyPage || 0;
    if (page > 0 && page * per >= list.length) page = Math.max(0, Math.ceil(list.length / per) - 1);
    window._pttyPage = page;
    var shown = list.slice(0, (page + 1) * per);
    el.innerHTML = shown.map(function (x) {
      var files = (typeof window.ptfPettyRecordFiles === 'function' ? window.ptfPettyRecordFiles(x) : (x.files || [])).map(function (f) { return f.key ? '<a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key) + '\')" style="color:#0e7490">📎' + escP(f.name || 'فایل') + '</a>' : (f.url ? '<a href="javascript:void(0)" onclick="ptfPettyOpenLegacyUrl(\'' + ptfOnClickArg(f.url) + '\')" style="color:#0e7490">📎' + escP(f.name || 'سند قدیمی') + '</a>' : ''); }).join(' ');
      var isVoid = x.st === 'void';
      var canEdit = !isVoid && ((x.by === me.name) || canAll());
      var acts = '';
      if (canEdit) {
        acts = '<button class="bt bt-o" style="padding:3px 8px;font-size:11px" onclick="pettyEdit(\'' + x.cd + '\')">✏️</button>' +
               '<button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#0e7490" onclick="ptfPettyFilesUi(\'' + x.cd + '\')" title="مدیریت اسناد (مشاهده/حذف/افزودن)">📎 اسناد</button>' +
               '<button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#dc2626" onclick="pettyDel(\'' + x.cd + '\')">🗑️</button>';
      }
      /* فاز ۲ / گام ۸: رفع باگ نمایشی — رکورد ابطال‌شده باید صریحاً با برچسب
         «ابطال شد» دیده شود و دکمه‌های ویرایش/حذف/تسویه رویش ظاهر نشوند. */
      return '<div style="background:' + (isVoid ? '#fef2f2' : '#fff') + ';border:1px solid ' + (isVoid ? '#fecaca' : 'var(--brd)') + ';border-radius:12px;padding:11px 13px;margin-bottom:7px' + (isVoid ? ';opacity:0.75' : '') + '">' +
        '<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center">' +
        '<span style="font-size:13px"><b' + (isVoid ? ' style="text-decoration:line-through;color:#94a3b8"' : '') + '>' + money(x.amt) + '</b> — ' + escP(x.cat) + (x.payMode === 'direct' ? ' <span class="bd b-st4">پرداخت مستقیم</span>' : '') + (x.rfq ? ' <small style="color:#0e7490">(' + escP(x.rfq) + ')</small>' : '') +
        '<br><small style="color:#64748b">' + escP(x.t) + ' | ' + escP(x.by) + (x.desc ? ' — ' + escP(x.desc) : '') + '</small>' + (files ? '<br><small>' + files + '</small>' : '') +
        (x.st === 'settled' ? '<br><small style="color:#059669">✔ تسویه: ' + escP(x.settledT || '') + ' — سند: ' + escP(x.settleDoc || '-') + ' (' + escP(x.settledBy || '') + ')</small>' : '') +
        (isVoid ? '<br><small style="color:#dc2626">⛔ ابطال شد: ' + escP(x.voidAt || '') + ' — دلیل: ' + escP(x.voidReason || '-') + ' (' + escP(x.voidBy || '') + ')</small>' : '') +
        ((x.amountCorrections || []).length ? '<br><small style="color:#7c3aed">✏️ اصلاح مبلغ: ' + x.amountCorrections.map(function (c) { return money(c.from) + ' → ' + money(c.to) + ' (' + escP(c.reason) + ')'; }).join('، ') + '</small>' : '') + '</span>' +
        '<span style="display:flex;gap:5px;align-items:center">' + acts +
        (isVoid ? '<span class="bd" style="background:#fee2e2;color:#b91c1c">ابطال شد</span>' : (x.st === 'settled' ? '<span class="bd b-st4">تسویه شد</span>' : (isTreasurer() ? '<button class="bt" style="padding:4px 11px;font-size:12px;background:#059669" onclick="pettySettle(\'' + x.cd + '\')">✔ تسویه از حساب</button>' : '<span class="bd" style="background:#fef3c7;color:#b45309">در انتظار تسویه</span>'))) + '</span>' +
        '</div></div>';
    }).join('') || (window.CRMComponents ? CRMComponents.createEmptyState({
      icon: '💵',
      title: 'هنوز هزینه‌ای ثبت نشده',
      description: 'اولین هزینه خود را ثبت کنید تا گزارش‌های مالی دقیق‌تری داشته باشید.',
      actionText: '💵 ثبت هزینه جدید',
      actionCallback: function() { /* TODO: Open new expense form */ }
    }) : '<div style="text-align:center;color:#94a3b8;padding:22px">هزینه‌ای ثبت نشده</div>');
    if (list.length > shown.length) {
      el.innerHTML += '<div style="text-align:center;padding:8px"><button class="bt bt-o" style="font-size:12px;color:#b45309;border-color:#fde68a" onclick="ptfPettyMore()">⬇ نمایش ' +
        Math.min(per, list.length - shown.length) + ' مورد دیگر (' + shown.length + ' از ' + list.length + ')</button></div>';
    }
  };
  window.ptfPettyMore = function () { window._pttyPage = (window._pttyPage || 0) + 1; renderPetty(); };

  /* نرمال‌ساز اسناد قدیمی تنخواه. در نسخه‌های مختلف فایل به صورت files[]، file،
     docs، attachments، receipt، کلید رشته‌ای، URL/DataURL یا نام‌های متفاوت key
     ذخیره شده است. همه مصرف‌کننده‌ها باید فقط از این projection بخوانند. */
  window.ptfPettyRecordFiles = function (record) {
    var out = [], seen = {}, visited = [];
    var containers = ['files','file','docs','documents','attachments','attachment','receipts','receiptFiles','receipt','receiptImage','images','image','photos','photo','bankFile','bankFiles','settleFiles','settlementFiles','proofs','proof','uploads'];
    function looksLikeFileString(s) { return /^(data:|blob:|https?:\/\/)/i.test(s) || /^(petty|petty-period|uploads?|documents?|receipts?)\//i.test(s) || /\.(jpe?g|jfif|png|gif|webp|bmp|svg|avif|tiff?|pdf|heic|heif|docx?|xlsx?|csv)(?:$|[?#])/i.test(s); }
    function add(raw, hint) {
      if (raw == null || raw === '') return;
      if (Array.isArray(raw)) { raw.forEach(function (x) { add(x, hint); }); return; }
      if (typeof raw === 'string') {
        var s = raw.trim(); if (!s) return;
        if ((s.charAt(0) === '[' || s.charAt(0) === '{')) { try { add(JSON.parse(s), hint); return; } catch (eJson) {} }
        if (!looksLikeFileString(s)) return;
        raw = /^(data:|blob:|https?:\/\/)/i.test(s) ? { url: s, name: hint || '' } : { key: s, name: hint || s.split('/').pop() };
      }
      if (!raw || typeof raw !== 'object') return;
      if (visited.indexOf(raw) > -1) return;
      visited.push(raw);
      var key = raw.key || raw.objectKey || raw.storageKey || raw.s3Key || raw.fileKey || raw.docKey || raw.receiptKey || raw.path || raw.filePath || '';
      var url = raw.url || raw.src || raw.dataUrl || raw.dataURL || raw.previewUrl || raw.thumbUrl || raw.blobUrl || raw.receiptUrl || raw.docUrl || (typeof raw.thumbnail === 'string' ? raw.thumbnail : '') || (typeof raw.thumb === 'string' ? raw.thumb : '') || (typeof raw.preview === 'string' ? raw.preview : '');
      var b64 = raw.b64 || raw.base64 || '';
      var mime = raw.contentType || raw.mimeType || raw.mime || raw.type || '';
      if (!url && typeof raw.data === 'string' && /^(data:|blob:|https?:\/\/)/i.test(raw.data)) url = raw.data;
      if (!url && typeof raw.content === 'string' && /^data:/i.test(raw.content)) url = raw.content;
      if (!url && b64) url = String(b64).indexOf('data:') === 0 ? b64 : ('data:' + (mime || 'application/octet-stream') + ';base64,' + b64);
      var name = raw.name || raw.fileName || raw.filename || raw.originalName || raw.title || hint || (key ? String(key).split('/').pop() : '');
      if (!key && !url && containers.indexOf(hint) > -1) {
        Object.keys(raw).forEach(function (k) { if (containers.indexOf(k) < 0) add(raw[k], hint); });
      }
      if (key || url) {
        var id = String(key || url || '') || (String(name) + '|' + String(raw.size || ''));
        if (!seen[id]) {
          seen[id] = true;
          var f = {};
          Object.keys(raw).forEach(function (k) { f[k] = raw[k]; });
          f.key = String(key || ''); f.url = String(url || ''); f.name = String(name || key || 'سند');
          f.contentType = f.contentType || mime || ''; f.petId = f.petId || raw.documentId || raw.docId || '';
          out.push(f);
        }
      }
      containers.forEach(function (k) { if (raw[k] != null && raw[k] !== raw) add(raw[k], k); });
    }
    add(record, 'سند');
    return out;
  };
  window.ptfPettyOpenLegacyUrl = function (url) {
    url = String(url || '');
    if (!/^(data:(?:image\/|application\/(?:pdf|octet-stream|msword|vnd\.[^;,]+)|text\/csv)|blob:|https?:\/\/)/i.test(url)) { alert('نشانی سند قدیمی معتبر نیست'); return; }
    window.open(url, '_blank', 'noopener');
  };

  function ptfPettySyncLinkedDeal(rec, tx) {
    if (!rec || !rec.dealRef || typeof window.ptfPettyUpdateDealLink !== 'function') return;
    try { window.ptfPettyUpdateDealLink(rec, rec.dealRef, rec.dealRef); } catch (e) { console.warn('petty linked deal document sync:', e); }
    try { if (typeof renderDeals === 'function') renderDeals(); } catch (eR) {}
    try { if (typeof audit === 'function') audit('تنخواه', tx || 'همگام‌سازی سند هزینه لینک‌شده با پرونده', rec.cd || ''); } catch (eA) {}
  }

  function afterAddUpload(rec) {
    var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:440px">' +
      '<h3>📎 پیوست رسید/فاکتور پرداخت</h3><div id="ptyUp"></div>' +
      '<div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="bt" onclick="this.closest(\'.md-b\').remove();renderPetty()">تمام</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
    if (typeof attachUploadWidget === 'function') {
      attachUploadWidget('ptyUp', 'petty/' + rec.cd, function (f) {
        var a = getData(PETTY_KEY); var r = a.filter(function (x) { return x.cd === rec.cd; })[0];
        if (r) {
          r.files = r.files || [];
          /* UR-10: هر رسید شناسهٔ «سند N» می‌گیرد تا در PDF تلفیقی با ردیف گزارش مطابقت داده شود.
             شناسه فقط یک‌بار (اینجا) ساخته و روی خود فایل ذخیره می‌شود. */
          if (!f.petId) f.petId = window.ptfPettyNextPetId();
          r.petId = r.petId || f.petId;
          r.files.push(f); setData(PETTY_KEY, a);
          ptfPettySyncLinkedDeal(r, 'افزودن سند هزینه تنخواه لینک‌شده به پرونده');
        }
      }, function (key) {
        var a = getData(PETTY_KEY); var r = a.filter(function (x) { return x.cd === rec.cd; })[0]; if (!r) return;
        r.files = (r.files || []).filter(function (f) { return f && f.key !== key; });
        r._deletedFileKeys = (r._deletedFileKeys || []).concat([key]).filter(function (v, i, all) { return v && all.indexOf(v) === i; });
        setData(PETTY_KEY, a); ptfPettySyncLinkedDeal(r, 'حذف سند تازه‌افزوده‌شده هزینه تنخواه از پرونده');
      });
    }
  }

  /* AUD-09 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
     هنگام ثبت (pettyAdd)، اگر هزینه به یک پرونده‌ی فروش لینک شود، یک
     costEvent متناظر در deal.costEvents ساخته می‌شود (برای این‌که در سود
     پروژه لحاظ شود بدون دوباره‌شماری با OPEX). این تابع، عکس همان عملیات
     را انجام می‌دهد — دقیقاً مطابق الگوی درست موجود در opex.js#ptfOpexDel —
     تا وقتی رکورد تنخواه حذف/ابطال می‌شود، اثر یتیم آن هم از پرونده پاک شود. */
  function ptfPettyRemoveDealCostEvent(r) {
    if (!r || !r.dealRef) return;
    try {
      var ds = getData('ptf_crm_deals');
      var d = ds.filter(function (x) { return x.cd === r.dealRef; })[0];
      if (d) {
        d.costEvents = (d.costEvents || []).filter(function (x) { return x.cd !== r.cd; });
        if (typeof window.ptfDealCostTomb === 'function') window.ptfDealCostTomb(d, r.cd); /* v34.29.8: حذف ماندگار در merge */
        d.timeline = d.timeline || [];
        d.timeline.push({ t: faDateTime(), by: userName(), tx: '🗑 حذف/ابطال هزینه تنخواه لینک‌شده از پرونده: ' + money(r.amt) + ' — ' + (r.desc || r.cat) });
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', ds, { reason: 'w2' }); else setData('ptf_crm_deals', ds);
      }
    } catch (e) {}
  }
  /* v34.0.0-alpha (F4-5): لینک دوطرفهٔ تنخواه ↔ پرونده
     - costEvent از deal قدیمی حذف شود (اگر oldDealRef داده شده)
     - costEvent به deal جدید اضافه شود (اگر newDealRef داده شده) */
  window.ptfPettyUpdateDealLink = function (r, newDealRef, oldDealRef) {
    if (typeof window.ptfDealCostSync === 'function') {
      window.ptfDealCostSync({
        rec: r, source: 'petty', dealCd: newDealRef || '', prevDealCd: oldDealRef || '',
        by: userName(),
        addTx: '🔗 لینک هزینه تنخواه ' + (r.cd || '') + ' (' + money(r.amt) + ' — ' + (r.desc || r.cat || '') + ') به پرونده',
        removeTx: '🔗 حذف لینک هزینه تنخواه ' + (r.cd || '') + ' (' + money(r.amt) + ') از پرونده'
      });
      return;
    }
    try {
      var ds = getData('ptf_crm_deals') || [];
      var dirty = false;
      if (oldDealRef && oldDealRef !== newDealRef) {
        var od = ds.filter(function (x) { return x.cd === oldDealRef; })[0];
        if (od && od.costEvents) {
          var beforeCount = od.costEvents.length;
          od.costEvents = od.costEvents.filter(function (x) { return x.pettyCd !== r.cd && x.cd !== r.cd; });
          if (od.costEvents.length !== beforeCount) {
            od.timeline = od.timeline || [];
            od.timeline.push({ t: faDateTime(), by: userName(), tx: '🔗 حذف لینک هزینه تنخواه ' + r.cd + ' (' + money(r.amt) + ') از پرونده' });
            dirty = true;
          }
        }
      }
      if (newDealRef) {
        var nd = ds.filter(function (x) { return x.cd === newDealRef; })[0];
        if (nd) {
          nd.costEvents = nd.costEvents || [];
          nd.costEvents = nd.costEvents.filter(function (x) { return x.pettyCd !== r.cd && x.cd !== r.cd; });
          nd.costEvents.unshift({ cd: r.cd, amt: r.amt, cat: 'fromPetty', desc: '[تنخواه] ' + (r.desc || r.cat), by: r.by, t: r.t || faDateTime(), files: r.files || [], fromPetty: true, pettyCd: r.cd });
          nd.timeline = nd.timeline || [];
          nd.timeline.push({ t: faDateTime(), by: userName(), tx: '🔗 لینک هزینه تنخواه ' + r.cd + ' (' + money(r.amt) + ' — ' + (r.desc || r.cat) + ') به پرونده' });
          dirty = true;
        }
      }
      if (dirty) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', ds, { reason: 'w2' }); else setData('ptf_crm_deals', ds);
    } catch (eUd) { console.error('ptfPettyUpdateDealLink:', eUd); }
  };

  /* ============ F4-5: helper functions برای لینک دوطرفه تنخواه ↔ پرونده ============ */
  /* v34.0.0-alpha (F4-5): جلوگیری از ثبت تکراری + پیشنهاد هزینه‌های مرتبط */
  window.ptfPettyRelatedCosts = function (dealCd) {
    if (!dealCd) return [];
    return (getData(PETTY_KEY) || []).filter(function (p) { return p.dealRef === dealCd; });
  };
  window.ptfPettyWarnDuplicate = function (newRec) {
    if (!newRec || !newRec.cat) return null;
    var now = new Date().getTime();
    var ms30 = 30 * 24 * 60 * 60 * 1000;
    var candidates = (getData(PETTY_KEY) || []).filter(function (p) {
      if (p.cd === newRec.excludeCd) return false;
      if (p.st === 'void') return false;
      if (newRec.dealRef && p.dealRef !== newRec.dealRef) return false;
      if (!newRec.dealRef && p.dealRef) return false;
      if (p.cat !== newRec.cat) return false;
      if (Math.abs((+p.amt || 0) - (+newRec.amt || 0)) > ((+newRec.amt || 0) * 0.15)) return false;
      try {
        var pIso = (window.DateKit && window.DateKit.jToIso) ? window.DateKit.jToIso(p.t && p.t.split(' ')[0]) : '';
        if (pIso) {
          var pMs = new Date(pIso).getTime();
          if (Math.abs(now - pMs) > ms30) return false;
        }
      } catch (eTs) {}
      return true;
    });
    if (!candidates.length) return null;
    return candidates;
  };
  window.ptfPettyDealSummary = function (dealCd) {
    if (!dealCd) return '<small style="color:#64748b">💡 برای جلوگیری از ثبت تکراری، می‌توانید هزینه را به یک پروندهٔ فعال لینک کنید.</small>';
    var linked = window.ptfPettyRelatedCosts(dealCd);
    if (!linked.length) return '<small style="color:#64748b">📂 این پرونده هنوز هزینهٔ تنخواه لینک‌شده‌ای ندارد.</small>';
    var totalAmt = linked.reduce(function (s, p) { return s + (+p.amt || 0); }, 0);
    return '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:8px 10px;margin:6px 0;font-size:12px;color:#0c4a6e">📂 <b>' + linked.length + ' هزینهٔ تنخواه لینک‌شده</b> (جمع: ' + totalAmt.toLocaleString('fa-IR') + ' ریال)</div>';
  };

  window.pettyAdd = function () {
    try{ var curM = (typeof faMonthNow==='function'?faMonthNow():'').split('/')[0]; if(curM && isFiscalLocked(curM)){ alert('🔒 سال مالی '+curM+' قفل است - ثبت هزینه در سال قفل‌شده مجاز نیست.'); return; } }catch(e){}
    var dealOpts = '<option value="">— مستقل از پرونده فروش —</option>' + (getData('ptf_crm_deals') || []).filter(function (d) { return d.wonOffer && d.st !== 'archived'; }).map(function (d) { return '<option value="' + escP(d.cd) + '">' + escP(d.inqNo || d.cd) + ' — ' + escP(d.buyerCo || '') + '</option>'; }).join('');
    ptfDialog({
      title: '💵 ثبت هزینه تنخواه',
      body: '<div style="font-size:12.5px;color:#475569;line-height:1.8;margin-bottom:8px">هزینهٔ تنخواه را ثبت کنید. در صورت لینک به پروندهٔ فعال، در سود پروژه لحاظ می‌شود.</div>' +
        '<div id="ptyDealSummarySlot">' + window.ptfPettyDealSummary('') + '</div>' +
        '<div id="ptyDupWarnSlot" style="display:none;background:#fef3c7;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;margin-top:6px;font-size:12px;color:#92400e"></div>',
      fields: [
        { id: 'amt', label: 'مبلغ (ریال)', type: 'number', required: true, dir: 'ltr' },
        { id: 'cat', label: 'نوع هزینه', type: 'select', options: CATS.map(function (c) { return { v: c, lb: c }; }) },
        { id: 'rfq', label: 'مربوط به درخواست/پرونده (اختیاری)', placeholder: 'مثال: PTF-RFQ-7K3MW-P9X2R', dir: 'ltr' },
        { id: 'dealRef', label: 'مربوط به کدام پرونده فروش؟ (اختیاری)', type: 'select', optionsHtml: dealOpts,
          onchange: 'try{var s=document.getElementById("ptyDealSummarySlot");if(s)s.innerHTML=ptfPettyDealSummary(this.value);}catch(e){}' },
        { id: 'desc', label: 'توضیح', type: 'textarea', rows: 2, required: true,
          oninput: 'try{var w=document.getElementById("ptyDupWarnSlot");if(!w)return;var deal=document.getElementById("ptfF3");var amt=document.getElementById("ptfF0");var cat=document.getElementById("ptfF1");var rec={cat:cat&&cat.value,amt:amt&&(+amt.value||0),desc:this.value,dealRef:deal&&deal.value};var dups=ptfPettyWarnDuplicate(rec);if(dups&&dups.length){var html="⚠️ <b>"+dups.length+" هزینهٔ مشابه</b> در ۳۰ روز اخیر یافت شد:<br>";dups.slice(0,3).forEach(function(p){html+="<div style=&quot;padding:3px 0;border-top:1px dashed #fde68a&quot;>• <b>"+p.cat+"</b> — "+(+p.amt).toLocaleString("fa-IR")+" ریال — "+escP(p.desc||"")+" ("+escP(p.t||"")+")</div>"});html+="<div style=&quot;margin-top:5px;font-size:11.5px&quot;>اگر تکراری است، «انصراف» بزنید.</div>";w.style.display="block";w.innerHTML=html;}else{w.style.display="none";}}catch(e){}' }
      ],
      okText: 'ثبت و پیوست مدرک',
      onOk: function (v) {
        var rec = { cd: genCode('PTY'), amt: toNum(v.amt), cat: v.cat, rfq: v.rfq, dealRef: v.dealRef||'', desc: v.desc, by: userName(), t: faDateTime(), iso: isoNow(), month: faMonthNow(), st: 'open', files: [] };
        var all = getData(PETTY_KEY); all.unshift(rec);
        if (setData(PETTY_KEY, all) === false) { alert('⛔ هزینه روی حافظهٔ پایدار این دستگاه ذخیره نشد؛ تب را نبندید و پس از رفع خطا دوباره ثبت کنید.'); return; }
        // v30.5: اگر به پرونده لینک شد، costEvents بساز تا در سود پروژه بیاید ولی دوباره‌شماری نشود
        if(rec.dealRef){
          try { window.ptfPettyUpdateDealLink(rec, rec.dealRef, ''); } catch (e) {}
        }
        audit('تنخواه', 'ثبت هزینه/مطالبه تنخواه ' + money(rec.amt) + ' — ' + v.cat + (rec.dealRef?' [لینک پرونده '+rec.dealRef+']':''), rec.cd);
        renderPetty(); afterAddUpload(rec);
        if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave({ key: PETTY_KEY, id: rec.cd, label: 'هزینه تنخواه' }); else if (typeof ptfToast === 'function') ptfToast('🟡 هزینه روی این دستگاه ثبت شد؛ در انتظار تأیید سرور…', 'info');
      }
    });
  };

  window.pettyDirectPay = function () {
    if (!isTreasurer()) { alert('⛔ فقط تنخواه‌گردان'); return; }
    try{ var curM = (typeof faMonthNow==='function'?faMonthNow():'').split('/')[0]; if(curM && isFiscalLocked(curM)){ alert('🔒 سال مالی '+curM+' قفل است'); return; } }catch(e){}
    ptfDialog({
      title: '💳 پرداخت مستقیم از حساب تنخواه',
      fields: [
        { id: 'amt', label: 'مبلغ پرداخت', type: 'number', required: true, dir: 'ltr' },
        { id: 'cat', label: 'نوع هزینه', type: 'select', options: CATS.map(function (c) { return { v: c, lb: c }; }) },
        { id: 'doc', label: 'شماره/شرح سند پرداخت', required: true },
        { id: 'desc', label: 'شرح هزینه', type: 'textarea', rows: 2, required: true }
      ],
      okText: 'ثبت پرداخت مستقیم',
      onOk: function (v) {
        var amt = toNum(v.amt); if (!ensureBalance(amt)) return;
        var rec = { cd: genCode('PTY'), amt: amt, cat: v.cat, desc: v.desc, by: userName(), t: faDateTime(), iso: isoNow(), month: faMonthNow(), st: 'settled', payMode: 'direct', settleDoc: v.doc, settledBy: userName(), settledT: faDateTime(), files: [] };
        var tx = addTx('direct', amt, v.doc || v.desc, rec.cd, { cat: v.cat }); rec.acctTx = tx.cd;
        var all = getData(PETTY_KEY); all.unshift(rec); setData(PETTY_KEY, all);
        audit('تنخواه', 'پرداخت مستقیم از حساب تنخواه ' + money(amt), rec.cd);
        renderPetty(); afterAddUpload(rec);
      }
    });
  };

  window.pettyCharge = function () {
    if (!isTreasurer()) { alert('⛔ فقط تنخواه‌گردان'); return; }
    try{ var curM = (typeof faMonthNow==='function'?faMonthNow():'').split('/')[0]; if(curM && isFiscalLocked(curM)){ alert('🔒 سال مالی '+curM+' قفل است'); return; } }catch(e){}
    ptfDialog({
      title: '➕ شارژ حساب تنخواه',
      fields: [
        { id: 'amt', label: 'مبلغ شارژ', type: 'number', required: true, dir: 'ltr' },
        { id: 'doc', label: 'شماره/شرح سند واریز', required: true },
        { id: 'desc', label: 'توضیح', placeholder: 'مثال: شارژ تنخواه تیرماه' }
      ],
      okText: 'ثبت شارژ',
      onOk: function (v) {
        var tx = addTx('charge', toNum(v.amt), v.doc || v.desc, '', { doc: v.doc });
        audit('تنخواه', 'شارژ حساب تنخواه ' + money(tx.amt), tx.cd);
        renderPetty();
        if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave('شارژ روی این دستگاه ثبت شد'); else if (typeof ptfToast === 'function') ptfToast('شارژ حساب ثبت شد', 'ok');
      }
    });
  };

  window.pettySettle = function (cd) {
    if (!isTreasurer()) { alert('⛔ فقط تنخواه‌گردان'); return; }
    var rr = (getData(PETTY_KEY) || []).filter(function (x) { return x.cd === cd; })[0];
    if (!rr) return;
    /* P0-1 FIX: جلوگیری از تسویه تکراری — اگر قبلاً settled/void شده، مسدود شود */
    if (rr.st === 'settled') { alert('⛔ این هزینه قبلاً تسویه شده است (سند: ' + (rr.settleDoc || '-') + '). برای اصلاح از ویرایش استفاده کنید.'); return; }
    if (rr.st === 'void') { alert('⛔ این هزینه ابطال شده است و قابل تسویه نیست.'); return; }
    if (!ensureBalance(rr.amt)) return;
    ptfDialog({
      title: '✔ تسویه از حساب تنخواه',
      fields: [{ id: 'doc', label: 'شماره/شرح سند پرداخت', required: true, placeholder: 'مثال: حواله بانکی 12345' }],
      okText: 'ثبت تسویه',
      onOk: function (v) {
        var all = getData(PETTY_KEY); var r = all.filter(function (x) { return x.cd === cd; })[0]; if (!r) return;
        /* P0-1 FIX: re-check بعد از باز شدن دیالوگ (race condition: کاربر دیگری ممکن است در همین لحظه تسویه کرده باشد) */
        if (r.st === 'settled') { alert('⛔ این هزینه در همین لحظه توسط کاربر دیگری تسویه شد.'); return; }
        if (r.st === 'void') { alert('⛔ این هزینه ابطال شده است.'); return; }
        if (!ensureBalance(r.amt)) return;
        var tx = addTx('settle', r.amt, v.doc, cd, { to: r.by });
        r.st = 'settled'; r.settleDoc = v.doc; r.settledBy = userName(); r.settledT = faDateTime(); r.acctTx = tx.cd;
        setData(PETTY_KEY, all);
        audit('تنخواه', 'تسویه هزینه از حساب تنخواه با سند ' + v.doc + ' — ' + money(r.amt), cd);
        var uname = userToUsername(r.by);
        if (typeof notify === 'function') notify({ toUsers: [uname].filter(Boolean), title: '✔ هزینه تنخواه ' + money(r.amt) + ' شما تسویه شد (سند: ' + v.doc + ')', kind: 'petty', channels: ['cart'] });
        renderPetty();
      }
    });
  };

  window.pettyEdit = function (cd) {
    var all = getData(PETTY_KEY);
    var r = all.filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    if (r.st === 'void') { alert('⛔ این رکورد ابطال شده است و قابل ویرایش نیست.'); return; }
    var me = curSession();
    if ((r.by !== me.name) && !canAll()) { alert('⛔ فقط ثبت‌کننده یا مدیر می‌تواند ویرایش کند'); return; }
    /* فاز ۲ / گام ۸ (رفع درخواست کارفرما — اصلاح مبلغ اشتباه هزینه‌ی تسویه‌شده):
       اصلاح مبلغ رکورد تسویه‌شده/پرداخت‌مستقیم فقط برای مدیر/تنخواه‌گردان
       مجاز است، چون باید هم‌زمان تراکنش حساب تنخواه (ptf_crm_petty_tx)
       اصلاح شود تا موجودی حساب با رکورد هزینه ناهماهنگ نماند. */
    var isSettledAmountChange = r.st === 'settled';
    /* v34.0.0-alpha (F4-5): dealOpts برای فیلد dealRef در ویرایش */
    var dealOpts = '<option value="">— مستقل از پرونده فروش —</option>' + (getData('ptf_crm_deals') || []).filter(function (d) { return d.wonOffer && d.st !== 'archived'; }).map(function (d) { return '<option value="' + escP(d.cd) + '"' + (d.cd === r.dealRef ? ' selected' : '') + '>' + escP(d.inqNo || d.cd) + ' — ' + escP(d.buyerCo || '') + '</option>'; }).join('');
    ptfDialog({
      title: '✏️ ویرایش هزینه تنخواه — ' + cd,
      body: (isSettledAmountChange ? '⚠️ این هزینه تسویه شده است. اصلاح مبلغ فقط برای مدیر/تنخواه‌گردان مجاز است و تراکنش حساب تنخواه هم به‌طور هم‌زمان اصلاح می‌شود.' : '') +
        '<div id="ptyDealSummarySlot">' + window.ptfPettyDealSummary(r.dealRef || '') + '</div>',
      fields: [
        { id: 'amt', label: 'مبلغ (ریال)', type: 'number', value: r.amt, required: true, dir: 'ltr' },
        { id: 'cat', label: 'نوع هزینه', type: 'select', value: r.cat, options: CATS.map(function (c) { return { v: c, lb: c }; }) },
        { id: 'rfq', label: 'مربوط به درخواست/پرونده (اختیاری)', value: r.rfq || '', placeholder: 'مثال: PTF-RFQ-7K3MW-P9X2R', dir: 'ltr' },
        { id: 'dealRef', label: 'مربوط به کدام پرونده فروش؟ (اختیاری)', type: 'select', optionsHtml: dealOpts,
          onchange: 'try{var s=document.getElementById("ptyDealSummarySlot");if(s)s.innerHTML=ptfPettyDealSummary(this.value);}catch(e){}' },
        { id: 'desc', label: 'توضیح', type: 'textarea', rows: 2, value: r.desc || '', required: true }
      ].concat(isSettledAmountChange ? [{ id: 'reason', label: 'دلیل اصلاح مبلغ تسویه‌شده *', type: 'textarea', rows: 2, required: true, placeholder: 'مثال: مبلغ اشتباه وارد شده بود' }] : []),
      okText: 'ذخیره تغییرات',
      onOk: function (v) {
        var amt = toNum(v.amt);
        var amtChanged = amt !== r.amt;
        /* v34.0.0-alpha (F4-5): مدیریت تغییر dealRef */
        var newDealRef = v.dealRef || '';
        var dealRefChanged = newDealRef !== (r.dealRef || '');
        if (isSettledAmountChange && amtChanged) {
          if (!canAll()) { alert('⛔ اصلاح مبلغ هزینه‌ی تسویه‌شده فقط برای مدیر/تنخواه‌گردان مجاز است'); return; }
          if (!v.reason || !v.reason.trim()) { alert('⛔ دلیل اصلاح مبلغ الزامی است'); return; }
          try {
            var y = String((r.month || '').split('/')[0] || '').trim();
            if (y && isFiscalLocked(y)) { alert('🔒 سال مالی ' + y + ' قفل است - اصلاح مبلغ در سال قفل‌شده مجاز نیست. سند اصلاحی ثبت کنید.'); return; }
          } catch (e) {}
          var oldAmt = r.amt;
          /* هماهنگ‌سازی تراکنش حساب تنخواه (direct/settle) با مبلغ جدید تا موجودی حساب درست بماند */
          try {
            var txs = txAll();
            var tx = r.acctTx ? txs.filter(function (x) { return x.cd === r.acctTx; })[0] : null;
            if (!tx) tx = txs.filter(function (x) { return x.ref === r.cd && (x.type === 'direct' || x.type === 'settle'); })[0];
            if (tx) {
              tx.amt = amt;
              tx.desc = (tx.desc || '') + ' [اصلاح مبلغ: ' + money(oldAmt) + ' → ' + money(amt) + ' — ' + v.reason.trim() + ']';
              tx.correctedAt = faDateTime(); tx.correctedBy = userName();
              txSave(txs);
            }
          } catch (eTx) {}
          var oldDealRef = r.dealRef || '';
          r.amt = amt; r.cat = v.cat; r.rfq = v.rfq; r.desc = v.desc; r.editedT = faDateTime(); r.editedBy = userName();
          r.dealRef = newDealRef;
          r.amountCorrections = r.amountCorrections || [];
          r.amountCorrections.push({ from: oldAmt, to: amt, reason: v.reason.trim(), t: faDateTime(), by: userName() });
          setData(PETTY_KEY, all);
          if (dealRefChanged || newDealRef) { try { window.ptfPettyUpdateDealLink(r, newDealRef, oldDealRef); } catch (eU) { console.warn('updateDealLink:', eU); } }
          audit('تنخواه', 'اصلاح مبلغ هزینه تسویه‌شده ' + cd + ' — ' + money(oldAmt) + ' → ' + money(amt) + ' — دلیل: ' + v.reason.trim() + (dealRefChanged ? ' [لینک پرونده: ' + (newDealRef || 'حذف') + ']' : ''), cd);
          renderPetty();
          if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave('مبلغ روی این دستگاه اصلاح شد'); else if (typeof ptfToast === 'function') ptfToast('مبلغ اصلاح شد', 'ok');
          return;
        }
        var oldDealRef2 = r.dealRef || '';
        r.amt = amt; r.cat = v.cat; r.rfq = v.rfq; r.desc = v.desc; r.editedT = faDateTime(); r.editedBy = userName();
        r.dealRef = newDealRef;
        setData(PETTY_KEY, all);
        if (dealRefChanged) { try { window.ptfPettyUpdateDealLink(r, newDealRef, oldDealRef2); } catch (eU) { console.warn('updateDealLink:', eU); } }
        audit('تنخواه', 'ویرایش هزینه تنخواه ' + cd + ' — ' + money(amt) + (dealRefChanged ? ' [لینک پرونده: ' + (newDealRef || 'حذف شد') + ']' : ''), cd);
        renderPetty();
        if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave('هزینه روی این دستگاه ویرایش شد'); else if (typeof ptfToast === 'function') ptfToast('هزینه ویرایش شد', 'ok');
      }
    });
  };

  /* ================= v34.0.20-alpha (فاز ۱۸): مدیریت اسناد تنخواه =================
     مودال مشاهده/حذف/افزودن سند برای هر هزینهٔ تنخواه — رفع «فایل قابل مشاهده/حذف نیست». */
  window.ptfPettyFilesUi = function (cd) {
    var all = getData(PETTY_KEY);
    var r = all.filter(function (x) { return x.cd === cd; })[0];
    if (!r) {
      /* CHQ-DOC-002: اگر رکورد در localStorage محلی هنوز نیست (مثلاً همین الان از
         دستگاه/کاربر دیگر ثبت شده و pull دورهٔ ۲۰ثانیه‌ای هنوز نرسیده)، یک pull فوری
         بزن و یک‌بار دوباره امتحان کن — قبلاً این حالت بی‌صدا هیچ پنجره‌ای باز نمی‌کرد. */
      if (typeof window.ptfSyncPullNow === 'function' && !window._ptfPettyFilesRetrying) {
        window._ptfPettyFilesRetrying = true;
        window.ptfSyncPullNow(function () {
          window._ptfPettyFilesRetrying = false;
          var again = (getData(PETTY_KEY) || []).filter(function (x) { return x.cd === cd; })[0];
          if (again) window.ptfPettyFilesUi(cd);
          else alert('این رکورد تنخواه یافت نشد.');
        });
      } else {
        alert('این رکورد تنخواه یافت نشد.');
      }
      return;
    }
    var z = (typeof window.ptfTopZIndex === 'function') ? window.ptfTopZIndex(2750) : 2750;
    var rows = window.ptfPettyRecordFiles(r).map(function (f) {
      var key = String(f.key || '').replace(/[\\']/g, '');
      var open = key ? 'openStoredFile(\'' + key + '\')' : ('ptfPettyOpenLegacyUrl(\'' + ptfOnClickArg(f.url || '') + '\')');
      return '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed var(--brd);flex-wrap:wrap">' +
        '<a href="javascript:void(0)" onclick="' + open + '" style="color:#0e7490;flex:1;min-width:120px">📎 ' + escP(f.name || 'فایل') + '</a>' +
        (key ? '<button class="ba" style="color:#dc2626" onclick="pettyRemoveFile(\'' + ptfOnClickArg(cd) + '\',\'' + key + '\')">✕ حذف</button>' : '<small style="color:#94a3b8">سند قدیمی</small>') + '</div>';
    }).join('') || '<div style="color:#94a3b8;font-size:12px;padding:6px 0">سندی ثبت نشده است.</div>';
    var html = '<div class="md-b" id="ptfPettyFilesDlg" style="display:grid;z-index:' + z + '" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:560px">' +
      '<h3>📎 اسناد هزینهٔ تنخواه — ' + escP(r.cat || '') + ' ' + money(r.amt) + '</h3>' + rows +
      '<div id="ptyFilesUp" style="margin-top:10px"></div>' +
      '<div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="bt" onclick="document.getElementById(\'ptfPettyFilesDlg\').remove()">تمام</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
    window._ptfPettyFilesCd = cd;
    try { if (typeof attachUploadWidget === 'function') attachUploadWidget('ptyFilesUp', 'petty/' + cd, function (f) {
      var a = getData(PETTY_KEY); var rr = a.filter(function (x) { return x.cd === cd; })[0]; if (!rr) return;
      rr.files = rr.files || []; rr.files.push(f); rr.updatedAtISO = new Date().toISOString(); rr.updatedBy = userName(); setData(PETTY_KEY, a);
      ptfPettySyncLinkedDeal(rr, 'افزودن سند جدید تنخواه و نمایش آن در پرونده لینک‌شده');
      if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave('سند روی این دستگاه افزوده شد'); else if (typeof ptfToast === 'function') ptfToast('سند افزوده شد', 'ok');
      var d = document.getElementById('ptfPettyFilesDlg'); if (d) d.remove(); window.ptfPettyFilesUi(cd);
    }, function (key) {
      var a = getData(PETTY_KEY); var rr = a.filter(function (x) { return x.cd === cd; })[0]; if (!rr) return;
      rr.files = (rr.files || []).filter(function (f) { return f && f.key !== key; });
      rr._deletedFileKeys = (rr._deletedFileKeys || []).concat([key]).filter(function (v, i, all) { return v && all.indexOf(v) === i; });
      setData(PETTY_KEY, a); ptfPettySyncLinkedDeal(rr, 'حذف سند تازه‌افزوده‌شده و به‌روزرسانی پرونده لینک‌شده');
    }); } catch (eU) {}
    /* CHQ-DOC-002: اگر سندی از دستگاه/کاربر دیگر تازه ثبت شده و هنوز به این مرورگر
       نرسیده، یک pull فوری بزن و اگر تعداد اسناد واقعاً تغییر کرد، مودال را خودکار
       به‌روز کن — دیگر نیازی به رفتن به تب دیگر و برگشتن نیست. */
    if (typeof window.ptfAttachRefreshOnOpen === 'function') {
      window.ptfAttachRefreshOnOpen('ptfPettyFilesDlg', function () {
        var rr = (getData(PETTY_KEY) || []).filter(function (x) { return x.cd === cd; })[0];
        return window.ptfPettyRecordFiles(rr || {}).map(function (f) { return f.key || f.url || f.name; });
      }, function () { window.ptfPettyFilesUi(cd); });
    }
  };

  window.pettyRemoveFile = function (cd, key) {
    if (!confirm('این سند از تنخواه و فضای ابری حذف شود؟')) return;
    if (typeof window.ptfDeleteStoredFile !== 'function') { alert('سرویس حذف فایل آماده نیست؛ صفحه را تازه کنید.'); return; }
    window.ptfDeleteStoredFile(key, function (res) {
      if (!res.ok) { if (typeof ptfToast === 'function') ptfToast('⛔ سند حذف نشد: ' + res.error, 'warn'); else alert(res.error); return; }
      var a = getData(PETTY_KEY); var r = a.filter(function (x) { return x.cd === cd; })[0]; if (!r) return;
      r.files = (r.files || []).filter(function (f) { return f.key !== key; });
      r._deletedFileKeys = (r._deletedFileKeys || []).concat([key]).filter(function (v, i, all) { return v && all.indexOf(v) === i; });
      r.updatedAtISO = new Date().toISOString(); r.updatedBy = userName();
      setData(PETTY_KEY, a);
      ptfPettySyncLinkedDeal(r, 'حذف سند تنخواه و به‌روزرسانی پرونده لینک‌شده');
      if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave('حذف سند روی این دستگاه ثبت شد'); else if (typeof ptfToast === 'function') ptfToast('سند از رکورد و فضای ابری حذف شد', 'warn');
      var d = document.getElementById('ptfPettyFilesDlg'); if (d) d.remove(); window.ptfPettyFilesUi(cd);
    });
  };

  window.pettyDel = function (cd) {
    var all = getData(PETTY_KEY);
    var r = all.filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    var me = curSession();
    if ((r.by !== me.name) && !canAll()) { alert('⛔ فقط ثبت‌کننده یا مدیر می‌تواند حذف کند'); return; }
    try {
      var y = String((r.month||'').split('/')[0] || '').trim();
      if(!y && r.t) { var m = String(r.t||'').match(/^\d{4}\/\d{2}/); if(m) y=m[0].split('/')[0]; }
      if(y && typeof getData==='function'){
        var snaps=getData('ptf_crm_fiscal_snapshots')||[];
        if(snaps.some(function(s){ return String(s.year)===String(y) && s.locked; })){
          alert('🔒 سال مالی '+y+' قفل است - حذف هزینه تنخواه در سال قفل‌شده مجاز نیست. برای اصلاح، سند اصلاحی ثبت کنید.');
          return;
        }
      }
    } catch(e){}
    // v31.1 FIN-WF-009 / FIN-EX-04: ابطال به جای حذف فیزیکی برای settled
    if(r.st==='settled'){
      var reason=prompt('این هزینه تسویه شده است - دلیل ابطال؟','اشتباه ثبت');
      if(reason===null) return;
      if(!reason.trim()){ alert('دلیل الزامی است'); return; }
      try{
        var txAll=getData(TX_KEY)||[];
        var rev={ cd: genCode('PTX'), type: 'charge', amt: +r.amt||0, desc: 'ابطال: '+reason.trim()+' - هزینه '+r.cd, ref: r.cd, by: userName(), t: faDateTime(), iso: isoNow(), month: faMonthNow(), voidRef: r.cd };
        txAll.unshift(rev);
        setData(TX_KEY, txAll);
      }catch(e){}
      r.st='void'; r.voidAt=faDateTime(); r.voidBy=userName(); r.voidReason=reason.trim();
      setData(PETTY_KEY, all);
      /* AUD-09 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
         هزینه‌ی تنخواهِ ابطال‌شده دیگر نباید در سود پروژه‌ی لینک‌شده اثر
         بگذارد؛ الگو دقیقاً مثل opex.js#ptfOpexDel. */
      ptfPettyRemoveDealCostEvent(r);
      /* v34.0.0-alpha (F4-5): حذف costEvent مرتبط (اگر هنوز هست) */
      try { window.ptfPettyUpdateDealLink(r, '', r.dealRef); } catch (eU) { console.warn('updateDealLink void:', eU); }
      audit('تنخواه', 'ابطال هزینه تسویه‌شده '+cd+' — دلیل: '+reason.trim(), cd);
      renderPetty();
      if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave('ابطال روی این دستگاه ثبت شد'); else if(typeof ptfToast==='function') ptfToast('هزینه ابطال شد', 'ok');
      return;
    }
    if (!confirm('هزینه ' + money(r.amt) + ' (' + r.cat + ') حذف شود؟\nاین عمل قابل بازگشت نیست.')) return;
    setData(PETTY_KEY, all.filter(function (x) { return x.cd !== cd; }));
    /* AUD-09: همان دلیل بالا — رکورد از تنخواه حذف شد، پس costEvent متناظر در
       پرونده‌ی فروش لینک‌شده هم باید حذف شود، وگرنه هزینه‌ی «شبح» در سود
       پروژه باقی می‌ماند. */
    ptfPettyRemoveDealCostEvent(r);
    audit('تنخواه', 'حذف هزینه تنخواه ' + cd + ' — ' + money(r.amt), cd);
    renderPetty();
    if (typeof ptfConfirmCloudSave === 'function') ptfConfirmCloudSave('حذف هزینه روی این دستگاه ثبت شد'); else if (typeof ptfToast === 'function') ptfToast('هزینه حذف شد', 'warn');
  };

  /* ============ UR-11: دورهٔ بازه‌ای تنخواه — از آخرین ارجاع تا تاریخ انتخابی ============ */
  /* BUG-RANGE (۱۴۰۵/۰۸/۱۰): تاریخ رکورد باید مقاوم باشد — رکوردها ممکن است:
     ۱) t شمسی '1405/04/15 09:00'  ۲) t/dateISO میلادی '2026-07-06'  ۳) فقط month '1405/04'
     قبلاً فقط حالت ۱ خوانده می‌شد و بقیه از فیلتر بازه حذف می‌شدند → «هیچ اطلاعاتی در قالب تنخواه‌گردان». */
  /* v34.0.0-alpha (F4-13): تاریخ رکورد با دقت — تشخیص میلادی/شمسی بر اساس سال
     ریشه: padJalaliDate قبلی هر رشتهٔ YYYY/MM/DD را بدون تشخیص میلادی/شمسی normalize می‌کرد.
       اگر t میلادی بود (مثل '2026-07-22' یعنی ۱ مرداد ۱۴۰۵) و month شمسی بود
       (1405/05) → recDate برمی‌گشت '2026/07/22' (میلادی به جای شمسی).
       نتیجه: recDateCmp(d='2026/07/22', '1405/05/01') = عدد ۲۰۲۶۰۷۲۲ vs ۱۴۰۵۰۵۰۱
       → ۲۰۲۶۰۷۲۲ > ۱۴۰۵۰۵۰۱ (عدد بزرگ‌تر) → در بازه نیست → رکورد مرداد حذف شد!
     راه‌حل: ابتدا تشخیص میلادی/شمسی بر اساس سال (میلادی > ۱۹۰۰). سپس اگر میلادی، ابتدا به شمسی تبدیل شود. */
  function recDate(x) {
    if (!x) return '';
    function latinDigits(s) {
      return String(s || '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
        .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    }
    function padJalaliDate(s) {
      var m = String(s || '').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
      if (!m) return '';
      return m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2);
    }
    function fromYmd(raw0) {
      var raw = latinDigits(raw0).replace(/[\u200c\u200e\u200f\u202a-\u202e]/g, '').replace(/[،,]/g, ' ').trim();
      var first = raw.split(/\s+/)[0] || '';
      var m = first.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
      if (m) {
        var y = +m[1];
        var packed = m[1] + '/' + m[2] + '/' + m[3];
        if (y > 1900) {
          if (typeof ptfISOToJ === 'function') {
            try {
              var j = ptfISOToJ(m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2));
              if (j) { var s2 = padJalaliDate(j); if (s2) return s2; }
            } catch (eR1) {}
          }
          return '';
        }
        return padJalaliDate(packed);
      }
      var months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
      var named = latinDigits(raw).match(/(\d{1,2})\s*(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)\s*(\d{4})/);
      if (named) {
        var mi = months.indexOf(named[2]) + 1;
        return padJalaliDate(named[3] + '/' + mi + '/' + named[1]);
      }
      if (/^\d{4}-\d{2}-\d{2}/.test(first) && typeof ptfISOToJ === 'function') {
        try { var j2 = ptfISOToJ(first.slice(0, 10)); if (j2) return padJalaliDate(j2); } catch (eR) {}
      }
      return '';
    }
    var fields = [x.t, x.dateFa, x.date, x.dateISO, x.iso];
    for (var fi = 0; fi < fields.length; fi++) {
      if (!fields[fi]) continue;
      var hit = fromYmd(fields[fi]);
      if (hit) return hit;
    }
    var m2 = latinDigits(x.month || '').trim();
    var mp = padJalaliDate(m2 + '/01');
    if (mp) return mp;
    return '';
  }
  /* v34.0.0-alpha (F4-10): تبدیل تاریخ شمسی به عدد YYYYMMDD برای مقایسهٔ صحیح
     - قبلاً مقایسهٔ string بین "1405/5/1" و "1405/04/16" نتیجهٔ غلط می‌داد
     - حالا هر دو به عدد تبدیل می‌شوند: "14050401" < "14050416" → true (همیشه درست)
     - پشتیبان: اگر parse نشد، string comparison فقط برای فرمت normalize‌شدهٔ YYYY/MM/DD */
  function recDateNum(s) {
    if (!s || !/^\d{4}\/\d{2}\/\d{2}$/.test(s)) return 0;
    return +s.replace(/[\/\-]/g, '');
  }
  function recDateCmp(a, b) {
    var na = recDateNum(a), nb = recDateNum(b);
    if (na && nb) return na - nb;
    return String(a || '').localeCompare(String(b || ''));
  }
  function recTimeMin(x) {
    var raw = String((x && (x.t || x.iso || x.dateISO)) || '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    var tm = raw.match(/(?:T|\s)(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!tm) return 0;
    return (+tm[1]) * 60 + (+tm[2]);
  }
  function recSortStamp(x) {
    var d = recDate(x);
    if (!d) return 0;
    return recDateNum(d) * 10000 + recTimeMin(x);
  }
  function faTodayStr() {
    try { if (typeof faDate === 'function') return faDate(); } catch (e) {}
    try { if (typeof ptfTodayJ === 'function') return ptfTodayJ(); } catch (e) {}
    return '';
  }
  window.ptfPettyDayAfter = function (d) {
    if (!d) return '';
    var m = String(d).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
    if (!m) return d;
    var y = +m[1], mo = +m[2], day = +m[3] + 1;
    var dim = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29][mo - 1] || 30;
    if (day > dim) { day = 1; mo++; if (mo > 12) { mo = 1; y++; } }
    return y + '/' + String(mo).padStart(2, '0') + '/' + String(day).padStart(2, '0');
  };
  /* بازهٔ پیشنهادی دورهٔ جاری: از روزِ پس از «تا» آخرین دورهٔ ارجاع‌شده تا امروز (قابل تغییر دلخواه توسط کاربر) */
  window.ptfPettySuggestedRange = function () {
    var to = faTodayStr();
    var from = '';
    var periods = prAll().filter(function (p) { return p.st === 'referred' || p.st === 'registered'; });
    var last = periods[0] || {};
    if (last.to) from = window.ptfPettyDayAfter(last.to);
    else if (last.month) from = window.ptfPettyDayAfter(String(last.month).slice(0, 7) + '/31');
    if (!from && to) from = String(to).slice(0, 7) + '/01';
    return { from: from || '', to: to || '' };
  };
  /* UR-11: دیالوگ انتخاب بازهٔ دلخواه (از تاریخ/تا تاریخ — هر بازه‌ای مثل ۱۰ روزه، ۴۵ روزه و…) برای گزارش
     — با تقویم شمسی (ptfDatePicker) و پذیرش فرمت‌های رایج (1405/04/01 یا 1405-04-01) */
  window.ptfPettyNormDate = function (s) {
    var v = String(s || '').trim();
    /* تبدیل ارقام فارسی/عربی به لاتین (تقویم/کاربر ممکن است ۱۴۰۵ وارد کند) */
    v = v.replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
         .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    var m = v.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (!m) return v;
    return m[1] + '/' + String(+m[2]).padStart(2, '0') + '/' + String(+m[3]).padStart(2, '0');
  };
  /* v34.0.0-alpha (فاز ۴.۵): دیالوگ انتخاب بازه با DateKit.range
     - دو فیلد تاریخ (DateKit.picker با فلش‌های ناوبری fix شده)
     - quick-pick: امروز / ۷/۱۰/۱۵/۳۰ روز اخیر / این ماه / ماه قبل / امسال
     - range nav: جابجایی بازه با حفظ طول (−۱/۷ روز، −۱ ماه، +۱/۷ روز، +۱ ماه)
     - HTML modal سفارشی (نه ptfDialog) تا دکمه‌های ناوبری/quick-pick کار کنند
     - سازگاری: اگر DateKit هنوز لود نشده باشد، fallback به ptfDialog قدیمی */
  window.ptfPettyPeriodReportDialog = function () {
    var sg = window.ptfPettySuggestedRange();
    if (!window.DateKit) {
      /* fallback: اگر به هر دلیلی DateKit لود نشده (مثلاً نسخهٔ قدیمی کش) */
      ptfDialog({
        title: '📊 گزارش دورهٔ تنخواه — انتخاب بازه',
        body: 'بازهٔ دلخواه را انتخاب کنید (مثلاً ۱۰ روزه، ۴۵ روزه یا هر بازهٔ دیگر — بسته به مصرف تنخواه).',
        fields: [
          { id: 'from', label: 'از تاریخ', value: sg.from || '', required: true, dir: 'ltr', datePicker: true },
          { id: 'to', label: 'تا تاریخ', value: sg.to || '', required: true, dir: 'ltr', datePicker: true }
        ],
        okText: 'نمایش گزارش',
        onOk: function (v) {
          var from = window.ptfPettyNormDate(v.from), to = window.ptfPettyNormDate(v.to);
          if (!/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(from) || !/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(to)) { alert('⚠️ تاریخ‌ها را با فرمت 1405/04/01 وارد کنید (یا از دکمهٔ «انتخاب از تقویم» استفاده کنید).'); return; }
          if (from > to) { alert('⚠️ «از تاریخ» نمی‌تواند بعد از «تا تاریخ» باشد.'); return; }
          window.ptfPettyPeriodReport(from, to);
        }
      });
      return;
    }
    // FIX: اگر sg.from/to خالی بودند (مثلاً به دلیل نبودن دورهٔ قبلی)، از امروز به‌عنوان fallback استفاده کن
    var todayJ = (window.DateKit && window.DateKit.todayJ) ? window.DateKit.todayJ() : '';
    var fallbackFrom = todayJ ? (todayJ.slice(0, 7) + '/01') : '';  // اول ماه جاری
    var fallbackTo = todayJ;
    var initFrom = sg.from || fallbackFrom;
    var initTo = sg.to || fallbackTo;
    var widgetHtml = window.DateKit.range('ptfPettyFromJ', 'ptfPettyToJ', initFrom, initTo);
    var html = '<div class="md-b" style="display:grid;z-index:2700" onclick="if(event.target===this)this.remove()">' +
      '<div class="md" style="max-width:760px;max-height:90vh;overflow:auto">' +
        '<h3>📊 گزارش دورهٔ تنخواه — انتخاب بازه</h3>' +
        '<div style="font-size:12.5px;color:#475569;margin-bottom:10px;line-height:1.8">' +
          'بازهٔ دلخواه را انتخاب کنید. <b>quick-pick</b> برای بازه‌های رایج، و <b>دکمه‌های ناوبری</b> برای جابجایی سریع بازه فعلی با حفظ طول آن.' +
        '</div>' +
        widgetHtml +
        '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">' +
          '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف</button>' +
          '<button class="bt" onclick="ptfPettyRangeDialogGo()">📊 نمایش گزارش</button>' +
        '</div>' +
      '</div>' +
    '</div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };
  /* v34.0.0-alpha: handler دکمهٔ «نمایش گزارش» — مقادیر را از فیلدهای DateKit می‌خواند و validate می‌کند */
  window.ptfPettyRangeDialogGo = function () {
    var fEl = document.getElementById('ptfPettyFromJ');
    var tEl = document.getElementById('ptfPettyToJ');
    if (!fEl || !tEl) { alert('⚠️ فیلدهای تاریخ یافت نشد — صفحه را رفرش کنید.'); return; }
    var from = window.ptfPettyNormDate(fEl.value);
    var to = window.ptfPettyNormDate(tEl.value);
    if (!/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(from) || !/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(to)) {
      alert('⚠️ تاریخ‌ها را با فرمت 1405/04/01 وارد کنید (یا از دکمهٔ «انتخاب از تقویم» استفاده کنید، یا یکی از quick-pick ها را بزنید).');
      return;
    }
    if (from > to) { alert('⚠️ «از تاریخ» نمی‌تواند بعد از «تا تاریخ» باشد.'); return; }
    var md = document.querySelector('.md-b'); if (md) md.remove();
    window.ptfPettyPeriodReport(from, to);
  };
  /* کلید دوره: (from,to) → بازه | (month) → ماه | بدون آرگومان → دورهٔ جاری پیشنهادی */
  function ptfPettyPeriodKey(a, b) {
    /* UR-11 (رفع باگ): آرگومان می‌تواند یک رشتهٔ 'from|to' باشد (از renderPeriods) — split می‌شود */
    if (a && !b && String(a).indexOf('|') > -1) { var pr = String(a).split('|'); a = pr[0]; b = pr[1]; }
    if (a && b && String(a).length > 7) return { month: String(a).slice(0, 7), from: String(a), to: String(b), isRange: true };
    if (a) return { month: String(a), from: '', to: '', isRange: false };
    var sg = window.ptfPettySuggestedRange();
    return { month: sg.from ? sg.from.slice(0, 7) : faMonthNow(), from: sg.from, to: sg.to, isRange: !!(sg.from && sg.to) };
  }
  window.ptfPettyPeriodKey = ptfPettyPeriodKey;

  window.ptfPettyPeriodData = function (a, b) {
    var key = ptfPettyPeriodKey(a, b);
    var allP = getData(PETTY_KEY) || [], allT = txAll(), petty, tx;
    if (key.isRange) {
      /* v34.0.0-alpha (F4-6): رفع بحرانی — فیلتر recDate قبلی رکوردهایی که
         تاریخ دقیق `t` در بازه نبود را حذف می‌کرد (مثلاً اگر t = '2026-08-03'
         میلادی و بازه شمسی 1405/04/15 تا 1405/05/15 بود، recDate نمی‌توانست
         تبدیل کند و رکورد حذف می‌شد → "فقط هزینه آخر نمایش داده شد").
         منطق جدید:
         1) اگر تاریخ دقیق قابل استخراج باشد → مقایسه با بازه
         2) اگر نه ولی month در بازه باشد → نگه داشتن (fallback ماهانه) */
      var mFrom = key.from.slice(0, 7), mTo = key.to.slice(0, 7);
      function inRange(x) {
        var m = toLatinDigits(x.month || (x.t || '').slice(0, 7) || '').slice(0, 7);
        /* v34.0.15-alpha (فاز ۱۲ — رفع باگ «عدم نمایش هزینهٔ ماه بدون انتخاب روز اول»):
           قبلاً recDate هر رکوردی (حتی فقط‌ماه) را به روزِ اول ماه (مثلاً 1405/05/01) تبدیل
           می‌کرد و چون این مقدار در `if (d)` می‌افتاد، با تاریخِ دقیقِ بازه مقایسه می‌شد
           → اگر بازه از وسط ماه شروع می‌شد (مثلاً از 1405/05/15)، هزینهٔ همان ماه حذف می‌شد.
           راه‌حل: فقط وقتی مقایسهٔ دقیق انجام می‌شود که رکورد «تاریخ دقیق واقعی» دارد
           (t/date/dateISO/iso). اگر فقط `month` دارد (بدون تاریخ دقیق) → fallback ماهانه
           (ماهِ رکورد در بازه باشد → نگه دار). */
        var hasExact = !!(x.t || x.date || x.dateISO || x.iso || x.dateFa);
        var d = hasExact ? recDate(x) : '';
        if (hasExact && d) {
          return recDateCmp(d, key.from) >= 0 && recDateCmp(d, key.to) <= 0;
        }
        /* fallback: اگر تاریخ دقیق موجود نیست یا قابل استخراج نبود، ماه رکورد را با بازه مقایسه کن */
        return !!(m && m >= mFrom && m <= mTo);
      }
      petty = allP.filter(inRange);
      tx = allT.filter(inRange);
    } else {
      petty = allP.filter(function (x) { return recMonth(x) === key.month; });
      tx = allT.filter(function (x) { return recMonth(x) === key.month; });
    }
    var totalOut = tx.reduce(function (s, x) { return s + ((x.type === 'direct' || x.type === 'settle') ? +x.amt || 0 : 0); }, 0);
    var charges = tx.reduce(function (s, x) { return s + (x.type === 'charge' ? +x.amt || 0 : 0); }, 0);
    return { month: key.month, from: key.from, to: key.to, isRange: key.isRange, petty: petty, tx: tx, totalOut: totalOut, charges: charges, balance: window.ptfPettyBalance(), pending: window.ptfPettyPendingByUser() };
  };

  /* ============ UR-2026-08-01-09: گزارش کامل دورهٔ تنخواه (v2: با cd برای نگاشت ضمیمه) ============ */
  window.ptfPettyPeriodEvents = function (a, b) {
    var d = window.ptfPettyPeriodData(a, b), events = [];
    /* v34.0.2-alpha (گزارش دوره‌ای): رفع «ردیف‌های تکراری» — هر هزینهٔ تنخواه که
       تسویه/پرداخت‌مستقیم می‌شود، دو رکورد دارد: ردیف «هزینه» در ptf_crm_petty و
       تراکنش «تسویه از حساب»/«پرداخت مستقیم» در ptf_crm_petty_tx (با ref = شناسهٔ
       هزینه). قبلاً هر دو به‌عنوان ردیف مجزا چاپ می‌شدند → ظاهرِ «ردیف تکراری».
       حالا اگر تراکنش، همان پرداختِ یک هزینهٔ حاضر در همین دوره باشد، ردیفِ
       تراکنش حذف می‌شود و اطلاعات آن در ستون «نحوهٔ پرداخت» همان ردیف هزینه می‌آید.
       جمع‌ها دست نمی‌خورند (قبلاً هم جمع درست بود؛ فقط نمایش تکراری بود). */
    var pettyByCd = {};
    (d.petty || []).forEach(function (p) { if (p.cd) pettyByCd[p.cd] = 1; });
    (d.tx || []).forEach(function (x) {
      if ((x.type === 'direct' || x.type === 'settle') && x.ref && pettyByCd[x.ref]) return; /* همان پرداختِ هزینهٔ حاضر → حذف ردیف تکراری */
      var kind = x.type === 'charge' ? 'شارژ حساب' : x.type === 'direct' ? 'پرداخت مستقیم' : x.type === 'settle' ? 'تسویه از حساب' : (x.type || 'تراکنش');
      events.push({
        cd: x.cd,  /* v2: شناسه رکورد برای نگاشت file → row */
        t: x.t || x.date || '',
        desc: (x.note || x.desc || '') + (x.ref ? ' (' + x.ref + ')' : ''),
        by: x.by || '',
        amt: +x.amt || 0,
        kind: kind,
        status: x.type === 'charge' ? 'شارژ حساب' : (x.type === 'direct' ? 'پرداخت مستقیم از تنخواه' : (x.type === 'settle' ? 'تسویه از حساب' : ''))
      });
    });
    (d.petty || []).forEach(function (p) {
      /* UR-11: نحوهٔ پرداخت هر هزینه صریح است: مستقیم از تنخواه / تسویه‌شده با تاریخ و نام / در انتظار */
      var status = p.payMode === 'direct'
        ? 'پرداخت مستقیم از حساب تنخواه' + (p.settleDoc ? ' — سند: ' + p.settleDoc : '')
        : p.st === 'settled'
          ? 'تسویه در ' + (p.settledT || p.t || '') + ' توسط ' + (p.settledBy || p.by || '') + (p.settleDoc ? ' — سند: ' + p.settleDoc : '')
          : p.st === 'void' ? 'ابطال‌شده' : 'در انتظار تسویه';
      events.push({
        cd: p.cd,  /* v2: شناسه رکورد برای نگاشت file → row */
        t: p.t || '',
        desc: (p.cat || 'هزینه') + (p.desc ? ' — ' + p.desc : '') + (p.rfq ? ' (' + p.rfq + ')' : ''),
        by: p.by || '',
        amt: +p.amt || 0,
        kind: p.st === 'void' ? 'هزینه (ابطال‌شده)' : 'هزینه',
        status: status
      });
    });
    /* v34.0.12-alpha (فاز ۹ — گزارش دورهٔ تنخواه با ترتیب درست تاریخ): مرتب‌سازی قبلی فقط با
       `a.t` (رشتهٔ خام) انجام می‌شد؛ تاریخ‌ها در `t` با فرمت‌های ناهمگن‌اند (شمسی `1405/04/15`
       یا میلادی `2026-08-03` یا با ساعت). مقایسهٔ رشت‌های بین این فرمت‌ها ترتیب اشتباه می‌داد.
       حالا با recDate (نرمال‌سازی به شمسی YYYY/MM/DD) و recDateCmp (مقایسهٔ عددی YYYYMMDD) مرتب می‌شود؛
       رکوردِ بی‌تاریخ به انتها می‌رود. برای ثبات، رکوردهای هم‌تاریخ با cd/بدهکار مرتب می‌شوند. */
    events.sort(function (a, b) {
      var da = recDate(a) || '', db = recDate(b) || '';
      var c = recDateCmp(da, db);
      if (c !== 0) return c;
      /* هم‌تاریخ: رکوردِ دارای تاریخ دقیق زودتر (بی‌تاریخ آخر)؛ سپس ساعت همان روز؛ سپس شناسه */
      var ha = da ? 1 : 0, hb = db ? 1 : 0;
      if (ha !== hb) return hb - ha;
      var ta = recSortStamp(a), tb = recSortStamp(b);
      if (ta !== tb) return ta - tb;
      return String(a.cd || '').localeCompare(String(b.cd || ''));
    });
    events.forEach(function (e, i) { e.row = i + 1; });
    return events;
  };

  /* برچسب هدر دوره: «تنخواه‌گردان از تاریخ X تا تاریخ Y» یا «ماه …» (سازگاری با دادهٔ قدیمی) */
  window.ptfPettyRangeLabel = function (a, b) {
    var d = window.ptfPettyPeriodData(a, b);
    return (d.isRange && d.from && d.to) ? ('تنخواه‌گردان از تاریخ ' + d.from + ' تا تاریخ ' + d.to) : ('ماه ' + d.month);
  };

  /* جمع‌های زندهٔ دوره (هر لحظه از دادهٔ فعلی): خرج، شارژ، موجودی */
  window.ptfPettyPeriodTotals = function (a, b) {
    var d = window.ptfPettyPeriodData(a, b);
    var pettyOut = (d.petty || []).filter(function (p) { return p.st !== 'void'; }).reduce(function (s, p) { return s + (+p.amt || 0); }, 0);
    /* v34.0.2-alpha (گزارش دوره‌ای): جلوگیری از دوباره‌شماری پرداخت‌های مستقیم —
       رکورد «هزینهٔ مستقیم» در ptf_crm_petty هست و تراکنش direct (ref=شناسهٔ همان
       هزینه) هم در ptf_crm_petty_tx؛ قبلاً هر دو در totalOut می‌آمدند. حالا
       تراکنش‌های مستقیمی که به هزینهٔ حاضر در همین دوره وصل‌اند فقط یک بار
       (در pettyOut) شمرده می‌شوند. */
    var pettyByCd = {};
    (d.petty || []).forEach(function (p) { if (p.cd) pettyByCd[p.cd] = 1; });
    var directOut = (d.tx || []).filter(function (x) { return x.type === 'direct' && !(x.ref && pettyByCd[x.ref]); }).reduce(function (s, x) { return s + (+x.amt || 0); }, 0);
    /* BUG-TOTALS: موجودی شروع و پایان دوره — از تراکنش‌های قبل از بازه (شارژ/پرداخت/تسویه) */
    function txBalance(beforeDate) {
      return txAll().reduce(function (s, x) {
        var d0 = recDate(x);
        if (beforeDate && d0 && recDateCmp(d0, beforeDate) > 0) return s;
        var a = +x.amt || 0;
        if (x.type === 'charge') return s + a;
        if (x.type === 'direct' || x.type === 'settle') return s - a;
        return s;
      }, 0);
    }
    var fromDate = d.isRange ? d.from : '';
    var balanceStart = fromDate ? txBalance(window.ptfPettyDayAfter(fromDate)) : 0; /* قبل از شروع بازه (شامل روز شروع) */
    var balanceEnd = window.ptfPettyBalance(); /* موجودی لحظه‌ای کل */
    return { pettyOut: pettyOut, directOut: directOut, totalOut: pettyOut + directOut, charges: d.charges, balance: d.balance, balanceStart: balanceStart, balanceEnd: balanceEnd };
  };

  function ptfPettyRowHtml(e) {
    return '<tr><td>' + e.row + '</td><td>' + escP(e.t || '—') + '</td><td>' + escP(e.kind) + '</td><td>' + escP(e.desc || '—') + '</td><td>' + escP(e.by || '—') + '</td><td>' + escP(e.status || '—') + '</td><td>' + money(e.amt) + '</td></tr>';
  }
  /* BUG-TOTALS: ردیف‌های جمع در پایان جدول — مجموع هزینه‌ها / مجموع شارژ / موجودی شروع / موجودی پایان */
  function ptfPettyTotalsRowsHtml(t) {
    return '<tr style="background:#fef3c7;font-weight:bold"><td colspan="6">💸 مجموع هزینه‌های دوره</td><td>' + money(t.totalOut) + '</td></tr>' +
      '<tr style="background:#d1fae5;font-weight:bold"><td colspan="6">💰 مجموع شارژ دوره</td><td>' + money(t.charges) + '</td></tr>' +
      '<tr style="background:#f1f5f9;font-weight:bold"><td colspan="6">🏦 موجودی شروع دوره</td><td>' + money(t.balanceStart) + '</td></tr>' +
      '<tr style="background:#f1f5f9;font-weight:bold"><td colspan="6">🏦 موجودی پایان دوره</td><td>' + money(t.balanceEnd) + '</td></tr>';
  }
  window.ptfPettyTotalsRowsHtml = ptfPettyTotalsRowsHtml;
  function ptfPettyArg(a, b) { return (a && b && String(a).length > 7) ? a + '|' + b : (a || ''); }
  function ptfPettyArgPair(arg) { var p = String(arg || '').split('|'); return p.length === 2 ? p : [p[0], '']; }

  /* v34.0.0-alpha (F4-6): اصلاح بحرانی — متغیر `arg` تعریف نشده بود و
     منطق apply اشتباه بود. حالا arg از ابتدا محاسبه می‌شود. */
  function ptfPettySafeZipName(s) {
    return String(s || 'file').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim() || 'file';
  }
  function ptfPettyFetchFileBytes(f) {
    return new Promise(function (resolve) {
      if (!f) return resolve(null);
      var req;
      if (f.key) {
        req = fetch('../api/attachment-read.php', {
          method: 'POST', headers: ptfStorageAuthHeaders(true),
          body: JSON.stringify({ key: f.key, name: f.name || f.key || '', mode: 'inline' })
        });
      } else if (f.url && /^(data:|blob:|https?:\/\/)/i.test(String(f.url))) req = fetch(f.url);
      else return resolve(null);
      req.then(function (r) { if (!r.ok) throw new Error('read'); return r.arrayBuffer(); })
        .then(function (buf) { resolve(new Uint8Array(buf)); }).catch(function () { resolve(null); });
    });
  }
  /* v34.4.73: دکمهٔ فیش‌های پیوست = ZIP همهٔ اسناد ردیف‌های همین گزارش */
  window.ptfPettyPeriodShowReceipts = function (a, b) {
    var arg = ptfPettyArg(a, b);
    var argPair = ptfPettyArgPair(arg);
    var files = window.ptfPettyPeriodFiles(argPair[0], argPair[1]);
    var periodRec = window.ptfPettyFindPeriodRec(argPair[0], argPair[1]);
    var bank = window.ptfPettyRecordFiles(periodRec || {}).map(function (f) {
      f.bank = true; f.name = f.name || f.key || 'bank'; return f;
    });
    var all = files.concat(bank);
    if (!all.length) {
      if (typeof ptfToast === 'function') ptfToast('برای ردیف‌های این گزارش فیش پیوستی نیست', 'info');
      else alert('برای ردیف‌های این گزارش فیش پیوستی نیست');
      return;
    }
    ptfPettyWaitShow('در حال آماده‌سازی ZIP فیش‌های پیوست…');
    try {
      var events = window.ptfPettyPeriodEvents(argPair[0], argPair[1]);
      var rowByCd = {};
      events.forEach(function (e) { if (e.cd) rowByCd[e.cd] = e.row; });
      all.forEach(function (f) { if (f.cd && rowByCd[f.cd]) f.row = rowByCd[f.cd]; });
    } catch (eMap) {}
    var i = 0, entries = [], used = {};
    function next() {
      if (i >= all.length) {
        if (!entries.length) {
          ptfPettyWaitHide();
          if (typeof ptfToast === 'function') ptfToast('هیچ سندی از ابر دریافت نشد', 'warn');
          return;
        }
        var zip = window.ptfZipFromFiles(entries);
        var label = window.ptfPettyRangeLabel(argPair[0], argPair[1]);
        var a2 = document.createElement('a');
        a2.href = URL.createObjectURL(zip);
        a2.download = 'petty-receipts-' + String(label).replace(/[^0-9\/]/g, '').replace(/\//g, '-') + '.zip';
        document.body.appendChild(a2); a2.click(); a2.remove();
        ptfPettyWaitHide();
        if (typeof ptfToast === 'function') ptfToast('✅ ZIP فیش‌ها آماده شد (' + entries.length + ' فایل)', 'ok');
        return;
      }
      var f = all[i++];
      ptfPettyWaitShow('در حال دریافت سند ' + i + ' از ' + all.length + '…');
      ptfPettyFetchFileBytes(f).then(function (bytes) {
        if (bytes && bytes.length) {
          var base = ptfPettySafeZipName((f.name || f.key || 'doc').split('/').pop());
          var prefix = f.bank ? 'bank/' : ('row-' + (f.row || 'x') + '/');
          var nm = prefix + base;
          if (used[nm]) { var ext = nm.lastIndexOf('.'); nm = (ext > 0 ? nm.slice(0, ext) : nm) + '-' + i + (ext > 0 ? nm.slice(ext) : ''); }
          used[nm] = 1;
          entries.push({ name: nm, bytes: bytes });
        }
        next();
      });
    }
    next();
  };

  window.ptfPettyPeriodReport = function (a, b) {
    var events = window.ptfPettyPeriodEvents(a, b), t = window.ptfPettyPeriodTotals(a, b);
    var label = window.ptfPettyRangeLabel(a, b), arg = ptfPettyArg(a, b);
    var emptyMsg = 'رکوردی در این دوره ثبت نشده است';
    if (!events.length) {
      /* BUG-RANGE: راهنمای کاربر وقتی بازه خالی است */
      var dEmpty = window.ptfPettyPeriodData(a, b);
      var allC = (getData(PETTY_KEY) || []).length + txAll().length;
      if (allC > 0) emptyMsg = 'در بازهٔ انتخابی رکوردی نیست — ' + allC + ' رکورد تنخواه در سیستم هست؛ بازه را گسترش دهید یا تاریخ‌ها را بررسی کنید.';
    }
    var body = events.map(ptfPettyRowHtml).join('') || '<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:18px">' + emptyMsg + '</td></tr>';
    var summary = '<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:10px 14px;margin:10px 0;display:flex;gap:14px;flex-wrap:wrap;font-size:13px">' +
      '<b style="color:#b45309">💸 هزینه‌های دوره: ' + money(t.totalOut) + '</b>' +
      '<b style="color:#047857">💰 شارژ دوره: ' + money(t.charges) + '</b>' +
      '<b style="color:#0e7490">🏦 موجودی دوره: ' + money(t.balance) + '</b>' +
      (t.directOut > 0 ? '<small style="color:#64748b">(پرداخت مستقیم: ' + money(t.directOut) + ')</small>' : '') + '</div>';
    var html = '<div class="md-b" id="pettyPeriodReportDlg" style="display:grid;z-index:4000" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:980px;max-height:90vh;overflow:auto"><h3>📊 گزارش دورهٔ تنخواه — ' + escP(label) + '</h3>' + summary +
      '<div class="tb2"><table><thead><tr><th>ردیف</th><th>تاریخ</th><th>نوع</th><th>شرح</th><th>توسط</th><th>نحوهٔ پرداخت/وضعیت</th><th>مبلغ</th></tr></thead><tbody>' + body + ptfPettyTotalsRowsHtml(t) + '</tbody></table></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">' +
      '<button class="bt bt-o" onclick="ptfPettyPeriodCsv(\'' + arg + '\')">⬇ اکسل</button>' +
      '<button class="bt bt-o" onclick="ptfPettyPeriodPrint(\'' + arg + '\')">🖨 چاپ/PDF</button>' +
      '<button class="bt bt-o" onclick="ptfPettyPeriodShowReceipts(\'' + arg + '\')">📎 ZIP فیش‌های پیوست</button>' +
      '<button class="bt bt-o" onclick="ptfPettyPeriodCombinedPdf(\'' + arg + '\')">📎 PDF تلفیقی</button>' +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">بستن</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.ptfPettyPeriodCsv = function (a, b) {
    var events = window.ptfPettyPeriodEvents(a, b), t = window.ptfPettyPeriodTotals(a, b);
    var label = window.ptfPettyRangeLabel(a, b);
    var csv = '\uFEFF' + [['ردیف', 'تاریخ', 'نوع', 'شرح', 'توسط', 'نحوهٔ پرداخت/وضعیت', 'مبلغ']]
      .concat(events.map(function (e) { return [e.row, e.t, e.kind, e.desc, e.by, e.status || '', e.amt]; }))
      .concat([[], ['مجموع هزینه‌های دوره', '', '', '', '', '', t.totalOut], ['مجموع شارژ دوره', '', '', '', '', '', t.charges], ['موجودی شروع دوره', '', '', '', '', '', t.balanceStart], ['موجودی پایان دوره', '', '', '', '', '', t.balanceEnd]])
      .map(function (r) { return r.map(function (x) { return '"' + String(x).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
    var a2 = document.createElement('a');
    a2.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a2.download = 'petty-period-' + (label.replace(/[^0-9\/]/g, '').replace(/\//g, '-')) + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    a2.click();
  };

  window.ptfPettyPeriodPrint = function (a, b) {
    var events = window.ptfPettyPeriodEvents(a, b), t = window.ptfPettyPeriodTotals(a, b);
    var label = window.ptfPettyRangeLabel(a, b);
    var html = '<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:8mm}body{font-family:Tahoma;padding:8px;color:#111;font-size:9px}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:1px solid #aaa;padding:3px 4px;text-align:right;font-size:8.5px;word-wrap:break-word;overflow-wrap:anywhere;vertical-align:top}th{background:#eee}</style></head><body>' +
      '<h2>گزارش دورهٔ تنخواه — ' + escP(label) + '</h2>' +
      '<p>هزینه‌های دوره: ' + money(t.totalOut) + ' | شارژ دوره: ' + money(t.charges) + ' | موجودی دوره: ' + money(t.balance) + '</p>' +
      '<table><thead><tr><th>ردیف</th><th>تاریخ</th><th>نوع</th><th>شرح</th><th>توسط</th><th>نحوهٔ پرداخت/وضعیت</th><th>مبلغ</th></tr></thead><tbody>' + events.map(ptfPettyRowHtml).join('') + ptfPettyTotalsRowsHtml(t) + '</tbody></table></body></html>';
    if (typeof ptfPreviewPrintableDoc === 'function') { ptfPreviewPrintableDoc('گزارش دورهٔ تنخواه — ' + label, html, 'petty-period-' + label.replace(/[^0-9\/]/g, '').replace(/\//g, '-')); return; }
    var w = window.open('', '_blank'); if (!w) return;
    w.document.write(html); w.document.close(); w.print();
  };

  /* ============ UR-10: PDF تلفیقی دورهٔ تنخواه (گزارش + ضمائم + رسیدها با شناسهٔ ردیف) ============ */
  /* کلید پیوند شناسهٔ رسید: petId در متادیتای فایل رکورد ذخیره می‌شود (توسط رکورد ابزار پیوست). */
  window._ptfPettyPetId = 0;
  window.ptfPettyNextPetId = function () {
    var max = +window._ptfPettyPetId || 0;
    try {
      (getData(PETTY_KEY) || []).concat(txAll()).concat(prAll()).forEach(function (r) {
        window.ptfPettyRecordFiles(r).forEach(function (f) { var m = String(f.petId || '').match(/(\d+)/); if (m && +m[1] > max) max = +m[1]; });
      });
    } catch (e) {}
    window._ptfPettyPetId = max + 1;
    return 'سند ' + window._ptfPettyPetId;
  };

  /* پی‌دی‌اف تلفیقی: صفحه‌های زیر را می‌سازد (هر صفحه در چاپ/PDF جدا می‌شود):
     ۱) صفحهٔ ۱: گزارش دوره (جدول ردیف‌ها + جمع‌ها + نحوهٔ پرداخت)
     ۲) صفحهٔ ۲: تصاویر رسیدها/ضمائم در چیدمان فشردهٔ ۳-در-صفحه (هر رسید یک بلوک با شناسهٔ «سند N»)
     ۳) بعدی: تصاویر ضمیمهٔ صورتحساب بانک (در صورت وجود) + هر فایل دیگر */
  window.ptfPettyPeriodCombinedPdfHtml = function (a, b, pageBreakLabel) {
    var events = window.ptfPettyPeriodEvents(a, b), t = window.ptfPettyPeriodTotals(a, b);
    var label = window.ptfPettyRangeLabel(a, b);
    var html = '<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>' +
      '@page{size:A4 landscape;margin:8mm}' +
      'body{font-family:Tahoma,Arial;padding:4mm;margin:0;color:#111;font-size:9px}' +
      'table{width:100%;border-collapse:collapse;table-layout:fixed}' +
      'td,th{border:1px solid #aaa;padding:3px 4px;text-align:right;font-size:8.5px;word-wrap:break-word;overflow-wrap:anywhere;vertical-align:top}' +
      'th{background:#eee}' +
      'col.c1{width:5%}col.c2{width:12%}col.c3{width:10%}col.c4{width:28%}col.c5{width:12%}col.c6{width:21%}col.c7{width:12%}' +
      '.page{page-break-after:always}' +
      '.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:4px;align-items:stretch;justify-items:stretch}' +
      '.rcpt{box-sizing:border-box;border:1px solid #ddd;border-radius:8px;padding:4px;page-break-inside:avoid;background:#fff;overflow:hidden;width:100%}' +
      '.rcpt img{width:100%;height:auto;display:block;border-radius:5px;max-height:220px;object-fit:contain;background:#fff}' +
      '.rcpt .cap{font-size:9.5px;color:#1d4ed8;font-weight:bold;margin:3px 0 2px}' +
      '.rcpt embed{width:100%;height:200px;border:1px solid #ddd;border-radius:5px;background:#fff}' +
      '.rcpt .meta{font-size:9px;color:#475569;margin-bottom:3px}' +
      '</style></head><body>' +
      '<div class="page"><h2 style="font-size:16px;margin:0 0 8px">گزارش دورهٔ تنخواه — ' + escP(label) + '</h2>' +
      '<p style="margin:0 0 8px">هزینه‌های دوره: <b>' + money(t.totalOut) + '</b> | شارژ دوره: <b>' + money(t.charges) + '</b> | موجودی دوره: <b>' + money(t.balance) + '</b></p>' +
      '<table><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"><col class="c5"><col class="c6"><col class="c7"></colgroup><thead><tr><th>ردیف</th><th>تاریخ</th><th>نوع</th><th>شرح</th><th>توسط</th><th>نحوهٔ پرداخت/وضعیت</th><th>مبلغ</th></tr></thead><tbody>' + events.map(ptfPettyRowHtml).join('') + ptfPettyTotalsRowsHtml(t) + '</tbody></table>' +
      (pageBreakLabel ? '<p style="font-size:10px;color:#64748b;margin-top:6px">' + escP(pageBreakLabel) + '</p>' : '') +
      '</div>';
    return html;
  };

  /* صفحهٔ ضمائم: چیدمان ۳-در-صفحهٔ فشرده + شناسهٔ «سند N» برای هر فایل */
  /* BUG-PDF-ATTACH v2: نوع فایل (عکس/PDF/HEIC/سایر) — فرمت‌های رایج برای نمایش صحیح */
  window.ptfPettyFileKind = function (name, extra) {
    extra = extra || {};
    var n = String(name || extra.name || extra.key || '').toLowerCase();
    var key = String(extra.key || '').toLowerCase();
    var ct = String(extra.contentType || extra.mimeType || extra.type || extra.mime || '').toLowerCase();
    var url = String(extra.url || '');
    var blob = extra.blobType ? String(extra.blobType).toLowerCase() : '';
    function hit(s) {
      s = String(s || '');
      if (/\.(jpe?g|jfif|png|gif|webp|bmp|svg|avif)(?:$|[?#])/.test(s) || /image\/(jpeg|jpg|png|gif|webp|bmp|svg|avif)/.test(s)) return 'image';
      if (/\.pdf(?:$|[?#])/.test(s) || s.indexOf('application/pdf') > -1) return 'pdf';
      if (/\.(heic|heif|heics)(?:$|[?#])/.test(s) || s.indexOf('image/heic') > -1 || s.indexOf('image/heif') > -1) return 'heic';
      if (/\.(docx?|xlsx?|csv|rtf|odt|ods)(?:$|[?#])/.test(s) || /(wordprocessingml|spreadsheetml|msword|ms-excel|text\/csv)/.test(s)) return 'office';
      return '';
    }
    return hit(n) || hit(key) || hit(ct) || hit(blob) || hit(url.slice(0, 64)) || 'other';
  };
  /* BUG-PDF-ATTACH v2: تبدیل PDF/HEIC به JPEG — با fallback کامل
     - اگر سرور Imagick داشت → از آن استفاده می‌کند
     - اگر نداشت یا خطا داد → فایل با همان URL اصلی باقی می‌ماند (نمایش در <img> یا <embed>)
     - برای HEIC: مرورگرهای مدرن (Safari 14+, Chrome 110+) خودشان HEIC را در <img> نمایش می‌دهند
     - برای PDF: اگر Imagick نبود، در <embed> نمایش داده می‌شود */
  window.ptfPettyToJpeg = function (f) {
    return new Promise(function (resolve) {
      if (!f) return resolve(f);
      if ((f.previewReady || f.converted) && f.url && String(f.url).indexOf('data:image/') === 0) return resolve(f);
      var kind = window.ptfPettyFileKind(f.name || f.key || '', f);
      if (kind === 'image') return resolve(f);
      function finish(x) { resolve(x || f); }
      function client() {
        if (typeof window.ptfRasterizeCloudFile !== 'function') return finish(f);
        window.ptfRasterizeCloudFile(f, 4).then(finish).catch(function () { finish(f); });
      }
      if (typeof window.ptfServerRasterFile === 'function') {
        window.ptfServerRasterFile(f).then(function (out) {
          if (out && out.converted && out.url && String(out.url).indexOf('data:image/') === 0) return finish(out);
          client();
        }).catch(client);
        return;
      }
      client();
    });
  };
  /* گرفتن URL واقعی هر فایل از storage (presign_get) — مثل openStoredFile */
  window.ptfPettyResolveUrl = function (f) { return ptfPettyResolveUrl(f); };
  function ptfPettyResolveUrl(f) {
    return new Promise(function (resolve) {
      if (!f) return resolve('');
      function asDataUrl(blob) {
        return new Promise(function (ok, bad) {
          var fr = new FileReader();
          fr.onload = function () { f.url = fr.result; if (blob && blob.type) f.blobType = blob.type; ok(f.url); };
          fr.onerror = bad;
          fr.readAsDataURL(blob);
        });
      }
      if (!f.key) {
        var legacyUrl = String(f.url || '');
        if (!legacyUrl || legacyUrl.indexOf('data:') === 0) return resolve(legacyUrl);
        if (/^(blob:|https?:\/\/)/i.test(legacyUrl)) {
          fetch(legacyUrl).then(function (r) { if (!r.ok && !/^blob:/i.test(legacyUrl)) throw new Error('legacy-read'); return r.blob(); })
            .then(asDataUrl).then(resolve).catch(function () { resolve(legacyUrl); });
          return;
        }
        return resolve('');
      }
      if (f.url && String(f.url).indexOf('data:') === 0) return resolve(f.url);
      function fallbackPresign() {
        try {
          fetch(STORAGE_API + '?action=presign_get', {
            method: 'POST', headers: ptfStorageAuthHeaders(true),
            body: JSON.stringify({ key: f.key, disposition: 'inline' })
          }).then(function (r) { return r.json(); })
            .then(function (d) { if (d && d.ok && d.url) f.url = d.url; resolve(f.url || ''); })
            .catch(function () { resolve(f.url || ''); });
        } catch (e2) { resolve(f.url || ''); }
      }
      try {
        /* inline بدون سقف ۶ مگابایت base64 — برای چاپ باید data URL هم‌دامنه باشد */
        fetch('../api/attachment-read.php', {
          method: 'POST', headers: ptfStorageAuthHeaders(true),
          body: JSON.stringify({ key: f.key, name: f.name || f.key, mode: 'inline' })
        }).then(function (r) {
          if (!r.ok) throw new Error('read');
          return r.blob();
        }).then(function (blob) { return asDataUrl(blob); })
          .then(function (u) { resolve(u); })
          .catch(function () { fallbackPresign(); });
      } catch (e) { fallbackPresign(); }
    });
  }
  /* رندر یک ضمیمه (v2: با fallback قوی)
     - image (jpg/png/webp/svg): → <img>
     - heic: → <img> (اکثر مرورگرهای مدرن HEIC را نمایش می‌دهند)
     - pdf: → <embed> (اگر سرور Imagick نداشت، PDF اصلی نمایش داده می‌شود)
     - pdf (تبدیل‌شده): → <img> از JPEG تولید شده
     - heic (تبدیل‌شده): → <img> از JPEG تولید شده
     - other: → پیام + لینک «باز کردن فایل»
     - اگر URL اصلاً نیست: placeholder زیبا + لینک «باز کردن فایل» */
  window.ptfPettyReceiptHtml = function (f, pageLabel) {
    var petId = (pageLabel ? pageLabel + ' — ' : '') + (f.petId || 'سند');
    var kind = window.ptfPettyFileKind(f.name || f.key || '', f);
    var url = String(f.url || '').replace(/"/g, '&quot;');
    var inner;
    var openBtn = (f.key && typeof openStoredFile === 'function')
      ? '<div style="margin-top:4px"><a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key) + '\')" style="font-size:10px;color:#0e7490">↗ باز کردن فایل</a></div>'
      : (f.url ? '<div style="margin-top:4px"><a href="javascript:void(0)" onclick="ptfPettyOpenLegacyUrl(\'' + ptfOnClickArg(f.url) + '\')" style="font-size:10px;color:#0e7490">↗ باز کردن سند قدیمی</a></div>' : '');

    if (!url && f.key) {
      /* FIX v2: حتی اگر URL نیست، یک placeholder زیبا نمایش بده (نه حذف فایل) */
      var ext = (f.name || f.key || '').split('.').pop().toUpperCase();
      var iconMap = { 'JPG': '🖼', 'JPEG': '🖼', 'PNG': '🖼', 'WEBP': '🖼', 'GIF': '🖼', 'BMP': '🖼', 'SVG': '🖼',
                      'PDF': '📕', 'HEIC': '📷', 'HEIF': '📷' };
      var icon = iconMap[ext] || '📄';
      var errMsg = f.convertError === 'no_imagick'
        ? 'سرور تبدیل PDF/HEIC ندارد (Imagick)'
        : f.convertError === 'read_failed'
          ? 'فایل از آروان خوانده نشد'
          : f.convertError === 'convert_failed'
            ? 'تبدیل فایل ناموفق بود'
            : f.convertError === 'net'
              ? 'خطای شبکه'
              : f.convertError
                ? 'خطا: ' + f.convertError
                : 'لینک فایل در دسترس نیست';
      inner = '<div style="padding:18px 12px;color:#475569;font-size:11px;text-align:center;background:#f8fafc;border-radius:6px;border:1px dashed #cbd5e1">' +
        '<div style="font-size:32px;margin-bottom:6px">' + icon + '</div>' +
        '<div style="font-weight:bold;margin-bottom:4px">' + escP(f.name || ('سند ' + (f.petId || ''))) + '</div>' +
        '<div style="color:#92400e;margin-bottom:6px">⚠️ ' + errMsg + '</div>' +
        '<small style="color:#64748b">برای مشاهده روی «باز کردن فایل» بزنید.</small>' +
        openBtn + '</div>';
    } else if (kind === 'pdf' && !f.converted) {
      /* PDF بدون تبدیل → <embed> که در اکثر مرورگرها/پرینترها کار می‌کند */
      inner = '<embed src="' + url + '" type="application/pdf" style="width:100%;height:220px;border-radius:5px;background:#fff" onerror="this.outerHTML=\'<div style=&quot;padding:10px;color:#b91c1c;font-size:10px&quot;>⚠️ PDF قابل نمایش نیست — ' + openBtn + '</div>\'">' + openBtn;
    } else if (kind === 'image' || kind === 'heic' || f.converted) {
      /* تصویر (یا PDF/HEIC تبدیل‌شده) → <img> */
      inner = '<img src="' + url + '" alt="' + escP(f.name || 'سند') + '" style="width:100%;height:auto;display:block;border-radius:5px;max-height:300px;object-fit:contain;background:#fff" onerror="this.outerHTML=\'<div style=&quot;padding:10px;color:#b91c1c;font-size:10px&quot;>⚠️ تصویر قابل نمایش نیست — ' + openBtn.replace(/'/g, '\\\'') + '</div>\'">';
      if (f.converted && f.convertError) {
        /* اگر تبدیل موفق بوده ولی قبلاً خطا داشت، پیام نمی‌دهیم */
      }
    } else {
      /* فرمت ناشناس → پیام + لینک باز کردن */
      inner = '<div style="padding:14px;color:#7c3aed;font-size:11px;text-align:center;background:#f5f3ff;border-radius:6px">📄 ' + escP(f.name || f.key || 'سند') + '<br><small style="color:#94a3b8">این فرمت در گزارش تلفیقی نمایش داده نمی‌شود.</small>' + openBtn + '</div>';
    }
    /* v2: تگ دوگانه — «ضمیمه ردیف N» (از row گزارش) + «سند M» (petId)
       اگر f.row نباشد (مثل ضمیمهٔ صورتحساب بانک)، فقط petId نمایش داده می‌شود */
    var tags = [];
    if (f.row) tags.push('ضمیمه ردیف ' + f.row);
    tags.push(petId);
    var tagsHtml = '<div class="cap" style="display:flex;justify-content:space-between;align-items:center;gap:4px;flex-wrap:wrap">' +
      '<span>' + escP(tags.join(' — ')) + '</span>' +
      '</div>';
    return '<div class="rcpt" style="font-size:10.5px">' + tagsHtml +
      (f.name ? '<div class="meta" style="font-size:10px;color:#64748b;margin-bottom:3px;word-break:break-all">' + escP(f.name) + '</div>' : '') + inner + '</div>';
  };
  /* v2: ضمیمه‌ها به‌صورت فشرده (۲-ستونه + max-height کم) با تگ دوگانه
     - F4-9 (گزارش استیج): «تماماً زیر هم (وسط‌چین) با حاشیهٔ سفید زیاد» — قبلاً ۴-ستونه بود
       و در چاپ A4 (عرض ~۱۹۰mm محتوا) ۴ ستون جا نمی‌شد → margin خودکار + center-align
     - رفع: grid-template-columns: repeat(2, 1fr) (دو ستون پر) + max-height: 220px (فشرده‌تر)
       + justify-items: stretch (پر کردن عرض). نتیجه: ضمیمه‌ها عرض A4 را پر می‌کنند.
     - «ضمیمه ردیف N» (از شمارهٔ ردیف گزارش — برای تطابق سریع چشمی)
     - «سند M» (petId موجود — شناسهٔ منحصر به فرد هر پیوست)
     نگاشت file → row از طریق f.cd === event.cd (در ptfPettyPeriodReport ساخته می‌شود) */
  window.ptfPettyReceiptsHtml = function (records) {
    var cards = (records || []).map(function (f) {
      var h = window.ptfPettyReceiptHtml(f);
      (f.extraImages || []).forEach(function (im, i) {
        h += window.ptfPettyReceiptHtml({ key: im.key, name: (f.name || '') + ' (صفحه ' + (i + 2) + ')', url: im.url, petId: f.petId || '', converted: true }, 'صفحه ' + (i + 2));
      });
      return h;
    }).join('');
    if (!cards) return '<div style="padding:16px;color:#64748b;font-size:12px">رسید/ضمیمه‌ای برای نمایش در این دوره موجود نیست.</div>';
    /* F4-9: ۲-ستونه + gap کم + max-height کم برای چاپ فشرده (پر کردن عرض A4) */
    return '<div class="grid" style="grid-template-columns:repeat(2,1fr);gap:4px;align-items:stretch;justify-items:stretch">' + cards + '</div>';
  };

  /* جمع‌آوری فایل‌های دوره: (الف) دورهٔ ذخیره‌شده → دقیقاً از pettyIds/txIds همان لحظهٔ ارجاع
     (ب) دورهٔ جاری/بازه → از دادهٔ بازه
     v2: هر file همراه cd (شناسه رکورد) و kind ذخیره می‌شود برای نگاشت به row گزارش + تگ «ضمیمه ردیف N» */
  window.ptfPettyFindPeriodRec = function (a, b) {
    var key = ptfPettyPeriodKey(a, b);
    var list = prAll();
    if (key.isRange && key.from && key.to) {
      return list.filter(function (x) { return x.from === key.from && x.to === key.to; })[0] || null;
    }
    if (key.month) return list.filter(function (x) { return x.month === key.month; })[0] || null;
    return null;
  };
  window.ptfPettyPeriodFiles = function (a, b, ids) {
    var out = [], seen = {};
    function pushRec(r, kind) {
      if (!r) return;
      var normalized = window.ptfPettyRecordFiles(r);
      var petId = r.petId || (normalized.length ? (normalized[0].petId || '') : '');
      normalized.forEach(function (f, fi) {
        if (!f) return;
        var k = String(f.key || f.url || '') || (String(r.cd || '') + '|' + fi + '|' + String(f.name || ''));
        if (seen[k]) return;
        seen[k] = 1;
        var row = {};
        Object.keys(f).forEach(function (key) { row[key] = f[key]; });
        row.key = f.key || ''; row.name = f.name || f.key || ('سند ' + (fi + 1)); row.url = f.url || '';
        row.petId = f.petId || petId || ''; row.cd = r.cd; row.kind = kind; row.record = r;
        out.push(row);
      });
    }
    var idList = [];
    function addId(cd) { if (cd && idList.indexOf(cd) < 0) idList.push(cd); }
    (Array.isArray(ids) ? ids : []).forEach(addId);
    var pr = window.ptfPettyFindPeriodRec(a, b);
    if (pr) {
      (pr.pettyIds || []).forEach(addId);
      (pr.txIds || []).forEach(addId);
    }
    var byId = {};
    (getData(PETTY_KEY) || []).forEach(function (p) { if (p && p.cd) byId[p.cd] = p; });
    txAll().forEach(function (x) { if (x && x.cd) byId[x.cd] = x; });
    idList.forEach(function (cd) {
      var r = byId[cd];
      if (!r) return;
      var kind = (r.type === 'charge' || r.type === 'direct' || r.type === 'settle') ? 'tx' : 'petty';
      pushRec(r, kind);
    });
    var d = window.ptfPettyPeriodData(a, b);
    (d.petty || []).forEach(function (r) { pushRec(r, 'petty'); });
    (d.tx || []).forEach(function (r) { pushRec(r, 'tx'); });
    var usedIds = {}, nextId = 1;
    out.forEach(function (f) { if (f.petId) usedIds[f.petId] = true; });
    out.forEach(function (f) { if (!f.petId) { while (usedIds['سند ' + nextId]) nextId++; f.petId = 'سند ' + nextId; usedIds[f.petId] = true; nextId++; } });
    return out;
  };

  /* v34.4.68: پوشش انتظار پایدار — toast کوتاه ناپدید می‌شود ولی ساخت تلفیقی ممکن است
     ده‌ها ثانیه طول بکشد. این پوشش تا پایان کار می‌ماند و متن مرحله را عوض می‌کند. */
  function ptfPettyWaitShow(msg) {
    var el = document.getElementById('ptfPettyWait');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ptfPettyWait';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;inset:0;z-index:12000;background:rgba(15,23,42,.55);display:grid;place-items:center;padding:16px';
      el.innerHTML = '<div style="background:#fff;border-radius:16px;padding:22px 26px;max-width:420px;width:92vw;box-shadow:0 20px 50px rgba(0,0,0,.28);text-align:center">' +
        '<div style="font-size:28px;margin-bottom:8px">⏳</div>' +
        '<div id="ptfPettyWaitMsg" style="font-size:15px;font-weight:800;color:#0f172a;line-height:1.8"></div>' +
        '<div style="margin-top:8px;font-size:12px;color:#64748b;line-height:1.7">لطفاً این صفحه را نبندید تا گزارش آماده شود.</div></div>';
      document.body.appendChild(el);
    }
    var t = document.getElementById('ptfPettyWaitMsg');
    if (t) t.textContent = msg || 'در حال آماده‌سازی گزارش تلفیقی…';
    el.style.display = 'grid';
  }
  function ptfPettyWaitHide() {
    var el = document.getElementById('ptfPettyWait');
    if (el) el.remove();
  }

  /* اجرا: ساخت PDF تلفیقی با گرفتن URL هر فایل (async) و سپس چاپ/دانلود */
  window.ptfPettyPeriodCombinedPdf = function (a, b) {
    if (window._ptfPettyCombinedBusy) return;
    window._ptfPettyCombinedBusy = true;
    ptfPettyWaitShow('در حال آماده‌سازی گزارش تلفیقی… دریافت اسناد از فضای ابری');
    var periodRec = window.ptfPettyFindPeriodRec(a, b);
    var ids = periodRec ? (periodRec.pettyIds || []).concat(periodRec.txIds || []) : null;
    var files = window.ptfPettyPeriodFiles(a, b, ids);
    var periodFiles = window.ptfPettyRecordFiles(periodRec || {}).map(function (f) { f.bank = true; return f; });
    /* BUG-PDF-ATTACH: اول URL همهٔ ضمائم (عکس/PDF) از storage گرفته می‌شود، بعد HTML ساخته و چاپ می‌شود */
    var all = files.concat(periodFiles);
    var jobs = all.map(function (f) {
      return ptfPettyResolveUrl(f).then(function (u) { f.url = u || ''; }).catch(function () { f.url = f.url || ''; });
    });
    Promise.all(jobs).then(function () {
      var need = all.filter(function (f) {
        if (f.previewReady || (f.key && String(f.key).indexOf('previews/') === 0)) return false;
        var k = window.ptfPettyFileKind(f.name || f.key || '', f);
        if (f.url && String(f.url).indexOf('data:application/pdf') === 0) k = 'pdf';
        return (k === 'pdf' || k === 'heic' || k === 'other') && (f.key || f.url);
      });
      var i = 0;
      function next() {
        if (i >= need.length) return Promise.resolve();
        var f = need[i++];
        ptfPettyWaitShow('در حال تبدیل سند ' + i + ' از ' + need.length + '…');
        return window.ptfPettyToJpeg(f).then(next, next);
      }
      return next();
    }).then(function () {
      ptfPettyWaitShow('در حال آماده‌سازی گزارش تلفیقی… ساخت پیش‌نمایش');
      /* v2: نگاشت file → row گزارش — هر file، ردیف رکوردش را می‌گیرد */
      try {
        var events = window.ptfPettyPeriodEvents(a, b);
        var rowByCd = {};
        events.forEach(function (e) { if (e.cd) rowByCd[e.cd] = e.row; });
        all.forEach(function (f) { if (f.cd && rowByCd[f.cd]) f.row = rowByCd[f.cd]; });
      } catch (eMap) { console.warn('map file→row:', eMap); }
      var pageBreaks = [];
      var receiptsHtml = window.ptfPettyReceiptsHtml(files);
      pageBreaks.push('<div class="page"><h3 style="font-size:14px;margin:0 0 6px">📎 ضمائم و رسیدهای پرداخت (شناسهٔ هر رسید مطابق ردیف‌های گزارش)</h3>' + receiptsHtml + '</div>');
      if (periodFiles.length) {
        pageBreaks.push('<div class="page"><h3 style="font-size:14px;margin:0 0 6px">🏦 پیوست صورتحساب بانک / گردش حساب دوره</h3>' + window.ptfPettyReceiptsHtml(periodFiles) + '</div>');
      }
      var label = window.ptfPettyRangeLabel(a, b);
      var reportHtml = window.ptfPettyPeriodCombinedPdfHtml(a, b, 'تعداد رسیدهای ضمیمه‌شده: ' + files.length + (periodFiles.length ? ' | پیوست بانک: ' + periodFiles.length : ''));
      var fullHtml = reportHtml + pageBreaks.join('');
      ptfPettyWaitHide();
      window._ptfPettyCombinedBusy = false;
      if (typeof ptfPreviewPrintableDoc === 'function') { ptfPreviewPrintableDoc('گزارش تلفیقی دورهٔ تنخواه — ' + label, fullHtml, 'petty-period-combined-' + label.replace(/[^0-9\/]/g, '').replace(/\//g, '-')); return; }
      var w = window.open('', '_blank'); if (!w) return;
      w.document.write(fullHtml); w.document.close(); w.print();
    }).catch(function (ePdf) {
      console.error('ptfPettyPeriodCombinedPdf:', ePdf);
      ptfPettyWaitHide();
      window._ptfPettyCombinedBusy = false;
      if (typeof ptfToast === 'function') ptfToast('⚠️ ساخت گزارش تلفیقی کامل نشد: ' + ((ePdf && ePdf.message) || ePdf), 'warn');
    });
  };

  window.pettyClosePeriod = function () {
    if (!isTreasurer()) { alert('⛔ فقط تنخواه‌گردان'); return; }
    var sg = window.ptfPettySuggestedRange();
    /* v34.39.51: فهرست حسابداران برای انتخاب گیرندهٔ دوره.
       backward-compat: اگر هیچ حسابداری نبود یا کاربر «همه» را انتخاب کرد،
       assignedTo خالی می‌ماند و دوره به همهٔ حسابدارها نمایش داده می‌شود. */
    var acctList = (typeof accountants === 'function' ? accountants() : (getData('ptf_crm_users') || []).filter(function (u) { return (u.roleId || u.role) === 'accountant'; }));
    ptfDialog({
      title: '📤 ارجاع گزارش دوره تنخواه به حسابدار',
      body: 'گزارش گردش دوره شامل پرداخت‌های مستقیم، تسویه مطالبات اشخاص، مانده حساب و همه ضمایم هزینه‌هاست. پس از ثبت، در کارتابل حسابدار قابل پیگیری می‌شود.<br><b style="color:#b45309">⚠️ پیوست «صورتحساب بانک / گردش حساب» قبل از ارجاع الزامی است.</b><br><small style="color:#475569">بازهٔ پیشنهادی از «روز پس از آخرین ارجاع» تا امروز است — می‌توانید «تا تاریخ» را تغییر دهید.</small>',
      fields: [
        { id: 'from', label: 'از تاریخ (روز پس از آخرین ارجاع)', value: sg.from || '', required: true, dir: 'ltr', datePicker: true },
        { id: 'to', label: 'تا تاریخ', value: sg.to || '', required: true, dir: 'ltr', datePicker: true },
        { id: 'assignedTo', label: 'ارجاع به حسابدار (اختیاری — خالی = همهٔ حسابدارها)', type: 'select', value: acctList.length === 1 ? (acctList[0].username || '') : '', options: [{ v: '', lb: '— همهٔ حسابدارها (پیش‌فرض) —' }].concat(acctList.map(function (u) { return { v: u.username, lb: u.name || u.username }; })) },
        { id: 'bankFile', label: '📎 فایل PDF گردش حساب بانک (الزامی — قبل از ارجاع)', type: 'upload', uploadFolder: 'petty-period/' },
        { id: 'note', label: 'یادداشت برای حسابدار', type: 'textarea', rows: 2 },
        { id: 'sms', label: 'پیامک اطلاع‌رسانی؟', type: 'select', options: [{ v: 'no', lb: 'خیر' }, { v: 'yes', lb: 'بله، اگر شماره حسابدار موجود است' }] }
      ],
      okText: 'ثبت و ارجاع',
      onOk: function (v) {
        var from = window.ptfPettyNormDate(v.from), to = window.ptfPettyNormDate(v.to);
        if (!/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(from) || !/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(to)) { alert('⚠️ تاریخ‌ها را با فرمت 1405/04/01 وارد کنید (یا از تقویم استفاده کنید).'); return; }
        if (from > to) { alert('⚠️ «از تاریخ» نمی‌تواند بعد از «تا تاریخ» باشد.'); return; }
        /* UR-13 (اصلاح): فایل گردش حساب بانک باید در همین پنجره ضمیمه شده باشد — بدون آن ارجاع نمی‌شود */
        var bankFiles = (v.bankFile || []).filter(Boolean);
        if (!bankFiles.length) { alert('⚠️ ابتدا فایل «صورتحساب بانک / گردش حساب بانک» را در همین پنجره ضمیمه کنید؛ ارجاع بدون آن انجام نمی‌شود.'); return; }
        var d = window.ptfPettyPeriodData(from, to);
        var ps = prAll();
        /* UR-10/UR-11: اگر آخرین دورهٔ ارجاع‌شده بدون پیوست بانک باشد، ارجاع جدید مسدود می‌شود
           (چون دورهٔ جدید از روز پس از آن شروع می‌شود و آن دوره باید کامل باشد). */
        var lastClosed = ps.filter(function (x) { return x.st === 'referred' || x.st === 'registered'; })[0];
        if (lastClosed && !(lastClosed.files || []).length) {
          alert('⚠️ دورهٔ قبلی (' + (lastClosed.from && lastClosed.to ? 'از ' + lastClosed.from + ' تا ' + lastClosed.to : 'ماه ' + lastClosed.month) + ') هنوز «صورتحساب بانک / گردش حساب» ندارد — ابتدا آن را ضمیمه کنید؛ ارجاع تا الحاق پیوست انجام نمی‌شود.');
          pettyAttachBank(lastClosed.cd);
          return;
        }
        var rec = { cd: genCode('PPR'), from: from, to: to, month: d.month, st: 'referred', by: userName(), t: faDateTime(), iso: isoNow(), createdAtISO: isoNow(), note: v.note || '', pettyIds: d.petty.map(function (x) { return x.cd; }), txIds: d.tx.map(function (x) { return x.cd; }), totalOut: d.totalOut, charges: d.charges, balance: d.balance, files: bankFiles, assignedTo: v.assignedTo || '' /* v34.39.51: حسابدار انتخابی — خالی = همه */ };
        ps.unshift(rec); prSave(ps);
        audit('تنخواه', 'ارجاع گزارش دوره از ' + from + ' تا ' + to + ' به حسابدار' + (rec.assignedTo ? ' «' + rec.assignedTo + '»' : ' (همه)') + ' — گردش ' + money(d.totalOut), rec.cd);
        /* v34.39.51: اطلاع‌رسانی فقط به حسابدار انتخابی (یا همه اگر assignedTo خالی بود) */
        var notifyTarget = rec.assignedTo ? { toUsers: [rec.assignedTo] } : { toRoles: ['accountant'] };
        if (typeof notify === 'function') notify(Object.assign(notifyTarget, { title: '📤 گزارش دوره تنخواه (از ' + from + ' تا ' + to + ') برای ثبت حسابداری ارجاع شد' + (rec.assignedTo ? ' (ارجاع به: ' + rec.assignedTo + ')' : ''), body: 'گردش دوره: ' + money(d.totalOut) + ' | مانده حساب: ' + money(d.balance), kind: 'petty_period', channels: ['cart'], link: { panel: 'petty' }, actionable: true }));
        if (v.sms === 'yes' && typeof smsSendSingle === 'function') {
          var smsTargets = rec.assignedTo
            ? (getData('ptf_crm_users') || []).filter(function (u) { return u.username === rec.assignedTo; })
            : accountants();
          smsTargets.forEach(function (u) { if (u.mobile) smsSendSingle(u.mobile, 'حسابدار محترم، گزارش دوره تنخواه (از ' + from + ' تا ' + to + ') در CRM برای ثبت حسابداری ارجاع شد. https://pishtaj.ir/crm/'); });
        }
        renderPetty();
        /* UR-13: فایل گردش حساب بانک از قبل در همین پنجره ضمیمه شده — دیگر دیالوگ پیوست جدا لازم نیست */
      }
    });
  };

  window.pettyAttachBank = function (cd) {
    if (!isTreasurer()) return;
    var html = '<div class="md-b" style="display:grid" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:460px"><h3>📎 پیوست صورتحساب بانک / گزارش دوره</h3><div id="ptyPerUp"></div><div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="bt" onclick="this.closest(\'.md-b\').remove();renderPetty()">تمام</button></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
    if (typeof attachUploadWidget === 'function') attachUploadWidget('ptyPerUp', 'petty-period/' + cd, function (f) { var ps = prAll(); var p = ps.filter(function (x) { return x.cd === cd; })[0]; if (p) { p.files = p.files || []; p.files.push(f); prSave(ps); } });
  };

  window.pettyPeriodRegistered = function (cd) {
    if (!isAccountant() && curRole() !== 'admin') { alert('⛔ فقط حسابدار'); return; }
    ptfDialog({
      title: '✅ ثبت دوره تنخواه در حسابداری',
      fields: [{ id: 'doc', label: 'شماره سند/شرح ثبت در سیستم حسابداری', required: true }],
      okText: 'ثبت نهایی',
      onOk: function (v) {
        var ps = prAll(); var p = ps.filter(function (x) { return x.cd === cd; })[0]; if (!p) return;
        p.st = 'registered'; p.accDoc = v.doc; p.accBy = userName(); p.accT = faDateTime(); prSave(ps);
        audit('تنخواه', 'ثبت حسابداری گزارش دوره ' + (p.month || '') + ' — سند ' + v.doc, cd);
        if (typeof notify === 'function') notify({ toRoles: ['chairman', 'admin'], title: '✅ گزارش دوره تنخواه ' + (p.month || '') + ' در حسابداری ثبت شد', kind: 'info', channels: ['cart'], link: { panel: 'petty' } });
        renderPetty();
      }
    });
  };

  window.pettySetTreasurerRole = function () {
    if (curRole() !== 'admin' && curRole() !== 'chairman') return;
    ptfDialog({
      title: '⚙️ تنظیم نقش تنخواه‌گردان',
      fields: [{ id: 'rl', label: 'نقش تنخواه‌گردان', type: 'select', value: treasurerRole(), options: [
        { v: 'chairman', lb: 'رییس هیات مدیره' }, { v: 'ceo', lb: 'مدیرعامل' }, { v: 'commercial', lb: 'مدیر بازرگانی' }, { v: 'admin', lb: 'ادمین' }
      ] }],
      okText: 'ذخیره',
      onOk: function (v) { var s = stObj(); s.pettyTreasurerRole = v.rl; saveSt(s); audit('تنخواه', 'تغییر نقش تنخواه‌گردان به ' + v.rl, 'settings'); renderPetty(); }
    });
  };

  /* ============ v18.2 (BUG-023 + US-424): پیش‌پرداخت ساختاریافته و مطالبات قابل اعتماد ============ */
  function offerTotal(o) {
    return (o && o.items || []).reduce(function (s, it) { return s + (+it.qty || 0) * (+it.price || 0); }, 0);
  }
  function offerCur(o) { return (o && o.currency) || 'IRR'; }
  function liveRate(cur) {
    /* v33.4.2 (دستور کارفرما): سنا کنار گذاشته شد — فقط نرخ آزاد (زنده و صحیح) به‌عنوان پیشنهاد اولیه استفاده می‌شود */
    var L = (window._ptfFxLive && window._ptfFxLive.rates) || {};
    if (cur === 'USD') return +L.usd_free || 0;
    if (cur === 'EUR') return +L.eur_free || 0;
    return 0;
  }
  function advMoney(v, cur) {
    if (typeof ptfMoney === 'function') return ptfMoney(v, cur || 'IRR');
    return cur && cur !== 'IRR' ? (+v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + cur : money(v);
  }
  window.ptfAdvanceNormalize = function (o) {
    var a = o && o.advance;
    if (!a) return null;
    var cur = offerCur(o), total = offerTotal(o), rate = +a.rate || 0;
    var out = Object.assign({}, a);
    out.cur = out.cur || cur;
    if (out.mode === 'no') out.mode = 'none';
    if (out.mode === 'full') { out.pct = 100; out.docAmt = total; out.amt = cur === 'IRR' ? total : Math.round(total * (+out.rate || rate || 0)); }
    else if (out.mode === 'pct') {
      var pct = +out.pct || +out.val || 0;
      var amt = +out.amt || 0;
      if (pct > 100 && amt && total) pct = Math.min(100, Math.round((cur === 'IRR' ? amt / total : ((+out.docAmt || 0) / total)) * 100));
      if (pct > 100) pct = 100;
      out.pct = Math.max(0, pct);
      out.docAmt = +out.docAmt || (total * out.pct / 100);
      out.amt = cur === 'IRR' ? Math.round(out.docAmt) : Math.round(out.docAmt * (+out.rate || rate || 0));
    }
    else if (out.mode === 'amt') {
      out.docAmt = +out.docAmt || +out.val || (cur === 'IRR' ? +out.amt || 0 : 0);
      out.amt = cur === 'IRR' ? Math.round(out.docAmt) : Math.round(out.docAmt * (+out.rate || rate || 0));
      out.pct = total ? Math.round(out.docAmt * 10000 / total) / 100 : 0;
      if (out.pct > 100 && !out.exceptional) out.pct = 100;
    }
    /* فقط شرط تجاری پیشنهاد نرمال می‌شود. وصول، مانده و وضعیت تسویه منحصراً
       از Receipt ریالی پرونده/فاکتور می‌آیند. payments قدیمی روی پیشنهاد در
       migration یک‌بارهٔ سرور حفظ می‌شوند، اما اینجا محاسبه یا نمایش نمی‌شوند. */
    return out;
  };
  window.ptfAdvanceLabel = function (o, opts) {
    var a = ptfAdvanceNormalize(o);
    if (!a || a.mode === 'none') return (opts && opts.en) ? 'None' : 'ندارد';
    if (a.mode === 'full' || a.cashFull) return (opts && opts.en) ? '100% payment term' : 'شرط پرداخت کامل/نقدی (۱۰۰٪)';
    var cur = offerCur(o);
    var en = !!(opts && opts.en);
    var pctN = Math.max(0, Math.min(100, +a.pct || 0));
    var pct = a.pct != null && a.pct !== '' ? (en ? (' (' + pctN + '%)') : (' (' + pctN + '٪)')) : '';
    var rateStr = a.rate ? (en ? (+a.rate).toLocaleString('en-US') : (+a.rate).toLocaleString('fa-IR')) : '';
    var doc = cur !== 'IRR'
      ? (en
          ? (' — ' + (+a.docAmt || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + cur + (rateStr ? (' × ' + rateStr + ' IRR') : ''))
          : (' — ' + advMoney(a.docAmt, cur) + (rateStr ? (' × ' + rateStr) : '')))
      : '';
    var irrAmt = en
      ? ((+a.amt || 0).toLocaleString('en-US') + ' IRR')
      : advMoney(a.amt, 'IRR');
    return irrAmt + pct + doc + (a.exceptional ? (en ? ' ⚠️ exceptional' : ' ⚠️ غیرعادی') : '');
  };

  /* v20.3 US-428: محاسبه زنده درصد/مبلغ/نرخ پیش‌پرداخت */
  window.ptfAdvanceLiveBind = function (total, cur) {
    setTimeout(function () {
      var mode = document.getElementById('ptfF0'), pct = document.getElementById('ptfF1'), amt = document.getElementById('ptfF2'), rate = document.getElementById('ptfF3');
      var box = document.getElementById('advLiveBox');
      if (!mode || !pct || !amt || !box) return;
      function num(v) { return (typeof ptfNum === 'function') ? ptfNum(v) : toNum(v); }
      function fmt(v, c) { return (typeof ptfMoney === 'function') ? ptfMoney(v, c || 'IRR') : advMoney(v, c || 'IRR'); }
      function setVal(el, v) { if (!el) return; el.value = (Math.round((+v || 0) * 100) / 100) || ''; }
      function calc(src) {
        var m = mode.value || 'none';
        var r = num(rate && rate.value);
        if (m === 'full') { setVal(pct, 100); setVal(amt, total); }
        else if (m === 'none') { setVal(pct, ''); setVal(amt, ''); }
        else if (m === 'pct' && src === 'pct') { var pc = Math.max(0, Math.min(100, num(pct.value))); setVal(amt, total * pc / 100); }
        else if (m === 'amt' && src === 'amt') { var a = num(amt.value); setVal(pct, total ? (a * 100 / total) : 0); }
        else if (m === 'pct' && !num(amt.value) && num(pct.value)) { setVal(amt, total * Math.max(0, Math.min(100, num(pct.value))) / 100); }
        else if (m === 'amt' && !num(pct.value) && num(amt.value)) { setVal(pct, total ? (num(amt.value) * 100 / total) : 0); }
        var docAmt = num(amt.value), pc2 = num(pct.value);
        var irr = cur !== 'IRR' ? (docAmt * r) : docAmt;
        box.innerHTML = '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:10px;padding:8px 10px;font-size:12.5px;line-height:1.9">' +
          '<b>محاسبه زنده:</b> ' + (m === 'none' ? 'بدون پیش‌پرداخت' : (pc2 ? pc2.toLocaleString('fa-IR') + '٪' : '—٪') + ' از ' + fmt(total, cur) + ' = <b dir="ltr">' + fmt(docAmt, cur) + '</b>' + (cur !== 'IRR' ? ' × نرخ ' + (r ? r.toLocaleString('fa-IR') : '—') + ' = <b>' + fmt(irr, 'IRR') + '</b>' : '')) +
          (docAmt > total && m === 'amt' ? '<br><span style="color:#dc2626">⚠️ مبلغ بیش از کل سند است و حالت استثنایی می‌خواهد.</span>' : '') + '</div>';
      }
      mode.onchange = function () { calc('mode'); };
      pct.oninput = function () { mode.value = mode.value === 'none' ? 'pct' : mode.value; if (mode.value !== 'amt') mode.value = 'pct'; calc('pct'); };
      amt.oninput = function () { mode.value = mode.value === 'none' ? 'amt' : mode.value; if (mode.value !== 'pct') mode.value = 'amt'; calc('amt'); };
      if (rate) rate.oninput = function () { calc('rate'); };
      calc('init');
    }, 80);
  };

  window.ptfAdvanceOpen = function (no) {
    /* v35: شرایط پرداخت پیشنهاد رویداد مالی نیست. دریافت واقعی فقط پس از تشکیل
       پرونده و از هاب «دریافت و حساب پرونده» ثبت می‌شود. */
    if (window.PTF_SALES_DOMAIN_V2) {
      alert('در معماری یکپارچه، پیشنهاد فقط شرایط تجاری را نگه می‌دارد و پیش‌پرداخت روی پیشنهاد ثبت نمی‌شود.\nدریافت واقعی را پس از برد از داخل پرونده فروش ثبت کنید.');
      if (typeof window.ptfGoSalesFileForOffer === 'function') window.ptfGoSalesFileForOffer(no);
      return;
    }
    var offers = getData('ptf_crm_offers');
    var o = offers.filter(function (x) { return x.no === no; })[0];
    if (!o) return;
    if (o.kind !== 'CO' && o.kind !== 'TC') { alert('پیش‌پرداخت فقط برای پیشنهاد مالی/فنی‌مالی کاربرد دارد'); return; }
    /* US-FX2RIAL: نسخهٔ ریالی همراه، سند ارائه‌ای است؛ شرط تجاری پیش‌پرداخت فقط
       روی پیشنهاد ارزی مبدأ نگه‌داری می‌شود تا دو تعریف قراردادی ساخته نشود. */
    if (o.rialOf) {
      alert('🔒 این سند «نسخه ریالی» پیشنهاد ارزی ' + o.rialOf + ' است.\n\nشرط تجاری پیش‌پرداخت را فقط روی پیشنهاد ارزی مبدأ (' + o.rialOf + ') اصلاح کنید. دریافت واقعی از داخل پرونده فروش و فقط به ریال ثبت می‌شود.');
      return;
    }
    var cur = offerCur(o), total = offerTotal(o), old = ptfAdvanceNormalize(o) || {};
    var fx = cur !== 'IRR';
    var body = 'مبلغ کل سند: <b dir="ltr">' + advMoney(total, cur) + '</b><br>درصد و مبلغ فقط به‌عنوان شرط تجاری پیشنهاد ذخیره می‌شود؛ این داده دریافت، مانده یا تسویه مالی ایجاد نمی‌کند.' + (fx ? '<br>برای تعیین معادل ریالی شرط تجاری سند ارزی، نرخ مرجع پیشنهاد الزامی است.' : '') + '<div id="advLiveBox" style="margin-top:8px"></div>';
    ptfDialog({
      title: '💰 پیش‌پرداخت ساختاریافته — ' + no,
      body: body,
      fields: [
        { id: 'mode', label: 'نوع پیش‌پرداخت', type: 'select', value: (old.mode === 'full' || old.cashFull) ? 'full' : (old.mode || 'none'), options: [
          { v: 'none', lb: 'بدون پیش‌پرداخت' }, { v: 'pct', lb: 'درصدی' }, { v: 'amt', lb: 'مبلغ ثابت' }, { v: 'full', lb: 'پرداخت کامل / نقدی (۱۰۰٪)' }
        ] },
        /* BUGFIX — الگوی باگ تکرارشونده ورود عدد در برخی مودال‌ها:
           این فیلدها در بعضی موبایل‌ها با money formatter دچار caret-reverse می‌شدند (مثل 15 → 51).
           برای پیش‌پرداخت، پایداری ورود از زیبایی نمایش مهم‌تر است؛ پس این سه فیلد plain numeric هستند. */
        { id: 'pct', label: 'درصد پیش‌پرداخت (۰ تا ۱۰۰)', type: 'number', money: false, value: old.pct || '', dir: 'ltr' },
        { id: 'docAmt', label: fx ? ('مبلغ پیش‌پرداخت به ارز سند (' + cur + ')') : 'مبلغ پیش‌پرداخت (ریال)', type: 'number', money: false, value: old.docAmt || (old.amt && !fx ? old.amt : ''), dir: 'ltr' },
        { id: 'rate', label: fx ? ('نرخ تسعیر ریال per ' + cur + ' *') : 'نرخ تسعیر (برای ریالی خالی)', type: 'number', money: false, value: old.rate || liveRate(cur) || '', dir: 'ltr' },
        { id: 'note', label: 'توضیح/شرایط پرداخت چاپی', type: 'textarea', rows: 2, value: old.note || '' }
      ],
      okText: 'ثبت پیش‌پرداخت',
      onOk: function (v) {
        var mode = v.mode || 'none';
        var pct = toNum(v.pct), docAmt = toNum(v.docAmt), rate = toNum(v.rate);
        if (mode === 'none') {
          o.advance = { mode: 'none', struct: true, t: faDate(), by: userName(), note: v.note || '' };
        } else if (mode === 'full') {
          if (fx && !rate) { alert('نرخ مرجع برای شرط پرداخت کامل ارزی الزامی است'); return; }
          o.advance = { mode: 'full', pct: 100, docAmt: total, cur: cur, rate: fx ? rate : 1, amt: fx ? Math.round(total * rate) : total, struct: true, t: faDate(), by: userName(), note: v.note || '' };
        } else if (mode === 'pct') {
          if (pct <= 0 || pct > 100) { alert('درصد پیش‌پرداخت باید بین ۰ تا ۱۰۰ باشد.'); return; }
          docAmt = total * pct / 100;
          if (fx && !rate) { alert('نرخ مرجع برای شرط پیش‌پرداخت ارزی الزامی است'); return; }
          o.advance = { mode: 'pct', pct: pct, docAmt: docAmt, cur: cur, rate: fx ? rate : 1, amt: fx ? Math.round(docAmt * rate) : Math.round(docAmt), struct: true, t: faDate(), by: userName(), note: v.note || '' };
          if (pct === 100) o.advance.mode = 'full';
        } else if (mode === 'amt') {
          if (docAmt <= 0) { alert('مبلغ پیش‌پرداخت الزامی است'); return; }
          var exceptional = docAmt > total;
          if (exceptional && !confirm('⚠️ مبلغ پیش‌پرداخت از مبلغ کل سند بیشتر است. فقط در حالت استثنایی و با ثبت audit ادامه دهید؟')) return;
          if (fx && !rate) { alert('نرخ مرجع برای شرط پیش‌پرداخت ارزی الزامی است'); return; }
          pct = total ? Math.round(docAmt * 10000 / total) / 100 : 0;
          o.advance = { mode: 'amt', pct: pct, docAmt: docAmt, cur: cur, rate: fx ? rate : 1, amt: fx ? Math.round(docAmt * rate) : Math.round(docAmt), exceptional: exceptional, struct: true, t: faDate(), by: userName(), note: v.note || '' };
          if (docAmt >= total && !exceptional) o.advance.mode = 'full';
        }
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_offers', offers, { reason: 'w4' }); else setData('ptf_crm_offers', offers);
        audit('پیشنهادها', 'ثبت/اصلاح شرط تجاری پیش‌پرداخت ' + no + ': ' + ptfAdvanceLabel(o), no);
        if (typeof renderOffers === 'function') renderOffers();
        if (typeof ptfToast === 'function') ptfToast('پیش‌پرداخت ساختاریافته ثبت شد', 'ok');
      }
    });
    if (typeof ptfAdvanceLiveBind === 'function') ptfAdvanceLiveBind(total, cur);
  };

  var _offerSaveAdv = window.offerSave;
  if (typeof _offerSaveAdv === 'function' && !window._advOfferSaveHooked) {
    window._advOfferSaveHooked = true;
    window.offerSave = function () {
      /* v34.7.44: این wrapper باید receipt تابع زیرین را تا orchestrator ثبت اتمیک
         برگرداند. حذف return باعث می‌شد legacy save واقعاً اجرا شود اما
         sales-domain-v2 نتیجه را undefined ببیند، rollback کند و دکمه ظاهراً هیچ
         واکنشی نداشته باشد. */
      var saveResult = _offerSaveAdv.apply(this, arguments);
      try {
        var st = window._offState || {};
        var o = getData('ptf_crm_offers').filter(function (x) { return x.no === st.no; })[0];
        if (!window.PTF_SALES_DOMAIN_V2 && o && (o.kind === 'CO' || o.kind === 'TC') && !o.advance && !o.advanceAsked) {
          o.advanceAsked = true;
          var list = getData('ptf_crm_offers');
          list = list.map(function (x) { return x.no === o.no ? o : x; });
          if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_offers', list, { reason: 'w4' }); else setData('ptf_crm_offers', list);
          setTimeout(function () { if (confirm('برای این پیشنهاد پیش‌پرداخت/شرایط پرداخت ساختاریافته ثبت شود؟')) ptfAdvanceOpen(o.no); }, 120);
        }
      } catch (e) {}
      return saveResult;
    };
  }

  var _setSt = window.offerSetSt;
  if (typeof _setSt === 'function') {
    window.offerSetSt = function (no, st, selEl) {
      var wasWon = (getData('ptf_crm_offers').filter(function (o) { return o.no === no; })[0] || {}).st === 'won';
      _setSt(no, st, selEl);
      var o = getData('ptf_crm_offers').filter(function (x) { return x.no === no; })[0];
      if (st === 'won' && o && o.st === 'won' && !wasWon && (o.kind === 'CO' || o.kind === 'TC') && !o.advance) {
        ptfAdvanceOpen(no);
      }
    };
  }

  /* وصول پیش‌پرداخت روی پیشنهاد و wrapper قدیمیِ مطالبات حذف شده‌اند.
     پیشنهاد فقط شرط تجاری (درصد/مبلغ/ارز مرجع) را نگه می‌دارد؛ هر دریافت واقعی
     باید به‌صورت Receipt ریالی در پرونده ثبت و از مبلغ ریالی فاکتور کسر شود. */

  /* ============ روتینگ تنخواه ============ */
  var _go = window.goPanel;
  window.goPanel = function (id, btn) {
    if (id === 'petty') {
      /* این wrapper پنل پایه را برای switch اجرایی نمی‌کند؛ بنابراین همین
         state/hash را که goPanel پایه برای همهٔ پنل‌ها می‌نویسد تکرار کن. */
      if (!btn && typeof window.ptfFindPanelButton === 'function') btn = window.ptfFindPanelButton(id);
      window.ptfActivePanel = id;
      if (!window._ptfNavIsRefresh) { try { window.scrollTo(0, 0); } catch (eScroll) {} }
      if (!window._ptfNavFromPop && !window._ptfNavIsRefresh) {
        try { history.pushState({ panel: id }, '', '#' + id); } catch (eHistory) {}
      }
      var btns = document.querySelectorAll('.sb-i'); for (var i = 0; i < btns.length; i++) btns[i].classList.remove('act');
      if (btn) btn.classList.add('act'); document.getElementById('pgTitle').textContent = '🏛 هاب مالی';
      /* ورود معمولی به هاب از تب تنخواه شروع می‌شود؛ اما sync پس از save/pull
         از همان goPanel برای بازسازی پنل عبور می‌کند و نباید تب فعال کاربر را
         به پیش‌فرض یا تب دیگری برگرداند. */
      if (!window._ptfNavIsRefresh || !window._finHubTab) window._finHubTab = 'petty';
      document.getElementById('panels').innerHTML = buildPetty(); renderPetty(); return;
    }
    _go(id, btn);
  };
})();

// v30.5: بستن خودکار گزارش ماه قبل + گردش بانک + ارجاع به حسابدار
window.ptfPettyPrevMonth = function(){
  try{
    var now=new Date();
    var y=now.getFullYear(), m=now.getMonth(); // 0-based, m-1 = prev month
    var prev=new Date(y, m-1, 1);
    var jyStr = new Intl.DateTimeFormat('fa-IR-u-nu-latn',{year:'numeric',month:'2-digit'}).format(prev);
    var parts=jyStr.split('/'); return parts[0]+'/'+('0'+parts[1]).slice(-2);
  }catch(e){
    try{ var s=faMonthNow().split('/'); var yy=parseInt(s[0],10); var mm=parseInt(s[1],10)-1; if(mm<=0){ mm=12; yy--; } return yy+'/'+('0'+mm).slice(-2); }catch(e2){ return ''; }
  }
};

window.ptfPettyAutoCloseCheck = function(){
  try{
    if(typeof isTreasurer!=='function' || !isTreasurer()) return;
    var prev=window.ptfPettyPrevMonth();
    if(!prev) return;
    var periods=getData('ptf_crm_petty_periods')||[];
    if(periods.some(function(p){ return p.month===prev; })) return; // قبلاً بسته شده
    var today=new Date().getDate();
    if(today>5) return; // فقط 5 روز اول ماه بعد پیشنهاد بده
    var data=window.ptfPettyPeriodData(prev);
    if(!data || (!data.petty.length && !data.tx.length)) return;
    if(typeof ptfToast==='function'){
      ptfToast('📅 گزارش تنخواه ماه '+prev+' آماده بستن است - موجودی: '+(data.balance||0).toLocaleString('fa-IR')+' ریال', 'info');
    }
    // نوتفیکیشن به حسابدار هم
    if(confirm('📅 گزارش تنخواه ماه قبل ('+prev+') آماده است:\n\nگردش: '+(data.totalOut||0).toLocaleString('fa-IR')+' ریال\nمانده: '+(data.balance||0).toLocaleString('fa-IR')+' ریال\n'+data.petty.length+' هزینه\n\nالان گزارش را ببندیم و به حسابدار ارجاع دهیم؟ (می‌توانید گردش بانک را هم پیوست کنید)')){
      pettyClosePeriod();
    }
  }catch(e){}
};

// اجرای چک خودکار بعد از لود
setTimeout(window.ptfPettyAutoCloseCheck, 4000);

/* ═══════════════════════════════════════════════════════════════════════════════
   v34.39.86 (PETTY-CODE-UNIQUENESS — رفع داده‌های باقی‌مانده از باگ کد تکراری)
   ─────────────────────────────────────────────────────────────────────────────────
   پیش از این، پیشوندهای PTX/PTY/PPR در موتور کدگذاری یکپارچه نبودند → شمارندهٔ
   `cd` به حافظهٔ در-مرورگرِ `_ptfCodeSeq` محدود و با ریفرش به صفر برمی‌گشت →
   تراکنش/هزینه/دوره‌های مجزا با `cd`ِ یکسان ساخته می‌شدند. منطق محاسبه موجودی
   (`ptfPettyBalance`) و merge (`ptfSmartMerge`) بر اساس `cd` کار می‌کنند، لذا همین
   تکرار، موجودی را در محل (جمع‌دوگانه) و در دستگاه‌های دیگر (ddup/گم‌شدنِ یکی)
   خراب می‌کرد.

   این تابع، داده‌های آلودهٔ باقی‌مانده از آن باگ را **ایمن** رفع می‌کند:
   - برای هر `cd`ی که در یک آرایه بیشتر از یک رکورد دارد، **یک رکورد** (نفس
     اولین، یعنی قدیمی‌ترین با حفظ ترتیب) روی همان `cd` می‌ماند و رکوردهای
     تکراریِ بعدی، کدهای یکتا و جدید می‌گیرند (هر کدام یک `cd` نو).
   - **هیچ رکورد حذف نمی‌شود** و مبالغ دست‌نخورده می‌ماند → محاسبه موجودی تغییر
     نمی‌کند (تنها `cd`ها یکتا می‌شوند تا merge درست کار کند).
   - ارجاعاتِ کراس (`acctTx`، `ref`، `pettyIds`/`txIds`، `costEvents`) را تغییر
       نمی‌دهیم: `cd`ِ اصلی بعد از رفع همچنان متعلق به رکورد canonical است و
       ارجاعات به آن همچنان معتبر و قابل‌پیگیری می‌مانند؛ تغییرشان ارجاعات
       صحیحِ مبتنی بر canonical را خراب می‌کرد.

   نصاب: تابع فقط در صورت موفقیتِ کاملِ تمام مراحل (اسکن، طرح تعویض، ذخیرهِ
   همه‌ی آرایه‌ها) نتایج را به‌صورت دائمی ذخیره می‌کند — با خطا، هیچ تغییری
   انجام نمی‌شود. */
window.ptfPettyRepairDuplicateCodes = function (opts) {
  opts = opts || {};
  if (opts.confirm !== 'PTF-PETTY-DEDUP') {
    return { ok: false, why: 'confirmation_required', msg: 'برای اجرای رفع کدهای تکراری تنخواه، confirmation: PTF-PETTY-DEDUP لازم است.' };
  }
  var ARRAYS = [
    { key: 'ptf_crm_petty_tx',     prefix: 'PTX' },
    { key: 'ptf_crm_petty',        prefix: 'PTY' },
    { key: 'ptf_crm_petty_periods', prefix: 'PPR' }
  ];
  function toArr(k) { var a = getData(k); return Array.isArray(a) ? a : []; }
  function maxNumFor(prefix, existingCodes) {
    var max = 1000;
    (existingCodes || []).forEach(function (c) {
      var m = String(c || '').match(/^([A-Z]+)-(\d+)$/i);
      if (m && String(m[1]).toUpperCase() === prefix) { var n = parseInt(m[2], 10); if (n > max) max = n; }
    });
    return max;
  }
  var report = { ok: true, repaired: [], unchanged: [], errors: [] };
  var plan = []; // {key, fromCd, toCd, index}

  // مرحله ۱: درکش کلامی — جمع‌آوری کدهای تکراری و طرح تعویض (بدون نوشتن)
  ARRAYS.forEach(function (spec) {
    try {
      var arr = toArr(spec.key);
      var byCd = {};
      arr.forEach(function (r, i) {
        if (!r || typeof r !== 'object') return;
        var cd = String(r.cd || '').trim();
        if (!cd) return;
        (byCd[cd] = byCd[cd] || []).push(i);
      });
      Object.keys(byCd).forEach(function (cd) {
        var idxs = byCd[cd];
        if (idxs.length <= 1) return;
        // keep first (oldest position = earliest in unshifted list) on original cd
        for (var k = 1; k < idxs.length; k++) {
          plan.push({ key: spec.key, prefix: spec.prefix, fromCd: cd, toCd: '', index: idxs[k] });
        }
      });
    } catch (e) { report.errors.push({ key: spec.key, stage: 'scan', error: String(e) }); }
  });

  if (!plan.length) {
    report.unchanged = ARRAYS.map(function (s) { return { key: s.key, count: toArr(s.key).length }; });
    return report;
  }

  // مرحله ۲: اختصاص کدهای جدید یکتا (با احتساب maxِ موجود + پیش‌وند)
  var usedCodes = {};
  ARRAYS.forEach(function (spec) {
    toArr(spec.key).forEach(function (r) { if (r && r.cd) usedCodes[String(r.cd)] = true; });
  });
  // به‌ترتیب، کدها را فقط بعد از استک‌کردن هر کد روی آرایه‌های محلی اصلی می‌گیریم
  // (با این که از maxِ کل استفاده می‌کنیم، در نهایت می‌گذاریم روی usedCodes)
  var maxes = {};
  ARRAYS.forEach(function (spec) {
    var codes = [];
    toArr(spec.key).forEach(function (r) { if (r && r.cd) codes.push(String(r.cd)); });
    maxes[spec.prefix] = maxNumFor(spec.prefix, codes);
  });
  plan.forEach(function (p) {
    var m = maxes[p.prefix];
    do { m++; p.toCd = p.prefix + '-' + m; } while (usedCodes[p.toCd]);
    usedCodes[p.toCd] = true;
    maxes[p.prefix] = m;
  });

  // مرحله ۳: ساخت نسخه‌های جدید آرایه‌ها با `cd`های تعویض‌شده (در حافظه)
  var next = {};
  ARRAYS.forEach(function (spec) {
    var arr = toArr(spec.key).map(function (r) {
      if (!r || typeof r !== 'object') return r;
      return Object.assign({}, r);
    });
    next[spec.key] = arr;
  });
  plan.forEach(function (p) { next[p.key][p.index].cd = p.toCd; });

  // مرحله ۴: ارجاعاتِ کراس را **الگوریتمی تغییر نمی‌دهیم**. دلیل: cdِ قدیمی بعد از
  //   رفع، هنوز متعلق به رکورد canonical (نخستین/تک‌واری) است و الزاماً باقی می‌ماند.
  //   بنابراین ارجاعاتی که به cdِ قدیمی داشتند (acctTx، ref، pettyIds/txIds،
  //   costEvents[].pettyCd/.cd) همچنان معتبر و قابل‌پیگیری هستند؛ تغییر دادنشان
  //   ارجاعات صحیحِ مبتنی بر canonical را خراب می‌کرد. رکوردهای تکراری، فقط در
  //   خودشان، کد یکتای تازه می‌گیرند.

  // مرحله ۵: ذخیرهِ نهایی — همه موفقیت‌آمیز باشد
  try {
    var allOk = true;
    ARRAYS.forEach(function (spec) {
      if (typeof setData !== 'function') { allOk = false; return; }
      var ok = setData(spec.key, next[spec.key]);
      if (ok === false) allOk = false;
    });
    if (!allOk) {
      report.ok = false;
      report.errors.push({ stage: 'persist', error: 'ذخیره کامل نشد — هیچ تغییری انجام نشد' });
      return report;
    }
  } catch (eP) {
    report.ok = false;
    report.errors.push({ stage: 'persist', error: String(eP) });
    return report;
  }

  // گزارش نهایی
  ARRAYS.forEach(function (spec) {
    var arr = toArr(spec.key);
    var dupCount = 0;
    var seen = {};
    arr.forEach(function (r) { if (r && r.cd) { if (seen[r.cd]) dupCount++; seen[r.cd] = 1; } });
    if (dupCount === 0) report.unchanged.push({ key: spec.key, count: arr.length });
  });
  plan.forEach(function (p) { report.repaired.push({ key: p.key, fromCd: p.fromCd, toCd: p.toCd }); });
  try { if (typeof audit === 'function') audit('تنساهم', 'رفع کدهای تکراری تنساهم — ' + report.repaired.length + ' رکورد دوباره کدی شد', 'petty-dedup'); } catch (eA) {}
  return report;
};
