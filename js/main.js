// 应用入口：DOM 绑定、状态、渲染调度、导入与导出
import { DEFAULT_OPTS } from './options.js';
import { decodeImage, rasterize, sampleGrid, MAX_SAMPLE_DIM } from './core/image.js';
import { buildScene, sceneStats } from './core/pipeline.js';
import { layoutFor, drawScene, renderToCanvas, renderToSvg } from './renderer.js';
import { PRESETS, applyPreset } from './presets.js';
import { shortHex, rgbToHex } from './core/color.js';

const SAMPLE_URL = './assets/demo-photo.png';

const RANGE_IDS = {
  optCols: 'cols', optCell: 'cellSize', optGap: 'gap', optRadius: 'radius',
  optLighten: 'lighten', optLevels: 'levels', optPaletteK: 'paletteK',
  optTolerance: 'tolerance', optBright: 'brightness', optContrast: 'contrast', optSat: 'saturation',
};
const SELECT_IDS = {
  optBg: 'bg', optAspect: 'aspect', optTone: 'tone', optLabel: 'label',
  optInkMode: 'inkMode', optDither: 'dither',
};
const COLOR_IDS = {
  optPaper: 'paper', optInk: 'ink', optDuoA: 'duoA', optDuoB: 'duoB',
  optBgColor: 'bgColorPick', optBgCanvas: 'bgColor', optCustomInk: 'customInk',
};
const CHECK_IDS = {
  optKeepAspect: 'keepAspect', optGridLines: 'gridLines', optRulers: 'rulers',
  optTransparent: 'transparentBg', optInvert: 'invert', optLabels: 'labels', optColorize: 'colorize',
};
const OUTPUT_IDS = {
  outCols: 'cols', outCell: 'cellSize', outGap: 'gap', outRadius: 'radius',
  outLighten: 'lighten', outLevels: 'levels', outPalette: 'paletteK',
  outTolerance: 'tolerance', outBright: 'brightness', outContrast: 'contrast', outSat: 'saturation',
};
const DECIMALS = { gap: 2, radius: 2, lighten: 2, tolerance: 2, brightness: 2, contrast: 2, saturation: 2 };

const state = {
  opts: { ...DEFAULT_OPTS },
  bitmap: null,
  raster: null,
  grid: null,
  scene: null,
  fileName: '',
  fileSize: 0,
  zoom: 1,
  fitZoom: 1,
  autoFit: true,      // true = 缩放跟随「适应窗口」，用户手动缩放后关闭
  frame: 0,
  busy: false,
};

const $ = (id) => document.getElementById(id);
const el = {};

function cacheEls() {
  for (const id of [
    ...Object.keys(RANGE_IDS), ...Object.keys(SELECT_IDS), ...Object.keys(COLOR_IDS),
    ...Object.keys(CHECK_IDS), ...Object.keys(OUTPUT_IDS),
    'preview', 'canvasWrap', 'canvasInner', 'emptyState', 'stageInfo', 'swatches', 'toast',
    'loading', 'dropzone', 'fileInput', 'fileMeta', 'thumbCanvas', 'metaName', 'metaSize',
    'btnSample', 'btnReset', 'btnExport', 'btnExportMenu', 'exportMenu', 'btnEmptySample',
    'btnClearImage', 'zoomIn', 'zoomOut', 'zoomFit', 'segStyle', 'presets',
    'bgColorField', 'toleranceField', 'duoRow', 'lightenField', 'levelsField',
    'paletteKField', 'customInkField', 'labelsRow',
  ]) el[id] = $(id);
}

// ---------------- 控件 ↔ 状态 ----------------

function fmt(key, v) {
  const d = DECIMALS[key];
  return d ? Number(v).toFixed(d) : String(Math.round(v));
}

function fillTrack(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const v = Number(input.value);
  const pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', pct.toFixed(1) + '%');
}

function writeControls() {
  const o = state.opts;
  for (const [id, key] of Object.entries(RANGE_IDS)) {
    const input = el[id];
    if (!input) continue;
    input.value = o[key];
    fillTrack(input);
    const out = el['out' + id.slice(3)];
    if (out) out.textContent = fmt(key, o[key]);
  }
  for (const [id, key] of Object.entries(SELECT_IDS)) if (el[id]) el[id].value = o[key];
  for (const [id, key] of Object.entries(COLOR_IDS)) if (el[id]) el[id].value = String(o[key]).toLowerCase();
  for (const [id, key] of Object.entries(CHECK_IDS)) if (el[id]) el[id].checked = !!o[key];

  for (const btn of el.segStyle.querySelectorAll('button')) {
    const on = btn.dataset.value === o.style;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  }
  syncVisibility();
}

function syncVisibility() {
  const o = state.opts;
  const show = (node, on) => { if (node) node.hidden = !on; };
  show(el.bgColorField, o.bg === 'color');
  show(el.toleranceField, o.bg !== 'none');
  show(el.duoRow, o.tone === 'duotone');
  show(el.lightenField, o.tone !== 'original' && (o.style === 'tint' || o.style === 'blocks'));
  show(el.levelsField, o.tone !== 'original');
  show(el.paletteKField, o.tone === 'original');
  show(el.customInkField, o.inkMode === 'custom');
  show(el.labelsRow, o.style === 'tint' || o.style === 'blocks');
  if (el.optLabel) el.optLabel.disabled = !(o.style === 'tint' || o.style === 'blocks');
}

let pending = false;
function scheduleRender() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; render(); });
}

// ---------------- 渲染 ----------------

function ensureScene() {
  if (!state.raster) { state.grid = null; state.scene = null; return false; }
  const o = state.opts;
  state.grid = sampleGrid(state.raster, {
    cols: Math.round(o.cols),
    aspect: o.aspect,
    bg: o.bg,
    bgColor: hexPretty(o.bgColorPick),
    tolerance: o.tolerance,
    keepAspect: !!o.keepAspect,
    rows: o.keepAspect ? undefined : Math.round(o.cols),
  });
  state.scene = buildScene(state.grid, o);
  return true;
}

function hexPretty(hex) {
  const s = String(hex || '#ffffff').replace('#', '');
  const h = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
}

function computeFit() {
  if (!state.scene) return 1;
  const layout = layoutFor(state.scene, state.opts);
  const box = el.canvasWrap.getBoundingClientRect();
  const availW = Math.max(120, box.width - 48);
  const availH = Math.max(120, box.height - 48);
  const z = Math.min(availW / layout.width, availH / layout.height);
  return Math.max(0.05, Math.min(4, z));
}

function render() {
  if (!ensureScene()) {
    el.preview.hidden = true;
    el.emptyState.hidden = false;
    el.stageInfo.textContent = '尚未导入图片';
    el.swatches.innerHTML = '';
    return;
  }
  const o = state.opts;
  const scene = state.scene;
  const layout = layoutFor(scene, o);
  el.emptyState.hidden = true;
  el.preview.hidden = false;

  // 自动适应：格数 / 格子大小变化后仍铺满视口
  if (state.autoFit) {
    state.zoom = computeFit();
    state.fitZoom = state.zoom;
  }

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const zoom = state.zoom || 1;
  const cssW = Math.max(1, layout.width * zoom);
  const cssH = Math.max(1, layout.height * zoom);
  const px = Math.min(2, dpr) * zoom;
  const canvas = el.preview;
  const w = Math.max(1, Math.round(layout.width * px));
  const h = Math.max(1, Math.round(layout.height * px));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  canvas.style.width = cssW.toFixed(1) + 'px';
  canvas.style.height = cssH.toFixed(1) + 'px';
  drawScene(canvas.getContext('2d'), scene, o, px);

  const st = sceneStats(scene);
  el.stageInfo.textContent =
    `${st.cols} × ${st.rows} 格 · ${st.cells} 格 · ${st.colors} 色 · 缩放 ${(zoom * 100).toFixed(0)}%`;
  renderSwatches(scene, o);
}

function renderSwatches(scene, o) {
  const host = el.swatches;
  host.innerHTML = '';
  const codes = scene.codes || [];
  const n = Math.min(scene.palette.length, 24);
  for (let i = 0; i < n; i++) {
    const rgb = scene.palette[i];
    const hex = rgbToHex(rgb);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.title = `点击复制 ${hex}`;
    const dot = document.createElement('i');
    dot.style.background = hex;
    btn.appendChild(dot);
    const label = document.createElement('span');
    label.textContent = codes[i] || shortHex(rgb);
    btn.appendChild(label);
    btn.addEventListener('click', () => copyText(hex, `已复制 ${hex}`));
    host.appendChild(btn);
  }
  if (scene.palette.length > n) {
    const more = document.createElement('span');
    more.className = 'swatch-more';
    more.textContent = `+${scene.palette.length - n}`;
    host.appendChild(more);
  }
}

// ---------------- 图片导入 ----------------

function setBusy(on, text) {
  state.busy = on;
  el.loading.hidden = !on;
  if (on && text) el.loading.querySelector('span').textContent = text;
}

function toast(msg, ms = 2000) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.toast.classList.remove('show'), ms);
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    if (msg) toast(msg);
  } catch {
    toast('复制失败：' + text, 2600);
  }
}

async function loadSource(source, name = '图片', size = 0) {
  setBusy(true, '解码图片…');
  try {
    const bmp = await decodeImage(source);
    if (!bmp || !(bmp.width || bmp.naturalWidth)) throw new Error('图片无效');
    state.bitmap = bmp;
    state.raster = rasterize(bmp, Math.min(MAX_SAMPLE_DIM, state.opts.maxDim || MAX_SAMPLE_DIM));
    state.fileName = name;
    state.fileSize = size;
    updateFileMeta(bmp, name, size);
    state.autoFit = true;
    render();
    const st = sceneStats(state.scene);
    toast(`已载入 ${name} · ${st.cols}×${st.rows} 格`, 1800);
  } catch (err) {
    console.error(err);
    toast('载入失败：' + (err?.message || err), 3200);
  } finally {
    setBusy(false);
  }
}

function updateFileMeta(bitmap, name, size) {
  el.fileMeta.hidden = false;
  el.metaName.textContent = name;
  const w = bitmap.width || bitmap.naturalWidth;
  const h = bitmap.height || bitmap.naturalHeight;
  el.metaSize.textContent = `${w} × ${h}${size ? ' · ' + (size / 1024).toFixed(0) + ' KB' : ''}`;
  const tc = el.thumbCanvas;
  const ctx = tc.getContext('2d');
  ctx.clearRect(0, 0, tc.width, tc.height);
  const s = Math.max(tc.width / w, tc.height / h);
  const dw = w * s;
  const dh = h * s;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (tc.width - dw) / 2, (tc.height - dh) / 2, dw, dh);
}

function clearImage() {
  state.bitmap = null;
  state.raster = null;
  state.grid = null;
  state.scene = null;
  state.fileName = '';
  el.fileMeta.hidden = true;
  el.swatches.innerHTML = '';
  render();
}

function handleFiles(files) {
  const f = files && files[0];
  if (!f) return;
  if (!/^image\//.test(f.type) && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name)) {
    toast('请选择图片文件', 2400);
    return;
  }
  loadSource(f, f.name, f.size);
}

// ---------------- 导出 ----------------

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function baseName() {
  const n = state.fileName.replace(/\.[^.]+$/, '') || 'pixel-grid';
  return n.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
}

function exportPng(scale) {
  if (!state.scene) { toast('请先导入图片', 2000); return; }
  const { canvas } = renderToCanvas(state.scene, state.opts, scale);
  canvas.toBlob((blob) => {
    if (!blob) { toast('导出失败', 2400); return; }
    download(blob, `${baseName()}_grid_${scale}x.png`);
    toast(`已导出 PNG ${scale}×`, 1800);
  }, 'image/png');
}

function exportSvg() {
  if (!state.scene) { toast('请先导入图片', 2000); return; }
  const svg = renderToSvg(state.scene, state.opts);
  download(new Blob([svg], { type: 'image/svg+xml' }), `${baseName()}_grid.svg`);
  toast('已导出 SVG', 1800);
}

function exportJson() {
  if (!state.scene || !state.grid) { toast('请先导入图片', 2000); return; }
  const scene = state.scene;
  const data = {
    meta: {
      source: state.fileName,
      cols: scene.cols,
      rows: scene.rows,
      cellSize: state.opts.cellSize,
      style: state.opts.style,
      tone: state.opts.tone,
      generatedAt: new Date().toISOString(),
    },
    palette: scene.palette.map((rgb, i) => ({ code: scene.codes[i] || '', hex: rgbToHex(rgb), rgb: rgb.map(Math.round) })),
    cells: Array.from(scene.idx).map((i) => (i < 0 ? null : i)),
    options: { ...state.opts, palette: null },
  };
  download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${baseName()}_grid.json`);
  toast('已导出 JSON', 1800);
}

function openExportMenu() {
  const menu = el.exportMenu;
  const btn = el.btnExportMenu;
  const r = btn.getBoundingClientRect();
  menu.hidden = false;
  const mw = menu.offsetWidth || 210;
  const mh = menu.offsetHeight || 200;
  let left = Math.min(r.right - mw, window.innerWidth - mw - 8);
  left = Math.max(8, left);
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  btn.setAttribute('aria-expanded', 'true');
}

function closeExportMenu() {
  el.exportMenu.hidden = true;
  el.btnExportMenu.setAttribute('aria-expanded', 'false');
}

// ---------------- 缩放 ----------------

function setZoom(z) {
  state.autoFit = false;
  state.zoom = Math.max(0.05, Math.min(8, z));
  render();
}

function zoomBy(factor) {
  setZoom((state.zoom || 1) * factor);
}

// ---------------- 事件绑定 ----------------

function bind() {
  for (const [id, key] of Object.entries(RANGE_IDS)) {
    const input = el[id];
    if (!input) continue;
    input.addEventListener('input', () => {
      const v = Number(input.value);
      state.opts[key] = v;
      fillTrack(input);
      const out = el['out' + id.slice(3)];
      if (out) out.textContent = fmt(key, v);
      scheduleRender();
    });
  }
  for (const [id, key] of Object.entries(SELECT_IDS)) {
    const node = el[id];
    if (!node) continue;
    node.addEventListener('change', () => {
      state.opts[key] = node.value;
      syncVisibility();
      scheduleRender();
    });
  }
  for (const [id, key] of Object.entries(COLOR_IDS)) {
    const node = el[id];
    if (!node) continue;
    node.addEventListener('input', () => {
      state.opts[key] = node.value;
      scheduleRender();
    });
  }
  for (const [id, key] of Object.entries(CHECK_IDS)) {
    const node = el[id];
    if (!node) continue;
    node.addEventListener('change', () => {
      state.opts[key] = node.checked;
      syncVisibility();
      scheduleRender();
    });
  }

  el.segStyle.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    state.opts.style = btn.dataset.value;
    for (const b of el.segStyle.querySelectorAll('button')) {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    }
    syncVisibility();
    scheduleRender();
  });

  el.presets.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset]');
    if (!btn) return;
    const name = btn.dataset.preset;
    state.opts = applyPreset(state.opts, name);
    writeControls();
    state.autoFit = true;
    scheduleRender();
    toast(`已应用预设：${PRESETS[name]?.name || name}`, 1600);
  });

  // 导入
  el.dropzone.addEventListener('click', () => el.fileInput.click());
  el.dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); }
  });
  el.fileInput.addEventListener('change', () => {
    handleFiles(el.fileInput.files);
    el.fileInput.value = '';
  });
  el.btnClearImage.addEventListener('click', (e) => { e.stopPropagation(); clearImage(); });

  let dragDepth = 0;
  const over = (on) => el.dropzone.classList.toggle('over', on);
  window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; over(true); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && document.documentElement.contains(e.relatedTarget)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) over(false);
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    over(false);
    if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
  });

  window.addEventListener('paste', async (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await loadSource(file, `剪贴板.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, file.size);
        }
        return;
      }
    }
  });

  el.btnSample.addEventListener('click', () => loadSource(SAMPLE_URL, '示例图片.png'));
  el.btnEmptySample.addEventListener('click', () => loadSource(SAMPLE_URL, '示例图片.png'));
  el.btnReset.addEventListener('click', () => {
    const keep = { cols: state.opts.cols };
    state.opts = { ...DEFAULT_OPTS, ...keep };
    writeControls();
    state.autoFit = true;
    scheduleRender();
    toast('已恢复默认参数', 1600);
  });

  // 导出
  el.btnExport.addEventListener('click', () => exportPng(2));
  el.btnExportMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    if (el.exportMenu.hidden) openExportMenu(); else closeExportMenu();
  });
  el.exportMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-export]');
    if (!btn) return;
    closeExportMenu();
    const kind = btn.dataset.export;
    if (kind === 'svg') exportSvg();
    else if (kind === 'json') exportJson();
    else if (kind === 'png1') exportPng(1);
    else if (kind === 'png2') exportPng(2);
    else if (kind === 'png3') exportPng(3);
  });
  document.addEventListener('click', (e) => {
    if (!el.exportMenu.hidden && !el.exportMenu.contains(e.target) && e.target !== el.btnExportMenu) closeExportMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeExportMenu();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      exportPng(2);
    }
  });

  // 缩放
  el.zoomIn.addEventListener('click', () => zoomBy(1.25));
  el.zoomOut.addEventListener('click', () => zoomBy(1 / 1.25));
  el.zoomFit.addEventListener('click', () => {
    state.autoFit = true;
    state.zoom = computeFit();
    state.fitZoom = state.zoom;
    render();
  });
  el.canvasWrap.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  }, { passive: false });

  let resizeTimer = 0;
  let lastBox = el.canvasWrap.getBoundingClientRect().width;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!state.scene) return;
      const w = el.canvasWrap.getBoundingClientRect().width;
      if (Math.abs(w - lastBox) < 6) return;
      lastBox = w;
      render();
    }, 120);
  });
}

function init() {
  cacheEls();
  bind();
  writeControls();
  render();
  // 首屏自动载入示例，便于直接看到效果
  loadSource(SAMPLE_URL, '示例图片.png').catch(() => {});
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
