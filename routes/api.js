import { Router } from 'express';
import multer from 'multer';
import { createOrder, createQaOrder, verifyPayment, validateCoupon } from '../controllers/orderController.js';
import { trackOrder } from '../controllers/trackingController.js';
import { subscribeNewsletter } from '../controllers/newsletterController.js';
import { submitQuoteRequest } from '../controllers/quoteController.js';
import { validate } from '../middleware/validate.js';
import { orderLimiter, trackLimiter } from '../middleware/rateLimits.js';
import { blockDuringMaintenance } from '../middleware/maintenance.js';
import { createOrderSchema, verifyPaymentSchema, validateCouponSchema, newsletterSchema } from '../schemas/order.js';

const router = Router();
const quoteUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

router.post('/coupons/validate', trackLimiter, validate(validateCouponSchema), validateCoupon);
router.post('/newsletter', trackLimiter, validate(newsletterSchema), subscribeNewsletter);
router.post('/quote', orderLimiter, quoteUpload.single('image'), submitQuoteRequest);
router.post('/orders', orderLimiter, blockDuringMaintenance, validate(createOrderSchema), createOrder);
router.post('/orders/qa', orderLimiter, blockDuringMaintenance, validate(createOrderSchema), createQaOrder);
router.post('/orders/verify', trackLimiter, validate(verifyPaymentSchema), verifyPayment);
router.get('/orders/track', trackLimiter, trackOrder);
router.post('/orders/track', trackLimiter, trackOrder);

export default router;
