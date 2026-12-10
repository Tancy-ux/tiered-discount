// The ready-to-send message for a customer-specific code, shared by the
// Create code page (live preview) and the code page (saved code).
import { describeTiers } from "./tiers";
import { END_OF_DAY } from "./dates";

/** "2026-12-31" → "31 Dec 2026" */
function readableDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** ", 18:30" for an end time before the end of the day, else "". */
function endTimeText(endTime) {
  return endTime && endTime !== END_OF_DAY ? `, ${endTime}` : "";
}

/**
 * First word of a customer's display name, or "" when there's no real name.
 * Customers saved without a name have their email or phone number as display
 * name, e.g. "jane@example.com" or "+91 98765 43210".
 * @param {string | null | undefined} displayName
 */
export function firstNameOf(displayName) {
  const name = (displayName ?? "").trim();
  const first = name.split(/\s+/)[0] ?? "";
  // A first word with no letters ("+1", "98765") is part of a phone number.
  if (name.includes("@") || !/\p{L}/u.test(first)) return "";
  return first;
}

/**
 * @param {{ customer: {displayName?: string} | null, code: string,
 *   customTiers: object[] | null, defaultTiers: object[], currencyCode: string,
 *   endsAt: string, endTime?: string, storeUrl: string, limited?: boolean }}
 *   details
 * @returns {string[] | null} paragraphs; null for codes open to anyone
 */
export function buildCustomerMessage(details) {
  if (!details.customer) return null;
  const firstName = firstNameOf(details.customer.displayName);
  const tiers = details.customTiers ?? details.defaultTiers;
  const where = details.storeUrl
    ? `at ${details.storeUrl.replace(/^https?:\/\//, "")}`
    : "on our store";
  return [
    `Hi${firstName ? ` ${firstName}` : ""}, here's your personal discount code: ${details.code}`,
    `Your discount${details.limited ? " (on selected items only)" : ""}: ${describeTiers(tiers, details.currencyCode)}.${
      details.endsAt
        ? ` Valid until ${readableDate(details.endsAt)}${endTimeText(details.endTime)}.`
        : ""
    }`,
    `Log in to your account ${where} before you check out. The code only works when you're logged in.`,
  ];
}
