"""SQLAlchemy models. Import all here so Alembic's target_metadata sees them."""

from app.models.access import ChangeRequest, Role, RolePermission
from app.models.action_tracker import ActionItem, ActionItemEvent
from app.models.assets import Asset, AssetAttribute, AssetType
from app.models.garden import GardenLocation, GardenPlant
from app.models.issue_tracker import IssueItem, IssueItemEvent
from app.models.inventory import (
    InventoryIndent,
    InventoryIndentLine,
    InventoryItem,
    InventoryReceipt,
    InventoryReceiptLine,
    InventoryStockTxn,
    InventoryWithdrawal,
    InventoryWithdrawalLine,
)
from app.models.finance import PaymentRequest, PaymentRequestEvent, WorkflowDefinition, WorkflowStage
from app.models.jobcards import JobCard
from app.models.leases import Lease
from app.models.lorawan import LorawanPacket
from app.models.maintenance import AmcContract, AmcCoverage, ServiceEvent, ServiceSchedule
from app.models.ppm import PpmServiceLog
from app.models.readings import Reading, ReadingLog, ReadingTemplate, ReadingTemplateItem
from app.models.softservices import (
    ChecklistConsolidation,
    ChecklistDayPlan,
    ChecklistDayPlanLock,
    ChecklistEntry,
    ChecklistObservation,
    ChecklistObservationEvent,
    ChecklistSection,
    ChecklistSubmission,
    ChecklistTask,
    ChecklistTemplate,
    FloorCleanSession,
    ServiceContract,
    StaffDeployment,
    StaffDeploymentLine,
)
from app.models.water import TankDetail, WaterConsumptionDaily, WaterConsumptionRollup
from app.models.locations import Location, LocationType, UnitDetail
from app.models.platform import PlatformAdmin
from app.models.spatial import (
    Cluster,
    FloorTemplate,
    FloorTemplateUnit,
    SubCluster,
    UnitOverride,
)
from app.models.tenancy import Membership, Person, Society
from app.models.utilities import (
    UtilitiesComputed,
    UtilitiesFlatResult,
    UtilitiesManualReading,
    UtilitiesMeter,
    UtilitiesPeriod,
    UtilitiesSourceFile,
)

__all__ = [
    "Society",
    "Person",
    "Membership",
    "Role",
    "RolePermission",
    "ChangeRequest",
    "PlatformAdmin",
    "Cluster",
    "SubCluster",
    "FloorTemplate",
    "FloorTemplateUnit",
    "UnitOverride",
    "LocationType",
    "Location",
    "UnitDetail",
    "AssetType",
    "Asset",
    "AssetAttribute",
    "JobCard",
    "Lease",
    "AmcContract",
    "AmcCoverage",
    "ServiceSchedule",
    "ServiceEvent",
    "TankDetail",
    "WaterConsumptionDaily",
    "WaterConsumptionRollup",
    "ReadingTemplate",
    "ReadingTemplateItem",
    "ReadingLog",
    "Reading",
    "ChecklistTemplate",
    "ChecklistDayPlan",
    "ChecklistDayPlanLock",
    "ChecklistSection",
    "ChecklistTask",
    "ChecklistSubmission",
    "ChecklistEntry",
    "ChecklistObservation",
    "ChecklistObservationEvent",
    "StaffDeployment",
    "StaffDeploymentLine",
    "ChecklistConsolidation",
    "FloorCleanSession",
    "ServiceContract",
    "WorkflowDefinition",
    "WorkflowStage",
    "PaymentRequest",
    "PaymentRequestEvent",
    "ActionItem",
    "ActionItemEvent",
    "IssueItem",
    "IssueItemEvent",
    "GardenLocation",
    "GardenPlant",
    "InventoryItem",
    "InventoryStockTxn",
    "InventoryWithdrawal",
    "InventoryWithdrawalLine",
    "InventoryIndent",
    "InventoryIndentLine",
    "InventoryReceipt",
    "InventoryReceiptLine",
    "LorawanPacket",
    "PpmServiceLog",
    "UtilitiesPeriod",
    "UtilitiesMeter",
    "UtilitiesSourceFile",
    "UtilitiesFlatResult",
    "UtilitiesManualReading",
    "UtilitiesComputed",
]
