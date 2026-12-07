/* ============================================================================
   PTF CRM — بوتِ کاملِ اپ برای آزمون «ترتیب واقعی اسکریپت‌ها»
   چرا لازم است: v34.39.72 در محیطِ تست (۳ فایل) سالم بود اما در اپ واقعی جمع‌ها
   صفر می‌شد، چون official-invoice-v2.js دیرتر لود می‌شد و نام ptfVatCalc را
   بازنویسی می‌کرد. این اسکریپت همان index.html را با همان ترتیب و همان سرور
   محلی بالا می‌آورد و سناریوی کاربر را اجرا می‌کند.
   خروجی: یک خط JSON با {ok, checks:[...]} و کد خروج 0/1.
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

function serve() {
  const srv = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'crm/index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

function waitFor(fn, timeoutMs, step) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      let v = false;
      try { v = fn(); } catch (e) { v = false; }
      if (v) return resolve(v);
      if (Date.now() - t0 > timeoutMs) return reject(new Error('timeout waiting for app boot'));
      setTimeout(poll, step || 100);
    })();
  });
}

(async () => {
  const checks = [];
  const push = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) }); };
  let srv;
  try {
    srv = await serve();
    const port = srv.address().port;
    const vc = new VirtualConsole();
    const dom = await JSDOM.fromURL('http://127.0.0.1:' + port + '/crm/index.html', {
      runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) {
        /* jsdom چیزهایی ندارد که مرورگر دارد؛ فقط برای بوت بی‌خطرشان می‌کنیم */
        w.matchMedia = w.matchMedia || function () { return { matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }; };
        w.IntersectionObserver = w.IntersectionObserver || function () { return { observe() {}, unobserve() {}, disconnect() {} }; };
        w.ResizeObserver = w.ResizeObserver || function () { return { observe() {}, unobserve() {}, disconnect() {} }; };
        w.scrollTo = w.scrollTo || function () {};
        w.print = function () {};
      }
    });
    const w = dom.window, d = w.document;

    await waitFor(() => w.offRenderItems && w.ptfOfferVatCalc && w.offerPrintTpl && w.ptfSetOffState && d.readyState === 'complete', 30000);

    push('app booted', true);
    /* ۱) فاکتور رسمی صاحب نام عمومی ptfVatCalc می‌ماند (تداخلِ واقعیِ ترتیب لود) */
    const inv = w.ptfVatCalc ? w.ptfVatCalc(1000000, 10) : {};
    push('invoice ptfVatCalc(base,pct) intact', inv && inv.vat === 100000, JSON.stringify(inv));
    /* ۲) هلپرِ پیشنهاد نام اختصاصی دارد و درست حساب می‌کند */
    push('offer helper is namespaced', typeof w.ptfOfferVatCalc === 'function' && typeof w.ptfOfferVatOn === 'function');

    /* ۳) سناریوی کاربر: فرم CO + اقلام + انتخاب بند VAT + حالت «ناحیهٔ جمع‌ها» */
    w.ptfSetOffState({
      kind: 'CO', no: 'CO-BOOT', currency: 'IRR',
      items: [{ name: 'Pump', qty: 2, unit: 'No', price: 100000000 }],
      terms: [], termLib: {}, extraCols: [], hiddenCols: [], colOrder: [], tcUsed: []
    });
    w.offerForm();
    push('form rendered', !!d.getElementById('offItemsWrap'));
    const sel = d.getElementById('offTcLib');
    push('clause library present', !!sel && sel.options.length > 2);
    if (sel) {
      sel.value = String(w.ptfVatClauseIndex());
      w.offAddTermLib();
      const box = d.getElementById('offVatChoiceBox');
      push('choice dialog opened', !!box);
      push('dialog shows 10% amount', !!box && box.innerHTML.indexOf('20,000,000') > -1);
      w.offVatApply('row');
    }
    const cell = (id) => (d.getElementById(id) || {}).textContent;
    push('grand total', cell('offGT') === '200,000,000', cell('offGT'));
    push('vat row not zero', cell('offVatAmt') === '20,000,000', cell('offVatAmt'));
    push('total incl vat', cell('offGTInc') === '220,000,000', cell('offGTInc'));

    /* ۴) به‌روزرسانی زنده پس از ویرایش قیمت */
    w.offUpdItem(0, 'price', '300,000,000');
    /* قیمت واحد ۳۰۰ میلیون × تعداد ۲ = ۶۰۰ میلیون ⇒ ۱۰٪ = ۶۰ میلیون */
    push('live update vat', cell('offVatAmt') === '60,000,000', cell('offVatAmt'));
    push('live update total', cell('offGTInc') === '660,000,000', cell('offGTInc'));

    /* ۵) سند چاپی */
    let html = '';
    w.ptfPreviewPrintableDoc = function (tpl, h) { html = h; };
    w.offerPrintTpl(Object.assign({}, w._offState, {
      printAs: 'CO', dateEn: '2026-12-07', validUntil: '2026-12-20',
      buyerCd: 'C1', buyerCo: 'Test Co', sellerContact: 'Sales'
    }), 'letterhead', true);
    push('print vat row', html.indexOf('VAT (10%)') > -1 && html.indexOf('60,000,000') > -1);
    push('print total incl vat', html.indexOf('TOTAL INCL. VAT (10%)') > -1 && html.indexOf('660,000,000') > -1);

    const ok = checks.every((c) => c.ok);
    console.log(JSON.stringify({ ok, checks }));
    try { w.close(); } catch (e) {}
    srv.close();
    process.exit(ok ? 0 : 1);
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: (e && e.message) || String(e), checks }));
    try { if (srv) srv.close(); } catch (x) {}
    process.exit(1);
  }
})();
