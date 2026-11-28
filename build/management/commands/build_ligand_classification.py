"""Load the classification of the physiological ligands into ligand.LigandClassification, and their curated GtP
status per receptor into ligand.PhysiologicalLigandStatus.

Reads gpcrdb_data/ligand_data/Physiological_ligand_classification.xlsx (written by write_classification_foundation):
- 'Classification': one row per ligand, keyed by GtP ligand ID, with the ligand's "Modality" (low level, stored as
  chemotype) and "Modality category" (high level, stored as modality) in the receptor vocabulary. Every GPCRdb
  ligand with that gtoplig ID is classified. Needs the receptor vocabulary from build_classification_annotations,
  so the labels of ligands and receptors are the same rows.
- 'Receptor ligands': one row per receptor (UniProt name + species) and ligand (GtP ID) with the curated GtP status
  and whether GtP states it outright ("GtP explicit" Yes/No).

    python manage.py build_ligand_classification [-f FILE]
"""
from collections import Counter, defaultdict
import os

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify

import openpyxl

from ligand.models import Endogenous_GTP, LigandClassification, LigandID, PhysiologicalLigandStatus
from protein.models import (
    Protein,
    ProteinFamilyClassification,
    ProteinFamilyClassificationChemotype,
    ProteinFamilyClassificationModality,
)

DEFAULT_FILENAME = os.path.join(settings.DATA_DIR, 'ligand_data', 'Physiological_ligand_classification.xlsx')
SHEET = 'Classification'
COL_GTP_ID, COL_LIGAND, COL_MODALITY, COL_CATEGORY = 'GtP ID', 'Ligand', 'Modality', 'Modality category'
# Second sheet: the curated GtP status of each ligand at each receptor (PhysiologicalLigandStatus)
STATUS_SHEET = 'Receptor ligands'
COL_UNIPROT, COL_SPECIES, COL_STATUS, COL_EXPLICIT = 'UniProt', 'Species', 'GtP classification', 'GtP explicit'
SPECIES_SUFFIX = {'Human': 'human', 'Mouse': 'mouse', 'Rat': 'rat'}    # entry name = <uniprot>_<suffix>


class Command(BaseCommand):
    help = 'Load the physiological ligand classification (receptor vocabulary) into LigandClassification.'

    def add_arguments(self, parser):
        parser.add_argument('-f', '--filename', default=DEFAULT_FILENAME,
                            help='Ligand classification workbook (default: %(default)s)')

    def handle(self, *args, **options):
        rows = self.read_rows(options['filename'], SHEET, [COL_GTP_ID, COL_LIGAND, COL_MODALITY, COL_CATEGORY])
        self.stdout.write('Using file: {} ({} ligands)'.format(options['filename'], len(rows)))
        seen = set()
        for row in rows:
            if not row[COL_MODALITY] or not row[COL_CATEGORY]:
                raise CommandError('{} ({}): empty modality'.format(row[COL_LIGAND], row[COL_GTP_ID]))
            if row[COL_GTP_ID] in seen:
                raise CommandError('Duplicate GtP ID: {}'.format(row[COL_GTP_ID]))
            seen.add(row[COL_GTP_ID])

        ligands_by_gtp_id = defaultdict(set)
        for ligand_id, index in LigandID.objects.filter(web_resource__slug='gtoplig').values_list('ligand_id', 'index'):
            ligands_by_gtp_id[index.strip()].add(ligand_id)

        chemotypes = self.vocabulary(ProteinFamilyClassificationChemotype, {row[COL_MODALITY] for row in rows})
        modalities = self.vocabulary(ProteinFamilyClassificationModality, {row[COL_CATEGORY] for row in rows})
        self.warn_unused_by_receptors(rows)

        objects = []
        unmatched = []
        for row in rows:
            ligand_ids = ligands_by_gtp_id.get(row[COL_GTP_ID])
            if not ligand_ids:
                unmatched.append('{} ({})'.format(row[COL_LIGAND], row[COL_GTP_ID]))
                continue
            for ligand_id in sorted(ligand_ids):
                objects.append(LigandClassification(
                    ligand_id=ligand_id,
                    chemotype=chemotypes[row[COL_MODALITY]],
                    modality=modalities[row[COL_CATEGORY]],
                ))

        with transaction.atomic():
            LigandClassification.objects.all().delete()
            LigandClassification.objects.bulk_create(objects, batch_size=1000)

        self.stdout.write('Classified ligands: {}'.format(len(objects)))
        for (modality, chemotype), count in sorted(Counter(
                (o.modality.name, o.chemotype.name) for o in objects).items()):
            self.stdout.write('  {:16} {:28} {}'.format(modality, chemotype, count))
        if unmatched:
            self.stdout.write('WARNING: {} GtP IDs have no GPCRdb ligand: {}'.format(len(unmatched), ', '.join(unmatched)))

        classified = {o.ligand_id for o in objects}
        unclassified = (Endogenous_GTP.objects.exclude(ligand_id__in=classified)
                        .filter(ligand__ids__web_resource__slug='gtoplig')
                        .values_list('ligand__name', flat=True).distinct())
        if unclassified:
            names = sorted(set(unclassified))
            self.stdout.write('WARNING: {} physiological ligands have no classification: {}'.format(
                len(names), ', '.join(names)))

        self.load_statuses(options['filename'], ligands_by_gtp_id)

    def load_statuses(self, path, ligands_by_gtp_id):
        """PhysiologicalLigandStatus from the 'Receptor ligands' sheet: the curated GtP status per receptor and
        ligand. Where a GtP ID has several GPCRdb ligands, the ones listed as endogenous for that receptor are used."""
        rows = self.read_rows(path, STATUS_SHEET,
                              [COL_UNIPROT, COL_SPECIES, COL_GTP_ID, COL_LIGAND, COL_STATUS, COL_EXPLICIT])
        entry_names = {}
        for row in rows:
            suffix = SPECIES_SUFFIX.get(row[COL_SPECIES])
            if suffix:
                entry_names['{}_{}'.format(str(row[COL_UNIPROT]).lower(), suffix)] = None
        for protein_id, entry_name in Protein.objects.filter(entry_name__in=list(entry_names)).values_list(
                'id', 'entry_name'):
            entry_names[entry_name] = protein_id
        endogenous_pairs = set(Endogenous_GTP.objects.values_list('ligand_id', 'receptor_id'))

        objects, unmatched = [], []
        for row in rows:
            suffix = SPECIES_SUFFIX.get(row[COL_SPECIES])
            receptor_id = entry_names.get('{}_{}'.format(str(row[COL_UNIPROT]).lower(), suffix)) if suffix else None
            ligand_ids = ligands_by_gtp_id.get(row[COL_GTP_ID], set())
            if not receptor_id or not ligand_ids:
                unmatched.append('{} ({}) {}'.format(row[COL_UNIPROT], row[COL_SPECIES], row[COL_LIGAND]))
                continue
            chosen = [i for i in ligand_ids if (i, receptor_id) in endogenous_pairs] or sorted(ligand_ids)
            for ligand_id in chosen:
                objects.append(PhysiologicalLigandStatus(
                    ligand_id=ligand_id, receptor_id=receptor_id, status=row[COL_STATUS],
                    gtp_explicit=str(row[COL_EXPLICIT]).strip().lower() == 'yes'))

        with transaction.atomic():
            PhysiologicalLigandStatus.objects.all().delete()
            PhysiologicalLigandStatus.objects.bulk_create(objects, batch_size=1000)

        self.stdout.write('Receptor-ligand statuses: {}'.format(len(objects)))
        for (status, explicit), count in sorted(Counter((o.status, o.gtp_explicit) for o in objects).items()):
            self.stdout.write('  {:20} {:22} {}'.format(status, 'GtP explicit' if explicit else 'not GtP explicit', count))
        if unmatched:
            self.stdout.write('WARNING: {} status rows without a GPCRdb receptor or ligand: {}'.format(
                len(unmatched), ', '.join(unmatched)))

    @staticmethod
    def read_rows(path, sheet_name, columns):
        """Rows of a sheet as dicts (header -> value), skipping rows without a GtP ID; GtP IDs as strings."""
        if not os.path.exists(path):
            raise CommandError('File not found: {}'.format(path))
        workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
        if sheet_name not in workbook.sheetnames:
            raise CommandError('Worksheet not found: {}'.format(sheet_name))
        values = workbook[sheet_name].iter_rows(values_only=True)
        headers = [str(header).strip() if header else header for header in next(values)]
        missing = set(columns) - set(headers)
        if missing:
            raise CommandError('{}: missing columns: {}'.format(sheet_name, ', '.join(sorted(missing))))

        rows = []
        for values_row in values:
            row = dict(zip(headers, values_row))
            if row[COL_GTP_ID] in (None, ''):
                continue
            row[COL_GTP_ID] = str(row[COL_GTP_ID]).strip()
            rows.append(row)
        return rows

    @staticmethod
    def vocabulary(model, names):
        """Vocabulary rows by name, looked up by slug as build_classification_annotations creates them."""
        by_slug = {item.slug: item for item in model.objects.filter(slug__in=[slugify(name) for name in names])}
        missing = sorted(name for name in names if slugify(name) not in by_slug)
        if missing:
            raise CommandError('{} not in the receptor vocabulary (run build_classification_annotations first): {}'.format(
                model.__name__, ', '.join(missing)))
        return {name: by_slug[slugify(name)] for name in names}

    def warn_unused_by_receptors(self, rows):
        used = set(ProteinFamilyClassification.objects.filter(chemotype__isnull=False)
                   .values_list('modality__name', 'chemotype__name'))
        unused = sorted({(row[COL_CATEGORY], row[COL_MODALITY]) for row in rows} - used)
        if unused:
            self.stdout.write('WARNING: ligand classifications no receptor has: {}'.format(
                ', '.join('{} / {}'.format(*pair) for pair in unused)))
