const { startDb, stopDb, clearDb, api, registerAdmin, registerUser, auth, createProduct, createAddress } = require("./helpers");
const { csvCell } = require("../utils/csv");

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

const text = (res, cb) => {
  let data = "";
  res.setEncoding("utf8");
  res.on("data", (c) => (data += c));
  res.on("end", () => cb(null, data));
};
const get = (path, token) => api().get(path).set(auth(token)).buffer(true).parse(text);

test("csv cells are quoted and defused against spreadsheet formulas", () => {
  expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
  expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
  expect(csvCell("+91 98765")).toBe("'+91 98765");
  expect(csvCell(-5)).toBe("-5");
  expect(csvCell(null)).toBe("");
  expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
});

test("exports need an admin and respect the list filters", async () => {
  const admin = await registerAdmin();
  const user = await registerUser();
  await registerUser("other@test.com");
  const tee = await createProduct(admin, { name: "=Tee" });
  await createProduct(admin, { name: "Hoodie", category: "Hoodies", stock: { XS: 0, S: 0, M: 0, L: 0, XL: 0, XXL: 0 } });
  const address = await createAddress(user.token);
  await api().post("/api/orders").set(auth(user.token)).send({ addressId: address._id, items: [{ productId: tee._id, size: "M", quantity: 2 }] });

  for (const path of ["/api/orders/export.csv", "/api/products/export.csv", "/api/users/export.csv"]) {
    expect((await api().get(path)).status).toBe(401);
    expect((await api().get(path).set(auth(user.token))).status).toBe(403);
  }

  const orders = await get("/api/orders/export.csv", admin);
  expect(orders.status).toBe(200);
  expect(orders.headers["content-type"]).toMatch(/text\/csv/);
  expect(orders.headers["content-disposition"]).toMatch(/attachment; filename="orders-\d{4}-\d{2}-\d{2}\.csv"/);
  const orderLines = orders.body.replace(/^﻿/, "").trim().split("\r\n");
  expect(orderLines).toHaveLength(2);
  expect(orderLines[0]).toMatch(/^Order ID,Date,Status/);
  expect(orderLines[1]).toContain("user@test.com");
  expect(orderLines[1]).toContain("'=Tee (M) x2");
  expect((await get("/api/orders/export.csv?status=Delivered", admin)).body.trim().split("\r\n")).toHaveLength(1);

  const products = (await get("/api/products/export.csv?inventoryStatus=OUTOFSTOCK", admin)).body.trim().split("\r\n");
  expect(products).toHaveLength(2);
  expect(products[1]).toContain("Hoodie");
  expect((await get("/api/products/export.csv", admin)).body.trim().split("\r\n")).toHaveLength(3);

  const users = (await get("/api/users/export.csv?q=other", admin)).body.trim().split("\r\n");
  expect(users).toHaveLength(2);
  expect(users[1]).toContain("other@test.com");
  expect(users.join("")).not.toMatch(/password|\$2[aby]\$/i);
  const everyone = (await get("/api/users/export.csv", admin)).body.trim().split("\r\n");
  expect(everyone.find((l) => l.includes("user@test.com"))).toMatch(/,1,1000$/);
});

test("dashboard window, trend inputs and the low-stock threshold", async () => {
  const admin = await registerAdmin();
  const user = await registerUser();
  const tee = await createProduct(admin, { stock: { XS: 0, S: 2, M: 5, L: 8, XL: 5, XXL: 0 } });
  const address = await createAddress(user.token);
  await api().post("/api/orders").set(auth(user.token)).send({ addressId: address._id, items: [{ productId: tee._id, size: "M", quantity: 1 }] });

  const week = (await api().get("/api/dashboard?days=7").set(auth(admin))).body;
  expect(week.daily).toHaveLength(7);
  expect(week.range.days).toBe(7);
  expect(week.range.orders).toBe(1);
  expect(week.range.averageOrder).toBe(week.range.revenue);
  expect(week.range.previous.orders).toBe(0);
  expect(week.range.newCustomers).toBe(1);
  expect(week.range.topProducts[0].quantity).toBe(1);
  expect((await api().get("/api/dashboard?days=90").set(auth(admin))).body.daily).toHaveLength(90);
  // Unknown ranges fall back to the default
  expect((await api().get("/api/dashboard?days=5").set(auth(admin))).body.daily).toHaveLength(14);

  expect(week.lowStockThreshold).toBe(5);
  const sizes = week.lowStock[0].sizes.map((s) => s.size);
  expect(sizes).toEqual(expect.arrayContaining(["XS", "S", "XXL"]));
  expect(sizes).not.toContain("L");
  process.env.LOW_STOCK_SIZE_THRESHOLD = "8";
  const wider = (await api().get("/api/dashboard").set(auth(admin))).body;
  delete process.env.LOW_STOCK_SIZE_THRESHOLD;
  expect(wider.lowStockThreshold).toBe(8);
  expect(wider.lowStock[0].sizes.map((s) => s.size)).toContain("L");
});
