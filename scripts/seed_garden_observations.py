"""Seed INITIAL per-bed Observations for Lansum Etania garden beds.

Writes field-note observations onto each GardenLocation.attrs["observations"] so they
show on the bed page. Idempotent: an observation whose text already exists on a bed is
skipped (safe to re-run). These are the INITIAL baseline survey; the Horticulture team
maintains them going forward via the bed page (add/edit/delete).

    docker compose -f rwa.compose.yml exec -T rwa-api python -  < scripts/seed_garden_observations.py

Notes are a horticultural read of the survey photos (not a ground inspection) except where
on-site stress was clearly visible (D-S, D-W).
"""
from datetime import date
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm.attributes import flag_modified

from app.db.session import admin_session
from app.models import GardenLocation, Society

SOCIETY = "Lansum Etania"
BY = "Initial survey"
AT = date.today().isoformat()

# code -> list of observation texts
OBS: dict[str, list[str]] = {
    "E-N": [
        "Well-layered structure: Philodendron/Heliconia understorey → Ruffled Fan Palm → Fern Tree + Red-tip Syzygium canopy. Good foliage contrast.",
        "Drip is only PARTIAL (~30 ft of the run) — extend to full coverage to avoid dry patches at the far end.",
        "Dense canopy (Fern Tree ×10 + Syzygium ×5) for a north bed — monitor that enough light reaches the Philodendron/Heliconia understorey.",
    ],
    "E-W": [
        "Clean 3-step colour gradient (Alternanthera red → Golden Duranta → Heliconia). Simple and tidy.",
        "Narrow palette — only 3 shrub species across 60 ft; consider a flowering mid-layer for seasonal colour.",
        "Lawn is ~3,196 sq ft — the largest maintenance item here; keep mowing/edging on schedule.",
    ],
    "E-S": [
        "Richest, best-balanced E-block bed — 8 species, good flower + foliage mix (Tecoma yellow, Red Ginger, Cordyline Red Star accent).",
        "Fern Tree runs ~200 ft as a screen — ensure even spacing and uniform health along the whole length.",
    ],
    "E-E": [
        "Flagship bed — excellent diversity (16 varieties, 5 layers incl. Giant Taro backdrop + a Betel-vine climber). Benchmark for the estate.",
        "Heavy on big-leaf tropicals (Giant Taro ×17, Foxtail Palm ×6) — high leaf-litter/trimming load; schedule regular clearing.",
        "Strong flowering spread (Pentas, Kopsia, Firebush, Red Ginger, Heliconia) = good pollinator value.",
    ],
    "D-E": [
        "Decent flowering palette (Variegated Hibiscus, red Bougainvillea, Mussaenda, Cassia) with Areca Palm ×7 for height/screen.",
        "4 of 7 species still provisional (Mussaenda, pinnate tree, Cassia/Senna, speckled-leaf shrub) — confirm IDs on site.",
        "Front relies almost entirely on Variegated Hibiscus (66 ft) — one dominant front species; a little monotonous.",
    ],
    "D-S": [
        "Crinum Lily OVERLOAD: 4 stretches (~240 ft) spread across BOTH Step 2 and Step 4 — reads as a monotonous back wall; break up with more variety.",
        "Muddled step logic — the same species (Crinum, Lady Palm) sits at two different steps; the front-to-back tiering is not clean.",
        "Stress signs: leaf-tip browning on Crinum/Lady Palm and leggy, scorched red-flush planter trees — check drip volume/drainage and trim spent leaves.",
        "Good flowering accents up front (Jatropha, Chenille/Acalypha, Hibiscus, Spider Lily).",
    ],
    "D-W": [
        "Good structural variety — Red Button Ginger, Jatropha, Heliconia, Red Powderpuff with a Macarthur Palm ×8 + King Palm ×5 backdrop.",
        "8 provisional IDs and some leggy/yellowing foliage (the 'Mussaenda' whose leaves yellow with age) — confirm species and check plant health.",
        "Two planter-box trees looked stressed/leggy — keep an eye on them.",
    ],
    "C-N": [
        "Repetitive palette — ~4 distinct species, each repeated in two stretches/clusters; visually consistent but low diversity.",
        "Strong colour contrast (cream variegated foliage vs near-black Purple False Eranthemum) — clear design intent.",
        "Consider interplanting a flowering species for seasonal colour.",
    ],
    "D-N": [
        "Mixed, informal palette (bamboo + grasses + Canna + Syzygium) — a bit miscellaneous and less layered than the other beds.",
        "The Step 1 broadleaf grass looked weedy/dried — verify it's an intended ornamental, not an encroaching weed.",
        "Good colour pops (Variegated Canna 'Bengal Tiger', Red Lipstick new growth); Crinum present — watch for the same yellowing/litter seen in D-S.",
    ],
}


def main() -> None:
    added = skipped = beds = 0
    with admin_session() as db:
        soc = db.execute(select(Society).where(func.lower(Society.name) == SOCIETY.lower())).scalar_one_or_none()
        if soc is None:
            print(f"  skip: no society {SOCIETY!r}"); return
        sid = soc.id

        for code, texts in OBS.items():
            gl = db.execute(select(GardenLocation).where(
                GardenLocation.society_id == sid, GardenLocation.code == code)).scalar_one_or_none()
            if gl is None:
                print(f"  !! garden location {code!r} NOT FOUND — skipping"); continue
            beds += 1
            attrs = dict(gl.attrs or {})
            obs = list(attrs.get("observations", []))
            have = {o.get("text") for o in obs}
            bc = 0
            for t in texts:
                if t in have:
                    skipped += 1; continue
                obs.append({"id": uuid4().hex, "text": t, "by": BY, "at": AT})
                added += 1; bc += 1
            attrs["observations"] = obs
            gl.attrs = attrs
            flag_modified(gl, "attrs")
            print(f"  {code}: observations +{bc} (now {len(obs)})")

    print(f"done. beds {beds} | observations +{added} | already-had {skipped}")


if __name__ == "__main__":
    main()
