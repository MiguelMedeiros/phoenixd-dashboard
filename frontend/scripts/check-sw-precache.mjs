#!/usr/bin/env node
// Fails the build when the generated service worker precaches media files.
// Background videos are large and only one is ever shown, so they must be
// fetched on demand instead of downloaded on the first visit.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MEDIA = /\.(?:mp4|webm|mov|m4v|mp3|wav|ogg)$/i;

export function parsePrecacheUrls(swSource) {
  const start = swSource.indexOf('precacheEntries:[');
  if (start === -1) throw new Error('precacheEntries manifest not found in service worker');
  const end = swSource.indexOf(']', start);
  const manifest = swSource.slice(start, end);
  return [...manifest.matchAll(/['"]url['"]:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

export function findPrecachedMedia(urls) {
  return urls.filter((url) => MEDIA.test(url));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const swPath = process.argv[2] ?? 'public/sw.js';
  const urls = parsePrecacheUrls(readFileSync(swPath, 'utf8'));
  const media = findPrecachedMedia(urls);
  if (media.length > 0) {
    console.error(`${swPath} precaches ${media.length} media file(s): ${media.join(', ')}`);
    process.exit(1);
  }
  console.log(`${swPath}: ${urls.length} precache entries, no media files`);
}
