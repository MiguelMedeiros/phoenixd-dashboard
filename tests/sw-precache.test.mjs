import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  findPrecachedMedia,
  parsePrecacheUrls,
} from '../frontend/scripts/check-sw-precache.mjs';

// The dashboard ships six background videos (~50 MB). Serwist precaches every
// file under public/ by default, so the service worker downloaded all of them
// on the first visit even though only the selected background is ever played.
// Videos must be fetched on demand (the runtime cache still keeps the ones in
// use); the precache manifest must not contain media files.

const swFixture = (urls) =>
  `self.x=1;new eb({precacheEntries:[${urls
    .map((u) => `{'revision':'abc','url':'${u}'}`)
    .join(',')}],skipWaiting:!0})`;

test('parsePrecacheUrls extracts every precache entry url', () => {
  const urls = parsePrecacheUrls(
    swFixture(['/_next/static/chunks/main.js', '/favicon.svg', '/storm-clouds.mp4'])
  );
  assert.deepEqual(urls, ['/_next/static/chunks/main.js', '/favicon.svg', '/storm-clouds.mp4']);
});

test('parsePrecacheUrls fails loudly when the manifest cannot be found', () => {
  assert.throws(() => parsePrecacheUrls('self.addEventListener("fetch",()=>{})'), /precacheEntries/);
});

test('findPrecachedMedia flags video and audio files only', () => {
  const media = findPrecachedMedia([
    '/_next/static/chunks/main.js',
    '/icons/icon-192x192.png',
    '/lightning-bg.mp4',
    '/clip.webm',
    '/sound.mp3',
  ]);
  assert.deepEqual(media, ['/lightning-bg.mp4', '/clip.webm', '/sound.mp3']);
});

// Serwist passes globPublicPatterns to glob's globSync, which ignores leading
// "!" negations in the pattern list, so the exclusion has to be an extglob.
test('frontend Serwist config keeps public media out of the precache', () => {
  const config = readFileSync(new URL('../frontend/next.config.ts', import.meta.url), 'utf8');
  const patterns = config.match(/globPublicPatterns:\s*\[([^\]]*)\]/);
  assert.ok(patterns, 'next.config.ts must set Serwist globPublicPatterns');
  assert.doesNotMatch(patterns[1], /['"]!/, 'glob ignores "!" negations in the pattern list');
  assert.match(patterns[1], /\*\*\/!\(\*\.@\([^)]*\bmp4\b[^)]*\)\)/, 'media must be excluded via extglob');
});

test('Frontend Checks job verifies the built service worker precache', () => {
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const job = workflow.slice(workflow.indexOf('\n  frontend:'), workflow.indexOf('\n  e2e:'));
  const build = job.indexOf('run: npm run build');
  const check = job.indexOf('run: node scripts/check-sw-precache.mjs');
  assert.ok(build > 0, 'Frontend Checks must build');
  assert.ok(check > build, 'Frontend Checks must run check-sw-precache.mjs after the build');
});
