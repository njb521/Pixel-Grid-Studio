// 图像解码与网格采样：按像素/格的真实重叠面积做 box filter 平均
import { rgbToOklab, oklabDist } from './color.js';

export const MAX_SAMPLE_DIM = 1400;

/** 从 File / Blob / URL 读取为 ImageBitmap（失败退回 HTMLImageElement） */
export async function decodeImage(source) {
  let blob = null;
  if (typeof source === 'string') {
    const res = await fetch(source);
    if (!res.ok) throw new Error('无法读取 ' + source);
    blob = await res.blob();
  } else if (typeof Blob !== 'undefined' && source instanceof Blob) {
    blob = source;
  }
  if (blob) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(blob); } catch { /* 回退 */ }
    }
    const url = URL.createObjectURL(blob);
    try { return await loadImg(url); } finally { URL.revokeObjectURL(url); }
  }
  return loadImg(source);
}

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = url;
  });
}

/** 缩到可快速采样的尺寸，返回 {data,width,height,sourceWidth,sourceHeight} */
export function rasterize(bitmap, maxDim = MAX_SAMPLE_DIM) {
  const w0 = bitmap.width || bitmap.naturalWidth;
  const h0 = bitmap.height || bitmap.naturalHeight;
  const scale = Math.min(1, maxDim / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  return { data: img.data, width: w, height: h, sourceWidth: w0, sourceHeight: h0 };
}

/** 取图像边缘代表色（4bit 量化投票），用于自动识别背景 */
export function detectBorderColor(raster) {
  const { data, width: w, height: h } = raster;
  const votes = new Map();
  let transparent = 0;
  let total = 0;
  const add = (i) => {
    total++;
    if (data[i + 3] < 40) { transparent++; return; }
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    votes.set(key, (votes.get(key) || 0) + 1);
  };
  const step = Math.max(1, Math.round(Math.max(w, h) / 200));
  for (let x = 0; x < w; x += step) {
    add((0 * w + x) * 4);
    add(((h - 1) * w + x) * 4);
  }
  for (let y = 0; y < h; y += step) {
    add((y * w + 0) * 4);
    add((y * w + (w - 1)) * 4);
  }
  let best = 0;
  let bestN = 0;
  for (const [k, n] of votes) if (n > bestN) { bestN = n; best = k; }
  const share = total ? bestN / total : 0;
  if (transparent / Math.max(1, total) > 0.5) return { transparent: true, share: transparent / total, rgb: null };
  const rgb = [((best >> 8) & 0xf) * 17, ((best >> 4) & 0xf) * 17, (best & 0xf) * 17];
  return { transparent: false, share, rgb };
}

/**
 * 采样成网格（每格 = 覆盖像素的面积加权平均色）。
 * options: { cols, rows?, aspect:'fit'|'cover'|'stretch', bg:'none'|'auto'|'color', bgColor:[r,g,b], tolerance, keepAspect }
 */
export function sampleGrid(raster, options) {
  const {
    cols = 64,
    aspect = 'fit',
    bg = 'auto',
    bgColor = [255, 255, 255],
    tolerance = 0.12,
    keepAspect = true,
  } = options;

  const { data, width: sw, height: sh } = raster;
  const rows = keepAspect ? Math.max(1, Math.round((cols * sh) / sw)) : Math.max(1, options.rows || cols);

  let bgInfo = null;
  if (bg === 'auto') {
    const det = detectBorderColor(raster);
    if (det.share > 0.45) bgInfo = det.transparent ? { transparent: true } : { rgb: det.rgb, lab: rgbToOklab(...det.rgb) };
  } else if (bg === 'color') {
    bgInfo = { rgb: bgColor, lab: rgbToOklab(bgColor[0], bgColor[1], bgColor[2]) };
  }

  // 目标矩形（单位：格）
  let dx = 0; let dy = 0; let dw = cols; let dh = rows;
  const imgAspect = sw / sh;
  const gridAspect = cols / rows;
  if (aspect === 'fit') {
    if (imgAspect > gridAspect) { dh = cols / imgAspect; dy = (rows - dh) / 2; }
    else { dw = rows * imgAspect; dx = (cols - dw) / 2; }
  } else if (aspect === 'cover') {
    if (imgAspect > gridAspect) { dw = rows * imgAspect; dx = (cols - dw) / 2; }
    else { dh = cols / imgAspect; dy = (rows - dh) / 2; }
  }

  const n = cols * rows;
  const sumR = new Float64Array(n);
  const sumG = new Float64Array(n);
  const sumB = new Float64Array(n);
  const sumA = new Float64Array(n);
  const sumW = new Float64Array(n);

  for (let py = 0; py < sh; py++) {
    const gy0 = dy + (py / sh) * dh;
    const gy1 = dy + ((py + 1) / sh) * dh;
    const cy0 = Math.max(0, Math.floor(gy0));
    const cy1 = Math.min(rows - 1, Math.ceil(gy1) - 1);
    if (cy0 > cy1) continue;
    const rowBase = py * sw * 4;
    for (let px = 0; px < sw; px++) {
      const gx0 = dx + (px / sw) * dw;
      const gx1 = dx + ((px + 1) / sw) * dw;
      const cx0 = Math.max(0, Math.floor(gx0));
      const cx1 = Math.min(cols - 1, Math.ceil(gx1) - 1);
      if (cx0 > cx1) continue;
      const i = rowBase + px * 4;
      const a = data[i + 3] / 255;
      if (a <= 0.004) continue;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (a < 1) { // 半透明与白底预乘，避免暗边
        r = r * a + 255 * (1 - a);
        g = g * a + 255 * (1 - a);
        b = b * a + 255 * (1 - a);
      }
      if (bgInfo) {
        if (bgInfo.transparent) continue;
        if (oklabDist(rgbToOklab(r, g, b), bgInfo.lab) < tolerance) continue;
      }
      const oy = Math.min(gy1, cy1 + 1) - Math.max(gy0, cy0);
      for (let cy = cy0; cy <= cy1; cy++) {
        const oy1 = Math.min(gy1, cy + 1) - Math.max(gy0, cy);
        if (oy1 <= 0) continue;
        const wy = (cy === cy0 && cy === cy1) ? oy : oy1;
        for (let cx = cx0; cx <= cx1; cx++) {
          const ox = Math.min(gx1, cx + 1) - Math.max(gx0, cx);
          if (ox <= 0) continue;
          const wgt = ox * wy;
          if (wgt <= 0) continue;
          const k = cy * cols + cx;
          sumR[k] += r * wgt;
          sumG[k] += g * wgt;
          sumB[k] += b * wgt;
          sumA[k] += a * wgt;
          sumW[k] += wgt;
        }
      }
    }
  }

  const colors = new Array(n);
  const alphas = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    if (sumW[k] > 1e-9) {
      colors[k] = [sumR[k] / sumW[k], sumG[k] / sumW[k], sumB[k] / sumW[k]];
      alphas[k] = Math.min(1, sumA[k] / sumW[k] * 1.02);
    } else {
      colors[k] = null;
      alphas[k] = 0;
    }
  }

  // 空格（fit 留白 / 被抠除）用 ±2 邻域加权补色，但保持 alpha=0
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x;
      if (colors[k]) continue;
      let ar = 0; let ag = 0; let ab = 0; let aw = 0;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(rows - 1, y + 2); yy++) {
        for (let xx = Math.max(0, x - 2); xx <= Math.min(cols - 1, x + 2); xx++) {
          const c = colors[yy * cols + xx];
          if (!c) continue;
          const w = 1 / (1 + Math.abs(xx - x) + Math.abs(yy - y));
          ar += c[0] * w; ag += c[1] * w; ab += c[2] * w; aw += w;
        }
      }
      colors[k] = aw ? [ar / aw, ag / aw, ab / aw] : [250, 247, 245];
      alphas[k] = 0;
    }
  }

  return {
    cols,
    rows,
    colors: colors.map((c) => c.map((v) => (v < 0 ? 0 : v > 255 ? 255 : v))),
    alphas,
    aspect: { dx, dy, dw, dh },
    background: bgInfo ? { rgb: bgInfo.rgb || null, transparent: !!bgInfo.transparent } : null,
    sourceWidth: raster.sourceWidth,
    sourceHeight: raster.sourceHeight,
  };
}

/** 裁掉四周完全空白（alpha≈0）的行列 */
export function autoCrop(grid, threshold = 0.06) {
  const { cols, rows, alphas } = grid;
  let x0 = cols; let y0 = rows; let x1 = -1; let y1 = -1;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (alphas[y * cols + x] > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return grid;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (w === cols && h === rows) return grid;
  const outColors = new Array(w * h);
  const outAlphas = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      outColors[y * w + x] = grid.colors[(y + y0) * cols + (x + x0)];
      outAlphas[y * w + x] = alphas[(y + y0) * cols + (x + x0)];
    }
  }
  return { ...grid, cols: w, rows: h, colors: outColors, alphas: outAlphas };
}
