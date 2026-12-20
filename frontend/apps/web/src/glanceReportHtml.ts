import type { GlanceOut } from '@rwa/api';

// Beautified, self-contained "At a Glance" report. Opens in its own tab as plain HTML (independent
// of the app's React Native Web styles) so it prints cleanly to A4 and screenshots well for WhatsApp.
// On screen it renders as a phone-width card (screenshot-ready); @media print expands it to A4 with
// a two-column section grid.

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

type RowT = [string, string, boolean?];
const rows = (items: RowT[]) =>
  items
    .map(([k, v, strong]) =>
      `<div class="row${strong ? ' strong' : ''}"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`,
    )
    .join('');
const section = (title: string, body: string) =>
  `<section class="card"><h2>${esc(title)}</h2>${body}</section>`;
const kpi = (label: string, value: string, sub = '') =>
  `<div class="kpi"><div class="kpiVal">${esc(value)}</div><div class="kpiLbl">${esc(label)}</div>${sub ? `<div class="kpiSub">${esc(sub)}</div>` : ''}</div>`;

export function glanceReportHtml(g: GlanceOut, societyName?: string): string {
  const isPeriod = g.period === 'week' || g.period === 'month';
  const kind = g.period === 'week' ? 'Weekly' : g.period === 'month' ? 'Monthly' : 'Daily';
  const initials = (societyName ?? 'Society')
    .split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const alarmVal = (a: GlanceOut['fire_alarm'][number]) => {
    const base = isPeriod
      ? a.count > 0 ? `${a.count} day${a.count === 1 ? '' : 's'} activated` : 'NIL'
      : a.status === 'activated' ? 'ACTIVATED' : a.status === 'unknown' ? '—' : 'NIL';
    const active = isPeriod ? a.count > 0 : a.status === 'activated';
    return active && a.note ? `${base} · ${a.note}` : base;
  };

  const pct = g.eb.total_units && g.eb.common_units != null
    ? `${Math.round((g.eb.common_units / g.eb.total_units) * 100)}% common`
    : '';

  const deployBody = g.deployment.lines.length === 0
    ? '<div class="empty">No service contracts configured.</div>'
    : rows([
        ...g.deployment.lines.map((l): RowT => {
          const v = !l.tracked
            ? `${l.agreed} agreed (ref)`
            : l.present == null
              ? (isPeriod ? `0/${l.days_total}d · agreed ${l.agreed}` : `no sheet · agreed ${l.agreed}`)
              : `${l.present}/${l.agreed}${l.short ? ` · ${l.short} short` : ' ✓'}${isPeriod ? ` (${l.days_filled}/${l.days_total}d)` : ''}`;
          return [l.label, v];
        }),
        ['Total on duty',
          g.deployment.total_present == null
            ? `agreed ${g.deployment.total_agreed}`
            : `${g.deployment.total_present}/${g.deployment.total_agreed}`,
          true],
      ]);

  const body = [
    section('EB Consumption', rows([
      ['KVA recorded (peak)', n(g.eb.kva_recorded)],
      ['Flats consumption', n(g.eb.flats_units, 'units')],
      ['Common-area consumption', n(g.eb.common_units, 'units')],
      ['Total EB consumption', n(g.eb.total_units, 'units'), true],
    ])),
    section('Power Failure & DG', rows([
      ['Power failure', g.power.had_failure ? 'Yes' : 'No'],
      ['Total outage / DG running', hrs(g.power.outage_minutes)],
      ['DG units generated', n(g.power.dg_units, 'units'), true],
    ])),
    section('Diesel (litres)', rows([
      ['Opening stock', n(g.diesel.opening, 'L')],
      ['Received', n(g.diesel.received, 'L')],
      ['Consumed', n(g.diesel.consumed, 'L')],
      ['Closing (available)', n(g.diesel.closing, 'L'), true],
      ...g.diesel.per_dg.map((p): RowT => [`• ${p.name}`, n(p.litres, 'L')]),
      ['Available in DG sets', n(g.diesel.in_dg_sets, 'L')],
      ['Reserve Barrels', n(g.diesel.in_barrels, 'L')],
    ])),
    section('Water (KL)', rows([
      ['Previous stock', n(g.water.previous_stock, 'KL')],
      ['Manjeera received', n(g.water.manjeera_received, 'KL')],
      ['Borewell received', n(g.water.borewell_received, 'KL')],
      ['Tanker received', n(g.water.tanker_received, 'KL')],
      ['Present stock', n(g.water.present_stock, 'KL')],
      ['Total consumption', n(g.water.total_consumption, 'KL'), true],
    ])),
    section('Fire Tanks (KL)', g.water.fire_tanks.length
      ? rows(g.water.fire_tanks.map((t): RowT => [t.block, n(t.kl, 'KL')]))
      : '<div class="empty">No fire-tank readings.</div>'),
    section(isPeriod ? 'Fire Alarm (period)' : 'Fire Alarm', g.fire_alarm.length
      ? rows(g.fire_alarm.map((a): RowT => [a.block, alarmVal(a)]))
      : '<div class="empty">No fire-alarm readings.</div>'),
    section('Lifts', rows([
      ['Passenger lifts working', g.lifts.passenger_working == null ? '—' : `${g.lifts.passenger_working}/${g.lifts.passenger_total ?? '?'}`],
      ['Service lifts working', g.lifts.service_working == null ? '—' : `${g.lifts.service_working}/${g.lifts.service_total ?? '?'}`],
    ])),
    section('STP (KL)', rows([
      ['Total water received', n(g.stp.inlet_received, 'KL')],
      ['Total water used', n(g.stp.outlet_used, 'KL'), true],
      ['Bypass', g.stp.bypass == null ? '—' : n(g.stp.bypass, 'KL')],
    ])),
    section('Gas Bank (cylinders)', (g.gas.total != null || g.gas.min_pressure != null)
      ? rows([
          ['Active (in use)', n(g.gas.active, 'cyl')],
          ['Reserve (standby + full)', n(g.gas.reserve, 'cyl')],
          ['Empty', n(g.gas.empty, 'cyl')],
          ['Total', n(g.gas.total, 'cyl'), true],
          [isPeriod ? 'Purchased (period)' : 'Purchased today', n(g.gas.purchased, 'cyl')],
          ['Min manifold pressure', g.gas.min_pressure == null ? '—'
            : `${g.gas.min_pressure} ${g.gas.pressure_unit}${g.gas.pressure_low ? ' ⚠ low' : ''}`],
          ['Basement status', g.gas.basement_status ?? '—'],
        ])
      : '<div class="empty">No gas readings.</div>'),
    section(isPeriod ? 'Staff Deployment (avg/day)' : 'Staff Deployment', deployBody),
  ].join('');

  const generated = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  // Concise WhatsApp-friendly text, used when image share isn't available (and as the share caption).
  const shareTitle = `${societyName ?? 'Society'} — At a Glance — ${g.label}`;
  const shareText = [
    `*${societyName ?? 'Society'} — At a Glance*`,
    g.label,
    '',
    `⚡ EB total: ${n(g.eb.total_units, 'units')}${pct ? ` (${pct})` : ''}`,
    `🔌 DG: ${n(g.power.dg_units, 'units')}${g.power.had_failure ? ` · outage ${hrs(g.power.outage_minutes)}` : ' · no power cut'}`,
    `🛢 Diesel: ${n(g.diesel.consumed, 'L')} used · ${n(g.diesel.closing, 'L')} left`,
    `💧 Water: ${n(g.water.total_consumption, 'KL')} used`,
    `♻ STP: ${n(g.stp.outlet_used, 'KL')} used`,
    `🔥 Gas: ${n(g.gas.reserve, 'cyl')} reserve${g.gas.min_pressure != null ? ` · ${g.gas.min_pressure} ${g.gas.pressure_unit}${g.gas.pressure_low ? ' ⚠' : ''}` : ''}`,
    `👷 Staff: ${g.deployment.total_present == null ? `agreed ${g.deployment.total_agreed}` : `${g.deployment.total_present}/${g.deployment.total_agreed} on duty`}`,
  ].join('\n');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(societyName ?? 'Society')} — At a Glance — ${esc(g.label)}</title>
<style>
  :root{ --ink:#1b2430; --muted:#5b6775; --line:#e6e9ee; --accent:#0e7490; --accentSoft:#e6f3f6; --bg:#eef1f5; }
  *{ box-sizing:border-box; margin:0; padding:0; }
  body{ font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; color:var(--ink); background:var(--bg); -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .toolbar{ position:sticky; top:0; display:flex; gap:10px; justify-content:center; padding:12px; background:rgba(255,255,255,.9); backdrop-filter:blur(6px); border-bottom:1px solid var(--line); }
  .toolbar button{ font:inherit; font-weight:700; cursor:pointer; border:0; border-radius:9px; padding:10px 18px; }
  .btnShare{ background:#1aa64b; color:#fff; }
  .btnPrint{ background:var(--accent); color:#fff; }
  .btnClose{ background:#fff; color:var(--ink); border:1px solid var(--line); }
  .hint{ text-align:center; color:var(--muted); font-size:12px; padding:0 16px 6px; }
  .sheet{ max-width:460px; margin:16px auto 40px; background:#fff; border-radius:14px; box-shadow:0 2px 14px rgba(20,30,45,.10); overflow:hidden; }
  header.rep{ padding:20px 22px 16px; border-bottom:3px solid var(--accent); display:flex; align-items:center; gap:14px; }
  .logo{ width:46px; height:46px; border-radius:11px; background:var(--accent); color:#fff; font-weight:800; font-size:18px; display:flex; align-items:center; justify-content:center; letter-spacing:.5px; flex:0 0 auto; }
  .hTitle{ font-size:19px; font-weight:800; line-height:1.15; }
  .hSub{ color:var(--muted); font-size:12.5px; font-weight:600; margin-top:3px; }
  .hKind{ display:inline-block; margin-top:5px; font-size:11px; font-weight:800; letter-spacing:.6px; text-transform:uppercase; color:var(--accent); background:var(--accentSoft); padding:3px 9px; border-radius:999px; }
  .kpis{ display:grid; grid-template-columns:repeat(2,1fr); gap:1px; background:var(--line); border-bottom:1px solid var(--line); }
  .kpi{ background:#fff; padding:12px 14px; }
  .kpiVal{ font-size:19px; font-weight:800; color:var(--accent); }
  .kpiLbl{ font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; letter-spacing:.4px; margin-top:2px; }
  .kpiSub{ font-size:11px; color:var(--muted); margin-top:1px; }
  .cards{ padding:14px; display:grid; grid-template-columns:1fr; gap:12px; }
  .card{ border:1px solid var(--line); border-radius:11px; padding:11px 13px; break-inside:avoid; }
  .card h2{ font-size:11.5px; font-weight:800; text-transform:uppercase; letter-spacing:.6px; color:var(--accent); margin-bottom:6px; }
  .row{ display:flex; justify-content:space-between; gap:12px; padding:5px 0; border-top:1px solid var(--line); font-size:13px; }
  .row:first-of-type{ border-top:0; }
  .row .k{ color:var(--muted); }
  .row .v{ font-weight:700; text-align:right; }
  .row.strong .k{ color:var(--ink); font-weight:800; }
  .row.strong .v{ font-weight:800; }
  .empty{ color:var(--muted); font-style:italic; font-size:12.5px; padding:3px 0; }
  footer.rep{ padding:12px 16px 20px; color:var(--muted); font-size:11px; text-align:center; font-style:italic; }
  @media print{
    @page{ size:A4; margin:12mm; }
    body{ background:#fff; }
    .toolbar,.hint{ display:none !important; }
    .sheet{ max-width:none; margin:0; box-shadow:none; border-radius:0; }
    .cards{ grid-template-columns:1fr 1fr; gap:10px; padding:0; margin-top:12px; }
    header.rep{ padding:0 0 12px; }
    .kpis{ margin-top:12px; border:1px solid var(--line); border-radius:10px; overflow:hidden; grid-template-columns:repeat(4,1fr); }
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
      <div class="logo">${esc(initials)}</div>
      <div>
        <div class="hTitle">${esc(societyName ?? 'Society')}</div>
        <div class="hSub">${esc(kind)} Operations Report · At a Glance</div>
        <span class="hKind">${esc(g.label)}</span>
      </div>
    </header>
    <div class="kpis">
      ${kpi('Total EB', n(g.eb.total_units), pct)}
      ${kpi('DG units', n(g.power.dg_units))}
      ${kpi('Water used', n(g.water.total_consumption, 'KL'))}
      ${kpi('Diesel left', n(g.diesel.closing, 'L'))}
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
