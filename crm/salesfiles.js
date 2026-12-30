/* =====================================================================
   PTF CRM — salesfiles.js — v13.2 — US-322 (بازطراحی نقش پرونده‌های فروش — دستور کارفرما)
   - با ثبت هر پیشنهاد (TO/CO/TC) رکوردی با همان شماره درخواست خودکار ساخته می‌شود
   - کلیک روی رکورد = منوی کشویی همه اسناد منضم (پیشنهادها با آخرین رویژن،
     نامه‌ها، فاکتورها، اسناد متفرقه) + افزودن سند از بیرون
   - مختومه بدون فاکتور: تایید کاربر ← پیشنهاد دانلود اسناد ← حذف اسناد متفرقه
     از فضای ابری ← انتقال رکورد آماری به «بایگانی» (نام جدید پرونده‌های پروژه)
   - مختومه با فاکتور ثبت‌شده: پایان پروژه و تسویه کامل ← انتقال کل پرونده با ضمایم به بایگانی
   ===================================================================== */
(function () {
  'use strict';

  var K = 'ptf_crm_deals';

  function sfAll() { return getData(K); }
  function sfSave(list, opts) {
    /* v34.38.14 (ARCHIVE-ATOMIC): opts اختیاری برای ذخیره‌های هدفمند (prevArr صریح /
       allowBulkDelete) — مسیر پیش‌فرض بدون opts عیناً همان خط تاریخی است. */
    if (opts) {
      var o = { reason: 'w2' };
      for (var ok in opts) o[ok] = opts[ok];
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection(K, list, o);
      else setData(K, list);
      return;
    }
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection(K, list, { reason: 'w2' });
    else setData(K, list);
  }

  /* v34.38.14 (CASE-UNIQUENESS — ریشه‌یابی «پرونده بایگانی‌شده بعد از رفرش در پرونده‌های
     فروش هم بود»): حذف هدفمند یک پرونده از فهرست فروش با پایهٔ صریح (prevArr) تا
     دیفِ روتر دقیقاً همان یک حذف باشد. پیش از این وقتی پرونده‌ای که بایگانی می‌شد
     «آخرین» پروندهٔ باز بود، ته‌شدن کالکشن به‌عنوان امضای «خواندن کهنه/حذف انبوه»
     تلقی می‌شد و حذف عمدی کاربر به legacy تنزل می‌یافت — فرمان entity_delete هرگز
     به سرور نمی‌رسید و نسخهٔ سرور در pull/merge بعدی پرونده را زنده می‌کرد
     (هم‌زمان هم در بایگانی هم در فروش!). این تابع همیشه همان یک حذف عمدی را می‌فرستد. */
  function sfRemoveDeal(r, reason) {
    if (!r || !r.cd) return;
    var before = sfAll().slice();
    var after = sfAll().filter(function (x) { return !(x && String(x.cd) === String(r.cd)); });
    sfSave(after, { reason: reason || 'sf-archive', prevArr: before, allowBulkDelete: true });
  }

  /* v14.8: دلایل استاندارد باخت — به جای متن آزاد */
  window.SF_LOST_REASONS = [
    { id: 'price', lb: 'قیمت' },
    { id: 'delivery', lb: 'زمان تحویل' },
    { id: 'brand', lb: 'برند' },
    { id: 'cancel', lb: 'انصراف مشتری' },
    { id: 'other', lb: 'سایر' }
  ];

  /* v14.8: وضعیت تاریخ تحویل تعهدی — قرمز=گذشته/امروز، نارنجی=تا ۳ روز آینده */
  window.ptfSfDueState = function (r) {
    if (!r || !r.dueISO || r.st === 'archived') return null;
    /* v34.38.6 (DEAL-DUE-SETTLED — گزارش کارفرما: «پروندهٔ تسویه‌شده هشدار تحویل
       تعهدی دارد»): تسویه‌شده/مختومه (مرحلهٔ ۱۱) یعنی تحویل قطعاً انجام شده است؛
       هشدار «نزدیک/گذشته شدن تحویل» برایش بی‌معناست. پیش از این فقط st==='archived'
       استثنا بود و پروندهٔ تسویه‌شدهٔ هنوز-بایگانی‌نشده (رکوردش هنوز در ptf_crm_deals)
       همچنان هشدار می‌گرفت. */
    try { if (typeof sfStageOf === 'function' && sfStageOf(r) >= 11) return null; } catch (e) {}
    var today = new Date().toISOString().slice(0, 10);
    if (r.dueISO <= today) return 'red';
    var diff = Math.round((new Date(r.dueISO) - new Date(today)) / 86400000);
    return diff <= 3 ? 'orange' : null;
  };

  /* ---------- ساخت/به‌روزرسانی خودکار رکورد از پیشنهاد ---------- */
  window.ptfSF_ensure = function (inqNo, buyerCo) {
    if (!inqNo) return null;
    var list = sfAll();
    var r = list.filter(function (x) { return x.inqNo === inqNo; })[0];
    if (!r) {
      r = { cd: genCode('DEAL'), inqNo: inqNo, buyerCo: buyerCo || '', docs: [], st: 'open', t: faDateTime(), by: curSession().name };
      list.unshift(r);
      sfSave(list);
      try { audit('پرونده‌های فروش', 'ایجاد خودکار پرونده فروش برای درخواست ' + inqNo, r.cd); } catch (e) {}
    } else if (buyerCo && !r.buyerCo) { r.buyerCo = buyerCo; sfSave(list); }
    return r;
  };

  /* v16.8 (US-404 فاز ۱ — مصوب کارفرما): ثبت پیشنهاد دیگر پرونده نمی‌سازد.
     «پرونده فروش = ابلاغ سفارش (CO برنده)» — تنها نقطه ساخت: autoCreateProjectFromCO (ptfSF_ensure).
     قبل از برد، درخواست در تب «🎯 فرصت‌های فعال» (oppo.js) رهگیری می‌شود.
     hook حفظ شد فقط برای به‌روزرسانی buyerCo رکورد موجود (بدون ساخت). */
  window.ptfSalesFileOfferAfterServerCommit = function (saved) {
    try {
      if (!saved || !saved.inqNo || !saved.buyerCo) return false;
      var list = sfAll();
      var r = list.filter(function (x) { return x.inqNo === saved.inqNo; })[0];
      if (r && !r.buyerCo) { r.buyerCo = saved.buyerCo; sfSave(list); return true; }
    } catch (e) {}
    return false;
  };
  function hookOfferSave() {
    if (window._sfOfferHooked || typeof window.offerSave !== 'function') return false;
    window._sfOfferHooked = true;
    var _os = window.offerSave;
    window.offerSave = function () {
      /* نتیجه باید تا orchestrator حفظ شود؛ اثر پرونده فقط post-ACK اجرا می‌شود. */
      return _os.apply(this, arguments);
    };
    return true;
  }
  var htr = 0;
  var ht = setInterval(function () { htr++; if (hookOfferSave() || htr > 50) clearInterval(ht); }, 400);

  /* ---------- جمع‌آوری زنده اسناد منضم یک درخواست ---------- */
  window.ptfSalesFileOffers = function (r) {
    if (!r) return [];
    var all = getData('ptf_crm_offers'), out = [], seen = {};
    function add(o) { if (!o || !o.no || seen[o.no]) return; seen[o.no] = true; out.push(o); }
    /* BUG-ARCHIVE (۱۴۰۵/۰۸/۱۰): پیش از این فقط wonOffer + offers با st==='won' برمی‌گشت
       و سایر اسناد پرونده (پیشنهاد اصلی، متمم‌ها، پیشنهادهای غیربرندهٔ همان درخواست) از
       نمایش حذف می‌شدند → در بایگانی فقط «سند متمم» دیده می‌شد. حالا همهٔ پیشنهادهای
       همان درخواست + زنجیرهٔ (altOf/srcToNo/coNo) + wonOffer برگردانده می‌شوند تا
       فاکتورها/نامه‌های مرتبط هم در بایگانی دیده شوند. */
    if (r.wonOffer) add(all.filter(function (o) { return o.no === r.wonOffer; })[0]);
    all.filter(function (o) {
      return o.inqNo === r.inqNo;
    }).forEach(add);
    /* زنجیرهٔ پیشنهادها دوطرفه است. متمم ممکن است offer برندهٔ پرونده باشد و
       فقط با altOf/srcToNo به پیشنهاد اصلی وصل شده باشد؛ در این حالت شرط یک‌طرفهٔ
       قبلی، چون «پیشنهاد اصلی» به متمم اشاره نمی‌کرد، آن را پیدا نمی‌کرد. */
    var grew = true;
    while (grew) {
      grew = false;
      all.forEach(function (o) {
        if (seen[o.no]) return;
        var linkedToKnown = (o.altOf && seen[o.altOf]) || (o.srcToNo && seen[o.srcToNo]) || (o.coNo && seen[o.coNo]);
        var knownLinksBack = out.some(function (known) {
          return known && (known.altOf === o.no || known.srcToNo === o.no || known.coNo === o.no);
        });
        if (linkedToKnown || knownLinksBack) { add(o); grew = true; }
      });
    }
    return out;
  };
  function sfDocsOf(r) {
    var out = { offers: [], letters: [], invoices: [], misc: [], supply: [] };
    var offers = typeof window.ptfSalesFileOffers === 'function' ? window.ptfSalesFileOffers(r) : getData('ptf_crm_offers').filter(function (o) { return o.inqNo === r.inqNo; });
    out.offers = offers; // نمایش زنده = همیشه آخرین رویژن (o.rev)
    out.letters = getData('ptf_crm_letters').filter(function (l) {
      return l.prjNo === 'SF:' + r.inqNo || l.inqNo === r.inqNo;
    });
    var offNos = offers.map(function (o) { return o.no; });
    out.invoices = getData('ptf_crm_invoices').filter(function (i) { return offNos.indexOf(i.offerNo) > -1 && i.status !== 'void' && i.st !== 'void' && i.status !== 'superseded' && i.void !== true; });
    /* فایل‌هایی که در بخش تخصصی فاکتور/حمل/QC/هزینه مدیریت می‌شوند دوباره به‌عنوان
       «متفرقه» ظاهر نمی‌شوند؛ این کار مانع دورزدن قفل سند رسمی یا metadata مبدا است. */
    var ownedKeys = {};
    out.invoices.forEach(function (i) { (i.files || []).forEach(function (f) { if (f && f.key) ownedKeys[f.key] = true; }); });
    ['shipEvents', 'qcEvents', 'costEvents'].forEach(function (ek) { (r[ek] || []).forEach(function (ev) { (ev.files || []).forEach(function (f) { if (f && f.key) ownedKeys[f.key] = true; }); }); });
    out.misc = (r.docs || []).filter(function (doc) { return !doc.key || !ownedKeys[doc.key]; });
    /* v17.1 (US-404 فاز ۲ — تکمیل اسناد چهارگانه): استعلام‌های تامین مرتبط (rfqsmart)
       با هر دو شناسه درخواست (کد سیستمی + شماره کارفرما — US-386) */
    try {
      var aliases = [r.inqNo];
      var rfq = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === r.inqNo || x.inqNo === r.inqNo; })[0];
      if (rfq) { if (aliases.indexOf(rfq.cd) < 0) aliases.push(rfq.cd); if (rfq.inqNo && aliases.indexOf(rfq.inqNo) < 0) aliases.push(rfq.inqNo); }
      out.supply = getData('ptf_crm_rfqsmart').filter(function (q) { return q.srcRfq && aliases.indexOf(q.srcRfq) > -1; });
    } catch (eS) { out.supply = []; }
    return out;
  }
  function sfHasInvoice(r) { return sfDocsOf(r).invoices.length > 0; }
  // ARENA-2026-08-17 / گام ۲: دسترسی به دیالوگ صدور فاکتور غیررسمی (تک + تجمیعی)
  // مسیریابی فرایندی و چکید دسترسی به سایر پیشنهادهای متصل به پرونده
  window.sfUnofficialInvoiceNew = function (dealCd) {
    if (typeof window.unofficialInvoiceBuilderOpen !== 'function') {
      if (typeof alert === 'function') alert('⛔ ماژول صدور فاکتور غیررسمی بارگذاری نشده است (crm/unofficial-invoice.js).');
      return;
    }
    // گارد نقش: فقط senior یا accountant
    var _role = (typeof curRole === 'function') ? curRole() : '';
    var _isSnr = (typeof isSenior === 'function') && isSenior();
    if (!_isSnr && _role !== 'accountant') {
      if (typeof alert === 'function') alert('⛔ صدور صورتحساب غیررسمی فقط برای مدیران ارشد یا حسابدار مجاز است');
      return;
    }
    window.unofficialInvoiceBuilderOpen(dealCd);
  };


  /* v34.5.4: نمایش سود/حاشیه پرونده فروش حذف شد.
     عدد قبلی گمراه‌کننده بود (خرید لینک‌نشده = سود متورم). موتور سال مالی دست نخورده می‌ماند. */

  /* ===== v19.1: اسناد قطعی برد — snapshot تغییرناپذیر پیشنهاد مالی برنده + آخرین فنی مرتبط.
     ساخت اصلی: لحظه برد در autoCreateProjectFromCO (offers.js). این تابع مهاجرت نرم پرونده‌های
     قدیمی برد‌شده (قبل از v19.1) است: یک‌بار از پیشنهاد زنده snapshot می‌سازد. ===== */
  /* فنی مرتبط فقط با لینک صریح — نه «هر TO با همان inqNo» (نشت بین پرونده‌های هم‌استعلام). */
  window.ptfAwardRelatedTo = function (offer, all) {
    if (!offer) return null;
    all = all || getData('ptf_crm_offers') || [];
    if (offer.srcToNo) {
      var bySrc = all.filter(function (x) { return x && x.no === offer.srcToNo; })[0];
      if (bySrc) return bySrc;
    }
    return all.filter(function (x) { return x && x.kind === 'TO' && x.coNo === offer.no; })
      .sort(function (a, b) { return (b.rev || 0) - (a.rev || 0); })[0] || null;
  };
  window.ptfAwardDocsDisplay = function (r, docs) {
    docs = docs || (r && r.awardDocs) || [];
    var won = r && r.wonOffer ? String(r.wonOffer) : '';
    var offer = null;
    try { offer = (getData('ptf_crm_offers') || []).filter(function (x) { return x && x.no === won; })[0]; } catch (e) {}
    var toNo = offer && offer.srcToNo ? String(offer.srcToNo) : '';
    return docs.filter(function (d) {
      if (!d) return false;
      var no = String(d.no || d.offerNo || '');
      if (d.role === 'technical' || d.kind === 'TO') {
        if (toNo && no === toNo) return true;
        if (offer && d.snap && d.snap.coNo === offer.no) return true;
        return no && offer && (d.snap && d.snap.coNo === won);
      }
      if (!won) return true;
      return no === won || d.kind === 'won_snapshot';
    });
  };
  window.sfAwardEnsure = function (r) {
    if (!r || !r.wonOffer) return (r && r.awardDocs) || [];
    var existing = r.awardDocs || [];
    var hasCommercialSnap = existing.some(function (d) {
      return d && d.snap && (d.role === 'commercial' || d.kind === 'CO' || d.kind === 'TC' || d.kind === 'won_snapshot');
    });
    if (existing.length && hasCommercialSnap) return window.ptfAwardDocsDisplay(r, existing);
    try {
      var all = getData('ptf_crm_offers');
      var o = all.filter(function (x) { return x.no === r.wonOffer; })[0];
      if (!o) return window.ptfAwardDocsDisplay(r, existing);
      var docs = existing.filter(function (d) { return d && d.role === 'technical'; });
      docs.unshift({ kind: o.kind, no: o.no, rev: o.rev || 0, role: 'commercial', t: faDateTime(), by: curSession().name, migrated: true, snap: JSON.parse(JSON.stringify(o)) });
      var to = typeof window.ptfAwardRelatedTo === 'function' ? window.ptfAwardRelatedTo(o, all) : null;
      if (to && !docs.some(function (d) { return d && d.no === to.no; })) {
        docs.push({ kind: 'TO', no: to.no, rev: to.rev || 0, role: 'technical', t: faDateTime(), by: curSession().name, migrated: true, snap: JSON.parse(JSON.stringify(to)) });
      }
      var list = sfAll();
      var rec = list.filter(function (x) { return x.cd === r.cd || (r._id && x._id === r._id); })[0];
      if (rec) {
        rec.awardDocs = docs; sfSave(list); r.awardDocs = docs;
        try { audit('پرونده‌های فروش', 'US-432 (مهاجرت نرم): snapshot اسناد قطعی برد پرونده ' + (r.inqNo || r.cd) + ' ساخته شد', r.cd); } catch (e2) {}
      }
      return window.ptfAwardDocsDisplay(r, docs);
    } catch (e) { return window.ptfAwardDocsDisplay(r, r.awardDocs || []); }
  };
  /* AC4: چاپ/PDF سند برد از snapshot — حتی اگر پیشنهاد بعدا از ماژول پیشنهادها حذف شده باشد */
  window.sfAwardPrint = function (cd, no) {
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    var ad = (r.awardDocs || []).filter(function (d) { return d.no === no; })[0];
    if (!ad || !ad.snap) { alert('سند قطعی برد یافت نشد'); return; }
    var snap = JSON.parse(JSON.stringify(ad.snap)); /* کپی — snapshot اصلی هرگز mutate نمی‌شود */
    if (typeof offerFormalPrintObj === 'function') offerFormalPrintObj(snap); /* v34.7.58: سند برد = خروجی رسمی بدون watermark */
    else if (typeof offerPrintObj === 'function') offerPrintObj(snap);
    else if (typeof offerPrint === 'function') offerPrint(no);
    try { audit('پرونده‌های فروش', 'چاپ/PDF سند قطعی برد ' + no + ' از پرونده ' + (r.inqNo || cd), cd); } catch (e) {}
  };

  /* ===== v20.7: QC داخل پرونده فقط برای نتایج/گزارش‌های صادره است.
     نوت بازرسی رسمی از docsx (Inspection Notice) صادر می‌شود و در آن نتیجه درج نمی‌شود. */
  window.SF_QC_TYPES = [
    { id: 'test', lb: '🧪 نتیجه آزمایش' },
    { id: 'report', lb: '📋 پیوست گزارش بازرسی صادره توسط بازرس' },
    { id: 'cert', lb: '📜 MTC / TPI / Release Note' }
  ];
  window.SF_QC_CONF = [
    { id: 'pending', lb: '⏳ در انتظار نتیجه' },
    { id: 'conform', lb: '✅ انطباق' },
    { id: 'nonconform', lb: '⛔ عدم انطباق' }
  ];
  /* هسته برنامه‌ای (قابل تست) — UI فقط wrapper است */
  window.sfQcCommit = function (cd, typeId, confId, desc) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    /* US-434: QC فقط در پروندهٔ ابلاغ‌شده/برنده مجاز است؛ guard در هسته نه فقط UI */
    if (!r || !r.wonOffer) return null;
    var tp = SF_QC_TYPES.filter(function (x) { return x.id === typeId; })[0] || SF_QC_TYPES[0];
    var cf = SF_QC_CONF.filter(function (x) { return x.id === confId; })[0] || SF_QC_CONF[0];
    var ev = { cd: genCode('QC'), type: tp.id, conf: cf.id, desc: (desc || '').trim(), t: faDateTime(), by: curSession().name, files: [] };
    r.qcEvents = r.qcEvents || []; r.qcEvents.unshift(ev);
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🔬 ' + tp.lb + ' — ' + cf.lb + (ev.desc ? ' — ' + ev.desc : '') });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'ثبت ' + tp.lb + ' (' + cf.lb + ') برای پرونده ' + (r.inqNo || cd), cd); } catch (e) {}
    if (cf.id === 'nonconform' && typeof notify === 'function') {
      try { notify({ toRoles: SENIOR_ROLES, title: '⛔ عدم انطباق کالا در پرونده ' + (r.inqNo || cd) + ' — بررسی فوری (ریسک زیان)', kind: 'qc_ncr', channels: ['cart'], link: { panel: 'deals' }, actionable: true, refCd: cd, dkey: 'qc-ncr-' + cd }); } catch (e3) {}
    }
    return ev;
  };
  window.sfQcUpdate = function (cd, eventCd, typeId, confId, desc) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    var ev = r && (r.qcEvents || []).filter(function (x) { return x.cd === eventCd; })[0];
    if (!r || !ev) return null;
    var tp = SF_QC_TYPES.filter(function (x) { return x.id === typeId; })[0] || SF_QC_TYPES[0];
    var cf = SF_QC_CONF.filter(function (x) { return x.id === confId; })[0] || SF_QC_CONF[0];
    var before = JSON.parse(JSON.stringify(ev));
    ev.type = tp.id; ev.conf = cf.id; ev.desc = (desc || '').trim(); ev.updatedAt = faDateTime(); ev.updatedBy = curSession().name;
    r.documentAudit = r.documentAudit || [];
    r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'edit', kind: 'qcEvent', ref: eventCd, before: before, after: JSON.parse(JSON.stringify(ev)) });
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '✏️ اصلاح رکورد QC ' + eventCd + ' — ' + tp.lb + ' / ' + cf.lb });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'اصلاح رکورد QC ' + eventCd + ' در پرونده ' + (r.inqNo || cd), cd); } catch (e) {}
    return ev;
  };

  window.sfQcDeleteCommit = function (cd, eventCd, reason) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    var idx = r ? (r.qcEvents || []).findIndex(function (x) { return x.cd === eventCd; }) : -1;
    if (!r || idx < 0) return null;
    var ev = r.qcEvents.splice(idx, 1)[0];
    r._qcTomb = r._qcTomb || {};
    r._qcTomb[eventCd] = new Date().toISOString();
    var keys = (ev.files || []).map(function (f) { return f.key; }).filter(Boolean);
    r._deletedFileKeys = r._deletedFileKeys || [];
    keys.forEach(function (k) { if (r._deletedFileKeys.indexOf(k) < 0) r._deletedFileKeys.push(k); });
    r.docs = (r.docs || []).filter(function (d) { return !d.key || keys.indexOf(d.key) < 0; });
    r.documentAudit = r.documentAudit || [];
    r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'delete', kind: 'qcEvent', ref: eventCd, reason: reason, before: JSON.parse(JSON.stringify(ev)) });
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🗑 حذف رکورد QC ' + eventCd + ' — دلیل: ' + reason });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'حذف کنترل‌شده رکورد QC ' + eventCd + ' — ' + reason, cd); } catch (e) {}
    if (typeof renderDeals === 'function') renderDeals();
    if (typeof ptfToast === 'function') ptfToast('رکورد QC حذف شد و سابقه حسابرسی حفظ شد.', 'warn');
    return ev;
  };

  window.sfQcDelete = function (cd, eventCd) {
    var reason = prompt('دلیل حذف رکورد QC را وارد کنید (الزامی):', 'ثبت یا مدرک اشتباه');
    if (reason === null) return;
    reason = reason.trim(); if (!reason) { alert('دلیل حذف الزامی است.'); return; }
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    var ev = r && (r.qcEvents || []).filter(function (x) { return x.cd === eventCd; })[0];
    if (!ev) return;
    sfDeleteCloudThen((ev.files || []).map(function (f) { return f.key; }).filter(Boolean), function () { sfQcDeleteCommit(cd, eventCd, reason); });
  };

  window.sfQcOpen = function (cd, eventCd) {
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    var current = eventCd ? (r.qcEvents || []).filter(function (x) { return x.cd === eventCd; })[0] : null;
    ptfDialog({
      title: (current ? '✏️ اصلاح ' : '') + '🔬 کنترل کیفیت / بازرسی — ' + (r.inqNo || cd),
      body: current ? 'ویرایش با نگهداری تصویر قبل/بعد در سابقه حسابرسی پرونده انجام می‌شود.' : 'نوت بازرسی رسمی از بخش «اسناد رسمی قالب شرکت» و با قالب انگلیسی Inspection Notice صادر می‌شود و نتیجه ندارد. این بخش فقط برای ثبت/پیوست نتایج آزمایش، گزارش بازرسی صادره توسط بازرس و گواهی‌هاست. در صورت «عدم انطباق»، ثبت زیان پروژه پیشنهاد می‌شود.',
      fields: [
        { id: 'type', label: 'نوع رکورد', type: 'select', value: current ? current.type : '', options: SF_QC_TYPES.map(function (x) { return { v: x.id, lb: x.lb }; }) },
        { id: 'conf', label: 'وضعیت انطباق', type: 'select', value: current ? current.conf : '', options: SF_QC_CONF.map(function (x) { return { v: x.id, lb: x.lb }; }) },
        { id: 'desc', label: 'شرح', type: 'textarea', rows: 3, required: true, value: current ? current.desc || '' : '', placeholder: 'مثلا: گزارش بازرسی بازرس پیوست شد / نتیجه آزمایش ضمیمه شد' }
      ],
      okText: current ? 'ذخیره اصلاح' : 'ثبت در پرونده',
      onOk: function (v) {
        if (current) { var ev = sfQcUpdate(cd, current.cd, v.type, v.conf, v.desc); }
        else { var ev = sfQcCommit(cd, v.type, v.conf, v.desc); }
        if (!ev) return;
        if (typeof ptfToast === 'function') ptfToast(current ? 'رکورد QC اصلاح شد' : 'رکورد QC در پرونده ثبت شد 🔬', 'ok');
        if (!current && v.conf === 'nonconform' && confirm('⛔ عدم انطباق ثبت شد.\n\nاگر این عدم انطباق هزینه ازدست‌رفته دارد، همین حالا «ثبت زیان پروژه» باز شود؟')) {
          if (typeof ptfLossOpen === 'function') ptfLossOpen('deal', cd);
        }
        if (!current && confirm('برای این رکورد QC مدرک/گزارش پیوست می‌کنید؟') && typeof attachUploadWidget === 'function') sfQcUpload(cd, ev.cd);
        if (typeof renderDeals === 'function') renderDeals();
      }
    });
  };

  /* ===== v19.2: وضعیت‌های مرحله‌ای ۱۲گانه پرونده فروش پس از برد =====
     اصل معماری: وضعیت پرونده «مشتق» است نه فیلد آزاد — تابع واحد sfStageOf از روی
     سیگنال‌های واقعی (وضعیت درخواست، رویدادهای ارسال، ارجاع/صدور فاکتور، وصول) محاسبه
     می‌کند. حذف/اصلاح کنترل‌شدهٔ شاهد، مرحله را به آخرین شاهد معتبر بازمی‌گرداند؛ اما
     وجود شاهد مرحلهٔ بعدی مانع عقب‌گرد است. پرونده/درخواست/کانبان هم‌راستا نگه داشته می‌شوند. */
  window.PTF_SF_STAGES = [
    { id: 1, lb: '📋 ابلاغ سفارش / پرونده فعال' },
    { id: 2, lb: '🤖 استعلام تامین مرحله دوم' },
    { id: 3, lb: '🏭 در حال تامین توسط تامین‌کننده' },
    { id: 4, lb: '📦 تحویل تامین‌کننده' },
    { id: 5, lb: '🧰 در حال آماده‌سازی ارسال' },
    { id: 6, lb: '🚚 ارسال‌شده' },
    { id: 7, lb: '🤝 تحویل‌شده به کارفرما' },
    { id: 8, lb: '🧾 در حال صدور فاکتور' },
    { id: 9, lb: '🧾 فاکتور صادر شد' },
    { id: 10, lb: '💰 در حال تسویه' },
    { id: 11, lb: '🏁 تسویه‌شده / مختومه' },
    { id: 12, lb: '🗄 بایگانی‌شده' }
  ];
  window.sfStageOf = function (r) {
    if (!r || !r.wonOffer) return 0; /* فقط پرونده ابلاغ‌شده مرحله دارد */
    var st = 1;
    function up(n) { if (n > st) st = n; }
    try {
      var d = sfDocsOf(r.inqNo ? r : { inqNo: '', docs: r.docs || [] });
      if ((d.supply || []).length) up(2); /* استعلام تامین مرحله دوم ثبت شده */
      /* هم‌راستایی با وضعیت درخواست (st8/st9 از v17.3 — گذار خودکار خرید واقعی/تحویل تامین) */
      var rfq = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === r.inqNo || x.inqNo === r.inqNo; })[0];
      if (rfq) {
        var managedEvidence = !!r.stageEvidenceManaged;
        var hasPrepEvidence = (r.shipEvents || []).some(function (e) { return e.type === 'packing' || e.type === 'shipdoc'; });
        var hasDeliveryEvidence = (r.shipEvents || []).some(function (e) { return e.type === 'delivered'; });
        if (rfq.st === 'st8') up(3);
        else if (rfq.st === 'st9') up(4);
        else if (rfq.st === 'st6' && (!managedEvidence || hasPrepEvidence)) up(5);
        else if (rfq.st === 'st7' && (!managedEvidence || hasDeliveryEvidence)) up(7);
      }
      /* رویدادهای ارسال (US-434 فاز ۲) */
      (r.shipEvents || []).forEach(function (ev) {
        if (ev.type === 'packing') up(5);
        else if (ev.type === 'shipdoc') up(6);
        else if (ev.type === 'delivered') up(7);
      });
      /* فاکتور: ارجاع (پیشنهاد برنده) → ۸؛ فاکتور ثبت‌شده → ۹؛ مانده وصول → ۱۰؛ تسویه کامل → ۱۱ */
      var wo = getData('ptf_crm_offers').filter(function (o) { return o.no === r.wonOffer; })[0];
      if (wo && wo.invRef) up(8);
      if (d.invoices.length) {
        up(9);
        var remain = d.invoices.reduce(function (s2, i) {
          var paid = (window.PTF && PTF.invPaidSum) ? PTF.invPaidSum(i) : ((i.payments || []).concat(i.pays || [])).reduce(function (s3, pp) { return s3 + (+pp.amt || 0); }, 0);
          return s2 + Math.max(0, (+i.amount || 0) - paid);
        }, 0);
        up(remain > 0.5 ? 10 : 11);
      }
      if (r.st === 'archived') up(12);
    } catch (e) {}
    return st;
  };
  window.sfStageLabel = function (r) {
    var n = sfStageOf(r);
    if (!n) return '';
    var stg = PTF_SF_STAGES.filter(function (x) { return x.id === n; })[0];
    return stg ? stg.lb : '';
  };

  /* راهنمای اجرایی مرحله از همان شماره مشتق‌شده sfStageOf ساخته می‌شود؛ بنابراین UI
     یک «وضعیت دستی» دوم ایجاد نمی‌کند و همیشه دقیقاً می‌گوید کدام شاهد مرحله بعد را می‌سازد. */
  /* ═══ v34.37.0 (INV-REF-UNDO) — دکمهٔ «لغو ارجاع فاکتور» روی کارت پرونده ═══
     فقط وقتی دیده می‌شود که (۱) ارجاع فعال باشد، (۲) هنوز هیچ فاکتور فعالی روی همان
     پیشنهاد ثبت نشده باشد، (۳) نقش، ادمین/رئیس هیئت‌مدیره باشد. اگر فاکتور ثبت شده
     باشد به‌جای دکمه، دلیلِ بسته بودن مسیر نوشته می‌شود (به‌جای غیب شدن بی‌توضیح). */
  window.sfInvRefActiveInvoice = function (offerNo) {
    var live = [];
    try { live = getData('ptf_crm_invoices') || []; } catch (e) { return null; }
    for (var i = 0; i < live.length; i++) {
      var inv = live[i];
      if (!inv || String(inv.offerNo || '') !== String(offerNo)) continue;
      var s = String((inv.status || inv.st) || '').toLowerCase();
      if (['void', 'voided', 'deleted', 'superseded', 'replaced'].indexOf(s) > -1 || inv.voided) continue;
      return inv;
    }
    return null;
  };
  window.sfInvoiceRefUndoHtml = function (r) {
    try {
      if (!r || !r.wonOffer) return '';
      var o = (getData('ptf_crm_offers') || []).filter(function (x) { return x && x.no === r.wonOffer; })[0];
      if (!o || !o.invRef) return '';
      var blocking = window.sfInvRefActiveInvoice(r.wonOffer);
      if (blocking) {
        return '<div style="margin-top:7px;font-size:11px;color:#9a3412">🔒 فاکتور <b dir="ltr">' + escP(String(blocking.no || blocking.cd || '')) +
          '</b> برای این پیشنهاد ثبت شده است؛ لغو ارجاع دیگر ممکن نیست (ابتدا فاکتور را ابطال کنید).</div>';
      }
      if (typeof window.ptfCanRepairOfferWin === 'function' && !window.ptfCanRepairOfferWin()) {
        return '<div style="margin-top:7px;font-size:11px;color:#64748b">↩️ ارجاع اشتباه بود؟ لغو آن فقط توسط ادمین یا رئیس هیئت‌مدیره ممکن است.</div>';
      }
      return '<button class="bt bt-o" style="margin-top:7px;margin-right:6px;padding:5px 11px;font-size:11.5px;color:#b45309;border-color:#fde68a" ' +
        'title="ارجاع را برمی‌گرداند تا بتوانید با مبنای ریالی/نرخ درست دوباره ارجاع دهید" ' +
        'onclick="event.stopPropagation();ptfRevokeInvoiceRef(\'' + ptfOnClickArg(r.wonOffer) + '\')">↩️ لغو ارجاع فاکتور</button>';
    } catch (e) { return ''; }
  };
  window.sfStageGuidance = function (r) {
    var n = sfStageOf(r);
    var defs = {
      1: { next: 2, task: 'یک استعلام تامین مرحله دوم برای همین درخواست ثبت کنید.', button: '🤖 ثبت استعلام تامین', onclick: "ptfRealBuyNewInquiry('" + ptfOnClickArg(r.inqNo || '') + "')", evidence: 'کارت استعلام تامین متصل به درخواست' },
      2: { next: 3, task: 'تامین‌کننده را انتخاب و خرید واقعی اقلام پرونده را ثبت کنید.', button: '🛍 ثبت خرید واقعی', onclick: "ptfRealBuyOpen('" + ptfOnClickArg(r.inqNo || '') + "')", evidence: 'حداقل یک خرید واقعی متصل به پرونده' },
      3: { next: 4, task: 'پس از دریافت کالا از تامین‌کننده، نتیجه تحویل تامین را در امتیازدهی تامین‌کننده ثبت کنید.', button: '', onclick: '', evidence: 'وضعیت «تحویل تامین‌کننده» درخواست' },
      4: { next: 5, task: 'پکینگ‌لیست را صادر و رویداد آماده‌سازی ارسال را در پرونده ثبت کنید.', button: '🧰 ثبت پکینگ‌لیست', onclick: "sfShipOpen('" + ptfOnClickArg(r.cd) + "','packing')", evidence: 'رویداد پکینگ‌لیست پرونده' },
      5: { next: 6, task: 'بارنامه، بیجک یا سند ارسال را با شماره و شرکت حمل ثبت کنید.', button: '🚚 ثبت بارنامه / بیجک', onclick: "sfShipOpen('" + ptfOnClickArg(r.cd) + "','shipdoc')", evidence: 'رویداد سند ارسال پرونده' },
      6: { next: 7, task: 'تحویل کالا به کارفرما و نام تحویل‌گیرنده را ثبت کنید.', button: '🤝 ثبت تحویل کارفرما', onclick: "sfShipOpen('" + ptfOnClickArg(r.cd) + "','delivered')", evidence: 'رویداد تحویل به کارفرما' },
      7: { next: 8, task: 'پرونده تحویل‌شده را برای صدور فاکتور رسمی به حسابدار ارجاع دهید.', button: '🧾 ارجاع فاکتور', onclick: "sfInvoiceRef('" + ptfOnClickArg(r.cd) + "')", evidence: 'ارجاع فاکتور روی پیشنهاد قطعی برد' },
      8: { next: 9, task: 'حسابدار باید فاکتور صادرشده خارج از CRM را همراه فایل معتبر حسابداری/مودیان ثبت کند.', button: '🧾 رفتن به فاکتورها', onclick: "goPanel('inv')", evidence: 'فاکتور رسمی دارای ضمیمه معتبر' },
      9: { next: 10, task: 'دریافت واقعی مشتری را فقط از حساب همین پرونده ثبت کنید.', button: '💳 دریافت و حساب پرونده', onclick: "ptfCaseFinanceOpen('" + ptfOnClickArg(r._id || r.cd) + "')", evidence: 'Receipt قطعی متصل به شناسه پرونده' },
      10: { next: 11, task: 'دریافت‌های قطعی را تا تسویه کامل مانده فاکتورها ثبت و کنترل کنید.', button: '💳 تکمیل تسویه', onclick: "ptfCaseFinanceOpen('" + ptfOnClickArg(r._id || r.cd) + "')", evidence: 'مانده همه فاکتورهای فعال برابر صفر' },
      11: { next: 12, task: 'کنترل نهایی اسناد را انجام دهید و پرونده تسویه‌شده را بایگانی کنید.', button: '🏁 کنترل و بایگانی', onclick: "sfClose('" + ptfOnClickArg(r.cd) + "')", evidence: 'تایید کنترل مختومه‌سازی' },
      12: { next: 0, task: 'پرونده بایگانی شده و اقدام مرحله‌ای بازی ندارد.', button: '', onclick: '', evidence: 'بایگانی قطعی پرونده' }
    };
    return defs[n] || { next: 0, task: 'برای این پرونده مرحله عملیاتی فعالی محاسبه نشد.', button: '', onclick: '', evidence: '' };
  };

  /* هم‌راستاسازی درخواست با مرحله پرونده — هنگام ثبت شاهد فقط رو به جلو؛ هنگام حذف
     اشتباه، تابع sfRfqRecomputeAfterEvidenceChange وضعیت را از شواهد باقیمانده بازسازی می‌کند.
     ترتیب = ترتیب آرایه PTF_RFQ_STATUSES (st5→st8→st9→st6→st7) — منبع واحد v17.3. */
  function sfRfqAlign(inqNo, targetSt, txt) {
    try {
      var order = (window.PTF_RFQ_STATUSES || []).map(function (x) { return x.v; });
      var rfq = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === inqNo || x.inqNo === inqNo; })[0];
      if (!rfq) return false;
      var ci = order.indexOf(rfq.st), ti = order.indexOf(targetSt);
      if (rfq.st === 'stX' || rfq.st === 'stO' || ti < 0 || ci >= ti) return false; /* عقب‌گرد/لغو/خارج از حوزه = هرگز — v34.39.70 */
      if (typeof ptfRfqSetStatus === 'function') return ptfRfqSetStatus(rfq.cd, targetSt, txt);
      return false;
    } catch (e) { return false; }
  }
  window.sfRfqAlign = sfRfqAlign;

  function sfRfqStatusText(st) {
    var d = (window.PTF_RFQ_STATUSES || []).filter(function (x) { return x.v === st; })[0];
    return d ? d.t : st;
  }

  /* حذف شاهد پرونده نباید status آینه‌ای درخواست را چسبنده نگه دارد. این تابع فقط
     وضعیت‌هایی را بازمی‌گرداند که خود رویدادهای پرونده به st6/st7 برده‌اند؛ اگر شاهد
     مرحله بعدی (ارجاع/فاکتور) موجود باشد، عمداً هیچ عقب‌گردی انجام نمی‌دهد. */
  window.sfRfqRecomputeAfterEvidenceChange = function (r, reason) {
    if (!r || !r.inqNo) return { changed: false, stage: sfStageOf(r) };
    var docs = sfDocsOf(r);
    var wo = getData('ptf_crm_offers').filter(function (o) { return o.no === r.wonOffer; })[0];
    var laterEvidence = !!((wo && wo.invRef) || (docs.invoices || []).length || r.st === 'archived');
    if (laterEvidence) return { changed: false, preservedByLaterEvidence: true, stage: sfStageOf(r) };
    var evs = r.shipEvents || [];
    var target = '';
    if (evs.some(function (e) { return e.type === 'delivered'; })) target = 'st7';
    else if (evs.some(function (e) { return e.type === 'shipdoc' || e.type === 'packing'; })) target = 'st6';
    else {
      target = r.rfqBeforeShipping || '';
      /* st6/st7 در snapshot قدیمی خود محصول شاهد حمل بوده‌اند و پس از حذف آخرین
         شاهد معتبر نیستند؛ در پرونده‌های قدیمی از خرید واقعی/ابلاغ fallback می‌گیریم. */
      if (!target || ['st6', 'st7', 'stX', 'stO'].indexOf(target) > -1) { /* v34.39.70: + stO */
        var rb = (typeof ptfRealBuyStatus === 'function') ? ptfRealBuyStatus(r.inqNo) : { has: false, done: 0 };
        target = rb && rb.has && rb.done > 0 ? 'st8' : 'st5';
      }
    }
    var rfqs = getData('ptf_crm_rfqs');
    var rfq = rfqs.filter(function (x) { return x.cd === r.inqNo || x.inqNo === r.inqNo; })[0];
    if (!rfq) return { changed: false, stage: sfStageOf(r) };
    if (rfq.st === target) return { changed: false, stage: sfStageOf(r) };
    var before = rfq.st;
    rfq.st = target; rfq.stxt = sfRfqStatusText(target); rfq.waiting = null;
    rfq.evidenceRecomputedAt = new Date().toISOString();
    rfq.evidenceRecomputedReason = reason || 'اصلاح شواهد پرونده';
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'w2' }); else setData('ptf_crm_rfqs', rfqs);
    try { audit('استعلامات', 'بازمحاسبه وضعیت از شواهد پرونده: ' + before + ' ← ' + target + ' — ' + (reason || ''), rfq.cd); } catch (e) {}
    return { changed: true, before: before, after: target, stage: sfStageOf(r) };
  };

  /* ===== v19.2 (US-434 فاز ۲): پکینگ لیست / اسناد ارسال / تحویل کارفرما — داخل پرونده ===== */
  window.SF_SHIP_TYPES = [
    { id: 'packing', lb: '🧰 پکینگ لیست', rfq: 'st6', rfqTxt: '🟠 آماده‌سازی' },
    { id: 'shipdoc', lb: '🚚 بارنامه / بیجک / سند ارسال', rfq: 'st6', rfqTxt: '🟠 آماده‌سازی' },
    { id: 'delivered', lb: '🤝 تحویل به کارفرما', rfq: 'st7', rfqTxt: '✅ تحویل شده' }
  ];
  /* هسته برنامه‌ای (قابل تست) — UI فقط wrapper است (الگوی sfQcCommit) */
  /* v19.7 (US-440 فاز ۱ — قاعده سراسری توالی رویدادها، ابلاغ کارفرما):
     «تاریخ تحویل به کارفرما نمی‌تواند قبل از زمان ارسال باشد» — چک ترتیب زمانی زنجیره:
     پکینگ ≤ بارنامه ≤ تحویل. خروجی: null یا {ok:false, why:'seq', ...} برای UI. */
  window.sfShipSeqCheck = function (r, typeId, dateISO) {
    var excludeCd = arguments[3]; /* در اصلاح، خود رویداد از مقایسه زمانی کنار گذاشته می‌شود */
    if (!r || !dateISO) return null; /* بدون تاریخ صریح = چک زمانی ندارد (توالی مرحله‌ای سر جای خود) */
    var evs = (r.shipEvents || []).filter(function (e) { return !excludeCd || e.cd !== excludeCd; });
    function dates(t) { return evs.filter(function (e) { return e.type === t && e.dateISO; }).map(function (e) { return e.dateISO; }).sort(); }
    function lastDate(t) { var ds = dates(t); return ds.length ? ds[ds.length - 1] : ''; }
    function firstDate(t) { var ds = dates(t); return ds.length ? ds[0] : ''; }
    if (typeId === 'delivered') {
      var ship = lastDate('shipdoc');
      if (ship && dateISO < ship) return { ok: false, why: 'seq', lb: 'تاریخ تحویل به کارفرما (' + dateISO + ') نمی‌تواند قبل از تاریخ ارسال/بارنامه (' + ship + ') باشد', prev: ship };
    }
    if (typeId === 'shipdoc') {
      var pk = lastDate('packing');
      if (pk && dateISO < pk) return { ok: false, why: 'seq', lb: 'تاریخ بارنامه (' + dateISO + ') نمی‌تواند قبل از تاریخ پکینگ لیست (' + pk + ') باشد', prev: pk };
      var delivery = firstDate('delivered');
      if (delivery && dateISO > delivery) return { ok: false, why: 'seq', lb: 'تاریخ بارنامه (' + dateISO + ') نمی‌تواند بعد از تاریخ تحویل کارفرما (' + delivery + ') باشد', next: delivery };
    }
    if (typeId === 'packing') {
      var nextShip = firstDate('shipdoc');
      if (nextShip && dateISO > nextShip) return { ok: false, why: 'seq', lb: 'تاریخ پکینگ (' + dateISO + ') نمی‌تواند بعد از تاریخ بارنامه (' + nextShip + ') باشد', next: nextShip };
    }
    return null;
  };
  window.sfShipCommit = function (cd, typeId, v) {
    v = v || {};
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    /* US-434/440: ارسال و تحویل فقط در پروندهٔ ابلاغ‌شده/برنده مجاز است؛ guard در هسته */
    if (!r || !r.wonOffer) return null;
    var tp = SF_SHIP_TYPES.filter(function (x) { return x.id === typeId; })[0];
    if (!tp) return null;
    /* v19.7 (US-440ف۱): سد توالی زمانی — برنامه‌ای نه فقط UI */
    var seq = sfShipSeqCheck(r, typeId, (v.dateISO || '').trim());
    if (seq && !seq.ok) return seq;
    if (typeId === 'delivered' && sfStageOf(r) < 5 && !(r.shipEvents || []).length) {
      /* تحویل کارفرما بدون هیچ سابقه ارسال/آماده‌سازی — مجاز ولی در timeline شفاف می‌شود */
      v.note = ((v.note || '') + ' (ثبت مستقیم — بدون پکینگ/بارنامه قبلی)').trim();
    }
    r.shipEvents = r.shipEvents || [];
    /* وضعیت قبل از نخستین سند حمل برای عقب‌گرد کنترل‌شده حفظ می‌شود. */
    if (!r.shipEvents.length && !r.rfqBeforeShipping) {
      try {
        var preRfq = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === r.inqNo || x.inqNo === r.inqNo; })[0];
        if (preRfq) r.rfqBeforeShipping = preRfq.st || 'st5';
      } catch (ePre) {}
    }
    var ev = { cd: genCode('SHP'), type: tp.id, no: (v.no || '').trim(), carrier: (v.carrier || '').trim(), dateISO: (v.dateISO || '').trim(), receiver: (v.receiver || '').trim(), note: (v.note || '').trim(), t: faDateTime(), by: curSession().name, files: [] };
    r.shipEvents.unshift(ev);
    r.stageEvidenceManaged = true;
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: tp.lb + (ev.no ? ' — ' + ev.no : '') + (ev.receiver ? ' — تحویل‌گیرنده: ' + ev.receiver : '') + (ev.note ? ' — ' + ev.note : '') });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'ثبت ' + tp.lb + (ev.no ? ' (' + ev.no + ')' : '') + ' برای پرونده ' + (r.inqNo || cd), cd); } catch (e) {}
    /* گذار خودکار وضعیت درخواست — فقط رو به جلو، از مسیر واحد (AC2/AC4) */
    if (r.inqNo) sfRfqAlign(r.inqNo, tp.rfq, tp.rfqTxt);
    if (typeId === 'delivered' && typeof notify === 'function') {
      try { notify({ toRoles: SENIOR_ROLES, title: '🤝 کالای پرونده ' + (r.inqNo || cd) + ' به کارفرما تحویل شد — گام بعد: ارجاع فاکتور از پرونده', kind: 'delivery_next', channels: ['cart'], link: { panel: 'deals' }, actionable: true, refCd: cd, dkey: 'delivery-next-' + cd }); } catch (e2) {}
    }
    return ev;
  };

  window.sfShipUpdate = function (cd, eventCd, v) {
    v = v || {};
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    var ev = r && (r.shipEvents || []).filter(function (x) { return x.cd === eventCd; })[0];
    if (!r || !ev) return null;
    var seq = sfShipSeqCheck(r, ev.type, (v.dateISO || '').trim(), eventCd);
    if (seq && !seq.ok) return seq;
    var before = JSON.parse(JSON.stringify(ev));
    ['no', 'carrier', 'dateISO', 'receiver', 'note'].forEach(function (k) { ev[k] = (v[k] || '').trim(); });
    ev.updatedAt = faDateTime(); ev.updatedBy = curSession().name;
    r.documentAudit = r.documentAudit || [];
    r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'edit', kind: 'shipEvent', ref: eventCd, before: before, after: JSON.parse(JSON.stringify(ev)) });
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '✏️ اصلاح مدرک ارسال/تحویل ' + eventCd });
    sfSave(list);
    sfRfqRecomputeAfterEvidenceChange(r, 'اصلاح مدرک ارسال/تحویل ' + eventCd);
    try { audit('پرونده‌های فروش', 'اصلاح مدرک ارسال/تحویل ' + eventCd + ' در پرونده ' + (r.inqNo || cd), cd); } catch (e) {}
    return ev;
  };

  window.sfShipDeleteCommit = function (cd, eventCd, reason) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    var idx = r ? (r.shipEvents || []).findIndex(function (x) { return x.cd === eventCd; }) : -1;
    if (!r || idx < 0) return null;
    var beforeStage = sfStageOf(r);
    var ev = r.shipEvents.splice(idx, 1)[0];
    r._shipTomb = r._shipTomb || {};
    r._shipTomb[eventCd] = new Date().toISOString();
    r.stageEvidenceManaged = true;
    var keys = (ev.files || []).map(function (f) { return f.key; }).filter(Boolean);
    r._deletedFileKeys = r._deletedFileKeys || [];
    keys.forEach(function (k) { if (r._deletedFileKeys.indexOf(k) < 0) r._deletedFileKeys.push(k); });
    r.docs = (r.docs || []).filter(function (d) { return !d.key || keys.indexOf(d.key) < 0; });
    r.documentAudit = r.documentAudit || [];
    r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'delete', kind: 'shipEvent', ref: eventCd, reason: reason, before: JSON.parse(JSON.stringify(ev)) });
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🗑 حذف رویداد ارسال/تحویل ' + eventCd + ' — دلیل: ' + reason });
    sfSave(list);
    var recalc = sfRfqRecomputeAfterEvidenceChange(r, 'حذف ' + eventCd + ': ' + reason);
    var afterStage = sfStageOf(r);
    try { audit('پرونده‌های فروش', 'حذف کنترل‌شده مدرک ارسال/تحویل ' + eventCd + ' — مرحله ' + beforeStage + ' ← ' + afterStage + ' — ' + reason, cd); } catch (e) {}
    if (typeof renderDeals === 'function') renderDeals();
    if (typeof ptfToast === 'function') ptfToast(afterStage < beforeStage ? 'مدرک حذف شد؛ پرونده به مرحله معتبر ' + afterStage + ' بازگشت.' : (recalc.preservedByLaterEvidence ? 'مدرک حذف شد؛ به دلیل تکمیل مرحله بعدی، مرحله پرونده حفظ شد.' : 'مدرک حذف شد و مرحله دوباره محاسبه شد.'), 'warn');
    return { event: ev, beforeStage: beforeStage, afterStage: afterStage, recalc: recalc };
  };

  window.sfShipDelete = function (cd, eventCd) {
    var reason = prompt('دلیل حذف این رویداد/مدرک را وارد کنید (برای سابقه حسابرسی الزامی است):', 'ثبت یا مدرک اشتباه');
    if (reason === null) return;
    reason = reason.trim(); if (!reason) { alert('دلیل حذف الزامی است.'); return; }
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    var ev = r && (r.shipEvents || []).filter(function (x) { return x.cd === eventCd; })[0];
    if (!ev) return;
    var keys = (ev.files || []).map(function (f) { return f.key; }).filter(Boolean);
    sfDeleteCloudThen(keys, function () { sfShipDeleteCommit(cd, eventCd, reason); });
  };

  window.sfShipOpen = function (cd, typeId, eventCd) {
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    var current = eventCd ? (r.shipEvents || []).filter(function (x) { return x.cd === eventCd; })[0] : null;
    if (current) typeId = current.type;
    var tp = SF_SHIP_TYPES.filter(function (x) { return x.id === typeId; })[0] || SF_SHIP_TYPES[0];
    var flds = [];
    if (typeId === 'packing') flds = [
      { id: 'no', label: 'شماره پکینگ لیست', type: 'text', dir: 'ltr', placeholder: 'PL-1405-001', value: current ? current.no || '' : '' },
      { id: 'dateISO', label: 'تاریخ پکینگ (میلادی)', type: 'date', gregorian: true, dir: 'ltr', value: current ? current.dateISO || '' : '' },
      { id: 'note', label: 'شرح بسته‌بندی / تعداد نگله', type: 'textarea', rows: 2, required: true, placeholder: 'مثلا: ۳ پالت چوبی — ۴۵۰ کیلوگرم', value: current ? current.note || '' : '' }
    ];
    else if (typeId === 'shipdoc') flds = [
      { id: 'no', label: 'شماره بارنامه / بیجک', type: 'text', dir: 'ltr', required: true, value: current ? current.no || '' : '' },
      { id: 'carrier', label: 'شرکت حمل / راننده', type: 'text', required: true, value: current ? current.carrier || '' : '' },
      { id: 'dateISO', label: 'تاریخ ارسال (میلادی)', type: 'date', gregorian: true, dir: 'ltr', value: current ? current.dateISO || '' : '' },
      { id: 'note', label: 'توضیح (اختیاری)', type: 'textarea', rows: 2, value: current ? current.note || '' : '' }
    ];
    else flds = [
      { id: 'receiver', label: 'نام تحویل‌گیرنده کارفرما', type: 'text', required: true, value: current ? current.receiver || '' : '' },
      { id: 'dateISO', label: 'تاریخ تحویل (میلادی)', type: 'date', gregorian: true, dir: 'ltr', value: current ? current.dateISO || '' : '' },
      { id: 'note', label: 'توضیح / شماره رسید تحویل (اختیاری)', type: 'textarea', rows: 2, value: current ? current.note || '' : '' }
    ];
    ptfDialog({
      title: (current ? '✏️ اصلاح ' : '') + tp.lb + ' — ' + (r.inqNo || cd),
      body: current
        ? 'اصلاح با نگهداری تصویر قبل/بعد در سابقه پرونده انجام می‌شود. مرحله پرونده پس از ذخیره دوباره از شواهد واقعی محاسبه می‌شود.'
        : (typeId === 'delivered' ? 'با ثبت تحویل، وضعیت درخواست به «✅ تحویل شده» می‌رود و مرحله پرونده «تحویل‌شده به کارفرما» می‌شود.' : 'سند در پرونده ثبت و وضعیت درخواست (در صورت عقب‌تر بودن) به «🟠 آماده‌سازی» می‌رود.'),
      fields: flds,
      okText: current ? 'ذخیره اصلاح' : 'ثبت در پرونده',
      onOk: function (v) {
        if (current) { var ev = sfShipUpdate(cd, current.cd, v); }
        else { var ev = sfShipCommit(cd, typeId, v); }
        if (ev && ev.ok === false && ev.why === 'seq') { alert('⛔ نقض توالی رویدادها:\n' + ev.lb); return; }
        if (!ev) return;
        if (typeof ptfToast === 'function') ptfToast(tp.lb + (current ? ' اصلاح شد' : ' ثبت شد'), 'ok');
        if (!current && confirm('برای این رکورد، سند/اسکن پیوست می‌کنید؟') && typeof attachUploadWidget === 'function') sfShipUpload(cd, ev.cd);
        if (typeof renderDeals === 'function') renderDeals();
      }
    });
  };

  window.sfShipUpload = function (cd, shpCd) {
    var html = '<div class="md-b" style="display:grid;z-index:2600" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:460px"><h3>📎 پیوست سند ارسال/تحویل</h3><div id="sfShipUp"></div><div style="text-align:left;margin-top:10px"><button class="bt" onclick="this.closest(\'.md-b\').remove();if(typeof renderDeals===\'function\')renderDeals()">تمام</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
    attachUploadWidget('sfShipUp', 'salesfiles-ship/' + cd, function (f) {
      var list = sfAll();
      var r = list.filter(function (x) { return x.cd === cd; })[0];
      if (!r) return;
      var ev = (r.shipEvents || []).filter(function (x) { return x.cd === shpCd; })[0];
      if (!ev) return;
      f._id = f._id || genCode('DOC');
      ev.files = ev.files || []; ev.files.push(f);
      r.docs = r.docs || [];
      if (f.key && !r.docs.some(function (d) { return d.key === f.key; })) r.docs.push({ _id: f._id, name: 'ارسال — ' + f.name, key: f.key, size: f.size || 0, t: faDate(), by: curSession().name, note: 'سند ارسال/تحویل', sourceKind: 'ship', sourceCd: shpCd });
      sfSave(list);
      if (typeof ptfToast === 'function') ptfToast('سند به پرونده پیوست شد', 'ok');
    });
  };

  /* ===== v34.31.0 (FX-RIAL-REF): تشخیص مبنای ریالی ارجاع فاکتور =====
     هستهٔ خالص و قابل تست — بدون نوشت، بدون UI.
     مسئلهٔ کارفرما: پیشنهاد برندهٔ پرونده ارزی است ولی یک «پیشنهاد ریالی» مستقل
     قبلاً برای همان پرونده ثبت شده؛ هنگام ارجاع باید همان نسخهٔ ریالی (نه نسخهٔ
     ساخته‌شدهٔ تازه) مبنای صدور فاکتور ریالی حسابدار شود تا نرخ تسعیر درست باشد.
     ترتیب تشخیص:
       ① شمارهٔ صریح (ریال‌بِیزیس انتخاب‌شده/ساخته‌شده) → explicit
       ② نسخهٔ همراه با لینک ریال‌اُف (ابزار تبدیل 💱) → companion
       ③ پیشنهاد ریالی مستقل ثبت‌شده در خود پرونده (CO/TC، بدون لینک ریال‌اُف،
          غیر باخت) — تک‌نماینده: خودکار؛ چندنامزد: فهرست نامزدها برای انتخاب کاربر
     خروجی: {comp, kind, candidates} */
  window.sfInvoiceRialResolve = function (r, offers, o, rialBasisNo) {
    offers = offers || [];
    if (o && rialBasisNo) {
      var ex = offers.filter(function (x) { return x && String(x.no) === String(rialBasisNo); })[0] || null;
      if (ex) return { comp: ex, kind: 'explicit', candidates: [] };
    }
    if (o) {
      var compn = offers.filter(function (x) { return x && x.rialOf === o.no; })[0] || null;
      if (compn) return { comp: compn, kind: 'companion', candidates: [] };
    }
    var fileOffers = (typeof window.ptfSalesFileOffers === 'function' && r)
      ? window.ptfSalesFileOffers(r)
      : offers.filter(function (x) { return x && r && x.inqNo === r.inqNo; });
    var cands = (fileOffers || []).filter(function (x) {
      return x && o && x.no !== o.no && !x.rialOf && (x.kind === 'CO' || x.kind === 'TC') && (!x.currency || x.currency === 'IRR') && x.st !== 'lost';
    });
    if (cands.length === 1) return { comp: cands[0], kind: 'registered', candidates: cands };
    if (cands.length > 1) return { comp: null, kind: '', candidates: cands };
    return { comp: null, kind: '', candidates: [] };
  };
  /* نرخ تسعیر مبنای ریالی: ① نرخ صریح ابزار تبدیل (اف‌ایکس‌کانورت.رِیت)؛
     ② در نبود آن، نرخ برگرفته از جمع دو سند (جمع ریالی ÷ جمع ارزی) — فقط رقم
     نمایشی/اتکای حسابدار است و با برچسب درایود از نرخ صریح متمایز می‌شود. */
  window.sfInvoiceRialRateOf = function (comp, fxTotal, rialTotal) {
    if (comp && comp.fxConvert && +comp.fxConvert.rate > 0) return { rate: +comp.fxConvert.rate, derived: false };
    if (+fxTotal > 0 && +rialTotal > 0) return { rate: (+rialTotal) / (+fxTotal), derived: true };
    return { rate: 0, derived: false };
  };
  /*--SF-FXRIALREF-END--*/

  /* ===== v19.3 + v34.7.72: ارجاع فاکتور رسمی — از پرونده فروش، در هر مرحله پس از برنده‌شدن =====
     هسته برنامه‌ای قابل تست؛ خروجی {ok, why} — UI فقط wrapper.
     قفل دولایه: ① نقش ارشد ② پرونده برنده. قفل مرحله‌ای (پس از تحویل کارفرما — مرحله ۷)
     طبق تصمیم کارفرما حذف شد؛ پس از برد، ارجاع فاکتور در هر مرحله مجاز است.
     پس از ارجاع، مرحله خودکار ۸ «در حال صدور فاکتور» می‌شود (invRef سیگنال sfStageOf است).

     ═══ v34.37.0 (INV-REF-CONFIRM) ═══
     گزارش کارفرما: «تایید کاربر اخذ نمی‌شود و با زدن دکمهٔ ارجاع سریعاً به فاکتورها
     می‌رود.» ریشه: sfInvoiceRef مستقیم commit می‌کرد و تنها دیالوگِ روی مسیر، پرسشِ
     «پیامک فرستاده شود؟» بود که *بعد* از ثبت قطعی می‌آمد و کاربر آن را تاییدِ ارجاع
     می‌پنداشت. حالا منطقِ حل‌وفصل (resolve) از منطقِ نوشتن جدا شده است:
       sfInvoiceRefPlan()   → فقط محاسبه و اعتبارسنجی، هیچ نوشتنی ندارد (قابل تست)
       sfInvoiceRefConfirm()→ مودال تایید با خلاصهٔ کامل + تیکِ پیامک
       sfInvoiceRefCommit() → نوشتن (قرارداد و خروجی قبلی دست‌نخورده) */
  window.sfInvoiceRefPlan = function (cd, rialBasisNo) {
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!r || !r.wonOffer) return { ok: false, why: 'nofile' };
    if (typeof isSenior === 'function' && !isSenior()) return { ok: false, why: 'role' };
    var offers = getData('ptf_crm_offers');
    var o = offers.filter(function (x) { return x.no === r.wonOffer; })[0];
    if (!o) return { ok: false, why: 'nooffer' };
    if (o.invRef) return { ok: false, why: 'already' };
    /* v34.7.76 (INV-RIAL-BASIS) + v34.31.0 (FX-RIAL-REF): مبنای ارجاع به حسابدار همیشه ریالی است.
       ① پیشنهاد ریالی (IRR) → خود سند؛ ② پیشنهاد ارزی دارای نسخهٔ ریالی (لینک ریال‌اُف یا
       شمارهٔ صریح) → نسخهٔ ریالی؛ ③ پیشنهاد ارزی با پیشنهاد ریالیِ مستقلِ ثبت‌شده در پرونده →
       همان سند ثبت‌شده (تک‌نماینده خودکار؛ چندنامزد → انتخاب کاربر)؛
       ④ پیشنهاد ارزی بدون هیچ نسخهٔ ریالی → why='need_rial' تا UI نرخ بگیرد و نسخهٔ ریالی بسازد. */
    var fxTotal = (o.items || []).reduce(function (s, it) { return s + (+it.qty || 0) * (+it.price || 0); }, 0);
    var isFx = !!(o.currency && o.currency !== 'IRR');
    var comp = null, compKind = '';
    if (isFx) {
      var solved = (typeof window.sfInvoiceRialResolve === 'function')
        ? window.sfInvoiceRialResolve(r, offers, o, rialBasisNo)
        : { comp: offers.filter(function (x) { return x && (x.no === rialBasisNo || x.rialOf === o.no); })[0] || null, kind: '', candidates: [] };
      comp = solved.comp; compKind = solved.kind;
      if (!comp && (solved.candidates || []).length > 1) {
        return { ok: false, why: 'pick_rial', offerNo: o.no, currency: o.currency, totalFx: fxTotal, candidates: solved.candidates.map(function (x) { return { no: x.no, t: x.t || x.dateEn || '', st: x.st || '', total: (x.items || []).reduce(function (s, it) { return s + (+it.qty || 0) * (+it.price || 0); }, 0) }; }) };
      }
      if (!comp) return { ok: false, why: 'need_rial', offerNo: o.no, currency: o.currency, totalFx: fxTotal };
    }
    var rialBasis = comp ? comp.no : o.no;
    var rialTotal = comp ? (comp.items || []).reduce(function (s, it) { return s + (+it.qty || 0) * (+it.price || 0); }, 0) : fxTotal;
    /* v34.31.0: نرخ = نرخ صریح ابزار تبدیل؛ در نبود آن نرخ برگرفته از جمع دو سند */
    var _ri = comp ? ((typeof window.sfInvoiceRialRateOf === 'function') ? window.sfInvoiceRialRateOf(comp, fxTotal, rialTotal) : { rate: comp.fxConvert ? (+comp.fxConvert.rate || 0) : 0, derived: false }) : { rate: 0, derived: false };
    return {
      ok: true,
      caseCd: cd, caseNo: r.inqNo || cd, buyerCo: r.buyerCo || '',
      offerNo: o.no, currency: o.currency || 'IRR', isFx: isFx, totalFx: fxTotal,
      rialBasis: rialBasis, rialTotal: rialTotal,
      rialRate: _ri.rate, rialRateDerived: !!(_ri.derived && _ri.rate > 0),
      rialBasisKind: compKind, hasCompanion: !!comp
    };
  };
  window.sfInvoiceRefCommit = function (cd, rialBasisNo) {
    var plan = window.sfInvoiceRefPlan(cd, rialBasisNo);
    if (!plan.ok) return plan;
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    var offers = getData('ptf_crm_offers');
    var o = offers.filter(function (x) { return x.no === r.wonOffer; })[0];
    if (!o) return { ok: false, why: 'nooffer' };
    if (o.invRef) return { ok: false, why: 'already' };
    var comp = plan.hasCompanion ? offers.filter(function (x) { return x && x.no === plan.rialBasis; })[0] : null;
    var compKind = plan.rialBasisKind, isFx = plan.isFx;
    var rialBasis = plan.rialBasis, rialTotal = plan.rialTotal;
    var rialRate = plan.rialRate, rialRateDerived = plan.rialRateDerived;
    /* AC3: سند مالی ضمیمه ارجاع = snapshot قطعی برد، نه پیشنهاد زندهٔ قابل‌تغییر */
    if (typeof sfAwardEnsure === 'function') sfAwardEnsure(r);
    /* v34.31.0: ریال‌بِیزیس‌کایند = صریح/همراه(ابزار تبدیل)/ثبت‌شدهٔ مستقل؛ ریال‌ریت‌دِرایود = نرخ
       برگرفته از جمع دو سند (نه نرخ صریح ابزار تبدیل) — برای برچسب نمایش در پنل فاکتورها. */
    o.invRef = { by: curSession().name, role: (typeof roleDef === 'function' ? roleDef().lb : ''), t: faDate(), fromFile: r.cd, awardDoc: r.wonOffer, rialBasis: rialBasis, rialRate: rialRate, rialRateDerived: rialRateDerived, rialBasisKind: compKind, rialTotal: rialTotal, fxNo: isFx ? o.no : '', fxCurrency: isFx ? o.currency : '' };
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_offers', offers, { reason: 'w4' }); else setData('ptf_crm_offers', offers);
    var compLb = comp ? (compKind === 'registered' ? ' (پیشنهاد ریالی ثبت‌شدهٔ پرونده)' : compKind === 'companion' ? ' (نسخهٔ ریالی همراه)' : compKind === 'explicit' ? ' (انتخاب کاربر)' : '') : '';
    var rateLb = comp ? ' — نرخ تسعیر ' + (+rialRate).toLocaleString('fa-IR') + ' ریال' + (rialRateDerived ? ' (برگرفته از جمع سند ریالی)' : '') : '';
    var list = sfAll();
    var rr = list.filter(function (x) { return x.cd === cd; })[0];
    if (rr) { rr.timeline = rr.timeline || []; rr.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🧾 ارجاع فاکتور رسمی به حسابدار (پس از برنده‌شدن — هر مرحله)' + (comp ? ' — مبنای ریالی ' + comp.no + compLb + rateLb : '') }); sfSave(list); }
    try { audit('پرونده‌های فروش', 'ارجاع فاکتور رسمی ' + r.wonOffer + ' از پرونده ' + (r.inqNo || cd) + ' به حسابدار' + (comp ? ' — مبنای ریالی ' + comp.no + compLb + ' (نرخ ' + rialRate + ')' : ''), cd); } catch (e) {}
    if (typeof notify === 'function') {
      try { notify({ toRoles: ['accountant'], title: '🧾 پرونده ' + (r.inqNo || cd) + ' — مبنای ریالی ' + rialBasis + ' برای صدور فاکتور رسمی ارجاع شد', body: 'خریدار: ' + (r.buyerCo || '-') + (comp ? ' — پیشنهاد ارزی مبدأ: ' + o.no + ' (' + o.currency + ')' + compLb + rateLb : '') + ' — مبنای ریالی در پنل فاکتورها قابل مشاهده است', kind: 'inv_ref', channels: ['cart'], link: { panel: 'inv' }, actionable: true }); } catch (e2) {}
    }
    return { ok: true };
  };
  /* v34.7.76 (INV-RIAL-BASIS): موفقیت ارجاع — پیامک/توست/render (برای مسیر عادی و پس از ساخت ریالی)
     v34.37.0: پرسشِ پیامک از اینجا برداشته شد. آن confirm بعد از ثبتِ قطعی می‌آمد و
     کاربر آن را «تایید ارجاع» می‌فهمید. تصمیم پیامک حالا داخل مودال تایید گرفته
     می‌شود و به‌صورت آرگومان صریح به اینجا می‌رسد. */
  window.sfInvoiceRefFinish = function (cd, sendSms) {
    if (typeof ptfToast === 'function') ptfToast('🧾 برای حسابدار ارجاع شد — مرحله پرونده: در حال صدور فاکتور', 'ok');
    if (sendSms && typeof smsSendSingle === 'function') {
      var accs = getData('ptf_crm_users').filter(function (u) { return u.roleId === 'accountant' && u.mobile; });
      if (!accs.length) alert('⚠️ کاربری با نقش حسابدار و شماره موبایل ثبت نشده');
      accs.forEach(function (u) {
        smsSendSingle(u.mobile, 'حسابدار محترم شرکت پیشرو تجهیز فرتاک،\nمبنای ریالی پرونده جهت صدور فاکتور رسمی به کارتابل شما ارجاع شد.\nhttps://pishtaj.ir/crm/', function (d) { addLog(d.ok && d.sent ? 'پیامک ارجاع فاکتور ارسال شد' : 'پیامک ارجاع فاکتور در صف قرار گرفت'); });
      });
    }
    if (typeof renderDeals === 'function') renderDeals();
  };
  function sfInvRefWhyFa(why) {
    return ({
      role: '⛔ فقط نقش‌های ارشد می‌توانند ارجاع فاکتور بدهند.',
      already: 'ℹ️ این پرونده قبلا برای فاکتور ارجاع شده است.',
      nofile: '⛔ پرونده برنده یافت نشد.', nooffer: '⛔ پیشنهاد برنده پرونده یافت نشد.'
    })[why] || '⛔ ارجاع ممکن نیست';
  }
  /* v34.37.0 (INV-REF-CONFIRM): مودال تایید — خلاصهٔ کامل آنچه ثبت خواهد شد،
     هشدار صریح دربارهٔ بازگشت‌پذیری، و تصمیم پیامک در همین‌جا (نه بعد از ثبت). */
  window.sfInvoiceRefConfirm = function (cd, rialBasisNo) {
    var plan = window.sfInvoiceRefPlan(cd, rialBasisNo);
    if (!plan.ok) { alert(sfInvRefWhyFa(plan.why)); return; }
    var fa = function (n) { return (+n || 0).toLocaleString('fa-IR'); };
    var row = function (lb, val) {
      return '<div style="display:flex;gap:8px;padding:5px 0;border-bottom:1px dashed var(--brd,#e2e8f0);font-size:12.5px">' +
        '<span style="color:#64748b;min-width:150px">' + lb + '</span><span style="flex:1;font-weight:700">' + val + '</span></div>';
    };
    var basisLb = plan.rialBasisKind === 'registered' ? 'پیشنهاد ریالی ثبت‌شدهٔ پرونده'
      : plan.rialBasisKind === 'companion' ? 'نسخهٔ ریالی همراه (ابزار تبدیل)'
      : plan.rialBasisKind === 'explicit' ? 'انتخاب کاربر' : 'خود پیشنهاد (ریالی)';
    var html = '<div class="md-b" id="sfInvRefConfirmDlg" style="display:grid;z-index:2650" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:600px;max-height:92vh;overflow:auto">' +
      '<h3>🧾 تایید ارجاع فاکتور رسمی به حسابدار</h3>' +
      '<div style="background:#fff7ed;border:1px solid #fdba74;border-radius:10px;padding:9px 12px;font-size:12px;color:#9a3412;margin-bottom:10px">' +
      '⚠️ پس از ارجاع، پرونده در کارتابل حسابدار قرار می‌گیرد و مرحلهٔ آن به «در حال صدور فاکتور» می‌رود. ' +
      '<b>لغو این ارجاع فقط تا پیش از ثبت فاکتور و فقط توسط ادمین/رئیس هیئت‌مدیره ممکن است.</b> اعداد زیر را کنترل کنید.</div>' +
      '<div style="background:#f8fafc;border:1px solid var(--brd,#e2e8f0);border-radius:10px;padding:8px 12px;margin-bottom:10px">' +
      row('پرونده', escP(plan.caseNo)) +
      row('خریدار', escP(plan.buyerCo || '—')) +
      row('پیشنهاد برنده', '<span dir="ltr">' + escP(plan.offerNo) + '</span>' + (plan.isFx ? ' <span style="color:#0e7490">(' + escP(plan.currency) + ')</span>' : '')) +
      (plan.isFx ? row('مبلغ ارزی', '<span dir="ltr">' + (+plan.totalFx || 0).toLocaleString('en-US') + ' ' + escP(plan.currency) + '</span>') : '') +
      row('مبنای ریالی صدور فاکتور', '<span dir="ltr">' + escP(plan.rialBasis) + '</span> <small style="color:#64748b;font-weight:400">— ' + basisLb + '</small>') +
      (plan.rialRate ? row('نرخ تسعیر', fa(plan.rialRate) + ' ریال' + (plan.rialRateDerived ? ' <small style="color:#b45309;font-weight:400">(برگرفته از جمع سند ریالی)</small>' : '')) : '') +
      row('جمع ریالی', '<span style="color:#065f46">' + fa(plan.rialTotal) + ' ریال</span>') +
      '</div>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:12.5px;cursor:pointer;margin-bottom:12px">' +
      '<input type="checkbox" id="sfInvRefSms"> 📱 پیامک اطلاع‌رسانی هم برای حسابدار ارسال شود</label>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button class="bt bt-o" onclick="document.getElementById(\'sfInvRefConfirmDlg\').remove()">انصراف</button>' +
      '<button class="bt" onclick="sfInvoiceRefDo(\'' + ptfOnClickArg(cd) + '\',\'' + ptfOnClickArg(rialBasisNo || '') + '\')">🧾 تایید و ارجاع به حسابدار</button></div>' +
      '</div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
  };
  /* اجرای واقعی پس از تایید کاربر در مودال */
  window.sfInvoiceRefDo = function (cd, rialBasisNo) {
    var smsEl = document.getElementById('sfInvRefSms');
    var sendSms = !!(smsEl && smsEl.checked);
    var dlg = document.getElementById('sfInvRefConfirmDlg');
    if (dlg) dlg.remove();
    var res = sfInvoiceRefCommit(cd, rialBasisNo || '');
    if (!res.ok) { alert(sfInvRefWhyFa(res.why)); return; }
    sfInvoiceRefFinish(cd, sendSms);
  };
  window.sfInvoiceRef = function (cd) {
    var res = window.sfInvoiceRefPlan(cd);
    if (!res.ok) {
      if (res.why === 'need_rial') { sfInvoiceRefRialPrompt(cd, res.offerNo, res.currency, res.totalFx); return; }
      if (res.why === 'pick_rial') { sfInvoiceRefPickRial(cd, res); return; }
      alert(sfInvRefWhyFa(res.why));
      return;
    }
    /* v34.37.0: هیچ نوشتنی تا وقتی کاربر در مودال تایید نکند */
    window.sfInvoiceRefConfirm(cd);
  };
  /* v34.31.0 (FX-RIAL-REF): چند پیشنهاد ریالی ثبت‌شده در پرونده — کاربر یکی را
     به‌عنوان مبنای صدور فاکتور انتخاب می‌کند؛ نرخ تسعیر از جمع همان سند برگرفته می‌شود. */
  window.sfInvoiceRefPickRial = function (cd, res) {
    var rows = (res.candidates || []).map(function (c, i) {
      var stLb = c.st === 'sent' ? ' — ارسال‌شده برای کارفرما' : c.st === 'draft' ? ' — پیش‌نویس' : c.st === 'won' ? ' — برنده' : '';
      return '<label style="display:flex;gap:8px;align-items:center;border:1px solid var(--brd,#e2e8f0);border-radius:10px;padding:8px 10px;margin-bottom:6px;cursor:pointer;font-size:12.5px">' +
        '<input type="radio" name="sfIrPick" value="' + escP(c.no) + '" ' + (i === 0 ? 'checked' : '') + '>' +
        '<span style="flex:1"><b dir="ltr">' + escP(c.no) + '</b>' + (c.t ? ' <small style="color:#64748b">— ' + escP(String(c.t)) + '</small>' : '') +
        '<br><small>جمع: ' + (+c.total || 0).toLocaleString('fa-IR') + ' ریال' + escP(stLb) + '</small></span></label>';
    }).join('');
    var html = '<div class="md-b" id="sfIrPickDlg" style="display:grid;z-index:2600" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:560px">' +
      '<h3>💱 انتخاب پیشنهاد ریالی برای صدور فاکتور</h3>' +
      '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:8px 12px;font-size:12px;color:#0c4a6e;margin-bottom:10px">پیشنهاد برندهٔ پرونده <b dir="ltr">' + escP(res.offerNo) + '</b> (' + escP(res.currency) + ') ارزی است و ' + (res.candidates || []).length + ' پیشنهاد ریالی در پرونده ثبت شده است. یکی را به‌عنوان مبنای ریالی صدور فاکتور انتخاب کنید تا حسابدار فاکتور ریالی را با نرخ تسعیر همان سند بزند.</div>' +
      rows +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="document.getElementById(\'sfIrPickDlg\').remove()">انصراف</button>' +
      '<button class="bt" style="background:#0e7490" onclick="sfInvoiceRefPickRialDo(\'' + ptfOnClickArg(cd) + '\')">🧾 ارجاع با سند ریالی انتخابی</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
  };
  window.sfInvoiceRefPickRialDo = function (cd) {
    var sel = document.querySelector ? document.querySelector('input[name="sfIrPick"]:checked') : null;
    var no = sel ? sel.value : '';
    if (!no) { alert('یکی از پیشنهادهای ریالی را انتخاب کنید'); return; }
    var dlg = document.getElementById('sfIrPickDlg');
    if (dlg) dlg.remove();
    /* v34.37.0 (INV-REF-CONFIRM): انتخاب سند ریالی «تاییدِ ارجاع» نیست — مودال تایید
       با همان سند انتخاب‌شده باز می‌شود تا کاربر نرخ و جمع را هم ببیند. */
    window.sfInvoiceRefConfirm(cd, no);
  };
  /* v34.7.76 (INV-RIAL-BASIS): ارجاع پیشنهاد ارزیِ بدون نسخهٔ ریالی — ابتدا نرخ تسعیر گرفته
     می‌شود، نسخهٔ ریالی ساخته و سپس همان به حسابدار ارجاع می‌شود. */
  window.sfInvoiceRefRialPrompt = function (cd, offerNo, currency, totalFx) {
    var o = null;
    if (offerNo) {
      var _oList = getData('ptf_crm_offers') || [];
      for (var _oi = 0; _oi < _oList.length; _oi++) {
        if (_oList[_oi] && String(_oList[_oi].no) === String(offerNo)) { o = _oList[_oi]; break; }
      }
    }
    if (!o) { alert('پیشنهاد برنده یافت نشد'); return; }
    var L = (window._ptfFxLive && window._ptfFxLive.rates) || {};
    var liveRate = currency === 'USD' ? (+L.usd_free || 0) : currency === 'EUR' ? (+L.eur_free || 0) : currency === 'CNY' ? (+L.cny_free || 0) : 0;
    var defRate = (+o.fxRateRef > 0) ? +o.fxRateRef : liveRate;
    var dateInp = (typeof ptfDateInput === 'function')
      ? ptfDateInput('sfIrDateJ', o.dateEn || new Date().toISOString().slice(0, 10))
      : '<input type="text" id="sfIrDateJ" value="' + escP(o.dateEn || '') + '" style="direction:ltr">';
    var html = '<div class="md-b" id="sfIrDlg" style="display:grid;z-index:2600" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:520px">' +
      '<h3>💱 تبدیل به ریالی و ارجاع فاکتور</h3>' +
      '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:8px 12px;font-size:12px;color:#0c4a6e;margin-bottom:10px">پیشنهاد ارزی <b dir="ltr">' + escP(offerNo) + '</b> (' + escP(currency) + ') نسخهٔ ریالی ندارد. برای ارجاع به حسابدار ابتدا نرخ تسعیر وارد شود تا نسخهٔ ریالی ساخته و همان ارجاع شود.</div>' +
      '<div style="font-size:12.5px;background:#f8fafc;border:1px solid var(--brd,#e2e8f0);border-radius:10px;padding:8px 12px;margin-bottom:10px">مبلغ پیشنهاد ارزی: <b dir="ltr">' + ((+totalFx || 0).toLocaleString('en-US') + ' ' + escP(currency)) + '</b></div>' +
      '<div class="fld"><label>نرخ تسعیر (ریال به‌ازای هر ' + escP(currency) + ') *</label><input type="text" inputmode="numeric" data-money="1" autocomplete="off" id="sfIrRate" value="' + (defRate ? (+defRate).toLocaleString('en-US') : '') + '" style="direction:ltr"><small style="color:#64748b">نرخ آزاد لحظه‌ای: ' + (liveRate ? (+liveRate).toLocaleString('fa-IR') + ' ریال' : 'در دسترس نیست') + '</small></div>' +
      '<div class="fld"><label>تاریخ نسخهٔ ریالی (شمسی — پیش‌فرض: تاریخ پیشنهاد ارزی)</label>' + dateInp + '</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt bt-o" onclick="document.getElementById(\'sfIrDlg\').remove()">انصراف</button>' +
      '<button class="bt" style="background:#0e7490" onclick="sfInvoiceRefRialDo(\'' + ptfOnClickArg(cd) + '\',\'' + ptfOnClickArg(offerNo) + '\')">💱 ساخت ریالی و ارجاع</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
  };
  window.sfInvoiceRefRialDo = function (cd, offerNo) {
    var rate = (typeof ptfNum === 'function') ? ptfNum(((document.getElementById('sfIrRate') || {}).value || '')) : 0;
    var jRaw = ((document.getElementById('sfIrDateJ') || {}).value || '').trim();
    var dateISO = (typeof ptfJToISO === 'function') ? ptfJToISO(jRaw) : jRaw;
    if (!(rate > 0)) { alert('نرخ تسعیر معتبر وارد کنید'); return; }
    if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) { alert('تاریخ نسخهٔ ریالی را به‌صورت شمسی (مثل 1405/04/19) وارد کنید.'); return; }
    var dlg = document.getElementById('sfIrDlg');
    if (dlg) dlg.remove();
    if (typeof window.ptfOfferRialConvertCommit !== 'function') { alert('ماژول تبدیل ارزی بارگذاری نشده است'); return; }
    window.ptfOfferRialConvertCommit(offerNo, rate, dateISO, function (res) {
      if (!res || !res.ok) { alert(typeof window.ptfOfferRialWhyFa === 'function' ? window.ptfOfferRialWhyFa(res && res.why) : ('ساخت نسخهٔ ریالی ناموفق بود')); return; }
      /* v34.37.0 (INV-REF-CONFIRM): نسخهٔ ریالی ساخته شد — ولی ارجاع هنوز ثبت نشده؛
         کاربر باید نرخ و جمع نهایی را در مودال تایید ببیند و تایید کند. */
      window.sfInvoiceRefConfirm(cd, res.no);
    });
  };

  window.sfQcUpload = function (cd, qcCd) {
    var html = '<div class="md-b" style="display:grid;z-index:2600" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:460px"><h3>📎 پیوست رکورد QC</h3><div id="sfQcUp"></div><div style="text-align:left;margin-top:10px"><button class="bt" onclick="this.closest(\'.md-b\').remove();if(typeof renderDeals===\'function\')renderDeals()">تمام</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
    attachUploadWidget('sfQcUp', 'salesfiles-qc/' + cd, function (f) {
      var list = sfAll();
      var r = list.filter(function (x) { return x.cd === cd; })[0];
      if (!r) return;
      var ev = (r.qcEvents || []).filter(function (x) { return x.cd === qcCd; })[0];
      if (!ev) return;
      f._id = f._id || genCode('DOC');
      ev.files = ev.files || []; ev.files.push(f);
      r.docs = r.docs || [];
      if (f.key && !r.docs.some(function (d) { return d.key === f.key; })) r.docs.push({ _id: f._id, name: 'QC — ' + f.name, key: f.key, size: f.size || 0, t: faDate(), by: curSession().name, note: 'سند کنترل کیفیت/بازرسی', sourceKind: 'qc', sourceCd: qcCd });
      sfSave(list);
      if (typeof ptfToast === 'function') ptfToast('سند QC به پرونده پیوست شد', 'ok');
    });
  };

  function sfEventByKind(r, kind, eventCd) {
    var key = kind === 'ship' ? 'shipEvents' : 'qcEvents';
    return (r[key] || []).filter(function (x) { return x.cd === eventCd; })[0];
  }

  window.sfEventFileDeleteCommit = function (cd, kind, eventCd, fileIdx, reason) {
    var list = sfAll(); var r = list.filter(function (x) { return x.cd === cd; })[0];
    var ev = r && sfEventByKind(r, kind, eventCd); var f = ev && (ev.files || [])[fileIdx];
    if (!r || !ev || !f) return null;
    ev.files.splice(fileIdx, 1);
    if (f && f.key) {
      r._deletedFileKeys = r._deletedFileKeys || [];
      if (r._deletedFileKeys.indexOf(f.key) < 0) r._deletedFileKeys.push(f.key);
    }
    r.docs = (r.docs || []).filter(function (d) { return !f.key || d.key !== f.key; });
    r.documentAudit = r.documentAudit || [];
    r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'delete-file', kind: kind, ref: eventCd, reason: reason, before: JSON.parse(JSON.stringify(f)) });
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🗑 حذف فایل ' + (f.name || '') + ' از ' + eventCd + ' — ' + reason });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'حذف فایل ' + (f.name || '') + ' از ' + eventCd + ' — ' + reason, cd); } catch (e) {}
    if (typeof renderDeals === 'function') renderDeals();
    return f;
  };

  window.sfEventFileDelete = function (cd, kind, eventCd, fileIdx) {
    var reason = prompt('دلیل حذف فایل را وارد کنید (الزامی):', 'فایل اشتباه');
    if (reason === null) return;
    reason = reason.trim(); if (!reason) { alert('دلیل حذف الزامی است.'); return; }
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    var ev = r && sfEventByKind(r, kind, eventCd); var f = ev && (ev.files || [])[fileIdx];
    if (!f) return;
    sfDeleteCloudThen([f.key], function () { sfEventFileDeleteCommit(cd, kind, eventCd, fileIdx, reason); });
  };

  window.sfEventFileReplace = function (cd, kind, eventCd, fileIdx) {
    if (typeof attachUploadWidget !== 'function') return;
    var folder = kind === 'ship' ? 'salesfiles-ship/' + cd : 'salesfiles-qc/' + cd;
    var html = '<div class="md-b" id="sfReplaceDlg" style="display:grid;z-index:2700" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:460px"><h3>♻️ جایگزینی نسخه مدرک</h3><p style="font-size:12px;color:#475569">نسخه قبلی در سابقه حسابرسی ثبت و فایل فعال با نسخه جدید جایگزین می‌شود.</p><div id="sfReplaceUp"></div><div style="text-align:left;margin-top:10px"><button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
    attachUploadWidget('sfReplaceUp', folder, function (newFile) {
      var list = sfAll(); var r = list.filter(function (x) { return x.cd === cd; })[0];
      var ev = r && sfEventByKind(r, kind, eventCd); var oldFile = ev && (ev.files || [])[fileIdx];
      if (!r || !ev || !oldFile) { sfDeleteCloud([newFile.key]); return; }
      newFile._id = genCode('DOC'); newFile.version = (+oldFile.version || 1) + 1; newFile.replaces = oldFile._id || oldFile.key || '';
      ev.files[fileIdx] = newFile;
      (r.docs || []).forEach(function (d) { if (oldFile.key && d.key === oldFile.key) { d.key = newFile.key; d.name = (kind === 'ship' ? 'ارسال — ' : 'QC — ') + newFile.name; d.size = newFile.size || 0; d._id = newFile._id; d.version = newFile.version; } });
      r.documentAudit = r.documentAudit || [];
      r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'replace-file', kind: kind, ref: eventCd, before: JSON.parse(JSON.stringify(oldFile)), after: JSON.parse(JSON.stringify(newFile)) });
      r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '♻️ جایگزینی فایل ' + (oldFile.name || '') + ' در ' + eventCd });
      sfSave(list);
      sfDeleteCloud([oldFile.key]).then(function (results) {
        var cleaned = !(results || []).some(function (x) { return !x || x.ok === false; });
        if (typeof ptfToast === 'function') ptfToast(cleaned ? 'نسخه مدرک جایگزین و فایل قدیمی پاک شد' : '⚠️ نسخه جدید فعال شد؛ پاک‌سازی فایل قدیمی نیاز به بررسی دارد.', cleaned ? 'ok' : 'warn');
      });
      var dlg = document.getElementById('sfReplaceDlg'); if (dlg) dlg.remove();
      try { audit('پرونده‌های فروش', 'جایگزینی نسخه مدرک ' + eventCd + ': ' + (oldFile.name || '') + ' ← ' + (newFile.name || ''), cd); } catch (e) {}
      if (typeof renderDeals === 'function') renderDeals();
    });
  };

  /* ---------- پنل ---------- */
  window.buildDeals = function () {
    /* MOB-030: تب‌های پرونده/فرصت پیش‌تر buttonهای inline و متغیر بر پایهٔ طول
       متن بودند؛ در 320px عنوان مهم tab بریده می‌شد. ساختار زیر یک tablist
       معنایی با tileهای هم‌اندازه در موبایل و segmented-control پایدار در desktop است. */
    var tab = window._sfTab === 'oppo' ? 'oppo' : 'files';
    var nOppo = (typeof window.ptfOppoCount === 'function') ? window.ptfOppoCount() : 0;
    var oppoView = window._sfOppoView === 'customer' ? 'customer' : 'inq';
    var oppoCountText = nOppo ? (+nOppo).toLocaleString('fa-IR') : '';

    function tb(id, icon, title, meta) {
      var on = tab === id;
      var label = id === 'files'
        ? 'پرونده‌ها، ابلاغ سفارش'
        : 'فرصت‌های فعال، رهگیری پیش از ابلاغ' + (nOppo ? '، ' + oppoCountText + ' فرصت فعال' : '');
      return '<button id="sfTab-' + id + '" type="button" class="sf-tab sf-tab-' + id + (on ? ' is-active' : '') + '"' +
        ' role="tab" aria-selected="' + (on ? 'true' : 'false') + '" aria-controls="sfDealContent"' +
        ' aria-label="' + label + '" title="' + label + '" tabindex="' + (on ? '0' : '-1') + '"' +
        ' onclick="sfSetTab(\'' + id + '\')" onkeydown="sfTabKeydown(event,\'' + id + '\')">' +
        '<span class="sf-tab-icon" aria-hidden="true">' + icon + '</span>' +
        '<span class="sf-tab-copy"><span class="sf-tab-title">' + title + '</span><span class="sf-tab-meta">' + meta + '</span></span>' +
        (id === 'oppo' && nOppo ? '<span class="sf-tab-count" aria-hidden="true">' + oppoCountText + '</span>' : '') +
        '</button>';
    }
    function ov(id, icon, title, meta) {
      var on = oppoView === id;
      var label = title + '؛ ' + meta;
      return '<button id="sfOppoView-' + id + '" type="button" class="sf-oppo-view sf-oppo-view-' + id + (on ? ' is-active' : '') + '"' +
        ' role="tab" aria-selected="' + (on ? 'true' : 'false') + '" aria-controls="dealWrap"' +
        ' aria-label="' + label + '" title="' + label + '" tabindex="' + (on ? '0' : '-1') + '"' +
        ' onclick="sfSetOppoView(\'' + id + '\')" onkeydown="sfOppoViewKeydown(event,\'' + id + '\')">' +
        '<span class="sf-oppo-view-icon" aria-hidden="true">' + icon + '</span>' +
        '<span class="sf-oppo-view-copy"><span class="sf-oppo-view-title">' + title + '</span><span class="sf-oppo-view-meta">' + meta + '</span></span>' +
        '</button>';
    }

    return '<div class="ph sf-head"><h3>📁 پرونده‌های فروش</h3>' +
      '<div class="sb2 sf-search"><input type="text" id="sfSrch" placeholder="جستجو: شماره درخواست، کارفرما..." aria-label="جست‌وجو در پرونده‌ها و فرصت‌های فروش" oninput="renderDeals()" style="flex:1"></div></div>' +
      '<div class="sf-tabs" role="tablist" aria-label="بخش پرونده‌های فروش">' +
      tb('files', '📁', 'پرونده‌ها', 'ابلاغ سفارش') +
      tb('oppo', '🎯', 'فرصت‌های فعال', 'رهگیری پیش از برد') +
      '</div>' +
      '<section id="sfDealContent" class="sf-deal-content sf-deal-content-' + tab + '" role="tabpanel" aria-labelledby="sfTab-' + tab + '">' +
      (tab === 'files'
        ? '<div class="sf-context sf-context-files" role="note"><span class="sf-context-icon" aria-hidden="true">ℹ️</span><span>پرونده فروش فقط با ثبت «🏆 برنده» پیشنهاد مالی (ابلاغ سفارش) ساخته می‌شود؛ هر ابلاغ یک پرونده با همهٔ اسناد است و پس از مختومه/تسویه به بایگانی می‌رود.</span></div>'
        : '<div class="sf-context sf-context-oppo" role="note"><span class="sf-context-icon" aria-hidden="true">🎯</span><span>درخواست‌های دارای پیشنهادِ هنوز برنده‌نشده را برای مهلت و نتیجه رهگیری کنید؛ با برد CO خودکار پرونده می‌شوند و باخت با دلیل استاندارد به گزارش Win/Loss می‌رود.</span></div>' +
          '<div class="sf-oppo-switcher"><span id="sfOppoViewLabel" class="sf-oppo-switcher-label">نمای فرصت‌ها</span>' +
          '<div class="sf-oppo-views" role="tablist" aria-labelledby="sfOppoViewLabel">' +
          ov('inq', '📋', 'بر اساس درخواست', 'هر درخواست') +
          ov('customer', '🤝', 'بر اساس مشتری', 'تجمیع مشتری') +
          '</div></div>') +
      '<div id="dealWrap"></div></section>';
  };

  var sfRenderSeq = 0;
  function sfRenderPanel(focusId) {
    /* تغییر DOM را یک tick بعد از pointer/keyboard event انجام می‌دهیم؛ در غیر این
       صورت button در میانهٔ click از زیر انگشت حذف می‌شد. token نیز clickهای پشت‌سرهم
       را به آخرین مقصد coalesce می‌کند. */
    var token = ++sfRenderSeq;
    var redraw = function () {
      if (token !== sfRenderSeq) return;
      var p = document.getElementById('panels');
      /* اگر کاربر پیش از redraw به پنل دیگری رفته، نباید timer کوتاه، صفحهٔ تازه را
         با پرونده‌های فروش جایگزین کند. */
      if (!p || !p.querySelector('#sfDealContent')) return;
      p.innerHTML = buildDeals();
      renderDeals();
      if (!focusId) return;
      var restoreFocus = function () {
        if (token !== sfRenderSeq) return;
        var control = document.getElementById(focusId);
        if (control && typeof control.focus === 'function') control.focus();
      };
      if (window.requestAnimationFrame) window.requestAnimationFrame(restoreFocus);
      else setTimeout(restoreFocus, 0);
    };
    if (typeof window.setTimeout === 'function') window.setTimeout(redraw, 0);
    else redraw();
  }

  window.sfSetTab = function (t) {
    window._sfTab = t === 'oppo' ? 'oppo' : 'files';
    sfRenderPanel('sfTab-' + window._sfTab);
  };
  window.sfSetOppoView = function (v) {
    window._sfOppoView = v === 'customer' ? 'customer' : 'inq';
    sfRenderPanel('sfOppoView-' + window._sfOppoView);
  };

  /* Tab/Shift+Tab هنوز رفتار طبیعی button را دارند؛ فلش‌ها/Home/End بین tabهای
     هم‌سطح حرکت می‌کنند. در RTL، ArrowLeft به tile بعدیِ قابل‌مشاهده می‌رود. */
  function sfTabTarget(event, current, ids) {
    if (!event) return '';
    var key = event.key;
    var at = ids.indexOf(current);
    if (at < 0) return '';
    var next = at;
    if (key === 'ArrowLeft' || key === 'ArrowDown') next = (at + 1) % ids.length;
    else if (key === 'ArrowRight' || key === 'ArrowUp') next = (at - 1 + ids.length) % ids.length;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = ids.length - 1;
    else return '';
    event.preventDefault();
    return ids[next];
  }
  window.sfTabKeydown = function (event, current) {
    var next = sfTabTarget(event, current, ['files', 'oppo']);
    if (next) window.sfSetTab(next);
  };
  window.sfOppoViewKeydown = function (event, current) {
    var next = sfTabTarget(event, current, ['inq', 'customer']);
    if (next) window.sfSetOppoView(next);
  };

  window.renderDeals = function () {
    var el = document.getElementById('dealWrap');
    if (!el) return;
    /* v34.38.14 (CASE-UNIQUENESS): جاروی «یک پرونده = یک محل» — با throttle تا حلقه
       نشود؛ نسخه‌های زندهٔ تکراریِ بایگانی‌شده را پیش از رندر حذف می‌کند. */
    try {
      if (Date.now() - (window._sfUniqueSweepAt || 0) > 3000 && typeof window.ptfSalesfileUniquenessSweep === 'function') {
        window._sfUniqueSweepAt = Date.now();
        window.ptfSalesfileUniquenessSweep({ quiet: true });
      }
    } catch (eUS) {}
    var q = ((document.getElementById('sfSrch') || {}).value || '').trim().toLowerCase();
    /* v16.8 (US-404 فاز ۱) + US-435: تب فرصت‌ها با دو نمای درخواست/مشتری */
    if ((window._sfTab || 'files') === 'oppo') {
      if ((window._sfOppoView || 'inq') === 'customer' && typeof window.ptfOppoRenderByCustomer === 'function') { window.ptfOppoRenderByCustomer(el, q); return; }
      if (typeof window.ptfOppoRender === 'function') { window.ptfOppoRender(el, q); return; }
      el.innerHTML = '<div style="color:#94a3b8;text-align:center;padding:20px">ماژول فرصت‌ها بارگذاری نشده — یک بار رفرش کنید</div>';
      return;
    }
    var list = sfAll().filter(function (r) {
      if (r.st === 'archived') return false;
      /* v16.8 (US-404): پرونده = فقط ابلاغ‌شده (wonOffer) — رکوردهای قدیمی دارای فاکتور هم از باب احتیاط پرونده می‌مانند.
         رکوردهای قدیمی بدون برد حذف نمی‌شوند (مهاجرت نرم) — در تب فرصت‌ها نمایندگی می‌شوند و با برد، همین رکورد پرونده می‌شود.
         v34.38.14: پروندهٔ «به جریان افتاده از بایگانی» (restoredFrom) — حتی مختومهٔ
         بدون فاکتور (بدون wonOffer) — باید در فهرست فروش دیده شود تا کار ادامه یابد. */
      if (!r.wonOffer && !r.restoredFrom && !(r.inqNo && sfHasInvoice(r))) return false;
      return !q || ((r.inqNo || '') + ' ' + (r.buyerCo || '') + ' ' + ((typeof ptfCustFaByEn === 'function') ? ptfCustFaByEn(r.buyerCo) : '') + ' ' + (r.offerNo || '')).toLowerCase().indexOf(q) > -1; /* v34.18.0: جستجو با نام فارسی هم */
    });
    var h = '';
    list.forEach(function (r) {
      var inqKey = r.inqNo || r.offerNo || r.cd; // سازگاری با رکوردهای قدیمی (offerNo محور)
      var d = sfDocsOf(r.inqNo ? r : { inqNo: '', docs: r.docs || [] });
      var nDocs = d.offers.length + d.letters.length + d.invoices.length + d.misc.length + (d.supply || []).length + (r.shipEvents || []).length + (r.qcEvents || []).length; /* رویداد تخصصی یک‌بار شمرده می‌شود */
      var hasInv = r.inqNo ? sfHasInvoice(r) : false;
      var lossBadge = (typeof ptfProjectLossBadge === 'function') ? ptfProjectLossBadge(r) : '';
      var open = window._sfOpen === r.cd;
      /* v14.8: بج تاریخ تحویل تعهدی — قرمز=گذشته/امروز، نارنجی=نزدیک */
      var dueSt = (typeof ptfSfDueState === 'function') ? ptfSfDueState(r) : null;
      /* v19.2: بج مرحله ۱۲گانه — مشتق از سیگنال‌های واقعی، منبع واحد sfStageOf */
      var stgN = (typeof sfStageOf === 'function') ? sfStageOf(r) : 0;
      var stgBadge = stgN ? ' | <span style="color:#0e7490;font-weight:800">' + escP((typeof sfStageLabel === 'function' ? sfStageLabel(r) : '')) + ' <small style="color:#94a3b8">(' + stgN + '/12)</small></span>' : '';
      var dueBadge = r.dueISO
        ? ' | <span style="color:' + (dueSt === 'red' ? '#dc2626;font-weight:800' : dueSt === 'orange' ? '#d97706;font-weight:800' : '#64748b') + '">' +
          (dueSt === 'red' ? '🚚⏰ تحویل تعهدی: ' + escP(r.dueISO) + ' — سررسید/تاخیر!' : dueSt === 'orange' ? '🚚⏳ تحویل تعهدی نزدیک: ' + escP(r.dueISO) : '🚚 تحویل تعهدی: ' + escP(r.dueISO)) + '</span>'
        : '';
      h += '<div id="sfDeal-' + escP(r.cd) + '" data-ptf-nav="deal:' + escP(r.cd) + '" style="background:var(--crd,#fff);border:1px solid var(--brd);border-radius:14px;margin-bottom:8px;overflow:hidden' + (dueSt === 'red' ? ';border-color:#fca5a5' : '') + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 14px;cursor:pointer;flex-wrap:wrap' + (dueSt === 'red' ? ';background:#fef2f2' : dueSt === 'orange' ? ';background:#fffbeb' : '') + '" onclick="sfToggle(\'' + ptfOnClickArg(r.cd) + '\')">' +
        '<div style="font-size:13px"><b dir="ltr">' + escP(inqKey) + '</b> — ' + (function () { /* v34.18.0: نام فارسی + انگلیسی زیر هم */
          var p = (typeof ptfCustNamePair === 'function') ? ptfCustNamePair('', r.buyerCo) : { fa: r.buyerCo || '-', en: '' };
          return (typeof ptfCustCellHtml === 'function') ? ptfCustCellHtml(p.fa, p.en, '') : escP(p.fa);
        })() +
        '<div style="font-size:11px;color:#64748b;margin-top:2px">' + nDocs + ' سند منضم | ایجاد: ' + escP(r.t || '') + stgBadge + (hasInv ? ' | <span style="color:#059669">🧾 فاکتور ثبت شده</span>' : '') + dueBadge + (lossBadge ? ' | ' + lossBadge : '') + '</div></div>' +
        '<span style="font-size:13px;color:#94a3b8">' + (open ? '▲' : '▼') + '</span></div>' +
        (open ? sfDrawerHtml(r, d, hasInv) : '') +
        '</div>';
    });
    el.innerHTML = h || '<div style="text-align:center;color:#94a3b8;padding:24px">پرونده‌ای نیست — با ثبت «🏆 برنده» روی پیشنهاد مالی (ابلاغ سفارش)، خودکار ساخته می‌شود. درخواست‌های در جریان را در تب «🎯 فرصت‌های فعال» ببینید.</div>';
  };


  window.sfDrawerSetPane = function (cd, pane, ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    window._sfDrawerPane = pane || 'sum';
    var root = document.getElementById('sfDrawer-' + cd);
    if (!root) { if (typeof renderDeals === 'function') renderDeals(); return; }
    root.querySelectorAll('[data-sf-pane]').forEach(function (el) {
      el.style.display = el.getAttribute('data-sf-pane') === pane ? '' : 'none';
    });
    root.querySelectorAll('[data-sf-pane-btn]').forEach(function (b) {
      var on = b.getAttribute('data-sf-pane-btn') === pane;
      b.style.background = on ? '#0e7490' : '#f1f5f9';
      b.style.color = on ? '#fff' : '#334155';
      b.style.borderColor = on ? '#0e7490' : '';
    });
  };
  window.sfToggle = function (cd) {
    window._sfOpen = window._sfOpen === cd ? null : cd;
    renderDeals();
  };

  /* ---------- کشوی اسناد ---------- */
  function sfFinancialStrip(r, d) {
    var advTxt = 'هنوز دریافت قطعی ثبت نشده', advState = '#b45309';
    try {
      /* v35: فقط Receipt قطعیِ متصل به شناسه پرونده؛ advance پیشنهاد منبع پول نیست. */
      var _caseId = String(r._id || r.cd || '');
      var _receipts = (getData('ptf_crm_case_receipts') || []).filter(function (x) {
        return x && x.caseId === _caseId && x.status === 'posted' && !x.voided;
      });
      var recv = _receipts.reduce(function (s, x) { return s + (+x.amountIRR || +x.amt || 0); }, 0);
      var credit = _receipts.reduce(function (s, x) { return s + (+x.creditRemainIRR || 0); }, 0);
      if (recv > 0) {
        advTxt = recv.toLocaleString('fa-IR') + ' ریال دریافت قطعی' + (credit > 0 ? ' — بستانکاری: ' + credit.toLocaleString('fa-IR') : '');
        advState = '#059669';
      }
    } catch (e) {}
    var rb = (typeof ptfRealBuyStatus === 'function') ? ptfRealBuyStatus(r.inqNo) : { total: 0, done: 0, has: false };
    /* v34.39.15 (REALBUY-FINANCE-BADGE): وضعیت لینک مالی خرید — فقط نمایش؛
       ریشهٔ «خرید ثبت شد ولی در تراز نیست» را روی نوار پرونده شفاف می‌کند. */
    var rf = { total: 0, linked: 0, unlinked: 0, unlinkedAmount: 0 };
    try { if (typeof window.ptfRealBuyFinanceStatus === 'function' && r.inqNo) rf = window.ptfRealBuyFinanceStatus(r.inqNo) || rf; } catch (eRf) {}
    var buyBadge;
    if (!rb.has) {
      buyBadge = '<span style="background:#fff;border:1px solid #bbf7d0;border-radius:8px;padding:4px 8px;color:#166534">🛒 خرید واقعی: <b>هنوز شروع نشده</b></span>';
    } else {
      var qtyTxt = (rb.full || 0) + ' / ' + rb.total + ' قلم کامل' + (rb.partial ? ' — ' + rb.partial + ' قلم ناقص' : '');
      var finTxt = '';
      var finStyle = 'background:#fff;border:1px solid #bbf7d0;border-radius:8px;padding:4px 8px;color:#166534';
      if (rf.total > 0) {
        if (rf.unlinked > 0) {
          finStyle = 'background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:4px 8px;color:#9a3412';
          finTxt = ' | ⚠ ' + rf.linked + '/' + rf.total + ' لینک مالی — ' + rf.unlinked + ' بدون گردش (' + (+rf.unlinkedAmount || 0).toLocaleString('fa-IR') + ' ریال)';
        } else {
          finTxt = ' | ✅ ' + rf.linked + '/' + rf.total + ' لینک به حساب تأمین';
        }
      }
      buyBadge = '<span style="' + finStyle + '">🛒 خرید واقعی: <b>' + qtyTxt + finTxt + '</b></span>';
      /* دکمهٔ ترمیم یک‌کلیکی فقط وقتی خرید بدون لینک وجود دارد */
      if (rf.unlinked > 0 && typeof window.slRepairCashPurchaseLedger === 'function') {
        var inqArg = (typeof ptfOnClickArg === 'function') ? ptfOnClickArg(r.inqNo || '') : String(r.inqNo || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        buyBadge += '<button type="button" class="bt bt-o" style="font-size:11px;padding:3px 8px;background:#fff7ed;border-color:#fdba74;color:#9a3412" title="ثبت خریدهای بدون لینک در حساب تأمین‌کننده" onclick="event.stopPropagation();if(typeof slRepairCashPurchaseLedger===\'function\'){slRepairCashPurchaseLedger({inqNo:\'' + inqArg + '\'});}if(typeof renderDeals===\'function\')renderDeals();">🔧 ترمیم گردش</button>';
      }
    }
    var costSum = (typeof window.ptfDealCostSumIRR === 'function')
      ? window.ptfDealCostSumIRR(r)
      : (function (evs) {
          /* v34.29.8: ددوب بر اساس cd پیش از جمع — نوار مالی هر هزینه را یک‌بار می‌شمارد (fallback بدون helper) */
          var seen = {};
          return (evs || []).filter(function (x) {
            if (x && (x.fromAdvance || x.cat === 'advance' || /پیش.?پرداخت|prepay|advance/.test(String(x.desc || x.cat || '')))) return false;
            var k = x && (x.cd || x.pettyCd) || x;
            if (k && seen[k]) return false;
            if (k) seen[k] = 1;
            return true;
          }).reduce(function (s, x) { return s + (+x.amt || 0); }, 0);
        })(r.costEvents);
    var invCount = (d.invoices || []).length;
    var openAmt = (d.invoices || []).reduce(function (s, i) {
      var paid = (window.PTF && PTF.invPaidSum) ? PTF.invPaidSum(i) : ((i.payments || []).concat(i.pays || [])).reduce(function (z, p) { return z + (+p.amt || 0); }, 0);
      return s + Math.max(0, (+i.amount || 0) - paid);
    }, 0);
    var au = (typeof sfCloseAudit === 'function') ? sfCloseAudit(r) : { blockers: [], warns: [] };
    var ready = !au.blockers.length && openAmt <= 0.5;
    return '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:12px;padding:10px 12px;margin:8px 0 10px;font-size:12px">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<span style="background:#fff;border:1px solid #dbeafe;border-radius:8px;padding:4px 8px;color:' + advState + '">💰 دریافت قطعی مشتری: <b>' + escP(advTxt) + '</b></span>' +
      buyBadge +
      '<span style="background:#fff;border:1px solid #fde68a;border-radius:8px;padding:4px 8px;color:#92400e">➕ هزینه‌های مستقیم: <b>' + costSum.toLocaleString('fa-IR') + ' ریال</b></span>' +
      '<span style="background:#fff;border:1px solid #e9d5ff;border-radius:8px;padding:4px 8px;color:#6d28d9">🧾 فاکتورها: <b>' + invCount + '</b>' + (openAmt > 0 ? ' | باز: ' + openAmt.toLocaleString('fa-IR') + ' ریال' : ' | تسویه: کامل') + '</span>' +
      '<span style="background:' + (ready ? '#ecfdf5;color:#166534;border:1px solid #86efac' : '#fff7ed;color:#9a3412;border:1px solid #fdba74') + ';border-radius:8px;padding:4px 8px">🏁 آمادگی بایگانی: <b>' + (ready ? 'آماده' : 'نیازمند بررسی') + '</b></span>' +
      '</div></div>';
  }
  function sfDrawerHtml(r, d, hasInv) {
    function row(ic, tx, actions) {
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-bottom:1px dashed var(--brd);font-size:12.5px"><span>' + ic + ' ' + tx + '</span><span style="white-space:nowrap">' + (actions || '') + '</span></div>';
    }
    /* MOB-039: actionهای Post-Award به‌جای buttonهای رنگی/متغیر، یک contract
       مشخص icon + label + meta دارند. این helper فقط presentation را تغییر می‌دهد؛
       onclick و guardهای کسب‌وکار همان مسیر قبلی را حفظ می‌کنند. */
    function postAction(kind, icon, label, title, onClick, opt) {
      opt = opt || {};
      var extra = (opt.primary ? ' is-primary' : '') + (opt.wide ? ' is-wide' : '') + (opt.locked ? ' is-locked' : '');
      var meta = opt.meta ? '<span class="sf-post-award-meta">' + opt.meta + '</span>' : '';
      return '<button type="button" class="bt bt-o sf-post-award-action sf-post-award-' + kind + extra + '" data-sf-post-action="' + kind + '"' +
        ' title="' + escP(title || label) + '" aria-label="' + escP(title || label) + '" onclick="' + onClick + '">' +
        '<span class="sf-post-award-icon" aria-hidden="true">' + icon + '</span>' +
        '<span class="sf-post-award-copy"><span class="sf-post-award-label">' + label + '</span>' + meta + '</span></button>';
    }
    var pane = window._sfDrawerPane || 'sum';
    function paneBtn(id, lb) {
      var on = pane === id;
      return '<button type="button" data-sf-pane-btn="' + id + '" class="bt bt-o" style="flex:1;min-width:90px;padding:7px 8px;font-size:12px;font-weight:800;border-radius:9px;' +
        (on ? 'background:#0e7490;color:#fff;border-color:#0e7490' : 'background:#f1f5f9;color:#334155') +
        '" onclick="sfDrawerSetPane(\'' + ptfOnClickArg(r.cd) + '\',\'' + id + '\',event)">' + lb + '</button>';
    }
    var h = '<div id="sfDrawer-' + escP(r.cd) + '" style="padding:4px 14px 12px;border-top:1px solid var(--brd)">' + sfFinancialStrip(r, d) +
      '<div role="tablist" aria-label="بخش‌های پرونده" style="display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 10px">' +
      paneBtn('sum', '🧭 خلاصه') + paneBtn('docs', '📄 اسناد') + paneBtn('ops', '🧰 عملیات') + '</div>' +
      /* v34.39.86 (CASE-STATUS-PDF): فرم وضعیت کامل پرونده — یک دکمه، سند A4 (خلاصه + جزئیات) */
      '<div style="display:flex;justify-content:flex-end;margin:-4px 0 8px"><button type="button" class="bt bt-o" style="font-size:11.5px;padding:4px 10px;color:#0e7490;border-color:#a5f3fc" onclick="event.stopPropagation();sfCaseStatusPrint(\'' + ptfOnClickArg(r.cd) + '\')" title="فرم وضعیت پرونده — چاپ یا ذخیره PDF">🖨 فرم وضعیت پرونده</button></div>' +
      '<div data-sf-pane="docs" style="display:' + (pane === 'docs' ? '' : 'none') + '">';
    var KINDS = { TO: 'پیشنهاد فنی', CO: 'پیشنهاد مالی', TC: 'پیشنهاد فنی-مالی' };
    d.offers.forEach(function (o) {
      var offerLocked = o.no === r.wonOffer || o.st === 'won';
      h += row('📄', '<b dir="ltr">' + escP(o.no) + '</b> — ' + (KINDS[o.kind] || o.kind) + ((typeof window.ptfRialCompanionBadge === 'function') ? ' ' + window.ptfRialCompanionBadge(o) : '') + ((typeof window.ptfFxCompanionBadge === 'function') ? ' ' + window.ptfFxCompanionBadge(o) : '') + (o.rev ? ' <span style="color:#7c3aed">(آخرین رویژن: Rev.' + o.rev + ')</span>' : '') + ' — ' + escP(o.dt || o.dateFa || '') + (offerLocked ? ' <small style="color:#92400e">🔒 سند قطعی برد</small>' : ''),
        '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px" onclick="event.stopPropagation();offerQuickPreview(\'' + ptfOnClickArg(o.no) + '\')" title="پیش‌نمایش داخلی (با watermark)">👁 پیش‌نمایش</button> ' +
        '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#047857;border-color:#6ee7b7" onclick="event.stopPropagation();offerFormalPrint(\'' + ptfOnClickArg(o.no) + '\')" title="خروجی رسمی قابل ارسال — بدون watermark">🖨 PDF / چاپ</button> ' +
        (offerLocked ? '<span title="سند قطعی برد تغییرناپذیر است؛ اصلاح تجاری با رویژن/متمم انجام می‌شود" style="font-size:10.5px;color:#92400e">اصلاح با رویژن/متمم</span>' : '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#0e7490" onclick="event.stopPropagation();offerEdit(\'' + ptfOnClickArg(o.no) + '\')">✏️ اصلاح</button> <button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#dc2626" onclick="event.stopPropagation();offerDel(\'' + ptfOnClickArg(o.no) + '\')">🗑 حذف</button>'));
    });
    /* v17.1 (US-404 فاز ۲): استعلام‌های تامین — رهگیری کشف قیمت داخل خود پرونده */
    (d.supply || []).forEach(function (q2) {
      var nT = (q2.targets || []).length;
      var nR = (q2.targets || []).filter(function (t2) { return t2.st === 'replied'; }).length;
      h += row('🤖', '<b dir="ltr">' + escP(q2.no) + '</b> — استعلام تامین (' + (q2.items || []).length + ' قلم | ' + nT + ' تامین‌کننده | ' + nR + ' پاسخ)',
        '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px" onclick="event.stopPropagation();if(typeof rfqsOpen===\'function\')rfqsOpen(\'' + ptfOnClickArg(q2.no) + '\')">👁 مشاهده / اصلاح</button> <button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#dc2626" onclick="event.stopPropagation();if(typeof rfqsDel===\'function\')rfqsDel(\'' + ptfOnClickArg(q2.no) + '\')">🗑 حذف</button>');
    });
    d.letters.forEach(function (l) {
      var letterEdit = (l.kind === 'OUT' && (l.st === 'draft' || l.st === 'rejected')) ? '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#0e7490" onclick="event.stopPropagation();showLetterModal(\'' + ptfOnClickArg(l.cd) + '\')">✏️ اصلاح</button> ' : '';
      h += row('✉️', escP(l.no || l.cd) + ' — ' + escP(l.subject || '-') + ' <small style="color:#64748b">(' + escP(l.st || '') + ')</small>',
        (l.st === 'signed' ? '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#059669" onclick="event.stopPropagation();letPrint(\'' + ptfOnClickArg(l.cd) + '\',false,true)">با امضا</button> <button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#7c3aed" onclick="event.stopPropagation();letPrint(\'' + ptfOnClickArg(l.cd) + '\',false,false)">بدون امضا</button> ' : (l.st === 'registered' ? '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px" onclick="event.stopPropagation();letPrint(\'' + ptfOnClickArg(l.cd) + '\',false,false)">👁</button> ' : '')) + letterEdit + '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px;color:#dc2626" onclick="event.stopPropagation();letDel(\'' + ptfOnClickArg(l.cd) + '\')">🗑 حذف</button>');
    });
    d.invoices.forEach(function (i) {
      var act = '';
      if (i.isUnofficial) {
        // ARENA-2026-08-17 / گام ۱ (فاز ابطال ریشه‌کن): ابطال غیررسمی از مسیر ریشه‌کن جدید (نه مسیر سرور-محور رسمی).
        act = '<button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#d97706;border-color:#f59e0b" onclick="event.stopPropagation();unofficialInvoicePrint(\'' + ptfOnClickArg(i.offerNo) + '\')">👁 نمایش/چاپ</button> <button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#0e7490" onclick="event.stopPropagation();sfUnofficialInvoiceNew(\'' + ptfOnClickArg(r._id || r.cd) + '\')">✏️ اصلاح</button> <button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#dc2626" onclick="event.stopPropagation();ptfUnofficialInvoiceVoid(\'' + ptfOnClickArg(i._id || i.cd) + '\')">🗑 ابطال ریشه‌کن</button>';
      } else {
        act = (i.files || []).map(function (f) { return '<a href="javascript:void(0)" onclick="event.stopPropagation();openStoredFile(\'' + ptfOnClickArg(f.key || '') + '\')" style="color:#0e7490;font-size:11.5px">📎' + escP(f.name) + '</a>'; }).join(' ') + ' <button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#0e7490" onclick="event.stopPropagation();showInvModal(\'' + ptfOnClickArg(i.offerNo) + '\',\'' + ptfOnClickArg(i._id || i.cd) + '\')">✏️ اصلاح سندی</button> <button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#dc2626" onclick="event.stopPropagation();ptfInvoiceVoid(\'' + ptfOnClickArg(i._id || i.cd) + '\')">🗑 ابطال کنترل‌شده</button><small style="display:block;color:#64748b">ضمیمه رسمی حذف مستقل ندارد؛ فقط جایگزینی نسخه‌دار در اصلاح فاکتور.</small>';
      }
      h += row('🧾', (i.isUnofficial ? 'فاکتور غیررسمی ' : 'فاکتور ') + escP(i.no) + ' — ' + (+i.amount).toLocaleString('fa-IR') + ' ریال — ' + escP(i.t || ''), act);
    });
    d.misc.forEach(function (m, mi) {
      var sourceMi = (r.docs || []).indexOf(m); if (sourceMi < 0) sourceMi = mi;
      var structuredDoc = m.docType === 'order_notice' ? { icon: '📨', label: 'ابلاغ سفارش' } : (m.docType === 'contract' ? { icon: '📝', label: 'قرارداد' } : null);
      h += row(structuredDoc ? structuredDoc.icon : '📎', (structuredDoc ? '<span class="bd" style="background:#ecfeff;color:#155e75;margin-left:5px">' + structuredDoc.label + '</span> ' : '') + escP(m.name || '-') + (m.version > 1 ? ' <small style="color:#7c3aed">نسخه ' + (+m.version) + '</small>' : '') + ' <small style="color:#94a3b8">(' + escP(m.t || '') + ' — ' + escP(m.by || '') + ')</small>',
        (m.key ? '<a href="javascript:void(0)" onclick="event.stopPropagation();openStoredFile(\'' + ptfOnClickArg(m.key) + '\')" style="color:#0e7490;font-size:11.5px">مشاهده</a> ' : '') +
        '<button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#0e7490" onclick="event.stopPropagation();sfEditMisc(\'' + ptfOnClickArg(r.cd) + '\',' + sourceMi + ')">✏️ نام/شرح</button> ' +
        '<button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#7c3aed" onclick="event.stopPropagation();sfReplaceMisc(\'' + ptfOnClickArg(r.cd) + '\',' + sourceMi + ')">♻️ جایگزینی</button> ' +
        '<button class="bt bt-o" style="padding:2px 7px;font-size:11px;color:#dc2626" onclick="event.stopPropagation();sfDelMisc(\'' + ptfOnClickArg(r.cd) + '\',' + sourceMi + ')">✕ حذف</button>');
    });
    if (!d.offers.length && !d.letters.length && !d.invoices.length && !d.misc.length && !(d.supply || []).length)
      h += '<div style="color:#94a3b8;font-size:12px;padding:8px 0">سندی منضم نشده</div>';
    h += '<span id="dxHost_' + escP(r.cd) + '"></span></div><div data-sf-pane="sum" style="display:' + (pane === 'sum' ? '' : 'none') + '">';
    /* v19.2: استپر مراحل ۱۲گانه پرونده — فقط نمایش؛ منبع واحد sfStageOf */
    if (r.wonOffer && typeof sfStageOf === 'function') {
      var _stg = sfStageOf(r);
      var _guide = typeof sfStageGuidance === 'function' ? sfStageGuidance(r) : null;
      var _nextLb = _guide && _guide.next ? ((window.PTF_SF_STAGES || []).filter(function (x) { return x.id === _guide.next; })[0] || {}).lb : '';
      h += '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:12px;padding:10px 12px;margin-top:10px;font-size:11.5px" onclick="event.stopPropagation()"><b style="font-size:12.5px">🧭 مرحله پرونده: ' + escP(sfStageLabel(r)) + ' <small style="color:#64748b">(' + _stg + ' از 12)</small></b>' +
        '<div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:6px">' +
        (window.PTF_SF_STAGES || []).map(function (stg) {
          var on = stg.id <= _stg;
          return '<span title="' + escP(stg.lb) + '" style="flex:1;min-width:26px;text-align:center;border-radius:6px;padding:3px 2px;font-size:10px;font-weight:800;' + (stg.id === _stg ? 'background:#0e7490;color:#fff' : on ? 'background:#cffafe;color:#155e75' : 'background:#f1f5f9;color:#94a3b8') + '">' + stg.id + '</span>';
        }).join('') + '</div>' +
        (_guide ? '<div style="background:#fff;border:1px solid #7dd3fc;border-radius:10px;padding:8px 10px;margin-top:8px;color:#0c4a6e"><b>🎯 کار لازم برای مرحله بعد' + (_nextLb ? ' — ' + escP(_nextLb) : '') + ':</b><div style="margin-top:3px;font-size:12px">' + escP(_guide.task) + '</div>' + (_guide.evidence ? '<small style="display:block;margin-top:3px;color:#64748b">شاهد لازم: ' + escP(_guide.evidence) + '</small>' : '') + (_guide.button && _guide.onclick ? '<button class="bt" style="margin-top:7px;padding:5px 11px;font-size:11.5px" onclick="event.stopPropagation();' + _guide.onclick + '">' + _guide.button + '</button>' : '') + (typeof window.sfInvoiceRefUndoHtml === 'function' ? window.sfInvoiceRefUndoHtml(r) : '') + '</div>' : '') +
        '<div style="color:#64748b;margin-top:6px">مرحله از شواهد واقعی محاسبه می‌شود. اصلاح/حذف شاهد، مرحله را دوباره محاسبه می‌کند؛ وجود شاهد تکمیل‌شدهٔ بعدی مانع عقب‌گرد است.</div></div>';
    }
    h += '</div><div data-sf-pane="docs" style="display:' + (pane === 'docs' ? '' : 'none') + '">';
    /* v19.2 (US-434 فاز ۲): سوابق ارسال/تحویل */
    if (r.shipEvents && r.shipEvents.length) {
      h += '<div style="background:#fef9c3;border:1px solid #fde047;border-radius:12px;padding:8px 12px;margin-top:8px;font-size:12.5px" onclick="event.stopPropagation()"><b>🚚 ارسال و تحویل</b>';
      r.shipEvents.forEach(function (se) {
        var tpS = (window.SF_SHIP_TYPES || []).filter(function (x) { return x.id === se.type; })[0] || {};
        var shipFiles = (se.files || []).map(function (f, fi) { return f.key ? '<span style="display:inline-flex;align-items:center;gap:3px;margin:2px 3px"><a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key) + '\')" style="color:#0e7490;font-size:11.5px">📎' + escP(f.name) + (f.version > 1 ? ' (نسخه ' + f.version + ')' : '') + '</a><button class="bt bt-o" style="padding:1px 5px;font-size:10px;color:#7c3aed" onclick="sfEventFileReplace(\'' + ptfOnClickArg(r.cd) + '\',\'ship\',\'' + ptfOnClickArg(se.cd) + '\',' + fi + ')">♻️</button><button class="bt bt-o" style="padding:1px 5px;font-size:10px;color:#dc2626" onclick="sfEventFileDelete(\'' + ptfOnClickArg(r.cd) + '\',\'ship\',\'' + ptfOnClickArg(se.cd) + '\',' + fi + ')">✕</button></span>' : ''; }).join('');
        h += '<div style="padding:6px 0;border-top:1px dashed #fde047"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap"><span>' + (tpS.lb || se.type) + (se.no ? ' — <b dir="ltr">' + escP(se.no) + '</b>' : '') + (se.carrier ? ' — ' + escP(se.carrier) : '') + (se.receiver ? ' — تحویل‌گیرنده: <b>' + escP(se.receiver) + '</b>' : '') + (se.dateISO ? ' — <span dir="ltr">' + escP(se.dateISO) + '</span>' : '') + (se.note ? ' — ' + escP(se.note) : '') +
          ' <small style="color:#94a3b8">(' + escP(se.t || '') + ' — ' + escP(se.by || '') + ')</small></span><span style="white-space:nowrap"><button class="bt bt-o" style="padding:2px 7px;font-size:10.5px;color:#0e7490" onclick="sfShipOpen(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(se.type) + '\',\'' + ptfOnClickArg(se.cd) + '\')">✏️ اصلاح</button> <button class="bt bt-o" style="padding:2px 7px;font-size:10.5px;color:#7c3aed" onclick="sfShipUpload(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(se.cd) + '\')">📎 افزودن فایل</button> <button class="bt bt-o" style="padding:2px 7px;font-size:10.5px;color:#dc2626" onclick="sfShipDelete(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(se.cd) + '\')">🗑 حذف رویداد</button></span></div>' +
          (shipFiles ? '<div style="margin-top:4px">' + shipFiles + '</div>' : '<small style="color:#94a3b8">بدون فایل پیوست</small>') + '</div>';
      });
      h += '</div>';
    }
    h += '</div><div data-sf-pane="sum" style="display:' + (pane === 'sum' ? '' : 'none') + '">';
    /* v19.1: باکس اسناد قطعی برد — snapshot لحظه ابلاغ سفارش */
    if (r.wonOffer) {
      var awd = (typeof sfAwardEnsure === 'function') ? sfAwardEnsure(r) : (r.awardDocs || []);
      if (awd && awd.length) {
        h += '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:8px 12px;margin-top:10px;font-size:12.5px" onclick="event.stopPropagation()">' +
          '<b>🏆 اسناد قطعی برد</b> <small style="color:#92400e">— نسخه لحظه ابلاغ سفارش (تغییرناپذیر) — مبنای فاکتور و ارجاع حسابدار</small>';
        awd.forEach(function (adoc) {
          h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 0;border-top:1px dashed #fde68a;flex-wrap:wrap">' +
            '<span>' + (adoc.role === 'technical' ? '🔧 پیشنهاد فنی مرتبط' : '💰 پیشنهاد مالی برنده') + ' — <b dir="ltr">' + escP(adoc.no) + '</b>' + (adoc.rev ? ' (Rev.' + adoc.rev + ')' : '') + ' <small style="color:#94a3b8">' + escP(adoc.t || '') + (adoc.migrated ? ' — مهاجرت نرم' : '') + '</small></span>' +
            '<button class="bt bt-o" style="padding:3px 9px;font-size:11.5px" onclick="sfAwardPrint(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(adoc.no) + '\')">🖨 PDF / چاپ سند برد</button></div>';
        });
        h += '</div>';
      }
    }
    h += '</div><div data-sf-pane=\"docs\" style=\"display:' + (pane === 'docs' ? '' : 'none') + '\">';
    /* v19.1 (US-434 فاز ۱): رکوردهای کنترل کیفیت/بازرسی داخل پرونده */
    if (r.qcEvents && r.qcEvents.length) {
      h += '<div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:8px 12px;margin-top:8px;font-size:12.5px" onclick="event.stopPropagation()"><b>🔬 کنترل کیفیت / بازرسی</b>';
      r.qcEvents.forEach(function (qe) {
        var tpQ = (window.SF_QC_TYPES || []).filter(function (x) { return x.id === qe.type; })[0] || {};
        var cfQ = (window.SF_QC_CONF || []).filter(function (x) { return x.id === qe.conf; })[0] || {};
        var qcFiles = (qe.files || []).map(function (f, fi) { return f.key ? '<span style="display:inline-flex;align-items:center;gap:3px;margin:2px 3px"><a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key) + '\')" style="color:#0e7490;font-size:11.5px">📎' + escP(f.name) + (f.version > 1 ? ' (نسخه ' + f.version + ')' : '') + '</a><button class="bt bt-o" style="padding:1px 5px;font-size:10px;color:#7c3aed" onclick="sfEventFileReplace(\'' + ptfOnClickArg(r.cd) + '\',\'qc\',\'' + ptfOnClickArg(qe.cd) + '\',' + fi + ')">♻️</button><button class="bt bt-o" style="padding:1px 5px;font-size:10px;color:#dc2626" onclick="sfEventFileDelete(\'' + ptfOnClickArg(r.cd) + '\',\'qc\',\'' + ptfOnClickArg(qe.cd) + '\',' + fi + ')">✕</button></span>' : ''; }).join('');
        h += '<div style="padding:6px 0;border-top:1px dashed #99f6e4' + (qe.conf === 'nonconform' ? ';color:#b91c1c' : '') + '"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap"><span>' + (tpQ.lb || qe.type) + ' — <b>' + (cfQ.lb || qe.conf) + '</b> — ' + escP(qe.desc || '') +
          ' <small style="color:#94a3b8">(' + escP(qe.t || '') + ' — ' + escP(qe.by || '') + ')</small></span><span style="white-space:nowrap"><button class="bt bt-o" style="padding:2px 7px;font-size:10.5px;color:#0e7490" onclick="sfQcOpen(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(qe.cd) + '\')">✏️ اصلاح</button> <button class="bt bt-o" style="padding:2px 7px;font-size:10.5px;color:#7c3aed" onclick="sfQcUpload(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(qe.cd) + '\')">📎 افزودن فایل</button> <button class="bt bt-o" style="padding:2px 7px;font-size:10.5px;color:#dc2626" onclick="sfQcDelete(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(qe.cd) + '\')">🗑 حذف</button></span></div>' +
          (qcFiles ? '<div style="margin-top:4px">' + qcFiles + '</div>' : '<small style="color:#94a3b8">بدون فایل پیوست</small>') + '</div>';
      });
      h += '</div>';
    }
    h += '</div><div data-sf-pane="ops" style="display:' + (pane === 'ops' ? '' : 'none') + '">';
    /* v34.0.0-alpha (F4-5): نمایش متمایز هزینه‌های لینک‌شده از تنخواه
       - هزینهٔ مستقیم پرونده: دکمه‌های ✏️📎🗑 (همان قبل)
       - هزینهٔ لینک‌شده از تنخواه (fromPetty): فقط دکمهٔ 🏦 (رفتن به تنخواه) + 🗑 (حذف لینک) */
    /* سند هزینه لینک‌شده snapshot نیست: هر بار از رکورد زنده تنخواه خوانده می‌شود تا
       فایلی که بعداً در تنخواه افزوده/حذف شده فوراً در پرونده هم دیده شود. رکوردهای
       قدیمی دارای dealRef که costEvent آن‌ها جا افتاده نیز به‌صورت projection نمایش داده می‌شوند. */
    var pjPettyByCd = {}, pjPettyAll = getData('ptf_crm_petty') || [];
    pjPettyAll.forEach(function (p) { if (p && p.cd) pjPettyByCd[p.cd] = p; });
    /* v34.38.2 (COST-RESURRECTION): خواندن costEvents از منبع واحدِ قابل‌نمایش — هزینهٔ
       tombstoneشدهٔ (حذف ماندگار) هرگز در فهرست بازسازی/نمایش داده نمی‌شود. */
    var pjCostEvents = (typeof window.ptfDealVisibleCosts === 'function')
      ? window.ptfDealVisibleCosts(r).slice()
      : (r.costEvents || []).slice();
    /* v34.29.8 (COST-DEDUP): ددوب نمایشی بر اساس cd — بیمهٔ ثانویه روی دادهٔ تاریخی
       تا زمانی که merge/جاروب تعمیر همهٔ دستگاه‌ها همگرا کند. */
    (function () {
      var seen = {}, dd = [];
      pjCostEvents.forEach(function (ce) {
        if (!ce) return;
        var cd = String(ce.cd || '');
        if (!cd) { dd.push(ce); return; }
        if (seen[cd]) return;
        seen[cd] = 1; dd.push(ce);
      });
      pjCostEvents = dd;
    })();
    pjPettyAll.forEach(function (p) {
      if (!p || p.st === 'void' || p.dealRef !== r.cd) return;
      if (pjCostEvents.some(function (ce) { return (ce.pettyCd || (ce.fromPetty && ce.cd)) === p.cd; })) return;
      /* v34.38.2 (COST-RESURRECTION): پروجکشن زندهٔ تنخواه هم به _costTomb احترام می‌گذارد —
         هزینهٔ تنخواهِ حذف‌شده حتی اگر dealRef هنوز ست باشد، دوباره ساخته نمی‌شود. */
      if ((r._costTomb || {})[p.cd]) return;
      pjCostEvents.push({ cd: p.cd, pettyCd: p.cd, fromPetty: true, amt: p.amt, desc: '[تنخواه] ' + (p.desc || p.cat || ''), t: p.t, by: p.by, files: [] });
    });
    var pjPettyLinkedCds = pjCostEvents.filter(function (x) { return x.pettyCd || x.fromPetty; }).map(function (x) { return x.pettyCd || x.cd; });
    /* v34.0.0-alpha (F4-5) FIX: هزینه‌های تنخواه لینک‌نشده به این پرونده
       = همهٔ هزینه‌های فعال (st !== 'void' && st !== 'settled'?) که dealRef خالی/متفاوت دارند
       و هنوز در costEvents این پرونده نیستند.
       الگو از petty.js#ptfPettyRelatedCosts گرفته شده ولی فیلتر معکوس شده. */
    var pjPettyUnlinkedAvailable = pjPettyAll.filter(function (p) {
      if (p.st === 'void') return false;
      /* هزینه‌ای که dealRef دارد (به هر پرونده‌ای) → لینک‌شده → از لیست حذف */
      if (p.dealRef) return false;
      /* هزینه‌ای که قبلاً در costEvents این پرونده ثبت شده → تکراری نشود */
      return pjPettyLinkedCds.indexOf(p.cd) === -1;
    });
    h += '<div style="background:#fff7ed;border:1px solid #fdba74;border-radius:12px;padding:8px 12px;margin-top:8px;font-size:12.5px" onclick="event.stopPropagation()"><b>➕ هزینه‌های مستقیم پرونده</b>' +
      (pjCostEvents.length
        ? (pjCostEvents.map(function (ce) {
            var isPetty = ce.pettyCd || ce.fromPetty;
            var pettyCd = ce.pettyCd || ce.cd;
            var livePetty = isPetty ? pjPettyByCd[pettyCd] : null;
            var fileRows = livePetty && typeof window.ptfPettyRecordFiles === 'function' ? window.ptfPettyRecordFiles(livePetty) : ((livePetty && livePetty.files) || ce.files || []);
            var files = fileRows.map(function (f) {
              if (f.key) return '<a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(f.key) + '\')" style="color:#0e7490;font-size:11.5px">📎' + escP(f.name || 'سند') + '</a>';
              if (f.url && typeof window.ptfPettyOpenLegacyUrl === 'function') return '<a href="javascript:void(0)" onclick="ptfPettyOpenLegacyUrl(\'' + ptfOnClickArg(f.url) + '\')" style="color:#0e7490;font-size:11.5px">📎' + escP(f.name || 'سند قدیمی') + '</a>';
              return '';
            }).filter(Boolean).join(' ');
            var viewAmt = +(livePetty ? livePetty.amt : ce.amt) || 0;
            var viewDesc = livePetty ? ('[تنخواه] ' + (livePetty.desc || livePetty.cat || '')) : (ce.desc || '');
            var viewT = livePetty ? (livePetty.t || ce.t || '') : (ce.t || '');
            var viewBy = livePetty ? (livePetty.by || ce.by || '') : (ce.by || '');
            var tagBtn = isPetty ? '<span style="background:#dbeafe;color:#1e40af;padding:2px 7px;border-radius:6px;font-size:10.5px;margin-left:6px">🔗 از تنخواه</span>' : '';
            /* هزینهٔ مستقیم: ✏️📎🗑 / هزینهٔ تنخواه: 🏦 (رفتن به ماژول تنخواه) + 🗑 (حذف لینک) */
            var actions = isPetty
              ? '<button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#0d9488" onclick="ptfDealGoPetty(\'' + ptfOnClickArg(pettyCd) + '\')" title="مشاهده در ماژول تنخواه">🏦</button> <button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#7c3aed" onclick="if(typeof ptfPettyFilesUi===\'function\')ptfPettyFilesUi(\'' + ptfOnClickArg(pettyCd) + '\')" title="مشاهده/افزودن اسناد زنده تنخواه">📎 اسناد (' + fileRows.length + ')</button> <button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#dc2626" onclick="ptfDealRemoveCost(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(ce.cd) + '\',\'' + ptfOnClickArg(pettyCd) + '\')" title="حذف لینک از تنخواه">🗑️</button>'
              : '<button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#0e7490" onclick="ptfProjectCostOpen(\'' + ptfOnClickArg(r.inqNo || '') + '\',\'' + ptfOnClickArg(ce.cd) + '\')">✏️ اصلاح</button> <button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#7c3aed" onclick="ptfProjectCostUpload(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(ce.cd) + '\')">📎</button> <button class="bt bt-o" style="padding:3px 8px;font-size:11px;color:#dc2626" onclick="ptfDealRemoveCost(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(ce.cd) + '\',\'' + ptfOnClickArg(ce.pettyCd || '') + '\')" title="حذف هزینه">🗑️</button>';
            return '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px dashed #fdba74;flex-wrap:wrap;align-items:center"><span><b>' + viewAmt.toLocaleString('fa-IR') + ' ریال</b> ' + tagBtn + ' — ' + escP(viewDesc) + ' <small style="color:#94a3b8">(' + escP(viewT) + ' — ' + escP(viewBy) + ')</small>' + (files ? '<br><small>' + files + '</small>' : (isPetty ? '<br><small style="color:#94a3b8">هنوز سندی برای این هزینه ثبت نشده است.</small>' : '')) + '</span><span style="white-space:nowrap">' + actions + '</span></div>';
          }).join(''))
        : '<div style="padding:6px 0;color:#94a3b8">هنوز هزینه مستقیمی برای این پرونده ثبت نشده است.</div>') +
      /* v34.0.0-alpha (F4-5): دکمهٔ «افزودن از تنخواه» — لیست هزینه‌های لینک‌نشده تنخواه به این پرونده */
      (pjPettyUnlinkedAvailable.length
        ? '<div style="margin-top:8px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 0;border-top:1px dashed #fdba74">' +
          '<button class="bt bt-o" style="font-size:12px;background:#0d9488;color:#fff;border-color:#0d9488" onclick="ptfDealLinkFromPetty(\'' + ptfOnClickArg(r.cd) + '\',\'' + ptfOnClickArg(r.inqNo || '') + '\')">🔗 افزودن هزینهٔ تنخواه به پرونده (' + pjPettyUnlinkedAvailable.length + ' مورد لینک‌نشده)</button>' +
          '<span style="font-size:11px;color:#64748b">جلوگیری از ثبت تکراری</span>' +
          '</div>'
        : '') +
      '</div>';
    h += '</div><div data-sf-pane="sum" style="display:' + (pane === 'sum' ? '' : 'none') + '">';
    try {
      if (r.wonOffer && typeof ptfDocxCoverage === 'function') {
        var _plCov = ptfDocxCoverage(r, 'PL'), _inCov = ptfDocxCoverage(r, 'IN');
        if (_plCov.total) h += '<div style="background:#fff8f1;border:1px solid #fed7aa;border-radius:10px;padding:7px 11px;margin-top:8px;font-size:11.5px;color:#9a3412" onclick="event.stopPropagation()">🧰 پوشش پکینگ رسمی: <b>' + _plCov.used + ' / ' + _plCov.total + '</b>' + (_plCov.remain ? ' — باقیمانده: ' + _plCov.remain + ' قلم' : ' — کامل ✅') + '</div>';
        if (_inCov.total) h += '<div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:7px 11px;margin-top:6px;font-size:11.5px;color:#0f766e" onclick="event.stopPropagation()">🔬 پوشش نوت بازرسی رسمی: <b>' + _inCov.used + ' / ' + _inCov.total + '</b>' + (_inCov.remain ? ' — باقیمانده: ' + _inCov.remain + ' قلم' : ' — کامل ✅') + '</div>';
      }
    } catch (eCov) {}
    h += '</div><div data-sf-pane="ops" style="display:' + (pane === 'ops' ? '' : 'none') + '">';
    var postActions = '';
    /* v34.7.26 (S5 — یک اکشن = یک محل): «خرید واقعی» مالک واحد دارد = بلوک تخصصی
       «🛒 خرید واقعی اقلام» که buycompare.js داخل همین کشو تزریق می‌کند و علاوه بر دکمه،
       وضعیت اقلام و مبالغ را هم نشان می‌دهد. این کاشی فقط به‌عنوان fallback می‌ماند: اگر آن
       ماژول بارگذاری/هوک نشده باشد، کاربر بدون مسیر نماند.
       مرجع: ASSESSMENT-SALESFILE-3ISSUES-2026-08-17.md §۲-۳ (تصمیم کارفرما: بلوک‌های تخصصی مالک باشند) */
    if (r.wonOffer && r.inqNo && typeof ptfRealBuyOpen === 'function' && !window._rbDealsHooked) {
      postActions += postAction(
        'real-buy', '🛍', 'خرید واقعی', 'ثبت یا پیگیری خرید واقعی اقلام این پرونده',
        'event.stopPropagation();ptfRealBuyOpen(\'' + ptfOnClickArg(r.inqNo) + '\')',
        { primary: true, meta: 'اقلام پروژه' }
      );
    }
    /* v14.8: ثبت/اصلاح تاریخ تحویل تعهدی ساختاریافته */
    postActions += postAction(
      'due', '🚚', 'تحویل تعهدی',
      r.dueISO ? 'اصلاح تاریخ تحویل تعهدی ' + r.dueISO : 'ثبت تاریخ تحویل تعهدی',
      'sfSetDue(\'' + ptfOnClickArg(r.cd) + '\')',
      { meta: r.dueISO ? escP(r.dueISO) : 'ثبت تاریخ' }
    );
    if (r.wonOffer) {
      var _orderNoticeCount = (r.docs || []).filter(function (x) { return x && x.docType === 'order_notice'; }).length;
      var _contractCount = (r.docs || []).filter(function (x) { return x && x.docType === 'contract'; }).length;
      postActions += postAction(
        'order-notice', '📨', 'سند ابلاغ سفارش', 'ثبت و بایگانی فایل ابلاغ سفارش پس از برد',
        'sfPostAwardDocOpen(\'' + ptfOnClickArg(r.cd) + '\',\'order_notice\')',
        { primary: !_orderNoticeCount, meta: _orderNoticeCount ? _orderNoticeCount + ' سند ثبت‌شده' : 'ثبت ابلاغ' }
      );
      postActions += postAction(
        'contract-file', '📝', 'قرارداد', 'ثبت و بایگانی قرارداد واقعی/امضاشده پرونده',
        'sfPostAwardDocOpen(\'' + ptfOnClickArg(r.cd) + '\',\'contract\')',
        { primary: !_contractCount, meta: _contractCount ? _contractCount + ' سند ثبت‌شده' : 'ثبت قرارداد' }
      );
      postActions += postAction(
        'qc', '🔬', 'کنترل کیفیت', 'ثبت یا مشاهده نتیجهٔ QC / بازرسی',
        'sfQcOpen(\'' + ptfOnClickArg(r.cd) + '\')', { meta: 'QC / بازرسی' }
      );
      /* v34.7.26 (S5): اسناد رسمی قالب شرکت (PL/IN/IB/MOM) مالک واحد دارند = بلوک
         «📄 اسناد رسمی قالب شرکت» (docsx.js) که هم ایجاد و هم نمایش/اصلاح را دارد.
         این دو کاشی فقط زمانی رندر می‌شوند که آن بلوک در دسترس نباشد (fallback). */
      if (!window._dxDealsHooked) {
        postActions += postAction(
          'inspection-note', '📄', 'نوت بازرسی', 'صدور یا مشاهده نوت بازرسی رسمی',
          'ptfDocxOpen(\'' + ptfOnClickArg(r.cd) + '\',\'IN\')', { meta: 'سند رسمی' }
        );
        postActions += postAction(
          'packing-list', '🧰', 'پکینگ‌لیست رسمی', 'صدور یا مشاهده پکینگ‌لیست رسمی',
          'ptfDocxOpen(\'' + ptfOnClickArg(r.cd) + '\',\'PL\')', { meta: 'سند رسمی' }
        );
      }
      postActions += postAction(
        'packing-event', '📦', 'رویداد پکینگ (گردش‌کار)', 'ثبت شماره/تاریخ پکینگ و پیوست مدرک در گردش پرونده — با «پکینگ‌لیست رسمی» که سند قالب شرکت است اشتباه نشود',
        'sfShipOpen(\'' + ptfOnClickArg(r.cd) + '\',\'packing\')', { meta: 'شاهد مرحله ارسال' }
      );
      postActions += postAction(
        'shipment', '🚚', 'بارنامه / ارسال', 'ثبت بارنامه یا رویداد ارسال',
        'sfShipOpen(\'' + ptfOnClickArg(r.cd) + '\',\'shipdoc\')', { meta: 'ارسال کالا' }
      );
      postActions += postAction(
        'delivery', '🤝', 'تحویل کارفرما', 'ثبت تحویل موفق به کارفرما',
        'sfShipOpen(\'' + ptfOnClickArg(r.cd) + '\',\'delivered\')', { meta: 'تحویل نهایی' }
      );
    }
    /* v19.3 + v34.7.72: ارجاع فاکتور — از پرونده، در هر مرحله پس از برنده‌شدن */
    postActions += (function () {
      if (!r.wonOffer) return '';
      var _wo = getData('ptf_crm_offers').filter(function (x) { return x.no === r.wonOffer; })[0];
      var _hasInvD = r.inqNo ? sfHasInvoice(r) : false;
      if (_hasInvD) return '';
      if (_wo && _wo.invRef) return '<span class="bd sf-post-award-status sf-post-award-invoice-status" title="' + escP('ارجاع‌شده توسط ' + (_wo.invRef.by || '') + ' — ' + (_wo.invRef.t || '')) + '">🧾 ارجاع شد — در حال صدور فاکتور</span>';
      return postAction('invoice-ref', '🧾', 'ارجاع فاکتور', 'ارجاع فاکتور رسمی به حسابدار', 'sfInvoiceRef(\'' + ptfOnClickArg(r.cd) + '\')', { primary: true, meta: 'برای حسابدار' });
    })();
    /* v34.2.0: عملیات نسخهٔ ریالی فقط برای پیشنهاد ارزی برنده ظاهر می‌شود.
       v34.39.28 US-IRR2FX: عملیات نسخهٔ ارزی برای پیشنهاد ریالی برنده. */
    postActions += '<span class="sf-post-award-rial">' + ((typeof window.ptfOfferRialToolbarHtml === 'function') ? window.ptfOfferRialToolbarHtml(r) : '') + '</span>';
    postActions += '<span class="sf-post-award-fx">' + ((typeof window.ptfOfferFxToolbarHtml === 'function') ? window.ptfOfferFxToolbarHtml(r) : '') + '</span>';
    /* v35: دریافت و حساب مشتری فقط روی شناسهٔ پرونده انجام می‌شود؛ شمارهٔ پیشنهاد
       دیگر کلید اتصال مالی نیست. این action هاب یکپارچه دریافت/بستانکاری/فاکتور را باز می‌کند. */
    if (r.wonOffer) {
      postActions += postAction(
        'case-finance', '💳', 'دریافت و حساب پرونده', 'ثبت دریافت قطعی و مشاهده بستانکاری/مطالبات همین پرونده',
        'ptfCaseFinanceOpen(\'' + ptfOnClickArg(r._id || r.cd) + '\')', { primary: true, meta: 'خزانه و مشتری' }
      );
    }
    // ARENA-2026-08-17 / گام ۲: دکمهٔ صدور فاکتور غیررسمی (تک‌پیشنهاد + تجمیعی) — برای تمام پیشنهادهای متصل
    var _hasUnInv = (d.invoices || []).some(function (x) { return x && x.isUnofficial && x.status !== 'void'; });
    postActions += postAction(
      'unofficial-invoice', '🧾', _hasUnInv ? 'ویرایش صورتحساب غیررسمی' : 'صورتحساب غیررسمی',
      _hasUnInv ? 'ویرایش و بازنگری صورتحساب غیررسمی صادرشده برای این پرونده' : 'صدور صورتحساب پرداخت غیررسمی برای هر پیشنهاد متصل (تک یا تجمیعی). پیش‌فرض قیمت = CO.',
      /* UI-01 (v34.7.20): شناسهٔ سروری پرونده اولویت دارد؛ گیرنده هر دو شناسه را می‌پذیرد. */
      'sfUnofficialInvoiceNew(\'' + ptfOnClickArg(r._id || r.cd) + '\')', { meta: _hasUnInv ? 'اصلاح' : 'پرونده' }
    );
    /* P4–P6 (v34.7.31): بازرسی قلم‌به‌قلم، بازنگری سند برد و گزارش آن — همگی از خود پرونده.
       مرجع: ASSESSMENT-AWARD-REVISION-AND-REF-PRICE-2026-08-17.md بند ۳ */
    if (r.wonOffer) {
      postActions += postAction(
        'inspection-items', '🔬', 'بازرسی قلم‌به‌قلم', 'ثبت اقلام مردود بازرسی و سرنوشت آن‌ها (انبار / عودت به فروشنده / دوباره‌کاری / اسقاط)',
        'ptfCaseInspectionOpen(\'' + ptfOnClickArg(r._id || r.cd) + '\')', { meta: 'اقلام مردود' }
      );
      postActions += postAction(
        'award-revise', '✏️', 'رویژن پیشنهاد برنده', 'افزودن/حذف قلم و تغییر قیمت روی همان شماره — فاکتور با تأیید باطل می‌شود',
        'ptfAwardReviseOpen(\'' + ptfOnClickArg(r._id || r.cd) + '\')', { meta: 'سند جایگزین' }
      );
      if ((r.awardRevisions || []).length || (r.inspections || []).length) {
        postActions += postAction(
          'award-report', '📑', 'گزارش بازنگری', 'گزارش بازنگری سند برد و سرنوشت اقلام مردود (چاپ + CSV)',
          'ptfAwardRevisionReport(\'' + ptfOnClickArg(r._id || r.cd) + '\')', { meta: 'گزارش' }
        );
      }
    }
    postActions += postAction(
      'loss', '💥', 'ثبت زیان', 'ثبت زیان پروژه',
      'ptfLossOpen(\'deal\',\'' + ptfOnClickArg(r.cd) + '\')', { meta: 'زیان پروژه' }
    );
    postActions += postAction(
      'close', hasInv ? '🏁' : '🚫', 'مختومه‌سازی',
      hasInv ? 'مختومه‌سازی پرونده پس از تحویل و تسویه کامل' : 'مختومه‌سازی پروندهٔ بدون فاکتور با دلیل استاندارد',
      'sfClose(\'' + ptfOnClickArg(r.cd) + '\')',
      { wide: true, meta: hasInv ? 'پایان پروژه و تسویه' : 'بدون فاکتور / سایر' }
    );
    h += '<section class="sf-post-award-shell" onclick="event.stopPropagation()">' +
      '<div class="sf-post-award-heading"><span class="sf-post-award-heading-icon" aria-hidden="true">' + (r.wonOffer ? '🧰' : '📁') + '</span><span><b>' + (r.wonOffer ? 'عملیات پرونده' : 'عملیات پرونده') + '</b><small>' + (r.wonOffer ? 'پس از ابلاغ سفارش؛ همه عملیات از همین پرونده انجام می‌شود' : 'عملیات ثبت و پیگیری پرونده') + '</small></span></div>' +
      '<div class="sf-post-award-actions" role="group" aria-label="عملیات پرونده ' + escP(r.inqNo || r.cd || '') + '">' + postActions + '</div>' +
      '<div class="sf-post-award-extras"><div class="sf-post-award-upload"><div class="sf-post-award-upload-label"><span aria-hidden="true">📎</span><span>افزودن سند یا ضمیمهٔ پرونده</span></div><span id="sfUp_' + escP(r.cd) + '"></span></div></div>' +
      '</section></div>';
    setTimeout(function () {
      var w = document.getElementById('sfUp_' + r.cd);
      if (w && typeof attachUploadWidget === 'function' && !w.getAttribute('data-up')) {
        w.setAttribute('data-up', '1');
        attachUploadWidget('sfUp_' + r.cd, 'salesfiles', function (f) { sfAddMisc(r.cd, f); });
      }
    }, 60);
    return h;
  }

  /* ===== v14.8: تاریخ تحویل تعهدی ساختاریافته روی پرونده فروش ===== */
  window.sfSetDue = function (cd) {
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    /* v18.5 BUG-027: ریشه باگ حذف تاریخ — هندلر قبلی ابتدا modal را remove می‌کرد و بعد
       document.getElementById('sfDueInp') را می‌خواند؛ بعد از remove مقدار null می‌شد و
       sfSetDueCommit با رشته خالی اجرا می‌گردید، بنابراین پیام «حذف تعهد» می‌آمد.
       راه‌حل ریشه‌ای: خواندن مقدار و بستن مودال در تابع مجزا؛ حذف هم مسیر جدا دارد. */
    var html = '<div class="md-b" id="sfDueDlg" style="display:grid;z-index:2400" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:440px">' +
      '<h3>🚚 تاریخ تحویل تعهدی — ' + escP(r.inqNo || cd) + '</h3>' +
      '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:8px 12px;font-size:12px;color:#0c4a6e;margin-bottom:10px">تاریخی که به کارفرما «تعهد» داده‌اید. ۳ روز قبل یادآور خودکار می‌آید و از روز سررسید، پرونده قرمز و هشدار تاخیر صادر می‌شود.</div>' +
      '<div class="fld"><label>تاریخ تحویل تعهدی (شمسی) *</label>' + (typeof ptfDateInput==="function" ? ptfDateInput("sfDueJ", r.dueISO || "") : '<input type="text" id="sfDueJ" value="' + escP(r.dueISO || '') + '" style="direction:ltr;color:#0e7490">') + '</div>' +
      '<div class="fld"><label>یادداشت تعهد (اختیاری)</label><input type="text" id="sfDueNote" value="' + escP(r.dueNote || '') + '" placeholder="مثلا: طبق بند ۴ قرارداد / توافق تلفنی"></div>' +
      '<div style="display:flex;gap:8px;justify-content:space-between;margin-top:6px">' +
      (r.dueISO ? '<button class="bt bt-o" style="color:#dc2626;border-color:#fecaca" onclick="sfClearDue(\'' + ptfOnClickArg(cd) + '\')">🗑 حذف تعهد</button>' : '<span></span>') +
      '<span style="display:flex;gap:8px">' +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف</button>' +
      '<button class="bt" onclick="sfDueSave(\'' + ptfOnClickArg(cd) + '\')">💾 ذخیره</button>' +
      '</span></div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  };

  window.sfDueSave = function (cd) {
    var iso = (typeof ptfJToISO === 'function') ? ptfJToISO(((document.getElementById('sfDueJ') || {}).value || '').trim()) : (((document.getElementById('sfDueInp') || {}).value || '').trim());
    var note = ((document.getElementById('sfDueNote') || {}).value || '').trim();
    if (!iso) { alert('⛔ تاریخ تحویل تعهدی را انتخاب کنید. برای حذف تعهد از دکمه «حذف تعهد» استفاده کنید.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) { alert('⛔ فرمت تاریخ نامعتبر است. تاریخ را شمسی مثل 1405/04/19 وارد کنید.'); return; }
    sfSetDueCommit(cd, iso, note, false);
    var dlg = document.getElementById('sfDueDlg');
    if (dlg) dlg.remove();
  };

  window.sfClearDue = function (cd) {
    if (!confirm('تاریخ تحویل تعهدی این پرونده حذف شود؟')) return;
    sfSetDueCommit(cd, '', '', true);
    var dlg = document.getElementById('sfDueDlg');
    if (dlg) dlg.remove();
  };

  window.sfSetDueCommit = function (cd, iso, note, explicitClear) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    iso = (iso || '').trim();
    note = (note || '').trim();
    if (!iso && !explicitClear && arguments.length >= 4) { alert('⛔ تاریخ خالی است؛ حذف تعهد فقط از مسیر دکمه حذف مجاز است.'); return; } /* سازگاری عقب‌رو: sfSetDueCommit(cd,'','') همچنان حذف برنامه‌ای است؛ UI ذخیره خالی با false می‌آید و بلاک می‌شود */
    var old = r.dueISO || '';
    r.dueISO = iso;
    r.dueNote = iso ? note : '';
    if (r.dueISO !== old) r.dueNotified = ''; /* ریست ضدتکرار یادآور با تغییر تاریخ */
    sfSave(list);
    try { audit('پرونده‌های فروش', r.dueISO ? 'ثبت/اصلاح تاریخ تحویل تعهدی ' + (r.inqNo || cd) + ' → ' + r.dueISO : 'حذف تاریخ تحویل تعهدی ' + (r.inqNo || cd), cd); } catch (e) {}
    if (typeof renderDeals === 'function') renderDeals();
    if (typeof ptfToast === 'function') ptfToast(r.dueISO ? 'تاریخ تحویل تعهدی ثبت شد 🚚' : 'تعهد تحویل حذف شد', 'ok');
  };

  /* v34.8.0: اسناد دریافتیِ پس از برد روی همان lifecycle حسابرسی‌شدهٔ r.docs.
     docType آن‌ها را از ضمیمه متفرقه متمایز می‌کند، بدون ساخت مخزن موازی. */
  var SF_POST_AWARD_DOC_TYPES = {
    order_notice: { label: 'سند ابلاغ سفارش', icon: '📨' },
    contract: { label: 'قرارداد', icon: '📝' }
  };
  window.sfPostAwardDocCommit = function (cd, docType, f) {
    var type = SF_POST_AWARD_DOC_TYPES[docType];
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    if (!type || !r || !r.wonOffer || !f || !f.name) return { ok: false, why: !r ? 'not_found' : (!r.wonOffer ? 'not_awarded' : 'invalid_document') };
    var doc = {
      _id: f._id || genCode('DOC'), name: f.name, key: f.key || null, size: f.size || 0,
      t: faDate(), by: curSession().name, version: 1, status: 'active',
      docType: docType, docTypeLabel: type.label, documentClass: 'post_award',
      caseId: r._id || r.cd, wonOffer: r.wonOffer
    };
    r.docs = r.docs || []; r.docs.push(doc);
    r.documentAudit = r.documentAudit || [];
    r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'add', kind: docType, ref: doc._id, after: JSON.parse(JSON.stringify(doc)) });
    r.timeline = r.timeline || [];
    r.timeline.push({ t: faDateTime(), by: curSession().name, tx: type.icon + ' ثبت و بایگانی ' + type.label + ': ' + f.name });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'ثبت و بایگانی ' + type.label + ' در پرونده ' + (r.inqNo || cd) + ': ' + f.name, cd); } catch (e) {}
    if (typeof renderDeals === 'function') renderDeals();
    return { ok: true, document: doc };
  };
  window.sfPostAwardDocOpen = function (cd, docType) {
    var type = SF_POST_AWARD_DOC_TYPES[docType];
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!type || !r || !r.wonOffer) { alert('ثبت این سند فقط برای پروندهٔ برنده مجاز است.'); return; }
    if (typeof attachUploadWidget !== 'function') { alert('ماژول بارگذاری فایل در دسترس نیست.'); return; }
    var hostId = 'sfPostAwardDocUp';
    var html = '<div class="md-b" id="sfPostAwardDocDlg" style="display:grid;z-index:2700" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:500px">' +
      '<h3>' + type.icon + ' ثبت و بایگانی ' + type.label + '</h3>' +
      '<p style="font-size:12.5px;color:#475569;line-height:1.9">فایل با نوع ساختاریافته در تب «اسناد» همین پرونده نگه‌داری می‌شود. مشاهده، اصلاح مشخصات، جایگزینی نسخه‌دار و حذف کنترل‌شده با سابقهٔ حسابرسی در دسترس خواهد بود.</p>' +
      '<div id="' + hostId + '"></div><div style="text-align:left;margin-top:10px"><button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
    attachUploadWidget(hostId, 'salesfiles/' + cd + '/' + docType, function (f) {
      var result = sfPostAwardDocCommit(cd, docType, f);
      if (!result.ok) { if (f && f.key) sfDeleteCloud([f.key]); alert('ثبت سند انجام نشد.'); return; }
      var dlg = document.getElementById('sfPostAwardDocDlg'); if (dlg) dlg.remove();
      if (typeof ptfToast === 'function') ptfToast(type.label + ' در پرونده بایگانی شد', 'ok');
    });
  };

  window.sfAddMisc = function (cd, f) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    r.docs = r.docs || [];
    r.docs.push({ _id: f._id || genCode('DOC'), name: f.name, key: f.key || null, size: f.size || 0, t: faDate(), by: curSession().name, version: 1 });
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '📎 افزودن سند متفرقه ' + (f.name || '') });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'افزودن سند به پرونده ' + (r.inqNo || cd) + ': ' + f.name, cd); } catch (e) {}
    renderDeals();
  };

  window.sfEditMisc = function (cd, mi) {
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    var doc = r && (r.docs || [])[mi]; if (!doc) return;
    ptfDialog({
      title: '✏️ اصلاح مشخصات سند — ' + (r.inqNo || cd),
      body: 'فایل تغییر نمی‌کند؛ برای تغییر فایل از «جایگزینی» استفاده کنید. تصویر قبل/بعد در سابقه پرونده می‌ماند.',
      fields: [
        { id: 'name', label: 'نام سند', type: 'text', required: true, value: doc.name || '' },
        { id: 'note', label: 'شرح', type: 'textarea', rows: 2, value: doc.note || '' }
      ],
      okText: 'ذخیره اصلاح',
      onOk: function (v) {
        var list = sfAll(); var rr = list.filter(function (x) { return x.cd === cd; })[0]; var d = rr && (rr.docs || [])[mi]; if (!d) return;
        var before = JSON.parse(JSON.stringify(d)); d.name = (v.name || '').trim(); d.note = (v.note || '').trim(); d.updatedAt = faDateTime(); d.updatedBy = curSession().name;
        rr.documentAudit = rr.documentAudit || []; rr.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'edit', kind: d.docType || 'misc', ref: d._id || d.key || '', before: before, after: JSON.parse(JSON.stringify(d)) });
        rr.timeline = rr.timeline || []; rr.timeline.push({ t: faDateTime(), by: curSession().name, tx: '✏️ اصلاح مشخصات سند ' + (d.name || '') });
        sfSave(list); try { audit('پرونده‌های فروش', 'اصلاح مشخصات سند ' + (d.name || '') + ' در پرونده ' + (rr.inqNo || cd), cd); } catch (e) {}
        if (typeof renderDeals === 'function') renderDeals();
      }
    });
  };

  window.sfReplaceMisc = function (cd, mi) {
    if (typeof attachUploadWidget !== 'function') return;
    var html = '<div class="md-b" id="sfMiscReplaceDlg" style="display:grid;z-index:2700" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:460px"><h3>♻️ جایگزینی سند پرونده</h3><p style="font-size:12px;color:#475569">نسخه قبلی در سابقه حسابرسی نگه‌داری و فایل فعال با نسخه جدید جایگزین می‌شود.</p><div id="sfMiscReplaceUp"></div><div style="text-align:left;margin-top:10px"><button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف</button></div></div></div>';
    (document.getElementById('panels') || document.body).insertAdjacentHTML('beforeend', html);
    attachUploadWidget('sfMiscReplaceUp', 'salesfiles/' + cd, function (newFile) {
      var list = sfAll(); var r = list.filter(function (x) { return x.cd === cd; })[0]; var doc = r && (r.docs || [])[mi];
      if (!r || !doc) { sfDeleteCloud([newFile.key]); return; }
      var before = JSON.parse(JSON.stringify(doc)); var oldKey = doc.key || '';
      doc.key = newFile.key || null; doc.name = newFile.name || doc.name; doc.size = newFile.size || 0; doc._id = genCode('DOC'); doc.version = (+before.version || 1) + 1; doc.replaces = before._id || before.key || ''; doc.updatedAt = faDateTime(); doc.updatedBy = curSession().name;
      ['shipEvents', 'qcEvents', 'costEvents'].forEach(function (ek) { (r[ek] || []).forEach(function (ev) { (ev.files || []).forEach(function (f, fi) { if (oldKey && f.key === oldKey) ev.files[fi] = { _id: doc._id, key: doc.key, name: newFile.name, size: newFile.size || 0, version: doc.version, replaces: doc.replaces }; }); }); });
      r.documentAudit = r.documentAudit || []; r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'replace-file', kind: doc.docType || 'misc', ref: doc._id, before: before, after: JSON.parse(JSON.stringify(doc)) });
      r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '♻️ جایگزینی سند ' + (before.name || '') + ' با ' + (doc.name || '') });
      sfSave(list);
      sfDeleteCloud([oldKey]).then(function (results) {
        var cleaned = !(results || []).some(function (x) { return !x || x.ok === false; });
        if (typeof ptfToast === 'function') ptfToast(cleaned ? 'سند جایگزین و فایل قدیمی پاک شد' : '⚠️ سند جایگزین شد؛ پاک‌سازی فایل قدیمی نیاز به بررسی دارد.', cleaned ? 'ok' : 'warn');
      });
      var dlg = document.getElementById('sfMiscReplaceDlg'); if (dlg) dlg.remove();
      try { audit('پرونده‌های فروش', 'جایگزینی سند پرونده: ' + (before.name || '') + ' ← ' + (doc.name || ''), cd); } catch (e) {}
      if (typeof renderDeals === 'function') renderDeals();
    });
  };

  window.sfDelMiscCommit = function (cd, mi, reason) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    if (!r || !r.docs || !r.docs[mi]) return null;
    var doc = r.docs.splice(mi, 1)[0];
    if (doc) {
      r._docTomb = r._docTomb || {};
      if (doc.key) r._docTomb[doc.key] = new Date().toISOString();
      if (doc._id) r._docTomb[doc._id] = new Date().toISOString();
      if (doc.name) r._docTomb[doc.name] = new Date().toISOString();
      if (doc.key) {
        r._deletedFileKeys = r._deletedFileKeys || [];
        if (r._deletedFileKeys.indexOf(doc.key) < 0) r._deletedFileKeys.push(doc.key);
      }
    }
    /* اگر این ردیف همان فایل نمایش‌داده‌شده زیر رویداد حمل/QC است، پیوند فعال آن
       نیز حذف می‌شود؛ خود رویداد (شاهد مرحله) فقط از دکمه «حذف رویداد» حذف می‌شود. */
    ['shipEvents', 'qcEvents', 'costEvents'].forEach(function (ek) { (r[ek] || []).forEach(function (ev) { ev.files = (ev.files || []).filter(function (f) { return !doc.key || f.key !== doc.key; }); }); });
    r.documentAudit = r.documentAudit || []; r.documentAudit.push({ t: faDateTime(), by: curSession().name, action: 'delete', kind: doc.docType || 'misc', ref: doc._id || doc.key || '', reason: reason, before: JSON.parse(JSON.stringify(doc)) });
    r.timeline = r.timeline || []; r.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🗑 حذف سند ' + (doc.name || '') + ' — دلیل: ' + reason });
    sfSave(list);
    try { audit('پرونده‌های فروش', 'حذف کنترل‌شده سند ' + (doc.name || '') + ' — ' + reason, cd); } catch (e) {}
    renderDeals();
    return doc;
  };

  window.sfDelMisc = function (cd, mi) {
    var reason = prompt('دلیل حذف این سند را وارد کنید (برای سابقه حسابرسی الزامی است):', 'فایل یا مدرک اشتباه');
    if (reason === null) return;
    reason = reason.trim(); if (!reason) { alert('دلیل حذف الزامی است.'); return; }
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    var doc = r && (r.docs || [])[mi]; if (!doc) return;
    sfDeleteCloudThen([doc.key], function () { sfDelMiscCommit(cd, mi, reason); });
  };

  function sfDeleteCloud(keys) {
    keys = (keys || []).filter(Boolean);
    if (!keys.length) return Promise.resolve([]);
    var api = (typeof STORAGE_API !== 'undefined' ? STORAGE_API : '../api/storage.php');
    var headers = typeof ptfStorageAuthHeaders === 'function' ? ptfStorageAuthHeaders(true) : (function () { var h = { 'Content-Type': 'application/json' }; try { var t = (typeof ptfAuthToken === 'function' ? ptfAuthToken() : ''); if (t) h['X-CRM-Token'] = t; } catch (e) {} return h; })();
    return Promise.all(keys.map(function (key) {
      return fetch(api + '?action=delete_case_document', { method: 'POST', headers: headers, body: JSON.stringify({ key: key }) })
        .then(function (r) { return r.text().then(function (txt) { var d = {}; try { d = JSON.parse(txt); } catch (e) {} if (!r.ok || !d.ok) throw new Error(d.error || ('HTTP ' + r.status)); return d; }); })
        .catch(function (err) { return { ok: false, key: key, error: err.message }; });
    }));
  }

  /* حذف امن: تا زمانی که فضای ابری حذف را تأیید نکرده، metadata و مرحله پرونده
     دست‌نخورده می‌ماند. برای فایل‌های بدون key عملیات محلی بلافاصله ادامه می‌یابد. */
  function sfDeleteCloudThen(keys, onOk) {
    sfDeleteCloud(keys).then(function (results) {
      var failed = (results || []).filter(function (x) { return !x || x.ok === false; });
      if (failed.length) {
        if (typeof ptfToast === 'function') ptfToast('⛔ حذف انجام نشد؛ فایل ابری در دسترس نبود و رکورد پرونده بدون تغییر ماند: ' + failed.map(function (x) { return x.key || ''; }).join('، '), 'err');
        return;
      }
      onOk();
    }).catch(function (err) {
      if (typeof ptfToast === 'function') ptfToast('⛔ حذف انجام نشد و رکورد پرونده بدون تغییر ماند: ' + err.message, 'err');
    });
  }

  /* ---------- مختومه‌سازی ---------- */
  /* ===== v19.4: کنترل پیش از مختومه — تحویل موفق + تسویه کامل + کنترل اسناد =====
     هسته قابل تست: sfCloseAudit(r) → { blockers[], warns[], docs{} }
     - blocker «تحویل»: مرحله < ۷ (بدون ثبت تحویل کارفرما) → مختومه با فاکتور ممنوع (AC1).
     - مطالبات باز blocker نرم است: قابل رفع در همان مودال با تسویه خودکار (رفتار US-324 حفظ شد).
     - بدهی باز تامین‌کننده و QC عدم انطباق بدون رفع = هشدار (مانع نیست ولی ثبت و audit می‌شود).
     - کنترل اسناد (AC2): شمارش سند برد/فاکتور/ارسال/QC/متفرقه پیش از بایگانی نمایش داده می‌شود. */
  window.sfCloseAudit = function (r) {
    var out = { blockers: [], warns: [], docs: {}, openInvs: [], remainSum: 0, stage: 0 };
    if (!r) return out;
    var d = sfDocsOf(r.inqNo ? r : { inqNo: '', docs: r.docs || [] });
    out.stage = (typeof sfStageOf === 'function') ? sfStageOf(r) : 0;
    /* ① تحویل موفق (AC1) — عمدا مستقل از مرحله: فاکتور تسویه‌شده مرحله را به ۱۱ می‌برد،
       اما «مدرک تحویل» (رویداد تحویل کارفرما یا وضعیت st7 درخواست) جدا الزامی است تا
       پرونده بدون تحویل واقعی با پرداخت نقدی دور زده نشود (US-437 AC1). */
    var hasDelivery = (r.shipEvents || []).some(function (ev) { return ev.type === 'delivered'; });
    if (!hasDelivery) {
      try {
        var rfqD = getData('ptf_crm_rfqs').filter(function (x) { return x.cd === r.inqNo || x.inqNo === r.inqNo; })[0];
        if (rfqD && rfqD.st === 'st7') hasDelivery = true;
      } catch (eD) {}
    }
    /* UR-12 (ساده‌سازی مختومه): تحویل به‌صورت پیش‌فرض blocker است اما با تأیید صریح
       ثبت‌کننده (closeOverride.deliveryConfirmed + دلیل) قابل عبور است — تا مختومه‌کردن پرونده‌های
       واقعاً تحویل‌شده بدون ثبت رویداد، بی‌دردسر شود؛ مسئولیت در audit ثبت می‌شود. */
    if (!hasDelivery) {
      var ovr = r.closeOverride || {};
      if (ovr.deliveryConfirmed) out.warns.push({ id: 'delivery-override', lb: '🤝 تحویل با تأیید صریح ' + (ovr.by || '') + (ovr.reason ? ' — ' + ovr.reason : '') });
      else out.blockers.push({ id: 'delivery', lb: '🤝 تحویل به کارفرما ثبت نشده است — یا از دکمه «تحویل کارفرما» ثبت کنید یا در این مودال «تحویل انجام شده است» را با ذکر دلیل تأیید کنید' });
    }
    /* ② تسویه کامل (AC1) — blocker نرم: در مودال قابل رفع با تسویه خودکار */
    out.openInvs = d.invoices.filter(function (i) {
      var paid = (window.PTF && PTF.invPaidSum) ? PTF.invPaidSum(i) : ((i.payments || []).concat(i.pays || [])).reduce(function (s2, pp) { return s2 + (+pp.amt || 0); }, 0);
      return i.amount - paid > 0.5;
    });
    out.remainSum = out.openInvs.reduce(function (s2, i) { var paid = (window.PTF && PTF.invPaidSum) ? PTF.invPaidSum(i) : ((i.payments || []).concat(i.pays || [])).reduce(function (s3, pp) { return s3 + (+pp.amt || 0); }, 0); return s2 + (i.amount - paid); }, 0);
    if (out.openInvs.length) out.warns.push({ id: 'recv', lb: '💰 ' + out.openInvs.length + ' فاکتور با مانده وصول‌نشده ' + out.remainSum.toLocaleString('fa-IR') + ' ریال — در گام بعد انتخاب می‌کنید: تسویه‌شده ثبت شود یا باز بماند' });
    /* ③ پوشش خرید واقعی پرونده */
    try {
      if (typeof ptfRealBuyStatus === 'function' && r.inqNo) {
        var rb = ptfRealBuyStatus(r.inqNo);
        if (rb.total && rb.full < rb.total) out.warns.push({ id: 'realbuy', lb: '🛒 خرید واقعی برای ' + rb.full + ' از ' + rb.total + ' قلم کامل است' + (rb.partial ? ' و ' + rb.partial + ' قلم ناقص است' : '') + '.' });
        else if (!rb.has) out.warns.push({ id: 'realbuy-none', lb: '🛒 هنوز هیچ خرید واقعی برای این پرونده ثبت نشده است.' });
      }
    } catch (eRB) {}
    /* ③-ب v34.39.14 (REALBUY-FINANCE-LINK): خرید واقعی بدون گردش تأمین = ازقلم‌افتادن
       از تراز/سود. قبل از بایگانی باید لینک مالی برقرار باشد (ترمیم خودکار یا دستی).
       بدهی باز تأمین (UR-12) همچنان مانع بایگانی نیست — فقط «بدون سند مالی» مانع است. */
    try {
      if (r.inqNo && typeof window.ptfRealBuyFinanceStatus === 'function') {
        var rf = window.ptfRealBuyFinanceStatus(r.inqNo);
        out.realBuyFinance = rf;
        if (rf.unlinked > 0) {
          var amtTxt = (rf.unlinkedAmount || 0).toLocaleString('fa-IR');
          var ovrF = r.closeOverride || {};
          if (ovrF.realbuyFinanceConfirmed) {
            out.warns.push({ id: 'realbuy-finance-override', lb: '🧾 ' + rf.unlinked + ' خرید واقعی بدون گردش (جمع ' + amtTxt + ' ریال) با تأیید صریح ' + (ovrF.by || '') + (ovrF.reason ? ' — ' + ovrF.reason : '') + ' — از محاسبات مالی غایب می‌ماند' });
          } else {
            out.blockers.push({ id: 'realbuy-finance', lb: '🧾 ' + rf.unlinked + ' خرید واقعی بدون ثبت در حساب تأمین‌کننده (جمع ' + amtTxt + ' ریال' + (rf.orphanSup ? ' — ' + rf.orphanSup + ' بدون تأمین‌کننده یکتا' : '') + ') — ابتدا «ترمیم گردش خرید» را بزنید یا فاکتور تأمین ثبت کنید؛ بدون این کار هزینه از تراز/سود می‌افتد. در صورت اصرار، تأیید صریح با ذکر دلیل لازم است.' });
          }
        }
      }
    } catch (eRF) {}
    /* ④ (UR-12): بدهی باز تامین‌کنندگان پرونده — طبق تصمیم کارفرما «بستن پرونده فروش لزوماً به معنای
       بستن حساب تامین‌کنندگان آن درخواست نیست» → حساب تامین‌کننده از مختومهٔ پرونده مستقل است و
       هیچ اثری در کنترل مختومه ندارد (نه blocker و نه هشدار). پیگیری بدهی در پنل تامین‌کنندگان انجام می‌شود.
       توجه v34.39.14: این بند دربارهٔ بدهی *باز* است، نه دربارهٔ خرید *بدون سند* (آن blocker است). */
    /* ⑤ QC عدم انطباق بدون رویداد زیان/رفع بعدی */
    try {
      var ncs = (r.qcEvents || []).filter(function (q) { return q.conf === 'nonconform'; });
      if (ncs.length && !(r.lossEvents || []).length) out.warns.push({ id: 'qc', lb: '⛔ ' + ncs.length + ' رکورد «عدم انطباق» QC بدون ثبت زیان/رفع — پیش از بایگانی بررسی شود (کیس R9)' });
    } catch (eQ) {}
    /* ⑤ کنترل اسناد (AC2) */
    out.docs = { award: (r.awardDocs || []).length, offers: d.offers.length, invoices: d.invoices.length, ship: (r.shipEvents || []).length, qc: (r.qcEvents || []).length, costs: (r.costEvents || []).length, misc: (r.docs || []).length, letters: d.letters.length, supply: (d.supply || []).length };
    /* v33.7.0 (مصوب کارفرما): چک‌های ضمانت (پیش‌پرداخت/حسن انجام/مناقصه) اثر مالی ندارند،
       در پرونده فروش می‌نشینند و باید با پایان پروژه مسترد شوند → ضمانت باز = blocker،
       با تأیید صریح (closeOverride.guaranteeConfirmed) قابل عبور (الگوی UR-12 تحویل). */
    try {
      var guarChqs = (typeof window.ptfChequeIssued === 'function' ? window.ptfChequeIssued() : [])
        .filter(function (c) { return c && c.kind === 'guarantee' && c.dealCd === r.cd && c.st === 'open'; });
      if (guarChqs.length) {
        out.guarCheques = guarChqs;
        var ovrG = r.closeOverride || {};
        if (ovrG.guaranteeConfirmed) out.warns.push({ id: 'guarantee-override', lb: '🛡 ' + guarChqs.length + ' چک ضمانت باز با تأیید صریح ' + (ovrG.by || '') + (ovrG.reason ? ' — ' + ovrG.reason : '') + ' — پیگیری استرداد پس از مختومه بر عهدهٔ ثبت‌کننده است' });
        else out.blockers.push({ id: 'guarantee', lb: '🛡 ' + guarChqs.length + ' چک ضمانت باز برای این پرونده ثبت شده (' + guarChqs.map(function (g) { return g.sayad || g.no || ''; }).join('، ') + ') — ضمانت با پایان پروژه باید مسترد شود: یا از تب چک‌ها «🏆 استرداد ضمانت» بزنید یا در این مودال «استرداد پس از مختومه» را تأیید کنید' });
      }
    } catch (eG) {}
    if (!out.docs.award && r.wonOffer) out.warns.push({ id: 'award', lb: '🏆 سند قطعی برد ثبت نشده — یک بار کشوی پرونده را باز کنید تا مهاجرت نرم انجام شود' });
    try {
      if (r.wonOffer && typeof ptfDocxCoverage === 'function') {
        var covPL = ptfDocxCoverage(r, 'PL');
        var covIN = ptfDocxCoverage(r, 'IN');
        if (covPL.total && covPL.used > 0 && covPL.remain > 0) out.warns.push({ id: 'pl-partial', lb: '🧰 پکینگ لیست رسمی فقط برای ' + covPL.used + ' از ' + covPL.total + ' قلم صادر شده — ' + covPL.remain + ' قلم هنوز بدون پکینگ رسمی‌اند.' });
        if (covIN.total && covIN.used > 0 && covIN.remain > 0) out.warns.push({ id: 'in-partial', lb: '🔬 نوت بازرسی رسمی فقط برای ' + covIN.used + ' از ' + covIN.total + ' قلم صادر شده — ' + covIN.remain + ' قلم هنوز بدون نوت رسمی‌اند.' });
        if ((r.shipEvents || []).some(function (x) { return x.type === 'packing'; }) && covPL.total && covPL.used === 0) out.warns.push({ id: 'pl-missing', lb: '🧰 رویداد/وضعیت پکینگ ثبت شده ولی هنوز پکینگ لیست رسمی صادر نشده است.' });
        if ((r.qcEvents || []).length && covIN.total && covIN.used === 0) out.warns.push({ id: 'in-missing', lb: '🔬 QC/بازرسی ثبت شده ولی هنوز نوت بازرسی رسمی صادر نشده است.' });
      }
    } catch (eC) {}
    return out;
  };
  /* هسته اجرای مختومه با فاکتور — پس از عبور از کنترل (قابل تست) */
  window.sfCloseSettledCommit = function (cd, settleOpen, settleReason) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    if (!r) return false;
    var au = sfCloseAudit(r);
    if (au.blockers.length) return false; /* سد برنامه‌ای — نه فقط UI (درس US-371) */
    if (au.openInvs.length && settleOpen) {
      var invsAll = getData('ptf_crm_invoices');
      var autoSettleReceipts = []; // v31.7.4 BUG-AUDIT-008: Track auto-settle receipts for reversal
      au.openInvs.forEach(function (i) {
        var iv = invsAll.filter(function (x) { return x.cd === i.cd; })[0];
        if (!iv) return;
        var paid = (window.PTF && PTF.invPaidSum) ? PTF.invPaidSum(iv) : ((iv.payments || []).concat(iv.pays || [])).reduce(function (s2, pp) { return s2 + (+pp.amt || 0); }, 0);
        var receiptCd = genCode('RPAY');
        iv.payments = iv.payments || [];
        iv.payments.push({ 
          cd: receiptCd, 
          t: faDate(), 
          amt: iv.amount - paid, 
          how: 'تسویه هنگام مختومه شدن پرونده', 
          by: curSession().name, 
          status: 'posted', 
          autoSettle: true, 
          autoSettleProjectCd: cd, // v31.7.4: Link to project for reversal
          settleReason: settleReason || 'تسویه خودکار هنگام مختومه‌سازی' 
        });
        autoSettleReceipts.push({ invoiceCd: i.cd, receiptCd: receiptCd, amount: iv.amount - paid });
      });
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invsAll, { reason: 'w3' }); else setData('ptf_crm_invoices', invsAll);
      // v31.7.4 BUG-AUDIT-008: Store auto-settle info in project for reversal
      r.autoSettleReceipts = autoSettleReceipts;
      r.autoSettleDate = faDateTime();
      r.autoSettleBy = curSession().name;
      /* AUD-07 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
         کلید ذخیره‌سازی این ماژول همه‌جا 'ptf_crm_deals' است (var K، در ابتدای
         فایل)؛ اینجا به‌اشتباه به یک کلید دیگر ('ptf_crm_salesfiles') که هیچ‌جای
         دیگر این پروژه خوانده نمی‌شود نوشته می‌شد. اصلاح شد تا با sfSave/sfAll
         هم‌راستا باشد. */
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', list, { reason: 'w2' }); else setData('ptf_crm_deals', list);
      try { audit('مطالبات', 'تسویه خودکار ' + au.openInvs.length + ' فاکتور هنگام مختومه شدن پرونده ' + (r.inqNo || cd) + ' — قابل برگشت', r.cd); } catch (e) {}
    }
    try { audit('پرونده‌های فروش', 'کنترل پیش از مختومه US-437 عبور کرد (' + au.warns.map(function (w) { return w.id; }).join('،') + (au.warns.length ? ' — با هشدار' : ' — بدون هشدار') + ') — ' + (r.inqNo || cd), cd); } catch (e2) {}
    sfArchive(r, 'settled', true);
    return true;
  };
  
  // v31.7.4 BUG-AUDIT-008: Reversal function for auto-settle receipts
  window.sfReverseAutoSettle = function (projectCd, reason) {
    /* AUD-07 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
       تسویه‌ی خودکار همیشه بلافاصله پیش از بایگانی‌شدن پرونده اتفاق می‌افتد
       (sfCloseSettledCommit -> sfArchive در همان تابع)؛ یعنی وقتی کاربر
       متوجه اشتباه می‌شود، پرونده دیگر در ptf_crm_deals نیست، بلکه به‌صورت
       رکورد بایگانی‌شده در ptf_crm_projects است. قبلاً این تابع فقط
       ptf_crm_deals را می‌گشت و همیشه با «این پرونده تسویه خودکار ندارد»
       مواجه می‌شد (قابلیت برگشت هرگز در عمل در دسترس نبود). */
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === projectCd; })[0];
    var inArchive = false, archiveList = null;
    if (!r) {
      archiveList = getData('ptf_crm_projects');
      r = archiveList.filter(function (x) { return x.dealCd === projectCd || x.cd === projectCd; })[0];
      inArchive = !!r;
    }
    if (!r || !r.autoSettleReceipts || !r.autoSettleReceipts.length) {
      alert('ℹ️ این پرونده تسویه خودکار ندارد یا قبلاً برگشت داده شده');
      return false;
    }
    if (!reason || !reason.trim()) {
      alert('⛔ دلیل برگشت الزامی است');
      return false;
    }
    
    var invsAll = getData('ptf_crm_invoices');
    var reversedCount = 0;
    var totalAmount = 0;
    
    r.autoSettleReceipts.forEach(function (receipt) {
      var iv = invsAll.filter(function (x) { return x.cd === receipt.invoiceCd; })[0];
      if (!iv || !iv.payments) return;
      
      // Find and mark the auto-settle receipt as reversed
      var found = false;
      iv.payments.forEach(function (p) {
        if (p.cd === receipt.receiptCd && p.autoSettle) {
          p.status = 'reversal';
          p.reversedAt = faDateTime();
          p.reversedBy = curSession().name;
          p.reversalReason = reason;
          found = true;
        }
      });
      /* AUD-07 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
         در مسیر found=true، فقط status رکورد اصلی به 'reversal' تغییر
         می‌کرد اما p.amt دست‌نخورده می‌ماند و هیچ رکورد جبرانی منفی اضافه
         نمی‌شد. چون تمام محاسبات مانده در کل سیستم (savePay، renderReceivables،
         fiscal.js، working-capital.js، customer-finance.js، commission.js)
         بدون فیلتر p.status جمع می‌زنند، این «برگشت» هیچ اثری روی مانده‌ی
         واقعی فاکتور نداشت. راه‌حل: دقیقاً مثل مسیر !found (که از قبل درست
         بود) و مثل الگوی rbac.js#ptfInvoicePayVoid، همیشه یک رکورد پرداخت
         جدید با مبلغ منفی اضافه می‌شود؛ رکورد اصلی فقط برای شفافیت نمایشی
         علامت‌گذاری می‌ماند. */
      iv.payments.push({
        cd: genCode('RPAY'),
        t: faDate(),
        amt: -receipt.amount,
        how: 'برگشت تسویه خودکار',
        by: curSession().name,
        status: 'reversal',
        autoSettleReversal: true,
        originalReceiptCd: receipt.receiptCd,
        originalReceiptFound: found,
        reversalReason: reason
      });
      reversedCount++;
      totalAmount += receipt.amount;
    });
    
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_invoices', invsAll, { reason: 'w3' }); else setData('ptf_crm_invoices', invsAll);
    
    // Clear auto-settle info from project
    r.autoSettleReceipts = [];
    r.autoSettleReversedAt = faDateTime();
    r.autoSettleReversedBy = curSession().name;
    r.autoSettleReversalReason = reason;
    /* AUD-07: رکورد باید در همان کلیدی ذخیره شود که از آن خوانده شده —
       اگر پرونده هنوز باز است در ptf_crm_deals، اگر بایگانی شده در
       ptf_crm_projects. نوشتن روی کلید اشتباه (که پیش‌تر 'ptf_crm_salesfiles'
       بود) باعث می‌شد این علامت‌گذاری هرگز پایدار نماند. */
    if (inArchive) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_projects', archiveList, { reason: 'w2' }); else setData('ptf_crm_projects', archiveList);
    else setData('ptf_crm_deals', list);
    
    try { 
      audit('مطالبات', 'برگشت ' + reversedCount + ' تسویه خودکار به مبلغ ' + totalAmount.toLocaleString('fa-IR') + ' ریال — دلیل: ' + reason, projectCd); 
    } catch (e) {}
    
    if (typeof ptfToast === 'function') {
      ptfToast('✅ ' + reversedCount + ' تسویه خودکار برگشت داده شد', 'ok');
    }
    
    return { count: reversedCount, amount: totalAmount };
  };
  window.sfClose = function (cd) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    /* v21.1 BUG-035 */
    var already = sfFindArchivedProject(r);
    if (already) {
      alert('ℹ️ این پرونده قبلاً بایگانی شده است\n(' + (already.no || '') + ')');
      try { renderDeals(); } catch (e) {}
      return;
    }
    var hasInv = r.inqNo ? sfHasInvoice(r) : false;

    if (hasInv) {
      /* مسیر ۲ (v19.4 — US-437): مودال کنترل پیش از مختومه به جای confirm ساده */
      sfCloseModal(cd);
      return;
    }

    /* مسیر ۱: بدون فاکتور — v14.8: دلیل باخت استاندارد به جای متن آزاد (AC4: محفوظ) */
    sfLostModal(cd);
  };
  /* v19.4: مودال کنترل نهایی — چک‌لیست تحویل/تسویه/اسناد */
  function sfCloseModal(cd) {
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    if (typeof sfAwardEnsure === 'function') sfAwardEnsure(r); /* مهاجرت نرم سند برد قبل از کنترل */
    var au = sfCloseAudit(r);
    var dl = au.docs;
    var docsHtml = '<div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11px;margin-top:6px">' +
      [['🏆 سند برد', dl.award], ['📄 پیشنهاد', dl.offers], ['🧾 فاکتور', dl.invoices], ['🚚 ارسال', dl.ship], ['🔬 QC', dl.qc], ['➕ هزینه', dl.costs], ['📎 متفرقه', dl.misc], ['✉️ نامه', dl.letters], ['🤖 استعلام', dl.supply]].map(function (x) {
        return '<span style="background:' + (x[1] ? '#ecfdf5;color:#065f46' : '#f1f5f9;color:#94a3b8') + ';border-radius:8px;padding:3px 8px">' + x[0] + ': ' + x[1] + '</span>';
      }).join('') + '</div>';
    var blocksHtml = au.blockers.map(function (b) { return '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:7px 11px;font-size:12px;color:#b91c1c;margin-bottom:6px">⛔ ' + b.lb + '</div>'; }).join('');
    var warnsHtml = au.warns.map(function (w) { return '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:7px 11px;font-size:12px;color:#92400e;margin-bottom:6px">' + w.lb + '</div>'; }).join('');
    var canClose = !au.blockers.length;
    /* UR-12: اگر تنها blocker «تحویل» است، مسیر تأیید صریح نمایش داده می‌شود */
    var deliveryOvr = '';
    if (au.blockers.some(function (b) { return b.id === 'delivery'; })) {
      deliveryOvr = '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:8px 11px;margin-bottom:8px"><label style="display:flex;gap:7px;align-items:center;font-size:12.5px;cursor:pointer"><input type="checkbox" id="sfClsDeliv" onchange="sfClsCheckGo()"> تحویل به کارفرما انجام شده است (با مسئولیت ثبت‌کننده)</label><input id="sfClsDelivReason" type="text" placeholder="دلیل/توضیح (اختیاری)" style="width:100%;margin-top:6px;padding:6px;border:1px solid var(--brd);border-radius:8px;font-size:12px"></div>';
    }
    /* v33.7.0: چک ضمانت باز — مسیر تأیید صریح «استرداد پس از مختومه» */
    var guarOvr = '';
    if (au.blockers.some(function (b) { return b.id === 'guarantee'; }) && (au.guarCheques || []).length) {
      guarOvr = '<div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:8px 11px;margin-bottom:8px">' +
        '<div style="font-size:12px;color:#5b21b6;margin-bottom:5px">🛡 ' + au.guarCheques.map(function (g) { return '<b dir="ltr">' + escP(g.sayad || g.no || '') + '</b> — ' + (+g.amt || 0).toLocaleString('fa-IR') + ' ریال (' + ({ advance: 'پیش‌پرداخت', performance: 'حسن انجام', bid: 'مناقصه', other: 'سایر' }[g.guarType] || 'ضمانت') + ')' + (g.st === 'retrieved' ? ' ✅ مسترد' : ' 🔴 باز'); }).join('<br>') + '</div>' +
        '<label style="display:flex;gap:7px;align-items:center;font-size:12.5px;cursor:pointer"><input type="checkbox" id="sfClsGuar" onchange="sfClsCheckGo()"> استرداد ضمانت پس از مختومه پیگیری می‌شود (با مسئولیت ثبت‌کننده)</label>' +
        '<input id="sfClsGuarReason" type="text" placeholder="دلیل/توضیح (اختیاری)" style="width:100%;margin-top:6px;padding:6px;border:1px solid var(--brd);border-radius:8px;font-size:12px"></div>';
    }
    /* v34.39.14: خرید واقعی بدون گردش مالی — ترمیم یک‌کلیکی + تأیید صریح */
    var financeOvr = '';
    if (au.blockers.some(function (b) { return b.id === 'realbuy-finance'; })) {
      var rf0 = au.realBuyFinance || {};
      financeOvr = '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:8px 11px;margin-bottom:8px">' +
        '<div style="font-size:12px;color:#9a3412;margin-bottom:6px">🧾 ' + (rf0.unlinked || 0) + ' خرید بدون گردش (جمع ' + (+(rf0.unlinkedAmount || 0)).toLocaleString('fa-IR') + ' ریال). بدون ثبت در حساب تأمین، از تراز و سود غایب می‌ماند.</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">' +
        '<button type="button" class="bt" style="font-size:12px;background:#b45309" onclick="sfClsRepairRealBuyFinance(\'' + (typeof ptfOnClickArg === 'function' ? ptfOnClickArg(r.inqNo || '') : String(r.inqNo || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")) + '\',\'' + (typeof ptfOnClickArg === 'function' ? ptfOnClickArg(cd) : String(cd).replace(/'/g, "\\'")) + '\')">🔧 ترمیم گردش خرید</button>' +
        '</div>' +
        '<label style="display:flex;gap:7px;align-items:flex-start;font-size:12.5px;cursor:pointer"><input type="checkbox" id="sfClsFin" onchange="sfClsCheckGo()" style="margin-top:3px"> می‌دانم این خریدها بدون سند مالی بایگانی می‌شوند و از محاسبات مالی غایب می‌مانند (با مسئولیت ثبت‌کننده)</label>' +
        '<input id="sfClsFinReason" type="text" placeholder="دلیل اجباری برای عبور بدون ترمیم" style="width:100%;margin-top:6px;padding:6px;border:1px solid var(--brd);border-radius:8px;font-size:12px"></div>';
    }
    window.sfClsRepairRealBuyFinance = function (inqNo, dealCd) {
      if (typeof window.slRepairCashPurchaseLedger !== 'function') { alert('ماژول حساب تأمین بارگذاری نشده — صفحه را تازه کنید.'); return; }
      var res = window.slRepairCashPurchaseLedger({ inqNo: inqNo });
      /* مودال را از نو باز کن تا blockerها تازه شوند */
      try {
        var dlg = document.getElementById('sfClsDlg'); if (dlg) dlg.remove();
      } catch (e) {}
      if (typeof sfCloseModal === 'function') sfCloseModal(dealCd);
      else if (typeof window.sfClose === 'function') window.sfClose(dealCd);
    };
    window.sfClsCheckGo = function () {
      var go = document.getElementById('sfClsGoBtn'); if (!go) return;
      var delivOk = !document.getElementById('sfClsDeliv') || document.getElementById('sfClsDeliv').checked;
      var guarOk = !document.getElementById('sfClsGuar') || document.getElementById('sfClsGuar').checked;
      var finEl = document.getElementById('sfClsFin');
      var finOk = !finEl || finEl.checked;
      go.disabled = !(delivOk && guarOk && finOk);
    };
    var settleChk = au.openInvs.length
      ? '<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:8px 11px;margin-bottom:8px"><label style="display:flex;gap:7px;align-items:center;font-size:12.5px;cursor:pointer"><input type="checkbox" id="sfClsSettle" checked> مانده ' + au.remainSum.toLocaleString('fa-IR') + ' ریال مطالبات «تسویه‌شده» ثبت شود — بدون تیک: مطالبات باز می‌ماند</label><textarea id="sfClsSettleReason" rows="2" style="width:100%;margin-top:7px" placeholder="دلیل تسویه خودکار را وارد کنید — اجباری"></textarea></div>'
      : '';
    var html = '<div class="md-b" id="sfClsDlg" style="display:grid;z-index:2400" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:520px">' +
      '<h3>🏁 کنترل پیش از مختومه — ' + escP(r.inqNo || cd) + '</h3>' +
      '<div style="font-size:12px;color:#475569;margin-bottom:8px">US-437: مختومه فقط پس از <b>تحویل موفق</b> و <b>تسویه کامل</b> — همه اسناد پیش از بایگانی کنترل می‌شوند و کل پرونده (سند برد، QC، ارسال، هزینه‌ها، زیان‌ها) به بایگانی منتقل می‌شود.</div>' +
      '<div style="background:#f8fafc;border:1px solid var(--brd);border-radius:12px;padding:9px 12px;font-size:12.5px;margin-bottom:8px"><b>🧭 مرحله فعلی: ' + escP(typeof sfStageLabel === 'function' ? sfStageLabel(r) : '') + '</b> (' + au.stage + '/12)' + docsHtml + '</div>' +
      blocksHtml + warnsHtml + deliveryOvr + guarOvr + financeOvr + settleChk +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px">' +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف</button>' +
      (canClose
        ? '<button class="bt" id="sfClsGoBtn" style="background:#b45309" onclick="sfCloseGo(\'' + ptfOnClickArg(cd) + '\')">🏁 مختومه و انتقال به بایگانی</button>'
        : (function () {
            var onlyOverride = au.blockers.every(function (b) { return b.id === 'delivery' || b.id === 'guarantee'; });
            return onlyOverride
              ? '<button class="bt" id="sfClsGoBtn" disabled style="background:#b45309" onclick="sfCloseGo(\'' + ptfOnClickArg(cd) + '\')">🏁 مختومه (پس از تأیید موارد بالا)</button>'
              : '<button class="bt" style="background:#94a3b8;cursor:not-allowed" onclick="alert(\'⛔ ابتدا موارد قرمز را رفع کنید — مختومه بدون تحویل موفق ممکن نیست\')">🔒 مختومه قفل است</button>';
          })()) +
      '</div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  }
  window.sfCloseGo = function (cd) {
    var settle = !!((document.getElementById('sfClsSettle') || {}).checked);
    var settleReason = ((document.getElementById('sfClsSettleReason') || {}).value || '').trim();
    if (settle && !settleReason) { alert('⛔ برای تسویه خودکار، دلیل الزامی است.'); return; }
    var r = sfAll().filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    /* UR-12: تأیید صریح تحویل (در صورت وجود) روی رکورد ذخیره می‌شود تا audit بعدی blocker نداشته باشد */
    var delivChk = document.getElementById('sfClsDeliv');
    if (delivChk && delivChk.checked) {
      var list = sfAll(); var rr = list.filter(function (x) { return x.cd === cd; })[0];
      if (rr) {
        rr.closeOverride = rr.closeOverride || {};
        rr.closeOverride.deliveryConfirmed = true;
        rr.closeOverride.reason = ((document.getElementById('sfClsDelivReason') || {}).value || '').trim();
        rr.closeOverride.by = curSession().name;
        rr.closeOverride.t = faDateTime();
        sfSave(list);
        r = rr;
      }
    }
    /* v33.7.0: تأیید صریح «استرداد ضمانت پس از مختومه» */
    var guarChk = document.getElementById('sfClsGuar');
    if (guarChk && guarChk.checked) {
      var listG = sfAll(); var rrG = listG.filter(function (x) { return x.cd === cd; })[0];
      if (rrG) {
        rrG.closeOverride = rrG.closeOverride || {};
        rrG.closeOverride.guaranteeConfirmed = true;
        rrG.closeOverride.guaranteeReason = ((document.getElementById('sfClsGuarReason') || {}).value || '').trim();
        rrG.closeOverride.by = curSession().name;
        rrG.closeOverride.t = faDateTime();
        sfSave(listG);
        r = rrG;
      }
    }
    /* v34.39.14: تأیید صریح عبور از خرید بدون گردش مالی */
    var finChk = document.getElementById('sfClsFin');
    if (finChk && finChk.checked) {
      var finReason = ((document.getElementById('sfClsFinReason') || {}).value || '').trim();
      if (!finReason) { alert('⛔ برای عبور بدون ترمیم گردش خرید، ذکر دلیل الزامی است.'); return; }
      var listF = sfAll(); var rrF = listF.filter(function (x) { return x.cd === cd; })[0];
      if (rrF) {
        rrF.closeOverride = rrF.closeOverride || {};
        rrF.closeOverride.realbuyFinanceConfirmed = true;
        rrF.closeOverride.realbuyFinanceReason = finReason;
        rrF.closeOverride.reason = rrF.closeOverride.reason || finReason;
        rrF.closeOverride.by = curSession().name;
        rrF.closeOverride.t = faDateTime();
        sfSave(listF);
        r = rrF;
        try { audit('پرونده‌های فروش', 'تأیید صریح بایگانی با خرید بدون گردش مالی — ' + finReason, cd); } catch (eAf) {}
      }
    }
    var au = sfCloseAudit(r);
    if (window.PTF_SALES_DOMAIN_V2 && au.openInvs.length) { alert('⛔ پرونده دارای مطالبات باز است. معماری یکپارچه اجازه ساخت وصولی مصنوعی هنگام مختومه را نمی‌دهد؛ ابتدا دریافت واقعی را از «دریافت و حساب پرونده» ثبت کنید.'); return; }
    if (au.openInvs.length && !settle) { alert('⛔ با مطالبات باز نمی‌توان مختومه کرد — یا تیک تسویه را بزنید یا ابتدا وصولی‌ها را ثبت کنید.'); return; }
    if (!confirm('🏁 تایید نهایی مختومه پرونده «' + (r.inqNo || cd) + '»:\n\nپایان پروژه و تسویه کامل — کل پرونده با تمام اسناد به «بایگانی» منتقل می‌شود.\n\nادامه می‌دهید؟')) return;
    var ok = sfCloseSettledCommit(cd, settle, settleReason);
    var dlg = document.getElementById('sfClsDlg');
    if (dlg) dlg.remove();
    if (!ok) alert('⛔ کنترل مختومه رد شد — موارد قرمز را رفع کنید.');
  };

  /* v14.8: مودال انتخاب دلیل استاندارد باخت + توضیح اختیاری */
  function sfLostModal(cd) {
    var opts = SF_LOST_REASONS.map(function (x) {
      return '<option value="' + x.id + '">' + x.lb + '</option>';
    }).join('');
    var html = '<div class="md-b" style="display:grid;z-index:2400" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:460px">' +
      '<h3>🚫 مختومه بدون فاکتور — دلیل باخت</h3>' +
      '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:8px 12px;font-size:12px;color:#92400e;margin-bottom:10px">دلیل استاندارد انتخاب کنید — این داده مبنای گزارش مدیریتی Win/Loss است.</div>' +
      '<div class="fld"><label>دلیل باخت *</label><select id="sfLostReason">' + opts + '</select></div>' +
      '<div class="fld"><label>توضیح تکمیلی (اختیاری)</label><textarea id="sfLostNote" rows="2" placeholder="مثلا: قیمت رقیب ۱۲٪ پایین‌تر بود"></textarea></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px">' +
      '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف</button>' +
      '<button class="bt" style="background:#b45309" onclick="this.closest(\'.md-b\').remove();sfCloseLost(\'' + ptfOnClickArg(cd) + '\',(document.getElementById(\'sfLostReason\')||{}).value,((document.getElementById(\'sfLostNote\')||{}).value||\'\'))">🚫 مختومه شود</button>' +
      '</div></div></div>';
    document.getElementById('panels').insertAdjacentHTML('beforeend', html);
  }

  /* v14.8: ادامه مختومه‌سازی باخت با دلیل استاندارد (قابل فراخوانی برنامه‌ای/تست) */

  /* v21.1 BUG-035: یافتن بایگانی قبلی برای همین پرونده (دو-شناسه‌ای inqNo/cd) */
  function sfArchiveAliases(r) {
    var out = [];
    if (!r) return out;
    if (r.inqNo) out.push(String(r.inqNo));
    if (r.cd && out.indexOf(String(r.cd)) < 0) out.push(String(r.cd));
    try {
      var rfqs = getData('ptf_crm_rfqs') || [];
      rfqs.forEach(function (q) {
        var hit = (r.inqNo && (q.inqNo === r.inqNo || q.cd === r.inqNo)) ||
                  (r.cd && (q.cd === r.cd || q.inqNo === r.cd));
        if (!hit) return;
        if (q.cd && out.indexOf(String(q.cd)) < 0) out.push(String(q.cd));
        if (q.inqNo && out.indexOf(String(q.inqNo)) < 0) out.push(String(q.inqNo));
      });
    } catch (e) {}
    return out;
  }
  function sfFindArchivedProject(r) {
    var aliases = sfArchiveAliases(r);
    if (!aliases.length) return null;
    var prjs = getData('ptf_crm_projects') || [];
    for (var i = 0; i < prjs.length; i++) {
      var p = prjs[i];
      if (!p) continue;
      if (p.state !== 'archived' && p.origin !== 'salesfile') continue;
      var keys = [p.inqNo, p.cd, p.no ? String(p.no).replace(/^ARC-/, '') : ''];
      for (var k = 0; k < keys.length; k++) {
        if (keys[k] && aliases.indexOf(String(keys[k])) > -1) return p;
      }
    }
    return null;
  }
  /* v21.1 BUG-035: علامت‌گذاری پیشنهادها/درخواست مرتبط پس از باخت */
  function sfMarkLostRelated(r) {
    try {
      var aliases = sfArchiveAliases(r);
      var offers = getData('ptf_crm_offers') || [];
      var changed = false;
      offers.forEach(function (o) {
        if (!o || !o.inqNo) return;
        if (aliases.indexOf(String(o.inqNo)) < 0) return;
        if (o.st === 'won') return; /* برنده را دست نزن */
        if (o.st !== 'lost') { o.st = 'lost'; changed = true; }
        if (!o.lostAt) { o.lostAt = (typeof faDateTime === 'function' ? faDateTime() : ''); changed = true; }
      });
      if (changed) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_offers', offers, { reason: 'w4' }); else setData('ptf_crm_offers', offers);
    } catch (e) {}
    try {
      var aliases2 = sfArchiveAliases(r);
      var rfqs = getData('ptf_crm_rfqs') || [];
      var ch2 = false;
      rfqs.forEach(function (q) {
        if (!q) return;
        var hit = aliases2.indexOf(String(q.cd || '')) > -1 || aliases2.indexOf(String(q.inqNo || '')) > -1;
        if (!hit) return;
        if (q.st !== 'stX' && q.st !== 'st7') { q.st = 'stX'; ch2 = true; }
      });
      if (ch2) if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_rfqs', rfqs, { reason: 'w2' }); else setData('ptf_crm_rfqs', rfqs);
    } catch (e2) {}
  }

  window.sfCloseLost = function (cd, reasonId, note) {
    var list = sfAll();
    var r = list.filter(function (x) { return x.cd === cd; })[0];
    if (!r) return;
    /* v21.1 BUG-035: جلوگیری از بایگانی تکراری */
    var alreadyLost = sfFindArchivedProject(r);
    if (alreadyLost) {
      alert('ℹ️ این پرونده قبلاً بایگانی شده است\n(' + (alreadyLost.no || '') + (alreadyLost.closeKind ? ' — ' + alreadyLost.closeKind : '') + ')');
      try { renderDeals(); } catch (e) {}
      return;
    }
    var rl = SF_LOST_REASONS.filter(function (x) { return x.id === reasonId; })[0] || SF_LOST_REASONS[SF_LOST_REASONS.length - 1];
    var why = rl.lb + (note && String(note).trim() ? ' — ' + String(note).trim() : '');
    var miscKeys = (r.docs || []).map(function (m) { return m.key; }).filter(Boolean);
    function proceed() {
      if (miscKeys.length && !confirm('⚠️ هشدار نهایی: ' + miscKeys.length + ' سند متفرقه این پرونده از فضای ابری «برای همیشه» پاک می‌شود.\nادامه می‌دهید؟')) return;
      sfDeleteCloud(miscKeys);
      r.docs = (r.docs || []).map(function (m) { return { name: m.name, t: m.t, by: m.by, purged: true }; }); // فقط متادیتا برای آمار
      sfArchive(r, 'lost', false, why, rl.id);
    }
    if (miscKeys.length) {
      /* پیشنهاد دانلود قبل از حذف */
      var dl = confirm('این پرونده ' + miscKeys.length + ' سند متفرقه در فضای ابری دارد که هنگام مختومه شدن پاک می‌شوند.\n\nآیا می‌خواهید قبل از حذف، اسناد را دانلود کنید؟\n(OK = نمایش اسناد برای دانلود | Cancel = ادامه بدون دانلود)');
      if (dl) {
        var links = (r.docs || []).filter(function (m) { return m.key; }).map(function (m, i2) {
          return '<div style="padding:6px 0;border-bottom:1px dashed var(--brd)"><a href="javascript:void(0)" onclick="openStoredFile(\'' + ptfOnClickArg(m.key) + '\')" style="color:#0e7490">⬇️ ' + escP(m.name) + '</a></div>';
        }).join('');
        var html = '<div class="md-b" style="display:grid;z-index:2500" onclick="if(event.target===this)this.remove()"><div class="md" style="max-width:480px">' +
          '<h3>⬇️ دانلود اسناد قبل از مختومه شدن</h3>' + links +
          '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">' +
          '<button class="bt bt-o" onclick="this.closest(\'.md-b\').remove()">انصراف از مختومه کردن</button>' +
          '<button class="bt" style="background:#b45309" onclick="this.closest(\'.md-b\').remove();window._sfProceedClose()">دانلود کردم — ادامه مختومه‌سازی</button></div></div></div>';
        document.getElementById('panels').insertAdjacentHTML('beforeend', html);
        window._sfProceedClose = proceed;
        return;
      }
    }
    proceed();
  };

  /* انتقال به بایگانی (ماژول projects با نام جدید) */
  function sfArchive(r, closeKind, keepDocs, why, reasonId) {
    /* v21.1 BUG-035: idempotent — اگر قبلاً بایگانی شده، رکورد تکراری نساز */
    var existing = sfFindArchivedProject(r);
    if (existing) {
      try { sfRemoveDeal(r, 'sf-archive-dedupe'); } catch (e) {}
      window._sfOpen = null;
      try { renderDeals(); } catch (e2) {}
      if (typeof ptfToast === 'function') ptfToast('این پرونده قبلاً بایگانی شده است', 'ok');
      return existing;
    }
    var d = r.inqNo ? sfDocsOf(r) : { offers: [], letters: [], invoices: [], misc: r.docs || [], supply: [] };
    var prjs = getData('ptf_crm_projects');
    /* BUG-ARCHIVE: snapshot کامل فهرست اسناد پرونده (پیشنهادها/نامه‌ها/فاکتورها/استعلام‌ها/متفرقه)
       همراه بایگانی ذخیره می‌شود تا «تمام اسناد پرونده» حتی اگر دادهٔ زنده بعداً تغییر کند،
       در بایگانی قابل مشاهده باشند. */
    var docSnap = {
      offers: d.offers.map(function (o) { return { no: o.no, kind: o.kind, rev: o.rev || 0, t: o.t || '', st: o.st || '' }; }),
      letters: d.letters.map(function (l) { return { no: l.no, subject: l.subject || '', kind: l.kind || '', t: l.t || '' }; }),
      invoices: d.invoices.map(function (i) { return { no: i.no, offerNo: i.offerNo, amount: +i.amount || 0, t: i.t || i.invDate || '' }; }),
      supply: d.supply.map(function (q) { return { no: q.no || q.cd || '', t: q.t || '' }; }),
      misc: (r.docs || []).map(function (m) { return { name: m.name, key: m.key || null, t: m.t, by: m.by }; })
    };
    /* v34.38.14 (ARCHIVE-ATOMIC): رکورد بایگانی تا امروز «cd» نداشت و هر ذخیرهٔ
       کالکشن projects به legacy تکیه‌کل (پوش کل آرایه) تنزل می‌یافت. با cd پایدار و
       قطعی (مشتق از cd پرونده: تلاش مجدد/دوبار بایگانی، همان رکورد را upsert می‌کند،
       نه رونوشت) بایگانی از مسیر فرمان اتمیک انجام می‌شود. */
    var arcCd = r.cd ? ('ARC-' + String(r.cd).replace(/[^A-Za-z0-9._:-]/g, '-')).slice(0, 60)
                     : (typeof genCode === 'function' ? genCode('ARC') : ('ARC-' + Date.now().toString(36)));
    var rec = {
      cd: arcCd, /* v34.38.14 */
      no: 'ARC-' + (r.inqNo || r.cd),
      dealCd: r.cd || '', /* AUD-07: مرجع پرونده‌ی اصلی برای یافتن بایگانی از روی cd سابق (sfReverseAutoSettle) */
      buyerCo: r.buyerCo || '',
      offerNo: r.wonOffer || (d.offers.filter(function(o){return o&&o.st==='won';})[0] || d.offers[0] || {}).no || r.offerNo || '',
      wonOffer: r.wonOffer || (d.offers.filter(function(o){return o&&o.st==='won';})[0] || {}).no || r.offerNo || '',
      inqNo: r.inqNo || '',
      state: 'archived',
      origin: 'salesfile',
      closeKind: closeKind, /* lost | settled */
      closeWhy: why || '',
      closeReason: reasonId || (closeKind === 'settled' ? 'won' : ''), /* v14.8: کد دلیل استاندارد برای گزارش Win/Loss */
      lossEvents: (r.lossEvents || []).slice(), /* v18.0 US-421: زیان‌های ثبت‌شده همراه پرونده به بایگانی منتقل می‌شوند */
      awardDocs: (r.awardDocs || []).slice(), /* v19.1 US-432: snapshot اسناد قطعی برد همراه پرونده بایگانی می‌شود */
      qcEvents: (r.qcEvents || []).slice(), /* v19.1 US-434ف۱: سوابق QC/بازرسی حفظ می‌شود */
      shipEvents: (r.shipEvents || []).slice(), /* v19.2 US-434ف۲: سوابق ارسال/تحویل حفظ می‌شود */
      costEvents: (r.costEvents || []).slice(), /* v19.1: هزینه‌های مستقیم پرونده (v18.6) هم به بایگانی */
      closedAt: faDateTime(),
      closedBy: curSession().name,
      /* AUD-07 (ممیزی ۱۴۰۵/۰۵/۰۷ — crm/AUDIT-FINANCIAL-SYSTEM-2026-07-29.md):
         sfCloseSettledCommit درست همین قبل، r.autoSettleReceipts را برای
         تسویه‌ی خودکار فاکتور باز ست می‌کند و بلافاصله sfArchive را صدا
         می‌زند که r را برای همیشه از ptf_crm_deals حذف و به این رکورد
         بایگانی تبدیل می‌کند. بدون این سه خط، autoSettleReceipts هرگز به
         بایگانی منتقل نمی‌شد و sfReverseAutoSettle (که روی همین کلید
         cd جست‌وجو می‌کند) همیشه با «این پرونده تسویه خودکار ندارد» مواجه
         می‌شد — یعنی قابلیت برگشت عملاً هرگز در دسترس نبود. */
      autoSettleReceipts: (r.autoSettleReceipts || []).slice(),
      autoSettleDate: r.autoSettleDate || '',
      autoSettleBy: r.autoSettleBy || '',
      stats: { offers: d.offers.length, letters: d.letters.length, invoices: d.invoices.length, misc: (r.docs || []).length, supply: (d.supply || []).length, /* v17.1 */
               totalCO: d.offers.filter(function (o) { return o.kind !== 'TO'; }).reduce(function (s, o) { return s + (o.items || []).reduce(function (s2, it) { return s2 + (+it.qty || 0) * (+it.price || 0); }, 0); }, 0),
               totalCOCur: (d.offers.filter(function (o) { return o.kind !== 'TO' && o.currency && o.currency !== 'IRR'; })[0] || {}).currency || 'IRR', /* v17.4 US-416 */
               lossIrr: (typeof ptfProjectLossTotal === 'function' ? ptfProjectLossTotal(r) : (r.lossEvents || []).reduce(function(s,x){return s+(+x.amt||0);},0)) /* v18.0 US-421 */ },
      docs: keepDocs ? (r.docs || []).map(function (m) { return { folder: 'misc', name: m.name, key: m.key || null, t: m.t, by: m.by }; }) : [],
      docSnap: docSnap, /* BUG-ARCHIVE: فهرست کامل اسناد بایگانی‌شده */
      /* v34.39.18: offerNos باید حداقل شمارهٔ برنده را داشته باشد حتی اگر sfDocsOf خالی باشد */
      offerNos: (function () {
        var nos = (d.offers || []).map(function (o) { return o && o.no; }).filter(Boolean);
        var won = r.wonOffer || r.offerNo || '';
        if (won && nos.indexOf(won) < 0) nos.unshift(won);
        return nos;
      })(),
      rootOfferId: r.rootOfferId || '',
      linkedOffers: (r.linkedOffers || []).slice(),
      /* v34.38.14 (RESTORE): تایم‌لاین اصلی پرونده و وضعیت پیش از مختومه همراه آرشیو
         نگه داشته می‌شود تا «به جریان انداختن» از بایگانی، پرونده را با حافظهٔ کامل
         برگرداند (پیش از این تایم‌لاین با بایگانی برای همیشه از دست می‌رفت). */
      dueISO: r.dueISO || '', dueFa: r.dueFa || '', /* v34.39.86 (CASE-STATUS-PDF): تحویل تعهدی باید در سند وضعیتِ بایگانی هم باشد */
      originTimeline: (r.timeline || []).slice(),
      origSt: r.st || 'open',
      t: faDateTime(),
      timeline: [{ t: faDateTime(), by: curSession().name, tx: closeKind === 'settled' ? '🏁 مختومه — پایان پروژه و تسویه کامل (انتقال از پرونده‌های فروش)' : '🚫 مختومه بدون فاکتور — ' + (why || '') }]
    };
    /* v34.38.3 (PRJ-COST-RESURRECTION): دانش حذف هزینه‌ها (tombstone) همراه بایگانی
       منتقل می‌شود تا گزارش مالی/merge بعدی هرگز هزینهٔ حذف‌شدهٔ پیش از بایگانی را
       باز نشمارد (پروندهٔ بایگانی‌شده باید خودش تاریخچهٔ حذفش را حمل کند). */
    if (r._costTomb) rec._costTomb = Object.assign({}, r._costTomb);
    prjs.unshift(rec);
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_projects', prjs, { reason: 'w2' }); else setData('ptf_crm_projects', prjs);
    /* v21.1 BUG-035: پیشنهادها/درخواست مرتبط را lost/stX کن تا فرصت دوباره نیاید */
    if (closeKind === 'lost') sfMarkLostRelated(r);
    /* حذف از پرونده‌های فروش — v34.38.14: هدفمند و از مسیر فرمان (رضایت سپر حذف انبوه) */
    sfRemoveDeal(r, 'sf-archive');
    /* v34.38.6 (DEAL-DUE-SETTLED): با مختومه/بایگانی پرونده، همهٔ کارت‌های اقدامِ
       منسوب به این پرونده (تحویل تعهدی deal-due / qc-ncr / delivery-next) برای
       همهٔ گیرندگان بسته می‌شوند — دیگر هیچ‌کس هشدار تحویلِ پروندهٔ مختومه نمی‌بیند. */
    try { if (typeof window.ntfResolveByRef === 'function') window.ntfResolveByRef(r.cd); } catch (eNR) {}
    try { audit('پرونده‌های فروش', 'مختومه (' + (closeKind === 'settled' ? 'تسویه کامل' : 'بدون فاکتور') + ') و انتقال به بایگانی: ' + (r.inqNo || r.cd), r.cd); } catch (e) {}
    if (typeof notify === 'function') notify({ toRoles: ['admin', 'chairman', 'ceo'], title: '📦 پرونده فروش ' + (r.inqNo || r.cd) + ' مختومه و به بایگانی منتقل شد (' + (closeKind === 'settled' ? 'تسویه کامل' : 'بدون فاکتور: ' + (why || '')) + ')', kind: 'system', channels: ['cart'] });
    window._sfOpen = null;
    renderDeals();
    if (typeof ptfToast === 'function') ptfToast('پرونده مختومه و به بایگانی منتقل شد', 'ok');
  }

  /* ═══ v34.38.14 (CASE-UNIQUENESS): قانون «یک پرونده = یک محل».
     پرونده‌ای که در بایگانی به‌عنوان مختومه ثبت شده (state archived / origin salesfile)
     هرگز نباید هم‌زمان در پرونده‌های فروش دیده شود. این جارو در هر رندر فهرست فروش
     و پس از هر بازگشت‌از‌بایگانی اجرا می‌شود و نسخهٔ زندهٔ تکراری را — فقط با اثباتِ
     وجود رکورد بایگانی — از مسیر فرمان (تک‌رکوردی، prevArr صریح، tombstone‌دار) حذف
     می‌کند؛ هم دادهٔ آلودهٔ قبلی (پروندهٔ هم‌زمان در دو محل) را التیام می‌دهد، هم
     هر بازگشت تصادفی آینده را — از هر مسیر sync — خنثی می‌کند. */
  window.ptfSalesfileUniquenessSweep = function (opts) {
    opts = opts || {};
    var out = { ok: true, scanned: 0, removed: [], removedArchived: [], kept: 0 };
    var list = [];
    try { list = sfAll(); } catch (e0) { out.ok = false; return out; }
    out.scanned = list.length;
    var dupPairs = [];
    try {
      list.forEach(function (r) {
        if (!r || !r.cd) return;
        var p = sfFindArchivedProject(r);
        if (p) dupPairs.push({ deal: r, arc: p });
      });
    } catch (e1) { out.ok = false; return out; }
    if (!dupPairs.length) { out.kept = list.length; return out; }
    /* v34.39.22 (RESTORE-TOMBSTONE-REKILL — گام ⑤): قصد «به جریان انداختن» برنده است.
       نسخهٔ زنده‌ای که restoredFrom همان رکورد بایگانی را نشان می‌دهد (به‌جریان‌افتادهٔ
       واقعی یا بازماندهٔ دستگاه stale)، مالک قطعی پرونده است؛ رکورد بایگانیِ زامبی
       (رستاخیزیافته از دستگاه کهنه) حذف می‌شود، نه پروندهٔ به‌جریان‌افتاده. رفتار قبلی
       (حذف نسخهٔ زنده به سود بایگانی — قرارداد U3) فقط برای دوقلوهای «بدون restoredFrom»
       می‌ماند؛ التیام دادهٔ آلودهٔ قبلی همچنان از همان مسیر انجام می‌شود. */
    var rmDeal = {}, zombieArcs = [];
    dupPairs.forEach(function (pair) {
      var r = pair.deal, p = pair.arc;
      var src = String(r.restoredFrom || '');
      var pIsSource = !!src && (src === String(p.no || '') || src === String(p.cd || ''));
      if (pIsSource) zombieArcs.push(p);
      else rmDeal[String(r.cd)] = 1;
    });
    var after = list.filter(function (r) { return !(r && rmDeal[String(r.cd)]); });
    var prjs = [];
    try { prjs = getData('ptf_crm_projects') || []; } catch (eP) { prjs = []; }
    var zombieKey = {};
    zombieArcs.forEach(function (p) {
      zombieKey['no:' + String(p.no || '')] = 1;
      zombieKey['cd:' + String(p.cd || '')] = 1;
    });
    var prjAfter = prjs.filter(function (p) {
      if (!p) return true;
      if (zombieKey['no:' + String(p.no || '')] || zombieKey['cd:' + String(p.cd || '')]) return false;
      return true;
    });
    var dealsChanged = Object.keys(rmDeal).length > 0;
    var prjsChanged = prjAfter.length !== prjs.length;
    if (!dealsChanged && !prjsChanged) { out.kept = list.length; return out; }
    try {
      if (dealsChanged) sfSave(after, { reason: 'sf-unique-sweep', prevArr: list.slice(), allowBulkDelete: true });
      if (prjsChanged) {
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_projects', prjAfter, { reason: 'sf-unique-sweep-keep-restored', prevArr: prjs.slice(), allowBulkDelete: true });
        else setData('ptf_crm_projects', prjAfter);
        out.removedArchived = zombieArcs.map(function (p) { return String(p.no || p.cd || ''); });
      }
      out.removed = Object.keys(rmDeal);
      out.kept = after.length;
      try {
        audit('یکپارچگی داده', '🧹 جاروی یکتایی پرونده: ' +
          (out.removed.length ? out.removed.length + ' نسخهٔ تکراریِ هم‌زمان با بایگانی از پرونده‌های فروش حذف شد (' + out.removed.join('، ') + ')' : '') +
          (out.removedArchived.length ? (out.removed.length ? '؛ ' : '') + 'رکورد بایگانیِ زامبیِ پروندهٔ به‌جریان‌افتاده حذف شد (' + out.removedArchived.join('، ') + ')' : ''),
          out.removed[0] || out.removedArchived[0] || '');
      } catch (eA) {}
      if (!opts.quiet && typeof ptfToast === 'function') {
        ptfToast('🧹 ماهیت یکتای پرونده اعمال شد' +
          (out.removed.length ? ': ' + out.removed.length + ' نسخهٔ تکراری از فهرست فروش پاک شد' : '') +
          (out.removedArchived.length ? '؛ رکورد بایگانی زامبیِ پروندهٔ به‌جریان‌افتاده حذف شد' : ''), 'ok');
      }
    } catch (e2) { out.ok = false; }
    return out;
  };

  /* v34.38.14 (RESTORE): خنثی‌سازی سنگ‌قبرهای حذفِ همین پرونده تا در push/pull بعدی
     دوباره حذف نشود — قرینهٔ دقیق گام ② entity_restore سرور (kind → restored:<kind>).
     بدون این گام، بازگرداندن پرونده پس از بایگانیِ موفقِ فرمانی، tombstone قدیمی
     رکورد را در sync بعدی دوباره می‌کشت. */
  function sfNeutralizeDealTombstones(cds) {
    var fixed = 0;
    if (!cds || !cds.length) return fixed;
    var want = {};
    cds.forEach(function (c) { if (c) want[String(c)] = 1; });
    var before = [];
    try { before = getData('ptf_crm_deleted_archive') || []; } catch (e) { return fixed; }
    if (!before.length) return fixed;
    var arch = JSON.parse(JSON.stringify(before)); /* کلون — کش/آرایهٔ مشترک mutate نمی‌شود */
    var dealKinds = { deal: 1, deals: 1, salesfile: 1 }; /* عین sync_tombstone_kinds_for_key(ptf_crm_deals) در سرور */
    var changed = false;
    arch.forEach(function (a) {
      if (!a || typeof a !== 'object') return;
      var kind = String(a.kind || '').toLowerCase();
      if (!kind || kind.indexOf('restored:') === 0) return;
      var hit = false;
      if (kind === 'archive_purge') {
        [a.id, a.cd, a.no].forEach(function (x) { if (x != null && want[String(x)]) hit = true; });
        (a.aliases || []).forEach(function (x) { if (x != null && want[String(x)]) hit = true; });
        var idn = (a.identities && a.identities['ptf_crm_deals']) || [];
        idn.forEach(function (x) { if (x != null && want[String(x)]) hit = true; });
      } else if (dealKinds[kind]) {
        var k = String(a.id || a.no || a.cd || '');
        if (k && want[k]) hit = true;
      }
      if (!hit) return;
      a.kind = 'restored:' + String(a.kind || '');
      try { a.restoredAt = faDateTime(); a.restoredBy = (curSession() || {}).name || ''; } catch (eM) {}
      changed = true; fixed++;
    });
    if (changed) {
      try {
        if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deleted_archive', arch, { reason: 'sf-restore', prevArr: before });
        else setData('ptf_crm_deleted_archive', arch);
      } catch (eS) {}
      /* v34.39.22 (RESTORE-TOMBSTONE-REKILL): ذخیرهٔ سطری per-row روی _id (هویت سرورِ
         آرشیو حذف) — مستقل از diff روتر؛ ردیف‌های کهنهٔ بی‌cd دیگر نمی‌توانند خنثی‌سازی
         را به legacyFallback بیندازند. upsert ناقص/نرسیده → failDirty → push انبوه fallback. */
      arch.forEach(function (a, ai) {
        if (!changed) return;
        if (!a || typeof a !== 'object' || !a._id) return;
        if (before[ai] && String(before[ai].kind || '') === String(a.kind || '')) return;
        try {
          if (window.ptfEntityUpsert) {
            window.ptfEntityUpsert('ptf_crm_deleted_archive', a, {
              expectCreate: false,
              operationId: 'NT|' + String(a._id) + '|' + String(a.kind || ''),
              cb: function (st) {
                try {
                  if (!st || st.state !== 'acked') { if (window.ptfSyncNotifyDirty) window.ptfSyncNotifyDirty('ptf_crm_deleted_archive'); }
                } catch (eND) {}
              }
            });
          }
        } catch (eRow) {}
      });
      /* v34.39.22 (گام ①): فرمان اتمیک سروری entity_tombstones_neutralize — قرینهٔ گام ②
         entity_restore (kind → restored:<kind>). پیش از این خنثی‌سازی فقط محلی بود و
         سنگ‌قبر archive_purge روی سرور فعال می‌ماند؛ اولین push/pull با ردیفِ بدون تاریخ
         ساخت، پروندهٔ بازگردانده‌شده را دوباره می‌کشت («پیشنهاد بدون پرونده» + حذف کامل). */
      try {
        var ntIds = (cds || []).filter(Boolean).map(String);
        if (ntIds.length && typeof window.ptfSalesDomainCommand === 'function') {
          window.ptfSalesDomainCommand('entity_tombstones_neutralize', {
            collection: 'ptf_crm_deals',
            ids: ntIds,
            reason: 'sf-restore',
            idempotencyKey: 'NT|ptf_crm_deals|' + ntIds.slice().sort().join(',')
          }, { apiOptions: { autoReplay: true } }).then(function (st) {
            try {
              if (st && st.state === 'acked') {
                var data = (st.response && st.response.data) || {};
                if (data.ptf_crm_deleted_archive != null && typeof window.ptfBApplyServerProjection === 'function') {
                  window.ptfBApplyServerProjection('ptf_crm_deleted_archive', data.ptf_crm_deleted_archive, st.response && st.response.rev);
                }
              } else if (window.ptfSyncNotifyDirty) {
                window.ptfSyncNotifyDirty('ptf_crm_deleted_archive'); /* فرمان نرسید → push انبوه fallback */
              }
            } catch (eNP) {}
          }).catch(function () {
            try { if (window.ptfSyncNotifyDirty) window.ptfSyncNotifyDirty('ptf_crm_deleted_archive'); } catch (eNC) {}
          });
        }
      } catch (eNT) {}
    }
    return fixed;
  }

  /* v34.38.14 (RESTORE): هستهٔ «به جریان انداختن» پروندهٔ بایگانی‌شده — بازگشت به
     پرونده‌های فروش، تا پیش از «حذف قطعی». قرارداد result:
       ok:false + why در {not_found, not_archived, read_projects, read_deals, project_delete_failed, deal_upsert_failed}
       ok:true  + mode در {restore (بازگشت کامل), prefer-live (نسخهٔ فعال موجود بود؛ فقط رونوشت بایگانی حذف شد), prefer-archive (نسخهٔ فعال هم‌نام جایگزین شد)}
     هر سه حالت با همان تضمینِ «یک پرونده = یک محل» خاتمه می‌یابند. */
  window.ptfSalesfileRestoreFromArchive = function (arcNo, opts) {
    opts = opts || {};
    var prjs = [];
    try { prjs = getData('ptf_crm_projects') || []; } catch (e0) { return { ok: false, why: 'read_projects' }; }
    var idx = -1;
    for (var i = 0; i < prjs.length; i++) {
      var p0 = prjs[i];
      if (p0 && String(p0.no) === String(arcNo)) { idx = i; break; }
    }
    if (idx < 0) return { ok: false, why: 'not_found' };
    var p = prjs[idx];
    if (String(p && p.state || '') !== 'archived') return { ok: false, why: 'not_archived' };

    /* نام‌های یکتای رکورد بایگانی — برای یافتن هر نسخهٔ فعال/تکراری هم‌نام */
    var arcAliases = [];
    [p.inqNo, p.dealCd, p.cd ? String(p.cd).replace(/^ARC-/, '') : '', p.no ? String(p.no).replace(/^ARC-/, '') : '']
      .forEach(function (x) { if (x && arcAliases.indexOf(String(x)) < 0) arcAliases.push(String(x)); });

    var list = [];
    try { list = sfAll().slice(); } catch (e1) { return { ok: false, why: 'read_deals' }; }
    var live = list.filter(function (d) {
      if (!d) return false;
      var keys = [String(d.cd || ''), String(d.inqNo || '')];
      for (var k = 0; k < keys.length; k++) if (keys[k] && arcAliases.indexOf(keys[k]) > -1) return true;
      return false;
    });

    var mode = live.length ? 'prefer-live' : 'restore';
    if (live.length && opts.mode === 'prefer-archive') mode = 'prefer-archive';

    /* ① حذف رکورد از بایگانی — در هر سه حالت (پرونده از این محل خارج می‌شود) */
    var prjAfter = prjs.filter(function (x, xi) { return xi !== idx; });
    try {
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_projects', prjAfter, { reason: 'sf-restore', prevArr: prjs.slice(), allowBulkDelete: true });
      else setData('ptf_crm_projects', prjAfter);
    } catch (eP) { return { ok: false, why: 'project_delete_failed' }; }

    var dealCd = p.dealCd || (p.cd && String(p.cd).indexOf('ARC-') !== 0 ? String(p.cd) : '') || '';
    if (!dealCd) { try { dealCd = genCode('DEAL'); } catch (eG) { dealCd = 'DEAL-' + Date.now().toString(36); } }

    /* ② سنگ‌قبرهای حذف همین پرونده خنثی می‌شوند تا بازگشت در sync کُشته نشود */
    var tombFixed = 0;
    try { tombFixed = sfNeutralizeDealTombstones([dealCd, p.dealCd, p.inqNo, p.cd ? String(p.cd).replace(/^ARC-/, '') : '']); } catch (eT) {}

    if (mode === 'prefer-live') {
      /* یکتاسازیِ دادهٔ آلوده: نسخهٔ فعال حفظ می‌شود؛ فقط رونوشت بایگانی حذف شد. */
      try { audit('بایگانی', '↩️ یکتاسازی: رونوشت بایگانیِ پروندهٔ دارای نسخهٔ فعال حذف و نسخهٔ ' + (live[0].cd || '') + ' در جریان حفظ شد (' + arcNo + ')', live[0].cd || ''); } catch (eA) {}
      return { ok: true, mode: mode, dealCd: String(live[0].cd || ''), dupKept: String(live[0].cd || ''), tombFixed: tombFixed };
    }

    /* ③ ساخت رکورد پروندهٔ فروش از اسنپ‌شات بایگانی — با «cd اصلی» تا همهٔ لینک‌های
       مالی (تنخواه dealRef / چک dealCd / تسویه خودکار) بی‌آسیب بمانند */
    var who = '';
    try { who = (curSession() || {}).name || ''; } catch (eW) {}
    var tl = (p.originTimeline || []).slice();
    tl.push({ t: faDateTime(), by: who, tx: '↩️ به جریان افتادن از بایگانی — پروندهٔ فروش دوباره فعال شد (رکورد بایگانی ' + String(arcNo) + ' حذف؛ نوع مختومه قبلی: ' + (p.closeKind === 'lost' ? 'بدون فاکتور — ' + (p.closeWhy || '-') : 'تسویه کامل') + ')' });
    /* v34.39.22 (RESTORE-TOMBSTONE-REKILL — گزارش کارفرما: «بازگرداندم و در پرونده‌های فروش
       دیده شد؛ بعد از مدتی پیشنهاد بدون پرونده بود و کلاً پرونده از داده‌ها پاک شده بود»):
       تاریخ ساختِ قابل‌اثبات (ISO — هم‌سان sd_now سرور) + فهرست پیشنهادها روی رکوردِ بازگشت.
       بدون createdAt، sync_tombstone_outranks_row هر ردیفِ بدون تاریخ را بازندهٔ هر سنگ‌قبرِ
       خنثی‌نشده می‌دانست و اولین data_push/data_pull (dirty پس از upsert ناموفق/آفلاین)
       پروندهٔ به‌جریان‌افتاده را بی‌صدا می‌کشت. */
    var isoNow = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    var rOfferNos = [];
    try { rOfferNos = window.ptfArchivedProjectOfferNos ? window.ptfArchivedProjectOfferNos(p) : []; } catch (eON) {}
    if (!rOfferNos || !rOfferNos.length) {
      rOfferNos = [];
      [p.wonOffer, p.offerNo].forEach(function (x) { if (x && rOfferNos.indexOf(String(x)) < 0) rOfferNos.push(String(x)); });
    }
    var deal = {
      cd: dealCd,
      inqNo: p.inqNo || '',
      buyerCo: p.buyerCo || '',
      wonOffer: p.wonOffer || p.offerNo || '',
      offerNos: rOfferNos,
      linkedOffers: Array.isArray(p.linkedOffers) ? p.linkedOffers.slice() : [],
      rootOfferId: p.rootOfferId || '',
      st: 'open',
      dueISO: p.dueISO || '', dueFa: p.dueFa || '', /* v34.39.86 */
      t: p.t || faDateTime(),
      by: who,
      createdAt: isoNow,
      createdAtISO: isoNow,
      updatedAt: isoNow,
      updatedBy: who,
      docs: (p.docs || []).map(function (d) { return { name: d.name, key: d.key || null, t: d.t, by: d.by }; }),
      awardDocs: (p.awardDocs || []).slice(),
      qcEvents: (p.qcEvents || []).slice(),
      shipEvents: (p.shipEvents || []).slice(),
      lossEvents: (p.lossEvents || []).slice(),
      costEvents: (p.costEvents || []).slice(),
      timeline: tl,
      restoredFrom: String(arcNo),
      restoredAt: faDateTime(),
      restoredBy: who
    };
    ['_costTomb', '_qcTomb', '_shipTomb', '_docsTomb'].forEach(function (k) {
      if (p[k] && typeof p[k] === 'object') { try { deal[k] = JSON.parse(JSON.stringify(p[k])); } catch (eC) {} }
    });
    /* تسویهٔ خودکارِ قبل از بایگانی حفظ می‌شود تا «برگشت تسویه» (sfReverseAutoSettle)
       پس از به جریان افتادن هم در دسترس بماند */
    if (p.closeKind === 'settled') {
      deal.autoSettleReceipts = (p.autoSettleReceipts || []).slice();
      deal.autoSettleDate = p.autoSettleDate || '';
      deal.autoSettleBy = p.autoSettleBy || '';
    }

    /* ④ نوشتن در پرونده‌های فروش — prefer-archive: نسخه‌های فعال هم‌نام در همان
       ذخیره حذف می‌شوند تا فقط نسخهٔ بازگردانده‌شده بماند */
    var next;
    if (mode === 'prefer-archive') {
      var rmCds = {};
      live.forEach(function (d) { rmCds[String(d.cd)] = 1; });
      next = list.filter(function (d) { return !(d && rmCds[String(d.cd)]); });
    } else {
      next = list.filter(function (d) { return !(d && String(d.cd) === String(deal.cd)); });
    }
    next.unshift(deal);
    try { sfSave(next, { reason: 'sf-restore', prevArr: list, allowBulkDelete: true }); }
    catch (eD) { return { ok: false, why: 'deal_upsert_failed' }; }

    /* ⑤ قفل نهایی ماهیت یکتا — هر باقی‌ماندهٔ تصادفی در هر سو پاکسازی می‌شود */
    try { window.ptfSalesfileUniquenessSweep({ quiet: true }); } catch (eU) {}

    try { audit('بایگانی', '↩️ به جریان افتادن پروندهٔ بایگانی‌شده: ' + arcNo + ' → پرونده فروش ' + dealCd + (tombFixed ? ' (' + tombFixed + ' سنگ‌قبر خنثی شد)' : ''), dealCd); } catch (eA2) {}
    return { ok: true, mode: mode, dealCd: dealCd, tombFixed: tombFixed };
  };

  /* ---------- اتصال نامه‌ها: گزینه پرونده‌های فروش در کشوی «لینک به پرونده» نامه ---------- */
  function hookLetterModal() {
    if (window._sfLetterHooked || typeof window.showLetterModal !== 'function') return false;
    window._sfLetterHooked = true;
    var _slm = window.showLetterModal;
    window.showLetterModal = function (cd) {
      _slm(cd);
      try {
        var sel = document.getElementById('ltPrj');
        if (!sel) return;
        sfAll().forEach(function (r) {
          if (r.st === 'archived' || !r.inqNo) return;
          var o = document.createElement('option');
          o.value = 'SF:' + r.inqNo;
          o.textContent = '📁 درخواست ' + r.inqNo + ' — ' + (r.buyerCo || '');
          var l = cd ? getData('ptf_crm_letters').filter(function (x) { return x.cd === cd; })[0] : null;
          if (l && l.prjNo === o.value) o.selected = true;
          sel.appendChild(o);
        });
      } catch (e) {}
    };
    return true;
  }
  /* v34.0.0-alpha (F4-5): توابع کمکی سمت پرونده برای لینک از پرونده ↔ تنخواه
     این توابع در کنار توابع ptfPettyRelatedCosts / ptfPettyUpdateDealLink در petty.js کار می‌کنند. */
  window.ptfDealGoPetty = function (pettyCd) {
    if (typeof window.ptfNavGoto === 'function') {
      window.ptfNavGoto('petty', { kind: 'petty', id: pettyCd, open: true });
      return;
    }
    try { if (typeof goPanel === 'function') goPanel('petty'); } catch (e) {}
  };

  /* v34.0.0-alpha (F4-5): دیالوگ انتخاب هزینهٔ تنخواه موجود + لینک به پروندهٔ فروش */
  window.ptfDealLinkFromPetty = function (dealCd, inqNo) {
    var ds = getData('ptf_crm_deals') || [];
    var deal = ds.filter(function (x) { return x.cd === dealCd; })[0];
    if (!deal) { alert('پرونده یافت نشد'); return; }
    var linkedCds = (deal.costEvents || []).filter(function (x) { return x.pettyCd || x.fromPetty; }).map(function (x) { return x.pettyCd || x.cd; });
    var available = (getData('ptf_crm_petty') || []).filter(function (p) {
      if (p.st === 'void') return false;
      /* هزینه‌ای که به این پرونده لینک شده → از لیست «افزودن» حذف */
      if (p.dealRef === dealCd) return false;
      /* هزینه‌ای که به پروندهٔ دیگری لینک شده → نباید اینجا بیاید */
      if (p.dealRef) return false;
      /* هزینه‌ای که قبلاً در costEvents این پرونده ثبت شده → تکراری نشود */
      return linkedCds.indexOf(p.cd) === -1;
    });
    if (!available.length) { if (typeof ptfToast === 'function') ptfToast('هیچ هزینهٔ تنخواه لینک‌نشدهٔ فعالی به این پرونده وجود ندارد', 'info'); return; }
    var options = available.map(function (p) {
      return '<option value="' + escP(p.cd) + '">' + escP(p.cd) + ' — ' + escP(p.cat || '') + ' — ' + (+p.amt || 0).toLocaleString('fa-IR') + ' ریال — ' + escP((p.desc || '').slice(0, 60)) + ' (' + escP((p.t || '').split(' ')[0] || '') + ' — ' + escP(p.by || '') + ')</option>';
    }).join('');
    ptfDialog({
      title: '🔗 افزودن هزینهٔ تنخواه به پرونده — ' + (deal.inqNo || dealCd),
      body: 'از لیست زیر، هزینهٔ تنخواه مورد نظر را انتخاب کنید. پس از تایید به هزینه‌های مستقیم همین پرونده اضافه می‌شود (بدون دوباره‌شماری با OPEX).',
      fields: [{ id: 'pcd', label: 'هزینهٔ تنخواه', type: 'select', optionsHtml: options, required: true }],
      okText: 'افزودن به پرونده',
      onOk: function (v) {
        var r = available.filter(function (x) { return x.cd === v.pcd; })[0];
        if (!r) return;
        /* به‌روزرسانی dealRef در رکورد تنخواه */
        try {
          var allP = getData('ptf_crm_petty') || [];
          var idx = allP.findIndex(function (x) { return x.cd === r.cd; });
          if (idx > -1) { allP[idx].dealRef = dealCd; if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_petty', allP, { reason: 'w4' }); else setData('ptf_crm_petty', allP); }
        } catch (eP) { console.warn('set petty.dealRef:', eP); }
        /* فراخوانی helper مرکزی در petty.js — همان منطق لینک دوطرفه (ایجاد costEvent + timeline + audit) */
        try { if (typeof ptfPettyUpdateDealLink === 'function') ptfPettyUpdateDealLink(r, dealCd, ''); } catch (eU) { console.warn('ptfPettyUpdateDealLink:', eU); }
        if (typeof audit === 'function') audit('پرونده فروش', '➕ لینک هزینهٔ تنخواه ' + r.cd + ' (' + (+r.amt || 0).toLocaleString('fa-IR') + ' ریال) به پرونده ' + (deal.inqNo || dealCd), r.cd);
        if (typeof ptfToast === 'function') ptfToast('هزینهٔ تنخواه به پرونده لینک شد', 'ok');
        if (typeof renderDeals === 'function') renderDeals();
      }
    });
  };

  /* v34.0.0-alpha (F4-5): حذف هزینه از پرونده + در صورت fromPetty، حذف لینک از تنخواه نیز
     - برای هزینهٔ مستقیم پرونده: فقط از costEvents پاک می‌شود
     - برای هزینهٔ لینک‌شده از تنخواه: علاوه بر costEvents، فیلد dealRef در رکورد تنخواه خالی می‌شود
       (هزینهٔ اصلی در تنخواه باقی می‌ماند و تنها «لینک» قطع می‌شود — مطابق درخواست کارفرما) */
  window.ptfDealRemoveCost = function (dealCd, costCd, pettyCd) {
    var ds = getData('ptf_crm_deals') || [];
    var d = ds.filter(function (x) { return x.cd === dealCd; })[0];
    if (!d) return;
    if (!confirm('این هزینه از پرونده حذف شود؟' + (pettyCd ? '\n\n(لینک از تنخواه نیز حذف می‌شود ولی هزینهٔ اصلی در تنخواه باقی می‌ماند.)' : ''))) return;
    d.costEvents = (d.costEvents || []).filter(function (x) { if (x.cd === costCd) return false; return true; });
    if (typeof window.ptfDealCostTomb === 'function') window.ptfDealCostTomb(d, costCd); /* v34.29.8: حذف ماندگار در merge بین‌دستگاهی */
    d.timeline = d.timeline || [];
    d.timeline.push({ t: faDateTime(), by: curSession().name, tx: '🗑 حذف هزینهٔ پرونده ' + costCd + (pettyCd ? ' (لینک تنخواه ' + pettyCd + ')' : '') });
    if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', ds.map(function (x) { return x.cd === dealCd ? d : x; }), { reason: 'w2' }); else setData('ptf_crm_deals', ds.map(function (x) { return x.cd === dealCd ? d : x; }));
    if (pettyCd) {
      try {
        var pt = (getData('ptf_crm_petty') || []).filter(function (x) { return x.cd === pettyCd; })[0];
        if (pt) {
          pt.dealRef = '';
          if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_petty', (getData('ptf_crm_petty') || []).map(function (x) { return x.cd === pettyCd ? pt : x; }), { reason: 'w4' }); else setData('ptf_crm_petty', (getData('ptf_crm_petty') || []).map(function (x) { return x.cd === pettyCd ? pt : x; }));
          if (typeof audit === 'function') audit('پرونده فروش', '🔗 حذف لینک هزینهٔ تنخواه ' + pettyCd + ' از پرونده ' + (d.inqNo || dealCd), pettyCd);
        }
      } catch (ePt) { console.warn('remove petty link:', ePt); }
    }
    if (typeof audit === 'function') audit('پرونده فروش', '🗑 حذف هزینهٔ پرونده ' + costCd + (pettyCd ? ' (لینک تنخواه ' + pettyCd + ')' : ''), costCd);
    if (typeof renderDeals === 'function') renderDeals();
  };

  var htr2 = 0;
  var ht2 = setInterval(function () { htr2++; if (hookLetterModal() || htr2 > 50) clearInterval(ht2); }, 400);

  /* ═══ v34.29.8 (COST-REPAIR): پاکسازی یک‌بارهٔ آسیب تاریخی costEvents ═══
     گزارش کارفرما: «هزینه‌های مستقیم پرونده چندباره محاسبه شده و با حذف برمی‌گردند؛
     هزینهٔ تنخواهِ پروندهٔ دیگر هم در این پرونده درج شده.» آسیب‌ها: ① رویداد تکراری
     هم‌کد/متفاوت‌کد از union امضای کامل-JSON ② رویداد یتیم تنخواه (منبع حذف/ابطال
     شده یا لینک‌شده به پروندهٔ دیگر / لینک‌گسسته) ③ موارد حذف‌شده‌ای که tombstone
     نداشتند. جاروب: ددوب بر cd + حذف یتیم‌ها + نوشتن _costTomb برای هر حذف تا
     merge بین‌دستگاهی هرگز بازشان نگرداند. idempotent؛ v34.38.2: فلگ نسخه‌دار شد —
     دستگاه‌هایی که v1 (بدون فیلد v) را اجرا کرده‌اند، v2 را هم یک‌بار اجرا می‌کنند
     تا هزینه‌های برگشتهٔ پیش از اصلاحِ render/overwrite هم پاک شوند. */
  window.ptfDealCostRepairSweep = function (force) {
    /* فلگ گارد از مسیر لایهٔ داده (A10/E2) — نه localStorage مستقیم؛ این کلید عضو
       SYNC_KEYS نیست → فقط محلی است و نویز sync ندارد. */
    var flags = (typeof getData === 'function' ? getData('ptf_app_flags') : []) || [];
    var hasFlag = flags.some(function (x) { return x && x.cd === 'cost_repair_v1' && (+(x.v || 1) >= 2); });
    if (!force && hasFlag) return { ok: true, skipped: true, deals: 0 };
    var ds = getData('ptf_crm_deals') || [];
    var pettyBy = {};
    (getData('ptf_crm_petty') || []).forEach(function (p) { if (p && p.cd) pettyBy[p.cd] = p; });
    var touched = 0;
    ds.forEach(function (d) {
      if (!d || !Array.isArray(d.costEvents) || !d.costEvents.length) return;
      var tomb = d._costTomb || {};
      var seen = {}, kept = [], removed = 0;
      d.costEvents.forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        var cd = String(e.cd || '');
        if (!cd) { kept.push(e); return; }
        if (tomb[cd]) { removed++; return; }
        var pcd = String(e.pettyCd || (e.fromPetty ? e.cd : '') || '');
        if (pcd) {
          var src = pettyBy[pcd];
          /* یتیم: منبع نیست / باطل است / به پروندهٔ دیگری لینک است / اصلاً لینک ندارد */
          if (!src || src.st === 'void' || !src.dealRef || src.dealRef !== d.cd) {
            tomb[cd] = new Date().toISOString();
            removed++;
            return;
          }
        }
        if (seen[cd]) { removed++; return; } /* تکرار هم‌کد: فقط رد می‌شود — tombstone نمی‌گیرد چون نسخهٔ مشروع همان cd زنده است؛ کپی‌های کهنه را ددوب merge (COST-EVENT-TOMB) می‌گیرد */
        seen[cd] = 1;
        kept.push(e);
      });
      if (removed) { d._costTomb = tomb; d.costEvents = kept; touched++; }
    });
    if (touched) {
      if (window.ptfEntitySaveCollection) window.ptfEntitySaveCollection('ptf_crm_deals', ds, { reason: 'cost-repair' });
      else setData('ptf_crm_deals', ds);
      try { if (typeof audit === 'function') audit('پرونده فروش', '🧹 پاکسازی هزینه‌های تکراری/یتیم در ' + touched + ' پرونده (با tombstone ماندگار)', 'COST-REPAIR'); } catch (eA) {}
    }
    try {
      flags = flags.filter(function (x) { return x && x.cd !== 'cost_repair_v1'; });
      flags.push({ cd: 'cost_repair_v1', v: 2, t: new Date().toISOString() });
      setData('ptf_app_flags', flags);
    } catch (eFlag) {}
    return { ok: true, skipped: false, deals: touched };
  };
  try { window.ptfDealCostRepairSweep(); } catch (eRS) {}
  /* v34.38.14 (CASE-UNIQUENESS): جاروی یکبارهٔ بوت — دادهٔ آلودهٔ قبلی (پروندهٔ
     هم‌زمان در بایگانی و پرونده‌های فروش) بلافاصله پس از ورود التیام می‌یابد. */
  try { setTimeout(function () { try { if (typeof window.ptfSalesfileUniquenessSweep === 'function') window.ptfSalesfileUniquenessSweep({ quiet: true }); } catch (e) {} }, 2500); } catch (eUS2) {}
})();
;
