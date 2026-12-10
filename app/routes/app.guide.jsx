import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { SupportSection } from "../components/SupportSection";
import { loadShop } from "../shop.server";
import { formatMoney, tiersForSubmit } from "../tiers";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  // The store's tiers and currency only make the example its own; the guide
  // still works with sample tiers if they can't be loaded.
  try {
    const { currencyCode, defaultTiers } = await loadShop(admin);
    const tiers = tiersForSubmit(defaultTiers ?? []).sort(
      (a, b) => a.minSubtotal - b.minSubtotal,
    );
    return {
      currencyCode: currencyCode ?? null,
      tiers: tiers.length > 0 ? tiers : null,
    };
  } catch (error) {
    // A thrown Response (e.g. an expired session) must reach Shopify's
    // re-authorization flow, not be swallowed here.
    if (error instanceof Response) throw error;
    console.error("Guide couldn't load the store's tiers", error);
    return { currencyCode: null, tiers: null };
  }
};

// Shown when the store's own tiers can't be loaded.
const SAMPLE_TIERS = [
  { minSubtotal: 0, percentage: 5 },
  { minSubtotal: 2000, percentage: 7.5 },
  { minSubtotal: 5000, percentage: 10 },
];

// eslint-disable-next-line react/prop-types
function Steps({ items }) {
  return (
    <s-ordered-list>
      {/* eslint-disable-next-line react/prop-types */}
      {items.map((item) => (
        <s-list-item key={item}>{item}</s-list-item>
      ))}
    </s-ordered-list>
  );
}

// Step-by-step guide for new merchants, opened from the app menu and the
// How to use buttons on Home and Settings.
export default function Guide() {
  const { currencyCode, tiers } = useLoaderData();
  const money = (amount) =>
    currencyCode
      ? formatMoney(amount, currencyCode)
      : amount.toLocaleString("en-US");
  // Example cart: a little above the highest tier, so it reaches that tier.
  const exampleTiers = tiers ?? SAMPLE_TIERS;
  const top = exampleTiers[exampleTiers.length - 1];
  const exampleCart =
    top.minSubtotal > 0 ? Math.round(top.minSubtotal * 1.2) : 1000;
  const exampleText = `${tiers ? "With your default tiers" : "For example, with these tiers"}, a cart of ${money(exampleCart)} gets ${top.percentage}% off, because the highest tier it reaches is "${money(top.minSubtotal)} and up":`;

  return (
    <s-page heading="How to use">
      <s-link slot="breadcrumb-actions" href="/app">
        Home
      </s-link>

      <s-section heading="How it works">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            Each discount code gives a percentage off the order, based on the
            cart subtotal at checkout (the cart total before shipping and
            taxes). The bigger the cart, the bigger the discount. You set the
            amounts and percentages as tiers.
          </s-paragraph>
          <s-paragraph>{exampleText}</s-paragraph>
          <s-unordered-list>
            {exampleTiers.map((tier) => (
              <s-list-item key={tier.minSubtotal}>
                {`${money(tier.minSubtotal)} and up: ${tier.percentage}% off`}
              </s-list-item>
            ))}
          </s-unordered-list>
          <s-text color="subdued">
            You can add as many tiers as you need. Amounts are in your store
            currency.
          </s-text>
        </s-stack>
      </s-section>

      <s-section heading="1. Set your default tiers">
        <s-stack direction="block" gap="base">
          <Steps
            items={[
              "Open Settings.",
              "Under Default tiers, enter each Cart subtotal from amount and its Discount percentage. Use Add tier for more rows.",
              "Press Save. Every code that doesn't have its own tiers uses these, and changes apply at checkout straight away.",
            ]}
          />
          <s-stack direction="inline">
            <s-button href="/app/settings">Open Settings</s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="2. Create a discount code">
        <s-stack direction="block" gap="base">
          <Steps
            items={[
              "On Home or Discount codes, press Create code.",
              "Optional: search for a Customer by name, email or full phone number (with country code) to make the code theirs only. Leave it empty so anyone with the code can use it.",
              "Type the Discount code your customers will enter, for example SUMMER25. If you picked a customer, a code is suggested from their first name when they have one, and you can change it.",
              "Optional: turn on Use custom tiers for this code to give it its own tiers instead of the defaults.",
              "Under Applies to, keep Entire order, or choose Specific products and collections.",
              "Set the Active dates. Leave the end date empty for a code that doesn't expire.",
              "Optional: under More settings, limit Total uses, allow One use per customer, choose what it Combines with, and add Notes.",
              "Press Create code.",
            ]}
          />
          <s-text color="subdued">
            For a customer-only code, the Send to customer box gives you a
            ready-made message to copy into email, SMS or WhatsApp.
          </s-text>
        </s-stack>
      </s-section>

      <s-section heading="3. Create many codes at once">
        <Steps
          items={[
            "Open Bulk create.",
            "Enter one code per line.",
            "Choose the tiers, products, dates and settings. They apply to every code in the list.",
            "Press the create button at the top. It shows how many codes will be made.",
          ]}
        />
      </s-section>

      <s-section heading="4. Test it at checkout">
        <Steps
          items={[
            "Open your online store. For a customer-only code, log in as that customer first.",
            "Add products to the cart so the subtotal reaches a tier.",
            "At checkout, enter the code and check the discount matches the tier.",
          ]}
        />
      </s-section>

      <s-section heading="5. Manage your codes">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            Open Discount codes to search and filter your codes. Click a code to
            change it, pause it, resume it or delete it. A paused code stops
            working at checkout until you resume it.
          </s-paragraph>
          <s-stack direction="inline">
            <s-button href="/app/discounts">Open Discount codes</s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="Good to know">
        <s-unordered-list>
          <s-list-item>
            A cart gets one tier only: the highest one its subtotal reaches.
          </s-list-item>
          <s-list-item>
            Customer-only codes work only when that customer is logged in at
            checkout.
          </s-list-item>
          <s-list-item>
            When a code applies to specific products or collections, only those
            items count towards the tier and only they get the discount.
          </s-list-item>
          <s-list-item>
            Buyers paying in another currency are converted to your store
            currency, so everyone reaches the same tier.
          </s-list-item>
        </s-unordered-list>
      </s-section>

      <SupportSection />
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
