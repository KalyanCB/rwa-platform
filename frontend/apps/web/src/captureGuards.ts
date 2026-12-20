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
 *  • TOTAL diesel stock (all tanks + reserve barrels) that went UP → a real refill/purchase. A
 *    single tank rising is just an internal barrel→tank transfer (nets to zero in the total), so we
 *    only flag when the SUM rises — then a Diesel Receipt should be logged, else consumption
 *    (opening + received − closing) is understated. Refills are occasional, so this rarely fires.
 */
export function captureWarnings(items: ReadingItemOut[], vals: Record<string, string>): string | null {
  const notAdvanced: string[] = [];
  let dieselNew = 0;
  let dieselLast = 0;
  let dieselEntered = false;
  let dieselComplete = true;
  for (const it of items) {
    const raw = (vals[it.id] ?? '').trim();
    const last = it.last_value != null && it.last_value !== '' ? Number(it.last_value) : null;
    const role = (it.attrs as { ele_role?: string } | null)?.ele_role;
    if (role === 'diesel_tank' || role === 'diesel_barrels') {
      const n = Number(raw);
      if (raw === '' || !Number.isFinite(n) || last == null) { dieselComplete = false; continue; }
      dieselEntered = true;
      dieselNew += n;
      dieselLast += last;
      continue;
    }
    if (raw === '') continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || last == null) continue;
    if (isDiff(it) && !needsStart(it) && n <= last) notAdvanced.push(lbl(it));
  }
  // >1 L tolerance so dip rounding doesn't trip the refill warning.
  const refilled = dieselEntered && dieselComplete && dieselNew > dieselLast + 1;
  if (!notAdvanced.length && !refilled) return null;
  const parts: string[] = [];
  if (notAdvanced.length)
    parts.push(
      `These meters did NOT increase vs the last reading (a cumulative meter should only go up — looks stuck or mis-keyed):\n  • ${notAdvanced.join('\n  • ')}`,
    );
  if (refilled)
    parts.push(
      `Total diesel stock went UP by ~${Math.round(dieselNew - dieselLast)} L vs the last reading. If diesel was purchased, log it in Diesel Receipts — otherwise the day's consumption will be understated.`,
    );
  return `${parts.join('\n\n')}\n\nSubmit anyway?`;
}
