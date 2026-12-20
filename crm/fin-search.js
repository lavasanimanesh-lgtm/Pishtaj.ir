/* PTF CRM — v34.39.77 (FIN-HUB-SEARCH · فاز ۱)
   موتور جستجوی مالی مشترک: همهٔ رکوردهای مالی سینک‌شده را به یک «رکورد جستجو»ی
   یکسان تبدیل می‌کند تا هاب مالی (و Ctrl+K) بتواند «یک هزینه‌کرد خاص» را پیدا کند.

   چرا کلاینت‌محور: معماری فعلی کل مجموعه‌های مالی را در دستگاه سینک می‌کند
   (sync.js / key-registry.js)؛ بنابراین جستجوی درون‌حافظه‌ای هم سریع است و هم
   نیازی به endpoint تازه ندارد (فاز ۶ فقط برای مقیاس بزرگ).

   قرارداد داده — هر رکورد:
     { t, tl, ic, cd, title, sub, party, amount, dateFa, dateISO, open, jump, _h, _ts }
   نکته: هیچ نوشتنی در داده انجام نمی‌شود؛ این فایل فقط‌خواندنی است. */
(function () {
  'use strict';

  var TYPES = [
    { k: 'opex', lb: 'هزینه جاری', ic: '🏢' },
    { k: 'petty', lb: 'هزینه تنخواه', ic: '💵' },
    { k: 'petty_tx', lb: 'گردش تنخواه', ic: '🔄' },
    { k: 'sf_inv', lb: 'فاکتور خرید', ic: '🧾' },
    { k: 'sf_pay', lb: 'پرداخت تأمین‌کننده', ic: '💸' },
    { k: 'sf_adj', lb: 'سند اصلاحی تأمین‌کننده', ic: '🩹' },
    { k: 'sale_inv', lb: 'فاکتور فروش', ic: '📄' },
    { k: 'sale_pay', lb: 'وصول مشتری', ic: '💰' },
    { k: 'chq_issued', lb: 'چک صادره', ic: '🏦' },
    { k: 'chq_received', lb: 'چک وارده', ic: '📥' }
  ];
  /* A9/A1: هر نام سراسری فقط یک‌بار و با همین پیشوند تعریف می‌شود. */
  window.PTF_FIN_SEARCH_TYPES = TYPES;
  var TYPE_MAP = {};
  TYPES.forEach(function (t) { TYPE_MAP[t.k] = t; });

  function S(v) { return String(v == null ? '' : v); }
  function escP(s) {
    if (typeof window.escP === 'function') return window.escP(s);
    return S(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(v) { var n = +v; return isFinite(n) ? n : 0; }
  function money(v) { return Math.round(num(v)).toLocaleString('fa-IR'); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function get(k) { try { return (typeof getData === 'function') ? getData(k) : null; } catch (e) { return null; } }

  /* ---------- نرمال‌سازی فارسی/ارقام (پایهٔ تطبیق مطمئن) ---------- */
  function latinDigits(s) {
    return S(s)
      .replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); })
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); });
  }
  /* normFa: ارقام لاتین + یکسان‌سازی ی/ک + حذف نیم‌فاصله/کنترل‌کاراکتر + فشرده‌سازی فاصله.
     جداکننده‌های تاریخ و اعشار (`/`، `-`، `.`) حفظ می‌شوند تا «1405/09» قابل جستجو بماند. */
  function normFa(s) {
    return latinDigits(s)
      .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
      .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/[،؛]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }
  function digitsOnly(s) { return latinDigits(s).replace(/[^\d]/g, ''); }
  /* شماره‌های شناسه (سند/صیاد/چک/فاکتور) جدا از مبلغ نگه داشته می‌شوند تا
     جستجوی «99887766554433» با مبلغ اشتباه گرفته نشود. */
  function numIds(fields) {
    return fields.map(function (f) { return digitsOnly(f); }).filter(Boolean).join('|');
  }

  function faToIso(fa) {
    try {
      var v = latinDigits(fa).trim();
      if (!v) return '';
      var isoSrc = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (isoSrc) return isoSrc[1] + '-' + ('0' + isoSrc[2]).slice(-2) + '-' + ('0' + isoSrc[3]).slice(-2);
      var m = v.match(/^(\d{4})[\/-](\d{1,2})(?:[\/-](\d{1,2}))?/);
      if (!m) return '';
      var day = m[3] || '01';
      var jal = m[1] + '/' + m[2] + '/' + day;
      if (typeof window.ptfJToISO === 'function') return window.ptfJToISO(jal) || '';
      return '';
    } catch (e) { return ''; }
  }
  function isoToFa(iso) {
    try {
      if (!iso) return '';
      if (typeof window.ptfISOToJ === 'function') return window.ptfISOToJ(iso) || '';
      return S(iso).slice(0, 10);
    } catch (e) { return ''; }
  }
  function faDateOf(rec) {
    var fa = S(rec.dateFa || rec.dueFa || rec.month || rec.invDate || (rec.t ? S(rec.t).slice(0, 10) : ''));
    return normFa(fa);
  }
  function isoDateOf(rec) {
    var iso = S(rec.dateISO || rec.dueISO || rec.iso || rec.invDateISO || '');
    if (/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso.slice(0, 10);
    var fa = S(rec.dateFa || rec.dueFa || rec.month || '').trim();
    return faToIso(fa);
  }
  function tsOf(iso, fa) {
    if (/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso.slice(0, 10);
    var conv = faToIso(fa);
    return conv || '';
  }

  /* ---------- ساخت ایندکس ---------- */
  var CACHE = null, CACHE_SIG = '';

  function sigOf() {
    var parts = [];
    ['ptf_crm_opex', 'ptf_crm_petty', 'ptf_crm_petty_tx', 'ptf_crm_cheques_issued', 'ptf_crm_cheques_received', 'ptf_crm_invoices', 'ptf_crm_suppliers', 'ptf_crm_customers'].forEach(function (k) {
      var v = get(k);
      parts.push(Array.isArray(v) ? v.length : 0);
    });
    var sf = get('ptf_crm_supplier_finance') || {};
    parts.push(arr(sf.invoices).length, arr(sf.payments).length, arr(sf.adjustments).length);
    return parts.join('.');
  }

  function push(list, type, rec) {
    var meta = TYPE_MAP[type] || { lb: type, ic: '•' };
    var hay = normFa([
      rec.cd, rec.title, rec.sub, rec.party, rec.extra, rec.amount, rec.dateFa,
      rec.iso ? isoToFa(rec.iso) : '', S(rec.amount).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    ].join(' '));
    list.push({
      t: type, tl: meta.lb, ic: meta.ic,
      cd: S(rec.cd),
      title: S(rec.title),
      sub: S(rec.sub),
      party: S(rec.party),
      amount: Math.round(num(rec.amount)),
      dateFa: rec.dateFa || '',
      dateISO: rec.iso || '',
      open: !!rec.open,
      jump: rec.jump || {},
      _n: numIds([rec.cd, rec.no, rec.sayad, rec.chequeCd, rec.doc, rec.ref]),
      _h: hay,
      _ts: tsOf(rec.iso, rec.dateFa)
    });
  }

  function nameMaps() {
    var sup = {}, cust = {};
    arr(get('ptf_crm_suppliers')).forEach(function (s) { if (s && s.cd) sup[s.cd] = S(s.co || s.nm || s.name || s.cd); });
    arr(get('ptf_crm_customers')).forEach(function (c) { if (c && c.cd) cust[c.cd] = S(c.co || c.nm || c.name || c.cd); });
    return { sup: sup, cust: cust };
  }

  function buildIndex() {
    var out = [], nm = nameMaps();

    /* ۱) هزینه جاری (opex) */
    arr(get('ptf_crm_opex')).forEach(function (r) {
      if (!r || r.st === 'void') return;
      var settled = !!(r.settledAt || r.settleDoc || r.chequeCd || r.opexSettled);
      push(out, 'opex', {
        cd: r.cd || r._opexRowId, doc: r.settleDoc, chequeCd: r.chequeCd,
        title: S(r.cat) + (r.desc ? ' — ' + S(r.desc) : ''),
        sub: 'دوره ' + S(r.month) + (r.isOfficial ? ' · رسمی' : ' · غیررسمی'),
        amount: r.amt, dateFa: S(r.month), iso: faToIso(S(r.month)),
        open: !settled,
        jump: { tab: 'opex', month: S(r.month) },
        extra: [r.desc, r.dealRef, r.settleDoc, r.chequeCd, r.cat, r.by].join(' ')
      });
    });

    /* ۲) هزینه‌های تنخواه */
    arr(get('ptf_crm_petty')).forEach(function (r) {
      if (!r) return;
      var fa = S(r.t || '').slice(0, 10) || S(r.month);
      push(out, 'petty', {
        cd: r.cd,
        title: S(r.cat) + (r.desc ? ' — ' + S(r.desc) : ''),
        sub: S(fa) + (r.by ? ' · ' + S(r.by) : '') + (r.rfq ? ' · ' + S(r.rfq) : ''),
        amount: r.amt, dateFa: fa,
        open: !(r.st === 'settled' || r.st === 'void'),
        jump: { tab: 'petty' },
        extra: [r.desc, r.cat, r.rfq, r.dealRef, r.by, (r.st === 'settled' ? 'تسویه‌شده' : (r.st === 'void' ? 'ابطال' : 'باز'))].join(' ')
      });
    });

    /* ۳) گردش تنخواه (شارژ/تسویه/پرداخت مستقیم) */
    arr(get('ptf_crm_petty_tx')).forEach(function (r) {
      if (!r) return;
      var kind = r.type === 'charge' ? 'شارژ حساب' : (r.type === 'settle' ? 'تسویه دوره' : (r.type === 'direct' ? 'پرداخت مستقیم' : 'گردش'));
      push(out, 'petty_tx', {
        cd: r.cd, title: kind + (r.desc ? ' — ' + S(r.desc) : ''),
        sub: S(r.t || '').slice(0, 10) + (r.by ? ' · ' + S(r.by) : ''),
        amount: r.amt, dateFa: S(r.t || '').slice(0, 10),
        jump: { tab: 'petty' },
        extra: [r.desc, r.ref, kind, r.by].join(' ')
      });
    });

    /* ۴-۶) حساب تأمین‌کنندگان (فاکتور/پرداخت/اصلاحی) */
    var sf = get('ptf_crm_supplier_finance');
    if (sf && typeof sf === 'object') {
      arr(sf.invoices).forEach(function (i) {
        if (!i || i.status === 'void') return;
        var sup = nm.sup[i.supplierCd] || S(i.supName || i.supplierCd);
        push(out, 'sf_inv', {
          cd: i.cd, no: i.no, title: 'فاکتور خرید ' + S(i.no || i.cd), party: sup,
          sub: S(i.dateFa || isoToFa(i.dateISO)) + (i.cur && i.cur !== 'IRR' ? ' · ' + S(i.cur) : '') + (i.isCover === true ? ' · پوششی' : ''),
          amount: i.amountIrr || i.amount, dateFa: S(i.dateFa || isoToFa(i.dateISO)), iso: S(i.dateISO),
          open: i.status !== 'void',
          jump: { tab: 'supacc', sup: S(i.supplierCd) },
          extra: [i.no, i.note, i.supplierCd, sup, i.cur, i.status].join(' ')
        });
      });
      arr(sf.payments).forEach(function (p) {
        if (!p || p.status === 'void') return;
        var sup2 = nm.sup[p.supplierCd] || S(p.supName || p.supplierCd);
        push(out, 'sf_pay', {
          cd: p.cd, chequeCd: p.chequeCd, doc: p.doc, ref: p.ref, title: 'پرداخت به ' + sup2, party: sup2,
          sub: S(p.dateFa || isoToFa(p.dateISO)) + (p.method ? ' · ' + S(p.method) : '') + (p.chequeCd ? ' · چک ' + S(p.chequeCd) : ''),
          amount: p.amountIrr || p.amount, dateFa: S(p.dateFa || isoToFa(p.dateISO)), iso: S(p.dateISO),
          jump: { tab: 'supacc', sup: S(p.supplierCd) },
          extra: [p.note, p.method, p.chequeCd, p.doc, p.supplierCd, sup2, p.cd].join(' ')
        });
      });
      arr(sf.adjustments).forEach(function (a) {
        if (!a || a.status === 'void') return;
        var sup3 = nm.sup[a.supplierCd] || S(a.supName || a.supplierCd);
        push(out, 'sf_adj', {
          cd: a.cd, title: 'سند اصلاحی — ' + sup3, party: sup3,
          sub: S(a.note || '') + (a.refYear ? ' · سال مرجع ' + S(a.refYear) : ''),
          amount: a.amountIrr || a.amount, dateFa: S(a.dateFa || isoToFa(a.dateISO)), iso: S(a.dateISO),
          jump: { tab: 'supacc', sup: S(a.supplierCd) },
          extra: [a.note, a.supplierCd, sup3, a.refYear, a.cd].join(' ')
        });
      });
    }

    /* ۷-۸) فاکتور فروش و وصول‌های مشتری */
    arr(get('ptf_crm_invoices')).forEach(function (inv) {
      if (!inv || inv.status === 'void') return;
      var cust = nm.cust[inv.buyerCd] || nm.cust[inv.custCd] || S(inv.buyerCo || inv.custCd || '');
      push(out, 'sale_inv', {
        cd: inv.cd, title: 'فاکتور فروش ' + S(inv.no || inv.cd), party: cust,
        sub: S(inv.invDate || isoToFa(inv.dateISO || inv.invDateISO)) + (inv.offerNo ? ' · پیشنهاد ' + S(inv.offerNo) : ''),
        amount: inv.amount, dateFa: S(inv.invDate || isoToFa(inv.dateISO || inv.invDateISO)), iso: S(inv.dateISO || inv.invDateISO),
        open: true,
        jump: { tab: 'custacc', cust: S(inv.buyerCd || inv.custCd) },
        extra: [inv.no, inv.offerNo, inv.buyerCd, inv.custCd, cust, inv.moadianId].join(' ')
      });
      arr(inv.payments).concat(arr(inv.pays)).forEach(function (p) {
        if (!p) return;
        push(out, 'sale_pay', {
          cd: p.cd, chequeCd: p.chequeCd, ref: p.ref, title: 'وصول — ' + S(p.how || 'دریافت') + ' (فاکتور ' + S(inv.no || inv.cd) + ')', party: cust,
          sub: S(p.t || p.dateISO || '') + (p.by ? ' · ' + S(p.by) : '') + (p.chequeCd ? ' · چک ' + S(p.chequeCd) : ''),
          amount: p.amt != null ? p.amt : (p.amount || p.amountIrr),
          dateFa: S(p.t || ''), iso: S(p.dateISO || ''),
          jump: { tab: 'custacc', cust: S(inv.buyerCd || inv.custCd) },
          extra: [p.how, p.by, p.chequeCd, p.note, p.cd, inv.no].join(' ')
        });
      });
    });

    /* ۹-۱۰) چک‌ها (دو کلید مستقل) */
    function chq(list, type, dir) {
      arr(list).forEach(function (c) {
        if (!c) return;
        var party = S(c.toWhom || c.payeeName || c.payerName || '');
        push(out, type, {
          cd: c.cd, sayad: c.sayad, no: c.no, title: (dir === 'issued' ? 'چک صادره ' : 'چک وارده ') + S(c.sayad || c.no || c.cd), party: party,
          sub: S(c.bank || '') + (c.branch ? '/' + S(c.branch) : '') + ' · سررسید ' + S(c.dueFa || isoToFa(c.dueISO)) +
            (c.kind === 'guarantee' ? ' · ضمانت' : ''),
          amount: c.amt, dateFa: S(c.dueFa || isoToFa(c.dueISO)), iso: S(c.dueISO),
          open: c.st === 'open',
          jump: { tab: 'cheque', sub: dir },
          extra: [c.sayad, c.no, party, c.bank, c.branch, c.note, c.dealLabel, c.kind === 'guarantee' ? 'ضمانت' : 'مالی', c.st].join(' ')
        });
      });
    }
    chq(get('ptf_crm_cheques_issued'), 'chq_issued', 'issued');
    chq(get('ptf_crm_cheques_received'), 'chq_received', 'received');

    out.sort(function (a, b) {
      var x = a._ts || '', y = b._ts || '';
      if (x !== y) return x < y ? 1 : -1;
      return (b.amount || 0) - (a.amount || 0);
    });
    return out;
  }

  window.ptfFinSearchInvalidate = function () { CACHE = null; CACHE_SIG = ''; };
  window.ptfFinSearchIndex = function (force) {
    var sig = sigOf();
    if (force || !CACHE || sig !== CACHE_SIG) { CACHE = buildIndex(); CACHE_SIG = sig; }
    return CACHE;
  };

  /* ---------- تفسیر کوئری: تاریخ/ماه/مبلغ/متن ---------- */
  window.ptfFinParseQuery = function (q) {
    var raw = S(q).trim();
    var plain = normFa(raw);
    var out = { raw: raw, plain: plain, tokens: [], month: '', year: '', amount: null, digits: '' };
    if (!plain) return out;
    if (/^\d{4}\/\d{1,2}$/.test(plain)) { out.month = plain; return out; }
    if (/^\d{4}$/.test(plain)) { out.year = plain; return out; }
    var digits = digitsOnly(plain);
    out.digits = digits;
    if (digits.length >= 5 && /^[\d,٬\s.]+$/.test(plain)) {
      out.amount = +digits;
      return out;
    }
    out.tokens = plain.split(' ').filter(Boolean);
    return out;
  };

  /* ---------- جستجو ---------- */
  /* filters: { type:'all'|key, from:'ISO|1405/..', to, min, max, onlyOpen, limit } */
  window.ptfFinSearch = function (q, filters) {
    var f = filters || {};
    var parsed = window.ptfFinParseQuery(q);
    var items = window.ptfFinSearchIndex();
    var fromIso = faToIso(f.from) || (/^\d{4}-\d{2}-\d{2}/.test(S(f.from)) ? S(f.from).slice(0, 10) : '');
    var toIso = faToIso(f.to) || (/^\d{4}-\d{2}-\d{2}/.test(S(f.to)) ? S(f.to).slice(0, 10) : '');
    var min = (f.min === '' || f.min == null) ? null : num(latinDigits(f.min));
    var max = (f.max === '' || f.max == null) ? null : num(latinDigits(f.max));
    var type = S(f.type || 'all');
    var limit = Math.max(10, Math.min(2000, num(f.limit) || 400));

    var hasQuery = !!(parsed.plain || parsed.amount != null);
    var matched = [];
    var byType = {}, totals = {};

    items.forEach(function (it) {
      if (type !== 'all' && it.t !== type) return;
      if (f.onlyOpen && !it.open) return;
      if (min != null && it.amount < min) return;
      if (max != null && it.amount > max) return;
      if (fromIso) { if (!it._ts || it._ts < fromIso) return; }
      if (toIso) { if (!it._ts || it._ts > toIso) return; }
      if (hasQuery) {
        var ok = false;
        if (parsed.month) ok = S(it.dateFa).indexOf(parsed.month) === 0 || S(it.dateISO).indexOf(parsed.month) === 0;
        else if (parsed.year) ok = S(it.dateFa).indexOf(parsed.year) === 0 || S(it.dateISO).slice(0, 4) === String(+parsed.year + 621);
        else {
          if (parsed.amount != null) {
            ok = it.amount === parsed.amount || (!!parsed.digits && it._n.indexOf(parsed.digits) > -1);
          }
          if (!ok && parsed.tokens.length) {
            ok = parsed.tokens.every(function (t) {
              return it._h.indexOf(t) > -1 || String(it.amount).indexOf(t) > -1 || it._n.indexOf(t) > -1;
            });
          }
        }
        if (!ok) return;
      }
      matched.push(it);
      byType[it.t] = (byType[it.t] || 0) + 1;
      totals[it.t] = (totals[it.t] || 0) + (it.amount || 0);
    });

    /* اولویت نمایش: تاریخ جدیدتر، سپس تطبیق دقیق مبلغ */
    matched.sort(function (a, b) {
      if (parsed.amount != null) {
        var ea = a.amount === parsed.amount ? 0 : 1, eb = b.amount === parsed.amount ? 0 : 1;
        if (ea !== eb) return ea - eb;
      }
      var x = a._ts || '', y = b._ts || '';
      if (x !== y) return x < y ? 1 : -1;
      return (b.amount || 0) - (a.amount || 0);
    });

    var total = matched.reduce(function (s, it) { return s + (it.amount || 0); }, 0);
    return {
      q: S(q), parsed: parsed, byType: byType, totals: totals,
      total: total, count: matched.length,
      items: matched.slice(0, limit),
      truncated: matched.length > limit
    };
  };

  /* ---------- CSV نتیجه (تابع خالص برای تست) ---------- */
  window.ptfFinSearchCsvText = function (items) {
    var head = ['نوع', 'تاریخ', 'مبلغ (ریال)', 'طرف حساب', 'عنوان', 'شرح', 'وضعیت'];
    function cell(v) { return '"' + S(v).replace(/"/g, '""') + '"'; }
    var lines = [head.map(cell).join(',')];
    arr(items).forEach(function (it) {
      lines.push([it.tl, it.dateFa, it.amount, it.party, it.title, it.sub, it.open ? 'باز/تسویه‌نشده' : 'تسویه‌شده'].map(cell).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  };
  window.ptfFinSearchDownloadCsv = function (items, name) {
    var csv = window.ptfFinSearchCsvText(items);
    try {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = (name || 'fin-search') + '-' + new Date().toISOString().slice(0, 10) + '.csv';
      a.click();
      if (typeof window.ptfToast === 'function') window.ptfToast('✅ ' + arr(items).length + ' ردیف در فایل CSV ذخیره شد', 'ok');
      return { ok: true, rows: arr(items).length };
    } catch (e) {
      if (typeof window.ptfToast === 'function') window.ptfToast('⛔ ساخت فایل CSV ممکن نشد', 'e');
      return { ok: false, rows: 0 };
    }
  };

  /* ---------- پرش به رکورد ---------- */
  function goFinTab(tab) {
    try {
      if (typeof window.goPanel === 'function') window.goPanel('petty');
      if (typeof window.finHubSet === 'function') window.finHubSet(tab);
      else if (typeof window.finHubApply === 'function') { window._finHubTab = tab; window.finHubApply(); }
    } catch (e) {}
  }
  window.ptfFinSearchGo = function (item) {
    if (!item) return false;
    var j = item.jump || {};
    try {
      if (j.tab === 'opex' && typeof window._opexMonth === 'string') window._opexMonth = S(j.month || '');
      goFinTab(j.tab || 'petty');
      if (j.tab === 'opex' && typeof window.ptfOpexRender === 'function') {
        try { window.ptfOpexRender(); } catch (e1) {}
      }
      if (j.tab === 'petty' && typeof window.renderPetty === 'function') {
        try { window.renderPetty(); } catch (e2) {}
      }
      if (j.tab === 'cheque') {
        if (typeof window.ptfChequeSetSub === 'function') window.ptfChequeSetSub(j.sub === 'received' ? 'received' : 'issued');
      }
      if (j.tab === 'supacc') {
        if (j.sup && typeof window.slBoxSearch === 'function') window.slBoxSearch(j.sup);
        if (j.sup && typeof window.slOpenLedger === 'function') {
          setTimeout(function () { try { window.slOpenLedger(j.sup); } catch (e3) {} }, 60);
        }
      }
      if (j.tab === 'custacc') {
        if (j.cust && typeof window.cfFinanceSearch === 'function') window.cfFinanceSearch(j.cust);
        if (j.cust && typeof window.cfOpen === 'function') {
          setTimeout(function () { try { window.cfOpen(j.cust); } catch (e4) {} }, 60);
        }
      }
      if (typeof window.ptfToast === 'function') {
        window.ptfToast('📌 ' + item.tl + ': ' + item.title + ' — ' + money(item.amount) + ' ریال', 'ok');
      }
      return true;
    } catch (e) {
      if (typeof window.alert === 'function') window.alert('⛔ رفتن به رکورد ممکن نشد');
      return false;
    }
  };

  /* شمارش کل رکوردهای ایندکس (برای نمایش «چند رکورد در ایندکس») */
  window.ptfFinSearchStats = function () {
    var idx = window.ptfFinSearchIndex();
    var by = {};
    idx.forEach(function (it) { by[it.t] = (by[it.t] || 0) + 1; });
    return { total: idx.length, byType: by };
  };
})();
