import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';

const cache = new Map();

/** Appends a short content hash (?v=xxxxxxxx) for files under public/ so CDNs and browsers never serve stale CSS/JS. */
export function assetUrl(urlPath) {
  const clean = String(urlPath || '');
  if (!clean.startsWith('/')) return clean;
  const fullPath = path.join(config.paths.publicDir, clean.slice(1));
  try {
    const stat = fs.statSync(fullPath);
    const prev = cache.get(clean);
    if (prev && prev.mtimeMs === stat.mtimeMs) return prev.url;
    const hash = crypto.createHash('sha1').update(fs.readFileSync(fullPath)).digest('hex').slice(0, 8);
    const versioned = `${clean}?v=${hash}`;
    cache.set(clean, { mtimeMs: stat.mtimeMs, url: versioned });
    return versioned;
  } catch {
    return clean;
  }
}
