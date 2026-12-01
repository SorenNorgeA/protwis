"""Ligand classification figures page (/classification/ligand_figures, view
classification.views.LigandClassificationFigures): the physiological ligands (human variants) of the human receptors
by their classification. One tree per subset (TREES; All, Small molecule, Polypeptide, Peptide, Protein, Class A,
Class C), some with an optional receptor class level (Peptide and Protein always by class), each for three ligand
sets (LIGAND_SETS):
- GtP principal: the principals GtP states outright (PhysiologicalLigandStatus.gtp_explicit);
- Curated principal: every curated principal (CURATED_STATUSES: incl. those derived from GtP potency statements, our
  proposed principals and GtP's proposed ligands), so every human receptor has at least one;
- All ligands: every physiological ligand, offered only where the tree stays readable (MAX_LEAVES).
Principal comes from the curated GtP status, not Endogenous_GTP's, which misses most principal statements.
Drawn by static/home/js/classification/tree.js, the same renderer and data format as the other classification trees.
"""
import json
import re
from collections import OrderedDict

from classification import classification_db
from classification.views import Classification_tree
from common.class_colors import GPCR_CLASS_CODE_BY_SLUG
from common.tools import HTMLRemover
from ligand.models import PhysiologicalLigandStatus

SPECIES = 'Human'
PRINCIPAL = 'Principal'
# Statuses of the "Curated principal" set: the curated principals, our proposed principals (receptors without a
# GtP principal) and GtP's proposed ligands (receptors with neither). The receptor classification uses the same.
CURATED_STATUSES = {PRINCIPAL, 'Proposed principal', 'Proposed'}
# Trees above this many leaves get too crowded to read, so their "All ligands" version is not offered (the
# "Curated principal" trees are always drawn; the "All" one has ~220 leaves)
MAX_LEAVES = 200

# key -> (button label, phrase used in titles)
LIGAND_SETS = OrderedDict([
    ('gtp', ('GtP principal', 'principal physiological ligands (as stated by GtP)')),
    ('curated', ('Curated principal', 'principal physiological ligands (curated)')),
    ('all', ('All ligands', 'all physiological ligands')),
])
DEFAULT_LIGAND_SET = 'curated'

# Levels: 'category' = modality category (Small molecule / Polypeptide), 'chemotype' = modality (Small mol – Lipid,
# Peptide, ...), 'class' = class of the receptor the ligand acts at. filter: (level, value) the tree is about.
# class_levels: the levels with the optional class level (None: no class option); class_default: shown first.
# A tree never starts with the term it is about (its only top node): Peptide and Protein start at the class, and so
# have no class option (without it only the ligands would be left), like Class A and C start below their class.
TREES = OrderedDict([
    ('all', {'label': 'All', 'filter': None, 'levels': ['category', 'chemotype']}),
    ('small-molecule', {'label': 'Small molecule', 'filter': ('category', 'Small molecule'), 'levels': ['chemotype'],
                        'class_levels': ['class', 'chemotype'], 'class_default': False}),
    ('polypeptide', {'label': 'Polypeptide', 'filter': ('category', 'Polypeptide'), 'levels': ['chemotype'],
                     'class_levels': ['chemotype', 'class'], 'class_default': False}),
    ('peptide', {'label': 'Peptide', 'filter': ('chemotype', 'Peptide'), 'levels': ['class']}),
    ('protein', {'label': 'Protein', 'filter': ('chemotype', 'Protein'), 'levels': ['class']}),
    ('class-a', {'label': 'Class A', 'filter': ('class', 'A'), 'levels': ['category', 'chemotype']}),
    ('class-c', {'label': 'Class C', 'filter': ('class', 'C'), 'levels': ['chemotype']}),
])
DEFAULT_TREE = 'all'
LEVEL_TITLES = {'category': 'Small molecule / Polypeptide', 'chemotype': 'Modality', 'class': 'Class'}
# tree.js colorMode by the tree's first level: categories and classes by their own colours, modalities by the
# chemotype colours
COLOR_MODES = {'category': 'modality', 'chemotype': 'chemotype', 'class': 'class'}

# Peptide/protein ligands come as species variants, e.g. "CCL2 (Human)", "CCL2 (Mouse)": the trees keep the human
# one, named without the suffix (every mouse/rat variant at a human receptor also has its human variant)
SPECIES_VARIANT_RE = re.compile(r'\s*\((Human|Mouse|Rat)\)$')


def ligand_label(name):
    """Plain-text ligand name with sub/superscripts and entities as unicode characters (e.g. LTB4 with a subscript
    4): tree.js draws only the first <sub> of a label and no <sup>."""
    return HTMLRemover.HTMLtoFormatTags(HTMLRemover.HTMLtoUTF8(name))['value'].strip()


def plot_key(tree, with_class, ligand_set):
    """Plot key, "tree|class or noclass|ligand set" (the page's script builds the same keys)."""
    return '{}|{}|{}'.format(tree, 'class' if with_class else 'noclass', ligand_set)


def _ligand_rows():
    """One dict per (human receptor, ligand) with the ligand's classification, the receptor's class and the ligand
    sets the pair belongs to. Mouse/rat ligand variants are kept (counted as receptors) but flagged."""
    config = Classification_tree.CLASS_VISUALIZATION_CONFIG
    rows = []
    for name, category, chemotype, family_slug, receptor_id, status, explicit in (
            PhysiologicalLigandStatus.objects.filter(receptor__species__common_name=SPECIES).values_list(
                'ligand__name', 'ligand__classification__modality__name', 'ligand__classification__chemotype__name',
                'receptor__family__slug', 'receptor_id', 'status', 'gtp_explicit')):
        label = ligand_label(name)
        variant = SPECIES_VARIANT_RE.search(label)
        class_code = GPCR_CLASS_CODE_BY_SLUG.get((family_slug or '')[:3], 'U')
        sets = {'all'}
        if status in CURATED_STATUSES:
            sets.add('curated')
        if status == PRINCIPAL and explicit:    # not GtP's explicit "Proposed" ligands
            sets.add('gtp')
        rows.append({
            'label': SPECIES_VARIANT_RE.sub('', label),
            'other_species': bool(variant and variant.group(1) != SPECIES),
            'category': category,
            'chemotype': chemotype,
            'class': class_code,
            'class_label': config.get(class_code, {}).get('label', class_code),
            'receptor': receptor_id,
            'sets': sets,
        })
    return rows


def _level_value(row, level):
    return row['class_label'] if level == 'class' else row[level]


def _level_sort_keys():
    categories = [label for label in Classification_tree.MODALITY_GROUP_LABELS
                  if label != Classification_tree.ORPHAN_MODALITY_GROUP_LABEL]
    categories.append(Classification_tree.ORPHAN_MODALITY_GROUP_LABEL)
    classes = [config['label'] for config in Classification_tree.CLASS_VISUALIZATION_CONFIG.values()]
    return {
        'category': lambda value: (categories.index(value) if value in categories else len(categories), value),
        'chemotype': lambda value: value.lower(),
        'class': lambda value: (classes.index(value) if value in classes else len(classes), value),
    }


def _build_tree(rows, levels):
    """d3 tree of rows grouped by `levels`, ligand labels as leaves (once per branch); and the leaf count."""
    sort_keys = _level_sort_keys()
    nested = {}
    for row in rows:
        node = nested
        for level in levels:
            node = node.setdefault(_level_value(row, level), {})
        node.setdefault(None, set()).add(row['label'])

    def to_nodes(node, depth):
        if depth == len(levels):
            return [classification_db.d3_leaf(label)
                    for label in sorted(node[None], key=Classification_tree._natural_sort_key)]
        return [classification_db.d3_node(value, to_nodes(node[value], depth + 1))
                for value in sorted(node, key=sort_keys[levels[depth]])]

    children = to_nodes(nested, 0)
    leaves = 0
    stack = list(children)
    while stack:
        node = stack.pop()
        if 'children' in node:
            stack.extend(node['children'])
        else:
            leaves += 1
    return classification_db.d3_root(children), leaves


def physiological_ligand_trees():
    """(tree_set, context): tree_set = {'options', 'plots'}, the page's one tree.js tree set; context = the page's
    template variables (pl_*): its controls as JSON (with the counts of every tree/class/ligand-set combination), the
    pill and button lists and the default plot key."""
    rows = _ligand_rows()
    unclassified = sorted({row['label'] for row in rows if not row['category'] or not row['chemotype']})
    classified = [row for row in rows if row['category'] and row['chemotype']]

    options, plots, counts = [], {}, {}
    for tree, config in TREES.items():
        if config['filter']:
            level, value = config['filter']
            tree_rows = [row for row in classified if row[level] == value]
        else:
            tree_rows = classified
        variants = [(False, config['levels'])]
        if config.get('class_levels'):
            variants.append((True, config['class_levels']))
        for with_class, levels in variants:
            for ligand_set, (_label, phrase) in LIGAND_SETS.items():
                set_rows = [row for row in tree_rows if ligand_set in row['sets']]
                key = plot_key(tree, with_class, ligand_set)
                tree_data, leaves = _build_tree([row for row in set_rows if not row['other_species']], levels)
                drawn = leaves <= MAX_LEAVES or ligand_set != 'all'
                counts[key] = {
                    'ligands': len({row['label'] for row in set_rows if not row['other_species']}),
                    'receptors': len({row['receptor'] for row in set_rows}),
                    'leaves': leaves,
                    'drawn': drawn,
                }
                if not drawn:
                    continue
                title = '{} – {} – {}'.format(config['label'], ' – '.join(LEVEL_TITLES[l] for l in levels), phrase)
                options.append({'key': key, 'label': title})
                plots[key] = {
                    'tree': tree_data,
                    'tree_options': dict(Classification_tree.BASE_TREE_OPTIONS, colorMode=COLOR_MODES[levels[0]]),
                    'meta': {
                        'title': title,
                        'liftClassLayer': False,
                        'collapseLabels': [],
                        # ligand names as given, without tree.js's receptor-name shortenings
                        'fullLeafLabels': True,
                    },
                }

    trees = [{'key': tree, 'label': config['label'], 'has_class': bool(config.get('class_levels')),
              'class_default': bool(config.get('class_default'))} for tree, config in TREES.items()]
    ligand_sets = [{'key': key, 'label': label} for key, (label, _phrase) in LIGAND_SETS.items()]
    context = {
        'pl_tree_controls': json.dumps({
            'trees': trees, 'ligandSets': ligand_sets, 'counts': counts, 'maxLeaves': MAX_LEAVES,
            'defaultTree': DEFAULT_TREE, 'defaultLigandSet': DEFAULT_LIGAND_SET,
        }),
        'pl_trees': trees,
        'pl_ligand_sets': ligand_sets,
        'pl_default_tree': DEFAULT_TREE,
        'pl_default_ligand_set': DEFAULT_LIGAND_SET,
        'pl_default_key': plot_key(DEFAULT_TREE, TREES[DEFAULT_TREE].get('class_default', False), DEFAULT_LIGAND_SET),
        'pl_max_leaves': MAX_LEAVES,
        'pl_unclassified': ', '.join(unclassified),
    }
    return {'options': options, 'plots': plots}, context
