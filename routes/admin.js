import express, { Router } from 'express';
import multer from 'multer';
import { adminAuth } from '../middleware/adminAuth.js';
import { adminLimiter } from '../middleware/rateLimits.js';
import { validate, verboseValidation } from '../middleware/validate.js';
import { storeDataSchema } from '../schemas/storeData.js';
import { getPublishedData, publishStoreData, uploadImage } from '../controllers/adminController.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

router.use(adminLimiter, adminAuth);

router.get('/store-data', getPublishedData);
router.put(
  '/store-data',
  express.json({ limit: '15mb' }),
  verboseValidation,
  validate(storeDataSchema),
  publishStoreData,
);
router.post('/uploads', upload.single('image'), uploadImage);

export default router;
