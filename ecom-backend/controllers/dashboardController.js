const Product = require('../models/Products');
const Category = require('../models/Category');
const User = require('../models/User');
const Order = require('../models/Order');
const { SIZES, sizeLowStockThreshold } = require('../utils/catalog');

// Orders that count as revenue
const REVENUE_STATUSES = ['Pending', 'Shipped', 'Delivered', 'Return Requested', 'Return Rejected'];
// An approved exchange ends as "Returned" but the sale stands (the replacement is free)
const IS_REVENUE = { $or: [{ status: { $in: REVENUE_STATUSES } }, { status: 'Returned', 'returnRequest.type': 'Exchange' }] };
const DAY_MS = 24 * 60 * 60 * 1000;
const RANGES = [7, 14, 30, 90];
/** ?days= picks the chart/KPI window (7, 30 or 90; 14 stays the default) */
const parseDays = (value) => {
  const n = Number.parseInt(value, 10);
  return RANGES.includes(n) ? n : 14;
};
// Day buckets follow the shop's timezone (default: the server's), not UTC
const TIMEZONE = () => process.env.SHOP_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const dayKey = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

exports.getDashboardStats = async (req, res) => {
  try {
    const DAYS = parseDays(req.query.days);
    // A little over the window back; buckets outside it are simply ignored
    const since = new Date(Date.now() - (2 * DAYS + 1) * DAY_MS);
    // Two windows back: the last DAYS days for the chart and cards, the DAYS before them for the trend
    const windowStart = new Date(Date.now() - DAYS * DAY_MS);
    const previousStart = new Date(Date.now() - 2 * DAYS * DAY_MS);

    const [productStats, categoryStats, userStats, statusCounts, revenue, daily, topProducts, lowStock, newNow, newPrev, rangeTop] = await Promise.all([
      Product.aggregate([{ $group: { _id: '$inventoryStatus', count: { $sum: 1 } } }]),
      Category.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      User.aggregate([{ $group: { _id: '$active', count: { $sum: 1 } } }]),
      Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Order.aggregate([
        { $match: IS_REVENUE },
        { $group: { _id: null, total: { $sum: '$totalAmount' }, orders: { $sum: 1 } } },
      ]),
      Order.aggregate([
        { $match: { orderDate: { $gte: since }, ...IS_REVENUE } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$orderDate', timezone: TIMEZONE() } },
            revenue: { $sum: '$totalAmount' },
            orders: { $sum: 1 },
          },
        },
      ]),
      Order.aggregate([
        { $match: IS_REVENUE },
        { $unwind: '$products' },
        {
          $group: {
            _id: '$products.productId',
            name: { $first: '$products.productName' },
            image: { $first: '$products.image' },
            quantity: { $sum: '$products.quantity' },
            revenue: { $sum: '$totalAmount' },
          },
        },
        { $sort: { quantity: -1 } },
        { $limit: 5 },
      ]),
      Product.find({ stock: { $exists: true } }).select('name image stock inventoryStatus').lean(),
      User.countDocuments({ createdAt: { $gte: windowStart } }),
      User.countDocuments({ createdAt: { $gte: previousStart, $lt: windowStart } }),
      Order.aggregate([
        { $match: { orderDate: { $gte: windowStart }, ...IS_REVENUE } },
        { $unwind: '$products' },
        {
          $group: {
            _id: '$products.productId',
            name: { $first: '$products.productName' },
            image: { $first: '$products.image' },
            quantity: { $sum: '$products.quantity' },
            revenue: { $sum: { $multiply: ['$products.price', '$products.quantity'] } },
          },
        },
        { $sort: { quantity: -1, revenue: -1 } },
        { $limit: 5 },
      ]),
    ]);
    const period = (days) => {
      const revenueSum = days.reduce((a, d) => a + d.revenue, 0);
      const orderCount = days.reduce((a, d) => a + d.orders, 0);
      return { revenue: revenueSum, orders: orderCount, averageOrder: orderCount ? Math.round(revenueSum / orderCount) : 0 };
    };
    const threshold = sizeLowStockThreshold();

    const count = (rows, key) => rows.find((r) => r._id === key)?.count || 0;
    const sum = (rows) => rows.reduce((a, r) => a + r.count, 0);

    // Fill in days with no orders so the chart has a continuous axis
    const byDay = new Map(daily.map((d) => [d._id, d]));
    const fullSeries = Array.from({ length: 2 * DAYS }, (_, i) => {
      const key = dayKey(new Date(Date.now() - (2 * DAYS - 1 - i) * DAY_MS));
      return { date: key, revenue: byDay.get(key)?.revenue || 0, orders: byDay.get(key)?.orders || 0 };
    });
    const series = fullSeries.slice(DAYS);
    const previousSeries = fullSeries.slice(0, DAYS);

    const lowStockSizes = lowStock
      .map((p) => ({
        _id: p._id,
        name: p.name,
        image: p.image,
        sizes: SIZES.filter((s) => typeof p.stock?.[s] === 'number' && p.stock[s] <= threshold).map((s) => ({ size: s, left: p.stock[s] })),
      }))
      .filter((p) => p.sizes.length > 0);
    const lowStockTotal = lowStockSizes.length;

    res.json({
      products: {
        total: sum(productStats),
        instock: count(productStats, 'INSTOCK'),
        lowstock: count(productStats, 'LOWSTOCK'),
        outOfStock: count(productStats, 'OUTOFSTOCK'),
      },
      categories: {
        total: sum(categoryStats),
        active: count(categoryStats, 'ACTIVE'),
        inactive: count(categoryStats, 'INACTIVE'),
      },
      users: {
        total: sum(userStats),
        active: userStats.filter((r) => r._id !== false).reduce((a, r) => a + r.count, 0),
        inactive: count(userStats, false),
      },
      orders: {
        total: sum(statusCounts),
        pending: count(statusCounts, 'Pending'),
        completed: count(statusCounts, 'Delivered'),
        byStatus: Object.fromEntries(statusCounts.map((r) => [r._id, r.count])),
      },
      revenue: {
        total: revenue[0]?.total || 0,
        orders: revenue[0]?.orders || 0,
        averageOrder: revenue[0]?.orders ? Math.round(revenue[0].total / revenue[0].orders) : 0,
      },
      daily: series,
      topProducts,
      lowStock: lowStockSizes.slice(0, 8),
      lowStockTotal,
      lowStockThreshold: threshold,
      range: {
        days: DAYS,
        ...period(series),
        newCustomers: newNow,
        topProducts: rangeTop,
        previous: { ...period(previousSeries), newCustomers: newPrev },
      },
    });
  } catch (error) {
    console.error('Error fetching dashboard data:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};
