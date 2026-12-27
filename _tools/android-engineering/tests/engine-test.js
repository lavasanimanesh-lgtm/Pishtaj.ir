#!/usr/bin/env node
'use strict';
/* تست موتور محاسبات — اعداد مرجع قفل‌شده (v1.2.0)
   اجرا: node tests/engine-test.js   (بدون وابستگی خارجی)
   هر عدد مرجع از استاندارد یا محاسبه دستی تأییدشده گرفته شده است. */

const path = require('path');
const X = require(path.join(__dirname, '../app/assets/www/engine.js')).PTFX;

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.error('FAIL', name, detail === undefined ? '' : '→ ' + detail); }
}
function near(name, actual, expected, tol) {
  const a = parseFloat(actual), okv = Math.abs(a - expected) <= tol;
  ok(name, okv, 'expected≈' + expected + ' ±' + tol + ' got ' + actual);
}
function kpi(res, label) {
  const k = (res.kpis || []).find(x => x.label === label);
  return k ? k.value : undefined;
}

/* ── ۱) اوزان و هندسه لوله ── */
const pw = X.pipeWeight({ nps: '6"', sch: '40', mat: 'cs', len: 12, qty: 1 });
near('وزن ۶" SCH40 کربن استیل = ۲۸٫۲۶ kg/m', parseFloat(kpi(pw, 'وزن هر متر')), 28.26, 0.02);
near('حجم داخلی ۶" SCH40 = ۱۸٫۶۴ لیتر بر متر', parseFloat(kpi(pw, 'حجم داخلی')), 18.64, 0.05);

/* ── ۲) ضخامت دیواره (B31.3) ── */
const wt1 = X.wallThickness({ nps: '6"', mat: 'cs', P: 10, T: 38, CA: 1.5, add: 0, E: 1, W: 1, mill: 12.5 });
near('ضخامت حداقل ۶" @ 10 bar ≈ ۰٫۶۱ mm', parseFloat(kpi(wt1, 'ضخامت حداقل')), 0.61, 0.02);
near('ضخامت مورد نیاز خرید ≈ ۲٫۴۱ mm', parseFloat(kpi(wt1, 'ضخامت مورد نیاز')), 2.41, 0.05);
ok('رده پیشنهادی برای ۶" کربن استیل = SCH 40 (رده‌های S حذف شده‌اند)', kpi(wt1, 'رده پیشنهادی') === 'SCH 40', kpi(wt1, 'رده پیشنهادی'));
const wt2 = X.wallThickness({ nps: '6"', mat: 'ss304', P: 10, T: 38, CA: 0, add: 0, E: 1, W: 1, mill: 12.5 });
ok('برای استنلس رده‌های S مجاز هستند', /SCH (5S|10S|40)/.test(String(kpi(wt2, 'رده پیشنهادی'))), kpi(wt2, 'رده پیشنهادی'));

/* ── ۳) تست هیدرواستاتیک ── */
const ht = X.hydroTest({ P: 10, ST_S: 1, nps: '6"', sch: '40', L: 100 });
near('فشار تست هیدرو = ۱٫۵ × ۱۰ = ۱۵ bar', parseFloat(kpi(ht, 'فشار تست هیدرو')), 15, 0.01);
near('حجم آب ۶" SCH40 در ۱۰۰ متر ≈ ۱٫۸۶ m³', parseFloat(kpi(ht, 'حجم آب')), 1.86, 0.02);
near('وزن آب ≈ ۱۸۶۴ kg', parseFloat(kpi(ht, 'وزن آب')), 1864, 6);
const ht2 = X.hydroTest({ P: 10, ST_S: 1.35, nps: '6"', sch: '40', L: 10 });
near('ترکیب نسبت تنش ST/S = ۱٫۳۵ → ۲۰٫۲۵ bar', parseFloat(kpi(ht2, 'فشار تست هیدرو')), 20.25, 0.05);

/* ── ۴) فشار-دما فلنج (B16.5 گروه ۱٫۱) ── */
near('Class 150 @ 38°C = ۱۹٫۶ bar', parseFloat(kpi(X.flangePT({ T: 38, cls: '150', Preq: 0 }), 'فشار مجاز در دمای طراحی')), 19.6, 0.05);
near('Class 150 @ 200°C = ۱۳٫۸ bar', parseFloat(kpi(X.flangePT({ T: 200, cls: '150', Preq: 0 }), 'فشار مجاز در دمای طراحی')), 13.8, 0.05);
near('Class 300 @ 300°C = ۳۹٫۸ bar', parseFloat(kpi(X.flangePT({ T: 300, cls: '300', Preq: 0 }), 'فشار مجاز در دمای طراحی')), 39.8, 0.05);
near('Class 600 @ 100°C = ۹۳٫۲ bar', parseFloat(kpi(X.flangePT({ T: 100, cls: '600', Preq: 0 }), 'فشار مجاز در دمای طراحی')), 93.2, 0.05);
near('درون‌یابی ۲۵۰°C → Class 600 = (۸۷٫۶+۷۹٫۶)/۲ = ۸۳٫۶ bar', parseFloat(kpi(X.flangePT({ T: 250, cls: '600', Preq: 0 }), 'فشار مجاز در دمای طراحی')), 83.6, 0.1);
ok('پیشنهاد کلاس حداقل برای ۳۵ bar @ ۳۰۰°C = Class 300',
  kpi(X.flangePT({ T: 300, cls: '150', Preq: 35 }), 'کلاس حداقل مورد نیاز') === 'Class 300',
  kpi(X.flangePT({ T: 300, cls: '150', Preq: 35 }), 'کلاس حداقل مورد نیاز'));

/* ── ۵) سرعت فرسایشی API RP 14E ── */
near('Ve با ρ=۱٫۲ → ۹۱٫۳ m/s', parseFloat(kpi(X.erosionVel({ C: 100, rho: 1.2, Q: 0 }), 'حد سرعت فرسایشی')), 91.29, 0.2);
near('Ve با ρ=۸۰۰ → ۳٫۵۴ m/s', parseFloat(kpi(X.erosionVel({ C: 100, rho: 800, Q: 0 }), 'حد سرعت فرسایشی')), 3.54, 0.02);

/* ── ۶) فاصله ساپورت و انبساط حرارتی ── */
const sp = X.supportSpan({ nps: '6"', sch: '40', mat: 'cs', rhoF: 1000, filled: 1, insT: 0, insD: 120, extra: 0, S: 100, sag: 2.5, Emod: 200000 });
const span = parseFloat(kpi(sp, 'فاصله ساپورت'));
ok('فاصله ساپورت ۶" پر از آب در بازه ۵–۶ متر', span >= 5 && span <= 6, span);
const ex = X.thermalExpansion({ L: 30, T1: 20, T2: 150, alpha: 0.012, Emod: 200000, OD: 168.3, sig: 120 });
near('انبساط آزاد ۳۰ m با ΔT=۱۳۰ ≈ ۴۶٫۸ mm', parseFloat(kpi(ex, 'انبساط آزاد')), 46.8, 0.2);
near('طول پایه لوپ ≈ ۶٫۲۸ m', parseFloat(kpi(ex, 'طول پایه لوپ')), 6.28, 0.05);

/* ── ۷) اینچ-دیا ── */
const id1 = X.inchDia({ nps: '6"', welds: 12, len: 30, price: 0 });
near('اینچ-دیا ۶" × ۱۲ جوش = ۷۲', parseFloat(kpi(id1, 'اینچ-دیا')), 72, 0.01);
const id2 = X.inchDia({ nps: '1-1/2"', welds: 10, len: 0, price: 0 });
near('اینچ-دیا ۱٫۵" × ۱۰ = ۱۵', parseFloat(kpi(id2, 'اینچ-دیا')), 15, 0.01);

/* ── ۸) بخار اشباع ── */
const st = X.steamTable({ P: 10, W: 1000 });
near('T_sat @ ۱۰ bar = ۱۷۹٫۹°C', parseFloat(kpi(st, 'دمای اشباع')), 179.9, 0.05);
near('v_g @ ۱۰ bar = ۰٫۱۹۴۱ m³/kg', parseFloat(kpi(st, 'حجم مخصوص v_g')), 0.1941, 0.001);
near('h_fg @ ۱۰ bar ≈ ۲۰۱۴ kJ/kg', parseFloat(kpi(st, 'گرمای نهان h_fg')), 2014, 2);
ok('سایز خط بخار برای ۱۰۰۰ kg/h @ ۱۰ bar تعیین می‌شود', /NPS/.test(String(kpi(st, 'سایز پیشنهادی خط'))), kpi(st, 'سایز پیشنهادی خط'));

/* ── ۹) چک خط PSV ── */
const pl = X.psvLineCheck({ Pset: 10, over: 10, W: 2000, M: 29, Z: 0.95, T: 100, nps: '2"', sch: '40', L: 30, K: 0, mu: 0.02, rough: 0.045, mode: 'outlet' });
near('افت فشار خط خروجی PSV ۲" ≈ ۳٫۵٪', parseFloat(kpi(pl, 'افت فشار خط')), 3.5, 0.3);
const pl2 = X.psvLineCheck({ Pset: 10, over: 10, W: 2000, M: 29, Z: 0.95, T: 100, nps: '2"', sch: '40', L: 30, K: 0, mu: 0.02, rough: 0.045, mode: 'inlet' });
ok('همان خط در حالت ورودی (حد ۳٪) هشدار می‌دهد', (pl2.warns || []).length > 0);

/* ── ۱۰) افت فشار با فیتینگ خودکار ── */
const dp1 = X.lineDP({ nps: '4"', sch: '40', Q: 30, L: 100, rho: 1000, mu: 1, rough: 0.045, K: 0, dZ: 0 });
const dp2 = X.lineDP({ nps: '4"', sch: '40', Q: 30, L: 100, rho: 1000, mu: 1, rough: 0.045, K: 0, dZ: 0, e90: 4, gate: 2, check: 1 });
const a1 = parseFloat(kpi(dp1, 'افت فشار کل')), a2 = parseFloat(kpi(dp2, 'افت فشار کل'));
ok('افزودن ۷ فیتینگ، افت فشار را افزایش می‌دهد', a2 > a1, a1 + ' → ' + a2);

/* ── ۱۱) اریفیس: نوع تپ اثر دارد ── */
const or1 = X.orificeFlow({ D: 100, d: 50, rho: 1000, mu: 1, dP: 200, mode: 'flow', fluid: 'liquid', tap: 'flange' });
const or2 = X.orificeFlow({ D: 100, d: 50, rho: 1000, mu: 1, dP: 200, mode: 'flow', fluid: 'liquid', tap: 'corner' });
ok('نوع تپ اریفیس روی C اثر می‌گذارد',
  Math.abs(parseFloat(kpi(or1, 'ضریب دبی C')) - parseFloat(kpi(or2, 'ضریب دبی C'))) > 0.0005,
  kpi(or1, 'ضریب دبی C') + ' vs ' + kpi(or2, 'ضریب دبی C'));

/* ── ۱۲) مبدل واحدهای جدید ── */
near('۱ kWh = ۳۶۰۰ kJ', X.convert('energy', 'kWh', 'kJ', 1), 3600, 0.01);
near('۱ bar = ۱۰٫۱۹۷ متر ستون آب', X.convert('head', 'bar', 'm', 1), 10.1972, 0.001);
near('۱ lb/ft³ = ۱۶٫۰۱۸ kg/m³', X.convert('density', 'lbft3', 'kgm3', 1), 16.01846, 0.001);
near('۱ kW = ۱٫۳۴۱ hp', X.convert('power', 'kW', 'hp', 1), 1.34102, 0.001);

console.log('\n=== engine-test: ' + pass + ' PASS / ' + fail + ' FAIL ===');
process.exit(fail ? 1 : 0);
