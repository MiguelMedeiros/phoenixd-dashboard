import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function lockfile(path) {
  return JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
}

// Every installed copy of `name` (top-level or nested) in an npm v3 lockfile.
function lockedVersions(lock, name) {
  return Object.entries(lock.packages)
    .filter(([key]) => key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`))
    .map(([key, entry]) => ({ key, version: entry.version }));
}

function below(version, minimum) {
  const actual = version.split(/[.-]/).slice(0, 3).map(Number);
  for (let i = 0; i < minimum.length; i += 1) {
    if (actual[i] > minimum[i]) return false;
    if (actual[i] < minimum[i]) return true;
  }
  return false;
}

function assertFloor(path, name, minimum) {
  const stale = lockedVersions(lockfile(path), name).filter(({ version }) =>
    below(version, minimum)
  );
  assert.deepEqual(
    stale,
    [],
    `${path}: ${name} must be >= ${minimum.join('.')} (open Dependabot advisory)`
  );
}

// Floors are the first patched versions of the advisories Dependabot reports
// against each lockfile. A package that is no longer installed passes.
const floors = {
  'package-lock.json': { 'shell-quote': [1, 9, 0] },
  'backend/package-lock.json': {
    vitest: [4, 1, 12],
    '@vitest/mocker': [4, 1, 12],
    vite: [6, 4, 4],
    tinypool: [2, 1, 2],
    esbuild: [0, 25, 0],
    uuid: [11, 1, 1],
    // GHSA-7589-6fvf-x4pw (effect ReDoS, via prisma -> @prisma/config)
    effect: [3, 22, 1],
  },
  'frontend/package-lock.json': {
    '@vitest/mocker': [4, 1, 12],
    systeminformation: [5, 33, 16],
    // GHSA-4528-x5fx-h6hg (wait-on, dev)
    joi: [18, 3, 1],
  },
  'e2e/package-lock.json': {
    systeminformation: [5, 33, 16],
    qs: [6, 16, 1],
  },
};

for (const [path, packages] of Object.entries(floors)) {
  for (const [name, minimum] of Object.entries(packages)) {
    test(`${path} resolves ${name} at or past ${minimum.join('.')}`, () => {
      assertFloor(path, name, minimum);
    });
  }
}

// Advisories whose vulnerable range has a lower bound: older major lines that
// are outside the range (e.g. minimatch 3.x for eslint) stay allowed.
function assertOutsideRange(path, name, introduced, fixed) {
  const vulnerable = lockedVersions(lockfile(path), name).filter(
    ({ version }) => !below(version, introduced) && below(version, fixed)
  );
  assert.deepEqual(
    vulnerable,
    [],
    `${path}: ${name} must not be in >= ${introduced.join('.')} < ${fixed.join('.')}`
  );
}

const vulnerableRanges = {
  'backend/package-lock.json': {
    // GHSA-g3hv-75wg-m249
    minimatch: [[7, 0, 0], [11, 0, 1]],
  },
  'frontend/package-lock.json': {
    // GHSA-g3hv-75wg-m249
    minimatch: [[7, 0, 0], [11, 0, 1]],
    // GHSA-3g3m-2fjr-6pw4
    glob: [[9, 0, 0], [14, 0, 2]],
  },
};

for (const [path, packages] of Object.entries(vulnerableRanges)) {
  for (const [name, [introduced, fixed]] of Object.entries(packages)) {
    test(`${path} keeps ${name} outside ${introduced.join('.')} - ${fixed.join('.')}`, () => {
      assertOutsideRange(path, name, introduced, fixed);
    });
  }
}

// December 2026 advisories. Each entry lists every vulnerable [introduced, fixed)
// range, so older major lines outside the ranges stay allowed.
const lockfiles = [
  'package-lock.json',
  'backend/package-lock.json',
  'frontend/package-lock.json',
  'e2e/package-lock.json',
];
const advisoryRanges = {
  // GHSA-37g9-w4hg-h9qr (ws memory exhaustion via unbounded pong responses)
  ws: [
    [[7, 0, 0], [7, 5, 14]],
    [[8, 0, 0], [8, 23, 0]],
  ],
  // GHSA-m6qr-m48x-3xhh (cross-spawn argument injection on Windows)
  'cross-spawn': [[[7, 0, 4], [7, 1, 0]]],
  // GHSA-3924-r96c-gp9w (minimatch shared matcher cache proto key bypass)
  minimatch: [[[11, 0, 6], [11, 0, 10]]],
  // GHSA-p4f5-76q4-ffq7 (vite network-exposed dev server remote code execution)
  vite: [
    [[4, 0, 0], [6, 4, 6]],
    [[7, 0, 0], [7, 3, 8]],
    [[8, 0, 0], [8, 1, 7]],
    [[8, 2, 0], [8, 2, 5]],
    [[8, 3, 0], [8, 3, 7]],
  ],
  // GHSA-wp8c-jm64-5g84 (parse5 surrogate pairing denial of service, via jsdom)
  parse5: [[[7, 0, 0], [8, 1, 1]]],
  // GHSA-6746-99mh-37fc (axios uncaught exception in fetch cleanup, via wait-on)
  axios: [[[1, 7, 6], [1, 21, 0]]],
  // GHSA-rfgr-cjwv-66j6 (semver range parsing ReDoS)
  semver: [
    [[0, 0, 0], [5, 7, 3]],
    [[6, 0, 0], [6, 3, 2]],
    [[7, 0, 0], [7, 8, 6]],
  ],
  // GHSA-67xj-gfww-g738 (postcss-selector-parser quadratic selector parsing)
  'postcss-selector-parser': [
    [[4, 0, 0], [6, 1, 6]],
    [[7, 0, 0], [7, 1, 8]],
  ],
};

for (const path of lockfiles) {
  for (const [name, ranges] of Object.entries(advisoryRanges)) {
    for (const [introduced, fixed] of ranges) {
      test(`${path} keeps ${name} outside ${introduced.join('.')} - ${fixed.join('.')}`, () => {
        assertOutsideRange(path, name, introduced, fixed);
      });
    }
  }
}
