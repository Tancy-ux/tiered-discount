// "Applies to" limits shared by the admin pages (server and browser).

/** Most products one code can be limited to. For more, use a collection. */
export const MAX_PRODUCTS = 50;

/**
 * Most collections one code can be limited to. Kept small because these IDs
 * go into the Function's input query; a collection can hold any number of
 * products, so this is plenty.
 */
export const MAX_COLLECTIONS = 25;

/** Why the picked items can't be saved, or null when they can. */
export function appliesToLimitProblem(productCount, collectionCount) {
  if (productCount > MAX_PRODUCTS) {
    return `You can pick up to ${MAX_PRODUCTS} products. For more, put them in a collection and pick that instead.`;
  }
  if (collectionCount > MAX_COLLECTIONS) {
    return `You can pick up to ${MAX_COLLECTIONS} collections.`;
  }
  return null;
}
