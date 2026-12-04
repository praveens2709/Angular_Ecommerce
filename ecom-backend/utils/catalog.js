/**
 * Every size a product can be stocked in, in display order. A product only carries the sizes that suit it
 * (letters for clothes, waist inches for jeans, age ranges for kids, UK sizes for shoes), so `stock` holds
 * just those keys.
 */
const SIZES = [
  "XS", "S", "M", "L", "XL", "XXL",
  "26", "28", "30", "32", "34", "36", "38",
  "2-3Y", "4-5Y", "6-7Y", "8-9Y", "10-11Y",
  "UK 3", "UK 4", "UK 5", "UK 6", "UK 7", "UK 8", "UK 9", "UK 10", "UK 11", "UK 12",
];
const LOW_STOCK_THRESHOLD = 10;
// A single size counts as running low at or below this (admin alerts); override with LOW_STOCK_SIZE_THRESHOLD
const sizeLowStockThreshold = () => {
  const n = Number.parseInt(process.env.LOW_STOCK_SIZE_THRESHOLD, 10);
  return Number.isFinite(n) && n >= 0 ? n : 5;
};

/** Products created before stock tracking have no `stock`; their status stays manual */
const isStockTracked = (product) =>
  !!product?.stock && SIZES.some((size) => typeof product.stock[size] === "number");

const totalStock = (stock) => SIZES.reduce((sum, size) => sum + (Number(stock?.[size]) || 0), 0);

const deriveInventoryStatus = (stock) => {
  const total = totalStock(stock);
  if (total === 0) return "OUTOFSTOCK";
  if (total <= LOW_STOCK_THRESHOLD) return "LOWSTOCK";
  return "INSTOCK";
};

/** Accepts { M: "3", "UK 8": 5, ... } from forms; returns clean numbers for the sizes entered, or undefined if none */
const normalizeStock = (raw) => {
  if (!raw || typeof raw !== "object") return undefined;
  const entered = SIZES.filter((size) => raw[size] !== undefined && raw[size] !== null && raw[size] !== "");
  if (entered.length === 0) return undefined;
  return Object.fromEntries(entered.map((size) => [size, Math.max(0, Math.floor(Number(raw[size]) || 0))]));
};

const calculateDiscountAndMRP = (price) => {
  let discount;
  if (price < 500) discount = 10;
  else if (price < 1000) discount = 20;
  else discount = 40;
  return { discount, mrp: Math.round(price / (1 - discount / 100)) };
};

module.exports = {
  SIZES,
  LOW_STOCK_THRESHOLD,
  sizeLowStockThreshold,
  isStockTracked,
  totalStock,
  deriveInventoryStatus,
  normalizeStock,
  calculateDiscountAndMRP,
};
