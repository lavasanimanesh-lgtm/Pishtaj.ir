/* ============================================================================
   PTF CRM — بوتِ کاملِ اپ برای آزمون «رفتاریِ» تاب‌آوری سینک (v34.39.78)
   چرا لازم است: آزمون‌های ساختاری (tester724) ثابت می‌کنند کد پیاده شده است، ولی
   «تایم‌اوت واقعاً درخواست را قطع می‌کند؟» و «نگهبان قفل واقعاً آزاد می‌کند؟» فقط
   با اجرای همان کد در همان ترتیب اسکریپت‌های index.html و شبکهٔ واقعیِ کند/بی‌پاسخ
   اثبات می‌شود. این اسکریپت اپ را با jsdom بالا می‌آورد، پاسخ data_pull را کنترل
   می‌کند و رفتار واقعی sync.js را می‌سنجد.

   خروجی: یک خط JSON با {ok, checks:[...]} و کد خروج 0/1.
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

/* رفتار سرور ساختگی — همان چیزی که آزمون دستکاری می‌کند */
const api = { mode: 'ok', pullHits: 0, pushHits: 0, serverRev: 3 };

function serve() {
  const srv = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url);
    if (url.indexOf('/api/crm.php') === 0) {
      const qs = new URLSearchParams(url.split('?')[1] || '');
      const action = qs.get('action');
      if (action === 'data_pull') {
        api.pullHits++;
        if (api.mode === 'hang') { try { req.socket.setTimeout(0); } catch (eH) {} return; } /* هرگز پاسخ نمی‌دهد */
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, fresh: true, rev: api.serverRev, meta: {}, data: {} }));
        return;
      }
      if (action === 'data_push') {
        api.pushHits++;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, savedKeys: [], rev: api.serverRev, rejected: [], skipped: [], forbidden: [], conflicts: [] }));
        return;
      }
      if (action === 'role_verify') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, user: 'tester', name: 'کاربر تست', role: 'admin' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    const rel = decodeURIComponent(url.split('?')[0]).replace(/^\/+/, '') || 'crm/index.html';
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
      if (Date.now() - t0 > timeoutMs) return reject(new Error('timeout waiting for condition'));
      setTimeout(poll, step || 60);
    })();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
        w.matchMedia = w.matchMedia || function () { return { matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }; };
        w.IntersectionObserver = w.IntersectionObserver || function () { return { observe() {}, unobserve() {}, disconnect() {} }; };
        w.ResizeObserver = w.ResizeObserver || function () { return { observe() {}, unobserve() {}, disconnect() {} }; };
        w.scrollTo = w.scrollTo || function () {};
        w.print = function () {};
        /* jsdom خودش fetch ندارد؛ بدون این polyfill هر درخواست همگام پرتاب می‌کند و
           آزمون «تایم‌اوت» بی‌معنا می‌شود. fetch واقعی روی همان سرور محلی، با پشتیبانی
           از AbortSignal تا قطعِ درخواست (نه فقط ردِ Promise) سنجیده شود. */
        w.fetch = function (url, opts) {
          opts = opts || {};
          return new Promise(function (resolve, reject) {
            const abs = new URL(String(url), w.location.href);
            const http = require('http');
            const req = http.request(abs, { method: opts.method || 'GET', headers: opts.headers || {} }, function (res) {
              let body = '';
              res.setEncoding('utf8');
              res.on('data', function (c) { body += c; });
              res.on('end', function () {
                resolve({
                  ok: res.statusCode >= 200 && res.statusCode < 300,
                  status: res.statusCode,
                  headers: { get: function (n) { return res.headers[String(n).toLowerCase()] || null; } },
                  text: function () { return Promise.resolve(body); },
                  json: function () { try { return Promise.resolve(JSON.parse(body)); } catch (e) { return Promise.reject(e); } }
                });
              });
            });
            req.on('error', function (err) { reject(err); });
            if (opts.body) req.write(opts.body);
            req.end();
            const sig = opts.signal;
            if (sig) {
              const onAbort = function () {
                try { req.destroy(); } catch (eD) {}
                const eAbort = new Error('The operation was aborted.');
                eAbort.name = 'AbortError';
                reject(eAbort);
              };
              if (sig.aborted) { onAbort(); return; }
              if (typeof sig.addEventListener === 'function') sig.addEventListener('abort', onAbort);
              else sig.onabort = onAbort;
            }
          });
        };

        /* نشست ساختگی تا مسیر CRM بالا بیاید و sync.js بوت شود (بدون تماس با سرور واقعی) */
        try {
          w.localStorage.setItem('ptf_crm_session', JSON.stringify({ user: 'tester', name: 'کاربر تست', role: 'admin', roleId: 'admin' }));
          w.localStorage.setItem('ptf_crm_token', 'TEST-TOKEN');
          w.localStorage.setItem('ptf_crm_token_role', 'admin');
          /* کورسور عمداً از rev سرور (۳) جلوتر: آزمون «اصلاح کورسور» */
          w.localStorage.setItem('ptf_sync_rev', '999');
        } catch (eSeed) {}
      }
    });
    const w = dom.window;
    await waitFor(() => w.document.readyState === 'complete' && w.PtfSyncResilience && typeof w.ptfSyncLatchWatchdog === 'function', 45000);

    push('app booted', true);
    push('resilience core loaded in real page order', typeof w.PtfSyncResilience.classifyPushResult === 'function');
    push('watchdog + retry bootstrap exposed', typeof w.ptfSyncLatchWatchdog === 'function' && typeof w.ptfSyncRetryBootstrap === 'function');

    /* ── ۱) اصلاح کورسور جلو‌زده در بوت واقعی (local 999 > server 3) ── */
    /* ۱) pull بوت باید موفق باشد — و ۲) پرچم عمومیِ «آماده» بالا بیاید.
       این دو در دو لحظه ست می‌شوند (pull موفق ممکن است از مسیر فاز B بیاید)؛
       تا آمدن bootstrapped صبر می‌کنیم، وگرنه حکم «تلاش مجدد» مسابقه‌ای می‌شد. */
    await waitFor(() => (w.ptfSyncDiagnosticsSnapshot().lastPullResult || {}).ok === true, 30000);
    let bootOk = true;
    try { await waitFor(() => w._ptfSyncBootstrapped === true, 15000); }
    catch (eBoot1) {
      /* اگر بوت اولیه دیر یا ناموفق بود، همان API «تلاش مجدد» را صدا می‌زنیم —
         این هم آزمون خودِ API است و هم آزمون را قطعی می‌کند. */
      try { w.ptfSyncRetryBootstrap(); } catch (eRetry) {}
      try { await waitFor(() => w._ptfSyncBootstrapped === true, 20000); }
      catch (eBoot2) { bootOk = false; }
    }
    await sleep(120);
    const errDetail = (function () { try { const le = w.ptfSyncDiagnosticsSnapshot().lastError; return le ? (le.status + '/' + le.reason) : 'no-error'; } catch (eD) { return 'n/a'; } })();
    push('sync bootstrap completed in real page', bootOk, 'bootstrapped=' + w._ptfSyncBootstrapped + ' lastError=' + errDetail);
    const snap0 = w.ptfSyncDiagnosticsSnapshot();
    push('pull succeeded on boot', !!(snap0.lastPullResult && snap0.lastPullResult.ok), JSON.stringify(snap0.lastPullResult));
    /* وضعیت پایانی کورسور سنجیده می‌شود (نه صرفاً یک پاسخ): ممکن است چند pull پشت
       سر هم رخ دهد و آخرین پاسخ دیگر «بازنشانی» نداشته باشد — معیار درست این است که
       کورسور محلی (۹۹۹) به rev سرور (۳) برگشته باشد. */
    let revOk = true;
    try { await waitFor(() => String(w.localStorage.getItem('ptf_sync_rev')) === String(api.serverRev), 15000); } catch (eRev) { revOk = false; }
    push('cursor chaser repaired (999 → server rev)', revOk, 'rev=' + w.localStorage.getItem('ptf_sync_rev') + ' (server=' + api.serverRev + ')');

    /* ── ۲) «تلاش مجدد» وقتی داده آماده است: ready (نه false) ── */
    push('retry verdict = ready when bootstrapped', w.ptfSyncRetryBootstrap() === 'ready', w.ptfSyncRetryBootstrap());

    /* ── ۳) تایم‌اوت واقعی pull: سرور بی‌پاسخ + سقف کوچک ── */
    w.PtfSyncResilience.LIMITS.pullMs = 400;
    api.mode = 'hang';
    const t0 = Date.now();
    const res = await new Promise((resolve) => { w.ptfSyncPullNow((r) => resolve(r || {})); });
    const dt = Date.now() - t0;
    push('pull timeout aborts the request', res.ok === false && res.reason === 'timeout', JSON.stringify(res) + ' after ' + dt + 'ms');
    push('pull timeout fires near the configured cap', dt >= 350 && dt <= 6000, dt + 'ms');
    push('lock released after timeout', (function () {
      const s = w.ptfSyncDiagnosticsSnapshot();
      const r2 = w.ptfSyncRetryBootstrap();
      return r2 !== 'waiting' && s.lastPullResult && s.lastPullResult.reason === 'timeout';
    })(), JSON.stringify(w.ptfSyncDiagnosticsSnapshot().lastPullResult));

    /* ── ۴) «تلاش مجدد» هرگز «هیچ‌کار» نیست ──
       اولویت عمدی: اگر داده آماده است (bootstrapped) حکم «ready» است، حتی اگر درخواست
       دیگری در جریان باشد — کاربر باید بتواند وارد شود. حکم در حین درخواستِ جوان
       «waiting» است و در تستر724 (ساختاری) سنجیده می‌شود. */
    w.PtfSyncResilience.LIMITS.pullMs = 8000;
    const inflight = new Promise((resolve) => { w.ptfSyncPullNow((r) => resolve(r || {})); });
    await sleep(150);
    const vInflight = w.ptfSyncRetryBootstrap();
    push('retry verdict is always a real verdict (never false)', vInflight === 'ready' || vInflight === 'waiting' || vInflight === 'started', String(vInflight));
    push('retry verdict prefers ready while data is usable', vInflight === 'ready', String(vInflight));

    /* ── ۵) نگهبان قفل: درخواست گیرکرده آزاد می‌شود (بدون reload، بدون پاک‌کردن داده) ── */
    w.PtfSyncResilience.LIMITS.latchMs = 50;
    await sleep(120);
    const dirtyBefore = JSON.stringify(w.ptfSyncDiagnosticsSnapshot().dirtyKeys);
    const freed = w.ptfSyncLatchWatchdog();
    push('latch watchdog frees a stuck request', freed === true, String(freed));
    push('watchdog keeps local data (no dirty loss)', JSON.stringify(w.ptfSyncDiagnosticsSnapshot().dirtyKeys) === dirtyBefore, dirtyBefore);
    push('watchdog counted in diagnostics', (w.ptfSyncDiagnosticsSnapshot().latchResets || 0) >= 1, w.ptfSyncDiagnosticsSnapshot().latchResets);

    /* آزاد کردن درخواستِ معلق و پایان تمیز */
    api.mode = 'ok';
    w.PtfSyncResilience.LIMITS.pullMs = 25000;
    w.PtfSyncResilience.LIMITS.latchMs = 60000;
    try { await Promise.race([inflight, sleep(3000)]); } catch (eInf) {}

    /* ── ۶) پاسخ‌های غیرشبکه‌ای سالم: کلاس‌بندی پاسخ push در صفحهٔ واقعی ── */
    const cls = w.PtfSyncResilience.classifyPushResult({
      savedKeys: ['ptf_crm_customers'], rejected: ['ptf_crm_opex'], skipped: [], forbidden: [], conflicts: [],
      rejectedReasons: { ptf_crm_opex: 'empty_array_shield' }
    }, ['ptf_crm_customers', 'ptf_crm_opex']);
    push('classifier wired into real page', cls.ack.length === 1 && cls.benign.length === 1, JSON.stringify(cls));

    const bad = checks.filter((c) => !c.ok);
    process.stdout.write(JSON.stringify({ ok: !bad.length, checks: checks }) + '\n');
    try { w.close(); } catch (eC) {}
    try { srv.close(); } catch (eS) {}
    process.exit(bad.length ? 1 : 0);
  } catch (e) {
    try { if (srv) srv.close(); } catch (eS2) {}
    process.stdout.write(JSON.stringify({ ok: false, error: String((e && e.message) || e), checks: checks }) + '\n');
    process.exit(1);
  }
})();
