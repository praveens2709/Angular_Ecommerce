/**
 * Sends abandoned-bag reminder emails (see utils/abandonedCarts.js). Safe to re-run: each bag state is mailed once.
 *
 * Usage: node scripts/abandoned-carts.js             (uses MONGODB_URI from .env)
 *        node scripts/abandoned-carts.js --dry-run   (report only, sends nothing)
 *        node scripts/abandoned-carts.js --hours=48  (how long a bag must sit untouched, default 24)
 * Run it hourly or daily from any scheduler (cron, Render cron job).
 */
require("dotenv").config();
const mongoose = require("mongoose");
const { runAbandonedCartJob } = require("../utils/abandonedCarts");

const dryRun = process.argv.includes("--dry-run");
const hours = Number((process.argv.find((a) => a.startsWith("--hours=")) || "").split("=")[1]) || 24;

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => runAbandonedCartJob({ dryRun, minAgeHours: hours }))
  .then((r) => console.log(`${dryRun ? "[dry run] " : ""}Bags checked: ${r.checked}, reminders ${dryRun ? "that would be sent" : "sent"}: ${r.sent}, skipped: ${r.skipped}`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
