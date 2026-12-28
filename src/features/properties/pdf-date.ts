/**
 * A PDF date ("D:20241211153000-08'00'") the way an attorney reads a date:
 * "Dec 11, 2026, 3:30 PM PST" – in this computer's time zone, with the zone
 * named, so a stamp made in UTC or New York is not misread as local time.
 */

/** D:YYYYMMDDHHmmSS then the zone: Z, or +HH'mm' / -HH'mm'. Every part after the year is optional. */
const PDF_DATE =
  /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:\d{2})?(Z|[+-]\d{2}(?:'?\d{2})?)?/;

/** Minutes east of UTC that the file's zone names. */
function offsetMinutes(zone: string): number {
  if (zone === 'Z') return 0;
  const [, sign = '+', hours = '00', minutes = '00'] = /^([+-])(\d{2})'?(\d{2})?/.exec(zone) ?? [];
  const total = Number(hours) * 60 + Number(minutes);
  return sign === '-' ? -total : total;
}

function partsOf(date: Date, options: Intl.DateTimeFormatOptions): Map<string, string> {
  const parts = new Intl.DateTimeFormat('en-US', options).formatToParts(date);
  return new Map(parts.map((part) => [part.type, part.value]));
}

/** "Dec 11, 2026" – built from parts so the spacing never depends on the ICU version. */
function dayText(parts: Map<string, string>): string {
  return `${parts.get('month')} ${parts.get('day')}, ${parts.get('year')}`;
}

/** No-break spaces: in a narrow pane "3:04 PM PST" wraps as one, never "PM" / "PST". */
const KEEP = '\u00a0';

function clockText(parts: Map<string, string>): string {
  return `${parts.get('hour')}:${parts.get('minute')}${KEEP}${parts.get('dayPeriod')}`;
}

interface Recorded {
  /** The wall-clock reading in the file, as if it were UTC. */
  wall: Date;
  hasTime: boolean;
  zone: string | undefined;
}

/** Year, month (0-based), day, hour, minute as a UTC instant – or null for "February 31". */
function utcOf(fields: readonly number[]): Date | null {
  const [y = 0, mo = 0, d = 0, h = 0, mi = 0] = fields;
  const wall = new Date(Date.UTC(y, mo, d, h, mi));
  // Date.UTC rolls an impossible date over into the next month; one that does not survive the trip is not a date.
  const back = [
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
  ];
  return back.every((value, index) => value === fields[index]) ? wall : null;
}

function readRecorded(raw: string): Recorded | null {
  const parts = PDF_DATE.exec(raw);
  if (parts === null) return null;
  const [, year, month = '01', day = '01', hour, minute = '00', zone] = parts;
  const wall = utcOf([
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour ?? 0),
    Number(minute),
  ]);
  return wall === null ? null : { wall, hasTime: hour !== undefined, zone };
}

/**
 * The date in `timeZone` (this computer's zone when left out). A file that
 * records a time without its zone gives no way to convert it, so the time is
 * shown as written and says so; a date with no time is never shifted a day.
 */
export function formatPdfDate(raw: string | undefined, timeZone?: string): string | undefined {
  if (raw === undefined) return undefined;
  const recorded = readRecorded(raw);
  if (recorded === null) return raw;
  const asWritten = { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' } as const;
  if (!recorded.hasTime) return dayText(partsOf(recorded.wall, asWritten));
  if (recorded.zone === undefined) {
    const parts = partsOf(recorded.wall, { ...asWritten, hour: 'numeric', minute: '2-digit' });
    return `${dayText(parts)}, ${clockText(parts)} (time zone not recorded)`;
  }
  const instant = new Date(recorded.wall.getTime() - offsetMinutes(recorded.zone) * 60_000);
  const parts = partsOf(instant, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  return `${dayText(parts)}, ${clockText(parts)}${KEEP}${parts.get('timeZoneName')}`;
}
