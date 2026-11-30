const mongoose = require('mongoose');

const ReviewSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, trim: true, maxlength: 1000 },
  // Up to 3 photos (URLs from POST /api/uploads/review)
  images: { type: [String], default: [], validate: [(v) => v.length <= 3, 'You can add up to 3 photos'] },
  // True when the reviewer has a delivered order for this product
  verifiedPurchase: { type: Boolean, default: false },
}, { timestamps: true });

ReviewSchema.index({ productId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('Review', ReviewSchema);
