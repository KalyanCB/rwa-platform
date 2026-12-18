"""A good-but-simple generic PM checklist, authored through the checklist form-builder engine.

The FM's per-doc checklists are often not asset-relevant, so PPM ships one sensible generic
Preventive-Maintenance checklist that applies to any electro-mechanical equipment class. It is
created as a real ChecklistTemplate (sections + tasks), so FM can edit it or clone a
class-specific variant later in the form builder.
"""
from __future__ import annotations

# attrs marker so we can find/relink the PPM default template.
PPM_GROUP = "ppm"
DEFAULT_MARKER = "ppm_default"

# One good, simple PM checklist — grouped the way the form builder expects (section → tasks).
GENERIC_PM = {
    "name": "Equipment PM — General",
    "cadence": "quarterly",
    "sections": [
        {
            "name": "Safety",
            "tasks": [
                "Isolate supply and apply Lock-Out/Tag-Out (LOTO)",
                "Wear required PPE (insulated gloves, safety shoes, goggles)",
                "Confirm no supply at equipment input terminals",
            ],
        },
        {
            "name": "Performance",
            "tasks": [
                "Visual inspection — damage, corrosion, loose or missing parts",
                "Clean the equipment and its surrounding area",
                "Check and tighten electrical connections and terminals",
                "Check for overheating, unusual noise or vibration",
                "Lubricate moving parts (where applicable)",
                "Function test — operate and verify normal running",
                "Record key readings (voltage / current / pressure / temperature as applicable)",
            ],
        },
        {
            "name": "Completion",
            "tasks": [
                "Restore supply and remove LOTO",
                "Update the PM logbook and note any defects for a work order",
            ],
        },
    ],
}
