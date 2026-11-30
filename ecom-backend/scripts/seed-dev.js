/**
 * Fills a LOCAL API with demo data through its own endpoints (so slugs, discounts etc. are real).
 *   node scripts/seed-dev.js [apiBase]      default http://localhost:4000/api
 * Demo logins (local only):
 *   admin  admin@dopeshope.test / Admin@12345
 *   shopper  shopper@dopeshope.test / Shopper@12345
 * Refuses to run against anything but localhost.
 */
const base = (process.argv[2] || "http://localhost:4000/api").replace(/\/$/, "");
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base)) {
  console.error("Refusing to seed a non-local API:", base);
  process.exit(1);
}

const call = async (path, { method = "GET", body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data?.message}`);
  return data;
};

(async () => {
  let admin;
  try {
    admin = (await call("/auth/admin/register", { method: "POST", body: { name: "Demo Admin", email: "admin@dopeshope.test", password: "Admin@12345" } })).token;
  } catch {
    admin = (await call("/auth/admin/login", { method: "POST", body: { email: "admin@dopeshope.test", password: "Admin@12345" } })).token;
  }
  try {
    await call("/auth/user/register", { method: "POST", body: { firstName: "Demo", lastName: "Shopper", email: "shopper@dopeshope.test", password: "Shopper@12345", mobile: "9876543210", gender: "Male" } });
  } catch {}

  for (const name of ["T-Shirts", "Shirts", "Jeans", "Hoodies"]) await call("/categories", { method: "POST", token: admin, body: { name, status: "ACTIVE" } }).catch(() => {});

  const imgs = ["product", "product2", "product3", "product4", "product5", "product6"].map((n) => `assets/images/${n}.png`);
  const items = [
    ["Oversized Tee", "T-Shirts", 799, "Olive"], ["Oversized Tee", "T-Shirts", 799, "Black"], ["Graphic Tee", "T-Shirts", 599, "White"],
    ["Everyday Tee", "T-Shirts", 449, "Navy"], ["Linen Shirt", "Shirts", 1499, "Sky"], ["Check Shirt", "Shirts", 1299, "Red"],
    ["Denim Shirt", "Shirts", 1799, "Indigo"], ["Slim Jeans", "Jeans", 1999, "Indigo"], ["Straight Jeans", "Jeans", 2199, "Black"],
    ["Zip Hoodie", "Hoodies", 2499, "Grey"], ["Pullover Hoodie", "Hoodies", 2299, "Maroon"], ["Cargo Jeans", "Jeans", 2599, "Khaki"],
  ];
  const existing = (await call("/products")).length;
  if (!existing) {
    let i = 0;
    for (const [name, category, price, color] of items) {
      await call("/products", { method: "POST", token: admin, body: { name, category, price, color, description: `${name} in ${color}. Soft, breathable fabric with a relaxed fit, made for everyday wear and easy to style.`, image: imgs[i % 6], images: [], brand: "DopeShope", seller: "DopeShope", stock: { XS: 0, S: 4, M: 9, L: 9, XL: 3, XXL: 0 } } });
      i++;
    }
  }
  await call("/coupons", { method: "POST", token: admin, body: { code: "WELCOME10", description: "10% off", type: "PERCENT", value: 10, minOrder: 500, maxDiscount: 300, active: true } }).catch(() => {});
  console.log("Seeded. Products:", (await call("/products")).length);
})().catch((e) => { console.error(e.message); process.exit(1); });
