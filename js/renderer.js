// 渲染器：把场景（scene）画成「像素格子图」
// 纯 canvas 2D，无 DOM 依赖，预览 / 导出 / SVG 复用同一套几何计算。
import {
  perceivedLightness, mixRgb, clamp255, rgbCss, contrastRatio, hexToRgb, readableInk,
} from './core/color.js';
import { MONO_STACK } from './core/glyphs.js';

export const DEFAULTS = {
  // 风格
  style: 'tint',        // tint（色块+色号）| blocks（纯色块）| ascii | dots
  colorize: true,       // ascii/dots 是否用格色着色
  lighten: 0.55,        // 格底色向纸色混合比例

  // 色号
  labels: true,
  labelMode: 'auto',    // auto = 依据格子大小自动隐藏
  inkMode: 'auto',      // auto | white | dark | custom
  customInk: '#ffffff',

  // 网格几何
  cellSize: 16,
  gap: 0.16,
  radius: 0.16,
  gridLines: true,
  rulers: true,
  paper: '#F6E7E2',

  // 画面
  bgColor: '#FBF6F3',
  transparentBg: false,
};

/** 由场景 + 选项算布局（含标尺留白），SVG 与 canvas 共用 */
export function layoutFor(scene, opts) {
  const cell = Math.max(2, opts.cellSize);
  const rulerPad = opts.rulers ? Math.max(13, Math.round(cell * 1.42)) : 0;
  const pad = Math.round(Math.max(7, cell * 0.85));
  return {
    cell,
    pad,
    rulerPad,
    width: scene.cols * cell + pad * 2 + rulerPad * 2,
    height: scene.rows * cell + pad * 2 + rulerPad * 2,
    x0: pad + rulerPad,
    y0: pad + rulerPad,
  };
}

/** 色号墨色：auto = 浅底用压深的墨、深底用白 */
export function inkFor(bg, opts, tones) {
  if (opts.inkMode === 'white') return [255, 255, 255];
  if (opts.inkMode === 'dark') return [26, 20, 20];
  if (opts.inkMode === 'custom') return hexToRgb(opts.customInk) || [255, 255, 255];
  const l = perceivedLightness(bg);
  if (l < 0.58) return [255, 251, 248];
  let ink = tones.ink;
  for (let i = 0; i < 6 && contrastRatio(ink, bg) < 4.4; i++) ink = ink.map((v) => clamp255(v * 0.84));
  if (contrastRatio(ink, bg) < 2.2) ink = readableInk(bg);
  return ink;
}

/** 每格最终展示色（不含文字） */
export function cellFill(solid, opts, tones) {
  if (opts.style === 'blocks') return solid;
  return mixRgb(solid, tones.paper, clamp01(opts.lighten));
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/**
 * ASCII / 网点模式的标记色。colorize 时用格色，但若格色与纸底几乎同色
 * （高 lighten 的浅色预设常见）则回退到墨色，避免整屏「看不见」。
 */
function markColor(solid, opts, tones) {
  if (!opts.colorize) return tones.ink;
  return contrastRatio(solid, tones.paper) < 1.35 ? tones.ink : solid;
}

/** 色号是否有空间显示 */
export function labelsVisible(scene, opts, layout) {
  if (!opts.labels) return false;
  if (opts.style !== 'tint' && opts.style !== 'blocks') return false;
  const inner = layout.cell * (1 - opts.gap);
  return inner >= 9;
}

/**
 * 主绘制。
 * @param {CanvasRenderingContext2D} ctx
 * @param scene {{cols,rows,idx:Int32Array,palette,codes,tones}}
 * @param opts 见 DEFAULTS
 * @param scale 像素倍率（ctx 已按 layout 逻辑坐标绘制）
 */
export function drawScene(ctx, scene, optsIn, scale = 1) {
  const opts = { ...DEFAULTS, ...optsIn };
  const layout = layoutFor(scene, opts);
  const { cell, x0, y0, rulerPad } = layout;
  const { cols, rows, idx, palette, codes, tones } = scene;

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, layout.width, layout.height);

  if (!opts.transparentBg) {
    ctx.fillStyle = opts.bgColor;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }

  // 网格线（纸色/墨色淡线）
  if (opts.gridLines) {
    ctx.strokeStyle = rgbCss(tones.ink, 0.14);
    ctx.lineWidth = Math.max(0.5, cell / 30);
    ctx.beginPath();
    for (let x = 0; x <= cols; x++) {
      const px = Math.round(x0 + x * cell) + 0.5;
      ctx.moveTo(px, y0); ctx.lineTo(px, y0 + rows * cell);
    }
    for (let y = 0; y <= rows; y++) {
      const py = Math.round(y0 + y * cell) + 0.5;
      ctx.moveTo(x0, py); ctx.lineTo(x0 + cols * cell, py);
    }
    ctx.stroke();
  }

  const gapPx = cell * opts.gap;
  const inner = cell - gapPx;
  const radius = inner * opts.radius;
  const showLabels = labelsVisible(scene, opts, layout);
  const monoFont = MONO_STACK;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x;
      const pi = idx[k];
      if (pi < 0) continue;
      const solid = palette[pi];
      if (!solid) continue;
      const cx = x0 + x * cell + gapPx / 2;
      const cy = y0 + y * cell + gapPx / 2;

      if (opts.style === 'ascii') {
        const d = 1 - perceivedLightness(solid);
        const ramp = ' .,:;-=+*#%@';
        const ch = ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(d * (ramp.length - 1))))];
        if (ch !== ' ') {
          ctx.fillStyle = rgbCss(markColor(solid, opts, tones), 1);
          const fs = inner * 1.06;
          ctx.font = `700 ${fs.toFixed(2)}px ${monoFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ch, cx + inner / 2, cy + inner / 2 + fs * 0.02);
        }
        continue;
      }

      if (opts.style === 'dots') {
        const d = 1 - perceivedLightness(solid);
        ctx.fillStyle = rgbCss(markColor(solid, opts, tones), 1);
        ctx.beginPath();
        ctx.arc(cx + inner / 2, cy + inner / 2, Math.max(0.4, inner * (0.08 + d * 0.45)), 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      const fill = cellFill(solid, opts, tones);
      ctx.fillStyle = rgbCss(fill, 1);
      roundRect(ctx, cx, cy, inner, inner, radius);
      ctx.fill();

      if (!showLabels) continue;
      const code = codes[pi];
      if (!code) continue;
      const fs = Math.min(inner * 0.62, inner / (0.6 * code.length + 0.36));
      if (fs < 3.2) continue;
      ctx.fillStyle = rgbCss(inkFor(fill, opts, tones), 1);
      ctx.font = `700 ${fs.toFixed(2)}px ${monoFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(code, cx + inner / 2, cy + inner / 2 + fs * 0.04);
    }
  }

  if (opts.rulers) drawRulers(ctx, scene, layout, tones);
  ctx.restore();
  return layout;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  if (rr <= 0.02) { ctx.rect(x, y, w, h); return; }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function ticksFor(n, cell) {
  const step = cell < 10 ? 5 : cell < 15 ? 2 : 1;
  return step;
}

function drawRulers(ctx, scene, layout, tones) {
  const { cell, x0, y0, rulerPad } = layout;
  const { cols, rows } = scene;
  const ink = tones.ink;
  const step = ticksFor(Math.max(cols, rows), cell);
  const fs = Math.max(5.5, Math.min(11, cell * 0.5));
  const x1 = x0 + cols * cell;
  const y1 = y0 + rows * cell;
  const majorTick = Math.max(4, rulerPad * 0.32);
  const minorTick = Math.max(2, rulerPad * 0.16);

  ctx.save();
  ctx.fillStyle = rgbCss(ink, 0.8);
  ctx.strokeStyle = rgbCss(ink, 0.42);
  ctx.lineWidth = Math.max(0.6, cell / 24);
  ctx.font = `600 ${fs.toFixed(1)}px ${MONO_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let x = 1; x <= cols; x++) {
    const px = Math.round(x0 + (x - 0.5) * cell) + 0.5;
    const major = x % step === 0;
    const t = major ? majorTick : minorTick;
    ctx.beginPath();
    ctx.moveTo(px, y0 - t); ctx.lineTo(px, y0);
    ctx.moveTo(px, y1); ctx.lineTo(px, y1 + t);
    ctx.stroke();
    if (major) {
      ctx.fillText(String(x), px, y0 - rulerPad * 0.6);
      ctx.fillText(String(x), px, y1 + rulerPad * 0.6);
    }
  }

  for (let y = 1; y <= rows; y++) {
    const py = Math.round(y0 + (y - 0.5) * cell) + 0.5;
    const major = y % step === 0;
    const t = major ? majorTick : minorTick;
    ctx.beginPath();
    ctx.moveTo(x0 - t, py); ctx.lineTo(x0, py);
    ctx.moveTo(x1, py); ctx.lineTo(x1 + t, py);
    ctx.stroke();
    if (major) {
      ctx.fillText(String(y), x0 - rulerPad * 0.54, py);
      ctx.fillText(String(y), x1 + rulerPad * 0.54, py);
    }
  }

  ctx.strokeStyle = rgbCss(ink, 0.32);
  ctx.strokeRect(x0 - 0.5, y0 - 0.5, cols * cell + 1, rows * cell + 1);
  ctx.restore();
}

/** 渲染到新 canvas（导出用），scale = 输出倍数 */
export function renderToCanvas(scene, opts, scale = 2) {
  const layout = layoutFor(scene, opts);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(layout.width * scale));
  canvas.height = Math.max(1, Math.round(layout.height * scale));
  drawScene(canvas.getContext('2d'), scene, opts, scale);
  return { canvas, layout };
}

/** 生成 SVG 字符串（矢量导出，无限放大不糊） */
export function renderToSvg(scene, optsIn) {
  const opts = { ...DEFAULTS, ...optsIn };
  const layout = layoutFor(scene, opts);
  const { cell, x0, y0, rulerPad } = layout;
  const { cols, rows, idx, palette, codes, tones } = scene;
  const gapPx = cell * opts.gap;
  const inner = cell - gapPx;
  const radius = +(inner * opts.radius).toFixed(2);
  const showLabels = labelsVisible(scene, opts, layout);
  const out = [];
  const f = (v) => (Math.round(v * 100) / 100).toString();

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">`);
  out.push(`<defs><style>text{font-family:${MONO_STACK.replace(/"/g, "'")};font-weight:700}</style></defs>`);
  if (!opts.transparentBg) out.push(`<rect width="100%" height="100%" fill="${opts.bgColor}"/>`);

  if (opts.gridLines) {
    const p = [];
    for (let x = 0; x <= cols; x++) { const px = x0 + x * cell; p.push(`M${f(px)} ${f(y0)}V${f(y0 + rows * cell)}`); }
    for (let y = 0; y <= rows; y++) { const py = y0 + y * cell; p.push(`M${f(x0)} ${f(py)}H${f(x0 + cols * cell)}`); }
    out.push(`<path d="${p.join('')}" stroke="${rgbCss(tones.ink, 0.14)}" stroke-width="${f(Math.max(0.5, cell / 30))}" fill="none"/>`);
  }

  // 按色分组，减少节点数
  const groups = new Map();
  for (let k = 0; k < idx.length; k++) {
    const pi = idx[k];
    if (pi < 0) continue;
    if (!groups.has(pi)) groups.set(pi, []);
    groups.get(pi).push(k);
  }

  for (const [pi, list] of groups) {
    const solid = palette[pi];
    if (!solid) continue;
    const fill = opts.style === 'dots' || opts.style === 'ascii' ? solid : cellFill(solid, opts, tones);
    if (opts.style === 'dots') {
      for (const k of list) {
        const x = k % cols; const y = (k - x) / cols;
        const d = 1 - perceivedLightness(solid);
        out.push(`<circle cx="${f(x0 + x * cell + gapPx / 2 + inner / 2)}" cy="${f(y0 + y * cell + gapPx / 2 + inner / 2)}" r="${f(Math.max(0.4, inner * (0.08 + d * 0.45)))}" fill="${rgbCss(solid, 1)}"/>`);
      }
      continue;
    }
    if (opts.style === 'ascii') continue; // ASCII 模式不走 SVG 色块
    const d = [];
    for (const k of list) {
      const x = k % cols; const y = (k - x) / cols;
      const cx = x0 + x * cell + gapPx / 2;
      const cy = y0 + y * cell + gapPx / 2;
      d.push(`M${f(cx + radius)} ${f(cy)}h${f(inner - radius * 2)}a${radius} ${radius} 0 0 1 ${radius} ${radius}v${f(inner - radius * 2)}a${radius} ${radius} 0 0 1 -${radius} ${radius}h-${f(inner - radius * 2)}a${radius} ${radius} 0 0 1 -${radius} -${radius}v-${f(inner - radius * 2)}a${radius} ${radius} 0 0 1 ${radius} -${radius}z`);
    }
    out.push(`<path d="${d.join('')}" fill="${rgbCss(fill, 1)}"/>`);
  }

  if (showLabels) {
    const code = codes || [];
    const fs = Math.min(inner * 0.62, inner / 1.5);
    if (fs >= 3.2) {
      // 每格按自身底色算反差墨：深底浅字 / 浅底深字混排才都看得清
      const texts = [];
      for (let k = 0; k < idx.length; k++) {
        const pi = idx[k];
        if (pi < 0) continue;
        const t = code[pi];
        if (!t) continue;
        const solid = palette[pi] || [255, 255, 255];
        const ink = rgbCss(inkFor(cellFill(solid, opts, tones), opts, tones), 1);
        const x = k % cols; const y = (k - x) / cols;
        texts.push(`<text x="${f(x0 + x * cell + cell / 2)}" y="${f(y0 + y * cell + cell / 2 + fs * 0.04)}" font-size="${f(fs)}" fill="${ink}" text-anchor="middle" dominant-baseline="middle">${escapeXml(t)}</text>`);
      }
      out.push(texts.join(''));
    }
  }

  if (opts.rulers) {
    const step = ticksFor(Math.max(cols, rows), cell);
    const fs2 = Math.max(5.5, Math.min(11, cell * 0.5));
    const ticks = [];
    const labels = [];
    const ink = rgbCss(tones.ink, 0.8);
    for (let x = 1; x <= cols; x++) {
      const px = x0 + (x - 0.5) * cell;
      const major = x % step === 0;
      const t = major ? Math.max(4, rulerPad * 0.32) : Math.max(2, rulerPad * 0.16);
      ticks.push(`M${f(px)} ${f(y0 - t)}V${f(y0)}M${f(px)} ${f(y0 + rows * cell)}v${f(t)}`);
      if (major) {
        labels.push(`<text x="${f(px)}" y="${f(y0 - rulerPad * 0.6)}">${x}</text>`);
        labels.push(`<text x="${f(px)}" y="${f(y0 + rows * cell + rulerPad * 0.6)}">${x}</text>`);
      }
    }
    for (let y = 1; y <= rows; y++) {
      const py = y0 + (y - 0.5) * cell;
      const major = y % step === 0;
      const t = major ? Math.max(4, rulerPad * 0.32) : Math.max(2, rulerPad * 0.16);
      ticks.push(`M${f(x0 - t)} ${f(py)}H${f(x0)}M${f(x0 + cols * cell)} ${f(py)}h${f(t)}`);
      if (major) {
        labels.push(`<text x="${f(x0 - rulerPad * 0.54)}" y="${f(py)}">${y}</text>`);
        labels.push(`<text x="${f(x0 + cols * cell + rulerPad * 0.54)}" y="${f(py)}">${y}</text>`);
      }
    }
    out.push(`<path d="${ticks.join('')}" stroke="${rgbCss(tones.ink, 0.42)}" stroke-width="${f(Math.max(0.6, cell / 24))}" fill="none"/>`);
    out.push(`<g fill="${ink}" font-size="${f(fs2)}" text-anchor="middle" dominant-baseline="middle">${labels.join('')}</g>`);
    out.push(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(cols * cell)}" height="${f(rows * cell)}" fill="none" stroke="${rgbCss(tones.ink, 0.32)}"/>`);
  }

  out.push('</svg>');
  return out.join('\n');
}

function escapeXml(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
}
