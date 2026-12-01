import json

# Single source of truth for the receptor classification's modality colours, keyed by the term exactly as stored in
# the database (note the en dash in "Small mol – ..."). Change a colour here and it applies everywhere: Python
# payloads import these dicts, and home/base.html exposes them to JS as window.GPCR_MODALITY_LOW_COLORS /
# window.GPCR_MODALITY_HIGH_COLORS via the protwis.context_processors.gpcr_class_colors processor
# (static/home/js/classification/core.js, wheel.js, tree.js, list.js and StructureSim.html read them from there).

# Modality (low level) = ProteinFamilyClassificationChemotype.name ("chemotype" in the DB)
MODALITY_LOW_LEVEL_COLORS = {
    "Peptide": "#2CA02C",
    "Protein": "#FF7F0E",
    "Polysaccharide": "#E377C2",
    "Small mol – Amino acid": "#98DF8A",
    "Small mol – Lipid": "#9467BD",
    "Small mol – Monoamine": "#FF6B6B",
    "Small mol – Monoatomic ion": "#D62728",
    "Small mol – Other": "#BCBD22",
    "Orphan": "#a0b8ba",
}

# Modality (high level) = ProteinFamilyClassificationModality.name ("modality" in the DB). A high-level term with a
# single low-level term (Polysaccharide, Orphan) shares its colour.
MODALITY_HIGH_LEVEL_COLORS = {
    "Small molecule": "#1f78b4",
    "Polypeptide": "#2CA02C",
    "Polysaccharide": MODALITY_LOW_LEVEL_COLORS["Polysaccharide"],
    "Orphan": MODALITY_LOW_LEVEL_COLORS["Orphan"],
}

MODALITY_LOW_LEVEL_COLORS_JSON = json.dumps(MODALITY_LOW_LEVEL_COLORS)
MODALITY_HIGH_LEVEL_COLORS_JSON = json.dumps(MODALITY_HIGH_LEVEL_COLORS)
