import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kernelDir = path.join(appRoot, 'kernel');
const forceRebuild = process.argv.includes('--force');
const exeName = process.platform === 'win32' ? 'siyuan-kernel.exe' : 'siyuan-kernel';
const outDir = path.join(appRoot, 'dist-electron', 'bin');
const outBinary = path.join(outDir, exeName);

function resolveGoExecutable() {
  if (process.env.GO_BIN && existsSync(process.env.GO_BIN)) {
    return process.env.GO_BIN;
  }
  if (process.platform === 'win32') {
    const standardPath = 'C:\\Program Files\\Go\\bin\\go.exe';
    if (existsSync(standardPath)) {
      return standardPath;
    }
  }
  return 'go';
}

function resolveWindowsGccDir() {
  if (process.platform !== 'win32') {
    return null;
  }
  if (process.env.CC && existsSync(process.env.CC)) {
    return path.dirname(process.env.CC);
  }
  const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const entry of pathEntries) {
    if (existsSync(path.join(entry, 'gcc.exe'))) {
      return entry;
    }
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    'D:\\tools\\w64devkit\\bin',
    path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
    'C:\\msys64\\ucrt64\\bin',
    'C:\\msys64\\mingw64\\bin',
    'C:\\mingw64\\bin',
    'C:\\TDM-GCC-64\\bin',
  ];
  const wingetPackages = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  if (existsSync(wingetPackages)) {
    for (const entry of readdirSync(wingetPackages, { withFileTypes: true })) {
      if (entry.isDirectory() && /winlibs|mingw|gcc/iu.test(entry.name)) {
        candidates.unshift(
          path.join(wingetPackages, entry.name, 'mingw64', 'bin'),
          path.join(wingetPackages, entry.name, 'mingw32', 'bin'),
        );
      }
    }
  }
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'gcc.exe'))) {
      return dir;
    }
  }
  return null;
}

function latestKernelSourceMtimeMs(targetPath) {
  if (!existsSync(targetPath)) {
    return 0;
  }
  const stat = statSync(targetPath);
  if (!stat.isDirectory()) {
    return stat.mtimeMs;
  }
  let latest = 0;
  for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'testdata') {
      continue;
    }
    const child = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      latest = Math.max(latest, latestKernelSourceMtimeMs(child));
    } else if (
      (entry.name.endsWith('.go') && !entry.name.endsWith('_test.go'))
      || entry.name === 'go.mod'
      || entry.name === 'go.sum'
      || entry.name.endsWith('.json')
    ) {
      latest = Math.max(latest, statSync(child).mtimeMs);
    }
  }
  return latest;
}

if (!existsSync(path.join(kernelDir, 'go.mod'))) {
  throw new Error(`Missing upstream SiYuan kernel source at ${kernelDir}.`);
}

if (!forceRebuild && existsSync(outBinary)) {
  const binaryMtime = statSync(outBinary).mtimeMs;
  const sourceMtime = latestKernelSourceMtimeMs(kernelDir);
  if (binaryMtime >= sourceMtime) {
    process.stdout.write(`[siyuan] Go kernel binary up-to-date: ${outBinary}\n`);
    process.exit(0);
  }
}

mkdirSync(outDir, { recursive: true });
const goBin = resolveGoExecutable();
const gccDir = resolveWindowsGccDir();

if (process.platform === 'win32' && !gccDir) {
  throw new Error(
    'MinGW-w64 gcc.exe not found on PATH, D:\\tools\\w64devkit\\bin, or WinGet WinLibs locations. CGO is required for SiYuan SQLite FTS5/SQLCipher kernel.',
  );
}

const env = {
  ...process.env,
  CGO_ENABLED: '1',
  GO111MODULE: 'on',
  GOTOOLCHAIN: process.env.GOTOOLCHAIN || 'auto',
  ...(gccDir
    ? {
        PATH: `${gccDir}${path.delimiter}${process.env.PATH || ''}`,
        CC: path.join(gccDir, 'gcc.exe'),
      }
    : {}),
};

process.stdout.write(
  `[siyuan] Building upstream Go + CGO SQLite (fts5 sqlcipher) kernel (${exeName})${gccDir ? ` using GCC at ${gccDir}` : ''}...\n`,
);

const result = spawnSync(
  goBin,
  [
    'build',
    '-trimpath',
    '-tags', 'fts5 sqlcipher',
    '-ldflags', '-s -w',
    '-o', outBinary,
    '.',
  ],
  {
    cwd: kernelDir,
    env,
    stdio: 'inherit',
    windowsHide: true,
  },
);

if (result.error) {
  throw result.error;
}
if (result.status !== 0) {
  throw new Error(`SiYuan Go kernel build failed with exit code ${String(result.status)}`);
}

process.stdout.write(`[siyuan] Built real upstream Go kernel binary: ${outBinary}\n`);
