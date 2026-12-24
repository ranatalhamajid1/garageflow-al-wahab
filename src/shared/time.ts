export const WORKSHOP_TIMEZONE = 'Asia/Karachi';

function getKarachiParts(date: Date): Record<string, string> {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: WORKSHOP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  if (map.hour === '24') {
    map.hour = '00';
  }
  return map;
}

export function karachiDateString(date: Date = new Date()): string {
  const p = getKarachiParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function karachiDateTimeString(date: Date = new Date()): string {
  const p = getKarachiParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

export function karachiHour(date: Date = new Date()): number {
  const p = getKarachiParts(date);
  return Number.parseInt(p.hour ?? '0', 10);
}

const WEEKDAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

export function karachiWeekdayAndMinutes(date: Date = new Date()): {
  weekday: (typeof WEEKDAY_NAMES)[number];
  minutesFromMidnight: number;
} {
  const p = getKarachiParts(date);
  const hour = Number.parseInt(p.hour ?? '0', 10);
  const minute = Number.parseInt(p.minute ?? '0', 10);
  const localMid = new Date(`${p.year}-${p.month}-${p.day}T12:00:00.000+05:00`);
  const dayIdx = localMid.getUTCDay();
  return {
    weekday: WEEKDAY_NAMES[dayIdx] ?? 'monday',
    minutesFromMidnight: hour * 60 + minute,
  };
}

/**
 * Converts a YYYY-MM-DD calendar date in Asia/Karachi (UTC+05:00, no DST)
 * into inclusive start and exclusive-end UTC ISO timestamps.
 */
export function karachiDayBoundsUtc(dateStr?: string): {
  dateStr: string;
  startIso: string;
  endIso: string;
} {
  const target = dateStr ?? karachiDateString(new Date());
  const start = new Date(`${target}T00:00:00.000+05:00`);
  if (Number.isNaN(start.getTime())) {
    throw new RangeError(`Invalid YYYY-MM-DD date string: ${target}`);
  }
  const end = new Date(`${target}T23:59:59.999+05:00`);
  return {
    dateStr: target,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T12:00:00.000+05:00`);
  base.setUTCDate(base.getUTCDate() + days);
  return karachiDateString(base);
}

/**
 * The first opening time from tomorrow on, as a `YYYY-MM-DDTHH:mm` value in Asia/Karachi.
 * Falls back to 11:00 tomorrow when no day is open.
 */
export function nextOpeningLocal(
  hours: Record<string, { open: string; close: string }>,
  closedDays: readonly string[],
  now: Date = new Date()
): string {
  const today = karachiDateString(now);
  for (let i = 1; i <= 7; i += 1) {
    const date = addDaysToDateString(today, i);
    const { weekday } = karachiWeekdayAndMinutes(new Date(`${date}T12:00:00.000+05:00`));
    const slot = hours[weekday];
    if (slot && !closedDays.includes(weekday)) return `${date}T${slot.open}`;
  }
  return `${addDaysToDateString(today, 1)}T11:00`;
}

/**
 * Normalizes Pakistani phone numbers into international digits for wa.me links.
 * E.g. 0300-1234567 -> 923001234567, +92 300 1234567 -> 923001234567.
 */
export function normalizePakistanPhoneForWhatsApp(phone: string | null | undefined): string | null {
  if (!phone) {
    return null;
  }
  let digits = phone.replace(/\D+/g, '');
  if (!digits) {
    return null;
  }
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith('3')) {
    digits = `92${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) {
    return null;
  }
  return digits;
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string
): string | null {
  const normalized = normalizePakistanPhoneForWhatsApp(phone);
  if (!normalized) {
    return null;
  }
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}
