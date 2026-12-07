/* ============================================================================
   PTF CRM — محیط تست (jsdom) برای بارگذاری فایل‌های واقعی CRM در Node.
   هدف: هر گام فقط با «اجرای واقعی کد» تایید شود، نه با بازخوانی چشمی.
   اجرا:  node tests/run-all.js
   پیش‌نیاز: npm --prefix tests install  (jsdom)
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');

const BASE_HTML = `<!doctype html><html><head><meta charset="utf-8"></head><body>
  <div id="panels"></div>
  <div id="phRfq"><h3>درخواست‌ها</h3><div class="sb2"></div></div>
  <input id="cSrch"><input id="rSrch"><span id="dCust"></span><span id="dRfq"></span>
  <select id="rSrcFlt"><option value="">همه</option></select>
  <select id="rOfferFlt"></select>
  <div id="rfqPendWrap"></div>
  <table><thead><tr><th>کد</th><th>شرکت</th><th>حوزه</th><th>تاریخ</th><th>وضعیت</th><th>مسئول</th><th>عملیات</th></tr></thead>
  <tbody id="rTb"></tbody></table>
  <table><thead><tr><th>کد</th><th>نام</th><th>صنعت</th><th>رابط</th><th>تماس</th><th>عملیات</th></tr></thead>
  <tbody id="cTb"></tbody></table>
  <table><tbody id="sTb"></tbody></table>
</body></html>`;

function createEnv(options) {
  const opts = options || {};
  const dom = new JSDOM(BASE_HTML, { url: 'https://crm.test/', runScripts: 'outside-only' });
  const w = dom.window;

  /* ---------- storage واقعیِ درون‌حافظه‌ای (آرایه‌های زنده، مثل localStorage) ---------- */
  const store = {};
  Object.keys(opts.data || {}).forEach((k) => { store[k] = JSON.parse(JSON.stringify(opts.data[k])); });
  w.__store = store;
  w.getData = function (k) {
    if (!Array.isArray(store[k])) store[k] = [];
    return store[k];
  };
  w.setData = function (k, v) { store[k] = v; };

  /* ---------- ثبت رویدادها برای ادعاهای تست ---------- */
  const calls = { alerts: [], toasts: [], saves: [], audits: [] };
  w.__calls = calls;

  w.escP = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  w.esc = w.escP;
  w.alert = function (m) { calls.alerts.push(String(m)); };
  w.ptfDlgAlert = function (m) { calls.alerts.push(String(m)); };
  w.ptfToast = function (m, k) { calls.toasts.push(String(m)); };
  w.confirm = function (m) { calls.alerts.push('confirm:' + m); return opts.confirm !== false; };
  w.audit = function (a, b, c) { calls.audits.push([a, b, c]); };
  w.addLog = function () {};
  w.pushEvent = function () {};
  w.ptfEntitySaveCollection = function (key, items, meta) {
    calls.saves.push({ key: key, meta: meta || {}, items: items });
    store[key] = items;
  };
  w.hideModal = function () {};
  w.renderCustomers = function () {};
  w.renderRfq = function () {};
  w.renderOffers = function () {};
  w.updateStats = function () {};
  w.renderRfqPending = function () {};
  w.getView = function () { return 'list'; };
  w.genCode = function (p) { return p + '-TEST-' + (w.__seq = (w.__seq || 0) + 1); };
  w.faDateTime = function () { return '۱۴۰۴/۰۹/۱۶ ۱۰:۰۰'; };
  w.todayISO = function () { return '2026-12-07'; };
  w.ptfTodayISO = w.todayISO;
  w.ptfNum = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(/[^\d.\-]/g, '')); return isNaN(n) ? 0 : n; };
  w.ptfToEnDigits = function (s) {
    return String(s == null ? '' : s).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  };
  w.curRole = function () { return opts.role || 'admin'; };
  w.curSession = function () { return { user: 'tester', name: 'کاربر تست' }; };
  w.ptfAuthToken = function () { return ''; };
  w.dedupStamp = function (rec) { rec._dt = 'dedup-stamp'; };
  w.ptfDupBlock = function () { return false; };
  w.ptfCheckDup = function () { return []; };
  w.dedupMsg = function () { return ''; };
  w.ptfDupSimilar = function () { return []; };
  w.ptfNormalizeEntityPhones = function () {};
  w.authGate = function () { return true; };
  w.ptfDatePicker = function (id, v) { return '<input type="text" id="' + id + '" value="' + w.escP(v || '') + '">'; };
  w.ptfDateInput = w.ptfDatePicker;
  w.ptfJToISO = function (v) { return String(v || ''); };
  w.ptfISOToJ = function (v) { return String(v || ''); };
  w.ptfReasonedDelete = null;
  w.ptfSortState = {};                       /* وضعیت سورت فهرست‌ها */
  w.ptfSorted = function (key, list) { return list || []; };
  w.ptfRegisterSortable = function () {};
  w.ptfCanAccess = function () { return true; };
  w.isSenior = function () { return true; };
  w.ptfTopZIndex = function () { return 2600; };
  w.ptfNavGoto = function () {};
  w.ptfOnClickArg = function (v) { return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); };
  w.ptfReasonedDelete = null;
  w.ptfSortState = {};                       /* وضعیت سورت فهرست‌ها */
  w.ptfSorted = function (key, list) { return list || []; };
  w.ptfRegisterSortable = function () {};
  w.ptfCanAccess = function () { return true; };
  w.isSenior = function () { return true; };
  w.ptfTopZIndex = function () { return 2600; };
  w.ptfNavGoto = function () {};
  w.ptfDialog = function (cfg) { w.__lastDialog = cfg; if (cfg && typeof cfg.onOk === 'function' && opts.autoOk !== false) cfg.onOk(opts.dialogValues || {}); };
  w.fetch = function () { return Promise.resolve({ ok: true, json: () => Promise.resolve({}) }); };
  w.localStorage.clear();

  return {
    dom: dom,
    window: w,
    document: w.document,
    store: store,
    calls: calls,
    /* بارگذاری یک اسکریپت واقعی CRM در همین window */
    load(relPath) {
      const file = path.join(ROOT, relPath);
      const src = fs.readFileSync(file, 'utf8');
      try {
        w.eval(src);
      } catch (e) {
        e.message = '[' + relPath + '] ' + e.message;
        throw e;
      }
      return w;
    },
    evalIn(src, label) {
      try { w.eval(src); } catch (e) { e.message = '[' + (label || 'inline') + '] ' + e.message; throw e; }
      return w;
    },
    $(sel) { return w.document.querySelector(sel); },
    $$(sel) { return Array.from(w.document.querySelectorAll(sel)); },
    lastPanel() {
      const p = w.document.querySelectorAll('#panels .md-b');
      return p.length ? p[p.length - 1] : null;
    }
  };
}

module.exports = { createEnv, ROOT };
