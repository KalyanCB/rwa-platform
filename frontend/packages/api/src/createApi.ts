import { type ApiClient, type ApiClientConfig, createApiClient } from './client';
import type {
  InventoryItemOut,
  InventoryItemCreate,
  InventoryItemUpdate,
  InventoryStockTxnOut,
  InventoryWithdrawalCreate,
  InventoryWithdrawalOut,
  InventoryIndentCreate,
  InventoryIndentOut,
  InventoryReceiptCreate,
  InventoryReceiptOut,
  InventoryDecisionIn,
  InventoryConsumptionOut,
  GardenLocationOut,
  GardenObservation,
  GardenPlantOut,
  GardenPlantCreate,
  GardenPlantUpdate,
  InventoryInsightsOut,
  InventorySummaryOut,
  AdminLoginRequest,
  AdminMe,
  Me,
  MemberLoginRequest,
  Asset,
  AssetCreate,
  AssetType,
  AssetUpdate,
  AmenityBrief,
  AmenityCreate,
  AssetAttrCreate,
  AssetAttrOut,
  AssetAttrUpdate,
  AssetBrief,
  AssetDetail,
  AssetScope,
  LocationOption,
  MemberOut,
  MemberCreate,
  MemberUpdate,
  RoleOut,
  RolesResponse,
  ChangeRequestOut,
  BuildingRef,
  ContractCreate,
  ContractDetail,
  ContractOut,
  ContractUpdate,
  LocationDetail,
  ScheduleCreate,
  ScheduleOut,
  ServiceEventCreate,
  ServiceEventOut,
  CloseDayOut,
  MorningClosePayload,
  MorningCloseOut,
  MorningRoundOut,
  ConsumptionDayOut,
  TankCreate,
  TankDetail,
  TankOut,
  TankUpdate,
  RollupPoint,
  WaterDashboardOut,
  HourlyTrendOut,
  ReadingTemplateOut,
  ReadingTemplateDetail,
  ReadingTemplateCreate,
  ReadingTemplateUpdate,
  ReadingItemCreate,
  ReadingItemOut,
  ReadingItemUpdate,
  ReadingLogOut,
  ReadingLogDetail,
  ReadingLogSubmit,
  ReadingOut,
  ReadingCreate,
  ReadingCorrect,
  InletTodayOut,
  InletCorrect,
  TankerVerifyIn,
  TankerReceiptOut,
  DieselReceiptIn,
  DieselReceiptCreated,
  DieselReceiptOut,
  EleDashboardOut,
  GlanceOut,
  ElectricityCardOut,
  FireCardOut,
  StpCardOut,
  GasCardOut,
  PpmScopeOut,
  PpmAssetRow,
  AutoClassifyResult,
  PpmChecklistOut,
  LiftDownEvent,
  LiftsStatusOut,
  PpmCalendarOut,
  PpmDueOut,
  PpmLogRow,
  PpmItem,
  StpDashboardOut,
  FireDashboardOut,
  GasDashboardOut,
  ExecDashboard,
  PublicSociety,
  UploadResult,
  ClusterCreate,
  ClusterSummary,
  ClusterUpdate,
  CommonArea,
  FloorUnits,
  SubClusterCreate,
  SubClusterOut,
  SubClusterUpdate,
  LocationType,
  LocationUpdate,
  SocietyRegisterRequest,
  SocietyRegisterResponse,
  SocietyResponse,
  SpaceCreate,
  SpaceOut,
  TokenResponse,
  UnitBrief,
  UnitUpdate,
  ChecklistTemplateOut,
  StaffDeploymentOut,
  StaffDeploymentSaveIn,
  StaffInsightsOut,
  StaffDeploySummaryOut,
  StaffDeployHistoryOut,
  ChecklistTemplateDetail,
  ChecklistTemplateCreate,
  ChecklistTemplateUpdate,
  ChecklistSectionOut,
  ChecklistSectionCreate,
  ChecklistSectionUpdate,
  ChecklistTaskOut,
  ChecklistTaskCreate,
  ChecklistTaskUpdate,
  ChecklistSubmissionOut,
  ChecklistSubmissionDetail,
  ChecklistSubmissionCreate,
  ChecklistSubmissionUpdate,
  ChecklistRoundOpenIn,
  ChecklistVerifyIn,
  ChecklistTowerOption,
  ChecklistObservationOut,
  ChecklistObservationCreate,
  ChecklistObservationFixIn,
  ChecklistObservationVerifyIn,
  ChecklistObservationDetail,
  ChecklistObservationUpdateIn,
  ChecklistCoverageOut,
  ConsolidatedOut,
  DayPlanItemOut,
  DayPlanOut,
  JobCardOut,
  JobCardCreate,
  JobCardClose,
  DayPlanUpsertIn,
  FloorConfirmIn,
  ServiceContractOut,
  ServiceContractIn,
  WorkflowDefinitionOut,
  WorkflowDefinitionIn,
  PaymentRequestOut,
  PaymentRequestCreate,
  StageActionIn,
  ActionItemOut,
  ActionItemDetail,
  ActionItemCreate,
  ActionItemEdit,
  ActionMovePayload,
  ActionAssignPayload,
  ActionUpdatePayload,
  IssueItemOut,
  IssueItemDetail,
  IssueItemCreate,
  IssueItemEdit,
  IssueMovePayload,
  IssueAssignPayload,
  IssueUpdatePayload,
  ScanResolveOut,
  FloorCleanSessionOut,
  FloorCleanStartIn,
  FloorCleanCompleteOut,
} from './types';

// ---- Monthly Utilities Book ----
export interface UtilitiesPeriodSummary {
  id: string;
  period_month: string;
  status: string;
  files?: string[];
  finalized_at?: string | null;
}
export interface UtilitiesMeterOut {
  code: string; group: string; section: string | null; label: string;
  x1000: boolean; order: number;
}
export interface UtilitiesSourceFileOut {
  kind: string; original_name: string | null; parsed_ok: boolean;
  meter_count: number | null; attrs: Record<string, unknown>;
}
export interface UtilitiesReadingRow { meter_code: string; this: number | null; next: number | null; group?: string }
export interface UtilitiesCashTxn { sl: number; amount: number; date: string; mode: string; recovered: boolean }
export interface UtilitiesPeriodState {
  id: string; period_month: string; status: string;
  inputs: Record<string, unknown>; progress: Record<string, unknown>;
  files: UtilitiesSourceFileOut[]; readings: UtilitiesReadingRow[];
  cash_recharges?: Record<string, UtilitiesCashTxn[]>; has_data: boolean;
}
export interface UtilitiesUploadResult {
  kind: string; stored: boolean; all_present: boolean; ingest: Record<string, unknown> | null;
}
export interface UtilitiesFlatException { code: string; severity: string; detail: string }
export interface UtilitiesFlatRow {
  flat: string; classification: string; eb_units: number; dg_units: number;
  opening_balance: number | null; closing_balance: number | null; recharge_total: number;
  recharge_remark: string; monthly_consumption: number | null; charge: number | null;
  gap: number | null; eb_remark: string; low_eb: boolean;
  exceptions: UtilitiesFlatException[];
}
export interface UtilitiesPreview {
  period_month: string;
  flats: UtilitiesFlatRow[];
  subtotals: Record<string, number>;
  solar: Record<string, number>;
  common: Record<string, number>; common_total: number;
  vendor: Record<string, number>; vendor_total: number;
  overall: Record<string, number | null>;
  water: Record<string, number | null>;
  charges: Record<string, number | boolean | null>;
  crosschecks: Record<string, { value?: number | null; pct?: number | null; ok: boolean }>;
  warnings: string[];
}

export interface RwaApi {
  client: ApiClient;
  auth: {
    adminLogin: (body: AdminLoginRequest) => Promise<TokenResponse>;
    memberLogin: (body: MemberLoginRequest) => Promise<TokenResponse>;
    changePin: (body: { current_pin: string; new_pin: string }) => Promise<void>;
    me: () => Promise<AdminMe>;
    whoami: () => Promise<Me>;
  };
  /** Unauthenticated: resolve a per-tenant subdomain slug → society. */
  resolveTenant: (slug: string) => Promise<PublicSociety>;
  admin: {
    registerSociety: (body: SocietyRegisterRequest) => Promise<SocietyRegisterResponse>;
    listSocieties: () => Promise<SocietyResponse[]>;
    getSociety: (id: string) => Promise<SocietyResponse>;
    getClusters: (societyId: string) => Promise<ClusterSummary[]>;
    getClusterFloors: (societyId: string, clusterId: string) => Promise<FloorUnits[]>;
    getClusterBuilding: (societyId: string, clusterId: string) => Promise<BuildingRef>;
    getSubClusterBuilding: (societyId: string, subClusterId: string) => Promise<BuildingRef>;
    getLocation: (societyId: string, locationId: string) => Promise<LocationDetail>;
    createCluster: (societyId: string, body: ClusterCreate) => Promise<ClusterSummary>;
    updateCluster: (societyId: string, clusterId: string, body: ClusterUpdate) => Promise<ClusterSummary>;
    deleteCluster: (societyId: string, clusterId: string) => Promise<void>;
    addSubCluster: (societyId: string, clusterId: string, body: SubClusterCreate) => Promise<SubClusterOut>;
    updateSubCluster: (societyId: string, subClusterId: string, body: SubClusterUpdate) => Promise<SubClusterOut>;
    deleteSubCluster: (societyId: string, subClusterId: string) => Promise<void>;
    addAmenity: (societyId: string, subClusterId: string, body: AmenityCreate) => Promise<AmenityBrief>;
    updateUnit: (societyId: string, locationId: string, body: UnitUpdate) => Promise<UnitBrief>;
    // common areas / spaces
    getLocationTypes: (societyId: string) => Promise<LocationType[]>;
    getFloorCommon: (societyId: string, subClusterId: string) => Promise<CommonArea>;
    updateLocation: (societyId: string, locationId: string, body: LocationUpdate) => Promise<SpaceOut>;
    addSpace: (societyId: string, subClusterId: string, body: SpaceCreate) => Promise<SpaceOut>;
    deleteLocation: (societyId: string, locationId: string) => Promise<void>;
    putLease: (societyId: string, locationId: string, lessee: string | null) => Promise<{ lessee: string | null }>;
    // assets (any location)
    getAssetTypes: (societyId: string) => Promise<AssetType[]>;
    getLocationAssets: (societyId: string, locationId: string) => Promise<Asset[]>;
    addLocationAsset: (societyId: string, locationId: string, body: AssetCreate) => Promise<Asset>;
    updateLocationAsset: (
      societyId: string,
      locationId: string,
      assetId: string,
      body: AssetUpdate,
    ) => Promise<Asset>;
    deleteLocationAsset: (societyId: string, locationId: string, assetId: string) => Promise<void>;
    // maintenance — asset detail, AMC, schedules, service log
    listAssets: (societyId: string, scope?: AssetScope) => Promise<AssetBrief[]>;
    getAsset: (societyId: string, assetId: string) => Promise<AssetDetail>;
    updateAsset: (societyId: string, assetId: string, body: AssetUpdate) => Promise<Asset>;
    moveAsset: (societyId: string, assetId: string, locationId: string) => Promise<Asset>;
    getSubClusterLocations: (societyId: string, subClusterId: string) => Promise<LocationOption[]>;
    getMembers: (societyId: string) => Promise<MemberOut[]>;
    addMember: (societyId: string, body: MemberCreate) => Promise<MemberOut>;
    updateMember: (societyId: string, memberId: string, body: MemberUpdate) => Promise<MemberOut>;
    setMemberPin: (societyId: string, memberId: string, pin: string) => Promise<void>;
    deleteMember: (societyId: string, memberId: string) => Promise<void>;
    getRoles: (societyId: string) => Promise<RolesResponse>;
    setRolePermissions: (societyId: string, roleId: string, permissions: string[]) => Promise<RoleOut>;
    proposeChange: (societyId: string, action: string, payload: Record<string, unknown>) => Promise<ChangeRequestOut>;
    getChangeRequests: (societyId: string, status?: string) => Promise<ChangeRequestOut[]>;
    approveChange: (societyId: string, crId: string) => Promise<ChangeRequestOut>;
    rejectChange: (societyId: string, crId: string, reason?: string) => Promise<ChangeRequestOut>;
    getAssetAttributes: (societyId: string, assetId: string) => Promise<AssetAttrOut[]>;
    addAssetAttribute: (societyId: string, assetId: string, body: AssetAttrCreate) => Promise<AssetAttrOut>;
    updateAssetAttribute: (societyId: string, assetId: string, attrId: string, body: AssetAttrUpdate) => Promise<AssetAttrOut>;
    deleteAssetAttribute: (societyId: string, assetId: string, attrId: string) => Promise<void>;
    addSchedule: (societyId: string, assetId: string, body: ScheduleCreate) => Promise<ScheduleOut>;
    deleteSchedule: (societyId: string, assetId: string, scheduleId: string) => Promise<void>;
    listServiceEvents: (societyId: string, assetId: string) => Promise<ServiceEventOut[]>;
    addServiceEvent: (societyId: string, assetId: string, body: ServiceEventCreate) => Promise<ServiceEventOut>;
    listContracts: (societyId: string) => Promise<ContractOut[]>;
    createContract: (societyId: string, body: ContractCreate) => Promise<ContractOut>;
    getContract: (societyId: string, contractId: string) => Promise<ContractDetail>;
    updateContract: (societyId: string, contractId: string, body: ContractUpdate) => Promise<ContractOut>;
    deleteContract: (societyId: string, contractId: string) => Promise<void>;
    addCoverage: (societyId: string, contractId: string, assetIds: string[]) => Promise<ContractDetail>;
    removeCoverage: (societyId: string, contractId: string, assetId: string) => Promise<void>;
    // water — tanks
    listTanks: (societyId: string, subClusterId?: string) => Promise<TankOut[]>;
    getTank: (societyId: string, locationId: string) => Promise<TankDetail>;
    createTank: (societyId: string, subClusterId: string, body: TankCreate) => Promise<TankOut>;
    updateTank: (societyId: string, locationId: string, body: TankUpdate) => Promise<TankOut>;
    // readings
    listReadingTemplates: (societyId: string) => Promise<ReadingTemplateOut[]>;
    createReadingTemplate: (societyId: string, body: ReadingTemplateCreate) => Promise<ReadingTemplateOut>;
    getReadingTemplate: (societyId: string, templateId: string) => Promise<ReadingTemplateDetail>;
    updateReadingTemplate: (societyId: string, templateId: string, body: ReadingTemplateUpdate) => Promise<ReadingTemplateOut>;
    deleteReadingTemplate: (societyId: string, templateId: string) => Promise<void>;
    addReadingItems: (societyId: string, templateId: string, items: ReadingItemCreate[]) => Promise<ReadingTemplateDetail>;
    updateReadingItem: (societyId: string, itemId: string, body: ReadingItemUpdate) => Promise<ReadingItemOut>;
    deleteReadingItem: (societyId: string, itemId: string) => Promise<void>;
    submitReadingLog: (societyId: string, templateId: string, body: ReadingLogSubmit) => Promise<ReadingLogDetail>;
    listReadingLogs: (societyId: string, params?: { since?: string; from?: string; to?: string; templateId?: string; limit?: number }) => Promise<ReadingLogOut[]>;
    getReadingLog: (societyId: string, logId: string) => Promise<ReadingLogDetail>;
    correctReading: (societyId: string, logId: string, readingId: string, body: ReadingCorrect) => Promise<ReadingOut>;
    listReadings: (societyId: string, params?: { assetId?: string; locationId?: string; metric?: string; includeSuperseded?: boolean }) => Promise<ReadingOut[]>;
    createReading: (societyId: string, body: ReadingCreate) => Promise<ReadingOut>;
    // water dashboard — live stock + persisted daily consumption
    getWaterDashboard: (societyId: string, days?: number) => Promise<WaterDashboardOut>;
    waterHourlyTrend: (societyId: string, hours?: number) => Promise<HourlyTrendOut>;
    recomputeConsumption: (societyId: string, date?: string) => Promise<ConsumptionDayOut[]>;
    closeWaterDay: (societyId: string, date?: string) => Promise<CloseDayOut>;
    // the daily 6:30 round over the Main tanks — closes yesterday & opens today (once/day)
    waterMorningClose: (societyId: string, body: MorningClosePayload) => Promise<MorningCloseOut>;
    // today's recorded 6:30 per-tank levels (calibrated baseline) — pre-fills the recalibrate form
    getWaterMorningRound: (societyId: string) => Promise<MorningRoundOut>;
    // water inlets (metered: manjeera | borewell | tanker)
    inletsToday: (societyId: string, date?: string) => Promise<InletTodayOut>;
    execDashboard: (societyId: string) => Promise<ExecDashboard>;
    inletHistory: (societyId: string, params?: { from?: string; to?: string; source?: string; includeSuperseded?: boolean }) => Promise<ReadingOut[]>;
    correctInlet: (societyId: string, readingId: string, body: InletCorrect) => Promise<ReadingOut>;
    electricityDashboard: (societyId: string, date?: string, period?: 'day' | 'week' | 'month') => Promise<EleDashboardOut>;
    glance: (societyId: string, period: string, date?: string) => Promise<GlanceOut>;
    execElectricity: (societyId: string, date?: string) => Promise<ElectricityCardOut>;
    execFire: (societyId: string, date?: string) => Promise<FireCardOut>;
    execStp: (societyId: string, date?: string) => Promise<StpCardOut>;
    execGas: (societyId: string, date?: string) => Promise<GasCardOut>;
    ppmScope: (societyId: string) => Promise<PpmScopeOut>;
    ppmAutoClassify: (societyId: string) => Promise<AutoClassifyResult>;
    ppmReview: (societyId: string, opts?: { cls?: string; only?: string; limit?: number }) => Promise<PpmAssetRow[]>;
    setPpmClass: (societyId: string, assetId: string, ppmClass: string | null) => Promise<PpmAssetRow>;
    ppmChecklist: (societyId: string, ppmClass: string) => Promise<PpmChecklistOut>;
    ppmDefaultChecklist: (societyId: string) => Promise<PpmChecklistOut>;
    liftsStatus: (societyId: string) => Promise<LiftsStatusOut>;
    restoreLift: (societyId: string, readingId: string) => Promise<LiftDownEvent>;
    ppmCalendar: (societyId: string, year?: number) => Promise<PpmCalendarOut>;
    ppmDue: (societyId: string, year?: number) => Promise<PpmDueOut>;
    ppmComplete: (societyId: string, body: { asset_id: string; year: number; week: number; level: string; items: PpmItem[]; notes?: string | null }) => Promise<PpmLogRow>;
    ppmVerify: (societyId: string, logId: string, approve: boolean, note?: string | null) => Promise<PpmLogRow>;
    ppmLog: (societyId: string, status?: string, limit?: number) => Promise<PpmLogRow[]>;
    stpDashboard: (societyId: string, date?: string) => Promise<StpDashboardOut>;
    fireDashboard: (societyId: string, date?: string) => Promise<FireDashboardOut>;
    gasDashboard: (societyId: string, date?: string) => Promise<GasDashboardOut>;
    verifyTanker: (societyId: string, readingId: string, body: TankerVerifyIn) => Promise<ReadingOut>;
    getTankerReceipt: (societyId: string, readingId: string) => Promise<TankerReceiptOut>;
    createDieselReceipt: (societyId: string, body: DieselReceiptIn) => Promise<DieselReceiptCreated>;
    getDieselReceipt: (societyId: string, readingId: string) => Promise<DieselReceiptOut>;
    exportInlets: (societyId: string, params?: { from?: string; to?: string; source?: string }) => Promise<Blob>;
    addReadingSupplier: (societyId: string, templateId: string, name: string) => Promise<ReadingTemplateOut>;
    uploadReadingPhoto: (societyId: string, file: Blob) => Promise<UploadResult>;
    fetchReadingPhoto: (societyId: string, key: string) => Promise<Blob>;
    // Monthly Utilities Book
    utilities: {
      listPeriods: (societyId: string) => Promise<UtilitiesPeriodSummary[]>;
      createPeriod: (societyId: string, periodMonth: string) => Promise<UtilitiesPeriodSummary>;
      getPeriod: (societyId: string, pid: string) => Promise<UtilitiesPeriodState>;
      listMeters: (societyId: string) => Promise<UtilitiesMeterOut[]>;
      uploadFile: (societyId: string, pid: string, kind: string, file: Blob, filename: string) => Promise<UtilitiesUploadResult>;
      reingest: (societyId: string, pid: string) => Promise<Record<string, unknown>>;
      putInputs: (societyId: string, pid: string, values: Record<string, unknown>) => Promise<{ ok: boolean; inputs: Record<string, unknown> }>;
      putCharges: (societyId: string, pid: string, values: Record<string, unknown>) => Promise<{ ok: boolean }>;
      putReadings: (societyId: string, pid: string, group: string, rows: UtilitiesReadingRow[]) => Promise<{ ok: boolean; count: number }>;
      preview: (societyId: string, pid: string) => Promise<UtilitiesPreview>;
      exportUrl: (societyId: string, pid: string) => string;
      exportBook: (societyId: string, pid: string) => Promise<Blob>;
      finalize: (societyId: string, pid: string, note?: string, override?: boolean) => Promise<{ ok: boolean; status: string; failing: string[] }>;
    };
    // Store & Inventory (department store: HK now, MEP next)
    inventory: {
      summary: (societyId: string, department?: string) => Promise<InventorySummaryOut>;
      insights: (societyId: string, params?: { department?: string; window?: number }) => Promise<InventoryInsightsOut>;
      consumption: (societyId: string, month: string, department?: string) => Promise<InventoryConsumptionOut>;
      listItems: (societyId: string, params?: { department?: string; active?: boolean; low?: boolean }) => Promise<InventoryItemOut[]>;
      createItem: (societyId: string, body: InventoryItemCreate) => Promise<InventoryItemOut>;
      editItem: (societyId: string, itemId: string, body: InventoryItemUpdate) => Promise<InventoryItemOut>;
      adjustItem: (societyId: string, itemId: string, delta: number, note?: string) => Promise<InventoryItemOut>;
      itemLedger: (societyId: string, itemId: string) => Promise<InventoryStockTxnOut[]>;
      listWithdrawals: (societyId: string, params?: { status?: string; department?: string }) => Promise<InventoryWithdrawalOut[]>;
      createWithdrawal: (societyId: string, body: InventoryWithdrawalCreate) => Promise<InventoryWithdrawalOut>;
      approveWithdrawal: (societyId: string, wid: string, body?: InventoryDecisionIn) => Promise<InventoryWithdrawalOut>;
      rejectWithdrawal: (societyId: string, wid: string, body?: InventoryDecisionIn) => Promise<InventoryWithdrawalOut>;
      listIndents: (societyId: string, params?: { status?: string; department?: string }) => Promise<InventoryIndentOut[]>;
      createIndent: (societyId: string, body: InventoryIndentCreate) => Promise<InventoryIndentOut>;
      cancelIndent: (societyId: string, iid: string) => Promise<InventoryIndentOut>;
      listReceipts: (societyId: string, params?: { status?: string; department?: string }) => Promise<InventoryReceiptOut[]>;
      createReceipt: (societyId: string, body: InventoryReceiptCreate) => Promise<InventoryReceiptOut>;
      approveReceipt: (societyId: string, rid: string, body?: InventoryDecisionIn) => Promise<InventoryReceiptOut>;
      rejectReceipt: (societyId: string, rid: string, body?: InventoryDecisionIn) => Promise<InventoryReceiptOut>;
    };
    // Garden & Landscaping (location structure + plant inventory registry)
    garden: {
      listLocations: (societyId: string, params?: { clusterId?: string; active?: boolean }) => Promise<GardenLocationOut[]>;
      listPlants: (societyId: string, locId: string) => Promise<GardenPlantOut[]>;
      createPlant: (societyId: string, locId: string, body: GardenPlantCreate) => Promise<GardenPlantOut>;
      editPlant: (societyId: string, plantId: string, body: GardenPlantUpdate) => Promise<GardenPlantOut>;
      deletePlant: (societyId: string, plantId: string) => Promise<void>;
      addObservation: (societyId: string, locId: string, body: { text: string }) => Promise<GardenObservation[]>;
      deleteObservation: (societyId: string, locId: string, obsId: string) => Promise<GardenObservation[]>;
    };
    // Soft Services (housekeeping) checklists
    listChecklistTemplates: (societyId: string, area?: string, kind?: string, department?: string) => Promise<ChecklistTemplateOut[]>;
    getChecklistTemplate: (societyId: string, templateId: string) => Promise<ChecklistTemplateDetail>;
    createChecklistTemplate: (societyId: string, body: ChecklistTemplateCreate) => Promise<ChecklistTemplateDetail>;
    updateChecklistTemplate: (societyId: string, templateId: string, body: ChecklistTemplateUpdate) => Promise<ChecklistTemplateOut>;
    deleteChecklistTemplate: (societyId: string, templateId: string) => Promise<void>;
    addChecklistSection: (societyId: string, templateId: string, body: ChecklistSectionCreate) => Promise<ChecklistSectionOut>;
    updateChecklistSection: (societyId: string, sectionId: string, body: ChecklistSectionUpdate) => Promise<ChecklistSectionOut>;
    deleteChecklistSection: (societyId: string, sectionId: string) => Promise<void>;
    addChecklistTask: (societyId: string, sectionId: string, body: ChecklistTaskCreate) => Promise<ChecklistTaskOut>;
    updateChecklistTask: (societyId: string, taskId: string, body: ChecklistTaskUpdate) => Promise<ChecklistTaskOut>;
    deleteChecklistTask: (societyId: string, taskId: string) => Promise<void>;
    listChecklistSubmissions: (societyId: string, params?: { templateId?: string; status?: string; clusterId?: string; subClusterId?: string; performer?: string }) => Promise<ChecklistSubmissionOut[]>;
    getChecklistSubmission: (societyId: string, submissionId: string) => Promise<ChecklistSubmissionDetail>;
    submitChecklist: (societyId: string, templateId: string, body: ChecklistSubmissionCreate) => Promise<ChecklistSubmissionDetail>;
    verifyChecklistSubmission: (societyId: string, submissionId: string, body: ChecklistVerifyIn) => Promise<ChecklistSubmissionDetail>;
    getChecklistLocations: (societyId: string) => Promise<ChecklistTowerOption[]>;
    openChecklistRound: (societyId: string, body: ChecklistRoundOpenIn) => Promise<ChecklistSubmissionDetail>;
    updateChecklistRound: (societyId: string, submissionId: string, body: ChecklistSubmissionUpdate) => Promise<ChecklistSubmissionDetail>;
    finalizeChecklistRound: (societyId: string, submissionId: string) => Promise<ChecklistSubmissionDetail>;
    getChecklistCoverage: (societyId: string, day?: string) => Promise<ChecklistCoverageOut>;
    getConsolidated: (societyId: string, day?: string) => Promise<ConsolidatedOut>;
    confirmConsolidatedFloor: (societyId: string, body: FloorConfirmIn, opts?: { clusterId?: string; day?: string }) => Promise<ConsolidatedOut>;
    verifyConsolidated: (societyId: string, opts?: { clusterId?: string; day?: string; actor?: string }) => Promise<ConsolidatedOut>;
    listJobCards: (societyId: string, params?: { status?: string; mineMembershipId?: string }) => Promise<JobCardOut[]>;
    openJobCard: (societyId: string, body: JobCardCreate) => Promise<JobCardOut>;
    closeJobCard: (societyId: string, cardId: string, body: JobCardClose) => Promise<JobCardOut>;
    getDayPlan: (societyId: string, day?: string, department?: string) => Promise<DayPlanOut>;
    upsertDayPlan: (societyId: string, body: DayPlanUpsertIn, day?: string, department?: string) => Promise<DayPlanItemOut>;
    freezeDayPlan: (societyId: string, actor?: string | null, day?: string, department?: string) => Promise<DayPlanOut>;
    unfreezeDayPlan: (societyId: string, day?: string, department?: string) => Promise<DayPlanOut>;
    listChecklistObservations: (societyId: string, params?: { status?: string; clusterId?: string; subClusterId?: string; sectionId?: string; assignedTo?: string }) => Promise<ChecklistObservationOut[]>;
    createChecklistObservation: (societyId: string, body: ChecklistObservationCreate) => Promise<ChecklistObservationOut>;
    fixChecklistObservation: (societyId: string, obsId: string, body: ChecklistObservationFixIn) => Promise<ChecklistObservationOut>;
    verifyChecklistObservation: (societyId: string, obsId: string, body: ChecklistObservationVerifyIn) => Promise<ChecklistObservationOut>;
    getChecklistObservation: (societyId: string, obsId: string) => Promise<ChecklistObservationDetail>;
    updateChecklistObservation: (societyId: string, obsId: string, body: ChecklistObservationUpdateIn) => Promise<ChecklistObservationDetail>;
    // Staff Deployments (daily sheet against a 'staff' template)
    getStaffDeployment: (societyId: string, templateId: string, day?: string, shift?: string) => Promise<StaffDeploymentOut>;
    saveStaffDeployment: (societyId: string, templateId: string, body: StaffDeploymentSaveIn, day?: string, shift?: string) => Promise<StaffDeploymentOut>;
    verifyStaffDeployment: (societyId: string, templateId: string, body?: { actor?: string | null }, day?: string, shift?: string) => Promise<StaffDeploymentOut>;
    getStaffInsights: (societyId: string, templateId: string, params?: { day?: string; windowDays?: number }) => Promise<StaffInsightsOut>;
    getStaffDeploymentsSummary: (societyId: string, day?: string) => Promise<StaffDeploySummaryOut[]>;
    getStaffDeploymentsHistory: (societyId: string, limit?: number) => Promise<StaffDeployHistoryOut[]>;
    // Service Contracts (MC-governed manpower contract per department; roster = agreed capacity)
    listServiceContracts: (societyId: string) => Promise<ServiceContractOut[]>;
    upsertServiceContract: (societyId: string, body: ServiceContractIn) => Promise<ServiceContractOut>;
    deleteServiceContract: (societyId: string, department: string) => Promise<void>;
    // Payments & Procurement — workflow config + requests
    listPaymentWorkflows: (societyId: string) => Promise<WorkflowDefinitionOut[]>;
    seedPaymentWorkflows: (societyId: string) => Promise<WorkflowDefinitionOut[]>;
    upsertPaymentWorkflow: (societyId: string, body: WorkflowDefinitionIn) => Promise<WorkflowDefinitionOut>;
    deletePaymentWorkflow: (societyId: string, code: string) => Promise<void>;
    listPaymentRequests: (societyId: string, params?: { status?: string; workflowCode?: string; department?: string }) => Promise<PaymentRequestOut[]>;
    getPaymentRequest: (societyId: string, requestId: string) => Promise<PaymentRequestOut>;
    createPaymentRequest: (societyId: string, body: PaymentRequestCreate) => Promise<PaymentRequestOut>;
    actOnPaymentRequest: (societyId: string, requestId: string, body: StageActionIn) => Promise<PaymentRequestOut>;
    // Action Tracker (Action Board)
    listActionAssignees: (societyId: string) => Promise<MemberOut[]>;
    listActionItems: (societyId: string, params?: { status?: string; ownerRole?: string; mine?: boolean; inbox?: boolean }) => Promise<ActionItemOut[]>;
    getActionItem: (societyId: string, itemId: string) => Promise<ActionItemDetail>;
    createActionItem: (societyId: string, body: ActionItemCreate) => Promise<ActionItemDetail>;
    editActionItem: (societyId: string, itemId: string, body: ActionItemEdit) => Promise<ActionItemDetail>;
    moveActionItem: (societyId: string, itemId: string, body: ActionMovePayload) => Promise<ActionItemDetail>;
    assignActionItem: (societyId: string, itemId: string, body: ActionAssignPayload) => Promise<ActionItemDetail>;
    postActionUpdate: (societyId: string, itemId: string, body: ActionUpdatePayload) => Promise<ActionItemDetail>;
    deleteActionItem: (societyId: string, itemId: string) => Promise<void>;
    // Issue Tracker (sibling Kanban of issue items)
    listIssueAssignees: (societyId: string) => Promise<MemberOut[]>;
    listIssueItems: (societyId: string, params?: { status?: string; ownerRole?: string; mine?: boolean; inbox?: boolean }) => Promise<IssueItemOut[]>;
    getIssueItem: (societyId: string, itemId: string) => Promise<IssueItemDetail>;
    createIssueItem: (societyId: string, body: IssueItemCreate) => Promise<IssueItemDetail>;
    editIssueItem: (societyId: string, itemId: string, body: IssueItemEdit) => Promise<IssueItemDetail>;
    moveIssueItem: (societyId: string, itemId: string, body: IssueMovePayload) => Promise<IssueItemDetail>;
    assignIssueItem: (societyId: string, itemId: string, body: IssueAssignPayload) => Promise<IssueItemDetail>;
    postIssueUpdate: (societyId: string, itemId: string, body: IssueUpdatePayload) => Promise<IssueItemDetail>;
    deleteIssueItem: (societyId: string, itemId: string) => Promise<void>;
    // QR/NFC floor-tag scan → role-aware landing + ground-staff clean capture
    scanResolve: (societyId: string, code: string) => Promise<ScanResolveOut>;
    floorCleanStart: (societyId: string, body: FloorCleanStartIn) => Promise<FloorCleanSessionOut>;
    floorCleanComplete: (societyId: string, sessionId: string) => Promise<FloorCleanCompleteOut>;
  };
}

export function createRwaApi(config: ApiClientConfig): RwaApi {
  const client = createApiClient(config);
  const s = (id: string) => `/admin/societies/${id}`;
  return {
    client,
    auth: {
      adminLogin: (body) => client.post<TokenResponse>('/auth/admin/login', body),
      memberLogin: (body) => client.post<TokenResponse>('/auth/member/login', body),
      changePin: (body) => client.post<void>('/auth/member/change-pin', body),
      me: () => client.get<AdminMe>('/auth/admin/me'),
      whoami: () => client.get<Me>('/auth/me'),
    },
    resolveTenant: (slug) =>
      client.get<PublicSociety>(`/public/societies/by-slug/${encodeURIComponent(slug)}`),
    admin: {
      registerSociety: (body) => client.post<SocietyRegisterResponse>('/admin/societies', body),
      listSocieties: () => client.get<SocietyResponse[]>('/admin/societies'),
      getSociety: (id) => client.get<SocietyResponse>(s(id)),
      getClusters: (societyId) => client.get<ClusterSummary[]>(`${s(societyId)}/clusters`),
      getClusterFloors: (societyId, clusterId) =>
        client.get<FloorUnits[]>(`${s(societyId)}/clusters/${clusterId}/floors`),
      getClusterBuilding: (societyId, clusterId) =>
        client.get<BuildingRef>(`${s(societyId)}/clusters/${clusterId}/building`),
      getSubClusterBuilding: (societyId, subClusterId) =>
        client.get<BuildingRef>(`${s(societyId)}/sub-clusters/${subClusterId}/building`),
      getLocation: (societyId, locationId) =>
        client.get<LocationDetail>(`${s(societyId)}/locations/${locationId}`),
      createCluster: (societyId, body) => client.post<ClusterSummary>(`${s(societyId)}/clusters`, body),
      updateCluster: (societyId, clusterId, body) =>
        client.patch<ClusterSummary>(`${s(societyId)}/clusters/${clusterId}`, body),
      deleteCluster: (societyId, clusterId) => client.del<void>(`${s(societyId)}/clusters/${clusterId}`),
      addSubCluster: (societyId, clusterId, body) =>
        client.post<SubClusterOut>(`${s(societyId)}/clusters/${clusterId}/sub-clusters`, body),
      updateSubCluster: (societyId, subClusterId, body) =>
        client.patch<SubClusterOut>(`${s(societyId)}/sub-clusters/${subClusterId}`, body),
      deleteSubCluster: (societyId, subClusterId) =>
        client.del<void>(`${s(societyId)}/sub-clusters/${subClusterId}`),
      addAmenity: (societyId, subClusterId, body) =>
        client.post<AmenityBrief>(`${s(societyId)}/sub-clusters/${subClusterId}/amenities`, body),
      updateUnit: (societyId, locationId, body) =>
        client.patch<UnitBrief>(`${s(societyId)}/units/${locationId}`, body),

      getLocationTypes: (societyId) => client.get<LocationType[]>(`${s(societyId)}/location-types`),
      getFloorCommon: (societyId, subClusterId) =>
        client.get<CommonArea>(`${s(societyId)}/floors/${subClusterId}/common`),
      updateLocation: (societyId, locationId, body) =>
        client.patch<SpaceOut>(`${s(societyId)}/locations/${locationId}`, body),
      addSpace: (societyId, subClusterId, body) =>
        client.post<SpaceOut>(`${s(societyId)}/floors/${subClusterId}/spaces`, body),
      deleteLocation: (societyId, locationId) =>
        client.del<void>(`${s(societyId)}/locations/${locationId}`),
      putLease: (societyId, locationId, lessee) =>
        client.put<{ lessee: string | null }>(`${s(societyId)}/locations/${locationId}/lease`, { lessee }),

      getAssetTypes: (societyId) => client.get<AssetType[]>(`${s(societyId)}/asset-types`),
      getLocationAssets: (societyId, locationId) =>
        client.get<Asset[]>(`${s(societyId)}/locations/${locationId}/assets`),
      addLocationAsset: (societyId, locationId, body) =>
        client.post<Asset>(`${s(societyId)}/locations/${locationId}/assets`, body),
      updateLocationAsset: (societyId, locationId, assetId, body) =>
        client.patch<Asset>(`${s(societyId)}/locations/${locationId}/assets/${assetId}`, body),
      deleteLocationAsset: (societyId, locationId, assetId) =>
        client.del<void>(`${s(societyId)}/locations/${locationId}/assets/${assetId}`),
      listAssets: (societyId, scope) => {
        const p = new URLSearchParams();
        if (scope?.q) p.set('q', scope.q);
        if (scope?.clusterId) p.set('cluster_id', scope.clusterId);
        if (scope?.subClusterId) p.set('sub_cluster_id', scope.subClusterId);
        const qs = p.toString();
        return client.get<AssetBrief[]>(`${s(societyId)}/assets${qs ? `?${qs}` : ''}`);
      },
      getAsset: (societyId, assetId) => client.get<AssetDetail>(`${s(societyId)}/assets/${assetId}`),
      updateAsset: (societyId, assetId, body) => client.patch<Asset>(`${s(societyId)}/assets/${assetId}`, body),
      moveAsset: (societyId, assetId, locationId) =>
        client.patch<Asset>(`${s(societyId)}/assets/${assetId}/move`, { location_id: locationId }),
      getSubClusterLocations: (societyId, subClusterId) =>
        client.get<LocationOption[]>(`${s(societyId)}/sub-clusters/${subClusterId}/locations`),
      getMembers: (societyId) => client.get<MemberOut[]>(`${s(societyId)}/members`),
      addMember: (societyId, body) => client.post<MemberOut>(`${s(societyId)}/members`, body),
      updateMember: (societyId, memberId, body) => client.patch<MemberOut>(`${s(societyId)}/members/${memberId}`, body),
      setMemberPin: (societyId, memberId, pin) => client.put<void>(`${s(societyId)}/members/${memberId}/pin`, { pin }),
      deleteMember: (societyId, memberId) => client.del<void>(`${s(societyId)}/members/${memberId}`),
      getRoles: (societyId) => client.get<RolesResponse>(`${s(societyId)}/roles`),
      setRolePermissions: (societyId, roleId, permissions) =>
        client.put<RoleOut>(`${s(societyId)}/roles/${roleId}/permissions`, { permissions }),
      proposeChange: (societyId, action, payload) =>
        client.post<ChangeRequestOut>(`${s(societyId)}/change-requests`, { action, payload }),
      getChangeRequests: (societyId, status) =>
        client.get<ChangeRequestOut[]>(`${s(societyId)}/change-requests${status ? `?status=${status}` : ''}`),
      approveChange: (societyId, crId) => client.post<ChangeRequestOut>(`${s(societyId)}/change-requests/${crId}/approve`),
      rejectChange: (societyId, crId, reason) => client.post<ChangeRequestOut>(`${s(societyId)}/change-requests/${crId}/reject`, { reason }),
      getAssetAttributes: (societyId, assetId) => client.get<AssetAttrOut[]>(`${s(societyId)}/assets/${assetId}/attributes`),
      addAssetAttribute: (societyId, assetId, body) => client.post<AssetAttrOut>(`${s(societyId)}/assets/${assetId}/attributes`, body),
      updateAssetAttribute: (societyId, assetId, attrId, body) => client.patch<AssetAttrOut>(`${s(societyId)}/assets/${assetId}/attributes/${attrId}`, body),
      deleteAssetAttribute: (societyId, assetId, attrId) => client.del<void>(`${s(societyId)}/assets/${assetId}/attributes/${attrId}`),
      addSchedule: (societyId, assetId, body) =>
        client.post<ScheduleOut>(`${s(societyId)}/assets/${assetId}/schedules`, body),
      deleteSchedule: (societyId, assetId, scheduleId) =>
        client.del<void>(`${s(societyId)}/assets/${assetId}/schedules/${scheduleId}`),
      listServiceEvents: (societyId, assetId) =>
        client.get<ServiceEventOut[]>(`${s(societyId)}/assets/${assetId}/service-events`),
      addServiceEvent: (societyId, assetId, body) =>
        client.post<ServiceEventOut>(`${s(societyId)}/assets/${assetId}/service-events`, body),
      listContracts: (societyId) => client.get<ContractOut[]>(`${s(societyId)}/amc-contracts`),
      createContract: (societyId, body) => client.post<ContractOut>(`${s(societyId)}/amc-contracts`, body),
      getContract: (societyId, contractId) =>
        client.get<ContractDetail>(`${s(societyId)}/amc-contracts/${contractId}`),
      updateContract: (societyId, contractId, body) =>
        client.patch<ContractOut>(`${s(societyId)}/amc-contracts/${contractId}`, body),
      deleteContract: (societyId, contractId) =>
        client.del<void>(`${s(societyId)}/amc-contracts/${contractId}`),
      addCoverage: (societyId, contractId, assetIds) =>
        client.post<ContractDetail>(`${s(societyId)}/amc-contracts/${contractId}/assets`, { asset_ids: assetIds }),
      removeCoverage: (societyId, contractId, assetId) =>
        client.del<void>(`${s(societyId)}/amc-contracts/${contractId}/assets/${assetId}`),
      listTanks: (societyId, subClusterId) =>
        client.get<TankOut[]>(`${s(societyId)}/tanks${subClusterId ? `?sub_cluster_id=${subClusterId}` : ''}`),
      getTank: (societyId, locationId) => client.get<TankDetail>(`${s(societyId)}/tanks/${locationId}`),
      createTank: (societyId, subClusterId, body) =>
        client.post<TankOut>(`${s(societyId)}/sub-clusters/${subClusterId}/tanks`, body),
      updateTank: (societyId, locationId, body) =>
        client.patch<TankOut>(`${s(societyId)}/tanks/${locationId}`, body),
      getWaterDashboard: (societyId, days) =>
        client.get<WaterDashboardOut>(`${s(societyId)}/water/dashboard${days ? `?days=${days}` : ''}`),
      waterHourlyTrend: (societyId, hours) =>
        client.get<HourlyTrendOut>(`${s(societyId)}/water/hourly-trend${hours ? `?hours=${hours}` : ''}`),
      recomputeConsumption: (societyId, date) =>
        client.post<ConsumptionDayOut[]>(`${s(societyId)}/water/consumption/recompute${date ? `?date=${date}` : ''}`, {}),
      closeWaterDay: (societyId, date) =>
        client.post<CloseDayOut>(`${s(societyId)}/water/consumption/close${date ? `?date=${date}` : ''}`, {}),
      waterMorningClose: (societyId, body) =>
        client.post<MorningCloseOut>(`${s(societyId)}/water/consumption/morning`, body),
      getWaterMorningRound: (societyId) =>
        client.get<MorningRoundOut>(`${s(societyId)}/water/consumption/morning`),
      listReadingTemplates: (societyId) => client.get<ReadingTemplateOut[]>(`${s(societyId)}/reading-templates`),
      createReadingTemplate: (societyId, body) => client.post<ReadingTemplateOut>(`${s(societyId)}/reading-templates`, body),
      getReadingTemplate: (societyId, templateId) => client.get<ReadingTemplateDetail>(`${s(societyId)}/reading-templates/${templateId}`),
      updateReadingTemplate: (societyId, templateId, body) => client.patch<ReadingTemplateOut>(`${s(societyId)}/reading-templates/${templateId}`, body),
      deleteReadingTemplate: (societyId, templateId) => client.del<void>(`${s(societyId)}/reading-templates/${templateId}`),
      addReadingItems: (societyId, templateId, items) => client.post<ReadingTemplateDetail>(`${s(societyId)}/reading-templates/${templateId}/items`, { items }),
      updateReadingItem: (societyId, itemId, body) => client.patch<ReadingItemOut>(`${s(societyId)}/reading-template-items/${itemId}`, body),
      deleteReadingItem: (societyId, itemId) => client.del<void>(`${s(societyId)}/reading-template-items/${itemId}`),
      submitReadingLog: (societyId, templateId, body) => client.post<ReadingLogDetail>(`${s(societyId)}/reading-templates/${templateId}/logs`, body),
      listReadingLogs: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.since) q.set('since', params.since);
        if (params?.from) q.set('from', params.from);
        if (params?.to) q.set('to', params.to);
        if (params?.templateId) q.set('template_id', params.templateId);
        if (params?.limit != null) q.set('limit', String(params.limit));
        const qs = q.toString();
        return client.get<ReadingLogOut[]>(`${s(societyId)}/reading-logs${qs ? `?${qs}` : ''}`);
      },
      getReadingLog: (societyId, logId) => client.get<ReadingLogDetail>(`${s(societyId)}/reading-logs/${logId}`),
      correctReading: (societyId, logId, readingId, body) =>
        client.post<ReadingOut>(`${s(societyId)}/reading-logs/${logId}/readings/${readingId}/correct`, body),
      listReadings: (societyId, params) => {
        const p = new URLSearchParams();
        if (params?.assetId) p.set('asset_id', params.assetId);
        if (params?.locationId) p.set('location_id', params.locationId);
        if (params?.metric) p.set('metric', params.metric);
        if (params?.includeSuperseded) p.set('include_superseded', 'true');
        const qs = p.toString();
        return client.get<ReadingOut[]>(`${s(societyId)}/readings${qs ? `?${qs}` : ''}`);
      },
      createReading: (societyId, body) => client.post<ReadingOut>(`${s(societyId)}/readings`, body),
      inletsToday: (societyId, date) =>
        client.get<InletTodayOut>(`${s(societyId)}/reading-inlets/today${date ? `?date=${date}` : ''}`),
      execDashboard: (societyId) => client.get<ExecDashboard>(`${s(societyId)}/exec-dashboard`),
      inletHistory: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.from) q.set('from', params.from);
        if (params?.to) q.set('to', params.to);
        if (params?.source) q.set('source', params.source);
        if (params?.includeSuperseded) q.set('include_superseded', 'true');
        const qs = q.toString();
        return client.get<ReadingOut[]>(`${s(societyId)}/reading-inlets/history${qs ? `?${qs}` : ''}`);
      },
      correctInlet: (societyId, readingId, body) =>
        client.post<ReadingOut>(`${s(societyId)}/reading-inlets/${readingId}/correct`, body),
      electricityDashboard: (societyId, date, period) => {
        const q = new URLSearchParams();
        if (date) q.set('date', date);
        if (period && period !== 'day') q.set('period', period);
        const qs = q.toString();
        return client.get<EleDashboardOut>(`${s(societyId)}/electricity/dashboard${qs ? `?${qs}` : ''}`);
      },
      glance: (societyId, period, date) =>
        client.get<GlanceOut>(`${s(societyId)}/glance?period=${period}${date ? `&date=${date}` : ''}`),
      execElectricity: (societyId, date) =>
        client.get<ElectricityCardOut>(`${s(societyId)}/exec/electricity${date ? `?date=${date}` : ''}`),
      execFire: (societyId, date) =>
        client.get<FireCardOut>(`${s(societyId)}/exec/fire${date ? `?date=${date}` : ''}`),
      execStp: (societyId, date) =>
        client.get<StpCardOut>(`${s(societyId)}/exec/stp${date ? `?date=${date}` : ''}`),
      execGas: (societyId, date) =>
        client.get<GasCardOut>(`${s(societyId)}/exec/gas${date ? `?date=${date}` : ''}`),
      ppmScope: (societyId) => client.get<PpmScopeOut>(`${s(societyId)}/ppm/scope`),
      ppmAutoClassify: (societyId) => client.post<AutoClassifyResult>(`${s(societyId)}/ppm/auto-classify`, {}),
      ppmReview: (societyId, opts) => {
        const q = new URLSearchParams();
        if (opts?.cls) q.set('cls', opts.cls);
        if (opts?.only) q.set('only', opts.only);
        if (opts?.limit) q.set('limit', String(opts.limit));
        const qs = q.toString();
        return client.get<PpmAssetRow[]>(`${s(societyId)}/ppm/review${qs ? `?${qs}` : ''}`);
      },
      setPpmClass: (societyId, assetId, ppmClass) =>
        client.patch<PpmAssetRow>(`${s(societyId)}/assets/${assetId}/ppm-class`, { ppm_class: ppmClass }),
      ppmChecklist: (societyId, ppmClass) =>
        client.get<PpmChecklistOut>(`${s(societyId)}/ppm/checklist/${ppmClass}`),
      ppmDefaultChecklist: (societyId) =>
        client.post<PpmChecklistOut>(`${s(societyId)}/ppm/default-checklist`, {}),
      liftsStatus: (societyId) => client.get<LiftsStatusOut>(`${s(societyId)}/lifts/status`),
      restoreLift: (societyId, readingId) => client.post<LiftDownEvent>(`${s(societyId)}/lifts/restore/${readingId}`, {}),
      ppmCalendar: (societyId, year) =>
        client.get<PpmCalendarOut>(`${s(societyId)}/ppm/calendar${year ? `?year=${year}` : ''}`),
      ppmDue: (societyId, year) =>
        client.get<PpmDueOut>(`${s(societyId)}/ppm/due${year ? `?year=${year}` : ''}`),
      ppmComplete: (societyId, body) =>
        client.post<PpmLogRow>(`${s(societyId)}/ppm/complete`, body),
      ppmVerify: (societyId, logId, approve, note) =>
        client.post<PpmLogRow>(`${s(societyId)}/ppm/verify/${logId}`, { approve, note: note ?? null }),
      ppmLog: (societyId, status, limit) =>
        client.get<PpmLogRow[]>(`${s(societyId)}/ppm/log${status ? `?status=${status}` : ''}${limit ? `${status ? '&' : '?'}limit=${limit}` : ''}`),
      stpDashboard: (societyId, date) =>
        client.get<StpDashboardOut>(`${s(societyId)}/stp/dashboard${date ? `?date=${date}` : ''}`),
      fireDashboard: (societyId, date) =>
        client.get<FireDashboardOut>(`${s(societyId)}/fire/dashboard${date ? `?date=${date}` : ''}`),
      gasDashboard: (societyId, date) =>
        client.get<GasDashboardOut>(`${s(societyId)}/gas/dashboard${date ? `?date=${date}` : ''}`),
      verifyTanker: (societyId, readingId, body) =>
        client.post<ReadingOut>(`${s(societyId)}/reading-inlets/${readingId}/verify`, body),
      getTankerReceipt: (societyId, readingId) =>
        client.get<TankerReceiptOut>(`${s(societyId)}/reading-inlets/${readingId}/receipt`),
      createDieselReceipt: (societyId, body) =>
        client.post<DieselReceiptCreated>(`${s(societyId)}/electricity/diesel-receipts`, body),
      getDieselReceipt: (societyId, readingId) =>
        client.get<DieselReceiptOut>(`${s(societyId)}/electricity/diesel-receipts/${readingId}/receipt`),
      exportInlets: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.from) q.set('from', params.from);
        if (params?.to) q.set('to', params.to);
        if (params?.source) q.set('source', params.source);
        const qs = q.toString();
        return client.getBlob(`${s(societyId)}/reading-inlets/export${qs ? `?${qs}` : ''}`);
      },
      addReadingSupplier: (societyId, templateId, name) =>
        client.post<ReadingTemplateOut>(`${s(societyId)}/reading-templates/${templateId}/suppliers`, { name }),
      uploadReadingPhoto: (societyId, file) => {
        const fd = new FormData();
        fd.append('file', file, 'photo.jpg');
        return client.upload<UploadResult>(`${s(societyId)}/reading-uploads`, fd);
      },
      fetchReadingPhoto: (societyId, key) =>
        client.getBlob(`${s(societyId)}/reading-uploads/${key}`),
      // Monthly Utilities Book
      utilities: {
        listPeriods: (societyId) =>
          client.get<UtilitiesPeriodSummary[]>(`${s(societyId)}/utilities/periods`),
        createPeriod: (societyId, periodMonth) =>
          client.post<UtilitiesPeriodSummary>(`${s(societyId)}/utilities/periods`, { period_month: periodMonth }),
        getPeriod: (societyId, pid) =>
          client.get<UtilitiesPeriodState>(`${s(societyId)}/utilities/periods/${pid}`),
        listMeters: (societyId) =>
          client.get<UtilitiesMeterOut[]>(`${s(societyId)}/utilities/meters`),
        uploadFile: (societyId, pid, kind, file, filename) => {
          const fd = new FormData();
          fd.append('kind', kind);
          fd.append('file', file, filename);
          return client.upload<UtilitiesUploadResult>(`${s(societyId)}/utilities/periods/${pid}/files`, fd);
        },
        reingest: (societyId, pid) =>
          client.post<Record<string, unknown>>(`${s(societyId)}/utilities/periods/${pid}/ingest`),
        putInputs: (societyId, pid, values) =>
          client.put<{ ok: boolean; inputs: Record<string, unknown> }>(`${s(societyId)}/utilities/periods/${pid}/inputs`, { values }),
        putCharges: (societyId, pid, values) =>
          client.put<{ ok: boolean }>(`${s(societyId)}/utilities/periods/${pid}/charges`, { values }),
        putReadings: (societyId, pid, group, rows) =>
          client.put<{ ok: boolean; count: number }>(`${s(societyId)}/utilities/periods/${pid}/readings`, { group, rows }),
        preview: (societyId, pid) =>
          client.get<UtilitiesPreview>(`${s(societyId)}/utilities/periods/${pid}/preview`),
        exportUrl: (societyId, pid) =>
          `${config.baseUrl}${s(societyId)}/utilities/periods/${pid}/export.xlsx`,
        exportBook: (societyId, pid) =>
          client.getBlob(`${s(societyId)}/utilities/periods/${pid}/export.xlsx`),
        finalize: (societyId, pid, note, override) =>
          client.post<{ ok: boolean; status: string; failing: string[] }>(`${s(societyId)}/utilities/periods/${pid}/finalize`, { note, override }),
      },
      // Store & Inventory
      inventory: {
        summary: (societyId, department) =>
          client.get<InventorySummaryOut>(`${s(societyId)}/inventory-summary${department ? `?department=${encodeURIComponent(department)}` : ''}`),
        insights: (societyId, params) => {
          const q = new URLSearchParams();
          if (params?.department) q.set('department', params.department);
          if (params?.window) q.set('window', String(params.window));
          const qs = q.toString();
          return client.get<InventoryInsightsOut>(`${s(societyId)}/inventory-insights${qs ? `?${qs}` : ''}`);
        },
        consumption: (societyId, month, department) => {
          const q = new URLSearchParams({ month });
          if (department) q.set('department', department);
          return client.get<InventoryConsumptionOut>(`${s(societyId)}/inventory-consumption?${q.toString()}`);
        },
        listItems: (societyId, params) => {
          const q = new URLSearchParams();
          if (params?.department) q.set('department', params.department);
          if (params?.active != null) q.set('active', String(params.active));
          if (params?.low) q.set('low', 'true');
          const qs = q.toString();
          return client.get<InventoryItemOut[]>(`${s(societyId)}/inventory-items${qs ? `?${qs}` : ''}`);
        },
        createItem: (societyId, body) =>
          client.post<InventoryItemOut>(`${s(societyId)}/inventory-items`, body),
        editItem: (societyId, itemId, body) =>
          client.patch<InventoryItemOut>(`${s(societyId)}/inventory-items/${itemId}`, body),
        adjustItem: (societyId, itemId, delta, note) => {
          const q = new URLSearchParams({ delta: String(delta) });
          if (note) q.set('note', note);
          return client.post<InventoryItemOut>(`${s(societyId)}/inventory-items/${itemId}/adjust?${q.toString()}`, {});
        },
        itemLedger: (societyId, itemId) =>
          client.get<InventoryStockTxnOut[]>(`${s(societyId)}/inventory-items/${itemId}/ledger`),
        listWithdrawals: (societyId, params) => {
          const q = new URLSearchParams();
          if (params?.status) q.set('status', params.status);
          if (params?.department) q.set('department', params.department);
          const qs = q.toString();
          return client.get<InventoryWithdrawalOut[]>(`${s(societyId)}/inventory-withdrawals${qs ? `?${qs}` : ''}`);
        },
        createWithdrawal: (societyId, body) =>
          client.post<InventoryWithdrawalOut>(`${s(societyId)}/inventory-withdrawals`, body),
        approveWithdrawal: (societyId, wid, body) =>
          client.post<InventoryWithdrawalOut>(`${s(societyId)}/inventory-withdrawals/${wid}/approve`, body ?? {}),
        rejectWithdrawal: (societyId, wid, body) =>
          client.post<InventoryWithdrawalOut>(`${s(societyId)}/inventory-withdrawals/${wid}/reject`, body ?? {}),
        listIndents: (societyId, params) => {
          const q = new URLSearchParams();
          if (params?.status) q.set('status', params.status);
          if (params?.department) q.set('department', params.department);
          const qs = q.toString();
          return client.get<InventoryIndentOut[]>(`${s(societyId)}/inventory-indents${qs ? `?${qs}` : ''}`);
        },
        createIndent: (societyId, body) =>
          client.post<InventoryIndentOut>(`${s(societyId)}/inventory-indents`, body),
        cancelIndent: (societyId, iid) =>
          client.post<InventoryIndentOut>(`${s(societyId)}/inventory-indents/${iid}/cancel`, {}),
        listReceipts: (societyId, params) => {
          const q = new URLSearchParams();
          if (params?.status) q.set('status', params.status);
          if (params?.department) q.set('department', params.department);
          const qs = q.toString();
          return client.get<InventoryReceiptOut[]>(`${s(societyId)}/inventory-receipts${qs ? `?${qs}` : ''}`);
        },
        createReceipt: (societyId, body) =>
          client.post<InventoryReceiptOut>(`${s(societyId)}/inventory-receipts`, body),
        approveReceipt: (societyId, rid, body) =>
          client.post<InventoryReceiptOut>(`${s(societyId)}/inventory-receipts/${rid}/approve`, body ?? {}),
        rejectReceipt: (societyId, rid, body) =>
          client.post<InventoryReceiptOut>(`${s(societyId)}/inventory-receipts/${rid}/reject`, body ?? {}),
      },
      garden: {
        listLocations: (societyId, params) => {
          const q = new URLSearchParams();
          if (params?.clusterId) q.set('cluster_id', params.clusterId);
          if (params?.active !== undefined) q.set('active', String(params.active));
          const qs = q.toString();
          return client.get<GardenLocationOut[]>(`${s(societyId)}/garden-locations${qs ? `?${qs}` : ''}`);
        },
        listPlants: (societyId, locId) =>
          client.get<GardenPlantOut[]>(`${s(societyId)}/garden-locations/${locId}/plants`),
        createPlant: (societyId, locId, body) =>
          client.post<GardenPlantOut>(`${s(societyId)}/garden-locations/${locId}/plants`, body),
        editPlant: (societyId, plantId, body) =>
          client.patch<GardenPlantOut>(`${s(societyId)}/garden-plants/${plantId}`, body),
        deletePlant: (societyId, plantId) =>
          client.del<void>(`${s(societyId)}/garden-plants/${plantId}`),
        addObservation: (societyId, locId, body) =>
          client.post<GardenObservation[]>(`${s(societyId)}/garden-locations/${locId}/observations`, body),
        deleteObservation: (societyId, locId, obsId) =>
          client.del<GardenObservation[]>(`${s(societyId)}/garden-locations/${locId}/observations/${obsId}`),
      },
      // Soft Services (housekeeping) checklists
      listChecklistTemplates: (societyId, area, kind, department) => {
        const q = new URLSearchParams();
        if (area) q.set('area', area);
        if (kind) q.set('kind', kind);
        if (department) q.set('department', department);
        const qs = q.toString();
        return client.get<ChecklistTemplateOut[]>(`${s(societyId)}/checklist-templates${qs ? `?${qs}` : ''}`);
      },
      getChecklistTemplate: (societyId, templateId) =>
        client.get<ChecklistTemplateDetail>(`${s(societyId)}/checklist-templates/${templateId}`),
      createChecklistTemplate: (societyId, body) =>
        client.post<ChecklistTemplateDetail>(`${s(societyId)}/checklist-templates`, body),
      updateChecklistTemplate: (societyId, templateId, body) =>
        client.patch<ChecklistTemplateOut>(`${s(societyId)}/checklist-templates/${templateId}`, body),
      deleteChecklistTemplate: (societyId, templateId) =>
        client.del<void>(`${s(societyId)}/checklist-templates/${templateId}`),
      addChecklistSection: (societyId, templateId, body) =>
        client.post<ChecklistSectionOut>(`${s(societyId)}/checklist-templates/${templateId}/sections`, body),
      updateChecklistSection: (societyId, sectionId, body) =>
        client.patch<ChecklistSectionOut>(`${s(societyId)}/checklist-sections/${sectionId}`, body),
      deleteChecklistSection: (societyId, sectionId) =>
        client.del<void>(`${s(societyId)}/checklist-sections/${sectionId}`),
      addChecklistTask: (societyId, sectionId, body) =>
        client.post<ChecklistTaskOut>(`${s(societyId)}/checklist-sections/${sectionId}/tasks`, body),
      updateChecklistTask: (societyId, taskId, body) =>
        client.patch<ChecklistTaskOut>(`${s(societyId)}/checklist-tasks/${taskId}`, body),
      deleteChecklistTask: (societyId, taskId) =>
        client.del<void>(`${s(societyId)}/checklist-tasks/${taskId}`),
      listChecklistSubmissions: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.templateId) q.set('template_id', params.templateId);
        if (params?.status) q.set('status', params.status);
        if (params?.clusterId) q.set('cluster_id', params.clusterId);
        if (params?.subClusterId) q.set('sub_cluster_id', params.subClusterId);
        if (params?.performer) q.set('performer', params.performer);
        const qs = q.toString();
        return client.get<ChecklistSubmissionOut[]>(`${s(societyId)}/checklist-submissions${qs ? `?${qs}` : ''}`);
      },
      getChecklistSubmission: (societyId, submissionId) =>
        client.get<ChecklistSubmissionDetail>(`${s(societyId)}/checklist-submissions/${submissionId}`),
      submitChecklist: (societyId, templateId, body) =>
        client.post<ChecklistSubmissionDetail>(`${s(societyId)}/checklist-templates/${templateId}/submissions`, body),
      verifyChecklistSubmission: (societyId, submissionId, body) =>
        client.post<ChecklistSubmissionDetail>(`${s(societyId)}/checklist-submissions/${submissionId}/verify`, body),
      getChecklistLocations: (societyId) =>
        client.get<ChecklistTowerOption[]>(`${s(societyId)}/checklist-locations`),
      openChecklistRound: (societyId, body) =>
        client.post<ChecklistSubmissionDetail>(`${s(societyId)}/checklist-rounds/open`, body),
      updateChecklistRound: (societyId, submissionId, body) =>
        client.patch<ChecklistSubmissionDetail>(`${s(societyId)}/checklist-submissions/${submissionId}`, body),
      finalizeChecklistRound: (societyId, submissionId) =>
        client.post<ChecklistSubmissionDetail>(`${s(societyId)}/checklist-submissions/${submissionId}/finalize`, {}),
      getChecklistCoverage: (societyId, day) =>
        client.get<ChecklistCoverageOut>(`${s(societyId)}/checklist-coverage${day ? `?day=${day}` : ''}`),
      getConsolidated: (societyId, day) =>
        client.get<ConsolidatedOut>(`${s(societyId)}/softservices/consolidated${day ? `?day=${day}` : ''}`),
      listJobCards: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.status) q.set('status', params.status);
        if (params?.mineMembershipId) q.set('mine_membership_id', params.mineMembershipId);
        const qs = q.toString();
        return client.get<JobCardOut[]>(`${s(societyId)}/mep/job-cards${qs ? `?${qs}` : ''}`);
      },
      openJobCard: (societyId, body) => client.post<JobCardOut>(`${s(societyId)}/mep/job-cards`, body),
      closeJobCard: (societyId, cardId, body) =>
        client.post<JobCardOut>(`${s(societyId)}/mep/job-cards/${cardId}/close`, body),
      getDayPlan: (societyId, day, department) => {
        const q = new URLSearchParams();
        if (day) q.set('day', day);
        if (department) q.set('department', department);
        const qs = q.toString();
        return client.get<DayPlanOut>(`${s(societyId)}/softservices/day-plan${qs ? `?${qs}` : ''}`);
      },
      upsertDayPlan: (societyId, body, day, department) => {
        const q = new URLSearchParams();
        if (day) q.set('day', day);
        if (department) q.set('department', department);
        const qs = q.toString();
        return client.put<DayPlanItemOut>(`${s(societyId)}/softservices/day-plan${qs ? `?${qs}` : ''}`, body);
      },
      freezeDayPlan: (societyId, actor, day, department) => {
        const q = new URLSearchParams();
        if (day) q.set('day', day);
        if (department) q.set('department', department);
        const qs = q.toString();
        return client.post<DayPlanOut>(`${s(societyId)}/softservices/day-plan/freeze${qs ? `?${qs}` : ''}`, { actor: actor ?? null });
      },
      unfreezeDayPlan: (societyId, day, department) => {
        const q = new URLSearchParams();
        if (day) q.set('day', day);
        if (department) q.set('department', department);
        const qs = q.toString();
        return client.post<DayPlanOut>(`${s(societyId)}/softservices/day-plan/unfreeze${qs ? `?${qs}` : ''}`, {});
      },
      confirmConsolidatedFloor: (societyId, body, opts) => {
        const q = new URLSearchParams();
        if (opts?.clusterId) q.set('cluster_id', opts.clusterId);
        if (opts?.day) q.set('day', opts.day);
        const qs = q.toString();
        return client.put<ConsolidatedOut>(`${s(societyId)}/softservices/consolidated/floor-confirm${qs ? `?${qs}` : ''}`, body);
      },
      verifyConsolidated: (societyId, opts) => {
        const q = new URLSearchParams();
        if (opts?.clusterId) q.set('cluster_id', opts.clusterId);
        if (opts?.day) q.set('day', opts.day);
        if (opts?.actor) q.set('actor', opts.actor);
        const qs = q.toString();
        return client.post<ConsolidatedOut>(`${s(societyId)}/softservices/consolidated/verify${qs ? `?${qs}` : ''}`, {});
      },
      listChecklistObservations: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.status) q.set('status', params.status);
        if (params?.clusterId) q.set('cluster_id', params.clusterId);
        if (params?.subClusterId) q.set('sub_cluster_id', params.subClusterId);
        if (params?.sectionId) q.set('section_id', params.sectionId);
        if (params?.assignedTo) q.set('assigned_to', params.assignedTo);
        const qs = q.toString();
        return client.get<ChecklistObservationOut[]>(`${s(societyId)}/checklist-observations${qs ? `?${qs}` : ''}`);
      },
      createChecklistObservation: (societyId, body) =>
        client.post<ChecklistObservationOut>(`${s(societyId)}/checklist-observations`, body),
      fixChecklistObservation: (societyId, obsId, body) =>
        client.post<ChecklistObservationOut>(`${s(societyId)}/checklist-observations/${obsId}/fix`, body),
      verifyChecklistObservation: (societyId, obsId, body) =>
        client.post<ChecklistObservationOut>(`${s(societyId)}/checklist-observations/${obsId}/verify`, body),
      getChecklistObservation: (societyId, obsId) =>
        client.get<ChecklistObservationDetail>(`${s(societyId)}/checklist-observations/${obsId}`),
      updateChecklistObservation: (societyId, obsId, body) =>
        client.post<ChecklistObservationDetail>(`${s(societyId)}/checklist-observations/${obsId}/update`, body),
      // Staff Deployments
      getStaffDeployment: (societyId, templateId, day, shift) => {
        const q = new URLSearchParams();
        if (day) q.set('day', day);
        if (shift) q.set('shift', shift);
        const qs = q.toString();
        return client.get<StaffDeploymentOut>(`${s(societyId)}/staff-deployments/${templateId}${qs ? `?${qs}` : ''}`);
      },
      saveStaffDeployment: (societyId, templateId, body, day, shift) => {
        const q = new URLSearchParams();
        if (day) q.set('day', day);
        if (shift) q.set('shift', shift);
        const qs = q.toString();
        return client.put<StaffDeploymentOut>(`${s(societyId)}/staff-deployments/${templateId}${qs ? `?${qs}` : ''}`, body);
      },
      verifyStaffDeployment: (societyId, templateId, body, day, shift) => {
        const q = new URLSearchParams();
        if (day) q.set('day', day);
        if (shift) q.set('shift', shift);
        const qs = q.toString();
        return client.post<StaffDeploymentOut>(`${s(societyId)}/staff-deployments/${templateId}/verify${qs ? `?${qs}` : ''}`, body ?? {});
      },
      getStaffInsights: (societyId, templateId, params) => {
        const q = new URLSearchParams();
        if (params?.day) q.set('day', params.day);
        if (params?.windowDays != null) q.set('window_days', String(params.windowDays));
        const qs = q.toString();
        return client.get<StaffInsightsOut>(`${s(societyId)}/staff-deployments/${templateId}/insights${qs ? `?${qs}` : ''}`);
      },
      getStaffDeploymentsSummary: (societyId, day) =>
        client.get<StaffDeploySummaryOut[]>(`${s(societyId)}/staff-deployments-summary${day ? `?day=${day}` : ''}`),
      getStaffDeploymentsHistory: (societyId, limit) =>
        client.get<StaffDeployHistoryOut[]>(`${s(societyId)}/staff-deployments-history${limit != null ? `?limit=${limit}` : ''}`),
      // Service Contracts (MC-governed manpower contract per department; roster = agreed capacity)
      listServiceContracts: (societyId) => client.get<ServiceContractOut[]>(`${s(societyId)}/service-contracts`),
      upsertServiceContract: (societyId, body) => client.put<ServiceContractOut>(`${s(societyId)}/service-contracts`, body),
      deleteServiceContract: (societyId, department) =>
        client.del<void>(`${s(societyId)}/service-contracts/${encodeURIComponent(department)}`),
      // Payments & Procurement
      listPaymentWorkflows: (societyId) => client.get<WorkflowDefinitionOut[]>(`${s(societyId)}/payment-workflows`),
      seedPaymentWorkflows: (societyId) => client.post<WorkflowDefinitionOut[]>(`${s(societyId)}/payment-workflows/seed-defaults`, {}),
      upsertPaymentWorkflow: (societyId, body) => client.put<WorkflowDefinitionOut>(`${s(societyId)}/payment-workflows`, body),
      deletePaymentWorkflow: (societyId, code) => client.del<void>(`${s(societyId)}/payment-workflows/${encodeURIComponent(code)}`),
      listPaymentRequests: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.status) q.set('status', params.status);
        if (params?.workflowCode) q.set('workflow_code', params.workflowCode);
        if (params?.department) q.set('department', params.department);
        const qs = q.toString();
        return client.get<PaymentRequestOut[]>(`${s(societyId)}/payment-requests${qs ? `?${qs}` : ''}`);
      },
      getPaymentRequest: (societyId, requestId) => client.get<PaymentRequestOut>(`${s(societyId)}/payment-requests/${requestId}`),
      createPaymentRequest: (societyId, body) => client.post<PaymentRequestOut>(`${s(societyId)}/payment-requests`, body),
      actOnPaymentRequest: (societyId, requestId, body) => client.post<PaymentRequestOut>(`${s(societyId)}/payment-requests/${requestId}/act`, body),
      // Action Tracker (Action Board)
      listActionAssignees: (societyId) => client.get<MemberOut[]>(`${s(societyId)}/action-assignees`),
      listActionItems: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.status) q.set('status', params.status);
        if (params?.ownerRole) q.set('owner_role', params.ownerRole);
        if (params?.mine) q.set('mine', 'true');
        if (params?.inbox) q.set('inbox', 'true');
        const qs = q.toString();
        return client.get<ActionItemOut[]>(`${s(societyId)}/action-items${qs ? `?${qs}` : ''}`);
      },
      getActionItem: (societyId, itemId) =>
        client.get<ActionItemDetail>(`${s(societyId)}/action-items/${itemId}`),
      createActionItem: (societyId, body) =>
        client.post<ActionItemDetail>(`${s(societyId)}/action-items`, body),
      editActionItem: (societyId, itemId, body) =>
        client.patch<ActionItemDetail>(`${s(societyId)}/action-items/${itemId}`, body),
      moveActionItem: (societyId, itemId, body) =>
        client.post<ActionItemDetail>(`${s(societyId)}/action-items/${itemId}/move`, body),
      assignActionItem: (societyId, itemId, body) =>
        client.post<ActionItemDetail>(`${s(societyId)}/action-items/${itemId}/assign`, body),
      postActionUpdate: (societyId, itemId, body) =>
        client.post<ActionItemDetail>(`${s(societyId)}/action-items/${itemId}/update`, body),
      deleteActionItem: (societyId, itemId) =>
        client.del<void>(`${s(societyId)}/action-items/${itemId}`),
      // Issue Tracker (sibling Kanban of issue items)
      listIssueAssignees: (societyId) => client.get<MemberOut[]>(`${s(societyId)}/issue-assignees`),
      listIssueItems: (societyId, params) => {
        const q = new URLSearchParams();
        if (params?.status) q.set('status', params.status);
        if (params?.ownerRole) q.set('owner_role', params.ownerRole);
        if (params?.mine) q.set('mine', 'true');
        if (params?.inbox) q.set('inbox', 'true');
        const qs = q.toString();
        return client.get<IssueItemOut[]>(`${s(societyId)}/issue-items${qs ? `?${qs}` : ''}`);
      },
      getIssueItem: (societyId, itemId) =>
        client.get<IssueItemDetail>(`${s(societyId)}/issue-items/${itemId}`),
      createIssueItem: (societyId, body) =>
        client.post<IssueItemDetail>(`${s(societyId)}/issue-items`, body),
      editIssueItem: (societyId, itemId, body) =>
        client.patch<IssueItemDetail>(`${s(societyId)}/issue-items/${itemId}`, body),
      moveIssueItem: (societyId, itemId, body) =>
        client.post<IssueItemDetail>(`${s(societyId)}/issue-items/${itemId}/move`, body),
      assignIssueItem: (societyId, itemId, body) =>
        client.post<IssueItemDetail>(`${s(societyId)}/issue-items/${itemId}/assign`, body),
      postIssueUpdate: (societyId, itemId, body) =>
        client.post<IssueItemDetail>(`${s(societyId)}/issue-items/${itemId}/update`, body),
      deleteIssueItem: (societyId, itemId) =>
        client.del<void>(`${s(societyId)}/issue-items/${itemId}`),
      scanResolve: (societyId, code) =>
        client.get<ScanResolveOut>(`${s(societyId)}/scan/resolve?code=${encodeURIComponent(code)}`),
      floorCleanStart: (societyId, body) =>
        client.post<FloorCleanSessionOut>(`${s(societyId)}/floor-clean/start`, body),
      floorCleanComplete: (societyId, sessionId) =>
        client.post<FloorCleanCompleteOut>(`${s(societyId)}/floor-clean/${sessionId}/complete`, {}),
    },
  };
}
