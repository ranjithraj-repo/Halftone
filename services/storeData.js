import fs from 'node:fs/promises';
import { config } from '../config/env.js';
import { readJson, writeFileAtomic } from './fsUtil.js';

let cache = null;
let cacheMtime = 0;

async function ensureSeeded() {
  const { storeData, seedStoreData } = config.paths;
  if (storeData === seedStoreData) return;
  try {
    await fs.access(storeData);
  } catch {
    const seed = await fs.readFile(seedStoreData);
    await writeFileAtomic(storeData, seed);
  }
}

/** Returns the published catalog/settings; re-reads the file only when it changes on disk. */
export async function getStoreData() {
  await ensureSeeded();
  const stat = await fs.stat(config.paths.storeData);
  if (!cache || stat.mtimeMs !== cacheMtime) {
    cache = (await readJson(config.paths.storeData)) || {};
    cacheMtime = stat.mtimeMs;
  }
  return cache;
}

export async function saveStoreData(data) {
  const next = { ...data, _savedAt: Date.now() };
  await writeFileAtomic(config.paths.storeData, `${JSON.stringify(next, null, 2)}\n`);
  cache = next;
  cacheMtime = (await fs.stat(config.paths.storeData)).mtimeMs;
  return next;
}

/** JSON safe to embed inside a <script type="application/json"> element. */
export function toEmbeddedJson(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
