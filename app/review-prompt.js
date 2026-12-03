/**
 * Ask Shopify to show its "rate this app" box after a merchant creates codes.
 * Shopify decides whether it actually appears (not right after install, not
 * if they already reviewed, at most a few times a year), so calling it after
 * every successful create is fine. Never lets a failure reach the merchant.
 */
export function askForReview(shopify) {
  try {
    shopify.reviews?.request()?.catch(() => {});
  } catch {
    // Older App Bridge or the mobile app: no review box, nothing to do.
  }
}
