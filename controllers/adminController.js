import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { getStoreData, saveStoreData } from '../services/storeData.js';
import { httpError } from '../services/fsUtil.js';

export async function getPublishedData(_req, res) {
  res.json({ ok: true, data: await getStoreData() });
}

/** PUT /api/admin/store-data — publishes the editor's data to the live site. */
export async function publishStoreData(req, res) {
  const saved = await saveStoreData(req.body);
  res.json({ ok: true, savedAt: saved._savedAt, data: saved });
}

// Signature check on the real bytes, so a renamed file can't masquerade as an image.
const SIGNATURES = [
  { ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'gif', test: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  { ext: 'webp', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { ext: 'avif', test: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' && /avi[fs]/.test(b.subarray(8, 12).toString('latin1')) },
];

/** POST /api/admin/uploads — multipart field "image"; returns a public /uploads/... URL. */
export async function uploadImage(req, res) {
  const file = req.file;
  if (!file) throw httpError(400, 'No image received.');
  const match = SIGNATURES.find((s) => s.test(file.buffer));
  if (!match) throw httpError(415, 'Only JPG, PNG, WebP, AVIF or GIF images are allowed.');

  const name = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}.${match.ext}`;
  await fs.mkdir(config.paths.uploadsDir, { recursive: true });
  await fs.writeFile(path.join(config.paths.uploadsDir, name), file.buffer);
  res.status(201).json({ ok: true, url: `/uploads/${name}` });
}
