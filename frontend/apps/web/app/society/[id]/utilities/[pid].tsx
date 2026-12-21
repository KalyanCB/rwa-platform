import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type {
  SocietyResponse, UtilitiesCashTxn, UtilitiesFlatRow, UtilitiesMeterOut,
  UtilitiesPeriodState, UtilitiesPreview,
} from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText, Field } from '../../../../src/components';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

type StepKey =
  | 'upload' | 'recharges' | 'consumption' | 'balances' | 'recon'
  | 'solar' | 'common' | 'vendor' | 'overall' | 'water' | 'charges' | 'review';

const STEPS: { key: StepKey; label: string; n: number }[] = [
  { key: 'upload', label: 'Upload exports', n: 1 },
  { key: 'recharges', label: 'Recharges', n: 2 },
  { key: 'consumption', label: 'EB / DG consumption', n: 3 },
  { key: 'balances', label: 'Balances', n: 4 },
  { key: 'recon', label: 'Recon', n: 5 },
  { key: 'solar', label: 'Solar', n: 6 },
  { key: 'common', label: 'Common panels', n: 7 },
  { key: 'vendor', label: 'Vendors', n: 8 },
  { key: 'overall', label: 'Overall balance', n: 9 },
  { key: 'water', label: 'Water', n: 10 },
  { key: 'charges', label: 'Charges (Accountant)', n: 11 },
  { key: 'review', label: 'Review & sign off', n: 12 },
];

const FILE_KINDS = [
  { kind: 'eb', label: 'EB — Wh Rec. (grid)', accept: '.xls,.xlsx' },
  { kind: 'dg', label: 'DG — Wh Del. (generator)', accept: '.xls,.xlsx' },
  { kind: 'balance', label: 'Balance — Bal. Amount (₹ wallet)', accept: '.xls,.xlsx' },
  { kind: 'recharge', label: 'Recharge history (PDF)', accept: '.pdf' },
];

const fmt = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined ? '—' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

function monthLabel(iso: string) {
  const y = Number(iso.slice(0, 4)); const m = Number(iso.slice(5, 7));
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function UtilitiesWizard() {
  const router = useRouter();
  const { id, pid } = useLocalSearchParams<{ id: string; pid: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const role = me?.role ?? '';
  const canCharges = privileged || ['Accountant', 'MC', 'FM'].includes(role);
  const canSignoff = privileged || role === 'MC';

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [period, setPeriod] = useState<UtilitiesPeriodState | null>(null);
  const [meters, setMeters] = useState<UtilitiesMeterOut[]>([]);
  const [preview, setPreview] = useState<UtilitiesPreview | null>(null);
  const [step, setStep] = useState<StepKey>('upload');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const locked = period?.status === 'locked';

  const refreshPreview = useCallback(() => {
    if (!id || !pid) return;
    api.admin.utilities.preview(id, pid).then(setPreview).catch(() => setPreview(null));
  }, [id, pid]);

  const load = useCallback(() => {
    if (!id || !pid) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.utilities.getPeriod(id, pid),
      api.admin.utilities.listMeters(id).catch(() => []),
    ])
      .then(([soc, p, ms]) => {
        setSociety(soc); setPeriod(p); setMeters(ms);
        if (p.has_data) refreshPreview();
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, pid, refreshPreview]);
  useEffect(() => { load(); }, [load]);

  const reloadPeriod = useCallback(async () => {
    if (!id || !pid) return;
    const p = await api.admin.utilities.getPeriod(id, pid);
    setPeriod(p); refreshPreview();
  }, [id, pid, refreshPreview]);

  const downloadBook = async () => {
    if (!id || !pid) return;
    setBusy(true); setError(null);
    try {
      const blob = await api.admin.utilities.exportBook(id, pid);
      const tag = locked || period?.status === 'mc_signed' ? '' : 'DRAFT-';
      triggerDownload(blob, `Utilities-Book-${tag}${period?.period_month ?? ''}.xlsx`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed');
    } finally { setBusy(false); }
  };

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={colors.accent} /></View>;
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Utilities Book', href: `/society/${id}/utilities` },
        { label: period ? monthLabel(period.period_month) : '…' },
      ]} />

      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>{period ? monthLabel(period.period_month) : ''} — Utilities Book</Text>
          <Text style={styles.statusLine}>Status: {period?.status}{locked ? ' (immutable)' : ''}</Text>
        </View>
        <Button title={busy ? 'Preparing…' : '⬇ Download book (in-progress ok)'} variant="ghost" onPress={downloadBook} loading={busy} />
      </View>
      <ErrorText>{error}</ErrorText>
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      <View style={styles.body}>
        {/* step rail */}
        <View style={styles.rail}>
          {STEPS.map((s) => {
            const active = s.key === step;
            const done = !!period?.progress?.[`step_${s.key}`];
            return (
              <Pressable key={s.key} onPress={() => setStep(s.key)} style={[styles.railItem, active && styles.railItemActive]}>
                <View style={[styles.railDot, done && styles.railDotDone, active && styles.railDotActive]}>
                  <Text style={styles.railDotText}>{done ? '✓' : s.n}</Text>
                </View>
                <Text style={[styles.railLabel, active && styles.railLabelActive]}>{s.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* step content */}
        <View style={styles.content}>
          <StepContent
            step={step} id={id!} pid={pid!} period={period} meters={meters} preview={preview}
            locked={locked} canCharges={canCharges} canSignoff={canSignoff}
            setBusy={setBusy} busy={busy} setError={setError} setNotice={setNotice}
            reloadPeriod={reloadPeriod} refreshPreview={refreshPreview}
            goNext={() => {
              const i = STEPS.findIndex((x) => x.key === step);
              const nx = STEPS[i + 1];
              if (nx) setStep(nx.key);
            }}
            onFinalized={() => router.replace(`/society/${id}/utilities`)}
          />
        </View>
      </View>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
type StepProps = {
  step: StepKey; id: string; pid: string;
  period: UtilitiesPeriodState | null; meters: UtilitiesMeterOut[]; preview: UtilitiesPreview | null;
  locked: boolean; canCharges: boolean; canSignoff: boolean;
  busy: boolean; setBusy: (b: boolean) => void;
  setError: (s: string | null) => void; setNotice: (s: string | null) => void;
  reloadPeriod: () => Promise<void>; refreshPreview: () => void;
  goNext: () => void; onFinalized: () => void;
};

function StepContent(p: StepProps) {
  switch (p.step) {
    case 'upload': return <UploadStep {...p} />;
    case 'recharges': return <RechargesStep {...p} />;
    case 'consumption': return <ConsumptionStep {...p} />;
    case 'balances': return <BalancesStep {...p} />;
    case 'recon': return <ReconStep {...p} />;
    case 'solar': return <ReadingStep {...p} group="solar" title="Solar generation" />;
    case 'common': return <ReadingStep {...p} group="common" title="Common-area panels" />;
    case 'vendor': return <ReadingStep {...p} group="vendor" title="Vendor meters" />;
    case 'overall': return <OverallStep {...p} />;
    case 'water': return <WaterStep {...p} />;
    case 'charges': return <ChargesStep {...p} />;
    case 'review': return <ReviewStep {...p} />;
    default: return null;
  }
}

function SubHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <>
      <Text style={styles.stepTitle}>{title}</Text>
      {hint ? <Text style={styles.stepHint}>{hint}</Text> : null}
    </>
  );
}

// ---- Step 1: Upload ----
function UploadStep(p: StepProps) {
  const present = new Set((p.period?.files ?? []).map((f) => f.kind));
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);

  const upload = async (kind: string, file: File) => {
    p.setBusy(true); p.setError(null); p.setNotice(null);
    try {
      const res = await api.admin.utilities.uploadFile(p.id, p.pid, kind, file, file.name);
      if (res.ingest) { setSummary(res.ingest); p.setNotice('All four files parsed — per-flat results computed.'); }
      await p.reloadPeriod();
    } catch (e) {
      p.setError(e instanceof Error ? e.message : 'Upload failed');
    } finally { p.setBusy(false); }
  };

  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Upload the four monthly exports"
        hint="EB = Wh Rec. (grid) · DG = Wh Del. (generator) · Balance = ₹ wallet · Recharge = PDF. The book computes once all four are in." />
      {FILE_KINDS.map((fk) => {
        const got = present.has(fk.kind);
        const fileMeta = p.period?.files?.find((f) => f.kind === fk.kind);
        return (
          <View key={fk.kind} style={styles.uploadRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.uploadLabel}>{fk.label}</Text>
              {fileMeta?.original_name ? <Text style={styles.uploadMeta}>{fileMeta.original_name}{fileMeta.meter_count ? ` · ${fileMeta.meter_count} rows` : ''}</Text> : null}
            </View>
            <View style={[styles.badge, got ? styles.badgeOk : styles.badgeNo]}>
              <Text style={styles.badgeText}>{got ? 'Uploaded' : 'Needed'}</Text>
            </View>
            {!p.locked && React.createElement('input', {
              type: 'file', accept: fk.accept, disabled: p.busy,
              onChange: (e: { target: { files: FileList | null } }) => {
                const f = e.target.files?.[0]; if (f) upload(fk.kind, f);
              },
              style: { color: colors.textMuted, fontSize: 13, width: 220 },
            })}
          </View>
        );
      })}
      {summary ? (
        <View style={styles.summaryBox}>
          <Text style={styles.summaryText}>Meters: {String(summary.meters)} · Recharge flats: {String(summary.recharge_flats)} · Txns: {String(summary.recharge_txns)} ({String(summary.recharge_recovered)} recovered) · Opening: {String(summary.opening_source)}</Text>
          {Array.isArray(summary.warnings) && summary.warnings.length ? (
            <Text style={styles.warnText}>⚠ {(summary.warnings as string[]).join(' · ')}</Text>
          ) : null}
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button title="Continue →" onPress={p.goNext} disabled={present.size < 4} />
      </View>
      {present.size < 4 ? <Text style={styles.stepHint}>Upload all four files to continue.</Text> : null}
    </Card>
  );
}

// ---- generic per-flat review table ----
function FlatTable({ preview, cols }: {
  preview: UtilitiesPreview | null;
  cols: { key: string; label: string; money?: boolean; filterFlatsOnly?: boolean }[];
}) {
  if (!preview) return <Text style={styles.stepHint}>No computed data yet — upload the exports first.</Text>;
  const rows = preview.flats;
  return (
    <>
      <Text style={styles.tableCount}>{rows.length} rows — scroll the page for all; scroll the table sideways for more columns.</Text>
      <ScrollView horizontal style={styles.tableScrollX} contentContainerStyle={styles.tableBody}>
        <View>
          <View style={[styles.tr, styles.trHead]}>
            <Text style={[styles.th, { width: 90 }]}>Flat</Text>
            <Text style={[styles.th, { width: 80 }]}>Class</Text>
            {cols.map((c) => <Text key={c.key} style={[styles.th, { width: 120 }]}>{c.label}</Text>)}
          </View>
          {rows.map((r) => (
            <View key={r.flat} style={styles.tr}>
              <Text style={[styles.td, styles.tdFlat, { width: 90 }]}>{r.flat}</Text>
              <Text style={[styles.td, { width: 80 }]}>{r.classification}</Text>
              {cols.map((c) => (
                <Text key={c.key} style={[styles.td, { width: 120 }, (r as unknown as Record<string, number | null>)[c.key] === null && styles.tdMuted]}>
                  {fmt((r as unknown as Record<string, number | null>)[c.key])}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </>
  );
}

// ---- Step 2: Recharges (+ Cash confirm) ----
type CashDecision = 'consider' | 'exclude';

function RechargesStep(p: StepProps) {
  const cash = (p.period?.cash_recharges ?? {}) as Record<string, UtilitiesCashTxn[]>;
  const flats = useMemo(() => Object.keys(cash).sort(), [cash]);
  const inputs = (p.period?.inputs ?? {}) as Record<string, unknown>;
  const savedDecisions = (inputs.recharge_cash_decisions ?? {}) as Record<string, Record<string, boolean>>;
  const savedRemarks = (inputs.recharge_remarks ?? {}) as Record<string, string>;

  const [decide, setDecide] = useState<Record<string, Record<string, CashDecision>>>(() => {
    const init: Record<string, Record<string, CashDecision>> = {};
    for (const f of flats) {
      init[f] = {};
      const fd = savedDecisions[f] ?? {};
      for (const t of (cash[f] ?? [])) {
        const v = fd[String(t.sl)];
        if (v === true) init[f][String(t.sl)] = 'exclude';
        else if (v === false) init[f][String(t.sl)] = 'consider';
      }
    }
    return init;
  });
  const [remarks, setRemarks] = useState<Record<string, string>>(savedRemarks);

  const totalCash = flats.reduce((n, f) => n + (cash[f]?.length ?? 0), 0);
  const confirmed = flats.reduce((n, f) => n + Object.keys(decide[f] ?? {}).length, 0);
  const pending = totalCash - confirmed;

  const set = (flat: string, sl: number, v: CashDecision) =>
    setDecide((d) => ({ ...d, [flat]: { ...(d[flat] ?? {}), [String(sl)]: v } }));

  const save = async () => {
    p.setBusy(true); p.setError(null);
    try {
      const decisions: Record<string, Record<string, boolean>> = {};
      const excludes: Record<string, number> = {};
      const rem: Record<string, string> = {};
      for (const f of flats) {
        const fd = decide[f] ?? {};
        decisions[f] = {};
        let ex = 0;
        for (const t of (cash[f] ?? [])) {
          const v = fd[String(t.sl)];
          if (v === 'exclude') { decisions[f][String(t.sl)] = true; ex += t.amount; }
          else if (v === 'consider') { decisions[f][String(t.sl)] = false; }
        }
        if (ex !== 0) excludes[f] = Math.round(ex * 100) / 100;
        const r = (remarks[f] ?? '').trim();
        if (r) rem[f] = r;
      }
      await api.admin.utilities.putInputs(p.id, p.pid, {
        recharge_cash_decisions: decisions,
        recharge_excludes: excludes,
        recharge_remarks: rem,
      });
      await p.reloadPeriod(); p.refreshPreview();
      p.setNotice('Cash recharge decisions saved.');
    } catch (e) { p.setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { p.setBusy(false); }
  };

  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Recharges — per flat" hint="Auto-summed from the recharge PDF. Cash rows are flagged below: Consider keeps it in the billed total, Exclude drops it (gateway-fail reversal or meter-swap carry-over). Billed ₹ updates after you save." />
      <FlatTable preview={p.preview} cols={[{ key: 'recharge_total', label: 'Billed ₹', money: true }]} />

      {totalCash > 0 ? (
        <View style={styles.cashBox}>
          <Text style={[styles.badgeInline, pending > 0 ? styles.badText : styles.okText]}>
            {pending > 0
              ? `⚠ ${pending} of ${totalCash} cash recharge(s) need your confirmation`
              : `✓ all ${totalCash} cash recharge(s) confirmed`}
          </Text>
          {flats.map((f) => (
            <View key={f} style={styles.cashFlat}>
              <Text style={styles.cashFlatHead}>{f}</Text>
              {(cash[f] ?? []).map((t) => {
                const v = decide[f]?.[String(t.sl)];
                return (
                  <View key={t.sl} style={styles.cashRow}>
                    <Text style={styles.cashAmt}>
                      ₹{fmt(t.amount)}{t.date ? ` · ${t.date}` : ''}{t.recovered ? ' · recovered' : ''}
                    </Text>
                    {!p.locked ? (
                      <View style={styles.toggle}>
                        <Pressable onPress={() => set(f, t.sl, 'consider')}
                          style={[styles.toggleBtn, v === 'consider' && styles.toggleOn]}>
                          <Text style={[styles.toggleTxt, v === 'consider' && styles.toggleTxtOn]}>Consider</Text>
                        </Pressable>
                        <Pressable onPress={() => set(f, t.sl, 'exclude')}
                          style={[styles.toggleBtn, v === 'exclude' && styles.toggleOnBad]}>
                          <Text style={[styles.toggleTxt, v === 'exclude' && styles.toggleTxtOn]}>Exclude</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Text style={styles.cashState}>{v ?? '—'}</Text>
                    )}
                  </View>
                );
              })}
              <TextInput
                value={remarks[f] ?? ''}
                onChangeText={(x) => setRemarks((r) => ({ ...r, [f]: x }))}
                editable={!p.locked}
                style={styles.remarkInput}
                placeholder="Remark (e.g. meter changed, old balance ₹2350 carried over)"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          ))}
          {!p.locked ? <Button title="Save cash decisions" variant="ghost" onPress={save} loading={p.busy} /> : null}
        </View>
      ) : (
        <Text style={styles.stepHint}>No cash recharges this month — nothing to confirm.</Text>
      )}

      <View style={styles.actions}><Button title="Continue →" onPress={p.goNext} /></View>
    </Card>
  );
}

// ---- Step 3: consumption ----
function ConsumptionStep(p: StepProps) {
  const sub = p.preview?.subtotals;
  return (
    <Card style={styles.stepCard}>
      <SubHeader title="EB / DG consumption" hint="Day-boundary difference from the grid & generator exports." />
      {sub ? (
        <View style={styles.kv}>
          <KV label="EB total" v={sub.eb_total} /><KV label="EB flats" v={sub.eb_flats} />
          <KV label="EB Ratnadeep" v={sub.eb_ratnadeep} /><KV label="EB EV" v={sub.eb_ev} />
          <KV label="DG total" v={sub.dg_total} /><KV label="DG flats" v={sub.dg_flats} />
        </View>
      ) : null}
      <FlatTable preview={p.preview} cols={[
        { key: 'eb_units', label: 'EB units' }, { key: 'dg_units', label: 'DG units' },
      ]} />
      <View style={styles.actions}><Button title="Continue →" onPress={p.goNext} /></View>
    </Card>
  );
}

// ---- Step 4: balances ----
function BalancesStep(p: StepProps) {
  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Balances" hint="Opening carries forward from last month's closing; closing is this month's ₹ wallet snapshot." />
      <FlatTable preview={p.preview} cols={[
        { key: 'opening_balance', label: 'Opening ₹', money: true },
        { key: 'closing_balance', label: 'Closing ₹', money: true },
      ]} />
      <View style={styles.actions}><Button title="Continue →" onPress={p.goNext} /></View>
    </Card>
  );
}

// ---- Step 5: Recon + exceptions ----
const SEV_RANK: Record<string, number> = { integrity: 0, money: 1, occupancy: 2 };
const worstSev = (f: UtilitiesFlatRow) =>
  Math.min(9, ...(f.exceptions ?? []).map((e) => SEV_RANK[e.severity] ?? 9));

function ReconStep(p: StepProps) {
  const flagged = (p.preview?.flats ?? [])
    .filter((f) => (f.exceptions?.length ?? 0) > 0)
    .sort((a, b) => worstSev(a) - worstSev(b));
  const hardCount = flagged.filter((f) => worstSev(f) < 2).length;
  const existing = (p.period?.inputs?.occupancy_remarks ?? {}) as Record<string, string>;
  const [draft, setDraft] = useState<Record<string, string>>(existing);
  const gap = p.preview?.crosschecks?.recon_gap_total;

  const save = async () => {
    p.setBusy(true); p.setError(null);
    try {
      await api.admin.utilities.putInputs(p.id, p.pid, { occupancy_remarks: draft });
      await p.reloadPeriod(); p.setNotice('Occupancy remarks saved.');
    } catch (e) { p.setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { p.setBusy(false); }
  };

  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Recon — reconciliation" hint="Monthly consumption = opening − closing + recharge; charge = EB×8.25 + DG×40; gap should net to ~0." />
      {gap ? <Text style={[styles.badgeInline, gap.ok ? styles.okText : styles.badText]}>Recon gap total: ₹{fmt(gap.value)} {gap.ok ? '✓' : '— CHECK'}</Text> : null}
      <FlatTable preview={p.preview} cols={[
        { key: 'monthly_consumption', label: 'Monthly ₹', money: true },
        { key: 'charge', label: 'Charge ₹', money: true },
        { key: 'gap', label: 'Gap ₹', money: true },
      ]} />
      <Text style={styles.subSection}>Exceptions — review &amp; note ({flagged.length})</Text>
      <Text style={styles.stepHint}>
        {hardCount > 0
          ? `⚠ ${hardCount} integrity/wallet flag(s) — data or ₹ errors to fix. Occupancy flags just need a note.`
          : 'Integrity & wallet flags are data/₹ errors; occupancy flags just need a note.'}
      </Text>
      {flagged.length === 0 ? <Text style={styles.stepHint}>None flagged.</Text> : flagged.map((f) => (
        <View key={f.flat} style={styles.excFlat}>
          <View style={styles.excHead}>
            <Text style={styles.remarkFlat}>{f.flat} · {fmt(f.eb_units)} u</Text>
            <View style={styles.excChips}>
              {f.exceptions.map((e) => (
                <Text key={e.code} style={[styles.excChip, e.severity === 'occupancy' ? styles.excChipSoft : styles.excChipHard]}>
                  {e.code.replace(/_/g, ' ')}
                </Text>
              ))}
            </View>
          </View>
          {f.exceptions.map((e) => <Text key={e.code} style={styles.excDetail}>• {e.detail}</Text>)}
          <TextInput
            style={styles.remarkInput} placeholder="Note (e.g. vacant / meter faulty — ticket raised)"
            placeholderTextColor={colors.textMuted} editable={!p.locked}
            value={draft[f.flat] ?? ''}
            onChangeText={(t) => setDraft((d) => ({ ...d, [f.flat]: t }))}
          />
        </View>
      ))}
      <View style={styles.actions}>
        {!p.locked && <Button title="Save remarks" variant="ghost" onPress={save} loading={p.busy} />}
        <Button title="Continue →" onPress={p.goNext} />
      </View>
    </Card>
  );
}

// ---- Steps 6-8: reading entry (solar / common / vendor) ----
function ReadingStep(p: StepProps & { group: 'solar' | 'common' | 'vendor'; title: string }) {
  const groupMeters = useMemo(() => p.meters.filter((m) => m.group === p.group), [p.meters, p.group]);
  const existing = useMemo(() => {
    const map: Record<string, { this: string; next: string }> = {};
    for (const r of p.period?.readings ?? []) {
      if (r.group === p.group) map[r.meter_code] = {
        this: r.this === null || r.this === undefined ? '' : String(r.this),
        next: r.next === null || r.next === undefined ? '' : String(r.next),
      };
    }
    return map;
  }, [p.period, p.group]);
  const [draft, setDraft] = useState<Record<string, { this: string; next: string }>>(existing);
  useEffect(() => { setDraft(existing); }, [existing]);

  const cons = p.group === 'solar' ? p.preview?.solar : p.group === 'common' ? p.preview?.common : p.preview?.vendor;

  const save = async () => {
    p.setBusy(true); p.setError(null);
    try {
      const rows = groupMeters.map((m) => {
        const d = draft[m.code];
        return {
          meter_code: m.code,
          this: d?.this ? Number(d.this) : null,
          next: d?.next ? Number(d.next) : null,
        };
      });
      await api.admin.utilities.putReadings(p.id, p.pid, p.group, rows);
      await p.reloadPeriod(); p.setNotice(`${p.title} readings saved.`);
    } catch (e) { p.setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { p.setBusy(false); }
  };

  return (
    <Card style={styles.stepCard}>
      <SubHeader title={p.title} hint="Enter this-month and next-month readings; consumption = next − this (×1000 where marked)." />
      <View style={[styles.tr, styles.trHead]}>
        <Text style={[styles.th, { width: 220 }]}>Meter</Text>
        <Text style={[styles.th, { width: 110 }]}>This</Text>
        <Text style={[styles.th, { width: 110 }]}>Next</Text>
        <Text style={[styles.th, { width: 110 }]}>Consumption</Text>
      </View>
      {groupMeters.map((m) => (
        <View key={m.code} style={styles.tr}>
          <Text style={[styles.td, { width: 220 }]} numberOfLines={2}>{m.label}{m.x1000 ? ' ×1000' : ''}</Text>
          <TextInput style={[styles.cellInput, { width: 110 }]} keyboardType="numeric" editable={!p.locked}
            value={draft[m.code]?.this ?? ''}
            onChangeText={(t) => setDraft((d) => ({ ...d, [m.code]: { this: t, next: d[m.code]?.next ?? '' } }))} />
          <TextInput style={[styles.cellInput, { width: 110 }]} keyboardType="numeric" editable={!p.locked}
            value={draft[m.code]?.next ?? ''}
            onChangeText={(t) => setDraft((d) => ({ ...d, [m.code]: { this: d[m.code]?.this ?? '', next: t } }))} />
          <Text style={[styles.td, { width: 110 }]}>{fmt(cons?.[m.code])}</Text>
        </View>
      ))}
      {cons ? <Text style={styles.totalLine}>Total: {fmt(Object.values(cons).reduce((a, b) => a + b, 0))}</Text> : null}
      <View style={styles.actions}>
        {!p.locked && <Button title="Save readings" variant="ghost" onPress={save} loading={p.busy} />}
        <Button title="Continue →" onPress={p.goNext} />
      </View>
    </Card>
  );
}

// ---- Step 9: Overall ----
function OverallStep(p: StepProps) {
  const inp = (p.period?.inputs ?? {}) as Record<string, number>;
  const [totalUnits, setTotalUnits] = useState(inp.total_units != null ? String(inp.total_units) : '');
  const o = p.preview?.overall;
  const save = async () => {
    p.setBusy(true); p.setError(null);
    try {
      await api.admin.utilities.putInputs(p.id, p.pid, { total_units: totalUnits ? Number(totalUnits) : null });
      await p.reloadPeriod(); p.setNotice('Total units saved.');
    } catch (e) { p.setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { p.setBusy(false); }
  };
  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Overall energy balance" hint="Enter the whole-estate main-HT total units. Common (computed) = Total − Flats − Ratnadeep; the loss vs the Common sheet is surfaced." />
      <Field label="Total units (main HT)" keyboardType="numeric" value={totalUnits} onChangeText={setTotalUnits} editable={!p.locked} />
      {o ? (
        <View style={styles.kv}>
          <KV label="Flats + EV" v={o.flats_ev} /><KV label="Ratnadeep" v={o.ratnadeep} />
          <KV label="Common (computed)" v={o.common_computed} /><KV label="Common (known)" v={o.common_known} />
          <KV label="Loss units" v={o.loss_units} /><KV label="Loss %" v={o.loss_pct} />
        </View>
      ) : null}
      <View style={styles.actions}>
        {!p.locked && <Button title="Save" variant="ghost" onPress={save} loading={p.busy} />}
        <Button title="Continue →" onPress={p.goNext} />
      </View>
    </Card>
  );
}

// ---- Step 10: Water ----
function WaterStep(p: StepProps) {
  const inp = (p.period?.inputs ?? {}) as Record<string, number>;
  const [f, setF] = useState({
    metro_water_kl: inp.metro_water_kl != null ? String(inp.metro_water_kl) : '',
    tanker_water_kl: inp.tanker_water_kl != null ? String(inp.tanker_water_kl) : '',
    metro_water_bill: inp.metro_water_bill != null ? String(inp.metro_water_bill) : '',
    tanker_water_bill: inp.tanker_water_bill != null ? String(inp.tanker_water_bill) : '',
    water_late_fee: inp.water_late_fee != null ? String(inp.water_late_fee) : '',
    eb_late_fee: inp.eb_late_fee != null ? String(inp.eb_late_fee) : '',
  });
  const w = p.preview?.water;
  const num = (s: string) => (s === '' ? null : Number(s));
  const save = async () => {
    p.setBusy(true); p.setError(null);
    try {
      await api.admin.utilities.putInputs(p.id, p.pid, {
        metro_water_kl: num(f.metro_water_kl), tanker_water_kl: num(f.tanker_water_kl),
        metro_water_bill: num(f.metro_water_bill), tanker_water_bill: num(f.tanker_water_bill),
        water_late_fee: num(f.water_late_fee) ?? 0, eb_late_fee: num(f.eb_late_fee) ?? 0,
      });
      await p.reloadPeriod(); p.setNotice('Water inputs saved.');
    } catch (e) { p.setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { p.setBusy(false); }
  };
  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Water" hint="Metro & tanker volumes + the actual bills. Slab bill, old-slab bill, savings and tanker ₹/KL compute automatically." />
      <View style={styles.formGrid}>
        <Field label="Metro water (KL)" keyboardType="numeric" value={f.metro_water_kl} onChangeText={(t) => setF((s) => ({ ...s, metro_water_kl: t }))} editable={!p.locked} />
        <Field label="Tanker water (KL)" keyboardType="numeric" value={f.tanker_water_kl} onChangeText={(t) => setF((s) => ({ ...s, tanker_water_kl: t }))} editable={!p.locked} />
        <Field label="Metro bill ₹ (actual)" keyboardType="numeric" value={f.metro_water_bill} onChangeText={(t) => setF((s) => ({ ...s, metro_water_bill: t }))} editable={!p.locked} />
        <Field label="Tanker bill ₹ (actual)" keyboardType="numeric" value={f.tanker_water_bill} onChangeText={(t) => setF((s) => ({ ...s, tanker_water_bill: t }))} editable={!p.locked} />
        <Field label="Water late fee ₹" keyboardType="numeric" value={f.water_late_fee} onChangeText={(t) => setF((s) => ({ ...s, water_late_fee: t }))} editable={!p.locked} />
        <Field label="EB late fee ₹" keyboardType="numeric" value={f.eb_late_fee} onChangeText={(t) => setF((s) => ({ ...s, eb_late_fee: t }))} editable={!p.locked} />
      </View>
      {w ? (
        <View style={styles.kv}>
          <KV label="Metro computed bill" v={w.metro_computed_bill} /><KV label="Metro old-slab bill" v={w.metro_old_slab_bill} />
          <KV label="Savings" v={w.savings} /><KV label="Tanker ₹/KL" v={w.tanker_per_kl} />
        </View>
      ) : null}
      <View style={styles.actions}>
        {!p.locked && <Button title="Save" variant="ghost" onPress={save} loading={p.busy} />}
        <Button title="Continue →" onPress={p.goNext} />
      </View>
    </Card>
  );
}

// ---- Step 11: Charges (Accountant) ----
function ChargesStep(p: StepProps) {
  const inp = (p.period?.inputs ?? {}) as Record<string, number>;
  const [eb, setEb] = useState(inp.electricity_bill != null ? String(inp.electricity_bill) : '');
  const [dg, setDg] = useState(inp.diesel_bill != null ? String(inp.diesel_bill) : '');
  const ch = p.preview?.charges;
  const save = async () => {
    p.setBusy(true); p.setError(null);
    try {
      await api.admin.utilities.putCharges(p.id, p.pid, {
        electricity_bill: eb ? Number(eb) : null, diesel_bill: dg ? Number(dg) : null,
      });
      await p.reloadPeriod(); p.setNotice('Invoices saved.');
    } catch (e) { p.setError(e instanceof Error ? e.message : 'Save failed (Accountant/MC only)'); }
    finally { p.setBusy(false); }
  };
  if (!p.canCharges) {
    return <Card style={styles.stepCard}><SubHeader title="Charges (Accountant)" hint="This step is restricted to the Accountant / MC." /></Card>;
  }
  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Charges — Accountant allocation" hint="Enter the DISCOM electricity bill and the diesel bill. The LEWA residuals, flats/Ratnadeep/vendor carve-out and the Kotak 3907/3945 split compute, with a built-in cross-check." />
      <View style={styles.formGrid}>
        <Field label="Electricity bill ₹ (DISCOM)" keyboardType="numeric" value={eb} onChangeText={setEb} editable={!p.locked} />
        <Field label="Diesel bill ₹" keyboardType="numeric" value={dg} onChangeText={setDg} editable={!p.locked} />
      </View>
      {ch ? (
        <View style={styles.kv}>
          <KV label="Flats+EV electricity" v={ch.flats_ev_bill as number} />
          <KV label="Ratnadeep actual" v={ch.ratnadeep_actual_bill as number} />
          <KV label="Vendor electricity" v={ch.vendor_bill as number} />
          <KV label="LEWA electricity" v={ch.lewa_electricity_bill as number} />
          <KV label="Flats diesel" v={ch.flats_diesel_bill as number} />
          <KV label="LEWA diesel" v={ch.lewa_diesel_bill as number} />
          <KV label="Kotak Prepaid 3907" v={ch.kotak_prepaid_electricity as number} />
          <KV label="Kotak Utilities 3945" v={ch.kotak_utilities_electricity as number} />
          <Text style={[styles.badgeInline, ch.xcheck_ok ? styles.okText : styles.badText]}>
            Cross-check {ch.xcheck_ok ? '✓ OK' : '— CHECK'}
          </Text>
        </View>
      ) : null}
      <View style={styles.actions}>
        {!p.locked && <Button title="Save invoices" variant="ghost" onPress={save} loading={p.busy} />}
        <Button title="Continue →" onPress={p.goNext} />
      </View>
    </Card>
  );
}

// ---- Step 12: Review & finalize ----
function ReviewStep(p: StepProps) {
  const cc = p.preview?.crosschecks;
  const [note, setNote] = useState('');
  const failing = cc ? Object.entries(cc).filter(([, v]) => !v.ok).map(([k]) => k) : [];
  const finalize = async (override: boolean) => {
    p.setBusy(true); p.setError(null);
    try {
      await api.admin.utilities.finalize(p.id, p.pid, note || undefined, override);
      p.setNotice('Book finalized & locked.');
      p.onFinalized();
    } catch (e) {
      p.setError(e instanceof Error ? e.message : 'Finalize failed (MC sign-off only / cross-checks failing)');
    } finally { p.setBusy(false); }
  };
  return (
    <Card style={styles.stepCard}>
      <SubHeader title="Review & sign off" hint="Download the complete book, confirm the cross-checks, then MC signs off to lock it (immutable, audit-trailed)." />
      {cc ? (
        <View style={styles.checks}>
          {Object.entries(cc).map(([k, v]) => (
            <View key={k} style={styles.checkRow}>
              <Text style={[styles.checkDot, v.ok ? styles.okText : styles.badText]}>{v.ok ? '✓' : '✗'}</Text>
              <Text style={styles.checkLabel}>{k.replace(/_/g, ' ')}</Text>
              <Text style={styles.checkVal}>{v.value != null ? fmt(v.value) : v.pct != null ? `${fmt(v.pct)}%` : ''}</Text>
            </View>
          ))}
        </View>
      ) : <Text style={styles.stepHint}>Upload the exports to compute the book.</Text>}

      {p.locked ? (
        <Text style={styles.okText}>This book is finalized and locked.</Text>
      ) : p.canSignoff ? (
        <>
          {failing.length ? <Text style={styles.warnText}>⚠ Cross-checks failing: {failing.join(', ')}. You may override with a note.</Text> : null}
          <Field label="Sign-off note (optional)" value={note} onChangeText={setNote} />
          <View style={styles.actions}>
            <Button title="Finalize & lock" onPress={() => finalize(false)} loading={p.busy} disabled={!p.preview} />
            {failing.length ? <Button title="Override & finalize" variant="ghost" onPress={() => finalize(true)} loading={p.busy} /> : null}
          </View>
        </>
      ) : <Text style={styles.stepHint}>MC sign-off required to finalize.</Text>}
    </Card>
  );
}

function KV({ label, v }: { label: string; v: number | null | undefined }) {
  return (
    <View style={styles.kvItem}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvVal}>{fmt(v)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing(6) },
  container: { padding: spacing(3), paddingBottom: spacing(10), maxWidth: 1200, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing(2), flexWrap: 'wrap', marginTop: spacing(1) },
  title: { fontSize: 22, fontWeight: '800', color: colors.textPrimary },
  statusLine: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  notice: { fontSize: 13, color: colors.positive, marginTop: spacing(1) },
  body: { flexDirection: 'row', gap: spacing(3), marginTop: spacing(2), flexWrap: 'wrap' },
  rail: { width: 220, gap: 2 },
  railItem: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), padding: spacing(1), borderRadius: radius.md },
  railItemActive: { backgroundColor: colors.panelElevated },
  railDot: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  railDotActive: { borderColor: colors.accent },
  railDotDone: { backgroundColor: colors.positive, borderColor: colors.positive },
  railDotText: { fontSize: 11, color: colors.textPrimary, fontWeight: '700' },
  railLabel: { fontSize: 13, color: colors.textSecondary, flex: 1 },
  railLabelActive: { color: colors.textPrimary, fontWeight: '700' },
  content: { flex: 1, minWidth: 360 },
  stepCard: { padding: spacing(3), gap: spacing(1) },
  stepTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  stepHint: { fontSize: 13, color: colors.textMuted, marginBottom: spacing(1), lineHeight: 19 },
  subSection: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginTop: spacing(2) },
  actions: { flexDirection: 'row', gap: spacing(2), marginTop: spacing(2), flexWrap: 'wrap' },
  uploadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), paddingVertical: spacing(1), borderBottomWidth: 1, borderBottomColor: colors.border },
  uploadLabel: { fontSize: 14, color: colors.textPrimary, fontWeight: '600' },
  uploadMeta: { fontSize: 12, color: colors.textMuted },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  badgeOk: { backgroundColor: '#13351f' }, badgeNo: { backgroundColor: '#2a2030' },
  badgeText: { fontSize: 11, color: colors.textPrimary, fontWeight: '700' },
  summaryBox: { backgroundColor: colors.inputBg, borderRadius: radius.md, padding: spacing(1.5), marginTop: spacing(1) },
  summaryText: { fontSize: 12, color: colors.textSecondary },
  warnText: { fontSize: 12, color: colors.warning, marginTop: 4 },
  tableScrollX: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  tableBody: { flexDirection: 'column' },
  tableCount: { fontSize: 12, color: colors.textMuted, marginBottom: 4 },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  trHead: { backgroundColor: colors.panelElevated, position: 'relative' },
  th: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, padding: 6 },
  td: { fontSize: 12, color: colors.textPrimary, padding: 6 },
  tdFlat: { fontWeight: '700' },
  tdMuted: { color: colors.textMuted },
  cellInput: { fontSize: 12, color: colors.textPrimary, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 4, margin: 2 },
  totalLine: { fontSize: 13, fontWeight: '700', color: colors.textPrimary, marginTop: spacing(1) },
  kv: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1), marginTop: spacing(1) },
  kvItem: { backgroundColor: colors.inputBg, borderRadius: radius.md, padding: spacing(1.5), minWidth: 150 },
  kvLabel: { fontSize: 11, color: colors.textMuted },
  kvVal: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2) },
  remarkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginTop: spacing(1) },
  remarkFlat: { width: 120, fontSize: 13, color: colors.textPrimary, fontWeight: '600' },
  remarkInput: { flex: 1, fontSize: 13, color: colors.textPrimary, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 8 },
  badgeInline: { fontSize: 13, fontWeight: '700', marginVertical: spacing(1) },
  okText: { color: colors.positive }, badText: { color: colors.negative },
  checks: { gap: 4, marginVertical: spacing(1) },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1) },
  checkDot: { fontSize: 15, fontWeight: '800', width: 18 },
  checkLabel: { fontSize: 13, color: colors.textPrimary, flex: 1 },
  checkVal: { fontSize: 13, color: colors.textSecondary },
  cashBox: { marginTop: spacing(1), borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing(1) },
  cashFlat: { backgroundColor: colors.inputBg, borderRadius: radius.md, padding: spacing(1.5), marginTop: spacing(1), gap: 6 },
  cashFlatHead: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  cashRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(2), flexWrap: 'wrap' },
  cashAmt: { fontSize: 13, color: colors.textSecondary, flex: 1, minWidth: 180 },
  cashState: { fontSize: 13, color: colors.textMuted, fontWeight: '700' },
  toggle: { flexDirection: 'row', gap: 6 },
  toggleBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 6 },
  toggleOn: { backgroundColor: '#13351f', borderColor: colors.positive },
  toggleOnBad: { backgroundColor: '#3a1f24', borderColor: colors.negative },
  toggleTxt: { fontSize: 12, color: colors.textSecondary, fontWeight: '700' },
  toggleTxtOn: { color: colors.textPrimary },
  excFlat: { backgroundColor: colors.inputBg, borderRadius: radius.md, padding: spacing(1.5), marginTop: spacing(1), gap: 4 },
  excHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1), flexWrap: 'wrap' },
  excChips: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  excChip: { fontSize: 10, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
  excChipHard: { backgroundColor: '#3a1f24', color: colors.negative },
  excChipSoft: { backgroundColor: colors.panelElevated, color: colors.textSecondary },
  excDetail: { fontSize: 12, color: colors.textMuted },
});
