// 处理管线：网格 → 场景（色板 + 每格索引 + 色号）
import { extractPalette } from './palette.js';
import { makeTones, adjustCell, tonePalette } from './tones.js';
import { quantize } from './quantize.js';
import { buildCodes } from './glyphs.js';

/**
 * @param grid sampleGrid() 的输出 {cols, rows, colors, alphas}
 * @param opts 见 DEFAULT_OPTS
 * @returns {{cols, rows, idx: Int32Array, palette: Array<[number,number,number]>, codes: string[], tones}}
 */
export function buildScene(grid, opts) {
  const { cols, rows, colors, alphas } = grid;
  const n = cols * rows;
  const tones = makeTones(opts);

  const flat = new Array(n);
  for (let k = 0; k < n; k++) {
    const a = alphas ? alphas[k] : 1;
    if (!colors[k] || a <= 0.05) { flat[k] = null; continue; }
    flat[k] = adjustCell(colors[k], opts);
  }

  let palette;
  if (opts.tone === 'original') {
    // 从单元格平均色里提取 k 色（OKLab k-means，确定性种子）
    const list = [];
    for (let k = 0; k < n; k++) if (flat[k]) list.push(flat[k]);
    const k = Math.max(2, Math.min(48, Math.round(opts.paletteK || 24)));
    if (!list.length) {
      palette = [tones.paper];
    } else if (list.length <= k && new Set(list.map((c) => c.join(','))).size <= k) {
      const seen = new Set();
      palette = [];
      for (const c of list) {
        const key = c.map((v) => Math.round(v)).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        palette.push(c.map((v) => Math.round(v)));
        if (palette.length >= k) break;
      }
    } else {
      const res = extractPalette(list, { k, seed: 13, maxSamples: 14000 });
      palette = res.palette.map((c) => c.rgb);
    }
  } else {
    palette = tonePalette(opts, tones);
  }

  const idx = quantize(flat, cols, rows, palette, opts.dither, opts.ditherStrength);
  const style = opts.label === 'none' ? 'none' : opts.label; // code | hex | index | none
  const codes = buildCodes(palette, style);
  return { cols, rows, idx, palette, codes, tones };
}

/** 统计信息（标题栏 / 状态栏） */
export function sceneStats(scene) {
  let filled = 0;
  for (let k = 0; k < scene.idx.length; k++) if (scene.idx[k] >= 0) filled++;
  return {
    cols: scene.cols,
    rows: scene.rows,
    cells: scene.cols * scene.rows,
    filled,
    empty: scene.cols * scene.rows - filled,
    colors: scene.palette.length,
  };
}
