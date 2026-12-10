import { useCallback, useEffect, useState } from "react";
import { useFetcher, useLoaderData, redirect } from "react-router";
import { SaveBar, useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { CustomerPicker } from "../components/CustomerPicker";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  AppliesToSection,
  appliesToFormFields,
  appliesToKey,
  appliesToProblem,
  sameAppliesTo,
} from "../components/AppliesToSection";
import { hasBadTiers } from "../components/TierEditor";
import {
  combinesFormFields,
  combinesWithInput,
  readCombines,
  sameCombines,
} from "../components/CombineOptions";
import {
  DatesSection,
  MoreSettingsSection,
  TiersSection,
  datesProblems,
  usageLimitProblem,
} from "../components/DiscountSections";
import {
  DEFAULT_TIERS,
  hasLargeDiscount,
  largeDiscountText,
  readTiers,
  statusBadge,
  tiersForSubmit,
} from "../tiers";
import {
  cleanAppliesTo,
  cleanTiers,
  clearCodeTiers,
  loadAppliesTo,
  setAppliesTo,
  setCodeNotes,
  setCodeTiers,
  setCustomerLock,
} from "../discount-metafields.server";
import {
  END_OF_DAY,
  START_OF_DAY,
  isTime,
  isoToShopDate,
  isoToShopTime,
  shopDateTimeToIso,
  toTimeChoice,
} from "../dates";
import { copyText } from "../clipboard";
import { codeFormatError, normalizeCode } from "../codes";
import { findExistingCodes } from "../code-lookup.server";
import { addPhones } from "../customer-phones.server";
import { useCodeTaken } from "../components/useCodeTaken";
import { buildCustomerMessage } from "../customer-message";

/**
 * True only when this discount is a code made by THIS app. Every change
 * checks it first, so a crafted request can never edit, pause or delete a
 * discount made in Shopify admin or by another app.
 */
async function isOwnCode(admin, id) {
  const response = await admin.graphql(
    `#graphql
      query CodeOwner($id: ID!) {
        currentAppInstallation {
          app {
            id
          }
        }
        discountNode(id: $id) {
          discount {
            __typename
            ... on DiscountCodeApp {
              appDiscountType {
                app {
                  id
                }
              }
            }
          }
        }
      }`,
    { variables: { id: `gid://shopify/DiscountNode/${id}` } },
  );
  const { data } = await response.json();
  const discount = data?.discountNode?.discount;
  const appId = data?.currentAppInstallation?.app?.id;
  return Boolean(
    appId &&
    discount?.__typename === "DiscountCodeApp" &&
    discount.appDiscountType?.app?.id === appId,
  );
}

/** The shop's time zone and the code's saved start/end (ISO, end may be null), or null. */
async function loadSavedDates(admin, id) {
  const response = await admin.graphql(
    `#graphql
      query SavedDates($id: ID!) {
        shop {
          ianaTimezone
        }
        discountNode(id: $id) {
          discount {
            ... on DiscountCodeApp {
              startsAt
              endsAt
            }
          }
        }
      }`,
    { variables: { id: `gid://shopify/DiscountNode/${id}` } },
  );
  const { data } = await response.json();
  const discount = data?.discountNode?.discount;
  // null when the code couldn't be read, so callers never check
  // against made-up empty dates.
  if (!discount?.startsAt) return null;
  return {
    timeZone: data?.shop?.ianaTimezone ?? "UTC",
    startsAt: discount.startsAt,
    endsAt: discount.endsAt ?? null,
  };
}

export const loader = async ({ params, request }) => {
  const { admin } = await authenticate.admin(request);
  const { id } = params;
  // A mistyped or edited link: show "not found" instead of an error.
  if (!/^\d+$/.test(id ?? "")) return { notFound: true };

  const response = await admin.graphql(
    `#graphql
      query GetDiscount($id: ID!) {
        discountNode(id: $id) {
          id
          notesMetafield: metafield(namespace: "tiered_discount", key: "notes") {
            value
          }
          codeTiersMetafield: metafield(namespace: "tiered_discount", key: "tiers") {
            value
          }
          productsMetafield: metafield(namespace: "tiered_discount", key: "products") {
            value
          }
          collectionsMetafield: metafield(namespace: "tiered_discount", key: "collections") {
            value
          }
          discount {
            __typename
            ... on DiscountCodeApp {
              appDiscountType {
                app {
                  id
                }
              }
              title
              status
              combinesWith {
                orderDiscounts
                productDiscounts
                shippingDiscounts
              }
              startsAt
              endsAt
              usageLimit
              appliesOncePerCustomer
              asyncUsageCount
              codes(first: 1) {
                nodes {
                  code
                }
              }
              context {
                ... on DiscountCustomers {
                  customers {
                    id
                    displayName
                    defaultEmailAddress {
                      emailAddress
                    }
                  }
                }
              }
            }
          }
        }
        currentAppInstallation {
          app {
            id
          }
        }
        shop {
          id
          ianaTimezone
          currencyCode
          primaryDomain {
            url
          }
          metafield(namespace: "tiered_discount", key: "config") {
            id
            value
          }
        }
      }`,
    { variables: { id: `gid://shopify/DiscountNode/${id}` } },
  );
  const { data } = await response.json();

  const discount = data.discountNode?.discount;
  // Only this app's codes; another app's discount must never be edited here.
  if (
    !discount ||
    discount.__typename !== "DiscountCodeApp" ||
    discount.appDiscountType?.app?.id !== data.currentAppInstallation?.app?.id
  ) {
    return { notFound: true };
  }

  const rawCustomer = discount.context?.customers?.[0] ?? null;
  const customer = rawCustomer
    ? (
        await addPhones(admin, [
          {
            id: rawCustomer.id,
            displayName: rawCustomer.displayName,
            email: rawCustomer.defaultEmailAddress?.emailAddress ?? null,
          },
        ])
      )[0]
    : null;

  const defaultTiers = readTiers(data.shop.metafield?.value) ?? DEFAULT_TIERS;
  // null = this code follows the default tiers
  const customTiers = readTiers(data.discountNode.codeTiersMetafield?.value);

  const productsValue = data.discountNode.productsMetafield?.value;
  const collectionsValue = data.discountNode.collectionsMetafield?.value;
  const limited = Boolean(productsValue || collectionsValue);
  const picked = await loadAppliesTo(admin, productsValue, collectionsValue);
  const appliesTo = {
    // Limited even if every picked item has since been deleted.
    limited,
    ...picked,
    // Saved, but nothing in it could be read (e.g. edited outside the app).
    // At checkout such a code gives no discount.
    unreadable:
      limited &&
      picked.products.length === 0 &&
      picked.collections.length === 0,
  };

  return {
    notFound: false,
    id,
    code: discount.codes.nodes[0]?.code ?? discount.title,
    status: discount.status,
    combines: {
      order: discount.combinesWith.orderDiscounts,
      product: discount.combinesWith.productDiscounts,
      shipping: discount.combinesWith.shippingDiscounts,
    },
    // Dates and times as the merchant sees them, in the shop's time zone.
    startsAt: isoToShopDate(discount.startsAt, data.shop.ianaTimezone),
    // Shown as 30-minute choices; the exact saved time is only replaced when
    // the merchant changes that start or end.
    startTime: toTimeChoice(
      isoToShopTime(discount.startsAt, data.shop.ianaTimezone),
    ),
    endsAt: isoToShopDate(discount.endsAt, data.shop.ianaTimezone),
    endTime: toTimeChoice(
      isoToShopTime(discount.endsAt, data.shop.ianaTimezone),
      true,
    ),
    // Now in the shop's time zone, to tell whether a new end is still ahead.
    now: `${isoToShopDate(new Date().toISOString(), data.shop.ianaTimezone)}T${isoToShopTime(new Date().toISOString(), data.shop.ianaTimezone)}`,
    // The saved end time has passed (exact time, so a code paused earlier
    // today counts).
    ended: Boolean(discount.endsAt) && new Date(discount.endsAt) <= new Date(),
    usageLimit: discount.usageLimit,
    used: discount.asyncUsageCount,
    appliesOncePerCustomer: discount.appliesOncePerCustomer,
    customer,
    defaultTiers,
    currencyCode: data.shop.currencyCode,
    storeUrl: data.shop.primaryDomain?.url ?? "",
    customTiers,
    appliesTo,
    limited: appliesTo.limited,
    notes: data.discountNode.notesMetafield?.value ?? "",
  };
};

export const action = async ({ params, request }) => {
  const { admin } = await authenticate.admin(request);
  const { id } = params;
  const formData = await request.formData();
  const intent = formData.get("intent");

  if (!/^\d+$/.test(id ?? "") || !(await isOwnCode(admin, id))) {
    return {
      ok: false,
      intent,
      error: "This code wasn't made by this app, so it can't be changed here.",
    };
  }

  if (intent === "pause" || intent === "resume") {
    // Pausing ends the code now (Shopify keeps it); resuming makes it
    // usable again with no end date.
    const field =
      intent === "pause" ? "discountCodeDeactivate" : "discountCodeActivate";
    const response = await admin.graphql(
      intent === "pause"
        ? `#graphql
          mutation PauseCode($id: ID!) {
            discountCodeDeactivate(id: $id) {
              userErrors {
                message
              }
            }
          }`
        : `#graphql
          mutation ResumeCode($id: ID!) {
            discountCodeActivate(id: $id) {
              userErrors {
                message
              }
            }
          }`,
      { variables: { id: `gid://shopify/DiscountCodeNode/${id}` } },
    );
    const { data } = await response.json();
    const userErrors = data?.[field]?.userErrors ?? [];
    return userErrors.length > 0 || !data?.[field]
      ? {
          ok: false,
          intent,
          error:
            userErrors.map((e) => e.message).join(" ") ||
            "Shopify didn't accept the change.",
        }
      : { ok: true, intent };
  }

  if (intent === "delete") {
    const response = await admin.graphql(
      `#graphql
        mutation DeleteDiscountCode($id: ID!) {
          discountCodeDelete(id: $id) {
            deletedCodeDiscountId
            userErrors {
              field
              message
            }
          }
        }`,
      { variables: { id: `gid://shopify/DiscountCodeApp/${id}` } },
    );
    const { data } = await response.json();
    const userErrors = data?.discountCodeDelete?.userErrors ?? [];
    if (userErrors.length > 0) {
      return {
        ok: false,
        intent,
        error: userErrors.map((e) => e.message).join(" "),
      };
    }
    return redirect("/app/discounts");
  }

  const code = normalizeCode(formData.get("code"));
  const customerId = formData.get("customerId")?.toString().trim() ?? "";
  const previousCustomerId =
    formData.get("previousCustomerId")?.toString().trim() ?? "";
  const combines = readCombines(formData);
  // A start or end (date with its time) is only sent when the merchant
  // changed it, so saving other details never moves the saved start or end.
  const startsAt = formData.has("startsAt")
    ? (formData.get("startsAt")?.toString() ?? "")
    : null;
  const endsAt = formData.has("endsAt")
    ? (formData.get("endsAt")?.toString() ?? "")
    : null;
  const startTime = formData.get("startTime")?.toString() || START_OF_DAY;
  const endTime = formData.get("endTime")?.toString() || END_OF_DAY;
  const usageLimitRaw = formData.get("usageLimit")?.toString().trim() ?? "";
  const appliesOncePerCustomer =
    formData.get("appliesOncePerCustomer") === "true";
  // Only sent when the merchant changed the notes; otherwise left alone.
  const notes = formData.has("notes")
    ? (formData.get("notes")?.toString() ?? "")
    : null;
  const useCustomTiers = formData.get("useCustomTiers") === "true";
  const hadCustomTiers = formData.get("hadCustomTiers") === "true";

  const formatError = codeFormatError(code);
  if (formatError) {
    return { ok: false, intent: "updateDiscount", error: `${formatError}.` };
  }
  // Renaming to a code another discount already uses (this one is ignored).
  if ((await findExistingCodes(admin, [code], id)).length > 0) {
    return {
      ok: false,
      intent: "updateDiscount",
      error:
        "A discount with this code already exists in your store. Choose another code.",
    };
  }

  const limitProblem = usageLimitProblem(usageLimitRaw);
  if (limitProblem) {
    return {
      ok: false,
      intent: "updateDiscount",
      error: `Total uses: ${limitProblem}.`,
    };
  }

  // Check the tiers before changing anything, so a bad tier never leaves
  // the code half saved.
  let customTiers = null;
  if (useCustomTiers) {
    const { tiers, error } = cleanTiers(formData.get("tiers")?.toString());
    if (error) return { ok: false, intent: "updateDiscount", error };
    customTiers = tiers;
  }

  // Only sent when the merchant changed it, so other edits never rewrite (or
  // get blocked by) the saved products and collections.
  const appliesTo = formData.has("appliesTo") ? cleanAppliesTo(formData) : null;
  if (appliesTo?.error) {
    return { ok: false, intent: "updateDiscount", error: appliesTo.error };
  }

  // Check changed dates on the server too, against the saved date for the
  // one not sent, before changing anything.
  let timeZone = "UTC";
  if (startsAt !== null || endsAt !== null) {
    // Empty, or a real YYYY-MM-DD date (2026-02-30 would roll over).
    const isDate = (value) => {
      if (!value) return true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const [y, m, d] = value.split("-").map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      return parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
    };
    if (
      !isDate(startsAt) ||
      !isDate(endsAt) ||
      !isTime(startTime) ||
      !isTime(endTime)
    ) {
      return {
        ok: false,
        intent: "updateDiscount",
        error: "Couldn't read the dates. Pick them again.",
      };
    }
    const saved = await loadSavedDates(admin, id);
    if (!saved) {
      return {
        ok: false,
        intent: "updateDiscount",
        error:
          "Couldn't load this code to check its dates. Reload the page and try again.",
      };
    }
    timeZone = saved.timeZone;
    const problems = datesProblems(
      startsAt ?? isoToShopDate(saved.startsAt, timeZone),
      endsAt ?? isoToShopDate(saved.endsAt, timeZone),
      startsAt !== null ? startTime : isoToShopTime(saved.startsAt, timeZone),
      endsAt !== null
        ? endTime
        : isoToShopTime(saved.endsAt, timeZone) || END_OF_DAY,
    );
    if (problems.start || problems.end) {
      return {
        ok: false,
        intent: "updateDiscount",
        error: `${problems.start ?? problems.end}.`,
      };
    }
  }
  const dates = {};
  if (startsAt) {
    dates.startsAt = shopDateTimeToIso(startsAt, startTime, timeZone);
  }
  if (endsAt !== null) {
    dates.endsAt = endsAt ? shopDateTimeToIso(endsAt, endTime, timeZone) : null;
  }

  let context;
  if (customerId) {
    const customers = { add: [customerId] };
    if (previousCustomerId && previousCustomerId !== customerId) {
      customers.remove = [previousCustomerId];
    }
    context = { customers };
  } else if (previousCustomerId) {
    // Removing the only customer would leave an empty customer list, which
    // Shopify rejects. Open the code to all buyers instead.
    context = { all: "ALL" };
  }

  const response = await admin.graphql(
    `#graphql
      mutation UpdateCustomerCode($id: ID!, $discount: DiscountCodeAppInput!) {
        discountCodeAppUpdate(id: $id, codeAppDiscount: $discount) {
          codeAppDiscount {
            title
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        id: `gid://shopify/DiscountCodeApp/${id}`,
        discount: {
          title: code,
          code,
          combinesWith: combinesWithInput(combines),
          ...dates,
          usageLimit: usageLimitRaw ? Number(usageLimitRaw) : null,
          appliesOncePerCustomer,
          ...(context ? { context } : {}),
        },
      },
    },
  );
  const { data } = await response.json();
  const userErrors = data?.discountCodeAppUpdate?.userErrors ?? [];

  if (userErrors.length > 0) {
    return {
      ok: false,
      intent: "updateDiscount",
      error: userErrors.map((e) => e.message).join(" "),
    };
  }

  // Keep the Function's customer lock in step with the chosen customer.
  const lockErrors = await setCustomerLock(
    admin,
    `gid://shopify/DiscountNode/${id}`,
    customerId,
  );
  if (lockErrors.length > 0) {
    return {
      ok: false,
      intent: "updateDiscount",
      error: lockErrors.join(" "),
    };
  }

  // This code's own tiers, or back to the shop's default tiers.
  const tierErrors = customTiers
    ? await setCodeTiers(admin, `gid://shopify/DiscountNode/${id}`, customTiers)
    : hadCustomTiers
      ? await clearCodeTiers(admin, `gid://shopify/DiscountNode/${id}`)
      : [];
  if (tierErrors.length > 0) {
    return {
      ok: false,
      intent: "updateDiscount",
      error: tierErrors.join(" "),
    };
  }

  // Products and collections, or back to the whole order (when changed).
  const appliesToErrors = appliesTo
    ? await setAppliesTo(admin, `gid://shopify/DiscountNode/${id}`, appliesTo)
    : [];
  if (appliesToErrors.length > 0) {
    return {
      ok: false,
      intent: "updateDiscount",
      error: appliesToErrors.join(" "),
    };
  }

  // Only when changed. Cleared notes delete the saved note: Shopify refuses
  // a blank metafield ("Value can't be blank").
  const notesErrors =
    notes === null
      ? []
      : await setCodeNotes(admin, `gid://shopify/DiscountNode/${id}`, notes);
  if (notesErrors.length > 0) {
    return {
      ok: false,
      intent: "updateDiscount",
      error: notesErrors.join(" "),
    };
  }

  return { ok: true, intent: "updateDiscount" };
};

export default function DiscountDetail() {
  const loaderData = useLoaderData();
  const shopify = useAppBridge();
  const detailFetcher = useFetcher();
  const deleteFetcher = useFetcher();
  const statusFetcher = useFetcher();

  const [customer, setCustomer] = useState(
    loaderData.notFound ? null : loaderData.customer,
  );
  const [code, setCode] = useState(loaderData.notFound ? "" : loaderData.code);
  const [combines, setCombines] = useState(
    loaderData.notFound ? null : loaderData.combines,
  );
  const [startsAt, setStartsAt] = useState(
    loaderData.notFound ? "" : loaderData.startsAt,
  );
  const [endsAt, setEndsAt] = useState(
    loaderData.notFound ? "" : loaderData.endsAt,
  );
  const [startTime, setStartTime] = useState(
    loaderData.notFound ? START_OF_DAY : loaderData.startTime,
  );
  const [endTime, setEndTime] = useState(
    loaderData.notFound ? END_OF_DAY : loaderData.endTime,
  );
  // A start or end counts as changed when its date or its time does (an end
  // time with no end date means nothing).
  const startChanged =
    !loaderData.notFound &&
    (startsAt !== loaderData.startsAt || startTime !== loaderData.startTime);
  const endChanged =
    !loaderData.notFound &&
    (endsAt !== loaderData.endsAt ||
      (Boolean(endsAt) && endTime !== loaderData.endTime));
  const [usageLimit, setUsageLimit] = useState(
    loaderData.notFound ? "" : (loaderData.usageLimit ?? ""),
  );
  const [appliesOncePerCustomer, setAppliesOncePerCustomer] = useState(
    loaderData.notFound ? false : loaderData.appliesOncePerCustomer,
  );
  // Codes follow the shop's default tiers unless given their own.
  const hasSavedCustomTiers =
    !loaderData.notFound && loaderData.customTiers != null;
  const [useCustomTiers, setUseCustomTiers] = useState(hasSavedCustomTiers);
  const [customTiersDraft, setCustomTiersDraft] = useState(
    loaderData.notFound
      ? []
      : (loaderData.customTiers ?? loaderData.defaultTiers),
  );

  // After a save the server returns the tiers sorted by subtotal; show that
  // saved version so the form doesn't look unsaved.
  const savedCustomKey = loaderData.notFound
    ? ""
    : JSON.stringify(loaderData.customTiers);
  useEffect(() => {
    const saved = savedCustomKey ? JSON.parse(savedCustomKey) : null;
    if (saved) setCustomTiersDraft(saved);
  }, [savedCustomKey]);

  const [notes, setNotes] = useState(
    loaderData.notFound ? "" : loaderData.notes,
  );
  const [appliesTo, setAppliesToDraft] = useState(
    loaderData.notFound ? null : loaderData.appliesTo,
  );
  // After a save, show what was saved. Keyed on the saved IDs only, so a
  // reload that just brings back different names never wipes unsaved picks.
  const savedAppliesTo = loaderData.notFound ? null : loaderData.appliesTo;
  const savedAppliesToKey = savedAppliesTo ? appliesToKey(savedAppliesTo) : "";
  useEffect(() => {
    if (savedAppliesTo) setAppliesToDraft(savedAppliesTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedAppliesToKey]);
  // The customer message starts folded away.
  const [messageOpen, setMessageOpen] = useState(false);
  const [confirmingLarge, setConfirmingLarge] = useState(false);
  const closeLargeConfirm = useCallback(() => setConfirmingLarge(false), []);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const closeDeleteConfirm = useCallback(() => setConfirmingDelete(false), []);

  const isSaving = detailFetcher.state !== "idle";
  const isDeleting = deleteFetcher.state !== "idle";
  const isChangingStatus = statusFetcher.state !== "idle";

  const normalizeTiers = (list) => JSON.stringify(tiersForSubmit(list));
  const isTiersDirty =
    !loaderData.notFound &&
    (useCustomTiers !== hasSavedCustomTiers ||
      (useCustomTiers &&
        normalizeTiers(customTiersDraft) !==
          normalizeTiers(loaderData.customTiers)));

  const appliesToChanged =
    !loaderData.notFound && !sameAppliesTo(appliesTo, loaderData.appliesTo);
  const isDirty =
    !loaderData.notFound &&
    ((customer?.id ?? null) !== (loaderData.customer?.id ?? null) ||
      code.trim() !== loaderData.code ||
      !sameCombines(combines, loaderData.combines) ||
      startChanged ||
      endChanged ||
      String(usageLimit) !== String(loaderData.usageLimit ?? "") ||
      appliesOncePerCustomer !== loaderData.appliesOncePerCustomer ||
      notes !== (loaderData.notes ?? "") ||
      appliesToChanged ||
      isTiersDirty);

  const tiersInvalid =
    useCustomTiers &&
    (customTiersDraft.length === 0 || hasBadTiers(customTiersDraft));
  // Code name: format, and (only when renamed) whether it's already taken.
  const normalizedCode = normalizeCode(code);
  const codeChanged =
    !loaderData.notFound && normalizedCode !== loaderData.code;
  const { taken: codeTaken } = useCodeTaken(code, {
    ignoreId: loaderData.notFound ? undefined : loaderData.id,
    skip: !codeChanged,
  });
  const codeError = !normalizedCode
    ? "Enter a code"
    : (codeFormatError(normalizedCode) ??
      (codeTaken
        ? "A discount with this code already exists in your store"
        : null));

  // Dates are only checked once the merchant changes one: pausing a code
  // that hasn't started yet saves an end before its start, and that must
  // not block (or flag) other edits. Changing the start or end checks both.
  const dateProblems =
    startChanged || endChanged
      ? datesProblems(startsAt, endsAt, startTime, endTime)
      : { start: null, end: null };
  const canSave =
    !codeError &&
    isDirty &&
    !isSaving &&
    !tiersInvalid &&
    !dateProblems.start &&
    !dateProblems.end &&
    // Only checked when changed: an untouched saved choice never blocks
    // saving other edits.
    !(appliesToChanged && appliesToProblem(appliesTo)) &&
    !usageLimitProblem(usageLimit);

  useEffect(() => {
    if (detailFetcher.data?.ok) {
      shopify.toast.show("Discount code updated");
    }
  }, [detailFetcher.data, shopify]);

  // Pausing or resuming changes the saved dates and times; show them.
  const savedStartsAt = loaderData.notFound ? "" : loaderData.startsAt;
  const savedEndsAt = loaderData.notFound ? "" : loaderData.endsAt;
  const savedStartTime = loaderData.notFound
    ? START_OF_DAY
    : loaderData.startTime;
  const savedEndTime = loaderData.notFound ? END_OF_DAY : loaderData.endTime;
  useEffect(() => {
    setStartsAt(savedStartsAt);
    setStartTime(savedStartTime);
  }, [savedStartsAt, savedStartTime]);
  useEffect(() => {
    setEndsAt(savedEndsAt);
    setEndTime(savedEndTime);
  }, [savedEndsAt, savedEndTime]);

  useEffect(() => {
    if (!statusFetcher.data) return;
    if (statusFetcher.data.ok) {
      shopify.toast.show(
        statusFetcher.data.intent === "pause" ? "Code paused" : "Code resumed",
      );
    } else {
      shopify.toast.show(statusFetcher.data.error, { isError: true });
    }
  }, [statusFetcher.data, shopify]);

  useEffect(() => {
    if (deleteFetcher.data?.ok === false) {
      shopify.toast.show("Couldn't delete code", { isError: true });
    }
  }, [deleteFetcher.data, shopify]);

  if (loaderData.notFound) {
    return (
      <s-page heading="Discount not found">
        <s-link slot="breadcrumb-actions" href="/app/discounts">
          Back to discount codes
        </s-link>
        <s-section>
          <s-banner tone="warning" heading="We couldn't find this discount">
            <s-paragraph>
              It may have been deleted. Head back to the list and try again.
            </s-paragraph>
          </s-banner>
        </s-section>
      </s-page>
    );
  }

  const handleDelete = () => {
    if (isDeleting) return;
    setConfirmingDelete(true);
  };

  // Back to the saved code (save bar's Discard).
  const handleDiscard = () => {
    setCustomer(loaderData.customer);
    setCode(loaderData.code);
    setCombines(loaderData.combines);
    setStartsAt(loaderData.startsAt);
    setEndsAt(loaderData.endsAt);
    setStartTime(loaderData.startTime);
    setEndTime(loaderData.endTime);
    setUsageLimit(loaderData.usageLimit ?? "");
    setAppliesOncePerCustomer(loaderData.appliesOncePerCustomer);
    setUseCustomTiers(hasSavedCustomTiers);
    setCustomTiersDraft(loaderData.customTiers ?? loaderData.defaultTiers);
    setNotes(loaderData.notes);
    setAppliesToDraft(loaderData.appliesTo);
  };

  const handleCopyCode = async () => {
    if (await copyText(code)) shopify.toast.show("Code copied");
    else shopify.toast.show("Couldn't copy code", { isError: true });
  };

  // confirmed: true once the merchant has accepted a large discount.
  const handleSave = (confirmed = false) => {
    if (!canSave) return;
    if (!confirmed && useCustomTiers && hasLargeDiscount(customTiersDraft)) {
      setConfirmingLarge(true);
      return;
    }
    detailFetcher.submit(
      {
        code: normalizedCode,
        customerId: customer?.id ?? "",
        previousCustomerId: loaderData.customer?.id ?? "",
        ...combinesFormFields(combines),
        ...(startChanged ? { startsAt, startTime } : {}),
        ...(endChanged
          ? { endsAt, endTime: endsAt ? endTime : END_OF_DAY }
          : {}),
        usageLimit: String(usageLimit),
        appliesOncePerCustomer: String(appliesOncePerCustomer),
        ...(notes !== (loaderData.notes ?? "") ? { notes } : {}),
        useCustomTiers: String(useCustomTiers),
        hadCustomTiers: String(hasSavedCustomTiers),
        tiers: JSON.stringify(tiersForSubmit(customTiersDraft)),
        ...(appliesToChanged ? appliesToFormFields(appliesTo) : {}),
      },
      { method: "post" },
    );
  };

  const badge = statusBadge(loaderData.status);
  const customerMessage = buildCustomerMessage(loaderData);
  const handleCopyMessage = async () => {
    if (await copyText(customerMessage.join("\n\n"))) {
      shopify.toast.show("Message copied");
    } else {
      shopify.toast.show("Couldn't copy message", { isError: true });
    }
  };

  return (
    <s-page heading={loaderData.code}>
      {/* Shopify's save bar: shows while there are unsaved changes, and the
          admin asks before leaving the page while it's open. */}
      <SaveBar id="code-save-bar" open={isDirty}>
        <button
          variant="primary"
          {...(isSaving ? { loading: "" } : {})}
          {...(canSave ? {} : { disabled: true })}
          onClick={() => handleSave()}
        >
          Save
        </button>
        <button onClick={handleDiscard}>Discard</button>
      </SaveBar>

      <s-badge slot="accessory" tone={badge.tone} icon={badge.icon}>
        {badge.label}
      </s-badge>
      <s-link slot="breadcrumb-actions" href="/app/discounts">
        Discount codes
      </s-link>

      <s-button
        slot="primary-action"
        variant="primary"
        {...(canSave ? {} : { disabled: true })}
        {...(isSaving ? { loading: true } : {})}
        onClick={() => handleSave()}
      >
        Save changes
      </s-button>

      <ConfirmModal
        id="large-discount"
        open={confirmingLarge}
        heading="Save a large discount?"
        confirmLabel="Save anyway"
        onConfirm={() => {
          setConfirmingLarge(false);
          handleSave(true);
        }}
        onCancel={closeLargeConfirm}
      >
        {largeDiscountText(customTiersDraft)}
      </ConfirmModal>

      <ConfirmModal
        id="delete-code"
        open={confirmingDelete}
        heading={`Delete ${loaderData.code}?`}
        confirmLabel="Delete code"
        destructive
        onConfirm={() => {
          setConfirmingDelete(false);
          deleteFetcher.submit({ intent: "delete" }, { method: "post" });
        }}
        onCancel={closeDeleteConfirm}
      >
        The code stops working right away and can&apos;t be brought back.
        Customers who have it will no longer get the discount.
      </ConfirmModal>

      <s-button
        slot="secondary-actions"
        variant="secondary"
        {...(isChangingStatus || isDirty ? { disabled: true } : {})}
        {...(isChangingStatus ? { loading: true } : {})}
        onClick={() =>
          statusFetcher.submit(
            { intent: loaderData.status === "EXPIRED" ? "resume" : "pause" },
            { method: "post" },
          )
        }
      >
        {loaderData.status === "EXPIRED" ? "Resume code" : "Pause code"}
      </s-button>

      <s-button
        slot="secondary-actions"
        variant="secondary"
        tone="critical"
        {...(isDeleting ? { disabled: true, loading: true } : {})}
        onClick={handleDelete}
      >
        Delete
      </s-button>

      {detailFetcher.data?.ok === false && (
        <s-banner tone="critical" heading="Couldn't save changes">
          <s-paragraph>{detailFetcher.data.error}</s-paragraph>
        </s-banner>
      )}

      <s-section heading="Code">
        <s-stack direction="block" gap="base">
          <s-stack direction="block" gap="small-300">
            <CustomerPicker
              value={customer}
              onChange={setCustomer}
              badge="Logged-in only"
            />
            <s-text color="subdued">
              {customer
                ? `Only ${customer.displayName} can use this code, and only while logged in.`
                : "Anyone with the code can use it. Pick a customer to make it theirs only."}
            </s-text>
          </s-stack>
          <s-text-field
            label="Discount code"
            details="Letters, numbers, - and _ only. Saved in capitals."
            {...(codeError ? { error: codeError } : {})}
            value={code}
            onInput={(event) =>
              setCode(event.currentTarget.value.toUpperCase())
            }
          >
            <s-button
              slot="accessory"
              variant="tertiary"
              icon="clipboard"
              onClick={handleCopyCode}
              accessibilityLabel="Copy code"
            ></s-button>
          </s-text-field>
        </s-stack>
      </s-section>

      <TiersSection
        useCustomTiers={useCustomTiers}
        onUseCustomTiersChange={setUseCustomTiers}
        tiers={customTiersDraft}
        onTiersChange={setCustomTiersDraft}
        defaultTiers={loaderData.defaultTiers}
        currencyCode={loaderData.currencyCode}
        customNote={`These tiers apply to ${loaderData.code} only. Changing the default tiers won't affect it.`}
        defaultNote={
          hasSavedCustomTiers
            ? "Save changes to remove this code's custom tiers and use your default tiers."
            : "Uses your default tiers."
        }
      />

      <AppliesToSection value={appliesTo} onChange={setAppliesToDraft} />

      <DatesSection
        startsAt={startsAt}
        endsAt={endsAt}
        onStartsAtChange={setStartsAt}
        onEndsAtChange={setEndsAt}
        startTime={startTime}
        endTime={endTime}
        onStartTimeChange={setStartTime}
        onEndTimeChange={setEndTime}
        problems={dateProblems}
        warning={
          // The saved end has passed (paused, or ended on its own; a code
          // paused before its start may still show as Scheduled), and the
          // new end would let it run again.
          loaderData.ended &&
          !dateProblems.start &&
          !dateProblems.end &&
          endChanged &&
          (!endsAt || `${endsAt}T${endTime}` > loaderData.now)
            ? "This code is paused or has ended. Saving this end makes it usable again. Discard the change if you don't want that."
            : null
        }
      />

      <s-section slot="aside" heading="Summary">
        <s-stack direction="block" gap="base">
          <s-stack direction="block" gap="none">
            <s-text color="subdued">Made for</s-text>
            <s-text type="strong">
              {loaderData.customer
                ? `${loaderData.customer.displayName} only`
                : "Anyone with the code"}
            </s-text>
          </s-stack>
          <s-stack direction="block" gap="none">
            <s-text color="subdued">Applies to</s-text>
            <s-text type="strong">
              {loaderData.appliesTo.limited
                ? "Selected products and collections"
                : "Entire order"}
            </s-text>
          </s-stack>
          <s-stack direction="block" gap="none">
            <s-text color="subdued">Used</s-text>
            <s-text type="strong">
              {loaderData.usageLimit
                ? `${loaderData.used} of ${loaderData.usageLimit} times`
                : `${loaderData.used} ${loaderData.used === 1 ? "time" : "times"}`}
            </s-text>
          </s-stack>
          <s-text color="subdued">
            Usage can take a few minutes to update.
          </s-text>
        </s-stack>
      </s-section>

      <MoreSettingsSection
        slot="aside"
        usageLimit={usageLimit}
        onUsageLimitChange={setUsageLimit}
        appliesOncePerCustomer={appliesOncePerCustomer}
        onAppliesOncePerCustomerChange={setAppliesOncePerCustomer}
        combines={combines}
        onCombinesChange={setCombines}
        notes={notes}
        onNotesChange={setNotes}
      />

      {/* Last on the page: a message the merchant copies and sends. */}
      {customerMessage && (
        <s-section slot="aside" heading="Send to customer">
          <s-stack direction="block" gap="base">
            <s-text color="subdued">
              A ready-made message to paste into email, SMS or WhatsApp, with
              the code and how to use it.
            </s-text>
            <s-stack direction="inline">
              <s-button
                variant="tertiary"
                icon={messageOpen ? "chevron-up" : "chevron-down"}
                onClick={() => setMessageOpen(!messageOpen)}
              >
                {messageOpen ? "Hide message" : "Show message"}
              </s-button>
            </s-stack>
          </s-stack>
          {messageOpen && (
            <s-stack direction="block" gap="base">
              <s-box
                padding="small-200 base"
                background="subdued"
                borderRadius="base"
              >
                <s-stack direction="block" gap="small-200">
                  {customerMessage.map((line) => (
                    <s-text key={line}>{line}</s-text>
                  ))}
                </s-stack>
              </s-box>
              {isDirty && (
                <s-text color="subdued">
                  Save your changes to update this message.
                </s-text>
              )}
              <s-stack direction="inline">
                <s-button icon="clipboard" onClick={handleCopyMessage}>
                  Copy message
                </s-button>
              </s-stack>
            </s-stack>
          )}
        </s-section>
      )}
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
