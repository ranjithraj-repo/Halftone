import { Router } from 'express';
import { createOrder, verifyPayment } from '../controllers/orderController.js';
import { trackOrder } from '../controllers/trackingController.js';
import { validate } from '../middleware/validate.js';
import { orderLimiter, trackLimiter } from '../middleware/rateLimits.js';
import { blockDuringMaintenance } from '../middleware/maintenance.js';
import { createOrderSchema, verifyPaymentSchema } from '../schemas/order.js';

const router = Router();

router.post('/orders', orderLimiter, blockDuringMaintenance, validate(createOrderSchema), createOrder);
router.post('/orders/verify', validate(verifyPaymentSchema), verifyPayment);
router.get('/orders/track', trackLimiter, trackOrder);
router.post('/orders/track', trackLimiter, trackOrder);

export default router;
