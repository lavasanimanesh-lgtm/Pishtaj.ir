#!/usr/bin/env node
// _tools/seo_reverse_silo.js
// Deterministic, idempotent Reverse-Silo internal link builder for pishtaj.ir.
// Connects informational Knowledge Center articles (knowledge-center/*.html)
// and sibling product pages to commercial money pages (services/products/*.html),
// brand hubs (brands/*.html), and interactive engineering tools (/tools/.../).
// Strictly preserves all UAT invariants:
//  - Never touches noindex / meta-refresh stubs
//  - Never injects <h2> inside knowledge-center/*.html (tester649)
//  - Uses data-ptf-silo="v1" marker for idempotency
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function stripHeaderFooter(html) {
  return html
    .replace(/<header[\s\S]*?<\/header>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '')
    .replace(/<nav[^>]*class="[^"]*ptf-bc[^"]*"[\s\S]*?<\/nav>/gi, '');
}

const PRODUCTS = [
  { slug: 'pinch-valve.html', label: 'خرید و استعلام قیمت پینچ ولو (شیر پینچ صنعتی)', cat: 'valves', kw: ['pinch', 'پینچ', 'اسلاری', 'دوغاب', 'ساینده', 'sleeve', 'آستین', 'سیمان', 'معدن', 'slurry'], boost: 5 },
  { slug: 'level-gauge.html', label: 'خرید لول گیج صنعتی (مغناطیسی، رفلکس و شفاف)', cat: 'inst', kw: ['level-gauge', 'لول گیج', 'گیج سطح', 'آبنما', 'رفلکس', 'reflex', 'magnetic level', 'سطح سنج شیشه', 'سطح مایع'], boost: 5 },
  { slug: 'diaphragm-seal.html', label: 'خرید دیافراگم سیل و ریموت سیل ترانسمیتر', cat: 'inst', kw: ['diaphragm-seal', 'دیافراگم سیل', 'ریموت سیل', 'remote seal', 'capillary', 'کاپیلاری', 'سیال خورنده', 'ویسکوز'], boost: 5 },
  { slug: 'displacer-level-transmitter.html', label: 'خرید لول ترانسمیتر دیسپلیسری (Displacer)', cat: 'inst', kw: ['displacer', 'دیسپلیسر', 'torque tube', 'مغروق', 'سطح مشترک', 'interface level', 'ارشمیدس', 'level-measurement'], boost: 5 },
  { slug: 'chemical-injection-package.html', label: 'خرید پکیج تزریق مواد شیمیایی (Chemical Injection Skid)', cat: 'pumps', kw: ['chemical-injection', 'تزریق مواد شیمیایی', 'اسکید تزریق', 'دمولسیفایر', 'ممانعت کننده خوردگی', 'corrosion inhibitor', 'dosing', 'دوزینگ', 'متانول'], boost: 5 },
  { slug: 'deaerator-feedwater-system.html', label: 'خرید دی‌اریتور و سیستم آب تغذیه بویلر', cat: 'steam', kw: ['deaerator', 'دی اریتور', 'دی‌اریتور', 'دی‌اریاتور', 'اکسیژن زدایی', 'آب تغذیه', 'feedwater', 'بویلر', 'بخار', 'کندانس'], boost: 5 },
  { slug: 'earthing-lightning-protection.html', label: 'خرید تجهیزات سیستم ارتینگ و حفاظت صاعقه', cat: 'elec', kw: ['earthing', 'grounding', 'lightning', 'ارتینگ', 'چاه ارت', 'صاعقه گیر', 'صاعقه', 'همبندی', 'ارستر', 'arrester', 'جوش احتراقی', 'کدولد'], boost: 5 },
  { slug: 'expansion-joints-flexible-hose.html', label: 'خرید اکسپنشن جوینت فلزی و شیلنگ استیل', cat: 'piping', kw: ['expansion', 'اکسپنشن', 'بيلوز', 'bellows', 'شیلنگ فلزی', 'flexible hose', 'انبساط حرارتی', 'ارتعاش گیر', 'ejma', 'stress'], boost: 5 },
  { slug: 'hazardous-area-cctv-access-control.html', label: 'خرید دوربین مداربسته ضدانفجار (Ex CCTV)', cat: 'elec', kw: ['cctv', 'دوربین', 'مداربسته', 'access control', 'کنترل تردد', 'پایش تصویری', 'hazardous', 'atex', 'ضدانفجار', 'zone 1'], boost: 4 },
  { slug: 'industrial-hvac-pressurization.html', label: 'خرید سیستم HVAC صنعتی و پرشرایز اتاق کنترل', cat: 'elec', kw: ['hvac', 'pressurization', 'پرشرایز', 'تهویه', 'اتاق کنترل', 'control room', 'چیلر', 'هواساز', 'bms', 'فشار مثبت'], boost: 4 },
  { slug: 'fire-alarm-fg-panel.html', label: 'خرید پنل اعلام حریق و سیستم Fire & Gas', cat: 'elec', kw: ['fire-alarm', 'اعلام حریق', 'fire and gas', 'f&g', 'دتکتور دود', 'دتکتور شعله', 'nfpa 72', 'حریق'], boost: 4 },
  { slug: 'fire-suppression-system.html', label: 'خرید سیستم اطفای حریق صنعتی (گازی، فوم و واترمیست)', cat: 'elec', kw: ['fire-suppression', 'اطفای حریق', 'اطفا', 'clean agent', 'fm200', 'novec', 'co2', 'فوم', 'اسپرینکلر'], boost: 4 },
  { slug: 'mixer-agitator.html', label: 'خرید میکسر و آگیتاتور صنعتی مخازن', cat: 'pumps', kw: ['mixer', 'agitator', 'میکسر', 'آگیتاتور', 'همزن', 'اختلاط', 'پروانه همزن', 'مخزن همزن'], boost: 4 },
  { slug: 'online-water-quality-analyzer.html', label: 'خرید آنالایزر آنلاین آب (pH، هدایت‌سنج و کدورت)', cat: 'inst', kw: ['water-quality', 'ph ', 'کدورت', 'turbidity', 'conductivity', 'هدایت سنج', 'اکسیژن محلول', 'کلر', 'تصفیه آب', 'کولینگ'], boost: 4 },
  { slug: 'process-gas-analyzer-system.html', label: 'خرید آنالایزر گاز فرآیندی و سیستم CEMS', cat: 'inst', kw: ['gas-analyzer', 'آنالایزر گاز', 'cems', 'اکسیژن سنج', 'آلایندگی', 'دودکش', 'سوخت', 'احتراق'], boost: 4 },
  { slug: 'rosemount-700xa-gas-chromatograph.html', label: 'خرید گاز کروماتوگراف صنعتی Rosemount 700XA', cat: 'inst', kw: ['chromatograph', 'کروماتوگراف', '700xa', 'ترکیبات گاز', 'ارزش حرارتی', 'btu', 'ngl', 'گاز طبیعی'], boost: 4 },
  { slug: 'positive-displacement-pump.html', label: 'خرید پمپ جابجایی مثبت (دنده‌ای، اسکرو و لوب)', cat: 'pumps', kw: ['positive-displacement', 'جابجایی مثبت', 'پمپ دنده', 'gear pump', 'پمپ لوب', 'ویسکوزیته بالا', 'قیر', 'روغن داغ'], boost: 4 },
  { slug: 'vertical-multistage-pump.html', label: 'خرید پمپ طبقاتی عمودی و بوستر پمپ صنعتی', cat: 'pumps', kw: ['multistage', 'پمپ طبقاتی', 'بوستر پمپ', 'عمودی', 'پمپ تغذیه', 'هد بالا', 'cr '], boost: 4 },
  { slug: 'thermal-mass-flowmeter.html', label: 'خرید فلومتر جرمی حرارتی گاز (Thermal Mass)', cat: 'inst', kw: ['thermal-mass', 'جرمی حرارتی', 'فلومتر گاز', 'فلر', 'هوای فشرده', 'آرگون', 'نیتروژن'], boost: 4 },
  { slug: 'ultrasonic-flowmeter.html', label: 'خرید فلومتر اولتراسونیک (کلمپ‌آن و خطی)', cat: 'inst', kw: ['ultrasonic', 'اولتراسونیک', 'التراسونیک', 'کلمپ آن', 'clamp-on', 'زمان پرواز', 'transit time'], boost: 4 },
  { slug: 'pipe-supports-spring-hangers.html', label: 'خرید ساپورت لوله و اسپرینگ هنگر صنعتی', cat: 'piping', kw: ['support', 'ساپورت لوله', 'spring hanger', 'اسپرینگ هنگر', 'کفشک', 'یوبولت', 'تنش پایپینگ', 'caesar'], boost: 4 },
  { slug: 'industrial-fan-blower.html', label: 'خرید فن سانتریفیوژ و بلوئر صنعتی (ID / FD Fan)', cat: 'pumps', kw: ['blower', 'بلوئر', 'بلوور', 'فن صنعتی', 'centrifugal fan', 'id fan', 'fd fan', 'دمنده', 'هوارسانی'], boost: 4 },

  // Core high-impression money pages
  { slug: 'a333-low-temperature-pipe.html', label: 'خرید لوله A333 دمای پایین (ASTM A333 Gr.6)', cat: 'piping', kw: ['a333', 'دمای پایین', 'ltcs', 'برودتی', 'charpy', 'تست ضربه', 'منفی 45'], boost: 3 },
  { slug: 'alloy-steel-pipe-a335.html', label: 'خرید لوله A335 آلیاژی (P11 / P22 / P91)', cat: 'piping', kw: ['a335', 'p11', 'p22', 'p91', 'p5', 'p9', 'لوله آلیاژی', 'کروم مولیبدن', 'pwht', 'خزش'], boost: 3 },
  { slug: 'seamless-pipe.html', label: 'خرید لوله مانیسمان بدون درز ASTM A106', cat: 'piping', kw: ['a106', 'مانیسمان', 'بدون درز', 'seamless', 'schedule', 'رده 40', 'رده 80', 'a53'], boost: 2 },
  { slug: 'api-5l-pipe.html', label: 'خرید لوله خط انتقال API 5L (PSL1 / PSL2)', cat: 'piping', kw: ['api 5l', 'api-5l', 'x52', 'x60', 'x65', 'x42', 'psl1', 'psl2', 'خط انتقال', 'erw', 'lsaw', 'ssaw'], boost: 2 },
  { slug: 'stainless-steel-pipe.html', label: 'خرید لوله استنلس استیل ASTM A312 (304 / 316L)', cat: 'piping', kw: ['a312', 'استنلس', '316l', '304l', 'دوپلکس', 'a790', 'زنگ نزن'], boost: 2 },
  { slug: 'welding-flanges.html', label: 'خرید فلنج صنعتی و فلنج جوشی ASME B16.5', cat: 'piping', kw: ['flange', 'فلنج', 'b16.5', 'b16.47', 'گلودار', 'weld neck', 'اسلیپون', 'lap joint', 'rtj'], boost: 2 },
  { slug: 'butt-weld-fittings.html', label: 'خرید اتصالات جوشی مانیسمان (ASME B16.9)', cat: 'piping', kw: ['b16.9', 'اتصالات جوشی', 'زانویی', 'سه راهی', 'تبدیل', 'a234', 'wpb', 'butt-weld', 'elbow'], boost: 2 },
  { slug: 'forged-fittings.html', label: 'خرید فیتینگ فورج فشار قوی ASME B16.11', cat: 'piping', kw: ['b16.11', 'فورج', 'ساکت ولد', 'socket weld', 'کلاس 3000', 'کلاس 6000', 'بوشن', 'مغزی', 'ثردولت', 'ولدوولت'], boost: 2 },
  { slug: 'industrial-gaskets.html', label: 'خرید گسکت اسپیرال واند، RTJ و کلینگریت', cat: 'piping', kw: ['gasket', 'گسکت', 'اسپیرال واند', 'spiral wound', 'کلینگریت', 'b16.20', 'آب بندی فلنج'], boost: 2 },
  { slug: 'stud-bolts-nuts.html', label: 'خرید استاد بولت و مهره صنعتی (A193 B7 / A194 2H)', cat: 'piping', kw: ['stud', 'bolt', 'استادبولت', 'استاد بولت', 'a193', 'a194', 'b7', '2h', 'گشتاور', 'torque'], boost: 2 },
  { slug: 'industrial-strainer-filter.html', label: 'خرید استرینر صنعتی (صافی Y و باسکت استرینر)', cat: 'piping', kw: ['strainer', 'استرینر', 'صافی', 'basket', 'فیلتر خط'], boost: 3 },

  { slug: 'control-valve.html', label: 'خرید کنترل ولو صنعتی (IEC 60534)', cat: 'valves', kw: ['control-valve', 'کنترل ولو', 'شیر کنترل', 'cv ', 'کاویتاسیون', 'iec 60534', 'پوزیشنر'], boost: 2 },
  { slug: 'ball-valve.html', label: 'خرید بال ولو صنعتی API 6D (ترونیون و فلوتینگ)', cat: 'valves', kw: ['ball-valve', 'بال ولو', 'شیر توپی', 'api 6d', 'api-6d', 'ترونیون', 'trunnion', 'فایرسیف'], boost: 2 },
  { slug: 'gate-valve.html', label: 'خرید گیت ولو فولادی (شیر کشویی API 600 / 602)', cat: 'valves', kw: ['gate-valve', 'گیت ولو', 'شیر کشویی', 'شیر دروازه', 'api 600', 'api-600', 'api 602', 'گوه'], boost: 2 },
  { slug: 'globe-valve.html', label: 'خرید گلوب ولو صنعتی (شیر کروی API 623)', cat: 'valves', kw: ['globe-valve', 'گلوب ولو', 'شیر کروی', 'api 623', 'تراتلینگ'], boost: 2 },
  { slug: 'butterfly-valve.html', label: 'خرید باترفلای ولو صنعتی (شیر پروانه‌ای API 609)', cat: 'valves', kw: ['butterfly', 'باترفلای', 'پروانه ای', 'api 609', 'triple offset', 'ویفری', 'لاگ'], boost: 2 },
  { slug: 'check-valve.html', label: 'خرید چک ولو صنعتی (شیر یکطرفه)', cat: 'valves', kw: ['check-valve', 'چک ولو', 'یکطرفه', 'swing check', 'dual plate', 'ضربه قوچ'], boost: 2 },
  { slug: 'psv-prv-safety-valve.html', label: 'خرید شیر اطمینان PSV / PRV (API 520 / 526)', cat: 'valves', kw: ['psv', 'prv', 'safety-valve', 'شیر اطمینان', 'api 520', 'api 526', 'set pressure', 'تخلیه فشار'], boost: 2 },
  { slug: 'valve-actuator.html', label: 'خرید اکچویتور و عملگر شیرآلات (پنوماتیک و برقی)', cat: 'valves', kw: ['actuator', 'اکچویتور', 'عملگر', 'پنوماتیک', 'fail-safe', 'سلونوئید', 'گیربکس شیر'], boost: 2 },

  { slug: 'rosemount-3051.html', label: 'خرید ترانسمیتر فشار روزمونت Rosemount 3051', cat: 'inst', kw: ['3051', 'rosemount', 'روزمونت', 'coplanar'], boost: 2 },
  { slug: 'pressure-transmitter.html', label: 'خرید ترانسمیتر فشار صنعتی (HART / Fieldbus)', cat: 'inst', kw: ['pressure-transmitter', 'ترانسمیتر فشار', '4-20ma', 'hart', 'فشارسنج'], boost: 2 },
  { slug: 'differential-pressure-transmitter.html', label: 'خرید ترانسمیتر اختلاف فشار (DP Transmitter)', cat: 'inst', kw: ['differential-pressure', 'اختلاف فشار', 'dp ', 'منیفولد'], boost: 2 },
  { slug: 'temperature-transmitter.html', label: 'خرید ترانسمیتر دما، سنسور RTD و ترموکوپل', cat: 'inst', kw: ['temperature', 'ترانسمیتر دما', 'rtd', 'pt100', 'thermocouple', 'ترموکوپل', '644', '3144'], boost: 2 },
  { slug: 'thermowell.html', label: 'خرید ترموول صنعتی (محاسبه فرکانس Wake — ASME PTC 19.3)', cat: 'inst', kw: ['thermowell', 'ترموول', 'ptc 19.3', 'غلاف دماسنج'], boost: 3 },
  { slug: 'pressure-gauge.html', label: 'خرید گیج فشار صنعتی استیل و روغنی (EN 837)', cat: 'inst', kw: ['pressure-gauge', 'گیج فشار', 'مانومتر', 'بوردون', 'en 837'], boost: 2 },
  { slug: 'radar-level-transmitter.html', label: 'خرید لول ترانسمیتر راداری (موج هدایت‌شونده و غیرتماسی)', cat: 'inst', kw: ['radar', 'رادار', 'موج هدایت', 'gwr', '80 ghz'], boost: 2 },
  { slug: 'coriolis-flowmeter.html', label: 'خرید فلومتر کوریولیس (اندازه‌گیری جرمی)', cat: 'inst', kw: ['coriolis', 'کوریولیس', 'فلومتر جرمی'], boost: 3 },
  { slug: 'magnetic-flowmeter.html', label: 'خرید فلومتر مغناطیسی (مگ‌متر صنعتی)', cat: 'inst', kw: ['magnetic-flowmeter', 'مغناطیسی', 'مگ متر', 'magmeter'], boost: 3 },
  { slug: 'vortex-flowmeter.html', label: 'خرید فلومتر ورتکس بخار و گاز', cat: 'inst', kw: ['vortex', 'ورتکس', 'فلومتر بخار'], boost: 3 },
  { slug: 'orifice-plate-flowmeter.html', label: 'خرید اوریفیس پلیت و اوریفیس فلنج (ISO 5167)', cat: 'inst', kw: ['orifice', 'اوریفیس', 'iso 5167', 'بتا'], boost: 3 },
  { slug: 'flowmeter.html', label: 'خرید فلومتر صنعتی و دبی‌سنج فرآیندی', cat: 'inst', kw: ['flowmeter', 'فلومتر', 'دبی سنج', 'دبی‌سنج'], boost: 1 },
  { slug: 'fixed-gas-detector.html', label: 'خرید دتکتور گاز ثابت صنعتی (H2S / LEL / O2)', cat: 'inst', kw: ['gas-detector', 'دتکتور گاز', 'h2s', 'lel', 'گازسنج'], boost: 3 },

  { slug: 'lv-mv-switchgear.html', label: 'خرید تابلو برق صنعتی LV و MV (IEC 61439 / 62271)', cat: 'elec', kw: ['switchgear', 'تابلو برق', 'سوییچگیر', 'mv ', 'lv ', 'arc-flash', 'آرک فلش'], boost: 2 },
  { slug: 'motor-control-center-mcc.html', label: 'خرید تابلو مرکز کنترل موتور (MCC)', cat: 'elec', kw: ['mcc', 'کنترل موتور', 'کنتاکتور', 'بی متال'], boost: 3 },
  { slug: 'industrial-circuit-breakers.html', label: 'خرید کلید قدرت صنعتی (ACB / MCCB / VCB)', cat: 'elec', kw: ['circuit-breaker', 'acb', 'mccb', 'vcb', 'کلید هوایی', 'کلید کمپکت', 'کلید خلاء', 'رله حفاظتی'], boost: 3 },
  { slug: 'power-transformer.html', label: 'خرید ترانسفورماتور قدرت و توزیع (روغنی و خشک)', cat: 'elec', kw: ['transformer', 'ترانسفورماتور', 'ترانس خشک', 'ترانس روغنی'], boost: 3 },
  { slug: 'vfd-soft-starter.html', label: 'خرید درایو VFD و سافت‌استارتر صنعتی', cat: 'elec', kw: ['vfd', 'اینورتر', 'درایو', 'سافت استارتر', 'soft-starter', 'هارمونیک'], boost: 3 },
  { slug: 'plc-control-panel.html', label: 'خرید سیستم کنترل PLC، DCS و تابلو اتوماسیون', cat: 'elec', kw: ['plc', 'dcs', 'scada', 'اسکادا', 'اتوماسیون', 's7-1500', 'profibus', 'modbus'], boost: 2 },
  { slug: 'industrial-ups-battery-charger.html', label: 'خرید UPS صنعتی و باتری شارژر نیروگاهی', cat: 'elec', kw: ['ups', 'یو پی اس', 'باتری شارژر', 'nicd', 'بانک باتری'], boost: 3 },
  { slug: 'industrial-power-instrument-cable.html', label: 'خرید کابل قدرت و کابل ابزار دقیق شیلددار', cat: 'elec', kw: ['cable', 'کابل ابزار دقیق', 'کابل قدرت', 'xlpe', 'آرموردار'], boost: 3 },
  { slug: 'cable-accessories.html', label: 'خرید گلند کابل ضدانفجار، سینی کابل و سرکابل', cat: 'elec', kw: ['گلند', 'cable gland', 'سینی کابل', 'سرکابل', 'کابلشو'], boost: 3 },
  { slug: 'explosion-proof-lighting.html', label: 'خرید چراغ ضدانفجار صنعتی LED (ATEX / IECEx)', cat: 'elec', kw: ['explosion-proof-lighting', 'چراغ ضدانفجار', 'روشنایی ضدانفجار', 'zone 2'], boost: 4 },

  { slug: 'api-610-centrifugal-pump.html', label: 'خرید پمپ سانتریفیوژ فرآیندی API 610', cat: 'pumps', kw: ['api 610', 'api-610', 'پمپ سانتریفیوژ', 'npsh', 'پروانه پمپ'], boost: 2 },
  { slug: 'ansi-process-pump.html', label: 'خرید پمپ فرآیندی شیمیایی ANSI B73.1', cat: 'pumps', kw: ['ansi', 'b73.1', 'پمپ شیمیایی', 'پمپ اسید'], boost: 3 },
  { slug: 'slurry-pump.html', label: 'خرید پمپ اسلاری معدنی و ضدسایش سنگین', cat: 'pumps', kw: ['slurry-pump', 'پمپ اسلاری', 'پمپ لجن', 'ضدسایش', 'کارخانه کنسانتره'], boost: 3 },
  { slug: 'dosing-metering-pump.html', label: 'خرید دوزینگ پمپ و مترینگ پمپ دقیق API 675', cat: 'pumps', kw: ['dosing', 'metering', 'دوزینگ پمپ', 'مترینگ پمپ', 'api 675'], boost: 3 },
  { slug: 'mechanical-seal.html', label: 'خرید مکانیکال سیل پمپ (API 682 Plan)', cat: 'pumps', kw: ['mechanical-seal', 'مکانیکال سیل', 'api 682', 'سیل پلن'], boost: 3 },
  { slug: 'screw-compressor.html', label: 'خرید کمپرسور اسکرو صنعتی (Oil-Free و روغنی)', cat: 'pumps', kw: ['screw-compressor', 'کمپرسور اسکرو', 'روغن کاری کمپرسور'], boost: 3 },
  { slug: 'reciprocating-compressor.html', label: 'خرید کمپرسور رفت‌وبرگشتی و سانتریفیوژ (API 617 / 618)', cat: 'pumps', kw: ['reciprocating', 'کمپرسور رفت', 'api 618', 'api 617', 'antisurge', 'توربوکمپرسور'], boost: 3 },
  { slug: 'instrument-air-package.html', label: 'خرید پکیج هوای ابزار دقیق و درایر جذبی', cat: 'pumps', kw: ['instrument-air', 'هوای ابزار دقیق', 'درایر', 'نقطه شبنم', 'dew point'], boost: 3 },

  { slug: 'steam-trap.html', label: 'خرید تله بخار صنعتی (استیم ترپ Spirax Sarco)', cat: 'steam', kw: ['steam-trap', 'تله بخار', 'استیم ترپ', 'کندانس', 'ترمودینامیکی'], boost: 3 },
  { slug: 'fire-tube-boiler.html', label: 'خرید بویلر فایرتیوب و دیگ بخار صنعتی', cat: 'steam', kw: ['fire-tube', 'فایرتیوب', 'دیگ بخار'], boost: 3 },
  { slug: 'water-tube-boiler.html', label: 'خرید بویلر واترتیوب نیروگاهی و پالایشگاهی', cat: 'steam', kw: ['water-tube', 'واترتیوب', 'سوپرهیتر', 'اکونومایزر'], boost: 3 },
  { slug: 'industrial-burner.html', label: 'خرید مشعل صنعتی گازسوز و دوگانه‌سوز و سیستم BMS', cat: 'steam', kw: ['burner', 'مشعل صنعتی', 'شعله'], boost: 3 },
  { slug: 'shell-tube-heat-exchanger.html', label: 'خرید مبدل حرارتی پوسته و لوله (Shell & Tube — TEMA)', cat: 'steam', kw: ['shell', 'پوسته و لوله', 'tema', 'مبدل حرارتی'], boost: 3 },
  { slug: 'plate-heat-exchanger.html', label: 'خرید مبدل حرارتی صفحه‌ای واشر‌دار و جوشی', cat: 'steam', kw: ['plate-heat', 'مبدل صفحه ای', 'مبدل صفحه‌ای', 'پلیت', 'gasketed heat', 'مبدل حرارتی'], boost: 4 },
  { slug: 'air-cooler-fin-fan.html', label: 'خرید ایرکولر و مبدل هواخنک (Fin Fan — API 661)', cat: 'steam', kw: ['air-cooler', 'ایرکولر', 'fin fan', 'api 661', 'هواخنک'], boost: 3 },
  { slug: 'pressure-vessel.html', label: 'خرید مخزن تحت فشار، درام و برج فرآیندی (ASME Sec VIII)', cat: 'steam', kw: ['vessel', 'مخزن تحت فشار', 'asme viii', 'راکتور', 'برج تقطیر', 'تفکیک گر', 'دسالتر', 'آمین', 'گلایکول'], boost: 3 }
];

const BRANDS = [
  { slug: 'atlas-copco-compressed-air.html', label: 'تامین کمپرسور و درایر Atlas Copco', kw: ['atlas copco', 'اطلس کوپکو', 'کمپرسور اسکرو', 'هوای ابزار دقیق', 'درایر', 'کمپرسور'], boost: 5 },
  { slug: 'grundfos-pumps.html', label: 'تامین پمپ صنعتی و طبقاتی Grundfos', kw: ['grundfos', 'گراندفوس', 'پمپ طبقاتی', 'دوزینگ پمپ', 'پمپ سانتریفیوژ', 'بوستر پمپ', 'پمپ'], boost: 5 },
  { slug: 'phoenix-contact.html', label: 'تامین تجهیزات برق، رله و سرج ارستر Phoenix Contact', kw: ['phoenix', 'فونیکس', 'ارستر', 'صاعقه', 'ترمینال ریلی', 'ایزولاتور سیگنال', 'منبع تغذیه ریلی', 'ارتینگ'], boost: 5 },
  { slug: 'flexitallic-gaskets.html', label: 'تامین گسکت صنعتی و اسپیرال واند Flexitallic', kw: ['flexitallic', 'فلکسیتالیک', 'گسکت', 'gasket', 'اسپیرال واند', 'rtj', 'آب بندی فلنج'], boost: 5 },
  { slug: 'omron-automation.html', label: 'تامین اتوماسیون، سنسور و کنترلر Omron', kw: ['omron', 'امرون', 'سنسور', 'رله شیشه', 'کنترل دما', 'اتوماسیون', 'انکدر', 'تایمر'], boost: 5 },
  { slug: 'eaton-crouse-hinds.html', label: 'تامین تجهیزات ضدانفجار Eaton Crouse-Hinds', kw: ['crouse-hinds', 'eaton', 'ضدانفجار', 'atex', 'گلند', 'جانکشن باکس', 'zone 1'], boost: 4 },
  { slug: 'galperti-flanges.html', label: 'تامین فلنج فورج ایتالیایی Galperti', kw: ['galperti', 'گالپرتی', 'فلنج', 'flange', 'b16.5', 'weld neck'], boost: 3 },
  { slug: 'tenaris-pipes.html', label: 'تامین لوله مانیسمان و آلیاژی Tenaris', kw: ['tenaris', 'تناریس', 'لوله مانیسمان', 'a106', 'a333', 'api 5l'], boost: 3 },
  { slug: 'vallourec-pipes.html', label: 'تامین لوله بدون درز و دمای بالا Vallourec', kw: ['vallourec', 'والورک', 'a335', 'p11', 'p22', 'p91'], boost: 3 },
  { slug: 'spirax-sarco-steam.html', label: 'تامین تله بخار و تجهیزات بخار Spirax Sarco', kw: ['spirax', 'اسپیراکس', 'تله بخار', 'بخار', 'کندانس', 'دی اریتور'], boost: 3 },
  { slug: 'fisher-samson-control-valves.html', label: 'تامین کنترل ولو و پوزیشنر Fisher & SAMSON', kw: ['fisher', 'samson', 'فیشر', 'سامسون', 'کنترل ولو', 'پوزیشنر'], boost: 3 },
  { slug: 'kitz-valves.html', label: 'تامین شیرآلات صنعتی KITZ ژاپن', kw: ['kitz', 'کیتز', 'بال ولو', 'گیت ولو', 'گلوب ولو', 'چک ولو'], boost: 3 },
  { slug: 'emerson-rosemount.html', label: 'تامین ترانسمیتر و ابزار دقیق Emerson Rosemount', kw: ['rosemount', 'emerson', 'روزمونت', '3051', 'دیسپلیسر'], boost: 2 },
  { slug: 'wika-instrumentation.html', label: 'تامین گیج فشار، دیافراگم سیل و ترموول WIKA', kw: ['wika', 'ویکا', 'گیج فشار', 'دیافراگم سیل', 'ترموول', 'لول گیج'], boost: 3 },
  { slug: 'endress-hauser.html', label: 'تامین فلومتر، رادار و آنالایزر Endress+Hauser', kw: ['endress', 'اندرس هاوزر', 'کوریولیس', 'رادار', 'آنالایزر آب', 'فلومتر مغناطیسی'], boost: 3 },
  { slug: 'krohne-instrumentation.html', label: 'تامین فلومتر و لول گیج مغناطیسی KROHNE', kw: ['krohne', 'کرونه', 'ورتکس', 'اولتراسونیک', 'لول گیج'], boost: 3 },
  { slug: 'yokogawa-industrial.html', label: 'تامین ترانسمیتر، DCS و آنالایزر Yokogawa', kw: ['yokogawa', 'یوکوگاوا', 'dcs', 'آنالایزر گاز'], boost: 3 },
  { slug: 'siemens-industrial.html', label: 'تامین PLC، درایو و برق صنعتی Siemens', kw: ['siemens', 'زیمنس', 'plc', 's7-1500', 'vfd'], boost: 2 },
  { slug: 'schneider-electric.html', label: 'تامین کلید اتوماتیک و تابلو برق Schneider Electric', kw: ['schneider', 'اشنایدر', 'acb', 'mccb', 'تابلو برق'], boost: 2 },
  { slug: 'abb-industrial.html', label: 'تامین ترانسفورماتور، درایو و کلید ABB', kw: ['abb', 'ترانسفورماتور', 'سافت استارتر', 'موتور'], boost: 2 }
];

function scoreCandidate(cand, titleAndSlug, bodySample) {
  let score = 0;
  for (const k of cand.kw) {
    const kl = k.toLowerCase();
    if (titleAndSlug.includes(kl)) score += 12 + (cand.boost || 0);
    else if (bodySample.includes(kl)) score += 3 + Math.floor((cand.boost || 0) / 2);
  }
  return score;
}

function chooseTool(cat, titleAndSlug) {
  if (/stud|bolt|torque|nut|gasket|pcc-1|b16\.5|b16\.20|استاد|بولت|مهره|گشتاور|گسکت|فلنج/.test(titleAndSlug)) {
    return { href: '../tools/flange-bolt-torque-calculator/', label: 'محاسبه‌گر آنلاین استادبولت، سایز آچار و گشتاور فلنج (ASME PCC-1)' };
  }
  if (cat === 'piping' || /pipe|schedule|لوله|رده|مانیسمان|a106|a335|a333|api-5l/.test(titleAndSlug)) {
    return { href: '../tools/pipe-weight-calculator/', label: 'محاسبه‌گر آنلاین وزن لوله و جدول رده (Schedule)' };
  }
  if (/control-valve|cv|kv|کنترل ولو|کاویتاسیون|iec-60534/.test(titleAndSlug)) {
    return { href: '../tools/control-valve-sizing/', label: 'ابزار آنلاین سایزینگ کنترل ولو (Cv / Kv)' };
  }
  return { href: '../tools/rfq-checklist/', label: 'ابزار ساخت چک‌لیست استاندارد استعلام فنی (RFQ)' };
}

function runKcReverseSilo() {
  const kcDir = path.join(ROOT, 'knowledge-center');
  const files = fs.readdirSync(kcDir).filter(f => f.endsWith('.html') && f !== 'index.html').sort();
  let updated = 0;
  let skippedNoindex = 0;

  for (const f of files) {
    const fp = path.join(kcDir, f);
    let html = fs.readFileSync(fp, 'utf8');
    if (/noindex/i.test(html) || /http-equiv=["']refresh["']/i.test(html)) {
      skippedNoindex++;
      continue;
    }
    // Remove previous v1 silo block if re-running (idempotent)
    html = html.replace(/\n?<aside class="ptf-kc-commercial-silo" data-ptf-silo="v1"[\s\S]*?<\/aside>/g, '');

    const title = ((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || '');
    const h1 = ((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, '');
    const bodyOnly = stripHeaderFooter(html).replace(/<[^>]+>/g, ' ').slice(0, 6000).toLowerCase();
    const titleAndSlug = (f + ' ' + title + ' ' + h1).toLowerCase();

    const prodRanked = PRODUCTS
      .map(p => ({ p, s: scoreCandidate(p, titleAndSlug, bodyOnly) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s);

    // Fallback default if an article is general EPC / customs / quality
    const pickedProds = prodRanked.slice(0, 2).map(x => x.p);
    if (pickedProds.length === 0) {
      pickedProds.push(
        PRODUCTS.find(p => p.slug === 'seamless-pipe.html'),
        PRODUCTS.find(p => p.slug === 'control-valve.html')
      );
    } else if (pickedProds.length === 1) {
      const sameCat = PRODUCTS.find(p => p.cat === pickedProds[0].cat && p.slug !== pickedProds[0].slug);
      if (sameCat) pickedProds.push(sameCat);
    }

    const brandRanked = BRANDS
      .map(b => ({ b, s: scoreCandidate(b, titleAndSlug, bodyOnly) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s);
    const pickedBrand = brandRanked.length ? brandRanked[0].b : null;

    const tool = chooseTool(pickedProds[0].cat, titleAndSlug);

    const linksHtml = [
      ...pickedProds.map(p => `<a href="../services/products/${p.slug}" style="display:inline-block;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:6px 12px;margin:4px;color:#0f2744;font-weight:800;font-size:13px;text-decoration:none">${p.label} ←</a>`),
      ...(pickedBrand ? [`<a href="../brands/${pickedBrand.slug}" style="display:inline-block;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:6px 12px;margin:4px;color:#0e7490;font-weight:800;font-size:13px;text-decoration:none">${pickedBrand.label}</a>`] : []),
      `<a href="${tool.href}" style="display:inline-block;background:#fff7ed;border:1px solid #fdba74;border-radius:10px;padding:6px 12px;margin:4px;color:#c2410c;font-weight:800;font-size:13px;text-decoration:none">${tool.label}</a>`
    ].join('');

    const siloAside = `\n<aside class="ptf-kc-commercial-silo" data-ptf-silo="v1" aria-label="تامین و استعلام تجهیزات مرتبط" style="background:#f8fafc;border:1px solid #e2e8f0;border-right:4px solid #ef4b1a;border-radius:18px;padding:16px 18px;margin:22px 0 8px"><b style="display:block;color:#0f2744;font-size:14.5px;margin-bottom:8px">مسیر مستقیم استعلام قیمت و ابزار مهندسی مرتبط:</b><div style="display:flex;flex-wrap:wrap;gap:2px">${linksHtml}</div></aside>`;

    const closeIdx = html.lastIndexOf('</article>');
    if (closeIdx === -1) continue;
    html = html.slice(0, closeIdx) + siloAside + html.slice(closeIdx);
    fs.writeFileSync(fp, html);
    updated++;
  }
  return { updated, skippedNoindex };
}

function enrichProductCrossLinks() {
  // Ensure piping product pages link to /tools/pipe-weight-calculator/ and starved siblings get rich cluster links
  const clusterAdditions = {
    'seamless-pipe.html': [
      { href: '../../tools/pipe-weight-calculator/', text: 'محاسبه‌گر آنلاین وزن لوله و جدول رده (Schedule)' },
      { href: 'expansion-joints-flexible-hose.html', text: 'اکسپنشن جوینت فلزی و شیلنگ استیل' },
      { href: 'pipe-supports-spring-hangers.html', text: 'ساپورت لوله و اسپرینگ هنگر' }
    ],
    'api-5l-pipe.html': [
      { href: '../../tools/pipe-weight-calculator/', text: 'محاسبه‌گر آنلاین وزن لوله و جدول رده' },
      { href: 'a333-low-temperature-pipe.html', text: 'خرید لوله A333 دمای پایین' }
    ],
    'alloy-steel-pipe-a335.html': [
      { href: '../../tools/pipe-weight-calculator/', text: 'محاسبه‌گر آنلاین وزن لوله آلیاژی و مانیسمان' },
      { href: 'expansion-joints-flexible-hose.html', text: 'اکسپنشن جوینت فلزی دمای بالا' }
    ],
    'a333-low-temperature-pipe.html': [
      { href: '../../tools/pipe-weight-calculator/', text: 'محاسبه‌گر آنلاین وزن لوله کربن استیل و رده' }
    ],
    'stainless-steel-pipe.html': [
      { href: '../../tools/pipe-weight-calculator/', text: 'محاسبه‌گر آنلاین وزن لوله استنلس استیل 304/316L' }
    ],
    'welding-flanges.html': [
      { href: '../../tools/pipe-weight-calculator/', text: 'محاسبه‌گر آنلاین وزن فلنج ASME B16.5 و لوله' },
      { href: '../../tools/flange-bolt-torque-calculator/', text: 'محاسبه‌گر استادبولت، آچار و گشتاور بستن فلنج' },
      { href: '../../brands/flexitallic-gaskets.html', text: 'تامین گسکت اسپیرال واند Flexitallic' }
    ],
    'stud-bolts-nuts.html': [
      { href: '../../tools/flange-bolt-torque-calculator/', text: 'محاسبه‌گر آنلاین تعداد، طول استادبولت، سایز آچار و گشتاور (ASME PCC-1)' }
    ],
    'industrial-gaskets.html': [
      { href: '../../tools/flange-bolt-torque-calculator/', text: 'محاسبه‌گر گسکت، رینگ RTJ و گشتاور پیچ فلنج' },
      { href: '../../brands/flexitallic-gaskets.html', text: 'گسکت صنعتی Flexitallic اصل' },
      { href: 'expansion-joints-flexible-hose.html', text: 'اکسپنشن جوینت و اتصالات انبساطی' }
    ],
    'slurry-pump.html': [
      { href: 'pinch-valve.html', text: 'خرید پینچ ولو (شیر پینچ ضدسایش اسلاری)' },
      { href: 'mixer-agitator.html', text: 'میکسر و آگیتاتور صنعتی مخازن دوغاب' }
    ],
    'butterfly-valve.html': [
      { href: 'pinch-valve.html', text: 'پینچ ولو صنعتی برای دوغاب و اسلاری' }
    ],
    'control-valve.html': [
      { href: 'pinch-valve.html', text: 'پینچ ولو کنترلی و پنوماتیک' },
      { href: 'diaphragm-seal.html', text: 'دیافراگم سیل ابزار دقیق' }
    ],
    'radar-level-transmitter.html': [
      { href: 'level-gauge.html', text: 'لول گیج صنعتی مغناطیسی و شیشه‌ای' },
      { href: 'displacer-level-transmitter.html', text: 'لول ترانسمیتر دیسپلیسری (Displacer)' }
    ],
    'differential-pressure-transmitter.html': [
      { href: 'diaphragm-seal.html', text: 'دیافراگم سیل و ریموت سیل ترانسمیتر' },
      { href: 'level-gauge.html', text: 'لول گیج صنعتی مخازن' },
      { href: 'displacer-level-transmitter.html', text: 'ترانسمیتر سطح دیسپلیسری' }
    ],
    'pressure-transmitter.html': [
      { href: 'diaphragm-seal.html', text: 'دیافراگم سیل ترانسمیتر فشار' }
    ],
    'pressure-gauge.html': [
      { href: 'diaphragm-seal.html', text: 'دیافراگم سیل گیج فشار' },
      { href: 'level-gauge.html', text: 'لول گیج صنعتی و آبنما' }
    ],
    'dosing-metering-pump.html': [
      { href: 'chemical-injection-package.html', text: 'پکیج تزریق مواد شیمیایی (Chemical Injection Skid)' },
      { href: '../../brands/grundfos-pumps.html', text: 'پمپ صنعتی و دوزینگ Grundfos' }
    ],
    'ansi-process-pump.html': [
      { href: 'positive-displacement-pump.html', text: 'پمپ جابجایی مثبت صنعتی' },
      { href: 'vertical-multistage-pump.html', text: 'پمپ طبقاتی عمودی صنعتی' },
      { href: 'chemical-injection-package.html', text: 'پکیج تزریق شیمیایی' },
      { href: 'industrial-strainer-filter.html', text: 'استرینر و صافی خط مکش پمپ' },
      { href: '../../brands/grundfos-pumps.html', text: 'تامین پمپ Grundfos' }
    ],
    'steam-trap.html': [
      { href: 'industrial-strainer-filter.html', text: 'صافی Y-Strainer قبل از تله بخار' }
    ],
    'screw-compressor.html': [
      { href: '../../brands/atlas-copco-compressed-air.html', text: 'تامین کمپرسور اسکرو Atlas Copco' },
      { href: 'industrial-fan-blower.html', text: 'فن سانتریفیوژ و بلوئر صنعتی' }
    ],
    'instrument-air-package.html': [
      { href: '../../brands/atlas-copco-compressed-air.html', text: 'کمپرسور و درایر هوای فشرده Atlas Copco' }
    ],
    'fire-tube-boiler.html': [
      { href: 'deaerator-feedwater-system.html', text: 'دی‌اریتور و سیستم آب تغذیه بویلر' },
      { href: 'level-gauge.html', text: 'آبنمای مغناطیسی و شیشه‌ای دیگ بخار' }
    ],
    'water-tube-boiler.html': [
      { href: 'deaerator-feedwater-system.html', text: 'دی‌اریتور حرارتی آب تغذیه بویلر' },
      { href: 'online-water-quality-analyzer.html', text: 'آنالایزر آنلاین آب و بخار نیروگاهی' },
      { href: 'plate-heat-exchanger.html', text: 'مبدل حرارتی صفحه‌ای صنعتی' }
    ],
    'shell-tube-heat-exchanger.html': [
      { href: 'plate-heat-exchanger.html', text: 'خرید مبدل حرارتی صفحه‌ای واشر‌دار و جوشی' }
    ],
    'plc-control-panel.html': [
      { href: '../../brands/phoenix-contact.html', text: 'تجهیزات تابلویی و ایزولاتور Phoenix Contact' },
      { href: '../../brands/omron-automation.html', text: 'اتوماسیون و کنترلر Omron' },
      { href: 'industrial-hvac-pressurization.html', text: 'سیستم HVAC و پرشرایز اتاق کنترل' }
    ],
    'lv-mv-switchgear.html': [
      { href: 'earthing-lightning-protection.html', text: 'سیستم ارتینگ و حفاظت صاعقه' },
      { href: '../../brands/phoenix-contact.html', text: 'سرج ارستر و تجهیزات تابلویی Phoenix Contact' }
    ],
    'fixed-gas-detector.html': [
      { href: 'fire-alarm-fg-panel.html', text: 'پنل اعلام حریق و Fire & Gas' },
      { href: 'fire-suppression-system.html', text: 'سیستم اطفای حریق صنعتی' },
      { href: 'hazardous-area-cctv-access-control.html', text: 'دوربین مداربسته ضدانفجار Ex CCTV' }
    ]
  };

  let modified = 0;
  for (const [file, links] of Object.entries(clusterAdditions)) {
    const fp = path.join(ROOT, 'services', 'products', file);
    if (!fs.existsSync(fp)) continue;
    let html = fs.readFileSync(fp, 'utf8');
    let changed = false;
    const relDivIdx = html.indexOf('<div class="ptf-related">');
    if (relDivIdx > -1) {
      const insertPos = relDivIdx + '<div class="ptf-related">'.length;
      let toInsert = '';
      for (const l of links) {
        if (!html.includes(`href="${l.href}"`)) {
          toInsert += `<a href="${l.href}">${l.text}</a>`;
          changed = true;
        }
      }
      if (changed) {
        html = html.slice(0, insertPos) + toInsert + html.slice(insertPos);
        fs.writeFileSync(fp, html);
        modified++;
      }
    }
  }
  return modified;
}

const kcRes = runKcReverseSilo();
const prodRes = enrichProductCrossLinks();
console.log(JSON.stringify({ ok: true, kcUpdated: kcRes.updated, kcSkippedNoindex: kcRes.skippedNoindex, prodCrossLinked: prodRes }));
