/* =====================================================================
   PTF CRM — v34.39.86 — CASE-STATUS-PDF
   «فرم وضعیت پرونده»: یک سند قابل چاپ A4 که تمام دادهٔ عملیاتی و مالیِ یک
   پرونده را — چه در جریان («پرونده‌ها») و چه بایگانی‌شده («بایگانی») — یک‌جا
   می‌دهد. سند شامل صفحهٔ ۱ «خلاصهٔ وضعیت» و صفحات بعد «جزئیات کامل» است؛
   یک دکمه، هر دو.

   تصمیم‌های کارفرما (۱۴۰۵/۰۹/۱۶):
     ① خلاصه + کامل با یک دکمه.            ② مبلغ‌ها به ارز خودشان؛ ریال فقط
        جایی که تبدیل/فاکتور ریالی واقعاً وجود دارد. ③ نقش کارشناس فروش هم
        فرم می‌گیرد، بدون قیمت خرید/سود.    ④ هم شمارهٔ فاکتور فروش، هم فاکتور
        خرید تامین‌کننده.                  ⑤ پیش از «حذف قطعی» باید سند وضعیت
        گرفته شده باشد (گیت در دیالوگ حذف). ⑥ امضا: رئیس هیئت‌مدیره، مدیرعامل،
        مدیر بازرگانی.

   قواعد معماری:
     • فقط‌خواندنی است؛ هیچ رکوردی تغییر نمی‌کند (به‌جز audit).
     • هیچ localStorage مستقیم (A10) — همه از getData.
     • هیچ محاسبهٔ مالی محلی: حقوق مالی از PTF.ar.caseState و سود از
       ptfProjectProfitIRR گرفته می‌شود تا با پنل مطالبات/سال مالی یکی بماند.
     • برای پروندهٔ بایگانی، از رکورد ptf_crm_projects و شناسهٔ dealCd استفاده
       می‌شود؛ اگر پرونده حذف قطعی شده باشد، سند با بنر صریح ناقص چاپ می‌شود.
   ===================================================================== */
(function () {
  'use strict';

  /* نقش‌های مالی — همان منبع sales-domain-v2 (roleDef().finance برای accountant
     در RBAC خاموش است و ملاک نیست). */
  var FIN_ROLES = ['admin', 'chairman', 'ceo', 'commercial', 'accountant'];

  /* برچسب هزینه‌های مستقیم پروندهٔ فروش (هم‌راستا با buycompare.js) */
  var DEAL_COST_LB = {
    shipping: 'حمل/باربری', customs: 'گمرک/ترخیص', inspection: 'بازرسی/تست',
    bank: 'کارمزد بانکی', warranty: 'گارانتی/خدمات پس از تحویل', other: 'سایر',
    advance: 'پیش‌پرداخت'
  };
  /* برچسب هزینه‌های پس از بایگانی (هم‌راستا با prjCostLabels در projects.js) */
  var PRJ_COST_LB = { warranty: 'گارانتی/خدمات پس از تحویل', service: 'خدمات/اعزام', repair: 'اصلاح/تعویض', logistics: 'حمل برگشتی/لجستیک', other: 'سایر' };

  var STATES = { open: 'باز', supply: 'در حال تامین', partial: 'تحویل جزئی', done: 'تحویل کامل', closed: 'بسته‌شده', archived: 'بایگانی‌شده' };

  /* ---------- کمکی‌ها ---------- */
  function S(v) { return v == null ? '' : String(v); }
  function esc(v) {
    if (typeof window.escP === 'function') return window.escP(v == null ? '' : v);
    return S(v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
  }
  function nf(v) { var n = +v || 0; return n.toLocaleString('en-US'); }
  function faN(v) { var n = +v || 0; return n.toLocaleString('fa-IR'); }
  function curOf(c) { c = S(c || 'IRR').toUpperCase(); return c === 'IRR' ? 'IRR' : c; }
  function money(v, c) { return nf(v) + ' ' + curOf(c); }
  /* فقط نمایش معادل با نرخِ قطعیِ ثبت‌شده. هیچ نرخ زنده/فرضی و هیچ تغییر
     رکورد مالی در این ماژول انجام نمی‌شود. در offer-rial-convert.js نرخ
     advance.rate فقط نرخ زمان ثبت پیش‌پرداخت است؛ بنابراین هرگز به‌عنوان نرخ
     تبدیل کل سند استفاده نمی‌شود. */
  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = +v;
    return isFinite(n) ? n : null;
  }
  /* v34.39.89 (CASE-STATUS-AMOUNT-FIX): اعداد سند ممکن است رشتهٔ قالبی باشند
     («1,250»، «۱٬۲۵۰»، «1250 ریال»، «۱۲٫۵») — تبدیل «+v» آن‌ها را NaN و در ادامه
     صفر می‌کرد و همین، مبلغ پیش‌فاکتور را در فرم وضعیت صفر نشان می‌داد. */
  function pxNum(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var t = String(v)
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u066C\u060C,\s\u00A0]/g, '')
      .replace(/\u066B/g, '.');
    var m = t.match(/-?\d+(?:\.\d+)?/);
    return m ? +m[0] : null;
  }
  /* مبلغ یک ردیف: خطِ total/amount اگر هست، وگرنه qty × price (با تحمل قالب رشته‌ای) */
  function lineAmount(it) {
    if (!it) return 0;
    var stored = pxNum(it.total);
    if (stored === null) stored = pxNum(it.amount);
    if (stored === null) stored = pxNum(it.lineTotal);
    if (stored === null) stored = pxNum(it.value);
    var q = pxNum(it.qty);
    if (q === null) q = pxNum(it.q);
    if (q === null) q = pxNum(it.quantity);
    var p = pxNum(it.price);
    if (p === null) p = pxNum(it.unitPrice);
    if (stored !== null) return stored;
    if (q !== null && p !== null) return q * p;
    return 0;
  }
  function itemsOfDoc(sn) {
    var raw = (sn && (sn.items || sn.lines || sn.rows)) || [];
    return raw.map(function (it, i) {
      it = it || {};
      var q = pxNum(it.qty); if (q === null) q = pxNum(it.q); if (q === null) q = pxNum(it.quantity);
      var p = pxNum(it.price); if (p === null) p = pxNum(it.unitPrice);
      return {
        i: i + 1, name: it.name || it.desc || it.nm, model: it.model, brand: it.brand,
        qty: q === null ? 0 : q, unit: it.unit || 'NO', price: p === null ? 0 : p,
        total: lineAmount(it), dlv: it.dlv
      };
    });
  }
  /* جمعِ صریح سند (وقتی اقلام قیمت ندارند یا سند «مبلغ کل» دارد) */
  function docGrandTotal(sn) {
    if (!sn) return null;
    var keys = ['grandTotal', 'totalAmount', 'contractAmount', 'effectiveContractAmount', 'total', 'amount', 'sum'];
    for (var i = 0; i < keys.length; i++) {
      var v = pxNum(sn[keys[i]]);
      if (v !== null && v > 0) return v;
    }
    if (sn.totals) {
      var tk = ['total', 'grand', 'grandTotal', 'amount'];
      for (var j = 0; j < tk.length; j++) {
        var tv = pxNum(sn.totals[tk[j]]);
        if (tv !== null && tv > 0) return tv;
      }
    }
    if (sn.fxConvert) {
      var fx = pxNum(sn.fxConvert.totalFx);
      if (fx !== null && fx > 0) return fx;
    }
    return null;
  }
  /* {items, sum, source:'items'|'doc'|'none'} — منبع مبلغ برای شفافیت در سند */
  function amountOfDoc(sn) {
    var items = itemsOfDoc(sn);
    var sum = items.reduce(function (a, x) { return a + x.total; }, 0);
    var source = sum > 0 ? 'items' : '';
    if (!(sum > 0)) {
      var g = docGrandTotal(sn);
      if (g !== null) { sum = g; source = 'doc'; }
    }
    if (!source) source = 'none';
    return { items: items, sum: sum, source: source };
  }
  function fxBasis(rate, label, basis, documentNo) {
    var n = numOrNull(rate);
    return { rate: n !== null && n > 0 ? n : 0, label: label || 'نرخ ثبت‌شده', basis: basis || '', documentNo: documentNo || '' };
  }
  function offerFxBasis(o) {
    o = o || {};
    var fc = o.fxConvert || {};
    var cur = curOf(o.currency || o.cur || 'IRR');
    var linked = fc.from || o.rialOf || o.fxOf;
    if (linked && numOrNull(fc.rate) !== null && +fc.rate > 0) {
      return fxBasis(fc.rate, 'نرخ تبدیل ثبت‌شده در نسخه همراه', 'converted', o.no || o.cd || '');
    }
    /* fxRateRef یک مقدار ذخیره‌شده در خود پیشنهاد است، نه خوانش زنده.
       مبنای آن (آزاد/توافقی/تاریخی) هم در سند چاپی مشخص می‌شود. */
    if (cur !== 'IRR' && numOrNull(o.fxRateRef) !== null && +o.fxRateRef > 0) {
      return fxBasis(o.fxRateRef, 'نرخ مرجع ثبت‌شده در پیشنهاد', o.fxBasis || 'legacy', o.no || o.cd || '');
    }
    if (cur !== 'IRR' && o.marginAtClose && numOrNull(o.marginAtClose.fxRate) !== null && +o.marginAtClose.fxRate > 0) {
      return fxBasis(o.marginAtClose.fxRate, 'نرخ ثبت‌شده در marginAtClose', 'closed', o.no || o.cd || '');
    }
    return fxBasis(0, 'نرخ مرجع ثبت‌شده در پیشنهاد');
  }
  function invoiceFxBasis(o) {
    o = o || {};
    var b = offerFxBasis(o);
    if (b.rate) return b;
    if (curOf(o.cur || o.currency || 'IRR') !== 'IRR' && numOrNull(o.rate) !== null && +o.rate > 0) {
      return fxBasis(o.rate, 'نرخ تسعیر ثبت‌شده در فاکتور', 'recorded', o.no || o.cd || '');
    }
    return b;
  }
  function fxRateOf(o) { return offerFxBasis(o).rate; }
  function fxSourceText(b) {
    if (!b) return '';
    var labels = { free: 'نرخ آزاد روز', ice: 'نرخ توافقی (آیس)', agreed: 'نرخ توافقی (آیس)', user: 'نرخ ورودی کاربر', sana: 'سنا (تاریخی)', converted: 'نرخ تبدیل', recorded: 'نرخ ثبت‌شده', closed: 'نرخ بسته‌شده', legacy: 'نرخ ثبت‌شده' };
    var text = b.label || 'نرخ ثبت‌شده';
    if (b.documentNo) text += ' (' + b.documentNo + ')';
    if (b.basis && labels[b.basis] && labels[b.basis] !== text) text += ' — ' + labels[b.basis];
    if (b.t) text += ' · ' + b.t;
    return text;
  }
  function fxEquivalentHtml(amount, cur, basis, explicitIrr) {
    if (curOf(cur) === 'IRR') return '';
    if (typeof basis === 'number') basis = fxBasis(basis, 'نرخ ثبت‌شده');
    var rate = basis && pxNum(basis.rate) !== null && +basis.rate > 0 ? +basis.rate : 0;
    if (!(rate > 0)) return '<small class="warn">معادل ریالی: نرخ تسعیر قطعی ثبت نشده</small>';
    var explicit = pxNum(explicitIrr);
    var irr = explicit !== null ? explicit : Math.round((pxNum(amount) || 0) * rate);
    return '<small>معادل ریالی: <b>' + money(irr, 'IRR') + '</b><br>مبدأ نرخ: ' + esc(fxSourceText(basis)) + ' — ' + nf(rate) + ' IRR/' + esc(curOf(cur)) + '</small>';
  }
  function list(k) { try { var v = (typeof getData === 'function') ? getData(k) : []; return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function todayFa() { try { return (typeof faDate === 'function') ? faDate() : new Date().toISOString().slice(0, 10); } catch (e) { return ''; } }
  function nowFa() { try { return (typeof faDateTime === 'function') ? faDateTime() : todayFa(); } catch (e) { return todayFa(); } }
  function userName() { try { return (typeof curSession === 'function' && curSession().name) || ''; } catch (e) { return ''; } }
  function roleName() { try { return (typeof curRole === 'function') ? curRole() : ''; } catch (e) { return ''; } }
  function canBuyPrice() { try { return !!(typeof roleDef === 'function' && (roleDef() || {}).buyPrice); } catch (e) { return false; } }
  function canFinance() { return FIN_ROLES.indexOf(roleName()) > -1; }

  /* ---------- پیدا کردن پرونده: فعال یا بایگانی ---------- */
  function resolve(ref) {
    var key = S(ref);
    var out = { deal: null, project: null };
    if (!key) return out;
    var deals = list('ptf_crm_deals');
    for (var i = 0; i < deals.length; i++) {
      var d = deals[i];
      if (!d) continue;
      if (S(d.cd) === key || S(d.no) === key) { out.deal = d; return out; }
    }
    var prjs = list('ptf_crm_projects');
    for (var j = 0; j < prjs.length; j++) {
      var p = prjs[j];
      if (!p) continue;
      if (S(p.no) === key || S(p.cd) === key || S(p.dealCd) === key) { out.project = p; return out; }
    }
    return out;
  }

  function offersOf(src) {
    var out = [];
    try {
      if (src.deal && typeof window.ptfSalesFileOffers === 'function') out = window.ptfSalesFileOffers(src.deal) || [];
    } catch (e) { out = []; }
    if (!out.length) {
      var inq = S((src.deal && src.deal.inqNo) || (src.project && src.project.inqNo));
      if (inq) out = list('ptf_crm_offers').filter(function (o) { return o && S(o.inqNo) === inq; });
    }
    return out;
  }

  /* سند قطعی برد = منبع معتبر پیش‌فاکتور (حتی اگر پیشنهاد بعداً تغییر/حذف شود) */
  function isCommercialDoc(d) {
    return !!d && (d.role === 'commercial' || d.kind === 'CO' || d.kind === 'TC' || d.kind === 'won_snapshot');
  }
  function awardSnap(src) {
    var docs = (((src.deal && src.deal.awardDocs) || (src.project && src.project.awardDocs) || []))
      .filter(function (d) { return d && d.snap; });
    if (!docs.length) return null;
    /* v34.39.89: سندی انتخاب می‌شود که «مبلغ» دارد؛ پیش از این، سند اول (حتی
       بدون مبلغ) برنده می‌شد و مبلغ پیش‌فاکتور صفر چاپ می‌شد. */
    var comm = docs.filter(isCommercialDoc);
    var pool = comm.length ? comm : docs;
    for (var i = 0; i < pool.length; i++) {
      if (amountOfDoc(pool[i].snap).sum > 0) return pool[i];
    }
    return pool[0];
  }

  function liveWonOffer(src) {
    var wonNo = S((src.deal && (src.deal.wonOffer || src.deal.offerNo)) || (src.project && (src.project.wonOffer || src.project.offerNo)));
    var all = offersOf(src) || [];
    var hit = all.filter(function (o) { return o && wonNo && S(o.no) === wonNo; })[0];
    if (hit) return hit;
    for (var i = 0; i < all.length; i++) {
      var o = all[i];
      if (!o) continue;
      if (o.kind === 'TO' || isCommercialDoc({ role: '', kind: o.kind })) {
        if (amountOfDoc(o).sum > 0) return o;
      }
    }
    return all[0] || null;
  }

  function buildProforma(doc, aw, fromSnapshot) {
    doc = doc || {};
    var amt = amountOfDoc(doc);
    var freight = 0;
    try { if (typeof window.ptfFreightAmt === 'function') freight = pxNum(window.ptfFreightAmt(doc)) || 0; } catch (e) { freight = 0; }
    /* اگر مبلغ از «جمع کل سند» آمده باشد، حمل داخل آن است و نباید دوباره جمع شود */
    if (amt.source === 'doc') freight = 0;
    return {
      no: (aw && aw.no) || doc.no, rev: (aw && aw.rev) || doc.rev || 0,
      kind: (aw && aw.kind) || doc.kind, t: (aw && aw.t) || doc.dateFa || doc.dateEn || doc.t,
      validUntil: doc.validUntil, cur: curOf(doc.currency || doc.cur || 'IRR'),
      items: amt.items, sum: amt.sum, freight: freight, total: amt.sum + freight,
      amountSource: amt.source, amountMissing: amt.source === 'none',
      terms: doc.terms || [], advance: doc.advance || null, snap: doc, fromSnapshot: !!fromSnapshot
    };
  }

  function proformaOf(src) {
    var aw = awardSnap(src);
    if (aw && aw.snap) {
      var pf = buildProforma(aw.snap, aw, true);
      /* سند قطعی بدون هیچ مبلغی: اگر پیشنهاد زندهٔ برنده مبلغ دارد، از آن استفاده
         می‌شود تا سند با «۰» چاپ نشود (منبع در سند ذکر می‌شود). */
      if (pf.amountMissing) {
        var liveFb = liveWonOffer(src);
        if (liveFb) {
          var lf = buildProforma(liveFb, null, false);
          if (!lf.amountMissing) {
            lf.amountFallback = true;
            lf.amountNote = 'سند قطعی برد مبلغ ثبت‌شده ندارد؛ مبلغ از پیشنهاد زندهٔ سامانه خوانده شد.';
            return lf;
          }
        }
      }
      return pf;
    }
    var live = liveWonOffer(src);
    if (!live) return null;
    return buildProforma(live, null, false);
  }

  function purchasesOf(src) {
    var inq = S((src.deal && src.deal.inqNo) || (src.project && src.project.inqNo));
    if (!inq) return [];
    var rows = [];
    list('ptf_crm_buycmp').forEach(function (c) {
      if (!c || c.mergedInto || S(c.inqNo) !== inq) return;
      (c.purchases || []).forEach(function (p) {
        if (!p) return;
        var it = (c.items || [])[p.idx] || {};
        var qty = numOrNull(p.qty); qty = qty === null ? 0 : qty;
        var storedUnit = numOrNull(p.price); storedUnit = storedUnit === null ? 0 : storedUnit;
        var storedCur = curOf(p.cur || 'IRR');
        var sourceCur = p.srcCur && curOf(p.srcCur) !== 'IRR' ? curOf(p.srcCur) : (storedCur !== 'IRR' ? storedCur : '');
        var hasSource = !!(sourceCur && sourceCur !== 'IRR');
        var rate = numOrNull(p.rate); rate = rate !== null && rate > 0 ? rate : 0;
        var explicitIrr = numOrNull(p.amountIrr);
        var sourceUnit = null;
        if (hasSource) {
          var priceFx = numOrNull(p.priceFx);
          if (priceFx !== null && priceFx > 0) sourceUnit = priceFx;
          else if (storedCur !== 'IRR' && storedCur === sourceCur) sourceUnit = storedUnit;
        }
        var storedTotal = qty * storedUnit;
        var sourceTotal = hasSource && sourceUnit !== null && sourceUnit > 0 ? qty * sourceUnit : null;
        var irrTotal = null;
        if (!hasSource) {
          irrTotal = storedTotal;
        } else if (rate > 0 && sourceTotal !== null) {
          /* در مدل جدید buycompare، price مبلغ ریالی گردشدهٔ هر واحد است و
             priceFx/rate مبلغ و نرخ ارزی مبدأ هستند. مبلغ ریالی ذخیره‌شده را
             مبنا قرار می‌دهیم تا گردکردن واحد دوبار انجام نشود. */
          if (storedCur === 'IRR') {
            if (explicitIrr !== null) irrTotal = explicitIrr;
            else if (storedUnit > 0) irrTotal = storedTotal;
            else irrTotal = Math.round(sourceTotal * rate);
          } else {
            irrTotal = explicitIrr !== null ? explicitIrr : Math.round(sourceTotal * rate);
          }
        }
        var fxMissing = hasSource && (sourceTotal === null || irrTotal === null);
        var displayCur = hasSource && sourceTotal !== null ? sourceCur : storedCur;
        var displayTotal = hasSource && sourceTotal !== null ? sourceTotal : storedTotal;
        var displayPrice = hasSource && sourceUnit !== null ? sourceUnit : storedUnit;
        rows.push({
          item: it.nm || it.name || it.desc || ('قلم ' + ((+p.idx || 0) + 1)), qty: qty, sup: p.sup, supplierCd: p.supplierCd, cd: p.cd || '',
          price: displayPrice, total: displayTotal, cur: displayCur,
          storedCur: storedCur, srcCur: hasSource ? sourceCur : '', sourceTotal: sourceTotal, hasFx: hasSource,
          irrTotal: irrTotal, rate: rate, fxMissing: fxMissing,
          pay: p.pay, dueISO: p.dueISO, t: p.t, linked: p.financeLinked !== false
        });
      });
    });
    return rows;
  }

  function supplierInvoicesOf(src) {
    var pLike = src.deal || src.project || {};
    try {
      if (typeof window.prjSupplierInvoices === 'function') return window.prjSupplierInvoices(pLike) || [];
    } catch (e) { }
    return [];
  }

  function quotesOf(src) {
    var inq = S((src.deal && src.deal.inqNo) || (src.project && src.project.inqNo));
    if (!inq) return [];
    var aliases = [inq];
    var rfq = list('ptf_crm_rfqs').filter(function (r) { return r && (S(r.cd) === inq || S(r.inqNo) === inq); })[0];
    if (rfq) { if (aliases.indexOf(S(rfq.cd)) < 0) aliases.push(S(rfq.cd)); if (rfq.inqNo && aliases.indexOf(S(rfq.inqNo)) < 0) aliases.push(S(rfq.inqNo)); }
    return list('ptf_crm_rfqsmart').filter(function (q) { return q && aliases.indexOf(S(q.srcRfq)) > -1; });
  }

  function costsOf(src) {
    var dealRows = [], prjRows = [];
    function pushRow(arr, ev, lbMap) {
      if (!ev) return;
      arr.push({ cat: lbMap[ev.cat] || ev.cat || '—', amt: +ev.amt || 0, desc: ev.desc, t: ev.t, by: ev.by, files: (ev.files || []).length, post: !!ev.postArchive });
    }
    if (src.deal) {
      var vis = src.deal.costEvents || [];
      try { if (typeof window.ptfDealVisibleCosts === 'function') vis = window.ptfDealVisibleCosts(src.deal); } catch (e) { }
      (vis || []).forEach(function (ev) { pushRow(dealRows, ev, DEAL_COST_LB); });
    }
    if (src.project) {
      /* v34.39.86: دو دامنهٔ هزینه هرگز با هم جمع نمی‌شوند — هزینهٔ اجرای پروژه
         (costEvents، همان برچسب‌های پروندهٔ فروش) و هزینهٔ پس از بایگانی
         (postArchiveCosts، گارانتی/خدمات/اصلاح). tombstone هر دو را حذف می‌کند. */
      var tomb = src.project._costTomb || {};
      (src.project.costEvents || []).forEach(function (ev) { if (!(ev && ev.cd && tomb[String(ev.cd)])) pushRow(dealRows, ev, DEAL_COST_LB); });
      (src.project.postArchiveCosts || []).forEach(function (ev) { if (!(ev && ev.cd && tomb[String(ev.cd)])) pushRow(prjRows, ev, PRJ_COST_LB); });
    }
    return { deal: dealRows, project: prjRows };
  }

  function deliveryOf(src) {
    var base = src.deal || src.project || {};
    var offers = offersOf(src);
    var offNos = offers.map(function (o) { return S(o && o.no); }).filter(Boolean);
    var won = S((src.deal && src.deal.wonOffer) || (src.project && (src.project.wonOffer || src.project.offerNo)));
    if (won && offNos.indexOf(won) < 0) offNos.push(won);
    var pls = list('ptf_crm_packinglists').filter(function (p) { return p && !p.voided && offNos.indexOf(S(p.offerNo)) > -1; });
    var ships = (base.shipEvents || []).slice();
    var delivered = ships.filter(function (e) { return e && e.type === 'delivered'; })[0] || null;
    var shipdoc = ships.filter(function (e) { return e && e.type === 'shipdoc'; })[0] || null;
    var packing = ships.filter(function (e) { return e && e.type === 'packing'; })[0] || null;
    var pct = 0;
    try {
      if (typeof window.prjDeliveryPct === 'function') pct = window.prjDeliveryPct({ offerNo: won }) || 0;
    } catch (e2) { pct = 0; }
    return {
      dueISO: base.dueISO || base.dueFa || '', delivered: delivered, shipdoc: shipdoc, packingEv: packing,
      packingLists: pls, qc: (base.qcEvents || []), pct: pct
    };
  }

  function financeOf(src, caseId) {
    var out = { available: false, state: null, invoices: [], receipts: [], otherInvoices: [] };
    var inq = S((src.deal && src.deal.inqNo) || (src.project && src.project.inqNo));
    var offNos = offersOf(src).map(function (o) { return S(o && o.no); }).filter(Boolean);
    var won = S((src.deal && src.deal.wonOffer) || (src.project && (src.project.wonOffer || src.project.offerNo)));
    if (won && offNos.indexOf(won) < 0) offNos.push(won);
    out.invoices = list('ptf_crm_invoices').filter(function (i) {
      if (!i) return false;
      if (i.status === 'void' || i.st === 'void' || i.void === true) return false;
      if (offNos.indexOf(S(i.offerNo)) > -1) return true;
      return !!(inq && (S(i.inqNo) === inq || S(i.dealInq) === inq));
    });
    if (caseId) {
      out.receipts = list('ptf_crm_case_receipts').filter(function (r) { return r && S(r.caseId) === S(caseId) && r.status === 'posted' && !r.voided; });
    }
    try {
      if (window.PTF && window.PTF.ar && typeof window.PTF.ar.caseState === 'function') {
        out.state = window.PTF.ar.caseState({ _id: caseId, cd: caseId });
        out.available = true;
      }
    } catch (e) { out.state = null; }
    /* بایگانی حذف‌شده/متادیتایی: فاکتورها در docSnap هستند */
    if (src.project && src.project.docSnap && (src.project.docSnap.invoices || []).length) {
      out.otherInvoices = src.project.docSnap.invoices;
    }
    return out;
  }

  function profitOf(src) {
    var out = null;
    try {
      if (typeof window.ptfProjectProfitIRR === 'function') out = window.ptfProjectProfitIRR(src.deal || src.project);
    } catch (e) { out = null; }
    return out;
  }

  function docsOf(src) {
    var folders = (typeof window.PRJ_FOLDERS !== 'undefined' && Array.isArray(window.PRJ_FOLDERS)) ? window.PRJ_FOLDERS : (typeof PRJ_FOLDERS !== 'undefined' ? PRJ_FOLDERS : []);
    var groups = {};
    var docs = (src.deal && src.deal.docs) || (src.project && src.project.docs) || [];
    docs.forEach(function (d) {
      if (!d) return;
      var f = d.folder || 'other';
      (groups[f] = groups[f] || []).push({ name: d.name, t: d.t, by: d.by, hasFile: !!d.key });
    });
    var letters = list('ptf_crm_letters').filter(function (l) {
      var inq = S((src.deal && src.deal.inqNo) || (src.project && src.project.inqNo));
      if (!l || !inq) return false;
      return S(l.prjNo) === ('SF:' + inq) || S(l.inqNo) === inq;
    });
    if (!letters.length && src.project && src.project.docSnap) letters = (src.project.docSnap.letters || []).map(function (l) { return { no: l.no, subject: l.subject, t: l.t }; });
    return { groups: groups, folders: folders, letters: letters, snapMisc: (src.project && src.project.docSnap && src.project.docSnap.misc) || [] };
  }

  function conversionMatches(fc, pf) {
    var recorded = numOrNull(fc && fc.totalFx);
    if (recorded === null) return true; /* رکوردهای legacy بدون totalFx */
    var current = numOrNull(pf.sum);
    if (current === null) return false;
    var tolerance = Math.max(0.01, Math.abs(current) * 0.001);
    return Math.abs(recorded - current) <= tolerance;
  }
  /* مبنای خواسته‌شدهٔ نرخ برای یک سند ارزی:
     «آزاد» → نرخ آزاد روز | «توافقی» (یا هر چیز دیگر) → نرخ توافقی مرکز مبادله (ice.ir) */
  function wantedFxBasis(o) {
    var b = S(o && (o.fxBasis || o.fxRateBasis || o.rateBasis)).toLowerCase();
    if (b === 'free' || b === 'market' || b === 'آزاد') return 'free';
    return 'ice';
  }
  function fxBasisLabelFor(want) {
    return want === 'free' ? 'نرخ آزاد روز' : 'نرخ توافقی (آیس)';
  }

  function enrichProformaFx(pf, offers, fxTable) {
    if (!pf) return pf;
    var cur = curOf(pf.cur);
    pf.fxRate = 0;
    pf.fxRateBasis = fxBasis(0, 'نرخ مرجع ثبت‌شده در پیشنهاد');
    pf.rialEquivalent = null;
    pf.rialEquivalentSum = null;
    pf.rialEquivalentFreight = null;
    pf.fxMissing = cur !== 'IRR';
    pf.fxNeeds = null;
    pf.recordedFx = null;
    if (cur === 'IRR') { pf.fxMissing = false; return pf; }

    /* اگر مبلغ سند اصلاً ثبت نشده باشد، تسعیر معنا ندارد و نرخ هم پرسیده نمی‌شود. */
    if (pf.amountMissing) return pf;

    var snap = pf.snap || {};
    var want = wantedFxBasis(snap);
    pf.fxWant = want;

    var allOffers = (offers || []).slice();
    list('ptf_crm_offers').forEach(function (o) {
      if (o && !allOffers.some(function (x) { return x === o || (S(x && x.no) && S(x.no) === S(o.no)); })) allOffers.push(o);
    });
    var linked = allOffers.filter(function (o) {
      return o && S(o.rialOf) === S(pf.no) && curOf(o.currency || 'IRR') === 'IRR';
    });

    var basis = null, explicit = null;
    /* ① سند ریالیِ واقعی (نسخهٔ همراه) معتبرترین منبع است: نرخ و مبلغ ریالی
       همان سند، نه حدس و نه نرخ روز. */
    if (linked.length) {
      for (var i = 0; i < linked.length; i++) {
        var fc = linked[i].fxConvert || {};
        var fromOk = !fc.from || S(fc.from) === S(pf.no);
        var curOk = !fc.cur || curOf(fc.cur) === cur;
        if (fromOk && curOk && pxNum(fc.rate) !== null && +fc.rate > 0 && conversionMatches(fc, pf)) {
          basis = fxBasis(fc.rate, 'نرخ تبدیل ثبت‌شده در نسخه ریالی', 'converted', linked[i].no || linked[i].cd || '');
          explicit = pxNum(fc.totalIrr);
          break;
        }
      }
      if (!basis) {
        pf.fxRateBasis = fxBasis(0, 'نرخ نسخهٔ ریالی با مبلغ یا ارز مبدأ هم‌خوان نیست', 'invalid', linked[0].no || linked[0].cd || '');
        pf.fxNeeds = { cur: cur, want: want, label: fxBasisLabelFor(want) };
        return pf;
      }
    } else {
      /* ② نرخ ثبت‌شده در سند فقط برای اطلاع نمایش داده می‌شود؛ مبنای چاپ، نرخ
         «زمان ساخت فرم» است (دستور کارفرما ۱۴۰۵/۱۰/۱۰). */
      var rec = offerFxBasis(snap);
      if (rec && rec.rate) pf.recordedFx = { rate: rec.rate, basis: rec.basis, label: rec.label };

      var given = fxTable ? (fxTable[cur] || fxTable[S(cur).toUpperCase()]) : null;
      var gRate = given ? pxNum(given.rate) : null;
      if (gRate !== null && gRate > 0) {
        basis = fxBasis(gRate, given.label || fxBasisLabelFor(want), given.basis || want, given.src || '');
        basis.t = given.t || nowFa();
        basis.want = want;
      } else {
        pf.fxNeeds = { cur: cur, want: want, label: fxBasisLabelFor(want) };
        return pf;
      }
    }
    if (!basis || !basis.rate) return pf;

    var sumIrr = explicit !== null ? explicit : Math.round((pxNum(pf.sum) || 0) * basis.rate);
    var freightIrr = (pxNum(pf.freight) || 0) > 0 ? Math.round((pxNum(pf.freight) || 0) * basis.rate) : 0;
    pf.fxRate = basis.rate;
    pf.fxRateBasis = basis;
    pf.rialEquivalentSum = sumIrr;
    pf.rialEquivalentFreight = freightIrr;
    pf.rialEquivalent = sumIrr + freightIrr;
    pf.fxMissing = false;
    return pf;
  }

  /* ---------- دادهٔ کامل سند (بدون HTML؛ قابل تست) ---------- */
  function dataOf(ref, opts) {
    opts = opts || {};
    var src = resolve(ref);
    if (!src.deal && !src.project) return null;
    var base = src.deal || src.project;
    var archived = !!src.project;
    var caseId = archived ? S(src.project.dealCd || src.project.cd || src.project.no) : S(src.deal._id || src.deal.cd);
    var offers = offersOf(src);
    var pf = enrichProformaFx(proformaOf(src), offers, opts.fx || null);
    var purchases = canBuyPrice() ? purchasesOf(src) : [];
    var fin = financeOf(src, caseId);
    var del = deliveryOf(src);
    var costs = costsOf(src);
    var docs = docsOf(src);
    var profit = canBuyPrice() ? profitOf(src) : null;
    var permBuy = canBuyPrice();
    var permFin = canFinance();
    var supplierInvoices = permBuy ? (supplierInvoicesOf(src) || []) : [];
    var timeline = (archived ? ((src.project.originTimeline || []).concat(src.project.timeline || [])) : (src.deal.timeline || [])).slice();
    timeline.reverse();
    var flags = {
      archived: archived, purged: !!(src.project && src.project.archivePurged),
      metaOnly: !!(src.project && src.project.archiveMetaOnly),
      noDealId: archived && !src.project.dealCd,
      currencyMixed: !!((pf && curOf(pf.cur) !== 'IRR' && (costs.deal.concat(costs.project).some(function (c) { return c.amt > 0; }) || purchases.length)) || purchases.some(function (p) { return p.hasFx || curOf(p.cur) !== 'IRR'; })),
      fxMissing: !!((pf && pf.fxMissing) || purchases.some(function (p) { return p.fxMissing; }) || supplierInvoices.some(function (i) { return curOf(i && (i.cur || i.currency)) !== 'IRR' && !invoiceFxBasis(i).rate; }))
    };
    return {
      ref: S(ref),
      caseNo: archived ? S(src.project.no) : S(src.deal.cd),
      caseId: caseId,
      buyerCo: S(base.buyerCo),
      inqNo: S(base.inqNo),
      wonOffer: S(base.wonOffer || base.offerNo),
      offerNos: archived ? (src.project.offerNos || []).slice() : offers.map(function (o) { return S(o && o.no); }),
      state: archived ? 'archived' : S(base.st || 'open'),
      stateLabel: STATES[archived ? 'archived' : S(base.st || 'open')] || S(base.st),
      stage: archived ? 12 : (function () { try { return (typeof window.sfStageOf === 'function') ? window.sfStageOf(src.deal) : 0; } catch (e) { return 0; } })(),
      stageLabel: (function () { try { return (typeof window.sfStageLabel === 'function' && !archived) ? window.sfStageLabel(src.deal) : ''; } catch (e) { return ''; } })(),
      createdAt: S(base.t),
      wonAt: S(base.wonAt || (awardSnap(src) && awardSnap(src).t) || ''),
      closedAt: archived ? S(src.project.closedAt) : '',
      closeKind: archived ? S(src.project.closeKind) : '',
      closeWhy: archived ? S(src.project.closeWhy) : '',
      proforma: pf,
      /* نیازهای نرخ ارز که باید «در زمان ساخت فرم» تعیین شوند (آزاد/آیس/کاربر) */
      fxNeeds: (pf && pf.fxNeeds) ? [pf.fxNeeds] : [],
      fxMeta: opts.fxMeta || null,
      purchases: purchases,
      supplierInvoices: supplierInvoices,
      quotes: quotesOf(src),
      costs: costs,
      delivery: del,
      finance: fin,
      docs: docs,
      profit: profit,
      timeline: timeline,
      perms: { buyPrice: permBuy, finance: permFin },
      flags: flags,
      generatedAt: nowFa(),
      generatedBy: userName()
    };
  }

  /* ---------- سازندگان HTML سند ---------- */
  function th(t) { return '<th>' + t + '</th>'; }
  function td(v, cls) { return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</td>'; }
  function table(head, rows, emptyText) {
    if (!rows.length) return '<div class="empty">' + (emptyText || 'داده‌ای ثبت نشده') + '</div>';
    return '<table><thead><tr>' + head.join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }
  function sec(no, title, body) { return '<section class="blk"><h2><span class="sn">' + no + '</span>' + title + '</h2>' + body + '</section>'; }
  function kv(rows) {
    return '<table class="kv"><tbody>' + rows.filter(Boolean).map(function (r) { return '<tr><th>' + r[0] + '</th><td>' + r[1] + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  function orDash(v) { return v == null || v === '' ? '<span class="dash">—</span>' : v; }

  function proformaAmountHtml(pf) {
    /* v34.39.89: «۰» هرگز به‌جای «مبلغ نامشخص» چاپ نمی‌شود. */
    var out = pf.amountMissing
      ? '<span class="warn">مبلغ در سند ثبت نشده است</span>'
      : '<b>' + money(pf.total, pf.cur) + '</b>';
    if (pf.amountNote) out += '<small class="warn">' + esc(pf.amountNote) + '</small>';
    if (curOf(pf.cur) !== 'IRR') {
      if (pf.fxMissing || !pf.fxRateBasis || !pf.fxRateBasis.rate) {
        var need = pf.fxNeeds ? (pf.fxNeeds.want === 'free' ? 'آزاد' : 'توافقی (آیس)') : 'روز';
        out += '<small class="warn">معادل ریالی در زمان ساخت فرم با نرخ ' + esc(need) + ' محاسبه می‌شود</small>';
      } else {
        out += fxEquivalentHtml(pf.total, pf.cur, pf.fxRateBasis, pf.rialEquivalent);
        if (pf.recordedFx && pf.recordedFx.rate && Math.round(pf.recordedFx.rate) !== Math.round(pf.fxRateBasis.rate)) {
          out += '<small>نرخ ثبت‌شده در خود سند: ' + nf(pf.recordedFx.rate) + ' IRR/' + esc(curOf(pf.cur)) + ' — مبنای چاپ، نرخ روز است</small>';
        }
      }
    }
    return out;
  }
  function purchaseFxHtml(p) {
    if (!p || (!p.hasFx && curOf(p.cur) === 'IRR' && !p.srcCur)) return '';
    var basis = fxBasis(p.rate, 'نرخ تسعیر ثبت‌شده در خرید', 'recorded', p.cd || '');
    if (p.fxMissing || !basis.rate) {
      return '<small class="warn">' + (p.sourceTotal == null ? 'مبلغ ارزی سند ناقص است؛ ' : '') + 'نرخ تسعیر قطعی ثبت نشده است</small>';
    }
    return fxEquivalentHtml(p.sourceTotal != null ? p.sourceTotal : p.total, p.cur, basis, p.irrTotal);
  }
  function purchaseSummaryHtml(rows) {
    var irr = 0, hasIrr = false, hasForeign = false, missing = 0, byCur = {};
    (rows || []).forEach(function (p) {
      var foreign = !!(p.hasFx || p.srcCur || curOf(p.cur) !== 'IRR');
      var sourceAmount = p.sourceTotal != null ? p.sourceTotal : null;
      var rowMissing = false;
      if (!foreign) {
        if (p.irrTotal != null) { irr += p.irrTotal; hasIrr = true; }
        else rowMissing = true;
      } else {
        hasForeign = true;
        /* فقط مبلغی که واقعاً به ارز مبدأ قابل بازسازی است در گروه ارزی
           قرار می‌گیرد؛ مبلغ ریالی ذخیره‌شده هرگز به‌عنوان ارز خارجی جمع نمی‌شود. */
        if (sourceAmount != null) {
          var c = curOf(p.srcCur || p.cur);
          byCur[c] = (byCur[c] || 0) + sourceAmount;
        }
        if (p.irrTotal != null && !p.fxMissing) { irr += p.irrTotal; hasIrr = true; }
        else rowMissing = true;
        if (p.fxMissing || sourceAmount == null) rowMissing = true;
      }
      if (rowMissing) missing++;
    });
    if (!hasForeign && !missing) return hasIrr ? '<b>' + money(irr, 'IRR') + '</b>' : '<span class="dash">ثبت نشده</span>';
    var parts = [];
    if (hasIrr) parts.push('<b>' + money(irr, 'IRR') + '</b><small> (' + (missing ? 'قطعی موجود؛ نه کل خرید' : 'معادل ریالی با نرخ‌های ثبت‌شده') + ')</small>');
    Object.keys(byCur).sort().forEach(function (c) { parts.push('<div>' + money(byCur[c], c) + ' <small>(ارز سند)</small></div>'); });
    if (missing) parts.push('<div class="warn">' + faN(missing) + ' ردیف خرید ناقص یا بدون نرخ قطعی؛ در جمع معادل ریالی لحاظ نشده‌اند.</div>');
    return parts.join('<br>');
  }

  function summaryHtml(d) {
    var pf = d.proforma;
    var fin = d.finance;
    var st = fin.state;
    var cells = [
      ['شمارهٔ پرونده', '<b dir="ltr">' + esc(d.caseNo) + '</b>'],
      ['وضعیت', esc(d.stateLabel) + (d.stage ? ' — مرحله ' + faN(d.stage) + ' از ۱۲' : '')],
      ['مشتری / کارفرما', esc(d.buyerCo || '—')],
      ['شمارهٔ درخواست', orDash(d.inqNo ? '<b dir="ltr">' + esc(d.inqNo) + '</b>' : '')],
      ['پیش‌فاکتور (CO)', pf ? '<b dir="ltr">' + esc(pf.no) + '</b>' : '<span class="dash">—</span>'],
      ['تاریخ ابلاغ سفارش', orDash(d.wonAt ? esc(d.wonAt) : '')],
      ['مبلغ پیش‌فاکتور', pf ? proformaAmountHtml(pf) : '<span class="dash">—</span>'],
      (pf && curOf(pf.cur) !== 'IRR' && pf.rialEquivalent != null)
        ? ['معادل ریالی پیش‌فاکتور', '<b>' + money(pf.rialEquivalent, 'IRR') + '</b> <small>(' + esc(fxSourceText(pf.fxRateBasis)) + ')</small>']
        : '',
      ['تحویل تعهدی', orDash(d.delivery.dueISO ? esc(d.delivery.dueISO) : '')],
      ['تاریخ تحویل واقعی', d.delivery.delivered ? esc(d.delivery.delivered.dateISO || d.delivery.delivered.t || '—') : '<span class="dash">ثبت نشده</span>']
    ];
    if (d.perms.finance) {
      cells.push(['فاکتور فروش (ریال)', st ? '<b>' + money(st.billed, 'IRR') + '</b>' : '<span class="dash">—</span>']);
      cells.push(['وصول‌شده (ریال)', st ? '<b>' + money(st.received, 'IRR') + '</b>' : '<span class="dash">—</span>']);
      cells.push(['مانده (ریال)', st ? '<b>' + money(st.net, 'IRR') + '</b>' : '<span class="dash">—</span>']);
    }
    if (d.perms.buyPrice) {
      cells.push(['خرید به ارز سند / معادل ریالی قطعی', d.purchases.length ? purchaseSummaryHtml(d.purchases) : '<span class="dash">ثبت نشده</span>']);
      cells.push(['هزینه‌های دیگر (ریال)', '<b>' + money(d.costs.deal.concat(d.costs.project).reduce(function (s, c) { return s + c.amt; }, 0), 'IRR') + '</b>']);
      if (d.profit) cells.push(['سود ریالی', d.profit.profit == null ? '<span class="dash">فاکتور رسمی صادر نشده</span>' : '<b>' + money(d.profit.profit, 'IRR') + '</b>' + (d.profit.pct != null ? ' (' + nf(Math.round(d.profit.pct)) + '٪)' : '')]);
      if (d.profit && d.profit.warnings && d.profit.warnings.length) cells.push(['هشدار سود', '<span class="warn">' + esc(d.profit.warnings[0]) + (d.profit.warnings.length > 1 ? ' (+' + faN(d.profit.warnings.length - 1) + ')' : '') + '</span>']);
    }
    var body = '<div class="kpi">' + cells.filter(Boolean).map(function (c) {
      return '<div class="cell"><span>' + c[0] + '</span><div>' + c[1] + '</div></div>';
    }).join('') + '</div>';
    body += '<div class="note">این صفحه، خلاصهٔ وضعیت است؛ جزئیات کامل (اقلام پیش‌فاکتور، تامین و خرید، هزینه‌ها، تحویل، فاکتور/وصولی و فهرست اسناد) در صفحات بعد آمده است.</div>';
    return body;
  }

  function proformaHtml(d) {
    var pf = d.proforma;
    if (!pf) return '<div class="empty">پیش‌فاکتور/سند ابلاغی برای این پرونده یافت نشد.</div>';
    var head = ['#'].map(th).concat(['شرح کالا'].map(th), ['مدل'].map(th), ['برند'].map(th), ['تعداد'].map(th), ['واحد'].map(th), ['قیمت واحد'].map(th), ['جمع ردیف'].map(th));
    var rows = pf.items.map(function (it) {
      return '<tr>' + td(faN(it.i)) + td('<b>' + esc(it.name || it.dlv || '—') + '</b>', 'lft') + td(esc(it.model || '—')) + td(esc(it.brand || '—')) + td(nf(it.qty)) + td(esc(it.unit)) + td(money(it.price, pf.cur), 'num') + td(money(it.total, pf.cur), 'num') + '</tr>';
    });
    if (pf.freight > 0) rows.push('<tr class="sub"><td colspan="7" class="lft">حمل و باربری (Shipping &amp; Handling)</td>' + td(money(pf.freight, pf.cur), 'num') + '</tr>');
    rows.push('<tr class="tot"><td colspan="7" class="lft">جمع کل</td>' + td(proformaAmountHtml(pf), 'num') + '</tr>');
    var meta = kv([
      ['شمارهٔ سند', '<b dir="ltr">' + esc(pf.no) + '</b>' + (pf.rev ? ' (رویژن ' + faN(pf.rev) + ')' : '')],
      ['تاریخ سند', orDash(esc(pf.t || ''))],
      ['اعتبار پیشنهاد', orDash(esc(pf.validUntil || ''))],
      ['ارز سند', esc(curOf(pf.cur))],
      ['منبع سند', pf.fromSnapshot ? 'سند قطعی برد (snapshot داخل پرونده) — تغییرناپذیر' : 'پیشنهاد زندهٔ سامانه']
    ]);
    var terms = (pf.terms && pf.terms.length) ? '<div class="terms"><b>شرایط:</b><ol>' + pf.terms.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol></div>' : '';
    var fxNote = '';
    if (curOf(pf.cur) !== 'IRR') {
      if (pf.fxRateBasis && pf.fxRateBasis.rate) {
        fxNote = '<div class="note">💱 تسعیر در زمان ساخت فرم — ' + esc(fxSourceText(pf.fxRateBasis)) +
          ' | نرخ: <b>' + nf(pf.fxRateBasis.rate) + ' IRR/' + esc(curOf(pf.cur)) + '</b>' +
          ' | معادل ریالی کل سند: <b>' + money(pf.rialEquivalent == null ? 0 : pf.rialEquivalent, 'IRR') + '</b>' +
          (pf.recordedFx && pf.recordedFx.rate && Math.round(pf.recordedFx.rate) !== Math.round(pf.fxRateBasis.rate)
            ? ' | نرخ ثبت‌شدهٔ سند: ' + nf(pf.recordedFx.rate) : '') + '</div>';
      } else {
        fxNote = '<div class="note warn">معادل ریالی این سند ارزی هنوز تعیین نشده است؛ پیش از چاپ، نرخ آزاد/آیس روز لازم است.</div>';
      }
    }
    return meta + table(head, rows) + fxNote + terms;
  }

  function supplyHtml(d) {
    var out = '';
    if (!d.perms.buyPrice) {
      return '<div class="gated">این بخش (تامین‌کننده، قیمت خرید و شرایط خرید) برای نقش شما قابل نمایش نیست.</div>';
    }
    var rows = d.purchases.map(function (p) {
      return '<tr>' + td('<b>' + esc(p.item) + '</b>', 'lft') + td(esc(p.sup || '—')) + td(nf(p.qty)) + td(money(p.price, p.cur), 'num') + td(money(p.total, p.cur) + purchaseFxHtml(p), 'num') + td(esc(p.pay || '—')) + td(orDash(esc(p.dueISO || p.t || ''))) + td(p.linked ? '✅' : '⚠') + '</tr>';
    });
    out += '<h3>خرید واقعی (قیمت خرید و تامین‌کننده)</h3>' + table(
      ['قلم کالا', 'تامین‌کننده', 'تعداد', 'قیمت واحد', 'جمع', 'شرایط پرداخت', 'سررسید/تاریخ', 'لینک مالی'].map(th), rows,
      'خرید واقعی برای این پرونده ثبت نشده است.');
    var invRows = d.supplierInvoices.map(function (i) {
      var invoiceBasis = invoiceFxBasis(i);
      return '<tr>' + td('<b dir="ltr">' + esc(i.no || i.cd) + '</b>') + td(money(i.amount, i.cur || 'IRR') + fxEquivalentHtml(i.amount, i.cur || 'IRR', invoiceBasis, i.amountIrr), 'num') + td(esc(i.invDate || i.t || '—')) + td(esc(i.status || '—')) + '</tr>';
    });
    out += '<h3>فاکتور خرید تامین‌کننده</h3>' + table(['شمارهٔ فاکتور', 'مبلغ', 'تاریخ', 'وضعیت'].map(th), invRows, 'فاکتور خرید مرتبط ثبت نشده است.');
    var qRows = d.quotes.map(function (q) {
      var nT = (q.targets || []).length, nR = (q.targets || []).filter(function (t) { return t && t.st === 'replied'; }).length;
      return '<tr>' + td('<b dir="ltr">' + esc(q.no || q.cd) + '</b>') + td(orDash(esc(q.t || ''))) + td(faN((q.items || []).length)) + td(faN(nT)) + td(faN(nR)) + '</tr>';
    });
    out += '<h3>استعلام‌های تامین</h3>' + table(['شمارهٔ استعلام', 'تاریخ', 'اقلام', 'تامین‌کنندگان', 'پاسخ‌ها'].map(th), qRows, 'استعلام تامین ثبت نشده است.');
    return out;
  }

  function costsHtml(d) {
    var out = '';
    var rows = d.costs.deal.map(function (c) {
      return '<tr>' + td(esc(c.cat)) + td(money(c.amt, 'IRR'), 'num') + td(esc(c.desc || ''), 'lft') + td(orDash(esc(c.t || ''))) + td(esc(c.by || '')) + td(c.files ? faN(c.files) : '—') + '</tr>';
    });
    out += '<h3>هزینه‌های مستقیم پروژه</h3>' + table(['نوع', 'مبلغ (ریال)', 'شرح', 'تاریخ', 'ثبت‌کننده', 'پیوست'].map(th), rows, 'هزینهٔ مستقیمی ثبت نشده است.');
    if (d.costs.project.length) {
      var rows2 = d.costs.project.map(function (c) {
        return '<tr>' + td(esc(c.cat)) + td(money(c.amt, 'IRR'), 'num') + td(esc(c.desc || ''), 'lft') + td(orDash(esc(c.t || ''))) + td(esc(c.by || '')) + '</tr>';
      });
      out += '<h3>هزینه‌های پس از بایگانی (گارانتی/خدمات/اصلاح)</h3>' + table(['نوع', 'مبلغ (ریال)', 'شرح', 'تاریخ', 'ثبت‌کننده'].map(th), rows2);
    }
    return out;
  }

  function deliveryHtml(d) {
    var del = d.delivery;
    var rows = del.packingLists.map(function (p) {
      return '<tr>' + td('<b dir="ltr">' + esc(p.no) + '</b>') + td(orDash(esc(p.dateEn || p.date || p.t || ''))) + td(faN((p.lines || []).length)) + td(esc(p.remarks || ''), 'lft') + '</tr>';
    });
    var out = '<h3>پکینگ‌لیست‌ها</h3>' + table(['شماره', 'تاریخ', 'تعداد ردیف', 'ملاحظات'].map(th), rows, 'پکینگ‌لیستی ثبت نشده است.');
    var sRows = [];
    if (del.shipdoc) sRows.push('<tr>' + td('🚚 بارنامه / سند ارسال') + td(esc(del.shipdoc.no || '—')) + td(orDash(esc(del.shipdoc.dateISO || ''))) + td(esc(del.shipdoc.carrier || '—')) + '</tr>');
    if (del.delivered) sRows.push('<tr>' + td('🤝 تحویل به کارفرما') + td(esc(del.delivered.no || '—')) + td(orDash(esc(del.delivered.dateISO || ''))) + td(esc(del.delivered.receiver || '—')) + '</tr>');
    out += '<h3>ارسال و تحویل</h3>' + table(['رویداد', 'شماره', 'تاریخ', 'حامل/تحویل‌گیرنده'].map(th), sRows, 'رویداد ارسال/تحویل ثبت نشده است.');
    var qcRows = del.qc.map(function (q) {
      return '<tr>' + td(esc(q.type || '—')) + td(esc(q.conf || '—')) + td(esc(q.desc || ''), 'lft') + td(orDash(esc(q.t || ''))) + '</tr>';
    });
    out += '<h3>بازرسی و کیفیت (QC)</h3>' + table(['نوع', 'نتیجه', 'شرح', 'تاریخ'].map(th), qcRows, 'رویداد QC ثبت نشده است.');
    return out;
  }

  function financeHtml(d) {
    if (!d.perms.finance) return '<div class="gated">بخش مالی (فاکتور، وصولی و مانده) برای نقش شما قابل نمایش نیست.</div>';
    var st = d.finance.state;
    var invRows = d.finance.invoices.map(function (i) {
      var open = null;
      try { if (window.PTF && PTF.ar && PTF.ar.invoiceState) open = PTF.ar.invoiceState(i).open; } catch (e) { open = null; }
      return '<tr>' + td('<b dir="ltr">' + esc(i.no || i.cd) + '</b>') + td(orDash(esc(i.invDate || i.t || ''))) + td(money(+i.base || 0, 'IRR'), 'num') + td(money(+i.vat || 0, 'IRR'), 'num') + td(money(+i.amount || 0, 'IRR'), 'num') + td(open == null ? '—' : money(open, 'IRR'), 'num') + '</tr>';
    });
    var out = '<h3>فاکتورهای فروش (رسمی)</h3>' + table(['شمارهٔ فاکتور', 'تاریخ', 'پایه', 'ارزش افزوده', 'مبلغ', 'مانده'].map(th), invRows, 'فاکتور فروشی ثبت نشده است.');
    if (d.finance.otherInvoices.length) {
      var oRows = d.finance.otherInvoices.map(function (i) { return '<tr>' + td('<b dir="ltr">' + esc(i.no) + '</b>') + td(orDash(esc(i.t || ''))) + td(money(+i.amount || 0, 'IRR'), 'num') + '</tr>'; });
      out += '<div class="note">این فهرست از snapshot بایگانی است (رکوردهای فاکتور زنده در دسترس نیستند).</div>' + table(['شماره', 'تاریخ', 'مبلغ'].map(th), oRows);
    }
    var rRows = d.finance.receipts.map(function (r) {
      return '<tr>' + td(orDash(esc(r.receivedAt || r.dateISO || ''))) + td(esc(r.method === 'cash' ? 'نقد' : 'حواله بانکی')) + td(money(+r.amountIRR || +r.amt || 0, 'IRR'), 'num') + td(esc(r.destinationAccount || '—')) + td(esc(r.referenceNo || '—')) + '</tr>';
    });
    out += '<h3>دریافت‌های قطعی (وصولی)</h3>' + table(['تاریخ', 'روش', 'مبلغ (ریال)', 'حساب مقصد', 'شمارهٔ مرجع'].map(th), rRows, 'دریافتی ثبت نشده است.');
    if (st) {
      out += '<div class="sum"><table class="kv"><tbody>' +
        '<tr><th>جمع فاکتور‌شده</th><td>' + money(st.billed, 'IRR') + '</td></tr>' +
        '<tr><th>مرجوعی</th><td>' + money(st.returned, 'IRR') + '</td></tr>' +
        '<tr><th>وصول‌شده (تخصیص‌یافته)</th><td>' + money(st.paid, 'IRR') + '</td></tr>' +
        '<tr><th>ماندهٔ مطالبه</th><td><b>' + money(st.net, 'IRR') + '</b></td></tr>' +
        (st.credit > 0 ? '<tr><th>بستانکاری پرونده</th><td>' + money(st.credit, 'IRR') + '</td></tr>' : '') +
        '</tbody></table></div>';
    }
    return out;
  }

  function docsHtml(d) {
    var out = '';
    var groups = d.docs.groups;
    var keys = Object.keys(groups);
    if (keys.length) {
      var rows = [];
      keys.forEach(function (f) {
        var lb = f;
        d.docs.folders.forEach(function (x) { if (x && x.id === f) lb = x.lb; });
        groups[f].forEach(function (doc) {
          rows.push('<tr>' + td(esc(lb)) + td(esc(doc.name || '—'), 'lft') + td(orDash(esc(doc.t || ''))) + td(esc(doc.by || '')) + td(doc.hasFile ? '✅' : '—') + '</tr>');
        });
      });
      out += table(['پوشه', 'نام سند', 'تاریخ', 'ثبت‌کننده', 'فایل'].map(th), rows, 'سندی ثبت نشده است.');
    } else if (d.docs.snapMisc.length) {
      var sRows = d.docs.snapMisc.map(function (m) { return '<tr>' + td(esc(m.name || '—'), 'lft') + td(orDash(esc(m.t || ''))) + td(esc(m.by || '')) + td(m.key ? '✅' : '—') + '</tr>'; });
      out += table(['نام سند', 'تاریخ', 'ثبت‌کننده', 'فایل'].map(th), sRows);
    } else {
      out += '<div class="empty">سندی ثبت نشده است.</div>';
    }
    var lRows = (d.docs.letters || []).map(function (l) { return '<tr>' + td('<b dir="ltr">' + esc(l.no || l.cd || '—') + '</b>') + td(esc(l.subject || ''), 'lft') + td(orDash(esc(l.t || ''))) + '</tr>'; });
    out += '<h3>مکاتبات</h3>' + table(['شماره', 'موضوع', 'تاریخ'].map(th), lRows, 'نامه‌ای ثبت نشده است.');
    return out;
  }

  function profitHtml(d) {
    if (!d.perms.buyPrice) return '<div class="gated">سود و زیان برای نقش شما قابل نمایش نیست.</div>';
    if (!d.profit) return '<div class="empty">موتور سود در دسترس نیست.</div>';
    var p = d.profit;
    var rows = '<tr><th>فروش (فاکتور رسمی، ریال)</th><td>' + money(p.sellIrr, 'IRR') + '</td></tr>' +
      '<tr><th>خرید (ریال)</th><td>' + money(p.buyIrr, 'IRR') + '</td></tr>' +
      '<tr><th>سود / زیان</th><td><b>' + (p.profit == null ? '— (فاکتور رسمی صادر نشده)' : money(p.profit, 'IRR') + (p.pct != null ? ' (' + nf(Math.round(p.pct)) + '٪)' : '')) + '</b></td></tr>';
    var warn = (p.warnings && p.warnings.length) ? '<div class="note warn">' + esc(p.warnings.join(' · ')) + '</div>' : '';
    return '<table class="kv"><tbody>' + rows + '</tbody></table>' + warn;
  }

  function timelineHtml(d, full) {
    var evs = d.timeline || [];
    if (!evs.length) return '<div class="empty">رویدادی ثبت نشده است.</div>';
    var limit = full ? 400 : 20;
    var shown = evs.slice(0, limit);
    var out = '<table><tbody>' + shown.map(function (e) {
      return '<tr>' + td(orDash(esc(e.t || '')), 'nowrap') + td(esc(e.by || ''), 'nowrap') + td(esc(e.tx || '').replace(/<[^>]+>/g, ''), 'lft') + '</tr>';
    }).join('') + '</tbody></table>';
    if (evs.length > shown.length) out += '<div class="note">' + faN(evs.length - shown.length) + ' رویداد قدیمی‌تر نمایش داده نشد (برای فهرست کامل، گزینهٔ «تایم‌لاین کامل» را از سامانه بگیرید).</div>';
    return out;
  }

  function flagsHtml(d) {
    var out = '';
    if (d.flags.purged) out += '<div class="banner red">⚠️ این پرونده «حذف قطعی» شده است؛ فایل‌ها و بخشی از رکوردهای متصل واقعاً پاک شده‌اند. سند فقط داده‌های بازمانده را نشان می‌دهد.</div>';
    else if (d.flags.metaOnly) out += '<div class="banner amber">🗄 این پرونده «بایگانی متادیتایی» است؛ فایل‌های ابری وجود ندارد ولی فهرست اسناد حفظ شده است.</div>';
    if (d.flags.noDealId) out += '<div class="banner amber">این رکورد بایگانی شناسهٔ پروندهٔ اصلی (dealCd) ندارد؛ بخش مالی مشتری ممکن است ناقص باشد.</div>';
    if (d.flags.currencyMixed) out += '<div class="banner amber">مبالغ ارزی و ریالی در کنار هم هستند؛ هر مبلغ به ارز سند خود نمایش داده می‌شود و جمع بین‌ارزی انجام نمی‌شود. معادل ریالی فقط با نرخ قطعی ثبت‌شده نمایش داده می‌شود.</div>';
    if (d.flags.fxMissing) out += '<div class="banner amber">⚠️ برخی مبالغ ارزی بدون معادل ریالی قطعی هستند؛ معادل ریالی پیش‌فاکتور با نرخ روز (آزاد/آیس) در زمان ساخت فرم تعیین می‌شود و خریدهای ارزی با نرخ ثبت‌شدهٔ خودشان.</div>';
    if (!d.perms.buyPrice) out += '<div class="banner grey">🔒 قیمت خرید، تامین‌کننده و سود برای نقش شما نمایش داده نمی‌شود.</div>';
    return out;
  }

  function signaturesHtml() {
    var boxes = ['رئیس هیئت‌مدیره', 'مدیرعامل', 'مدیر بازرگانی'];
    return '<div class="sig">' + boxes.map(function (b) {
      return '<div class="sg"><div class="ln"></div><div>' + b + '</div><div class="sm">نام، تاریخ و امضا</div></div>';
    }).join('') + '</div>';
  }

  var CSS = '@page{size:A4 portrait;margin:11mm 12mm 15mm 12mm}' +
    'body{font-family:"Vazirmatn","Segoe UI",Tahoma,Arial,sans-serif;font-size:10.5px;color:#1f2328;margin:0;padding-bottom:34px;direction:rtl;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '.hdr{display:grid;grid-template-columns:96px 1fr 190px;gap:10px;align-items:center;border-bottom:2.5px solid #ef941a;padding-bottom:6px;margin-bottom:10px}' +
    '.hdr img{height:56px;object-fit:contain}.hdr .ttl{text-align:center}.hdr .co{font-size:17px;font-weight:800;color:#ef4b1a}.hdr .doc{font-size:12px;font-weight:700;color:#b45309;margin-top:3px}.hdr .meta{font-size:9.5px;line-height:1.9;text-align:left;direction:ltr}' +
    '.banner{border-radius:6px;padding:6px 9px;font-size:9.5px;margin:0 0 8px;line-height:1.7}.banner.red{background:#fef2f2;border:1px solid #fecaca;color:#991b1b}.banner.amber{background:#fffbeb;border:1px solid #fde68a;color:#92400e}.banner.grey{background:#f8fafc;border:1px solid #e2e8f0;color:#475569}' +
    '.kpi{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px}' +
    '.kpi .cell{border:1px solid #e5e7eb;border-radius:6px;padding:6px 8px;background:#fcfcfc;font-size:10px}' +
    '.kpi .cell>span{display:block;color:#64748b;font-size:8.5px;margin-bottom:3px}' +
    '.blk{margin:0 0 12px;page-break-inside:auto}.blk h2{font-size:12.5px;margin:12px 0 6px;padding:4px 8px;background:#fdf1e7;border-right:3px solid #ef941a;border-radius:4px}' +
    '.blk h2 .sn{display:inline-block;min-width:16px;color:#b45309}' +
    '.blk h3{font-size:10.5px;margin:8px 0 4px;color:#b45309}' +
    'table{width:100%;border-collapse:collapse;font-size:9.5px;margin-bottom:6px}th{background:#f79400;color:#fff;border:1px solid #d98700;padding:4px 5px;font-weight:700}' +
    'td{border:1px solid #9aa0a6;padding:4px 5px;text-align:center;vertical-align:top}td.lft{text-align:right}td.num{text-align:left;direction:ltr}td.nowrap{white-space:nowrap}' +
    'tbody tr:nth-child(even) td{background:#fcfcfc}tr.sub td{background:#fdf6ee;font-weight:700}tr.tot td{background:#fde8d3;font-weight:800;font-size:10px}' +
    'table.kv th{background:#f1f5f9;color:#334155;text-align:right;width:32%;font-weight:700;border:1px solid #cbd5e1}table.kv td{border:1px solid #cbd5e1;text-align:right;direction:rtl}' +
    '.empty{color:#94a3b8;font-size:9.5px;padding:5px 8px;border:1px dashed #cbd5e1;border-radius:5px;margin-bottom:6px}' +
    '.gated{color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 9px;font-size:9.5px}' +
    '.note{font-size:9px;color:#475569;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:5px;padding:5px 8px;margin:4px 0 8px;line-height:1.8}.note.warn{background:#fffbeb;border-color:#fcd34d;color:#92400e}' +
    '.dash{color:#94a3b8}.warn{color:#b45309;font-weight:700}' +
    '.terms{font-size:9.5px;line-height:1.8}.terms ol{margin:3px 0;padding-right:18px}' +
    '.sig{display:flex;gap:10px;margin-top:16px}.sig .sg{flex:1;text-align:center;font-size:9.5px;color:#334155}.sig .ln{border-top:1px solid #94a3b8;margin-top:44px;margin-bottom:4px}.sig .sm{font-size:8.5px;color:#94a3b8}' +
    '.ftr{position:fixed;bottom:0;left:0;right:0;text-align:center;font-size:8.5px;color:#b45309;border-top:1px solid #f0d9b8;padding-top:2px;background:#fff}' +
    '.pgbrk{page-break-after:always}';

  function htmlOf(d, opts) {
    opts = opts || {};
    var fullTl = !!opts.fullTimeline;
    var body = '';
    body += '<div class="hdr"><img src="' + esc((window.SELLER_INFO && SELLER_INFO.logo) || '/assets/images/ptf-logo.png') + '">' +
      '<div class="ttl"><div class="co">Pishro Tajhiz Fartak</div><div class="doc">CASE STATUS REPORT — فرم وضعیت پرونده</div></div>' +
      '<div class="meta"><b>Case:</b> ' + esc(d.caseNo) + '<br><b>Printed:</b> ' + esc(d.generatedAt) + '<br><b>By:</b> ' + esc(d.generatedBy) + '</div></div>';
    body += flagsHtml(d);
    body += sec('۰', 'خلاصهٔ وضعیت', summaryHtml(d));
    body += '<div class="pgbrk"></div>';
    body += sec('۱', 'هویت پرونده', kv([
      ['شمارهٔ پرونده', '<b dir="ltr">' + esc(d.caseNo) + '</b>'],
      ['شمارهٔ درخواست', orDash(esc(d.inqNo))],
      ['پیش‌فاکتور برنده', orDash(d.wonOffer ? '<b dir="ltr">' + esc(d.wonOffer) + '</b>' : '')],
      ['همهٔ پیش‌فاکتورها', d.offerNos.length ? esc(d.offerNos.join('، ')) : '<span class="dash">—</span>'],
      ['مشتری / کارفرما', esc(d.buyerCo || '—')],
      ['وضعیت', esc(d.stateLabel) + (d.stage ? ' — مرحله ' + faN(d.stage) + ' از ۱۲ ' + (d.stageLabel ? '(' + esc(d.stageLabel) + ')' : '') : '')],
      ['تاریخ ایجاد پرونده', orDash(esc(d.createdAt))],
      ['تاریخ ابلاغ سفارش', orDash(esc(d.wonAt))],
      d.flags.archived ? ['تاریخ مختومه‌شدن', orDash(esc(d.closedAt))] : '',
      d.flags.archived ? ['نوع بستن', d.closeKind === 'lost' ? 'مختومه بدون فاکتور (زیان/لغو)' : 'مختومه — تسویه کامل'] : '',
      d.flags.archived && d.closeWhy ? ['دلیل بستن', esc(d.closeWhy)] : ''
    ]));
    body += sec('۲', 'پیش‌فاکتور / سند ابلاغ سفارش', proformaHtml(d));
    body += sec('۳', 'تامین، قیمت خرید و فاکتور خرید', supplyHtml(d));
    body += sec('۴', 'سایر هزینه‌ها', costsHtml(d));
    body += sec('۵', 'ارسال، تحویل و کیفیت', (function () {
      var extra = kv([
        ['تحویل تعهدی', orDash(esc(d.delivery.dueISO))],
        ['تاریخ تحویل واقعی', d.delivery.delivered ? esc(d.delivery.delivered.dateISO || d.delivery.delivered.t || '—') : '<span class="dash">ثبت نشده</span>'],
        ['درصد پیشرفت تحویل', faN(d.delivery.pct) + '٪']
      ]);
      return extra + deliveryHtml(d);
    })());
    body += sec('۶', 'فاکتور فروش و وصولی (مطالبات)', financeHtml(d));
    body += sec('۷', 'سود و زیان پرونده', profitHtml(d));
    body += sec('۸', 'اسناد و مکاتبات', docsHtml(d));
    body += sec('۹', 'تاریخچهٔ رویدادها', timelineHtml(d, fullTl));
    body += signaturesHtml();
    var ftr = '<div class="ftr">' + esc((window.SELLER_INFO && SELLER_INFO.company) || 'پیشرو تجهیز فرتاک') + ' — ' + esc((window.SELLER_INFO && SELLER_INFO.address) || '') + ' | سند داخلی — محرمانه | تولیدشده از سامانه CRM</div>';
    var title = (typeof window.ptfPdfFileName === 'function') ? window.ptfPdfFileName(['CASE-STATUS', d.caseNo, d.buyerCo]) : ('CASE-STATUS-' + d.caseNo);
    return '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + CSS + '</style></head><body>' + ftr + body +
      '<script>setTimeout(function(){try{window.focus();window.print()}catch(e){}},500)<\/script></body></html>';
  }

  /* ---------- تعیین نرخ ارز «در زمان ساخت فرم» ----------
     قاعدهٔ کارفرما (۱۴۰۵/۱۰/۱۰):
       • پیش‌فاکتور با نرخ آزاد  → نرخ آزاد همان لحظه (api/fx-rates.php / کش زندهٔ سامانه)
       • پیش‌فاکتور با نرخ توافقی → نرخ توافقی مرکز مبادله (ice.ir) از مسیر api/ice-rate.php
       • اگر آیس در دسترس نبود → نرخ روز از کاربر پرسیده می‌شود و بعد فرم ساخته می‌شود
     هیچ نرخی بی‌برچسب استفاده نمی‌شود: منبع و زمان نرخ در خود سند چاپ می‌شود. */
  function fxApiUrl(path, force) {
    var base = 'api/';
    try {
      if (location && /\/crm\//.test(location.pathname)) base = '../api/';
    } catch (e) { }
    return base + path + (force ? (path.indexOf('?') > -1 ? '&' : '?') + 'force=1' : '');
  }
  function getJson(url, ms) {
    if (typeof Promise !== 'function' || typeof fetch !== 'function') return Promise.resolve(null);
    return new Promise(function (resolve) {
      var done = false;
      var timer = null;
      var finish = function (v) {
        if (done) return;
        done = true;
        if (timer && typeof clearTimeout === 'function') { try { clearTimeout(timer); } catch (e0) { } }
        resolve(v);
      };
      try {
        if (typeof setTimeout === 'function') timer = setTimeout(function () { finish(null); }, ms || 7000);
      } catch (e1) { timer = null; }
      try {
        fetch(url, { credentials: 'same-origin' })
          .then(function (r) { return r.json(); })
          .then(function (j) { finish(j); })
          .catch(function () { finish(null); });
      } catch (e2) { finish(null); }
    });
  }
  function freeRateFor(cur, R) {
    R = R || {};
    var c = curOf(cur);
    if (c === 'USD') return pxNum(R.usd_free) || 0;
    if (c === 'EUR') return pxNum(R.eur_free) || 0;
    if (c === 'CNY') return pxNum(R.cny_free) || pxNum(R.cny_hav) || 0;
    if (c === 'AED' && pxNum(R.usd_free) > 0) return 0; /* درهم در منبع آزاد نیست */
    return pxNum(R[c.toLowerCase() + '_free']) || 0;
  }
  function iceRateFor(cur, R) {
    R = R || {};
    var c = curOf(cur);
    return pxNum(R[c]) || pxNum(R[c.toUpperCase()]) || pxNum(R[c.toLowerCase()]) || 0;
  }
  function askUserRate(cur, want) {
    var lb = want === 'free' ? 'نرخ آزاد' : 'نرخ توافقی (آیس)';
    var msg = 'نرخ ' + lb + ' ' + curOf(cur) + ' در تاریخ ' + (todayFa() || 'امروز') + ' (ریال) را وارد کنید:\n' +
      (want === 'free' ? 'منبع آزاد در دسترس نبود؛ نرخ بازار آزاد روز را وارد کنید.' : 'سامانهٔ ice.ir در دسترس نبود؛ نرخ توافقی همین روز را از ice.ir وارد کنید.');
    var raw = null;
    try { raw = (typeof prompt === 'function') ? prompt(msg, '') : null; } catch (e) { raw = null; }
    if (raw === null || raw === undefined || S(raw).trim() === '') return 0;
    var n = pxNum(raw);
    return (n !== null && n > 0) ? n : 0;
  }
  /* needs: [{cur, want:'free'|'ice'}] → cb(fxTable|null, meta)
     اگر نرخ‌ها از قبل در حافظهٔ سامانه باشند، کامل سنکرون کار می‌کند (بدون انتظار). */
  window.sfCaseStatusFxResolve = function (needs, cb) {
    cb = cb || function () { };
    var list = (needs || []).filter(function (n) { return n && curOf(n.cur) !== 'IRR'; });
    if (!list.length) { cb({}, { free: null, ice: null, asked: [], missing: [] }); return; }

    var wantFree = {}, wantIce = {};
    list.forEach(function (n) {
      var c = curOf(n.cur);
      if (n.want === 'free') wantFree[c] = true; else wantIce[c] = true;
    });
    var freeKeys = Object.keys(wantFree), iceKeys = Object.keys(wantIce);

    function cachedFree() {
      var live = null;
      try { live = window._ptfFxLive; } catch (e) { live = null; }
      if (live && live.ok && live.rates) return live;
      try {
        var raw = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('ptf_fx_live_cache') : null;
        if (raw) { var j = JSON.parse(raw); if (j && j.ok && j.rates) return j; }
      } catch (e2) { }
      return null;
    }
    function cachedIce() {
      try { var ice = window._ptfIceLive; return (ice && ice.ok && ice.rates) ? ice : null; } catch (e) { return null; }
    }

    function finish(free, ice, fetchedFree, fetchedIce) {
      var fxTable = {}, meta = { free: null, ice: null, asked: [], missing: [] };
      meta.free = free ? { t: free.t || '', src: free.src_market || free.src || 'fx-rates.php', stale: free.cache === 'stale' ? (free.staleMin || 0) : 0, fetched: !!fetchedFree } : null;
      meta.ice = ice ? { t: ice.t || '', src: ice.src || 'ice.ir', fetched: !!fetchedIce } : null;
      freeKeys.forEach(function (c) {
        var r = free ? freeRateFor(c, free.rates) : 0;
        if (r > 0) fxTable[c] = { rate: r, basis: 'free', label: 'نرخ آزاد روز', src: meta.free.src, t: meta.free.t, want: 'free' };
      });
      iceKeys.forEach(function (c) {
        var r = ice ? iceRateFor(c, ice.rates) : 0;
        if (r > 0) fxTable[c] = { rate: r, basis: 'ice', label: 'نرخ توافقی (آیس)', src: meta.ice.src, t: meta.ice.t, want: 'ice' };
      });
      var missing = [];
      list.forEach(function (n) {
        var c = curOf(n.cur);
        if (fxTable[c]) return;
        var r = askUserRate(c, n.want);
        if (r > 0) {
          fxTable[c] = { rate: r, basis: 'user', label: 'نرخ ورودی کاربر (' + (n.want === 'free' ? 'آزاد' : 'آیس') + ')', src: 'کاربر', t: nowFa(), want: n.want };
          meta.asked.push({ cur: c, rate: r });
        } else {
          missing.push({ cur: c, want: n.want });
        }
      });
      meta.missing = missing;
      cb(missing.length ? null : fxTable, meta);
    }

    var free = freeKeys.length ? cachedFree() : null;
    var ice = iceKeys.length ? cachedIce() : null;
    var needFree = freeKeys.length && !free;
    var needIce = iceKeys.length && !ice;

    /* مسیر سنکرون: همهٔ نرخ‌های لازم از قبل در حافظهٔ سامانه هستند */
    if (!needFree && !needIce) { finish(free, ice, false, false); return; }

    if (typeof Promise !== 'function') { finish(free, ice, false, false); return; }
    var pFree = needFree ? getJson(fxApiUrl('fx-rates.php?action=rates'), 7000) : Promise.resolve(free);
    var pIce = needIce ? getJson(fxApiUrl('ice-rate.php?action=rates'), 9000) : Promise.resolve(ice);
    Promise.all([pFree, pIce]).then(function (res) {
      var f = res[0], i = res[1];
      if (f && f.ok && f.rates) { try { window._ptfFxLive = f; } catch (e3) { } }
      if (i && i.ok && i.rates) { try { window._ptfIceLive = i; } catch (e4) { } }
      finish((f && f.ok ? f : null) || free, (i && i.ok ? i : null) || ice, !!needFree, !!needIce);
    }).catch(function () {
      finish(free, ice, false, false);
    });
  };

  /* ---------- API عمومی ---------- */
  window.sfCaseStatusData = dataOf;

  window.sfCaseStatusPrint = function (ref, opts) {
    opts = opts || {};
    var d = dataOf(ref, opts);
    if (!d) { alert('⛔ پرونده یافت نشد — صفحه را همگام‌سازی کنید و دوباره تلاش کنید.'); return null; }
    /* نرخ ارز باید «در زمان ساخت فرم» تعیین شود؛ تا وقتی نرخ آزاد/آیس/کاربر
       مشخص نشده، فرم ساخته نمی‌شود (تصمیم کارفرما ۱۴۰۵/۱۰/۱۰). */
    if (d.fxNeeds && d.fxNeeds.length && !opts.fxResolved) {
      try { if (typeof window.ptfCaseStatusToast === 'function') window.ptfCaseStatusToast('⏳ تعیین نرخ ارز فرم (آزاد / آیس)…', 'info'); } catch (e0) { }
      /* پنجرهٔ چاپ همین‌جا (در ژست کاربر) باز می‌شود تا مسدودکنندهٔ پاپ‌آپ آن را
         نگیرد؛ محتوا پس از تعیین نرخ نوشته می‌شود. */
      var wWait = null;
      try { wWait = window.open('', '_blank'); } catch (e1) { wWait = null; }
      if (wWait && wWait.document) {
        try {
          wWait.document.write('<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><title>در حال ساخت فرم…</title></head>' +
            '<body style="font-family:Tahoma,sans-serif;padding:32px;color:#123">⏳ در حال تعیین نرخ ارز (آزاد / آیس) و ساخت فرم وضعیت پرونده…</body></html>');
          wWait.document.close();
        } catch (e2) { }
      }
      var resolveFn = window.sfCaseStatusFxResolve;
      if (typeof resolveFn !== 'function') {
        try { if (wWait) wWait.close(); } catch (eX) { }
        alert('⛔ تعیین نرخ ارز در این نسخهٔ صفحه بارگذاری نشده است؛ صفحه را با Ctrl+F5 تازه کنید.');
        return d;
      }
      try {
        resolveFn.call(window, d.fxNeeds, function (fxTable, meta) {
        if (!fxTable) {
          try { if (wWait) wWait.close(); } catch (e3) { }
          var miss = (meta && meta.missing || []).map(function (m) { return m.cur; }).join('، ');
          alert('⛔ نرخ ارز فرم مشخص نشد' + (miss ? ' (' + miss + ')' : '') + '.\nبرای ارز توافقی، نرخ روز را از ice.ir وارد کنید؛ بدون نرخ، فرم ساخته نمی‌شود.');
          return;
        }
        window.sfCaseStatusPrint(ref, { fx: fxTable, fxMeta: meta, fxResolved: true, fullTimeline: opts.fullTimeline, _w: wWait });
        });
      } catch (eR) {
        try { if (wWait) wWait.close(); } catch (eC) { }
        alert('⛔ خطا در تعیین نرخ ارز: ' + (eR && eR.message ? eR.message : eR));
      }
      return d;
    }
    var w = opts._w || null;
    if (!w) { try { w = window.open('', '_blank'); } catch (e) { w = null; } }
    if (!w || !w.document) { alert('⛔ پنجرهٔ چاپ باز نشد. مسدودکنندهٔ پاپ‌آپ مرورگر را برای این سایت اجازه دهید.'); return null; }
    try { w.document.open(); } catch (eW) { }
    w.document.write(htmlOf(d, opts));
    w.document.close();
    try { if (typeof audit === 'function') audit('پرونده‌ها', '🖨 چاپ فرم وضعیت پرونده' + (d.flags.archived ? ' (بایگانی)' : ''), d.caseNo); } catch (e2) { }
    return d;
  };

  /* نسخهٔ متنی/HTML سند برای پیش‌نمایش در مودال (بدون چاپ) */
  window.sfCaseStatusPreview = function (ref, opts) {
    opts = opts || {};
    var d = dataOf(ref, opts);
    if (!d) return;
    if (d.fxNeeds && d.fxNeeds.length) {
      window.ptfCaseStatusToast('⏳ تعیین نرخ ارز فرم (آزاد / آیس)…', 'info');
      window.sfCaseStatusFxResolve(d.fxNeeds, function (fxTable, meta) {
        if (!fxTable) {
          var miss = (meta && meta.missing || []).map(function (m) { return m.cur; }).join('، ');
          alert('⛔ نرخ ارز فرم مشخص نشد' + (miss ? ' (' + miss + ')' : '') + '.');
          return;
        }
        window.sfCaseStatusPreview(ref, { fx: fxTable, fxMeta: meta, fxResolved: true });
      });
      return;
    }
    var html = '<div class="md-b" style="display:grid;z-index:3100" onclick="if(event.target===this)this.remove()">' +
      '<div class="md" style="max-width:920px;max-height:93vh;overflow:auto">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
      '<h3 style="margin:0">🖨 فرم وضعیت پرونده — ' + esc(d.caseNo) + '</h3>' +
      '<div><button class="bt" onclick="sfCaseStatusPrint(\'' + ptfArg(d.caseNo) + '\')">🖨 چاپ / ذخیره PDF</button> ' +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">بستن</button></div></div>' +
      '<div style="margin-top:8px">' + flagsHtml(d) + sec('۰', 'خلاصهٔ وضعیت', summaryHtml(d)) + '</div>' +
      '<div style="font-size:11px;color:#64748b;margin-top:10px">برای دیدن جزئیات کامل، «چاپ / ذخیره PDF» را بزنید.</div>' +
      '</div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
  };

  /* ---------- گیت «حذف قطعی»: سند وضعیت باید پیش از پاک‌سازی گرفته شود ---------- */
  window.ptfCaseStatusPurgeGateHtml = function (projectNo) {
    return '<div style="background:#eff6ff;border:2px solid #93c5fd;border-radius:12px;padding:10px;margin-top:10px;color:#1e3a8a">' +
      '<b>🖨 گام ۰ — سند وضعیت پرونده</b><br>' +
      '<div style="font-size:11.5px;line-height:1.9;margin:4px 0">پیش از حذف قطعی، سند وضعیت پرونده را بگیرید و به‌صورت PDF ذخیره کنید؛ پس از حذف، فایل‌ها و بخشی از دادهٔ متصل قابل بازیابی نیستند.' +
      ' <button class="bt bt-o" style="font-size:11.5px;padding:3px 10px" onclick="sfCaseStatusPrint(\'' + ptfArg(projectNo) + '\')">🖨 چاپ / ذخیره PDF وضعیت</button></div>' +
      '<label style="display:block;padding:4px"><input type="checkbox" id="arcPurgeStatus"> سند وضعیت پرونده را گرفتم/ذخیره کردم (یا این پرونده داده آزمایشی است و نیازی به سند ندارد).</label>' +
      '</div>';
  };
  function ptfArg(v) {
    try { if (typeof window.ptfOnClickArg === 'function') return window.ptfOnClickArg(v); } catch (e) { }
    return S(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }
  window.ptfCaseStatusPurgeGateOk = function () {
    var el = document.getElementById('arcPurgeStatus');
    return !!(el && el.checked);
  };

  /* توست/هشدار یکنواخت */
  window.ptfCaseStatusToast = function (msg, kind) {
    try { if (typeof ptfToast === 'function') ptfToast(msg, kind || 'ok'); else alert(msg); } catch (e) { alert(msg); }
  };
})();
