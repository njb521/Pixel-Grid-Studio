// 预设：一组参数补丁（未给出的键沿用当前值）
export const PRESETS = {
  poster: {
    name: '海报红',
    patch: {
      style: 'tint', tone: 'mono', paper: '#F6E7E2', ink: '#B41F2A',
      lighten: 0.5, levels: 6, label: 'code', paletteK: 16, dither: 'bayer',
      gap: 0.18, radius: 0.16, cellSize: 16, bgColor: '#FBF6F3',
      gridLines: true, rulers: true, inkMode: 'auto', labels: true,
    },
  },
  noir: {
    name: '黑白网点',
    patch: {
      style: 'dots', tone: 'gray', paper: '#FFFFFF', ink: '#111111',
      lighten: 0.1, levels: 8, label: 'none', labels: false, paletteK: 10,
      dither: 'fs', ditherStrength: 0.9, gap: 0, radius: 0, cellSize: 12,
      bgColor: '#FFFFFF', gridLines: false, rulers: true, colorize: false,
    },
  },
  pixel: {
    name: '8-bit 像素',
    patch: {
      style: 'blocks', tone: 'original', paletteK: 12, label: 'none', labels: false,
      dither: 'none', gap: 0.04, radius: 0.04, cellSize: 12, bgColor: '#111114',
      gridLines: false, rulers: false, lighten: 0, transparentBg: false,
    },
  },
  matrix: {
    name: '字母矩阵',
    patch: {
      style: 'ascii', tone: 'mono', paper: '#0B1A12', ink: '#6BF08C',
      lighten: 0.1, levels: 10, label: 'none', labels: false, colorize: false,
      gap: 0, radius: 0, cellSize: 11, bgColor: '#06100A', gridLines: false,
      rulers: false, inkMode: 'auto', transparentBg: false,
    },
  },
  blueprint: {
    name: '蓝图',
    patch: {
      style: 'tint', tone: 'duotone', duoA: '#DCE8F5', duoB: '#12305E',
      label: 'hex', labels: true, inkMode: 'auto', levels: 7, lighten: 0.42,
      cellSize: 15, gap: 0.14, radius: 0.1, paletteK: 18, dither: 'bayer',
      bgColor: '#EEF4FB', gridLines: true, rulers: true,
    },
  },
  paper: {
    name: '单色印刷',
    patch: {
      style: 'tint', tone: 'mono', paper: '#F4EFE6', ink: '#2B2A28',
      lighten: 0.62, levels: 4, label: 'index', labels: true, inkMode: 'auto',
      cellSize: 17, gap: 0.2, radius: 0.22, paletteK: 8, dither: 'bayer',
      bgColor: '#FBF8F2', gridLines: true, rulers: true,
    },
  },
};

/** 应用补丁（返回新对象） */
export function applyPreset(opts, name) {
  const p = PRESETS[name];
  if (!p) return opts;
  return { ...opts, ...p.patch };
}
