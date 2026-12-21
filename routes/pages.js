import { Router } from 'express';
import { config } from '../config/env.js';
import { renderPage } from '../controllers/pageController.js';
import { printOmsDocuments, downloadInvoicePdf, printPressroomSheet } from '../controllers/omsController.js';
import { adminAuth } from '../middleware/adminAuth.js';
import { adminLimiter } from '../middleware/rateLimits.js';

const router = Router();
const { editor: editorPath, oms: omsPath, crm: crmPath } = config.admin.paths;

router.get('/', renderPage('home'));
router.get('/shop', renderPage('shop'));
router.get('/about', renderPage('about'));
router.get('/blogs', renderPage('blogs'));
router.get('/blogs/:topic/:slug', renderPage('blogPost'));
router.get('/blogs/:topic', renderPage('blogs'));
router.get(editorPath, adminLimiter, adminAuth, renderPage('editor'));
router.get(omsPath, adminLimiter, adminAuth, renderPage('oms'));
router.get(`${omsPath}/print`, adminLimiter, adminAuth, printOmsDocuments);
router.get(`${omsPath}/print-staging`, adminLimiter, adminAuth, printPressroomSheet);
router.get(`${omsPath}/invoice/:receipt`, adminLimiter, adminAuth, downloadInvoicePdf);
router.get(crmPath, adminLimiter, adminAuth, renderPage('crm'));

export default router;
