import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput,
  useWindowDimensions, View,
} from 'react-native';

import type { IssueItemDetail, IssueItemOut, MemberOut, SocietyResponse } from '@rwa/api';

import { api } from '../../../../src/api';
import { Breadcrumb } from '../../../../src/Breadcrumb';
import { Button, Card, DateField, ErrorText } from '../../../../src/components';
import { fmtIST, fmtISTDate } from '../../../../src/datetime';
import { PhotoThumb } from '../../../../src/PhotoThumb';
import { pickImages } from '../../../../src/pickImages';
import { useAuthStore } from '../../../../src/store';
import { colors, radius, spacing } from '../../../../src/theme';
import { DragItem, DropZone } from '../../../../src/WebDnd';

const COLUMNS = [
  { key: 'new', label: 'New' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'job_done', label: 'Job Done' },
  { key: 'verified', label: 'Verified' },
] as const;
const ROLES = ['AFM', 'FM', 'CRM', 'MC'] as const;
const DEPARTMENTS = ['Fire', 'MEP', 'Security', 'Admin'] as const;
const PRIORITIES = ['low', 'med', 'high'] as const;

const ROLE_COLOR: Record<string, string> = { AFM: '#6c7a89', FM: '#3d8fd1', CRM: '#9b59b6', MC: '#3dba7a' };
const DEPT_COLOR: Record<string, string> = { Fire: '#e05252', MEP: '#3d8fd1', Security: '#9b59b6', Admin: '#6c7a89' };
const PRIO_COLOR: Record<string, string> = { low: '#5c6d82', med: '#d4a017', high: '#e05252' };
const statusLabel = (k: string) => COLUMNS.find((c) => c.key === k)?.label ?? k;

// Age-in-status (SLA) colour: 1-2d green · 3-4d yellow · 5-7d orange · >7d red
const AGE_GREEN = '#3dba7a', AGE_YELLOW = '#d4a017', AGE_ORANGE = '#e08a2e', AGE_RED = '#e05252';
function daysInStatus(it: IssueItemOut): number {
  const since = it.status_since ?? it.created_at;
  const ms = Date.now() - new Date(since).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}
type AgeBand = 'green' | 'yellow' | 'orange' | 'red';
function ageBand(days: number): AgeBand {
  if (days <= 2) return 'green';
  if (days <= 4) return 'yellow';
  if (days <= 7) return 'orange';
  return 'red';
}
const AGE_BAND_COLOR: Record<AgeBand, string> = { green: AGE_GREEN, yellow: AGE_YELLOW, orange: AGE_ORANGE, red: AGE_RED };
function ageColor(days: number): string {
  return AGE_BAND_COLOR[ageBand(days)];
}
const AGE_FILTERS: { key: AgeBand | 'all'; label: string }[] = [
  { key: 'all', label: 'Any age' },
  { key: 'green', label: '1–2d' },
  { key: 'yellow', label: '3–4d' },
  { key: 'orange', label: '5–7d' },
  { key: 'red', label: '>7d' },
];
const UNASSIGNED = '__unassigned__';

export default function IssueTracker() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.me);
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const canEdit = privileged || ROLES.includes((me?.role ?? '') as (typeof ROLES)[number]);
  const canManage = privileged || ['CRM', 'MC'].includes(me?.role ?? '');
  const { width } = useWindowDimensions();
  const isPhone = width < 768;

  const [society, setSociety] = useState<SocietyResponse | null>(null);
  const [items, setItems] = useState<IssueItemOut[]>([]);
  const [inbox, setInbox] = useState<IssueItemOut[]>([]);
  const [members, setMembers] = useState<MemberOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<string>('new');
  const [view, setView] = useState<'board' | 'inbox' | 'completed'>('board');
  const [detail, setDetail] = useState<IssueItemDetail | null>(null);
  const [detailInit, setDetailInit] = useState<string | null>(null);  // pre-selected "Move to" when opened from a drop
  const [showCreate, setShowCreate] = useState(false);
  const [fAssignee, setFAssignee] = useState<string | null>(null);  // person_id, UNASSIGNED, or null=all
  const [fAge, setFAge] = useState<AgeBand | 'all'>('all');
  const [fCategory, setFCategory] = useState<string | null>(null);
  const [openFilter, setOpenFilter] = useState<string | null>(null);  // which facet dropdown is open

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      api.admin.getSociety(id),
      api.admin.listIssueItems(id),
      api.admin.listIssueItems(id, { inbox: true }),
      api.admin.listIssueAssignees(id).catch(() => [] as MemberOut[]),
    ])
      .then(([soc, its, inb, mem]) => { setSociety(soc); setItems(its); setInbox(inb); setMembers(mem); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  // distinct assignees present on the board, for the assignee filter chips
  const assigneeOptions = useMemo(() => {
    const seen = new Map<string, string>();  // key(person_id|name) -> label
    for (const it of items) {
      if (it.assignee) seen.set(it.assignee_person_id ?? it.assignee, it.assignee);
    }
    return Array.from(seen, ([key, label]) => ({ key, label }));
  }, [items]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) { if (it.category) set.add(it.category); }
    return Array.from(set).sort();
  }, [items]);

  const matchesFilters = useCallback((it: IssueItemOut) => {
    if (fAssignee === UNASSIGNED && it.assignee) return false;
    if (fAssignee && fAssignee !== UNASSIGNED && (it.assignee_person_id ?? it.assignee) !== fAssignee) return false;
    if (fAge !== 'all' && ageBand(daysInStatus(it)) !== fAge) return false;
    if (fCategory && it.category !== fCategory) return false;
    return true;
  }, [fAssignee, fAge, fCategory]);

  const filtersOn = fAssignee !== null || fAge !== 'all' || fCategory !== null;

  const byStatus = useMemo(() => {
    const m: Record<string, IssueItemOut[]> = {};
    for (const c of COLUMNS) m[c.key] = [];
    for (const it of items) { if (matchesFilters(it)) (m[it.status] ?? (m[it.status] = [])).push(it); }
    return m;
  }, [items, matchesFilters]);

  // Completed, newest-completed first — the column shows the latest 5, the rest live in the table
  const completedSorted = useMemo(() => {
    const ts = (it: IssueItemOut) => new Date(it.completed_at ?? it.created_at).getTime();
    return (byStatus['verified'] ?? []).slice().sort((a, b) => ts(b) - ts(a));
  }, [byStatus]);
  const COMPLETED_ON_BOARD = 5;

  const move = async (itemId: string, status: string) => {
    if (!id) return;
    const it = items.find((x) => x.id === itemId);
    if (!it || it.status === status) return;
    // Job Done needs a photo as evidence — if none on the item yet, open the detail
    // composer so the mover can attach one, rather than letting the move go through.
    if (status === 'job_done' && (it.photos?.length ?? 0) === 0) {
      setError('Attach a photo as evidence to mark this Job Done.');
      setDetailInit('job_done');
      openDetail(itemId);
      return;
    }
    setItems((prev) => prev.map((x) => (x.id === itemId ? { ...x, status } : x)));  // optimistic
    try { await api.admin.moveIssueItem(id, itemId, { status }); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Move failed'); load(); }
  };

  const openDetail = async (itemId: string) => {
    if (!id) return;
    try { setDetail(await api.admin.getIssueItem(id, itemId)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to open'); }
  };

  const card = (it: IssueItemOut) => {
    const days = daysInStatus(it);
    const age = ageColor(days);
    return (
    <DragItem key={it.id} id={it.id} disabled={!canEdit}>
      <Pressable onPress={() => openDetail(it.id)} style={({ pressed }) => [styles.card, { borderLeftColor: age, borderLeftWidth: 4 }, pressed && { opacity: 0.85 }]}>
        <View style={styles.cardTop}>
          <View style={styles.cardChips}>
            <View style={[styles.roleChip, { backgroundColor: ROLE_COLOR[it.owner_role] ?? colors.border }]}>
              <Text style={styles.roleChipTx}>{it.owner_role}</Text>
            </View>
            {it.department ? (
              <View style={[styles.deptChip, { backgroundColor: (DEPT_COLOR[it.department] ?? colors.border) + '22', borderColor: DEPT_COLOR[it.department] ?? colors.border }]}>
                <Text style={[styles.deptChipTx, { color: DEPT_COLOR[it.department] ?? colors.textPrimary }]}>{it.department}</Text>
              </View>
            ) : null}
            {it.source === 'round' ? (
              <View style={styles.roundChip}><Text style={styles.roundChipTx}>⟳ ROUNDS</Text></View>
            ) : null}
            {it.assignee ? <Text style={styles.assignee}>→ {it.assignee}</Text> : null}
          </View>
          <View style={styles.cardTopRight}>
            <View style={[styles.ageBadge, { backgroundColor: age }]}>
              <Text style={styles.ageBadgeTx}>{days}d</Text>
            </View>
            <View style={[styles.prioDot, { backgroundColor: PRIO_COLOR[it.priority] ?? colors.border }]} />
          </View>
        </View>
        {it.category ? <Text style={styles.catTag} numberOfLines={1}>{it.category}</Text> : null}
        <Text style={styles.cardTitle}>{it.title}</Text>
        {it.last_update ? (
          <Text style={styles.cardUpdate} numberOfLines={2}>
            “{it.last_update}”{it.last_update_by ? ` — ${it.last_update_by}` : ''}
          </Text>
        ) : null}
        {it.due_date ? <Text style={styles.cardDue}>Due {fmtISTDate(it.due_date)}</Text> : null}
        {it.photos && it.photos.length > 0 ? <Text style={styles.catTag}>📷 {it.photos.length}</Text> : null}
      </Pressable>
    </DragItem>
    );
  };

  const column = (c: (typeof COLUMNS)[number]) => {
    const isCompleted = c.key === 'verified';
    const full = isCompleted ? completedSorted : (byStatus[c.key] ?? []);
    const list = isCompleted ? full.slice(0, COMPLETED_ON_BOARD) : full;
    const hidden = full.length - list.length;
    return (
      <DropZone onDropId={canEdit ? (itemId) => move(itemId, c.key) : () => {}} style={{ flex: isPhone ? undefined : 1 }}>
        <View style={[styles.col, isPhone && styles.colPhone]}>
          <View style={styles.colHead}>
            <Text style={styles.colTitle}>{c.label}</Text>
            <View style={styles.countPill}><Text style={styles.countTx}>{full.length}</Text></View>
          </View>
          {full.length === 0 && <Text style={styles.empty}>—</Text>}
          {list.map(card)}
          {isCompleted && (
            <Pressable onPress={() => setView('completed')} style={styles.viewAll}>
              <Text style={styles.viewAllTx}>{hidden > 0 ? `View all ${full.length} verified →` : 'View verified list →'}</Text>
            </Pressable>
          )}
        </View>
      </DropZone>
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Breadcrumb items={[
        { label: 'Tenants', href: '/' }, { label: society?.name ?? '…', href: `/society/${id}` },
        { label: 'Issue Tracker' },
      ]} />
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Issue Tracker</Text>
          <Text style={styles.subtitle}>Track issues across AFM · FM · CRM · MC — drag a card, or tap to update.</Text>
        </View>
        {canEdit && <Button title="+ New item" onPress={() => setShowCreate(true)} />}
      </View>
      <ErrorText>{error}</ErrorText>

      <View style={styles.viewToggle}>
        <Pressable onPress={() => setView('board')} style={[styles.vtBtn, view === 'board' && styles.vtOn]}>
          <Text style={[styles.vtTx, view === 'board' && styles.vtTxOn]}>Board</Text>
        </Pressable>
        <Pressable onPress={() => setView('inbox')} style={[styles.vtBtn, view === 'inbox' && styles.vtOn]}>
          <Text style={[styles.vtTx, view === 'inbox' && styles.vtTxOn]}>My Inbox</Text>
          {inbox.length > 0 && <View style={styles.inboxBadge}><Text style={styles.inboxBadgeTx}>{inbox.length}</Text></View>}
        </Pressable>
      </View>

      {view !== 'inbox' && (
        <View style={styles.filterBar}>
          <FilterDropdown
            label="Assignee"
            selectedLabel={fAssignee === null ? null : fAssignee === UNASSIGNED ? 'Unassigned'
              : (assigneeOptions.find((a) => a.key === fAssignee)?.label ?? 'Selected')}
            open={openFilter === 'assignee'}
            onToggle={() => setOpenFilter(openFilter === 'assignee' ? null : 'assignee')}
            options={[{ key: null, label: 'All' }, { key: UNASSIGNED, label: 'Unassigned' },
              ...assigneeOptions.map((a) => ({ key: a.key as string | null, label: a.label }))]}
            selectedKey={fAssignee}
            onSelect={(k) => { setFAssignee(k); setOpenFilter(null); }}
          />
          <FilterDropdown
            label="Aging"
            selectedLabel={fAge === 'all' ? null : (AGE_FILTERS.find((a) => a.key === fAge)?.label ?? null)}
            open={openFilter === 'aging'}
            onToggle={() => setOpenFilter(openFilter === 'aging' ? null : 'aging')}
            options={AGE_FILTERS.map((a) => ({ key: a.key === 'all' ? null : a.key, label: a.label,
              dot: a.key === 'all' ? undefined : AGE_BAND_COLOR[a.key as AgeBand] }))}
            selectedKey={fAge === 'all' ? null : fAge}
            onSelect={(k) => { setFAge((k as AgeBand) ?? 'all'); setOpenFilter(null); }}
          />
          {categoryOptions.length > 0 && (
            <FilterDropdown
              label="Category"
              selectedLabel={fCategory}
              open={openFilter === 'category'}
              onToggle={() => setOpenFilter(openFilter === 'category' ? null : 'category')}
              options={[{ key: null, label: 'All' }, ...categoryOptions.map((c) => ({ key: c as string | null, label: c }))]}
              selectedKey={fCategory}
              onSelect={(k) => { setFCategory(k); setOpenFilter(null); }}
            />
          )}
          {filtersOn && (
            <Pressable onPress={() => { setFAssignee(null); setFAge('all'); setFCategory(null); setOpenFilter(null); }} style={styles.clearBtn}>
              <Text style={styles.clearTx}>Clear ✕</Text>
            </Pressable>
          )}
        </View>
      )}

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing(4) }} />
      ) : view === 'inbox' ? (
        <View style={styles.inboxList}>
          <Text style={styles.inboxHint}>Pending items assigned to you.</Text>
          {inbox.length === 0 && <Card><Text style={styles.empty}>Your inbox is clear 🎉</Text></Card>}
          {inbox.map((it) => (
            <View key={it.id} style={styles.inboxItemWrap}>
              <View style={[styles.inboxStatusTag]}><Text style={styles.inboxStatusTx}>{statusLabel(it.status)}</Text></View>
              {card(it)}
            </View>
          ))}
        </View>
      ) : view === 'completed' ? (
        <View style={styles.tableWrap}>
          <Pressable onPress={() => setView('board')} style={styles.backLink}><Text style={styles.backLinkTx}>← Back to board</Text></Pressable>
          <Text style={styles.inboxHint}>All verified issues ({completedSorted.length}).</Text>
          {completedSorted.length === 0 ? (
            <Card><Text style={styles.empty}>Nothing verified yet.</Text></Card>
          ) : (
            <View style={styles.table}>
              <View style={[styles.tr, styles.trHead]}>
                <Text style={[styles.th, styles.colItem]}>Item</Text>
                {!isPhone && <Text style={[styles.th, styles.colOwner]}>Owner</Text>}
                {!isPhone && <Text style={[styles.th, styles.colWho]}>Assignee</Text>}
                <Text style={[styles.th, styles.colWho]}>Closed by</Text>
                <Text style={[styles.th, styles.colWhen]}>Closed on</Text>
              </View>
              {completedSorted.map((it) => (
                <Pressable key={it.id} onPress={() => openDetail(it.id)} style={({ pressed }) => [styles.tr, pressed && { opacity: 0.7 }]}>
                  <Text style={[styles.td, styles.colItem]} numberOfLines={2}>{it.title}</Text>
                  {!isPhone && <Text style={[styles.td, styles.colOwner]}>{it.owner_role}{it.assignee ? '' : ''}</Text>}
                  {!isPhone && <Text style={[styles.td, styles.colWho]} numberOfLines={1}>{it.assignee ?? '—'}</Text>}
                  <Text style={[styles.td, styles.colWho]} numberOfLines={1}>{it.completed_by ?? '—'}</Text>
                  <Text style={[styles.td, styles.colWhen]}>{it.completed_at ? fmtISTDate(it.completed_at) : '—'}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      ) : isPhone ? (
        <>
          <View style={styles.tabs}>
            {COLUMNS.map((c) => {
              const on = tab === c.key;
              return (
                <Pressable key={c.key} onPress={() => setTab(c.key)} style={[styles.tab, on && styles.tabOn]}>
                  <Text style={[styles.tabTx, on && styles.tabTxOn]} numberOfLines={1}>{c.label}</Text>
                  <Text style={[styles.tabCount, on && styles.tabTxOn]}>{(byStatus[c.key] ?? []).length}</Text>
                </Pressable>
              );
            })}
          </View>
          {column(COLUMNS.find((c) => c.key === tab)!)}
        </>
      ) : (
        <View style={styles.board}>{COLUMNS.map((c) => <React.Fragment key={c.key}>{column(c)}</React.Fragment>)}</View>
      )}

      {showCreate && id && (
        <CreateModal societyId={id} members={members} onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); load(); }} />
      )}
      {detail && id && (
        <DetailModal
          societyId={id} item={detail} members={members} canManage={canManage}
          initialStatus={detailInit}
          onClose={() => { setDetail(null); setDetailInit(null); }}
          onChanged={() => { setDetail(null); setDetailInit(null); load(); }}  /* update posted → close the popup */
          onDeleted={() => { setDetail(null); setDetailInit(null); load(); }}
        />
      )}
    </ScrollView>
  );
}

// ── Create ───────────────────────────────────────────────────────────────────
function CreateModal({ societyId, members, onClose, onCreated }: { societyId: string; members: MemberOut[]; onClose: () => void; onCreated: () => void }) {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [owner, setOwner] = useState<string>('FM');
  const [assignee, setAssignee] = useState<MemberOut | null>(null);
  const [category, setCategory] = useState('');
  const [dept, setDept] = useState<string | null>(null);
  const [photos, setPhotos] = useState<{ key: string; preview: string }[]>([]);
  const [priority, setPriority] = useState<string>('med');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const addPhotos = async (camera: boolean) => {
    setErr(null); setUploading(true);
    try {
      const files = await pickImages({ camera });
      const got: { key: string; preview: string }[] = [];
      for (const f of files.slice(0, 4)) {
        const { key } = await api.admin.uploadReadingPhoto(societyId, f);
        got.push({ key, preview: URL.createObjectURL(f) });
      }
      setPhotos((p) => [...p, ...got].slice(0, 4));
    } catch (e) { setErr(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setUploading(false); }
  };

  const submit = async () => {
    if (!title.trim()) { setErr('Title is required'); return; }
    setBusy(true); setErr(null);
    try {
      await api.admin.createIssueItem(societyId, {
        title: title.trim(), description: desc.trim() || null, owner_role: owner,
        assignee: assignee?.name ?? null, assignee_person_id: assignee?.person_id ?? null,
        category: category.trim() || null, department: dept,
        photos: photos.map((p) => p.key),
        priority, due_date: due.trim() || null,
      });
      onCreated();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Create failed'); setBusy(false); }
  };

  return (
    <Overlay onClose={onClose} title="New issue">
      <Labeled label="Title"><TextInput value={title} onChangeText={setTitle} placeholder="e.g. Lift AMC renewal" placeholderTextColor={colors.textMuted} style={styles.input} /></Labeled>
      <Labeled label="Description"><TextInput value={desc} onChangeText={setDesc} placeholder="Optional" placeholderTextColor={colors.textMuted} style={[styles.input, { height: 64 }]} multiline /></Labeled>
      <Labeled label="Owner role"><ChipRow options={ROLES} value={owner} onPick={setOwner} colorMap={ROLE_COLOR} /></Labeled>
      <Labeled label="Assign to staff (optional)">
        <PersonPicker members={members} value={assignee} onPick={setAssignee} />
      </Labeled>
      <Labeled label="Department">
        <ChipRow options={DEPARTMENTS} value={dept} onPick={(v) => setDept(dept === v ? null : v)} colorMap={DEPT_COLOR} />
      </Labeled>
      <Labeled label="Category / area"><TextInput value={category} onChangeText={setCategory} placeholder="e.g. Electrical, Fire, Swimming Pool" placeholderTextColor={colors.textMuted} style={styles.input} /></Labeled>
      <Labeled label="Priority"><ChipRow options={PRIORITIES} value={priority} onPick={setPriority} colorMap={PRIO_COLOR} /></Labeled>
      <DateField label="Due date (optional)" value={due} onChange={setDue} />
      <Labeled label="Photos (optional)">
        <View style={styles.photoRow}>
          {photos.map((p) => (
            <View key={p.key} style={styles.thumbWrap}>
              <PhotoThumb societyId={societyId} photoKey={p.key} size={64} />
              <Pressable style={styles.thumbX} onPress={() => setPhotos((ps) => ps.filter((x) => x.key !== p.key))}>
                <Text style={styles.thumbXTx}>✕</Text>
              </Pressable>
            </View>
          ))}
          {photos.length < 4 && (
            <>
              <Pressable style={styles.photoBtn} disabled={uploading} onPress={() => addPhotos(true)}>
                <Text style={styles.photoBtnTx}>{uploading ? '…' : '📷 Camera'}</Text>
              </Pressable>
              <Pressable style={styles.photoBtn} disabled={uploading} onPress={() => addPhotos(false)}>
                <Text style={styles.photoBtnTx}>🖼 Gallery</Text>
              </Pressable>
            </>
          )}
        </View>
      </Labeled>
      <ErrorText>{err}</ErrorText>
      <View style={styles.modalActions}>
        <Button title="Cancel" variant="ghost" onPress={onClose} />
        <Button title={busy ? 'Creating…' : 'Create'} onPress={submit} loading={busy} disabled={busy} />
      </View>
    </Overlay>
  );
}

// ── Detail + timeline + composer ───────────────────────────────────────────────
function DetailModal({ societyId, item, members, canManage, initialStatus, onClose, onChanged, onDeleted }: {
  societyId: string; item: IssueItemDetail; members: MemberOut[]; canManage: boolean;
  initialStatus?: string | null;
  onClose: () => void; onChanged: (d: IssueItemDetail) => void; onDeleted: () => void;
}) {
  const [note, setNote] = useState('');
  const [owner, setOwner] = useState<string | null>(null);
  const [assignee, setAssignee] = useState<MemberOut | null>(null);
  const [status, setStatus] = useState<string | null>(
    initialStatus && initialStatus !== item.status ? initialStatus : null,
  );
  const [photos, setPhotos] = useState<{ key: string; preview: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Moving an issue into Job Done requires a photo as evidence — on the item already, or attached now.
  const hasEvidence = (item.photos?.length ?? 0) > 0 || photos.length > 0;
  const needsPhoto = status === 'job_done' && !hasEvidence;

  const addPhotos = async (camera: boolean) => {
    setErr(null); setUploading(true);
    try {
      const files = await pickImages({ camera });
      const got: { key: string; preview: string }[] = [];
      for (const f of files.slice(0, 4)) {
        const { key } = await api.admin.uploadReadingPhoto(societyId, f);
        got.push({ key, preview: URL.createObjectURL(f) });
      }
      setPhotos((p) => [...p, ...got].slice(0, 4));
    } catch (e) { setErr(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setUploading(false); }
  };

  const post = async () => {
    if (!note.trim() && !owner && !status && !assignee && photos.length === 0) { setErr('Add an update, reassign, or move it'); return; }
    if (needsPhoto) { setErr('Attach a photo as evidence before marking this Job Done.'); return; }
    setBusy(true); setErr(null);
    try {
      const d = await api.admin.postIssueUpdate(societyId, item.id, {
        note: note.trim() || null, owner_role: owner, status,
        assignee: assignee?.name ?? undefined, assignee_person_id: assignee?.person_id ?? undefined,
        photos: photos.map((p) => p.key),
      });
      setNote(''); setOwner(null); setStatus(null); setAssignee(null); setPhotos([]);
      onChanged(d);  // parent closes the popup and refreshes the board
    } catch (e) { setErr(e instanceof Error ? e.message : 'Update failed'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (typeof window !== 'undefined' && !window.confirm('Delete this item and its whole timeline?')) return;
    try { await api.admin.deleteIssueItem(societyId, item.id); onDeleted(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Delete failed'); }
  };

  return (
    <Overlay onClose={onClose} title={item.title}>
      <View style={styles.detailMeta}>
        <View style={[styles.roleChip, { backgroundColor: ROLE_COLOR[item.owner_role] ?? colors.border }]}><Text style={styles.roleChipTx}>{item.owner_role}</Text></View>
        <Text style={styles.metaTx}>{statusLabel(item.status)}</Text>
        {item.department ? <View style={[styles.deptChip, { backgroundColor: (DEPT_COLOR[item.department] ?? colors.border) + '22', borderColor: DEPT_COLOR[item.department] ?? colors.border }]}><Text style={[styles.deptChipTx, { color: DEPT_COLOR[item.department] ?? colors.textPrimary }]}>{item.department}</Text></View> : null}
        {item.category ? <Text style={styles.metaTx}>· {item.category}</Text> : null}
        {item.source === 'round' ? (
          <View style={styles.roundChip}><Text style={styles.roundChipTx}>⟳ ROUNDS/CHECKLIST</Text></View>
        ) : null}
        {item.assignee ? <Text style={styles.metaTx}>· {item.assignee}</Text> : null}
        <Text style={styles.metaTx}>· {item.priority}</Text>
        {item.due_date ? <Text style={styles.metaTx}>· due {fmtISTDate(item.due_date)}</Text> : null}
      </View>
      {item.description ? <Text style={styles.detailDesc}>{item.description}</Text> : null}
      {item.photos && item.photos.length > 0 ? (
        <View style={styles.photoRow}>
          {item.photos.map((k) => <PhotoThumb key={k} societyId={societyId} photoKey={k} size={72} />)}
        </View>
      ) : null}

      <Text style={styles.sectionLabel}>Timeline</Text>
      <View style={styles.timeline}>
        {item.events.map((e) => (
          <View key={e.id} style={styles.event}>
            <View style={styles.eventDot} />
            <View style={{ flex: 1 }}>
              {e.note ? <Text style={styles.eventNote}>{e.note}</Text> : null}
              {e.owner_from && e.owner_to && e.owner_from !== e.owner_to ? <Text style={styles.eventMeta}>reassigned {e.owner_from} → {e.owner_to}</Text> : null}
              {e.status_from && e.status_to && e.status_from !== e.status_to ? <Text style={styles.eventMeta}>moved {statusLabel(e.status_from)} → {statusLabel(e.status_to)}</Text> : null}
              <Text style={styles.eventWhen}>{e.actor ?? '—'} · {fmtIST(e.created_at)}</Text>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.sectionLabel}>Add update</Text>
      <TextInput value={note} onChangeText={setNote} placeholder="e.g. Working on gathering quotes" placeholderTextColor={colors.textMuted} style={[styles.input, { height: 60 }]} multiline />
      <Text style={styles.miniLabel}>Reassign to role (optional)</Text>
      <ChipRow options={ROLES} value={owner} onPick={(v) => setOwner(owner === v ? null : v)} colorMap={ROLE_COLOR} />
      <Text style={styles.miniLabel}>Assign to staff (optional)</Text>
      <PersonPicker members={members} value={assignee} onPick={(m) => setAssignee(assignee?.person_id === m.person_id ? null : m)} />
      <Text style={styles.miniLabel}>Move to (optional)</Text>
      <ChipRow options={COLUMNS.map((c) => c.key)} value={status}
        onPick={(v) => { const next = status === v ? null : v; setStatus(next); }}
        labelMap={Object.fromEntries(COLUMNS.map((c) => [c.key, c.label]))} />
      {status === 'verified' ? <Text style={styles.ruleHint}>Verified closes the issue — mark it only after the job is checked.</Text> : null}
      {status === 'job_done' ? (
        <Text style={[styles.ruleHint, needsPhoto && { color: colors.negative }]}>
          {needsPhoto ? '📷 A photo is required as evidence to mark Job Done.' : '✓ Evidence photo attached.'}
        </Text>
      ) : null}
      <Text style={styles.miniLabel}>Attach photo{status === 'job_done' ? ' (evidence)' : ' (optional)'}</Text>
      <View style={styles.photoRow}>
        {photos.map((p) => (
          <View key={p.key} style={styles.thumbWrap}>
            <PhotoThumb societyId={societyId} photoKey={p.key} size={64} />
            <Pressable style={styles.thumbX} onPress={() => setPhotos((ps) => ps.filter((x) => x.key !== p.key))}>
              <Text style={styles.thumbXTx}>✕</Text>
            </Pressable>
          </View>
        ))}
        {photos.length < 4 && (
          <>
            <Pressable style={styles.photoBtn} disabled={uploading} onPress={() => addPhotos(true)}>
              <Text style={styles.photoBtnTx}>{uploading ? '…' : '📷 Camera'}</Text>
            </Pressable>
            <Pressable style={styles.photoBtn} disabled={uploading} onPress={() => addPhotos(false)}>
              <Text style={styles.photoBtnTx}>🖼 Gallery</Text>
            </Pressable>
          </>
        )}
      </View>
      <ErrorText>{err}</ErrorText>
      <View style={styles.modalActions}>
        {canManage ? <Button title="Delete" variant="ghost" onPress={remove} /> : <View />}
        <Button title={busy ? 'Posting…' : 'Post update'} onPress={post} loading={busy} disabled={busy || uploading || needsPhoto} />
      </View>
    </Overlay>
  );
}

// ── small UI helpers ───────────────────────────────────────────────────────────
function Overlay({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.sheetHead}>
            <Text style={[styles.sheetTitle, { flex: 1 }]}>{title}</Text>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8} accessibilityLabel="Close">
              <Text style={styles.closeTx}>✕</Text>
            </Pressable>
          </View>
          <ScrollView>
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={{ marginBottom: spacing(1.5) }}><Text style={styles.miniLabel}>{label}</Text>{children}</View>;
}
function PersonPicker({ members, value, onPick }: {
  members: MemberOut[]; value: MemberOut | null; onPick: (m: MemberOut) => void;
}) {
  const list = members.filter((m) => m.status === 'active');
  if (list.length === 0) return <Text style={styles.pickerEmpty}>No staff available to assign.</Text>;
  return (
    <ScrollView style={styles.picker} nestedScrollEnabled showsVerticalScrollIndicator>
      {list.map((m) => {
        const on = value?.person_id === m.person_id;
        return (
          <Pressable key={m.id} onPress={() => onPick(m)} style={[styles.pickRow, on && styles.pickRowOn]}>
            <Text style={[styles.pickName, on && styles.pickNameOn]} numberOfLines={1}>{m.name}</Text>
            {m.role ? <Text style={styles.pickRole}>{m.role}</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
type DropOpt = { key: string | null; label: string; dot?: string };
function FilterDropdown({ label, selectedLabel, open, onToggle, options, selectedKey, onSelect }: {
  label: string; selectedLabel: string | null; open: boolean; onToggle: () => void;
  options: DropOpt[]; selectedKey: string | null; onSelect: (k: string | null) => void;
}) {
  const active = selectedLabel != null;
  return (
    <View style={styles.dropWrap}>
      <Pressable onPress={onToggle} style={[styles.dropBtn, active && styles.dropBtnActive]}>
        <Text style={[styles.dropBtnTx, active && styles.dropBtnTxActive]} numberOfLines={1}>
          {label}{active ? `: ${selectedLabel}` : ''}
        </Text>
        <Text style={[styles.dropCaret, active && styles.dropBtnTxActive]}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open && (
        <View style={styles.dropMenu}>
          <ScrollView style={{ maxHeight: 260 }} keyboardShouldPersistTaps="handled">
            {options.map((o) => {
              const on = selectedKey === o.key;
              return (
                <Pressable key={o.key ?? '__all__'} onPress={() => onSelect(o.key)}
                  style={[styles.dropItem, on && styles.dropItemOn]}>
                  {o.dot ? <View style={[styles.fDot, { backgroundColor: o.dot }]} /> : null}
                  <Text style={[styles.dropItemTx, on && styles.dropItemTxOn]} numberOfLines={1}>{o.label}</Text>
                  {on ? <Text style={styles.dropCheck}>✓</Text> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
function ChipRow({ options, value, onPick, colorMap, labelMap }: {
  options: readonly string[]; value: string | null; onPick: (v: string) => void;
  colorMap?: Record<string, string>; labelMap?: Record<string, string>;
}) {
  return (
    <View style={styles.chipRow}>
      {options.map((o) => {
        const on = value === o;
        return (
          <Pressable key={o} onPress={() => onPick(o)}
            style={[styles.chip, on && { backgroundColor: colorMap?.[o] ?? colors.accent, borderColor: colorMap?.[o] ?? colors.accent }]}>
            <Text style={[styles.chipTx, on && styles.chipTxOn]}>{labelMap?.[o] ?? o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing(3), maxWidth: 1200, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2), marginBottom: spacing(1) },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(0.5) },
  board: { flexDirection: 'row', gap: spacing(1.5), alignItems: 'flex-start', marginTop: spacing(1) },
  col: { backgroundColor: colors.panel ?? '#0f1722', borderRadius: 10, padding: spacing(1.25), gap: spacing(1), minHeight: 120 },
  colPhone: { marginTop: spacing(1.5) },
  colHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing(0.5) },
  colTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4, flex: 1 },
  countPill: { backgroundColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1), minWidth: 22, alignItems: 'center' },
  countTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  empty: { color: colors.textMuted, fontSize: 12, textAlign: 'center', paddingVertical: spacing(1) },
  card: { backgroundColor: colors.panelElevated ?? '#16202c', borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: spacing(1.25), marginBottom: spacing(1), gap: spacing(0.5) },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTopRight: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75) },
  ageBadge: { borderRadius: 999, paddingHorizontal: spacing(0.75), paddingVertical: 1, minWidth: 22, alignItems: 'center' },
  ageBadgeTx: { color: '#0b1016', fontSize: 10, fontWeight: '800' },
  roleChip: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  roleChipTx: { color: '#0b1016', fontSize: 11, fontWeight: '800' },
  roundChip: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1, backgroundColor: 'rgba(221,107,32,0.18)', borderWidth: 1, borderColor: '#dd6b20' },
  roundChipTx: { color: '#f6a35c', fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  deptChip: { borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1, borderWidth: 1 },
  deptChipTx: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  cardDeptChip: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: spacing(0.75), paddingVertical: 1, borderWidth: 1, marginTop: 2 },
  cardDeptTx: { fontSize: 9, fontWeight: '800', letterSpacing: 0.3 },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1), marginTop: spacing(1) },
  thumbWrap: { position: 'relative', padding: 5 },
  thumbX: { position: 'absolute', top: 0, right: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center', zIndex: 2, elevation: 2 },
  thumbXTx: { color: '#fff', fontSize: 11, fontWeight: '700', lineHeight: 13 },
  photoBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing(1.5), paddingVertical: spacing(1), justifyContent: 'center' },
  photoBtnTx: { color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  prioDot: { width: 10, height: 10, borderRadius: 5 },
  catTag: { color: colors.textMuted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  cardTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  cardUpdate: { color: colors.textSecondary, fontSize: 12, fontStyle: 'italic' },
  cardDue: { color: colors.textMuted, fontSize: 11 },
  tabs: { flexDirection: 'row', gap: spacing(0.5), marginTop: spacing(1), borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing(1), borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  tabOn: { borderBottomColor: colors.accent },
  tabTx: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  tabTxOn: { color: colors.accent, fontWeight: '800' },
  tabCount: { color: colors.textMuted, fontSize: 11 },
  // modal
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: spacing(2) },
  sheet: { backgroundColor: colors.panel ?? '#0f1722', borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: spacing(2.5), width: '100%', maxWidth: 560, maxHeight: '88%' },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(1), marginBottom: spacing(1.5) },
  sheetTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  closeBtn: { width: 28, height: 28, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border },
  closeTx: { color: colors.textSecondary, fontSize: 14, fontWeight: '800', lineHeight: 16 },
  input: { backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary, paddingHorizontal: spacing(1.25), paddingVertical: spacing(1), fontSize: 14 },
  miniLabel: { color: colors.textMuted, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: spacing(0.5), marginTop: spacing(0.5) },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(0.75) },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.5) },
  chipTx: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  chipTxOn: { color: '#0b1016', fontWeight: '800' },
  modalActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing(2), gap: spacing(1) },
  detailMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75), flexWrap: 'wrap' },
  metaTx: { color: colors.textSecondary, fontSize: 13 },
  detailDesc: { color: colors.textSecondary, fontSize: 13, marginTop: spacing(1) },
  sectionLabel: { color: colors.textPrimary, fontSize: 13, fontWeight: '800', marginTop: spacing(2), marginBottom: spacing(1), textTransform: 'uppercase', letterSpacing: 0.4 },
  timeline: { gap: spacing(1.25) },
  event: { flexDirection: 'row', gap: spacing(1) },
  eventDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent, marginTop: 5 },
  eventNote: { color: colors.textPrimary, fontSize: 13 },
  eventMeta: { color: colors.textSecondary, fontSize: 12 },
  eventWhen: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  // view toggle + inbox
  viewToggle: { flexDirection: 'row', gap: spacing(0.5), marginTop: spacing(1.5) },
  vtBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75), paddingHorizontal: spacing(1.75), paddingVertical: spacing(1), borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  vtOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  vtTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  vtTxOn: { color: colors.accentText },
  inboxBadge: { backgroundColor: colors.negative, borderRadius: 999, minWidth: 18, paddingHorizontal: 5, alignItems: 'center' },
  inboxBadgeTx: { color: '#fff', fontSize: 11, fontWeight: '800' },
  inboxList: { marginTop: spacing(2), maxWidth: 560, gap: spacing(1) },
  inboxHint: { color: colors.textMuted, fontSize: 12, marginBottom: spacing(0.5) },
  inboxItemWrap: { gap: spacing(0.5) },
  inboxStatusTag: { alignSelf: 'flex-start', backgroundColor: colors.panelElevated, borderRadius: 999, paddingHorizontal: spacing(1), paddingVertical: 1 },
  inboxStatusTx: { color: colors.textSecondary, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  cardChips: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75), flex: 1, flexWrap: 'wrap' },
  assignee: { color: colors.textSecondary, fontSize: 11, fontWeight: '600' },
  // person picker
  picker: { maxHeight: 150, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  pickerEmpty: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic' },
  pickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing(1.25), paddingVertical: spacing(1), borderBottomWidth: 1, borderBottomColor: colors.border },
  pickRowOn: { backgroundColor: colors.accent },
  pickName: { color: colors.textPrimary, fontSize: 13, fontWeight: '600', flex: 1 },
  pickNameOn: { color: colors.accentText },
  pickRole: { color: colors.textMuted, fontSize: 11 },
  ruleHint: { color: colors.warning, fontSize: 11, marginTop: spacing(0.5), fontStyle: 'italic' },
  // completed "view all" link + table
  viewAll: { paddingVertical: spacing(1), alignItems: 'center' },
  viewAllTx: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  tableWrap: { marginTop: spacing(2), gap: spacing(1) },
  backLink: { alignSelf: 'flex-start', paddingVertical: spacing(0.5) },
  backLinkTx: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: spacing(1), paddingHorizontal: spacing(1.5), paddingVertical: spacing(1.25), borderBottomWidth: 1, borderBottomColor: colors.border },
  trHead: { backgroundColor: colors.panelElevated },
  th: { color: colors.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { color: colors.textPrimary, fontSize: 13 },
  colItem: { flex: 3 },
  colOwner: { flex: 1 },
  colWho: { flex: 1.5 },
  colWhen: { flex: 1.3, textAlign: 'right' },
  // filter bar
  filterBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing(1), marginTop: spacing(1.5), zIndex: 50 },
  fDot: { width: 8, height: 8, borderRadius: 4 },
  clearBtn: { alignSelf: 'center', paddingHorizontal: spacing(1), paddingVertical: spacing(0.5) },
  clearTx: { color: colors.negative, fontSize: 12, fontWeight: '700' },
  // facet dropdowns
  dropWrap: { position: 'relative', zIndex: 20 },
  dropBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75), borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.75), backgroundColor: colors.panel, maxWidth: 240 },
  dropBtnActive: { borderColor: colors.accent, backgroundColor: 'rgba(90,160,235,0.12)' },
  dropBtnTx: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  dropBtnTxActive: { color: colors.accent, fontWeight: '800' },
  dropCaret: { color: colors.textMuted, fontSize: 11 },
  dropMenu: { position: 'absolute', top: '100%', left: 0, marginTop: spacing(0.5), minWidth: 180, backgroundColor: colors.panelElevated, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingVertical: spacing(0.5), zIndex: 100, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  dropItem: { flexDirection: 'row', alignItems: 'center', gap: spacing(0.75), paddingHorizontal: spacing(1.25), paddingVertical: spacing(0.75) },
  dropItemOn: { backgroundColor: 'rgba(90,160,235,0.12)' },
  dropItemTx: { color: colors.textPrimary, fontSize: 13, flex: 1 },
  dropItemTxOn: { color: colors.accent, fontWeight: '700' },
  dropCheck: { color: colors.accent, fontSize: 13, fontWeight: '800' },
});
