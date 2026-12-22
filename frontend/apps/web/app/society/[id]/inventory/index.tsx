import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type {
  InventoryConsumptionOut,
  InventoryIndentOut, InventoryInsightsOut, InventoryItemOut, InventoryReceiptOut,
  InventorySummaryOut, InventoryWithdrawalOut, SocietyResponse,
} from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, ErrorText } from '../../../../src/components';
import { dtIST } from '../../../../src/datetime';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';

type Tab = 'stock' | 'insights' | 'report' | 'withdrawals' | 'indents' | 'arrivals';
type StockFilter = 'all' | 'low' | 'out';
type CartMode = 'withdraw' | 'indent' | 'receipt';

const mkKey = (y: number, m0: number) => `${y}-${String(m0 + 1).padStart(2, '0')}`;  // m0 = 0-based month
const parseMk = (mk: string): [number, number] => {
  const y = Number(mk.slice(0, 4));
  const m = Number(mk.slice(5, 7));
  return [y, m - 1];  // 0-based month
};
const thisMonthKey = () => { const d = new Date(); return mkKey(d.getFullYear(), d.getMonth()); };
const shiftMonth = (mk: string, delta: number) => {
  const [y, m0] = parseMk(mk);
  const d = new Date(y, m0 + delta, 1);
  return mkKey(d.getFullYear(), d.getMonth());
};
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (mk: string) => { const [y, m0] = parseMk(mk); return `${MONTH_NAMES[m0]} ${y}`; };

const STATUS_COLOR: Record<string, string> = {
  pending: colors.warning, approved: colors.positive, rejected: colors.negative,
  open: colors.accent, received: colors.positive, closed: colors.textMuted, cancelled: colors.textMuted,
};
const fmtQty = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2));

const INSIGHT_STATUS: Record<string, { color: string; label: string }> = {
  out: { color: colors.negative, label: 'Out of stock' },
  depleting: { color: colors.negative, label: 'Depleting' },
  watch: { color: colors.warning, label: 'Watch' },
  ok: { color: colors.textMuted, label: 'OK' },
};
const TREND_GLYPH: Record<string, string> = {
  accelerating: '▲ rising', steady: '→ steady', slowing: '▼ easing', idle: '· idle',
};
const coverLabel = (d: number | null) =>
  d == null ? 'no recent use' : d >= 999 ? '>2y cover' : `${fmtQty(d)}d cover`;

// ── Cart modal: pick items + qty for a withdrawal / indent / receipt ────────────
function CartModal({ items, mode, onClose, onSubmit }: {
  items: InventoryItemOut[]; mode: CartMode;
  onClose: () => void;
  onSubmit: (lines: { item_id: string; qty: number }[], meta: { purpose?: string; vendor?: string; notes?: string }) => Promise<void>;
}) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [purpose, setPurpose] = useState('');
  const [vendor, setVendor] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const title = mode === 'withdraw' ? 'New withdrawal request'
    : mode === 'indent' ? 'Raise procurement indent' : 'Log material arrival';
  const filtered = items.filter((it) => it.name.toLowerCase().includes(q.toLowerCase()));
  const chosen = Object.entries(qty).filter(([, v]) => Number(v) > 0).length;

  const submit = async () => {
    const lines = Object.entries(qty)
      .map(([item_id, v]) => ({ item_id, qty: Number(v) }))
      .filter((l) => l.qty > 0);
    if (!lines.length) { setErr('Set a quantity on at least one item.'); return; }
    setSaving(true); setErr(null);
    try {
      await onSubmit(lines, { purpose: purpose || undefined, vendor: vendor || undefined });
      onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); setSaving(false); }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalWrap}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{title}</Text>
          <ErrorText>{err}</ErrorText>
          {mode === 'withdraw' && (
            <TextInput style={styles.metaInput} placeholder="Purpose (e.g. B block daily)" placeholderTextColor={colors.textMuted}
              value={purpose} onChangeText={setPurpose} />
          )}
          {(mode === 'indent' || mode === 'receipt') && (
            <TextInput style={styles.metaInput} placeholder="Vendor (optional)" placeholderTextColor={colors.textMuted}
              value={vendor} onChangeText={setVendor} />
          )}
          <TextInput style={styles.metaInput} placeholder="Search items…" placeholderTextColor={colors.textMuted}
            value={q} onChangeText={setQ} />
          <ScrollView style={styles.cartList}>
            {filtered.map((it) => (
              <View key={it.id} style={styles.cartRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cartName}>{it.name}</Text>
                  <Text style={styles.cartSub}>on hand {fmtQty(it.on_hand)} {it.unit}{it.low ? ' · low' : ''}</Text>
                </View>
                <TextInput style={styles.qtyInput} keyboardType="numeric" placeholder="0" placeholderTextColor={colors.textMuted}
                  value={qty[it.id] ?? ''} onChangeText={(v) => setQty((m) => ({ ...m, [it.id]: v }))} />
                <Text style={styles.qtyUnit}>{it.unit}</Text>
              </View>
            ))}
            {filtered.length === 0 && <Text style={styles.muted}>No items match.</Text>}
          </ScrollView>
          <View style={styles.modalBtns}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title={saving ? 'Saving…' : `${mode === 'withdraw' ? 'Request' : mode === 'indent' ? 'Raise indent' : 'Log arrival'} (${chosen})`}
              onPress={submit} loading={saving} disabled={saving || chosen === 0} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default function InventoryHome() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const role = me?.role ?? '';
  // MEP disciplines draw from their own store the way HK Supervisor draws from HK's
  // (mirrors INVENTORY_WITHDRAW_ROLES / _MEP_STORE_ROLES on the backend).
  const MEP_STORE_ROLES = ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'STP Operator', 'Gas Operator', 'Fire Operator'];
  const canWithdraw = privileged || ['HK Supervisor', 'AFM', 'FM', 'CRM', ...MEP_STORE_ROLES].includes(role);
  const canApprove = privileged || ['AFM', 'FM', 'CRM'].includes(role);
  const canIndent = privileged || ['AFM', 'FM'].includes(role);
  const canReceipt = privileged || ['AFM', 'FM', 'CRM'].includes(role);
  const canReceiptApprove = privileged; // MC / committee / admin

  // Which department store(s) this user sees. MEP disciplines → their own MEP store;
  // HK staff → HK; the ops chain (FM/AFM/CRM/MC/SO) + privileged → both (a toggle).
  const seesBoth = privileged || ['AFM', 'FM', 'CRM', 'MC', 'Security Officer'].includes(role);
  const depts: string[] = seesBoth ? ['HK', 'MEP'] : MEP_STORE_ROLES.includes(role) ? ['MEP'] : ['HK'];
  const [dept, setDept] = useState<string>(depts[0] as string);

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [tab, setTab] = useState<Tab>('stock');
  const [summary, setSummary] = useState<InventorySummaryOut | null>(null);
  const [items, setItems] = useState<InventoryItemOut[]>([]);
  const [withdrawals, setWithdrawals] = useState<InventoryWithdrawalOut[]>([]);
  const [indents, setIndents] = useState<InventoryIndentOut[]>([]);
  const [receipts, setReceipts] = useState<InventoryReceiptOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [cart, setCart] = useState<CartMode | null>(null);
  const [itemSearch, setItemSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [insights, setInsights] = useState<InventoryInsightsOut | null>(null);
  const [month, setMonth] = useState<string>(thisMonthKey());
  const [report, setReport] = useState<InventoryConsumptionOut | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Consumption report loads on demand (its own month filter, independent of the board data).
  React.useEffect(() => {
    if (tab !== 'report' || !id) return;
    let alive = true;
    setReportLoading(true); setReport(null);
    api.admin.inventory.consumption(id, month, dept)
      .then((r) => { if (alive) setReport(r); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Report failed'); })
      .finally(() => { if (alive) setReportLoading(false); });
    return () => { alive = false; };
  }, [tab, id, month, dept]);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.inventory.summary(id, dept),
      api.admin.inventory.listItems(id, { department: dept }),
      api.admin.inventory.listWithdrawals(id, { department: dept }),
      api.admin.inventory.listIndents(id, { department: dept }),
      api.admin.inventory.listReceipts(id, { department: dept }),
      api.admin.inventory.insights(id, { department: dept }),
    ])
      .then(([soc, sm, its, wds, inds, rcs, ins]) => {
        setSociety(soc); setSummary(sm); setItems(its); setWithdrawals(wds);
        setIndents(inds); setReceipts(rcs); setInsights(ins);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id, dept]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const submitCart = async (lines: { item_id: string; qty: number }[], meta: { purpose?: string; vendor?: string }) => {
    if (!id || !cart) return;
    if (cart === 'withdraw') await api.admin.inventory.createWithdrawal(id, { department: dept, purpose: meta.purpose, lines });
    else if (cart === 'indent') await api.admin.inventory.createIndent(id, { department: dept, vendor: meta.vendor, lines });
    else await api.admin.inventory.createReceipt(id, { department: dept, vendor: meta.vendor, lines });
    load();
  };

  const act = async (fn: () => Promise<unknown>, key: string) => {
    setBusy(key); setError(null);
    try { await fn(); load(); } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); } finally { setBusy(null); }
  };

  const alertCount = (insights?.out_count ?? 0) + (insights?.depleting_count ?? 0);
  const tabs: { key: Tab; label: string; badge?: number }[] = [
    { key: 'stock', label: 'Stock' },
    { key: 'insights', label: 'Insights', badge: alertCount },
    { key: 'report', label: 'Consumption' },
    { key: 'withdrawals', label: 'Withdrawals', badge: summary?.pending_withdrawals },
    { key: 'indents', label: 'Indents', badge: summary?.open_indents },
    { key: 'arrivals', label: 'Arrivals', badge: summary?.pending_receipts },
  ];

  const lineList = (lines: { item_name: string; qty: number; unit: string }[]) =>
    lines.map((l, i) => `${l.item_name} ×${fmtQty(l.qty)}${l.unit ? ` ${l.unit}` : ''}`).join(' · ');

  const categories = Array.from(new Set(items.map((it) => it.category).filter(Boolean))) as string[];
  const stockItems = items.filter((it) =>
    it.name.toLowerCase().includes(itemSearch.toLowerCase())
    && (catFilter === 'all' || it.category === catFilter)
    && (stockFilter === 'all'
      || (stockFilter === 'out' && it.on_hand <= 0)
      || (stockFilter === 'low' && it.low)));

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Store & Inventory' },
      ]} />
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Store & Inventory</Text>
          <Text style={styles.subtitle}>{dept === 'MEP' ? 'MEP' : 'HK'} material stock · withdrawals · procurement</Text>
        </View>
        <Pressable onPress={load}><Text style={styles.refresh}>↻</Text></Pressable>
      </View>

      {depts.length > 1 && (
        <View style={styles.deptRow}>
          {depts.map((dp) => (
            <Pressable key={dp} onPress={() => { setDept(dp); setTab('stock'); setItemSearch(''); setCatFilter('all'); setStockFilter('all'); }}
              style={[styles.deptBtn, dept === dp && styles.deptBtnOn]}>
              <Text style={[styles.deptTx, dept === dp && styles.deptTxOn]}>{dp} store</Text>
            </Pressable>
          ))}
        </View>
      )}
      <ErrorText>{error}</ErrorText>

      {summary && (
        <View style={styles.statRow}>
          <View style={styles.stat}><Text style={styles.statV}>{summary.items}</Text><Text style={styles.statL}>Items</Text></View>
          <View style={styles.stat}><Text style={[styles.statV, summary.low_stock > 0 && { color: colors.warning }]}>{summary.low_stock}</Text><Text style={styles.statL}>Low stock</Text></View>
          <View style={styles.stat}><Text style={[styles.statV, (summary.pending_withdrawals + summary.pending_receipts) > 0 && { color: colors.accent }]}>{summary.pending_withdrawals + summary.pending_receipts}</Text><Text style={styles.statL}>To approve</Text></View>
        </View>
      )}

      <View style={styles.tabs}>
        {tabs.map((t) => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabOn]}>
            <Text style={[styles.tabTx, tab === t.key && styles.tabTxOn]}>{t.label}{t.badge ? ` (${t.badge})` : ''}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} /> : (
        <>
          {/* STOCK */}
          {tab === 'stock' && (
            <>
              <View style={styles.actionRow}>
                {canWithdraw && <Button title="− Withdraw" onPress={() => setCart('withdraw')} />}
                {canIndent && <Button title="+ Raise indent" variant="ghost" onPress={() => setCart('indent')} />}
              </View>
              <TextInput style={styles.search} placeholder="Search items…" placeholderTextColor={colors.textMuted}
                value={itemSearch} onChangeText={setItemSearch} />
              <View style={styles.filterRow}>
                {([['all', 'All'], ['low', 'Low'], ['out', 'Out']] as [StockFilter, string][]).map(([k, lbl]) => (
                  <Pressable key={k} onPress={() => setStockFilter(k)} style={[styles.chip, stockFilter === k && styles.chipOn]}>
                    <Text style={[styles.chipTx, stockFilter === k && styles.chipTxOn]}>{lbl}</Text>
                  </Pressable>
                ))}
              </View>
              {categories.length > 1 && (
                <View style={styles.filterRow}>
                  <Pressable onPress={() => setCatFilter('all')} style={[styles.chip, catFilter === 'all' && styles.chipOn]}>
                    <Text style={[styles.chipTx, catFilter === 'all' && styles.chipTxOn]}>All categories</Text>
                  </Pressable>
                  {categories.map((c) => (
                    <Pressable key={c} onPress={() => setCatFilter(c)} style={[styles.chip, catFilter === c && styles.chipOn]}>
                      <Text style={[styles.chipTx, catFilter === c && styles.chipTxOn]}>{c}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <Text style={styles.countLine}>{stockItems.length} of {items.length} items</Text>
              <Card>
                {stockItems.map((it, i) => {
                  const showHeader = !!it.category && it.category !== stockItems[i - 1]?.category;
                  return (
                    <React.Fragment key={it.id}>
                      {showHeader && <Text style={styles.catHeader}>{it.category}</Text>}
                      <View style={[styles.itemRow, i > 0 && !showHeader && styles.itemRowBorder]}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemName}>{it.name}</Text>
                          {it.subcategory ? <Text style={styles.itemCat}>{it.subcategory}</Text> : null}
                        </View>
                        {it.low && <View style={styles.lowPill}><Text style={styles.lowTx}>low</Text></View>}
                        <Text style={[styles.itemQty, it.on_hand <= 0 && { color: colors.negative }]}>{fmtQty(it.on_hand)}</Text>
                        <Text style={styles.itemUnit}>{it.unit}</Text>
                      </View>
                    </React.Fragment>
                  );
                })}
                {stockItems.length === 0 && <Text style={styles.muted}>No items.</Text>}
              </Card>
            </>
          )}

          {/* INSIGHTS — burn rate + depletion alerts */}
          {tab === 'insights' && insights && (
            <>
              <View style={styles.alertRow}>
                <View style={[styles.alertTile, { borderColor: colors.negative }]}>
                  <Text style={[styles.alertN, { color: colors.negative }]}>{insights.out_count}</Text>
                  <Text style={styles.alertL}>Out of stock</Text>
                </View>
                <View style={[styles.alertTile, { borderColor: colors.negative }]}>
                  <Text style={[styles.alertN, { color: colors.negative }]}>{insights.depleting_count}</Text>
                  <Text style={styles.alertL}>Depleting (&lt;14d)</Text>
                </View>
                <View style={[styles.alertTile, { borderColor: colors.accent }]}>
                  <Text style={[styles.alertN, { color: colors.accent }]}>{insights.fast_burn_count}</Text>
                  <Text style={styles.alertL}>Burn rising</Text>
                </View>
              </View>
              <Text style={styles.countLine}>
                Days-of-cover = stock ÷ recent daily use, over the last {insights.window_days} days. Rank: most urgent first.
              </Text>
              <Card>
                {insights.items.filter((r) => r.status !== 'ok' || r.consumed_30d > 0).map((r, i) => {
                  const st = INSIGHT_STATUS[r.status] ?? { color: colors.textMuted, label: r.status };
                  return (
                    <View key={r.item_id} style={[styles.insRow, i > 0 && styles.itemRowBorder]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemName}>{r.name}</Text>
                        <Text style={styles.itemCat}>
                          {r.category ? `${r.category} · ` : ''}{coverLabel(r.days_cover)} · {TREND_GLYPH[r.trend]}
                        </Text>
                        <Text style={styles.insBurn}>
                          this month {fmtQty(r.consumed_30d)} {r.unit} · prev {fmtQty(r.consumed_prev_30d)} {r.unit}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <View style={[styles.badge, { borderColor: st.color }]}>
                          <Text style={[styles.badgeTx, { color: st.color }]}>{st.label}</Text>
                        </View>
                        <Text style={[styles.insOnHand, r.on_hand <= 0 && { color: colors.negative }]}>{fmtQty(r.on_hand)} {r.unit}</Text>
                      </View>
                    </View>
                  );
                })}
                {insights.items.filter((r) => r.status !== 'ok' || r.consumed_30d > 0).length === 0 && (
                  <Text style={styles.muted}>No usage yet — alerts appear as withdrawals are recorded.</Text>
                )}
              </Card>
            </>
          )}

          {/* CONSUMPTION REPORT — per department, per item, for a month */}
          {tab === 'report' && (
            <>
              <View style={styles.monthRow}>
                <Pressable onPress={() => setMonth((m) => shiftMonth(m, -1))} style={styles.monthBtn}><Text style={styles.monthBtnTx}>‹</Text></Pressable>
                <Text style={styles.monthLabel}>{monthLabel(month)}</Text>
                <Pressable
                  onPress={() => { const n = shiftMonth(month, 1); if (n <= thisMonthKey()) setMonth(n); }}
                  style={[styles.monthBtn, month >= thisMonthKey() && { opacity: 0.35 }]}
                  disabled={month >= thisMonthKey()}><Text style={styles.monthBtnTx}>›</Text></Pressable>
              </View>
              <Text style={styles.countLine}>
                Opening stock, added (receipts) and consumed (withdrawals) for the month — closing = opening + added − consumed. From the stock ledger.
              </Text>
              {reportLoading && <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing(2) }} />}
              {!reportLoading && report && report.departments.length === 0 && (
                <Text style={styles.muted}>No stock movement or balances for {monthLabel(month)}.</Text>
              )}
              {!reportLoading && report && report.departments.map((d) => (
                <Card key={d.department} style={{ marginBottom: spacing(2) }}>
                  <Text style={styles.repDept}>{d.department} store · {d.item_count} item{d.item_count === 1 ? '' : 's'}</Text>
                  <View style={[styles.repRow, styles.repHead]}>
                    <Text style={[styles.repName, styles.repHeadTx]}>Item</Text>
                    <Text style={[styles.repNum, styles.repHeadTx]}>Open</Text>
                    <Text style={[styles.repNum, styles.repHeadTx]}>Added</Text>
                    <Text style={[styles.repNum, styles.repHeadTx]}>Used</Text>
                    <Text style={[styles.repNum, styles.repHeadTx]}>Close</Text>
                  </View>
                  {d.items.map((r, i) => (
                    <View key={r.item_id} style={[styles.repRow, i > 0 && styles.itemRowBorder]}>
                      <View style={styles.repName}>
                        <Text style={styles.itemName} numberOfLines={1}>{r.name}</Text>
                        <Text style={styles.itemCat}>{r.code}{r.category ? ` · ${r.category}` : ''} · {r.unit}</Text>
                      </View>
                      <Text style={styles.repNum}>{fmtQty(r.opening)}</Text>
                      <Text style={[styles.repNum, r.added > 0 && { color: colors.positive }]}>{r.added > 0 ? `+${fmtQty(r.added)}` : '—'}</Text>
                      <Text style={[styles.repNum, r.consumed > 0 && { color: colors.negative }]}>{r.consumed > 0 ? `−${fmtQty(r.consumed)}` : '—'}</Text>
                      <Text style={[styles.repNum, styles.repClose]}>{fmtQty(r.closing)}</Text>
                    </View>
                  ))}
                </Card>
              ))}
            </>
          )}

          {/* WITHDRAWALS */}
          {tab === 'withdrawals' && (
            <>
              {canWithdraw && <View style={styles.actionRow}><Button title="− New withdrawal" onPress={() => setCart('withdraw')} /></View>}
              {withdrawals.map((w) => (
                <Card key={w.id} style={styles.recCard}>
                  <View style={styles.recHead}>
                    <Text style={styles.recWho}>{w.requested_by ?? '—'}{w.requested_role ? ` · ${w.requested_role}` : ''}</Text>
                    <View style={[styles.badge, { borderColor: STATUS_COLOR[w.status] ?? colors.border }]}>
                      <Text style={[styles.badgeTx, { color: STATUS_COLOR[w.status] ?? colors.textMuted }]}>{w.status}</Text>
                    </View>
                  </View>
                  {w.purpose ? <Text style={styles.recPurpose}>{w.purpose}</Text> : null}
                  <Text style={styles.recLines}>{lineList(w.lines)}</Text>
                  <Text style={styles.recMeta}>{dtIST(w.created_at)}{w.decided_by ? ` · ${w.status} by ${w.decided_by}` : ''}</Text>
                  {w.status === 'pending' && canApprove && (
                    <View style={styles.recBtns}>
                      <Button title={busy === `wa${w.id}` ? '…' : 'Approve'} onPress={() => act(() => api.admin.inventory.approveWithdrawal(id, w.id), `wa${w.id}`)} disabled={!!busy} />
                      <Button title="Reject" variant="ghost" onPress={() => act(() => api.admin.inventory.rejectWithdrawal(id, w.id), `wr${w.id}`)} disabled={!!busy} />
                    </View>
                  )}
                </Card>
              ))}
              {withdrawals.length === 0 && <Card><Text style={styles.muted}>No withdrawals yet.</Text></Card>}
            </>
          )}

          {/* INDENTS */}
          {tab === 'indents' && (
            <>
              {canIndent && <View style={styles.actionRow}><Button title="+ Raise indent" onPress={() => setCart('indent')} /></View>}
              {indents.map((ind) => (
                <Card key={ind.id} style={styles.recCard}>
                  <View style={styles.recHead}>
                    <Text style={styles.recWho}>{ind.title}</Text>
                    <View style={[styles.badge, { borderColor: STATUS_COLOR[ind.status] ?? colors.border }]}>
                      <Text style={[styles.badgeTx, { color: STATUS_COLOR[ind.status] ?? colors.textMuted }]}>{ind.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.recLines}>{lineList(ind.lines)}</Text>
                  <Text style={styles.recMeta}>
                    {ind.raised_by ? `${ind.raised_by} · ` : ''}{dtIST(ind.created_at)}
                    {ind.payment_status ? ` · 💳 ${ind.payment_stage ?? ind.payment_status}` : ''}
                  </Text>
                  <View style={styles.recBtns}>
                    {ind.payment_request_id && (
                      <Button title="Open in Payments" variant="ghost" onPress={() => router.push(`/society/${id}/payments`)} />
                    )}
                    {ind.status === 'open' && canReceipt && (
                      <Button title="Log arrival" onPress={() => setCart('receipt')} />
                    )}
                    {ind.status === 'open' && canIndent && (
                      <Button title={busy === `ic${ind.id}` ? '…' : 'Cancel'} variant="ghost" onPress={() => act(() => api.admin.inventory.cancelIndent(id, ind.id), `ic${ind.id}`)} disabled={!!busy} />
                    )}
                  </View>
                </Card>
              ))}
              {indents.length === 0 && <Card><Text style={styles.muted}>No indents yet.</Text></Card>}
            </>
          )}

          {/* ARRIVALS (receipts / GRN) */}
          {tab === 'arrivals' && (
            <>
              {canReceipt && <View style={styles.actionRow}><Button title="+ Log arrival" onPress={() => setCart('receipt')} /></View>}
              {receipts.map((r) => (
                <Card key={r.id} style={styles.recCard}>
                  <View style={styles.recHead}>
                    <Text style={styles.recWho}>{r.vendor ?? 'Material arrival'}</Text>
                    <View style={[styles.badge, { borderColor: STATUS_COLOR[r.status] ?? colors.border }]}>
                      <Text style={[styles.badgeTx, { color: STATUS_COLOR[r.status] ?? colors.textMuted }]}>{r.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.recLines}>{lineList(r.lines)}</Text>
                  <Text style={styles.recMeta}>{r.added_by ? `${r.added_by} · ` : ''}{dtIST(r.created_at)}{r.decided_by ? ` · ${r.status} by ${r.decided_by}` : ''}</Text>
                  {r.status === 'pending' && (
                    canReceiptApprove ? (
                      <View style={styles.recBtns}>
                        <Button title={busy === `ra${r.id}` ? '…' : 'Approve (add stock)'} onPress={() => act(() => api.admin.inventory.approveReceipt(id, r.id), `ra${r.id}`)} disabled={!!busy} />
                        <Button title="Reject" variant="ghost" onPress={() => act(() => api.admin.inventory.rejectReceipt(id, r.id), `rr${r.id}`)} disabled={!!busy} />
                      </View>
                    ) : <Text style={styles.awaitTx}>Awaiting MC approval to add stock</Text>
                  )}
                </Card>
              ))}
              {receipts.length === 0 && <Card><Text style={styles.muted}>No arrivals yet.</Text></Card>}
            </>
          )}
        </>
      )}

      {cart && <CartModal items={items} mode={cart} onClose={() => setCart(null)} onSubmit={submitCart} />}
      <View style={{ height: spacing(6) }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 820, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  refresh: { color: colors.accent, fontSize: 20, fontWeight: '700' },
  statRow: { flexDirection: 'row', gap: spacing(1), marginVertical: spacing(1.5) },
  stat: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing(1.25), alignItems: 'center' },
  statV: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  statL: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  deptRow: { flexDirection: 'row', gap: spacing(0.75), marginTop: spacing(1), marginBottom: spacing(0.5) },
  deptBtn: { flex: 1, paddingVertical: spacing(1), borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  deptBtnOn: { backgroundColor: colors.panelElevated, borderColor: colors.accent },
  deptTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '800' },
  deptTxOn: { color: colors.accent },
  tabs: { flexDirection: 'row', gap: spacing(0.5), marginBottom: spacing(1.5), flexWrap: 'wrap' },
  tab: { paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.75), borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  tabTxOn: { color: colors.accentText },
  actionRow: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(1.5), flexWrap: 'wrap' },
  search: { height: 40, backgroundColor: colors.inputBg, color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing(1.5), marginBottom: spacing(1.5) },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(1) },
  itemRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  itemName: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  itemCat: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  catHeader: { color: colors.accent, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: spacing(1.5), marginBottom: spacing(0.5), paddingTop: spacing(1), borderTopWidth: 1, borderTopColor: colors.border },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75), marginBottom: spacing(1) },
  chip: { paddingHorizontal: spacing(1.5), paddingVertical: spacing(0.6), borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.panelElevated, borderColor: colors.accent },
  chipTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  chipTxOn: { color: colors.accent },
  countLine: { color: colors.textMuted, fontSize: 11, marginBottom: spacing(1) },
  alertRow: { flexDirection: 'row', gap: spacing(1), marginBottom: spacing(1.5) },
  alertTile: { flex: 1, borderWidth: 1, borderRadius: radius.md, padding: spacing(1.25), alignItems: 'center' },
  alertN: { fontSize: 22, fontWeight: '800' },
  alertL: { color: colors.textMuted, fontSize: 10.5, marginTop: 2, textAlign: 'center' },
  insRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: spacing(1.25), gap: spacing(1) },
  insBurn: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  insOnHand: { color: colors.textPrimary, fontSize: 14, fontWeight: '800', marginTop: spacing(0.5) },
  itemQty: { color: colors.textPrimary, fontSize: 16, fontWeight: '800', minWidth: 38, textAlign: 'right' },
  itemUnit: { color: colors.textMuted, fontSize: 12, minWidth: 34 },
  lowPill: { borderWidth: 1, borderColor: colors.warning, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  lowTx: { color: colors.warning, fontSize: 10, fontWeight: '800' },
  recCard: { marginBottom: spacing(1.25), gap: spacing(0.5) },
  recHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(1) },
  recWho: { color: colors.textPrimary, fontSize: 14, fontWeight: '800', flex: 1 },
  recPurpose: { color: colors.textSecondary, fontSize: 13 },
  recLines: { color: colors.textSecondary, fontSize: 13 },
  recMeta: { color: colors.textMuted, fontSize: 11.5 },
  recBtns: { flexDirection: 'row', gap: spacing(1), marginTop: spacing(0.5), flexWrap: 'wrap' },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  badgeTx: { fontSize: 11, fontWeight: '800' },
  awaitTx: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic', marginTop: spacing(0.5) },
  muted: { color: colors.textMuted, fontSize: 13, paddingVertical: spacing(1) },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing(2), marginBottom: spacing(1) },
  monthBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.panel },
  monthBtnTx: { color: colors.accent, fontSize: 20, fontWeight: '700', lineHeight: 22 },
  monthLabel: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', minWidth: 120, textAlign: 'center' },
  repDept: { color: colors.accent, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing(1) },
  repRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing(1) },
  repHead: { paddingBottom: spacing(0.5) },
  repHeadTx: { color: colors.textMuted, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  repName: { flex: 1, paddingRight: spacing(1) },
  repNum: { width: 52, textAlign: 'right', color: colors.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] },
  repClose: { color: colors.textPrimary, fontWeight: '700' },
  modalWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: colors.panel, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing(2), maxHeight: '88%' },
  modalTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '800', marginBottom: spacing(1) },
  metaInput: { height: 42, backgroundColor: colors.inputBg, color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing(1.5), marginBottom: spacing(1) },
  cartList: { maxHeight: 360, marginBottom: spacing(1) },
  cartRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingVertical: spacing(0.75), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  cartName: { color: colors.textPrimary, fontSize: 13.5, fontWeight: '600' },
  cartSub: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  qtyInput: { width: 60, height: 38, backgroundColor: colors.inputBg, color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1), textAlign: 'center' },
  qtyUnit: { color: colors.textMuted, fontSize: 11, minWidth: 30 },
  modalBtns: { flexDirection: 'row', gap: spacing(1), justifyContent: 'flex-end', marginTop: spacing(0.5) },
});
