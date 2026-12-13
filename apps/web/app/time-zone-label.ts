// The UTC offset of an IANA time zone at one instant, read from Intl, so it
// follows daylight saving time (Africa/Cairo is UTC+02:00 in winter and
// UTC+03:00 in summer).

const pad = (value: number) => String(value).padStart(2, '0');

/** 'UTC+02:00' for the zone at `at`. Throws a RangeError for an unknown zone. */
export function utcOffset(zone: string, at: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((entry) => entry.type === type)?.value);
  // The zone's wall clock read back as if it were UTC, minus the real instant.
  const wall = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  const instant = Math.floor(at.getTime() / 1000) * 1000;
  const minutes = Math.round((wall - instant) / 60000);
  const sign = minutes < 0 ? '-' : '+';
  const size = Math.abs(minutes);
  return `UTC${sign}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
}

/** 'Africa/Cairo (UTC+02:00)', or the plain name when the zone is unknown. */
export function timeZoneLabel(zone: string, at: Date): string {
  try {
    return `${zone} (${utcOffset(zone, at)})`;
  } catch {
    return zone;
  }
}
