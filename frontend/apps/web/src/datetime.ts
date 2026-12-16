// Everything in this app is India (IST, UTC+5:30, no DST). Timestamps are stored in UTC but
// must ALWAYS be shown in IST, and the taken-at inputs must be read AS IST regardless of the
// device timezone. These helpers are the single source of truth for that.
const IST = 'Asia/Kolkata';
const IST_OFFSET_MIN = 5 * 60 + 30; // +05:30

/** "14 Dec 2026, 6:30 pm" — date + time in IST. */
export const fmtIST = (iso?: string | null): string | null =>
  (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: IST, dateStyle: 'medium', timeStyle: 'short' }) : null);

/** "6:30 pm" — time only, in IST. */
export const fmtISTTime = (iso?: string | null): string =>
  (iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit' }) : '—');

/** "14 Dec" — short date, in IST. Accepts a full ISO or a YYYY-MM-DD date. */
export const fmtISTDate = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = iso.length <= 10 ? new Date(iso + 'T00:00:00+05:30') : new Date(iso);
  return d.toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short' });
};

/** "14 Dec 2026, 6:30 pm" (alias of fmtIST but never null → dash). */
export const dtIST = (iso?: string | null): string => fmtIST(iso) ?? '—';

/** A Date as IST wall-clock "YYYY-MM-DD HH:MM" for the taken-at / time-in inputs. */
export function istLocal(d: Date = new Date()): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** Current IST wall-clock as "YYYY-MM-DD HH:MM" for the taken-at input default. */
export const nowIST = (): string => istLocal();

/** A stored UTC ISO instant back to IST wall-clock "YYYY-MM-DD HH:MM" for editing. */
export const isoToIstLocal = (iso?: string | null): string => (iso ? istLocal(new Date(iso)) : '');

/** Interpret a "YYYY-MM-DD HH:MM" entry as IST wall-clock and return the UTC ISO instant. */
export function istLocalToIso(local: string): string {
  const m = local.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return new Date().toISOString();
  const n = (i: number) => Number(m[i] ?? 0);
  const utcMs = Date.UTC(n(1), n(2) - 1, n(3), n(4), n(5)) - IST_OFFSET_MIN * 60_000;
  return new Date(utcMs).toISOString();
}
