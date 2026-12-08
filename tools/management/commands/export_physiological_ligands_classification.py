"""
One-off export of the /ligand/physiological_ligands/ table (Endogenous_GTP) to Excel, with a
per-ligand modality/chemotype classification that is meant to replace the curated "Type" column.

The ligand classification uses the receptor classification vocabulary (ProteinFamilyClassification,
minus " receptors") and is decided once per ligand:
  - modality from the ligand itself: sequence/peptide backbone -> Polypeptide, single atom or ion
    name -> Ion, otherwise Small molecule;
  - Polypeptide chemotype: < PEPTIDE_BELOW aa -> Peptide, > PROTEIN_ABOVE aa -> Protein; in between, and for
    polypeptides without a sequence, the term the ligand is most commonly called by (AI lookup, see below);
  - Small molecule chemotype voted by its receptors with the same modality (one vote per receptor
    family / ortholog group, orphans never vote), falling back to RDKit structural rules.
The receptor classification only covers human receptors; rat/mouse receptors take it from their
human ortholog (GPCRdb puts orthologs in the same receptor-level ProteinFamily), or from their human
paralogs (parent receptor family) when no human ortholog exists.

The Review column (row colour) compares the ligand modality/chemotype with the AI annotations: polypeptides with an
AI polypeptide term only against that term (orange when different), every other ligand against the full AI run (red).

AI runs live in ai_runs/<run>/: ai_input_NN.json is written here, ai_output_NN.json by Claude Code subagents.
  - full run (AI SUGGESTION columns): every ligand classified into the vocabulary;
  - polypeptide run (AI POLYPEPTIDE TERM columns): Peptide or Protein by common name, for the 40-100 aa window.
--*-ai-batches refuses to write into a run folder that already has answers, so archived runs stay intact.

    python manage.py export_physiological_ligands_classification                           # xlsx
    python manage.py export_physiological_ligands_classification --polypeptide-ai-batches  # + polypeptide ai_input
    python manage.py export_physiological_ligands_classification --merge-ai                # + both runs' answers
"""
from django.core.management.base import BaseCommand, CommandError
from django.conf import settings

from ligand.models import Endogenous_GTP, LigandID
from protein.models import Protein, ProteinFamily, ProteinFamilyClassification

from collections import Counter, OrderedDict, defaultdict
import glob
import html
import json
import logging
import os
import re

import xlsxwriter
from xlsxwriter.utility import xl_col_to_name
from rdkit import Chem, RDLogger
from rdkit.Chem.MolStandardize import rdMolStandardize

RDLogger.DisableLog('rdApp.*')

OUTPUT_DIR = os.path.join(os.path.abspath(settings.BASE_DIR), 'data', 'ligand_classification')
OUTPUT_XLSX = 'physiological_ligands_classification_v2.xlsx'    # v2: no Type / classification-debug columns

PEPTIDE_BELOW = 40      # < 40 aa -> Peptide
PROTEIN_ABOVE = 100     # > 100 aa -> Protein; 40-100 aa (and no sequence) -> AI common-name term
LEGACY_PEPTIDE_MAX_LEN = 60    # former length-only rule (<= 60 aa Peptide), kept for the comparison column
LEGACY_COLUMN = 'Previous modality (old ≤%d aa rule)' % LEGACY_PEPTIDE_MAX_LEN
# Output terminology = the receptor classification's "Modality category" / "Modality". The fine-grained chemotypes
# used internally (receptor vote / RDKit vocabulary) collapse as in the curated ligand workbook; any other small
# molecule (Nucleotide, Steroid, Melatonin, Alicarboxylic acid, ..., or unresolved) is Small mol – Other.
COL_CATEGORY, COL_MODALITY = 'Modality category', 'Modality'
SMALL_MOL_OTHER = 'Small mol – Other'
POLYSACCHARIDE = 'Polysaccharide'
MODALITY_OF_CHEMOTYPE = {
    'Ion': 'Small mol – Monoatomic ion',
    'Amino acid': 'Small mol – Amino acid',
    'Lipid': 'Small mol – Lipid',
    'Aminergic': 'Small mol – Monoamine',
    'Peptide': 'Peptide',
    'Protein': 'Protein',
    POLYSACCHARIDE: POLYSACCHARIDE,
}
# Review column: red = a review flag; orange = chemotype differs from the AI polypeptide term, which outranks the
# first AI run and the debug flags (a polypeptide agreeing with it is never shaded)
REVIEW, REVIEW_POLY, NO_REVIEW = 'Y', 'AI term', 'N'
POLYPEPTIDE_TERMS = ('Peptide', 'Protein')
LONG_CHAIN_N = 7       # acyclic carbon chain length that makes a small molecule a Lipid
ALICARB_MAX_C = 8       # max carbons of an Alicarboxylic acid (keeps 3-hydroxyoctanoic acid, HCAR3)
AMINO_ACID_MAX_HEAVY = 30
AI_BATCH_SIZE = 70
AI_POLY_BATCH_SIZE = 40
AI_SEQUENCE_PREVIEW = 120
AI_RUNS_DIR = 'ai_runs'
AI_FULL_RUN = '01_full_2026-10-17'
AI_POLY_RUN = '02_polypeptide_2026-11-06'
AI_POLY_TASK = (
    "For each ligand (key = name without species; variants = its species forms in GPCRdb), answer whether the mature "
    "endogenous ligand is most commonly called a peptide or a protein in the literature and databases (UniProt, "
    "IUPHAR/GtP, PubMed). Do not decide by sequence length alone: the stored sequence may be a precursor, a "
    "propeptide or a placeholder, and a name containing 'peptide' or 'hormone' does not settle it either. Answer "
    "from knowledge first; check online (UniProt, GtP, PubMed) whenever you are not highly confident, and say so in "
    "web_checked. Return a JSON list with one object per key: key (copied exactly), ai_term ('Peptide' or 'Protein'), "
    "confidence ('high', 'medium' or 'low'), mature_length (aa of the mature form if known, else null), web_checked "
    "(true/false) and reasoning (one or two sentences on how the ligand is usually described).")

ORPHAN = 'Orphan'
# The orphan modality as the DB may spell it: write_classification_foundation renames ORPHAN to 'Unknown'
# (user, 2026-12-08)
ORPHAN_TERMS = {ORPHAN, 'Unknown'}
ION = 'Ion'
SMALL_MOLECULE = 'Small molecule'
POLYPEPTIDE = 'Polypeptide'

# Curated ligand Type (LigandType slug) -> the modality it is compatible with. There is no Ion type,
# so an ion typed small-molecule is reported separately (TYPE≠MOD:ION).
TYPE_MODALITY = {
    'small-molecule': SMALL_MOLECULE,
    'lipid': SMALL_MOLECULE,
    'peptide': POLYPEPTIDE,
    'protein': POLYPEPTIDE,
}

# flag code -> (needs review, description)
FLAGS = OrderedDict([
    ('MOD≠REC', (True, "A non-orphan receptor of this row has no classification with the ligand's modality")),
    ('CHEM≠REC', (True, "This row's receptor chemotype (matching modality) differs from the ligand chemotype")),
    ('TYPE≠MOD:ION', (True, "Classified Ion, but Type says Small molecule (Type has no Ion entry)")),
    ('TYPE≠MOD', (True, "Curated Type is incompatible with the ligand modality")),
    ('TYPE≠LIPID', (True, "Type is Lipid but the chemotype is not Lipid or Steroid")),
    ('TYPE≠LEN', (True, "Type is Protein but the chemotype is Peptide")),
    ('POLY_CHANGED', (True, "Peptide/Protein differs from the former rule (<= %d aa Peptide; receptor vote without "
                            "a sequence)" % LEGACY_PEPTIDE_MAX_LEN)),
    ('NO_STRUCT', (True, "No sequence and no SMILES; modality/chemotype taken from the receptors")),
    ('UNRESOLVED', (True, "No chemotype from receptors or structure")),
    ('RDKIT≠CHEM', (True, "RDKit structural chemotype disagrees with the receptor vote")),
    ('RDKIT_MISS', (True, "Small molecule with a receptor vote but no RDKit rule hit")),
    ('TIE', (True, "Receptor vote tied")),
    ('REC_UNCLASSIFIED', (True, "Receptor has no classification (no human ortholog, paralogs disagree)")),
    ('AI≠PROPOSED', (True, "AI suggestion differs from the proposed ligand classification")),
    ('AI_INVALID', (True, "AI answer is not in the vocabulary")),
    ('AI_MISSING', (True, "No AI answer for this ligand")),
    ('POLY_AI_MISSING', (True, "%d-%d aa (or no sequence) polypeptide without an AI term; former rule kept" % (
        PEPTIDE_BELOW, PROTEIN_ABOVE))),
    ('POLY_AI_INVALID', (True, "AI term is not Peptide or Protein; former rule kept")),
    ('RDKIT_ONLY', (False, "Chemotype from the RDKit structure rule only (no receptor vote)")),
    ('ORPHAN_ONLY', (False, "Every receptor of this ligand is an orphan")),
    ('ORPHAN_REC', (False, "This row's receptor is an orphan")),
    ('MULTI_TAG', (False, "Matched on the receptor's secondary (order 2) classification")),
    ('REC_NO_HUMAN_ORTHOLOG', (False, "Rat/mouse receptor without a human ortholog; classification from human paralogs")),
    ('TYPE≠CHEM', (False, "Type is Peptide but the chemotype is Protein (GtP types chemokines as Peptide)")),
    ('POLY_AI', (False, "Peptide/Protein from the AI common-name term (%d-%d aa or no sequence)" % (
        PEPTIDE_BELOW, PROTEIN_ABOVE))),
])
WEAK_SOURCE_FLAGS = {'RDKIT_ONLY', 'NO_STRUCT', 'ORPHAN_ONLY', 'UNRESOLVED'}

TAG_RE = re.compile(r'<[^>]+>')
ION_NAME_RE = re.compile(r'^[A-Z][a-z]?\d*[+-]$')   # clean name without spaces: Ca2+, Zn2+, H+, Cl-
RECEPTORS_SUFFIX_RE = re.compile(r'\s*receptors?$', re.IGNORECASE)
SPECIES_SUFFIX_RE = re.compile(r'\s*\((?:Human|Mouse|Rat|Pig)\)$')

# ---- RDKit structural rules (validated against the receptor vote: 91/91 small molecules agree) ----
_S = Chem.MolFromSmarts
_ACID = '[$([CX3](=O)[OX2H1,OX1-]),$([SX4](=O)(=O)[OX2H1,OX1-]),$([PX4](=O)([OX2H1,OX1-])[OX2H1,OX1-])]'
_FREE_N = '[#7;X3,X4+;!a;!$(N[#6,#16,#15]=[O,N,S]);!$(N-a)]'   # basic N: not amide/amidine/sulfonamide/aniline
SMARTS = {
    'peptide_backbone': _S('[NX3][CX4][CX3](=O)[NX3][CX4][CX3](=O)[NX3][CX4][CX3](=O)'),   # >= 3 alpha residues
    'steroid': _S('[#6]1~[#6]~[#6]~[#6]2~[#6](~[#6]~1)~[#6]~[#6]~[#6]1~[#6]~2~[#6]~[#6]~[#6]2~[#6]~[#6]~[#6]~[#6]~1~2'),
    'nucleoside': _S('[#7;a]-[#6;!a]1~[#8;!a]~[#6;!a]~[#6;!a]~[#6;!a]~1'),   # nucleobase N on a furanose (also cAMP)
    'retinoid': _S('[CH3][#6]1=[#6](-[#6]=[#6])[#6]([CH3])([CH3])[CH2][CH2][CH2]1'),
    'carboxyl': _S('[CX3](=O)[OX2H1,OX1-]'),
    'long_chain': _S('~'.join(['[#6;!R;!a]'] * LONG_CHAIN_N)),
    'glycerophosphate': _S('[#8][CH2][CH1]([#8])[CH2][#8]P(~[#8])(~[#8])~[#8]'),   # also catches truncated LPI/PS SMILES
    'n_acyl_tryptamine': _S('[#6](=O)[NX3][CH2][CH2]c1c[nH]c2ccccc12'),
    'aa_alpha': _S('[#7;!a;X3,X4+][CX4]' + _ACID),   # N may be acylated (NAAG)
    'aa_beta': _S(_FREE_N + '[CX4][CX4]' + _ACID),
    'aa_gamma': _S(_FREE_N + '[CX4][CX4][CX4]' + _ACID),
    'aryl_ethylamine': _S(_FREE_N + '[CX4][CX4]a'),
    'choline': _S('[NX4+]([CH3])([CH3])([CH3])[CH2][CH2][OX2]'),
    'free_amine': _S(_FREE_N),
}
_LARGEST_FRAGMENT = rdMolStandardize.LargestFragmentChooser()

RDKIT_RULES_DOC = [
    ('Ion', 'single heavy atom'),
    ('Steroid', 'steroid tetracyclic nucleus (before Lipid: oxysterol side chains)'),
    ('Nucleotide', 'nucleobase N-glycoside on a furanose (nucleotides, nucleosides, cAMP)'),
    ('Retinal', 'beta-ionone ring with polyene (before Lipid)'),
    ('Alicarboxylic acid', 'C/O only, acyclic, COOH, <= %d C, > 2 O (hydroxy/oxo/di-acids)' % ALICARB_MAX_C),
    ('Lipid', '>= %d-carbon acyclic chain, glycerophosphate core, or simple C/O mono-acid' % LONG_CHAIN_N),
    ('Melatonin', 'N-acyl tryptamine'),
    ('Amino acid', 'alpha/beta/gamma amino acid (carboxylic/sulfonic/phosphonic), <= %d heavy atoms' % AMINO_ACID_MAX_HEAVY),
    ('Aminergic', 'aryl-ethylamine, choline ester, or small C/N-only amine'),
]


def clean_text(text):
    return html.unescape(TAG_RE.sub('', text or '')).strip()


def receptor_terms(modality, chemotype):
    """(Modality category, Modality) in the receptor classification terms for an internal modality/chemotype."""
    if chemotype == POLYSACCHARIDE:
        return POLYSACCHARIDE, POLYSACCHARIDE
    if modality in (SMALL_MOLECULE, ION):
        return SMALL_MOLECULE, MODALITY_OF_CHEMOTYPE.get(chemotype, SMALL_MOL_OTHER)
    return modality or '', MODALITY_OF_CHEMOTYPE.get(chemotype, chemotype or '')


def strip_receptors(name):
    return RECEPTORS_SUFFIX_RE.sub('', name or '').strip()


def structural_modality(name, sequence, smiles):
    """(modality or None, rdkit mol or None, basis text) from the ligand itself."""
    if sequence:
        return POLYPEPTIDE, None, 'sequence %d aa' % len(sequence)
    mol = Chem.MolFromSmiles(smiles) if smiles else None
    if mol is not None:
        mol = _LARGEST_FRAGMENT.choose(mol)
        if mol.HasSubstructMatch(SMARTS['peptide_backbone']):
            return POLYPEPTIDE, mol, 'SMILES (peptide backbone)'
        if mol.GetNumHeavyAtoms() <= 1:
            return ION, mol, 'SMILES (single atom)'
        return SMALL_MOLECULE, mol, 'SMILES'
    if ION_NAME_RE.match(name.replace(' ', '')):
        return ION, None, 'ion name'
    return None, None, 'none'


def rdkit_chemotype(mol):
    """Ordered structural rules for small molecules, first match wins; None = no rule hit."""
    def has(key):
        return mol.HasSubstructMatch(SMARTS[key])
    elements = Counter(atom.GetSymbol() for atom in mol.GetAtoms())
    heavy = mol.GetNumHeavyAtoms()
    acyclic = mol.GetRingInfo().NumRings() == 0
    n_cooh = len(mol.GetSubstructMatches(SMARTS['carboxyl']))
    c_o_only = set(elements) <= {'C', 'O'}
    if heavy <= 1:
        return ION
    if has('steroid'):
        return 'Steroid'
    if has('nucleoside'):
        return 'Nucleotide'
    if has('retinoid'):
        return 'Retinal'
    if c_o_only and acyclic and n_cooh >= 1 and elements['C'] <= ALICARB_MAX_C and elements['O'] > 2:
        return 'Alicarboxylic acid'
    if has('long_chain') or has('glycerophosphate') or (c_o_only and acyclic and n_cooh == 1 and elements['O'] == 2):
        return 'Lipid'
    if has('n_acyl_tryptamine'):
        return 'Melatonin'
    if heavy <= AMINO_ACID_MAX_HEAVY and (has('aa_alpha') or has('aa_beta') or has('aa_gamma')):
        return 'Amino acid'
    if has('aryl_ethylamine') or has('choline') or (set(elements) <= {'C', 'N'} and heavy <= 20 and has('free_amine')):
        return 'Aminergic'
    return None


def format_votes(votes):
    return ', '.join('%s %d' % (chem, n) for chem, n in votes.most_common())


class Command(BaseCommand):

    help = "Export /ligand/physiological_ligands/ to Excel with a per-ligand modality/chemotype classification"

    logger = logging.getLogger(__name__)
    poly_answers = None    # polypeptide AI answers by key, loaded by --merge-ai

    def add_arguments(self, parser):
        parser.add_argument('--output-dir', default=OUTPUT_DIR,
                            help='Folder for the xlsx and the AI json batches (default: %(default)s)')
        parser.add_argument('--merge-ai', action='store_true',
                            help='Merge the ai_output_NN.json answers of both AI runs into the AI columns')
        parser.add_argument('--full-ai-run', default=AI_FULL_RUN,
                            help='Folder under ai_runs/ of the full classification run (default: %(default)s)')
        parser.add_argument('--polypeptide-ai-run', default=AI_POLY_RUN,
                            help='Folder under ai_runs/ of the polypeptide term run (default: %(default)s)')
        parser.add_argument('--full-ai-batches', action='store_true',
                            help='Write ai_input_NN.json for a new full run into --full-ai-run')
        parser.add_argument('--polypeptide-ai-batches', action='store_true',
                            help='Write ai_input_NN.json for the polypeptide run into --polypeptide-ai-run')

    def handle(self, *args, **options):
        self.output_dir = options['output_dir']
        os.makedirs(self.output_dir, exist_ok=True)
        full_run_dir = os.path.join(self.output_dir, AI_RUNS_DIR, options['full_ai_run'])
        poly_run_dir = os.path.join(self.output_dir, AI_RUNS_DIR, options['polypeptide_ai_run'])

        self.load_vocabulary()
        self.load_pairs()
        self.load_receptor_classification()
        self.poly_answers = self.read_ai_outputs(poly_run_dir, 'key') if options['merge_ai'] else None
        self.classify_ligands()
        self.share_polypeptide_terms()
        self.flag_rows()
        if options['full_ai_batches']:
            self.write_ai_batches(full_run_dir)
        if options['polypeptide_ai_batches']:
            self.write_polypeptide_batches(poly_run_dir)
        self.ai_stats = self.merge_ai(full_run_dir) if options['merge_ai'] else None
        path = os.path.join(self.output_dir, OUTPUT_XLSX)
        try:
            self.save_excel(path)
        except (IOError, OSError) as msg:
            raise CommandError("Could not write %s (is it open in Excel?): %s" % (path, msg))

        marks = Counter(row['review'] for row in self.rows)
        self.stdout.write("Wrote %s: %d rows, %d ligands; review: %d red, %d orange (AI term)" % (
            path, len(self.rows), len(self.ligands), marks[REVIEW], marks[REVIEW_POLY]))
        if self.ai_stats:
            self.stdout.write("AI merge: %(merged)d/%(total)d ligands merged, %(missing)d missing, "
                              "%(invalid)d invalid, %(disagree)d disagree" % self.ai_stats)
        self.stdout.write("Polypeptide term (%d-%d aa or no sequence): %%(window)d ligands, %%(keys)d names; "
                          "%%(ai)d AI term, %%(missing)d missing, %%(invalid)d invalid; %%(changed)d changed vs the "
                          "former rule" % (PEPTIDE_BELOW, PROTEIN_ABOVE) % self.polypeptide_stats())
        for ligand in sorted(self.ligands.values(), key=lambda l: l['name'].lower()):
            if 'POLY_CHANGED' in ligand['flags']:
                self.stdout.write("  %-45s %s -> %s (%s)" % (ligand['name'], ligand['legacy_chemotype'] or '-',
                                                            ligand['chemotype'], ligand['source']))

    # ------------------------------------------------------------------ data

    def load_vocabulary(self):
        """Ligand vocabulary = receptor classification terms minus ' receptors', Orphan excluded."""
        self.chemotype_modality = {}
        for chem, mod in ProteinFamilyClassification.objects.values_list('chemotype__name', 'modality__name').distinct():
            if chem and mod and strip_receptors(mod) not in ORPHAN_TERMS:
                self.chemotype_modality[strip_receptors(chem)] = strip_receptors(mod)
        self.modality_chemotypes = defaultdict(list)
        for chem in sorted(self.chemotype_modality):
            self.modality_chemotypes[self.chemotype_modality[chem]].append(chem)

    def load_pairs(self):
        """Same rows as PhysiologicalLigands: one per (ligand, receptor), GtP ligands only."""
        gtp_ids = dict(LigandID.objects.filter(web_resource__slug='gtoplig').values_list('ligand', 'index'))
        fields = ['ligand', 'receptor', 'receptor__family_id',
                  'receptor__family__parent__parent__parent__name', 'receptor__family__parent__name',
                  'receptor__entry_name', 'receptor__name', 'receptor__species__common_name',
                  'ligand__name', 'ligand__ligand_type__slug', 'ligand__ligand_type__name',
                  'ligand__smiles', 'ligand__inchikey', 'ligand__sequence',
                  'endogenous_status', 'potency_ranking']
        pairs = OrderedDict()
        for values in Endogenous_GTP.objects.values_list(*fields).distinct():
            data = dict(zip(fields, values))
            if data['ligand'] in gtp_ids:
                pairs.setdefault((data['ligand'], data['receptor']), data)

        receptor_ids = {data['receptor'] for data in pairs.values()}
        genes = {}
        for protein_id, gene in (Protein.objects.filter(id__in=receptor_ids)
                                 .order_by('id', 'genes__position').values_list('id', 'genes__name')):
            genes.setdefault(protein_id, gene or '')

        self.ligands = OrderedDict()
        self.receptors = {}
        self.rows = []
        for (ligand_id, receptor_id), data in pairs.items():
            if receptor_id not in self.receptors:
                self.receptors[receptor_id] = {
                    'id': receptor_id,
                    'family_id': data['receptor__family_id'],
                    'entry_name': data['receptor__entry_name'],
                    'species': data['receptor__species__common_name'],
                    'class': clean_text(data['receptor__family__parent__parent__parent__name']).replace('Class ', ''),
                    'receptor_family': strip_receptors(clean_text(data['receptor__family__parent__name'])),
                    'uniprot': data['receptor__entry_name'].split('_')[0].upper(),
                    'iuphar': clean_text(data['receptor__name']).replace(' receptor', '').replace('-adrenoceptor', ''),
                    'gene': genes.get(receptor_id, ''),
                }
            if ligand_id not in self.ligands:
                type_name = data['ligand__ligand_type__name'] or ''
                smiles = (data['ligand__smiles'] or '').strip()
                self.ligands[ligand_id] = {
                    'id': ligand_id,
                    'gtp_id': gtp_ids[ligand_id],
                    'name': clean_text(data['ligand__name']),
                    'type_slug': data['ligand__ligand_type__slug'] or '',
                    'type': type_name.replace('-', ' ').capitalize(),
                    'smiles': '' if smiles == '-' else smiles,
                    'inchikey': data['ligand__inchikey'] or '',
                    'sequence': (data['ligand__sequence'] or '').strip(),
                    'receptor_ids': [],
                }
            self.ligands[ligand_id]['receptor_ids'].append(receptor_id)
            potency = data['potency_ranking']
            self.rows.append({
                'ligand_id': ligand_id,
                'receptor_id': receptor_id,
                'status': data['endogenous_status'] or '',
                'potency': int(potency) if potency is not None and float(potency).is_integer() else potency,
            })
        # page order: UniProt, then species, then ligand name
        self.rows.sort(key=lambda r: (self.receptors[r['receptor_id']]['uniprot'],
                                      self.receptors[r['receptor_id']]['species'],
                                      self.ligands[r['ligand_id']]['name'].lower()))

    def load_receptor_classification(self):
        """Human-only classification -> every receptor in the table, via human ortholog or paralogs."""
        tags_by_family = defaultdict(list)
        for family_id, chem, chem_order, mod, mod_order in ProteinFamilyClassification.objects.values_list(
                'protein_family_id', 'chemotype__name', 'chemotype_order', 'modality__name', 'modality_order'):
            if chem and mod:
                tags_by_family[family_id].append({
                    'chemotype': strip_receptors(chem), 'chemotype_order': chem_order,
                    'modality': strip_receptors(mod), 'modality_order': mod_order,
                })
        for tags in tags_by_family.values():
            tags.sort(key=lambda t: (t['chemotype_order'] or 9, t['modality_order'] or 9, t['chemotype']))

        human_by_family = defaultdict(list)
        for family_id, entry_name in (Protein.objects.filter(species__common_name='Human', source__name='SWISSPROT')
                                      .order_by('entry_name').values_list('family_id', 'entry_name')):
            human_by_family[family_id].append(entry_name)

        families = {f.id: f for f in ProteinFamily.objects.filter(
            id__in={r['family_id'] for r in self.receptors.values()}).select_related('parent')}

        for receptor in self.receptors.values():
            family_id = receptor['family_id']
            receptor['flags'] = set()
            receptor['tags'] = tags_by_family.get(family_id, [])
            if receptor['species'] == 'Human':
                receptor['via'] = 'self'
            elif human_by_family.get(family_id):
                receptor['via'] = 'human ortholog %s' % human_by_family[family_id][0].upper()
            else:
                receptor['via'] = 'family (no human protein)'
            if not receptor['tags']:
                # no human ortholog: use the human paralogs (sibling receptor families) when they all agree
                parent = families[family_id].parent
                sibling_tags = [tags_by_family[f_id][0] for f_id in
                                ProteinFamily.objects.filter(parent=parent).values_list('id', flat=True)
                                if tags_by_family.get(f_id)]
                primary = {(t['chemotype'], t['modality']) for t in sibling_tags}
                if len(primary) == 1:
                    receptor['tags'] = [dict(sibling_tags[0], chemotype_order=1, modality_order=1)]
                    receptor['via'] = 'human paralogs (%s)' % clean_text(parent.name)
                    receptor['flags'].add('REC_NO_HUMAN_ORTHOLOG')
                else:
                    receptor['via'] = 'none'
                    receptor['flags'].add('REC_UNCLASSIFIED')
            receptor['orphan'] = bool(receptor['tags']) and receptor['tags'][0]['modality'] in ORPHAN_TERMS

    # ------------------------------------------------------------ classify

    def matching_tag(self, receptor, modality):
        """The receptor's best non-orphan tag with the given modality (order 1 preferred)."""
        for tag in receptor['tags']:
            if tag['modality'] == modality and tag['modality'] not in ORPHAN_TERMS:
                return tag
        return None

    def receptor_votes(self, ligand, modality):
        """One vote per receptor family (= ortholog group); orphans and other modalities never vote."""
        by_family = {}
        for receptor_id in ligand['receptor_ids']:
            receptor = self.receptors[receptor_id]
            tag = self.matching_tag(receptor, modality)
            if tag:
                by_family.setdefault(receptor['family_id'], tag['chemotype'])
        return Counter(by_family.values())

    def classify_ligands(self):
        for ligand in self.ligands.values():
            flags = set()
            modality, mol, basis = structural_modality(ligand['name'], ligand['sequence'], ligand['smiles'])
            rdkit_chem = rdkit_chemotype(mol) if mol is not None and modality in (SMALL_MOLECULE, ION) else None

            if modality is None:
                flags.add('NO_STRUCT')
                modality_votes = Counter()
                for family_id, tag in {self.receptors[r]['family_id']: self.receptors[r]['tags'][0]
                                       for r in ligand['receptor_ids']
                                       if self.receptors[r]['tags'] and not self.receptors[r]['orphan']}.items():
                    modality_votes[tag['modality']] += 1
                modality = modality_votes.most_common(1)[0][0] if modality_votes else ''

            votes = self.receptor_votes(ligand, modality) if modality else Counter()
            chemotype, source = '', 'unresolved'
            if modality == ION:
                chemotype, source = ION, 'ion (structure)'
            elif modality == POLYPEPTIDE and ligand['sequence']:
                length = len(ligand['sequence'])
                chemotype = 'Peptide' if length <= LEGACY_PEPTIDE_MAX_LEN else 'Protein'
                source = 'length (%d aa)' % length
            elif votes:
                top = votes.most_common(1)[0][1]
                tied = sorted(chem for chem, n in votes.items() if n == top)
                if len(tied) > 1:
                    flags.add('TIE')
                    chemotype = rdkit_chem if rdkit_chem in tied else tied[0]
                else:
                    chemotype = tied[0]
                source = 'receptor vote %d/%d' % (top, sum(votes.values()))
                if modality == SMALL_MOLECULE and 'NO_STRUCT' not in flags:
                    if rdkit_chem is None:
                        flags.add('RDKIT_MISS')
                    elif rdkit_chem != chemotype:
                        flags.add('RDKIT≠CHEM')
            elif modality == SMALL_MOLECULE and rdkit_chem:
                chemotype, source = rdkit_chem, 'RDKit'
                flags.add('RDKIT_ONLY')
            elif modality == POLYPEPTIDE and basis.startswith('SMILES'):
                chemotype, source = 'Peptide', 'SMILES peptide backbone'

            # the former rule above stays as the comparison value; the common-name rule decides
            legacy_chemotype, poly_key, poly_ai = chemotype, None, None
            if modality == POLYPEPTIDE:
                chemotype, source, poly_key, poly_ai = self.polypeptide_term(ligand, basis, chemotype, source, flags)
                if chemotype != legacy_chemotype:
                    flags.add('POLY_CHANGED')
            if not chemotype:
                flags.add('UNRESOLVED')

            if all(self.receptors[r]['orphan'] for r in ligand['receptor_ids']):
                flags.add('ORPHAN_ONLY')

            # curated Type vs new classification
            type_slug = ligand['type_slug']
            if modality == ION and type_slug == 'small-molecule':
                flags.add('TYPE≠MOD:ION')
            elif type_slug in TYPE_MODALITY and modality and modality != TYPE_MODALITY[type_slug]:
                flags.add('TYPE≠MOD')
            if type_slug == 'lipid' and modality == SMALL_MOLECULE and chemotype not in ('Lipid', 'Steroid'):
                flags.add('TYPE≠LIPID')
            if type_slug == 'protein' and ligand['sequence'] and chemotype == 'Peptide':
                flags.add('TYPE≠LEN')
            if type_slug == 'peptide' and chemotype == 'Protein':
                flags.add('TYPE≠CHEM')

            ligand.update({
                'modality': modality, 'chemotype': chemotype, 'basis': basis,
                'rdkit_chemotype': rdkit_chem or '', 'source': source,
                'votes': format_votes(votes), 'flags': flags,
                'ai': None,
                'legacy_chemotype': legacy_chemotype, 'poly_key': poly_key, 'poly_ai': poly_ai,
            })

    def polypeptide_term(self, ligand, basis, chemotype, source, flags):
        """(chemotype, source, AI key, AI answer) under the common-name rule.

        Below PEPTIDE_BELOW / above PROTEIN_ABOVE aa the length decides. In between, and for polypeptides without a
        sequence (SMILES-only peptides aside), the merged AI term decides; without one the former rule (chemotype,
        source as passed in) is kept. The AI key is the name without species, so species variants share one answer.
        """
        length = len(ligand['sequence'])
        if length and length < PEPTIDE_BELOW:
            return 'Peptide', 'length (%d aa)' % length, None, None
        if length > PROTEIN_ABOVE:
            return 'Protein', 'length (%d aa)' % length, None, None
        if not length and basis.startswith('SMILES'):
            return chemotype, source, None, None
        key = SPECIES_SUFFIX_RE.sub('', ligand['name'])
        if self.poly_answers is None:    # not merging: former rule, no flag
            return chemotype, source, key, None
        answer = self.poly_answers.get(key)
        if answer is None:
            flags.add('POLY_AI_MISSING')
            return chemotype, source, key, None
        term = (answer.get('ai_term') or '').strip()
        if term not in POLYPEPTIDE_TERMS:
            flags.add('POLY_AI_INVALID')
            return chemotype, source, key, answer
        flags.add('POLY_AI')
        return term, 'AI term (%s)' % ('%d aa' % length if length else 'no sequence'), key, answer

    def share_polypeptide_terms(self):
        """Species variants share one AI term: a variant outside the window follows its looked-up siblings.

        This catches stored sequences that are placeholders, e.g. FSH (Human) is stored as 9 residues while the
        mouse/rat FSH (no sequence) were looked up as Protein.
        """
        answered = {ligand['poly_key']: ligand['poly_ai'] for ligand in self.ligands.values()
                    if ligand['poly_key'] and ligand['poly_ai']}
        for ligand in self.ligands.values():
            key = SPECIES_SUFFIX_RE.sub('', ligand['name'])
            if ligand['modality'] != POLYPEPTIDE or ligand['poly_key'] or key not in answered:
                continue
            term = (answered[key].get('ai_term') or '').strip()
            if term not in POLYPEPTIDE_TERMS:
                continue
            ligand.update(poly_key=key, poly_ai=answered[key])
            ligand['flags'].add('POLY_AI')
            if term != ligand['chemotype']:
                ligand['chemotype'] = term
                ligand['source'] = 'AI term (species variant, %d aa stored)' % len(ligand['sequence'])
            if term != ligand['legacy_chemotype']:
                ligand['flags'].add('POLY_CHANGED')

    def polypeptide_stats(self):
        window = [ligand for ligand in self.ligands.values() if ligand['poly_key']]
        return OrderedDict([
            ('window', len(window)),
            ('keys', len({ligand['poly_key'] for ligand in window})),
            ('ai', sum('POLY_AI' in ligand['flags'] for ligand in window)),
            ('missing', sum('POLY_AI_MISSING' in ligand['flags'] for ligand in window)),
            ('invalid', sum('POLY_AI_INVALID' in ligand['flags'] for ligand in window)),
            ('changed', sum('POLY_CHANGED' in ligand['flags'] for ligand in self.ligands.values())),
        ])

    def flag_rows(self):
        for row in self.rows:
            ligand = self.ligands[row['ligand_id']]
            receptor = self.receptors[row['receptor_id']]
            flags = set(ligand['flags']) | receptor['flags']
            if receptor['orphan']:
                flags.add('ORPHAN_REC')
            elif receptor['tags'] and ligand['modality']:
                tag = self.matching_tag(receptor, ligand['modality'])
                if tag is None:
                    flags.add('MOD≠REC')
                else:
                    if tag is not receptor['tags'][0]:
                        flags.add('MULTI_TAG')
                    if ligand['chemotype'] and tag['chemotype'] != ligand['chemotype']:
                        flags.add('CHEM≠REC')
            row['flags'] = flags
            self.update_review(row)

    def update_review(self, row):
        row['review'] = self.review_mark(self.ligands[row['ligand_id']])

    @staticmethod
    def review_mark(ligand):
        """Agreement of the ligand modality/chemotype with the AI annotations.

        A ligand with an AI polypeptide term is judged on that term only (REVIEW_POLY when the chemotype differs);
        any other ligand on the full AI run (REVIEW when its modality/chemotype differs or it has no answer).
        """
        term = ((ligand['poly_ai'] or {}).get('ai_term') or '').strip()
        if term in POLYPEPTIDE_TERMS:
            return NO_REVIEW if ligand['chemotype'] == term else REVIEW_POLY
        if ligand['ai'] is None:
            return REVIEW if 'AI_MISSING' in ligand['flags'] else NO_REVIEW
        return NO_REVIEW if ligand['ai']['agrees'] == 'Y' else REVIEW

    # ------------------------------------------------------------------ AI

    def ai_vocabulary(self):
        return OrderedDict((modality, self.modality_chemotypes[modality])
                           for modality in (SMALL_MOLECULE, POLYPEPTIDE, ION) if modality in self.modality_chemotypes)

    @staticmethod
    def prepare_run_dir(folder):
        """Folder for new ai_input batches; one that already holds answers is never touched."""
        if glob.glob(os.path.join(folder, 'ai_output_*.json')):
            raise CommandError("%s already holds ai_output_*.json answers; pass a new run name" % folder)
        os.makedirs(folder, exist_ok=True)
        for path in glob.glob(os.path.join(folder, 'ai_input_*.json')):
            os.remove(path)

    @staticmethod
    def write_batches(folder, header, records, batch_size):
        paths = []
        for start in range(0, len(records), batch_size):
            path = os.path.join(folder, 'ai_input_%02d.json' % (start // batch_size + 1))
            with open(path, 'w', encoding='utf-8') as handle:
                json.dump(OrderedDict(list(header.items()) + [('ligands', records[start:start + batch_size])]),
                          handle, ensure_ascii=False, indent=1)
            paths.append(path)
        return paths

    @staticmethod
    def read_ai_outputs(folder, key_field):
        """key -> answer record from every ai_output_NN.json in an AI run folder ({} when there are none)."""
        answers = {}
        for path in sorted(glob.glob(os.path.join(folder, 'ai_output_*.json'))):
            with open(path, encoding='utf-8') as handle:
                for record in json.load(handle):
                    answers[record[key_field]] = record
        return answers

    def write_polypeptide_batches(self, folder):
        """One record per polypeptide name in the window (species variants together); no rule-based answer."""
        self.prepare_run_dir(folder)
        groups = OrderedDict()
        for ligand in sorted(self.ligands.values(), key=lambda l: l['name'].lower()):
            if ligand['poly_key']:
                groups.setdefault(ligand['poly_key'], []).append(ligand)
        records = []
        for key, variants in groups.items():
            sequence = max((ligand['sequence'] for ligand in variants), key=len)
            records.append(OrderedDict([
                ('key', key),
                ('variants', [OrderedDict([('ligand_id', ligand['id']), ('gtp_id', ligand['gtp_id']),
                                           ('name', ligand['name']),
                                           ('sequence_length', len(ligand['sequence']) or None)])
                              for ligand in variants]),
                ('curated_type', Counter(ligand['type'] for ligand in variants).most_common(1)[0][0]),
                ('sequence', sequence[:AI_SEQUENCE_PREVIEW] + ('...' if len(sequence) > AI_SEQUENCE_PREVIEW else '')),
                ('receptors', sorted({'%s (%s)' % (self.receptors[r]['iuphar'], self.receptors[r]['species'])
                                      for ligand in variants for r in ligand['receptor_ids']})),
            ]))
        header = OrderedDict([('task', AI_POLY_TASK), ('terms', list(POLYPEPTIDE_TERMS))])
        paths = self.write_batches(folder, header, records, AI_POLY_BATCH_SIZE)
        self.stdout.write("Wrote %d polypeptide AI batches (%d names) to %s" % (len(paths), len(records), folder))

    def write_ai_batches(self, folder):
        """Distinct ligands for the full AI pass. The deterministic proposal is left out on purpose."""
        self.prepare_run_dir(folder)
        records = []
        for ligand in self.ligands.values():
            receptors = []
            for receptor_id in ligand['receptor_ids']:
                receptor = self.receptors[receptor_id]
                receptors.append({
                    'receptor': '%s (%s, %s)' % (receptor['iuphar'], receptor['gene'], receptor['species']),
                    'receptor_classification': '; '.join('%s / %s' % (t['modality'], t['chemotype'])
                                                         for t in receptor['tags']),
                })
            sequence = ligand['sequence']
            records.append(OrderedDict([
                ('ligand_id', ligand['id']),
                ('gtp_id', ligand['gtp_id']),
                ('name', ligand['name']),
                ('curated_type', ligand['type']),
                ('sequence_length', len(sequence)),
                ('sequence', sequence[:AI_SEQUENCE_PREVIEW] + ('...' if len(sequence) > AI_SEQUENCE_PREVIEW else '')),
                ('smiles', ligand['smiles']),
                ('receptors', receptors),
            ]))
        paths = self.write_batches(folder, OrderedDict([('vocabulary', self.ai_vocabulary())]), records, AI_BATCH_SIZE)
        self.stdout.write("Wrote %d full AI batches (%d ligands) to %s" % (len(paths), len(records), folder))

    def merge_ai(self, folder):
        answers = {int(key): record for key, record in self.read_ai_outputs(folder, 'ligand_id').items()}
        if not answers:
            raise CommandError("--merge-ai: no ai_output_*.json files in %s" % folder)

        stats = Counter(total=len(self.ligands))
        for ligand in self.ligands.values():
            answer = answers.get(ligand['id'])
            if answer is None:
                ligand['flags'].add('AI_MISSING')
                stats['missing'] += 1
                continue
            modality = (answer.get('ai_modality') or '').strip()
            chemotype = (answer.get('ai_chemotype') or '').strip()
            # compared in the receptor classification terms (Aminergic = Monoamine, Nucleotide = Other, ...)
            terms = receptor_terms(modality, chemotype)
            agrees = terms == receptor_terms(ligand['modality'], ligand['chemotype'])
            ligand['ai'] = {
                'modality': modality, 'chemotype': chemotype, 'terms': terms,
                'confidence': (answer.get('confidence') or '').strip(),
                'agrees': 'Y' if agrees else 'N',
                'reasoning': (answer.get('reasoning') or '').strip(),
            }
            stats['merged'] += 1
            if self.chemotype_modality.get(chemotype) != modality:
                ligand['flags'].add('AI_INVALID')
                stats['invalid'] += 1
            if not agrees:
                ligand['flags'].add('AI≠PROPOSED')
                stats['disagree'] += 1
            else:
                stats['agree'] += 1
        unknown = set(answers) - set(self.ligands)
        if unknown:
            self.stdout.write("AI answers for ligand ids not in the table (ignored): %s" % sorted(unknown))

        ai_flags = {'AI_MISSING', 'AI_INVALID', 'AI≠PROPOSED'}
        for row in self.rows:
            row['flags'] |= self.ligands[row['ligand_id']]['flags'] & ai_flags
            self.update_review(row)
        return stats

    def ai_values(self, ligand):
        ai = ligand['ai']
        if not ai:
            return ['', '', '', '', '']
        show_reasoning = ai['agrees'] == 'N' or bool(ligand['flags'] & WEAK_SOURCE_FLAGS)
        return list(ai['terms']) + [ai['confidence'], ai['agrees'], ai['reasoning'] if show_reasoning else '']

    # --------------------------------------------------------------- excel

    def save_excel(self, path):
        workbook = xlsxwriter.Workbook(path, {'strings_to_numbers': False, 'strings_to_urls': False,
                                              'strings_to_formulas': False})
        self.formats = {
            'title': workbook.add_format({'bold': True, 'font_size': 13}),
            'bold': workbook.add_format({'bold': True}),
            'header': workbook.add_format({'bold': True, 'text_wrap': True, 'valign': 'top',
                                           'bottom': 1, 'bg_color': '#F2F2F2'}),
            'review': workbook.add_format({'bg_color': '#FADBD8'}),
            'review_poly': workbook.add_format({'bg_color': '#F8CBAD'}),
            'new': workbook.add_format({'bold': True, 'bg_color': '#E8F1FB'}),
        }
        self.section_formats = {
            'RECEPTOR': workbook.add_format({'bold': True, 'align': 'center', 'bg_color': '#D9D9D9', 'border': 1}),
            'PHYSIOLOGICAL LIGANDS': workbook.add_format({'bold': True, 'align': 'center', 'bg_color': '#C5D9F1', 'border': 1}),
            'AI SUGGESTION': workbook.add_format({'bold': True, 'align': 'center', 'bg_color': '#E2EFDA', 'border': 1}),
            'AI POLYPEPTIDE TERM': workbook.add_format({'bold': True, 'align': 'center', 'bg_color': '#FFF2CC',
                                                        'border': 1}),
        }
        self.write_rows_sheet(workbook)
        self.write_ligands_sheet(workbook)
        self.write_summary_sheet(workbook)
        self.write_rules_sheet(workbook)
        workbook.close()

    def write_cell(self, sheet, row, col, value, cell_format=None):
        if value is None or value == '':
            sheet.write_blank(row, col, None, cell_format)
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            sheet.write_number(row, col, value, cell_format)
        else:
            sheet.write_string(row, col, str(value), cell_format)

    def write_table(self, sheet, sections, records, new_columns=()):
        """sections: [(section title, [(header, width), ...]), ...]; records: [(values, review), ...]"""
        col = 0
        headers = []
        for title, columns in sections:
            if len(columns) > 1:
                sheet.merge_range(0, col, 0, col + len(columns) - 1, title, self.section_formats[title])
            else:
                sheet.write_string(0, col, title, self.section_formats[title])
            for header, width in columns:
                sheet.set_column(col, col, width)
                headers.append(header)
                col += 1
        for i, header in enumerate(headers):
            sheet.write_string(1, i, header, self.formats['header'])
        new_columns = {headers.index(h) for h in new_columns}
        for r, values in enumerate(records, start=2):
            for c, value in enumerate(values):
                self.write_cell(sheet, r, c, value, self.formats['new'] if c in new_columns else None)
        last_row = max(len(records) + 1, 2)
        review_col = xl_col_to_name(headers.index('Review'))
        sheet.conditional_format(2, 0, last_row, len(headers) - 1, {
            'type': 'formula', 'criteria': '=$%s3="%s"' % (review_col, REVIEW), 'format': self.formats['review']})
        sheet.conditional_format(2, 0, last_row, len(headers) - 1, {
            'type': 'formula', 'criteria': '=$%s3="%s"' % (review_col, REVIEW_POLY),
            'format': self.formats['review_poly']})
        sheet.autofilter(1, 0, last_row, len(headers) - 1)
        sheet.set_row(1, 30)

    def ai_columns(self):
        return [('AI modality category', 14), ('AI modality', 22), ('AI confidence', 12),
                ('AI agrees', 9), ('AI reasoning', 60)]

    def poly_columns(self):
        return [(LEGACY_COLUMN, 14), ('AI term', 10), ('AI term confidence', 11), ('AI mature length', 9),
                ('AI term web-checked', 10), ('AI term reasoning', 60)]

    def poly_values(self, ligand):
        """Former-rule chemotype for every polypeptide; the AI answer for the ones that were looked up."""
        legacy = (ligand['legacy_chemotype'] or '-') if ligand['modality'] == POLYPEPTIDE else ''
        ai = ligand['poly_ai']
        if not ai:
            return [legacy, '', '', '', '', '']
        mature = ai.get('mature_length')
        return [legacy, (ai.get('ai_term') or '').strip(), (ai.get('confidence') or '').strip(),
                mature if isinstance(mature, (int, float)) and not isinstance(mature, bool) else str(mature or ''),
                'Y' if ai.get('web_checked') else 'N', (ai.get('reasoning') or '').strip()]

    def write_rows_sheet(self, workbook):
        sheet = workbook.add_worksheet('Physiological ligands')
        sections = [
            ('RECEPTOR', [('Class', 8), ('Receptor family', 22), ('UniProt', 10), ('IUPHAR', 18),
                          ('Gene', 10), ('Species', 9)]),
            ('PHYSIOLOGICAL LIGANDS', [('Ligand', 30), ('GPCRdb ID', 10), ('GtP ID', 8), ('GtP classification', 12),
                                       ('Potency ranking', 9), (COL_CATEGORY, 15), (COL_MODALITY, 24),
                                       ('Review', 8), ('Sequence', 22), ('SMILES', 22), ('InChIKey', 16)]),
            ('AI SUGGESTION', self.ai_columns()),
            ('AI POLYPEPTIDE TERM', self.poly_columns()),
        ]
        records = []
        for row in self.rows:
            ligand = self.ligands[row['ligand_id']]
            receptor = self.receptors[row['receptor_id']]
            records.append([
                receptor['class'], receptor['receptor_family'], receptor['uniprot'], receptor['iuphar'],
                receptor['gene'], receptor['species'],
                ligand['name'], ligand['id'], ligand['gtp_id'], row['status'], row['potency'],
            ] + list(receptor_terms(ligand['modality'], ligand['chemotype'])) + [
                row['review'], ligand['sequence'], ligand['smiles'], ligand['inchikey'],
            ] + self.ai_values(ligand) + self.poly_values(ligand))
        self.write_table(sheet, sections, records, new_columns=(COL_CATEGORY, COL_MODALITY))
        sheet.freeze_panes(2, 3)

    def write_ligands_sheet(self, workbook):
        sheet = workbook.add_worksheet('Ligands')
        sections = [
            ('PHYSIOLOGICAL LIGANDS', [('Ligand', 30), ('GPCRdb ID', 10), ('GtP ID', 8), (COL_CATEGORY, 15),
                                       (COL_MODALITY, 24), ('Review', 8), ('Sequence length', 9),
                                       ('Sequence', 22), ('SMILES', 22), ('InChIKey', 16), ('Receptors', 40)]),
            ('AI SUGGESTION', self.ai_columns()),
            ('AI POLYPEPTIDE TERM', self.poly_columns()),
        ]
        records = []
        for ligand in sorted(self.ligands.values(), key=lambda l: l['name'].lower()):
            receptors = sorted({'%s (%s)' % (self.receptors[r]['uniprot'], self.receptors[r]['species'])
                                for r in ligand['receptor_ids']})
            records.append([
                ligand['name'], ligand['id'], ligand['gtp_id'],
            ] + list(receptor_terms(ligand['modality'], ligand['chemotype'])) + [
                self.review_mark(ligand), len(ligand['sequence']) or '', ligand['sequence'], ligand['smiles'],
                ligand['inchikey'], ', '.join(receptors),
            ] + self.ai_values(ligand) + self.poly_values(ligand))
        self.write_table(sheet, sections, records, new_columns=(COL_CATEGORY, COL_MODALITY))
        sheet.freeze_panes(2, 1)

    def write_summary_sheet(self, workbook):
        sheet = workbook.add_worksheet('Summary')
        bold, title = self.formats['bold'], self.formats['title']
        sheet.set_column(0, 0, 30)
        sheet.set_column(1, 3, 12)
        sheet.set_column(4, 4, 90)
        r = 0
        sheet.write_string(r, 0, 'Physiological ligands - ligand classification', title)
        r += 2
        species = Counter(self.receptors[row['receptor_id']]['species'] for row in self.rows)
        via = Counter(re.sub(r' \(.*\)$| [A-Z0-9_]+$', '', rec['via']) for rec in self.receptors.values())
        totals = [
            ('Rows (ligand-receptor pairs)', len(self.rows)),
            ('Distinct ligands', len(self.ligands)),
            ('Distinct receptors', len(self.receptors)),
            ('Rows for review - red (differs from the AI suggestion)',
             sum(1 for row in self.rows if row['review'] == REVIEW)),
            ('Rows for review - orange (differs from the AI polypeptide term)',
             sum(1 for row in self.rows if row['review'] == REVIEW_POLY)),
        ] + [('Rows - %s' % sp, n) for sp, n in species.most_common()] \
          + [('Receptors classified via %s' % v, n) for v, n in via.most_common()]
        for label, value in totals:
            sheet.write_string(r, 0, label)
            sheet.write_number(r, 1, value)
            r += 1
        if self.ai_stats:
            r += 1
            sheet.write_string(r, 0, 'AI suggestion', bold)
            r += 1
            for key in ('total', 'merged', 'missing', 'invalid', 'agree', 'disagree'):
                sheet.write_string(r, 0, 'Ligands - AI %s' % key)
                sheet.write_number(r, 1, self.ai_stats[key])
                r += 1
        r += 1
        sheet.write_string(r, 0, 'AI polypeptide term (%d-%d aa or no sequence)' % (PEPTIDE_BELOW, PROTEIN_ABOVE), bold)
        r += 1
        labels = OrderedDict([('window', 'Ligands looked up'), ('keys', 'Distinct names (AI keys)'),
                              ('ai', 'Ligands with an AI term'), ('missing', 'Ligands without an AI term'),
                              ('invalid', 'Ligands with an invalid AI term'),
                              ('changed', 'Ligands changed vs the former rule')])
        for key, value in self.polypeptide_stats().items():
            sheet.write_string(r, 0, labels[key])
            sheet.write_number(r, 1, value)
            r += 1

        r += 1
        for c, header in enumerate(['%s / %s' % (COL_CATEGORY, COL_MODALITY), 'Ligands', 'Rows']):
            sheet.write_string(r, c, header, self.formats['header'])
        r += 1
        terms = {l['id']: tuple(t or '-' for t in receptor_terms(l['modality'], l['chemotype']))
                 for l in self.ligands.values()}
        ligand_counts = Counter(terms.values())
        row_counts = Counter(terms[row['ligand_id']] for row in self.rows)
        for (modality, chemotype), n in sorted(ligand_counts.items(), key=lambda x: (x[0][0], -x[1])):
            sheet.write_string(r, 0, '%s / %s' % (modality, chemotype))
            sheet.write_number(r, 1, n)
            sheet.write_number(r, 2, row_counts[(modality, chemotype)])
            r += 1

    def write_rules_sheet(self, workbook):
        sheet = workbook.add_worksheet('Rules')
        bold, title = self.formats['bold'], self.formats['title']
        sheet.set_column(0, 0, 28)
        sheet.set_column(1, 1, 100)
        lines = [
            ('Ligand classification rules', None, title),
            ('', None, None),
            ('1. Modality (from the ligand itself)', None, bold),
            ('Polypeptide', 'Has a sequence, or SMILES with a >= 3-residue peptide backbone', None),
            ('Ion', 'Single heavy atom, or no SMILES and a name like Ca2+ / Zn2+ / H+', None),
            ('Small molecule', 'Any other parseable SMILES (largest fragment)', None),
            ('(no structure)', 'Modality = majority of the non-orphan receptors; flagged NO_STRUCT', None),
            ('', None, None),
            ('2. Chemotype', None, bold),
            ('Ion', 'Always Ion', None),
            ('Polypeptide', '< %d aa -> Peptide; > %d aa -> Protein; %d-%d aa, or no sequence, -> the term the ligand '
                            'is most commonly called by (AI lookup, AI POLYPEPTIDE TERM columns; species variants share '
                            'one answer). SMILES-only peptides: receptor vote. Former rule, kept as "%s": <= %d aa '
                            'Peptide, else Protein, receptor vote without a sequence' % (
                                PEPTIDE_BELOW, PROTEIN_ABOVE, PEPTIDE_BELOW, PROTEIN_ABOVE, LEGACY_COLUMN,
                                LEGACY_PEPTIDE_MAX_LEN), None),
            ('Small molecule', 'Majority vote of its receptors with the same modality; RDKit rule when no receptor votes', None),
            ('Receptor vote', 'One vote per receptor family (human/rat/mouse orthologs vote once); orphans never vote; '
                              'multi-tag receptors use the tag with the ligand modality, order 1 first; ties -> RDKit if tied, else alphabetical', None),
            ('Rat/mouse receptors', 'Classification only covers human receptors: taken from the human ortholog (same receptor-level '
                                    'family), else from the human paralogs (parent family) if they all agree', None),
            ('', None, None),
            ('3. RDKit structural chemotype (ordered, first match wins)', None, bold),
        ] + [(chem, rule, None) for chem, rule in RDKIT_RULES_DOC] + [
            ('', None, None),
            ('4. Output terms: Modality category / Modality (receptor classification terminology)', None, bold),
            ('Small molecule', 'Small mol – Monoamine (Aminergic), Small mol – Amino acid, Small mol – Lipid, Small mol – '
                               'Monoatomic ion (Ion), Small mol – Other (any other chemotype: Nucleotide, Steroid, '
                               'Melatonin, Alicarboxylic acid, ..., or unresolved)', None),
            ('Polypeptide', 'Peptide, Protein', None),
            (POLYSACCHARIDE, POLYSACCHARIDE, None),
            ('', None, None),
            ('5. Row colours (Review column)', None, bold),
            ('Orange ("%s")' % REVIEW_POLY, 'Polypeptide with an AI polypeptide term: the Modality differs from it. '
                                            'This term outranks the AI suggestion, which is then ignored', None),
            ('Red ("%s")' % REVIEW, 'Any other ligand: its Modality category / Modality differs from the AI suggestion '
                                    '(compared in the terms above), or the AI suggestion has no answer for it', None),
            ('No colour ("%s")' % NO_REVIEW, 'Agrees with the AI annotation that applies', None),
        ]
        for r, (label, text, cell_format) in enumerate(lines):
            if label:
                sheet.write_string(r, 0, label, cell_format)
            if text:
                sheet.write_string(r, 1, text)
