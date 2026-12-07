# Tiered Order Discount

A Shopify app that applies a tiered percentage discount to the order
subtotal, triggered by a discount code. By default a code covers the whole
order; it can instead be limited to specific products and collections. Built
on a Shopify Function (Order discount class), with a custom admin UI for
creating and managing codes — no manual price rule setup per order size.

## How it works

- The discount logic runs as a [Shopify Function](https://shopify.dev/docs/api/functions)
  (`extensions/tier-order-dicount`), targeting `cart.lines.discounts.generate.run`.
  It reads the cart subtotal and applies the matching tier's percentage off
  the whole order.
- **Default tiers** (subtotal thresholds and percentages) are stored in a
  shop-level metafield (`tiered_discount.config`) and are edited on the app's
  **Settings** page — changing them doesn't require a redeploy. Every code
  uses them unless it has its own tiers. The home page shows the current
  default tiers.
- **Custom tiers per code:** on a code's page, tick "Use custom tiers for this
  code" to give that one code different tiers. They're stored on the discount
  itself (`tiered_discount.tiers`). Other codes, and later changes to the
  default tiers, don't affect it. Untick and save to return it to the defaults.
  The code page has one **Save changes** button that saves the code's details
  and its tiers together.
- **Applies to (products and collections):** Create code, Bulk create and a
  code's page have an **Applies to** section: **Entire order** (the default,
  and what every older code uses) or **Specific products and collections**,
  picked with Shopify's resource picker (`AppliesToSection.jsx`). A limited
  code only looks at cart lines whose product was picked or is in any picked
  collection: their subtotal picks the tier, and only they get the discount
  (other lines go in the order target's `excludedCartLineIds`). A product in
  several picked collections counts once. Checkout shows "X% off selected
  items". Up to 50 products and 25 collections per code (`app/applies-to.js`);
  a collection can hold any number of products, and the page says to use one
  for more than 50. Deleted items stay listed as "Deleted product/collection"
  and never match. On a code's page the choice is only sent, checked and saved
  when it changed, so other edits are never blocked by it.
- **Large discounts need a confirmation:** saving any tier above 30% off
  (Settings, a code's custom tiers, the create page or bulk create) opens a
  confirmation first, to catch typos like 50 instead of 5. Deleting a code
  asks too. Both use Shopify's modal component, not the browser's confirm().
- **Tier checks:** a discount must be 0–100%, and no two tiers can use the
  same cart subtotal (the field shows an error and saving is blocked; the
  duplicate error goes on the row being edited). A tier that gives a bigger
  cart a smaller discount than a smaller cart gets shows a warning but can
  still be saved. Column headings sit in their own row, so fields stay lined
  up when an error appears.
- **Code names:** trimmed and saved in capitals; only letters, numbers, `-`
  and `_`. A code already used by any discount in the store (this app,
  another app or Shopify admin, ignoring case) is flagged while typing
  (`/app/code-check`, using Shopify's `codeDiscountNodeByCode`) and refused
  on save. Applies to Create code, Bulk create and renaming a code.
- **Unsaved changes:** the code page, the create page and Settings use
  Shopify's save bar, which appears as soon as something changes and offers
  Save and Discard. While it's showing, the admin asks before leaving the
  page. On Settings it only counts real edits.
- **Currency:** tier amounts are in the store's currency, shown next to each
  amount field. A buyer checking out in another currency is converted back
  with Shopify's `presentmentCurrencyRate` before a tier is picked, so a
  ₹50,000 tier is reached by the same cart value in USD, EUR, etc.
- **Start and end dates with times.** Each date has a 24-hour time dropdown in
  30-minute steps (the end also offers 23:59, which lasts until 23:59:59).
  Defaults are 00:00 and 23:59, so the whole of each day. Times use the time
  zone set in the store's Shopify settings. A code must have a start date, and
  its end must be after its start. Shopify itself keeps a code Scheduled (not
  usable) until its start and stops it at its end. A code's page shows saved
  times rounded down to the 30-minute step (pause and resume save the exact
  click time); the exact time is only replaced when that start or end is
  changed. Saving other details on a code never moves its existing dates.
- **Combining with other discounts:** each code can be allowed to combine with
  product discounts, other order discounts and shipping discounts (code page
  and bulk create). New codes combine with shipping discounts only. Shopify
  only stacks two discounts when both allow it.
- **Pause and resume:** a code's page has **Pause code**, which ends the code
  now but keeps it (Shopify's `discountCodeDeactivate`), and **Resume code**,
  which makes it usable again with no end date (`discountCodeActivate`). The
  button is disabled while the page has unsaved changes. Status shows as
  Active, Scheduled, or Paused or ended.
- **Codes list:** search by code, filter by status (Active, Scheduled,
  Paused or ended), and page through all codes 25 at a time with
  Previous/Next. Each row shows how many times the code was used (and the
  limit, if set). Each code has a copy button.
- **Results on each code:** a code's page shows how many times it was used
  (Shopify's `asyncUsageCount`, which can take a few minutes to update).
  Sales and who used a code aren't shown: Shopify leaves `totalSales` empty
  for app-made discounts, and reading the orders themselves would need the
  `read_orders` permission, which the app doesn't ask for.
- **Loading:** Shopify's loading bar shows at the top of the admin while the
  app moves between pages.
- **Copy buttons** (code, codes list, customer message) work inside the
  Shopify admin frame, where the browser's clipboard API is often blocked:
  they copy through a hidden text box first (`app/clipboard.js`).
- **Suggested codes:** picking a customer on the Create code page suggests a code
  from the store's name and the customer's first name, e.g. "Ware
  Innovations" + "Priya Shah" → `WARE-PRIYA`.
- **Bulk create:** one code per line. Blank lines are skipped, repeats are
  counted once (ignoring case), and invalid lines and codes already in the
  store are listed with the reason and left out, so "X codes ready" is exact
  (up to 100 per batch). The batch shares custom or default tiers, applies
  to (entire order or the same products and collections), start/end dates,
  total uses, one use per customer, combinations and notes.
- **Create code page** (`/app/discounts/:functionId/new`, also opened by
  Shopify's Discounts > Create discount): everything is set in one step:
  customer (optional; leave empty for anyone with the code), code, custom or
  default tiers, start/end dates, total uses, one use per customer,
  combinations and notes. Total uses must be a whole number of 1 or more, or
  empty for unlimited.
- **Home page:** Create code and Bulk create buttons, then:
  - a **Get started** guide (save your default tiers → create your first
    code → test it at checkout, with a progress bar). The first step is done
    once tiers are saved in Settings; it says to press Save even when keeping
    the built-in tiers. Steps tick themselves off
    from the store's data; "Test it at checkout" is marked by the merchant.
    **Hide guide** removes it for good. Progress is stored in the shop
    metafield `tiered_discount.onboarding`.
  - **At a glance:** active codes, times used and customer-only codes, added up
    over the newest 100 app codes ("+" when there are more).
  - **Your default tiers** as a short list, with **Check a cart amount**: type
    an amount to see which tier it reaches, what it saves and how much more
    reaches the next tier. Empty shows nothing; a negative amount shows an
    error.
  - **Recent codes:** the newest four, with who they're for and their status.
- **Code page layout:** one field per line (code, then customer; start date,
  then end date) with the status badge next to the code name. A chosen
  customer shows a **Logged-in only** badge and a line saying only they can
  use the code. The Summary lists who it's for and times used.
- **More settings:** on the create page and a code's page, total uses, one
  use per customer, combinations and notes sit together in one open section.
- **Send to customer:** last on a customer-specific code's page, folded away
  behind **Show message**. It's a ready-to-send message for the merchant to
  paste into email, SMS or WhatsApp (the app sends nothing itself) with the
  code, its tiers, its end date (if any) and a reminder to log in before
  checkout, plus a Copy message button. It's built from the saved code, so it
  never describes unsaved edits.
- **Look:** tier rows show column labels once, amounts carry the currency, and
  read-only tiers show as a short list ("₹50,000 and up → 7.5% off"). Colour
  is kept to meaning: status badges are green (Active), yellow (Scheduled) or
  grey (Paused or ended) with an icon, tier discounts show as grey pills, and
  the Custom tiers badge uses Shopify's accent purple. Notes that used
  light-blue info banners are plain grey boxes.
- **Customer-specific codes only work for that customer, signed in.** The app
  stores the allowed customer IDs on the discount (`tiered_discount.customer_id`)
  and the Function gives no discount unless one of them is logged in to their
  store account. Logged-out shoppers and other customers get nothing, even with
  the code. Codes made before this existed get the lock automatically the next
  time the merchant opens the app's home page.
- The app only lists, counts and edits its own codes. Discounts made by other
  apps on the same store are never shown or changed: every save, pause,
  resume and delete first checks that the code was made by this app.

### Which tiers apply

For each checkout, the Function picks the first of these that's valid:

1. The code's own tiers (`tiered_discount.tiers` on the discount)
2. The shop's default tiers (`tiered_discount.config` on the shop)
3. Built-in defaults: 5% below 50,000 · 7.5% from 50,000 · 10% from 3,00,000

It then compares the cart subtotal, converted to the store currency, with
those tiers and uses the highest one reached. For a code limited to products
or collections, that subtotal is only the matching lines' subtotal; if no
line matches, there's no discount.

A tier list that's missing, empty or broken is skipped, and any single tier
with a discount above 100% is ignored, so a bad value never breaks checkout.

### Metafields (namespace `tiered_discount`)

| Owner    | Key           | Type                     | Meaning                                           |
| -------- | ------------- | ------------------------ | ------------------------------------------------- |
| Shop     | `config`      | json                     | Default tiers: `{"tiers":[{"minSubtotal":0,"percentage":5}, ...]}` |
| Discount | `tiers`       | json                     | This code's own tiers, same shape. Missing = defaults |
| Discount | `customer_id` | single_line_text_field   | Allowed customer GIDs, comma-separated. Missing = anyone |
| Discount | `products`    | json                     | Limit to these products: `{"productIds":["gid://shopify/Product/1", ...]}` |
| Discount | `collections` | json                     | Limit to these collections: `{"collectionIds":[...]}`. Also the Function's input query variables (`[extensions.input.variables]`), used by `inAnyCollection` |
| Discount | `notes`       | multi_line_text_field    | Merchant notes                                    |

`products` and `collections` are written together in one call: a limited code
has both (one may be an empty list), and going back to the whole order deletes
both. Either one being present means the code is limited; an unreadable value
limits it to nothing, never the whole order.
| Shop     | `onboarding`  | json                     | Setup guide: `{"tested":bool,"dismissed":bool}`   |

## Privacy and customer data

- The app's own database (Prisma) only holds Shopify sessions. No customer
  data is stored outside Shopify.
- Customer **name and email** are read live from Shopify when a merchant
  searches for a customer to restrict a code to. They're never saved.
- A customer-specific code saves the customer's **ID** on the discount
  (`tiered_discount.customer_id`), inside the merchant's store. The Function
  compares it with the signed-in buyer's ID at checkout.
- Privacy webhooks:
  - `customers/redact`: removes that customer's ID from every code. A code
    that was only for that customer is ended first, so it can never become
    usable by anyone.
  - `customers/data_request`: acknowledged. The only data is the customer ID
    on codes, already visible to the merchant in their store.
  - `shop/redact`: deletes the shop's sessions.
- The home-page sync only ever adds or updates locks. It never removes one, so
  a code whose customer list empties for any reason other than the merchant
  removing the customer in the app stays locked.
- Because the app reads customer name and email, it needs **level 2 protected
  customer data** access (Name and Email fields) in the Dev Dashboard
  (Settings > Access requests > Protected customer data). The policy page is at
  `/privacy`.

## Before resubmitting to the App Store

- Fix every point in the review feedback first. Since November 2026, each
  rejected resubmission adds a longer cooldown.
- In the Dev Dashboard, check that protected customer data is requested with
  the **Name** and **Email** fields, with reasons, and that the data protection
  details are filled in.
- The app name in `shopify.app.toml` and the App Store listing name must match.
- The app now asks for `read_products` (for the product and collection
  pickers and their names). Existing installs are asked to approve it; be
  ready to explain why it's needed.
- Complete identity verification in the Partner account if it's asked for.
- Record a screencast (English, or with English subtitles) of each test case:
  for a customer-specific code, logged out (no discount), another customer (no
  discount), the right customer (discount); plus custom tiers on one code.

## Known limitations

- **Customer-specific codes need a logged-in customer.** A guest who types the
  code at checkout, even with the right email address, gets no discount. Tell
  those customers to log in to their store account first.
- **One customer per code from the app.** The code page picks a single
  customer. The Function accepts several (comma-separated IDs) if a code was
  given more customers some other way.
- **The home-page counts read the newest 100 app discounts on the store**,
  including other apps' discounts that are then filtered out. The codes list
  pages through everything, but a page can show fewer than 50 codes when
  other apps' discounts were filtered out of it.
- **The customer-lock sync covers up to 1,000 app discounts** and runs when the
  home page opens. Codes beyond that keep Shopify's own customer eligibility
  but aren't locked to a login.
- **Every tier field must be filled in;** a blank amount or discount blocks
  saving. Tiers are sorted by cart subtotal when saved.
- **Bulk create makes codes for anyone.** To restrict a code to a customer,
  use Create code.
- **A broken `collections` metafield written outside the app** (through the
  API) makes the Function fail for that code, because Shopify can't build its
  input query variables. Checkout still works; the code just gives no
  discount. The app only ever saves valid collection IDs.
- **Saving a code's page isn't all-or-nothing.** The code, customer lock,
  tiers, products/collections and notes are separate Shopify calls; if one
  fails, earlier ones stay saved and the page shows the error.

## Updating a live app

Merchants on other stores keep their own default tiers and codes when the app
is updated: codes without `tiered_discount.tiers` behave exactly as before.
The one behaviour change from the customer lock is that customer-specific
codes now require that customer to be logged in.

Behaviour changes in the next release:

- **Currency (needs `npm run deploy`):** buyers paying in a currency other
  than the store's are now converted to the store currency before a tier is
  picked. Before, their subtotal was compared as-is, so they could land in
  the wrong tier. Stores selling only in their own currency see no change.
- **End dates:** codes saved before this release ended at 00:00 UTC on their
  end date. A code whose dates are changed and saved now runs to the end of
  that day in the store's time zone. Codes that aren't re-saved keep their
  old end time.

## Tech stack

- [React Router v7](https://reactrouter.com/) (embedded admin UI)
- [Prisma](https://www.prisma.io/) + PostgreSQL for session storage
- [`@shopify/shopify-app-react-router`](https://shopify.dev/docs/api/shopify-app-react-router) for auth/OAuth
- Hosted on [Render](https://render.com/)

## Local development

1. Install dependencies: `npm install`
2. Set `DATABASE_URL` in `.env` to a Postgres connection string (a free
   [Neon](https://neon.tech) database works well for this)
3. `npm run dev` — this runs the Shopify CLI's dev flow, which handles OAuth,
   tunneling, and installing on a development store

## Deployment

The app is deployed on Render as a Node web service (no Docker), building
from this repo's `main` branch. Required environment variables:

- `DATABASE_URL` — Postgres connection string
- `SHOPIFY_API_KEY` / `SHOPIFY_API_SECRET` — from the Partner Dashboard
- `SCOPES` — must match `access_scopes` in `shopify.app.toml`
- `SHOPIFY_APP_URL` — the app's public URL
- `NODE_ENV=production`

Run `npm run deploy` (`shopify app deploy`) to push app config and extension
changes to Shopify after any change to `shopify.app.toml` or the extension.
A Function deploy goes live on every store that has the app installed at once.
