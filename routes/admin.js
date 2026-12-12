import express, { Router } from 'express';
import multer from 'multer';
import { adminAuth } from '../middleware/adminAuth.js';
import { adminLimiter } from '../middleware/rateLimits.js';
import { validate, verboseValidation } from '../middleware/validate.js';
import { storeDataSchema } from '../schemas/storeData.js';
import {
  createManualOrderSchema,
  updateOmsOrderSchema,
  orderBatchSchema,
  toggleStageOrderSchema,
  processStagedItemsSchema,
  revertProcessedProductSchema,
  crmCustomerSchema,
  newsletterCampaignSchema,
} from '../schemas/adminTools.js';
import {
  getPublishedData,
  publishStoreData,
  exportLiveSnapshot,
  importLiveSnapshot,
  uploadImage,
} from '../controllers/adminController.js';
import {
  listOmsOrders,
  createManualOrder,
  updateOmsOrder,
  toggleOrderStage,
  processStagedItems,
  revertStagingBatch,
  revertProcessedProduct,
  pushOrderToShiprocket,
  resendOrderEmails,
  sendOrderInvoice,
  trashOmsOrders,
  restoreOmsOrders,
  permanentDeleteOmsOrders,
  deleteOmsOrder,
} from '../controllers/omsController.js';
import {
  getCrmOverview,
  syncCrmOrders,
  saveCrmCustomer,
  deleteCrmCustomer,
  sendCrmNewsletter,
} from '../controllers/crmController.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const jsonBody = express.json({ limit: '2mb' });

router.use(adminLimiter, adminAuth);

router.get('/store-data', getPublishedData);
router.put(
  '/store-data',
  express.json({ limit: '15mb' }),
  verboseValidation,
  validate(storeDataSchema),
  publishStoreData,
);
router.get('/sync/snapshot', exportLiveSnapshot);
router.post('/sync/import', express.json({ limit: '25mb' }), importLiveSnapshot);
router.post('/uploads', upload.single('image'), uploadImage);

// OMS
router.get('/oms/orders', listOmsOrders);
router.post('/oms/orders', jsonBody, validate(createManualOrderSchema), createManualOrder);
router.patch('/oms/orders/:receipt', jsonBody, validate(updateOmsOrderSchema), updateOmsOrder);
router.post('/oms/orders/:receipt/stage', jsonBody, validate(toggleStageOrderSchema), toggleOrderStage);
router.post('/oms/staging/process', jsonBody, validate(processStagedItemsSchema), processStagedItems);
router.post('/oms/staging/batches/:batchId/revert', revertStagingBatch);
router.post('/oms/staging/revert-product', jsonBody, validate(revertProcessedProductSchema), revertProcessedProduct);
router.post('/oms/orders/:receipt/shiprocket', pushOrderToShiprocket);
router.post('/oms/orders/:receipt/resend-email', resendOrderEmails);
router.post('/oms/orders/:receipt/send-invoice', sendOrderInvoice);
router.post('/oms/orders/trash', jsonBody, validate(orderBatchSchema), trashOmsOrders);
router.post('/oms/orders/restore', jsonBody, validate(orderBatchSchema), restoreOmsOrders);
router.post('/oms/orders/delete-permanent', jsonBody, validate(orderBatchSchema), permanentDeleteOmsOrders);
router.delete('/oms/orders/:receipt', deleteOmsOrder);

// CRM & Newsletter
router.get('/crm', getCrmOverview);
router.post('/crm/sync', syncCrmOrders);
router.post('/crm/customers', jsonBody, validate(crmCustomerSchema), saveCrmCustomer);
router.patch('/crm/customers/:id', jsonBody, validate(crmCustomerSchema), saveCrmCustomer);
router.delete('/crm/customers/:id', deleteCrmCustomer);
router.post('/crm/newsletters', jsonBody, validate(newsletterCampaignSchema), sendCrmNewsletter);

export default router;
