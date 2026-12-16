// 色板量化：最近色 + Bayer 有序抖动 / Floyd–Steinberg 误差扩散
import { rgbToOklab, oklabDist, clamp255 } from './color.js';

// 8×8 Bayer 阈值矩阵，归一到 -0.5 .. +0.5
export const BAYER8 = (() => {
  const base = [
    0, 32, 8, 40, 2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37,
    63, 31, 55, 23, 61, 29, 53, 21,
  ];
  return Float32Array.from(base, (v) => v / 64 - 0.5);
})();

export function bayerOffset(x, y) {
  return BAYER8[((y & 7) << 3) | (x & 7)];
}

/** 预计算色板的 OKLab，避免每次量化重复转换 */
export function preparePalette(palette) {
  return palette.map((c) => rgbToOklab(c[0], c[1], c[2]));
}

function nearest(labs, l, a, b) {
  let bi = 0;
  let bd = Infinity;
  for (let i = 0; i < labs.length; i++) {
    const p = labs[i];
    const dl = l - p[0];
    const da = a - p[1];
    const db = b - p[2];
    const d = dl * dl + da * da + db * db;
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

/**
 * 把每格平均色映射到色板索引。
 * @param flat Array<[r,g,b]|null>  长度 cols*rows，null = 空格
 * @param cols 列数
 * @param rows 行数
 * @param palette Array<[r,g,b]>
 * @param mode 'none' | 'bayer' | 'fs'
 * @param strength 抖动强度 0..2
 * @returns Int32Array（-1 = 空格）
 */
export function quantize(flat, cols, rows, palette, mode = 'bayer', strength = 1) {
  const n = cols * rows;
  const out = new Int32Array(n).fill(-1);
  if (!palette || !palette.length) return out;
  const labs = preparePalette(palette);
  const s = Math.max(0, Math.min(2, Number(strength) || 0));

  if (mode === 'fs' && s > 0) {
    const buf = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const c = flat[k];
      if (!c) continue;
      buf[k * 3] = c[0];
      buf[k * 3 + 1] = c[1];
      buf[k * 3 + 2] = c[2];
    }
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const k = y * cols + x;
        if (!flat[k]) continue;
        const r = buf[k * 3];
        const g = buf[k * 3 + 1];
        const b = buf[k * 3 + 2];
        const lab = rgbToOklab(clamp255(r), clamp255(g), clamp255(b));
        const i = nearest(labs, lab[0], lab[1], lab[2]);
        out[k] = i;
        const p = palette[i];
        const er = (r - p[0]) * s;
        const eg = (g - p[1]) * s;
        const eb = (b - p[2]) * s;
        const push = (xx, yy, f) => {
          if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) return;
          const j = yy * cols + xx;
          if (!flat[j] || j <= k) return; // 只向后扩散
          buf[j * 3] += er * f;
          buf[j * 3 + 1] += eg * f;
          buf[j * 3 + 2] += eb * f;
        };
        push(x + 1, y, 7 / 16);
        push(x - 1, y + 1, 3 / 16);
        push(x, y + 1, 5 / 16);
        push(x + 1, y + 1, 1 / 16);
      }
    }
    return out;
  }

  const amp = mode === 'bayer' ? 56 * s : 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x;
      const c = flat[k];
      if (!c) { out[k] = -1; continue; }
      const t = amp ? bayerOffset(x, y) * amp : 0;
      const lab = rgbToOklab(clamp255(c[0] + t), clamp255(c[1] + t), clamp255(c[2] + t));
      out[k] = nearest(labs, lab[0], lab[1], lab[2]);
    }
  }
  return out;
}

/** 各色占比，用于图例 / 统计 */
export function paletteShares(idx, paletteLength) {
  const counts = new Array(paletteLength).fill(0);
  let total = 0;
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    if (i < 0) continue;
    counts[i]++;
    total++;
  }
  return counts.map((c) => (total ? c / total : 0));
}

export { oklabDist };
