import type { GlanceOut } from '@rwa/api';
import { LE_LOGO_DATA_URI } from './brandLogo';

// Beautified, self-contained "At a Glance" report. Opens in its own tab as plain HTML (independent
// of the app's React Native Web styles) so it prints cleanly to A4 and screenshots well for WhatsApp.
// On screen it renders as a phone-width card (screenshot-ready); @media print expands it to A4 with
// a two-column section grid. Each discipline has one icon + accent colour used consistently.

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number | null | undefined, unit = '', d = 0) =>
  v == null ? '—' : `${Number(v).toLocaleString('en-IN', { maximumFractionDigits: d })}${unit ? ` ${unit}` : ''}`;
const hrs = (mins: number | null | undefined) => {
  if (mins == null) return '—';
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

// One icon + accent colour per discipline — reused in the KPI strip, the attention chips and headers.
const SEC = {
  eb: { icon: '⚡', color: '#B5730F' },
  dg: { icon: '🔌', color: '#C2560F' },
  diesel: { icon: '🛢️', color: '#8A5A2B' },
  water: { icon: '💧', color: '#1C6EA4' },
  fireTank: { icon: '🧯', color: '#0F7E6A' },
  fireAlarm: { icon: '🚨', color: '#C0392B' },
  lifts: { icon: '🛗', color: '#5A6B7B' },
  stp: { icon: '♻️', color: '#4B8B3B' },
  gas: { icon: '🔥', color: '#9A6A1E' },
  hk: { icon: '🧹', color: '#0E8A6E' },
  staff: { icon: '👷', color: '#A24A6B' },
} as const;

type Status = 'warn' | 'alert' | 'ok';
type RowT = [string, string, boolean?, Status?];
const rows = (items: RowT[]) =>
  items
    .map(([k, v, strong, status]) =>
      `<div class="row${strong ? ' strong' : ''}${status ? ` r-${status}` : ''}"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`,
    )
    .join('');
const section = (title: string, body: string, meta?: { icon: string; color: string }) =>
  `<section class="card"${meta ? ` style="border-left:3px solid ${meta.color}"` : ''}>` +
  `<h2${meta ? ` style="color:${meta.color}"` : ''}>${meta ? `${meta.icon} ` : ''}${esc(title)}</h2>${body}</section>`;
const kpi = (icon: string, label: string, value: string, sub: string, color: string) =>
  `<div class="kpi"><div class="kpiVal" style="color:${color}">${esc(value)}</div>` +
  `<div class="kpiLbl">${esc(icon)} ${esc(label)}</div>${sub ? `<div class="kpiSub">${esc(sub)}</div>` : ''}</div>`;

export function glanceReportHtml(g: GlanceOut, societyName?: string): string {
  const isPeriod = g.period === 'week' || g.period === 'month';
  const kind = g.period === 'week' ? 'Weekly' : g.period === 'month' ? 'Monthly' : 'Daily';

  const alarmVal = (a: GlanceOut['fire_alarm'][number]) => {
    const base = isPeriod
      ? a.count > 0 ? `${a.count} day${a.count === 1 ? '' : 's'} activated` : 'NIL'
      : a.status === 'activated' ? 'ACTIVATED' : a.status === 'unknown' ? '—' : 'NIL';
    const active = isPeriod ? a.count > 0 : a.status === 'activated';
    return active && a.note ? `${base} · ${a.note}` : base;
  };
  const alarmActive = (a: GlanceOut['fire_alarm'][number]) => (isPeriod ? a.count > 0 : a.status === 'activated');

  const pct = g.eb.total_units && g.eb.common_units != null
    ? `${Math.round((g.eb.common_units / g.eb.total_units) * 100)}% common`
    : '';

  const hk = g.housekeeping;
  const hkPct = hk.spots_total ? Math.round(((hk.spots_covered ?? 0) / hk.spots_total) * 100) : null;
  const hkSupShort = hk.towers_total != null && hk.towers_signed != null && hk.towers_signed < hk.towers_total;

  // ── Needs-attention flags (what gets "ambered / reddened out") ───────────────
  type Flag = { level: 'alert' | 'warn'; icon: string; label: string; detail: string };
  const flags: Flag[] = [];
  g.fire_alarm.filter(alarmActive).forEach((a) =>
    flags.push({ level: 'alert', icon: SEC.fireAlarm.icon, label: `Fire alarm — ${a.block}`, detail: a.note ?? '' }));
  if (g.gas.total && g.gas.reserve === 0)
    flags.push({ level: 'alert', icon: SEC.gas.icon, label: 'Gas reserve empty', detail: `${n(g.gas.total)} cyl total` });
  if (g.gas.pressure_low && g.gas.min_pressure != null)
    flags.push({ level: 'alert', icon: SEC.gas.icon, label: `Gas pressure low`, detail: `${g.gas.min_pressure} ${g.gas.pressure_unit}` });
  g.deployment.lines.filter((l) => l.tracked && l.present != null && (l.short ?? 0) > 0).forEach((l) =>
    flags.push({ level: 'warn', icon: SEC.staff.icon, label: `${l.label} short by ${l.short}`, detail: `${l.present}/${l.agreed} on duty` }));
  g.deployment.lines.filter((l) => l.tracked && l.present == null).forEach((l) =>
    flags.push({ level: 'warn', icon: SEC.staff.icon, label: `${l.label} — no sheet`, detail: 'not filled yet' }));
  if (hkPct != null && hkPct < 70)
    flags.push({ level: 'warn', icon: SEC.hk.icon, label: `HK coverage ${hkPct}%`, detail: `${hk.spots_covered}/${hk.spots_total} spots` });
  if (hkSupShort)
    flags.push({ level: 'warn', icon: SEC.hk.icon, label: `HK supervision ${hk.towers_signed}/${hk.towers_total} towers`, detail: 'not all signed off' });
  if ((hk.open_fixes ?? 0) > 0)
    flags.push({ level: 'warn', icon: SEC.hk.icon, label: `${hk.open_fixes} open HK fix${hk.open_fixes === 1 ? '' : 'es'}`, detail: '' });
  if (g.stp.bypass != null && g.stp.bypass > 0)
    flags.push({ level: 'warn', icon: SEC.stp.icon, label: `STP bypass ${n(g.stp.bypass, 'KL')}`, detail: 'untreated discharge' });
  if (g.lifts.passenger_working != null && g.lifts.passenger_total != null && g.lifts.passenger_working < g.lifts.passenger_total)
    flags.push({ level: 'warn', icon: SEC.lifts.icon, label: `${g.lifts.passenger_total - g.lifts.passenger_working} passenger lift(s) down`, detail: `${g.lifts.passenger_working}/${g.lifts.passenger_total} working` });
  if (g.lifts.service_working != null && g.lifts.service_total != null && g.lifts.service_working < g.lifts.service_total)
    flags.push({ level: 'warn', icon: SEC.lifts.icon, label: `${g.lifts.service_total - g.lifts.service_working} service lift(s) down`, detail: `${g.lifts.service_working}/${g.lifts.service_total} working` });

  const hasAlert = flags.some((f) => f.level === 'alert');
  const attnClass = flags.length === 0 ? 'ok' : hasAlert ? 'alert' : 'warn';
  const attnBody = flags.length === 0
    ? '<div class="aItem"><span class="dot ok"></span><span class="aLbl">All clear — no exceptions flagged.</span></div>'
    : flags.map((f) =>
        `<div class="aItem"><span class="dot ${f.level}"></span><span class="aLbl ${f.level}">${esc(f.icon)} ${esc(f.label)}</span>${f.detail ? `<span class="aDet">${esc(f.detail)}</span>` : ''}</div>`).join('');

  // ── Deployment rows (staff shortages ambered inline) ─────────────────────────
  const deployBody = g.deployment.lines.length === 0
    ? '<div class="empty">No service contracts configured.</div>'
    : rows([
        ...g.deployment.lines.map((l): RowT => {
          const short = l.tracked && l.present != null && (l.short ?? 0) > 0;
          const missing = l.tracked && l.present == null;
          const v = !l.tracked
            ? `${l.agreed} agreed (ref)`
            : l.present == null
              ? (isPeriod ? `0/${l.days_total}d · agreed ${l.agreed}` : `no sheet · agreed ${l.agreed}`)
              : `${l.present}/${l.agreed}${l.short ? ` · ${l.short} short` : ' ✓'}${isPeriod ? ` (${l.days_filled}/${l.days_total}d)` : ''}`;
          return [l.label, v, false, short ? 'warn' : missing ? 'warn' : l.tracked && l.present != null ? 'ok' : undefined];
        }),
        ['Total on duty',
          g.deployment.total_present == null
            ? `agreed ${g.deployment.total_agreed}`
            : `${g.deployment.total_present}/${g.deployment.total_agreed}`,
          true],
      ]);

  // ── Housekeeping section (per-tower bars + supervision + plan list) ───────────
  const towerBar = (t: GlanceOut['housekeeping']['towers'][number]) => {
    const p = t.total ? Math.round((t.covered / t.total) * 100) : 0;
    const col = p >= 100 ? '#2E8B4F' : p >= 50 ? SEC.hk.color : '#C58A1A';
    return `<div class="tw"><span class="twName">${esc(t.tower)}</span>` +
      `<span class="twBar"><span style="width:${p}%;background:${col}"></span></span>` +
      `<span class="twVal">${t.covered}/${t.total}</span>` +
      `<span class="twSign ${t.signed_off ? 'yes' : 'no'}">${t.signed_off ? '✓' : '—'}</span></div>`;
  };
  const planList = [
    hk.daily_names.length ? `<div><b>Daily (${hk.daily ?? 0}):</b> ${esc(hk.daily_names.join(' · '))}</div>` : '',
    `<div><b>Weekly (${hk.weekly ?? 0} of ${(hk.weekly ?? 0) + 6 - (hk.weekly ?? 0) || ''}):</b> ${hk.weekly_names.length ? esc(hk.weekly_names.join(' · ')) : '<i>none planned</i>'}</div>`,
    hk.monthly_names.length ? `<div><b>Monthly (${hk.monthly ?? 0}):</b> ${esc(hk.monthly_names.join(' · '))}</div>` : '',
  ].filter(Boolean).join('');
  const hkHasData = (hk.spots_total ?? 0) > 0 || hk.planned != null;
  const hkBody = !hkHasData
    ? '<div class="empty">No housekeeping rounds.</div>'
    : rows([
        ['Activities planned', `${hk.planned ?? '—'}/${hk.plan_total ?? '—'}${hk.frozen ? ' 🔒' : ''}`],
        ['Spots taken up', hkPct == null ? '—' : `${hk.spots_covered}/${hk.spots_total} · ${hkPct}%`, false,
          hkPct == null ? undefined : hkPct < 70 ? 'warn' : 'ok'],
        ['Supervision (towers signed)', `${hk.towers_signed ?? '—'}/${hk.towers_total ?? '—'}`, false,
          hk.towers_total == null ? undefined : hkSupShort ? 'warn' : 'ok'],
        ['Open fixes', n(hk.open_fixes), false, (hk.open_fixes ?? 0) > 0 ? 'warn' : undefined],
      ]) +
      (hk.towers.length ? `<div class="twHead">Tower coverage · sign-off</div><div class="hkTowers">${hk.towers.map(towerBar).join('')}</div>` : '') +
      (planList ? `<div class="hkPlan">${planList}</div>` : '');

  const body = [
    section('EB Consumption', rows([
      ['KVA recorded (peak)', n(g.eb.kva_recorded)],
      ['Flats consumption', n(g.eb.flats_units, 'units')],
      ['Common-area consumption', n(g.eb.common_units, 'units')],
      ['Total EB consumption', n(g.eb.total_units, 'units'), true],
    ]), SEC.eb),
    section('Power Failure & DG', rows([
      ['Power failure', g.power.had_failure ? 'Yes' : 'No', false, g.power.had_failure ? 'warn' : 'ok'],
      ['Total outage / DG running', hrs(g.power.outage_minutes)],
      ['DG units generated', n(g.power.dg_units, 'units'), true],
    ]), SEC.dg),
    section('Diesel (litres)', rows([
      ['Opening stock', n(g.diesel.opening, 'L')],
      ['Received', n(g.diesel.received, 'L')],
      ['Consumed', n(g.diesel.consumed, 'L')],
      ['Closing (available)', n(g.diesel.closing, 'L'), true],
      ...g.diesel.per_dg.map((p): RowT => [`• ${p.name}`, n(p.litres, 'L')]),
      ['Available in DG sets', n(g.diesel.in_dg_sets, 'L')],
      ['Reserve Barrels', n(g.diesel.in_barrels, 'L')],
    ]), SEC.diesel),
    section('Water (KL)', rows([
      ['Previous stock', n(g.water.previous_stock, 'KL')],
      ['Manjeera received', n(g.water.manjeera_received, 'KL')],
      ['Borewell received', n(g.water.borewell_received, 'KL')],
      ['Tanker received', n(g.water.tanker_received, 'KL')],
      ['Present stock', n(g.water.present_stock, 'KL')],
      ['Total consumption', n(g.water.total_consumption, 'KL'), true],
    ]), SEC.water),
    section('Fire Tanks (KL)', g.water.fire_tanks.length
      ? rows(g.water.fire_tanks.map((t): RowT => [t.block, n(t.kl, 'KL')]))
      : '<div class="empty">No fire-tank readings.</div>', SEC.fireTank),
    section(isPeriod ? 'Fire Alarm (period)' : 'Fire Alarm', g.fire_alarm.length
      ? rows(g.fire_alarm.map((a): RowT => [a.block, alarmVal(a), false, alarmActive(a) ? 'alert' : undefined]))
      : '<div class="empty">No fire-alarm readings.</div>', SEC.fireAlarm),
    section('Lifts', rows([
      ['Passenger lifts working', g.lifts.passenger_working == null ? '—' : `${g.lifts.passenger_working}/${g.lifts.passenger_total ?? '?'}`, false,
        g.lifts.passenger_working != null && g.lifts.passenger_total != null ? (g.lifts.passenger_working < g.lifts.passenger_total ? 'warn' : 'ok') : undefined],
      ['Service lifts working', g.lifts.service_working == null ? '—' : `${g.lifts.service_working}/${g.lifts.service_total ?? '?'}`, false,
        g.lifts.service_working != null && g.lifts.service_total != null ? (g.lifts.service_working < g.lifts.service_total ? 'warn' : 'ok') : undefined],
    ]), SEC.lifts),
    section('STP (KL)', rows([
      ['Total water received', n(g.stp.inlet_received, 'KL')],
      ['Total water used', n(g.stp.outlet_used, 'KL'), true],
      ['Bypass', g.stp.bypass == null ? '—' : n(g.stp.bypass, 'KL'), false, (g.stp.bypass ?? 0) > 0 ? 'warn' : undefined],
    ]), SEC.stp),
    section('Gas Bank (cylinders)', (g.gas.total != null || g.gas.min_pressure != null)
      ? rows([
          ['Active (in use)', n(g.gas.active, 'cyl')],
          ['Reserve (standby + full)', n(g.gas.reserve, 'cyl'), false, g.gas.total && g.gas.reserve === 0 ? 'alert' : undefined],
          ['Empty', n(g.gas.empty, 'cyl')],
          ['Total', n(g.gas.total, 'cyl'), true],
          [isPeriod ? 'Purchased (period)' : 'Purchased today', n(g.gas.purchased, 'cyl')],
          ['Min manifold pressure', g.gas.min_pressure == null ? '—'
            : `${g.gas.min_pressure} ${g.gas.pressure_unit}${g.gas.pressure_low ? ' ⚠ low' : ''}`, false, g.gas.pressure_low ? 'alert' : undefined],
          ['Basement status', g.gas.basement_status ?? '—'],
        ])
      : '<div class="empty">No gas readings.</div>', SEC.gas),
    section(isPeriod ? 'Housekeeping (latest day)' : 'Housekeeping', hkBody, SEC.hk),
    section(isPeriod ? 'Staff Deployment (avg/day)' : 'Staff Deployment', deployBody, SEC.staff),
  ].join('');

  const generated = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  // Concise WhatsApp-friendly text, used when image share isn't available (and as the share caption).
  const shareTitle = `${societyName ?? 'Society'} — At a Glance — ${g.label}`;
  const shareText = [
    `*${societyName ?? 'Society'} — At a Glance*`,
    g.label,
    '',
    ...(flags.length ? [`⚠ Attention: ${flags.map((f) => f.label).join(' · ')}`, ''] : []),
    `⚡ EB total: ${n(g.eb.total_units, 'units')}${pct ? ` (${pct})` : ''}`,
    `🔌 DG: ${n(g.power.dg_units, 'units')}${g.power.had_failure ? ` · outage ${hrs(g.power.outage_minutes)}` : ' · no power cut'}`,
    `🛢 Diesel: ${n(g.diesel.consumed, 'L')} used · ${n(g.diesel.closing, 'L')} left`,
    `💧 Water: ${n(g.water.total_consumption, 'KL')} used`,
    `♻ STP: ${n(g.stp.outlet_used, 'KL')} used`,
    `🔥 Gas: ${n(g.gas.reserve, 'cyl')} reserve${g.gas.min_pressure != null ? ` · ${g.gas.min_pressure} ${g.gas.pressure_unit}${g.gas.pressure_low ? ' ⚠' : ''}` : ''}`,
    `🧹 HK: ${hkPct == null ? '—' : `${hk.spots_covered}/${hk.spots_total} spots (${hkPct}%)`} · ${hk.towers_signed ?? '—'}/${hk.towers_total ?? '—'} towers signed`,
    `👷 Staff: ${g.deployment.total_present == null ? `agreed ${g.deployment.total_agreed}` : `${g.deployment.total_present}/${g.deployment.total_agreed} on duty`}`,
  ].join('\n');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(societyName ?? 'Society')} — At a Glance — ${esc(g.label)}</title>
<style>
  :root{ --ink:#3c3833; --muted:#8c8378; --line:#ece6de; --accent:#A85F32; --accentSoft:#f6ebe0; --bg:#f1ece6;
         --warn:#B5730F; --warnBg:#fdf4e3; --alert:#C0392B; --alertBg:#fbe9e7; --ok:#2E8B4F; }
  *{ box-sizing:border-box; margin:0; padding:0; }
  body{ font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; color:var(--ink); background:var(--bg); -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .toolbar{ position:sticky; top:0; display:flex; gap:10px; justify-content:center; padding:12px; background:rgba(255,255,255,.9); backdrop-filter:blur(6px); border-bottom:1px solid var(--line); z-index:5; }
  .toolbar button{ font:inherit; font-weight:700; cursor:pointer; border:0; border-radius:9px; padding:10px 18px; }
  .btnShare{ background:#1aa64b; color:#fff; }
  .btnPrint{ background:var(--accent); color:#fff; }
  .btnClose{ background:#fff; color:var(--ink); border:1px solid var(--line); }
  .hint{ text-align:center; color:var(--muted); font-size:12px; padding:0 16px 6px; }
  .sheet{ max-width:460px; margin:16px auto 40px; background:#fff; border-radius:14px; box-shadow:0 2px 16px rgba(60,45,30,.12); overflow:hidden; }
  header.rep{ padding:14px 22px 12px; border-bottom:3px solid var(--accent); display:flex; align-items:center; justify-content:space-between; gap:12px; }
  .brand{ height:40px; width:auto; display:block; flex:0 0 auto; }
  .hMeta{ display:flex; flex-direction:column; align-items:flex-end; gap:5px; text-align:right; }
  .hSub{ color:var(--muted); font-size:12px; font-weight:600; }
  .hKind{ display:inline-block; font-size:11px; font-weight:800; letter-spacing:.6px; text-transform:uppercase; color:var(--accent); background:var(--accentSoft); padding:4px 11px; border-radius:999px; }
  .attn{ padding:11px 18px; border-bottom:1px solid var(--line); }
  .attn.warn{ background:var(--warnBg); } .attn.alert{ background:var(--alertBg); } .attn.ok{ background:#eef7f0; }
  .attnHd{ font-size:10.5px; font-weight:800; letter-spacing:.6px; text-transform:uppercase; margin-bottom:7px; }
  .attn.warn .attnHd{ color:var(--warn); } .attn.alert .attnHd{ color:var(--alert); } .attn.ok .attnHd{ color:var(--ok); }
  .aItem{ display:flex; align-items:center; gap:8px; font-size:13px; padding:2px 0; }
  .dot{ width:8px; height:8px; border-radius:50%; flex:0 0 8px; }
  .dot.warn{ background:var(--warn); } .dot.alert{ background:var(--alert); } .dot.ok{ background:var(--ok); }
  .aLbl{ font-weight:700; } .aLbl.warn{ color:var(--warn); } .aLbl.alert{ color:var(--alert); }
  .aDet{ color:var(--muted); font-size:12px; }
  .kpis{ display:grid; grid-template-columns:repeat(2,1fr); gap:1px; background:var(--line); border-bottom:1px solid var(--line); }
  .kpi{ background:#fff; padding:12px 14px; }
  .kpiVal{ font-size:19px; font-weight:800; }
  .kpiLbl{ font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; letter-spacing:.4px; margin-top:2px; }
  .kpiSub{ font-size:11px; color:var(--muted); margin-top:1px; }
  .cards{ padding:14px; display:grid; grid-template-columns:1fr; gap:12px; }
  .card{ border:1px solid var(--line); border-radius:11px; padding:11px 13px; break-inside:avoid; }
  .card h2{ font-size:11.5px; font-weight:800; text-transform:uppercase; letter-spacing:.5px; margin-bottom:6px; }
  .row{ display:flex; justify-content:space-between; gap:12px; padding:5px 0; border-top:1px solid var(--line); font-size:13px; }
  .row:first-of-type{ border-top:0; }
  .row .k{ color:var(--muted); }
  .row .v{ font-weight:700; text-align:right; }
  .row.strong .k{ color:var(--ink); font-weight:800; }
  .row.strong .v{ font-weight:800; }
  .row.r-warn{ background:var(--warnBg); margin:0 -13px; padding-left:13px; padding-right:13px; }
  .row.r-warn .v{ color:var(--warn); }
  .row.r-alert{ background:var(--alertBg); margin:0 -13px; padding-left:13px; padding-right:13px; }
  .row.r-alert .v{ color:var(--alert); }
  .row.r-ok .v{ color:var(--ok); }
  .twHead,.hkPlan b{ color:var(--muted); }
  .twHead{ font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.4px; margin:9px 0 5px; }
  .hkTowers{ display:flex; flex-direction:column; gap:5px; }
  .tw{ display:flex; align-items:center; gap:8px; font-size:12.5px; }
  .twName{ flex:0 0 108px; }
  .twBar{ flex:1; height:7px; background:var(--line); border-radius:4px; overflow:hidden; }
  .twBar>span{ display:block; height:100%; }
  .twVal{ flex:0 0 42px; text-align:right; color:var(--muted); font-size:12px; }
  .twSign{ flex:0 0 16px; text-align:center; font-weight:800; }
  .twSign.yes{ color:var(--ok); } .twSign.no{ color:var(--muted); }
  .hkPlan{ margin-top:9px; font-size:12px; line-height:1.7; color:var(--ink); border-top:1px solid var(--line); padding-top:7px; }
  .hkPlan i{ color:var(--muted); }
  .empty{ color:var(--muted); font-style:italic; font-size:12.5px; padding:3px 0; }
  footer.rep{ padding:12px 16px 20px; color:var(--muted); font-size:11px; text-align:center; font-style:italic; }
  @media print{
    @page{ size:A4; margin:12mm; }
    body{ background:#fff; }
    .toolbar,.hint{ display:none !important; }
    .sheet{ max-width:none; margin:0; box-shadow:none; border-radius:0; }
    .cards{ grid-template-columns:1fr 1fr; gap:10px; padding:14px 0 0; }
    header.rep{ padding:0 0 12px; }
    .kpis{ margin-top:12px; grid-template-columns:repeat(4,1fr); }
  }
</style></head>
<body>
  <div class="toolbar">
    <button class="btnShare" onclick="shareReport()">📤 Share</button>
    <button class="btnPrint" onclick="window.print()">🖨 Print / Save PDF</button>
    <button class="btnClose" onclick="window.close()">Close</button>
  </div>
  <div class="hint">“Share” sends the report as an image to WhatsApp or another app · “Print / Save PDF” makes an A4 PDF for email.</div>
  <div class="sheet">
    <header class="rep">
      <img class="brand" src="${LE_LOGO_DATA_URI}" alt="${esc(societyName ?? 'Society')}">
      <div class="hMeta">
        <span class="hKind">${esc(g.label)}</span>
        <span class="hSub">${esc(kind)} Operations Report · At a Glance</span>
      </div>
    </header>
    <div class="attn ${attnClass}">
      <div class="attnHd">${flags.length === 0 ? '✓ Status' : '⚠ Needs attention'}</div>
      ${attnBody}
    </div>
    <div class="kpis">
      ${kpi(SEC.eb.icon, 'Total EB', n(g.eb.total_units), pct, SEC.eb.color)}
      ${kpi(SEC.dg.icon, 'DG units', n(g.power.dg_units), g.power.had_failure ? hrs(g.power.outage_minutes) : '', SEC.dg.color)}
      ${kpi(SEC.water.icon, 'Water used', n(g.water.total_consumption, 'KL'), '', SEC.water.color)}
      ${kpi(SEC.diesel.icon, 'Diesel left', n(g.diesel.closing, 'L'), '', SEC.diesel.color)}
    </div>
    <div class="cards">${body}</div>
    <footer class="rep">Auto-compiled from the daily forms · generated ${esc(generated)}<br>Blank rows (—) mean that form hasn’t been filled for this period yet.</footer>
  </div>
  <script>
    var REPORT_TITLE=${JSON.stringify(shareTitle)};
    var REPORT_TEXT=${JSON.stringify(shareText)};
    // Render the report card to a PNG (no libraries: HTML → SVG foreignObject → canvas) and hand it
    // to the OS share sheet, so the FM can pick a WhatsApp group with the image already attached.
    async function shareImage(){
      if(!navigator.canShare) throw new Error('nocanshare');
      var sheet=document.querySelector('.sheet');
      var styleEl=document.querySelector('style');
      var css=styleEl?styleEl.textContent:'';
      var w=sheet.offsetWidth, h=sheet.scrollHeight;
      // XMLSerializer (not .outerHTML) so the markup is well-formed XML for the SVG foreignObject
      // (void tags self-closed, entities escaped) — .outerHTML gives HTML5 serialization that fails to decode.
      var sheetXml=new XMLSerializer().serializeToString(sheet);
      var inner='<div xmlns="http://www.w3.org/1999/xhtml"><style>'+css+'</style>'+sheetXml+'</div>';
      var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><foreignObject width="100%" height="100%">'+inner+'</foreignObject></svg>';
      var img=new Image();
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
      await img.decode();
      var scale=2, c=document.createElement('canvas');
      c.width=w*scale; c.height=h*scale;
      var ctx=c.getContext('2d'); ctx.scale(scale,scale);
      ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,w,h); ctx.drawImage(img,0,0);
      var blob=await new Promise(function(res){ c.toBlob(res,'image/png'); });
      if(!blob) throw new Error('noblob');
      var file=new File([blob],'at-a-glance.png',{type:'image/png'});
      if(!navigator.canShare({files:[file]})) throw new Error('nofiles');
      await navigator.share({files:[file],title:REPORT_TITLE,text:REPORT_TEXT});
    }
    async function shareReport(){
      try{ await shareImage(); return; }
      catch(e){ if(e&&e.name==='AbortError') return; }
      try{ if(navigator.share){ await navigator.share({title:REPORT_TITLE,text:REPORT_TEXT}); return; } }
      catch(e2){ if(e2&&e2.name==='AbortError') return; }
      try{ await navigator.clipboard.writeText(REPORT_TEXT); alert('Summary copied — paste it into WhatsApp. For the full sheet, use Print / Save PDF and attach it.'); }
      catch(e3){ alert('Sharing is not supported here — use Print / Save PDF and attach it in WhatsApp.'); }
    }
  </script>
</body></html>`;
}

/** Open the beautified report in a new tab (web only). */
export function openGlanceReport(html: string): void {
  if (typeof window === 'undefined') return;
  const w = window.open('', '_blank');
  if (!w) {
    // eslint-disable-next-line no-alert
    window.alert('Please allow pop-ups to open the printable report.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
