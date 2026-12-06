import { Router } from 'express';
import { createOrder, createQaOrder, verifyPayment, validateCoupon } from '../controllers/orderController.js';
import { trackOrder } from '../controllers/trackingController.js';
import { subscribeNewsletter } from '../controllers/newsletterController.js';
import { validate } from '../middleware/validate.js';
import { orderLimiter, trackLimiter } from '../middleware/rateLimits.js';
import { blockDuringMaintenance } from '../middleware/maintenance.js';
import { createOrderSchema, verifyPaymentSchema, validateCouponSchema, newsletterSchema } from '../schemas/order.js';

const router = Router();

router.post('/coupons/validate', trackLimiter, validate(validateCouponSchema), validateCoupon);
router.post('/newsletter', trackLimiter, validate(newsletterSchema), subscribeNewsletter);
router.post('/orders', orderLimiter, blockDuringMaintenance, validate(createOrderSchema), createOrder);
router.post('/orders/qa', orderLimiter, blockDuringMaintenance, validate(createOrderSchema), createQaOrder);
router.post('/orders/verify', validate(verifyPaymentSchema), verifyPayment);
router.get('/orders/track', trackLimiter, trackOrder);
router.post('/orders/track', trackLimiter, trackOrder);

export default router;
