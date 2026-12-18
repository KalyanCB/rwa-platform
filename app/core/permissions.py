"""The permission catalog (fixed in code) + default role grants (docs/05 §4)."""

# (resource_code, label, [actions])
RESOURCES: list[tuple[str, str, list[str]]] = [
    ("clusters", "Clusters & sub-clusters", ["view", "create", "edit", "delete"]),
    ("assets", "Assets", ["view", "create", "edit", "delete", "move"]),
    ("members", "Members", ["view", "create", "edit", "delete"]),
    ("amc", "AMC contracts", ["view", "create", "edit", "delete"]),
    ("readings", "Readings", ["view", "submit", "manage"]),
    ("water", "Water / tanks", ["view", "edit"]),
    ("access", "Role access", ["view", "manage"]),
]

ALL_PERMISSIONS: list[str] = [f"{code}:{a}" for code, _, actions in RESOURCES for a in actions]
PERMISSION_SET: set[str] = set(ALL_PERMISSIONS)

# Sensible starting grants — the MC tunes these on the Role Access screen.
DEFAULT_MANAGEMENT: list[str] = [f"{code}:view" for code, _, _ in RESOURCES if code != "access"] + ["readings:submit"]
DEFAULT_STAFF: list[str] = ["assets:view", "readings:view", "readings:submit"]

COMMITTEE_ROLES = ["President", "Vice President", "Secretary", "Joint Secretary", "Treasurer", "Joint Treasurer", "MC Member"]
MANAGEMENT_ROLES = ["CRM", "FM", "AFM", "Security Officer", "ASO", "Clubhouse Executive", "HelpDesk Executive", "Accountant", "Project Supervisor"]
STAFF_ROLES = ["Housekeeping", "HK Supervisor", "Security", "Garden", "MEP", "MEP Supervisor", "Plumber", "Electrician", "STP Operator", "Gas Operator", "Fire Operator"]
