#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { access, copyFile, cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.dirname(SCRIPT_DIR);
const RENDERER_PATH = path.join(SKILL_DIR, 'assets', 'renderer.js');
const THREE_URL = pathToFileURL(path.join(SKILL_DIR, 'assets', 'three', 'three.module.min.js')).href;
const LAYOUT_URL = pathToFileURL(path.join(SKILL_DIR, 'assets', 'layout-template.svg')).href;
const VIEW_SIZES = {
  overall: [944, 532],
  top: [472, 532],
  'detail-1': [472, 232],
  'detail-2': [472, 232],
  'detail-3': [472, 232],
};
const OBJECT_TYPES = new Set(['box', 'cylinder', 'plane', 'extrude', 'tube']);

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith('--')) fail(`Unexpected argument: ${token}`);
    const key = token.slice(2);
    const value = rest[index + 1];
    if (!value || value.startsWith('--')) fail(`Missing value for --${key}`);
    options[key] = value;
    index += 1;
  }
  return { command, options };
}

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function vector(value, length, label, errors, { positive = false } = {}) {
  if (!Array.isArray(value) || value.length !== length || !value.every(isNumber)) {
    errors.push(`${label} must be an array of ${length} finite numbers`);
    return false;
  }
  if (positive && value.some((item) => item <= 0)) {
    errors.push(`${label} values must be greater than zero`);
    return false;
  }
  return true;
}

function inBounds(point, bounds) {
  return point.every((value, index) => value >= bounds.min[index] && value <= bounds.max[index]);
}

function validateCamera(camera, label, bounds, errors, { top = false, requireFocus = false, objectIds } = {}) {
  if (!camera || typeof camera !== 'object') {
    errors.push(`${label} is required`);
    return;
  }
  if (camera.kind !== 'orthographic') errors.push(`${label}.kind must be "orthographic"`);
  const hasPosition = vector(camera.position, 3, `${label}.position`, errors);
  const hasTarget = vector(camera.target, 3, `${label}.target`, errors);
  vector(camera.up ?? [0, 1, 0], 3, `${label}.up`, errors);
  if (!isNumber(camera.orthoSize) || camera.orthoSize <= 0) {
    errors.push(`${label}.orthoSize must be greater than zero`);
  }
  if (hasPosition && hasTarget) {
    const distance = Math.hypot(...camera.position.map((value, index) => value - camera.target[index]));
    if (distance < 0.01) errors.push(`${label} camera position cannot equal its target`);
    if (!inBounds(camera.target, bounds)) errors.push(`${label}.target lies outside bounds`);
  }
  if (top && hasPosition && hasTarget) {
    if (Math.abs(camera.position[0] - camera.target[0]) > 1e-6 || Math.abs(camera.position[2] - camera.target[2]) > 1e-6) {
      errors.push(`${label} must be strictly vertical: position X/Z must equal target X/Z`);
    }
    if (camera.position[1] <= camera.target[1]) errors.push(`${label} camera must be above its target`);
    const up = camera.up ?? [];
    if (up.length !== 3 || Math.abs(up[0]) > 1e-6 || Math.abs(up[1]) > 1e-6 || Math.abs(up[2] - 1) > 1e-6) {
      errors.push(`${label}.up must be [0, 0, 1] so north is at the top`);
    }
  }
  if (requireFocus) {
    if (!Array.isArray(camera.focusObjectIds) || camera.focusObjectIds.length === 0) {
      errors.push(`${label}.focusObjectIds must contain at least one object id`);
    } else {
      for (const id of camera.focusObjectIds) {
        if (!objectIds.has(id)) errors.push(`${label}.focusObjectIds references missing object: ${id}`);
      }
    }
  }
}

function validateSpec(spec) {
  const errors = [];
  if (!spec || typeof spec !== 'object') return ['spec must be a JSON object'];
  if (spec.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (spec.units !== 'm') errors.push('units must be "m"');
  if (!spec.metadata || typeof spec.metadata !== 'object') errors.push('metadata is required');
  if (!spec.metadata?.slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(spec.metadata.slug)) {
    errors.push('metadata.slug must be lowercase kebab-case');
  }
  if (typeof spec.metadata?.title !== 'string' || !spec.metadata.title.trim()) errors.push('metadata.title is required');
  const hasMin = vector(spec.bounds?.min, 3, 'bounds.min', errors);
  const hasMax = vector(spec.bounds?.max, 3, 'bounds.max', errors);
  if (hasMin && hasMax && spec.bounds.min.some((value, index) => value >= spec.bounds.max[index])) {
    errors.push('every bounds.min value must be smaller than bounds.max');
  }
  if (!Array.isArray(spec.assumptions) || !spec.assumptions.every((item) => typeof item === 'string')) {
    errors.push('assumptions must be an array of strings');
  }
  if (!spec.materials || typeof spec.materials !== 'object' || Array.isArray(spec.materials) || Object.keys(spec.materials).length === 0) {
    errors.push('materials must be a non-empty object');
  }
  for (const [id, material] of Object.entries(spec.materials ?? {})) {
    if (!/^#[0-9a-f]{6}$/i.test(material.color ?? '')) errors.push(`materials.${id}.color must be a six-digit hex color`);
    for (const field of ['roughness', 'metalness']) {
      if (material[field] !== undefined && (!isNumber(material[field]) || material[field] < 0 || material[field] > 1)) {
        errors.push(`materials.${id}.${field} must be between 0 and 1`);
      }
    }
  }
  if (!Array.isArray(spec.objects) || spec.objects.length === 0) errors.push('objects must be a non-empty array');
  const objectIds = new Set();
  for (const [index, object] of (spec.objects ?? []).entries()) {
    const label = `objects[${index}]`;
    if (typeof object.id !== 'string' || !object.id) errors.push(`${label}.id is required`);
    else if (objectIds.has(object.id)) errors.push(`duplicate object id: ${object.id}`);
    else objectIds.add(object.id);
    if (!OBJECT_TYPES.has(object.type)) errors.push(`${label}.type is unsupported: ${object.type}`);
    const hasPosition = vector(object.position, 3, `${label}.position`, errors);
    vector(object.rotation ?? [0, 0, 0], 3, `${label}.rotation`, errors);
    vector(object.scale ?? [1, 1, 1], 3, `${label}.scale`, errors, { positive: true });
    if (hasPosition && hasMin && hasMax && !inBounds(object.position, spec.bounds)) errors.push(`${label}.position lies outside bounds`);
    if (!Object.hasOwn(spec.materials ?? {}, object.material)) errors.push(`${label}.material references missing material: ${object.material}`);
    if (object.type === 'box') vector(object.size, 3, `${label}.size`, errors, { positive: true });
    if (object.type === 'plane') vector(object.size, 2, `${label}.size`, errors, { positive: true });
    if (object.type === 'cylinder') {
      if (!isNumber(object.radius) || object.radius <= 0) errors.push(`${label}.radius must be greater than zero`);
      if (!isNumber(object.height) || object.height <= 0) errors.push(`${label}.height must be greater than zero`);
      if (object.radialSegments !== undefined && (!Number.isInteger(object.radialSegments) || object.radialSegments < 3)) errors.push(`${label}.radialSegments must be an integer >= 3`);
    }
    if (object.type === 'extrude') {
      if (!Array.isArray(object.shape) || object.shape.length < 3) errors.push(`${label}.shape must contain at least three [x,z] points`);
      else object.shape.forEach((point, pointIndex) => vector(point, 2, `${label}.shape[${pointIndex}]`, errors));
      if (!isNumber(object.height) || object.height <= 0) errors.push(`${label}.height must be greater than zero`);
    }
    if (object.type === 'tube') {
      if (!Array.isArray(object.points) || object.points.length < 2) errors.push(`${label}.points must contain at least two [x,y,z] points`);
      else object.points.forEach((point, pointIndex) => vector(point, 3, `${label}.points[${pointIndex}]`, errors));
      if (!isNumber(object.radius) || object.radius <= 0) errors.push(`${label}.radius must be greater than zero`);
    }
    if (object.repeat !== undefined) {
      if (!Number.isInteger(object.repeat.count) || object.repeat.count < 1) errors.push(`${label}.repeat.count must be an integer >= 1`);
      vector(object.repeat.offset, 3, `${label}.repeat.offset`, errors);
    }
  }
  if (!spec.views || typeof spec.views !== 'object') errors.push('views is required');
  if (hasMin && hasMax) {
    validateCamera(spec.views?.overall, 'views.overall', spec.bounds, errors);
    validateCamera(spec.views?.top, 'views.top', spec.bounds, errors, { top: true });
    if (!Array.isArray(spec.views?.details) || spec.views.details.length !== 3) errors.push('views.details must contain exactly three views');
    else spec.views.details.forEach((view, index) => validateCamera(view, `views.details[${index}]`, spec.bounds, errors, { requireFocus: true, objectIds }));
  }
  return errors;
}

async function loadSpec(specPath) {
  let spec;
  try {
    spec = JSON.parse(await readFile(specPath, 'utf8'));
  } catch (error) {
    fail(`Cannot read scene spec ${specPath}: ${error.message}`);
  }
  const errors = validateSpec(spec);
  if (errors.length) fail(`Scene spec validation failed:\n- ${errors.join('\n- ')}`);
  return spec;
}

function safeScriptJson(value) {
  return JSON.stringify(JSON.stringify(value)).replaceAll('<', '\\u003c');
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function exists(filePath) {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveChrome(explicitPath) {
  if (explicitPath) {
    if (await exists(explicitPath)) return explicitPath;
    fail(`The browser passed with --chrome does not exist: ${explicitPath}`);
  }
  if (process.env.CHROME_PATH) {
    if (await exists(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
    fail(`CHROME_PATH does not exist: ${process.env.CHROME_PATH}`);
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }
  fail('Chrome/Chromium was not found. Set CHROME_PATH or pass --chrome /absolute/path. The renderer will not install a browser automatically.');
}

async function capture(chromePath, htmlPath, outputPath, width, height, query = '') {
  const targetUrl = `${pathToFileURL(htmlPath).href}${query}`;
  const profile = await mkdir(path.join(os.tmpdir(), 'scene-sheet-chrome-profiles'), { recursive: true }).then(() => path.join(os.tmpdir(), 'scene-sheet-chrome-profiles', `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`));
  await mkdir(profile, { recursive: true });
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--metrics-recording-only',
    '--no-first-run',
    '--hide-scrollbars',
    '--allow-file-access-from-files',
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=3000',
    '--force-device-scale-factor=1',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    `--screenshot=${outputPath}`,
    targetUrl,
  ];
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let errorOutput = '';
      let settled = false;
      let lastSize = -1;
      let stableTicks = 0;
      const stopChild = () => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGTERM');
          setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
          }, 1000).unref();
        }
      };
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        clearTimeout(timeoutTimer);
        stopChild();
        if (error) reject(error);
        else resolve();
      };
      child.stderr.on('data', (chunk) => {
        if (errorOutput.length < 12000) errorOutput += chunk.toString();
      });
      child.on('error', (error) => finish(error));
      child.on('close', async (code) => {
        if (settled) return;
        if (code === 0 && await exists(outputPath) && (await stat(outputPath)).size >= 1000) finish();
        else finish(new Error(`Chrome capture failed with exit code ${code}. ${errorOutput.trim().slice(-3000)}`));
      });
      const pollTimer = setInterval(async () => {
        if (settled || !(await exists(outputPath))) return;
        const size = (await stat(outputPath)).size;
        stableTicks = size >= 1000 && size === lastSize ? stableTicks + 1 : 0;
        lastSize = size;
        if (stableTicks >= 2) finish();
      }, 250);
      const timeoutTimer = setTimeout(() => {
        finish(new Error(`Chrome timed out after 30 seconds while capturing ${path.basename(outputPath)}. ${errorOutput.trim().slice(-3000)}`));
      }, 30000);
    });
  } finally {
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
  if (!(await exists(outputPath)) || (await stat(outputPath)).size < 1000) fail(`Chrome did not create a usable screenshot: ${outputPath}`);
  const png = await readFile(outputPath);
  const isPng = png.length >= 24 && png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!isPng) fail(`Chrome output is not a valid PNG: ${outputPath}`);
  const actualWidth = png.readUInt32BE(16);
  const actualHeight = png.readUInt32BE(20);
  if (actualWidth !== width || actualHeight !== height) {
    fail(`Chrome produced ${actualWidth}x${actualHeight}, expected ${width}x${height}: ${outputPath}`);
  }
  return { width: actualWidth, height: actualHeight };
}

function makeViewerHtml(spec, rendererSource) {
  const inlineRenderer = rendererSource
    .replace("import * as THREE from './three/three.module.min.js';", `import * as THREE from ${JSON.stringify(THREE_URL)};`)
    .replace('export function renderScene', 'function renderScene');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;overflow:hidden;background:#f4f1e9}canvas{display:block;max-width:none;max-height:none}</style></head>
<body><script type="module">
${inlineRenderer}
const spec = JSON.parse(${safeScriptJson(spec)});
const params = new URLSearchParams(location.search);
const view = params.get('view') || 'overall';
const width = Number(params.get('width'));
const height = Number(params.get('height'));
if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
  throw new Error('Viewer requires explicit width and height query parameters');
}
document.documentElement.style.width = width + 'px';
document.documentElement.style.height = height + 'px';
document.body.style.width = width + 'px';
document.body.style.height = height + 'px';
renderScene(spec, view, { width, height });
</script></body></html>`;
}

function imageTag(src, x, y, width, height) {
  const resolved = path.isAbsolute(src) ? pathToFileURL(src).href : src;
  return `<img src="${escapeHtml(resolved)}" style="left:${x}px;top:${y}px;width:${width}px;height:${height}px">`;
}

function makeBoardHtml(spec, renderPaths, labeled) {
  const detailLabels = spec.views.details.map((view) => view.label ?? '局部细节');
  const m = spec.metadata;
  const labels = labeled ? `
    <div class="title">${escapeHtml(m.title)}</div>
    <div class="subtitle">${escapeHtml(m.subtitle ?? '')}</div>
    <div class="right-title">${escapeHtml(m.topRightTitle ?? '')}</div>
    <div class="right-subtitle">${escapeHtml(m.topRightSubtitle ?? '')}</div>
    <div class="top-label">${escapeHtml(spec.views.top.label ?? '俯视布局')}</div>
    <div class="overall-note">${escapeHtml(m.overallNote ?? spec.views.overall.label ?? '整体轴测')}</div>
    <div class="caption c1">${escapeHtml(detailLabels[0])}</div>
    <div class="caption c2">${escapeHtml(detailLabels[1])}</div>
    <div class="caption c3">${escapeHtml(detailLabels[2])}</div>
    <div class="footer-left">${escapeHtml(m.footerLeft ?? '')}</div>
    <div class="footer-right">${escapeHtml(m.footerRight ?? '')}</div>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}html,body{margin:0;width:1536px;height:1024px;overflow:hidden;background:#f7f4ee;color:#50483f;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
    .page{position:relative;width:1536px;height:1024px;background:#f7f4ee url(${JSON.stringify(LAYOUT_URL)}) center/1536px 1024px no-repeat}
    img{position:absolute;display:block;object-fit:contain;background:#f4f1e9}
    .title,.subtitle,.right-title,.right-subtitle,.top-label,.overall-note,.caption,.footer-left,.footer-right{position:absolute;z-index:5}
    .title{left:40px;top:30px;font-size:38px;font-weight:750;letter-spacing:1px}.subtitle{left:40px;top:82px;font-size:16px;color:#72695f}
    .right-title{right:40px;top:34px;font-size:17px;font-weight:650;text-align:right}.right-subtitle{right:40px;top:63px;font-size:14px;color:#7a7066;text-align:right}
    .top-label{left:1024px;top:94px;font-size:16px;font-weight:650}.overall-note{left:40px;top:660px;font-size:14px;color:#73695e}
    .caption{top:941px;width:472px;text-align:center;font-size:17px}.c1{left:40px}.c2{left:532px}.c3{left:1024px}
    .footer-left{left:40px;top:990px;font-size:12px;color:#83796e}.footer-right{right:40px;top:990px;font-size:12px;color:#83796e;text-align:right}
  </style></head><body><div class="page">
    ${imageTag(renderPaths.overall, 40, 120, 944, 532)}
    ${imageTag(renderPaths.top, 1024, 120, 472, 532)}
    ${imageTag(renderPaths['detail-1'], 40, 700, 472, 232)}
    ${imageTag(renderPaths['detail-2'], 532, 700, 472, 232)}
    ${imageTag(renderPaths['detail-3'], 1024, 700, 472, 232)}
    ${labels}
  </div></body></html>`;
}

function makeFinalHtml(spec, generatedPath) {
  const m = spec.metadata;
  const details = spec.views.details.map((view) => view.label ?? '局部细节');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}html,body{margin:0;width:1536px;height:1024px;overflow:hidden;background:#f7f4ee;color:#50483f;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
    .page{position:relative;width:1536px;height:1024px;background:#f7f4ee}.base{position:absolute;inset:0;width:1536px;height:1024px;object-fit:cover}
    .mask{position:absolute;z-index:2;background:#f7f4ee}.header{left:0;top:0;width:1536px;height:112px}.middle{left:0;top:653px;width:1536px;height:47px}.captions{left:0;top:932px;width:1536px;height:92px}
    .title,.subtitle,.right-title,.right-subtitle,.top-label,.overall-note,.caption,.footer-left,.footer-right{position:absolute;z-index:3}
    .title{left:40px;top:30px;font-size:38px;font-weight:750;letter-spacing:1px}.subtitle{left:40px;top:82px;font-size:16px;color:#72695f}
    .right-title{right:40px;top:34px;font-size:17px;font-weight:650;text-align:right}.right-subtitle{right:40px;top:63px;font-size:14px;color:#7a7066;text-align:right}
    .top-label{left:1024px;top:94px;font-size:16px;font-weight:650}.overall-note{left:40px;top:660px;font-size:14px;color:#73695e}
    .caption{top:941px;width:472px;text-align:center;font-size:17px}.c1{left:40px}.c2{left:532px}.c3{left:1024px}
    .footer-left{left:40px;top:990px;font-size:12px;color:#83796e}.footer-right{right:40px;top:990px;font-size:12px;color:#83796e;text-align:right}
  </style></head><body><div class="page">
    <img class="base" src="${escapeHtml(pathToFileURL(generatedPath).href)}"><div class="mask header"></div><div class="mask middle"></div><div class="mask captions"></div>
    <div class="title">${escapeHtml(m.title)}</div><div class="subtitle">${escapeHtml(m.subtitle ?? '')}</div>
    <div class="right-title">${escapeHtml(m.topRightTitle ?? '')}</div><div class="right-subtitle">${escapeHtml(m.topRightSubtitle ?? '')}</div>
    <div class="top-label">${escapeHtml(spec.views.top.label ?? '俯视布局')}</div><div class="overall-note">${escapeHtml(m.overallNote ?? spec.views.overall.label ?? '整体轴测')}</div>
    <div class="caption c1">${escapeHtml(details[0])}</div><div class="caption c2">${escapeHtml(details[1])}</div><div class="caption c3">${escapeHtml(details[2])}</div>
    <div class="footer-left">${escapeHtml(m.footerLeft ?? '')}</div><div class="footer-right">${escapeHtml(m.footerRight ?? '')}</div>
  </div></body></html>`;
}

async function readState(output) {
  const statePath = path.join(output, 'workflow-state.json');
  if (!(await exists(statePath))) return null;
  return JSON.parse(await readFile(statePath, 'utf8'));
}

async function writeState(output, state) {
  await writeFile(path.join(output, 'workflow-state.json'), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

async function nextVersion(output) {
  const versionsDir = path.join(output, 'versions');
  await mkdir(versionsDir, { recursive: true });
  const entries = await readdir(versionsDir, { withFileTypes: true });
  const numbers = entries
    .filter((entry) => entry.isDirectory() && /^v\d{3}$/.test(entry.name))
    .map((entry) => Number(entry.name.slice(1)));
  return `v${String((numbers.length ? Math.max(...numbers) : 0) + 1).padStart(3, '0')}`;
}

async function uniqueFile(directory, baseName) {
  const ext = path.extname(baseName);
  const stem = path.basename(baseName, ext);
  let candidate = path.join(directory, baseName);
  if (!(await exists(candidate))) return candidate;
  for (let index = 2; index < 1000; index += 1) {
    candidate = path.join(directory, `${stem}-v${String(index).padStart(2, '0')}${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
  fail(`Could not allocate a versioned filename for ${baseName}`);
}

async function validateCommand(options) {
  if (!options.spec) fail('validate requires --spec /absolute/path/scene-spec.json');
  const spec = await loadSpec(path.resolve(options.spec));
  console.log(JSON.stringify({ valid: true, slug: spec.metadata.slug, objects: spec.objects.length, detailViews: 3 }, null, 2));
}

async function renderCommand(options) {
  if (!options.spec || !options.output) fail('render requires --spec and --output');
  const specPath = path.resolve(options.spec);
  const output = path.resolve(options.output);
  const spec = await loadSpec(specPath);
  const chrome = await resolveChrome(options.chrome);
  const version = await nextVersion(output);
  const versionsDir = path.join(output, 'versions');
  const versionDir = path.join(versionsDir, version);
  const renderingRoot = path.join(output, '.rendering');
  const stagingDir = path.join(renderingRoot, `${version}-${process.pid}-${Date.now()}`);
  const stagingRendersDir = path.join(stagingDir, 'renders');
  await mkdir(stagingRendersDir, { recursive: true });
  try {
    const stagingSpec = path.join(stagingDir, 'scene-spec.json');
    await writeFile(stagingSpec, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
    const stagingViewer = path.join(stagingDir, 'scene-viewer.html');
    const rendererSource = await readFile(RENDERER_PATH, 'utf8');
    await writeFile(stagingViewer, makeViewerHtml(spec, rendererSource), 'utf8');
    const stagingRenderPaths = {};
    const renderManifest = {
      schemaVersion: 1,
      sizingSource: 'explicit-output-contract',
      views: {},
      boards: {},
    };
    for (const [viewKey, [width, height]] of Object.entries(VIEW_SIZES)) {
      const destination = path.join(stagingRendersDir, `${viewKey}.png`);
      const query = `?view=${encodeURIComponent(viewKey)}&width=${width}&height=${height}`;
      const actual = await capture(chrome, stagingViewer, destination, width, height, query);
      stagingRenderPaths[viewKey] = `renders/${viewKey}.png`;
      renderManifest.views[viewKey] = {
        requested: { width, height, aspect: width / height },
        actual: { ...actual, aspect: actual.width / actual.height },
      };
    }
    const stagingCleanHtml = path.join(stagingDir, 'model-sheet-clean.html');
    const stagingLabeledHtml = path.join(stagingDir, 'model-sheet.html');
    await writeFile(stagingCleanHtml, makeBoardHtml(spec, stagingRenderPaths, false), 'utf8');
    await writeFile(stagingLabeledHtml, makeBoardHtml(spec, stagingRenderPaths, true), 'utf8');
    const cleanSize = await capture(chrome, stagingCleanHtml, path.join(stagingDir, 'model-sheet-clean.png'), 1536, 1024);
    const labeledSize = await capture(chrome, stagingLabeledHtml, path.join(stagingDir, 'model-sheet.png'), 1536, 1024);
    renderManifest.boards.clean = cleanSize;
    renderManifest.boards.labeled = labeledSize;
    await writeFile(path.join(stagingDir, 'render-manifest.json'), `${JSON.stringify(renderManifest, null, 2)}\n`, 'utf8');
    await mkdir(versionsDir, { recursive: true });
    await rename(stagingDir, versionDir);
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  const savedSpec = path.join(versionDir, 'scene-spec.json');
  const viewer = path.join(versionDir, 'scene-viewer.html');
  const cleanPng = path.join(versionDir, 'model-sheet-clean.png');
  const labeledPng = path.join(versionDir, 'model-sheet.png');
  const previous = await readState(output);
  const now = new Date().toISOString();
  const state = {
    schemaVersion: 1,
    sceneSlug: spec.metadata.slug,
    status: 'awaiting_approval',
    currentVersion: version,
    approvedVersion: null,
    assumptions: spec.assumptions,
    revisionSummary: options.revision ?? null,
    artifacts: {
      modelSheet: labeledPng,
      cleanModelSheet: cleanPng,
      viewer,
      spec: savedSpec,
      renderManifest: path.join(versionDir, 'render-manifest.json'),
    },
    history: [
      ...(previous?.history ?? []),
      { version, renderedAt: now, revisionSummary: options.revision ?? null, assumptions: spec.assumptions },
    ],
    approvedHistory: previous?.approvedHistory ?? [],
    updatedAt: now,
  };
  await writeState(output, state);
  console.log(JSON.stringify({ status: state.status, version, ...state.artifacts }, null, 2));
}

async function approveCommand(options) {
  if (!options.output) fail('approve requires --output /absolute/path/to/repo/.local/scene-multiview/<scene-slug>');
  const output = path.resolve(options.output);
  const state = await readState(output);
  if (!state) fail(`No workflow-state.json found in ${output}`);
  if (state.status !== 'awaiting_approval') fail(`Current status is ${state.status}; render a phase-one version before approval`);
  const version = options.version ?? state.currentVersion;
  if (version !== state.currentVersion) fail(`Only the currently shown version can be approved. Current version is ${state.currentVersion}`);
  const source = path.join(output, 'versions', version);
  if (!(await exists(source))) fail(`Version does not exist: ${version}`);
  const destination = path.join(output, 'approved', version);
  if (await exists(destination)) fail(`Approved snapshot already exists and will not be overwritten: ${destination}`);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(source, destination, { recursive: true, errorOnExist: true, force: false });
  const now = new Date().toISOString();
  state.status = 'approved';
  state.approvedVersion = version;
  state.approvedPath = destination;
  state.approvedAt = now;
  state.approvedHistory = [...(state.approvedHistory ?? []), { version, approvedAt: now, path: destination }];
  state.updatedAt = now;
  await writeState(output, state);
  console.log(JSON.stringify({ status: state.status, approvedVersion: version, approvedPath: destination, cleanModelSheet: path.join(destination, 'model-sheet-clean.png') }, null, 2));
}

async function composeFinalCommand(options) {
  if (!options.output || !options.generated) fail('compose-final requires --output and --generated');
  const output = path.resolve(options.output);
  const generatedSource = path.resolve(options.generated);
  if (!(await exists(generatedSource))) fail(`Generated board does not exist: ${generatedSource}`);
  const state = await readState(output);
  if (!state) fail(`No workflow-state.json found in ${output}`);
  if (!['approved', 'completed'].includes(state.status) || !state.approvedVersion) {
    fail(`Phase two is blocked: workflow status is ${state.status}. Explicitly approve the current phase-one version first.`);
  }
  const approvedDir = path.join(output, 'approved', state.approvedVersion);
  const spec = await loadSpec(path.join(approvedDir, 'scene-spec.json'));
  const chrome = await resolveChrome(options.chrome);
  const finalDir = path.join(output, 'final');
  await mkdir(finalDir, { recursive: true });
  const generatedCopy = await uniqueFile(finalDir, 'generated-board.png');
  await copyFile(generatedSource, generatedCopy);
  const finalPath = await uniqueFile(finalDir, 'final-scene-sheet.png');
  const finalHtml = path.join(finalDir, `${path.basename(finalPath, '.png')}.html`);
  await writeFile(finalHtml, makeFinalHtml(spec, generatedCopy), 'utf8');
  await capture(chrome, finalHtml, finalPath, 1536, 1024);
  const now = new Date().toISOString();
  state.status = 'completed';
  state.final = { generatedBoard: generatedCopy, finalSceneSheet: finalPath, completedAt: now };
  state.updatedAt = now;
  await writeState(output, state);
  console.log(JSON.stringify({ status: state.status, approvedVersion: state.approvedVersion, generatedBoard: generatedCopy, finalSceneSheet: finalPath }, null, 2));
}

function printHelp() {
  console.log(`Usage:
  node scripts/scene_pipeline.mjs validate --spec /absolute/path/scene-spec.json
  node scripts/scene_pipeline.mjs render --spec /absolute/path/scene-spec.json --output /absolute/path/to/repo/.local/scene-multiview/slug [--revision text] [--chrome path]
  node scripts/scene_pipeline.mjs approve --output /absolute/path/to/repo/.local/scene-multiview/slug [--version v001]
  node scripts/scene_pipeline.mjs compose-final --output /absolute/path/to/repo/.local/scene-multiview/slug --generated /absolute/path/generated-board.png [--chrome path]`);
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (!command || command === 'help' || command === '--help') return printHelp();
  if (command === 'validate') return validateCommand(options);
  if (command === 'render') return renderCommand(options);
  if (command === 'approve') return approveCommand(options);
  if (command === 'compose-final') return composeFinalCommand(options);
  fail(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
