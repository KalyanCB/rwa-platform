"""Garden inventory loader for Lansum Etania — idempotent UPSERT of the whole
plant/drip/fixture dataset. Safe to re-run any time; updates qty/length, never
duplicates. Append beds to DATA as they are surveyed, then run:

    docker compose -f rwa.compose.yml exec -T rwa-api python -  < scripts/seed_garden_inventory.py

Conventions: Step 1 = Front(low), Step 2 = Mid(medium), Step 3 = Back(tall), planter_box.
Lengths in FEET (stored in length_m column). Fixtures (lights/benches) become Assets
under <Block> Podium – Landscape (a locations row on the bed's cluster + podium sub-cluster).
"""
from decimal import Decimal

from sqlalchemy import func, select

from app.db.session import admin_session
from app.models import (
    Asset, AssetType, GardenLocation, GardenPlant, Location, LocationType, Society,
)

SOCIETY = "Lansum Etania"

# ── DATASET ──────────────────────────────────────────────────────────────────────
# Each bed: garden_location code -> plants / drip / assets.
#   plant row = (layer, category, common_name, botanical_name, qty, length_ft, note)
#     layer: "low"=Step1(front) · "medium"=Step2(mid) · "tall"=Step3(back) · "planter_box"
#     qty 0 + length  => run-length plant;  qty N  => counted (trees)
#   asset = (asset_name, asset_type_code, qty)  -> placed at the bed's podium landscape location
BEDS = [
    {
        "loc": "E-N",
        "drip": {"status": "partial", "coverage_ft": 30},
        "plants": [
            ("low",         "ground cover", "Philodendron Burle Marx", "Philodendron 'Burle Marx'",               0, 50, None),
            ("medium",      "flowering",    "Golden Torch Heliconia",  "Heliconia psittacorum 'Golden Torch'",    0, 50, None),
            ("medium",      "tree",         "Ruffled Fan Palm",        "Licuala grandis",                         0, 10, None),
            ("tall",        "tree",         "Fern Tree",               "Filicium decipiens",                      10, 30, None),
            ("tall",        "tree",         "Syzygium (Red-tip)",      "Syzygium campanulatum (syn. myrtifolium)", 5, 30, None),
            ("planter_box", "tree",         "Weeping Bottlebrush",     "Callistemon viminalis",                    1, None, "planter box"),
            ("planter_box", "grass",        "Variegated Lily Turf",    "Ophiopogon jaburan 'Variegatus'",          0, None, "fills planter box"),
        ],
        "assets": [
            ("Bollard Light (pathway)", "electrical", 7),
        ],
    },
    {
        "loc": "E-W",
        "drip": {"status": "full"},
        "plants": [
            ("low",    "shrub",     "Joseph's Coat (Alternanthera)", "Alternanthera sp.",            0, 60, None),
            ("medium", "shrub",     "Golden Duranta",                "Duranta erecta 'Gold Mound'",  0, 60, None),
            ("tall",   "flowering", "Heliconia (large-leaf)",        "Heliconia sp.",                0, 60, None),
            ("low",    "grass",     "Lawn",                          "Cynodon dactylon",          3196, 47, "W 68 ft · 3,196 sq ft"),
        ],
    },
    {
        "loc": "E-S",
        "drip": {"status": "full"},
        "remove": ["Screen tree (pinnate) — to confirm"],  # renamed -> Fern Tree; safe to drop later
        "plants": [
            ("low", "shrub", "Yellow Bells (Tecoma)", "Tecoma stans",                 0, 150, None),
            ("low", "shrub", "Cordyline (Red Star)",  "Cordyline australis 'Red Star'", 0, 22, None),
            ("low",    "grass",     "Lilyturf (green Mondo)",   "Ophiopogon jaburan",            0, 10, None),
            ("medium", "flowering", "Variegated Shell Ginger",  "Alpinia zerumbet 'Variegata'",  0, 20, None),
            ("medium", "tree",      "Fern Tree",                "Filicium decipiens",            0, 200, None),
            ("tall",   "tree",      "Lady Palm",                "Rhapis excelsa",                0, 20, None),
            ("tall",   "flowering", "Red Ginger",               "Alpinia purpurata",             0, 30, None),
            ("low",    "grass",     "Lawn",                     "Cynodon dactylon",           2000, 200, "W 10 ft · 2,000 sq ft"),
        ],
    },
    {
        "loc": "E-E",
        "remove": ["Lawn", "Narrow-leaf shrub (red flush) — to confirm"],  # lawn split + shrub rename
        "plants": [
            ("low",    "ground cover", "Wandering Jew (Tradescantia)", "Tradescantia zebrina", 0, 74, None),
            ("medium", "shrub",        "Fukien Tea (umbrella topiary)", "Carmona retusa",       4, None, "umbrella topiary ×4"),
            ("medium", "flowering",    "Pentas (pink)",                 "Pentas lanceolata",    0, 17, None),
            ("medium", "flowering",    "Parrot Heliconia (orange)",     "Heliconia psittacorum", 0, 25, None),
            ("tall",   "flowering",    "Pink Kopsia (Shrub Vinca)",     "Kopsia fruticosa",     0, 40, None),
            ("tall",   "flowering",    "Heliconia (orange, broad-leaf)", "Heliconia sp.",       0, 15, None),
            ("rear",   "flowering",    "Red Ginger",                    "Alpinia purpurata",    0, 17, None),
            ("rear",   "tree",         "Weeping Bottlebrush",           "Callistemon viminalis", 2, None, "red flowers; same as E-N"),
            ("rear",   "shrub",        "Narrow-leaf red-flush shrub",   "",                     15, None, None),
            ("rear",   "tree",         "Foxtail Palm",                  "Wodyetia bifurcata",    6, None, None),
            ("step5",  "other",        "Giant Taro (Elephant Ear)",     "Alocasia macrorrhizos", 17, None, None),
            ("low",    "ground cover", "Arrowhead Plant (Syngonium)",   "Syngonium podophyllum", 0, 70, None),
            ("climber", "climber",     "Creeper 1 (Betel Vine)",        "Piper betle",           1, None, "climbing palm trunk"),
            ("medium", "flowering",    "Firebush",                      "Hamelia patens",        0, 85, None),
            ("low",    "grass",        "Lawn (15×15 ft)",               "Cynodon dactylon",    225, 15, "15 × 15 ft · 225 sq ft"),
            ("low",    "grass",        "Lawn (150×15 ft)",              "Cynodon dactylon",   2250, 150, "150 × 15 ft · 2,250 sq ft"),
        ],
    },
    {
        "loc": "D-E",
        "plants": [
            ("low",    "shrub",     "Variegated Hibiscus", "Hibiscus rosa-sinensis 'Variegata'", 0, 66, None),
            ("low",    "flowering", "Bougainvillea (red)", "Bougainvillea glabra",               0, 16, None),
            ("medium", "flowering", "Mussaenda — to confirm", "Mussaenda sp.",                   9, 25, None),
            ("tall",   "tree",      "Tree (pinnate-leaved) — to confirm", "",                     1, None, None),
            ("medium", "shrub",     "Cassia/Senna shrub — to confirm", "Senna sp.",               0, 36, None),
            ("medium", "shrub",     "Speckled-leaf shrub (red flower) — to confirm", "",         0, 25, None),
            ("tall",   "tree",      "Areca Palm (Golden Cane)", "Dypsis lutescens",              7, 20, None),
        ],
    },
    {
        "loc": "D-S",
        "plants": [
            ("planter_box", "tree",         "Clusia (Autograph Tree)",                 "Clusia rosea", 1, None, "planter box 1"),
            ("low",         "ground cover", "Strappy border plant (purple) — to confirm", "",         0, 69,   None),
            ("planter_box", "tree",         "Red-flush tree (Ashoka/Mesua?) — to confirm", "",        1, None, "planter box 2"),
            ("planter_box", "ground cover", "Spider Lily (planter box 1 cover) — to confirm", "Hymenocallis littoralis", 0, None, "cover for planter box 1"),
            ("medium",      "flowering",    "Crinum Lily",              "Crinum asiaticum",       0, 67, None),
            ("medium",      "flowering",    "Chenille Plant (Acalypha)", "Acalypha hispida",      0, 5,  None),
            ("tall",        "shrub",        "Variegated serrated-leaf shrub (Mulberry?) — to confirm", "", 0, 70, None),
            ("rear",        "flowering",    "Jatropha (Peregrina)",     "Jatropha integerrima",   0, 65, None),
            ("rear",        "tree",         "Lady Palm",                "Rhapis excelsa",         0, 20, None),
            ("rear",        "flowering",    "Crinum Lily (rear)",       "Crinum asiaticum",       0, 70, None),
            ("low",         "ground cover", "Variegated Spider Plant / Pandanus — to confirm", "", 0, 10, None),
            ("low",         "ground cover", "Strappy border plant (purple) #2 — to confirm", "", 0, 35, "second stretch"),
            ("planter_box", "tree",         "Red-flush tree (planter box 3 & 4) — to confirm", "", 2, None, "planter box 3 & 4"),
            ("medium",      "flowering",    "Crinum Lily (stretch 2)",  "Crinum asiaticum",       0, 42, "second stretch"),
            ("tall",        "shrub",        "Variegated Hibiscus",      "Hibiscus rosa-sinensis 'Variegata'", 0, 60, None),
            ("rear",        "flowering",    "Crinum Lily (rear stretch 2)", "Crinum asiaticum",   0, 60, None),
            ("tall",        "tree",         "Ruffled Fan Palm",         "Licuala grandis",        4, None, None),
            ("rear",        "tree",         "Lady Palm (stretch 2)",    "Rhapis excelsa",         0, 15, None),
            (None,          "grass",        "Lawn",                     "",                       0, 120, "120 ft × 8 ft (~960 sq ft)"),
        ],
    },
    {
        "loc": "C-N",
        "plants": [
            ("low",    "ground cover", "Variegated groundcover (Swedish Ivy?) — to confirm", "", 0, 60, None),
            ("medium", "shrub",        "Purple False Eranthemum (black foliage)", "Pseuderanthemum atropurpureum", 0, 60, None),
            ("tall",   "shrub",        "Variegated Weeping Fig",   "Ficus benjamina 'Variegata'", 0, 57, None),
            ("rear",   "shrub",        "Cigar Calathea — to confirm", "Calathea lutea",          0, 10, None),
            ("rear",   "tree",         "Ruffled Fan Palm",         "Licuala grandis",        7, None, None),
            ("low",    "ground cover", "Variegated groundcover (Swedish Ivy?) #2 — to confirm", "", 0, 55, "second stretch"),
            ("medium", "shrub",        "Purple False Eranthemum (black foliage) #2", "Pseuderanthemum atropurpureum", 0, 55, "second stretch"),
            ("tall",   "shrub",        "Variegated Weeping Fig #2", "Ficus benjamina 'Variegata'", 0, 55, "second stretch"),
            ("rear",   "tree",         "Ruffled Fan Palm #2",      "Licuala grandis",        6, None, "second cluster"),
            (None,     "grass",        "Lawn",                     "",                       0, 120, "120 ft × 8 ft (~960 sq ft)"),
        ],
    },
    {
        "loc": "C-W",
        "plants": [
            ("low", "grass",     "Variegated Lily Turf",          "Ophiopogon jaburan 'Variegatus'", 0, 93, None),
            ("low",    "flowering", "Pink Ruellia (Mexican Petunia)", "Ruellia simplex",                0, 5, "pink tubular flowers, narrow leaves"),
            ("medium", "shrub",     "Golden Pseuderanthemum (Yellow-vein Eranthemum)", "Pseuderanthemum reticulatum", 0, 75, "gold-variegated foliage, white-pink throated flowers"),
            ("tall",   "foliage",   "Cigar Calathea",                "Calathea lutea",                  0, 55, "tall upright banana-like paddle leaves"),
            ("rear",   "tree",      "Umbrella Tree (Schefflera)",    "Schefflera actinophylla",        10, None, "glossy umbrella-whorl compound leaves"),
            ("rear",   "shrub",     "Syzygium (Red-tip)",            "Syzygium campanulatum",           0, 15, "red new-growth flush hedge"),
            (None,     "grass",     "Lawn",                          "",                                0, 95, "95 ft × 8 ft (~760 sq ft)"),
        ],
    },
    {
        "loc": "C-S",
        "plants": [
            ("low", "grass",     "Variegated Lily Turf", "Ophiopogon jaburan 'Variegatus'", 0, 117, "broad cream-variegated strap leaves"),
            ("low",    "flowering", "Crinum Lily",          "Crinum asiaticum",                0, 6, "broad green strap-leaf clump"),
            ("medium", "shrub",     "Clipped green hedge (Ficus/Carmona?) — to confirm", "", 0, 140, "small glossy oval leaves, formal clipped border hedge"),
            ("tall",   "shrub",     "Dwarf Umbrella Plant (Schefflera arboricola)", "Schefflera arboricola", 0, 10, "whorled palmate leaflets, dense shrub"),
            ("tall",   "shrub",     "Syzygium (Red-tip)",   "Syzygium campanulatum",           0, 50, "red new-growth flush hedge"),
            ("rear",   "tree",      "Fiddle-leaf Fig",      "Ficus lyrata",                   20, None, "large violin-shaped leaves"),
            ("rear",   "shrub",     "Dwarf Umbrella Plant (Schefflera arboricola) #2", "Schefflera arboricola", 0, 10, "second cluster"),
        ],
    },
    {
        "loc": "B-N",
        "plants": [
            ("low",    "grass",     "Variegated Lily Turf", "Ophiopogon jaburan 'Variegatus'", 0, 120, "broad cream-variegated strap leaves"),
            ("medium", "flowering", "Canna Lily (orange)",  "Canna indica",                    0, 120, "orange flowers, blue-green paddle leaves"),
            ("tall",   "shrub",     "Leggy shrub w/ yellow bracts (Bougainvillea/Mussaenda?) — to confirm", "", 0, 40, "leggy woody stems, broad ovate leaves, pale-yellow flowers/bracts"),
            ("tall",   "flowering", "Red Ginger",           "Alpinia purpurata",               0, 75, "red cone bracts, upright ginger stalks"),
            ("rear",   "tree",      "Pongamia (Indian Beech) — to confirm", "Pongamia pinnata", 1, None, "mature canopy shade tree, glossy pinnate leaves, smooth pale bark"),
            ("rear",   "tree",      "Indian Almond (Terminalia catappa) — to confirm", "Terminalia catappa", 1, None, "large rounded obovate leaves, tiered branching, leaves turn yellow/orange"),
            ("low",    "tree",      "Macarthur Palm",       "Ptychosperma macarthurii",       10, None, "Step 1 cluster, pinnate-frond clustering palm"),
            ("rear",   "shrub",     "Dark purple-foliage shrub (Pseuderanthemum/Excoecaria?) — to confirm", "", 0, 35, "tall leggy stems, dark purple-green elongate leaves"),
            ("rear",   "foliage",   "Cigar Calathea",       "Calathea lutea",                  0, 15, "upright banana-like paddle leaves, brown cigar spike"),
        ],
    },
    {
        "loc": "B-W",
        "plants": [
            ("low", "flowering",    "Crinum Lily",                   "Crinum asiaticum",     0, 68, "broad green strap-leaf clump"),
            ("low", "ground cover", "Purple Heart (Tradescantia pallida)", "Tradescantia pallida", 0, 55, "solid-purple lance leaves, trailing"),
            ("medium", "flowering", "Ixora (pink)",                  "Ixora coccinea",       0, 30, "flat-topped pink-red flower clusters, glossy leaves"),
            ("medium", "foliage",   "Giant Taro (Elephant Ear)",     "Alocasia macrorrhizos", 0, 15, "large upright arrowhead leaves"),
            ("rear",   "tree",      "Pongamia (Indian Beech) — to confirm", "Pongamia pinnata", 1, None, "tall tree, drooping pinnate compound leaves, dense canopy"),
            ("medium", "flowering", "Spiral Ginger (Costus) — to confirm", "Costus speciosus", 0, 50, "tall cane stems, red-brown pinecone bracts, red flowers"),
            ("medium", "foliage",   "Tree Philodendron (Selloum)",   "Philodendron bipinnatifidum", 0, 15, "large deeply-lobed leaves"),
            ("medium", "grass",     "Umbrella Papyrus (Cyperus)",    "Cyperus alternifolius", 0, 10, "umbrella-spoke whorls of narrow bracts"),
            ("tall",   "tree",      "Macarthur Palm",                "Ptychosperma macarthurii", 10, None, "clustering ringed-stem palm, pinnate fronds"),
            ("tall",   "shrub",     "Syzygium (Red-tip)",            "Syzygium campanulatum", 0, 20, "red new-growth flush hedge"),
            ("rear",   "tree",      "Small tree w/ long slender pods (Bignoniaceae?) — to confirm", "", 1, None, "ovate leaves, smooth pale trunk, long pencil-like hanging pods"),
            ("low",    "shrub",     "Cordyline (Red Star)",          "Cordyline australis 'Red Star'", 0, 5, "narrow bronze-red sword leaves"),
            ("rear",   "flowering", "Variegated Canna Lily (Bengal Tiger)", "Canna 'Pretoria'", 0, 25, "yellow-striped leaves, red flower buds"),
            ("rear",   "tree",      "Lady Palm",                     "Rhapis excelsa",       0, 10, "fan-shaped segmented fronds"),
            (None,     "grass",     "Lawn",                          "",                     0, 145, "145 ft × 15 ft (~2,175 sq ft)"),
        ],
    },
    {
        "loc": "B-S",
        "plants": [
            ("low", "ground cover", "Wandering Jew (Tradescantia zebrina)", "Tradescantia zebrina", 0, 15, "silvery-green leaves, purple stripes + undersides, trailing"),
            ("low", "flowering", "Shrimp Plant / Red Justicia (Justicia sp.) — to confirm", "Justicia", 0, 80, "orange-red tubular flowers from reddish bract-spikes"),
            ("medium", "foliage", "Variegated Dwarf Umbrella Plant", "Schefflera arboricola 'Variegata'", 0, 80, "green-yellow variegated palmate leaflets"),
            ("tall", "foliage", "Tree Philodendron (Selloum)", "Philodendron bipinnatifidum", 0, 75, "large deeply-lobed leaves"),
            ("tall", "shrub", "Dwarf Umbrella Plant (Schefflera arboricola)", "Schefflera arboricola", 0, 25, "plain-green umbrella hedge"),
            ("tall", "tree", "Coconut Palm (Cocos nucifera) — to confirm", "Cocos nucifera", 2, None, "single grey ringed trunk, brown fibrous crown, arching feather fronds"),
            ("rear", "foliage", "Tree Philodendron (Selloum) #2", "Philodendron bipinnatifidum", 0, 20, "rear stand, large deeply-lobed leaves"),
            ("rear", "shrub", "China Doll (Radermachera sinica) — to confirm", "Radermachera sinica", 0, 40, "tall screen, glossy bipinnate dark-green leaves"),
        ],
    },
    {
        "loc": "B-E",
        "plants": [
            ("low", "flowering", "Agapanthus (African Lily) — to confirm", "Agapanthus africanus", 0, 75, "broad arching strap leaves in a border clump"),
            ("low", "flowering", "Agapanthus (African Lily) — to confirm (stretch 2)", "Agapanthus africanus", 0, 10, "broad arching strap leaves, second stretch"),
            ("tall", "tree", "Blackboard Tree / Saptaparni (Alstonia scholaris)", "Alstonia scholaris", 10, None, "whorled leaves, long slender paired pods"),
            ("medium", "flowering", "Spiral Ginger (Costus) — to confirm", "Costus speciosus", 0, 50, "cane stems, red pinecone-bract inflorescences"),
            ("tall", "tree", "Bamboo Palm (Chamaedorea seifrizii) — to confirm", "Chamaedorea seifrizii", 0, 40, "dense clumping cane palm, fine feathery fronds, screening hedge"),
            ("tall", "foliage", "Giant Taro (Elephant Ear)", "Alocasia macrorrhizos", 0, 33, "large upright arrowhead leaves on thick trunk"),
            ("rear", "foliage", "Snake Plant (Sansevieria)", "Sansevieria trifasciata", 0, 15, "thick upright sword leaves, mottled green banding"),
            ("step5", "tree", "Lady Palm", "Rhapis excelsa", 0, 60, "dense fan-shaped segmented fronds"),
            ("low", "foliage", "Philodendron Burle Marx", "Philodendron burle-marxii", 0, 22, "glossy arrow-shaped leaves, spreading low mass"),
            ("medium", "flowering", "Bird of Paradise (Strelitzia reginae)", "Strelitzia reginae", 0, 15, "upright paddle-leaves on long stalks, boat-shaped spathe"),
        ],
    },
    {
        "loc": "A-W",
        "plants": [
            ("low", "foliage", "Philodendron Burle Marx", "Philodendron burle-marxii", 0, 20, "glossy arrow-shaped leaves, spreading low mass"),
            ("medium", "flowering", "Bird of Paradise (Strelitzia reginae)", "Strelitzia reginae", 0, 26, "tall clump, large upright paddle-leaves on long stalks"),
            ("low", "flowering", "Agapanthus (African Lily) — to confirm", "Agapanthus africanus", 0, 74, "broad arching strap leaves in a border clump"),
            ("low", "foliage", "ZZ Plant (Zamioculcas zamiifolia)", "Zamioculcas zamiifolia", 0, 10, "glossy oval leaflets on thick stalks, swollen rhizome bases"),
            ("medium", "flowering", "Spiral Ginger (Costus) — to confirm", "Costus speciosus", 0, 75, "cane stems, red cone-bract inflorescences, red flowers"),
            ("medium", "foliage", "Heliconia (large-leaf foliage) — to confirm", "Heliconia", 0, 21, "broad banana-like paddle leaves on upright canes"),
            ("rear", "tree", "Multi-stem small tree, heart-shaped leaves (Dombeya?) — to confirm", "", 1, None, "multi-trunk, broad heart-shaped leaves, dried pinkish-brown ball flower clusters"),
            ("medium", "flowering", "Canna Lily (red)", "Canna indica", 0, 10, "broad leaves, tall stalks of red flowers + round seed pods"),
            ("tall", "foliage", "Giant Taro (Elephant Ear)", "Alocasia macrorrhizos", 0, 35, "large upright arrowhead leaves"),
            ("tall", "flowering", "Hibiscus (pink)", "Hibiscus rosa-sinensis", 0, 6, "tall woody shrub, ovate leaves, pink pendulous flower"),
            ("tall", "tree", "Bamboo Palm (Chamaedorea seifrizii) — to confirm", "Chamaedorea seifrizii", 0, 23, "dense clump, fine feathery fronds"),
            ("rear", "shrub", "Dracaena marginata (Colorama)", "Dracaena marginata 'Colorama'", 0, 14, "slender canes, sprays of narrow pink/red-striped leaves"),
            ("rear", "foliage", "Taro (Colocasia esculenta)", "Colocasia esculenta", 0, 15, "heart-shaped peltate leaves on long petioles"),
            ("low", "foliage", "Philodendron Burle Marx #2", "Philodendron burle-marxii", 0, 14, "glossy arrow-shaped leaves, second stretch"),
            ("medium", "shrub", "Song of India (Dracaena reflexa)", "Dracaena reflexa 'Variegata'", 0, 20, "rosettes of narrow lance leaves, green + cream-yellow stripes"),
            ("rear", "tree", "Ficus (Indian Laurel, Ficus microcarpa?) — to confirm", "Ficus microcarpa", 1, None, "staked young tree, glossy rounded obovate leaves"),
            ("low", "tree", "Lady Palm", "Rhapis excelsa", 0, 15, "fan-shaped segmented fronds, spaced low planting"),
        ],
    },
    {
        "loc": "A-S",
        "plants": [
            ("low", "foliage", "Heliconia (large-leaf foliage) — to confirm", "Heliconia", 0, 20, "broad banana-like paddle leaves on upright canes"),
            ("low", "flowering", "Yellow-flowered shrub (Justicia/Barleria?) — to confirm", "", 0, 132, "low spreading, serrated leaves, small yellow tubular flowers"),
            ("medium", "flowering", "Golden Pseuderanthemum (Yellow-vein Eranthemum)", "Pseuderanthemum reticulatum", 0, 110, "green/golden foliage, white flowers with pink centers"),
            ("medium", "shrub", "Cordyline (Red Sister / Hawaiian Ti)", "Cordyline fruticosa 'Red Sister'", 0, 30, "upright canes, broad deep-red/burgundy lance leaves"),
            ("medium", "flowering", "Mexican Petunia (Ruellia, purple)", "Ruellia simplex", 0, 35, "narrow lance leaves, purple trumpet flowers"),
            ("rear", "tree", "Leggy small tree, ovate leaves (Jatropha/Mussaenda?) — to confirm", "", 2, None, "tall leggy multi-branched, ovate wavy-edged leaves"),
            ("rear", "tree", "Tree w/ bipinnate fern-like toothed leaves — to confirm", "", 2, None, "tall, dense coarsely-toothed bipinnate fern-like foliage"),
            ("low", "flowering", "Agapanthus (African Lily) — to confirm", "Agapanthus africanus", 0, 10, "broad arching strap leaves in a dense clump"),
            ("tall", "tree", "Umbrella Tree (Schefflera actinophylla)", "Schefflera actinophylla", 3, None, "large glossy oblong leaflets radiating umbrella-fashion"),
            ("tall", "flowering", "Spicy Jatropha (Jatropha integerrima)", "Jatropha integerrima", 0, 10, "tall stems, clusters of small red five-petaled flowers"),
            ("tall", "foliage", "Variegated Shell Ginger (Alpinia zerumbet 'Variegata')", "Alpinia zerumbet 'Variegata'", 0, 10, "arching canes, lance leaves striped green and gold"),
            ("rear", "tree", "Narrow-leaf shrub-tree (Bottlebrush/Oleander?) — to confirm", "", 1, None, "upright woody multi-stem, narrow willow-like lance leaves"),
            ("rear", "tree", "Bamboo Palm (Chamaedorea seifrizii) — to confirm", "Chamaedorea seifrizii", 0, 10, "dense clump, fine feathery fronds"),
            ("rear", "tree", "Heart-leaf tree w/ round fruits (Thespesia/Dombeya?) — to confirm", "", 1, None, "tall, large heart-shaped leaves, small round brown fruits"),
            ("rear", "flowering", "Yellow Bauhinia (Bauhinia tomentosa)", "Bauhinia tomentosa", 0, 15, "bilobed camel-foot leaves, yellow bell flowers"),
            ("tall", "tree", "Song of India (Dracaena reflexa) — tall standards", "Dracaena reflexa 'Variegata'", 15, None, "tall canes, rosettes of green-cream variegated lance leaves"),
        ],
    },
    {
        "loc": "A-E",
        "plants": [
            ("low", "flowering", "Agapanthus (African Lily) — to confirm", "Agapanthus africanus", 0, 81, "broad arching strap leaves in a dense clump"),
            ("medium", "flowering", "Bougainvillea (red)", "Bougainvillea glabra", 0, 80, "sprawling woody shrub, bright red papery bracts, heart-shaped leaves"),
            ("tall", "flowering", "Bird of Paradise (Strelitzia reginae)", "Strelitzia reginae", 0, 40, "large oblong banana-like paddle leaves on upright petioles"),
        ],
    },
    {
        "loc": "A-N",
        "plants": [
            ("low", "flowering", "Orange firecracker / Justicia (Mexican Honeysuckle?) — to confirm", "Justicia", 0, 65, "orange tubular flowers radiating from reddish bracts, ovate leaves"),
            ("medium", "shrub", "Glossy-leaf shrub w/ lime new growth (Ixora/Pseuderanthemum?) — to confirm", "", 0, 67, "compact shrub, glossy ovate leaves, lime-yellow new growth"),
            ("tall", "flowering", "Canna Lily (yellow)", "Canna x generalis", 0, 90, "tall canes, broad green paddle leaves, yellow flowers"),
            ("rear", "flowering", "Red Ginger (Alpinia purpurata)", "Alpinia purpurata", 0, 45, "tall red waxy cone flower spikes above broad glossy lance leaves"),
            ("rear", "flowering", "Ixora (large-leaf, 'Super King'?) — to confirm", "Ixora coccinea", 0, 10, "bushy shrub, broad leathery leaves, spent orange flower heads"),
            ("rear", "tree", "Feathery bipinnate tree (Gulmohar/Jacaranda?) — to confirm", "", 1, None, "tall tree, fine feathery bipinnate fern-like foliage"),
            ("rear", "foliage", "Giant Taro (Alocasia macrorrhizos)", "Alocasia macrorrhizos", 0, 15, "large heart/arrowhead leaves on thick upright stalks"),
        ],
    },
    {
        "loc": "G-S",
        "plants": [
            ("low", "foliage", "Crinum Lily (Crinum asiaticum) — to confirm", "Crinum asiaticum", 0, 110, "broad fleshy arching strap leaves in a dense clump"),
            ("medium", "shrub", "Oleander (Nerium oleander) — to confirm", "Nerium oleander", 0, 120, "tall upright woody canes, whorls of narrow lance leaves, screen hedge"),
            ("tall", "shrub", "Leggy cane shrub w/ lobed leaves (Aralia/Chaya?) — to confirm", "", 0, 33, "tall leggy bare canes, clusters of lobed wavy-edged leaves at tips"),
            ("tall", "tree", "Umbrella Tree (Schefflera actinophylla)", "Schefflera actinophylla", 0, 18, "large glossy oblong leaflets radiating umbrella-fashion"),
            ("tall", "foliage", "Song of India (Dracaena reflexa 'Variegata')", "Dracaena reflexa 'Variegata'", 0, 10, "upright cane, narrow lance leaves striped green and cream-yellow"),
            ("rear", "shrub", "Cordyline (Red Sister / Hawaiian Ti)", "Cordyline fruticosa 'Red Sister'", 0, 25, "upright canes, broad lance leaves in vivid pink/magenta and burgundy"),
            ("tall", "shrub", "Heart-leaf shrub, staked (Bougainvillea/Mussaenda?) — to confirm", "", 0, 15, "tall staked canes, dense glossy heart-shaped leaves, no flowers showing"),
        ],
    },
    {
        "loc": "G-E",
        "plants": [
            ("low", "shrub", "Whorled narrow-leaf shrub (yellow-flowered?) — to confirm", "", 0, 98, "bushy upright, whorls of narrow lance leaves, yellow star flower"),
            ("low", "foliage", "Purple-tinged strap-leaf clump (Cordyline/Dracaena?) — to confirm", "", 0, 38, "clump of arching strap leaves, burgundy/purple-green"),
            ("medium", "flowering", "Variegated Canna 'Bengal Tiger' (Canna 'Pretoria')", "Canna x generalis 'Pretoria'", 0, 35, "green/yellow pin-striped leaves, orange flowers"),
            ("medium", "shrub", "Chinese Fringe Flower / Loropetalum (purple)", "Loropetalum chinense 'Rubrum'", 0, 20, "hedged shrub, small rounded burgundy/purple leaves"),
            ("medium", "flowering", "Hibiscus (pink)", "Hibiscus rosa-sinensis", 0, 30, "hedge, ovate serrated leaves, single pink hibiscus flower"),
            ("tall", "tree", "Bismarck Palm (Bismarckia nobilis)", "Bismarckia nobilis", 1, None, "stout trunk, silvery-blue costapalmate fan fronds"),
            ("tall", "flowering", "Bird of Paradise (Strelitzia reginae)", "Strelitzia reginae", 0, 10, "large oblong paddle leaves on tall upright petioles"),
            ("tall", "shrub", "Glossy ovate-leaf shrub w/ lime new growth — to confirm", "", 0, 30, "bushy shrub, broad glossy ovate leaves, bright lime-yellow new growth"),
            ("rear", "tree", "Lady Palm (Rhapis excelsa)", "Rhapis excelsa", 0, 20, "row of young fan palms, leaves split into finger-like segments"),
        ],
    },
    {
        "loc": "G-N",
        "plants": [
            ("low", "foliage", "Purple-tinged strap-leaf clump (Cordyline/Dracaena?) — to confirm", "", 0, 45, "dense clump of arching strap leaves, green with purple/burgundy tints"),
            ("medium", "flowering", "Variegated Canna 'Bengal Tiger' (Canna 'Pretoria')", "Canna x generalis 'Pretoria'", 0, 43, "green/yellow pin-striped leaves, orange flowers"),
            ("tall", "foliage", "Giant Taro (Alocasia macrorrhizos)", "Alocasia macrorrhizos", 0, 10, "large arrowhead/heart-shaped leaves on thick upright stalks"),
            ("tall", "tree", "Ruffled Fan Palm (Licuala grandis)", "Licuala grandis", 10, None, "glossy pleated circular undivided fan leaves"),
            ("low", "foliage", "Dracaena fragrans (Corn Plant / Mass Cane) — to confirm", "Dracaena fragrans", 0, 71, "broad glossy lance leaves in rosettes on short canes"),
            ("tall", "foliage", "Giant Taro (Alocasia macrorrhizos) #2", "Alocasia macrorrhizos", 0, 30, "huge arrowhead/heart-shaped leaves on tall stalks"),
            ("tall", "flowering", "Red Ginger (Alpinia purpurata)", "Alpinia purpurata", 0, 35, "red waxy cone flower spikes above broad glossy lance leaves"),
            ("tall", "tree", "Ruffled Fan Palm (Licuala grandis) #2 — trunked", "Licuala grandis", 4, None, "taller trunked specimens, glossy pleated circular fan leaves"),
        ],
    },
    {
        "loc": "G-W",
        "plants": [
            ("low", "foliage", "Crinum Lily (Crinum asiaticum) — to confirm", "Crinum asiaticum", 0, 70, "dense clump of broad arching strap leaves, light speckling"),
            ("medium", "flowering", "White Plumbago (Plumbago auriculata 'Alba')", "Plumbago auriculata 'Alba'", 0, 65, "sprawling shrub, clusters of small white 5-petaled flowers"),
            ("tall", "foliage", "Giant Taro (Alocasia macrorrhizos)", "Alocasia macrorrhizos", 0, 20, "huge arrowhead/heart-shaped leaves on tall stalks"),
            ("tall", "flowering", "Firespike (Odontonema strictum) — to confirm", "Odontonema strictum", 0, 60, "glossy ovate leaves, erect spikes of small red tubular flowers"),
            ("rear", "tree", "Areca Palm (Dypsis lutescens)", "Dypsis lutescens", 15, None, "clustering feather palm, arching pinnate fronds, green crownshafts"),
            ("low", "grass", "Bamboo grass / dwarf bamboo clump (Pogonatherum?) — to confirm", "", 0, 55, "dense clump of narrow bamboo-like leaves with wispy seed spikes"),
            ("rear", "tree", "Frangipani / Plumeria (Plumeria rubra)", "Plumeria rubra", 3, None, "candelabra branches, leaf rosettes at tips, pink flowers"),
            ("medium", "flowering", "Variegated Canna 'Bengal Tiger' (Canna 'Pretoria')", "Canna x generalis 'Pretoria'", 0, 40, "green/yellow pin-striped leaves, orange flowers"),
        ],
    },
    {
        "loc": "C-E",
        "plants": [
            ("low", "shrub", "Variegated low hedge, white-margined ovate leaves (Euonymus/Ficus?) — to confirm", "", 0, 80, "low border hedge, small ovate leaves with creamy-white variegated margins"),
            ("medium", "shrub", "Variegated Dwarf Umbrella Plant (Schefflera arboricola 'Variegata')", "Schefflera arboricola 'Variegata'", 0, 40, "compact shrub, small palmate leaflets radiating umbrella-fashion, cream-variegated"),
            ("rear", "tree", "Mango (Mangifera indica) — to confirm", "Mangifera indica", 2, None, "young tree, long drooping lanceolate leaves"),
            ("low", "foliage", "Foxtail / Asparagus Fern (Asparagus densiflorus)", "Asparagus densiflorus", 0, 6, "soft feathery needle-like plume foliage"),
            ("medium", "foliage", "Variegated Shell Ginger (Alpinia zerumbet 'Variegata')", "Alpinia zerumbet 'Variegata'", 0, 30, "arching canes, lance leaves striped green and gold"),
            ("medium", "flowering", "King's Mantle / Bush Clock Vine (Thunbergia erecta)", "Thunbergia erecta", 0, 25, "bushy shrub, purple trumpet flowers with yellow throats"),
            ("medium", "flowering", "King's Mantle (Thunbergia erecta) (stretch 2)", "Thunbergia erecta", 0, 48, "hedge stretch, purple trumpet flowers, leggy woody base"),
            ("tall", "shrub", "Cordyline (Red Sister / Hawaiian Ti)", "Cordyline fruticosa 'Red Sister'", 0, 32, "upright canes, broad lance leaves in vivid pink/magenta and burgundy"),
            ("tall", "flowering", "Heliconia (red-orange) — to confirm", "Heliconia", 0, 30, "tall clump, banana-like paddle leaves on reed stems, red-orange inflorescence"),
            ("rear", "tree", "Mango (Mangifera indica) — single #2 — to confirm", "Mangifera indica", 1, None, "single sapling, long lanceolate leaves"),
        ],
    },
    {
        "loc": "F-W",
        "plants": [
            ("low", "grass", "Aztec Grass / Variegated Lily Turf (Ophiopogon jaburan 'Variegatus') — to confirm", "Ophiopogon jaburan 'Variegatus'", 0, 100, "grassy clumps of narrow strap leaves with cream-white variegated stripes"),
            ("medium", "flowering", "Red Button / Spiral Ginger (Costus sp.) — to confirm", "Costus", 0, 100, "spirally-arranged leafy canes topped with red waxy cone inflorescences"),
            ("rear", "foliage", "Tree Philodendron (Selloum)", "Philodendron bipinnatifidum", 0, 40, "large deeply-lobed/dissected leaves on thick stalks"),
            ("tall", "foliage", "Giant Taro / Elephant Ear (Alocasia macrorrhizos)", "Alocasia macrorrhizos", 0, 55, "huge arrowhead/heart-shaped leaves with wavy margins on tall stalks"),
            ("tall", "foliage", "Dracaena fragrans 'Massangeana' / Corn Plant (gold-striped)", "Dracaena fragrans 'Massangeana'", 0, 50, "tall canes topped with rosettes of long lance leaves striped green and gold"),
        ],
    },
    {
        "loc": "F-S",
        "plants": [
            ("low", "foliage", "Purple strap-leaf clump (Cordyline/Dracaena?) — to confirm", "", 0, 67, "dark purple/burgundy strap-leaf clumps radiating from central rosettes"),
            ("rear", "tree", "Blackboard Tree / Saptaparni (Alstonia scholaris) — to confirm", "Alstonia scholaris", 2, None, "whorled leathery leaves at branch tips, clustered flower buds, forked trunk"),
            ("low", "foliage", "Variegated Flax Lily (Dianella tasmanica 'Variegata') — to confirm", "Dianella tasmanica 'Variegata'", 0, 5, "clump of arching cream-margined sword/strap leaves, sprays of small yellowish flowers"),
            ("medium", "shrub", "Variegated Dwarf Umbrella Plant (Schefflera arboricola 'Gold Capella')", "Schefflera arboricola 'Gold Capella'", 0, 53, "dwarf umbrella plant, bright gold-and-green variegated palmate leaflets"),
            ("medium", "foliage", "Variegated Spiral Flag / Crepe Ginger (Costus speciosus 'Variegatus') — to confirm", "Costus speciosus 'Variegatus'", 0, 15, "spiraling bamboo-like canes with lance leaves variegated green and cream"),
            ("tall", "flowering", "Crepe Jasmine / Pinwheel Flower (Chandni) (Tabernaemontana divaricata)", "Tabernaemontana divaricata", 0, 55, "shrub, glossy lance leaves, small white pinwheel flowers"),
            ("rear", "shrub", "Cordyline (Red Sister / Hawaiian Ti)", "Cordyline fruticosa 'Red Sister'", 0, 50, "upright canes, broad lance leaves in pink/magenta and burgundy"),
            ("rear", "tree", "Ruffled Fan Palm (Licuala grandis)", "Licuala grandis", 0, 20, "palm with large pleated circular fan leaves, toothed edges"),
            ("low", "foliage", "Purple strap-leaf clump (Cordyline/Dracaena?) (stretch 2) — to confirm", "", 0, 75, "dark purple/burgundy strap-leaf clumps, second stretch; weeds + dead foliage"),
            ("low", "grass", "Aztec Grass / Variegated Lily Turf (Ophiopogon jaburan 'Variegatus') — to confirm", "Ophiopogon jaburan 'Variegatus'", 0, 10, "grassy clump of narrow strap leaves with cream-white variegated stripes"),
            ("rear", "tree", "Blackboard Tree / Saptaparni (Alstonia scholaris) #2 — to confirm", "Alstonia scholaris", 3, None, "mature tree, whorled leaves at branch tips, forked trunk, long slender hanging seed pods"),
            ("medium", "shrub", "Variegated Dwarf Umbrella Plant (Schefflera arboricola 'Gold Capella') (stretch 2)", "Schefflera arboricola 'Gold Capella'", 0, 56, "dwarf umbrella plant, gold-and-green variegated palmate leaflets, second stretch"),
            ("medium", "foliage", "Variegated Spiral Flag / Crepe Ginger (Costus speciosus 'Variegatus') (stretch 2) — to confirm", "Costus speciosus 'Variegatus'", 0, 10, "spiraling canes with lance leaves variegated green and cream, second stretch; many dead canes"),
            ("tall", "flowering", "Crepe Jasmine / Pinwheel Flower (Chandni) (Tabernaemontana divaricata) (stretch 2) — to confirm", "Tabernaemontana divaricata", 0, 56, "tall shrub, glossy lance leaves, white flowers at top, second stretch"),
            ("rear", "foliage", "Dracaena marginata 'Colorama' / Madagascar Dragon Tree", "Dracaena marginata 'Colorama'", 0, 56, "tall slender canes topped with spiky starburst rosettes of narrow pink/red-margined strap leaves"),
            ("rear", "tree", "Lady Palm (Rhapis excelsa)", "Rhapis excelsa", 0, 18, "fan clusters of broad deeply-split finger-like leaflets on bamboo-like canes"),
        ],
    },
    {
        "loc": "D-W",
        "remove": ["Speckled narrow-leaf shrub — to confirm"],
        "plants": [
            ("low",    "flowering",    "Red Button Ginger (Costus)", "Costus woodsonii",      0, 40, None),
            ("low",    "shrub",        "Green shrub (Jasmine/Mogra?) — to confirm", "",       0, 45, None),
            ("low",    "flowering",    "Red Button Ginger (Costus) #2", "Costus woodsonii",  0, 40, "second stretch"),
            ("medium", "flowering",    "Jatropha (Peregrina)",     "Jatropha integerrima",   0, 18, None),
            ("medium", "shrub",        "Large-leaf ball shrub (Mussaenda?) — to confirm", "", 0, 5, None),
            ("planter_box", "tree",    "Tree (planter box) — to confirm", "",                 1, None, "planter box 1"),
            ("medium", "shrub",        "Mussaenda — to confirm",   "",                       0, 18, "ID clue: old leaves turn yellow (flower-like) with age"),
            ("medium", "flowering",    "Red Powderpuff (Calliandra?) — to confirm", "",       0, 30, "red powderpuff bloom seen amid yellowing oval-leaf foliage"),
            ("planter_box", "tree",    "Tree (planter box 2) — to confirm", "",               1, None, "planter box 2"),
            ("tall",   "shrub",        "Large-leaf shrub (Mussaenda?) #2 — to confirm", "",   0, 15, None),
            ("tall",   "flowering",    "Heliconia",                "Heliconia psittacorum",  0, 20, None),
            ("rear",   "tree",         "Macarthur Palm",           "Ptychosperma macarthurii", 8, None, None),
            ("rear",   "tree",         "King Palm (Archontophoenix?) — to confirm", "",       5, None, None),
        ],
    },
    {
        "loc": "D-N",
        "plants": [
            ("low",    "grass",        "Broadleaf ornamental grass — to confirm", "",         0, 40, None),
            ("low",    "grass",        "Hedge Bamboo",             "Bambusa multiplex",      0, 3, None),
            ("low",    "grass",        "Hedge Bamboo #2",          "Bambusa multiplex",      0, 5, "second stretch"),
            ("low",    "flowering",    "Heliconia — to confirm",   "Heliconia",              0, 25, "foliage clump, no flower seen"),
            ("low",    "shrub",        "Small-leaf hedge shrub — to confirm", "",            0, 55, None),
            ("medium", "flowering",    "Crinum Lily",              "Crinum asiaticum",       0, 45, None),
            ("medium", "flowering",    "Variegated Canna Lily (Bengal Tiger)", "Canna 'Pretoria'", 0, 55, None),
            ("tall",   "shrub",        "Red Lipstick (Syzygium)",  "Syzygium campanulatum",  0, 55, None),
        ],
    },
    # ── append more beds below ──
]


def _dec(v):
    return Decimal(str(v)) if v is not None else None


def main() -> None:
    plants_c = plants_u = drip_c = assets_c = assets_u = locs_c = 0
    with admin_session() as db:
        soc = db.execute(select(Society).where(func.lower(Society.name) == SOCIETY.lower())).scalar_one_or_none()
        if soc is None:
            print(f"  skip: no society {SOCIETY!r}"); return
        sid = soc.id
        amenity = db.execute(select(LocationType).where(
            LocationType.society_id == sid, LocationType.code == "amenity")).scalar_one_or_none()
        atypes = {t.code: t for t in db.execute(select(AssetType).where(AssetType.society_id == sid)).scalars().all()}

        for bed in BEDS:
            gl = db.execute(select(GardenLocation).where(
                GardenLocation.society_id == sid, GardenLocation.code == bed["loc"])).scalar_one_or_none()
            if gl is None:
                print(f"  !! garden location {bed['loc']!r} NOT FOUND — skipping bed"); continue
            bc = bu = 0

            existing = {p.common_name: p for p in db.execute(
                select(GardenPlant).where(GardenPlant.location_id == gl.id)).scalars().all()}
            maxord = db.execute(select(func.coalesce(func.max(GardenPlant.display_order), -1))
                                .where(GardenPlant.location_id == gl.id)).scalar() or -1

            for layer, cat, common, botanical, qty, length_ft, note in bed.get("plants", []):
                p = existing.get(common)
                if p is None:
                    maxord += 1
                    db.add(GardenPlant(
                        society_id=sid, location_id=gl.id, layer=layer, category=cat,
                        common_name=common, botanical_name=botanical, planter_box=note,
                        design_qty=_dec(qty) or Decimal(0), length_m=_dec(length_ft),
                        display_order=maxord))
                    plants_c += 1; bc += 1
                else:  # update mutable fields
                    p.layer, p.category, p.botanical_name, p.planter_box = layer, cat, botanical, note
                    p.design_qty, p.length_m = (_dec(qty) or Decimal(0)), _dec(length_ft)
                    plants_u += 1; bu += 1

            # remove stale/renamed plant rows (by common_name)
            for name in bed.get("remove", []):
                gone = db.execute(select(GardenPlant).where(
                    GardenPlant.location_id == gl.id, GardenPlant.common_name == name)).scalar_one_or_none()
                if gone is not None:
                    db.delete(gone); print(f"  {bed['loc']}: removed {name!r}")

            print(f"  {bed['loc']}: plants +{bc}/~{bu}")

            if "drip" in bed:
                attrs = dict(gl.attrs or {}); attrs["drip"] = bed["drip"]; gl.attrs = attrs
                drip_c += 1

            # fixtures -> assets at "<Block> Podium – Landscape" (cluster+podium of this bed)
            if bed.get("assets"):
                letter = bed["loc"].split("-")[0]
                fcode, fname = f"{letter}-POD-LAND", f"{letter} Block Podium – Landscape"
                floc = db.execute(select(Location).where(
                    Location.society_id == sid, Location.code == fcode)).scalar_one_or_none()
                if floc is None:
                    parent = db.execute(select(Location).where(
                        Location.society_id == sid, Location.cluster_id == gl.cluster_id,
                        Location.name.ilike(f"tower {letter}"))).scalar_one_or_none()
                    floc = Location(
                        society_id=sid, type_id=(amenity.id if amenity else None),
                        parent_id=(parent.id if parent else None),
                        cluster_id=gl.cluster_id, sub_cluster_id=gl.sub_cluster_id,
                        code=fcode, name=fname, status="active")
                    db.add(floc); db.flush(); locs_c += 1
                for aname, atype_code, aqty in bed["assets"]:
                    at = atypes.get(atype_code)
                    if at is None:
                        print(f"  !! asset_type {atype_code!r} missing — skipping {aname}"); continue
                    a = db.execute(select(Asset).where(
                        Asset.location_id == floc.id, Asset.name == aname)).scalar_one_or_none()
                    if a is None:
                        db.add(Asset(society_id=sid, location_id=floc.id, type_id=at.id, name=aname,
                                     quantity=aqty, mobility=at.mobility, status="active",
                                     significance="standard"))
                        assets_c += 1
                    elif a.quantity != aqty:
                        a.quantity = aqty; assets_u += 1

        db.commit()

    print(f"done. plants +{plants_c}/~{plants_u} | drip {drip_c} | fixture-locs +{locs_c} | "
          f"assets +{assets_c}/~{assets_u}")


if __name__ == "__main__":
    main()
