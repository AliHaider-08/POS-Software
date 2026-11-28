export function displayDate(
  value: string,
  preferences: { date_format?: string; time_format?: string } = {},
) {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::\d{2})?)?$/.exec(value);
  if (!match) return value;
  const [, year, month, day, hour, minute] = match;
  const date =
    preferences.date_format === "YYYY-MM-DD"
      ? `${year}-${month}-${day}`
      : `${day}/${month}/${year}`;
  if (!hour) return date;
  const time =
    preferences.time_format === "12h"
      ? `${Number(hour) % 12 || 12}:${minute} ${Number(hour) >= 12 ? "PM" : "AM"}`
      : `${hour}:${minute}`;
  return `${date} ${time}`;
}
