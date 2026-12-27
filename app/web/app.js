/* =====================================================================
   PTF Engineering App — لایه رابط کاربری (v1.0.0)
   ===================================================================== */
(function () {
  'use strict';
  var X = window.PTFX;
  // دسترسی مقاوم به حافظه محلی (اگر WebView اجازه ندهد، حالت موقت)
  var LS = (function () {
    try {
      var s = window.localStorage;
      s.setItem('__ptf_probe', '1'); s.removeItem('__ptf_probe');
      return s;
    } catch (e) {
      var mem = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { mem[k] = String(v); },
        removeItem: function (k) { delete mem[k]; }
      };
    }
  })();
  var KEY_IN = 'ptfx.inputs.', KEY_HIST = 'ptfx.history.v1';

  /* ================= تعریف ابزارها ================= */
  var CATS = [
    { id: 'valve', name: 'ولو و کنترل فرآیند', icon: '⛭' },
    { id: 'piping', name: 'لوله، فلنج و متریال', icon: '▤' },
    { id: 'flow', name: 'جریان، پمپ و اندازه‌گیری', icon: '≈' },
    { id: 'general', name: 'ابزار عمومی', icon: '⇄' }
  ];

  function segOpts(list) { return list.map(function (x) { return { v: x[0], t: x[1] }; }); }
  function pipeOpts() {
    return X.PIPE_DATA.map(function (p) { return { v: p.nps, t: 'NPS ' + p.nps + '  ·  DN' + p.dn }; });
  }
  function matOpts() { return X.MATS.map(function (m) { return { v: m.id, t: m.name }; }); }

  var TOOLS = [];

  /* ---------- ۱. ولو کنترل ---------- */
  TOOLS.push({
    id: 'cv', cat: 'valve', icon: '⛭', name: 'سایزینگ ولو کنترل (Cv / Kv)',
    sub: 'مایع، گاز و بخار — با بررسی کاویتاسیون و جریان خفه',
    fields: [
      { k: 'fluid', label: 'سیال', type: 'select', def: 'liquid', opts: segOpts([['liquid', 'مایع'], ['gas', 'گاز'], ['steam', 'بخار']]) },
      { k: 'Q', label: 'دبی حجمی', unit: 'm³/h', type: 'num', def: 20, when: function (s) { return s.fluid !== 'steam'; }, help: 'برای گاز: دبی نرمال Nm³/h' },
      { k: 'W', label: 'دبی جرمی', unit: 'kg/h', type: 'num', def: 500, when: function (s) { return s.fluid === 'steam'; } },
      { k: 'P1', label: 'فشار ورودی P1', unit: 'bara', type: 'num', def: 8, help: 'فشار مطلق' },
      { k: 'P2', label: 'فشار خروجی P2', unit: 'bara', type: 'num', def: 4, help: 'فشار مطلق' },
      { k: 'T', label: 'دمای سیال', unit: '°C', type: 'num', def: 25 },
      { k: 'SG', label: 'وزن مخصوص', type: 'num', def: 1, step: 0.01, when: function (s) { return s.fluid !== 'steam'; }, help: 'مایع: نسبت به آب · گاز: نسبت به هوا' },
      { k: 'Pv', label: 'فشار بخار Pv', unit: 'bara', type: 'num', def: 0.032, step: 0.001, when: function (s) { return s.fluid === 'liquid'; } },
      { k: 'Pc', label: 'فشار بحرانی Pc', unit: 'bara', type: 'num', def: 220.6, when: function (s) { return s.fluid === 'liquid'; }, help: 'آب: ۲۲۰٫۶ بار' },
      { k: 'M', label: 'وزن مولکولی', unit: 'g/mol', type: 'num', def: 18, when: function (s) { return s.fluid === 'steam'; } },
      { k: 'k', label: 'نسبت گرمای ویژه k', type: 'num', def: 1.3, step: 0.01, when: function (s) { return s.fluid !== 'liquid'; } },
      { k: 'Z', label: 'ضریب تراکم Z', type: 'num', def: 1, step: 0.01, when: function (s) { return s.fluid !== 'liquid'; } },
      { k: 'xT', label: 'ضریب xT ولو', type: 'num', def: 0.7, step: 0.05, when: function (s) { return s.fluid !== 'liquid'; }, help: 'گلوب ۰٫۷ · توپی ۰٫۳' },
      { k: 'FL', label: 'ضریب FL ولو', type: 'num', def: 0.9, step: 0.05, when: function (s) { return s.fluid === 'liquid'; } },
      { k: 'visc', label: 'ویسکوزیته', unit: 'cSt', type: 'num', def: 1, when: function (s) { return s.fluid === 'liquid'; } }
    ],
    compute: function (s) { return X.cvSizing(s); }
  });

  /* ---------- ۲. سرعت خط ---------- */
  TOOLS.push({
    id: 'velocity', cat: 'valve', icon: '⇉', name: 'سرعت خط و ولو آن/آف',
    sub: 'کنترل سرعت مجاز و انتخاب سایز خط',
    fields: [
      { k: 'fluid', label: 'سیال', type: 'select', def: 'liquid', opts: segOpts([['liquid', 'مایع'], ['gas', 'گاز'], ['steam', 'بخار'], ['slurry', 'دوغاب']]) },
      { k: 'Q', label: 'دبی', unit: 'm³/h', type: 'num', def: 30 },
      { k: 'nps', label: 'سایز خط', type: 'select', def: '4"', opts: pipeOpts() },
      { k: 'sch', label: 'رده', type: 'select', def: '40', opts: segOpts([['40', 'SCH 40 / STD'], ['80', 'SCH 80 / XS'], ['160', 'SCH 160']]) },
      { k: 'manualId', label: 'قطر داخلی دستی (اختیاری)', unit: 'mm', type: 'num', def: 0 },
      { k: 'qty', label: 'تعداد ولو روی خط', type: 'num', def: 1 }
    ],
    compute: function (s) { return X.lineVelocity(s); }
  });

  /* ---------- ۳. PRV ---------- */
  TOOLS.push({
    id: 'prv', cat: 'valve', icon: '⛛', name: 'سایزینگ شیر اطمینان (PRV)',
    sub: 'API 520 / API 526 — گاز، بخار و مایع',
    fields: [
      { k: 'service', label: 'سرویس', type: 'select', def: 'gas', opts: segOpts([['gas', 'گاز'], ['steam', 'بخار'], ['liquid', 'مایع']]) },
      { k: 'W', label: 'دبی ریلیف', unit: 'kg/h', type: 'num', def: 1000, when: function (s) { return s.service !== 'liquid'; } },
      { k: 'Ql', label: 'دبی ریلیف', unit: 'L/min', type: 'num', def: 200, when: function (s) { return s.service === 'liquid'; } },
      { k: 'SG', label: 'وزن مخصوص (مایع)', type: 'num', def: 1, step: 0.01, when: function (s) { return s.service === 'liquid'; } },
      { k: 'Pset', label: 'فشار تنظیم', unit: 'barg', type: 'num', def: 10 },
      { k: 'over', label: 'اضافه‌فشار', unit: '٪', type: 'num', def: 10, help: 'معمول ۱۰٪ (آتش: ۲۱٪)' },
      { k: 'Pback', label: 'فشار پشت (Back Pressure)', unit: 'barg', type: 'num', def: 0 },
      { k: 'T', label: 'دمای ریلیف', unit: '°C', type: 'num', def: 60, when: function (s) { return s.service !== 'liquid'; } },
      { k: 'M', label: 'وزن مولکولی', unit: 'g/mol', type: 'num', def: 29, when: function (s) { return s.service !== 'liquid'; } },
      { k: 'k', label: 'نسبت k', type: 'num', def: 1.3, step: 0.01, when: function (s) { return s.service !== 'liquid'; } },
      { k: 'Z', label: 'ضریب Z', type: 'num', def: 1, step: 0.01, when: function (s) { return s.service !== 'liquid'; } },
      { k: 'Kd', label: 'ضریب Kd', type: 'num', def: 0.975, step: 0.005, help: 'شیر اطمینان ۰٫۹۷۵ · پایلوت ۰٫۹۷۰' },
      { k: 'Kb', label: 'ضریب Kb', type: 'num', def: 1, step: 0.01 },
      { k: 'Kc', label: 'ضریب Kc', type: 'num', def: 1, step: 0.01 },
      { k: 'Kw', label: 'ضریب Kw (مایع)', type: 'num', def: 1, step: 0.01, when: function (s) { return s.service === 'liquid'; } }
    ],
    compute: function (s) { return X.prvSizing(s); }
  });

  /* ---------- ۴. تراول ولو ---------- */
  TOOLS.push({
    id: 'travel', cat: 'valve', icon: '◱', name: 'جدول تراول و مشخصه ولو',
    sub: 'منحنی بازشدگی خطی، درصدی مساوی و بازشدگی سریع',
    fields: [
      { k: 'char', label: 'نوع مشخصه', type: 'select', def: 'eqp', opts: segOpts([['eqp', 'درصدی مساوی (Equal %)'], ['linear', 'خطی (Linear)'], ['qo', 'بازشدگی سریع (Quick Open)']]) },
      { k: 'cvMax', label: 'Cv حداکثر ولو', type: 'num', def: 100 },
      { k: 'Q100', label: 'دبی در ۱۰۰٪ بازشدگی', unit: 'm³/h', type: 'num', def: 100 }
    ],
    compute: function (s) { return X.travelTable(s); }
  });

  /* ---------- ۵. وزن لوله ---------- */
  TOOLS.push({
    id: 'pipeweight', cat: 'piping', icon: '▭', name: 'وزن لوله و جدول رده',
    sub: 'ASME B36.10M / B36.19M — وزن متر، شاخه و تناژ',
    fields: [
      { k: 'nps', label: 'سایز لوله', type: 'select', def: '6"', opts: pipeOpts() },
      { k: 'sch', label: 'رده (Schedule)', type: 'select', def: '40', opts: segOpts([['40', 'SCH 40 / STD'], ['80', 'SCH 80 / XS'], ['160', 'SCH 160'], ['5S', 'SCH 5S'], ['10S', 'SCH 10S']]) },
      { k: 'mat', label: 'متریال', type: 'select', def: 'cs', opts: matOpts() },
      { k: 'len', label: 'طول شاخه', unit: 'm', type: 'num', def: 12 },
      { k: 'qty', label: 'تعداد شاخه', type: 'num', def: 1 }
    ],
    compute: function (s) { return X.pipeWeight(s); }
  });

  /* ---------- ۶. MTO (رندر سفارشی) ---------- */
  TOOLS.push({
    id: 'mto', cat: 'piping', icon: '☰', name: 'سبد وزن متریال (MTO)',
    sub: 'لوله، الو، تی، فلنج و کپ با جمع‌بندی و خروجی CSV',
    custom: 'mto'
  });

  /* ---------- ۷. گشتاور فلنج ---------- */
  TOOLS.push({
    id: 'bolttorque', cat: 'piping', icon: '⌘', name: 'استادبولت و گشتاور فلنج',
    sub: 'ASME B16.5 / B18.2.2 / PCC-1 — طول، آچار و گشتاور ۳ مرحله‌ای',
    fields: [
      { k: 'nps', label: 'سایز فلنج', type: 'select', def: '6"', opts: pipeOpts().slice(0, 17) },
      { k: 'cls', label: 'کلاس فشار', type: 'select', def: '150', opts: segOpts([['150', '150#'], ['300', '300#'], ['600', '600#'], ['900', '900#'], ['1500', '1500#']]) },
      { k: 'face', label: 'نوع سطح', type: 'select', def: 'RF', opts: segOpts([['RF', 'RF (برجسته)'], ['RTJ', 'RTJ (رینگ)']]) },
      { k: 'grade', label: 'گرید پیچ', type: 'select', def: 'B7', opts: X.GRADES.map(function (g) { return { v: g.id, t: g.name }; }) },
      { k: 'stressPct', label: 'تنش هدف', unit: '٪ از تنش اثباتی', type: 'num', def: 50, help: 'PCC-1: ۵۰٪ پیشنهادی' },
      { k: 'k', label: 'روان‌کار / ضریب K', type: 'select', def: 'oil', opts: X.K_FACTORS.map(function (f) { return { v: f.id, t: f.name + ' (K=' + f.k + ')' }; }) },
      { k: 'joints', label: 'تعداد اتصال (Joint)', type: 'num', def: 1 }
    ],
    compute: function (s) { return X.boltTorque(s); }
  });

  /* ---------- ۸. تحمل فشار لوله ---------- */
  TOOLS.push({
    id: 'pressure', cat: 'piping', icon: '◉', name: 'تحمل فشار لوله (B31.3)',
    sub: 'فشار طراحی مجاز بر اساس ضخامت، متریال و دما',
    fields: [
      { k: 'nps', label: 'سایز لوله', type: 'select', def: '6"', opts: pipeOpts() },
      { k: 'sch', label: 'رده', type: 'select', def: '40', opts: segOpts([['40', 'SCH 40 / STD'], ['80', 'SCH 80 / XS'], ['160', 'SCH 160'], ['10S', 'SCH 10S']]) },
      { k: 'mat', label: 'متریال', type: 'select', def: 'cs', opts: matOpts() },
      { k: 'T', label: 'دمای طراحی', unit: '°C', type: 'num', def: 100 },
      { k: 'E', label: 'ضریب کیفیت E', type: 'select', def: '1', opts: segOpts([['1', 'بدون درز (1.00)'], ['0.95', 'ERW/EFW (0.95)'], ['0.85', 'جوش محیطی (0.85)']]) },
      { k: 'CA', label: 'خوردگی مجاز (CA)', unit: 'mm', type: 'num', def: 1.5 }
    ],
    compute: function (s) { return X.pipePressure(s); }
  });

  /* ---------- ۹. افت فشار خط ---------- */
  TOOLS.push({
    id: 'linedp', cat: 'flow', icon: '↓', name: 'افت فشار خط لوله',
    sub: 'دارسی-وایسباخ + کولبروک-وایت با افت‌های جزئی',
    fields: [
      { k: 'nps', label: 'سایز لوله', type: 'select', def: '4"', opts: pipeOpts() },
      { k: 'sch', label: 'رده', type: 'select', def: '40', opts: segOpts([['40', 'SCH 40 / STD'], ['80', 'SCH 80 / XS'], ['160', 'SCH 160']]) },
      { k: 'Q', label: 'دبی', unit: 'm³/h', type: 'num', def: 30 },
      { k: 'L', label: 'طول مسیر', unit: 'm', type: 'num', def: 100 },
      { k: 'rho', label: 'چگالی سیال', unit: 'kg/m³', type: 'num', def: 1000 },
      { k: 'mu', label: 'ویسکوزیته', unit: 'cP', type: 'num', def: 1, step: 0.01 },
      { k: 'rough', label: 'زبری لوله', unit: 'mm', type: 'num', def: 0.045, step: 0.001, help: 'فولاد ۰٫۰۴۵ · استنلس ۰٫۰۱۵' },
      { k: 'K', label: 'جمع ضرایب K دستی', type: 'num', def: 0, help: 'اضافه بر ضرایب خودکار زیر' },
      { k: 'e90', label: 'تعداد الو ۹۰°', type: 'num', def: 4, help: 'هر زانو ≈ K=۰٫۳' },
      { k: 'e45', label: 'تعداد الو ۴۵°', type: 'num', def: 0 },
      { k: 'tee', label: 'تعداد تی', type: 'num', def: 0 },
      { k: 'gate', label: 'تعداد شیر کشویی', type: 'num', def: 2 },
      { k: 'check', label: 'تعداد شیر یک‌طرفه', type: 'num', def: 1 },
      { k: 'globe', label: 'تعداد شیر گلوب', type: 'num', def: 0 },
      { k: 'ball', label: 'تعداد شیر توپی', type: 'num', def: 0 },
      { k: 'bfly', label: 'تعداد شیر پروانه‌ای', type: 'num', def: 0 },
      { k: 'dZ', label: 'اختلاف ارتفاع', unit: 'm', type: 'num', def: 0 }
    ],
    compute: function (s) { return X.lineDP(s); }
  });

  /* ---------- ۱۰. اریفیس ---------- */
  TOOLS.push({
    id: 'orifice', cat: 'flow', icon: '◎', name: 'اریفیس پلیت (ISO 5167)',
    sub: 'محاسبه دبی از افت فشار یا قطر اریفیس از دبی هدف',
    fields: [
      { k: 'mode', label: 'حالت محاسبه', type: 'select', def: 'flow', opts: segOpts([['flow', 'دبی از افت فشار'], ['dia', 'قطر اریفیس از دبی']]) },
      { k: 'tap', label: 'نوع تپ', type: 'select', def: 'flange', opts: segOpts([['flange', 'فلنجی (Flange)'], ['corner', 'گوشه‌ای (Corner)'], ['dd2', 'D-D/2']]) },
      { k: 'fluid', label: 'سیال', type: 'select', def: 'liquid', opts: segOpts([['liquid', 'مایع'], ['gas', 'گاز']]) },
      { k: 'D', label: 'قطر داخلی لوله', unit: 'mm', type: 'num', def: 100 },
      { k: 'd', label: 'قطر اریفیس', unit: 'mm', type: 'num', def: 50, when: function (s) { return s.mode === 'flow'; } },
      { k: 'Q', label: 'دبی هدف', unit: 'm³/h', type: 'num', def: 50, when: function (s) { return s.mode === 'dia'; } },
      { k: 'dP', label: 'افت فشار', unit: 'mbar', type: 'num', def: 250 },
      { k: 'rho', label: 'چگالی', unit: 'kg/m³', type: 'num', def: 1000 },
      { k: 'mu', label: 'ویسکوزیته', unit: 'cP', type: 'num', def: 1, step: 0.01 },
      { k: 'P1', label: 'فشار خط (گاز)', unit: 'bara', type: 'num', def: 10, when: function (s) { return s.fluid === 'gas'; } },
      { k: 'k', label: 'نسبت k (گاز)', type: 'num', def: 1.3, step: 0.01, when: function (s) { return s.fluid === 'gas'; } }
    ],
    compute: function (s) { return X.orificeFlow(s); }
  });

  /* ---------- ۱۱. پمپ ---------- */
  TOOLS.push({
    id: 'pump', cat: 'flow', icon: '⚙', name: 'توان پمپ و NPSH',
    sub: 'توان محوری، انتخاب موتور و حاشیه NPSH',
    fields: [
      { k: 'Q', label: 'دبی', unit: 'm³/h', type: 'num', def: 50 },
      { k: 'H', label: 'هد کل', unit: 'm', type: 'num', def: 40 },
      { k: 'rho', label: 'چگالی سیال', unit: 'kg/m³', type: 'num', def: 1000 },
      { k: 'etaP', label: 'راندمان پمپ', unit: '٪', type: 'num', def: 70 },
      { k: 'etaM', label: 'راندمان موتور', unit: '٪', type: 'num', def: 92 },
      { k: 'Ps', label: 'فشار مخزن مکش', unit: 'barg', type: 'num', def: 0 },
      { k: 'Pv', label: 'فشار بخار', unit: 'bara', type: 'num', def: 0.032, step: 0.001 },
      { k: 'Zs', label: 'ارتفاع مکش', unit: 'm', type: 'num', def: 2 },
      { k: 'Hf', label: 'افت مسیر مکش', unit: 'm', type: 'num', def: 1 },
      { k: 'NPSHr', label: 'NPSHr سازنده', unit: 'm', type: 'num', def: 3 }
    ],
    compute: function (s) { return X.pumpCalc(s); }
  });

  /* ---------- ۱۲. مبدل واحد (سفارشی) ---------- */
  TOOLS.push({
    id: 'units', cat: 'general', icon: '⇄', name: 'مبدل واحد مهندسی',
    sub: 'فشار، دبی، دما، چگالی، ویسکوزیته، توان، انرژی، حجم، هد و …',
    custom: 'units'
  });

  /* ================= ابزارهای v1.2.0 ================= */

  /* ---------- ۱۳. ضخامت دیواره لوله (B31.3) ---------- */
  TOOLS.push({
    id: 'wallthk', cat: 'piping', icon: '⧗', name: 'ضخامت دیواره لوله (B31.3)',
    sub: 'از فشار طراحی به ضخامت و انتخاب رده — با خوردگی و تلرانس کارخانه',
    fields: [
      { k: 'nps', label: 'سایز لوله', type: 'select', def: '6"', opts: pipeOpts() },
      { k: 'mat', label: 'متریال', type: 'select', def: 'cs', opts: matOpts() },
      { k: 'P', label: 'فشار طراحی', unit: 'bar g', type: 'num', def: 10 },
      { k: 'T', label: 'دمای طراحی', unit: '°C', type: 'num', def: 38 },
      { k: 'CA', label: 'خوردگی مجاز (c)', unit: 'mm', type: 'num', def: 1.5, step: 0.5, help: 'معمول ۱٫۵ میلی‌متر برای کربن استیل' },
      { k: 'add', label: 'افزایش رزوه/شیار', unit: 'mm', type: 'num', def: 0, step: 0.5, help: 'برای لوله رزوه‌ای یا شیاردار' },
      { k: 'E', label: 'ضریب کیفیت جوش E', type: 'num', def: 1, step: 0.05, help: 'بدون درز ۱٫۰ · ERW ۰٫۸۵' },
      { k: 'W', label: 'ضریب W', type: 'num', def: 1, step: 0.05, help: 'خارج از ناحیه خزش ۱٫۰' },
      { k: 'mill', label: 'تلرانس کارخانه', unit: '٪', type: 'num', def: 12.5, step: 0.5 }
    ],
    compute: function (s) { return X.wallThickness(s); }
  });

  /* ---------- ۱۴. تست هیدرواستاتیک ---------- */
  TOOLS.push({
    id: 'hydrotest', cat: 'piping', icon: '⏱', name: 'تست هیدرواستاتیک و حجم آب',
    sub: 'ASME B31.3 §345.4 — فشار تست، حجم و وزن آب خط',
    fields: [
      { k: 'P', label: 'فشار طراحی', unit: 'bar g', type: 'num', def: 10 },
      { k: 'ST_S', label: 'نسبت تنش ST/S', type: 'num', def: 1, step: 0.05, help: 'در دمای تست پایین‌تر از طراحی، ۱٫۰ بگذارید' },
      { k: 'nps', label: 'سایز خط', type: 'select', def: '6"', opts: pipeOpts() },
      { k: 'sch', label: 'رده', type: 'select', def: '40', opts: segOpts([['40', 'SCH 40 / STD'], ['80', 'SCH 80 / XS'], ['160', 'SCH 160'], ['10', 'SCH 10']]) },
      { k: 'L', label: 'طول خط', unit: 'm', type: 'num', def: 100 }
    ],
    compute: function (s) { return X.hydroTest(s); }
  });

  /* ---------- ۱۵. اینچ-دیا ---------- */
  TOOLS.push({
    id: 'inchdia', cat: 'piping', icon: '⊞', name: 'اینچ-دیا و اینچ-متر',
    sub: 'مبنای صورت‌وضعیت جوشکاری و کنترل پیمانکار',
    fields: [
      { k: 'nps', label: 'سایز', type: 'select', def: '6"', opts: pipeOpts() },
      { k: 'welds', label: 'تعداد جوش', type: 'num', def: 12 },
      { k: 'len', label: 'طول کل لوله', unit: 'm', type: 'num', def: 30 },
      { k: 'price', label: 'نرخ واحد (اختیاری)', type: 'num', def: 0, help: 'برای تخمین هزینه — به ازای هر اینچ-دیا/متر' }
    ],
    compute: function (s) { return X.inchDia(s); }
  });

  /* ---------- ۱۶. فاصله ساپورت ---------- */
  TOOLS.push({
    id: 'supportspan', cat: 'piping', icon: '⊤', name: 'فاصله ساپورت لوله',
    sub: 'کمینه معیار تنش خمشی و افتادگی مجاز — MSS SP-69 / B31.1',
    fields: [
      { k: 'nps', label: 'سایز', type: 'select', def: '6"', opts: pipeOpts() },
      { k: 'sch', label: 'رده', type: 'select', def: '40', opts: segOpts([['40', 'SCH 40 / STD'], ['80', 'SCH 80 / XS'], ['160', 'SCH 160']]) },
      { k: 'mat', label: 'متریال', type: 'select', def: 'cs', opts: matOpts() },
      { k: 'filled', label: 'پر از سیال', type: 'select', def: '1', opts: segOpts([['1', 'بله (هیدروتست/کارکرد)'], ['0', 'خیر (خالی)']]) },
      { k: 'rhoF', label: 'چگالی سیال', unit: 'kg/m³', type: 'num', def: 1000 },
      { k: 'insT', label: 'ضخامت عایق', unit: 'mm', type: 'num', def: 0 },
      { k: 'insD', label: 'چگالی عایق', unit: 'kg/m³', type: 'num', def: 120 },
      { k: 'extra', label: 'بار اضافی (سایر)', unit: 'kg/m', type: 'num', def: 0 },
      { k: 'S', label: 'تنش خمشی مجاز', unit: 'MPa', type: 'num', def: 100 },
      { k: 'sag', label: 'افتادگی مجاز', unit: 'mm', type: 'num', def: 2.5, step: 0.5 },
      { k: 'Emod', label: 'مدول الاستیسیته', unit: 'MPa', type: 'num', def: 200000 }
    ],
    compute: function (s) { return X.supportSpan(s); }
  });

  /* ---------- ۱۷. انبساط حرارتی و لوپ ---------- */
  TOOLS.push({
    id: 'expansion', cat: 'piping', icon: '↭', name: 'انبساط حرارتی و لوپ انبساط',
    sub: 'مدل Guided Cantilever (Kellogg) — طول پایه لوپ',
    fields: [
      { k: 'L', label: 'طول خط بین دو مهار', unit: 'm', type: 'num', def: 30 },
      { k: 'T1', label: 'دمای نصب', unit: '°C', type: 'num', def: 20 },
      { k: 'T2', label: 'دمای کارکرد', unit: '°C', type: 'num', def: 150 },
      { k: 'alpha', label: 'ضریب انبساط', unit: 'mm/m·°C', type: 'num', def: 0.012, step: 0.001, help: 'کربن استیل ۰٫۰۱۲ · استنلس ۰٫۰۱۶' },
      { k: 'OD', label: 'قطر خارجی لوله', unit: 'mm', type: 'num', def: 168.3 },
      { k: 'Emod', label: 'مدول الاستیسیته', unit: 'MPa', type: 'num', def: 200000 },
      { k: 'sig', label: 'تنش انبساطی مجاز', unit: 'MPa', type: 'num', def: 120, help: 'معمول ۰٫۵ تا ۰٫۸ برابر تنش مجاز' }
    ],
    compute: function (s) { return X.thermalExpansion(s); }
  });

  /* ---------- ۱۸. جدول فشار-دما فلنج ---------- */
  TOOLS.push({
    id: 'flangept', cat: 'piping', icon: '◇', name: 'فشار-دما فلنج و ولو (B16.5)',
    sub: 'کلاس ۱۵۰ تا ۲۵۰۰ — گروه متریال ۱٫۱ (کربن استیل)',
    fields: [
      { k: 'T', label: 'دمای طراحی', unit: '°C', type: 'num', def: 100 },
      { k: 'cls', label: 'کلاس فشار', type: 'select', def: '150', opts: segOpts([['150', 'Class 150'], ['300', 'Class 300'], ['400', 'Class 400'], ['600', 'Class 600'], ['900', 'Class 900'], ['1500', 'Class 1500'], ['2500', 'Class 2500']]) },
      { k: 'Preq', label: 'فشار طراحی (اختیاری)', unit: 'bar g', type: 'num', def: 0, help: 'اگر وارد شود، کلاس حداقل پیشنهاد می‌شود' }
    ],
    compute: function (s) { return X.flangePT(s); }
  });

  /* ---------- ۱۹. جدول بخار اشباع ---------- */
  TOOLS.push({
    id: 'steam', cat: 'flow', icon: '≋', name: 'جدول بخار اشباع و سایزینگ خط',
    sub: 'دمای اشباع، حجم مخصوص، گرمای نهان و انتخاب سایز خط بخار',
    fields: [
      { k: 'P', label: 'فشار مطلق بخار', unit: 'bar a', type: 'num', def: 10, step: 0.5 },
      { k: 'W', label: 'دبی بخار (اختیاری)', unit: 'kg/h', type: 'num', def: 1000 }
    ],
    compute: function (s) { return X.steamTable(s); }
  });

  /* ---------- ۲۰. سرعت فرسایشی ---------- */
  TOOLS.push({
    id: 'erosion', cat: 'flow', icon: '⇢', name: 'سرعت فرسایشی (API RP 14E)',
    sub: 'حد سرعت مجاز برای جلوگیری از فرسایش و انتخاب سایز خط',
    fields: [
      { k: 'C', label: 'ضریب C', type: 'select', def: '100', opts: segOpts([['100', '۱۰۰ — سرویس پیوسته'], ['125', '۱۲۵ — سرویس متناوب']]) },
      { k: 'rho', label: 'چگالی سیال', unit: 'kg/m³', type: 'num', def: 1.2, step: 0.1 },
      { k: 'Q', label: 'دبی حجمی (اختیاری)', unit: 'm³/h', type: 'num', def: 0, help: 'برای پیشنهاد سایز خط' }
    ],
    compute: function (s) { return X.erosionVel(s); }
  });

  /* ---------- ۲۱. چک افت خط شیر اطمینان ---------- */
  TOOLS.push({
    id: 'psvline', cat: 'valve', icon: '⇊', name: 'چک افت فشار خط شیر اطمینان',
    sub: 'قاعده ۳٪ ورودی و ۱۰٪ خروجی — API 520 / API 521',
    fields: [
      { k: 'mode', label: 'خط مورد بررسی', type: 'select', def: 'inlet', opts: segOpts([['inlet', 'خط ورودی (حد ۳٪)'], ['outlet', 'خط خروجی (حد ۱۰٪)']]) },
      { k: 'Pset', label: 'فشار تنظیم', unit: 'bar g', type: 'num', def: 10 },
      { k: 'over', label: 'اضافه‌فشار', unit: '٪', type: 'num', def: 10 },
      { k: 'W', label: 'دبی ریلیف', unit: 'kg/h', type: 'num', def: 1000 },
      { k: 'M', label: 'وزن مولکولی', unit: 'g/mol', type: 'num', def: 29 },
      { k: 'Z', label: 'ضریب Z', type: 'num', def: 0.95, step: 0.01 },
      { k: 'T', label: 'دمای سیال', unit: '°C', type: 'num', def: 60 },
      { k: 'nps', label: 'سایز خط', type: 'select', def: '6"', opts: pipeOpts() },
      { k: 'sch', label: 'رده', type: 'select', def: '40', opts: segOpts([['40', 'SCH 40 / STD'], ['80', 'SCH 80 / XS'], ['160', 'SCH 160']]) },
      { k: 'L', label: 'طول معادل خط', unit: 'm', type: 'num', def: 20 },
      { k: 'K', label: 'مجموع K زانوها/شیرها', type: 'num', def: 0, help: 'زانو ۹۰° لانگ‌رادیوس ≈ ۰٫۳ · تی ≈ ۱٫۰' },
      { k: 'mu', label: 'ویسکوزیته', unit: 'cP', type: 'num', def: 0.02, step: 0.01 }
    ],
    compute: function (s) { return X.psvLineCheck(s); }
  });


  function toolById(id) { for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].id === id) return TOOLS[i]; return null; }
  function catById(id) { for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i]; return CATS[0]; }

  /* ================= وضعیت ================= */
  function loadInputs(tool) {
    var st = {};
    (tool.fields || []).forEach(function (f) { st[f.k] = f.def; });
    try {
      var raw = JSON.parse(LS.getItem(KEY_IN + tool.id) || '{}');
      Object.keys(raw).forEach(function (k) { if (k in st) st[k] = raw[k]; });
    } catch (e) { }
    return st;
  }
  function saveInputs(tool, st) { try { LS.setItem(KEY_IN + tool.id, JSON.stringify(st)); } catch (e) { } }

  function getHistory() { try { return JSON.parse(LS.getItem(KEY_HIST) || '[]'); } catch (e) { return []; } }
  function setHistory(h) { try { LS.setItem(KEY_HIST, JSON.stringify(h.slice(0, 80))); } catch (e) { } }

  /* ================= کمک‌های UI ================= */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function faDate(ts) {
    try {
      var d = new Date(ts);
      return d.toLocaleDateString('fa-IR') + ' — ' + d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return new Date(ts).toISOString().slice(0, 16).replace('T', ' '); }
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove('show'); }, 1900);
  }
  function copyText(txt) {
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) { toast('در حافظه کپی شد'); return true; }
    } catch (e) { }
    toast('کپی خودکار ممکن نشد — متن را دستی انتخاب کنید');
    return false;
  }

  /* ================= رندر لیست ابزارها ================= */
  function viewTools() {
    var html = '<section class="hero"><h1>میزکار محاسبات مهندسی</h1>' +
      '<p>۲۱ ابزار محاسباتی پایپینگ، ولو، ایمنی، بخار و جریان — کاملاً آفلاین و بدون نیاز به اینترنت.</p></section>' +
      '<div class="searchbox"><input id="q" type="search" placeholder="جستجوی ابزار… (مثلاً فلنج، Cv، وزن)" autocomplete="off"></div>';

    CATS.forEach(function (cat) {
      var items = TOOLS.filter(function (t) { return t.cat === cat.id; });
      if (!items.length) return;
      html += '<div class="cat" data-cat="' + cat.id + '"><h2 class="cat-title">' + cat.icon + ' ' + cat.name + '</h2><div class="grid">';
      items.forEach(function (t) {
        html += '<a class="card" href="#/tool/' + t.id + '" data-name="' + esc(t.name + ' ' + t.sub + ' ' + t.id) + '">' +
          '<span class="card-icon">' + t.icon + '</span>' +
          '<span class="card-body"><b>' + t.name + '</b><small>' + t.sub + '</small></span>' +
          '<span class="card-arrow">›</span></a>';
      });
      html += '</div></div>';
    });

    html += '<p class="footnote">محاسبات بر پایه استانداردهای IEC 60534، API 520/521/526، API RP 14E، ASME B31.1/B31.3، B16.5، B36.10M/B36.19M، B18.2.2، PCC-1، MSS SP-69، ISO 5167 و IAPWS-IF97 انجام می‌شود. نتایج برای پیش‌طراحی است و تأیید نهایی با مهندس مسئول است.</p>';
    document.getElementById('view').innerHTML = html;
    var q = document.getElementById('q');
    q.addEventListener('input', function () {
      var term = q.value.trim().toLowerCase();
      document.querySelectorAll('#view .card').forEach(function (el) {
        var hay = (el.getAttribute('data-name') || '').toLowerCase();
        el.style.display = (!term || hay.indexOf(term) >= 0) ? '' : 'none';
      });
      document.querySelectorAll('#view .cat').forEach(function (c) {
        var visible = Array.prototype.some.call(c.querySelectorAll('.card'), function (e) { return e.style.display !== 'none'; });
        c.style.display = visible ? '' : 'none';
      });
    });
    setActiveTab('tools');
    window.scrollTo(0, 0);
  }

  /* ================= رندر ابزار عمومی ================= */
  function viewTool(id) {
    var tool = toolById(id);
    if (!tool) { location.hash = '#/'; return; }
    if (tool.custom === 'units') return viewUnits(tool);
    if (tool.custom === 'mto') return viewMto(tool);

    var state = loadInputs(tool);
    var html = '<div class="toolhead"><a class="back" href="#/">‹</a><div><h1>' + tool.name + '</h1><small>' + tool.sub + '</small></div></div>';
    html += '<div class="panel"><div class="fields">';
    tool.fields.forEach(function (f) {
      var val = state[f.k];
      html += '<div class="field" data-field="' + f.k + '"><label>' + f.label + (f.unit ? ' <span class="unit">' + f.unit + '</span>' : '') + '</label>';
      if (f.type === 'select') {
        html += '<select data-k="' + f.k + '">';
        f.opts.forEach(function (o) {
          html += '<option value="' + esc(o.v) + '"' + (String(o.v) === String(val) ? ' selected' : '') + '>' + esc(o.t) + '</option>';
        });
        html += '</select>';
      } else {
        html += '<input data-k="' + f.k + '" type="number" inputmode="decimal" step="' + (f.step || 'any') + '" value="' + esc(val) + '">';
      }
      if (f.help) html += '<em class="help">' + f.help + '</em>';
      html += '</div>';
    });
    html += '</div></div><div id="results"></div>';
    document.getElementById('view').innerHTML = html;
    setActiveTab('tools');

    function applyVisibility() {
      tool.fields.forEach(function (f) {
        var el = document.querySelector('[data-field="' + f.k + '"]');
        if (!el) return;
        el.style.display = (!f.when || f.when(state)) ? '' : 'none';
      });
    }
    function recalc() {
      var res;
      try { res = tool.compute(state) || {}; } catch (e) { res = { err: 'خطا در محاسبه: ' + e.message }; }
      renderResults(res, tool, state);
    }
    document.querySelectorAll('[data-k]').forEach(function (el) {
      var ev = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, function () {
        var k = el.getAttribute('data-k');
        state[k] = el.tagName === 'SELECT' ? el.value : el.value;
        saveInputs(tool, state);
        applyVisibility();
        recalc();
      });
    });
    applyVisibility();
    recalc();
    window.scrollTo(0, 0);
  }

  function renderResults(res, tool, state) {
    var host = document.getElementById('results');
    if (!host) return;
    var html = '';
    if (res.err) {
      html += '<div class="alert bad">⛔ ' + esc(res.err) + '</div>';
      host.innerHTML = html;
      return;
    }
    if (res.kpis && res.kpis.length) {
      html += '<div class="kpi-grid">';
      res.kpis.forEach(function (k) {
        html += '<div class="kpi ' + (k.tone || '') + '"><small>' + esc(k.label) + '</small><b>' + esc(k.value) +
          (k.unit ? ' <i>' + esc(k.unit) + '</i>' : '') + '</b></div>';
      });
      html += '</div>';
    }
    if (res.warns && res.warns.length) {
      html += '<div class="alerts">';
      res.warns.forEach(function (w) { html += '<div class="alert warn">⚠ ' + esc(w) + '</div>'; });
      html += '</div>';
    }
    if (res.chart) html += chartSvg(res.chart);
    if (res.table) {
      html += '<div class="tablewrap"><table><thead><tr>';
      res.table.head.forEach(function (h) { html += '<th>' + esc(h) + '</th>'; });
      html += '</tr></thead><tbody>';
      res.table.rows.forEach(function (row) {
        var hl = res.table.highlight && res.table.highlight(row);
        html += '<tr' + (hl ? ' class="hl"' : '') + '>';
        row.forEach(function (c) { html += '<td>' + esc(c) + '</td>'; });
        html += '</tr>';
      });
      html += '</tbody></table></div>';
    }
    if (res.steps && res.steps.length) {
      html += '<details class="steps"><summary>🧮 نمایش محاسبه گام‌به‌گام (' + res.steps.length + ' گام)</summary><div class="stepbody">';
      res.steps.forEach(function (st, i) {
        html += '<div class="step"><span class="sn">' + (i + 1) + '</span><div><b>' + esc(st.label) + '</b>' +
          '<code dir="ltr">' + esc(st.expr) + '</code><em>' + esc(st.value) + '</em></div></div>';
      });
      html += '</div></details>';
    }
    if (res.notes && res.notes.length) {
      html += '<div class="notes">';
      res.notes.forEach(function (n) { html += '<p>• ' + esc(n) + '</p>'; });
      html += '</div>';
    }
    html += '<div class="actions"><button class="btn primary" data-act="save">ذخیره در تاریخچه</button>' +
      '<button class="btn" data-act="copy">کپی نتیجه</button></div>';
    host.innerHTML = html;

    host.querySelector('[data-act="save"]').addEventListener('click', function () {
      var h = getHistory();
      h.unshift({
        id: Date.now(), toolId: tool.id, title: tool.name,
        ts: Date.now(), vals: JSON.parse(JSON.stringify(state)),
        summary: summarize(res)
      });
      setHistory(h);
      toast('در تاریخچه ذخیره شد');
    });
    host.querySelector('[data-act="copy"]').addEventListener('click', function () {
      copyText(resultText(tool, res));
    });
  }

  function summarize(res) {
    return (res.kpis || []).slice(0, 3).map(function (k) { return k.label + ': ' + k.value + (k.unit ? ' ' + k.unit : ''); }).join(' | ');
  }
  function resultText(tool, res) {
    var lines = ['▣ ' + tool.name];
    (res.kpis || []).forEach(function (k) { lines.push('• ' + k.label + ': ' + k.value + (k.unit ? ' ' + k.unit : '')); });
    (res.warns || []).forEach(function (w) { lines.push('⚠ ' + w); });
    lines.push('— ابزار محاسبات مهندسی پیشرو تجهیز فرتاک (pishtaj.ir)');
    return lines.join('\n');
  }

  /* ================= نمودار خطی SVG ================= */
  function chartSvg(ch) {
    var pts = [];
    ch.series.forEach(function (s) { s.points.forEach(function (p) { pts.push(p); }); });
    if (!pts.length) return '';
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    var minY = 0, maxY = Math.max.apply(null, ys) * 1.1 || 1;
    var W = 320, H = 180, P = 34;
    function sx(x) { return P + (x - minX) / (maxX - minX || 1) * (W - P - 10); }
    function sy(y) { return H - P + 14 - (y - minY) / (maxY - minY || 1) * (H - P - 22); }
    var out = '<div class="chartcard"><svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" preserveAspectRatio="none">';
    for (var g = 0; g <= 4; g++) {
      var yv = minY + (maxY - minY) * g / 4, yy = sy(yv);
      out += '<line x1="' + P + '" y1="' + yy + '" x2="' + (W - 10) + '" y2="' + yy + '" class="grid"/>' +
        '<text x="' + (P - 4) + '" y="' + (yy + 3) + '" class="axis" text-anchor="end">' + Math.round(yv) + '</text>';
    }
    for (var i = 0; i <= 5; i++) {
      var xv = minX + (maxX - minX) * i / 5;
      out += '<text x="' + sx(xv) + '" y="' + (H - P + 28) + '" class="axis" text-anchor="middle">' + Math.round(xv) + '</text>';
    }
    ch.series.forEach(function (s) {
      var d = s.points.map(function (p, i) { return (i ? 'L' : 'M') + sx(p[0]).toFixed(1) + ' ' + sy(p[1]).toFixed(1); }).join(' ');
      out += '<path d="' + d + '" class="line"/>';
    });
    out += '<text x="' + (W - 10) + '" y="' + (H - P + 28) + '" class="axis" text-anchor="end">' + esc(ch.xLabel || '') + '</text>';
    out += '</svg><p class="chartcap">' + esc(ch.series[0].name) + ' — ' + esc(ch.yLabel || '') + '</p></div>';
    return out;
  }

  /* ================= ابزار MTO (سفارشی) ================= */
  function viewMto(tool) {
    var items = [];
    try { items = JSON.parse(LS.getItem('ptfx.mto') || '[]'); } catch (e) { }
    var st = { type: 'pipe', nps: '6"', sch: '40', mat: 'cs', len: 12, qty: 1, cls: '150' };
    var types = X.FITTING_TYPES;
    var html = '<div class="toolhead"><a class="back" href="#/">‹</a><div><h1>' + tool.name + '</h1><small>' + tool.sub + '</small></div></div>';
    html += '<div class="panel"><div class="fields">' +
      '<div class="field"><label>نوع آیتم</label><select id="mType">' +
      types.map(function (t) { return '<option value="' + t.id + '">' + t.name + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>سایز</label><select id="mNps">' + pipeOpts().map(function (o) { return '<option value="' + esc(o.v) + '"' + (o.v === '6"' ? ' selected' : '') + '>' + o.t + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>رده</label><select id="mSch"><option value="40">SCH 40 / STD</option><option value="80">SCH 80 / XS</option><option value="160">SCH 160</option><option value="10S">SCH 10S</option></select></div>' +
      '<div class="field"><label>کلاس فشار (فلنج)</label><select id="mCls"><option value="150">150#</option><option value="300">300#</option><option value="600">600#</option><option value="900">900#</option><option value="1500">1500#</option></select></div>' +
      '<div class="field"><label>متریال</label><select id="mMat">' + matOpts().map(function (o) { return '<option value="' + o.v + '">' + o.t + '</option>'; }).join('') + '</select></div>' +
      '<div class="field" id="fLen"><label>طول (متر) <span class="unit">m</span></label><input id="mLen" type="number" inputmode="decimal" value="12"></div>' +
      '<div class="field"><label>تعداد <span class="unit">عدد</span></label><input id="mQty" type="number" inputmode="decimal" value="1"></div>' +
      '</div><div class="actions"><button class="btn primary" id="mAdd">+ افزودن به سبد</button></div></div>';
    html += '<div id="mList"></div>';
    document.getElementById('view').innerHTML = html;
    setActiveTab('tools');

    function persist() { try { LS.setItem('ptfx.mto', JSON.stringify(items)); } catch (e) { } }
    function renderList() {
      var host = document.getElementById('mList');
      if (!items.length) {
        host.innerHTML = '<div class="panel empty">سبد خالی است. آیتم‌ها را اضافه کنید تا وزن کل و خروجی CSV ساخته شود.</div>';
        return;
      }
      var total = items.reduce(function (a, b) { return a + b.total; }, 0);
      var out = '<div class="kpi-grid"><div class="kpi primary"><small>وزن کل سبد</small><b>' + X.r(total, 1) + ' <i>kg</i></b></div>' +
        '<div class="kpi ok"><small>تناژ</small><b>' + X.r(total / 1000, 3) + ' <i>ton</i></b></div>' +
        '<div class="kpi"><small>تعداد ردیف</small><b>' + items.length + '</b></div></div>';
      out += '<div class="tablewrap"><table><thead><tr><th>#</th><th>شرح</th><th>واحد (kg)</th><th>تعداد</th><th>وزن کل (kg)</th><th></th></tr></thead><tbody>';
      items.forEach(function (it, i) {
        out += '<tr><td>' + (i + 1) + '</td><td>' + esc(it.name) + '</td><td>' + X.r(it.each, 2) + '</td><td>' +
          (it.len ? it.len + ' m × ' : '') + it.qty + '</td><td><b>' + X.r(it.total, 1) + '</b></td>' +
          '<td><button class="x" data-del="' + i + '">×</button></td></tr>';
      });
      out += '</tbody></table></div>';
      out += '<div class="actions"><button class="btn" id="mCsv">کپی CSV</button><button class="btn danger" id="mClear">پاک کردن سبد</button></div>';
      host.innerHTML = out;
      host.querySelectorAll('[data-del]').forEach(function (b) {
        b.addEventListener('click', function () {
          items.splice(parseInt(b.getAttribute('data-del'), 10), 1); persist(); renderList();
        });
      });
      document.getElementById('mCsv').addEventListener('click', function () {
        var csv = '\uFEFFRow,Description,UnitWeightKg,Qty,TotalKg\n' + items.map(function (it, i) {
          return [i + 1, '"' + it.name + '"', X.r(it.each, 3), it.len ? it.len + 'x' + it.qty : it.qty, X.r(it.total, 2)].join(',');
        }).join('\n');
        copyText(csv);
      });
      document.getElementById('mClear').addEventListener('click', function () { items = []; persist(); renderList(); });
    }

    document.getElementById('mType').addEventListener('change', function () {
      var t = this.value;
      document.getElementById('fLen').style.display = (t === 'pipe') ? '' : 'none';
    });
    document.getElementById('mAdd').addEventListener('click', function () {
      var vals = {
        type: document.getElementById('mType').value,
        nps: document.getElementById('mNps').value,
        sch: document.getElementById('mSch').value,
        cls: document.getElementById('mCls').value,
        mat: document.getElementById('mMat').value,
        len: parseFloat(document.getElementById('mLen').value) || 0,
        qty: parseFloat(document.getElementById('mQty').value) || 1
      };
      var w = X.itemWeight(vals);
      if (!w || !(w.each > 0)) { toast('برای این ترکیب داده وزنی موجود نیست'); return; }
      items.push(w); persist(); renderList(); toast('به سبد اضافه شد');
    });
    renderList();
    window.scrollTo(0, 0);
  }

  /* ================= مبدل واحد (سفارشی) ================= */
  function viewUnits(tool) {
    var cats = Object.keys(X.UNITS);
    var cur = LS.getItem('ptfx.unitcat') || 'pressure';
    if (cats.indexOf(cur) < 0) cur = 'pressure';
    var html = '<div class="toolhead"><a class="back" href="#/">‹</a><div><h1>' + tool.name + '</h1><small>' + tool.sub + '</small></div></div>';
    html += '<div class="panel"><div class="field"><label>دسته واحد</label><select id="uCat">' +
      cats.map(function (c) { return '<option value="' + c + '"' + (c === cur ? ' selected' : '') + '>' + X.UNITS[c].name + '</option>'; }).join('') +
      '</select></div></div>';
    html += '<div id="uBody"></div>';
    document.getElementById('view').innerHTML = html;
    setActiveTab('tools');

    function render() {
      var cat = document.getElementById('uCat').value;
      LS.setItem('ptfx.unitcat', cat);
      var c = X.UNITS[cat];
      var body = '<div class="panel"><div class="fields">' +
        '<div class="field"><label>مقدار</label><input id="uVal" type="number" inputmode="decimal" value="1"></div>' +
        '<div class="field"><label>از واحد</label><select id="uFrom">' + c.list.map(function (u) { return '<option value="' + u.id + '">' + u.name + '</option>'; }).join('') + '</select></div>' +
        '</div></div><div class="tablewrap"><table><thead><tr><th>واحد</th><th>مقدار معادل</th></tr></thead><tbody id="uRows"></tbody></table></div>';
      document.getElementById('uBody').innerHTML = body;
      function upd() {
        var val = parseFloat(document.getElementById('uVal').value) || 0;
        var from = document.getElementById('uFrom').value;
        var rows = '';
        c.list.forEach(function (u) {
          var v = X.convert(cat, from, u.id, val);
          rows += '<tr' + (u.id === from ? ' class="hl"' : '') + '><td>' + u.name + '</td><td><b>' + X.r(v, 4) + '</b></td></tr>';
        });
        document.getElementById('uRows').innerHTML = rows;
      }
      document.getElementById('uVal').addEventListener('input', upd);
      document.getElementById('uFrom').addEventListener('change', upd);
      upd();
    }
    document.getElementById('uCat').addEventListener('change', render);
    render();
    window.scrollTo(0, 0);
  }

  /* ================= تاریخچه ================= */
  function viewHistory() {
    var h = getHistory();
    var html = '<section class="hero"><h1>تاریخچه محاسبات</h1><p>نتایج ذخیره‌شده روی همین دستگاه نگه‌داری می‌شوند (بدون ارسال به سرور).</p></section>';
    if (!h.length) {
      html += '<div class="panel empty">هنوز محاسبه‌ای ذخیره نشده است. در هر ابزار دکمه «ذخیره در تاریخچه» را بزنید.</div>';
    } else {
      html += '<div class="histlist">';
      h.forEach(function (e, i) {
        html += '<div class="histitem"><div class="histmain" data-open="' + i + '"><b>' + esc(e.title) + '</b><small>' + esc(e.summary || '') + '</small><em>' + faDate(e.ts) + '</em></div>' +
          '<button class="x" data-hdel="' + i + '">×</button></div>';
      });
      html += '</div><div class="actions"><button class="btn danger" id="hClear">پاک کردن همه</button></div>';
    }
    document.getElementById('view').innerHTML = html;
    setActiveTab('history');
    document.querySelectorAll('[data-open]').forEach(function (el) {
      el.addEventListener('click', function () {
        var e = h[parseInt(el.getAttribute('data-open'), 10)];
        if (!e) return;
        try { LS.setItem(KEY_IN + e.toolId, JSON.stringify(e.vals)); } catch (err) { }
        location.hash = '#/tool/' + e.toolId;
      });
    });
    document.querySelectorAll('[data-hdel]').forEach(function (el) {
      el.addEventListener('click', function () {
        var i = parseInt(el.getAttribute('data-hdel'), 10);
        var hh = getHistory(); hh.splice(i, 1); setHistory(hh); viewHistory();
      });
    });
    if (document.getElementById('hClear')) {
      document.getElementById('hClear').addEventListener('click', function () { setHistory([]); viewHistory(); });
    }
    window.scrollTo(0, 0);
  }

  /* ================= درباره ================= */
  function viewAbout() {
    document.getElementById('view').innerHTML =
      '<section class="hero"><h1>درباره این اپلیکیشن</h1>' +
      '<p>نسخه <b>۱٫۲٫۰</b> — میزکار محاسبات مهندسی شرکت <b>پیشرو تجهیز فرتاک</b></p></section>' +
      '<div class="panel"><h3>چه چیزهایی داخل اپ است؟</h3>' +
      '<p><b>۲۱ ابزار</b> در چهار دسته: ولو و ایمنی (Cv/Kv، PRV، سرعت خط، تراول ولو، چک خط PSV)، پایپینگ و متریال (ضخامت دیواره B31.3، تست هیدرواستاتیک، وزن و رده لوله، فاصله ساپورت، انبساط حرارتی و لوپ، فشار-دما فلنج B16.5، اینچ-دیا، MTO، گشتاور فلنج، تحمل فشار)، جریان (افت فشار خط، اریفیس ISO 5167، جدول بخار اشباع، سرعت فرسایشی API RP 14E، توان پمپ/NPSH) و ابزار عمومی (مبدل واحد با ۱۵ دسته).</p>' +
      '<h3>تازه در نسخه ۱٫۲٫۰</h3><ul>' +
      '<li>ضخامت دیواره لوله از فشار طراحی + انتخاب خودکار رده با تلرانس ۱۲٫۵٪</li>' +
      '<li>تست هیدرواستاتیک: فشار تست، حجم و وزن آب و حجم هر متر خط</li>' +
      '<li>جدول فشار-دما فلنج و ولو ASME B16.5 (کلاس ۱۵۰ تا ۲۵۰۰) با درون‌یابی دما</li>' +
      '<li>فاصله ساپورت لوله (تنش خمشی + افتادگی) و لوپ انبساط حرارتی</li>' +
      '<li>اینچ-دیا/اینچ-متر، سرعت فرسایشی API RP 14E، جدول بخار اشباع</li>' +
      '<li>چک افت فشار خط شیر اطمینان (قاعده ۳٪ ورودی / ۱۰٪ خروجی)</li>' +
      '<li>«نمایش محاسبه گام‌به‌گام»: فرمول و اعداد جای‌گذاری‌شده در هر ابزار</li>' +
      '<li>جمع خودکار ضرایب K فیتینگ‌ها در افت فشار و انتخاب نوع تپ اریفیس</li></ul>' +
      '<h3>توسعه نسبت به وب‌سایت</h3><ul>' +
      '<li>سایزینگ گاز و بخار با ضریب انبساط Y و حد جریان خفه طبق IEC 60534-2-1</li>' +
      '<li>کنترل جریان بحرانی و کاویتاسیون در مایع با ΔP مجاز و شاخص σ</li>' +
      '<li>اصلاح فرمول اوریفیس شیر اطمینان مطابق API 520 (ضریب C بر پایه k)</li>' +
      '<li>افزودن ابزارهای افت فشار خط، اریفیس ISO 5167، توان پمپ و NPSH، و مبدل واحد</li>' +
      '<li>کارکرد کامل آفلاین، تاریخچه محلی، کپی نتیجه و خروجی CSV</li></ul>' +
      '<h3>استانداردهای مرجع</h3><p>IEC 60534-2-1 · API 520/521/526 · API RP 14E · ASME B31.1 · ASME B31.3 · ASME B16.5 · ASME B18.2.2 · ASME PCC-1 · ASME B36.10M/B36.19M · ISO 5167-2 · MSS SP-69 · IAPWS-IF97 · Colebrook-White</p>' +
      '<h3>حریم خصوصی</h3><p>این اپ هیچ دسترسی اینترنتی یا مجوز حساسی ندارد؛ هیچ اطلاعاتی از دستگاه شما جمع‌آوری، ذخیره یا ارسال نمی‌شود. تاریخچه محاسبات فقط روی همین گوشی نگه‌داری می‌شود.</p>' +
      '<h3>هشدار مهندسی</h3><p class="warnbox">نتایج این اپ برای پیش‌طراحی و کنترل سریع است. انتخاب نهایی تجهیز، سایزینگ رسمی و تأیید مدارک باید توسط مهندس مسئول و با کاتالوگ سازنده انجام شود.</p>' +
      '<h3>ارتباط با ما</h3><p class="contact">تلفن: ۰۲۱-۴۶۰۸۷۶۷۹ و ۰۲۱-۹۱۰۹۹۲۴۲<br>ایمیل: info@pishtaj.ir<br>وب‌سایت: pishtaj.ir</p>' +
      '</div>';
    setActiveTab('about');
    window.scrollTo(0, 0);
  }

  /* ================= تب فعال ================= */
  function setActiveTab(tab) {
    document.querySelectorAll('.tabbar a').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-tab') === tab);
    });
  }

  /* ================= روتر ================= */
  function route() {
    var h = location.hash || '#/';
    var m = h.match(/^#\/tool\/([a-z0-9-]+)/i);
    if (m) viewTool(m[1]);
    else if (h.indexOf('#/history') === 0) viewHistory();
    else if (h.indexOf('#/about') === 0) viewAbout();
    else viewTools();
  }

  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', function () {
    route();
    // جلوگیری از بزرگ‌نمایی تصادفی و رفرش کشیدن
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  });
})();
