/**
 * Sets a new password for an existing admin. Run it yourself, pointing at the database you want:
 *
 *   MONGODB_URI="mongodb+srv://..." node scripts/reset-admin-password.js admin@example.com
 *
 * The new password is typed at the prompt (hidden), so it never ends up in your shell history.
 * With no email it lists the admins that exist. It only ever changes the one password you name.
 */
require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const readline = require("readline");
const Admin = require("../models/Admin");

const MIN_PASSWORD = 6; // same minimum as registering

// One reader for both prompts (works typed at a terminal and piped in). Typed text is hidden at a terminal.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
let hidden = false;
rl._writeToOutput = (text) => {
  if (!hidden) process.stdout.write(text);
};
const ask = async (question) => {
  process.stdout.write(question);
  hidden = true;
  const { value } = await lines.next();
  hidden = false;
  process.stdout.write("\n");
  return value ?? "";
};

(async () => {
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI to the database you want to change");
  await mongoose.connect(process.env.MONGODB_URI);
  const host = new URL(process.env.MONGODB_URI.replace("mongodb+srv://", "https://").replace("mongodb://", "http://")).host;
  console.log(`Connected to ${host}`);

  const email = (process.argv[2] || "").trim().toLowerCase();
  if (!email) {
    const admins = await Admin.find({}).select("email name");
    console.log(admins.length ? "Admins here:\n" + admins.map((a) => `  ${a.email}  (${a.name || "no name"})`).join("\n") : "No admins exist in this database.");
    return;
  }
  const admin = await Admin.findOne({ email });
  if (!admin) throw new Error(`No admin with the email ${email}. Run without an email to list them.`);

  const first = await ask(`New password for ${email} (min ${MIN_PASSWORD} characters): `);
  if (first.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
  const second = await ask("Type it again: ");
  if (first !== second) throw new Error("The two passwords didn't match. Nothing was changed.");

  admin.password = await bcrypt.hash(first, 10);
  await admin.save();
  console.log(`Password updated for ${email}. You can log in now.`);
})()
  .catch((e) => {
    console.error("Error:", e.message);
    process.exitCode = 1;
  })
  .finally(() => {
    rl.close();
    return mongoose.disconnect();
  });
