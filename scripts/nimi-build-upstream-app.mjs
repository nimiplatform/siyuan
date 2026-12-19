import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const upstreamAppDir = path.join(appRoot, 'app');
const forceRebuild = process.argv.includes('--force');

const webpackBin = path.join(upstreamAppDir, 'node_modules', 'webpack', 'bin', 'webpack.js');
const desktopIndexPath = path.join(upstreamAppDir, 'stage', 'build', 'desktop', 'index.html');
const exportMethodPath = path.join(upstreamAppDir, 'stage', 'build', 'export', 'protyle-method.js');
const markdownIndexPath = path.join(upstreamAppDir, 'stage', 'build', 'markdown', 'index.html');

function runOrFail(command, args, options) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    windowsHide: true,
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed (${command} ${args.join(' ')}): exit code ${String(result.status)}`);
  }
}

function latestDirMtimeMs(targetPath) {
  if (!existsSync(targetPath)) {
    return 0;
  }
  const stat = statSync(targetPath);
  if (!stat.isDirectory()) {
    return stat.mtimeMs;
  }
  let latest = 0;
  for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'build') {
      continue;
    }
    const child = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      latest = Math.max(latest, latestDirMtimeMs(child));
    } else {
      latest = Math.max(latest, statSync(child).mtimeMs);
    }
  }
  return latest;
}

if (!existsSync(path.join(upstreamAppDir, 'package.json'))) {
  throw new Error(`Missing upstream SiYuan frontend at ${upstreamAppDir}.`);
}

const hasBuiltOutputs = existsSync(desktopIndexPath)
  && existsSync(exportMethodPath)
  && existsSync(markdownIndexPath);

if (!forceRebuild && hasBuiltOutputs) {
  const earliestOutputMtime = Math.min(
    statSync(desktopIndexPath).mtimeMs,
    statSync(exportMethodPath).mtimeMs,
    statSync(markdownIndexPath).mtimeMs,
  );
  const latestSourceMtime = Math.max(
    latestDirMtimeMs(path.join(upstreamAppDir, 'src')),
    statSync(path.join(upstreamAppDir, 'package.json')).mtimeMs,
    statSync(path.join(upstreamAppDir, 'webpack.desktop.js')).mtimeMs,
    statSync(path.join(upstreamAppDir, 'webpack.export.js')).mtimeMs,
    statSync(path.join(upstreamAppDir, 'webpack.markdown.js')).mtimeMs,
  );
  if (earliestOutputMtime >= latestSourceMtime) {
    process.stdout.write('[siyuan] Upstream Webpack desktop/export/markdown stage bundles are up-to-date.\n');
    process.exit(0);
  }
}

const installEnv = {
  ...process.env,
  ELECTRON_SKIP_BINARY_DOWNLOAD: '1',
  COREPACK_ENABLE_STRICT: '0',
  npm_config_manage_package_manager_versions: 'false',
};

if (!existsSync(webpackBin)) {
  process.stdout.write('[siyuan] Installing upstream SiYuan frontend Webpack dependencies in app/...\n');
  if (process.platform === 'win32') {
    runOrFail('cmd.exe', ['/d', '/s', '/c', 'pnpm install --ignore-scripts --config.manage-package-manager-versions=false'], {
      cwd: upstreamAppDir,
      env: installEnv,
    });
  } else {
    runOrFail('pnpm', ['install', '--ignore-scripts', '--config.manage-package-manager-versions=false'], {
      cwd: upstreamAppDir,
      env: installEnv,
    });
  }
}

if (!existsSync(webpackBin)) {
  throw new Error(`Webpack CLI not found at ${webpackBin} after installing app/ dependencies.`);
}

// Clean previous stage/build outputs cleanly before building the 3 required web/export/markdown targets.
const stageBuildDir = path.join(upstreamAppDir, 'stage', 'build');
if (existsSync(stageBuildDir)) {
  rmSync(stageBuildDir, { recursive: true, force: true });
}

const webpackConfigs = [
  { label: 'desktop web UI', config: 'webpack.desktop.js' },
  { label: 'export protyle bundle', config: 'webpack.export.js' },
  { label: 'markdown viewer bundle', config: 'webpack.markdown.js' },
];

for (const target of webpackConfigs) {
  process.stdout.write(`[siyuan] Building upstream ${target.label} (${target.config})...\n`);
  runOrFail(
    process.execPath,
    [webpackBin, '--mode', 'production', '--config', target.config],
    {
      cwd: upstreamAppDir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
      },
    },
  );
}

for (const expected of [desktopIndexPath, exportMethodPath, markdownIndexPath]) {
  if (!existsSync(expected)) {
    throw new Error(`Expected built upstream SiYuan bundle missing: ${expected}`);
  }
}

process.stdout.write(`[siyuan] Built real upstream stage bundles in ${stageBuildDir}\n`);
