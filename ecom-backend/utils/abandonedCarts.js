const Cart = require("../models/Cart");
const User = require("../models/User");
const emails = require("./emails");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Emails shoppers whose bag has sat untouched for a while, once per bag state:
 * the newest change we reminded about is stored on the user, so the same bag is never
 * mailed twice, but a bag changed (and abandoned) again gets a fresh reminder.
 * Bags older than `maxAgeDays` are left alone (stale, and likely forgotten).
 *
 * Returns { checked, sent, skipped }. With `dryRun` nothing is sent or recorded.
 * Without mail credentials the mailer prints to the console (dev mode), so this is always safe to run.
 */
const runAbandonedCartJob = async ({ dryRun = false, now = Date.now(), minAgeHours = 24, maxAgeDays = 7 } = {}) => {
  const newestBefore = new Date(now - minAgeHours * HOUR);
  const oldestAllowed = new Date(now - maxAgeDays * DAY);

  // One row per user: when the bag last changed, with only the lines marked for checkout
  const bags = await Cart.aggregate([
    { $group: { _id: "$userId", changedAt: { $max: "$updatedAt" }, lines: { $push: { name: "$name", size: "$size", quantity: "$quantity", price: "$price", isSelected: "$isSelected" } } } },
    { $match: { changedAt: { $lte: newestBefore, $gte: oldestAllowed } } },
  ]);

  const result = { checked: bags.length, sent: 0, skipped: 0 };
  for (const bag of bags) {
    const lines = bag.lines.filter((l) => l.isSelected !== false);
    const user = await User.findById(bag._id);
    const alreadyReminded = user?.cartReminderSentFor && user.cartReminderSentFor >= bag.changedAt;
    if (!user || user.active === false || !user.email || lines.length === 0 || alreadyReminded) {
      result.skipped++;
      continue;
    }
    if (!dryRun) {
      await emails.abandonedCart(user, lines);
      await User.updateOne({ _id: user._id }, { $set: { cartReminderSentFor: bag.changedAt } });
    }
    result.sent++;
  }
  return result;
};

/** Hourly in-process timer. Opt in with ABANDONED_CART_JOB=1 (or run scripts/abandoned-carts.js from a scheduler instead). */
const startAbandonedCartJob = () => {
  if (process.env.ABANDONED_CART_JOB !== "1") return null;
  const tick = () =>
    runAbandonedCartJob({ dryRun: process.env.ABANDONED_CART_DRY_RUN === "1" })
      .then((r) => r.sent && console.log(`Abandoned-bag reminders: ${r.sent} sent`))
      .catch((e) => console.error("Abandoned-bag job failed:", e.message));
  const timer = setInterval(tick, HOUR);
  timer.unref();
  return timer;
};

module.exports = { runAbandonedCartJob, startAbandonedCartJob };
