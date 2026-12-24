// Runs the Express API as a Netlify function (temporary home while Render is suspended).
// server.js is still what Render uses.
const serverless = require("serverless-http");
const mongoose = require("mongoose");
const app = require("../../app");
const { flush } = require("../../utils/mailer");

const run = serverless(app, {
  binary: ["image/*", "application/pdf", "application/octet-stream"],
  request: (req) => {
    req.url = req.url.replace(/^\/\.netlify\/functions\/api/, "/api");
  },
});

// One connection per warm instance; a failed attempt is retried on the next request
let connecting = null;
const connect = () => {
  connecting ??= mongoose.connect(process.env.MONGODB_URI).catch((error) => {
    connecting = null;
    throw error;
  });
  return connecting;
};

exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;
  await connect();
  const response = await run(event, context);
  await flush(); // emails are sent after the reply is built; don't let the function freeze first
  return response;
};
