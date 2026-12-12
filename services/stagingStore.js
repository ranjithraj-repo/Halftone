import path from 'node:path';
import { config } from '../config/env.js';
import { readJson, writeFileAtomic } from './fsUtil.js';
import { isDbConfigured, kvGetJson, kvSetJson } from './db.js';

const stagingPath = () => path.join(config.paths.dataDir, 'oms-staging.json');
const MAX_BATCHES = 500;

let stagingQueue = Promise.resolve();

function serialized(fn) {
  const next = stagingQueue.catch(() => {}).then(fn);
  stagingQueue = next.catch(() => {});
  return next;
}

function normalizeStagingData(raw) {
  if (!raw || typeof raw !== 'object') {
    return { batches: [] };
  }
  const batches = Array.isArray(raw.batches)
    ? raw.batches.filter((b) => b && typeof b === 'object' && b.id)
    : [];
  return { batches: batches.slice(0, MAX_BATCHES) };
}

async function readRaw() {
  const raw = isDbConfigured()
    ? await kvGetJson('oms_staging')
    : await readJson(stagingPath()).catch(() => null);
  return normalizeStagingData(raw);
}

async function writeRaw(data) {
  const clean = normalizeStagingData(data);
  if (isDbConfigured()) {
    await kvSetJson('oms_staging', clean);
    return clean;
  }
  await writeFileAtomic(stagingPath(), `${JSON.stringify(clean, null, 2)}\n`);
  return clean;
}

export async function getStagingData() {
  return readRaw();
}

export function replaceStagingData(incoming) {
  return serialized(() => writeRaw(incoming));
}

export function addStagingBatch(batch) {
  return serialized(async () => {
    const data = await readRaw();
    const next = {
      batches: [batch, ...data.batches].slice(0, MAX_BATCHES),
    };
    return writeRaw(next);
  });
}

export function removeStagingBatch(batchId) {
  return serialized(async () => {
    const data = await readRaw();
    const target = String(batchId || '').trim();
    const removed = data.batches.find((b) => String(b.id) === target) || null;
    if (!removed) return { data, removed: null };
    const next = await writeRaw({
      batches: data.batches.filter((b) => String(b.id) !== target),
    });
    return { data: next, removed };
  });
}

export function pruneProductFromBatches(productKey) {
  return serialized(async () => {
    const data = await readRaw();
    const targetKey = String(productKey || '');
    const batches = [];
    for (const b of data.batches) {
      const keptAlloc = (Array.isArray(b.allocations) ? b.allocations : []).filter(
        (a) => String(a.productKey || '') !== targetKey,
      );
      if (!keptAlloc.length) continue;
      const totalQty = keptAlloc.reduce((sum, a) => sum + Math.max(0, Number(a.qty) || 0), 0);
      batches.push({ ...b, totalQty, allocations: keptAlloc });
    }
    return writeRaw({ batches });
  });
}
