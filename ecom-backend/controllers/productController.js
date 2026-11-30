const mongoose = require('mongoose');
const Product = require('../models/Products');
const Review = require('../models/Review');
const Order = require('../models/Order');
const BackInStock = require('../models/BackInStock');
const emails = require('../utils/emails');
const { parsePaging } = require('../utils/pagination');
const { searchProducts, invalidateSearchIndex } = require('../utils/search');
const { normalizeStock, deriveInventoryStatus, calculateDiscountAndMRP, SIZES, isStockTracked } = require('../utils/catalog');

const SORTS = {
  price_asc: { price: 1, _id: 1 },
  price_desc: { price: -1, _id: 1 },
  newest: { _id: -1 },
  rating: { ratingAvg: -1, ratingCount: -1 },
  discount: { discount: -1, _id: -1 },
};

/** "0-500,10000-" -> [{price:{$gte:0,$lte:500}}, {price:{$gte:10000}}] */
const priceClauses = (value) =>
  String(value)
    .split(',')
    .map((range) => {
      const [minRaw, maxRaw] = range.split('-');
      const min = Number(minRaw) || 0;
      const max = maxRaw === undefined || maxRaw === '' ? Infinity : Number(maxRaw);
      return { price: Number.isFinite(max) ? { $gte: min, $lte: max } : { $gte: min } };
    });

const FILTER_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

/** Mongo filter for a list query; `matches` are the search hits (id -> relevance) when searching */
const buildFilter = (query, matches) => {
  const filter = {};
  const and = [];
  if (matches) and.push({ _id: { $in: [...matches.keys()] } });
  if (query.category) filter.category = { $in: String(query.category).split(',').filter(Boolean) };
  if (query.price) and.push({ $or: priceClauses(query.price) });
  // Storefront size/colour filters: ?sizes=M,L&colors=Olive,Black
  if (query.colors) {
    const colors = String(query.colors).split(',').map((c) => c.trim()).filter(Boolean).slice(0, 20);
    if (colors.length) filter.color = { $in: colors.map((c) => new RegExp(`^${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) };
  }
  if (query.sizes) {
    const sizes = String(query.sizes).split(',').map((x) => x.trim().toUpperCase()).filter((x) => FILTER_SIZES.includes(x));
    // Untracked products have no per-size stock, so they match any size
    if (sizes.length) and.push({ $or: [{ stock: { $exists: false } }, ...sizes.map((x) => ({ [`stock.${x}`]: { $gt: 0 } }))] });
  }
  if (query.inStock === 'true') filter.inventoryStatus = { $ne: 'OUTOFSTOCK' };
  // Admin stock filter: ?inventoryStatus=LOWSTOCK,OUTOFSTOCK
  if (query.inventoryStatus) {
    const wanted = String(query.inventoryStatus).split(',').filter((s) => ['INSTOCK', 'LOWSTOCK', 'OUTOFSTOCK'].includes(s));
    if (wanted.length) filter.inventoryStatus = { $in: wanted };
  }
  if (and.length) filter.$and = and;
  return filter;
};

/** Shared by add/update: cleans stock, images and pricing fields from a form body */
const applyProductFields = (body, existing) => {
  const update = {};
  const fields = ['name', 'category', 'price', 'inventoryStatus', 'description', 'image', 'brand', 'seller', 'color'];
  for (const field of fields) if (body[field] !== undefined) update[field] = body[field];

  if (body.images !== undefined) {
    update.images = (Array.isArray(body.images) ? body.images : []).filter((url) => typeof url === 'string' && url).slice(0, 8);
  }
  if (body.stock !== undefined) {
    const stock = normalizeStock(body.stock);
    update.stock = stock;
    if (stock) update.inventoryStatus = deriveInventoryStatus(stock);
  } else if (existing?.stock) {
    // Tracked products get their status from stock, not from the form
    delete update.inventoryStatus;
  }
  if (update.price !== undefined) {
    update.price = Number(update.price);
    Object.assign(update, calculateDiscountAndMRP(update.price));
  }
  return update;
};

// List products: plain array by default, { items, total, page, limit } when paged
exports.getAllProducts = async (req, res) => {
  try {
    // Forgiving search (spacing, plurals, synonyms, typos) picks the matching ids
    const matches = String(req.query.q ?? '').trim() ? await searchProducts(String(req.query.q)) : null;
    const filter = buildFilter(req.query, matches);
    const sort = SORTS[req.query.sort] || { _id: 1 };
    const paging = parsePaging(req.query);

    // Searching without a chosen sort: best matches first
    if (matches && !SORTS[req.query.sort]) {
      const found = await Product.find(filter);
      found.sort((a, b) => matches.get(String(b._id)) - matches.get(String(a._id)) || (String(a._id) < String(b._id) ? -1 : 1));
      if (!paging) return res.json(found);
      return res.json({ items: found.slice(paging.skip, paging.skip + paging.limit), total: found.length, page: paging.page, limit: paging.limit });
    }

    if (!paging) return res.json(await Product.find(filter).sort(sort));

    const [items, total] = await Promise.all([
      Product.find(filter).sort(sort).skip(paging.skip).limit(paging.limit),
      Product.countDocuments(filter),
    ]);
    res.json({ items, total, page: paging.page, limit: paging.limit });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Colours and sizes on offer, for the storefront's filter panel
exports.getFacets = async (req, res) => {
  try {
    const colors = (await Product.distinct('color', { color: { $nin: [null, ''] } })).sort((a, b) => a.localeCompare(b));
    res.json({ colors, sizes: FILTER_SIZES });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Slugs and dates for every product, for the storefront's sitemap and static generation
exports.getSitemapEntries = async (req, res) => {
  try {
    const products = await Product.find({ slug: { $exists: true } }).select('slug _id').sort({ _id: 1 }).lean();
    res.json(products.map((p) => ({ slug: p.slug, updatedAt: p._id.getTimestamp() })));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get product by ID, or by slug (the storefront uses slugs in its URLs)
exports.getProductById = async (req, res) => {
  try {
    const key = req.params.id;
    const product = mongoose.isObjectIdOrHexString(key)
      ? await Product.findById(key)
      : await Product.findOne({ slug: String(key).toLowerCase() });
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json(product);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Colour variants: same name + category
exports.getVariants = async (req, res) => {
  try {
    const key = req.params.id;
    const product = mongoose.isObjectIdOrHexString(key) ? await Product.findById(key) : await Product.findOne({ slug: String(key).toLowerCase() });
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json(await Product.find({ name: product.name, category: product.category }).sort({ _id: 1 }));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Add new product
exports.addProduct = async (req, res) => {
  try {
    const update = applyProductFields(req.body);
    const saved = await new Product(update).save();
    invalidateSearchIndex();
    res.status(201).json(saved);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Update product
exports.updateProduct = async (req, res) => {
  try {
    const existing = await Product.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Product not found' });

    const update = applyProductFields(req.body, existing);
    const unset = update.stock === undefined && 'stock' in update ? { stock: 1 } : undefined;
    if (unset) delete update.stock;

    const updatedProduct = await Product.findByIdAndUpdate(
      req.params.id,
      unset ? { $set: update, $unset: unset } : update,
      { new: true, runValidators: true }
    );
    invalidateSearchIndex();
    notifyRestocked(existing, updatedProduct).catch((e) => console.error('Back-in-stock notify failed:', e.message));
    res.json(updatedProduct);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// ---------- Back in stock ----------

/** Sizes (or '' for hand-managed products) that were sold out before this update and are available now */
const restockedKeys = (before, after) => {
  if (isStockTracked(before) && isStockTracked(after)) {
    return SIZES.filter((s) => !(Number(before.stock?.[s]) > 0) && Number(after.stock?.[s]) > 0);
  }
  return before.inventoryStatus === 'OUTOFSTOCK' && after.inventoryStatus !== 'OUTOFSTOCK' ? [''] : [];
};

async function notifyRestocked(before, after) {
  const keys = restockedKeys(before, after);
  if (!keys.length) return;
  const waiting = await BackInStock.find({ productId: after._id, size: { $in: keys }, notifiedAt: null });
  for (const w of waiting) {
    await emails.backInStock(w.email, after, w.size);
    w.notifiedAt = new Date();
    await w.save();
  }
}
exports._notifyRestocked = notifyRestocked;

// Email me when this (sold-out) size is back
exports.notifyMe = async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: 'Please enter a valid email' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Product not found' });
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    let size = '';
    if (isStockTracked(product)) {
      size = String(req.body.size || '').toUpperCase();
      if (!SIZES.includes(size)) return res.status(400).json({ message: 'Please choose a size' });
      if (Number(product.stock?.[size]) > 0) return res.status(409).json({ message: 'This size is in stock right now' });
    } else if (product.inventoryStatus !== 'OUTOFSTOCK') {
      return res.status(409).json({ message: 'This product is in stock right now' });
    }

    await BackInStock.findOneAndUpdate(
      { productId: product._id, size, email },
      { $set: { notifiedAt: null } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    res.status(201).json({ message: "We'll email you as soon as it's back." });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Delete product
exports.deleteProduct = async (req, res) => {
  try {
    const deletedProduct = await Product.findByIdAndDelete(req.params.id);
    if (!deletedProduct) return res.status(404).json({ message: 'Product not found' });
    invalidateSearchIndex();
    await Review.deleteMany({ productId: deletedProduct._id });
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ---------- Reviews ----------

const refreshRating = async (productId) => {
  const [stats] = await Review.aggregate([
    { $match: { productId: new mongoose.Types.ObjectId(productId) } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  await Product.findByIdAndUpdate(productId, {
    ratingAvg: stats ? Math.round(stats.avg * 10) / 10 : 0,
    ratingCount: stats ? stats.count : 0,
  });
};

exports.getReviews = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Product not found' });
    const reviews = await Review.find({ productId: req.params.id }).sort({ createdAt: -1 }).limit(100);
    res.json(reviews);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// One review per user per product; posting again updates it
exports.upsertReview = async (req, res) => {
  try {
    const rating = Number(req.body.rating);
    const comment = String(req.body.comment || '').trim().slice(0, 1000);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: 'Rating must be between 1 and 5' });
    }
    if (!mongoose.isValidObjectId(req.params.id) || !(await Product.exists({ _id: req.params.id }))) {
      return res.status(404).json({ message: 'Product not found' });
    }

    const images = (Array.isArray(req.body.images) ? req.body.images : [])
      .map((u) => String(u))
      .filter((u) => /^https?:\/\//i.test(u) && u.length < 500)
      .slice(0, 3);

    const verifiedPurchase = !!(await Order.exists({
      userId: req.user._id,
      'products.productId': req.params.id,
      status: { $in: ['Delivered', 'Return Requested', 'Return Rejected'] },
    }));

    const review = await Review.findOneAndUpdate(
      { productId: req.params.id, userId: req.user._id },
      { rating, comment, images, userName: req.user.fullName, verifiedPurchase },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    await refreshRating(req.params.id);
    res.status(201).json(review);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.deleteMyReview = async (req, res) => {
  try {
    const review = await Review.findOneAndDelete({ productId: req.params.id, userId: req.user._id });
    if (!review) return res.status(404).json({ message: 'Review not found' });
    await refreshRating(req.params.id);
    res.json({ message: 'Review deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.buildFilter = buildFilter;
