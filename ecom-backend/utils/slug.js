/** URL slugs for products and categories (stable once set, so shared links and SEO keep working). */
const slugify = (...parts) =>
  parts
    .filter(Boolean)
    .join(" ")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");

/** A slug not used by another document in `Model`; adds a short id suffix on a clash. */
const uniqueSlug = async (Model, base, id) => {
  const root = base || "item";
  const clash = await Model.exists({ slug: root, _id: { $ne: id } });
  return clash ? `${root}-${String(id).slice(-5)}` : root;
};

module.exports = { slugify, uniqueSlug };
