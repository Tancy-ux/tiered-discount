/* eslint-disable react/prop-types */
// "Applies to": the whole order, or only picked products and collections.
// Shared by the create page and a code's page.
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  MAX_COLLECTIONS,
  MAX_PRODUCTS,
  appliesToLimitProblem,
} from "../applies-to";

export const ENTIRE_ORDER = { limited: false, products: [], collections: [] };

/** What's wrong with the chosen items, or null. Entire order is always fine. */
export function appliesToProblem(value) {
  if (!value.limited) return null;
  // Items deleted from the store still count here, so a code whose items
  // were all deleted can still be saved for other changes.
  if (value.products.length === 0 && value.collections.length === 0) {
    return "Pick at least one product or collection, or choose Entire order.";
  }
  return appliesToLimitProblem(
    value.products.length,
    value.collections.length,
  );
}

/** True when every picked item has been deleted from the store. */
function allDeleted(value) {
  const items = [...value.products, ...value.collections];
  return items.length > 0 && items.every((item) => item.deleted);
}

/** Form fields for fetcher.submit. */
export function appliesToFormFields(value) {
  return {
    appliesTo: value.limited ? "specific" : "all",
    productIds: JSON.stringify(value.products.map((p) => p.id)),
    collectionIds: JSON.stringify(value.collections.map((c) => c.id)),
  };
}

/**
 * Compares what was saved with what's on screen (ignores order). Picks left
 * over after switching back to Entire order don't count: they aren't saved.
 */
export function sameAppliesTo(a, b) {
  return appliesToKey(a) === appliesToKey(b);
}

/** What would be saved, as text: the choice and IDs, never the names. */
export function appliesToKey(value) {
  return JSON.stringify(
    value.limited
      ? [
          true,
          value.products.map((p) => p.id).sort(),
          value.collections.map((c) => c.id).sort(),
        ]
      : [false],
  );
}

function PickedList({ items, onRemove, kind }) {
  if (items.length === 0) return null;
  return (
    <s-stack direction="block" gap="small-300">
      {items.map((item) => (
        <s-stack
          key={item.id}
          direction="inline"
          gap="small-200"
          alignItems="center"
          justifyContent="space-between"
        >
          <s-text {...(item.deleted ? { color: "subdued" } : {})}>
            {item.title}
          </s-text>
          <s-button
            variant="tertiary"
            icon="x"
            accessibilityLabel={`Remove ${kind} ${item.title}`}
            onClick={() => onRemove(item.id)}
          ></s-button>
        </s-stack>
      ))}
    </s-stack>
  );
}

export function AppliesToSection({ value, onChange }) {
  const shopify = useAppBridge();
  const problem = appliesToProblem(value);
  const nothingPicked =
    value.products.length === 0 && value.collections.length === 0;

  // The picker returns the full new selection, or undefined when cancelled.
  const browse = async (type) => {
    const key = type === "product" ? "products" : "collections";
    let selected;
    try {
      selected = await shopify.resourcePicker({
        type,
        multiple: true,
        action: "select",
        // Deleted items can't be shown in the picker; picking again drops them.
        selectionIds: value[key]
          .filter((item) => !item.deleted)
          .map((item) => ({ id: item.id })),
        ...(type === "product" ? { filter: { variants: false } } : {}),
      });
    } catch {
      // Most likely the store hasn't approved the read_products permission.
      shopify.toast.show(
        "Couldn't open the picker. Reload the app and approve any new permission it asks for.",
        { isError: true },
      );
      return;
    }
    if (!selected) return;
    onChange({
      ...value,
      [key]: selected.map((item) => ({ id: item.id, title: item.title })),
    });
  };

  const remove = (key, id) =>
    onChange({ ...value, [key]: value[key].filter((item) => item.id !== id) });

  return (
    <s-section heading="Applies to">
      <s-stack direction="block" gap="base">
        <s-choice-list
          label="Applies to"
          labelAccessibilityVisibility="exclusive"
          onChange={(event) =>
            onChange({
              ...value,
              limited: event.currentTarget.values[0] === "specific",
            })
          }
        >
          <s-choice value="all" {...(value.limited ? {} : { selected: true })}>
            Entire order
          </s-choice>
          <s-choice
            value="specific"
            {...(value.limited ? { selected: true } : {})}
          >
            Specific products and collections
          </s-choice>
        </s-choice-list>

        {value.limited && (
          <>
            <s-stack direction="inline" gap="small-200">
              <s-button icon="product" onClick={() => browse("product")}>
                {value.products.length > 0
                  ? `Products (${value.products.length})`
                  : "Browse products"}
              </s-button>
              <s-button icon="collection" onClick={() => browse("collection")}>
                {value.collections.length > 0
                  ? `Collections (${value.collections.length})`
                  : "Browse collections"}
              </s-button>
            </s-stack>
            <s-text color="subdued">
              {`Pick up to ${MAX_PRODUCTS} products and up to ${MAX_COLLECTIONS} collections. A collection can hold any number of products, so for more than ${MAX_PRODUCTS} products, put them in a collection and pick that instead.`}
            </s-text>

            <PickedList
              items={value.products}
              kind="product"
              onRemove={(id) => remove("products", id)}
            />
            {value.products.length > 0 && value.collections.length > 0 && (
              <s-divider></s-divider>
            )}
            <PickedList
              items={value.collections}
              kind="collection"
              onRemove={(id) => remove("collections", id)}
            />

            {nothingPicked && value.unreadable ? (
              <s-text tone="warning">
                This code&apos;s saved products and collections couldn&apos;t
                be read, so it gives no discount right now. Pick items again or
                choose Entire order.
              </s-text>
            ) : (
              problem && <s-text tone="critical">{problem}</s-text>
            )}
            {allDeleted(value) && (
              <s-text tone="warning">
                Everything picked has been deleted from your store, so this
                code gives no discount. Pick new items or choose Entire order.
              </s-text>
            )}
            <s-text color="subdued">
              Only these items count toward the tier and get the discount.
              Everything else in the cart stays full price. A product in more
              than one picked collection still counts once.
            </s-text>
          </>
        )}
      </s-stack>
    </s-section>
  );
}
