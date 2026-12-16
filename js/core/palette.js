// 调色板提取：OKLab 空间确定性 k-means（k-means++ 播种 + 少量精修）
import { rgbToOklab, oklabToRgb, oklabDist, mulberry32, rgbToHex, perceivedLightness, chromaOf, hueOf, clamp255 } from './color.js';

/**
 * 把 RGB 像素集合压缩成代表色。
 * @param {Array<[number,number,number]>} colors 每格平均色
 * @param {Array<number>} weights 每格 Token 数（影响合并）
 * @param {number} k 目标色数
 */
function dedupe(colors, weights) {
  const map = new Map();
  for (let i = 0; i < colors.length; i++) {
    const key = (colors[i][0] << 16) | (colors[i][1] << 8) | colors[i][2];
    const prev = map.get(key);
    if (prev) prev.w += weights[i];
    else map.set(key, { rgb: colors[i], w: weights[i], lab: rgbToOklab(colors[i][0], colors[i][1], colors[i][2]) });
  }
  return [...map.values()];
}

function kmeansPlusPlus(entries, k, rand) {
  const centers = [];
  const first = entries[Math.floor(rand() * entries.length)];
  centers.push(first.lab.slice());
  while (centers.length < k) {
    const d2 = entries.map((e) => {
      let best = Infinity;
      for (const c of centers) best = Math.min(best, oklabDist(e.lab, c) ** 2);
      return best * e.w;
    });
    const total = d2.reduce((a, b) => a + b, 0);
    if (!(total > 0)) break;
    let target = rand() * total;
    let pick = entries[entries.length - 1];
    for (let i = 0; i < entries.length; i++) {
      target -= d2[i];
      if (target <= 0) { pick = entries[i]; break; }
    }
    centers.push(pick.lab.slice());
  }
  return centers;
}

function nearest(lab, centers) {
  let bi = 0;
  let bd = Infinity;
  for (let i = 0; i < centers.length; i++) {
    const d = oklabDist(lab, centers[i]);
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

/**
 * @param {Array<[number,number,number]>} colors
 * @param {object} opts {k, seed, iterations}
 * @returns {{palette: Array<{rgb:number[], hex:string, name:string, share:number}>, assignment: Int32Array, indexes: Map<string,number>}}
 */
export function extractPalette(colors, opts = {}) {
  const { k = 32, seed = 7, iterations = 24, maxSamples = 20000, weights = null } = opts;
  const rand = mulberry32(seed);
  const w = weights || colors.map(() => 1);

  // 大图降采样，避免 k-means 爆时
  let sample = colors.map((c, i) => ({ rgb: c, w: w[i], lab: rgbToOklab(c[0], c[1], c[2]) }));
  if (sample.length > maxSamples) {
    const stride = Math.ceil(sample.length / maxSamples);
    sample = sample.filter((_, i) => i % stride === 0);
  }
  const entries = dedupe(sample.map((s) => s.rgb), sample.map((s) => s.w));
  const kk = Math.max(1, Math.min(k, entries.length));
  let centers = kmeansPlusPlus(entries, kk, rand);

  const sums = centers.map(() => [0, 0, 0, 0]);
  for (let iter = 0; iter < iterations; iter++) {
    for (const s of sums) { s[0] = s[1] = s[2] = s[3] = 0; }
    for (const e of entries) {
      const idx = nearest(e.lab, centers);
      const acc = sums[idx];
      acc[0] += e.lab[0] * e.w;
      acc[1] += e.lab[1] * e.w;
      acc[2] += e.lab[2] * e.w;
      acc[3] += e.w;
    }
    let moved = 0;
    centers = centers.map((c, i) => {
      const acc = sums[i];
      if (!(acc[3] > 0)) return c;
      const next = [acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3]];
      moved += oklabDist(c, next);
      return next;
    });
    if (moved < 1e-4) break;
  }

  const labs = centers.map((c) => c);
  const rgbs = labs.map((c) => oklabToRgb(c[0], c[1], c[2]));
  // 统计占比 + 去重（同色合并）
  const share = new Array(rgbs.length).fill(0);
  const total = entries.reduce((a, e) => a + e.w, 0) || 1;
  for (const e of entries) share[nearest(e.lab, labs)] += e.w / total;

  const kept = [];
  rgbs.forEach((rgb, i) => {
    if (share[i] <= 0) return;
    const hex = rgbToHex(rgb);
    if (kept.some((c) => c.hex === hex)) {
      const hit = kept.find((c) => c.hex === hex);
      hit.share += share[i];
      return;
    }
    kept.push({ rgb: rgb.map((v) => clamp255(v)), hex, share: share[i], lab: labs[i] });
  });
  kept.sort((a, b) => b.share - a.share);
  kept.forEach((c) => { c.name = paletteName(c.rgb); delete c.lab; });

  // 全局分配
  const assignment = new Int32Array(colors.length);
  const indexOf = new Map();
  kept.forEach((c, i) => indexOf.set(c.hex, i));
  const keptLabs = kept.map((c) => rgbToOklab(c.rgb[0], c.rgb[1], c.rgb[2]));
  for (let i = 0; i < colors.length; i++) {
    assignment[i] = nearest(rgbToOklab(colors[i][0], colors[i][1], colors[i][2]), keptLabs);
  }
  return { palette: kept, assignment, indexOf };
}

/** 把任意 RGB 映射到给定色板，返回索引 */
export function mapToPalette(rgb, palette) {
  const lab = rgbToOklab(rgb[0], rgb[1], rgb[2]);
  let bi = 0;
  let bd = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const d = oklabDist(lab, rgbToOklab(palette[i][0], palette[i][1], palette[i][2]));
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

/** 中文色名：按 OKLCh 色相分区 + 明度/饱和修饰 */
export function paletteName(rgb) {
  const L = perceivedLightness(rgb);
  const C = chromaOf(rgb);
  if (C < 0.035) {
    if (L > 0.92) return '雪白';
    if (L > 0.78) return '浅灰';
    if (L > 0.55) return '灰';
    if (L > 0.32) return '深灰';
    if (L > 0.14) return '炭黑';
    return '墨黑';
  }
  const h = hueOf(rgb);
  const names = [
    [15, '红'], [40, '橙'], [65, '琥珀'], [90, '黄'], [125, '黄绿'],
    [160, '绿'], [190, '青'], [215, '蓝青'], [250, '蓝'], [285, '靛紫'],
    [315, '紫'], [345, '品红'], [360, '红'],
  ];
  const base = names.find(([deg]) => h <= deg)[1];
  let prefix = '';
  if (L > 0.78) prefix = '亮';
  else if (L > 0.58) prefix = C > 0.12 ? '' : '淡';
  else if (L > 0.38) prefix = '';
  else if (L > 0.2) prefix = '深';
  else prefix = '暗';
  const sat = C > 0.16 ? '' : C > 0.08 ? '灰' : '雾';
  return (prefix + sat + base).slice(0, 4);
}

/** 灰阶阶梯：用于黑白像素画 / 单色抖动 */
export function grayRamp(steps = 8, light = [250, 250, 248], dark = [18, 18, 20]) {
  const out = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    out.push([
      Math.round(dark[0] + (light[0] - dark[0]) * t),
      Math.round(dark[1] + (light[1] - dark[1]) * t),
      Math.round(dark[2] + (light[2] - dark[2]) * t),
    ]);
  }
  return out.reverse(); // 由亮到暗
}
