import { describe, expect, it } from 'vitest';
import { formatPdfDate } from './pdf-date';

const PACIFIC = 'America/Los_Angeles';

/** The date as read, with its no-break spaces shown as plain ones. */
function date(raw: string | undefined, zone = PACIFIC): string | undefined {
  return formatPdfDate(raw, zone)?.replace(/\u00a0/g, ' ');
}

describe('PDF dates', () => {
  it("shows a stamp in the reader's own zone, and names the zone", () => {
    expect(date("D:20261211153000-08'00'")).toBe('Dec 11, 2026, 3:30 PM PST');
    expect(date('D:20261215005000Z')).toBe('Dec 14, 2026, 4:50 PM PST');
    expect(date("D:20240702153000+00'00'")).toBe('Jul 2, 2024, 8:30 AM PDT');
    expect(date("D:20261215123000+05'30'")).toBe('Dec 14, 2026, 11:00 PM PST');
    expect(date("D:20261215123000+05'30'", 'Asia/Kolkata')).toBe('Dec 15, 2026, 12:30 PM GMT+5:30');
  });

  it('keeps the time and its zone together when a narrow pane wraps the line', () => {
    expect(formatPdfDate("D:20261211153000-08'00'", PACIFIC)).toBe(
      'Dec 11, 2026, 3:30\u00a0PM\u00a0PST'
    );
  });

  it('never shifts a time the file did not give a zone for, and says so', () => {
    expect(date('D:202612151230')).toBe('Dec 15, 2026, 12:30 PM (time zone not recorded)');
  });

  it('keeps a bare date on its own day', () => {
    expect(date('D:20240102')).toBe('Jan 2, 2024');
    expect(date('D:20240102', 'Asia/Tokyo')).toBe('Jan 2, 2024');
  });

  it('hands back what it cannot read as a date', () => {
    expect(date('D:20241200')).toBe('D:20241200');
    expect(date('D:20240231')).toBe('D:20240231');
    expect(date('yesterday')).toBe('yesterday');
    expect(date(undefined)).toBeUndefined();
  });
});
