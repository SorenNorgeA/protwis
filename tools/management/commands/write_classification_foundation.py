"""Write the classification foundation files that the build loads.

1. gpcrdb_data/protein_data/ClassificationV2.xlsx: the receptor classification, one row per modality of each
   receptor (ClassificationV2's 9 columns). Taken from Receptor_classification_v2.xlsx (written by
   classify_receptor_modality, the final rule-based decision), without its review columns, and with the curated
   decisions in RECEPTOR_DECISIONS applied on top. Loaded into ProteinFamilyClassification by
   build_classification_annotations ("Modality" = chemotype, "Modality category" = modality).
2. gpcrdb_data/ligand_data/Physiological_ligand_classification.xlsx: the per-ligand classification of the
   physiological ligands, keyed by GtP ligand ID (GPCRdb ligand ids change between builds). Taken from the
   'Ligands' sheet of physiological_ligands_classification_v2.xlsx (export_physiological_ligands_classification).
   Loaded into LigandClassification by build_ligand_classification.

The existing ClassificationV2.xlsx is backed up once (to data/ligand_classification) and then rewritten in place, so
its styling and Excel table are kept. Re-running gives the same result: only the two inputs above are read.

    python manage.py write_classification_foundation
"""
from django.core.management.base import BaseCommand, CommandError

from build.management.commands.build_ligand_classification import (
    DEFAULT_FILENAME as LIGAND_CLASSIFICATION_XLSX, COL_GTP_ID, COL_LIGAND, COL_MODALITY, COL_CATEGORY)
from tools.management.commands.annotate_physiological_ligand_status import DATA_DIR
from tools.management.commands.classify_receptor_modality import (
    CLASSIFICATION_XLSX, OUTPUT_V2_XLSX as RECEPTOR_V2_XLSX)
from tools.management.commands.export_physiological_ligands_classification import (
    OUTPUT_XLSX as LIGAND_EXPORT_XLSX)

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
    # Proton receptors (family moved out of the orphans). Protons (H+) are monoatomic ions, as Ca2+ for CASR.
    ('GPR4', [MONOATOMIC_ION]),
    ('GPR65', [MONOATOMIC_ION]),
    ('GPR68', [MONOATOMIC_ION]),
    ('GP132', [MONOATOMIC_ION, LIPID]),    # keeps its lipid ligand (9-HODE) as the order-2 modality
    # SMO moved to the oxysterol receptors: its ligands are sterols
    ('SMO', [LIPID]),
])

# Columns (1-based) shared by ClassificationV2.xlsx and Receptor_classification_v2.xlsx
C_UNIPROT, C_GENE, C_FAMILY, C_MODALITY, C_MODALITY_ORDER, C_CATEGORY, C_CATEGORY_ORDER, C_CLASS, C_SENSE = range(1, 10)
N_COLUMNS = 9
V2_TABLE = 'Table1'
BACKUP_XLSX = 'ClassificationV2_before_2026-11-28.xlsx'

LIGAND_HEADERS = [(COL_GTP_ID, 10), (COL_LIGAND, 45), (COL_MODALITY, 28), (COL_CATEGORY, 22)]


class Command(BaseCommand):
    help = 'Write ClassificationV2.xlsx and Physiological_ligand_classification.xlsx (the classification build inputs).'

    def add_arguments(self, parser):
        parser.add_argument('--receptors', default=os.path.join(DATA_DIR, RECEPTOR_V2_XLSX),
                            help='Rule-based receptor classification (default: %(default)s)')
        parser.add_argument('--ligands', default=os.path.join(DATA_DIR, LIGAND_EXPORT_XLSX),
                            help="Ligand export, its 'Ligands' sheet is used (default: %(default)s)")
        parser.add_argument('--classification', default=CLASSIFICATION_XLSX,
                            help='Receptor foundation file, rewritten in place (default: %(default)s)')
        parser.add_argument('--ligand-output', default=LIGAND_CLASSIFICATION_XLSX,
                            help='Ligand foundation file (default: %(default)s)')
        parser.add_argument('--backup', default=os.path.join(DATA_DIR, BACKUP_XLSX),
                            help='Copy of the receptor foundation file made before the first rewrite (default: %(default)s)')

    def handle(self, *args, **options):
        receptor_rows = self.read_receptor_rows(options['receptors'])
        receptor_rows = self.apply_decisions(receptor_rows)
        self.check_receptor_rows(receptor_rows)
        ligand_rows = self.read_ligand_rows(options['ligands'])
        self.check_ligand_rows(ligand_rows, receptor_rows)

        if not os.path.exists(options['backup']):
            shutil.copy2(options['classification'], options['backup'])
            self.stdout.write('Backed up %s to %s' % (options['classification'], options['backup']))
        self.write_receptors(options['classification'], receptor_rows)
        self.write_ligands(options['ligand_output'], ligand_rows)

        receptors = len({row[C_UNIPROT - 1] for row in receptor_rows})
        self.stdout.write('Wrote %s: %d rows, %d receptors' % (options['classification'], len(receptor_rows), receptors))
        self.stdout.write('Wrote %s: %d ligands' % (options['ligand_output'], len(ligand_rows)))
        for (category, modality), count in sorted(Counter(
                (row[C_CATEGORY - 1], row[C_MODALITY - 1]) for row in receptor_rows
                if row[C_MODALITY_ORDER - 1] == 1).items()):
            self.stdout.write('  order 1  %-16s %-28s %d' % (category, modality, count))

    @staticmethod
    def read_receptor_rows(path):
        sheet = openpyxl.load_workbook(path, data_only=True)['Classification']
        rows = []
        for values in sheet.iter_rows(min_row=2, max_col=N_COLUMNS, values_only=True):
            if values[C_UNIPROT - 1]:
                rows.append(list(values))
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

    @staticmethod
    def write_ligands(path, rows):
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'Classification'
        for col, (title, width) in enumerate(LIGAND_HEADERS, start=1):
            cell = sheet.cell(1, col, title)
            cell.font = Font(bold=True)
            cell.alignment = Alignment(wrap_text=True, vertical='top')
            sheet.column_dimensions[openpyxl.utils.get_column_letter(col)].width = width
        for row_index, values in enumerate(rows, start=2):
            for col, value in enumerate(values, start=1):
                sheet.cell(row_index, col, value)
        sheet.freeze_panes = 'A2'
        table = Table(displayName='LigandClassification', ref='A1:D%d' % (len(rows) + 1))
        table.tableStyleInfo = TableStyleInfo(name='TableStyleMedium2', showRowStripes=True)
        sheet.add_table(table)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        workbook.save(path)
