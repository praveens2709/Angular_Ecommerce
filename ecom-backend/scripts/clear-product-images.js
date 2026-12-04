#!/usr/bin/env node
/**
 * Deletes every image in the product folder on Cloudinary except the ones listed in KEEP.
 *
 *   Dry run (lists only):  CLOUDINARY_URL='cloudinary://KEY:SECRET@CLOUD' node scripts/clear-product-images.js
 *   Delete for real:       CLOUDINARY_URL='cloudinary://KEY:SECRET@CLOUD' node scripts/clear-product-images.js --delete
 *
 * CLOUDINARY_URL is the same value the API uses on Render (Render dashboard, dopeshope-api, Environment).
 */
const cloudinary = require('cloudinary').v2;

const PREFIX = process.env.CLOUDINARY_FOLDER ? `${process.env.CLOUDINARY_FOLDER}/` : 'dopeshope/products/';
const KEEP = new Set(['dopeshope/products/zf05vgthxmeejvedq03w']); // black Essential Crew-Neck T-Shirt
const REALLY_DELETE = process.argv.includes('--delete');

if (!process.env.CLOUDINARY_URL) {
  console.error('Set CLOUDINARY_URL first (see the comment at the top of this file).');
  process.exit(1);
}
cloudinary.config({ secure: true });

(async () => {
  const ids = [];
  let cursor;
  do {
    const page = await cloudinary.api.resources({ type: 'upload', resource_type: 'image', prefix: PREFIX, max_results: 500, next_cursor: cursor });
    for (const r of page.resources) ids.push(r.public_id);
    cursor = page.next_cursor;
  } while (cursor);

  const doomed = ids.filter((id) => !KEEP.has(id));
  const kept = ids.filter((id) => KEEP.has(id));
  console.log(`Folder "${PREFIX}": ${ids.length} images found, ${kept.length} kept, ${doomed.length} to delete.`);
  if (kept.length !== KEEP.size) console.warn('Warning: not every KEEP image was found in this folder. Check the ids before deleting.');
  if (!REALLY_DELETE) {
    console.log('Dry run only. Nothing was deleted. Add --delete to delete these images.');
    return;
  }
  let done = 0;
  for (let i = 0; i < doomed.length; i += 100) {
    const batch = doomed.slice(i, i + 100);
    await cloudinary.api.delete_resources(batch, { resource_type: 'image', type: 'upload', invalidate: true });
    done += batch.length;
    console.log(`Deleted ${done}/${doomed.length}`);
  }
  console.log('Done.');
})().catch((e) => {
  console.error('Failed:', e.error?.message || e.message || e);
  process.exit(1);
});
