// Shared console menu — the single source of truth for the society navigation,
// used by the console landing page (tiles) and the top-bar hamburger menu.
import type { Me } from '@rwa/api';

import type { IconName } from './icons';

export type MenuItem = {
  key: string;
  title: string;
  icon?: IconName; // section glyph, shared with the hamburger menu
  desc: string;
  href?: string;
  soon?: boolean;
  perm?: string; // permission required (members); omitted = privileged-only
  privilegedOnly?: boolean; // committee / platform-admin only
  hk?: boolean; // Soft Services — HK Supervisor / AFM / Security Officer / FM / CRM / MC (+ privileged)
  mep?: boolean; // MEP — MEP department + ops leads (FM/AFM/CRM/MC) (+ privileged)
  action?: boolean; // Action Board — AFM / Security Officer / FM / CRM / MC (+ privileged)
  issue?: boolean; // Issue Tracker — AFM / Security Officer / FM / CRM / MC (+ privileged)
  staff?: boolean; // Staff Deployment — FM / AFM / Security Officer / CRM / MC (+ privileged)
  inventory?: boolean; // Store & Inventory — HK Supervisor / AFM / FM / CRM / MC (+ privileged)
  exec?: boolean; // Executive Dashboard — committee (MC) + management
  finance?: boolean; // Payments & Procurement — FM / AFM / CRM / Accountant / MC (+ privileged)
  utilities?: boolean; // Monthly Utilities Book — FM / AFM / CRM / Accountant / MC (+ privileged)
  garden?: boolean; // Garden & Landscaping — Garden Supervisor / AFM / FM / CRM / MC (+ privileged)
};

// Soft Services menu gate: HK fillers + ASO + the ops chain. MEP moved to its own MEP tile.
const HK_ROLES = ['Housekeeping', 'HK Supervisor', 'AFM', 'ASO', 'Security Officer', 'FM', 'CRM', 'MC'];
// MEP area gate: the MEP department + the ops leads who plan/verify it.
const MEP_ROLES = ['MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'STP Operator', 'Gas Operator', 'Fire Operator', 'FM', 'AFM', 'CRM', 'MC'];
const ACTION_ROLES = ['AFM', 'Security Officer', 'FM', 'CRM', 'MC'];
// Issue Tracker gate: mirrors the Action Board chain (extracted from Soft Services).
const ISSUE_ROLES = ['AFM', 'Security Officer', 'FM', 'CRM', 'MC'];
// Staff Deployment area gate: the ops leads who enter/verify daily headcount.
const STAFF_ROLES = ['FM', 'AFM', 'Security Officer', 'CRM', 'MC'];
const FINANCE_ROLES = ['FM', 'AFM', 'CRM', 'MC', 'Accountant', 'Security Officer'];
// Monthly Utilities Book gate: the FM/Accountant chain who build & sign the book.
const UTILITIES_ROLES = ['FM', 'AFM', 'CRM', 'MC', 'Accountant'];
// Garden & Landscaping gate: the Garden Supervisor + the ops chain who plan/verify it.
const GARDEN_ROLES = ['Garden Supervisor', 'AFM', 'FM', 'CRM', 'MC'];
// Store & Inventory gate: HK Supervisor + MEP disciplines (draw from their own dept store)
// + the ops chain who approve/procure.
const INVENTORY_ROLES = ['HK Supervisor', 'AFM', 'FM', 'CRM', 'MC', 'Security Officer',
  'MEP', 'MEP Supervisor', 'Plumber', 'Electrician', 'STP Operator', 'Gas Operator', 'Fire Operator'];

// One glyph per section — shared between the console tiles and the hamburger menu.
const SECTION_ICONS: Record<string, IconName> = {
  exec: 'trending-up', clusters: 'layers', amc: 'file-text', water: 'droplet',
  electricity: 'zap', stp: 'droplet', fire: 'flame', gas: 'tank', mep: 'tool', softservices: 'clipboard', staff: 'users', action: 'grid', issue: 'tool', inventory: 'layers', assets: 'settings', readings: 'activity',
  utilities: 'book', garden: 'leaf', members: 'users', access: 'lock', approvals: 'check-circle', leases: 'key',
  compliance: 'shield', config: 'settings', payments: 'file-text',
};

/** The role-filtered console menu for a society, derived entirely from `me`. */
export function buildConsoleMenu(id: string, me: Me | null): MenuItem[] {
  const privileged = me?.kind === 'platform_admin' || me?.is_superuser || me?.tier === 'committee';
  const perms = me?.permissions ?? [];
  const role = me?.role ?? '';
  const can = (perm?: string) => privileged || (perm != null && perms.includes(perm));

  const adminItems: MenuItem[] = [
    { key: 'exec', title: 'Executive Dashboard', desc: 'Estate at a glance — water, actions & approvals', href: `/society/${id}/exec-dashboard`, exec: true },
    { key: 'clusters', title: 'Manage Clusters', desc: 'Towers, clubhouse, podium — sub-clusters & assets', href: `/society/${id}/clusters`, perm: 'clusters:view' },
    { key: 'amc', title: 'Manage AMC', desc: 'Contracts covering assets · warranty · PPM', href: `/society/${id}/contracts`, perm: 'amc:view' },
    { key: 'water', title: 'Water', desc: 'Dashboard · daily & hourly readings · inlets · tanks', href: `/society/${id}/water/dashboard`, perm: 'water:view' },
    { key: 'electricity', title: 'Electricity', desc: 'HT meter · WTP/STP/Clubhouse/tower CSP — total vs common consumption', href: `/society/${id}/electricity`, perm: 'readings:view' },
    { key: 'stp', title: 'STP', desc: 'Sewage treatment — daily inlet/outlet RL → water received & used', href: `/society/${id}/stp`, perm: 'readings:view' },
    { key: 'fire', title: 'Fire', desc: 'Fire alarm system — block-wise daily status, activated floor/flat', href: `/society/${id}/fire`, perm: 'readings:view' },
    { key: 'gas', title: 'Gas Bank', desc: 'Daily cylinder bank report (A,B&C · D&E · F&G) + manifold pressure log', href: `/society/${id}/gas`, perm: 'readings:view' },
    { key: 'mep', title: 'MEP', desc: 'Water · STP · Electricity · Fire · Lifts — equipment checklists & daily routines', href: `/society/${id}/mep`, mep: true },
    { key: 'softservices', title: 'Soft Services', desc: 'Housekeeping checklists — fill a round, FM/AFM verify', href: `/society/${id}/softservices`, hk: true },
    { key: 'staff', title: 'Staff', desc: 'Daily staff deployment headcount — FM/AFM/SO/CRM enter & verify', href: `/society/${id}/staff`, staff: true },
    { key: 'inventory', title: 'Store & Inventory', desc: 'HK material stock — withdrawals, procurement indents & arrivals', href: `/society/${id}/inventory`, inventory: true },
    { key: 'garden', title: 'Garden & Landscaping', desc: 'Location structure, plant inventory & monthly maintenance (MMR)', href: `/society/${id}/garden`, garden: true },
    { key: 'action', title: 'Action Board', desc: 'Action items across AFM · FM · CRM · MC — Kanban + timeline', href: `/society/${id}/action-tracker`, action: true },
    { key: 'issue', title: 'Issue Tracker', desc: 'Track issues across AFM · FM · CRM · MC — Kanban + timeline', href: `/society/${id}/issue-tracker`, issue: true },
    { key: 'payments', title: 'Payments & Procurement', desc: 'Invoices, materials, repairs, projects & statutory — approval to payment', href: `/society/${id}/payments`, finance: true },
    { key: 'utilities', title: 'Utilities Book', desc: 'Monthly prepaid electricity + water reconciliation — upload, compute & sign the resident billing book', href: `/society/${id}/utilities`, utilities: true },
    { key: 'assets', title: 'Manage Assets', desc: 'Every asset across the society — tree by cluster', href: `/society/${id}/assets`, perm: 'assets:view' },
    { key: 'readings', title: 'Readings', desc: 'Templates · take reading · logs (tanks, meters, panels)', href: `/society/${id}/readings`, perm: 'readings:view' },
    { key: 'members', title: 'Members', desc: 'Committee, management & staff directory', href: `/society/${id}/members`, perm: 'members:view' },
    { key: 'access', title: 'Role Access', desc: 'RBAC — what each role can do, per resource', href: `/society/${id}/access`, privilegedOnly: true },
    { key: 'approvals', title: 'Approvals', desc: 'Maker-checker — cluster changes awaiting a 2nd committee approval', href: `/society/${id}/approvals`, privilegedOnly: true },
    { key: 'config', title: 'Configuration', desc: 'Tenant setup — forms, templates, contracts, structure & access', href: `/society/${id}/config`, privilegedOnly: true },
    { key: 'leases', title: 'Leases', desc: 'Leasable spaces & lessees', soon: true },
    { key: 'compliance', title: 'Compliance', desc: 'Licenses, statutory calendar', soon: true },
  ];

  const memberItems: MenuItem[] = [
    { key: 'exec', title: 'Executive Dashboard', desc: 'Estate at a glance — water, actions & approvals', href: `/society/${id}/exec-dashboard`, exec: true },
    { key: 'water', title: 'Water', desc: 'Dashboard · daily & hourly readings · inlets · tanks', href: `/society/${id}/water/dashboard`, perm: 'water:view' },
    { key: 'electricity', title: 'Electricity', desc: 'HT · DG · diesel — consumption split & generation', href: `/society/${id}/electricity`, perm: 'readings:view' },
    { key: 'stp', title: 'STP', desc: 'Sewage treatment — inlet/outlet readings, water received & used', href: `/society/${id}/stp`, perm: 'readings:view' },
    { key: 'fire', title: 'Fire', desc: 'Fire alarm system — block-wise daily status, activated floor/flat', href: `/society/${id}/fire`, perm: 'readings:view' },
    { key: 'gas', title: 'Gas Bank', desc: 'Daily cylinder bank report (A,B&C · D&E · F&G) + manifold pressure log', href: `/society/${id}/gas`, perm: 'readings:view' },
    { key: 'mep', title: 'MEP', desc: 'Water · STP · Electricity · Fire · Lifts — equipment checklists & daily routines', href: `/society/${id}/mep`, mep: true },
    { key: 'softservices', title: 'Soft Services', desc: 'Housekeeping checklists — fill a round, FM/AFM verify', href: `/society/${id}/softservices`, hk: true },
    { key: 'staff', title: 'Staff', desc: 'Daily staff deployment headcount — FM/AFM/SO/CRM enter & verify', href: `/society/${id}/staff`, staff: true },
    { key: 'inventory', title: 'Store & Inventory', desc: 'HK material stock — withdrawals, procurement indents & arrivals', href: `/society/${id}/inventory`, inventory: true },
    { key: 'garden', title: 'Garden & Landscaping', desc: 'Location structure, plant inventory & monthly maintenance (MMR)', href: `/society/${id}/garden`, garden: true },
    { key: 'action', title: 'Action Board', desc: 'Action items across AFM · FM · CRM · MC — Kanban + timeline', href: `/society/${id}/action-tracker`, action: true },
    { key: 'issue', title: 'Issue Tracker', desc: 'Track issues across AFM · FM · CRM · MC — Kanban + timeline', href: `/society/${id}/issue-tracker`, issue: true },
    { key: 'payments', title: 'Payments & Procurement', desc: 'Invoices, materials, repairs, projects & statutory — approval to payment', href: `/society/${id}/payments`, finance: true },
    { key: 'utilities', title: 'Utilities Book', desc: 'Monthly prepaid electricity + water reconciliation — upload, compute & sign the resident billing book', href: `/society/${id}/utilities`, utilities: true },
    { key: 'readings', title: 'All Readings & Reports', desc: 'Every reading template (meters, panels, pumps) and the logs', href: `/society/${id}/readings`, perm: 'readings:view' },
    { key: 'assets', title: 'Assets', desc: 'Equipment directory, by cluster', href: `/society/${id}/assets`, perm: 'assets:view' },
    { key: 'amc', title: 'AMC Contracts', desc: 'Contracts, warranty & PPM schedules', href: `/society/${id}/contracts`, perm: 'amc:view' },
    { key: 'clusters', title: 'Clusters', desc: 'Towers, clubhouse, podium & assets', href: `/society/${id}/clusters`, perm: 'clusters:view' },
    { key: 'members', title: 'Members', desc: 'Committee, management & staff directory', href: `/society/${id}/members`, perm: 'members:view' },
  ];

  return (privileged ? adminItems : memberItems)
    .filter((it) => {
      if (it.soon) return privileged;
      if (it.privilegedOnly) return privileged;
      if (it.hk) return privileged || HK_ROLES.includes(role);
      if (it.mep) return privileged || MEP_ROLES.includes(role);
      if (it.staff) return privileged || STAFF_ROLES.includes(role);
      if (it.inventory) return privileged || INVENTORY_ROLES.includes(role);
      if (it.action) return privileged || ACTION_ROLES.includes(role);
      if (it.issue) return privileged || ISSUE_ROLES.includes(role);
      if (it.finance) return privileged || me?.tier === 'management' || FINANCE_ROLES.includes(role);
      if (it.utilities) return privileged || me?.tier === 'management' || UTILITIES_ROLES.includes(role);
      if (it.garden) return privileged || me?.tier === 'management' || GARDEN_ROLES.includes(role);
      if (it.exec) return privileged || me?.tier === 'management';
      return can(it.perm);
    })
    .map((it) => ({ ...it, icon: it.icon ?? SECTION_ICONS[it.key] }));
}
