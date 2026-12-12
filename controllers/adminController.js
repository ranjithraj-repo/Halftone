import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { getStoreData, saveStoreData } from '../services/storeData.js';
import { listOrders, saveOrder, sanitizeReceipt } from '../services/orderStore.js';
import { getCrmData, replaceCrmData } from '../services/crmStore.js';
import { getStagingData, replaceStagingData } from '../services/stagingStore.js';
import { isDbConfigured, dbSaveUpload } from '../services/db.js';
import { storeDataSchema } from '../schemas/storeData.js';
import { detectImageSignature } from '../services/imageSignatures.js';
import { httpError } from '../services/fsUtil.js';

export async function getPublishedData(_req, res) {
  res.json({
    ok: true,
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    data: await getStoreData(),
  });
}

/** PUT /api/admin/store-data — publishes the editor's data to the live site. */
export async function publishStoreData(req, res) {
  const saved = await saveStoreData(req.body);
  res.json({
    ok: true,
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    savedAt: saved._savedAt,
    data: saved,
  });
}

/** GET /api/admin/sync/snapshot — exports full live snapshot (Editor + OMS Orders + CRM + Staging). */
export async function exportLiveSnapshot(_req, res) {
  const [storeData, orders, crm, staging] = await Promise.all([
    getStoreData(),
    listOrders(),
    getCrmData(),
    getStagingData(),
  ]);
  res.json({
    ok: true,
    exportedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    storeData,
    orders,
    crm,
    staging,
  });
}

/** POST /api/admin/sync/import — imports/restores a full or partial backup snapshot. */
export async function importLiveSnapshot(req, res) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  let importedOrders = 0;

  if (body.storeData && typeof body.storeData === 'object') {
    const parsed = storeDataSchema.safeParse(body.storeData);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid storeData in snapshot.',
      });
    }
    await saveStoreData(body.storeData);
  }

  if (Array.isArray(body.orders)) {
    for (const order of body.orders) {
      if (order && typeof order === 'object' && sanitizeReceipt(order.receipt)) {
        await saveOrder({ ...order, receipt: sanitizeReceipt(order.receipt) });
        importedOrders += 1;
      }
    }
  }

  if (body.crm && typeof body.crm === 'object') {
    await replaceCrmData(body.crm);
  }

  if (body.staging && typeof body.staging === 'object') {
    await replaceStagingData(body.staging);
  }

  return res.json({
    ok: true,
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    importedOrders,
    storeData: await getStoreData(),
  });
}

/** POST /api/admin/uploads — multipart field "image"; returns a public /uploads/... URL. */
export async function uploadImage(req, res) {
  const file = req.file;
  if (!file) throw httpError(400, 'No image received.');
  const match = detectImageSignature(file.buffer);
  if (!match) throw httpError(415, 'Only JPG, PNG, WebP, AVIF or GIF images are allowed.');

  const name = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}.${match.ext}`;
  if (isDbConfigured()) {
    await dbSaveUpload(name, match.mime, file.buffer);
  }
  await fs.mkdir(config.paths.uploadsDir, { recursive: true });
  await fs.writeFile(path.join(config.paths.uploadsDir, name), file.buffer);
  res.status(201).json({ ok: true, url: `/uploads/${name}` });
}
