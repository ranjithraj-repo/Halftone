import { Router } from 'express';
import express from 'express';
import { createOrder, verifyPayment } from '../controllers/orderController.js';
import { trackOrder } from '../controllers/trackingController.js';
import { razorpayWebhook } from '../controllers/webhookController.js';
import { validate } from '../middleware/validate.js';
import { orderLimiter, trackLimiter } from '../middleware/rateLimits.js';
import { blockDuringMaintenance } from '../middleware/maintenance.js';
import { createOrderSchema, verifyPaymentSchema } from '../schemas/order.js';

const router = Router();

// Old .html URLs → clean routes (query string preserved, e.g. shop.html?category=calendars).
const PAGE_REDIRECTS = { '/index.html': '/', '/shop.html': '/shop', '/about.html': '/about', '/editor.html': '/editor', '/oms.html': '/oms', '/crm.html': '/crm' };
for (const [from, to] of Object.entries(PAGE_REDIRECTS)) {
  router.get(from, (req, res) => {
    const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    res.redirect(301, to + qs);
  });
}

// Old PHP endpoints stay working (cached pages, and the webhook URL set in the Razorpay dashboard).
router.post('/api/webhook.php', express.raw({ type: '*/*', limit: '1mb' }), razorpayWebhook);
router.post('/api/create-order.php', express.json({ limit: '100kb' }), orderLimiter, blockDuringMaintenance, validate(createOrderSchema), createOrder);
router.post('/api/verify-payment.php', express.json({ limit: '100kb' }), validate(verifyPaymentSchema), verifyPayment);
router.get('/api/track-order.php', trackLimiter, trackOrder);
router.post('/api/track-order.php', express.json({ limit: '100kb' }), trackLimiter, trackOrder);

export default router;
