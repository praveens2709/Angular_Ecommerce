const { startDb, stopDb, clearDb, api, registerAdmin, createProduct } = require("./helpers");

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

test("size and colour filters, and the facets list", async () => {
  const admin = await registerAdmin();
  await createProduct(admin, { name: "Tee", color: "Olive", stock: { XS: 0, S: 0, M: 3, L: 0, XL: 0, XXL: 0 } });
  await createProduct(admin, { name: "Tee", color: "Black", stock: { XS: 0, S: 4, M: 0, L: 0, XL: 0, XXL: 0 } });
  await createProduct(admin, { name: "Hoodie", color: "Olive", stock: { XS: 0, S: 0, M: 0, L: 0, XL: 0, XXL: 2 } });

  const names = async (qs) => (await api().get(`/api/products?${qs}`)).body.map((p) => `${p.name}-${p.color}`).sort();
  expect(await names("sizes=M")).toEqual(["Tee-Olive"]);
  expect(await names("sizes=S,xxl")).toEqual(["Hoodie-Olive", "Tee-Black"]);
  expect(await names("colors=olive")).toEqual(["Hoodie-Olive", "Tee-Olive"]);
  expect(await names("colors=Olive&sizes=XXL")).toEqual(["Hoodie-Olive"]);
  expect(await names("colors=Olive,Black")).toHaveLength(3);
  expect(await names("colors=.*")).toEqual([]);
  expect(await names("sizes=bogus")).toHaveLength(3);

  const facets = (await api().get("/api/products/facets")).body;
  expect(facets.colors).toEqual(["Black", "Olive"]);
  expect(facets.sizes.slice(0, 6)).toEqual(["XS", "S", "M", "L", "XL", "XXL"]);
  expect(facets.sizes).toEqual(expect.arrayContaining(["30", "4-5Y", "UK 8"]));
});
