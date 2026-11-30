const { startDb, stopDb, clearDb, api, registerAdmin, registerUser, auth, createProduct } = require("./helpers");
const BackInStock = require("../models/BackInStock");
const { outbox } = require("../utils/mailer");

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));

test("back in stock: signup validates, dedupes, and one email goes out when the size returns", async () => {
  const admin = await registerAdmin();
  const tee = await createProduct(admin, { stock: { XS: 0, S: 0, M: 5, L: 0, XL: 0, XXL: 0 } });
  const url = `/api/products/${tee._id}/notify-me`;

  expect((await api().post(url).send({ email: "nope", size: "S" })).status).toBe(400);
  expect((await api().post(url).send({ email: "a@test.com" })).status).toBe(400); // size needed
  expect((await api().post(url).send({ email: "a@test.com", size: "M" })).status).toBe(409); // in stock
  expect((await api().post(url).send({ email: "a@test.com", size: "S" })).status).toBe(201);
  expect((await api().post(url).send({ email: "A@test.com", size: "S" })).status).toBe(201);
  expect(await BackInStock.countDocuments()).toBe(1);

  outbox.length = 0;
  // Unrelated edit and a different size coming back send nothing
  await api().put(`/api/products/${tee._id}`).set(auth(admin)).send({ ...tee, stock: { XS: 0, S: 0, M: 3, L: 4, XL: 0, XXL: 0 } });
  await wait();
  expect(outbox.filter((m) => /Back in stock/.test(m.subject))).toHaveLength(0);

  await api().put(`/api/products/${tee._id}`).set(auth(admin)).send({ ...tee, stock: { XS: 0, S: 6, M: 3, L: 4, XL: 0, XXL: 0 } });
  await wait();
  const sent = outbox.filter((m) => /Back in stock/.test(m.subject));
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe("a@test.com");
  expect((await BackInStock.findOne()).notifiedAt).not.toBeNull();

  // Already notified: another restock doesn't email again
  await api().put(`/api/products/${tee._id}`).set(auth(admin)).send({ ...tee, stock: { XS: 0, S: 0, M: 3, L: 4, XL: 0, XXL: 0 } });
  await api().put(`/api/products/${tee._id}`).set(auth(admin)).send({ ...tee, stock: { XS: 0, S: 9, M: 3, L: 4, XL: 0, XXL: 0 } });
  await wait();
  expect(outbox.filter((m) => /Back in stock/.test(m.subject))).toHaveLength(1);
});

test("review photos: up to 3 http(s) URLs are kept, extras and junk dropped; users can upload", async () => {
  const admin = await registerAdmin();
  const user = await registerUser();
  const tee = await createProduct(admin);
  const res = await api()
    .post(`/api/products/${tee._id}/reviews`)
    .set(auth(user.token))
    .send({ rating: 5, comment: "Nice", images: ["https://x.test/1.webp", "javascript:alert(1)", "https://x.test/2.webp", "https://x.test/3.webp", "https://x.test/4.webp"] });
  expect(res.status).toBe(201);
  expect(res.body.images).toEqual(["https://x.test/1.webp", "https://x.test/2.webp", "https://x.test/3.webp"]);
  const list = await api().get(`/api/products/${tee._id}/reviews`);
  expect(list.body[0].images).toHaveLength(3);

  // Customer upload endpoint: login required, max 3 photos
  const sharp = require("sharp");
  const fs = require("fs");
  const path = require("path");
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#992603" } }).png().toBuffer();
  expect((await api().post("/api/uploads/review").attach("images", png, { filename: "a.png", contentType: "image/png" })).status).toBe(401);
  const ok = await api().post("/api/uploads/review").set(auth(user.token)).attach("images", png, { filename: "a.png", contentType: "image/png" });
  expect(ok.status).toBe(201);
  ok.body.urls.forEach((u) => fs.unlinkSync(path.join(__dirname, "..", "uploads", u.split("/uploads/")[1])));
  let four = api().post("/api/uploads/review").set(auth(user.token));
  for (let i = 0; i < 4; i++) four = four.attach("images", png, { filename: `a${i}.png`, contentType: "image/png" });
  expect((await four).status).toBe(400);
});
