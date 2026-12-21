#!/usr/bin/env node
'use strict';
/* ══════════════════════════════════════════════════════════════════════════
   tester726 — v34.39.79 · USER-DELETE-GHOST-001 («کاربر حذف‌شده هر ورود پیام می‌سازد»)

   گزارش کارفرما:
     «یک کاربری تعریف کرده بودیم به عنوان حسابدار مجموعه که بعدا حذفش کردم، اما الان
      هر وقت وارد سیستم می‌شویم یک پیغام که این کاربر همگام نیست و ازین دری‌وری‌ها
      می‌آید. وقتی کاربری پاک می‌شود کلا باید پاک بشه، دیگر چرا این پیغام دائم بیاید؟»

   ریشهٔ اثبات‌شده (این تستر آن را با اجرای واقعی api/crm.php بازتولید می‌کند):
     مرجع کاربران سرور «اتحاد سه مخزن» است — crm_users.json + users.json +
     sync/ptf_crm_users.json — و auth_login/users_get هم از همین اتحاد می‌خوانند،
     ولی حذف کاربر (delUser2 → action=users_sync) فقط crm_users.json را بازنویسی
     می‌کرد. رکوردِ حذف‌شده در هر مخزن کهنه‌ای که مانده باشد:
       ① از users_get (اکشن عمومیِ صفحهٔ ورود) برمی‌گردد،
       ② کلاینت «کاربران فقط-محلی حفظ شوند» او را دوباره در ptf_crm_users می‌سازد،
       ③ seed خودکار همان را به users_sync می‌فرستد و چون passhash ندارد در dropped
          می‌افتد ⇒ هر ورود یک پیام «کاربر بدون رمز قابل همگام‌سازی نبود: <نام>».
     اگر هشش مانده باشد، حتی می‌تواند وارد شود.

   این تستر (۳ بخش):
     A) قرارداد ایستا: سنگ‌قبر در همهٔ مسیرهای خواندن/نوشتن کاربر + کلاینت.
     B) رفتار کلاینت در VM: pruned شدن لیست محلی، پیام یک‌بار-در-هر-نشست، resurrect.
     C) اجرای واقعی PHP (php-wasm): حذف ⇒ سنگ‌قبر ⇒ users_get/auth_login/seed کهنه
        نمی‌توانند زنده‌اش کنند؛ سپس تعریف مجدد آگاهانه (resurrect) کار می‌کند و
        سپر حذف انبوه جلوی لیست ناقص را می‌گیرد.
   اجرا:
     node _tools/uat/tester726-v34.39.79-user-delete-tombstone.js
     NODE_PATH=/path/to/php-wasm/node_modules node …        (برای بخش C)
   ══════════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0, fail = 0;
function T(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 400) : '')); }
}

const PHP = read('api/crm.php');
const TOOLS = read('api/tools.php');
const RBAC = read('crm/rbac.js');
const INDEX = read('crm/index.html');

function sliceFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) return '';
  let i = src.indexOf('{', start), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
  }
  return '';
}

/* ─────────────── A) قرارداد ایستا ─────────────── */
console.log('══ A) قرارداد ایستا ──');

T('A1 سنگ‌قبر کاربر: توابع خواندن/نوشتن/حذف در api/crm.php هست',
  ['ptf_users_tombstones_file', 'ptf_users_tombstones', 'ptf_users_tombstone_add', 'ptf_users_tombstone_remove', 'ptf_user_is_tombstoned']
    .every((f) => PHP.includes('function ' + f + '(')));

const loadAll = sliceFn(PHP, 'load_all_crm_users_sources');
T('A2 load_all_crm_users_sources نامِ سنگ‌قبرشده را فیلتر می‌کند (وهله: users_get/auth_login/اعلان‌ها)',
  /ptf_users_tombstones\(\)/.test(loadAll) && /unset\(\$by\[\$tn\]\)/.test(loadAll), loadAll.slice(-400));

const syncCase = PHP.slice(PHP.indexOf("case 'users_sync':"), PHP.indexOf("case 'auth_logout':"));
T('A3 users_sync حذف را ثبت می‌کند (removed → ptf_users_tombstone_add)',
  /ptf_users_tombstone_add\(\$removed/.test(syncCase));
T('A4 users_sync ورودیِ سنگ‌قبرشده را برنمی‌گرداند مگر با resurrect (blocked)',
  /ptf_user_is_tombstoned\(\$cn\)/.test(syncCase) && /\$resurrect/.test(syncCase) && /blocked/.test(syncCase));
T('A5 users_sync هرگز admin را سنگ‌قبر نمی‌کند',
  /if \(\$en === '' \|\| \$en === 'admin'\) continue;/.test(syncCase) ||
  /=== 'admin'\) continue;/.test(sliceFn(PHP, 'ptf_users_tombstone_add')));
T('A6 سپر حذف انبوه: لیست ناقص/تهی همه را حذف نمی‌کند',
  /tombstoneShield/.test(syncCase) && /count\(\$removed\) \* 2 > \$existingCount/.test(syncCase) &&
  /لیست کاربران خالی است/.test(syncCase));
T('A7 users_sync پاسخ را شفاف می‌دهد (deleted/blocked/tombstones)',
  /'deleted' => \$deleted_now/.test(syncCase) && /'tombstones' =>/.test(syncCase));

const getCase = PHP.slice(PHP.indexOf("case 'users_get':"), PHP.indexOf("case 'role_verify':"));
T('A8 users_get فهرست حذف‌شده‌ها را برمی‌گرداند تا کلاینت شبح را پاک کند',
  /'deleted' => array_keys\(ptf_users_tombstones\(\)\)/.test(getCase));
T('A9 تشخیص «توکن کهنه» در tools.php نامِ حذف‌شده را هم نمی‌بیند',
  /crm_users_tombstones\.json/.test(TOOLS) && /__user_deleted__/.test(TOOLS));

T('A10 کلاینت: usersPullFromServer شبح را در ادغام محلی حفظ نمی‌کند', (() => {
  const f = sliceFn(RBAC, 'usersPullFromServer');
  return /d\.deleted/.test(f) && /gone\[/.test(f);
})());

T('A11 کلاینت: صفحهٔ ورود هم شبح را ادغام نمی‌کند', (() => {
  const i = INDEX.indexOf('srvResult.deleted');
  return i > 0 && INDEX.slice(i, i + 900).includes('goneU');
})());

T('A12 کلاینت: usersSyncToServer لیست محلی را با tombstoneهای سرور پاک می‌کند', (() => {
  const f = sliceFn(RBAC, 'usersSyncToServer');
  return /d\.tombstones/.test(f) && /pruned/.test(f);
})());

T('A13 کلاینت: پیام «کاربر بدون رمز» یک‌بار در هر نشست (نه هر ورود)', (() => {
  const f = sliceFn(RBAC, 'usersSyncToServer');
  return /sessionStorage\.setItem\(key, '1'\)/.test(f) && /tombstones \|\| \[\]\)\.indexOf/.test(f);
})());

T('A14 کلاینت: حذف کاربر ردیف‌های وابسته (امضا/آواتار/اعلان) را هم پاک می‌کند', (() => {
  const f = sliceFn(RBAC, 'delUser2');
  return /ptf_crm_sigprofiles/.test(f) && /ptf_crm_avatars/.test(f) && /ptf_crm_notifprefs/.test(f);
})());
T('A15 کلاینت: تعریف آگاهانهٔ همان نام، resurrect می‌فرستد (راه بازگشت حذف قطعی)', (() => {
  const add = RBAC.slice(RBAC.indexOf('function showAddUser') > -1 ? RBAC.indexOf('function showAddUser') : RBAC.indexOf('US-368'));
  return /resurrect: u/.test(RBAC) && add.length > 0;
})());

/* ─────────────── B) رفتار کلاینت در VM ─────────────── */
console.log('\n══ B) رفتار کلاینت (VM واقعی crm/rbac.js) ──');
function clientCtx(responses) {
  const store = {};
  const toasts = [];
  const ctx = {
    console,
    window: {},
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    sessionStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    fetch: (url) => {
      const key = String(url);
      const body = responses.body || {};
      return Promise.resolve({ json: () => Promise.resolve(body) });
    },
    FormData: function () { this.v = {}; this.append = (k, v) => { this.v[k] = v; }; },
    setTimeout, clearTimeout, alert: () => {}, console_warn: () => {},
    ptfAuthToken: () => 't', curRole: () => 'admin',
    ROLES: { admin: { lb: 'ادمین' }, accountant: { lb: 'حسابدار' } }
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  const api = `
    var __store = {};
    function getData(k){ try { return JSON.parse(__store[k] || '[]'); } catch(e){ return []; } }
    function setData(k, v){ __store[k] = JSON.stringify(v); return true; }
    function ptfToast(m, k){ __toasts.push([String(m), k]); }
    __store['ptf_crm_users'] = JSON.stringify(__users);
    window.ptfEntitySaveCollection = null;
    ${RBAC.slice(RBAC.indexOf('function ptfUsersSaveLocal('), RBAC.indexOf('function usersSyncToServer('))}
    ${RBAC.slice(RBAC.indexOf('function usersSyncToServer('), RBAC.indexOf('/* v34.7.73 (BUG-AUTH-MOBILE-USER-002)'))}
    window.__run = function(cb){ usersSyncToServer(cb); };
    window.__runAdd = function(cb){ usersSyncToServer(cb, { resurrect: 'accountant' }); };
    window.__users = function(){ return getData('ptf_crm_users'); };
    window.__toasts = __toasts;
    window.__sent = function(){ return __sentBodies; };
  `;
  ctx.__users = responses.users || [];
  ctx.__toasts = toasts;
  ctx.__sentBodies = [];
  ctx.ptfRbacAuthHeaders = () => ({});
  ctx.FormData = function () { this.v = {}; this.append = (k, v) => { this.v[k] = v; ctx.__sentBodies.push([k, v]); }; };
  vm.runInContext(api, ctx);
  return ctx;
}
function tick() { return new Promise((r) => setTimeout(r, 5)); }

(async () => {
  /* B1: سرور می‌گوید accountant حذف شده ⇒ لیست محلی پاک می‌شود */
  let ctx = clientCtx({
    users: [{ username: 'admin', roleId: 'admin' }, { username: 'accountant', roleId: 'accountant' }],
    body: { ok: true, count: 1, dropped: [], deleted: ['accountant'], blocked: [], tombstones: ['accountant'] }
  });
  let done = false;
  ctx.window.__run(() => { done = true; });
  await tick();
  const left = ctx.window.__users().map((u) => u.username);
  T('B1 شبحِ محلی پس از پاسخ سرور از ptf_crm_users حذف می‌شود', done && left.indexOf('accountant') < 0, JSON.stringify(left));
  T('B2 پیام موفقیت هر ورود تکرار نمی‌شود (toast اضافه‌ای برای حذف‌شده ساخته نمی‌شود)',
    ctx.window.__toasts.filter((t) => String(t[0]).includes('بدون رمز')).length === 0, JSON.stringify(ctx.window.__toasts));

  /* B3: دستگاه کهنه همان کاربر را برمی‌گرداند ⇒ سرور blocked ⇒ تکراری نمی‌شود */
  ctx = clientCtx({
    users: [{ username: 'accountant', roleId: 'accountant' }],
    body: { ok: true, count: 0, dropped: ['accountant'], blocked: ['accountant'], deleted: [], tombstones: ['accountant'] }
  });
  ctx.window.__run(() => {});
  await tick();
  const toasts1 = ctx.window.__toasts.length;
  ctx.window.__run(() => {});
  await tick();
  const toasts2 = ctx.window.__toasts.length;
  T('B3 پیام «بدون رمز…» برای نامِ حذف‌شده اصلاً ساخته نمی‌شود (dropped منهای tombstones)',
    toasts1 === 0 && toasts2 === 0, JSON.stringify(ctx.window.__toasts));

  /* B4: یک کاربر ِواقعیِ بدون رمز، فقط یک‌بار در نشست هشدار می‌دهد */
  ctx = clientCtx({
    users: [{ username: 'newbie' }],
    body: { ok: true, count: 0, dropped: ['newbie'], deleted: [], blocked: [], tombstones: [] }
  });
  ctx.window.__run(() => {}); await tick();
  ctx.window.__run(() => {}); await tick();
  T('B4 هشدار «کاربر بدون رمز» برای کاربر واقعی، در هر نشست فقط یک‌بار',
    ctx.window.__toasts.filter((t) => String(t[0]).includes('بدون رمز')).length === 1, JSON.stringify(ctx.window.__toasts));

  /* B5: تعریف آگاهانهٔ همان نام ⇒ resurrect در بدنهٔ درخواست */
  ctx = clientCtx({ users: [{ username: 'accountant' }], body: { ok: true, count: 1, dropped: [], deleted: [], blocked: [], tombstones: [] } });
  ctx.window.__runAdd(() => {}); await tick();
  T('B5 تعریف مجدد همان نام، resurrect می‌فرستد (راه بازگشت صریح)',
    ctx.__sentBodies.some(([k, v]) => k === 'resurrect' && v === 'accountant'), JSON.stringify(ctx.__sentBodies));

  /* ─────────────── C) اجرای واقعی PHP ─────────────── */
  console.log('\n══ C) اجرای واقعی api/crm.php در php-wasm ──');
  let PhpNode = null;
  try { PhpNode = require('php-wasm/PhpNode').PhpNode; } catch (eW) { PhpNode = null; }
  if (!PhpNode) {
    console.log('SKIP بخش C — php-wasm نصب نیست (npm i php-wasm). بخش‌های A و B اجرا شدند.');
  } else {
    const FILES = ['crm.php', 'sales-domain.php', 'auth.php', 'secrets.php', 'storage-lib.php', 'db-lib.php', 'contact-merge-lib.php', 'rfq-notify-lib.php', 'notify-bot.php'];
    const SECRET = 'e2e-only-user-delete-0123456789abcdef0123456789abcdef';
    const MB = `
if(!function_exists('mb_strlen')){function mb_strlen($s,$e=null){return preg_match_all('/./us',$s);}}
if(!function_exists('mb_substr')){function mb_substr($s,$a,$n=null,$e=null){return implode('',array_slice(preg_split('//u',$s,-1,PREG_SPLIT_NO_EMPTY)?:[],$a,$n));}}
if(!function_exists('mb_strtolower')){function mb_strtolower($s,$e=null){return strtolower($s);}}
if(!function_exists('mb_strpos')){function mb_strpos($s,$n,$a=0,$e=null){return strpos($s,$n,$a);}}
if(!function_exists('mb_convert_encoding')){function mb_convert_encoding($s,$t,$f=null){return $s;}}
`;
    const CURL = `
if(!function_exists('curl_init')){
 function curl_init($u=null){return 0;} function curl_setopt_array($h,$o){return true;}
 function curl_setopt($h,$k,$v){return true;} function curl_exec($h){return false;}
 function curl_getinfo($h,$k=null){return 0;} function curl_errno($h){return 7;}
 function curl_error($h){return 'offline';} function curl_close($h){return true;}
 foreach(['CURLOPT_RETURNTRANSFER'=>1,'CURLOPT_POST'=>2,'CURLOPT_TIMEOUT'=>3,'CURLOPT_CONNECTTIMEOUT'=>4,'CURLOPT_HTTPHEADER'=>5,'CURLOPT_POSTFIELDS'=>6,'CURLOPT_SSL_VERIFYPEER'=>7,'CURLINFO_HTTP_CODE'=>8]as $k=>$v)if(!defined($k))define($k,$v);
}`;
    const USERS = [
      { username: 'admin', name: 'مدیر ارشد سیستم', roleId: 'admin', role: 'admin', passhash: 'a'.repeat(0) },
      { username: 'accountant', name: 'حسابدار مجموعه', roleId: 'accountant', role: 'حسابدار', passhash: 'b'.repeat(64) },
      { username: 'yousefi', name: 'یوسفی', roleId: 'sales', role: 'فروش', passhash: 'c'.repeat(64) },
      { username: 'karimi', name: 'کریمی', roleId: 'buyer', role: 'خرید', passhash: 'd'.repeat(64) }
    ];
    const POSTWRAP = `@stream_wrapper_unregister('php');@stream_wrapper_register('php','PtfE2EInput');`;

    async function call(state, opts) {
      const php = new PhpNode();
      let out = '', err = '';
      php.addEventListener('output', (e) => { out += Array.isArray(e.detail ?? e.data) ? (e.detail ?? e.data).join('') : String(e.detail ?? e.data); });
      php.addEventListener('error', (e) => { err += String(e.detail ?? e.data); });
      await php.run("<?php @mkdir('/w/app/api',0777,true);@mkdir('/w/app/crm/data/sync',0777,true);@mkdir('/tmp2',0777,true);");
      for (const f of FILES) await php.writeFile('/w/app/api/' + f, fs.readFileSync(path.join(ROOT, 'api', f), 'utf8'));
      await php.writeFile('/w/ptf-secrets.php', `<?php return ['auth_key'=>'${SECRET}','captcha_key'=>'${SECRET}'];`);
      for (const [file, value] of Object.entries(state)) await php.writeFile('/w/app/crm/data/' + file, value);
      await php.writeFile('/tmp2/body', JSON.stringify(opts.body || {}));
      await php.writeFile('/tmp2/mode', 'offline');
      const post = opts.post ? `$_POST = json_decode(file_get_contents('/tmp2/body'), true);` : '$_POST = [];';
      const code = `<?php error_reporting(E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED); ini_set('display_errors','1');
${MB}${CURL}
class PtfE2EInput { public $context; public $value=''; public $pos=0;
  public function stream_open($p,$m,$o,&$op){ $this->value=file_get_contents('/tmp2/body'); $op=true; return true; }
  public function stream_read($n){ $v=substr($this->value,$this->pos,$n); $this->pos+=strlen($v); return $v; }
  public function stream_eof(){ return $this->pos>=strlen($this->value); }
  public function stream_tell(){ return $this->pos; }
  public function stream_seek($p,$w){ $this->pos=$p; return true; }
  public function stream_stat(){ return []; }
  public function stream_close(){} }
$_SERVER['HTTP_HOST']='crm.test';$_SERVER['REMOTE_ADDR']='10.0.0.88';$_SERVER['REQUEST_METHOD']='POST';
$user='${opts.user || 'admin'}';$role='${opts.role || 'admin'}';$now=time();$nonce=bin2hex(random_bytes(16));
$p=$user.'|'.$role.'|'.$now.'|'.$nonce;$sig=hash_hmac('sha256',$p,'${SECRET}');
$tok=rtrim(strtr(base64_encode($p.'|'.$sig),'+/','-_'),'=');
$tf='/w/app/crm/data/tokens.json';$ts=is_file($tf)?(json_decode(file_get_contents($tf),true)?:[]):[];
$ts[$tok]=['user'=>$user,'role'=>$role,'iat'=>$now,'exp'=>$now+86400,'ip'=>'10.0.0.88'];file_put_contents($tf,json_encode($ts));
$_SERVER['HTTP_X_CRM_TOKEN']=$tok;
${post}
$_GET=['action'=>'${opts.action}'];$_REQUEST=array_merge($_GET,$_POST);
require '/w/app/api/crm.php';
echo "\\n__STATE__".json_encode([
 'users'=>@file_get_contents('/w/app/crm/data/crm_users.json'),
 'tomb'=>@file_get_contents('/w/app/crm/data/crm_users_tombstones.json'),
 'syncUsers'=>@file_get_contents('/w/app/crm/data/sync/ptf_crm_users.json'),
 'legacy'=>@file_get_contents('/w/app/crm/data/users.json')]);
`;
      await php.run(code);
      const marker = '\n__STATE__';
      const idx = out.lastIndexOf(marker);
      const response = idx < 0 ? out : out.slice(0, idx);
      let st = null;
      if (idx >= 0) { try { st = JSON.parse(out.slice(idx + marker.length).trim()); } catch (e) { st = null; } }
      let json = {}; try { json = JSON.parse(response.trim()); } catch (e) { json = { badResponse: response.slice(0, 400) }; }
      return { json, state: st, raw: response, err };
    }
    function seed() {
      return {
        'crm_users.json': JSON.stringify(USERS.filter((u) => u.username !== 'accountant')),
        'users.json': JSON.stringify([]),
        'sync/ptf_crm_users.json': JSON.stringify([{ username: 'accountant', name: 'حسابدار مجموعه', roleId: 'accountant', role: 'حسابدار' }]),
        'tokens.json': '{}'
      };
    }
    const listWithout = USERS.filter((u) => u.username !== 'accountant');
    const listWith = USERS.slice();
    const state = seed();

    /* C1: وضعیت «قبل از رفع» — شبح فقط در مخزن کهنه sync زنده است */
    let r = await call(JSON.parse(JSON.stringify(state)), { action: 'users_get' });
    T('C1 (پیش‌فرض) شبحِ حذف‌شده از مخزن کهنه sync هنوز در users_get می‌آید — ریشهٔ باگ',
      Array.isArray(r.json.users) && r.json.users.some((u) => u.username === 'accountant'),
      r.raw.slice(0, 300) + r.err.slice(0, 200));

    /* C2: حذف عادی (فهرست بدون حسابدار) ⇒ سرور سنگ‌قبر می‌گذارد */
    r = await call(JSON.parse(JSON.stringify(state)), { action: 'users_sync', post: true, body: { users: JSON.stringify(listWithout) } });
    T('C2 users_sync حذف را ثبت می‌کند و پاسخ deleted را می‌دهد',
      r.json.ok === true && (r.json.deleted || []).indexOf('accountant') > -1 && (r.json.tombstones || []).indexOf('accountant') > -1,
      JSON.stringify(r.json) + r.err.slice(0, 200));
    const afterDelete = { ...state, 'crm_users_tombstones.json': r.state.tomb && r.state.tomb.trim() !== '' ? r.state.tomb : '[]', 'crm_users.json': r.state.users || state['crm_users.json'] };
    const tombRows = (() => { try { return JSON.parse(afterDelete['crm_users_tombstones.json'] || '[]'); } catch (e) { return []; } })();
    T('C3 فایل سنگ‌قبر روی سرور نوشته شد، فقط حسابدار در آن است و admin هرگز سنگ‌قبر نمی‌شود',
      tombRows.length === 1 && tombRows[0].username === 'accountant' && !!tombRows[0].deletedAt &&
      !tombRows.some((x) => x.username === 'admin'),
      String(afterDelete['crm_users_tombstones.json']).slice(0, 200));

    /* C4: پس از حذف، users_get او را برنمی‌گرداند (حتی با مخزن کهنهٔ باقی‌مانده) */
    r = await call(JSON.parse(JSON.stringify(afterDelete)), { action: 'users_get' });
    T('C4 FIX: users_get دیگر شبح را برنمی‌گرداند (مخزن کهنه بی‌اثر شد)',
      r.json.ok === true && !(r.json.users || []).some((u) => u.username === 'accountant') &&
      (r.json.deleted || []).indexOf('accountant') > -1, JSON.stringify(r.json).slice(0, 300) + r.err.slice(0, 200));

    /* C5: دستگاه کهنه همان فهرست قدیمی را برمی‌گرداند ⇒ blocked، برنمی‌گردد */
    r = await call(JSON.parse(JSON.stringify(afterDelete)), { action: 'users_sync', post: true, body: { users: JSON.stringify(listWith) } });
    T('C5 FIX: seed دستگاه کهنه نمی‌تواند شبح را زنده کند (blocked)',
      r.json.ok === true && (r.json.blocked || []).indexOf('accountant') > -1 && !(JSON.parse(r.state.users || '[]')).some((u) => u.username === 'accountant'),
      JSON.stringify(r.json) + r.err.slice(0, 200));
    const afterStale = { ...afterDelete, 'crm_users.json': r.state.users || afterDelete['crm_users.json'] };

    /* C6: ورود با مشخصات شبح رد می‌شود (امنیت) */
    r = await call(JSON.parse(JSON.stringify(afterStale)), { action: 'auth_login', auth: 'none', user: 'accountant', post: true, body: { username: 'accountant', password: 'x' } });
    T('C6 FIX: ورود با نامِ حذف‌شده رد می‌شود (حتی اگر هشش در مخزن کهنه مانده باشد)',
      r.json.ok === false && r.json.error === 'invalid_credentials', JSON.stringify(r.json) + r.err.slice(0, 200));

    /* C7: تعریف مجدد آگاهانه با resurrect کار می‌کند */
    r = await call(JSON.parse(JSON.stringify(afterStale)), { action: 'users_sync', post: true, body: { users: JSON.stringify(listWith), resurrect: 'accountant' } });
    T('C7 FIX: تعریف مجدد آگاهانه (resurrect) شبح را برمی‌گرداند و سنگ‌قبر پاک می‌شود',
      r.json.ok === true && !(r.json.blocked || []).length && (JSON.parse(r.state.users || '[]')).some((u) => u.username === 'accountant') &&
      !/accountant/.test(r.state.tomb || ''), JSON.stringify(r.json) + ' tomb=' + String(r.state.tomb).slice(0, 120) + r.err.slice(0, 200));

    /* C8: سپر حذف انبوه — لیست ناقص همه را stone نمی‌کند */
    const massState = {
      'crm_users.json': JSON.stringify(USERS),
      'users.json': JSON.stringify([]),
      'sync/ptf_crm_users.json': JSON.stringify([]),
      'crm_users_tombstones.json': JSON.stringify([]),
      'tokens.json': '{}'
    };
    r = await call(JSON.parse(JSON.stringify(massState)), { action: 'users_sync', post: true, body: { users: JSON.stringify([{ username: 'admin', passhash: 'a'.repeat(64) }]) } });
    T('C8 FIX: لیست ناقص (حذف ۳ از ۴ کاربر) با سپر رد می‌شود و هیچ سنگ‌قبری نمی‌گذارد',
      r.json.ok === true && r.json.tombstoneShield === true && (r.json.deleted || []).length === 0 &&
      (JSON.parse(r.state.tomb || '[]') || []).length === 0, JSON.stringify(r.json).slice(0, 300));

    /* C9: لیست تهی (خرابی کلاینت) ⇒ خطای صریح، هیچ حذفی */
    r = await call(JSON.parse(JSON.stringify(massState)), { action: 'users_sync', post: true, body: { users: '[]' } });
    T('C9 FIX: فهرست تهی (خرابی محلی) حذف جمعی نمی‌سازد',
      r.json.ok === false && /خالی/.test(String(r.json.error || '')), JSON.stringify(r.json).slice(0, 200));
  }

  console.log('\n— tester726 (v34.39.79: USER-DELETE-GHOST-001 — حذف کامل کاربر و پایانِ پیام تکراری) —');
  console.log((fail ? '⛔ ' : '✅ ') + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})();
