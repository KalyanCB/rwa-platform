import { LE_LOGO_DATA_URI } from './brandLogo';

// Self-contained, branded end-of-day checklist report for a whole tower / the common area.
// Opens in its own tab as plain HTML (independent of the app's RN-Web styles) so it prints
// cleanly to A4 and shares well on WhatsApp. HK Supervisor / AFM+ take this at day's end.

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

  const floorBlock = (f: TowerChecklistFloor) => {
    const exc = f.remarks.filter((r) => r.status !== 'completed' || (r.remark && r.remark.trim()) || r.photos > 0);
    const chips = [
      `${f.done}/${f.total} done`,
      f.performer ? esc(f.performer) : '',
      f.obs > 0 ? `${f.obs} open fix${f.obs > 1 ? 'es' : ''}` : '',
      f.photos > 0 ? `${f.photos} photo${f.photos > 1 ? 's' : ''}` : '',
    ].filter(Boolean).map((c) => `<span class="chip">${c}</span>`).join('');
    const remarks = exc.length
      ? `<ul class="rmk">${exc.map((r) =>
          `<li><b>${esc(r.task)}</b>${r.status !== 'completed' ? ` <i>(${esc(STATUS_WORD[r.status] ?? r.status)})</i>` : ''}` +
          `${r.remark && r.remark.trim() ? ` — “${esc(r.remark)}”` : ''}${r.photos > 0 ? ` 📷×${r.photos}` : ''}</li>`,
        ).join('')}</ul>`
      : '<div class="allok">✓ All tasks done, nothing flagged</div>';
    return (
      `<div class="floor">` +
      `<div class="fhead"><span class="fname">${esc(f.name)}</span><span class="fstatus s-${esc(f.status)}">${esc(STATUS_WORD[f.status] ?? f.status)}</span></div>` +
      `<div class="chips">${chips}</div>` +
      (f.note && f.note.trim() ? `<div class="note"><b>Round note:</b> ${esc(f.note)}</div>` : '') +
      remarks +
      `</div>`
    );
  };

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
  :root{ --ink:#172031; --muted:#5b6b82; --line:#e4e8ef; --accent:#0E8A6E; --warn:#C0392B; }
  *{ box-sizing:border-box; }
  body{ margin:0; background:#eef1f5; color:#172031; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; }
  .sheet{ max-width:440px; margin:0 auto; background:#fff; padding:18px 18px 28px; }
  header{ display:flex; align-items:center; gap:12px; border-bottom:2px solid var(--accent); padding-bottom:12px; }
  header img{ width:46px; height:46px; border-radius:8px; }
  .htxt h1{ margin:0; font-size:18px; }
  .htxt .sub{ color:#5b6b82; font-size:12px; margin-top:2px; }
  .bar{ display:flex; gap:8px; margin:14px 0; }
  .stat{ flex:1; border:1px solid var(--line); border-radius:10px; padding:10px; text-align:center; }
  .stat .v{ font-size:20px; font-weight:800; color:var(--accent); }
  .stat .l{ font-size:11px; color:#5b6b82; margin-top:2px; }
  .signoff{ border-radius:8px; padding:9px 12px; font-size:13px; font-weight:700; margin-bottom:14px; }
  .signoff.ok{ background:#e7f6f0; color:#0E7A5F; border:1px solid #0E8A6E55; }
  .signoff.pend{ background:#fff4e5; color:#9a6a1e; border:1px solid #d9a24a66; }
  .floor{ border:1px solid var(--line); border-radius:10px; padding:11px 12px; margin-bottom:10px; }
  .fhead{ display:flex; justify-content:space-between; align-items:center; gap:8px; }
  .fname{ font-weight:800; font-size:15px; }
  .fstatus{ font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; background:#eef1f5; color:#5b6b82; }
  .fstatus.s-completed,.fstatus.s-verified{ background:#e7f6f0; color:#0E7A5F; }
  .fstatus.s-in_progress,.fstatus.s-live,.fstatus.s-open{ background:#eaf3fb; color:#1C6EA4; }
  .chips{ margin:7px 0; display:flex; flex-wrap:wrap; gap:5px; }
  .chip{ font-size:11px; background:#f3f5f8; border:1px solid var(--line); color:#415067; border-radius:6px; padding:2px 7px; }
  .note{ font-size:12.5px; background:#f7f9fb; border-radius:6px; padding:7px 9px; margin:6px 0; }
  ul.rmk{ margin:6px 0 0; padding-left:18px; }
  ul.rmk li{ font-size:12.5px; margin-bottom:3px; }
  .allok{ font-size:12.5px; color:#0E7A5F; margin-top:4px; }
  .cov{ font-size:12.5px; margin:4px 0; }
  .cov.miss{ color:var(--warn); }
  .sechead{ font-size:13px; font-weight:800; margin:16px 0 8px; color:#415067; }
  .btns{ position:sticky; bottom:0; display:flex; gap:10px; padding:12px 0 0; background:linear-gradient(180deg,transparent,#fff 30%); }
  .btn{ flex:1; border:0; border-radius:10px; padding:12px; font-size:14px; font-weight:800; cursor:pointer; }
  .btn.print{ background:#172031; color:#fff; }
  .btn.share{ background:var(--accent); color:#fff; }
  .foot{ color:#8a97a8; font-size:10.5px; text-align:center; margin-top:16px; }
  @media print{ body{ background:#fff; } .sheet{ max-width:none; } .btns{ display:none; } }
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
  ${d.floors.length ? `<div class="sechead">Rounds taken</div>${d.floors.map(floorBlock).join('')}` : '<div class="note">No rounds taken yet.</div>'}
  ${(d.confirmed.length || d.missing.length) ? '<div class="sechead">Coverage</div>' : ''}
  ${coverageList('Confirmed with staff (no round)', d.confirmed, 'conf')}
  ${coverageList('Not visited', d.missing, 'miss')}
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
