const { startDb, stopDb, clearDb, api, registerAdmin, registerUser, auth, createProduct } = require("./helpers");
const Cart = require("../models/Cart");
const User = require("../models/User");
const { outbox } = require("../utils/mailer");
const { runAbandonedCartJob } = require("../utils/abandonedCarts");

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  outbox.length = 0;
});

const age = (userId, hours) => Cart.updateMany({ userId }, { $set: { updatedAt: new Date(Date.now() - hours * 3_600_000) } }, { timestamps: false });
const bagFor = async (admin, user) => {
  const tee = await createProduct(admin);
  await api().post("/api/cart").set(auth(user.token)).send({ _id: tee._id, size: "M" });
};
const reminders = () => outbox.filter((m) => m.subject === "You left something in your bag");

test("a bag untouched for 24h+ gets one reminder; fresh, repeated and emptied bags don't", async () => {
  const admin = await registerAdmin();
  const user = await registerUser();
  await bagFor(admin, user);

  // Fresh bag: nothing yet
  expect((await runAbandonedCartJob()).sent).toBe(0);

  await age(user.id, 30);
  const first = await runAbandonedCartJob();
  expect(first.sent).toBe(1);
  expect(reminders()).toHaveLength(1);
  expect(reminders()[0].to).toBe("user@test.com");

  // Same bag state: never mailed twice
  expect((await runAbandonedCartJob()).sent).toBe(0);
  expect(reminders()).toHaveLength(1);

  // Bag changed and abandoned again: a new reminder
  await bagFor(admin, user);
  await age(user.id, 30);
  expect((await runAbandonedCartJob()).sent).toBe(1);
  expect(reminders()).toHaveLength(2);
});

test("dry run sends and records nothing; old, deselected and inactive bags are skipped", async () => {
  const admin = await registerAdmin();
  const user = await registerUser();
  const stale = await registerUser("stale@test.com");
  const gone = await registerUser("gone@test.com");
  await bagFor(admin, user);
  await bagFor(admin, stale);
  await bagFor(admin, gone);
  await age(user.id, 30);
  await age(stale.id, 24 * 20); // older than the 7-day window
  await age(gone.id, 30);
  await User.updateOne({ _id: gone.id }, { active: false });

  const dry = await runAbandonedCartJob({ dryRun: true });
  expect(dry.sent).toBe(1);
  expect(reminders()).toHaveLength(0);
  expect((await User.findById(user.id)).cartReminderSentFor).toBeUndefined();

  // Only items ticked for checkout count
  await Cart.updateMany({ userId: user.id }, { isSelected: false }, { timestamps: false });
  expect((await runAbandonedCartJob()).sent).toBe(0);
});
