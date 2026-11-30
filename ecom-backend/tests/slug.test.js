const { startDb, stopDb, clearDb, api, registerAdmin, registerUser, auth, createProduct } = require("./helpers");

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

test("products get a stable slug, found by slug or id, and listed for the sitemap", async () => {
  const admin = await registerAdmin();
  const olive = await createProduct(admin, { name: "Oversized Tee", color: "Olive" });
  const clash = await createProduct(admin, { name: "Oversized Tee", color: "Olive" });
  expect(olive.slug).toBe("oversized-tee-olive");
  expect(clash.slug).not.toBe(olive.slug);

  expect((await api().get("/api/products/oversized-tee-olive")).body._id).toBe(olive._id);
  expect((await api().get(`/api/products/${olive._id}`)).body.slug).toBe(olive.slug);
  expect((await api().get("/api/products/nope")).status).toBe(404);
  expect((await api().get("/api/products/oversized-tee-olive/variants")).body).toHaveLength(2);

  // Renaming keeps the old link working
  await api().put(`/api/products/${olive._id}`).set(auth(admin)).send({ name: "Renamed" });
  expect((await api().get(`/api/products/${olive._id}`)).body.slug).toBe("oversized-tee-olive");

  const sitemap = (await api().get("/api/products/sitemap")).body;
  expect(sitemap.map((e) => e.slug)).toContain("oversized-tee-olive");
});

test("categories get a slug", async () => {
  const admin = await registerAdmin();
  const res = await api().post("/api/categories").set(auth(admin)).send({ name: "Men's Shirts" });
  expect(res.body.slug).toBe("men-s-shirts");
});

test("order lines carry the product slug; my orders page; admin search by email; stock filter; /users/me", async () => {
  const admin = await registerAdmin();
  const user = await registerUser();
  const tee = await createProduct(admin, { name: "Slug Tee", color: "Red" });
  const address = await require("./helpers").createAddress(user.token);
  const orders = (await api().post("/api/orders").set(auth(user.token)).send({ addressId: address._id, items: [{ productId: tee._id, size: "M", quantity: 1 }] })).body;
  expect(orders[0].products[0].slug).toBe("slug-tee-red");

  // An older order without a stored slug is filled in on read
  const Order = require("../models/Order");
  await Order.updateOne({ _id: orders[0]._id }, { $unset: { "products.0.slug": 1 } });
  const mine = (await api().get("/api/orders/my").set(auth(user.token))).body;
  expect(Array.isArray(mine)).toBe(true);
  expect(mine[0].products[0].slug).toBe("slug-tee-red");
  const paged = (await api().get("/api/orders/my?page=1&limit=5").set(auth(user.token))).body;
  expect(paged).toMatchObject({ total: 1, page: 1, limit: 5 });
  expect(paged.items[0].products[0].slug).toBe("slug-tee-red");

  expect((await api().get("/api/orders?q=user@test.com").set(auth(admin))).body).toHaveLength(1);

  await createProduct(admin, { name: "Gone", stock: { XS: 0, S: 0, M: 0, L: 0, XL: 0, XXL: 0 } });
  const out = (await api().get("/api/products?inventoryStatus=OUTOFSTOCK")).body;
  expect(out.map((p) => p.name)).toEqual(["Gone"]);

  const me = (await api().get("/api/users/me").set(auth(user.token))).body;
  expect(me.email).toBe("user@test.com");
  expect(me.password).toBeUndefined();
  expect((await api().get("/api/users/me")).status).toBe(401);
});
