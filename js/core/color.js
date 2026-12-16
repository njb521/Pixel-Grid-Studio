// 颜色核心：sRGB / 线性光 / OKLab / 对比度 / 调色
// 纯函数，无 DOM 依赖，可在 Node 中直接测试。

export const clamp = (v, min = 0, max = 1) => (v < min ? min : v > max ? max : v);
export const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export function srgbToLinear(v) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb8(c) {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return clamp255(v * 255);
}

/** WCAG 相对亮度，输入 0..255 */
export function luminance(r, g, b) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** WCAG 对比度 1..21 */
export function contrastRatio(a, b) {
  const la = luminance(a[0], a[1], a[2]);
  const lb = luminance(b[0], b[1], b[2]);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** sRGB(0..255) → OKLab */
export function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

/** OKLab → sRGB(0..255)，超出色域时钳制 */
export function oklabToRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    linearToSrgb8(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb8(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb8(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export function oklabDist(p, q) {
  const dl = p[0] - q[0];
  const da = p[1] - q[1];
  const db = p[2] - q[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

export function hexToRgb(hex) {
  let h = String(hex).trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length !== 6) return null;
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb) {
  const [r, g, b] = rgb;
  return '#' + [r, g, b].map((v) => clamp255(v).toString(16).padStart(2, '0')).join('');
}

/** 三位短色号，如 F19 */
export function shortHex(rgb) {
  const [r, g, b] = rgb.map((v) => clamp255(v));
  const d = (v) => Math.round(v / 17).toString(16);
  return (d(r) + d(g) + d(b)).toUpperCase();
}

export function rgbCss(rgb, alpha = 1) {
  const [r, g, b] = rgb.map((v) => clamp255(v));
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

export function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** 一个在该底上最易读的墨色：近白或近黑，取对比度更高者 */
export function readableInk(rgb, dark = [17, 20, 24], light = [255, 255, 255]) {
  return contrastRatio(rgb, dark) >= contrastRatio(rgb, light) ? dark : light;
}

/** hue 角 0..360（OKLCh） */
export function hueOf(rgb) {
  const [, a, b] = rgbToOklab(rgb[0], rgb[1], rgb[2]);
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return h;
}

export function chromaOf(rgb) {
  const [, a, b] = rgbToOklab(rgb[0], rgb[1], rgb[2]);
  return Math.hypot(a, b);
}

/**
 * 亮度 / 对比度 / 饱和度 / 反相
 * adj = { brightness:1, contrast:1, saturation:1, invert:false }
 */
export function adjustRgb(rgb, adj = {}) {
  const { brightness = 1, contrast = 1, saturation = 1, invert = false } = adj;
  let out = rgb.slice(0, 3).map((v) => {
    let x = v;
    if (invert) x = 255 - x;
    x = (x - 128) * contrast + 128;
    x = x * brightness;
    return clamp255(x);
  });
  if (saturation !== 1) {
    const y = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
    out = out.map((v) => clamp255(y + (v - y) * saturation));
  }
  return out;
}

/** 感知亮度 0..1（OKLab L） */
export function perceivedLightness(rgb) {
  return rgbToOklab(rgb[0], rgb[1], rgb[2])[0];
}

/** 随机数发生器（可复现） */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 稳定的整数散列，用于逐格生成字符 */
export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
