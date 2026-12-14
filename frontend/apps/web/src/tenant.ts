// Per-tenant subdomain detection.
//
//   bms.sribruhan.org            → null  (all-tenants admin console)
//   le.bms.sribruhan.org         → "le"  (scope the app to that society)
//   <slug>.bms.sribruhan.org     → "<slug>"
//   localhost / anything else    → null, unless ?tenant=<slug> is given (for local testing)
//
// The base domain can be overridden at build time with EXPO_PUBLIC_TENANT_BASE.

const BASE = (process.env.EXPO_PUBLIC_TENANT_BASE || 'bms.sribruhan.org').toLowerCase();

export function tenantSlug(): string | null {
  if (typeof window === 'undefined' || !window.location) return null;

  // Test override — works on localhost where there is no real subdomain.
  try {
    const override = new URLSearchParams(window.location.search).get('tenant');
    if (override) return override.trim().toLowerCase() || null;
  } catch {
    /* ignore */
  }

  const host = window.location.hostname.toLowerCase();
  const suffix = `.${BASE}`;
  if (host === BASE || !host.endsWith(suffix)) return null; // apex or unrelated → all tenants

  const label = host.slice(0, host.length - suffix.length);
  if (!label || label.includes('.') || label === 'www') return null; // only a single leftmost label
  return label;
}
