const { startDb, stopDb, clearDb, api, registerAdmin, registerUser, auth, createProduct } = require("./helpers");

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

const add = (token, productId, size) => api().post("/api/cart").set(auth(token)).send({ _id: productId, size });
const bag = async (token) => (await api().get("/api/cart").set(auth(token))).body;

test("changing size in the bag moves the line, checks stock, and merges with an existing line", async () => {
  const admin = await registerAdmin();
  const user = await registerUser();
  const other = await registerUser("other@test.com");
  // XS and XXL sold out, S has 2, M has 5, L has 1
  const tee = await createProduct(admin, { stock: { XS: 0, S: 2, M: 5, L: 1, XL: 5, XXL: 0 } });

  const line = (await add(user.token, tee._id, "S")).body;
  const put = (id, body, token = user.token) => api().put(`/api/cart/${id}`).set(auth(token)).send(body);

  // Plain switch S -> M keeps the quantity and re-prices
  const moved = await put(line._id, { size: "M" });
  expect(moved.status).toBe(200);
  expect(moved.body.size).toBe("M");
  expect((await bag(user.token))).toHaveLength(1);

  // Sold-out and unknown sizes are refused
  expect((await put(line._id, { size: "XS" })).status).toBe(409);
  expect((await put(line._id, { size: "XXXL" })).status).toBe(400);

  // Two pieces can't move to a size with only one in stock
  await put(line._id, { quantity: 2 });
  const tooFew = await put(line._id, { size: "L" });
  expect(tooFew.status).toBe(409);
  expect(tooFew.body.message).toMatch(/Only 1/);

  // Moving onto a size that is already in the bag merges the lines (capped at stock)
  await add(user.token, tee._id, "S");
  const merged = await put(line._id, { size: "S" });
  expect(merged.status).toBe(200);
  const after = await bag(user.token);
  expect(after).toHaveLength(1);
  expect(after[0].size).toBe("S");
  expect(after[0].quantity).toBe(2); // 1 + 2 = 3, but only 2 in stock

  // Nobody else can change this line
  expect((await put(after[0]._id, { size: "M" }, other.token)).status).toBe(404);
});
