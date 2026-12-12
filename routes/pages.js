import { Router } from 'express';
import { renderPage } from '../controllers/pageController.js';
import { printOmsDocuments, downloadInvoicePdf, printPressroomSheet } from '../controllers/omsController.js';
import { adminAuth } from '../middleware/adminAuth.js';
import { adminLimiter } from '../middleware/rateLimits.js';

const router = Router();

router.get('/', renderPage('home'));
router.get('/shop', renderPage('shop'));
router.get('/about', renderPage('about'));
router.get('/editor', adminLimiter, adminAuth, renderPage('editor'));
router.get('/oms', adminLimiter, adminAuth, renderPage('oms'));
router.get('/oms/print', adminLimiter, adminAuth, printOmsDocuments);
router.get('/oms/print-staging', adminLimiter, adminAuth, printPressroomSheet);
router.get('/oms/invoice/:receipt', adminLimiter, adminAuth, downloadInvoicePdf);
router.get('/crm', adminLimiter, adminAuth, renderPage('crm'));

export default router;
