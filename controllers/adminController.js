import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { getStoreData, saveStoreData } from '../services/storeData.js';
import { listOrders, saveOrder, sanitizeReceipt } from '../services/orderStore.js';
import { getCrmData, replaceCrmData } from '../services/crmStore.js';
import { getStagingData, replaceStagingData } from '../services/stagingStore.js';
import { isDbConfigured, dbSaveUpload } from '../services/db.js';
import { syncStoreToGitBranch } from '../services/gitDataSync.js';
import { storeDataSchema } from '../schemas/storeData.js';
import { detectImageSignature } from '../services/imageSignatures.js';
import { httpError } from '../services/fsUtil.js';

function getEnvironmentInfo() {
  return {
    siteRole: config.siteRole,
    catalogReadOnly: config.catalogReadOnly,
    syncStoreFromGit: config.syncStoreFromGit,
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    dataDirName: path.basename(config.paths.dataDir),
    gitSync: {
      enabled: config.github.enabled,
      repo: config.github.repo,
      branch: config.github.branch,
    },
  };
}

export async function getPublishedData(_req, res) {
  res.json({
    ok: true,
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    environment: getEnvironmentInfo(),
    data: await getStoreData(),
  });
}

/** PUT /api/admin/store-data — publishes the editor's data (locked on live when CATALOG_READONLY/SITE_ROLE=live). */
export async function publishStoreData(req, res) {
  if (config.catalogReadOnly) {
    throw httpError(
      403,
      'Live storefront catalog is read-only. Edit products & blogs on Staging (staging.halftoned.in) and merge stag → master in Git to update Live.',
    );
  }
  const saved = await saveStoreData(req.body);
  const productCount = Array.isArray(saved.products) ? saved.products.length : 0;
  const blogCount = Array.isArray(saved.blogs) ? saved.blogs.length : 0;
  const gitSync = await syncStoreToGitBranch(saved, {
    commitMessage: `chore(staging): update storefront data (${productCount} products, ${blogCount} blogs)`,
  });

  res.json({
    ok: true,
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    environment: getEnvironmentInfo(),
    savedAt: saved._savedAt,
    gitSync,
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
    if (config.catalogReadOnly) {
      throw httpError(
        403,
        'Live storefront catalog is read-only. Edit catalog on Staging and merge stag → master in Git (remove storeData to restore OMS/CRM only).',
      );
    }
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

  const latestStore = await getStoreData();
  const gitSync = body.storeData && typeof body.storeData === 'object'
    ? await syncStoreToGitBranch(latestStore, {
        commitMessage: 'chore(staging): import storefront snapshot data',
      })
    : { enabled: config.github.enabled, synced: false, skipped: true };

  return res.json({
    ok: true,
    storageMode: isDbConfigured() ? 'mysql' : 'file',
    environment: getEnvironmentInfo(),
    gitSync,
    importedOrders,
    storeData: latestStore,
  });
}

/** POST /api/admin/uploads — multipart field "image"; returns a public /uploads/... URL. */
export async function uploadImage(req, res) {
  if (config.catalogReadOnly) {
    throw httpError(
      403,
      'Live storefront image uploads are disabled. Upload images on Staging and merge stag → master in Git.',
    );
  }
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
