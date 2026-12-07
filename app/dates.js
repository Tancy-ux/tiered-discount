// Date and time helpers for start/end dates, in the shop's own time zone.
// Times are "HH:MM" (24-hour) in 30-minute steps. An end time of 23:59 lasts
// until 23:59:59, so the default end covers the whole end day.

/** Default start and end times: the whole of each day. */
export const START_OF_DAY = "00:00";
export const END_OF_DAY = "23:59";

/** True for a 24-hour "HH:MM" time. */
export function isTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value ?? ""));
}

/** Start time choices: every 30 minutes from 00:00 to 23:30. */
export const TIME_CHOICES = Array.from({ length: 48 }, (_, index) => {
  const hours = String(Math.floor(index / 2)).padStart(2, "0");
  return `${hours}:${index % 2 ? "30" : "00"}`;
});

/** End time choices: the same, plus 23:59 for the end of the day. */
export const END_TIME_CHOICES = [...TIME_CHOICES, END_OF_DAY];

/**
 * A saved time as its 30-minute choice (rounded down), for showing on a
 * code's page. A saved end at 23:59 (the end of the day) stays 23:59.
 */
export function toTimeChoice(time, isEnd = false) {
  if (!isTime(time)) return isEnd ? END_OF_DAY : START_OF_DAY;
  if (isEnd && time >= "23:59") return END_OF_DAY;
  const [hours, minutes] = time.split(":");
  return `${hours}:${Number(minutes) < 30 ? "00" : "30"}`;
}

function safeZone(timeZone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return "UTC";
  }
}

/** How far the zone is ahead of UTC at a given instant, in ms. */
function zoneOffsetMs(timestamp, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(timestamp));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(timestamp / 1000) * 1000;
}

/**
 * "2026-11-30" + "18:30" in the shop's zone → ISO instant.
 * An end of 23:59 becomes 23:59:59, the very end of that day.
 */
export function shopDateTimeToIso(dateString, time, timeZone) {
  const zone = safeZone(timeZone);
  const [year, month, day] = dateString.split("-").map(Number);
  const [hours, minutes, seconds] =
    time === END_OF_DAY ? [23, 59, 59] : [...time.split(":").map(Number), 0];
  const wallClock = Date.UTC(year, month - 1, day, hours, minutes, seconds);
  // Two passes so dates next to a daylight-saving change land correctly.
  let instant = wallClock - zoneOffsetMs(wallClock, zone);
  instant = wallClock - zoneOffsetMs(instant, zone);
  return new Date(instant).toISOString();
}

/** ISO instant → "2026-11-30" as the date in the shop's zone. */
export function isoToShopDate(isoString, timeZone) {
  if (!isoString) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(isoString));
}

/** ISO instant → "18:30", the time in the shop's zone (seconds dropped). */
export function isoToShopTime(isoString, timeZone) {
  if (!isoString) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: safeZone(timeZone),
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(isoString));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get("hour")}:${get("minute")}`;
}
