"""PATCH (temporary): move single receptors to another receptor family in an existing database.

Remove this command when proteins_and_families.txt is rebuilt as the source of the receptor family tree (planned
for early 2027); then move the receptors in that file instead and drop the import in
tools/management/commands/write_classification_foundation.py.

Why a patch: the receptor family tree (ProteinFamily) is built only by build_human_proteins from
gpcrdb_data/protein_data/proteins_and_families.txt, which cannot update an existing database, and that file is not
changed before the new build. This command makes the live database look as if the moves in RECEPTOR_FAMILY_PATCHES
were in the file. Each receptor's own family node (the leaf that its orthologs, structures and
ProteinFamilyClassification rows hang on) moves under the target ligand type and receptor family of the same class,
which are created when missing. A family node left empty is deleted. The class never changes (that would change
the residue numbering scheme). Re-running is safe: receptors already in place are skipped.

Patch run, after deploying the code:
    python manage.py migrate
    python manage.py build_classification_annotations
    python manage.py build_ligand_classification
    python manage.py patch_receptor_families          # --dry-run first to see what it will do
    python manage.py build_treenetwork
    python manage.py build_frontend_table_datasources
    python manage.py clear_cache
Re-run this command after any build_human_proteins run until the new build replaces it.
"""
from collections import OrderedDict

from django.core.cache import caches
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models.deletion import Collector

from protein.models import Protein, ProteinFamily

# PATCH: remove when proteins_and_families.txt is rebuilt as the source (early 2027).
# UniProt name (as in ClassificationV2.xlsx) -> (ligand type, receptor family) within the receptor's own class.
RECEPTOR_FAMILY_PATCHES = OrderedDict([
    # Back to the Class A orphans; GPR4/65/68 stay in the proton receptors
    ('GP132', ('Orphan receptors', 'Orphan receptors')),
    # A Class F orphan until there is more evidence for an oxysterol receptor family
    ('SMO', ('Orphan receptors', 'Orphan receptors')),
])

SPECIES_SUFFIX = '_human'


class Command(BaseCommand):
    help = 'PATCH: move the receptors in RECEPTOR_FAMILY_PATCHES to their new receptor family (same class).'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', default=False,
                            help='Report what would change without writing to the database')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        changed = False
        with transaction.atomic():
            for uniprot, (ligand_type_name, family_name) in RECEPTOR_FAMILY_PATCHES.items():
                changed |= self.patch_receptor(uniprot, ligand_type_name, family_name)
            if dry_run:
                transaction.set_rollback(True)
        if dry_run:
            self.stdout.write('Dry run: nothing written.')
        elif changed:
            self.clear_classification_caches()
        else:
            self.stdout.write('Nothing to do: every receptor is already in place.')

    def patch_receptor(self, uniprot, ligand_type_name, family_name):
        """Move the receptor's family node under class / ligand_type_name / family_name. True if it moved."""
        entry_name = uniprot.lower() + SPECIES_SUFFIX
        try:
            protein = Protein.objects.get(entry_name=entry_name)
        except Protein.DoesNotExist:
            raise CommandError('%s: no protein %s' % (uniprot, entry_name))
        leaf = protein.family
        old_family = leaf.parent
        old_ligand_type = old_family.parent
        receptor_class = old_ligand_type.parent
        if len(receptor_class.slug) != 3:    # class level: "001"; its receptors' nodes are "001_xxx_yyy_zzz"
            raise CommandError('%s: unexpected family tree depth (%s)' % (uniprot, leaf.slug))
        if old_ligand_type.name == ligand_type_name and old_family.name == family_name:
            self.stdout.write('%s: already in %s / %s / %s (%s)' % (
                uniprot, receptor_class.name, ligand_type_name, family_name, leaf.slug))
            return False

        ligand_type = self.child_family(receptor_class, ligand_type_name)
        family = self.child_family(ligand_type, family_name)
        old_path = '%s / %s (%s)' % (old_ligand_type.name, old_family.name, leaf.slug)
        leaf.parent = family
        leaf.slug = self.next_slug(family)
        leaf.save()
        self.stdout.write('%s: moved in %s from %s to %s / %s (%s)' % (
            uniprot, receptor_class.name, old_path, ligand_type_name, family_name, leaf.slug))

        for node in (old_family, old_ligand_type):
            self.delete_if_empty(node)
        return True

    def child_family(self, parent, name):
        """The child family of `parent` called `name`, created (with the next free slug) if missing."""
        matches = list(ProteinFamily.objects.filter(parent=parent, name=name))
        if len(matches) > 1:
            raise CommandError('%s has %d child families called %s' % (parent.slug, len(matches), name))
        if matches:
            return matches[0]
        family = ProteinFamily.objects.create(parent=parent, name=name, slug=self.next_slug(parent))
        self.stdout.write('  created family %s (%s) in %s' % (name, family.slug, parent.name))
        return family

    @staticmethod
    def next_slug(parent):
        """parent slug + the next free 3-digit number (after any family appended by build_other_proteins)."""
        prefix = parent.slug + '_'
        numbers = [int(slug[len(prefix):]) for slug in ProteinFamily.objects.filter(
            slug__startswith=prefix).values_list('slug', flat=True) if slug[len(prefix):].isdigit()]
        number = max(numbers, default=0) + 1
        while ProteinFamily.objects.filter(slug=prefix + str(number).zfill(3)).exists():
            number += 1
        return prefix + str(number).zfill(3)

    def delete_if_empty(self, node):
        """Delete a family node left without child families and proteins. Every relation to ProteinFamily cascades,
        so check that the deletion would take nothing but the node itself."""
        if ProteinFamily.objects.filter(parent=node).exists() or Protein.objects.filter(family=node).exists():
            return
        collector = Collector(using='default')
        collector.collect([node])
        others = {model.__name__: len(objects) for model, objects in collector.data.items()
                  if model is not ProteinFamily or len(objects) != 1}
        if others:
            raise CommandError('Not deleting empty family %s (%s): it would also delete %s' % (
                node.name, node.slug, others))
        self.stdout.write('  deleted empty family %s (%s)' % (node.name, node.slug))
        node.delete()

    def clear_classification_caches(self):
        """The classification pages cache rows that include each receptor's family."""
        from classification.classification_db import CLASSIFICATION_ROWS_CACHE_KEY
        from classification.views import ClassSimilarityDataMixin
        cache = caches['alignments']
        for key in (CLASSIFICATION_ROWS_CACHE_KEY, ClassSimilarityDataMixin.CLASS_CLUSTER_PAYLOAD_CACHE_KEY):
            cache.delete(key)
        self.stdout.write('Cleared the classification caches (run clear_cache for the other cached pages).')
