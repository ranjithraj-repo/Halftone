import express, { Router } from 'express';
import { razorpayWebhook } from '../controllers/webhookController.js';

const router = Router();

// Raw body is required: the HMAC signature is computed over the exact bytes Razorpay sent.
router.post('/razorpay', express.raw({ type: '*/*', limit: '1mb' }), razorpayWebhook);

export default router;
