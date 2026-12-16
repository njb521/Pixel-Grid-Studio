// 全部可调参数与默认值（单一来源）
export const DEFAULT_OPTS = {
  // ---------- 输入 / 采样 ----------
  cols: 64,                 // 横向格数
  keepAspect: true,         // 行数跟随图片比例
  aspect: 'fit',            // fit | cover | stretch
  bg: 'none',               // none | auto | color
  bgColorPick: '#ffffff',
  tolerance: 0.12,
  maxDim: 1400,             // 采样前的最大边长

  // ---------- 网格几何 ----------
  cellSize: 16,             // 每格像素
  gap: 0.16,                // 格子间缝（占格子比例）
  radius: 0.16,             // 圆角（占格内尺寸比例）
  gridLines: true,
  rulers: true,

  // ---------- 配色 ----------
  tone: 'mono',             // original | mono | duotone | gray
  paper: '#F6E7E2',
  ink: '#B41F2A',
  duoA: '#F7E7E1',
  duoB: '#1B3A63',
  lighten: 0.5,             // 格底色向纸色混合比例
  levels: 6,                // 非 original 模式的色调级数
  paletteK: 24,             // original 模式的色数
  dither: 'bayer',          // none | bayer | fs
  ditherStrength: 1,

  // ---------- 色号 ----------
  style: 'tint',            // tint | blocks | ascii | dots
  labels: true,
  label: 'code',            // code | hex | index | none
  inkMode: 'auto',          // auto | white | dark | custom
  customInk: '#ffffff',
  colorize: true,           // ascii / dots 是否着色

  // ---------- 画面 ----------
  bgColor: '#FBF6F3',
  transparentBg: false,
  brightness: 1,
  contrast: 1,
  saturation: 1,
  invert: false,

  seed: 11,
};

export const RANGE_META = {
  optCols:      { key: 'cols', type: 'int', decimals: 0 },
  optCell:      { key: 'cellSize', type: 'int', decimals: 0 },
  optGap:       { key: 'gap', type: 'float', decimals: 2 },
  optRadius:    { key: 'radius', type: 'float', decimals: 2 },
  optLighten:   { key: 'lighten', type: 'float', decimals: 2 },
  optLevels:    { key: 'levels', type: 'int', decimals: 0 },
  optPaletteK:  { key: 'paletteK', type: 'int', decimals: 0 },
  optTolerance: { key: 'tolerance', type: 'float', decimals: 2 },
  optBright:    { key: 'brightness', type: 'float', decimals: 2 },
  optContrast:  { key: 'contrast', type: 'float', decimals: 2 },
  optSat:       { key: 'saturation', type: 'float', decimals: 2 },
};

export const SELECT_META = {
  optBg: 'bg',
  optAspect: 'aspect',
  optTone: 'tone',
  optLabel: 'label',
  optInkMode: 'inkMode',
  optDither: 'dither',
};

export const COLOR_META = {
  optPaper: 'paper',
  optInk: 'ink',
  optBgCanvas: 'bgColor',
  optBgColor: 'bgColorPick',
  optCustomInk: 'customInk',
};

export const CHECK_META = {
  optKeepAspect: 'keepAspect',
  optGridLines: 'gridLines',
  optRulers: 'rulers',
  optTransparent: 'transparentBg',
  optInvert: 'invert',
};
