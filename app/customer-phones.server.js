// Phone numbers for customers who have no email, so the merchant can tell
// them apart. Fetched in a request of their own: Shopify approves the phone
// field separately from name and email, and if it refuses, only the phone
// numbers are missing. Search and the code editor keep working.

/**
 * @param {{ graphql: Function }} admin
 * @param {{ id: string, email: string | null }[]} customers
 * @returns {Promise<object[]>} the same customers, each with `phone` (or null)
 */
export async function addPhones(admin, customers) {
  const withPhone = customers.map((customer) => ({ ...customer, phone: null }));
  const ids = withPhone.filter((c) => !c.email).map((c) => c.id);
  if (ids.length === 0) return withPhone;

  try {
    const response = await admin.graphql(
      `#graphql
        query CustomerPhones($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Customer {
              id
              defaultPhoneNumber {
                phoneNumber
              }
            }
          }
        }`,
      { variables: { ids } },
    );
    const { data } = await response.json();
    const phones = new Map(
      (data?.nodes ?? [])
        .filter((node) => node?.id)
        .map((node) => [node.id, node.defaultPhoneNumber?.phoneNumber ?? null]),
    );
    return withPhone.map((c) => ({ ...c, phone: phones.get(c.id) ?? null }));
  } catch (error) {
    console.error("Customer phone lookup failed", error);
    return withPhone;
  }
}
