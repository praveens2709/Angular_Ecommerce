const { startDb, stopDb, clearDb, api, registerAdmin, createProduct } = require("./helpers");

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

describe("size sets per product", () => {
  test("a kids product keeps only its age sizes and a shoe only its UK sizes", async () => {
    const admin = await registerAdmin();
    const kids = await createProduct(admin, { name: "Kids Tee", category: "T-Shirts for Kids", stock: { "2-3Y": 4, "4-5Y": 0, "6-7Y": 6 } });
    expect(Object.keys(kids.stock).sort()).toEqual(["2-3Y", "4-5Y", "6-7Y"]);
    expect(kids.inventoryStatus).toBe("LOWSTOCK");
    const shoe = await createProduct(admin, { name: "Loafer", category: "Formal Shoes", stock: { "UK 8": 3, "UK 9": 12 } });
    expect(Object.keys(shoe.stock).sort()).toEqual(["UK 8", "UK 9"]);
    // an unknown size is dropped, not stored
    const odd = await createProduct(admin, { name: "Odd", category: "Belts", stock: { "34": 5, "99": 5 } });
    expect(Object.keys(odd.stock)).toEqual(["34"]);
  });

  test("the size filter finds products by age and the facets list every size", async () => {
    const admin = await registerAdmin();
    await createProduct(admin, { name: "Kids Hoodie", category: "Kids Winter Wear", stock: { "2-3Y": 5, "4-5Y": 0 } });
    await createProduct(admin, { name: "Kids Shorts", category: "Pants & Shorts for Kids", stock: { "2-3Y": 0, "4-5Y": 7 } });
    const res = await api().get("/api/products").query({ sizes: "4-5Y" });
    const names = res.body.map((p) => p.name);
    expect(names).toContain("Kids Shorts");
    expect(names).not.toContain("Kids Hoodie");
    const facets = await api().get("/api/products/facets");
    expect(facets.body.sizes).toEqual(expect.arrayContaining(["M", "30", "2-3Y", "UK 8"]));
  });
});
