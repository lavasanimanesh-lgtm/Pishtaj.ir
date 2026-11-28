/* =====================================================================
   PTF CRM — Commission workspace
   پورسانت فروش: گزارش مالیِ هم‌سبک هاب، با دوره شمسی و مبنای قابل حسابرسی.
   داده پیکربندی در ptf_crm_settings.commission می‌ماند؛ هیچ دفتر مستقل یا
   ثبت پرداخت خودکاری ساخته نمی‌شود.
   ===================================================================== */
(function () {
  'use strict';
  var KEY = 'ptf_crm_settings';
  function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function num(v) { return +String(v == null ? '' : v).replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[^\d.-]/g, '') || 0; }
  function money(v) { return Math.round(num(v)).toLocaleString('fa-IR') + ' ریال'; }
  function role() { try { return String(curRole() || ''); } catch (e) { return ''; } }
  function isSenior() { return ['admin', 'chairman', 'ceo', 'commercial'].indexOf(role()) > -1; }
  function me() { try { return (curSession() || {}).user || ''; } catch (e) { return ''; } }
  function data(k) { try { return getData(k) || []; } catch (e) { return []; } }
  function settings() { var s = data(KEY); return s && !Array.isArray(s) ? s : {}; }
  function saveSettings(s) { return setData(KEY, s); }
  function cfg() {
    var st = settings(); var c = st.commission || {};
    /* v34.5.35 (ابلاغ کارفرما): مبنای «CO برنده» حذف شد — فقط «وصولی واقعی» پس از
       تسویه کامل پرونده. فیلد legacy c.basis بی‌اثر نگه داشته می‌شود. */
    return { defaultPct: Math.max(0, Math.min(50, num(c.defaultPct == null ? 1 : c.defaultPct))), byUser: c.byUser || {} };
  }
  function userPct(u) { var c = cfg(); return c.byUser[u] != null && c.byUser[u] !== '' ? Math.max(0, Math.min(50, num(c.byUser[u]))) : c.defaultPct; }
  function users() { return data('ptf_crm_users').filter(function (u) { return u && (u.username || u.user); }); }
  function userLabel(u) { var hit = users().filter(function (x) { return (x.username || x.user) === u; })[0]; return hit ? (hit.name || hit.nm || u) : (u || 'بدون مالک'); }
  function faMonth() {
    try { if (typeof faMonthNow === 'function') return String(faMonthNow()); } catch (e) {}
    try { return new Intl.DateTimeFormat('fa-IR-u-nu-latn', { year: 'numeric', month: '2-digit' }).format(new Date()).replace('-', '/'); } catch (e2) { return ''; }
  }
  function normMonth(v) {
    var s = String(v || '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/-/g, '/').replace(/\s/g, '');
    var m = s.match(/^(1[34]\d{2})\/(\d{1,2})$/); if (!m || +m[2] < 1 || +m[2] > 12) return faMonth();
    return m[1] + '/' + String(+m[2]).padStart(2, '0');
  }
  function jalaliNextMonth(m) { var p = normMonth(m).split('/'), y = +p[0], mo = +p[1] + 1; if (mo > 12) { y++; mo = 1; } return y + '/' + String(mo).padStart(2, '0'); }
  function toIso(v) {
    var s = String(v || '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    var iso = s.match(/(19|20)\d{2}-\d{2}-\d{2}/); if (iso) return iso[0];
    var j = s.match(/(1[34]\d{2})[\/-](\d{1,2})[\/-](\d{1,2})/);
    if (j && typeof ptfJToISO === 'function') { try { return ptfJToISO(j[1] + '/' + j[2] + '/' + j[3]) || ''; } catch (e) {} }
    return '';
  }
  function toJalali(v) {
    var raw = String(v || '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).trim();
    if (!raw) return '';
    var jm = raw.match(/(1[34]\d{2})[\/-](\d{1,2})[\/-](\d{1,2})/);
    if (jm) return jm[1] + '/' + String(+jm[2]).padStart(2, '0') + '/' + String(+jm[3]).padStart(2, '0');
    var iso = toIso(raw);
    if (!iso) return raw;
    if (typeof ptfISOToJ === 'function') {
      try { var conv = ptfISOToJ(iso); if (conv) return conv; } catch (e) {}
    }
    try {
      var d = new Date(iso + 'T12:00:00Z');
      if (!isNaN(d.getTime())) return new Intl.DateTimeFormat('fa-IR-u-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '/');
    } catch (e2) {}
    return iso;
  }
  function bounds(month) {
    /* سازگاری با لینک/تستر قدیمی YYYY-MM؛ UI جدید فقط ماه شمسی می‌سازد. */
    var raw = String(month || '').trim();
    if (/^(19|20)\d{2}-\d{2}$/.test(raw)) {
      var y = +raw.slice(0, 4), m = +raw.slice(5, 7), ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
      return { month: raw, start: raw + '-01', end: ny + '-' + String(nm).padStart(2, '0') + '-01' };
    }
    month = normMonth(raw);
    var start = typeof ptfJToISO === 'function' ? (ptfJToISO(month + '/01') || '') : '';
    var end = typeof ptfJToISO === 'function' ? (ptfJToISO(jalaliNextMonth(month) + '/01') || '') : '';
    return { month: month, start: start, end: end };
  }
  function inBounds(v, b) { var iso = toIso(v); return !!(iso && b.start && b.end && iso >= b.start && iso < b.end); }
  function ownerInfo(o, d, inv) {
    var bCd = String((o && o.buyerCd) || (d && d.buyerCd) || (inv && inv.buyerCd) || '').trim();
    var bCo = String((o && o.buyerCo) || (d && d.buyerCo) || (inv && (inv.buyerCo || inv.buyer)) || '').trim();
    var c = null;
    if (bCd || bCo) {
      c = data('ptf_crm_customers').filter(function (x) {
        if (!x) return false;
        if (bCd && x.cd && String(x.cd).trim() === bCd) return true;
        if (bCo && ((x.co && String(x.co).trim() === bCo) || (x.coEn && String(x.coEn).trim() === bCo))) return true;
        return false;
      })[0] || null;
    }
    var custOwner = c && (c.owner || c.crBy);
    if (custOwner) {
      return {
        user: String(custOwner),
        source: (c.owner ? 'مالک مشتری' : 'ثبت‌کننده مشتری') + (c.co ? ' (' + c.co + ')' : '')
      };
    }
    if (o && o.owner) return { user: String(o.owner), source: 'مالک پیشنهاد' + (o.no ? ' (' + o.no + ')' : '') };
    if (o && o.issuedBy) return { user: String(o.issuedBy), source: 'صادرکننده پیشنهاد' + (o.no ? ' (' + o.no + ')' : '') };
    if (o && (o.crBy || o.by)) return { user: String(o.crBy || o.by), source: 'ثبت‌کننده پیشنهاد' + (o.no ? ' (' + o.no + ')' : '') };
    if (d && (d.owner || d.salesOwner || d.crBy)) {
      return { user: String(d.owner || d.salesOwner || d.crBy), source: 'مسئول پرونده فروش' };
    }
    if (inv && (inv.owner || inv.crBy)) {
      return { user: String(inv.owner || inv.crBy), source: 'ثبت‌کننده فاکتور' };
    }
    return { user: '', source: 'مالک مشخص نشده' };
  }
  function ownerOf(o, d, inv) { return ownerInfo(o, d, inv).user; }
  function activePayment(p) { return !!p && p.status !== 'void' && p.status !== 'reversal' && !p.voided; }
  function payAmt(p) { return num(p.amountIrr || p.amt || p.amount); }
  function payWhen(p, inv) { return p.dateISO || p.iso || p.date || p.t || inv.issueDate || inv.date || inv.t || ''; }
  /* مبنای پورسانت فقط مبلغ پایهٔ فاکتور است؛ VAT حتی در fallback نباید وارد شود.
     مسیر اصلی از AR-SSOT استفاده می‌کند تا مرجوعیِ مبتنی بر مبلغ کل، به همان نسبت
     از پایه نیز کسر شود. */
  function commissionBaseAfterReturns(inv) {
    if (window.PTF && window.PTF.ar && typeof window.PTF.ar.invoiceBaseAfterReturnsIRR === 'function') {
      return window.PTF.ar.invoiceBaseAfterReturnsIRR(inv);
    }
    if (window.PTF && window.PTF.ar && typeof window.PTF.ar.invoiceCaps === 'function' && typeof window.PTF.ar.invoiceNetAfterReturnsIRR === 'function') {
      var caps = window.PTF.ar.invoiceCaps(inv);
      var net = window.PTF.ar.invoiceNetAfterReturnsIRR(inv);
      return caps.amount > 0 ? Math.max(0, Math.round(caps.base * net / caps.amount)) : 0;
    }
    var base = num(inv && (inv.base != null ? inv.base : inv.baseAmountIRR));
    var vat = num(inv && (inv.vat != null ? inv.vat : inv.vatAmountIRR));
    var gross = num(inv && (inv.amount != null ? inv.amount : inv.totalAmountIRR));
    if (gross <= 0) gross = base + vat;
    var baseCap = Math.max(0, gross - Math.min(Math.max(0, vat), gross));
    var invId = String(inv && (inv._id || inv.cd) || ''), invNo = String(inv && inv.no || '');
    var returned = data('ptf_crm_sales_returns').filter(function (r) {
      if (!r || r.status === 'void' || r.status === 'deleted' || r.voided) return false;
      var rid = String(r.invoiceId || r.invoiceCd || ''), rno = String(r.invoiceNo || '');
      return (!!invId && rid === invId) || (!!invNo && !rid && rno === invNo);
    }).reduce(function (sum, r) { return sum + num(r.totalAmount); }, 0);
    returned = Math.min(gross, Math.max(0, returned));
    return gross > 0 ? Math.max(0, Math.round(baseCap * (gross - returned) / gross)) : 0;
  }

  window.ptfCommissionCalc = function (opts) {
    opts = opts || {};
    var c = cfg();
    var b = bounds(opts.month || opts.period || faMonth());
    var only = opts.user || '';
    var map = {};
    function row(u) { u = u || '_unassigned'; if (!map[u]) map[u] = { user: u, label: userLabel(u === '_unassigned' ? '' : u), pct: userPct(u === '_unassigned' ? '' : u), base: 0, lines: [] }; return map[u]; }

    /* پورسانت فقط پس از تسویه کامل «کل پرونده» آزاد می‌شود.
       - مبنا = مبلغ پایهٔ فاکتورهای پرونده، پس از مرجوعی و بدون ارزش افزوده؛
         وصولی فقط شرط آزادسازی و تعیین ماه است، نه مبلغ مبنای پورسانت.
       - ماه انتساب = ماه ثبت آخرین وصولی تکمیل‌کننده (ماه تسویه کامل).
       - فاکتور یتیم (بدون پرونده) از محاسبه حذف می‌شود (تصمیم کارفرما).
       - مبنای «CO برنده» حذف شده است.
       ═══ v34.39.13 (COMMISSION-ARCHIVE-ZERO — گزارش کارفرما) ═══
       sfArchive پرونده را از ptf_crm_deals حذف و به ptf_crm_projects
       (state:archived, origin:salesfile) منتقل می‌کند. calc قبلی فقط deals را
       می‌دید ⇒ بعد از مختومه/بایگانی، dealOf=null و پورسانت صفر می‌شد — درست
       وقتی که از نظر کسب‌وکار باید قطعی و قابل تصویب بماند تا تسویهٔ پرداخت
       پورسانت. حالا پروندهٔ بایگانی‌شدهٔ settled هم پروندهٔ معتبر است. */
    var offersByNo = {};
    data('ptf_crm_offers').forEach(function (o) { if (o && o.no) offersByNo[o.no] = o; });
    var deals = data('ptf_crm_deals');
    /* پرونده‌های بایگانی‌شدهٔ فروش (مختومهٔ settled) — هم‌سنگ archivedCaseForOffer */
    var archivedCases = data('ptf_crm_projects').filter(function (p) {
      if (!p || p.origin !== 'salesfile') return false;
      if (String(p.state || '').toLowerCase() !== 'archived') return false;
      /* lost = مختومه بدون فاکتور/برد — پورسانت ندارد */
      if (String(p.closeKind || '') === 'lost') return false;
      return true;
    });
    /* v35: دریافت پرونده و تخصیص FIFO خارج از payments[] فاکتور نگهداری می‌شود. */
    var caseReceiptsById = {}, invoiceAllocations = {};
    data('ptf_crm_case_receipts').forEach(function (r) { if (r && r.status === 'posted' && !r.voided) caseReceiptsById[String(r._id || r.cd || '')] = r; });
    data('ptf_crm_receipt_allocations').forEach(function (a) {
      if (!a || a.status === 'void' || a.status === 'replaced' || a.status === 'deleted') return;
      var k = String(a.invoiceId || ''); if (!k) return;
      (invoiceAllocations[k] = invoiceAllocations[k] || []).push(a);
    });

    /* کلید پایدار گروه‌بندی: dealCd اصلی (برای بایگانی ARC-*) یا cd زنده */
    function dealGroupKey(d) {
      if (!d) return '';
      return String(d.dealCd || d.cd || d.no || '');
    }
    function matchCase(x, inv, o) {
      if (!x) return false;
      var offerNo = o && o.no ? String(o.no) : '';
      var won = String(x.wonOffer || x.offerNo || '');
      if (offerNo && (won === offerNo)) return true;
      if (offerNo && Array.isArray(x.offerNos) && x.offerNos.some(function (n) { return n != null && String(n) === offerNo; })) return true;
      if (o && o.inqNo && x.inqNo && String(x.inqNo) === String(o.inqNo)) return true;
      var invDeal = String(inv.dealCd || inv.dealRef || inv.projectCd || inv.caseId || '');
      if (invDeal) {
        if (String(x.cd || '') === invDeal || String(x.dealCd || '') === invDeal || String(x.no || '') === invDeal) return true;
      }
      if (inv.inqNo && x.inqNo && String(x.inqNo) === String(inv.inqNo)) return true;
      return false;
    }
    function dealOf(inv) {
      var o = offersByNo[inv.offerNo] || {};
      /* ۱) پروندهٔ زنده در deals اولویت دارد */
      var d = deals.filter(function (x) { return matchCase(x, inv, o); })[0];
      if (d) return d;
      /* ۲) پروندهٔ بایگانی‌شدهٔ settled (پس از sfArchive) — تا تسویهٔ پورسانت صفر نشود */
      d = archivedCases.filter(function (x) { return matchCase(x, inv, o); })[0];
      return d || null;
    }

    var groups = {};
    data('ptf_crm_invoices').forEach(function (inv) {
      /* LC-01 (v34.7.21): تعریف واحد «سند فعال» — فاکتور superseded (صورتحساب غیررسمیِ
         جایگزین‌شده با فاکتور رسمی) نباید در مبنای پورسانت بماند؛ در غیر این صورت همان فروش
         دوبار پورسانت می‌گرفت. fallback رفتار قبلی حفظ شده است. */
      if (!inv) return;
      var _liveInv = (window.PTF && window.PTF.ar && typeof window.PTF.ar.activeInvoice === 'function')
        ? window.PTF.ar.activeInvoice(inv) : (inv.status !== 'void');
      if (!_liveInv) return;
      var d = dealOf(inv);
      if (!d) return; /* فاکتور بدون پرونده = از محاسبه حذف */
      var o = (inv.offerNo && offersByNo[inv.offerNo]) || offersByNo[String(d.wonOffer || d.offerNo || '')] || {};
      var gk = dealGroupKey(d);
      if (!gk) return;
      var oi = ownerInfo(o, d, inv);
      var g = groups[gk] || (groups[gk] = {
        deal: d,
        offer: o,
        owner: oi.user,
        ownerSource: oi.source,
        invoices: [],
        archived: !!(d.origin === 'salesfile' && String(d.state || '').toLowerCase() === 'archived')
      });
      /* اگر همزمان live و archive به هر دلیل match شوند، live برنده است */
      if (g.archived && !(d.origin === 'salesfile')) {
        g.deal = d;
        g.archived = false;
        if (oi.user) { g.owner = oi.user; g.ownerSource = oi.source; }
      } else if (!g.owner && oi.user) {
        g.owner = oi.user;
        g.ownerSource = oi.source;
      }
      if ((!g.offer || !g.offer.no) && o && o.no) g.offer = o;
      g.invoices.push(inv);
    });

    Object.keys(groups).forEach(function (key) {
      var g = groups[key];
      if (!g.invoices.length) return;
      var allPaid = true, lastWhen = '', lastWhenFa = '', lastPayRef = '', base = 0;
      var grossTotal = 0, vatTotal = 0, returnTotal = 0, paidTotal = 0, invDetails = [];
      g.invoices.forEach(function (inv) {
        var pays = (inv.payments || []).concat(inv.pays || []).filter(window.PTF && PTF.isPaymentActive ? PTF.isPaymentActive : activePayment).filter(function (p) { return !(window.PTF_SALES_DOMAIN_V2 && (p.fromAdvance || p.migratedToReceiptId || p.financialProjectionDisabled)); });
        var paid = pays.reduce(function (s, p) { return s + payAmt(p); }, 0);
        var v2Allocs = invoiceAllocations[String(inv._id || inv.cd || '')] || [];
        paid += v2Allocs.reduce(function (s, a) { return s + (+a.amountIRR || 0); }, 0);
        /* مبلغ قابل‌مقایسه با وصولی: AR-SSOT اگر هست، وگرنه amount فاکتور */
        var invDue = num(inv.amount != null ? inv.amount : inv.totalAmountIRR);
        if (window.PTF && window.PTF.ar && typeof window.PTF.ar.invoiceNetAfterReturnsIRR === 'function') {
          try { invDue = window.PTF.ar.invoiceNetAfterReturnsIRR(inv); } catch (eNet) {}
        }
        if (invDue - paid > 0.5) { allPaid = false; return; }
        /* مبنای عددی: پایهٔ فاکتور پس از مرجوعی و بدون VAT. شرط تسویه (بالا) طبق
           قراردادِ مصوبِ v34.39.19 (REALBUY-FINANCE): خالصِ بعد از مرجوعیِ هر فاکتور
           (max(0, amount − returned)، شامل VATِ سهمِ فسخ‌نشده) — فاکتورِ دارای مرجوعی
           دیگر پورسانت را برای همیشه قفل نمی‌کند؛ قراردادِ قبلی (v34.5.35) روی
           مبلغِ خام بود (SPEC-COMMISSION-SETTLEMENT-GATE-2026-08-14.md). */
        var _commissionBase = commissionBaseAfterReturns(inv);
        base += _commissionBase;
        var invBaseRaw = num(inv.base != null ? inv.base : inv.baseAmountIRR);
        var invVatRaw = num(inv.vat != null ? inv.vat : inv.vatAmountIRR);
        var invGross = num(inv.amount != null ? inv.amount : inv.totalAmountIRR);
        if (invGross <= 0) invGross = invBaseRaw + invVatRaw;
        var invReturned = 0;
        if (window.PTF && window.PTF.ar && typeof window.PTF.ar.returnedAmountIRR === 'function') {
          try { invReturned = num(window.PTF.ar.returnedAmountIRR(inv)); } catch (eRet) { invReturned = Math.max(0, invGross - invDue); }
        } else {
          invReturned = Math.max(0, invGross - invDue);
        }
        grossTotal += invGross;
        vatTotal += invVatRaw;
        returnTotal += invReturned;
        paidTotal += paid;
        invDetails.push({
          no: String(inv.no || inv._id || inv.cd || '—'),
          gross: invGross,
          vat: invVatRaw,
          returned: invReturned,
          base: _commissionBase,
          paid: paid,
          unofficial: !!(inv.unofficial || inv.kind === 'unofficial' || inv.ledger === 'unofficial')
        });
        pays.forEach(function (p) {
          var wRaw = payWhen(p, inv);
          var iso = toIso(wRaw);
          if (iso && iso >= lastWhen) {
            lastWhen = iso;
            lastWhenFa = toJalali(p.date || p.t || wRaw || iso);
            lastPayRef = String(p.doc || p.ref || p.how || '');
          }
        });
        v2Allocs.forEach(function (a) {
          var rc = caseReceiptsById[String(a.receiptId || '')] || {};
          var wRaw = rc.receivedAt || rc.dateISO || rc.t || '';
          var iso = toIso(wRaw);
          if (iso && iso >= lastWhen) {
            lastWhen = iso;
            lastWhenFa = toJalali(rc.dateFa || rc.t || wRaw || iso);
            lastPayRef = String(rc.refNo || rc.doc || rc.cd || rc.method || '');
          }
        });
      });
      if (!allPaid || base <= 0) return;
      /* اگر تاریخ وصولی قابل استخراج نبود ولی پرونده بایگانی settled است،
         از closedAt بایگانی به‌عنوان ماه آزادسازی استفاده کن (auto-settle بدون ISO). */
      if (!lastWhen && g.archived) {
        var archRaw = g.deal.closedAt || g.deal.t || g.deal.autoSettleDate || '';
        lastWhen = toIso(archRaw) || '';
        lastWhenFa = toJalali(archRaw || lastWhen);
        lastPayRef = 'تسویه بایگانی';
      }
      if (!lastWhen || !inBounds(lastWhen, b)) return;
      var r = row(g.owner);
      r.base += base;
      r.grossTotal = (r.grossTotal || 0) + grossTotal;
      r.vatTotal = (r.vatTotal || 0) + vatTotal;
      r.returnTotal = (r.returnTotal || 0) + returnTotal;
      var lineInqNo = String(g.deal.inqNo || (g.offer && g.offer.inqNo) || '');
      var lineDealCd = String(g.deal.dealCd || g.deal.cd || g.deal.no || '');
      var lineOfferNo = String(g.deal.wonOffer || g.deal.offerNo || (g.offer && g.offer.no) || '');
      var lineBuyer = String(g.deal.buyerCo || (g.offer && g.offer.buyerCo) || '');
      r.lines.push({
        type: 'settled',
        ref: lineInqNo || lineDealCd || '',
        inqNo: lineInqNo,
        dealCd: lineDealCd,
        offer: lineOfferNo,
        buyer: lineBuyer,
        ownerSource: g.ownerSource || '',
        grossTotal: grossTotal,
        vatTotal: vatTotal,
        returnTotal: returnTotal,
        paidTotal: paidTotal,
        amount: base,
        pct: r.pct,
        commission: Math.round(base * r.pct / 100),
        date: lastWhen,
        dateFa: lastWhenFa || toJalali(lastWhen),
        lastPayRef: lastPayRef,
        invoiceCount: invDetails.length,
        invoices: invDetails,
        archived: !!g.archived
      });
    });

    var rows = Object.keys(map).map(function (k) {
      var r = map[k];
      r.lines.sort(function (a, b2) { return String(b2.date || '').localeCompare(String(a.date || '')); });
      r.commission = Math.round(r.base * r.pct / 100);
      return r;
    }).filter(function (r) {
      if (only && r.user !== only) return false;
      return r.base > 0 || r.user === '_unassigned';
    }).sort(function (a, b2) { return b2.commission - a.commission; });
    return { basis: 'collected', basisFormula: 'invoice_base_ex_vat_after_returns', period: b, rows: rows, totalBase: rows.reduce(function (s, r) { return s + r.base; }, 0), totalCommission: rows.reduce(function (s, r) { return s + r.commission; }, 0), cfg: c };
  };

  /* ---------- چرخه مالی پورسانت ----------
     تصویب دوره (approval) = شناسایی بدهی پورسانت به کارشناس و باز شدن ردیف تسویه (بدون برداشت از خزانه و بدون ثبت زودهنگام هزینه جاری).
     تسویه پورسانت (payment) = منوط به الحاق الزامی سند بانکی؛ هم‌زمان دقیقاً یک برداشت از خزانه ثبت می‌کند
     و ردیف هزینه جاری را روی «ماه واقعی تسویه» می‌نشاند. */
  var REC_KEY = 'ptf_crm_commission_records';
  function records() { var r = data(REC_KEY); return Array.isArray(r) ? r : []; }
  function saveRecords(r) { return setData(REC_KEY, r || []); }
  function activeApproval(r) { return r && r.kind === 'approval' && r.status === 'approved' && !r.voided; }
  function commissionPaymentActive(r) { return r && r.kind === 'payment' && r.status === 'posted' && !r.voided; }
  function approvalPaid(cd) { return records().filter(function (r) { return commissionPaymentActive(r) && r.approvalCd === cd; }).reduce(function (s, r) { return s + num(r.amount); }, 0); }
  function approvalRemain(r) { return Math.max(0, num(r && r.amount) - approvalPaid(r && r.cd)); }
  window.ptfCommissionLiability = function () { return records().filter(activeApproval).reduce(function (s, r) { return s + approvalRemain(r); }, 0); };

  function jalaliMonthFromDate(v) {
    var j = toJalali(v);
    var m = String(j || '').match(/^(1[34]\d{2})\/(\d{2})\/(\d{2})$/);
    if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return '';
    return m[1] + '/' + m[2];
  }
  function validDocFiles(files) {
    return (Array.isArray(files) ? files : []).filter(function (f) {
      return !!(f && (f.key || f.url || f.dataUrl || f.id));
    });
  }
  function makeOpexRowId() {
    try { if (window.crypto && typeof window.crypto.randomUUID === 'function') return 'opx_' + window.crypto.randomUUID(); } catch (e) {}
    return 'opx_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }
  function nextUniqueCode(prefix, existingList) {
    var list = Array.isArray(existingList) ? existingList : [];
    var c = typeof genCode === 'function' ? genCode(prefix) : (prefix + '-' + Date.now());
    var tries = 0;
    while (list.some(function (x) { return x && x.cd === c; }) && tries < 10) {
      c = typeof genCode === 'function' ? genCode(prefix) : (prefix + '-' + Date.now() + '-' + tries);
      tries++;
    }
    if (list.some(function (x) { return x && x.cd === c; })) {
      var maxN = 1000;
      list.forEach(function (x) {
        var m = String((x && x.cd) || '').match(new RegExp('^' + prefix + '-(\\d+)$', 'i'));
        if (m && +m[1] > maxN) maxN = +m[1];
      });
      c = prefix + '-' + (maxN + 1);
    }
    return c;
  }
  function refreshCommissionLinkedViews() {
    ptfCommissionRefresh();
    try { if (typeof window.ptfOpexRender === 'function') window.ptfOpexRender(); } catch (e1) {}
    try { if (typeof window.ptfTreasuryRender === 'function') window.ptfTreasuryRender(); } catch (e2) {}
    try {
      var wcEl = document.getElementById('wcBox');
      if (wcEl && wcEl.getAttribute && wcEl.getAttribute('data-finlazy') !== '1' && typeof window.wcRender === 'function') window.wcRender();
    } catch (e3) {}
    try {
      var fsEl = document.getElementById('fiscalBox');
      if (fsEl && fsEl.getAttribute && fsEl.getAttribute('data-finlazy') !== '1' && typeof window.ptfFiscalRender === 'function') window.ptfFiscalRender();
    } catch (e4) {}
  }
  function syncPayFilesToOpex(pay) {
    if (!pay) return;
    var all = data('ptf_crm_opex');
    if (!Array.isArray(all) || !all.length) return;
    var changed = false;
    all.forEach(function (x) {
      if (!x) return;
      var matched = (pay.cd && x.commissionPaymentCd === pay.cd) ||
        (pay.opexRowId && x._opexRowId === pay.opexRowId) ||
        (pay.opexCd && x.cd === pay.opexCd && (!x.commissionPaymentCd || x.commissionPaymentCd === pay.cd));
      if (matched) {
        x.files = (pay.files || []).slice();
        x.updatedAt = new Date().toISOString();
        changed = true;
      }
    });
    if (changed) {
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_opex', all, { reason: 'commission-opex-files' }); else setData('ptf_crm_opex', all);
      if (typeof ptfSyncTrackRecordSave === 'function') {
        try { ptfSyncTrackRecordSave({ key: 'ptf_crm_opex', id: pay.opexCd || pay.cd, label: 'به‌روزرسانی سند هزینه پورسانت' }); } catch (eS) {}
      }
    }
  }

  /* رسید تسویه پورسانت — ضمیمهٔ فایل روی رکورد پرداخت (kind=payment) و همگام با ردیف هزینه جاری */
  function commissionPayRecord(cd) { return records().filter(function (r) { return r && r.cd === cd; })[0] || null; }
  window.ptfCommissionPayAddFile = function (payCd) {
    var pay = commissionPayRecord(payCd);
    if (!pay || pay.kind !== 'payment') { alert('رکورد پرداخت یافت نشد'); return; }
    document.querySelectorAll('#cmPayAttachDlg').forEach(function (el) { el.remove(); });
    var html = '<div class="md-b" id="cmPayAttachDlg" style="display:grid;z-index:3000" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:460px"><h3>📎 رسید تسویه پورسانت</h3><div style="font-size:11.5px;color:#047857;margin-bottom:7px">پس از تکمیل آپلود، سند هم‌زمان روی تسویه پورسانت و ردیف هزینه جاری ذخیره می‌شود.</div><div id="cmPayAttachWrap"></div><div style="text-align:left;margin-top:9px"><button class="bt" onclick="this.closest(\'.md-b\').remove();if(typeof ptfCommissionRefresh===\'function\')ptfCommissionRefresh()">تمام</button></div></div></div>';
    var host = document.getElementById('panels') || document.body;
    if (host && typeof host.insertAdjacentHTML === 'function') host.insertAdjacentHTML('beforeend', html);
    if (typeof attachUploadWidget === 'function') attachUploadWidget('cmPayAttachWrap', 'commission-pay/' + payCd, function (f) {
      var list = records(); var p = list.filter(function (x) { return x.cd === payCd; })[0];
      if (!p) return;
      p.files = p.files || [];
      if (!p.files.some(function (x) { return x && x.key === f.key; })) p.files.push(f);
      saveRecords(list);
      syncPayFilesToOpex(p);
      try { audit('پورسانت', 'افزودن رسید تسویه به پرداخت ' + payCd, payCd); } catch (e) {}
      if (typeof ptfToast === 'function') ptfToast('✅ رسید تسویه ذخیره و با هزینه جاری همگام شد', 'ok');
    }, function (key) {
      var list = records(); var p = list.filter(function (x) { return x.cd === payCd; })[0];
      if (!p) return;
      var remFiles = (p.files || []).filter(function (x) { return x && x.key !== key; });
      if (!remFiles.length) { alert('⛔ داشتن حداقل یک سند تسویه الزامی است.'); return; }
      p.files = remFiles;
      saveRecords(list);
      syncPayFilesToOpex(p);
    });
  };
  window.ptfCommissionPayRemoveFile = function (payCd, key) {
    var curPay = commissionPayRecord(payCd);
    if (!curPay || curPay.kind !== 'payment') { alert('رکورد پرداخت یافت نشد.'); return; }
    var remaining = (curPay.files || []).filter(function (x) { return x && x.key !== key; });
    if (!remaining.length) {
      alert('⛔ داشتن حداقل یک سند تسویه برای پرداخت ثبت‌شده الزامی است.\n\nاگر قصد تعویض سند را دارید، ابتدا سند جدید را از دکمه «📎 رسید» بارگذاری کنید و سپس سند قبلی را حذف نمایید.');
      return;
    }
    if (!confirm('این رسید از پرداخت، هزینه جاری و فضای ابری حذف شود؟')) return;
    if (typeof window.ptfDeleteStoredFile !== 'function') { alert('سرویس حذف فایل آماده نیست؛ صفحه را تازه کنید.'); return; }
    window.ptfDeleteStoredFile(key, function (res) {
      if (!res.ok) { if (typeof ptfToast === 'function') ptfToast('⛔ سند حذف نشد: ' + res.error, 'warn'); else alert(res.error); return; }
      var list = records(); var p = list.filter(function (x) { return x.cd === payCd; })[0];
      if (p) {
        p.files = (p.files || []).filter(function (x) { return x && x.key !== key; });
        saveRecords(list);
        syncPayFilesToOpex(p);
      }
      if (typeof ptfToast === 'function') ptfToast('رسید از رکورد و فضای ابری حذف شد', 'warn');
      refreshCommissionLinkedViews();
    });
  };
  function commissionOpex(ap, pay) {
    var all = data('ptf_crm_opex').slice();
    var nowIso = new Date().toISOString();
    var settleMonth = pay.settleMonth || jalaliMonthFromDate(pay.dateFa || pay.dateISO) || ap.month;
    var descTxt = 'تسویه پورسانت فروش — ' + (pay.userLabel || ap.userLabel || ap.user || '') + ' (دوره ' + ap.month + (pay.doc ? ' — سند ' + pay.doc : '') + ')';
    /* سازگاری با داده‌های قدیمی: اگر از نسخه‌های قبلی ردیف OPEX تسویه‌نشده‌ای هنگام تصویب ساخته شده بود،
       به‌جای ساخت هزینهٔ تکراری، همان ردیف را به ماه واقعی تسویه ارتقا یا سرشکن می‌کنیم. */
    var legacy = all.filter(function (x) {
      return x && x.commissionApprovalCd === ap.cd && !x.commissionPaymentCd && x.st !== 'settled' && x.st !== 'void' && x.status !== 'void' && !x.voided;
    })[0] || null;
    if (legacy && num(legacy.amt) <= num(pay.amount)) {
      legacy._opexRowId = legacy._opexRowId || makeOpexRowId();
      legacy.cat = 'پورسانت فروش کارکنان';
      legacy.amt = num(pay.amount);
      legacy.month = settleMonth;
      legacy.desc = descTxt;
      legacy.isOfficial = false;
      legacy.status = 'approved';
      legacy.st = 'settled';
      legacy.payHow = 'bank';
      legacy.settleDoc = pay.doc;
      legacy.settledBy = me();
      legacy.settledT = pay.dateFa || faDateTime();
      legacy.settleISO = pay.dateISO;
      legacy.files = (pay.files || []).slice();
      legacy.commissionApprovalCd = ap.cd;
      legacy.commissionPaymentCd = pay.cd;
      legacy.commissionCycle = ap.cycle;
      legacy.commissionCycleMonth = ap.month;
      legacy.updatedAt = nowIso;
      if (setData('ptf_crm_opex', all) === false) return null;
      return legacy;
    }
    if (legacy && num(legacy.amt) > num(pay.amount)) {
      legacy.amt = Math.max(0, num(legacy.amt) - num(pay.amount));
      legacy.updatedAt = nowIso;
    }
    var o = {
      _opexRowId: makeOpexRowId(),
      cd: nextUniqueCode('OPX', all),
      cat: 'پورسانت فروش کارکنان',
      amt: num(pay.amount),
      month: settleMonth,
      t: faDateTime(),
      by: me(),
      desc: descTxt,
      isOfficial: false,
      status: 'approved',
      st: 'settled',
      payHow: 'bank',
      settleDoc: pay.doc,
      settledBy: me(),
      settledT: pay.dateFa || faDateTime(),
      settleISO: pay.dateISO,
      files: (pay.files || []).slice(),
      commissionApprovalCd: ap.cd,
      commissionPaymentCd: pay.cd,
      commissionCycle: ap.cycle,
      commissionCycleMonth: ap.month,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    all.unshift(o);
    if (setData('ptf_crm_opex', all) === false) return null;
    return o;
  }
  window.ptfCommissionApproveCycle = function () {
    if (!isSenior()) { alert('⛔ فقط مدیران ارشد می‌توانند دوره پورسانت را تصویب کنند.'); return; }
    var month = normMonth((document.getElementById('cmMonth') || {}).value || window._cmMonth || faMonth());
    if (typeof ptfFinanceAssertWritable === 'function') {
      var g = ptfFinanceAssertWritable(month, { action: 'تصویب دوره پورسانت' });
      if (!g.ok) return;
    }
    var basis = 'collected';
    var cycle = month + '|' + basis;
    var old = records().filter(function (r) { return activeApproval(r) && r.cycle === cycle; });
    if (old.length) { alert('این دوره قبلاً تصویب شده است. برای اصلاح از ابطال تصویب استفاده کنید.'); return; }
    var res = window.ptfCommissionCalc({ month: month, basis: basis });
    var rows = res.rows.filter(function (r) { return r.user !== '_unassigned' && r.commission > 0; });
    if (!rows.length) { alert('برای این دوره پورسانت قابل تصویبی وجود ندارد. ابتدا مالک مشتری/وصولی را بررسی کنید.'); return; }
    if (!confirm('تصویب دوره پورسانت ' + month + '؟\n\n' + rows.length + ' کارشناس | جمع بدهی پورسانت: ' + money(res.totalCommission) + '\n\nپس از تصویب، ردیف تسویه برای هر کارشناس باز می‌شود.\nبرداشت از خزانه و ثبت در هزینه‌های جاری فقط پس از تسویه و الحاق سند انجام خواهد شد.')) return;
    var list = records().slice(), made = [], nowIso = new Date().toISOString();
    rows.forEach(function (r) {
      var snapLines = JSON.parse(JSON.stringify(r.lines || []));
      var rec = {
        cd: nextUniqueCode('COM', list),
        kind: 'approval',
        cycle: cycle,
        month: month,
        basis: basis,
        user: r.user,
        userLabel: r.label,
        base: r.base,
        pct: r.pct,
        amount: r.commission,
        status: 'approved',
        ledger: 'unofficial',
        t: faDateTime(),
        createdAt: nowIso,
        updatedAt: nowIso,
        by: me(),
        lines: snapLines
      };
      list.unshift(rec);
      made.push(rec);
    });
    if (!made.length || saveRecords(list) === false) { alert('⛔ تصویب دوره روی حافظهٔ پایدار ذخیره نشد؛ هیچ موفقیتی اعلام نمی‌شود.'); return; }
    try { audit('پورسانت', 'تصویب دوره ' + month + ' — ' + made.length + ' کارشناس / ' + money(made.reduce(function (s, r) { return s + r.amount; }, 0)) + ' (باز شدن ردیف تسویه)', cycle); } catch (e) {}
    if (typeof ptfSyncTrackRecordSave === 'function') ptfSyncTrackRecordSave({ key: REC_KEY, id: cycle, label: 'تصویب دوره پورسانت' });
    if (typeof ptfToast === 'function') ptfToast('✅ دوره ' + month + ' تصویب شد و ردیف تسویه کارشناسان باز گردید', 'ok');
    window._cmMonth = month;
    refreshCommissionLinkedViews();
  };
  window.ptfCommissionPay = function (cd, prefill) {
    if (!isSenior()) { alert('⛔ فقط مدیران ارشد می‌توانند تسویه پورسانت ثبت کنند.'); return; }
    var ap = records().filter(function (r) { return activeApproval(r) && r.cd === cd; })[0];
    if (!ap) { alert('سند تصویب فعال یافت نشد.'); return; }
    var remain = approvalRemain(ap); if (!remain) { alert('این پورسانت قبلاً کامل تسویه شده است.'); return; }
    var pre = prefill || {};
    var defDate = pre.date != null ? String(pre.date) : (typeof faDate === 'function' ? faDate() : '');
    ptfDialog({
      title: '💳 تسویه پورسانت و الحاق سند — ' + ap.userLabel,
      body: 'دوره پورسانت: <b>' + esc(ap.month) + '</b> | مانده قابل تسویه: <b>' + money(remain) + '</b><br><small>⚠️ الحاق تصویر یا فایل رسید بانکی الزامی است. با ثبت تسویه، مبلغ از خزانه کسر شده و هم‌زمان در «هزینه‌های جاری» روی <b>ماه واقعی تسویه</b> ثبت می‌گردد.</small>',
      fields: [
        { id: 'amt', label: 'مبلغ تسویه (ریال)', type: 'number', value: String(pre.amt != null ? pre.amt : remain), dir: 'ltr', required: true },
        { id: 'doc', label: 'شماره حواله / سند بانکی', value: String(pre.doc || ''), required: true },
        { id: 'date', label: 'تاریخ واقعی تسویه (شمسی)', datePicker: true, value: defDate, required: true },
        { id: 'files', label: '📎 رسید / سند تسویه بانکی (الزامی) *', type: 'upload', uploadFolder: 'commission-pay/' + ap.cd }
      ],
      okText: 'ثبت تسویه و سند هزینه جاری',
      onOk: function (v) {
        var amt = num(v.amt);
        if (!amt || amt > remain) { alert('⛔ مبلغ تسویه باید بیشتر از صفر و حداکثر برابر مانده پورسانت (' + money(remain) + ') باشد.'); return; }
        var docTxt = String(v.doc || '').trim();
        if (!docTxt) { alert('⛔ شماره حواله / سند بانکی الزامی است.'); return; }
        var dateFa = toJalali(v.date);
        var dateISO = toIso(v.date);
        var settleMonth = jalaliMonthFromDate(v.date);
        if (!dateFa || !dateISO || !settleMonth) {
          alert('⛔ تاریخ تسویه معتبر نیست. لطفاً تاریخ شمسی معتبر (مثلاً ۱۴۰۵/۰۹/۰۵) وارد کنید.');
          return;
        }
        if (typeof ptfFinanceAssertWritable === 'function') {
          var gSettle = ptfFinanceAssertWritable(settleMonth, { action: 'تسویه پورسانت و ثبت هزینه جاری' });
          if (!gSettle.ok) return;
        }
        var cleanFiles = validDocFiles(v.files);
        if (!cleanFiles.length) {
          alert('⛔ الحاق فایل یا تصویر «رسید / سند تسویه بانکی» الزامی است.\nبدون بارگذاری سند، تسویه پورسانت و ثبت در هزینه‌های جاری انجام نمی‌شود.');
          window.ptfCommissionPay(cd, { amt: amt, doc: docTxt, date: dateFa });
          return;
        }
        var prevOpex = JSON.parse(JSON.stringify(data('ptf_crm_opex') || []));
        var curList = records().slice();
        var nowIso = new Date().toISOString();
        var pay = {
          cd: nextUniqueCode('COMPAY', curList),
          kind: 'payment',
          approvalCd: ap.cd,
          cycle: ap.cycle,
          month: ap.month,
          settleMonth: settleMonth,
          user: ap.user,
          userLabel: ap.userLabel,
          amount: amt,
          method: 'bank',
          doc: docTxt,
          dateFa: dateFa,
          dateISO: dateISO,
          files: cleanFiles,
          status: 'posted',
          t: faDateTime(),
          createdAt: nowIso,
          updatedAt: nowIso,
          by: me()
        };
        var opexRec = commissionOpex(ap, pay);
        if (!opexRec) {
          alert('⛔ ثبت ردیف هزینه جاری پورسانت روی حافظهٔ پایدار انجام نشد؛ تسویه متوقف شد.');
          return;
        }
        pay.opexCd = opexRec.cd;
        pay.opexRowId = opexRec._opexRowId || '';
        curList.unshift(pay);
        if (saveRecords(curList) === false) {
          setData('ptf_crm_opex', prevOpex); /* rollback */
          alert('⛔ ذخیره تسویه پورسانت روی حافظهٔ پایدار انجام نشد؛ تغییرات هزینه جاری بازگردانده شد.');
          return;
        }
        try { audit('پورسانت', 'تسویه بانکی پورسانت ' + ap.userLabel + ' — ' + money(amt) + ' / سند ' + pay.doc + ' / هزینه جاری ماه ' + settleMonth + ' (' + opexRec.cd + ') + ' + cleanFiles.length + ' رسید', pay.cd); } catch (e) {}
        if (typeof ptfSyncTrackRecordSave === 'function') {
          try { ptfSyncTrackRecordSave({ key: REC_KEY, id: pay.cd, label: 'تسویه پورسانت فروش' }); } catch (eS1) {}
          try { ptfSyncTrackRecordSave({ key: 'ptf_crm_opex', id: opexRec.cd, label: 'هزینه جاری تسویه پورسانت' }); } catch (eS2) {}
        }
        if (typeof ptfToast === 'function') ptfToast('✅ تسویه ثبت شد، از خزانه کسر گردید و در هزینه‌های جاری ماه ' + settleMonth + ' قرار گرفت', 'ok');
        refreshCommissionLinkedViews();
      }
    });
  };
  window.ptfCommissionVoidApproval = function (cd) {
    if (!isSenior()) { alert('⛔ فقط مدیران ارشد می‌توانند تصویب پورسانت را ابطال کنند.'); return; }
    var list = records().slice();
    var ap = list.filter(function (r) { return activeApproval(r) && r.cd === cd; })[0];
    if (!ap) { alert('سند تصویب فعال یافت نشد.'); return; }
    if (approvalPaid(ap.cd) > 0) {
      alert('⛔ برای این پورسانت تسویه ثبت شده است. ابتدا تسویه ثبت‌شده را ابطال کنید تا امکان ابطال تصویب فراهم شود.');
      return;
    }
    if (typeof ptfFinanceAssertWritable === 'function') {
      var g = ptfFinanceAssertWritable(ap.month, { action: 'ابطال تصویب پورسانت' });
      if (!g.ok) return;
    }
    var reason = prompt('دلیل ابطال تصویب پورسانت «' + ap.userLabel + '» (دوره ' + ap.month + ') را وارد کنید:', '');
    if (reason == null) return;
    reason = String(reason || '').trim();
    if (!reason) { alert('⛔ ثبت دلیل ابطال الزامی است.'); return; }
    if (!confirm('تصویب پورسانت «' + ap.userLabel + '» به مبلغ ' + money(ap.amount) + ' با ثبت سابقه ابطال شود؟')) return;
    var nowIso = new Date().toISOString();
    ap.status = 'void';
    ap.voided = true;
    ap.voidReason = reason;
    ap.voidedAt = faDateTime();
    ap.voidedBy = me();
    ap.updatedAt = nowIso;
    if (saveRecords(list) === false) { alert('⛔ ابطال تصویب ذخیره نشد.'); return; }
    /* اگر ردیف قدیمی OPEX از نسخه‌های قبلی وجود داشت آن هم با tombstone باطل شود */
    var opxAll = data('ptf_crm_opex').slice(), opxChanged = false;
    opxAll.forEach(function (x) {
      if (x && x.commissionApprovalCd === ap.cd && !x.commissionPaymentCd && x.st !== 'void' && x.status !== 'void') {
        x.status = 'void'; x.st = 'void'; x.voided = true; x.deleted = true;
        x.explicitDeletion = true; x.manualVoid = true; x.voidIntent = 'explicit';
        x.voidReason = 'ابطال تصویب پورسانت: ' + reason;
        x.voidedAt = ap.voidedAt; x.voidedBy = ap.voidedBy; x.updatedAt = nowIso;
        opxChanged = true;
      }
    });
    if (opxChanged) { if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_opex', opxAll, { reason: 'commission-void-approval' }); else setData('ptf_crm_opex', opxAll); }
    try { audit('پورسانت', 'ابطال تصویب پورسانت ' + ap.userLabel + ' (' + ap.month + ') — دلیل: ' + reason, ap.cd); } catch (e) {}
    if (typeof ptfSyncTrackRecordSave === 'function') ptfSyncTrackRecordSave({ key: REC_KEY, id: ap.cd, label: 'ابطال تصویب پورسانت' });
    if (typeof ptfToast === 'function') ptfToast('✅ تصویب پورسانت با ثبت سابقه حسابرسی ابطال شد', 'ok');
    refreshCommissionLinkedViews();
  };
  window.ptfCommissionVoidPay = function (payCd) {
    if (!isSenior()) { alert('⛔ فقط مدیران ارشد می‌توانند تسویه پورسانت را ابطال کنند.'); return; }
    var list = records().slice();
    var pay = list.filter(function (r) { return commissionPaymentActive(r) && r.cd === payCd; })[0];
    if (!pay) { alert('رکورد تسویه فعال یافت نشد.'); return; }
    var sMonth = pay.settleMonth || jalaliMonthFromDate(pay.dateFa || pay.dateISO) || pay.month;
    if (typeof ptfFinanceAssertWritable === 'function' && sMonth) {
      var g = ptfFinanceAssertWritable(sMonth, { action: 'ابطال تسویه پورسانت و هزینه جاری' });
      if (!g.ok) return;
    }
    var reason = prompt('دلیل ابطال تسویه پورسانت «' + pay.userLabel + '» (سند ' + (pay.doc || pay.cd) + ') را وارد کنید:', '');
    if (reason == null) return;
    reason = String(reason || '').trim();
    if (!reason) { alert('⛔ ثبت دلیل ابطال الزامی است.'); return; }
    if (!confirm('تسویه پورسانت «' + pay.userLabel + '» به مبلغ ' + money(pay.amount) + ' باطل شود؟\n\nبا این کار، برداشت خزانه برمی‌گردد، ردیف متناظر در هزینه‌های جاری باطل می‌شود و مانده پورسانت دوباره قابل تسویه خواهد شد.')) return;
    var nowIso = new Date().toISOString();
    var opxAll = data('ptf_crm_opex').slice(), opxChanged = false;
    opxAll.forEach(function (x) {
      if (!x) return;
      var matched = (pay.cd && x.commissionPaymentCd === pay.cd) ||
        (pay.opexRowId && x._opexRowId === pay.opexRowId) ||
        (pay.opexCd && x.cd === pay.opexCd && (!x.commissionPaymentCd || x.commissionPaymentCd === pay.cd));
      if (matched && x.st !== 'void' && x.status !== 'void') {
        x.status = 'void'; x.st = 'void'; x.voided = true; x.deleted = true;
        x.explicitDeletion = true; x.manualVoid = true; x.voidIntent = 'explicit';
        x.voidReason = 'ابطال تسویه پورسانت (' + pay.cd + '): ' + reason;
        x.deletedAt = faDateTime(); x.deletedBy = me();
        x.voidedAt = x.deletedAt; x.voidedBy = me();
        x.updatedAt = nowIso;
        opxChanged = true;
      }
    });
    if (opxChanged && setData('ptf_crm_opex', opxAll) === false) {
      alert('⛔ ابطال ردیف هزینه جاری انجام نشد؛ عملیات متوقف گردید.');
      return;
    }
    pay.status = 'void';
    pay.voided = true;
    pay.voidReason = reason;
    pay.voidedAt = faDateTime();
    pay.voidedBy = me();
    pay.updatedAt = nowIso;
    if (saveRecords(list) === false) { alert('⛔ ذخیره ابطال تسویه انجام نشد.'); return; }
    try { audit('پورسانت', 'ابطال تسویه پورسانت ' + pay.userLabel + ' — ' + money(pay.amount) + ' — دلیل: ' + reason, pay.cd); } catch (e) {}
    if (typeof ptfSyncTrackRecordSave === 'function') {
      try { ptfSyncTrackRecordSave({ key: REC_KEY, id: pay.cd, label: 'ابطال تسویه پورسانت' }); } catch (eS1) {}
      if (opxChanged) { try { ptfSyncTrackRecordSave({ key: 'ptf_crm_opex', id: pay.opexCd || pay.cd, label: 'ابطال هزینه جاری پورسانت' }); } catch (eS2) {} }
    }
    if (typeof ptfToast === 'function') ptfToast('✅ تسویه پورسانت و هزینه جاری متناظر باطل شد و مانده بازگشت', 'ok');
    refreshCommissionLinkedViews();
  };
  function configRows(c) { return users().map(function (u) { var id = u.username || u.user || ''; if (!id) return ''; var pct = c.byUser[id] == null ? '' : c.byUser[id]; return '<tr><td>' + esc(u.name || u.nm || id) + '<small style="color:#64748b"> ' + esc(id) + '</small></td><td><input id="cmPct_' + esc(id) + '" value="' + esc(pct) + '" inputmode="decimal" placeholder="' + c.defaultPct + '" style="width:74px;direction:ltr"></td></tr>'; }).join(''); }
  function commissionLinesTableHtml(lines, pctFallback) {
    var arr = Array.isArray(lines) ? lines : [];
    if (!arr.length) return '<div class="cm-line" style="padding:8px 4px">درخواستی برای محاسبه ثبت نشده است.</div>';
    var sumBase = 0, sumCom = 0, sumGross = 0, sumVat = 0, sumRet = 0;
    var bodyRows = arr.map(function (x, idx) {
      var baseAmt = num(x && x.amount);
      var linePct = x && x.pct != null ? num(x.pct) : num(pctFallback);
      var lineCom = x && x.commission != null ? num(x.commission) : Math.round(baseAmt * linePct / 100);
      var gross = x && x.grossTotal != null ? num(x.grossTotal) : baseAmt;
      var vat = num(x && x.vatTotal);
      var ret = num(x && x.returnTotal);
      sumBase += baseAmt; sumCom += lineCom; sumGross += gross; sumVat += vat; sumRet += ret;
      var inqTxt = x && (x.inqNo || x.ref) ? String(x.inqNo || x.ref) : '—';
      var dealTxt = x && x.dealCd && String(x.dealCd) !== inqTxt ? String(x.dealCd) : '';
      var invs = Array.isArray(x && x.invoices) ? x.invoices : [];
      var invHtml = invs.length ? invs.map(function (iv) {
        return '<div style="font-size:10.5px;line-height:1.5"><b>' + esc(iv.no || '—') + '</b>' + (iv.unofficial ? ' <span class="cm-tag-warn">غیررسمی</span>' : '') + ' · کل: ' + money(iv.gross) +
          (num(iv.vat) > 0 ? ' · <span style="color:#64748b">VAT: −' + money(iv.vat) + '</span>' : '') +
          (num(iv.returned) > 0 ? ' · <span style="color:#dc2626">مرجوعی: −' + money(iv.returned) + '</span>' : '') + '</div>';
      }).join('') : ('<span style="font-size:11px;color:#64748b">' + (gross > baseAmt ? ('کل: ' + money(gross)) : 'طبق پایه فاکتور') + '</span>');
      var dateFaTxt = (x && x.dateFa) ? String(x.dateFa) : toJalali(x && x.date);
      return '<tr>' +
        '<td style="text-align:center;color:#64748b">' + (idx + 1).toLocaleString('fa-IR') + '</td>' +
        '<td><b>' + esc(inqTxt) + '</b>' + (dealTxt ? '<small style="display:block;color:#64748b">پرونده: ' + esc(dealTxt) + '</small>' : '') + (x && x.archived ? ' <span class="cm-tag-arch">📦 بایگانی</span>' : '') + '</td>' +
        '<td>' + esc((x && x.offer) || '—') + '</td>' +
        '<td>' + esc((x && x.buyer) || '—') + '</td>' +
        '<td>' + invHtml + '</td>' +
        '<td><b>' + money(baseAmt) + '</b></td>' +
        '<td><span style="color:#0e7490;font-weight:700">' + money(lineCom) + '</span><small style="display:block;color:#64748b">' + esc(linePct) + '٪</small></td>' +
        '<td>' + esc(dateFaTxt || (x && x.date) || '—') + (x && x.lastPayRef ? '<small style="display:block;color:#64748b">' + esc(x.lastPayRef) + '</small>' : '') + '</td>' +
        '<td><span style="font-size:11px;color:#475569">' + esc((x && x.ownerSource) || 'مالک پرونده/مشتری') + '</span></td>' +
      '</tr>';
    }).join('');
    var footDeductions = (sumVat > 0 ? 'کسر VAT: ' + money(sumVat) : '') + (sumRet > 0 ? (sumVat > 0 ? ' | ' : '') + 'کسر مرجوعی: ' + money(sumRet) : '');
    return '<div class="tb2 cm-detail-tb"><table><thead><tr><th>#</th><th>درخواست / پرونده</th><th>پیشنهاد برنده</th><th>مشتری</th><th>فاکتورها و کسورات</th><th>مبنای خالص پورسانت</th><th>پورسانت درخواست</th><th>تاریخ تسویه کامل</th><th>مبنای انتساب</th></tr></thead><tbody>' + bodyRows + '</tbody>' +
      '<tfoot><tr style="background:var(--bg,#f8fafc);font-weight:700"><td colspan="4">جمع کل (' + arr.length.toLocaleString('fa-IR') + ' درخواست تسویه‌شده)</td><td style="font-size:11px;color:#64748b">' + esc(footDeductions || ('ناخالص: ' + money(sumGross))) + '</td><td>' + money(sumBase) + '</td><td style="color:#0e7490">' + money(sumCom) + '</td><td colspan="2"></td></tr></tfoot></table></div>';
  }
  function reportRows(res) {
    var openAttr = window._cmCollapseAll ? '' : ' open';
    return res.rows.map(function (r) {
      var cnt = Array.isArray(r.lines) ? r.lines.length : 0;
      var deductNote = [];
      if (num(r.vatTotal) > 0) deductNote.push('کسر VAT: ' + money(r.vatTotal));
      if (num(r.returnTotal) > 0) deductNote.push('کسر مرجوعی: ' + money(r.returnTotal));
      return '<details class="cm-row"' + openAttr + '><summary>' +
        '<span><b>👤 ' + esc(r.label) + '</b> <span class="cm-badge">' + cnt.toLocaleString('fa-IR') + ' درخواست محاسبه‌شده</span>' +
        '<small>' + esc(r.user === '_unassigned' ? 'مالک مشخص نشده' : ('نام کاربری: ' + r.user)) + ' · نرخ پورسانت: <b>' + esc(r.pct) + '٪</b>' + (deductNote.length ? ' · ' + esc(deductNote.join(' | ')) : '') + '</small>' +
        '<span class="cm-expand-hint cm-no-print">📋 مشاهده / بستن جدول ریز درخواست‌ها و مبنای محاسبه ▾</span></span>' +
        '<span><small>مبنای خالص (بدون VAT): ' + money(r.base) + '</small><b style="font-size:14px">' + money(r.commission) + '</b></span>' +
        '</summary><div class="cm-lines">' + commissionLinesTableHtml(r.lines, r.pct) + '</div></details>';
    }).join('') || '<div class="cm-empty">در این دوره، پروندهٔ تسویه‌شدهٔ قابل محاسبه‌ای پیدا نشد.</div>';
  }
  window.ptfCommissionToggleAll = function (openState) {
    window._cmCollapseAll = !openState;
    document.querySelectorAll('#commissionBox details.cm-row').forEach(function (d) {
      if (openState) d.setAttribute('open', 'open'); else d.removeAttribute('open');
    });
  };
  window.ptfCommissionShowApprovalLines = function (approvalCd) {
    var ap = records().filter(function (r) { return r && r.kind === 'approval' && r.cd === approvalCd; })[0];
    if (!ap) { alert('سند تصویب پورسانت یافت نشد.'); return; }
    document.querySelectorAll('#cmApprovalLinesDlg').forEach(function (el) { el.remove(); });
    var paid = approvalPaid(ap.cd), rem = approvalRemain(ap);
    var html = '<div class="md-b" id="cmApprovalLinesDlg" style="display:grid;z-index:3000" onclick="if(event.target===this)this.remove()">' +
      '<div class="md" style="max-width:960px;width:95vw;max-height:88vh;overflow:auto">' +
      '<div class="cm-head"><div><h3 style="margin:0">📋 ریز درخواست‌ها و مبنای پورسانت — ' + esc(ap.userLabel) + '</h3>' +
      '<small style="color:#64748b">کد تصویب: ' + esc(ap.cd) + ' | دوره: ' + esc(ap.month) + ' | نرخ مصوب: ' + esc(ap.pct) + '٪ | ثبت توسط: ' + esc(ap.by || '—') + ' (' + esc(ap.t || '') + ')</small></div>' +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">✕ بستن</button></div>' +
      '<div class="cm-kpis" style="margin-top:10px">' +
      '<div class="cm-kpi"><small>مبنای خالص مصوب</small><b>' + money(ap.base) + '</b></div>' +
      '<div class="cm-kpi"><small>پورسانت مصوب (' + esc(ap.pct) + '٪)</small><b style="color:#0e7490">' + money(ap.amount) + '</b></div>' +
      '<div class="cm-kpi"><small>تسویه‌شده / مانده</small><b>' + money(paid) + ' <span style="color:#b45309">(مانده: ' + money(rem) + ')</span></b></div>' +
      '</div>' +
      commissionLinesTableHtml(ap.lines || [], ap.pct) +
      '</div></div>';
    var host = document.getElementById('panels') || document.body;
    if (host && typeof host.insertAdjacentHTML === 'function') host.insertAdjacentHTML('beforeend', html);
  };
  function styleOnce() {
    if (document.getElementById('cmHubCss')) return;
    var s = document.createElement('style'); s.id = 'cmHubCss'; s.textContent = '#commissionBox{background:var(--crd,#fff);border:1px solid var(--brd);border-radius:16px;padding:14px;margin-top:12px}.cm-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap}.cm-kpis{display:grid;grid-template-columns:repeat(3,minmax(120px,1fr));gap:8px;margin:12px 0}.cm-kpi{padding:10px;border:1px solid var(--brd);border-radius:12px;background:var(--bg,#f8fafc)}.cm-kpi small,.cm-row small,.cm-line{display:block;color:#64748b;font-size:11px;margin-top:3px}.cm-row{border:1px solid var(--brd);border-radius:12px;padding:10px 12px;margin:9px 0;background:var(--crd,#fff)}.cm-row summary{display:flex;justify-content:space-between;gap:10px;cursor:pointer;list-style:none}.cm-row summary::-webkit-details-marker{display:none}.cm-row summary>span:last-child{text-align:left}.cm-row summary b:last-child{display:block;color:#0e7490;margin-top:3px}.cm-badge{display:inline-block;background:#e0f2fe;color:#0369a1;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;margin-right:6px}.cm-expand-hint{display:inline-block;margin-top:5px;font-size:11px;color:#0e7490;font-weight:600}.cm-tag-arch{display:inline-block;background:#f1f5f9;color:#475569;border-radius:6px;padding:1px 5px;font-size:10px}.cm-tag-warn{display:inline-block;background:#fef3c7;color:#92400e;border-radius:6px;padding:0 5px;font-size:10px}.cm-lines{border-top:1px dashed var(--brd);margin-top:9px;padding-top:8px}.cm-detail-tb table{width:100%;font-size:11.5px}.cm-detail-tb th,.cm-detail-tb td{padding:6px 7px;vertical-align:top}.cm-empty{padding:20px;text-align:center;color:#64748b;border:1px dashed var(--brd);border-radius:12px}.cm-controls{display:flex;gap:7px;flex-wrap:wrap;align-items:end}.cm-controls input,.cm-controls select,#cmConfig input{border:1px solid var(--brd);border-radius:9px;padding:7px;background:var(--crd,#fff);color:var(--tx,#111)}@media(max-width:600px){.cm-kpis{grid-template-columns:1fr}.cm-row summary{align-items:flex-start}.cm-controls{width:100%}.cm-controls .fld{flex:1 1 130px}}'; document.head.appendChild(s);
  }
  function obligationsHtml() {
    var a = records().filter(activeApproval).map(function (r) { return { r: r, remain: approvalRemain(r) }; }).filter(function (x) { return x.remain > 0; });
    var total = a.reduce(function (s, x) { return s + x.remain; }, 0);
    var rows = a.map(function (x) {
      var r = x.r;
      var lineCnt = Array.isArray(r.lines) ? r.lines.length : 0;
      var paidAmt = approvalPaid(r.cd);
      var voidApBtn = (!paidAmt && isSenior()) ? ' <button class="ba" style="color:#dc2626;margin-right:4px" onclick="ptfCommissionVoidApproval(\'' + esc(r.cd) + '\')">🚫 ابطال</button>' : '';
      return '<tr><td>' + esc(r.month) + '</td><td><b>' + esc(r.userLabel) + '</b><small style="display:block;color:#64748b">' + lineCnt.toLocaleString('fa-IR') + ' درخواست · مبنا: ' + money(r.base) + ' (' + esc(r.pct) + '٪)</small></td><td>' + money(r.amount) + '</td><td>' + money(paidAmt) + '</td><td><b style="color:#b45309">' + money(x.remain) + '</b></td><td class="cm-no-print" style="white-space:nowrap"><button class="ba" style="margin-left:4px" onclick="ptfCommissionShowApprovalLines(\'' + esc(r.cd) + '\')">📋 ریز محاسبه</button><button class="bt bt-o" style="font-size:11px" onclick="ptfCommissionPay(\'' + esc(r.cd) + '\')">💳 تسویه و الحاق سند</button>' + voidApBtn + '</td></tr>';
    }).join('') || '<tr><td colspan="6" style="text-align:center;color:#64748b">بدهی باز پورسانت وجود ندارد.</td></tr>';
    /* v34.5.37: تاریخچهٔ پرداخت‌ها با رسید تسویه (مشاهده/افزودن/حذف سند) */
    var pays = records().filter(commissionPaymentActive);
    var payRows = pays.map(function (p) {
      var filesHtml = (p.files || []).map(function (f) {
        var key = String((f && f.key) || '');
        if (!key) return '';
        return '<span style="display:inline-flex;align-items:center;gap:2px;margin-left:4px"><button type="button" class="ba" style="color:#0e7490;padding:2px 5px" onclick="openStoredFile(\'' + ptfOnClickArg(key) + '\',\'' + ptfOnClickArg(f.name || 'رسید') + '\')">👁 ' + esc(f.name || 'رسید') + '</button><button type="button" class="ba cm-no-print" style="color:#dc2626;padding:1px 4px" onclick="ptfCommissionPayRemoveFile(\'' + ptfOnClickArg(p.cd) + '\',\'' + ptfOnClickArg(key) + '\')">✕</button></span>';
      }).join('');
      var detailBtn = p.approvalCd ? '<button class="ba" style="margin-left:4px" onclick="ptfCommissionShowApprovalLines(\'' + esc(p.approvalCd) + '\')">📋 ریز</button>' : '';
      var voidPayBtn = isSenior() ? ' <button class="ba" style="color:#dc2626;margin-right:4px" onclick="ptfCommissionVoidPay(\'' + ptfOnClickArg(p.cd) + '\')">🚫 ابطال</button>' : '';
      var sMonth = p.settleMonth || jalaliMonthFromDate(p.dateFa || p.dateISO) || '';
      var opexInfo = p.opexCd ? '<small style="display:block;color:#047857">هزینه جاری: ' + esc(p.opexCd) + (sMonth ? ' (' + esc(sMonth) + ')' : '') + '</small>' : (sMonth ? '<small style="display:block;color:#047857">ماه هزینه: ' + esc(sMonth) + '</small>' : '');
      return '<tr><td>' + esc(p.dateFa || '') + (p.month ? '<small style="display:block;color:#64748b">دوره پورسانت: ' + esc(p.month) + '</small>' : '') + '</td><td>' + esc(p.userLabel) + '</td><td>' + money(p.amount) + '</td><td>' + esc(p.doc || '—') + opexInfo + '</td><td>' + (filesHtml || '<span style="color:#94a3b8">—</span>') + '</td><td class="cm-no-print" style="white-space:nowrap">' + detailBtn + '<button class="ba" onclick="ptfCommissionPayAddFile(\'' + ptfOnClickArg(p.cd) + '\')">📎 رسید</button>' + voidPayBtn + '</td></tr>';
    }).join('') || '<tr><td colspan="6" style="text-align:center;color:#64748b">تسویه‌ای ثبت نشده است.</td></tr>';
    return '<div style="margin-top:14px;border-top:1px solid var(--brd);padding-top:12px"><div class="cm-head"><div><b>📌 بدهی و تسویه پورسانت‌های مصوب</b><br><small style="color:#64748b">پس از تصویب دوره، ردیف تسویه هر کارشناس باز می‌شود؛ با ثبت تسویه و الحاق سند، هم‌زمان از خزانه کسر و روی ماه واقعی تسویه در هزینه‌های جاری ثبت می‌گردد</small></div><b style="color:#b45309">مانده قابل پرداخت: ' + money(total) + '</b></div><div class="tb2" style="margin-top:8px"><table><thead><tr><th>دوره</th><th>کارشناس و مبنا</th><th>مصوب</th><th>تسویه‌شده</th><th>مانده</th><th class="cm-no-print">عملیات</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="cm-head" style="margin-top:14px"><div><b>💳 تسویه‌های ثبت‌شده پورسانت</b></div></div><div class="tb2" style="margin-top:8px"><table><thead><tr><th>تاریخ تسویه</th><th>کارشناس</th><th>مبلغ</th><th>سند بانکی و هزینه جاری</th><th>رسید تسویه</th><th class="cm-no-print">عملیات</th></tr></thead><tbody>' + payRows + '</tbody></table></div></div>';
  }
  window.ptfCommissionHtml = function () {
    if (!isSenior()) return '';
    /* v34.39.46 (FINHUB-PERF): پوستهٔ تنبل — محاسبهٔ پورسانت فقط وقتی تبش فعال شود */
    if (typeof window.ptfFinHubLazyGate === 'function' && window.ptfFinHubLazyGate('commission')) {
      return '<section id="commissionBox" data-finlazy="1" style="display:none"><div class="cm-head"><div><h4 style="margin:0">💸 پورسانت فروش</h4><small style="color:#64748b">برای افزایش سرعت، محاسبه فقط هنگام نمایش این تب انجام می‌شود.</small></div>' +
        '<button class="bt bt-o" onclick="ptfCommissionRefresh()">🔄 بارگذاری و محاسبه</button></div></section>';
    }
    styleOnce(); var c = cfg(), month = normMonth(window._cmMonth || faMonth()), res = window.ptfCommissionCalc({ month: month });
    var unassigned = res.rows.filter(function (r) { return r.user === '_unassigned' && r.base > 0; })[0];
    var totalCases = res.rows.reduce(function (s, r) { return s + (Array.isArray(r.lines) ? r.lines.length : 0); }, 0);
    var toggleBar = res.rows.length ? '<div class="cm-no-print" style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:6px 0;font-size:11.5px;color:#475569"><span>📊 تفکیک کامل کارشناسان و ریز تک‌تک درخواست‌های تسویه‌شده در دوره <b>' + esc(month) + '</b> (' + totalCases.toLocaleString('fa-IR') + ' درخواست):</span><span><button type="button" class="ba" onclick="ptfCommissionToggleAll(true)">📂 باز کردن همه</button> <button type="button" class="ba" onclick="ptfCommissionToggleAll(false)">📁 بستن همه</button></span></div>' : '';
    return '<section id="commissionBox"><div class="cm-head"><div><h4 style="margin:0">💸 پورسانت فروش</h4><small style="color:#64748b">مبنای شفاف: مبلغ پایهٔ فاکتور، بدون ارزش افزوده و پس از مرجوعی — پس از تسویه کامل پرونده (حتی بایگانی‌شده؛ تا تصویب/پرداخت پورسانت صفر نمی‌شود)</small></div><div class="cm-controls cm-no-print"><div class="fld"><label>دوره ماهانه شمسی</label>' + (window.DateKit && DateKit.monthPicker ? DateKit.monthPicker('cmMonth', month) : '<input id="cmMonth" value="' + esc(month) + '" placeholder="۱۴۰۵/۰۵" inputmode="numeric">') + '</div><button class="bt bt-o" onclick="ptfCommissionRefresh()">🔄 محاسبه</button><button class="bt" onclick="ptfCommissionApproveCycle()">✅ تصویب دوره</button><button class="bt bt-o" onclick="ptfCommissionPrint()">🖨 چاپ</button></div></div>' +
      '<div class="cm-kpis"><div class="cm-kpi"><small>جمع مبنای خالص محاسبه (' + totalCases.toLocaleString('fa-IR') + ' درخواست)</small><b>' + money(res.totalBase) + '</b></div><div class="cm-kpi"><small>جمع پورسانت دوره</small><b style="color:#0e7490">' + money(res.totalCommission) + '</b></div><div class="cm-kpi"><small>کارشناسان دارای پورسانت</small><b>' + res.rows.filter(function (r) { return r.user !== '_unassigned'; }).length.toLocaleString('fa-IR') + '</b></div></div>' +
      (unassigned ? '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:8px 10px;font-size:12px;color:#92400e">⚠️ ' + money(unassigned.base) + ' مبنای پورسانت (' + (unassigned.lines || []).length.toLocaleString('fa-IR') + ' درخواست) مالک مشخص ندارد؛ در جدول زیر ردیف «بدون مالک» را ببینید و مالک مشتری یا صادرکننده پیشنهاد را اصلاح کنید.</div>' : '') +
      toggleBar + '<div id="cmRows">' + reportRows(res) + '</div>' + obligationsHtml() + '</section>';
  };
  window.ptfCommissionRefresh = function () { window._cmMonth = normMonth((document.getElementById('cmMonth') || {}).value); var old = document.getElementById('commissionBox'); if (old) old.outerHTML = window.ptfCommissionHtml(); if (typeof window.finHubOrder === 'function') window.finHubOrder(); };
  window.ptfCommissionSaveCfg = function () {
    if (!isSenior()) { alert('⛔ فقط مدیران ارشد'); return; }
    var s = settings(), by = {};
    users().forEach(function (u) { var id = u.username || u.user || '', el = document.getElementById('cmSetPct_' + id) || document.getElementById('cmPct_' + id); if (id && el && String(el.value).trim() !== '') by[id] = Math.max(0, Math.min(50, num(el.value))); });
    var defEl = document.getElementById('cmSetDefPct') || document.getElementById('cmDefPct');
    s.commission = { defaultPct: Math.max(0, Math.min(50, num((defEl || {}).value || 1))), byUser: by };
    if (saveSettings(s) === false) { alert('⛔ تنظیمات پورسانت ذخیره نشد.'); return; }
    try { audit('پورسانت', 'ذخیره قواعد پورسانت فروش برای همه کاربران', 'commission'); } catch (e) {}
    if (typeof ptfSyncTrackRecordSave === 'function') ptfSyncTrackRecordSave({ key: KEY, id: 'commission', label: 'قواعد پورسانت' });
    ptfCommissionRefresh();
  };
  function commissionSettingsHtml() {
    if (!isSenior()) return '';
    var c = cfg();
    return '<section id="cmSettingsBox" style="margin-top:14px;padding:14px;border:1px solid var(--brd);border-radius:14px;background:var(--crd,#fff)"><h4 style="margin:0 0 5px">💸 قواعد پورسانت فروش</h4><small style="color:#64748b">تنظیم درصد تمام کاربران فقط در این بخش انجام می‌شود. پورسانت از مبلغ پایهٔ فاکتور، بدون ارزش افزوده و پس از مرجوعی، و فقط بعد از تسویه کامل پرونده محاسبه می‌شود.</small><div class="fr" style="margin-top:10px"><div class="fld"><label>درصد پیش‌فرض</label><input id="cmSetDefPct" value="' + c.defaultPct + '" inputmode="decimal" style="direction:ltr"></div></div><div class="tb2" style="margin-top:10px"><table><thead><tr><th>کاربر</th><th>نقش</th><th>درصد اختصاصی</th></tr></thead><tbody>' + users().map(function (u) { var id = u.username || u.user, pct = c.byUser[id] == null ? '' : c.byUser[id]; return '<tr><td>' + esc(u.name || u.nm || id) + '<small style="color:#64748b"> ' + esc(id) + '</small></td><td>' + esc(u.roleId || u.role || '—') + '</td><td><input id="cmSetPct_' + esc(id) + '" value="' + esc(pct) + '" placeholder="' + c.defaultPct + '" inputmode="decimal" style="width:80px;direction:ltr"></td></tr>'; }).join('') + '</tbody></table></div><button class="bt" style="margin-top:10px" onclick="ptfCommissionSaveCfg()">💾 ذخیره قواعد پورسانت</button></section>';
  }
  function hookSettings() {
    if (window._cmSettingsHooked || typeof window.buildSettings !== 'function') return false;
    window._cmSettingsHooked = true;
    var old = window.buildSettings;
    window.buildSettings = function () { return old() + commissionSettingsHtml(); };
    return true;
  }
  var cmTry = 0, cmTimer = setInterval(function () { cmTry++; if (hookSettings() || cmTry > 60) clearInterval(cmTimer); }, 300);
  hookSettings();

  window.ptfCommissionPrint = function () {
    var box = document.getElementById('commissionBox');
    if (!box) return;
    if (typeof ptfPreviewPrintableDoc === 'function') {
      var clone = box.cloneNode ? box.cloneNode(true) : null;
      if (clone && clone.querySelectorAll) {
        clone.querySelectorAll('details').forEach(function (d) { d.setAttribute('open', 'open'); });
        clone.querySelectorAll('.cm-no-print').forEach(function (el) { el.remove(); });
      }
      var bodyHtml = clone ? clone.innerHTML : box.innerHTML;
      var m = normMonth(window._cmMonth || faMonth());
      ptfPreviewPrintableDoc('گزارش پورسانت فروش — ' + m, '<div dir="rtl" style="font-family:Tahoma;padding:20px"><h2>گزارش جامع پورسانت فروش — دوره ' + esc(m) + '</h2>' + bodyHtml + '</div>', 'commission-' + m.replace('/', '-'));
      return;
    }
    window.print();
  };
  /* API قدیمی ptfCommissionReport و hook buildSettings بازنشسته‌اند؛ گزارش اکنون
     فقط داخل هاب مالی یکپارچه نمایش داده می‌شود، نه مودال جدا با تقویم میلادی. */
  window.ptfCommissionReport = function (period) { window._cmMonth = period || window._cmMonth || faMonth(); if (typeof window.finHubSet === 'function') window.finHubSet('commission'); else ptfCommissionRefresh(); };
})();
