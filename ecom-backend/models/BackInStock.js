const mongoose = require('mongoose');

/** "Tell me when it's back": one waiting request per email, product and size */
const BackInStockSchema = new mongoose.Schema({
  email: { type: String, required: true, lowercase: true, trim: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  // Empty for products whose availability is set by hand (no per-size stock)
  size: { type: String, default: '' },
  notifiedAt: { type: Date, default: null },
}, { timestamps: true });

BackInStockSchema.index({ productId: 1, size: 1, email: 1 }, { unique: true });

module.exports = mongoose.model('BackInStock', BackInStockSchema);
