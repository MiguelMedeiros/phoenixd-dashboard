import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';

// Issue #7: advisories accumulated silently because Dependabot only watched
// /frontend. Every tracked lockfile, the Rust desktop crate, every Dockerfile
// and the workflow actions must be covered so new advisories show up as PRs.

const root = new URL('..', import.meta.url);
const config = readFileSync(new URL('.github/dependabot.yml', root), 'utf8');

function trackedDirs(pattern) {
  const files = execFileSync('git', ['ls-files', '--', pattern], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  return [...new Set(files.map((file) => normalize(dirname(file))))].sort();
}

function normalize(dir) {
  const trimmed = dir.replace(/^\.?\/?/, '').replace(/\/$/, '');
  return `/${trimmed}`;
}

// Minimal reader for the `updates:` list: ecosystem plus `directory`/`directories`.
function updates() {
  return config
    .split(/\n\s*- package-ecosystem:\s*/)
    .slice(1)
    .map((block) => {
      const ecosystem = block.match(/^["']?([\w-]+)/)[1];
      const dirs = [];
      const single = block.match(/\n\s+directory:\s*["']?([^"'\n]+)/);
      if (single) dirs.push(normalize(single[1].trim()));
      const list = block.match(/\n\s+directories:\s*\n((?:\s+-\s*.+\n?)+)/);
      if (list) {
        for (const line of list[1].split('\n')) {
          const item = line.match(/^\s+-\s*["']?([^"'\n]+)/);
          if (item) dirs.push(normalize(item[1].trim()));
        }
      }
      return { ecosystem, dirs, block };
    });
}

function coveredDirs(ecosystem) {
  return new Set(updates().filter((u) => u.ecosystem === ecosystem).flatMap((u) => u.dirs));
}

test('Dependabot watches every tracked npm lockfile directory', () => {
  const missing = trackedDirs('**package-lock.json').filter((dir) => !coveredDirs('npm').has(dir));
  assert.deepEqual(missing, [], `npm lockfile directories without Dependabot: ${missing.join(', ')}`);
});

test('Dependabot watches every tracked Cargo.lock directory', () => {
  const missing = trackedDirs('**Cargo.lock').filter((dir) => !coveredDirs('cargo').has(dir));
  assert.deepEqual(missing, [], `Cargo directories without Dependabot: ${missing.join(', ')}`);
});

test('Dependabot watches every tracked Dockerfile directory', () => {
  const missing = trackedDirs('**Dockerfile').filter((dir) => !coveredDirs('docker').has(dir));
  assert.deepEqual(missing, [], `Dockerfile directories without Dependabot: ${missing.join(', ')}`);
});

test('Dependabot watches GitHub Actions workflows', () => {
  assert.ok(coveredDirs('github-actions').has('/'), 'github-actions ecosystem must watch "/"');
});

test('every Dependabot entry groups minor and patch updates to limit PR noise', () => {
  const ungrouped = updates()
    .filter((u) => !/\n\s+groups:\s*\n[\s\S]*update-types:[\s\S]*minor[\s\S]*patch/.test(u.block))
    .map((u) => `${u.ecosystem} ${u.dirs.join(',')}`);
  assert.deepEqual(ungrouped, [], `entries without a minor/patch group: ${ungrouped.join('; ')}`);
});
