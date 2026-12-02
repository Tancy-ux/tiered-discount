// Discount metafields the discount Function reads (namespace tiered_discount):
//
//  - customer_id: for customer-specific codes, the allowed customers' GIDs,
//    comma-separated. The Function only applies the discount when one of them
//    is signed in. (The discount's own customer eligibility alone wasn't
//    enough: Shopify review saw it apply when logged out.)
//  - tiers: optional tiers for this one code ({"tiers":[...]}, same shape as
//    the shop config). Codes without it use the shop's default tiers.
//  - products / collections: optional "applies to" limits ({"productIds":[...]}
//    and {"collectionIds":[...]}). When either is set, only matching cart
//    lines count toward the tier and get the discount. The collections one is
//    also the Function's input query variables (see shopify.extension.toml).
//    A limited code may have one of them as an empty list; going back to the
//    whole order deletes both together.
import { appliesToLimitProblem } from "./applies-to";

export const NAMESPACE = "tiered_discount";
const LOCK_KEY = "customer_id";
const TIERS_KEY = "tiers";
const PRODUCTS_KEY = "products";
const COLLECTIONS_KEY = "collections";

/** Metafield input for discountCodeAppCreate when a code has a customer. */
export function customerLockMetafields(customerId) {
  return customerId
    ? [{ namespace: NAMESPACE, key: LOCK_KEY, type: "single_line_text_field", value: customerId }]
    : [];
}

/** Metafield input for discountCodeAppCreate when new codes get custom tiers. */
export function codeTiersMetafields(tiers) {
  return tiers
    ? [{ namespace: NAMESPACE, key: TIERS_KEY, type: "json", value: JSON.stringify({ tiers }) }]
    : [];
}

async function setDiscountMetafield(admin, discountNodeId, key, type, value) {
  const response = await admin.graphql(
    `#graphql
      mutation SetDiscountMetafield($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors { message }
        }
      }`,
    {
      variables: {
        metafields: [{ ownerId: discountNodeId, namespace: NAMESPACE, key, type, value }],
      },
    },
  );
  const { data } = await response.json();
  return (data?.metafieldsSet?.userErrors ?? []).map((e) => e.message);
}

async function deleteDiscountMetafield(admin, discountNodeId, key) {
  const response = await admin.graphql(
    `#graphql
      mutation DeleteDiscountMetafield($metafields: [MetafieldIdentifierInput!]!) {
        metafieldsDelete(metafields: $metafields) {
          userErrors { message }
        }
      }`,
    { variables: { metafields: [{ ownerId: discountNodeId, namespace: NAMESPACE, key }] } },
  );
  const { data } = await response.json();
  return (data?.metafieldsDelete?.userErrors ?? []).map((e) => e.message);
}

/**
 * Sets the lock to the given customer GIDs, or clears it when there are none.
 * @param {string | string[]} customerIds
 * @returns {Promise<string[]>} error messages, empty on success
 */
export function setCustomerLock(admin, discountNodeId, customerIds) {
  const ids = (Array.isArray(customerIds) ? customerIds : [customerIds]).filter(Boolean);
  return ids.length > 0
    ? setDiscountMetafield(admin, discountNodeId, LOCK_KEY, "single_line_text_field", ids.join(","))
    : deleteDiscountMetafield(admin, discountNodeId, LOCK_KEY);
}

/** Gives one code its own tiers. */
export function setCodeTiers(admin, discountNodeId, tiers) {
  return setDiscountMetafield(admin, discountNodeId, TIERS_KEY, "json", JSON.stringify({ tiers }));
}

/**
 * Saves a code's notes; empty notes delete them (Shopify refuses a blank
 * metafield value).
 * @returns {Promise<string[]>} error messages, empty on success
 */
export function setCodeNotes(admin, discountNodeId, notes) {
  return notes.trim()
    ? setDiscountMetafield(admin, discountNodeId, "notes", "multi_line_text_field", notes)
    : deleteDiscountMetafield(admin, discountNodeId, "notes");
}

/** Puts one code back on the shop's default tiers. */
export function clearCodeTiers(admin, discountNodeId) {
  return deleteDiscountMetafield(admin, discountNodeId, TIERS_KEY);
}

/**
 * Checks tiers sent from the form.
 * @returns {{ tiers?: {minSubtotal:number, percentage:number}[], error?: string }}
 */
export function cleanTiers(raw) {
  let list;
  try {
    list = JSON.parse(raw ?? "[]");
  } catch {
    return { error: "Couldn't read the tier values." };
  }
  if (!Array.isArray(list) || list.length === 0) {
    return { error: "Add at least one tier." };
  }
  const tiers = list.map((t) => ({
    minSubtotal: Number(t?.minSubtotal),
    percentage: Number(t?.percentage),
  }));
  if (tiers.some((t) => !Number.isFinite(t.minSubtotal) || t.minSubtotal < 0)) {
    return { error: "Each cart subtotal must be 0 or more." };
  }
  if (tiers.some((t) => !Number.isFinite(t.percentage) || t.percentage < 0 || t.percentage > 100)) {
    return { error: "Each discount must be between 0 and 100%." };
  }
  tiers.sort((a, b) => a.minSubtotal - b.minSubtotal);
  if (tiers.some((t, i) => i > 0 && t.minSubtotal === tiers[i - 1].minSubtotal)) {
    return { error: "Two tiers have the same cart subtotal. Give each tier a different amount." };
  }
  return { tiers };
}

/**
 * Checks the "applies to" choice sent from the form.
 * @returns {{ productIds: string[], collectionIds: string[], error?: string }}
 *   both empty = the whole order
 */
export function cleanAppliesTo(formData) {
  const none = { productIds: [], collectionIds: [] };
  if (formData.get("appliesTo") !== "specific") return none;
  const read = (field, prefix) => {
    try {
      const list = JSON.parse(formData.get(field)?.toString() || "[]");
      return Array.isArray(list)
        ? [...new Set(list.filter((id) => typeof id === "string" && id.startsWith(prefix)))]
        : null;
    } catch {
      return null;
    }
  };
  const productIds = read("productIds", "gid://shopify/Product/");
  const collectionIds = read("collectionIds", "gid://shopify/Collection/");
  if (!productIds || !collectionIds) {
    return { ...none, error: "Couldn't read the products and collections." };
  }
  if (productIds.length === 0 && collectionIds.length === 0) {
    return { ...none, error: "Pick at least one product or collection, or choose Entire order." };
  }
  const limitProblem = appliesToLimitProblem(productIds.length, collectionIds.length);
  if (limitProblem) return { ...none, error: limitProblem };
  return { productIds, collectionIds };
}

/** Metafield input for discountCodeAppCreate when a code is limited. */
export function appliesToMetafields({ productIds, collectionIds }) {
  return [
    ...(productIds.length > 0
      ? [{ namespace: NAMESPACE, key: PRODUCTS_KEY, type: "json", value: JSON.stringify({ productIds }) }]
      : []),
    ...(collectionIds.length > 0
      ? [{ namespace: NAMESPACE, key: COLLECTIONS_KEY, type: "json", value: JSON.stringify({ collectionIds }) }]
      : []),
  ];
}

/**
 * Saves a code's limits in one write, so a failure never leaves half of them
 * changed. A limited code saves both keys (one may be an empty list); going
 * back to the whole order deletes both together.
 * @returns {Promise<string[]>} error messages, empty on success
 */
export async function setAppliesTo(admin, discountNodeId, { productIds, collectionIds }) {
  if (productIds.length === 0 && collectionIds.length === 0) {
    const response = await admin.graphql(
      `#graphql
        mutation ClearAppliesTo($metafields: [MetafieldIdentifierInput!]!) {
          metafieldsDelete(metafields: $metafields) {
            userErrors { message }
          }
        }`,
      {
        variables: {
          metafields: [PRODUCTS_KEY, COLLECTIONS_KEY].map((key) => ({
            ownerId: discountNodeId,
            namespace: NAMESPACE,
            key,
          })),
        },
      },
    );
    const { data } = await response.json();
    return (data?.metafieldsDelete?.userErrors ?? []).map((e) => e.message);
  }
  const response = await admin.graphql(
    `#graphql
      mutation SetAppliesTo($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors { message }
        }
      }`,
    {
      variables: {
        metafields: [
          { key: PRODUCTS_KEY, value: JSON.stringify({ productIds }) },
          { key: COLLECTIONS_KEY, value: JSON.stringify({ collectionIds }) },
        ].map((m) => ({ ...m, ownerId: discountNodeId, namespace: NAMESPACE, type: "json" })),
      },
    },
  );
  const { data } = await response.json();
  return (data?.metafieldsSet?.userErrors ?? []).map((e) => e.message);
}

const GID_PREFIX = {
  productIds: "gid://shopify/Product/",
  collectionIds: "gid://shopify/Collection/",
};

/** Reads one saved list ({"productIds":[...]}); [] when missing or unreadable. */
function readIdList(value, key) {
  if (!value) return [];
  try {
    const list = JSON.parse(value)?.[key];
    return Array.isArray(list)
      ? [...new Set(list.filter((id) => typeof id === "string" && id.startsWith(GID_PREFIX[key])))]
      : [];
  } catch {
    return [];
  }
}

/**
 * A code's saved limits with names, for its page. Items deleted from the
 * store since stay listed (marked deleted) so the merchant sees them and the
 * code can still be saved; they never match anything at checkout.
 * @returns {Promise<{ products: {id:string,title:string,deleted?:boolean}[],
 *   collections: {id:string,title:string,deleted?:boolean}[] }>}
 */
export async function loadAppliesTo(admin, productsValue, collectionsValue) {
  const productIds = readIdList(productsValue, "productIds");
  const collectionIds = readIdList(collectionsValue, "collectionIds");
  if (productIds.length === 0 && collectionIds.length === 0) {
    return { products: [], collections: [] };
  }
  const titles = new Map();
  let namesLoaded = false;
  try {
    const response = await admin.graphql(
      `#graphql
        query AppliesToNames($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Product { id title }
            ... on Collection { id title }
          }
        }`,
      { variables: { ids: [...productIds, ...collectionIds] } },
    );
    const { data, errors } = await response.json();
    for (const node of data?.nodes ?? []) {
      if (node?.id) titles.set(node.id, node.title);
    }
    // Any error (e.g. read_products not approved yet) means a missing item
    // may still exist, so it must not be called deleted.
    namesLoaded = Array.isArray(data?.nodes) && !(errors?.length > 0);
  } catch {
    // Names couldn't be loaded: still show the page rather than failing.
  }
  const named = (ids, kind) =>
    ids.map((id) => {
      if (titles.has(id)) return { id, title: titles.get(id) };
      // Only call it deleted when Shopify said so, not when the lookup failed.
      return namesLoaded
        ? { id, title: `Deleted ${kind.toLowerCase()}`, deleted: true }
        : { id, title: `${kind} (name couldn't load)` };
    });
  return {
    products: named(productIds, "Product"),
    collections: named(collectionIds, "Collection"),
  };
}

/** Ends a code now. Returns true when Shopify accepted it. */
async function expireCode(admin, discountNodeId) {
  const legacyId = discountNodeId.split("/").pop();
  const response = await admin.graphql(
    `#graphql
      mutation ExpireCode($id: ID!, $discount: DiscountCodeAppInput!) {
        discountCodeAppUpdate(id: $id, codeAppDiscount: $discount) {
          userErrors { message }
        }
      }`,
    {
      variables: {
        id: `gid://shopify/DiscountCodeApp/${legacyId}`,
        discount: { endsAt: new Date().toISOString() },
      },
    },
  );
  const { data } = await response.json();
  return Boolean(data?.discountCodeAppUpdate) &&
    (data.discountCodeAppUpdate.userErrors ?? []).length === 0;
}

/**
 * Privacy (customers/redact): takes one customer's ID out of every code lock
 * on the store. A code that was only for that customer is expired first (it
 * has no one left to use it, and dropping its lock must never turn a private
 * code into one anyone can use), then its lock is removed.
 * @returns {Promise<number>} how many codes were changed
 */
export async function removeCustomerFromLocks(admin, customerGid) {
  let changed = 0;
  let after = null;
  for (let page = 0; page < 10; page++) {
    const response = await admin.graphql(
      `#graphql
        query LocksForRedact($after: String) {
          discountNodes(first: 100, after: $after, query: "method:code type:app") {
            pageInfo { hasNextPage endCursor }
            nodes {
              id
              lock: metafield(namespace: "tiered_discount", key: "customer_id") { value }
            }
          }
        }`,
      { variables: { after } },
    );
    const { data } = await response.json();
    const conn = data?.discountNodes;
    if (!conn) break;

    for (const node of conn.nodes) {
      const ids = (node.lock?.value ?? "").split(",").map((id) => id.trim()).filter(Boolean);
      if (!ids.includes(customerGid)) continue;
      const remaining = ids.filter((id) => id !== customerGid);
      if (remaining.length === 0) {
        const expired = await expireCode(admin, node.id);
        // Keep the lock (still unmatchable once the customer is gone) if the
        // code couldn't be expired, rather than opening it to everyone.
        if (!expired) continue;
      }
      await setCustomerLock(admin, node.id, remaining);
      changed++;
    }

    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }
  return changed;
}

// metafieldsSet takes at most 25 metafields per call.
const BATCH = 25;

/**
 * Gives every code made by THIS app a lock matching the code's customer
 * eligibility, so codes created before the lock existed are protected too.
 * Never removes a lock. Other apps' discounts on the store are never touched.
 * Only writes what differs, in batches, so after the first run it's a single read.
 */
export async function syncCustomerLocks(admin) {
  const toSet = [];
  let appId = null;
  let after = null;

  for (let page = 0; page < 10; page++) {
    const response = await admin.graphql(
      `#graphql
        query CodesForLockSync($after: String) {
          currentAppInstallation { app { id } }
          discountNodes(first: 100, after: $after, query: "method:code type:app") {
            pageInfo { hasNextPage endCursor }
            nodes {
              id
              lock: metafield(namespace: "tiered_discount", key: "customer_id") { value }
              discount {
                __typename
                ... on DiscountCodeApp {
                  appDiscountType { app { id } }
                  context {
                    ... on DiscountCustomers { customers { id } }
                  }
                }
              }
            }
          }
        }`,
      { variables: { after } },
    );
    const { data } = await response.json();
    const conn = data?.discountNodes;
    appId = appId ?? data?.currentAppInstallation?.app?.id;
    if (!conn || !appId) return;

    for (const node of conn.nodes) {
      const discount = node.discount;
      if (discount?.__typename !== "DiscountCodeApp") continue;
      if (discount.appDiscountType?.app?.id !== appId) continue;
      const ids = (discount.context?.customers ?? []).map((c) => c.id);
      const wanted = ids.join(",");
      const current = node.lock?.value ?? "";
      // Only add or update locks, never clear one: a merchant removing the
      // customer clears it directly from the code page, while a code whose
      // customer list was emptied some other way (e.g. the customer was
      // deleted) must not silently become usable by anyone.
      if (!wanted || wanted === current) continue;
      toSet.push({
        ownerId: node.id,
        namespace: NAMESPACE,
        key: LOCK_KEY,
        type: "single_line_text_field",
        value: wanted,
      });
    }

    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }

  for (let i = 0; i < toSet.length; i += BATCH) {
    await admin.graphql(
      `#graphql
        mutation SyncLocksSet($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) { userErrors { message } }
        }`,
      { variables: { metafields: toSet.slice(i, i + BATCH) } },
    );
  }
}
