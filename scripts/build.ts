/**
 * 构建脚本：把 src/ 下的 TypeScript 构建为可安装扩展 package/。
 * - service → ESM（宿主用 app runtime 的 Node 执行）
 * - panel   → IIFE（沙箱 iframe 无法加载 ESM）
 * - plugin  → ESM（OpenCode 通过 bare import() 加载，无外部依赖）
 *
 * 用法：bun scripts/build.ts        构建
 *       bun scripts/build.ts --check-only   只做 manifest/文件完整性检查
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const pkgDir = path.join(root, 'package');
const checkOnly = process.argv.includes('--check-only');

type Step = { name: string; entry: string; outdir: string; target: 'node' | 'browser' | 'bun'; format: 'esm' | 'iife' };

const steps: Step[] = [
  { name: 'service/main.js', entry: 'src/service/main.ts', outdir: 'package/service', target: 'node', format: 'esm' },
  { name: 'panel/main.js', entry: 'src/panel/main.ts', outdir: 'package/panel', target: 'browser', format: 'iife' },
  { name: 'plugin/index.js', entry: 'src/plugin/index.ts', outdir: 'package/plugin', target: 'bun', format: 'esm' },
];

if (!checkOnly) {
  for (const step of steps) {
    const result = await Bun.build({
      entrypoints: [path.join(root, step.entry)],
      outdir: path.join(root, step.outdir),
      target: step.target,
      format: step.format,
      minify: false,
      sourcemap: 'none',
      external: [],
    });
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      process.exit(1);
    }
    console.error(`built ${step.name}`);
  }
}

// ---------- 安装清单与文件完整性（对照 SDK ship checklist） ----------

const manifestPath = path.join(pkgDir, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
  version: string;
  openchamber: { contributes: Record<string, unknown>; };
};

const problems: string[] = [];
const mustExist: string[] = [
  'package/package.json',
  'package/panel/index.html',
  'package/panel/main.js',
  'package/service/main.js',
  'package/plugin/index.js',
  'package/plugin/package.json',
];
for (const rel of mustExist) {
  if (!fs.existsSync(path.join(root, rel))) problems.push(`missing: ${rel}`);
}
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) problems.push('package.json version 必须是 semver');
const contributes = manifest.openchamber.contributes;
const panel = contributes.panel as { entry?: string } | undefined;
const page = contributes.page as { entry?: string } | true | undefined;
const panelEntry = panel?.entry ?? null;
const pageEntry = page === true ? panelEntry : (page && typeof page === 'object' ? page.entry ?? null : null);
if (!panelEntry && !pageEntry) problems.push('manifest 需要 panel.entry 或 page.entry');
const service = contributes.service as { entry?: string } | undefined;
if (!service?.entry) problems.push('manifest 缺少 service.entry');
if (service?.entry && !fs.existsSync(path.join(pkgDir, service.entry))) problems.push(`service.entry 不存在: ${service.entry}`);
if (panelEntry && !fs.existsSync(path.join(pkgDir, panelEntry))) problems.push(`panel.entry 不存在: ${panelEntry}`);
if (pageEntry && !fs.existsSync(path.join(pkgDir, pageEntry))) problems.push(`page.entry 不存在: ${pageEntry}`);
// page HTML 引用的脚本必须存在（相对 page entry 所在目录）
const pagePath = path.join(pkgDir, pageEntry ?? panelEntry ?? 'panel/index.html');
const pageDir = path.dirname(pagePath);
const panelHtml = fs.readFileSync(pagePath, 'utf8');
for (const match of panelHtml.matchAll(/<script src="([^"]+)"/g)) {
  const src = match[1];
  if (!fs.existsSync(path.join(pageDir, src.replace(/^\.\//, '')))) problems.push(`page HTML 引用的脚本不存在: ${src}`);
}

if (problems.length) {
  console.error('check failed:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.error('check passed: manifest 与构建产物完整');
