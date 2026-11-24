// Offset of the time zone from UTC at the instant, in milliseconds.
function offsetMs(format: Intl.DateTimeFormat, ms: number) {
  const parts = Object.fromEntries(
    format.formatToParts(new Date(ms)).map(({ type, value }) => [type, value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  );
  return local - Math.floor(ms / 1000) * 1000;
}

function zoneFormat(timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// The learner's local day around the instant: its date and UTC bounds.
export function localDay(timeZone: string, nowMs: number) {
  let zone = timeZone;
  let format: Intl.DateTimeFormat;
  try {
    format = zoneFormat(zone);
  } catch {
    zone = 'UTC';
    format = zoneFormat(zone);
  }
  const local = new Date(nowMs + offsetMs(format, nowMs));
  const midnight = (dayOffset: number) => {
    const guess = Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + dayOffset,
    );
    const first = guess - offsetMs(format, guess);
    return guess - offsetMs(format, first);
  };
  return {
    timeZone: zone,
    date: local.toISOString().slice(0, 10),
    startMs: midnight(0),
    endMs: midnight(1),
  };
}
