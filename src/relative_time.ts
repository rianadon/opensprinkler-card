// Each unit is used until the difference reaches the next one (Moment.js's thresholds):
// [unit, seconds in the unit, largest number of the unit to show]
const UNITS: [Intl.RelativeTimeFormatUnit, number, number][] = [
  ["second", 1, 45],
  ["minute", 60, 45],
  ["hour", 3600, 22],
  ["day", 86400, 26],
  ["month", 2629746, 11], // average month
  ["year", 31556952, Infinity],
];

/** A date as relative time from now in the given language, e.g. "in 5 hours", "tomorrow", "2 hours ago" */
export const relativeTime = (from: Date, locale: { language: string }, to = new Date()): string => {
  const secs = (from.getTime() - to.getTime()) / 1000;
  const [unit, size] = UNITS.find(([, size, max]) => Math.abs(secs) / size < max)!;
  return new Intl.RelativeTimeFormat(locale.language, { numeric: "auto" }).format(Math.round(secs / size), unit);
};
