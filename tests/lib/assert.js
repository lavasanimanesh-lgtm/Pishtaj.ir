/* اجراکنندهٔ کوچک تست — بدون وابستگی، با شمارش و خروج غیرصفر در شکست */
'use strict';
const results = [];
let current = null;

function test(name, fn) {
  current = { name, fails: [] };
  try {
    fn();
  } catch (e) {
    current.fails.push('EXCEPTION: ' + (e && e.message ? e.message : String(e)));
  }
  results.push(current);
  const bad = current.fails.length;
  console.log((bad ? '  ❌ ' : '  ✅ ') + name);
  if (bad) current.fails.forEach((f) => console.log('       ↳ ' + f));
  current = null;
  return bad === 0;
}

function fail(msg) {
  if (current) current.fails.push(msg);
  else throw new Error(msg);
}
function eq(actual, expected, label) {
  if (String(actual) !== String(expected)) fail((label || 'برابری') + ' — انتظار: ' + JSON.stringify(expected) + ' | واقعی: ' + JSON.stringify(actual));
}
function ok(v, label) { if (!v) fail((label || 'truthy') + ' — مقدار نادرست: ' + JSON.stringify(v)); }
function contains(hay, needle, label) {
  if (String(hay == null ? '' : hay).indexOf(needle) < 0) fail((label || 'شامل بودن') + ' — «' + needle + '» پیدا نشد');
}
function notContains(hay, needle, label) {
  if (String(hay == null ? '' : hay).indexOf(needle) >= 0) fail((label || 'نبودن') + ' — «' + needle + '» نباید باشد');
}

function summary() {
  const bad = results.filter((r) => r.fails.length).length;
  console.log('\n  ' + (results.length - bad) + '/' + results.length + ' تست موفق' + (bad ? ' — ' + bad + ' ناموفق' : ''));
  return bad;
}

module.exports = { test, eq, ok, contains, notContains, summary };
