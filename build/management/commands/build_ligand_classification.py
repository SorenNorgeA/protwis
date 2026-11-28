"""Load the classification of the physiological ligands into ligand.LigandClassification.

Reads gpcrdb_data/ligand_data/Physiological_ligand_classification.xlsx (written by write_classification_foundation):
one row per ligand, keyed by GtP ligand ID, with the ligand's "Modality" (low level, stored as chemotype) and
"Modality category" (high level, stored as modality) in the receptor vocabulary. Every GPCRdb ligand with that
gtoplig ID is classified. Needs the receptor vocabulary from build_classification_annotations, so the labels of
ligands and receptors are the same rows.

    python manage.py build_ligand_classification [-f FILE]
"""
from collections import Counter, defaultdict
import os

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify

import openpyxl

from ligand.models import Endogenous_GTP, LigandClassification, LigandID
from protein.models import (
    ProteinFamilyClassification,
    ProteinFamilyClassificationChemotype,
    ProteinFamilyClassificationModality,
)

DEFAULT_FILENAME = os.path.join(settings.DATA_DIR, 'ligand_data', 'Physiological_ligand_classification.xlsx')
SHEET = 'Classification'
COL_GTP_ID, COL_LIGAND, COL_MODALITY, COL_CATEGORY = 'GtP ID', 'Ligand', 'Modality', 'Modality category'


class Command(BaseCommand):
    help = 'Load the physiological ligand classification (receptor vocabulary) into LigandClassification.'

    def add_arguments(self, parser):
        parser.add_argument('-f', '--filename', default=DEFAULT_FILENAME,
                            help='Ligand classification workbook (default: %(default)s)')

    def handle(self, *args, **options):
        rows = self.read_rows(options['filename'])
        self.stdout.write('Using file: {} ({} ligands)'.format(options['filename'], len(rows)))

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

    @staticmethod
    def read_rows(path):
        if not os.path.exists(path):
            raise CommandError('File not found: {}'.format(path))
        workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
        if SHEET not in workbook.sheetnames:
            raise CommandError('Worksheet not found: {}'.format(SHEET))
        values = workbook[SHEET].iter_rows(values_only=True)
        headers = [str(header).strip() if header else header for header in next(values)]
        missing = {COL_GTP_ID, COL_LIGAND, COL_MODALITY, COL_CATEGORY} - set(headers)
        if missing:
            raise CommandError('Missing columns: {}'.format(', '.join(sorted(missing))))

        rows = []
        seen = set()
        for values_row in values:
            row = dict(zip(headers, values_row))
            if row[COL_GTP_ID] in (None, ''):
                continue
            row[COL_GTP_ID] = str(row[COL_GTP_ID]).strip()
            if not row[COL_MODALITY] or not row[COL_CATEGORY]:
                raise CommandError('{} ({}): empty modality'.format(row[COL_LIGAND], row[COL_GTP_ID]))
            if row[COL_GTP_ID] in seen:
                raise CommandError('Duplicate GtP ID: {}'.format(row[COL_GTP_ID]))
            seen.add(row[COL_GTP_ID])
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
