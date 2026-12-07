/* eslint-disable react/prop-types */
// Page sections shared by the create page and a code's page, so both look
// and validate the same.
import { TierEditor, TierSummary } from "./TierEditor";
import { CombineOptions } from "./CombineOptions";
import {
  END_OF_DAY,
  END_TIME_CHOICES,
  START_OF_DAY,
  TIME_CHOICES,
  isTime,
} from "../dates";

/**
 * Errors for the start/end dates ("YYYY-MM-DD") and times ("HH:MM"), or
 * nulls when fine.
 */
export function datesProblems(
  startsAt,
  endsAt,
  startTime = START_OF_DAY,
  endTime = END_OF_DAY,
) {
  if (!startsAt) return { start: "Enter a start date", end: null };
  if (!isTime(startTime)) return { start: "Pick a start time", end: null };
  if (!endsAt) return { start: null, end: null };
  if (!isTime(endTime)) return { start: null, end: "Pick an end time" };
  // Same-format strings compare correctly as text.
  if (endsAt < startsAt) {
    return { start: null, end: "End date must be on or after the start date" };
  }
  if (endsAt === startsAt && endTime <= startTime) {
    return { start: null, end: "End time must be after the start time" };
  }
  return { start: null, end: null };
}

/** Error for the total usage limit (blank = unlimited), or null. */
export function usageLimitProblem(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const number = Number(raw);
  return Number.isInteger(number) && number >= 1
    ? null
    : "Enter a whole number of 1 or more, or leave empty";
}

export function TiersSection({
  useCustomTiers,
  onUseCustomTiersChange,
  tiers,
  onTiersChange,
  defaultTiers,
  currencyCode,
  customNote,
  defaultNote,
}) {
  return (
    <s-section heading="Discount tiers">
      <s-stack direction="block" gap="base">
        <s-checkbox
          label="Use custom tiers for this code"
          {...(useCustomTiers ? { checked: true } : {})}
          onChange={(event) =>
            onUseCustomTiersChange(event.currentTarget.checked)
          }
        ></s-checkbox>
        {useCustomTiers ? (
          <>
            <TierEditor
              tiers={tiers}
              onChange={onTiersChange}
              currencyCode={currencyCode}
            />
            {tiers.length === 0 && (
              <s-text color="subdued">Add at least one tier.</s-text>
            )}
            {customNote && <s-text color="subdued">{customNote}</s-text>}
          </>
        ) : (
          <>
            <s-box
              padding="small-200 base"
              background="subdued"
              borderRadius="base"
            >
              <TierSummary tiers={defaultTiers} currencyCode={currencyCode} />
            </s-box>
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-text color="subdued">{defaultNote}</s-text>
              <s-link href="/app/settings">Change default tiers</s-link>
            </s-stack>
          </>
        )}
      </s-stack>
    </s-section>
  );
}

/** A 24-hour time dropdown in 30-minute steps. */
function TimeSelect({ label, value, choices, onChange, disabled = false }) {
  return (
    <s-select
      label={label}
      value={value}
      {...(disabled ? { disabled: true } : {})}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      {choices.map((time) => (
        <s-option key={time} value={time}>
          {time}
        </s-option>
      ))}
    </s-select>
  );
}

export function DatesSection({
  startsAt,
  endsAt,
  startTime,
  endTime,
  onStartsAtChange,
  onEndsAtChange,
  onStartTimeChange,
  onEndTimeChange,
  problems: problemsOverride,
  warning,
}) {
  // A code's page passes its own problems (only what the merchant changed).
  const problems =
    problemsOverride ?? datesProblems(startsAt, endsAt, startTime, endTime);
  return (
    <s-section heading="Active dates">
      <s-stack direction="block" gap="base">
        {/* Shown above the fields: the date picker opens below a field and
            would cover a message placed under it. */}
        {(problems.start || problems.end) && (
          <s-banner tone="critical">
            <s-stack direction="block" gap="small-300">
              {problems.start && <s-text>{`${problems.start}.`}</s-text>}
              {problems.end && <s-text>{`${problems.end}.`}</s-text>}
            </s-stack>
          </s-banner>
        )}
        {warning && (
          <s-banner tone="warning">
            <s-text>{warning}</s-text>
          </s-banner>
        )}
        {/* Start on the first row, end on the second: date wide, time narrow. */}
        <s-grid gridTemplateColumns="2fr 1fr" gap="base">
          <s-date-field
            label="Start date"
            value={startsAt}
            onChange={(event) => onStartsAtChange(event.currentTarget.value)}
          ></s-date-field>
          <TimeSelect
            label="Start time"
            value={startTime}
            choices={TIME_CHOICES}
            onChange={onStartTimeChange}
          />
          <s-date-field
            label="End date (optional)"
            value={endsAt}
            onChange={(event) => onEndsAtChange(event.currentTarget.value)}
          ></s-date-field>
          <TimeSelect
            label="End time"
            value={endTime}
            choices={END_TIME_CHOICES}
            onChange={onEndTimeChange}
            disabled={!endsAt}
          />
        </s-grid>
        <s-text color="subdued">
          {`Dates and times use your store's time zone (Settings → General). An end time of ${END_OF_DAY} lasts until the end of that day.`}
        </s-text>
      </s-stack>
    </s-section>
  );
}

export function CombinesSection({ combines, onCombinesChange, slot }) {
  return (
    <s-section heading="Combines with" {...(slot ? { slot } : {})}>
      <CombineOptions value={combines} onChange={onCombinesChange} />
    </s-section>
  );
}

/** Usage limits, combinations and notes, shown open in one section. */
export function MoreSettingsSection({
  usageLimit,
  usageLimitLabel = "Total uses",
  usageLimitDetails,
  onUsageLimitChange,
  appliesOncePerCustomer,
  onAppliesOncePerCustomerChange,
  combines,
  onCombinesChange,
  notes,
  onNotesChange,
  slot,
}) {
  const problem = usageLimitProblem(usageLimit);
  return (
    <s-section heading="More settings" {...(slot ? { slot } : {})}>
      <s-stack direction="block" gap="base">
        <s-number-field
          label={usageLimitLabel}
          placeholder="Unlimited"
          min={1}
          step={1}
          {...(usageLimitDetails ? { details: usageLimitDetails } : {})}
          {...(problem ? { error: problem } : {})}
          value={String(usageLimit ?? "")}
          onInput={(event) => onUsageLimitChange(event.currentTarget.value)}
        ></s-number-field>
        <s-checkbox
          label="One use per customer"
          {...(appliesOncePerCustomer ? { checked: true } : {})}
          onChange={(event) =>
            onAppliesOncePerCustomerChange(event.currentTarget.checked)
          }
        ></s-checkbox>
        <s-divider></s-divider>
        <s-text type="strong">Combines with</s-text>
        <CombineOptions value={combines} onChange={onCombinesChange} />
        <s-divider></s-divider>
        <s-text-area
          label="Notes"
          placeholder="Only you see these"
          rows={3}
          value={notes}
          onInput={(event) => onNotesChange(event.currentTarget.value)}
        ></s-text-area>
      </s-stack>
    </s-section>
  );
}
