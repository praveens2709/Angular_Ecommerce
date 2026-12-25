// Runs the Express API as a Vercel function. server.js is still what a normal server uses.
const mongoose = require("mongoose");
const { waitUntil } = require("@vercel/functions");
const app = require("../app");
const { flush } = require("../utils/mailer");

// One connection per warm instance; a failed attempt is retried on the next request
let connecting = null;
const connect = () => {
  connecting ??= mongoose.connect(process.env.MONGODB_URI).catch((error) => {
    connecting = null;
    throw error;
  });
  return connecting;
};

module.exports = async (req, res) => {
  try {
    await connect();
  } catch (error) {
    console.error(error);
    res.statusCode = 503;
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ message: "Service is temporarily unavailable" }));
  }
  // emails are sent after the reply; keep the function alive until they have gone
  waitUntil(new Promise((resolve) => res.once("close", resolve)).then(flush));
  return app(req, res);
};
