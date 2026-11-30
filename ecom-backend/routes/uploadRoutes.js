const express = require('express');
const router = express.Router();
const { uploadImages, handleUpload, uploadErrors } = require('../controllers/uploadController');
const { requireAdmin, requireUser } = require('../middleware/authMiddleware');

router.post('/', requireAdmin, uploadImages, handleUpload, uploadErrors);

// Customers attach up to 3 photos to a review
const maxThree = (req, res, next) => (req.files?.length > 3 ? res.status(400).json({ message: 'You can add up to 3 photos' }) : next());
router.post('/review', requireUser, uploadImages, maxThree, handleUpload, uploadErrors);

module.exports = router;
