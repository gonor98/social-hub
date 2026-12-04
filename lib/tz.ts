// Fechas en la zona horaria de cada marca, sin dependencias (Intl nativo).
// Funciona en Node y en el navegador. Ciudad de México no tiene horario de
// verano desde 2022, pero se calcula igual por si una marca usa otra zona.

export const DEFAULT_TZ = "America/Mexico_City";

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number; // 0-23
  minute: number;
  weekday: number; // 0=domingo … 6=sábado
  ymd: string; // "YYYY-MM-DD" local
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function safeTz(tz: string | undefined | null): string {
  if (!tz) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TZ;
  }
}

/** Partes de la fecha local de un instante en la zona dada. */
export function localParts(instant: Date | string, tz: string): LocalParts {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz(tz),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) parts[p.type] = p.value;
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  return {
    year,
    month,
    day,
    hour,
    minute: Number(parts.minute),
    weekday: WEEKDAYS[parts.weekday] ?? 0,
    ymd: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

/** Instante UTC (ISO) de una fecha y hora locales en la zona dada. */
export function zonedToUtcIso(ymd: string, hour: number, minute: number, tz: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  // Diferencia entre lo que esa hora UTC "parece" en la zona y lo pedido.
  const p = localParts(new Date(guess), tz);
  const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  let ts = guess - (seen - guess);
  // Segunda pasada por si el cambio de horario cae justo en medio.
  const p2 = localParts(new Date(ts), tz);
  const seen2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute);
  ts += guess - seen2;
  return new Date(ts).toISOString();
}

/** Suma días a una fecha "YYYY-MM-DD" (calendario, sin zona). */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** Día de la semana (0=domingo) de una fecha "YYYY-MM-DD". */
export function weekdayOf(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Días entre dos fechas "YYYY-MM-DD" (b - a). */
export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function isYmd(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

export const WEEKDAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export function hhmm(hour: number, minute = 0): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
