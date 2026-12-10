import { authenticate } from "../shopify.server";
import { addPhones } from "../customer-phones.server";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  const url = new URL(request.url);
  const term = phoneSearchTerm(url.searchParams.get("q")?.trim() ?? "");

  if (term.length < 2) {
    return { customers: [] };
  }

  // A failed search (e.g. Shopify refusing customer data) must only affect
  // the search box, never take the whole page down.
  try {
    return await searchCustomers(admin, term);
  } catch (error) {
    console.error("Customer search failed", error);
    return { customers: [], error: true };
  }
};

// Shopify stores phone numbers without spaces ("+919876543210"), and search
// treats each space-separated part as its own word. So a typed number such
// as "+91 98765-43210" is searched without its spaces and punctuation.
function phoneSearchTerm(term) {
  const looksLikePhone =
    /^\+?[\d\s().-]+$/.test(term) && term.replace(/\D/g, "").length >= 6;
  if (!looksLikePhone) return term;
  return `${term.startsWith("+") ? "+" : ""}${term.replace(/\D/g, "")}`;
}

async function searchCustomers(admin, term) {
  const response = await admin.graphql(
    `#graphql
      query SearchCustomers($query: String!) {
        customers(first: 10, query: $query) {
          nodes {
            id
            displayName
            defaultEmailAddress {
              emailAddress
            }
          }
        }
      }`,
    { variables: { query: term } },
  );
  const { data } = await response.json();
  if (!data?.customers) return { customers: [], error: true };

  return {
    customers: await addPhones(
      admin,
      data.customers.nodes.map((customer) => ({
        id: customer.id,
        displayName: customer.displayName,
        email: customer.defaultEmailAddress?.emailAddress ?? null,
      })),
    ),
  };
}
