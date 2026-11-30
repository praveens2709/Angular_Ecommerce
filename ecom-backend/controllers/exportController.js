const Order = require('../models/Order');
const Product = require('../models/Products');
const User = require('../models/User');
const { sendCsv } = require('../utils/csv');
const { SIZES } = require('../utils/catalog');
const { searchProducts } = require('../utils/search');
const { buildOrderFilter } = require('./orderController');
const { buildFilter } = require('./productController');
const { buildUserFilter } = require('./userController');

const stamp = () => new Date().toISOString().slice(0, 10);
const fail = (res, error, what) => {
  console.error(`Error exporting ${what}:`, error);
  // Once the download has started the status is already sent; just cut the stream
  if (res.headersSent) return res.end();
  res.status(500).json({ message: `Could not export ${what}` });
};

// GET /orders/export.csv - same ?status= and ?q= as the order list, every match
exports.exportOrders = async (req, res) => {
  try {
    const filter = await buildOrderFilter(req.query);
    const cursor = Order.find(filter).sort({ orderDate: -1 }).populate('userId', 'email').lean().cursor();
    const rows = (async function* () {
      for await (const o of cursor) {
        const a = o.shippingAddress || {};
        yield [
          String(o._id),
          o.orderDate,
          o.status,
          o.customerName,
          o.userId?.email,
          o.products.map((p) => `${p.productName}${p.size ? ` (${p.size})` : ''} x${p.quantity}`).join('; '),
          o.products.reduce((n, p) => n + p.quantity, 0),
          o.subtotal ?? o.totalAmount + (o.discount || 0),
          o.discount || 0,
          o.couponCode,
          o.totalAmount,
          o.paymentMethod,
          o.invoiceNumber,
          [a.street, a.city, a.state, a.postalCode].filter(Boolean).join(', '),
          a.mobile,
        ];
      }
    })();
    await sendCsv(
      res,
      `orders-${stamp()}.csv`,
      ['Order ID', 'Date', 'Status', 'Customer', 'Email', 'Items', 'Units', 'Subtotal', 'Discount', 'Coupon', 'Total', 'Payment', 'Invoice', 'Ship to', 'Phone'],
      rows
    );
  } catch (error) {
    fail(res, error, 'orders');
  }
};

// GET /products/export.csv - same ?q=, ?category=, ?inventoryStatus= filters as the list
exports.exportProducts = async (req, res) => {
  try {
    const matches = String(req.query.q ?? '').trim() ? await searchProducts(String(req.query.q)) : null;
    const cursor = Product.find(buildFilter(req.query, matches)).sort({ _id: -1 }).lean().cursor();
    const rows = (async function* () {
      for await (const p of cursor) {
        const tracked = !!p.stock && SIZES.some((s) => typeof p.stock[s] === 'number');
        yield [
          String(p._id),
          p.name,
          p.slug,
          p.category,
          p.color,
          p.brand,
          p.price,
          p.mrp,
          p.discount,
          p.inventoryStatus,
          tracked ? SIZES.reduce((n, s) => n + (Number(p.stock[s]) || 0), 0) : '',
          ...SIZES.map((s) => (tracked ? p.stock[s] ?? 0 : '')),
          p.ratingAvg,
          p.ratingCount,
        ];
      }
    })();
    await sendCsv(
      res,
      `products-${stamp()}.csv`,
      ['Product ID', 'Name', 'Slug', 'Category', 'Colour', 'Brand', 'Price', 'MRP', 'Discount %', 'Status', 'Total stock', ...SIZES.map((s) => `Stock ${s}`), 'Rating', 'Reviews'],
      rows
    );
  } catch (error) {
    fail(res, error, 'products');
  }
};

// GET /users/export.csv - same ?q= and ?gender= as the customer list
exports.exportUsers = async (req, res) => {
  try {
    // Orders and spend per customer (cancelled orders don't count as spend)
    const spend = new Map(
      (
        await Order.aggregate([
          { $group: { _id: '$userId', orders: { $sum: 1 }, spent: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 0, '$totalAmount'] } } } },
        ])
      ).map((r) => [String(r._id), r])
    );
    const cursor = User.find(buildUserFilter(req.query)).select('-password').sort({ createdAt: -1 }).lean().cursor();
    const rows = (async function* () {
      for await (const u of cursor) {
        const s = spend.get(String(u._id));
        yield [String(u._id), u.fullName, u.email, u.mobile, u.gender, u.active === false ? 'Disabled' : 'Active', u.createdAt, s?.orders || 0, s?.spent || 0];
      }
    })();
    await sendCsv(res, `customers-${stamp()}.csv`, ['Customer ID', 'Name', 'Email', 'Mobile', 'Gender', 'Status', 'Joined', 'Orders', 'Total spent'], rows);
  } catch (error) {
    fail(res, error, 'customers');
  }
};

