import json

# Single source of truth for GPCR class colours, keyed by short class code (derived from the
# protein_family slug, never the display name). Change a colour here and it applies everywhere:
# Python payloads import GPCR_CLASS_COLORS, and home/base.html exposes it to JS as
# window.GPCR_CLASS_COLORS via the protwis.context_processors.gpcr_class_colors processor.
GPCR_CLASS_COLORS = {
    "A": "#1f78b4",
    "B1": "#33a02c",
    "B2": "#6A3D9A",
    "C": "#d62728",
    "D1": "#8C564B",
    "F": "#FF7F0E",
    "G": "#1B9E77",
    "L": "#7570B3",
    "T2": "#F7B6D2",
    "O1": "#C51B7D",
    "O2": "#52C2CC",
    "V1": "#B8860B",
    "U": "#9e9e9e",
}
# The non-human classes of the GRAFS-SOFTV classes table (/classification/levels_and_terms), plus N, which is
# only in that page's Sense table (Chemosensing; 2026-12-09). They have no protein_family slug, so they're not
# in GPCR_CLASS_CODE_BY_SLUG. D2 and V2 share D1's and V1's colour.
GPCR_CLASS_COLORS.update({
    "D2": GPCR_CLASS_COLORS["D1"],
    "E": "#556B2F",  # slime mold cAMP: dark slime green
    "N": "#283593",  # deep indigo: apart from E and V1, its Chemosensing neighbours in the Sense tree
    "V2": GPCR_CLASS_COLORS["V1"],
})

# Class-level protein_family slug -> short class code. Exposed to JS as window.GPCR_CLASS_CODE_BY_SLUG.
# 012/013 (G, L) are created in the live database by build/management/commands/patch_receptor_families.py (PATCH,
# until proteins_and_families.txt is rebuilt in early 2027, which will renumber the classes: update this map then).
GPCR_CLASS_CODE_BY_SLUG = {
    "001": "A",
    "002": "B1",
    "003": "B2",
    "004": "C",
    "005": "D1",
    "006": "F",
    "007": "O1",
    "008": "O2",
    "009": "T2",
    "010": "V1",
    "011": "U",
    "012": "G",
    "013": "L",
}


def class_code_sort_key(code):
    """Display order of class codes: alphabetical, with Unclassified ("U") last."""
    return (code == "U", code)


def class_color_for_slug(slug, default=None):
    """Colour for any protein_family slug (only its first 3 characters, the class level, are used)."""
    return GPCR_CLASS_COLORS.get(GPCR_CLASS_CODE_BY_SLUG.get(str(slug or "")[:3]), default)


GPCR_CLASS_COLORS_JSON = json.dumps(GPCR_CLASS_COLORS)
GPCR_CLASS_CODE_BY_SLUG_JSON = json.dumps(GPCR_CLASS_CODE_BY_SLUG)
