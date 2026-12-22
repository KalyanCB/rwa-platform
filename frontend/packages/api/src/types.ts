export interface AdminLoginRequest {
  mobile: string;
  pin: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
}

export interface AdminMe {
  id: string;
  mobile: string | null;
  display_name: string;
}

export interface MemberLoginRequest {
  mobile: string;
  pin: string;
  society_id?: string | null;
}

export interface Me {
  kind: string;            // platform_admin | member
  person_id: string | null;
  membership_id: string | null;
  society_id: string | null;
  name: string;
  mobile: string | null;
  tier: string | null;     // committee | management | staff
  role: string | null;
  is_superuser: boolean;
  requires_cluster_approval: boolean;
  permissions: string[];
}

export interface AdminContact {
  display_name: string;
  phone?: string | null;
  email?: string | null;
}

export interface SocietyRegisterRequest {
  name: string;
  city?: string | null;
  timezone?: string;
  day_boundary?: string;
  admin: AdminContact;
}

export interface SocietyResponse {
  id: string;
  name: string;
  city: string | null;
  timezone: string;
  day_boundary: string;
  status: string;
  created_at: string;
}

export interface SocietyRegisterResponse {
  society: SocietyResponse;
  admin_membership_id: string;
}

export interface ClusterSummary {
  id: string;
  code: string;
  name: string;
  kind: string;
  level_min: number;
  level_max: number;
  unit_count: number;
  living_count: number;
  amenity_count: number;
  amenity_space_count: number;
}

export interface AmenityBrief {
  id: string;
  code: string | null;
  name: string | null;
  area_sqft: number | null;
  asset_count: number;
  leasable: boolean;
  lessee: string | null;
}

export interface UnitBrief {
  id: string; // the unit's location id
  code: string | null;
  position_index: number | null;
  facing: string | null;
  area_sqft: number | null;
  category: string;
  unit_type: string | null;
  name: string | null;
  occupancy: string;
}

export interface FloorUnits {
  sub_cluster_id: string;
  level_index: number;
  code: string;
  name: string;
  units: UnitBrief[];
  amenities: AmenityBrief[];
}

export interface UnitUpdate {
  area_sqft?: number | null;
  facing?: string | null;
  category?: string | null;
  unit_type?: string | null;
  name?: string | null;
  occupancy?: string | null;
}

export interface LocationType {
  id: string;
  code: string;
  label: string;
  category: string;
  display_order: number;
}

export interface SpaceOut {
  id: string;
  type_code: string;
  type_label: string;
  category: string;
  name: string | null;
  area_sqft: number | null;
  asset_count: number;
  leasable: boolean;
  lessee: string | null;
}

export interface CommonArea {
  id: string;
  name: string | null;
  area_sqft: number | null;
  floor_unit_sqft: number;
  pct_of_floor: number | null;
  children: SpaceOut[];
}

export interface SpaceCreate {
  type_id: string;
  name?: string | null;
}

export interface LocationUpdate {
  area_sqft?: number | null;
  name?: string | null;
  status?: string | null;
}

export interface ClusterCreate {
  code: string;
  name: string;
  kind?: string;
  level_min?: number;
  level_max?: number;
  basement_count?: number;
}

export interface BuildingRef {
  id: string;
  code: string | null;
  name: string | null;
  asset_count: number;
}

export interface LocationChild {
  id: string;
  type_code: string;
  type_label: string;
  category: string;
  name: string | null;
  area_sqft: number | null;
  asset_count: number;
  leasable: boolean;
  lessee: string | null;
}

export interface UnitAttrs {
  facing: string | null;
  unit_type: string | null;
  category: string;
  occupancy: string;
}

export interface LocationDetail {
  id: string;
  type_code: string;
  type_label: string;
  category: string;
  code: string | null;
  name: string | null;
  area_sqft: number | null;
  status: string;
  leasable: boolean;
  lessee: string | null;
  unit: UnitAttrs | null;
  children: LocationChild[];
  asset_count: number;
}

export interface ClusterUpdate {
  code?: string;
  name?: string;
  kind?: string;
  level_min?: number;
  level_max?: number;
  basement_count?: number;
}

export interface SubClusterOut {
  id: string;
  cluster_id: string;
  code: string;
  name: string;
  level_index: number;
  kind: string;
}

export interface SubClusterUpdate {
  code?: string;
  name?: string;
  level_index?: number;
  kind?: string;
}

export interface SubClusterCreate {
  code: string;
  name: string;
  level_index?: number;
  kind?: string;
}

export interface AmenityCreate {
  name: string;
  type_code?: string;
}

export interface AssetType {
  id: string;
  code: string;
  label: string;
  category: string;
  mobility: string;
  display_order: number;
}

export interface Asset {
  id: string;
  location_id: string;
  type_id: string;
  type_code: string;
  type_label: string;
  name: string | null;
  identifier: string | null;
  quantity: number;
  mobility: string;
  make: string | null;
  provider: string | null;
  status: string;
  significance: string;
  installed_on: string | null;
  warranty_until: string | null;
  warranty_provider: string | null;
  cost: string | null;
  attrs: Record<string, unknown>;
}

// ── Water: tanks ──────────────────────────────────────────────────────────────
export interface TankOut {
  id: string;
  code: string | null;
  name: string | null;
  service: string;
  capacity_kl: string | null;
  level_unit: string;
  calibration_type: string;
  fill_sources: string[];
  min_reserve_kl: string | null;
}

export interface TankDetail extends TankOut {
  cluster_id: string | null;
  sub_cluster_id: string | null;
  full_level: string | null;
  calibration_points: unknown[];
  notes: string | null;
  asset_count: number;
}

// ── Water dashboard ──
export interface TankStockOut {
  id: string;
  name: string | null;
  service: string;
  capacity_kl: string | null;
  current_kl: string | null;
  level_pct: number | null;
  as_of: string | null;
}
export interface ServiceStock {
  service: string;
  current_kl: string;
  capacity_kl: string;
  tanks: TankStockOut[];
}
export interface StockSummary {
  as_of: string | null;
  services: ServiceStock[];
  main_total_kl: string;
  main_capacity_kl: string;
  main_as_of: string | null;
  fire_total_kl: string;
  fire_capacity_kl: string;
  fire_as_of: string | null;
  grand_total_kl: string;
  grand_capacity_kl: string;
}
export interface ConsumptionDayOut {
  day: string;
  t0: string;
  t1: string;
  opening_kl: string | null;
  closing_kl: string | null;
  inflow_manjeera: string;
  inflow_borewell: string;
  inflow_tanker: string;
  inflow_total: string;
  consumption_kl: string | null;
  opening_complete: boolean;
  closing_complete: boolean;
  complete: boolean;
  computed_at: string | null;
  detail: {
    scope?: string[];
    by_service_opening?: Record<string, number>;
    by_service_closing?: Record<string, number>;
    missing_opening?: string[];
    missing_closing?: string[];
  };
}
export interface RollupPoint {
  period_start: string;
  label: string;
  avg_daily_kl: string | null;
  total_kl: string;
  recv_manjeera: string;
  recv_borewell: string;
  recv_tanker: string;
  recv_total: string;
  days_counted: number;
  days_in_period: number;
}
export interface TodayLive {
  day: string;
  t0: string;
  opening_kl: string | null;
  opening_as_of: string | null;
  opening_fresh: boolean;
  inflow_total: string;
  inflow_manjeera: string;
  inflow_borewell: string;
  inflow_tanker: string;
  current_kl: string | null;
  consumption_kl: string | null;
  opening_complete: boolean;
  current_complete: boolean;
  as_of: string | null;
}
export interface WaterDashboardOut {
  stock: StockSummary;
  today_live: TodayLive | null;
  consumption: ConsumptionDayOut[];
  avg_daily_kl: string | null;
  weekly: RollupPoint[];
  monthly: RollupPoint[];
}
export interface HourPoint {
  hour: string;
  label: string;
  consumption_kl: number;
  inflow_kl: number;
  estimated: boolean;
}
export interface HourlyTrendOut {
  as_of: string;
  hours: HourPoint[];
  peak_kl: number;
  total_kl: number;
}
export interface CloseDayOut {
  closed: ConsumptionDayOut;
  week: RollupPoint | null;
  month: RollupPoint | null;
}

export interface MorningCloseReading {
  location_id: string;
  value: string | number;
}
export interface MorningClosePayload {
  readings: MorningCloseReading[];
  reader?: string | null;
}
export interface MorningCloseOut {
  closed: ConsumptionDayOut;
  week: RollupPoint | null;
  month: RollupPoint | null;
  today_live: TodayLive;
  readings_recorded: number;
  recalculated: boolean;
}
export interface MorningRoundTank {
  location_id: string;
  name: string | null;
  service: string;
  value: string | number | null;   // recorded 06:30 level (KL), null if not recorded
}
export interface MorningRoundOut {
  t0: string;
  recorded: boolean;
  tanks: MorningRoundTank[];
}

export interface TankCreate {
  code: string;
  name?: string | null;
  service: string;
  capacity_kl?: string | number | null;
  level_unit?: string;
  fill_sources?: string[];
}

export interface TankUpdate {
  name?: string | null;
  service?: string;
  capacity_kl?: string | number | null;
  level_unit?: string;
  calibration_type?: string;
  full_level?: string | number | null;
  calibration_points?: unknown[];
  fill_sources?: string[];
  min_reserve_kl?: string | number | null;
  notes?: string | null;
}

export interface AssetBrief {
  id: string;
  name: string | null;
  identifier: string | null;
  make: string | null;
  type_code: string;
  type_label: string;
  status: string;
  significance: string;
  location_id: string;
  location_code: string | null;
  location_name: string | null;
  location_parent_id: string | null;
  sub_cluster_id: string | null;
  sub_cluster_name: string | null;
  cluster_id: string | null;
  cluster_name: string | null;
}

// ── Readings: templates → logs → readings ────────────────────────────────────
export interface ReadingTemplateOut {
  id: string;
  name: string;
  description: string | null;
  cadence: string | null;
  active: boolean;
  item_count: number;
  display_order?: number | null;
  attrs?: Record<string, any>;
}
export interface ReadingTemplateCreate { name: string; description?: string | null; cadence?: string | null; active?: boolean; attrs?: Record<string, any>; }
export type ReadingTemplateUpdate = Partial<ReadingTemplateCreate>;

export interface ReadingItemOut {
  id: string;
  subject_kind: string;   // asset | location
  subject_id: string;
  subject_label: string;
  metric: string;
  unit: string;
  label: string | null;
  required: boolean;
  min_value: string | null;
  max_value: string | null;
  display_order: number;
  last_value: string | null;
  last_taken_at: string | null;
  attrs?: Record<string, any>;
}
export interface ReadingItemCreate {
  asset_id?: string | null;
  location_id?: string | null;
  metric: string;
  unit: string;
  label?: string | null;
  required?: boolean;
  min_value?: string | number | null;
  max_value?: string | number | null;
  attrs?: Record<string, any>;
}
export interface ReadingItemUpdate {
  metric?: string; unit?: string; label?: string | null; required?: boolean;
  min_value?: string | number | null; max_value?: string | number | null; display_order?: number;
}
export interface ReadingTemplateDetail extends ReadingTemplateOut { items: ReadingItemOut[]; }

export interface ReadingEntry {
  template_item_id: string;
  value?: string | number | null;
  start?: string | number | null;   // diff meters, first-ever capture: opening reading to seed
  notes?: string | null;
  photos?: string[];
  attrs?: Record<string, any>;
}
export interface ReadingLogSubmit { taken_at: string; reader?: string | null; status?: string; notes?: string | null; entries: ReadingEntry[]; }

export interface ExecDashboard {
  as_of: string;
  health: 'green' | 'amber' | 'red';
  health_reasons: string[];
  attention: {
    awaiting_mc: number; overdue_actions: number; water_provisional: boolean; round_missing: boolean;
    staff_short?: number; staff_sheets_missing?: number;
  };
  water: {
    today_consumption_kl: number | null;
    today_provisional: boolean;
    round_missing: boolean;
    main_stock_kl: number;
    main_capacity_kl: number;
    main_pct: number | null;
    fire_stock_kl: number;
    fire_capacity_kl: number;
    days_of_cover: number | null;
    avg_daily_kl: number | null;
    received_total: number;
    received_tanker: number;
    received_manjeera: number;
    received_borewell: number;
    tanker_count: number;
    quality: { tds_min: number; tds_max: number; ph_min: number; ph_max: number } | null;
    trend: { day: string; consumption_kl: number }[];
    stock_by_service: {
      service: string; current_kl: number; capacity_kl: number;
      tanks: { name: string; current_kl: number; capacity_kl: number; pct: number | null }[];
    }[];
    hourly: HourlyTrendOut;
  };
  actions: {
    not_started: number;
    in_progress: number;
    awaiting_mc: number;
    completed_total: number;
    open_total: number;
    overdue: number;
    age_bands: { green: number; yellow: number; orange: number; red: number };
    awaiting_mc_items: { id: string; title: string; owner_role: string; days: number }[];
    recent_completed: { id: string; title: string; completed_at: string | null; completed_by: string | null }[];
  };
  soft_services?: {
    day: string;
    short_count: number;
    staffing: DeptStaffing[];
    hk?: {
      plan: { planned: number; total: number; frozen: boolean; daily: number; weekly: number; monthly: number };
      coverage: { towers_total: number; towers_signed: number; spots_total: number; covered: number; rounds_done: number; confirmed: number; pending_signoff: number };
      open_fixes: number;
    };
  };
}
export interface ShiftStaffing {
  shift: string;
  agreed: number;
  present: number | null;
  short: number;
  has_data: boolean;
  roster: Record<string, number>;
}
export interface DeptStaffing {
  department: string;
  label: string;
  template_id: string | null;
  template_name: string | null;
  roster: Record<string, number>;
  shift_roster: Record<string, Record<string, number>>;  // per-shift agreed; empty for flat depts
  shifts: ShiftStaffing[];                                // per-shift agreed-vs-present
  agreed_total: number;
  tracked: boolean;          // false = reference-only roster (no deployment sheet)
  present: number | null;
  present_male: number | null;
  present_female: number | null;
  has_data: boolean;
  short: number;
  pct: number | null;
}
export interface ServiceContractOut {
  id: string;
  department: string;
  label: string;
  template_id: string | null;
  template_name: string | null;
  roster: Record<string, number>;   // agreed capacity (day total)
  shift_roster: Record<string, Record<string, number>>;  // per-shift agreed; empty = flat
  agreed_total: number;
  vendor: string | null;
  reference: string | null;
  start_on: string | null;
  end_on: string | null;
  cost: number | null;
  cost_period: string;               // monthly|annual|one_time
  status: string;                    // active|expired|terminated
  display_order: number;
  active: boolean;
  notes: string | null;
}
// ── Payments & Procurement ──────────────────────────────────────────────────
export interface WorkflowStageOut {
  id: string;
  seq: number;
  code: string;
  name: string;
  actor_role: string;
  action: string;
  signatory_rule: string | null;
  amount_min: number | null;
  amount_max: number | null;
  optional: boolean;
}
export interface WorkflowStageIn {
  code?: string;
  name: string;
  actor_role?: string;
  action?: string;
  signatory_rule?: string | null;
  amount_min?: number | null;
  amount_max?: number | null;
  optional?: boolean;
}
export interface WorkflowDefinitionOut {
  id: string;
  code: string;
  name: string;
  category: string;
  petty_cash_threshold: number | null;
  display_order: number;
  active: boolean;
  notes: string | null;
  stages: WorkflowStageOut[];
}
export interface WorkflowDefinitionIn {
  code: string;
  name: string;
  category?: string;
  petty_cash_threshold?: number | null;
  display_order?: number;
  active?: boolean;
  notes?: string | null;
  stages?: WorkflowStageIn[];
}
export interface PaymentEventOut {
  id: string;
  seq: number;
  stage_code: string | null;
  action: string | null;
  actor: string | null;
  actor_role: string | null;
  decision: string;
  note: string | null;
  signatories: string[];
  at: string;
}
export interface PaymentRequestOut {
  id: string;
  workflow_id: string | null;
  workflow_code: string;
  workflow_name: string;
  title: string;
  department: string | null;
  vendor: string | null;
  amount: number | null;
  service_contract_id: string | null;
  amc_id: string | null;
  raised_by: string | null;
  status: string;
  current_seq: number;
  notes: string | null;
  created_at: string;
  current_stage: WorkflowStageOut | null;
  stages: WorkflowStageOut[];
  events: PaymentEventOut[];
  office_holders: Record<string, string>;
}
export interface PaymentRequestCreate {
  workflow_code: string;
  title: string;
  department?: string | null;
  vendor?: string | null;
  amount?: number | null;
  service_contract_id?: string | null;
  amc_id?: string | null;
  raised_by?: string | null;
  notes?: string | null;
}
export interface StageActionIn {
  decision?: string;
  note?: string | null;
  actor?: string | null;
  signatories?: string[];
}

export interface ServiceContractIn {
  department: string;
  label?: string;
  template_id?: string | null;
  roster: Record<string, number>;
  shift_roster?: Record<string, Record<string, number>>;  // per-shift agreed; when set, roster is derived
  vendor?: string | null;
  reference?: string | null;
  start_on?: string | null;
  end_on?: string | null;
  cost?: number | null;
  cost_period?: string;
  status?: string;
  display_order?: number;
  active?: boolean;
  notes?: string | null;
}
export interface InletCorrect {
  value?: number | null;
  taken_at?: string | null;
  reader?: string | null;
  supplier?: string | null;
  tds?: number | null;
  ph?: number | null;
  tanker_no?: string | null;
  recv_start?: string | null;   // long fill: when the supply started (ISO; apportions inflow over the span)
  recv_end?: string | null;     // long fill: when the supply stopped
  reason?: string | null;
}
export interface TankerVerifyIn {
  verified_by?: string | null;
  note?: string | null;
}
export interface TankerReceiptOut {
  receipt_no: string;
  society_name: string;
  supplier: string | null;
  tanker_no: string | null;
  volume_kl: number | null;
  received_at: string;
  verified_by: string | null;
  verified_at: string | null;
}
export interface EleMeterOut {
  label: string;
  role: string;                 // common | tower_csp | dg_kwh
  key: string | null;
  name: string | null;
  consumption: number | null;   // units for the day
}
export interface EleDieselOut {
  opening: number | null;
  received: number | null;
  consumed: number | null;
  closing: number | null;
  rate?: number | null;        // ₹ per litre
  cost?: number | null;        // ₹ = consumed × rate
  per_unit?: number | null;    // ₹ per kWh generated
  l_per_kwh?: number | null;   // litres per kWh (efficiency; ~0.3 healthy)
  suspect?: boolean;           // efficiency out of band → reading suspect
}
export interface EleOutageOut {
  off_at: string | null;
  on_at: string | null;
  minutes: number | null;
  note: string | null;
}
export interface ElePowerOut {
  outage_count: number;
  outage_minutes: number | null;
  outages: EleOutageOut[];
}
export interface DieselReceiptIn {
  received_at: string;
  supplier?: string | null;
  quantity_l: number;
  invoice_no?: string | null;
  vehicle_no?: string | null;
  rate?: number | null;
  amount?: number | null;
  verified_by?: string | null;
  reader?: string | null;
}
export interface DieselReceiptCreated {
  reading_id: string;
  receipt_no: string;
}
export interface DieselReceiptOut {
  reading_id: string;
  receipt_no: string;
  society_name: string;
  received_at: string;
  supplier: string | null;
  quantity_l: number | null;
  invoice_no: string | null;
  vehicle_no: string | null;
  rate: number | null;
  amount: number | null;
  verified_by: string | null;
  verified_at: string | null;
}
export interface GlanceEB { kva_recorded: number | null; flats_units: number | null; common_units: number | null; total_units: number | null; }
export interface GlancePower { had_failure: boolean; outage_minutes: number | null; dg_running_hours: number | null; dg_units: number | null; }
export interface GlanceDGDiesel { name: string; litres: number | null; }
export interface GlanceDiesel { opening: number | null; received: number | null; consumed: number | null; closing: number | null; per_dg: GlanceDGDiesel[]; in_dg_sets: number | null; in_barrels: number | null; }
export interface GlanceFireTank { block: string; kl: number | null; }
export interface GlanceWater { previous_stock: number | null; manjeera_received: number | null; borewell_received: number | null; tanker_received: number | null; present_stock: number | null; total_consumption: number | null; fire_tanks: GlanceFireTank[]; }
export interface GlanceFireAlarm { block: string; status: string; count: number; note?: string | null; }
export interface GlanceLifts { passenger_working: number | null; passenger_total: number | null; service_working: number | null; service_total: number | null; }
export interface GlanceStp { inlet_received: number | null; outlet_used: number | null; bypass: number | null; }
export interface GlanceGas { active: number | null; reserve: number | null; empty: number | null; total: number | null; purchased: number | null; min_pressure: number | null; pressure_unit: string; pressure_low: boolean; basement_status: string | null; taken_at: string | null; }
export interface GlanceHkTower { tower: string; covered: number; total: number; signed_off: boolean; }
export interface GlanceHousekeeping { planned: number | null; plan_total: number | null; frozen: boolean; daily: number | null; weekly: number | null; monthly: number | null; spots_covered: number | null; spots_total: number | null; towers_signed: number | null; towers_total: number | null; open_fixes: number | null; towers: GlanceHkTower[]; daily_names: string[]; weekly_names: string[]; monthly_names: string[]; }
export interface GlanceDeployLine {
  department: string; label: string; agreed: number; present: number | null; short: number | null;
  days_filled: number; days_total: number; tracked: boolean;
}
export interface GlanceDeployment { lines: GlanceDeployLine[]; total_agreed: number; total_present: number | null; }
export interface GlanceOut {
  period: string;
  from_date: string;
  to_date: string;
  label: string;
  eb: GlanceEB;
  power: GlancePower;
  diesel: GlanceDiesel;
  water: GlanceWater;
  fire_alarm: GlanceFireAlarm[];
  lifts: GlanceLifts;
  stp: GlanceStp;
  gas: GlanceGas;
  housekeeping: GlanceHousekeeping;
  deployment: GlanceDeployment;
}
export interface ElectricityOutage {
  off_at: string | null;
  on_at: string | null;
  minutes: number | null;
}
export interface ElectricityCardOut {
  status: string;                 // ok | warn | alert
  on_dg_now: boolean;
  dg_since: string | null;
  max_demand_kva: number | null;
  units_label: string;
  total_units: number | null;
  common_units: number | null;
  outage_count_today: number;
  outage_minutes_today: number | null;
  outages_today: ElectricityOutage[];
  diesel_closing_l: number | null;
  diesel_days_cover: number | null;
  diesel_low: boolean;
  exceptions: string[];
}
export interface PpmClassRow {
  key: string; label: string; system: string; levels: string[];
  responsibility: string; statutory: boolean; tagged: number; suggested: number;
}
export interface PpmScopeOut {
  total_assets: number; tagged: number; suggested: number; out_of_scope: number;
  classes: PpmClassRow[];
}
export interface PpmAssetRow {
  id: string; name: string | null; identifier: string | null; location: string | null;
  discipline: string | null; ppm_class: string | null; suggested: string | null;
}
export interface AutoClassifyResult { applied: number; }
export interface PpmChecklistSection { name: string; tasks: string[]; }
export interface PpmChecklistOut {
  ppm_class: string; template_id: string | null; name: string;
  cadence: string; is_default: boolean; sections: PpmChecklistSection[];
}
export interface PpmCalRow {
  asset_id: string; name: string; identifier: string | null; location: string | null;
  class_key: string; class_label: string; system: string; statutory: boolean;
  cells: Record<string, string>;   // week "1".."52" -> code W/M/Q/H/A
  done: Record<string, string>;    // week -> 'done' | 'verified'
}
export interface PpmCalendarOut {
  year: number; weeks: number; service_total: number; statutory_assets: number;
  weekly_load: number[]; rows: PpmCalRow[];
}
export interface PpmItem { section: string; task: string; ok: boolean; value?: string | null; note?: string | null; }
export interface PpmDueItem {
  asset_id: string; name: string; identifier: string | null; location: string | null;
  class_key: string; class_label: string; level: string; level_label: string;
  week: number; status: string; log_id: string | null;
}
export interface PpmDueOut {
  year: number; week: number; due: PpmDueItem[]; overdue: PpmDueItem[]; pending_verify: number;
}
export interface PpmLogRow {
  id: string; asset_id: string; asset_name: string; class_key: string; class_label: string;
  year: number; week: number; level: string; level_label: string; status: string;
  notes: string | null; items: PpmItem[];
  performed_by: string | null; performed_by_role: string | null; performed_at: string;
  verified_by: string | null; verified_at: string | null; verify_note: string | null;
}

export interface FireTankLevel { block: string; kl: number | null; reserve_kl: number | null; low: boolean; }
export interface FireCardOut {
  status: string;
  pump_rooms_checked: number;
  pump_rooms_total: number;
  pump_rooms_missing: string[];
  tanks: FireTankLevel[];
  min_tank_kl: number | null;
  tank_low: boolean;
  alarms_active_today: number;
  alarm_blocks: string[];
  extinguisher_check_done: boolean | null;
  exceptions: string[];
}
export interface StpCardOut {
  status: string;
  inlet_received_kl: number | null;
  outlet_used_kl: number | null;
  bypass_kl: number | null;
  ph: number | null;
  ph_in_range: boolean | null;
  tds: number | null;
  tds_ok: boolean | null;
  colour_logged: boolean;
  shifts_logged: number;
  shifts_total: number;
  exceptions: string[];
}
export interface GasPressurePoint { point: string; value: number | null; unit: string; }
export interface GasCardOut {
  status: string;
  pressures: GasPressurePoint[];
  min_pressure: number | null;
  pressure_unit: string;
  pressure_low: boolean;
  active: number | null;
  reserve: number | null;
  empty: number | null;
  total: number | null;
  reserve_empty: boolean;
  purchased_today: number | null;
  exceptions: string[];
}
export interface EleDashboardOut {
  date: string;
  period?: 'day' | 'week' | 'month';
  date_from?: string | null;
  configured: boolean;
  total_kwh: number | null;
  common_kwh: number | null;
  flats_kwh: number | null;
  pct_common: number | null;
  ht_kvah: number | null;
  power_factor: number | null;
  max_demand_kva: number | null;
  common_meters: EleMeterOut[];
  towers: EleMeterOut[];
  dg_units_total: number | null;
  dg_meters: EleMeterOut[];
  diesel: EleDieselOut | null;
  power: ElePowerOut | null;
  missing: string[];
}
export interface StpDashboardOut {
  date: string;
  configured: boolean;
  inlet_open: number | null;
  inlet_close: number | null;
  outlet_open: number | null;
  outlet_close: number | null;
  received_kl: number | null;   // inlet_close − inlet_open
  used_kl: number | null;       // outlet_close − outlet_open
  bypass_kl: number | null;     // untreated bypass flow
  taken_at: string | null;
}
export interface FireBlockOut {
  block: string;
  name: string;
  status: 'normal' | 'activated' | 'unknown';
  note: string | null;          // floor/flat detail when activated
  alarm_type: string | null;    // false_alarm | sensor | drill
  impact: string | null;        // none | evacuation | disruption
  impact_note: string | null;
  taken_at: string | null;
}
export interface FireDashboardOut {
  date: string;
  configured: boolean;
  any_activated: boolean;
  activated_count: number;
  blocks: FireBlockOut[];
  taken_at: string | null;
}
export interface GasBankOut {
  bank: string;
  active: number | null;
  standby: number | null;
  full: number | null;
  empty: number | null;
  total: number | null;         // active + standby + full + empty
}
export interface GasPressureOut {
  point: string;
  value: number | null;
  unit: string;
}
export interface GasDashboardOut {
  date: string;
  configured: boolean;
  banks: GasBankOut[];
  grand_active: number | null;
  grand_standby: number | null;
  grand_full: number | null;
  grand_empty: number | null;
  grand_total: number | null;
  purchased_today: number | null;
  bank_taken_at: string | null;
  pressures: GasPressureOut[];
  basement_status: string | null;
  pressure_taken_at: string | null;
}
export interface ReadingOut {
  id: string;
  log_id: string | null;
  template_item_id: string | null;
  asset_id: string | null;
  location_id: string | null;
  subject_label: string;
  metric: string;
  unit: string;
  value: string | null;
  consumption?: string | null;   // usage = value − prior reading (cumulative meters only)
  taken_at: string;
  source: string;
  reader: string | null;
  superseded_by: string | null;
  notes: string | null;
  photos?: string[];
  attrs?: Record<string, any>;
}

export interface ReadingCorrect {
  value?: string | number | null;
  taken_at?: string | null;
  notes?: string | null;
}
export interface ReadingLogOut {
  id: string;
  template_id: string | null;
  template_name: string | null;
  taken_at: string;
  reader: string | null;
  status: string;
  reading_count: number;
  submitted_by: string | null;            // authenticated account that filed the round
  submitted_by_person_id: string | null;
  submitted_by_login: string | null;      // login mobile
}
export interface ReadingLogDetail extends ReadingLogOut { readings: ReadingOut[]; }

// ── Water inlets (metered: manjeera | borewell | tanker) ──────────────────────
export interface InletSupplier { id: string; name: string; active?: boolean; }
export interface InletTodayItem {
  item_id: string;
  label: string | null;
  subject_label: string;
  source_type: string | null;      // manjeera | borewell | tanker
  unit: string;
  last_value: string | null;       // the carried start for the next capture
  last_taken_at: string | null;
  captured_today: boolean;
  today_count: number;
  today_volume: number | null;
  today_readings: ReadingOut[];
}
export interface InletTodayTemplate {
  template_id: string;
  template_name: string;
  cadence: string | null;
  suppliers: InletSupplier[];
  items: InletTodayItem[];
}
export interface InletTodayOut {
  date: string;
  inlets: InletTodayTemplate[];
  today_volume_by_source: Record<string, number>;
}
export interface UploadResult { key: string; }

/** Minimal society identity resolved from a subdomain slug (unauthenticated). */
export interface PublicSociety { id: string; name: string; slug: string; }

export interface ReadingCreate {
  asset_id?: string | null;
  location_id?: string | null;
  metric: string;
  unit: string;
  value?: string | number | null;
  taken_at: string;
  source?: string;
  reader?: string | null;
  supersedes?: string | null;
  notes?: string | null;
}

// ── Asset extended attributes (configurable typed fields) ─────────────────────
export interface AssetAttrOut {
  id: string;
  label: string;
  value_type: string;   // number | text | bool | enum
  unit: string | null;
  options: string[];
  value: string | null;
  display_order: number;
}
export interface AssetAttrCreate {
  label: string;
  value_type?: string;
  unit?: string | null;
  options?: string[];
  value?: string | null;
  display_order?: number;
}
export type AssetAttrUpdate = Partial<AssetAttrCreate>;

export interface AssetScope {
  q?: string;
  clusterId?: string;
  subClusterId?: string;
}

export interface LocationOption {
  id: string;
  code: string | null;
  name: string | null;
  type_label: string;
  asset_count: number;
}

// ── Members: society people directory (committee / management / staff) ────────
export interface MemberOut {
  id: string;
  person_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  category: string;   // committee | management | staff
  role: string | null;
  department: string | null;
  agency: string;
  status: string;     // active | inactive
  has_pin: boolean;   // whether a login PIN has been set
  active_from: string | null;
  active_to: string | null;
}
export interface MemberCreate {
  name: string;
  phone?: string | null;
  email?: string | null;
  category?: string;
  role?: string | null;
  department?: string | null;
  agency?: string;
  status?: string;
  active_from?: string | null;
}
export type MemberUpdate = Partial<MemberCreate> & { active_to?: string | null };

// ── Access: RBAC role/permission matrix ───────────────────────────────────────
export interface ResourceCatalog { code: string; label: string; actions: string[]; }
export interface RoleOut {
  id: string; code: string; label: string; category: string;
  is_superuser: boolean; permissions: string[];
}
export interface RolesResponse { catalog: ResourceCatalog[]; roles: RoleOut[]; }

// ── Approvals: maker-checker change requests ──────────────────────────────────
export interface ChangeRequestOut {
  id: string;
  resource: string;
  action: string;
  target_ref: string | null;
  summary: string;
  before_snapshot: Record<string, unknown> | null;
  status: string;    // pending | applied | rejected | failed
  actor_label: string | null;
  approver_label: string | null;
  result: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
  decided_at: string | null;
}
export interface ChangeRequestCreate { action: string; payload: Record<string, unknown>; }

export interface AssetCreate {
  type_id: string;
  name?: string | null;
  identifier?: string | null;
  quantity?: number;
  make?: string | null;
  provider?: string | null;
  status?: string;
  significance?: string;
  cost?: string | number | null;
}

export interface AssetUpdate {
  type_id?: string | null;
  name?: string | null;
  identifier?: string | null;
  quantity?: number | null;
  make?: string | null;
  provider?: string | null;
  status?: string | null;
  significance?: string | null;
  cost?: string | number | null;
  installed_on?: string | null;
  warranty_until?: string | null;
  warranty_provider?: string | null;
}

// ── Maintenance: AMC contracts, coverage, PPM schedules, service log ──────────
export interface ContractOut {
  id: string;
  vendor: string;
  reference: string | null;
  coverage: string;
  ppm_frequency: string | null;
  start_on: string | null;
  end_on: string | null;
  cost: string | null;
  cost_period: string;
  status: string;
  notes: string | null;
  asset_count: number;
}

export interface ContractBrief {
  id: string;
  vendor: string;
  reference: string | null;
  coverage: string;
  status: string;
  end_on: string | null;
}

export interface CoveredAsset {
  id: string;
  name: string | null;
  identifier: string | null;
  make: string | null;
  status: string;
  location_id: string;
}

export interface ContractDetail extends ContractOut {
  assets: CoveredAsset[];
}

export interface ContractCreate {
  vendor: string;
  reference?: string | null;
  coverage?: string;
  ppm_frequency?: string | null;
  start_on?: string | null;
  end_on?: string | null;
  cost?: string | null;
  cost_period?: string;
  status?: string;
  notes?: string | null;
}

export type ContractUpdate = Partial<ContractCreate>;

export interface ScheduleOut {
  id: string;
  asset_id: string;
  source: string;
  contract_id: string | null;
  frequency: string;
  interval_days: number | null;
  active: boolean;
  last_serviced_on: string | null;
  next_due_on: string | null;
}

export interface ScheduleCreate {
  source: string;
  contract_id?: string | null;
  frequency: string;
  interval_days?: number | null;
  active?: boolean;
}

export interface ServiceEventOut {
  id: string;
  asset_id: string;
  contract_id: string | null;
  event_type: string;
  performed_by: string;
  vendor: string | null;
  technician: string | null;
  reported_at: string | null;
  responded_at: string | null;
  restored_at: string | null;
  downtime_min: number | null;
  severity: string | null;
  notes: string | null;
  superseded_by: string | null;
  created_at: string;
}

export interface ServiceEventCreate {
  event_type: string;
  performed_by?: string;
  contract_id?: string | null;
  vendor?: string | null;
  technician?: string | null;
  reported_at?: string | null;
  responded_at?: string | null;
  restored_at?: string | null;
  downtime_min?: number | null;
  severity?: string | null;
  notes?: string | null;
  supersedes?: string | null;
}

export interface AssetDetail extends Asset {
  contracts: ContractBrief[];
  schedules: ScheduleOut[];
  recent_events: ServiceEventOut[];
}

// ── Soft Services (housekeeping) checklists ────────────────────────────────────
export interface ChecklistTaskOut {
  id: string;
  section_id: string;
  text: string;
  requires_photo: boolean;
  active: boolean;
  display_order: number;
  attrs: Record<string, unknown>;
}
export interface ChecklistSectionOut {
  id: string;
  template_id: string;
  name: string;
  display_order: number;
  tasks: ChecklistTaskOut[];
  attrs: Record<string, unknown>;
}
export interface ChecklistTemplateOut {
  id: string;
  name: string;
  kind: string;                 // checklist | staff
  area: string;
  description: string | null;
  active: boolean;
  display_order: number;
  section_count: number;
  task_count: number;
  attrs: Record<string, unknown>;
}
export interface ChecklistTemplateDetail extends ChecklistTemplateOut {
  sections: ChecklistSectionOut[];
}
export interface ChecklistTemplateCreate {
  name: string;
  kind?: string;
  area?: string;
  description?: string | null;
  active?: boolean;
  display_order?: number;
}
export interface ChecklistTemplateUpdate {
  name?: string;
  kind?: string;
  area?: string;
  description?: string | null;
  active?: boolean;
  display_order?: number;
  attrs?: Record<string, unknown>;   // e.g. { cadence: 'daily' | 'weekly' | 'monthly' }
}
export interface ChecklistTaskCreate {
  text: string;
  requires_photo?: boolean;
  display_order?: number;
  attrs?: Record<string, unknown>;
}
export interface ChecklistTaskUpdate {
  text?: string;
  requires_photo?: boolean;
  active?: boolean;
  display_order?: number;
  attrs?: Record<string, unknown>;
}
export interface ChecklistSectionCreate {
  name: string;
  display_order?: number;
  tasks?: ChecklistTaskCreate[];
}
export interface ChecklistSectionUpdate {
  name?: string;
  display_order?: number;
}
export interface ChecklistEntryIn {
  task_id: string;
  status?: string;          // not_started|in_progress|completed
  checked?: boolean;
  remarks?: string | null;
  photos?: string[];
  value?: string | null;    // chosen option / number for a typed task (stored in attrs.value)
}
export interface ChecklistSubmissionCreate {
  performed_at: string;     // ISO
  performer?: string | null;
  cluster_id?: string | null;
  sub_cluster_id?: string | null;
  section_id?: string | null;
  location_label?: string | null;
  workers_attended?: number | null;
  time_in?: string | null;
  time_out?: string | null;
  notes?: string | null;
  photos?: string[];        // round-level upload keys
  entries: ChecklistEntryIn[];
}
export interface ChecklistRoundOpenIn {
  template_id: string;
  cluster_id?: string | null;
  sub_cluster_id?: string | null;
  section_id?: string | null;
  location_label?: string | null;
  performer?: string | null;
  round_day?: string | null;   // YYYY-MM-DD; defaults to today (IST)
}
export interface ChecklistSubmissionUpdate {
  performer?: string | null;
  workers_attended?: number | null;
  time_in?: string | null;
  time_out?: string | null;
  notes?: string | null;
  photos?: string[] | null;
  entries?: ChecklistEntryIn[];
}
export interface ChecklistEntryOut {
  id: string;
  task_id: string | null;
  task_text: string | null;
  section_name: string | null;
  status: string;
  checked: boolean;
  remarks: string | null;
  photos: string[];
  attrs: Record<string, unknown>;
}
export interface ChecklistSubmissionOut {
  id: string;
  template_id: string | null;
  template_name: string | null;
  cluster_id: string | null;
  sub_cluster_id: string | null;
  section_id: string | null;
  location_label: string | null;
  round_day: string | null;
  performed_at: string;
  performer: string | null;
  workers_attended: number | null;
  time_in: string | null;
  time_out: string | null;
  status: string;           // open|live|verified
  auto_finalized: boolean;
  verified_by: string | null;
  verified_at: string | null;
  notes: string | null;
  photos: string[];
  entry_count: number;
  completed_count: number;
}
export interface ChecklistSubmissionDetail extends ChecklistSubmissionOut {
  entries: ChecklistEntryOut[];
}
export interface ChecklistVerifyIn {
  verified_by?: string | null;
}
export interface ChecklistFloorOption {
  sub_cluster_id: string;
  name: string;
  level_index: number;
}
export interface ChecklistTowerOption {
  cluster_id: string;
  code: string;
  name: string;
  floors: ChecklistFloorOption[];
}
export interface ChecklistCommonSpotOption {
  section_id: string;
  name: string;
  display_order: number;
}
// FM/AFM observations → HK micro-fixes (separate from the Action Tracker)
export interface ChecklistObservationCreate {
  text: string;
  severity?: string;          // low|normal|high
  cluster_id?: string | null;
  sub_cluster_id?: string | null;
  section_id?: string | null;
  submission_id?: string | null;
  location_label?: string | null;
  assigned_to?: string | null;
  raised_by?: string | null;
  photos?: string[];
}
export interface ChecklistObservationFixIn {
  fix_note?: string | null;
  fix_photos?: string[];
  fixed_by?: string | null;
}
export interface ChecklistObservationVerifyIn {
  verified_by?: string | null;
}
export interface ChecklistObservationOut {
  id: string;
  cluster_id: string | null;
  sub_cluster_id: string | null;
  section_id: string | null;
  submission_id: string | null;
  location_label: string | null;
  text: string;
  severity: string;
  photos: string[];
  raised_by: string | null;
  assigned_to: string | null;
  status: string;             // open|fixed|verified|cancelled
  fixed_by: string | null;
  fixed_at: string | null;
  fix_note: string | null;
  fix_photos: string[];
  verified_by: string | null;
  verified_at: string | null;
  created_at: string | null;
}
export interface ChecklistObservationEventOut {
  id: string;
  kind: string;               // created|update|status|reassign
  note: string | null;
  photos: string[];
  status_from: string | null;
  status_to: string | null;
  actor: string | null;
  created_at: string | null;
}
export interface ChecklistObservationDetail extends ChecklistObservationOut {
  events: ChecklistObservationEventOut[];   // newest → oldest
}
export interface ChecklistObservationUpdateIn {
  note?: string | null;
  photos?: string[];
  assigned_to?: string | null;
  actor?: string | null;
}
// Staff Deployments — daily sheet filled against a 'staff' template
export interface StaffLineIn {
  task_id?: string | null;
  section_id?: string | null;
  area_label: string;
  tower_label?: string | null;
  shift?: string | null;            // security: morning | evening
  male_count?: number;
  female_count?: number;
  equipment?: string | null;
  deep_clean?: boolean;
  display_order?: number;
}
export interface StaffLineOut {
  id: string;
  task_id: string | null;
  section_id: string | null;
  area_label: string;
  tower_label: string | null;
  shift: string | null;
  male_count: number;
  female_count: number;
  total: number;
  equipment: string | null;
  deep_clean: boolean;
  display_order: number;
}
export interface StaffDeploymentSaveIn {
  notes?: string | null;
  actor?: string | null;
  lines: StaffLineIn[];
}
export interface StaffDeploymentOut {
  id: string;
  template_id: string;
  template_name: string | null;
  deploy_date: string;
  shift: string;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string | null;
  updated_at: string | null;
  status: string;                 // draft | submitted | verified
  verified_by: string | null;
  verified_role: string | null;
  verified_at: string | null;
  lines: StaffLineOut[];
  total_staff: number;
  total_male: number;
  total_female: number;
}
export interface DeepCleanTowerStatus {
  tower_label: string;
  last_deep_clean: string | null;
  days_ago: number | null;
  compliant: boolean;
}
export interface StaffInsightsOut {
  as_of: string;
  window_days: number;
  towers: DeepCleanTowerStatus[];
  overdue_count: number;
}
export interface StaffDeploySummaryOut {
  template_id: string;
  deploy_date: string;
  filled: boolean;
  total: number;
  male: number;
  female: number;
  status: string;                 // empty | draft | submitted | verified
  shifts: Record<string, number>; // shift key → headcount
}
export interface StaffDeployHistoryOut {
  template_id: string;
  template_name: string | null;
  deploy_date: string;
  shift: string;
  status: string;
  total: number;
  male: number;
  female: number;
  updated_by: string | null;
  updated_at: string | null;
  verified_by: string | null;
  verified_at: string | null;
}
// AFM/FM live coverage board
export interface ChecklistCoverageCell {
  sub_cluster_id: string | null;
  section_id: string | null;
  name: string;
  level_index: number;
  status: string;             // none|open|live|verified
  submission_id: string | null;
  completed: number;
  total: number;
  performer: string | null;
  updated_at: string | null;
  observations_open: number;
}
export interface ChecklistCoverageTower {
  cluster_id: string;
  code: string;
  name: string;
  floors_total: number;
  floors_touched: number;
  floors_done: number;
  floors: ChecklistCoverageCell[];
}
export interface ChecklistCoverageOut {
  day: string;
  towers: ChecklistCoverageTower[];
  common: ChecklistCoverageCell[];
  observations_open: number;
}

// ── Daily Consolidated Checklist (per tower + common area) ─────────────────────
export interface ConsolidatedRound {
  submission_id: string;
  status: string;               // open|live|verified
  completed: number;
  total: number;
  performer: string | null;
  performer_role: string | null;
  performed_at: string | null;
}
export interface ConsolidatedFloor {
  sub_cluster_id: string | null;
  section_id: string | null;
  name: string;
  level_index: number;
  has_round: boolean;
  status: string;               // none|open|live|verified — the latest round's state
  submission_id: string | null;
  completed: number;
  total: number;
  performer: string | null;
  performer_role: string | null;
  observations_open: number;
  rounds: ConsolidatedRound[];
  rounds_count: number;
  prior_verified: boolean;
  confirmed: boolean;
  confirmed_by: string | null;
  confirmed_by_role: string | null;
  confirmed_at: string | null;
}
export interface ConsolidatedGroup {
  cluster_id: string | null;
  code: string | null;
  name: string;
  floors: ConsolidatedFloor[];
  total: number;
  rounds_done: number;
  confirmed_count: number;
  covered: number;
  verify_status: string;        // open|verified
  verified_by: string | null;
  verified_role: string | null;
  verified_at: string | null;
}
export interface ConsolidatedOut {
  day: string;
  groups: ConsolidatedGroup[];
  pending_signoff: number;
}
export interface FloorConfirmIn {
  key: string;
  confirmed: boolean;
  actor?: string | null;
}

// ── Planned for Today (day plan) ───────────────────────────────────────────────
export interface DayPlanItemOut {
  template_id: string;
  name: string;
  area: string;                 // common_area | tower
  cadence: string;              // daily | weekly | monthly
  mandatory: boolean;           // daily => always planned
  included: boolean;
  cluster_id: string | null;    // set for tower-area forms (one row per tower)
  cluster_label: string | null; // tower name, when cluster_id is set
  assignee_membership_id: string | null;  // primary (HK single-assignee / back-compat)
  assignee_name: string | null;
  assignee_ids: string[];                  // all assignees (MEP forms can have one or more)
  assignee_labels: string[];
}
export interface DeptOption {
  code: string;
  label: string;
}
export interface DayPlanOut {
  day: string;
  department: string;              // HK | MEP — which department's plan this is
  departments: DeptOption[];       // departments that have forms (for the FM/mgmt picker)
  frozen: boolean;
  frozen_by: string | null;
  frozen_at: string | null;
  daily: DayPlanItemOut[];
  weekly: DayPlanItemOut[];
  monthly: DayPlanItemOut[];
  quarterly: DayPlanItemOut[];
}
export interface JobCardOut {
  id: string;
  title: string;
  details: string | null;
  status: string;                      // open | closed
  opened_by_membership_id: string | null;
  opened_by_name: string | null;
  opened_by_role: string | null;
  started_at: string;
  closed_at: string | null;
  closed_by_name: string | null;
  close_notes: string | null;
  open_photos: string[];
  close_photos: string[];
  duration_mins: number | null;
}
export interface JobCardCreate {
  title: string;
  details?: string | null;
  open_photos?: string[];
}
export interface JobCardClose {
  close_notes?: string | null;
  close_photos?: string[];
}
export interface DayPlanUpsertIn {
  template_id: string;
  cluster_id?: string | null;   // target a specific tower's row (tower-area forms)
  included?: boolean;
  assignee_membership_id?: string | null;
  assignee_membership_ids?: string[];   // multi-assignee (MEP)
  actor?: string | null;
}

// ── Action Tracker (Action Board) ──────────────────────────────────────────────
export interface ActionItemEventOut {
  id: string;
  kind: string;                 // created|update|status|reassign
  note: string | null;
  status_from: string | null;
  status_to: string | null;
  owner_from: string | null;
  owner_to: string | null;
  actor: string | null;
  created_at: string;
}
export interface ActionItemOut {
  id: string;
  title: string;
  description: string | null;
  status: string;               // not_started|in_progress|awaiting_mc_approval|completed
  owner_role: string;           // AFM|FM|CRM|MC
  assignee: string | null;
  assignee_person_id: string | null;
  priority: string;             // low|med|high
  due_date: string | null;
  raised_by: string | null;
  display_order: number;
  category: string | null;       // work area (Electrical, Fire, Swimming Pool…)
  status_since: string | null;   // when it entered its current status (drives aging colour)
  last_update: string | null;
  last_update_by: string | null;
  last_update_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  created_at: string;
}
export interface ActionItemDetail extends ActionItemOut {
  events: ActionItemEventOut[];
}
export interface ActionItemCreate {
  title: string;
  description?: string | null;
  owner_role?: string;
  assignee?: string | null;
  assignee_person_id?: string | null;
  category?: string | null;
  priority?: string;
  due_date?: string | null;
  status?: string;
}
export interface ActionItemEdit {
  title?: string;
  description?: string | null;
  priority?: string;
  due_date?: string | null;
  assignee?: string | null;
}
export interface ActionMovePayload {
  status: string;
  note?: string | null;
}
export interface ActionAssignPayload {
  owner_role?: string;
  assignee?: string | null;
  assignee_person_id?: string | null;
  note?: string | null;
}
export interface ActionUpdatePayload {
  note?: string | null;
  owner_role?: string | null;
  assignee?: string | null;
  assignee_person_id?: string | null;
  status?: string | null;
}

// ── Issue Tracker — sibling Kanban of issue items (clone of Action Tracker) ─────
export interface IssueItemEventOut {
  id: string;
  kind: string;                 // created|update|status|reassign
  note: string | null;
  status_from: string | null;
  status_to: string | null;
  owner_from: string | null;
  owner_to: string | null;
  actor: string | null;
  created_at: string;
}
export interface IssueItemOut {
  id: string;
  title: string;
  description: string | null;
  status: string;               // new|in_progress|job_done|verified
  owner_role: string;           // AFM|FM|CRM|MC
  assignee: string | null;
  assignee_person_id: string | null;
  priority: string;             // low|med|high
  due_date: string | null;
  raised_by: string | null;
  display_order: number;
  category: string | null;
  department: string | null;     // Fire|MEP|Security|Admin
  photos: string[];              // reading-upload storage keys
  source: string | null;         // "round" = raised during a checklist/round, else manual
  round_location: string | null; // the round's location (tower/floor) when source="round"
  status_since: string | null;
  last_update: string | null;
  last_update_by: string | null;
  last_update_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  created_at: string;
}
export interface IssueItemDetail extends IssueItemOut {
  events: IssueItemEventOut[];
}
export interface IssueItemCreate {
  title: string;
  description?: string | null;
  owner_role?: string;
  assignee?: string | null;
  assignee_person_id?: string | null;
  category?: string | null;
  department?: string | null;         // Fire|MEP|Security|Admin
  photos?: string[];                  // reading-upload storage keys
  priority?: string;
  due_date?: string | null;
  status?: string;
  source?: string | null;             // "round" marks a checklist/round-raised issue
  round_location?: string | null;
  round_submission_id?: string | null;
}
export interface IssueItemEdit {
  title?: string;
  description?: string | null;
  priority?: string;
  due_date?: string | null;
  category?: string | null;
  department?: string | null;
  photos?: string[] | null;
  assignee?: string | null;
}
export interface IssueMovePayload {
  status: string;
  note?: string | null;
  photos?: string[];
}
export interface IssueAssignPayload {
  owner_role?: string;
  assignee?: string | null;
  assignee_person_id?: string | null;
  note?: string | null;
}
export interface IssueUpdatePayload {
  note?: string | null;
  owner_role?: string | null;
  assignee?: string | null;
  assignee_person_id?: string | null;
  status?: string | null;
  photos?: string[];
}

// ── Lifts — live status board (28 lifts) + breakdown (down) log ────────────────
export interface LiftCounts { total: number; working: number; down: number; }
export interface LiftStatusRow {
  asset_id: string;
  name: string;
  position: string | null;
  kind: 'passenger' | 'service';
  status: 'working' | 'down';
  down_since: string | null;
  down_until: string | null;
  reason: string | null;
}
export interface LiftDownEvent {
  id: string;
  lift_id: string | null;
  lift_name: string;
  kind: 'passenger' | 'service';
  down_from: string | null;
  down_to: string | null;
  minutes: number | null;
  reason: string | null;
  ongoing: boolean;
  reader: string | null;
}
export interface LiftsStatusOut {
  as_of: string;
  template_id: string | null;
  passenger: LiftCounts;
  service: LiftCounts;
  lifts: LiftStatusRow[];
  active: LiftDownEvent[];
  recent: LiftDownEvent[];
}

// ── QR/NFC floor-tag scan → resolve + ground-staff clean capture ─────────────────
export interface ScanLocRef {
  id: string;
  code: string;
  name: string;
}

export interface FloorCleanSessionOut {
  id: string;
  cluster_id: string | null;
  sub_cluster_id: string | null;
  location_label: string | null;
  clean_date: string;
  staff_name: string | null;
  staff_role: string | null;
  started_at: string;
  completed_at: string | null;
  status: string;               // in_progress | completed | discarded
  duration_seconds: number | null;
}

export interface ScanResolveOut {
  code: string;
  block: string;
  floor_code: string;
  cluster: ScanLocRef;
  sub_cluster: ScanLocRef;
  location_label: string;
  landing: string;              // staff_clean | supervisor_checklist | manager_status | floor_info
  tower_template_id: string | null;
  tower_template_name: string | null;
  my_open_session: FloorCleanSessionOut | null;
  today_sessions: FloorCleanSessionOut[];
  supervisor_round_status: string | null;  // none(null) | open | live | verified
}

export interface FloorCleanStartIn {
  cluster_id: string;
  sub_cluster_id: string;
  location_label?: string | null;
  clean_date?: string | null;
}

export interface FloorCleanCompleteOut {
  session: FloorCleanSessionOut;
  discarded: boolean;
  min_seconds: number;
  message: string | null;
}

// ── Store & Inventory ────────────────────────────────────────────────────────
export interface InventoryItemOut {
  id: string;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  subcategory: string | null;
  department: string;
  on_hand: number;
  reorder_level: number | null;
  low: boolean;
  display_order: number;
  active: boolean;
}

export interface InventoryItemCreate {
  name: string;
  code?: string | null;
  unit?: string;
  category?: string | null;
  subcategory?: string | null;
  department?: string;
  reorder_level?: number | null;
  opening_stock?: number | null;
  display_order?: number | null;
}

export interface InventoryItemUpdate {
  name?: string;
  unit?: string;
  category?: string | null;
  subcategory?: string | null;
  reorder_level?: number | null;
  display_order?: number | null;
  active?: boolean;
}

export interface InventoryStockTxnOut {
  id: string;
  item_id: string;
  item_name: string | null;
  delta: number;
  kind: string;
  balance_after: number;
  ref_kind: string | null;
  ref_id: string | null;
  actor: string | null;
  note: string | null;
  at: string;
}

export interface InventoryLineIn {
  item_id: string;
  qty: number;
}

export interface InventoryLineOut {
  id: string;
  item_id: string;
  item_name: string;
  unit: string;
  qty: number;
  on_hand: number | null;
}

export interface InventoryDecisionIn {
  note?: string | null;
}

export interface InventoryWithdrawalCreate {
  purpose?: string | null;
  department?: string;
  lines: InventoryLineIn[];
}

export interface InventoryWithdrawalOut {
  id: string;
  status: string;
  department: string;
  purpose: string | null;
  requested_by: string | null;
  requested_role: string | null;
  decided_by: string | null;
  decided_role: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  lines: InventoryLineOut[];
}

export interface InventoryIndentCreate {
  title?: string | null;
  department?: string;
  vendor?: string | null;
  est_amount?: number | null;
  notes?: string | null;
  lines: InventoryLineIn[];
}

export interface InventoryIndentOut {
  id: string;
  title: string;
  status: string;
  department: string;
  vendor: string | null;
  est_amount: number | null;
  notes: string | null;
  raised_by: string | null;
  raised_role: string | null;
  payment_request_id: string | null;
  payment_status: string | null;
  payment_stage: string | null;
  created_at: string;
  lines: InventoryLineOut[];
}

export interface InventoryReceiptCreate {
  department?: string;
  indent_id?: string | null;
  vendor?: string | null;
  notes?: string | null;
  lines: InventoryLineIn[];
}

export interface InventoryReceiptOut {
  id: string;
  status: string;
  department: string;
  indent_id: string | null;
  vendor: string | null;
  notes: string | null;
  added_by: string | null;
  added_role: string | null;
  decided_by: string | null;
  decided_role: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  lines: InventoryLineOut[];
}

export interface InventorySummaryOut {
  items: number;
  low_stock: number;
  pending_withdrawals: number;
  open_indents: number;
  pending_receipts: number;
}

export interface InventoryInsightItemOut {
  item_id: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  unit: string;
  on_hand: number;
  consumed_30d: number;
  consumed_prev_30d: number;
  consumed_90d: number;
  avg_daily: number;
  days_cover: number | null;
  trend: 'accelerating' | 'steady' | 'slowing' | 'idle';
  status: 'out' | 'depleting' | 'watch' | 'ok';
}

export interface InventoryInsightsOut {
  window_days: number;
  generated_at: string;
  items: InventoryInsightItemOut[];
  out_count: number;
  depleting_count: number;
  fast_burn_count: number;
}

// ── Monthly consumption report (opening / added / consumed / closing) ──────────
export interface InventoryConsumptionItemOut {
  item_id: string;
  code: string;
  name: string;
  unit: string;
  department: string;
  category: string | null;
  subcategory: string | null;
  opening: number;
  added: number;
  consumed: number;
  closing: number;
}
export interface InventoryConsumptionDeptOut {
  department: string;
  items: InventoryConsumptionItemOut[];
  item_count: number;
}
export interface InventoryConsumptionOut {
  month: string;
  generated_at: string;
  departments: InventoryConsumptionDeptOut[];
  item_count: number;
}

// ── Garden & Landscaping — locations + plant inventory registry ─────────────────
export interface GardenObservation {
  id: string;
  text: string;
  by: string | null;
  at: string | null;
}
export interface GardenLocationOut {
  id: string;
  cluster_id: string;
  cluster_code: string | null;
  cluster_name: string | null;
  sub_cluster_id: string | null;
  sub_cluster_name: string | null;
  code: string;
  name: string;
  area_type: string | null;
  approx_area_sqm: number | null;
  planter_boxes: number;
  display_order: number;
  active: boolean;
  plant_count: number;
  design_total: number;
  observations: GardenObservation[];
}
export interface GardenPlantOut {
  id: string;
  location_id: string;
  layer: string | null;
  category: string | null;
  common_name: string;
  botanical_name: string | null;
  planter_box: string | null;
  design_qty: number;
  length_m: number | null;
  photo_key: string | null;
  display_order: number;
  active: boolean;
}
export interface GardenPlantCreate {
  layer?: string | null;
  category?: string | null;
  common_name: string;
  botanical_name?: string | null;
  planter_box?: string | null;
  design_qty?: number;
  length_m?: number | null;
  photo_key?: string | null;
}
export interface GardenPlantUpdate {
  layer?: string | null;
  category?: string | null;
  common_name?: string | null;
  botanical_name?: string | null;
  planter_box?: string | null;
  design_qty?: number | null;
  length_m?: number | null;
  photo_key?: string | null;
  active?: boolean | null;
}
