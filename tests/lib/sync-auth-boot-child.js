/* Behavioral regression: a session without a usable token must never mark the
   initial CRM snapshot ready. Runs the real sync.js in jsdom with auth failing. */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');
const vc = new VirtualConsole(); // jsdom does not implement the intentional reauth navigation.
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://example.test/crm/index.html', runScripts: 'dangerously', virtualConsole: vc
});
const w = dom.window;
w.localStorage.setItem('ptf_crm_session', JSON.stringify({ user: 'tester', name: 'Tester', role: 'admin' }));
w.curSession = () => ({ user: 'tester', name: 'Tester', role: 'admin' });
w.curRole = () => 'admin';
w.ptfAuthOk = () => false;
w.ptfAuthToken = () => '';
w.ptfAuthSessionRestore = (cb) => cb(false);
w.fetch = () => Promise.resolve({ json: () => Promise.resolve({ ok: false, error: 'authentication_required', needLogin: true }) });
w.eval(fs.readFileSync(path.join(ROOT, 'crm/sync.js'), 'utf8'));

const started = w.ptfSyncRetryBootstrap();
const deadline = Date.now() + 12000;
(function poll() {
  const snap = w.ptfSyncDiagnosticsSnapshot();
  if (snap.bootstrapAttempt > 0 || Date.now() > deadline) {
    const result = {
      ok: started === 'started' && w._ptfSyncBootstrapped === false &&
        w._ptfSyncSnapshotReady === false && snap.bootstrapAttempt > 0,
      started,
      bootstrapped: w._ptfSyncBootstrapped,
      snapshotReady: w._ptfSyncSnapshotReady,
      bootstrapAttempt: snap.bootstrapAttempt
    };
    process.stdout.write(JSON.stringify(result) + '\n');
    try { w.close(); } catch (e) {}
    process.exit(result.ok ? 0 : 1);
  }
  setTimeout(poll, 100);
})();
