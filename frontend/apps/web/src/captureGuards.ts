import type { ReadingItemOut } from '@rwa/api';

// Mirror of the capture screens' helpers (kept local so this has no React deps).
const isDiff = (it: ReadingItemOut) => it.attrs?.is_diff !== false;
const needsStart = (it: ReadingItemOut) =>
  it.attrs?.is_diff === true && (it.last_value == null || it.last_value === '');
const lbl = (it: ReadingItemOut) => (it.label && it.label.trim()) || it.subject_label || it.metric;

/**
 * Pre-submit sanity check for a reading round. Returns a confirm-message describing anything
 * suspicious, or null when the round looks fine.
 *
 *  • Cumulative meter (is_diff) whose new value is ≤ its last reading → stuck or mis-keyed: a
 *    cumulative register only goes up. This is what let the HT round save a stale/previous value.
 *  • Diesel tank/barrel stock that went UP → a refill. If it is not logged in Diesel Receipts the
 *    derived consumption (opening + received − closing) is understated.
 */
export function captureWarnings(items: ReadingItemOut[], vals: Record<string, string>): string | null {
  const notAdvanced: string[] = [];
  const refilled: string[] = [];
  for (const it of items) {
    const raw = (vals[it.id] ?? '').trim();
    if (raw === '') continue;
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    const last = it.last_value != null && it.last_value !== '' ? Number(it.last_value) : null;
    if (last == null) continue;
    const role = (it.attrs as { ele_role?: string } | null)?.ele_role;
    if (role === 'diesel_tank' || role === 'diesel_barrels') {
      if (n > last) refilled.push(lbl(it));
    } else if (isDiff(it) && !needsStart(it) && n <= last) {
      notAdvanced.push(lbl(it));
    }
  }
  if (!notAdvanced.length && !refilled.length) return null;
  const parts: string[] = [];
  if (notAdvanced.length)
    parts.push(
      `These meters did NOT increase vs the last reading (a cumulative meter should only go up — looks stuck or mis-keyed):\n  • ${notAdvanced.join('\n  • ')}`,
    );
  if (refilled.length)
    parts.push(
      `Diesel stock went UP (a refill?). Log it in Diesel Receipts or the day's consumption will be understated:\n  • ${refilled.join('\n  • ')}`,
    );
  return `${parts.join('\n\n')}\n\nSubmit anyway?`;
}
