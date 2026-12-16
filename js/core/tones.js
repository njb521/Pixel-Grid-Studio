// 色调：纸/墨锚点、非原色模式的色阶、基础色彩调整
import { hexToRgb, mixRgb, clamp255, adjustRgb } from './color.js';

export function hslToRgb(h, s, l) {
  const hh = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = hh / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0; let g = 0; let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [clamp255((r + m) * 255), clamp255((g + m) * 255), clamp255((b + m) * 255)];
}

/** 由选项构造纸 / 墨 / 双色锚点（十六进制无效时按色相推导） */
export function makeTones(opts) {
  const hue = opts.hue ?? 355;
  const paper = hexToRgb(opts.paper) || hslToRgb(hue, 0.4, 0.94);
  const ink = hexToRgb(opts.ink) || hslToRgb(hue, 0.82, 0.4);
  const duoA = hexToRgb(opts.duoA) || paper;
  const duoB = hexToRgb(opts.duoB) || hslToRgb((hue + 200) % 360, 0.5, 0.26);
  return { paper, ink, duoA, duoB };
}

/** 单格颜色调整（亮度 / 对比度 / 饱和度 / 反相） */
export function adjustCell(rgb, opts) {
  return adjustRgb(rgb, {
    brightness: opts.brightness ?? 1,
    contrast: opts.contrast ?? 1,
    saturation: opts.saturation ?? 1,
    invert: !!opts.invert,
  });
}

/**
 * 非原色模式的目标色阶（由纸→墨 / 双色 / 灰阶生成 levels 级）。
 * 顺序：0 = 最接近纸（最浅），末尾 = 最重。
 */
export function tonePalette(opts, tones) {
  const n = Math.max(2, Math.min(24, Math.round(opts.levels ?? 6)));
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    if (opts.tone === 'gray') {
      const g = 250 - 228 * t;
      out.push([Math.round(g), Math.round(g), Math.round(g * 0.996)]);
    } else if (opts.tone === 'duotone') {
      out.push(mixRgb(tones.duoA, tones.duoB, t).map(clamp255));
    } else {
      out.push(mixRgb(tones.paper, tones.ink, Math.pow(t, 0.9)).map(clamp255));
    }
  }
  return out;
}
