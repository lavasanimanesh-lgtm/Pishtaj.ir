/* =====================================================================
   PTF Engineering Engine — نسخه اپلیکیشن اندروید (v1.2.0)
   توسعه‌یافته از موتور ابزارهای مهندسی pishtaj.ir
   مراجع: IEC 60534-2-1، API 520/526، ASME B31.3، B16.5، B18.2.2،
           ASME B36.10M/B36.19M، ISO 5167-2، Colebrook-White، ASME PCC-1
   همه محاسبات سمت کلاینت و کاملاً آفلاین انجام می‌شود.
   ===================================================================== */
(function (global) {
  'use strict';

  var GRAV = 9.80665;

  /* ==================== جداول مرجع ==================== */

  // ASME B36.10M / B36.19M — قطر خارجی (mm) و ضخامت دیواره (mm) بر اساس NPS و Schedule
  var PIPE_DATA = [
    { nps: '1/2"', dn: 15, od: 21.34, sch: { '5S': 1.65, '10S': 2.11, 'STD': 2.77, '40': 2.77, 'XS': 3.73, '80': 3.73, '160': 4.78, 'XXS': 7.47 } },
    { nps: '3/4"', dn: 20, od: 26.67, sch: { '5S': 1.65, '10S': 2.11, 'STD': 2.87, '40': 2.87, 'XS': 3.91, '80': 3.91, '160': 5.56, 'XXS': 7.82 } },
    { nps: '1"', dn: 25, od: 33.40, sch: { '5S': 1.65, '10S': 2.77, 'STD': 3.38, '40': 3.38, 'XS': 4.55, '80': 4.55, '160': 6.35, 'XXS': 9.09 } },
    { nps: '1-1/4"', dn: 32, od: 42.16, sch: { '5S': 1.65, '10S': 2.77, 'STD': 3.56, '40': 3.56, 'XS': 4.85, '80': 4.85, '160': 6.35, 'XXS': 9.70 } },
    { nps: '1-1/2"', dn: 40, od: 48.26, sch: { '5S': 1.65, '10S': 2.77, 'STD': 3.68, '40': 3.68, 'XS': 5.08, '80': 5.08, '160': 7.14, 'XXS': 10.15 } },
    { nps: '2"', dn: 50, od: 60.33, sch: { '5S': 1.65, '10S': 2.77, 'STD': 3.91, '40': 3.91, 'XS': 5.54, '80': 5.54, '160': 8.74, 'XXS': 11.07 } },
    { nps: '2-1/2"', dn: 65, od: 73.03, sch: { '5S': 2.11, '10S': 3.05, 'STD': 5.16, '40': 5.16, 'XS': 7.01, '80': 7.01, '160': 9.53, 'XXS': 14.02 } },
    { nps: '3"', dn: 80, od: 88.90, sch: { '5S': 2.11, '10S': 3.05, 'STD': 5.49, '40': 5.49, 'XS': 7.62, '80': 7.62, '160': 11.13, 'XXS': 15.24 } },
    { nps: '4"', dn: 100, od: 114.30, sch: { '5S': 2.11, '10S': 3.05, 'STD': 6.02, '40': 6.02, 'XS': 8.56, '80': 8.56, '120': 11.13, '160': 13.49, 'XXS': 17.12 } },
    { nps: '6"', dn: 150, od: 168.28, sch: { '5S': 2.77, '10S': 3.40, 'STD': 7.11, '40': 7.11, 'XS': 10.97, '80': 10.97, '120': 14.27, '160': 18.26, 'XXS': 21.95 } },
    { nps: '8"', dn: 200, od: 219.08, sch: { '5S': 2.77, '10S': 3.76, '20': 6.35, '30': 7.04, 'STD': 8.18, '40': 8.18, '60': 10.31, 'XS': 12.70, '80': 12.70, '100': 15.09, '120': 18.26, '140': 20.62, '160': 23.01, 'XXS': 22.23 } },
    { nps: '10"', dn: 250, od: 273.05, sch: { '5S': 3.40, '10S': 4.19, '20': 6.35, '30': 7.80, 'STD': 9.27, '40': 9.27, '60': 12.70, 'XS': 12.70, '80': 15.09, '100': 18.26, '120': 21.44, '140': 25.40, '160': 28.58, 'XXS': 25.40 } },
    { nps: '12"', dn: 300, od: 323.85, sch: { '5S': 3.96, '10S': 4.57, '20': 6.35, '30': 8.38, 'STD': 9.53, '40': 10.31, '60': 14.27, 'XS': 12.70, '80': 17.48, '100': 21.44, '120': 25.40, '140': 28.58, '160': 33.32, 'XXS': 25.40 } },
    { nps: '14"', dn: 350, od: 355.60, sch: { '10': 6.35, '20': 7.92, '30': 9.53, 'STD': 9.53, '40': 11.13, '60': 15.09, 'XS': 12.70, '80': 19.05, '100': 23.83, '120': 27.79, '140': 31.75, '160': 35.71 } },
    { nps: '16"', dn: 400, od: 406.40, sch: { '10': 6.35, '20': 7.92, '30': 9.53, 'STD': 9.53, '40': 12.70, '60': 16.66, 'XS': 12.70, '80': 21.44, '100': 26.19, '120': 30.96, '140': 36.53, '160': 40.49 } },
    { nps: '18"', dn: 450, od: 457.20, sch: { '10': 6.35, '20': 7.92, 'STD': 9.53, '30': 11.13, 'XS': 12.70, '40': 14.27, '60': 19.05, '80': 23.83, '100': 29.36, '120': 34.93, '140': 39.67, '160': 45.24 } },
    { nps: '20"', dn: 500, od: 508.00, sch: { '10': 6.35, '20': 9.53, 'STD': 9.53, '30': 12.70, 'XS': 12.70, '40': 15.09, '60': 20.62, '80': 26.19, '100': 32.54, '120': 38.10, '140': 44.45, '160': 50.01 } },
    { nps: '24"', dn: 600, od: 609.60, sch: { '10': 6.35, '20': 9.53, 'STD': 9.53, 'XS': 12.70, '30': 14.27, '40': 17.48, '60': 24.61, '80': 30.96, '100': 38.89, '120': 46.02, '140': 52.37, '160': 59.54 } },
    { nps: '30"', dn: 750, od: 762.00, sch: { '10': 7.92, 'STD': 9.53, '20': 12.70, 'XS': 12.70, '30': 15.88 } },
    { nps: '36"', dn: 900, od: 914.40, sch: { '10': 7.92, 'STD': 9.53, '20': 12.70, 'XS': 12.70, '30': 15.88, '40': 19.05 } }
  ];

  // وزن تقریبی فلنج WN (kg) — ASME B16.5
  var FLANGE_WN = {
    '0.5': { '150': 0.9, '300': 1.4, '600': 1.8, '900': 3.2, '1500': 3.2 },
    '0.75': { '150': 1.1, '300': 2.1, '600': 2.6, '900': 4.1, '1500': 4.1 },
    '1': { '150': 1.6, '300': 2.8, '600': 3.5, '900': 5.5, '1500': 5.5 },
    '1.5': { '150': 2.7, '300': 4.8, '600': 5.8, '900': 9.5, '1500': 9.5 },
    '2': { '150': 4.1, '300': 6.4, '600': 8.2, '900': 17.2, '1500': 17.2 },
    '3': { '150': 7.5, '300': 12.5, '600': 16.3, '900': 24.5, '1500': 35.4 },
    '4': { '150': 11.8, '300': 19.5, '600': 30.8, '900': 42.2, '1500': 58.5 },
    '6': { '150': 18.6, '300': 35.8, '600': 62.6, '900': 88.5, '1500': 132.0 },
    '8': { '150': 29.5, '300': 55.8, '600': 99.8, '900': 148.0, '1500': 225.0 },
    '10': { '150': 41.3, '300': 82.5, '600': 162.0, '900': 228.0, '1500': 368.0 },
    '12': { '150': 62.6, '300': 121.0, '600': 215.0, '900': 325.0, '1500': 548.0 },
    '14': { '150': 82.0, '300': 164.0, '600': 268.0, '900': 395.0, '1500': 690.0 },
    '16': { '150': 104.0, '300': 212.0, '600': 365.0, '900': 495.0, '1500': 910.0 },
    '18': { '150': 125.0, '300': 268.0, '600': 455.0, '900': 650.0, '1500': 1180.0 },
    '20': { '150': 156.0, '300': 332.0, '600': 575.0, '900': 830.0, '1500': 1490.0 },
    '24': { '150': 224.0, '300': 495.0, '600': 835.0, '900': 1320.0, '1500': 2280.0 }
  };

  // استادبولت و مهره سنگین — ASME B18.2.2 / A193-A194
  var BOLT_SPECS = {
    '1/2': { dMm: 12.70, as: 91.5, th: '1/2"-13 UNC', af: '7/8" (22.2 mm)' },
    '5/8': { dMm: 15.88, as: 145.8, th: '5/8"-11 UNC', af: '1-1/16" (27.0 mm)' },
    '3/4': { dMm: 19.05, as: 215.5, th: '3/4"-10 UNC', af: '1-1/4" (31.8 mm)' },
    '7/8': { dMm: 22.23, as: 298.1, th: '7/8"-9 UNC', af: '1-7/16" (36.5 mm)' },
    '1': { dMm: 25.40, as: 390.8, th: '1"-8 UNC', af: '1-5/8" (41.3 mm)' },
    '1-1/8': { dMm: 28.58, as: 510.0, th: '1-1/8"-8 UN', af: '1-13/16" (46.0 mm)' },
    '1-1/4': { dMm: 31.75, as: 645.0, th: '1-1/4"-8 UN', af: '2" (50.8 mm)' },
    '1-3/8': { dMm: 34.93, as: 795.0, th: '1-3/8"-8 UN', af: '2-3/16" (55.6 mm)' },
    '1-1/2': { dMm: 38.10, as: 962.0, th: '1-1/2"-8 UN', af: '2-3/8" (60.3 mm)' },
    '1-5/8': { dMm: 41.28, as: 1148.0, th: '1-5/8"-8 UN', af: '2-9/16" (65.1 mm)' },
    '1-3/4': { dMm: 44.45, as: 1342.0, th: '1-3/4"-8 UN', af: '2-3/4" (69.9 mm)' },
    '1-7/8': { dMm: 47.63, as: 1555.0, th: '1-7/8"-8 UN', af: '2-15/16" (74.6 mm)' },
    '2': { dMm: 50.80, as: 1787.0, th: '2"-8 UN', af: '3-1/8" (79.4 mm)' },
    '2-1/4': { dMm: 57.15, as: 2297.0, th: '2-1/4"-8 UN', af: '3-1/2" (88.9 mm)' },
    '2-1/2': { dMm: 63.50, as: 2865.0, th: '2-1/2"-8 UN', af: '3-7/8" (98.4 mm)' },
    '2-3/4': { dMm: 69.85, as: 3503.0, th: '2-3/4"-8 UN', af: '4-1/4" (108.0 mm)' },
    '3': { dMm: 76.20, as: 4200.0, th: '3"-8 UN', af: '4-5/8" (117.5 mm)' },
    '3-1/2': { dMm: 88.90, as: 5780.0, th: '3-1/2"-8 UN', af: '5-3/8" (136.5 mm)' }
  };

  // تعداد/قطر/طول استادبولت و شماره رینگ — ASME B16.5
  // [تعداد, قطر, طول RF (mm), طول RTJ (mm), رینگ RTJ]
  var B165 = {
    '0.5': { '150': [4, '1/2', 60, 0, '—'], '300': [4, '1/2', 65, 75, 'R11'], '600': [4, '1/2', 80, 80, 'R11'], '900': [4, '3/4', 105, 105, 'R12'], '1500': [4, '3/4', 110, 110, 'R12'] },
    '0.75': { '150': [4, '1/2', 65, 0, '—'], '300': [4, '5/8', 75, 90, 'R13'], '600': [4, '5/8', 90, 90, 'R13'], '900': [4, '3/4', 115, 115, 'R14'], '1500': [4, '3/4', 115, 115, 'R14'] },
    '1': { '150': [4, '1/2', 65, 80, 'R15'], '300': [4, '5/8', 80, 90, 'R16'], '600': [4, '5/8', 90, 90, 'R16'], '900': [4, '7/8', 125, 125, 'R16'], '1500': [4, '7/8', 125, 125, 'R16'] },
    '1.5': { '150': [4, '1/2', 70, 85, 'R19'], '300': [4, '3/4', 90, 105, 'R20'], '600': [4, '3/4', 105, 105, 'R20'], '900': [4, '1', 140, 140, 'R20'], '1500': [4, '1', 140, 140, 'R20'] },
    '2': { '150': [4, '5/8', 85, 95, 'R22'], '300': [8, '5/8', 90, 105, 'R23'], '600': [8, '5/8', 105, 110, 'R23'], '900': [8, '7/8', 145, 145, 'R24'], '1500': [8, '7/8', 145, 145, 'R24'] },
    '3': { '150': [4, '5/8', 90, 105, 'R29'], '300': [8, '3/4', 110, 125, 'R31'], '600': [8, '3/4', 125, 130, 'R31'], '900': [8, '7/8', 145, 150, 'R31'], '1500': [8, '1-1/8', 180, 180, 'R35'] },
    '4': { '150': [8, '5/8', 90, 105, 'R36'], '300': [8, '3/4', 115, 130, 'R37'], '600': [8, '7/8', 145, 150, 'R37'], '900': [8, '1-1/8', 170, 175, 'R37'], '1500': [8, '1-1/4', 195, 200, 'R39'] },
    '6': { '150': [8, '3/4', 100, 115, 'R43'], '300': [12, '3/4', 125, 140, 'R45'], '600': [12, '1', 170, 175, 'R45'], '900': [12, '1-1/8', 195, 200, 'R45'], '1500': [12, '1-3/8', 260, 265, 'R46'] },
    '8': { '150': [8, '3/4', 110, 120, 'R48'], '300': [12, '7/8', 140, 155, 'R49'], '600': [12, '1-1/8', 195, 200, 'R49'], '900': [12, '1-3/8', 220, 225, 'R49'], '1500': [12, '1-5/8', 290, 300, 'R50'] },
    '10': { '150': [12, '7/8', 120, 135, 'R52'], '300': [16, '1', 160, 175, 'R53'], '600': [16, '1-1/4', 215, 220, 'R53'], '900': [16, '1-3/8', 235, 240, 'R53'], '1500': [12, '1-7/8', 335, 345, 'R54'] },
    '12': { '150': [12, '7/8', 120, 135, 'R56'], '300': [16, '1-1/8', 170, 185, 'R57'], '600': [20, '1-1/4', 220, 225, 'R57'], '900': [20, '1-3/8', 255, 260, 'R57'], '1500': [16, '2', 375, 390, 'R58'] },
    '14': { '150': [12, '1', 135, 150, 'R59'], '300': [20, '1-1/8', 180, 195, 'R61'], '600': [20, '1-3/8', 235, 240, 'R61'], '900': [20, '1-1/2', 275, 285, 'R62'], '1500': [16, '2-1/4', 405, 425, 'R63'] },
    '16': { '150': [16, '1', 135, 150, 'R64'], '300': [20, '1-1/4', 190, 205, 'R65'], '600': [20, '1-1/2', 255, 260, 'R65'], '900': [20, '1-5/8', 285, 295, 'R66'], '1500': [16, '2-1/2', 445, 470, 'R67'] },
    '18': { '150': [16, '1-1/8', 150, 165, 'R68'], '300': [24, '1-1/4', 195, 210, 'R69'], '600': [20, '1-5/8', 275, 280, 'R69'], '900': [20, '1-7/8', 325, 340, 'R70'], '1500': [16, '2-3/4', 495, 525, 'R71'] },
    '20': { '150': [20, '1-1/8', 160, 175, 'R73'], '300': [24, '1-1/4', 205, 225, 'R73'], '600': [24, '1-5/8', 290, 300, 'R73'], '900': [20, '2', 350, 365, 'R75'], '1500': [16, '3', 540, 570, 'R76'] },
    '24': { '150': [20, '1-1/4', 175, 190, 'R77'], '300': [24, '1-1/2', 230, 255, 'R77'], '600': [24, '1-7/8', 330, 340, 'R78'], '900': [20, '2-1/2', 435, 455, 'R79'], '1500': [16, '3-1/2', 615, 655, 'R80'] }
  };

  // اریفیس‌های استاندارد API 526 (in²)
  var API526 = [['D', 0.110], ['E', 0.196], ['F', 0.307], ['G', 0.503], ['H', 0.785], ['J', 1.287],
    ['K', 1.838], ['L', 2.853], ['M', 3.60], ['N', 4.34], ['P', 6.38], ['Q', 11.05], ['R', 16.0], ['T', 26.0]];

  // Cv تقریبی ولوهای کنترلی گلوب (تریم فول)
  var VALVE_CV = [['1/2"', 4.6], ['3/4"', 7.5], ['1"', 12], ['1-1/2"', 25], ['2"', 45], ['3"', 100],
    ['4"', 175], ['6"', 400], ['8"', 700], ['10"', 1100], ['12"', 1600]];

  // تلورانس/تنش مجاز مواد لوله (MPa) بر اساس دما — ASME B31.3 (ساده‌شده)
  var ALLOW_S = {
    cs: { 38: 138, 100: 138, 200: 130, 300: 117, 350: 110, 400: 93, 450: 70 },
    ss304: { 38: 138, 100: 130, 200: 120, 300: 107, 400: 100, 450: 95 },
    ss316: { 38: 138, 100: 128, 200: 118, 300: 107, 400: 100, 450: 95 },
    alloy: { 38: 138, 100: 138, 200: 136, 300: 132, 400: 122, 450: 110 }
  };
  var MATS = [
    { id: 'cs', name: 'کربن استیل (A106 Gr.B)', rho: 7.85, allow: 'cs' },
    { id: 'ss304', name: 'استنلس 304 (A312 TP304)', rho: 7.93, allow: 'ss304' },
    { id: 'ss316', name: 'استنلس 316 (A312 TP316)', rho: 7.98, allow: 'ss316' },
    { id: 'alloy', name: 'آلیاژی (A335 P11/P22)', rho: 7.85, allow: 'alloy' },
    { id: 'duplex', name: 'دوپلکس (S31803)', rho: 7.80, allow: 'ss316' }
  ];

  // گریدهای پیچ و مهره — تنش اثباتی (MPa)
  var GRADES = [
    { id: 'B7', name: 'ASTM A193 B7 / A194 2H', proof: 724, tip: 'استاندارد سرویس دما بالا' },
    { id: 'B7M', name: 'ASTM A193 B7M (سخت‌شده)', proof: 690, tip: 'مقاوم به H2S / NACE' },
    { id: 'B8', name: 'ASTM A193 B8 (304)', proof: 172, tip: 'استنلس کم‌استحکام' },
    { id: 'B8M', name: 'ASTM A193 B8M (316)', proof: 172, tip: 'استنلس 316' },
    { id: 'B16', name: 'ASTM A193 B16 (Cr-Mo-V)', proof: 724, tip: 'دماهای بالاتر از 450°C' },
    { id: 'L7', name: 'ASTM A320 L7 (سرویس سرد)', proof: 724, tip: 'کارکرد تا −101°C' }
  ];

  var K_FACTORS = [
    { id: 'dry', name: 'خشک / بدون روان‌کار', k: 0.20 },
    { id: 'oil', name: 'روغن‌کاری معمولی', k: 0.18 },
    { id: 'mos2', name: 'گریس MoS2 (مولیبدن)', k: 0.12 },
    { id: 'ptfe', name: 'پوشش PTFE / Xylan', k: 0.15 },
    { id: 'nickel', name: 'گریس نیکل (سرویس داغ)', k: 0.14 }
  ];

  var API526_T = API526;

  /* ==================== توابع کمکی ==================== */

  function num(v, d) { var n = parseFloat(String(v).replace(/[,\s]/g, '')); return isFinite(n) ? n : (d || 0); }
  function r(x, d) { if (!isFinite(x)) return '—'; var p = Math.pow(10, d == null ? 2 : d); return Math.round(x * p) / p; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  function pipeRow(nps) {
    for (var i = 0; i < PIPE_DATA.length; i++) if (PIPE_DATA[i].nps === nps) return PIPE_DATA[i];
    return PIPE_DATA[9];
  }
  function pipeKgM(od, wt, rho) { return 0.0246615 * (od - wt) * wt * ((rho || 7.85) / 7.85); }
  // انتخاب رده با اطلاع‌رسانی در صورت نبودن رده برای آن سایز
  function resolveSch(row, sch) {
    if (sch && row.sch[sch] != null) return { key: sch, wt: row.sch[sch], fellBack: false };
    var pref = ['40', 'STD', '80', 'XS', '160', '10S', '5S', '20', '60', '100', '120', '140', '30'];
    for (var i = 0; i < pref.length; i++) {
      if (row.sch[pref[i]] != null) return { key: pref[i], wt: row.sch[pref[i]], fellBack: true };
    }
    var k = Object.keys(row.sch)[0];
    return { key: k, wt: row.sch[k], fellBack: true };
  }

  function matById(id) { for (var i = 0; i < MATS.length; i++) if (MATS[i].id === id) return MATS[i]; return MATS[0]; }

  // C برای جریان بحرانی گاز در API 520
  function gasC(k) {
    k = k || 1.3;
    return 520 * Math.sqrt(k * Math.pow(2 / (k + 1), (k + 1) / (k - 1)));
  }
  // ضریب انبساط یخ‌زده (choked) — نسبت فشار بحرانی
  function criticalRatio(k) { k = k || 1.3; return Math.pow(2 / (k + 1), k / (k - 1)); }

  // حل معادله کولبروک-وایت برای ضریب اصطکاک
  function darcyF(Re, relRough) {
    if (Re <= 0) return 0;
    if (Re < 2300) return 64 / Re;
    var f = 0.02;
    for (var i = 0; i < 40; i++) {
      var nf = Math.pow(-2 * Math.log10(relRough / 3.7 + 2.51 / (Re * Math.sqrt(f))), -2);
      if (!isFinite(nf) || nf <= 0) break;
      if (Math.abs(nf - f) < 1e-9) { f = nf; break; }
      f = nf;
    }
    return f;
  }

  function selectValve(cvReq) {
    for (var i = 0; i < VALVE_CV.length; i++) {
      if (VALVE_CV[i][1] >= cvReq * 1.25) {
        return { size: VALVE_CV[i][0], cvRated: VALVE_CV[i][1], open: cvReq / VALVE_CV[i][1] * 100 };
      }
    }
    return { size: 'بزرگ‌تر از 12" — چند ولو موازی یا تریم خاص', cvRated: null, open: null };
  }

  /* ==================== ۱. سایزینگ ولو کنترل (Cv/Kv) ==================== */
  // موتور توسعه‌یافته: مایع با محدودیت دبی بحرانی (choked/cavitation) طبق IEC 60534-2-1،
  // گاز و بخار با ضریب انبساط Y و نسبت فشار بحرانی Fγ·xT (بهبود نسبت به فرم ساده وب‌سایت)
  function cvSizing(v) {
    var fluid = v.fluid || 'liquid';
    var P1 = num(v.P1), P2 = num(v.P2), T = num(v.T, 20) + 273.15;
    var dP = P1 - P2;
    var warns = [], notes = [], out = { warns: warns, notes: notes };
    if (!(P1 > 0) || !(P2 >= 0) || dP <= 0) {
      out.err = 'فشار ورودی باید بزرگ‌تر از فشار خروجی باشد.';
      return out;
    }
    var cv = 0, kv = 0, choked = false, extra = {};

    if (fluid === 'liquid') {
      var SG = num(v.SG, 1) || 1, Pv = num(v.Pv, 0.023), Pc = num(v.Pc, 220.6);
      var FL = num(v.FL, 0.9) || 0.9;
      var FF = 0.96 - 0.28 * Math.sqrt(clamp(Pv / Pc, 0, 1));
      var dPallow = FL * FL * Math.max(0.01, P1 - FF * Pv);
      choked = dP > dPallow;
      var dPuse = Math.min(dP, dPallow);
      cv = num(v.Q) * Math.sqrt(SG / dPuse) / 0.865;
      extra = { dPallow: dPallow, FF: FF, sigma: (P1 - Pv) / dP, dPuse: dPuse };
      if (choked) {
        warns.push('دبی بحرانی (Choked): افت فشار درخواستی از حد مجاز ' + r(dPallow, 2) + ' بار بیشتر است — کاویتاسیون/فلشینگ رخ می‌دهد. Cv بر اساس افت فشار مجاز محاسبه شد.');
      } else if (dP > 0.85 * dPallow) {
        warns.push('افت فشار نزدیک محدوده کاویتاسیون است (σ = ' + r((P1 - Pv) / dP, 2) + '). تریم ضد کاویتاسیون بررسی شود.');
      }
      if (num(v.visc) > 100) notes.push('ویسکوزیته بالای 100 cSt: ضریب تصحیح ویسکوزیته Fv باید توسط سازنده اعمال شود.');
      if (dP > 0.7 * P1) warns.push('افت فشار بیش از ۷۰٪ فشار ورودی — نویز و سایش تریم را بررسی کنید.');
    } else if (fluid === 'gas') {
      var SGg = num(v.SG, 1) || 1, Z = num(v.Z, 1) || 1, k = num(v.k, 1.3) || 1.3;
      var xT = num(v.xT, 0.7) || 0.7, Fg = k / 1.4;
      var x = dP / P1, xCh = Fg * xT;
      choked = x >= xCh;
      var xu = Math.min(x, xCh);
      var Y = clamp(1 - xu / (3 * Fg * xT), 2 / 3, 1);
      cv = num(v.Q) / (416.4 * P1 * Y) * Math.sqrt(SGg * T * Z / xu);
      extra = { x: x, xChoked: xCh, Y: Y, Fg: Fg };
      if (choked) warns.push('جریان خفه (Choked flow): x = ' + r(x, 3) + ' ≥ حد بحرانی ' + r(xCh, 3) + ' — Cv با دبی بحرانی محاسبه شد. نویز و سایش صندلی را بررسی کنید.');
      notes.push('سایزینگ گاز با فرم IEC 60534-2-1 (ضریب انبساط Y و نسبت فشار بحرانی) — دقیق‌تر از فرم ساده وب‌سایت.');
    } else {
      var M = num(v.M, 18) || 18, Z2 = num(v.Z, 1) || 1, k2 = num(v.k, 1.3) || 1.3;
      var xT2 = num(v.xT, 0.7) || 0.7, Fg2 = k2 / 1.4;
      var x2 = dP / P1, xCh2 = Fg2 * xT2;
      choked = x2 >= xCh2;
      var xu2 = Math.min(x2, xCh2);
      var Y2 = clamp(1 - xu2 / (3 * Fg2 * xT2), 2 / 3, 1);
      cv = num(v.W) / (100 * P1 * Y2) * Math.sqrt(T * Z2 / (M * xu2));
      extra = { x: x2, xChoked: xCh2, Y: Y2 };
      if (choked) warns.push('جریان خفه بخار (x = ' + r(x2, 3) + ' ≥ ' + r(xCh2, 3) + ') — با دبی بحرانی محاسبه شد.');
      notes.push('برای بخار اشباع، مولکولار وی٘ت (M = 18) و k ≈ 1.3 در نظر گرفته می‌شود.');
    }

    if (!(cv > 0) || !isFinite(cv)) { out.err = 'ورودی‌ها کامل نیست. دبی و فشارها را وارد کنید.'; return out; }
    var pick = selectValve(cv);
    var openPct = pick.open;
    if (openPct != null) {
      if (openPct < 20) warns.push('ولو در بازشدگی ' + r(openPct, 0) + '٪ کار می‌کند (کمتر از ۲۰٪) — کنترل ناپایدار. تریم کاهش‌یافته (Reduced Trim) یا سایز کوچک‌تر پیشنهاد می‌شود.');
      else if (openPct > 90) warns.push('بازشدگی ' + r(openPct, 0) + '٪ — ذخیره کنترلی کافی برای شرایط حداکثر وجود ندارد.');
      else notes.push('بازشدگی طراحی ' + r(openPct, 0) + '٪ در محدوده مطلوب ۲۰–۸۰٪ است.');
    }

    var kpis = [
      { label: 'Cv مورد نیاز', value: r(cv, 1), tone: 'primary' },
      { label: 'Kv معادل', value: r(cv * 0.865, 1) },
      { label: 'سایز پیشنهادی ولو', value: pick.size, tone: 'ok' },
      { label: 'بازشدگی طراحی', value: openPct != null ? r(openPct, 0) + '٪' : '—', tone: openPct != null && openPct >= 20 && openPct <= 80 ? 'ok' : 'warn' }
    ];
    if (fluid === 'liquid') {
      kpis.push({ label: 'ΔP مجاز (کاویتاسیون)', value: r(extra.dPallow, 2), unit: 'bar', tone: choked ? 'bad' : 'ok' });
      kpis.push({ label: 'σ (شاخص کاویتاسیون)', value: r(extra.sigma, 2) });
    } else {
      kpis.push({ label: 'x = ΔP/P1', value: r(extra.x, 3), tone: choked ? 'bad' : 'ok' });
      kpis.push({ label: 'ضریب انبساط Y', value: r(extra.Y, 3) });
    }
    kpis.push({ label: 'افت فشار', value: r(dP, 2), unit: 'bar' });

    out.cv = cv; out.kv = cv * 0.865; out.pick = pick; out.choked = choked;
    out.kpis = kpis;
    out.table = {
      head: ['سایز ولو', 'Cv اسمی', 'بازشدگی در دبی طراحی'],
      rows: VALVE_CV.map(function (row) {
        return [row[0], String(row[1]), row[1] >= cv ? r(cv / row[1] * 100, 0) + '٪' : 'بیش از ظرفیت'];
      }),
      highlight: function (row) { return pick.size === row[0]; }
    };
    notes.push('مرجع: IEC 60534-2-1 — انتخاب نهایی تریم و اکچویتور توسط سازنده تأیید شود.');
    return out;
  }

  /* ==================== ۲. سرعت خط و ولو آن/آف ==================== */
  function lineVelocity(v) {
    var fluid = v.fluid || 'liquid';
    var Q = num(v.Q);                      // m3/h
    var row = pipeRow(v.nps);
    var rs = resolveSch(row, v.sch);
    var sch = rs.key, wt = rs.wt;
    var id = v.manualId && num(v.manualId) > 0 ? num(v.manualId) : row.od - 2 * wt; // mm
    var A = Math.PI * Math.pow(id / 2000, 2);
    var vv = (Q / 3600) / A;
    var limits = { liquid: [1, 3.5], gas: [10, 30], steam: [15, 40], slurry: [1, 2.5] };
    var lim = limits[fluid] || limits.liquid;
    var warns = [], notes = [];
    var tone = vv <= lim[0] ? 'warn' : (vv <= lim[1] ? 'ok' : 'bad');
    if (vv > lim[1]) warns.push('سرعت ' + r(vv, 2) + ' m/s از حد مجاز ' + lim[1] + ' m/s بیشتر است — سایز بزرگ‌تر خط یا بررسی افت فشار لازم است.');
    else if (vv < lim[0]) warns.push('سرعت پایین (کمتر از ' + lim[0] + ' m/s) — احتمال رسوب/ته‌نشینی و کنترل ضعیف.');

    // پیشنهاد حداقل سایز مناسب
    var suggest = null;
    for (var i = 0; i < PIPE_DATA.length; i++) {
      var rr = PIPE_DATA[i];
      var w2 = rr.sch['40'] != null ? rr.sch['40'] : rr.sch['STD'];
      var id2 = rr.od - 2 * w2;
      var v2 = (Q / 3600) / (Math.PI * Math.pow(id2 / 2000, 2));
      if (v2 <= lim[1] && v2 >= lim[0]) { suggest = { nps: rr.nps, dn: rr.dn, v: v2 }; break; }
    }
    if (suggest && suggest.nps !== row.nps) notes.push('نزدیک‌ترین سایز با سرعت در محدوده مجاز: NPS ' + suggest.nps + ' (DN' + suggest.dn + ') با سرعت ' + r(suggest.v, 2) + ' m/s.');

    var qty = num(v.qty, 1) || 1;
    return {
      warns: warns, notes: notes,
      kpis: [
        { label: 'سرعت جریان', value: r(vv, 2), unit: 'm/s', tone: tone },
        { label: 'قطر داخلی', value: r(id, 2), unit: 'mm' },
        { label: 'سطح مقطع', value: r(A * 1e6, 0), unit: 'mm²' },
        { label: 'رینولدز تقریبی', value: fluid === 'liquid' ? r(Math.max(0, vv * (id / 1000) / 1e-6), 0) : '—' },
        { label: 'محدوده مجاز', value: lim[0] + ' – ' + lim[1], unit: 'm/s', tone: 'ok' },
        { label: 'تعداد ولو', value: String(qty) }
      ],
      notes: notes.concat(['راهنمای سرعت: مایع ۱–۳٫۵، گاز ۱۰–۳۰، بخار ۱۵–۴۰، دوغاب ۱–۲٫۵ متر بر ثانیه.'])
    };
  }

  /* ==================== ۳. سایزینگ PRV (API 520/526) ==================== */
  function prvSizing(v) {
    var service = v.service || 'gas';   // gas | steam | liquid
    var Pset = num(v.Pset);             // barg
    var over = num(v.over, 10);
    var Pback = num(v.Pback, 0);        // barg
    var P1 = Pset * (1 + over / 100) + 1.01325;   // bara
    var P2 = Pback + 1.01325;                     // bara
    var k = num(v.k, service === 'steam' ? 1.3 : 1.4) || 1.3;
    var Kd = num(v.Kd, 0.975) || 0.975;
    var Kc = num(v.Kc, 1) || 1;
    var Kb = num(v.Kb, 1) || 1;
    var T = num(v.T, 60) + 273.15;
    var Z = num(v.Z, 1) || 1;
    var M = num(v.M, service === 'steam' ? 18 : 29) || 29;
    var warns = [], notes = [], A_mm2 = 0, mode = '';

    if (!(P1 > 0) || !(Pset > 0)) return { err: 'فشار تنظیم (Set Pressure) را وارد کنید.', warns: [], notes: [] };

    if (service === 'liquid') {
      var Ql = num(v.Ql);            // L/min
      var SG = num(v.SG, 1) || 1;
      var dP = Math.max(0.01, P1 - P2);
      var Kw = num(v.Kw, 1) || 1, Kv = num(v.Kv, 1) || 1;
      A_mm2 = 1.1785 * Ql * Math.sqrt(SG / dP) / (Kd * Kw * Kc * Kv);
      mode = 'مایع (API 520 Part I)';
      notes.push('فرمول مایع: A = 1.178 × Q(L/min) × √(G/ΔP) / (Kd·Kw·Kc·Kv) — ΔP بر حسب بار.');
    } else {
      var W = num(v.W);              // kg/h
      var C = gasC(k);
      var ratio = P2 / P1, crit = criticalRatio(k);
      var isCrit = ratio <= crit;
      A_mm2 = 13160 * W / (C * Kd * Kb * Kc * P1 * 100) * Math.sqrt(T * Z / M);
      mode = isCrit ? 'جریان بحرانی (Critical)' : 'جریان زیربحرانی (Subcritical)';
      if (!isCrit) {
        Kb = 0.85 * Kb;
        A_mm2 = 13160 * W / (C * Kd * Kb * Kc * P1 * 100) * Math.sqrt(T * Z / M);
        warns.push('نسبت فشار پشت ' + r(ratio, 3) + ' بالاتر از حد بحرانی ' + r(crit, 3) + ' است؛ ضریب تصحیح پشت‌فشار Kb = 0.85 فرض شد — مقدار دقیق از منحنی سازنده گرفته شود.');
      }
      notes.push('C (ضریب گاز) برای k = ' + k + ' برابر ' + r(C, 1) + ' محاسبه شد؛ A = 13160·W/(C·Kd·P1·Kb·Kc)·√(T·Z/M).');
      if (service === 'steam') notes.push('برای بخار از M = 18 و k ≈ 1.3 استفاده کنید (مقادیر پیش‌فرض).');
    }

    var A_in2 = A_mm2 / 645.16;
    var pick = null;
    for (var i = 0; i < API526.length; i++) if (API526[i][1] >= A_in2) { pick = API526[i]; break; }
    if (!pick) warns.push('مساحت لازم از بزرگ‌ترین اوریفیس API 526 (T) بیشتر است — چند ولو موازی یا PILOT/خارج از استاندارد لازم است.');
    if (Kd >= 1) warns.push('Kd برای شیرهای اطمینان معمولی ۰٫۹۷۵ و برای Pilot ۰٫۹۷۰ است.');
    warns.push('محاسبه نهایی، مدل و اوریفیس الزاماً توسط سازنده PRV تأیید شود (اثر لزجت، بک‌پرشر، دمای طراحی).');

    return {
      warns: warns, notes: notes,
      kpis: [
        { label: 'مساحت لازم', value: r(A_mm2, 0), unit: 'mm²', tone: 'primary' },
        { label: 'معادل اینچ مربع', value: r(A_in2, 4), unit: 'in²' },
        { label: 'اوریفیس API 526', value: pick ? pick[0] + ' (' + pick[1] + ' in²)' : 'بزرگ‌تر از T', tone: 'ok' },
        { label: 'فشار تنظیم (P1)', value: r(P1, 2), unit: 'bara' },
        { label: 'رژیم جریان', value: mode }
      ],
      table: {
        head: ['اوریفیس', 'مساحت (in²)', 'مساحت (mm²)', 'ظرفیت نسبت به نیاز'],
        rows: API526.map(function (row) {
          return [row[0], row[1].toFixed(3), r(row[1] * 645.16, 0), r(row[1] / A_in2 * 100, 0) + '٪'];
        }),
        highlight: function (row) { return pick && row[0] === pick[0]; }
      }
    };
  }

  /* ==================== ۴. وزن لوله و جدول رده ==================== */
  function pipeWeight(v) {
    var row = pipeRow(v.nps);
    var mat = matById(v.mat);
    var rs = resolveSch(row, v.sch);
    var sch = rs.key, wt = rs.wt;
    var kgm = pipeKgM(row.od, wt, mat.rho);
    var schNote = rs.fellBack ? ['رده انتخابی برای NPS ' + row.nps + ' موجود نیست؛ رده SCH ' + sch + ' (' + wt + ' mm) محاسبه شد.'] : [];
    var len = num(v.len, 12) || 12;
    var qty = num(v.qty, 1) || 1;
    var id = row.od - 2 * wt;
    var area = Math.PI * Math.pow(id / 2, 2);         // mm²
    var volPerM = area / 1e6 * 1000;                  // lit/m
    var total = kgm * len * qty;
    return {
      warns: [], notes: schNote.concat(['فرمول ASME B36.10M: W = 0.0246615 × (OD − WT) × WT × (ρ/7.85).', 'تلرانس وزنی مجاز ASTM A530/API 5L معمولاً −۳٫۵٪ تا +۱۰٪ است.']),
      kpis: [
        { label: 'وزن هر متر', value: r(kgm, 2), unit: 'kg/m', tone: 'primary' },
        { label: 'وزن هر شاخه', value: r(kgm * len, 1), unit: 'kg' },
        { label: 'وزن کل', value: r(total, 1), unit: 'kg', tone: 'ok' },
        { label: 'تناژ کل', value: r(total / 1000, 3), unit: 'ton' },
        { label: 'قطر خارجی', value: r(row.od, 2), unit: 'mm' },
        { label: 'ضخامت دیواره', value: r(wt, 2), unit: 'mm' },
        { label: 'قطر داخلی', value: r(id, 2), unit: 'mm' },
        { label: 'حجم داخلی', value: r(volPerM, 2), unit: 'lit/m' }
      ],
      table: {
        head: ['Schedule', 'ضخامت (mm)', 'وزن (kg/m)', 'وزن شاخه ۱۲ متری (kg)'],
        rows: Object.keys(row.sch).map(function (s) {
          var t = row.sch[s];
          return ['SCH ' + s, r(t, 2), r(pipeKgM(row.od, t, mat.rho), 2), r(pipeKgM(row.od, t, mat.rho) * 12, 1)];
        }),
        highlight: function (r2) { return r2[0] === 'SCH ' + sch; }
      }
    };
  }

  /* ==================== ۵. وزن اتصالات (MTO) ==================== */
  var FITTING_TYPES = [
    { id: 'pipe', name: 'لوله (Pipe)' },
    { id: 'elbow90', name: 'الو ۹۰ درجه LR' },
    { id: 'elbow45', name: 'الو ۴۵ درجه' },
    { id: 'tee', name: 'تی (Tee)' },
    { id: 'reducer', name: 'ریدیوسر (Reducer)' },
    { id: 'cap', name: 'کپ (Cap)' },
    { id: 'flangeWN', name: 'فلنج WN (B16.5)' },
    { id: 'blind', name: 'فلنج کور / Blind' }
  ];

  function itemWeight(v) {
    var type = v.type || 'pipe';
    var row = pipeRow(v.nps);
    var mat = matById(v.mat);
    var rs2 = resolveSch(row, v.sch);
    var sch = rs2.key, wt = rs2.wt;
    var kgm = pipeKgM(row.od, wt, mat.rho);
    var each = 0, name = '', note = '';
    var key = String(row.dn === 15 ? '0.5' : row.dn === 20 ? '0.75' : row.dn === 25 ? '1' : row.dn === 32 ? '1.25' : row.dn === 40 ? '1.5' : row.dn / 25);
    var cls = String(v.cls || '150');

    if (type === 'pipe') { each = kgm; name = 'لوله NPS ' + row.nps + ' SCH ' + sch; }
    else if (type === 'elbow90') { each = kgm * Math.PI / 2 * (1.5 * row.od / 1000); name = 'الو ۹۰° LR NPS ' + row.nps; note = 'طول قوس ≈ ۱٫۵D × π/2'; }
    else if (type === 'elbow45') { each = kgm * Math.PI / 4 * (1.5 * row.od / 1000); name = 'الو ۴۵° NPS ' + row.nps; note = 'تخمین بر پایه طول قوس π/4'; }
    else if (type === 'tee') { each = kgm * Math.PI / 2 * (1.5 * row.od / 1000) * 1.35; name = 'تی NPS ' + row.nps; note = '≈ ۱٫۳۵ برابر الو ۹۰°'; }
    else if (type === 'reducer') { each = kgm * Math.PI / 2 * (1.5 * row.od / 1000) * 0.55; name = 'ریدیوسر NPS ' + row.nps; note = '≈ ۰٫۵۵ برابر الو ۹۰°'; }
    else if (type === 'cap') { each = kgm * Math.PI / 2 * (1.5 * row.od / 1000) * 0.5; name = 'کپ NPS ' + row.nps; note = '≈ ۰٫۵ برابر الو ۹۰°'; }
    else if (type === 'flangeWN') {
      var w = (FLANGE_WN[key] || {})[cls];
      each = w != null ? w : 0;
      name = 'فلنج WN NPS ' + row.nps + ' کلاس ' + cls;
      note = 'وزن تقریبی جدول B16.5';
    } else if (type === 'blind') {
      var wb = (FLANGE_WN[key] || {})[cls];
      each = wb != null ? wb * 1.15 : 0;
      name = 'فلنج کور NPS ' + row.nps + ' کلاس ' + cls;
      note = '≈ ۱٫۱۵ برابر فلنج WN';
    }
    var len = type === 'pipe' ? (num(v.len, 12) || 12) : 0;
    var qty = num(v.qty, 1) || 1;
    var total = type === 'pipe' ? each * len * qty : each * qty;
    return { name: name, note: note, each: each, len: len, qty: qty, total: total, type: type };
  }

  /* ==================== ۶. تحمل فشار لوله (B31.3) ==================== */
  function pipePressure(v) {
    var row = pipeRow(v.nps);
    var mat = matById(v.mat);
    var rs = resolveSch(row, v.sch);
    var sch = rs.key;
    var t = rs.wt;
    var T = num(v.T, 38);
    var CA = num(v.CA, 0);
    var E = num(v.E, 1) || 1;
    var tEff = Math.max(0.01, t * 0.875 - CA);
    var Y = T > 482 ? 0.5 : 0.4;
    var tbl = ALLOW_S[mat.allow] || ALLOW_S.cs;
    var temps = Object.keys(tbl).map(Number).sort(function (a, b) { return a - b; });
    var S = tbl[temps[0]];
    for (var i = 0; i < temps.length; i++) if (T >= temps[i]) S = tbl[temps[i]];
    var P_MPa = (2 * S * E * tEff) / (row.od - 2 * Y * tEff);
    var warns = [];
    if (rs.fellBack) warns.push('رده انتخابی برای NPS ' + row.nps + ' موجود نیست؛ رده SCH ' + sch + ' (' + t + ' mm) محاسبه شد.');
    if (T > temps[temps.length - 1]) warns.push('دما از محدوده جدول (' + temps[temps.length - 1] + '°C) بالاتر است — منحنی تنش مجاز استاندارد B31.3 بررسی شود.');
    return {
      warns: warns,
      notes: ['P = 2·S·E·t / (D − 2·Y·t) با Y = ' + Y + ' و تلرانس ضخامت ۱۲٫۵٪ (ASME B31.3 §304.1.2).', 'تنش مجاز S از جدول ساده‌شده B31.3 برای ' + mat.name + ' انتخاب شد.'],
      kpis: [
        { label: 'فشار طراحی مجاز', value: r(P_MPa * 10, 1), unit: 'bar', tone: 'primary' },
        { label: 'معادل', value: r(P_MPa * 10 * 14.5038, 0), unit: 'psi' },
        { label: 'تنش مجاز S', value: r(S, 0), unit: 'MPa' },
        { label: 'ضخامت مؤثر', value: r(tEff, 2), unit: 'mm' },
        { label: 'ضخامت اسمی', value: r(t, 2), unit: 'mm' },
        { label: 'ضریب کیفیت E', value: r(E, 2) },
        { label: 'فشار تست هیدرو (۱٫۵×)', value: r(P_MPa * 10 * 1.5, 1), unit: 'bar', tone: 'ok' }
      ]
    };
  }

  /* ==================== ۷. جدول تراول ولو ==================== */
  function travelTable(v) {
    var cvMax = num(v.cvMax, 100) || 100;
    var Q100 = num(v.Q100, 0);
    var R = 50;
    var rows = [], pts = [];
    for (var o = 0; o <= 100; o += 5) {
      var fl = o / 100, fe = o === 0 ? 0 : Math.pow(R, fl - 1), fq = o === 0 ? 0 : Math.sqrt(fl);
      var f = v.char === 'linear' ? fl : (v.char === 'eqp' ? fe : fq);
      var cv = cvMax * f;
      rows.push([o + '٪', r(f * 100, 1) + '٪', r(cv, 2), Q100 ? r(Q100 * f, 2) : '—']);
      pts.push([o, +(cv.toFixed(2))]);
    }
    return {
      warns: [], notes: ['مشخصه خطی در ولو کنترل معمولاً توصیه نمی‌شود مگر در موارد خاص؛ مشخصه درصدی مساوی (Equal %) برای بار متغیر مناسب‌تر است.'],
      kpis: [
        { label: 'Cv حداکثر (۱۰۰٪)', value: r(cvMax, 1), tone: 'primary' },
        { label: 'مشخصه', value: v.char === 'linear' ? 'خطی (Linear)' : v.char === 'eqp' ? 'درصدی مساوی (Equal %)' : 'بازشدگی سریع' },
        { label: 'Rangeability فرض‌شده', value: String(R) },
        { label: 'Cv در ۵۰٪', value: r(v.char === 'linear' ? cvMax * 0.5 : (v.char === 'eqp' ? cvMax * Math.pow(R, -0.5) : cvMax * Math.sqrt(0.5)), 2) }
      ],
      table: { head: ['درصد بازشدگی', 'درصد مشخصه', 'Cv', 'دبی (m³/h)'], rows: rows },
      chart: {
        type: 'line', xLabel: 'درصد بازشدگی', yLabel: 'Cv',
        series: [{ name: 'Cv', points: pts.map(function (p) { return [p[0], p[1]]; }) }]
      }
    };
  }

  /* ==================== ۸. استادبولت و گشتاور فلنج ==================== */
  function boltTorque(v) {
    var row = pipeRow(v.nps);
    var key = String(row.dn === 15 ? '0.5' : row.dn === 20 ? '0.75' : row.dn === 25 ? '1' : row.dn === 32 ? '1.25' : row.dn === 40 ? '1.5' : row.dn / 25);
    var cls = String(v.cls || '150');
    var item = (B165[key] || {})[cls] || null;
    var warns = [], notes = [];
    if (!item) return { err: 'برای این سایز/کلاس داده جدول B16.5 موجود نیست.', warns: [], notes: [] };
    var qty = item[0], diaKey = item[1];
    var spec = BOLT_SPECS[diaKey];
    var face = v.face === 'RTJ' ? 'RTJ' : 'RF';
    var lenMm = (face === 'RTJ' && item[3] > 0) ? item[3] : item[2];
    var grade = null;
    for (var i = 0; i < GRADES.length; i++) if (GRADES[i].id === v.grade) grade = GRADES[i];
    if (!grade) grade = GRADES[0];
    var kf = null;
    for (var j = 0; j < K_FACTORS.length; j++) if (K_FACTORS[j].id === v.k) kf = K_FACTORS[j];
    if (!kf) kf = K_FACTORS[1];
    var stressPct = num(v.stressPct, 50) || 50;
    var stressMPa = grade.proof * stressPct / 100;
    var preloadN = stressMPa * spec.as;
    var torqueNm = kf.k * (spec.dMm / 1000) * preloadN;
    var joints = num(v.joints, 1) || 1;
    var totalBolts = qty * joints;
    if (face === 'RTJ' && item[3] === 0) warns.push('برای RTJ تا ۳۰۰# از همان طول RF استفاده می‌شود.');
    if (stressPct > 70) warns.push('تنش هدف بیش از ۷۰٪ تنش اثباتی است — ریسک تسلیم/گالینگ رزوه.');
    if (face === 'RF' && !item[4]) warns.push('شماره رینگ گسکت برای این سایز موجود نیست.');
    return {
      warns: warns,
      notes: ['T = K × d × F (K ضریب اصطکاک، d قطر نامی به متر، F پیش‌تنیدگی بر نیوتن).',
        'توالی بستن ASME PCC-1: ۳۰٪ → ۷۰٪ → ۱۰۰٪ به‌صورت ضربدری و سپس یک دور چرخشی کامل.'],
      kpis: [
        { label: 'گشتاور هدف', value: r(torqueNm, 0), unit: 'N·m', tone: 'primary' },
        { label: 'معادل', value: r(torqueNm * 0.7376, 0), unit: 'ft·lb' },
        { label: 'تعداد استادبولت', value: String(qty), unit: 'عدد/اتصال', tone: 'ok' },
        { label: 'مجموع پیچ/مهره', value: totalBolts + ' / ' + totalBolts * 2 },
        { label: 'قطر استادبولت', value: diaKey + '" (' + spec.dMm + ' mm)' },
        { label: 'طول استادبولت', value: String(lenMm), unit: 'mm (' + face + ')' },
        { label: 'سایز آچار', value: spec.af },
        { label: 'گرید', value: grade.name },
        { label: 'پیش‌تنیدگی هر پیچ', value: r(preloadN / 1000, 1), unit: 'kN' },
        { label: 'رینگ گسکت', value: face === 'RTJ' ? (item[4] || '—') : 'گسکت واشر/SPW' },
        { label: 'مرحله ۱ (۳۰٪)', value: r(torqueNm * 0.3, 0), unit: 'N·m' },
        { label: 'مرحله ۲ (۷۰٪)', value: r(torqueNm * 0.7, 0), unit: 'N·m' },
        { label: 'مرحله ۳ (۱۰۰٪)', value: r(torqueNm, 0), unit: 'N·m' }
      ]
    };
  }

  /* ==================== ۹. افت فشار خط (Darcy-Weisbach) ==================== */
  function lineDP(v) {
    var row = pipeRow(v.nps);
    var rs = resolveSch(row, v.sch);
    var sch = rs.key, wt = rs.wt;
    var idMm = v.manualId && num(v.manualId) > 0 ? num(v.manualId) : row.od - 2 * wt;
    var D = idMm / 1000;
    var Q = num(v.Q);               // m3/h
    var L = num(v.L, 100) || 100;   // m
    var rho = num(v.rho, 1000) || 1000;
    var mu = num(v.mu, 1) || 1;     // cP
    var rough = num(v.rough, 0.045); // mm
    var Ksum = num(v.K, 0) || 0;
    // v1.2.0 — جمع خودکار ضرایب K بر اساس تعداد فیتینگ‌ها و شیرهای مسیر
    var nE90 = num(v.e90, 0), nE45 = num(v.e45, 0), nTee = num(v.tee, 0), nGate = num(v.gate, 0);
    var nGlobe = num(v.globe, 0), nBall = num(v.ball, 0), nCheck = num(v.check, 0), nBfly = num(v.bfly, 0);
    var kFit = 0.30 * nE90 + 0.20 * nE45 + 0.20 * nTee + 0.15 * nGate + 6.0 * nGlobe + 0.05 * nBall + 2.0 * nCheck + 0.60 * nBfly;
    if (kFit > 0) { Ksum += kFit; }
    var dZ = num(v.dZ, 0) || 0;
    if (!(D > 0) || !(Q > 0)) return { err: 'قطر و دبی را وارد کنید.', warns: [], notes: [] };
    var A = Math.PI * D * D / 4;
    var vel = (Q / 3600) / A;
    var Re = rho * vel * D / (mu / 1000);
    var f = darcyF(Re, (rough / 1000) / D);
    var dyn = rho * vel * vel / 2;
    var dPf = f * (L / D) * dyn;              // Pa
    var dPm = Ksum * dyn;                     // Pa
    var dPs = rho * GRAV * dZ;                // Pa
    var total = dPf + dPm + dPs;
    var warns = [], notes = [];
    if (rs.fellBack) notes.push('رده انتخابی موجود نبود؛ رده SCH ' + sch + ' (' + wt + ' mm) استفاده شد.');
    if (Re < 2300) notes.push('جریان آرام (Re < 2300) — f = 64/Re.');
    else if (Re < 4000) warns.push('ناحیه گذار (2300 < Re < 4000) — ضریب اصطکاک عدم قطعیت بالایی دارد.');
    if (vel > 3.5) warns.push('سرعت ' + r(vel, 2) + ' m/s بالاست (مایع) — سایش و نویز/واترهمر را بررسی کنید.');
    return {
      warns: warns,
      notes: notes.concat(['ضریب اصطکاک از معادله کولبروک-وایت (تکرار نیوتنی) محاسبه شد.',
        'افت‌های جزئی: ΣK = ' + r(Ksum, 2) + (kFit > 0 ? ' (شامل ' + r(kFit, 2) + ' از فیتینگ‌ها/شیرها)' : '') + '.'], ),
      kpis: [
        { label: 'افت فشار کل', value: r(total / 1e5, 3), unit: 'bar', tone: 'primary' },
        { label: 'معادل', value: r(total / 1e5 * 14.5038, 2), unit: 'psi' },
        { label: 'سرعت جریان', value: r(vel, 2), unit: 'm/s', tone: vel > 3.5 ? 'warn' : 'ok' },
        { label: 'رینولدز', value: Re > 0 ? r(Re, 0) : '—' },
        { label: 'ضریب اصطکاک f', value: r(f, 5) },
        { label: 'افت اصطکاکی', value: r(dPf / 1e5, 3), unit: 'bar' },
        { label: 'افت جزئی', value: r(dPm / 1e5, 3), unit: 'bar' },
        { label: 'افت استاتیکی', value: r(dPs / 1e5, 3), unit: 'bar' },
        { label: 'هد کل', value: r(total / (rho * GRAV), 2), unit: 'm' }
      ]
    };
  }

  /* ==================== ۱۰. اریفیس پلیت (ISO 5167-2) ==================== */
  function orificeFlow(v) {
    var D = num(v.D, 100) / 1000;
    var rho = num(v.rho, 1000) || 1000;
    var mu = num(v.mu, 1) / 1000 || 0.001;
    var dP = num(v.dP, 100) * 100;    // mbar → Pa
    var mode = v.mode || 'flow';
    if (!(D > 0) || !(dP > 0)) return { err: 'قطر لوله و افت فشار را وارد کنید.', warns: [], notes: [] };
    var eps = 1;
    if (v.fluid === 'gas') {
      var k = num(v.k, 1.3) || 1.3;
      eps = 1 - (0.41 + 0.35 * Math.pow(num(v.beta, 0.5), 4)) * dP / (k * num(v.P1, 10) * 1e5);
    }
    var tap = v.tap || 'flange';
    function Cof(beta, Re) {
      // تقریب ISO 5167-2 (Reader-Harris/Gallagher) — ضرایب وابسته به نوع تپ (v1.2.0)
      var b = beta;
      var Dmm = D * 1000;
      var L1 = tap === 'corner' ? 0 : (tap === 'dd2' ? 25.4 / Dmm : 1);
      var L2 = tap === 'corner' ? 0 : (tap === 'dd2' ? 25.4 / Dmm : 0.47);
      var C = 0.5961 + 0.0261 * b * b - 0.216 * Math.pow(b, 8)
        + 0.000521 * Math.pow(1e6 * b / Math.max(Re, 1), 0.7) * Math.pow(b, 0.3)
        + (0.0188 + 0.0063 * (19000 * b / Math.max(Re, 1)) ** 0.8) * Math.pow(b, 3.5) * (1e6 / Math.max(Re, 1)) ** 0.3
        + (0.043 + 0.080 * Math.exp(-10 * L1) - 0.123 * Math.exp(-7 * L1)) * (1 - 0.11 * (19000 * b / Math.max(Re, 1)) ** 0.8) * Math.pow(b, 4) / (1 - Math.pow(b, 4))
        - 0.031 * (L2 - 0.011 * (19000 * b / Math.max(Re, 1)) ** 0.8) * Math.pow(b, 1.3);
      return { C: C };
    }
    function flowFor(d) {
      var beta = d / D;
      var Ao = Math.PI * d * d / 4;
      var q = 0.01, C = 0.6;
      for (var it = 0; it < 40; it++) {
        var vel = q / Ao;
        var Re = rho * vel * d / mu;
        C = Cof(beta, Math.max(Re, 1000)).C;
        var nq = C * eps * Ao * Math.sqrt(2 * dP / rho);
        if (Math.abs(nq - q) < 1e-7) { q = nq; break; }
        q = nq;
      }
      var vel2 = q / Ao;
      return { q: q, beta: beta, C: C, Re: rho * vel2 * d / mu };
    }
    var res, dMm;
    if (mode === 'flow') {
      dMm = num(v.d, 50);
      if (!(dMm > 0)) return { err: 'قطر اریفیس را وارد کنید.', warns: [], notes: [] };
      res = flowFor(dMm / 1000);
    } else {
      var qTarget = num(v.Q, 50) / 3600;  // m3/h → m3/s
      if (!(qTarget > 0)) return { err: 'دبی هدف را وارد کنید.', warns: [], notes: [] };
      var lo = 0.001, hi = D * 0.79;
      for (var i = 0; i < 60; i++) {
        var mid = (lo + hi) / 2;
        var f2 = flowFor(mid);
        if (f2.q < qTarget) lo = mid; else hi = mid;
      }
      dMm = (lo + hi) / 2 * 1000;
      res = flowFor((lo + hi) / 2);
    }
    var warns = [], notes = [];
    if (res.beta < 0.1 || res.beta > 0.75) warns.push('نسبت β = ' + r(res.beta, 3) + ' خارج از محدوده مجاز ISO 5167 (۰٫۱ تا ۰٫۷۵) است — دقت محاسبه کاهش می‌یابد.');
    if (res.Re < 5000) warns.push('رینولدز ' + r(res.Re, 0) + ' کمتر از ۵۰۰۰ است — خارج از دامنه اعتبار استاندارد.');
    return {
      warns: warns,
      notes: ['ضریب دبی C با تقریب معادله Reader-Harris/Gallagher (ISO 5167-2) و به‌صورت تکرار حل شده است.',
        'نوع تپ: ' + (tap === 'corner' ? 'گوشه‌ای (Corner)' : tap === 'dd2' ? 'D-D/2' : 'فلنجی (Flange)') + ' — ضرایب L1/L2 متناسب اعمال شد.',
        'عدم قطعیت تخمینی اندازه‌گیری با اریفیس معمولاً ۰٫۶ تا ۱٪ دبی است.'],
      kpis: [
        { label: 'دبی حجمی', value: r(res.q * 3600, 2), unit: 'm³/h', tone: 'primary' },
        { label: 'دبی جرمی', value: r(res.q * rho * 3600, 0), unit: 'kg/h' },
        { label: 'قطر اریفیس', value: r(dMm, 2), unit: 'mm', tone: 'ok' },
        { label: 'نسبت β', value: r(res.beta, 3), tone: res.beta >= 0.1 && res.beta <= 0.75 ? 'ok' : 'warn' },
        { label: 'ضریب دبی C', value: r(res.C, 4) },
        { label: 'رینولدز', value: r(res.Re, 0) },
        { label: 'افت فشار', value: r(dP / 100, 1), unit: 'mbar' },
        { label: 'سرعت در اریفیس', value: r(res.q / (Math.PI * Math.pow(dMm / 2000, 2)), 2), unit: 'm/s' }
      ]
    };
  }

  /* ==================== ۱۱. پمپ و NPSH ==================== */
  var MOTORS = [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250, 315, 355, 400, 450, 500];
  function pumpCalc(v) {
    var Q = num(v.Q, 50) || 50;      // m3/h
    var H = num(v.H, 30) || 30;      // m
    var rho = num(v.rho, 1000) || 1000;
    var etaP = clamp(num(v.etaP, 70) / 100, 0.05, 0.95);
    var etaM = clamp(num(v.etaM, 92) / 100, 0.3, 1);
    var Ps = num(v.Ps, 0);           // barg
    var Pv = num(v.Pv, 0.032);       // bara
    var Zs = num(v.Zs, 2);           // m
    var Hf = num(v.Hf, 1);           // m
    var NPSHr = num(v.NPSHr, 3);
    var Qs = Q / 3600;
    var Phyd = rho * GRAV * Qs * H / 1000;       // kW
    var Pshaft = Phyd / etaP;
    var Pmotor = Pshaft / etaM;
    var rec = null;
    for (var i = 0; i < MOTORS.length; i++) if (MOTORS[i] >= Pmotor * 1.15) { rec = MOTORS[i]; break; }
    var NPSHa = ((Ps + 1.01325) - Pv) * 1e5 / (rho * GRAV) + Zs - Hf;
    var margin = NPSHa - NPSHr;
    var warns = [];
    if (margin < 0.5) warns.push('حاشیه NPSH کمتر از 0.5 متر است (NPSHa = ' + r(NPSHa, 2) + ' m) — خطر کاویتاسیون پمپ.');
    if (etaP < 0.3) warns.push('راندمان پمپ کمتر از ۳۰٪ فرض شده — بازبینی نقطه کار لازم است.');
    return {
      warns: warns,
      notes: ['توان هیدرولیکی P = ρ·g·Q·H، توان محوری = P/η پمپ و توان موتور = توان محوری/η موتور.',
        'NPSHa = (P₁ − Pv)/(ρg) + Z − Hf — سرویس سیال در دمای کارکرد بررسی شود.'],
      kpis: [
        { label: 'توان هیدرولیکی', value: r(Phyd, 2), unit: 'kW', tone: 'primary' },
        { label: 'توان محوری (شفت)', value: r(Pshaft, 2), unit: 'kW' },
        { label: 'توان لازم موتور', value: r(Pmotor, 2), unit: 'kW' },
        { label: 'توان استاندارد موتور', value: rec ? rec + ' kW' : 'بالاتر از 500 kW', tone: 'ok' },
        { label: 'دبی', value: r(Q, 1), unit: 'm³/h' },
        { label: 'هد', value: r(H, 1), unit: 'm' },
        { label: 'NPSHa', value: r(NPSHa, 2), unit: 'm', tone: margin >= 1 ? 'ok' : margin >= 0.5 ? 'warn' : 'bad' },
        { label: 'NPSHr (سازنده)', value: r(NPSHr, 2), unit: 'm' },
        { label: 'حاشیه NPSH', value: r(margin, 2), unit: 'm', tone: margin >= 1 ? 'ok' : 'warn' }
      ]
    };
  }

  /* ==================== ۱۲. مبدل واحد ==================== */
  var UNITS = {
    pressure: {
      name: 'فشار', base: 'bar', list: [
        { id: 'bar', name: 'بار (bar)', f: 1 }, { id: 'bara', name: 'بار مطلق (bara)', f: 1 },
        { id: 'psi', name: 'پام بر اینچ مربع (psi)', f: 0.0689476 },
        { id: 'kpa', name: 'کیلوپاسکال (kPa)', f: 0.01 }, { id: 'mpa', name: 'مگاپاسکال (MPa)', f: 10 },
        { id: 'kgcm2', name: 'کیلوگرم بر سانتی‌متر مربع', f: 0.980665 },
        { id: 'mmhg', name: 'میلی‌متر جیوه (mmHg)', f: 0.00133322 },
        { id: 'atm', name: 'اتمسفر (atm)', f: 1.01325 }
      ]
    },
    flow: {
      name: 'دبی', base: 'm3h', list: [
        { id: 'm3h', name: 'متر مکعب بر ساعت (m³/h)', f: 1 },
        { id: 'lmin', name: 'لیتر بر دقیقه (L/min)', f: 0.06 },
        { id: 'lps', name: 'لیتر بر ثانیه (L/s)', f: 3.6 },
        { id: 'gpm', name: 'گالن آمریکایی بر دقیقه (gpm)', f: 0.227125 },
        { id: 'bbl', name: 'بشکه بر روز (bbl/d)', f: 0.00662447 },
        { id: 'nm3h', name: 'نرمال متر مکعب بر ساعت', f: 1 }
      ]
    },
    length: {
      name: 'طول', base: 'm', list: [
        { id: 'm', name: 'متر (m)', f: 1 }, { id: 'mm', name: 'میلی‌متر (mm)', f: 0.001 },
        { id: 'cm', name: 'سانتی‌متر (cm)', f: 0.01 }, { id: 'in', name: 'اینچ (in)', f: 0.0254 },
        { id: 'ft', name: 'فوت (ft)', f: 0.3048 }, { id: 'km', name: 'کیلومتر (km)', f: 1000 }
      ]
    },
    mass: {
      name: 'وزن', base: 'kg', list: [
        { id: 'kg', name: 'کیلوگرم (kg)', f: 1 }, { id: 'g', name: 'گرم (g)', f: 0.001 },
        { id: 'ton', name: 'تن متریک (ton)', f: 1000 }, { id: 'lb', name: 'پوند (lb)', f: 0.4535924 },
        { id: 'tonus', name: 'تن آمریکایی (short ton)', f: 907.1847 }
      ]
    },
    torque: {
      name: 'گشتاور', base: 'Nm', list: [
        { id: 'Nm', name: 'نیوتن متر (N·m)', f: 1 }, { id: 'ftlb', name: 'فوت پوند (ft·lb)', f: 1.355818 },
        { id: 'inlb', name: 'اینچ پوند (in·lb)', f: 0.1129848 }, { id: 'kgfm', name: 'کیلوگرم نیرو متر', f: 9.80665 }
      ]
    },
    temp: {
      name: 'دما', base: 'C', special: true,
      list: [{ id: 'C', name: 'سلسیوس (°C)' }, { id: 'F', name: 'فارنهایت (°F)' }, { id: 'K', name: 'کلوین (K)' }]
    },
    area: {
      name: 'سطح', base: 'm2', list: [
        { id: 'm2', name: 'متر مربع (m²)', f: 1 }, { id: 'cm2', name: 'سانتی‌متر مربع', f: 0.0001 },
        { id: 'mm2', name: 'میلی‌متر مربع', f: 1e-6 }, { id: 'in2', name: 'اینچ مربع (in²)', f: 0.00064516 }
      ]
    }
  };

  function convert(cat, fromId, toId, value) {
    var c = UNITS[cat];
    if (!c) return NaN;
    if (cat === 'temp') {
      var cel = fromId === 'C' ? value : fromId === 'F' ? (value - 32) * 5 / 9 : value - 273.15;
      return toId === 'C' ? cel : toId === 'F' ? cel * 9 / 5 + 32 : cel + 273.15;
    }
    var f1 = 1, f2 = 1;
    for (var i = 0; i < c.list.length; i++) {
      if (c.list[i].id === fromId) f1 = c.list[i].f;
      if (c.list[i].id === toId) f2 = c.list[i].f;
    }
    return value * f1 / f2;
  }

  /* =====================================================================
     v1.2.0 — افزوده‌ها: ابزارهای مکانیکال پایپینگ، ایمنی و داده مرجع
     ===================================================================== */

  /* ---------- جدول فشار-دما فلنج: ASME B16.5 Table 2-1.1 (گروه ۱٫۱ — A105 / A216-WCB) ---------- */
  var PT_TEMPS = [38, 50, 100, 150, 200, 300, 400];
  var PT_CLASSES = ['150', '300', '400', '600', '900', '1500', '2500'];
  var PT_RATINGS = {
    '150': [19.6, 19.2, 17.7, 15.8, 13.8, 10.2, 6.5],
    '300': [51.1, 50.1, 46.6, 45.1, 43.8, 39.8, 34.7],
    '400': [68.1, 66.8, 62.1, 60.1, 58.4, 53.1, 46.3],
    '600': [102.1, 100.2, 93.2, 90.2, 87.6, 79.6, 69.4],
    '900': [153.2, 150.4, 139.8, 135.2, 131.4, 119.5, 104.2],
    '1500': [255.3, 250.6, 233.0, 225.4, 219.0, 199.1, 173.6],
    '2500': [425.5, 417.7, 388.3, 375.6, 365.0, 331.8, 289.3]
  };

  /* ---------- جدول بخار اشباع (IAPWS-IF97 — مقادیر گردشده، درون‌یابی خطی) ---------- */
  var STEAM_SAT = [
    { p: 0.5, t: 81.3, vg: 3.240, hf: 340, hfg: 2305, hg: 2645 },
    { p: 1, t: 99.6, vg: 1.694, hf: 417, hfg: 2258, hg: 2675 },
    { p: 2, t: 120.2, vg: 0.8859, hf: 505, hfg: 2201, hg: 2706 },
    { p: 3, t: 133.5, vg: 0.6056, hf: 561, hfg: 2163, hg: 2724 },
    { p: 5, t: 151.8, vg: 0.3747, hf: 640, hfg: 2108, hg: 2748 },
    { p: 7, t: 165.0, vg: 0.2727, hf: 697, hfg: 2066, hg: 2763 },
    { p: 10, t: 179.9, vg: 0.1941, hf: 763, hfg: 2014, hg: 2777 },
    { p: 12, t: 188.0, vg: 0.1631, hf: 799, hfg: 1985, hg: 2784 },
    { p: 16, t: 201.4, vg: 0.1238, hf: 858, hfg: 1934, hg: 2792 },
    { p: 20, t: 212.4, vg: 0.0995, hf: 909, hfg: 1890, hg: 2798 },
    { p: 25, t: 224.0, vg: 0.0799, hf: 962, hfg: 1840, hg: 2802 },
    { p: 40, t: 250.4, vg: 0.0498, hf: 1087, hfg: 1714, hg: 2801 }
  ];

  /* ---------- ضرایب K فیتینگ‌ها و شیرها (Crane — مقدار تقریبی جریان آشفته) ---------- */
  var FIT_K = [
    { id: 'e90', name: 'الو ۹۰° (LR)', k: 0.30 },
    { id: 'e45', name: 'الو ۴۵°', k: 0.20 },
    { id: 'tee', name: 'تی (عبور مستقیم)', k: 0.20 },
    { id: 'teebr', name: 'تی (انشعاب)', k: 1.00 },
    { id: 'gate', name: 'شیر کشویی (Gate)', k: 0.15 },
    { id: 'globe', name: 'شیر گلوب (Globe)', k: 6.00 },
    { id: 'ball', name: 'شیر توپی (Ball)', k: 0.05 },
    { id: 'check', name: 'شیر یک‌طرفه (Swing)', k: 2.00 },
    { id: 'bfly', name: 'شیر پروانه‌ای (Butterfly)', k: 0.60 },
    { id: 'ent', name: 'ورودی از مخزن', k: 0.50 },
    { id: 'ext', name: 'خروجی به مخزن', k: 1.00 }
  ];
  function fitK(id) { for (var i = 0; i < FIT_K.length; i++) if (FIT_K[i].id === id) return FIT_K[i].k; return 0; }

  // انتخاب تنش مجاز S بر اساس متریال و دما (ASME B31.3 Table A-1 — ساده‌شده)
  function allowS(mat, T) {
    var tbl = ALLOW_S[mat.allow] || ALLOW_S.cs;
    var temps = Object.keys(tbl).map(Number).sort(function (a, b) { return a - b; });
    var S = tbl[temps[0]];
    for (var i = 0; i < temps.length; i++) if (T >= temps[i]) S = tbl[temps[i]];
    return { S: S, maxT: temps[temps.length - 1], tbl: tbl, temps: temps };
  }

  // درون‌یابی خطی روی جدول دما
  function interp(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    for (var i = 0; i < xs.length - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        var t = (x - xs[i]) / (xs[i + 1] - xs[i]);
        return ys[i] + t * (ys[i + 1] - ys[i]);
      }
    }
    return ys[ys.length - 1];
  }

  // جدول بخار اشباع — درون‌یابی بر حسب فشار مطلق (bar)
  function steamAt(P) {
    var ps = STEAM_SAT.map(function (s) { return s.p; });
    if (P <= ps[0] || P >= ps[ps.length - 1]) {
      var edge = P <= ps[0] ? STEAM_SAT[0] : STEAM_SAT[STEAM_SAT.length - 1];
      return { t: edge.t, vg: edge.vg, hf: edge.hf, hfg: edge.hfg, hg: edge.hg, exact: false };
    }
    for (var i = 0; i < STEAM_SAT.length - 1; i++) {
      var a = STEAM_SAT[i], b = STEAM_SAT[i + 1];
      if (P >= a.p && P <= b.p) {
        var t = (P - a.p) / (b.p - a.p);
        return {
          t: a.t + t * (b.t - a.t), vg: a.vg + t * (b.vg - a.vg),
          hf: a.hf + t * (b.hf - a.hf), hfg: a.hfg + t * (b.hfg - a.hfg),
          hg: a.hg + t * (b.hg - a.hg), exact: true
        };
      }
    }
    return { t: STEAM_SAT[0].t, vg: STEAM_SAT[0].vg, hf: STEAM_SAT[0].hf, hfg: STEAM_SAT[0].hfg, hg: STEAM_SAT[0].hg, exact: false };
  }

  /* ==================== ۱۳. ضخامت دیواره لوله (ASME B31.3 §304.1.2) ==================== */
  function wallThickness(v) {
    var row = pipeRow(v.nps), mat = matById(v.mat);
    var P = num(v.P, 10), T = num(v.T, 38);
    var CA = num(v.CA, 1.5), add = num(v.add, 0);          // خوردگی + تلرانس رزوه/شیار
    var E = num(v.E, 1) || 1, W = num(v.W, 1) || 1;
    var mill = num(v.mill, 12.5);
    var warns = [], notes = [], steps = [];
    if (!(P > 0)) return { err: 'فشار طراحی را وارد کنید.', warns: [], notes: [] };
    var a = allowS(mat, T), S = a.S;
    var Y = T > 482 ? 0.5 : 0.4;
    var Pm = P * 0.1;                                       // barg → MPa
    var tMin = (Pm * row.od) / (2 * (S * E * W + Pm * Y));  // mm
    var tReq = (tMin + CA + add) / (1 - mill / 100);        // mm
    var stainless = (mat.id === 'ss304' || mat.id === 'ss316' || mat.id === 'duplex');
    var S_ONLY = ['5S', '10S', '40S', '80S'];
    var cands = Object.keys(row.sch).filter(function (k) {
      if (!stainless && S_ONLY.indexOf(k) > -1) return false;   // رده‌های S فقط برای لوله استنلس (B36.19)
      return true;
    }).map(function (k) { return { key: k, wt: row.sch[k] }; })
      .sort(function (x, y) { return x.wt - y.wt; });
    var pick = null;
    for (var i = 0; i < cands.length; i++) { if (cands[i].wt >= tReq) { pick = cands[i]; break; } }
    var tEff = pick ? Math.max(0.01, pick.wt * (1 - mill / 100) - CA - add) : 0;
    var mawp = pick ? (2 * S * E * W * tEff) / (row.od - 2 * Y * tEff) : 0;   // MPa
    var dots = (1 - mill / 100);
    steps.push({ label: 'فشار طراحی به MPa', expr: P + ' bar × ۰٫۱', value: r(Pm, 3) + ' MPa' });
    steps.push({ label: 'تنش مجاز S', expr: 'B31.3 Table A-1 · ' + mat.name + ' @ ' + T + '°C', value: S + ' MPa' });
    steps.push({ label: 'ضخامت حداقل (t)', expr: 't = P·D / [2(S·E·W + P·Y)]', value: r(tMin, 2) + ' mm' });
    steps.push({ label: 'ضخامت مورد نیاز خرید', expr: 't_req = (t + c) / (1 − mill%)', value: r(tReq, 2) + ' mm' });
    steps.push({ label: 'رده پیشنهادی', expr: 'اولین رده با ضخامت ≥ t_req', value: pick ? 'SCH ' + pick.key + ' (' + pick.wt + ' mm)' : 'بزرگ‌تر از رده‌های جدول' });
    steps.push({ label: 'فشار مجاز رده انتخابی', expr: 'P = 2·S·E·W·t_eff / (D − 2·Y·t_eff)', value: r(mawp * 10, 1) + ' bar' });
    if (!(tMin < row.od / 6)) warns.push('t/D از ۱/۶ بیشتر شد — فرمول جدار نازک B31.3 معتبر نیست؛ محاسبه جدار ضخیم لازم است.');
    if (Pm / (S * E * W) > 0.385) warns.push('P/(S·E·W) > ۰٫۳۸۵ — خارج از دامنه اعتبار فرمول جدار نازک (§304.1.2).');
    if (T > a.maxT) warns.push('دما از محدوده جدول تنش مجاز (' + a.maxT + '°C) بالاتر است — جدول کامل B31.3 بررسی شود.');
    if (!pick) warns.push('برای این فشار، هیچ رده استانداردی در سایز NPS ' + row.nps + ' کافی نیست — سایز یا متریال بالاتر لازم است.');
    if (mill <= 0 || mill >= 25) warns.push('تلرانس کارخانه معمولاً ۱۲٫۵٪ است؛ مقدار وارد شده غیرعادی است.');
    notes.push('B31.3 §304.1.2 — t = P·D / [2(S·E·W + P·Y)]؛ ضخامت خرید = (t + c) / (۱ − تلرانس).');
    notes.push('Y برای فولاد فریتی تا ۴۸۲°C برابر ۰٫۴ و بالاتر ۰٫۵ گرفته شد (Table 304.1.1).');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'ضخامت حداقل', value: r(tMin, 2), unit: 'mm', tone: 'primary' },
        { label: 'ضخامت مورد نیاز', value: r(tReq, 2), unit: 'mm', tone: pick ? 'ok' : 'bad' },
        { label: 'رده پیشنهادی', value: pick ? 'SCH ' + pick.key : '—', tone: pick ? 'ok' : 'bad' },
        { label: 'ضخامت اسمی رده', value: pick ? pick.wt : '—', unit: 'mm' },
        { label: 'فشار مجاز رده', value: r(mawp * 10, 1), unit: 'bar' },
        { label: 'ضریب بهره‌برداری', value: r((Pm / (mawp || 1)) * 100, 0) + '٪', tone: Pm <= mawp ? 'ok' : 'bad' }
      ],
      table: {
        head: ['رده', 'ضخامت (mm)', 'فشار مجاز (bar)', 'وضعیت'],
        rows: cands.map(function (c) {
          var te = Math.max(0.01, c.wt * dots - CA - add);
          var pM = (2 * S * E * W * te) / (row.od - 2 * Y * te);
          return [c.key, String(c.wt), r(pM * 10, 1), pM >= Pm ? 'کافی' : 'کم'];
        }),
        highlight: function (r2) { return pick && r2[0] === pick.key; }
      }
    };
  }

  /* ==================== ۱۴. تست هیدرواستاتیک (ASME B31.3 §345.4) ==================== */
  function hydroTest(v) {
    var P = num(v.P, 10), ratio = num(v.ST_S, 1);
    var row = pipeRow(v.nps), rs = resolveSch(row, v.sch);
    var L = num(v.L, 100), rhoW = 1000;
    var idMm = row.od - 2 * rs.wt;
    var A = Math.PI * Math.pow(idMm / 2000, 2);       // m²
    var vol = A * L;                                   // m³
    var mass = vol * rhoW;                             // kg
    var warns = [], notes = [], steps = [];
    if (!(P > 0)) return { err: 'فشار طراحی را وارد کنید.', warns: [], notes: [] };
    var tP = 1.5 * P * Math.max(1, ratio);
    var cap = 6.5 * P;
    var clamped = tP > cap;
    if (clamped) tP = cap;
    if (ratio > 1 && !clamped) notes.push('فشار تست با نسبت تنش ST/S = ' + r(ratio, 2) + ' تشدید شد (B31.3 §345.4.2(b)).');
    steps.push({ label: 'فشار تست هیدرو', expr: 'P_test = ۱٫۵ × P_design × (S_T/S)', value: r(tP, 2) + ' bar g' });
    steps.push({ label: 'سقف مجاز کد', expr: 'P_test ≤ ۶٫۵ × P_design', value: r(cap, 2) + ' bar g' });
    steps.push({ label: 'قطر داخلی', expr: 'ID = OD − ۲t', value: r(idMm, 2) + ' mm' });
    steps.push({ label: 'حجم آب', expr: 'V = (π·ID²/4) × L', value: r(vol, 3) + ' m³' });
    steps.push({ label: 'وزن آب', expr: 'm = V × ρ_water', value: r(mass, 0) + ' kg' });
    if (clamped) warns.push('فشار تست به سقف ۶٫۵ برابر فشار طراحی محدود شد؛ نسبت ST/S وارد شده بالاتر بود.');
    if (vol > 50) warns.push('حجم آب بالای ۵۰ متر مکعب است — تأمین آب، تصفیه و تخلیه برنامه‌ریزی شود.');
    notes.push('حداقل فشار تست هیدرواستاتیک: ۱٫۵ برابر فشار طراحی (B31.3 §345.4.2(a))؛ تست پنوماتیک ۱٫۱ برابر (§345.5).');
    notes.push('فشار تست نباید از حدی که تنش حلقه‌ای را به ۹۰٪ تنش تسلیم می‌رساند بیشتر شود؛ دمای آب و فلز حداقل ۱۰°C بالاتر از نقطه انجماد باشد.');
    notes.push('پس از تست، آب‌گیری (Dewatering) و خشک‌کردن خط انجام شود؛ در فولاد کربنی آب را بیش از ۷ روز نگه ندارید.');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'فشار تست هیدرو', value: r(tP, 2), unit: 'bar g', tone: 'primary' },
        { label: 'فشار طراحی', value: r(P, 1), unit: 'bar g' },
        { label: 'حجم آب', value: r(vol, 2), unit: 'm³', tone: 'ok' },
        { label: 'وزن آب', value: r(mass, 0), unit: 'kg' },
        { label: 'حجم هر متر خط', value: r(A * 1000, 2), unit: 'L/m' },
        { label: 'فشار تست پنوماتیک', value: r(1.1 * P, 2), unit: 'bar g' }
      ]
    };
  }

  /* ==================== ۱۵. اینچ-دیا و اینچ-متر ==================== */
  function npsInch(row) {
    // NPS از نام لوله (پشتیبانی از کسرها مثل 1-1/2")
    var t = String(row.nps).replace(/"/g, '');
    if (t.indexOf('-') > -1) {
      var p2 = t.split('-');
      var wh = p2[1].split('/');
      return parseFloat(p2[0]) + (wh.length > 1 ? parseFloat(wh[0]) / parseFloat(wh[1]) : 0);
    }
    if (t.indexOf('/') > -1) { var q = t.split('/'); return parseFloat(q[0]) / parseFloat(q[1]); }
    return parseFloat(t) || row.dn / 25.4;
  }

  function inchDia(v) {
    var row = pipeRow(v.nps);
    var inch = npsInch(row);
    var welds = num(v.welds, 0), L = num(v.len, 0), price = num(v.price, 0);
    var joints = num(v.joints, 0);
    if (joints > 0 && welds === 0) welds = joints * 1;   // هر اتصال ≈ یک جوش محیطی
    var ID = inch * welds, IM = inch * L;
    var steps = [
      { label: 'قطر اسمی', expr: 'NPS = DN / ۲۵٫۴', value: r(inch, 2) + ' in' },
      { label: 'اینچ-دیا', expr: 'ID = NPS × تعداد جوش', value: r(ID, 1) + ' in·dia' },
      { label: 'اینچ-متر', expr: 'IM = NPS × طول کل', value: r(IM, 1) + ' in·m' }
    ];
    var kpis = [
      { label: 'اینچ-دیا', value: r(ID, 1), unit: 'in·dia', tone: 'primary' },
      { label: 'اینچ-متر', value: r(IM, 1), unit: 'in·m' },
      { label: 'قطر اسمی', value: r(inch, 2), unit: 'in' },
      { label: 'تعداد جوش', value: r(welds, 0) }
    ];
    if (price > 0) kpis.push({ label: 'هزینه تخمینی', value: r((ID + IM) * price, 0), tone: 'ok' });
    return {
      warns: [], notes: ['اینچ-دیا = مجموع (قطر اسمی × تعداد جوش) و اینچ-متر = مجموع (قطر اسمی × طول) — مبنای صورت‌وضعیت جوشکاری و کنترل پیمانکار.'],
      steps: steps, kpis: kpis
    };
  }

  /* ==================== ۱۶. سرعت فرسایشی (API RP 14E) ==================== */
  function erosionVel(v) {
    var C = num(v.C, 100), rho = num(v.rho, 1.2), Q = num(v.Q, 0);
    var warns = [], notes = [], steps = [];
    if (!(rho > 0)) return { err: 'چگالی سیال را وارد کنید.', warns: [], notes: [] };
    var Ve = C / Math.sqrt(rho);
    steps.push({ label: 'سرعت فرسایشی مجاز', expr: 'Ve = C / √ρ', value: r(Ve, 2) + ' m/s' });
    var rec = null;
    if (Q > 0) {
      var dReq = Math.sqrt((4 * (Q / 3600)) / (Math.PI * Ve)) * 1000;   // mm
      for (var i = 0; i < PIPE_DATA.length; i++) {
        var rs = resolveSch(PIPE_DATA[i], '40');
        var idm = PIPE_DATA[i].od - 2 * rs.wt;
        if (idm >= dReq) {
          var vel = (Q / 3600) / (Math.PI * Math.pow(idm / 2000, 2));
          rec = { nps: PIPE_DATA[i].nps, id: idm, vel: vel };
          break;
        }
      }
      steps.push({ label: 'حداقل قطر داخلی', expr: 'd = √(۴Q / π·Ve)', value: r(dReq, 1) + ' mm' });
      if (rec) steps.push({ label: 'سایز پیشنهادی', expr: 'اولین سایز با ID ≥ d', value: 'NPS ' + rec.nps + ' (v = ' + r(rec.vel, 2) + ' m/s)' });
    }
    if (C > 150) warns.push('C بالای ۱۵۰ برای سرویس پیوسته توصیه نمی‌شود (API RP 14E: ۱۰۰ پیوسته، ۱۲۵ intermittent).');
    notes.push('API RP 14E: Ve = C/√ρ — C = ۱۰۰ برای سرویس پیوسته بدون خوردگی و ۱۲۵ برای سرویس متناوب.');
    notes.push('این عدد حد فرسایشی است، نه معیار بهینه هیدرولیکی؛ برای مایعات معمولاً معیار سرعت (۱–۳ m/s) حاکم است.');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'حد سرعت فرسایشی', value: r(Ve, 2), unit: 'm/s', tone: 'primary' },
        { label: 'چگالی سیال', value: r(rho, 3), unit: 'kg/m³' },
        { label: 'ضریب C', value: r(C, 0) },
        { label: 'سایز پیشنهادی', value: rec ? 'NPS ' + rec.nps : '—', tone: rec ? 'ok' : '' },
        { label: 'سرعت در سایز پیشنهادی', value: rec ? r(rec.vel, 2) : '—', unit: 'm/s' }
      ]
    };
  }

  /* ==================== ۱۷. فاصله ساپورت لوله (MSS SP-69 / B31.1 §121) ==================== */
  function supportSpan(v) {
    var row = pipeRow(v.nps), rs = resolveSch(row, v.sch), mat = matById(v.mat);
    var idMm = row.od - 2 * rs.wt;
    var kgPipe = pipeKgM(row.od, rs.wt, mat.rho);
    var rhoF = num(v.rhoF, 1000);
    var insT = num(v.insT, 0), insD = num(v.insD, 120);
    var extra = num(v.extra, 0);
    var S = num(v.S, 100), sag = num(v.sag, 2.5), Emod = num(v.Emod, 200000);
    var A = Math.PI * Math.pow(idMm / 2000, 2);
    var kgFluid = num(v.filled, 1) ? A * rhoF : 0;
    var kgIns = insT > 0 ? Math.PI / 4 * (Math.pow(row.od + 2 * insT, 2) - Math.pow(row.od, 2)) / 1e6 * insD : 0;
    var kgTotal = kgPipe + kgFluid + kgIns + extra;
    var w = kgTotal * GRAV / 1000;                                  // N/mm
    var I = Math.PI * (Math.pow(row.od, 4) - Math.pow(idMm, 4)) / 64; // mm⁴
    var Z = 2 * I / row.od;                                          // mm³
    var Lstress = Math.sqrt(8 * S * Z / Math.max(w, 1e-6));          // mm
    var Ldefl = Math.pow(384 * Emod * I * sag / (5 * Math.max(w, 1e-6)), 0.25);
    var L = Math.min(Lstress, Ldefl) / 1000;                         // m
    var governs = Ldefl < Lstress ? 'خمش/افتادگی مجاز' : 'تنش خمشی مجاز';
    var warns = [], notes = [], steps = [];
    if (!(L > 0)) return { err: 'ورودی‌ها کامل نیست.', warns: [], notes: [] };
    if (L > 12) warns.push('فاصله محاسبه‌شده (' + r(L, 2) + ' m) از رویه‌های متعارف بزرگ‌تر است — محدودیت ۶–۸ متر به‌عنوان سقف عملی اعمال شود.');
    if (L < 1.5) warns.push('فاصله کمتر از ۱٫۵ متر — بارگذاری یا عایق غیرعادی؛ بازبینی ورودی‌ها.');
    steps.push({ label: 'وزن واحد طول', expr: 'w = (لوله + سیال + عایق)', value: r(kgTotal, 1) + ' kg/m' });
    steps.push({ label: 'ممان اینرسی مقطع', expr: 'I = π(OD⁴ − ID⁴)/64', value: r(I / 1e6, 2) + ' cm⁴' });
    steps.push({ label: 'معیار تنش', expr: 'L = √(۸·S·Z / w)', value: r(Lstress / 1000, 2) + ' m' });
    steps.push({ label: 'معیار افتادگی', expr: 'L = ⁴√(۳۸۴·E·I·δ / ۵w)', value: r(Ldefl / 1000, 2) + ' m' });
    notes.push('فاصله ساپورت: کمینه دو معیار «تنش خمشی» و «افتادگی مجاز» — B31.3 جدول فاصله ندارد؛ رویه B31.1 §121.5 و MSS SP-69 مرجع است.');
    notes.push('برای خطوط عایق‌دار و سرویس‌های داغ، فاصله را با مهندس استرس و الزامات پروژه کنترل کنید.');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'فاصله ساپورت', value: r(L, 2), unit: 'm', tone: 'primary' },
        { label: 'معیار حاکم', value: governs },
        { label: 'وزن واحد طول', value: r(kgTotal, 1), unit: 'kg/m' },
        { label: 'وزن لوله خالی', value: r(kgPipe, 2), unit: 'kg/m' },
        { label: 'افتادگی مجاز', value: r(sag, 1), unit: 'mm' }
      ]
    };
  }

  /* ==================== ۱۸. انبساط حرارتی و لوپ انبساط ==================== */
  function thermalExpansion(v) {
    var L = num(v.L, 30), T1 = num(v.T1, 20), T2 = num(v.T2, 150);
    var alpha = num(v.alpha, 0.012);
    var Emod = num(v.Emod, 200000), OD = num(v.OD, 168.3), sig = num(v.sig, 120);
    var dT = T2 - T1;
    var dL = alpha * L * dT;                       // mm
    var absD = Math.abs(dL);
    var leg = Math.sqrt(3 * Emod * OD * absD / Math.max(sig, 1));  // mm
    var warns = [], notes = [], steps = [];
    if (Math.abs(dT) < 1) return { err: 'اختلاف دمای طراحی خیلی کم است.', warns: [], notes: [] };
    if (leg > 20000) warns.push('طول لوپ بسیار زیاد است — استفاده از جوش انبساطی (Expansion Joint) یا مسیرگذاری مجدد بررسی شود.');
    steps.push({ label: 'انبساط آزاد', expr: 'ΔL = α · L · ΔT', value: r(dL, 1) + ' mm' });
    steps.push({ label: 'طول پایه لوپ', expr: 'L_leg = √(۳·E·OD·Δ / σ_allow)', value: r(leg / 1000, 2) + ' m' });
    steps.push({ label: 'عرض لوپ', expr: 'W ≈ L_leg / ۲', value: r(leg / 2000, 2) + ' m' });
    steps.push({ label: 'طول کل لوله لوپ', expr: '≈ ۲·L_leg + W', value: r((2 * leg + leg / 2) / 1000, 1) + ' m' });
    notes.push('مدل تیر یک‌سر-گیردار (Guided Cantilever / Kellogg) — برای تحلیل نهایی، انعطاف‌پذیری با CAESAR II بررسی شود.');
    notes.push('α فولاد کربنی ≈ ۰٫۰۱۲ mm/m·°C؛ برای استنلس ۳۱۶ حدود ۰٫۰۱۶ و برای کوپر-نیکل متفاوت است.');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'انبساط آزاد', value: r(dL, 1), unit: 'mm', tone: 'primary' },
        { label: 'طول پایه لوپ', value: r(leg / 1000, 2), unit: 'm', tone: 'ok' },
        { label: 'عرض لوپ', value: r(leg / 2000, 2), unit: 'm' },
        { label: 'طول کل لوله لوپ', value: r((2 * leg + leg / 2) / 1000, 1), unit: 'm' },
        { label: 'ΔT', value: r(dT, 0), unit: '°C' }
      ]
    };
  }

  /* ==================== ۱۹. چک افت فشار خط شیر اطمینان (API 520/521) ==================== */
  function psvLineCheck(v) {
    var set = num(v.Pset, 10), over = num(v.over, 10), mode = v.mode || 'inlet';
    var W = num(v.W, 1000), M = num(v.M, 29), Z = num(v.Z, 1), T = num(v.T, 60) + 273.15;
    var mu = num(v.mu, 0.02), rough = num(v.rough, 0.045);
    var L = num(v.L, 20), Kloc = num(v.K, 0);
    var row = pipeRow(v.nps), rs = resolveSch(row, v.sch);
    var idMm = row.od - 2 * rs.wt, D = idMm / 1000;
    var P1 = set * (1 + over / 100) + 1.01325;                     // bara
    var rho = P1 * 1e5 * M / (8314.46 * T * Z);                    // kg/m³
    var A = Math.PI * D * D / 4;
    var Qs = (W / 3600) / rho;                                     // m³/s
    var vel = Qs / A;
    var Re = rho * vel * D / (mu / 1000);
    var f = darcyF(Re, (rough / 1000) / D);
    var dP = (f * (L / D) + Kloc + 1.5) * rho * vel * vel / 2;     // Pa
    var limit = mode === 'inlet' ? 3 : 10;
    var pct = dP / (set * 1e5) * 100;
    var warns = [], notes = [], steps = [];
    if (!(set > 0) || !(W > 0)) return { err: 'فشار تنظیم و دبی ریلیف را وارد کنید.', warns: [], notes: [] };
    if (pct > limit) warns.push('افت فشار ' + r(pct, 1) + '٪ از فشار تنظیم بیشتر از حد مجاز ' + limit + '٪ است — سایز خط را بزرگ کنید یا طول/زانوها را کاهش دهید.');
    if (vel > 0.7 * 340) warns.push('سرعت گاز نزدیک سرعت صوت است (' + r(vel, 0) + ' m/s) — سایزینگ خط تخلیه باید با جریان تراکم‌پذیر انجام شود.');
    steps.push({ label: 'فشار ورودی', expr: 'P1 = P_set × (۱ + اضافه‌فشار) + ۱٫۰۱۳', value: r(P1, 2) + ' bara' });
    steps.push({ label: 'چگالی گاز', expr: 'ρ = P·M / (R·T·Z)', value: r(rho, 3) + ' kg/m³' });
    steps.push({ label: 'سرعت در خط', expr: 'v = (W/ρ) / A', value: r(vel, 1) + ' m/s' });
    steps.push({ label: 'افت فشار', expr: 'ΔP = (f·L/D + ΣK)·ρ·v²/۲', value: r(dP / 1e5, 3) + ' bar' });
    steps.push({ label: 'درصد نسبت به تنظیم', expr: 'ΔP / P_set × ۱۰۰', value: r(pct, 1) + '٪' });
    notes.push('قاعده پذیرش: افت فشار خط ورودی PSV ≤ ۳٪ فشار تنظیم و خط خروجی ≤ ۱۰٪ (API 520 Part II / API 521).');
    notes.push('در جریان تراکم‌پذیر طولانی، از روش‌های فشار بحرانی/ایزوترمال استفاده کنید؛ این ابزار تقریب افت فشار تراکم‌ناپذیر را برای خطوط کوتاه به‌کار می‌برد.');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'افت فشار خط', value: pct < 0.1 ? '< ۰٫۱' : r(pct, 2), unit: '٪', tone: pct <= limit ? 'ok' : 'bad' },
        { label: 'حد مجاز', value: limit + '٪' },
        { label: 'ΔP', value: r(dP / 1e5, 3), unit: 'bar' },
        { label: 'سرعت', value: r(vel, 1), unit: 'm/s' },
        { label: 'چگالی', value: r(rho, 3), unit: 'kg/m³' },
        { label: 'رینولدز', value: r(Re, 0) }
      ]
    };
  }

  /* ==================== ۲۰. جدول فشار-دما فلنج/ولو (ASME B16.5) ==================== */
  function flangePT(v) {
    var T = num(v.T, 100), cls = String(v.cls || '150'), Preq = num(v.Preq, 0);
    var arr = PT_RATINGS[cls] || PT_RATINGS['150'];
    var rating = interp(PT_TEMPS, arr, T);
    var warns = [], notes = [], steps = [];
    if (T < -29 || T > 400) warns.push('دما خارج از جدول (−۲۹ تا ۴۰۰°C) است — جدول کامل B16.5 مراجعه شود.');
    var minClass = null;
    if (Preq > 0) {
      for (var i = 0; i < PT_CLASSES.length; i++) {
        if (interp(PT_TEMPS, PT_RATINGS[PT_CLASSES[i]], T) >= Preq) { minClass = PT_CLASSES[i]; break; }
      }
      if (!minClass) warns.push('حتی کلاس ۲۵۰۰ هم برای این فشار کافی نیست — متریال با گروه بالاتر یا طرح خاص بررسی شود.');
    }
    steps.push({ label: 'گروه متریال', expr: 'ASME B16.5 Table 2-1.1 · Group 1.1', value: 'A105 / A216-WCB' });
    steps.push({ label: 'دمای طراحی', expr: 'انتخاب دو ردیف همسایه و درون‌یابی خطی', value: r(T, 0) + '°C' });
    steps.push({ label: 'فشار مجاز کلاس ' + cls, expr: 'P_rated @ T', value: r(rating, 1) + ' bar g' });
    if (Preq > 0) steps.push({ label: 'کلاس حداقل', expr: 'اولین کلاسی که P_rated ≥ P_design', value: 'Class ' + (minClass || '—') });
    notes.push('ASME B16.5، گروه ۱٫۱ (کربن استیل) — دماهای جدول: ۳۸، ۵۰، ۱۰۰، ۱۵۰، ۲۰۰، ۳۰۰ و ۴۰۰°C؛ درون‌یابی خطی مجاز است.');
    notes.push('برای استنلس، آلیاژی و کلاس‌های بالاتر از ۴۰۰°C باید جدول همان گروه متریال مراجعه شود؛ B16.34 برای ولوها مرجع است.');
    notes.push('این جدول فشار کاری مجاز است، نه فشار تست؛ تست سازنده ۱٫۵ برابر رتبه کلاس ۱۵۰ در ۳۸°C است.');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'فشار مجاز در دمای طراحی', value: r(rating, 1), unit: 'bar g', tone: 'primary' },
        { label: 'کلاس انتخابی', value: 'Class ' + cls },
        { label: 'کلاس حداقل مورد نیاز', value: minClass ? 'Class ' + minClass : '—', tone: minClass ? 'ok' : 'bad' },
        { label: 'نسبت به نیاز', value: Preq > 0 ? r(rating / Preq * 100, 0) + '٪' : '—' }
      ],
      table: {
        head: ['دما (°C)', 'کلاس ' + cls + ' (bar g)'].concat(Preq > 0 ? ['وضعیت'] : []),
        rows: PT_TEMPS.map(function (t) {
          var vv = interp(PT_TEMPS, arr, t);
          var row = [String(t), r(vv, 1)];
          if (Preq > 0) row.push(vv >= Preq ? 'کافی' : 'کم');
          return row;
        })
      }
    };
  }

  /* ==================== ۲۱. جدول بخار اشباع و سایزینگ خط بخار ==================== */
  function steamTable(v) {
    var P = num(v.P, 10);
    var s = steamAt(P);
    var W = num(v.W, 0);
    var warns = [], notes = [], steps = [];
    if (!(P > 0)) return { err: 'فشار مطلق بخار را وارد کنید.', warns: [], notes: [] };
    var rho = 1 / s.vg;
    steps.push({ label: 'دمای اشباع', expr: 'T_sat @ P', value: r(s.t, 1) + ' °C' });
    steps.push({ label: 'حجم مخصوص بخار', expr: 'v_g', value: r(s.vg, 4) + ' m³/kg' });
    steps.push({ label: 'گرمای نهان', expr: 'h_fg = h_g − h_f', value: r(s.hfg, 0) + ' kJ/kg' });
    var rec = null;
    if (W > 0) {
      var Qs = (W * s.vg) / 3600;                 // m³/s
      var vLim = 30;                               // m/s پیشنهادی برای بخار اشباع
      for (var i = 0; i < PIPE_DATA.length; i++) {
        var rs = resolveSch(PIPE_DATA[i], '40');
        var idm = PIPE_DATA[i].od - 2 * rs.wt;
        var A = Math.PI * Math.pow(idm / 2000, 2);
        if (Qs / A <= vLim) { rec = 'NPS ' + PIPE_DATA[i].nps; break; }
      }
      steps.push({ label: 'سایز پیشنهادی خط', expr: 'v = (W·v_g) / A ≤ ۳۰ m/s', value: rec || '—' });
      notes.push('سرعت پیشنهادی بخار اشباع: ۲۰–۳۰ m/s در خطوط اصلی و ۱۰–۱۵ m/s در خطوط فرعی.');
    }
    if (!s.exact) warns.push('فشار خارج از بازه جدول (۰٫۵ تا ۴۰ bar) است — مقدار مرزی گزارش شده؛ جدول بخار کامل بررسی شود.');
    notes.push('جدول اشباع بر پایه IAPWS-IF97 با درون‌یابی خطی بین ردیف‌ها؛ برای طراحی دقیق از جدول کامل استفاده کنید.');
    return {
      warns: warns, notes: notes, steps: steps,
      kpis: [
        { label: 'دمای اشباع', value: r(s.t, 1), unit: '°C', tone: 'primary' },
        { label: 'حجم مخصوص v_g', value: r(s.vg, 4), unit: 'm³/kg' },
        { label: 'چگالی بخار', value: r(rho, 3), unit: 'kg/m³' },
        { label: 'آنتالپی مایع h_f', value: r(s.hf, 0), unit: 'kJ/kg' },
        { label: 'گرمای نهان h_fg', value: r(s.hfg, 0), unit: 'kJ/kg' },
        { label: 'آنتالپی بخار h_g', value: r(s.hg, 0), unit: 'kJ/kg' },
        { label: 'سایز پیشنهادی خط', value: rec || '—', tone: rec ? 'ok' : '' }
      ],
      table: {
        head: ['P (bar a)', 'T_sat (°C)', 'v_g (m³/kg)', 'h_f (kJ/kg)', 'h_fg (kJ/kg)'],
        rows: STEAM_SAT.map(function (x) {
          return [String(x.p), String(x.t), String(x.vg), String(x.hf), String(x.hfg)];
        }),
        highlight: function (row) { return Math.abs(parseFloat(row[0]) - P) < 1e-6; }
      }
    };
  }

  /* ---------- افزودن دسته‌های واحد (v1.2) ---------- */
  (function () {
    var extra = {
      velocity: {
        name: 'سرعت', base: 'ms', list: [
          { id: 'ms', name: 'متر بر ثانیه (m/s)', f: 1 },
          { id: 'ftmin', name: 'فوت بر دقیقه (ft/min)', f: 0.00508 },
          { id: 'kmh', name: 'کیلومتر بر ساعت (km/h)', f: 0.277778 }
        ]
      },
      massflow: {
        name: 'دبی جرمی', base: 'kgh', list: [
          { id: 'kgh', name: 'کیلوگرم بر ساعت (kg/h)', f: 1 },
          { id: 'kgs', name: 'کیلوگرم بر ثانیه (kg/s)', f: 3600 },
          { id: 'tonh', name: 'تن بر ساعت (t/h)', f: 1000 },
          { id: 'lbh', name: 'پوند بر ساعت (lb/h)', f: 0.4535924 }
        ]
      },
      density: {
        name: 'چگالی', base: 'kgm3', list: [
          { id: 'kgm3', name: 'کیلوگرم بر متر مکعب (kg/m³)', f: 1 },
          { id: 'gl', name: 'گرم بر لیتر (g/L)', f: 1 },
          { id: 'lbft3', name: 'پوند بر فوت مکعب (lb/ft³)', f: 16.01846 },
          { id: 'sg', name: 'وزن مخصوص (نسبت به آب)', f: 1000 }
        ]
      },
      viscosity: {
        name: 'ویسکوزیته', base: 'cp', list: [
          { id: 'cp', name: 'سانتی‌پواز (cP)', f: 1 },
          { id: 'pas', name: 'پاسکال ثانیه (Pa·s)', f: 1000 },
          { id: 'cst', name: 'سانتی‌استوک (cSt)', f: 1 }
        ]
      },
      power: {
        name: 'توان', base: 'kW', list: [
          { id: 'kW', name: 'کیلووات (kW)', f: 1 },
          { id: 'W', name: 'وات (W)', f: 0.001 },
          { id: 'hp', name: 'اسب بخار (hp)', f: 0.7456999 },
          { id: 'kcalh', name: 'کیلوکالری بر ساعت', f: 0.001163 }
        ]
      },
      energy: {
        name: 'انرژی / گرما', base: 'kJ', list: [
          { id: 'kJ', name: 'کیلوژول (kJ)', f: 1 },
          { id: 'kcal', name: 'کیلوکالری (kcal)', f: 4.1868 },
          { id: 'kWh', name: 'کیلووات ساعت (kWh)', f: 3600 },
          { id: 'Btu', name: 'بی‌تی‌یو (Btu)', f: 1.055056 }
        ]
      },
      volume: {
        name: 'حجم', base: 'm3', list: [
          { id: 'm3', name: 'متر مکعب (m³)', f: 1 },
          { id: 'L', name: 'لیتر (L)', f: 0.001 },
          { id: 'gal', name: 'گالن آمریکایی (gal)', f: 0.003785412 },
          { id: 'bbl', name: 'بشکه (bbl)', f: 0.1589873 },
          { id: 'ft3', name: 'فوت مکعب (ft³)', f: 0.02831685 }
        ]
      },
      head: {
        name: 'هد / ارتفاع', base: 'm', list: [
          { id: 'm', name: 'متر ستون آب (m)', f: 1 },
          { id: 'ft', name: 'فوت (ft)', f: 0.3048 },
          { id: 'bar', name: 'بار معادل (bar ≈ ۱۰٫۲ m)', f: 10.1972 },
          { id: 'psi', name: 'psi معادل (≈ ۰٫۷۰۴ m)', f: 0.70307 }
        ]
      }
    };
    for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) UNITS[k] = extra[k]; }
  })();

  /* ==================== خروجی ماژول ==================== */
  global.PTFX = {
    version: '1.2.0',
    PIPE_DATA: PIPE_DATA, FLANGE_WN: FLANGE_WN, B165: B165, BOLT_SPECS: BOLT_SPECS,
    API526: API526, VALVE_CV: VALVE_CV, MATS: MATS, GRADES: GRADES, K_FACTORS: K_FACTORS,
    FITTING_TYPES: FITTING_TYPES, UNITS: UNITS, MOTORS: MOTORS,
    cvSizing: cvSizing, lineVelocity: lineVelocity, prvSizing: prvSizing,
    pipeWeight: pipeWeight, itemWeight: itemWeight, pipePressure: pipePressure,
    travelTable: travelTable, boltTorque: boltTorque, lineDP: lineDP,
    orificeFlow: orificeFlow, pumpCalc: pumpCalc, convert: convert,
    pipeRow: pipeRow, matById: matById, darcyF: darcyF, num: num, r: r,
    // v1.2.0
    wallThickness: wallThickness, hydroTest: hydroTest, inchDia: inchDia,
    erosionVel: erosionVel, supportSpan: supportSpan, thermalExpansion: thermalExpansion,
    psvLineCheck: psvLineCheck, flangePT: flangePT, steamTable: steamTable,
    steamAt: steamAt, allowS: allowS, interp: interp, npsInch: npsInch,
    PT_TEMPS: PT_TEMPS, PT_CLASSES: PT_CLASSES, PT_RATINGS: PT_RATINGS,
    STEAM_SAT: STEAM_SAT, FIT_K: FIT_K
  };
})(typeof window !== 'undefined' ? window : this);
