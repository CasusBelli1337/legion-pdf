/**
 * Dates as the attorney reads them, the one way the app writes them: "Dec 11,
 * 2026", and with the time "Dec 11, 2026, 3:05 PM". Always en-US, so the app
 * reads the same on every computer whatever its regional settings say – a
 * "12/11/2026" means two different days to two readers.
 */

const DAY: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

/** "Dec 11, 2026". */
export function plainDate(date: Date): string {
  return date.toLocaleDateString('en-US', DAY);
}

/** "Dec 11, 2026, 3:05 PM", in this computer's time zone. */
export function plainDateTime(date: Date): string {
  return date.toLocaleString('en-US', { ...DAY, ...TIME });
}
