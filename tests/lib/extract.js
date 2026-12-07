/* استخراج توابع/بلوک‌های واقعی از فایل‌های بزرگ HTML (برای تست بدون بوت کامل صفحه) */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./crm-env');

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

/* بدنهٔ تابع را با شمارش آکولاد برمی‌گرداند (شامل خودِ اعلان) */
function extractFunction(src, name) {
  const re = new RegExp('(^|\\n)(\\s*)(window\\.)?' + name + '\\s*=\\s*function|(^|\\n)\\s*function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) throw new Error('تابع پیدا نشد: ' + name);
  const start = m.index + (m[1] ? 1 : 0);
  const braceAt = src.indexOf('{', src.indexOf('(', start));
  let depth = 0, end = -1, inStr = null, inLineComment = false, inBlock = false;
  for (let i = braceAt; i < src.length; i++) {
    const ch = src[i], nx = src[i + 1], pv = src[i - 1];
    if (inLineComment) { if (ch === '\n') inLineComment = false; continue; }
    if (inBlock) { if (ch === '*' && nx === '/') { inBlock = false; i++; } continue; }
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && nx === '/') { inLineComment = true; i++; continue; }
    if (ch === '/' && nx === '*') { inBlock = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) throw new Error('پایان تابع پیدا نشد: ' + name);
  return src.slice(start, end);
}

/* بدنهٔ یک شاخهٔ if/else if را با شمارش آکولاد برمی‌گرداند */
function extractBranch(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) throw new Error('شاخه پیدا نشد: ' + marker);
  const braceAt = src.indexOf('{', at);
  let depth = 0, end = -1, inStr = null;
  for (let i = braceAt; i < src.length; i++) {
    const ch = src[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end < 0) throw new Error('پایان شاخه پیدا نشد: ' + marker);
  return src.slice(braceAt + 1, end);
}

module.exports = { read, extractFunction, extractBranch };
