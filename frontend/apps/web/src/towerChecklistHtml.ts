import { LE_LOGO_DATA_URI } from './brandLogo';

// Self-contained, branded end-of-day checklist report for a whole tower / the common area.
// Opens in its own tab as plain HTML (independent of the app's RN-Web styles). Tuned to print
// to A4 compactly — a dense floor table + a photo grid — so a whole tower fits ~2 pages
// (duplex/back-to-back). HK Supervisor / AFM+ take this at day's end.

const esc = (s: string) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface TowerChecklistFloor {
  name: string;
  status: string;            // not_started | in_progress | completed | verified | live | …
  performer?: string | null;
  done: number;
  total: number;
  note?: string | null;
  obs: number;
  photos: number;
  remarks: { task: string; status: string; remark?: string | null; photos: number }[];
  photoUris?: string[];      // embedded evidence photos (data URIs) for this floor
}

export interface TowerChecklistData {
  societyName: string;
  groupName: string;
  day: string;
  covered: number;
  total: number;
  roundsDone: number;
  verified: boolean;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  floors: TowerChecklistFloor[];                 // floors that had a round
  confirmed: string[];                            // not visited but confirmed with staff
  missing: string[];                              // not visited, not confirmed
  takenBy?: string | null;                        // who generated the report
}

const STATUS_WORD: Record<string, string> = {
  not_started: 'Not started', in_progress: 'In progress', completed: 'Completed',
  verified: 'Verified', live: 'Submitted', open: 'In progress',
};

export function towerChecklistHtml(d: TowerChecklistData): string {
  const pct = d.total > 0 ? Math.round((d.covered / d.total) * 100) : 0;
  const title = `${d.groupName} — Checklist`;

  // One compact table row per floor: status, tasks done, who, and a condensed notes/flags cell.
  const floorRow = (f: TowerChecklistFloor) => {
    const exc = f.remarks.filter((r) => r.status !== 'completed' || (r.remark && r.remark.trim()) || r.photos > 0);
    const flags: string[] = [];
    if (f.note && f.note.trim()) flags.push(`<b>Note:</b> ${esc(f.note)}`);
    for (const r of exc) {
      flags.push(
        `${esc(r.task)}${r.status !== 'completed' ? ` <i>(${esc(STATUS_WORD[r.status] ?? r.status)})</i>` : ''}` +
        `${r.remark && r.remark.trim() ? ` — “${esc(r.remark)}”` : ''}${r.photos > 0 ? ` 📷×${r.photos}` : ''}`,
      );
    }
    if (f.obs > 0) flags.push(`<span class="warn">${f.obs} open fix${f.obs > 1 ? 'es' : ''}</span>`);
    const cell = flags.length
      ? flags.join('<span class="sep"> · </span>')
      : '<span class="ok">✓ all done</span>';
    return (
      `<tr>` +
      `<td class="fn">${esc(f.name)}</td>` +
      `<td><span class="st s-${esc(f.status)}">${esc(STATUS_WORD[f.status] ?? f.status)}</span></td>` +
      `<td class="num">${f.done}/${f.total}</td>` +
      `<td class="by">${esc(f.performer ?? '—')}</td>` +
      `<td class="fl">${cell}</td>` +
      `</tr>`
    );
  };

  // Photo gallery: every embedded photo, captioned with its floor, small so many fit per row.
  const gallery = d.floors.flatMap((f) =>
    (f.photoUris ?? []).map((uri) => `<figure class="ph"><img src="${uri}" alt=""/><figcaption>${esc(f.name)}</figcaption></figure>`),
  ).join('');

  const coverageList = (label: string, names: string[], cls: string) =>
    names.length ? `<div class="cov ${cls}"><b>${esc(label)}:</b> ${names.map(esc).join(', ')}</div>` : '';

  const signoff = d.verified
    ? `<div class="signoff ok">✓ Signed off${d.verifiedBy ? ` by ${esc(d.verifiedBy)}` : ''}${d.verifiedAt ? ` · ${esc(d.verifiedAt)}` : ''}</div>`
    : `<div class="signoff pend">Not yet signed off</div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(title)} · ${esc(d.day)}</title>
<style>
  :root{ --ink:#2a2320; --muted:#6f6456; --line:#e7dcc9; --accent:#a85f32; --warn:#c0392b; }
  *{ box-sizing:border-box; }
  html,body{ margin:0; }
  body{ background:#f4efe7; color:#2a2320; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; font-size:12px; }
  .sheet{ max-width:900px; margin:0 auto; background:#fff; padding:16px 20px 24px; }
  header{ display:flex; align-items:center; gap:12px; border-bottom:2px solid var(--accent); padding-bottom:10px; }
  header img{ width:40px; height:40px; border-radius:7px; }
  .htxt h1{ margin:0; font-size:17px; }
  .htxt .sub{ color:var(--muted); font-size:11.5px; margin-top:2px; }
  .bar{ display:flex; gap:8px; margin:10px 0; }
  .stat{ flex:1; border:1px solid var(--line); border-radius:8px; padding:7px; text-align:center; }
  .stat .v{ font-size:16px; font-weight:800; color:var(--accent); }
  .stat .l{ font-size:10px; color:var(--muted); margin-top:1px; }
  .signoff{ border-radius:7px; padding:7px 10px; font-size:12px; font-weight:700; margin-bottom:10px; }
  .signoff.ok{ background:#e4f6ec; color:#256b43; border:1px solid #2f8f5b55; }
  .signoff.pend{ background:#fbf0da; color:#8a5a1e; border:1px solid #d9a24a66; }
  .sechead{ font-size:12px; font-weight:800; margin:12px 0 6px; color:#5c5243; text-transform:uppercase; letter-spacing:.3px; }
  table.ftab{ width:100%; border-collapse:collapse; }
  table.ftab th{ text-align:left; font-size:10px; color:var(--muted); text-transform:uppercase; letter-spacing:.3px; border-bottom:1px solid var(--line); padding:4px 6px; }
  table.ftab td{ font-size:11.5px; border-bottom:1px solid #f1ece3; padding:4px 6px; vertical-align:top; }
  table.ftab tr{ break-inside:avoid; }
  td.fn{ font-weight:700; white-space:nowrap; }
  td.num{ text-align:center; white-space:nowrap; font-variant-numeric:tabular-nums; }
  td.by{ color:#6f6456; white-space:nowrap; }
  td.fl{ color:#3a322c; }
  .st{ font-size:10px; font-weight:700; padding:1px 6px; border-radius:999px; background:#efe7d9; color:var(--muted); white-space:nowrap; }
  .st.s-completed,.st.s-verified{ background:#e4f6ec; color:#256b43; }
  .st.s-in_progress,.st.s-live,.st.s-open{ background:#f3e7d4; color:#a85f32; }
  .ok{ color:#256b43; }
  .warn{ color:var(--warn); font-weight:700; }
  .sep{ color:#b8ad99; }
  .cov{ font-size:11.5px; margin:3px 0; }
  .cov.miss{ color:var(--warn); }
  .gal{ display:flex; flex-wrap:wrap; gap:7px; }
  figure.ph{ margin:0; width:92px; break-inside:avoid; }
  figure.ph img{ width:92px; height:92px; object-fit:cover; border-radius:6px; border:1px solid var(--line); display:block; }
  figure.ph figcaption{ font-size:9px; color:var(--muted); margin-top:2px; text-align:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .btns{ position:sticky; bottom:0; display:flex; gap:10px; padding:12px 0 0; background:linear-gradient(180deg,transparent,#fff 30%); }
  .btn{ flex:1; border:0; border-radius:10px; padding:11px; font-size:14px; font-weight:800; cursor:pointer; }
  .btn.print{ background:#2a2320; color:#fff; }
  .btn.share{ background:var(--accent); color:#fff; }
  .foot{ color:#9a8f7d; font-size:10px; text-align:center; margin-top:12px; }
  @page{ size:A4; margin:9mm; }
  @media print{
    body{ background:#fff; font-size:11px; }
    .sheet{ max-width:none; width:100%; padding:0; }
    .btns{ display:none; }
    .sechead{ margin:9px 0 5px; }
    figure.ph{ width:84px; } figure.ph img{ width:84px; height:84px; }
  }
</style></head>
<body><div class="sheet">
  <header>
    <img src="${LE_LOGO_DATA_URI}" alt=""/>
    <div class="htxt"><h1>${esc(d.groupName)}</h1><div class="sub">${esc(d.societyName)} · Daily checklist · ${esc(d.day)}</div></div>
  </header>
  <div class="bar">
    <div class="stat"><div class="v">${d.covered}/${d.total}</div><div class="l">Covered (${pct}%)</div></div>
    <div class="stat"><div class="v">${d.roundsDone}</div><div class="l">Rounds</div></div>
    <div class="stat"><div class="v">${d.floors.length}</div><div class="l">With a round</div></div>
  </div>
  ${signoff}
  ${d.floors.length
    ? `<div class="sechead">Rounds taken</div>` +
      `<table class="ftab"><thead><tr><th>Area / floor</th><th>Status</th><th>Tasks</th><th>By</th><th>Notes &amp; flags</th></tr></thead>` +
      `<tbody>${d.floors.map(floorRow).join('')}</tbody></table>`
    : '<div class="cov">No rounds taken yet.</div>'}
  ${(d.confirmed.length || d.missing.length) ? '<div class="sechead">Coverage</div>' : ''}
  ${coverageList('Confirmed with staff (no round)', d.confirmed, 'conf')}
  ${coverageList('Not visited', d.missing, 'miss')}
  ${gallery ? `<div class="sechead">Photos</div><div class="gal">${gallery}</div>` : ''}
  <div class="btns">
    <button class="btn print" onclick="window.print()">🖨 Print / Save PDF</button>
    <button class="btn share" onclick="shareIt()">↗ Share</button>
  </div>
  <div class="foot">Generated ${esc(d.takenBy ? `by ${d.takenBy} ` : '')}from ${esc(d.societyName)} BMS · ${esc(d.day)}</div>
</div>
<script>
  var REPORT_TITLE = ${JSON.stringify(`${d.groupName} checklist · ${d.day}`)};
  var REPORT_TEXT = ${JSON.stringify(
    `${d.groupName} — ${d.societyName}\nDaily checklist ${d.day}\nCovered ${d.covered}/${d.total} (${pct}%) · ${d.roundsDone} rounds` +
    (d.verified ? `\n✓ Signed off${d.verifiedBy ? ` by ${d.verifiedBy}` : ''}` : '\nNot yet signed off') +
    (d.missing.length ? `\nNot visited: ${d.missing.join(', ')}` : ''),
  )};
  async function shareIt(){
    try{ if(navigator.share){ await navigator.share({title:REPORT_TITLE,text:REPORT_TEXT}); return; } }catch(e){}
    var wa='https://wa.me/?text='+encodeURIComponent(REPORT_TEXT);
    window.open(wa,'_blank');
  }
</script>
</body></html>`;
}

export function openChecklistReport(html: string): void {
  if (typeof window === 'undefined') return;
  const w = window.open('', '_blank');
  if (!w) { window.alert('Please allow pop-ups to open the printable report.'); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
