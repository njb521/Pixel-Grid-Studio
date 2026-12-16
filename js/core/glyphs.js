// 字符与字形工具：色号编码、字形测量缓存
import { shortHex } from './color.js';

export const MONO_STACK =
  '"JetBrains Mono", "IBM Plex Mono", "Cascadia Mono", "SF Mono", ui-monospace, Consolas, "Noto Sans Mono", monospace';

// 去掉易混淆的 I/O/Q/1
export const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function base36(n, pad = 2) {
  let s = '';
  let v = Math.max(0, n | 0);
  do { s = B36[v % 36] + s; v = Math.floor(v / 36); } while (v > 0);
  return s.padStart(pad, '0');
}

/**
 * 为一组色板颜色生成稳定、易读的短码。
 * style: code（字母+数字，如 F13）| hex（三位十六进制）| index | name | none
 */
export function buildCodes(palette, style = 'code') {
  const codes = [];
  const seen = new Set();
  palette.forEach((rgb, i) => {
    let code;
    if (style === 'hex') code = shortHex(rgb);
    else if (style === 'index') code = base36(i + 1, 2);
    else if (style === 'none') code = '';
    else {
      // 同一字母下 16 个：A1..A16 B1..B16 …（参考图那种 F13 / E16 风格，25×16 = 400 个不重复）
      const per = 16;
      const letter = LETTERS[Math.floor(i / per) % LETTERS.length];
      code = letter + String((i % per) + 1);
    }
    if (code && seen.has(code)) code = code + '+';
    if (code) seen.add(code);
    codes.push(code);
  });
  return codes;
}

const fontCache = new Map();

/** 估一个能让 text 放进 maxW×maxH 的字号（带缓存） */
export function fitFontSize(text, maxW, maxH, weight = 700, family = MONO_STACK) {
  const key = `${text}|${maxW.toFixed(1)}|${maxH.toFixed(1)}|${weight}`;
  const hit = fontCache.get(key);
  if (hit != null) return hit;
  let probe = null;
  try { probe = document.createElement('canvas').getContext('2d'); } catch { probe = null; }
  let size;
  const len = Math.max(1, String(text).length);
  // 等宽字体：字宽约 0.6em，大写高度约 0.72em
  const byWidth = maxW / (len * 0.62);
  const byHeight = maxH / 0.74;
  size = Math.min(byWidth, byHeight);
  if (probe) {
    probe.font = `${weight} ${size.toFixed(2)}px ${family}`;
    const w = probe.measureText(String(text)).width || 1;
    if (w > maxW) size = (size * maxW) / w;
  }
  size = Math.max(1, size);
  if (fontCache.size > 3000) fontCache.clear();
  fontCache.set(key, size);
  return size;
}

export function clearFontCache() { fontCache.clear(); }
