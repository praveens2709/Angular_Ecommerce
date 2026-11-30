const mongoose = require("mongoose");
const { slugify, uniqueSlug } = require("../utils/slug");

const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  slug: { type: String, unique: true, sparse: true, index: true },
  status: { type: String, enum: ["ACTIVE", "INACTIVE", "PENDING"], default: "ACTIVE" }
});

categorySchema.pre("save", async function setSlug() {
  if (this.slug) return;
  this.slug = await uniqueSlug(this.constructor, slugify(this.name), this._id);
});

module.exports = mongoose.model("Category", categorySchema);
