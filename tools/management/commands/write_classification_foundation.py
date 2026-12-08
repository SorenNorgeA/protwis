"""Write the classification foundation files that the build loads.

1. gpcrdb_data/protein_data/ClassificationV2.xlsx: the receptor classification, one row per modality of each
   receptor (ClassificationV2's 9 columns). Taken from Receptor_classification_v2.xlsx (written by
   classify_receptor_modality, the final rule-based decision), without its review columns, and with the curated
   decisions in RECEPTOR_DECISIONS applied on top. Loaded into ProteinFamilyClassification by
   build_classification_annotations ("Modality" = chemotype, "Modality category" = modality).
   PATCH (temporary): the receptor families of the receptors in RECEPTOR_FAMILY_PATCHES, and the classes and
   receptor families of those in RECEPTOR_CLASS_PATCHES (build command patch_receptor_families, which moves them in
   the database) replace the ones from proteins_and_families.txt.
2. gpcrdb_data/ligand_data/Physiological_ligand_classification.xlsx:
   - 'Classification': the per-ligand classification of the physiological ligands, keyed by GtP ligand ID (GPCRdb
     ligand ids change between builds). Taken from the 'Ligands' sheet of physiological_ligands_classification_v2.xlsx
     (export_physiological_ligands_classification). Loaded into LigandClassification.
   - 'Receptor ligands': the curated GtP status of each ligand at each receptor (Principal, Secondary, Proposed
     principal, ...), from Ligand_classification.xlsx (propose_ligand_classification), and whether GtP states that
     status outright ("GtP explicit"; not for potency-derived statuses and our proposals), with the curated
     decisions in STATUS_DECISIONS applied on top. Loaded into PhysiologicalLigandStatus.
   Both are loaded by build_ligand_classification.

The existing ClassificationV2.xlsx is backed up once (to data/ligand_classification) and then rewritten in place, so
its styling and Excel table are kept. Re-running gives the same result: only the two inputs above are read.

    python manage.py write_classification_foundation
"""
from django.core.management.base import BaseCommand, CommandError

from build.management.commands.build_ligand_classification import (
    DEFAULT_FILENAME as LIGAND_CLASSIFICATION_XLSX, SHEET as LIGAND_SHEET, COL_GTP_ID, COL_LIGAND, COL_MODALITY,
    COL_CATEGORY, STATUS_SHEET, COL_UNIPROT, COL_SPECIES, COL_STATUS, COL_EXPLICIT, SPECIES_SUFFIX)
# PATCH: remove with patch_receptor_families when proteins_and_families.txt is rebuilt as the source (early 2027)
from build.management.commands.patch_receptor_families import RECEPTOR_CLASS_PATCHES, RECEPTOR_FAMILY_PATCHES
from tools.management.commands.annotate_physiological_ligand_status import DATA_DIR, SUGGESTED_FILL
from tools.management.commands.classify_receptor_modality import (
    CLASSIFICATION_XLSX, OUTPUT_V2_XLSX as RECEPTOR_V2_XLSX)
from tools.management.commands.export_physiological_ligands_classification import (
    OUTPUT_XLSX as LIGAND_EXPORT_XLSX)
from tools.management.commands.propose_ligand_classification import (
    OUTPUT_XLSX as LIGAND_STATUS_XLSX, PROPOSAL_FILL)

from collections import Counter, OrderedDict
from copy import copy
import os
import shutil

import openpyxl
from openpyxl.styles import Alignment, Font
from openpyxl.worksheet.table import Table, TableStyleInfo

MONOATOMIC_ION = 'Small mol – Monoatomic ion'
LIPID = 'Small mol – Lipid'

# Curated decisions on top of the rule-based Receptor_classification_v2.xlsx: UniProt name -> the receptor's
# modalities in order (order 1 first). Each replaces all rows of that receptor.
RECEPTOR_DECISIONS = OrderedDict([
    # Proton-sensing receptors. Protons (H+) are monoatomic ions, as Ca2+ for CASR.
    ('GPR4', [MONOATOMIC_ION]),
    ('GPR65', [MONOATOMIC_ION]),
    ('GPR68', [MONOATOMIC_ION]),
    # Also proton-sensing, though its family is the Class A orphans (RECEPTOR_FAMILY_PATCHES); keeps its lipid
    # ligand (9-HODE) as the order-2 modality
    ('GP132', [MONOATOMIC_ION, LIPID]),
    # A Class F orphan until there is more evidence for an oxysterol receptor family (RECEPTOR_FAMILY_PATCHES); its
    # ligands are sterols
    ('SMO', [LIPID]),
])

# Curated decisions on top of the statuses in Ligand_classification.xlsx: (UniProt name, GtP ligand ID) -> status,
# applied to the receptor's rows of every species and marked not GtP explicit (our decision).
STATUS_DECISIONS = OrderedDict([
    # CASR is a monoatomic ion receptor: Ca2+ is its principal ligand, not D-tryptophan (a principal derived from a
    # GtP potency statement)
    (('CASR', 707), 'Principal'),    # Ca2+
    (('CASR', 717), 'Secondary'),    # D-tryptophan
])

# Renamed sense categories (old name in the receptor review workbook -> name in ClassificationV2)
SENSE_RENAMES = {'Vision': 'Sight'}
# Renamed modality terms, in both the Modality and the Modality category column (old name in the receptor review
# workbook -> name in ClassificationV2): receptors without a known physiological ligand (user, 2026-12-08)
MODALITY_RENAMES = {'Orphan': 'Unknown'}

# Columns (1-based) shared by ClassificationV2.xlsx and Receptor_classification_v2.xlsx
C_UNIPROT, C_GENE, C_FAMILY, C_MODALITY, C_MODALITY_ORDER, C_CATEGORY, C_CATEGORY_ORDER, C_CLASS, C_SENSE = range(1, 10)
N_COLUMNS = 9
V2_TABLE = 'Table1'
BACKUP_XLSX = 'ClassificationV2_before_2026-11-28.xlsx'

LIGAND_HEADERS = [(COL_GTP_ID, 10), (COL_LIGAND, 45), (COL_MODALITY, 28), (COL_CATEGORY, 22)]
STATUS_HEADERS = [(COL_UNIPROT, 12), (COL_SPECIES, 10), (COL_GTP_ID, 10), (COL_LIGAND, 45), (COL_STATUS, 20),
                  (COL_EXPLICIT, 12)]
STATUSES = {'Principal', 'Secondary', 'Proposed principal', 'Proposed secondary', 'Proposed'}


class Command(BaseCommand):
    help = 'Write ClassificationV2.xlsx and Physiological_ligand_classification.xlsx (the classification build inputs).'

    def add_arguments(self, parser):
        parser.add_argument('--receptors', default=os.path.join(DATA_DIR, RECEPTOR_V2_XLSX),
                            help='Rule-based receptor classification (default: %(default)s)')
        parser.add_argument('--ligands', default=os.path.join(DATA_DIR, LIGAND_EXPORT_XLSX),
                            help="Ligand export, its 'Ligands' sheet is used (default: %(default)s)")
        parser.add_argument('--statuses', default=os.path.join(DATA_DIR, LIGAND_STATUS_XLSX),
                            help='Curated GtP status per receptor and ligand (default: %(default)s)')
        parser.add_argument('--classification', default=CLASSIFICATION_XLSX,
                            help='Receptor foundation file, rewritten in place (default: %(default)s)')
        parser.add_argument('--ligand-output', default=LIGAND_CLASSIFICATION_XLSX,
                            help='Ligand foundation file (default: %(default)s)')
        parser.add_argument('--backup', default=os.path.join(DATA_DIR, BACKUP_XLSX),
                            help='Copy of the receptor foundation file made before the first rewrite (default: %(default)s)')

    def handle(self, *args, **options):
        receptor_rows = self.read_receptor_rows(options['receptors'])
        receptor_rows = self.apply_decisions(receptor_rows)
        receptor_rows = self.apply_family_patches(receptor_rows)
        self.check_receptor_rows(receptor_rows)
        ligand_rows = self.read_ligand_rows(options['ligands'])
        self.check_ligand_rows(ligand_rows, receptor_rows)
        status_rows = self.read_status_rows(options['statuses'])
        status_rows = self.apply_status_decisions(status_rows)
        self.check_status_rows(status_rows, ligand_rows)

        if not os.path.exists(options['backup']):
            shutil.copy2(options['classification'], options['backup'])
            self.stdout.write('Backed up %s to %s' % (options['classification'], options['backup']))
        self.write_receptors(options['classification'], receptor_rows)
        self.write_ligands(options['ligand_output'], ligand_rows, status_rows)

        receptors = len({row[C_UNIPROT - 1] for row in receptor_rows})
        self.stdout.write('Wrote %s: %d rows, %d receptors' % (options['classification'], len(receptor_rows), receptors))
        self.stdout.write('Wrote %s: %d ligands, %d receptor-ligand statuses' % (
            options['ligand_output'], len(ligand_rows), len(status_rows)))
        for (status, explicit), count in sorted(Counter((row[4], row[5]) for row in status_rows).items()):
            self.stdout.write('  %-20s GtP explicit %-3s %d' % (status, explicit, count))
        for (category, modality), count in sorted(Counter(
                (row[C_CATEGORY - 1], row[C_MODALITY - 1]) for row in receptor_rows
                if row[C_MODALITY_ORDER - 1] == 1).items()):
            self.stdout.write('  order 1  %-16s %-28s %d' % (category, modality, count))

    def read_receptor_rows(self, path):
        sheet = openpyxl.load_workbook(path, data_only=True)['Classification']
        rows = []
        renamed = Counter()
        renamed_modalities = Counter()
        for values in sheet.iter_rows(min_row=2, max_col=N_COLUMNS, values_only=True):
            if values[C_UNIPROT - 1]:
                row = list(values)
                if row[C_SENSE - 1] in SENSE_RENAMES:
                    renamed[row[C_SENSE - 1]] += 1
                    row[C_SENSE - 1] = SENSE_RENAMES[row[C_SENSE - 1]]
                for column, label in ((C_MODALITY, 'Modality'), (C_CATEGORY, 'Modality category')):
                    if row[column - 1] in MODALITY_RENAMES:
                        renamed_modalities[(label, row[column - 1])] += 1
                        row[column - 1] = MODALITY_RENAMES[row[column - 1]]
                rows.append(row)
        for old, count in sorted(renamed.items()):
            self.stdout.write('Sense %s -> %s: %d rows' % (old, SENSE_RENAMES[old], count))
        for (label, old), count in sorted(renamed_modalities.items()):
            self.stdout.write('%s %s -> %s: %d rows' % (label, old, MODALITY_RENAMES[old], count))
        return rows

    def apply_decisions(self, rows):
        """Replace the rows of each receptor in RECEPTOR_DECISIONS, keeping its position and its other columns."""
        category_of = {}
        for row in rows:
            category_of.setdefault(row[C_MODALITY - 1], set()).add(row[C_CATEGORY - 1])
        ambiguous = {modality: categories for modality, categories in category_of.items() if len(categories) > 1}
        if ambiguous:
            raise CommandError('Modalities in more than one category: %s' % ambiguous)

        missing = set(RECEPTOR_DECISIONS) - {row[C_UNIPROT - 1] for row in rows}
        if missing:
            raise CommandError('RECEPTOR_DECISIONS receptors not in the receptor file: %s' % sorted(missing))

        result = []
        done = set()
        for row in rows:
            uniprot = row[C_UNIPROT - 1]
            if uniprot not in RECEPTOR_DECISIONS:
                result.append(row)
                continue
            if uniprot in done:
                continue
            done.add(uniprot)
            categories = []
            for order, modality in enumerate(RECEPTOR_DECISIONS[uniprot], start=1):
                if modality not in category_of:
                    raise CommandError('%s: unknown modality %r' % (uniprot, modality))
                category = next(iter(category_of[modality]))
                if category not in categories:
                    categories.append(category)
                new = list(row)
                new[C_MODALITY - 1] = modality
                new[C_MODALITY_ORDER - 1] = order
                new[C_CATEGORY - 1] = category
                # the order of the category's first modality, as in ClassificationV2
                new[C_CATEGORY_ORDER - 1] = categories.index(category) + 1
                result.append(new)
            self.stdout.write('Decision %s: %s' % (uniprot, ', '.join(
                '%d %s' % (order, modality) for order, modality in enumerate(RECEPTOR_DECISIONS[uniprot], start=1))))
        return result

    def apply_family_patches(self, rows):
        """PATCH (temporary): the receptor family of each receptor in RECEPTOR_FAMILY_PATCHES, and the class and
        receptor family of each receptor in RECEPTOR_CLASS_PATCHES, as patch_receptor_families sets them in the
        database (proteins_and_families.txt still has the old ones)."""
        # UniProt name -> (class or None for its own, receptor family)
        patches = OrderedDict(
            (uniprot, (None, family)) for uniprot, (_ligand_type, family) in RECEPTOR_FAMILY_PATCHES.items())
        patches.update(
            (uniprot, (class_name, family))
            for uniprot, (_slug, class_name, _ligand_type, family) in RECEPTOR_CLASS_PATCHES.items())
        missing = set(patches) - {row[C_UNIPROT - 1] for row in rows}
        if missing:
            raise CommandError('Patched receptors not in the receptor file: %s' % sorted(missing))
        changes = OrderedDict()
        for row in rows:
            uniprot = row[C_UNIPROT - 1]
            if uniprot not in patches:
                continue
            class_name, family = patches[uniprot]
            for col, label, value in ((C_CLASS, 'Class', class_name), (C_FAMILY, 'Family', family)):
                if value is None:
                    continue
                if row[col - 1] != value:
                    changes[(label, uniprot)] = (row[col - 1], value)
                row[col - 1] = value
        for (label, uniprot), (old, new) in changes.items():
            self.stdout.write('%s patch %s: %s -> %s' % (label, uniprot, old, new))
        return rows

    def check_receptor_rows(self, rows):
        """Every receptor has exactly one order-1 modality (its primary); later orders may tie (AGRG1 has two
        order-2 modalities in ClassificationV2)."""
        orders = OrderedDict()
        for row in rows:
            for col in (C_MODALITY, C_MODALITY_ORDER, C_CATEGORY, C_CATEGORY_ORDER, C_CLASS, C_SENSE):
                if row[col - 1] in (None, ''):
                    raise CommandError('%s: empty column %d' % (row[C_UNIPROT - 1], col))
            orders.setdefault(row[C_UNIPROT - 1], []).append(row[C_MODALITY_ORDER - 1])
        for uniprot, values in orders.items():
            if values.count(1) != 1 or any(not isinstance(value, int) or value < 1 for value in values):
                raise CommandError('%s: modality orders %s need exactly one order 1' % (uniprot, values))
            if len(set(values)) != len(values):
                self.stdout.write('Note: %s has tied modality orders %s' % (uniprot, values))

    @staticmethod
    def read_ligand_rows(path):
        sheet = openpyxl.load_workbook(path, data_only=True)['Ligands']
        values = sheet.iter_rows(min_row=2, values_only=True)    # row 1: section titles, row 2: headers
        headers = [str(header).replace('\n', ' ') if header else header for header in next(values)]
        index = {header: i for i, header in enumerate(headers)}
        try:
            columns = [index['GtP ID'], index['Ligand'], index['Modality'], index['Modality category']]
        except KeyError as missing:
            raise CommandError("%s 'Ligands' sheet has no column %s" % (path, missing))
        rows = []
        for row in values:
            if not row[columns[0]]:
                continue
            gtp_id = str(row[columns[0]]).strip()
            rows.append([int(gtp_id) if gtp_id.isdigit() else gtp_id] + [row[i] for i in columns[1:]])
        return sorted(rows, key=lambda row: str(row[1]).lower())

    @staticmethod
    def check_ligand_rows(ligand_rows, receptor_rows):
        duplicates = [gtp_id for gtp_id, count in Counter(row[0] for row in ligand_rows).items() if count > 1]
        if duplicates:
            raise CommandError('Duplicate GtP IDs in the ligand export: %s' % duplicates)
        receptor_terms = {(row[C_MODALITY - 1], row[C_CATEGORY - 1]) for row in receptor_rows}
        unknown = sorted({(row[2], row[3]) for row in ligand_rows} - receptor_terms, key=str)
        if unknown:
            raise CommandError('Ligand modality/category pairs not used by any receptor: %s' % unknown)

    @staticmethod
    def read_status_rows(path):
        """[UniProt, Species, GtP ID, Ligand, GtP classification, GtP explicit] per receptor and ligand.

        GtP explicit = the status is what GtP states. Not explicit: statuses filled from a GtP potency statement
        (annotate_physiological_ligand_status, SUGGESTED_FILL) and our proposals (propose_ligand_classification,
        PROPOSAL_FILL); the workbook marks them only by the cell's fill."""
        not_explicit = {fill.fgColor.rgb[-6:].upper() for fill in (SUGGESTED_FILL, PROPOSAL_FILL)}
        sheet = openpyxl.load_workbook(path, data_only=True)['Physiological ligands']
        cells = sheet.iter_rows(min_row=2)    # row 1: section titles, row 2: headers
        headers = [str(cell.value).replace('\n', ' ') if cell.value else cell.value for cell in next(cells)]
        index = {header: i for i, header in enumerate(headers)}
        try:
            columns = [index[name] for name in ('UniProt', 'Species', 'GtP ID', 'Ligand', 'GtP classification')]
        except KeyError as missing:
            raise CommandError("%s 'Physiological ligands' sheet has no column %s" % (path, missing))
        rows = []
        for row in cells:
            if not row[columns[0]].value:
                continue
            gtp_id = str(row[columns[2]].value).strip()
            status = row[columns[4]]
            rgb = status.fill.fgColor.rgb if status.fill and status.fill.fill_type else None
            fill = rgb[-6:].upper() if isinstance(rgb, str) else None
            rows.append([row[columns[0]].value, row[columns[1]].value, int(gtp_id) if gtp_id.isdigit() else gtp_id,
                         row[columns[3]].value, status.value, 'No' if fill in not_explicit else 'Yes'])
        return sorted(rows, key=lambda row: (str(row[0]), str(row[1]), str(row[3]).lower()))

    def apply_status_decisions(self, status_rows):
        """Set the status of each (UniProt name, GtP ID) in STATUS_DECISIONS on its rows of every species, as not GtP
        explicit."""
        matched = set()
        for row in status_rows:
            key = (row[0], row[2])
            if key not in STATUS_DECISIONS:
                continue
            matched.add(key)
            self.stdout.write('Status decision %s %s (%s): %s -> %s' % (
                row[0], row[3], row[1], row[4], STATUS_DECISIONS[key]))
            row[4] = STATUS_DECISIONS[key]
            row[5] = 'No'
        missing = set(STATUS_DECISIONS) - matched
        if missing:
            raise CommandError('STATUS_DECISIONS pairs not in the status file: %s' % sorted(missing))
        return status_rows

    @staticmethod
    def check_status_rows(status_rows, ligand_rows):
        ligand_ids = {row[0] for row in ligand_rows}
        problems = []
        for uniprot, species, gtp_id, ligand, status, _explicit in status_rows:
            if species not in SPECIES_SUFFIX:
                problems.append('%s (%s): unknown species' % (uniprot, species))
            if gtp_id not in ligand_ids:
                problems.append('%s %s: GtP ID %s has no ligand classification' % (uniprot, ligand, gtp_id))
            if status not in STATUSES:
                problems.append('%s %s: unknown status %r' % (uniprot, ligand, status))
        duplicates = [key for key, count in Counter((row[0], row[1], row[2]) for row in status_rows).items() if count > 1]
        problems += ['duplicate receptor-ligand pair %s' % (key,) for key in duplicates]
        if problems:
            raise CommandError('Status rows:\n  ' + '\n  '.join(problems[:20]))

    @staticmethod
    def write_receptors(path, rows):
        """Rewrite the data rows of the existing workbook, keeping its header, column widths and Excel table."""
        workbook = openpyxl.load_workbook(path)
        sheet = workbook['Classification']
        table = sheet.tables[V2_TABLE]
        template = [copy(sheet.cell(2, col)._style) for col in range(1, N_COLUMNS + 1)]

        last_row = len(rows) + 1
        for row_index in range(2, max(sheet.max_row, last_row) + 1):
            values = rows[row_index - 2] if row_index <= last_row else [None] * N_COLUMNS
            for col in range(1, N_COLUMNS + 1):
                cell = sheet.cell(row_index, col)
                cell.value = values[col - 1]
                cell._style = copy(template[col - 1])

        # Widen the table (and its own filter range); never add a sheet autofilter, Excel then reports the file
        # as corrupt
        table.ref = 'A1:I%d' % last_row
        if table.autoFilter is not None:
            table.autoFilter.ref = table.ref
        workbook.save(path)

    @classmethod
    def write_ligands(cls, path, ligand_rows, status_rows):
        workbook = openpyxl.Workbook()
        cls.write_table_sheet(workbook.active, LIGAND_SHEET, 'LigandClassification', LIGAND_HEADERS, ligand_rows)
        cls.write_table_sheet(workbook.create_sheet(), STATUS_SHEET, 'ReceptorLigands', STATUS_HEADERS, status_rows)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        workbook.save(path)

    @staticmethod
    def write_table_sheet(sheet, title, table_name, headers, rows):
        sheet.title = title
        for col, (header, width) in enumerate(headers, start=1):
            cell = sheet.cell(1, col, header)
            cell.font = Font(bold=True)
            cell.alignment = Alignment(wrap_text=True, vertical='top')
            sheet.column_dimensions[openpyxl.utils.get_column_letter(col)].width = width
        for row_index, values in enumerate(rows, start=2):
            for col, value in enumerate(values, start=1):
                sheet.cell(row_index, col, value)
        sheet.freeze_panes = 'A2'
        table = Table(displayName=table_name, ref='A1:%s%d' % (
            openpyxl.utils.get_column_letter(len(headers)), len(rows) + 1))
        table.tableStyleInfo = TableStyleInfo(name='TableStyleMedium2', showRowStripes=True)
        sheet.add_table(table)
