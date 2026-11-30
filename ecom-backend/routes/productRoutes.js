const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const exportController = require('../controllers/exportController');
const { requireAdmin, requireUser } = require('../middleware/authMiddleware');
const rateLimit = require('../utils/rateLimit');

// Stops review spam; disabled in tests by the limiter itself
const reviewLimiter = rateLimit({ max: 20, windowMs: 60 * 60 * 1000, message: 'Too many reviews. Please try again later.' });
const notifyLimiter = rateLimit({ max: 20, windowMs: 60 * 60 * 1000, message: 'Too many requests. Please try again later.' });

router.get('/', productController.getAllProducts);
router.get('/facets', productController.getFacets);
router.get('/sitemap', productController.getSitemapEntries);
router.get('/export.csv', requireAdmin, exportController.exportProducts);
router.get('/:id', productController.getProductById);
router.get('/:id/variants', productController.getVariants);
router.get('/:id/reviews', productController.getReviews);
router.post('/:id/reviews', requireUser, reviewLimiter, productController.upsertReview);
router.post('/:id/notify-me', notifyLimiter, productController.notifyMe);
router.delete('/:id/reviews/mine', requireUser, productController.deleteMyReview);
router.post('/', requireAdmin, productController.addProduct);
router.put('/:id', requireAdmin, productController.updateProduct);
router.delete('/:id', requireAdmin, productController.deleteProduct);

module.exports = router;
