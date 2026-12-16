// 构建：把多文件源码打包成「单文件 HTML」，双击即可用（file:// 也能跑）
// 用法：node tools/build.mjs
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = resolve(root, 'dist/pixel-grid-studio.html');

const res = await build({
  entryPoints: [resolve(root, 'js/main.js')],
  bundle: true,
  format: 'iife',
  target: ['chrome100', 'firefox100', 'safari15'],
  minify: true,
  legalComments: 'none',
  write: false,
});
const js = res.outputFiles[0].text;

let html = await readFile(resolve(root, 'index.html'), 'utf8');
const css = await readFile(resolve(root, 'styles.css'), 'utf8');

// 示例图片内联成 data URI，脱离目录也能用
const demo = await readFile(resolve(root, 'assets/demo-photo.png'));
const demoUri = 'data:image/png;base64,' + demo.toString('base64');

html = html
  .replace('<link rel="stylesheet" href="./styles.css" />', () => `<style>\n${css}\n</style>`)
  .replace(
    '<script type="module" src="./js/main.js"></script>',
    () => `<script>\n${js.replaceAll('"./assets/demo-photo.png"', JSON.stringify(demoUri))}\n</script>`,
  );

await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, html, 'utf8');
const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log(`已生成 ${outFile}（${kb} KB，单文件可离线运行）`);
