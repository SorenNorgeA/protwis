"""PATCH (temporary): move single receptors to another receptor family, or to a new class, in an existing database.

Remove this command when proteins_and_families.txt is rebuilt as the source of the receptor family tree (planned
for early 2027); then move the receptors in that file instead and drop the import in
tools/management/commands/write_classification_foundation.py.

Why a patch: the receptor family tree (ProteinFamily) is built only by build_human_proteins from
gpcrdb_data/protein_data/proteins_and_families.txt, which cannot update an existing database, and that file is not
changed before the new build. This command makes the live database look as if the moves in RECEPTOR_FAMILY_PATCHES
and RECEPTOR_CLASS_PATCHES were in the file. Each receptor's own family node (the leaf that its orthologs, structures
and ProteinFamilyClassification rows hang on) keeps its id and moves under the target ligand type and receptor family,
which are created when missing. A family node left empty is deleted. Re-running is safe: receptors already in place
are skipped.

RECEPTOR_FAMILY_PATCHES moves a receptor within its own class. RECEPTOR_CLASS_PATCHES moves a receptor to another
class, created with the given slug when missing. A class change is allowed only there, and only when every protein of
the receptor uses the GPCRdb(A) numbering scheme, the scheme of the classes without one of their own in
proteins_and_families.txt (O1, O2, T2, V1, Unclassified): the residue numbering does not change. The receptor's
ReceptorSimilarity rows are pointed at the new class, as a new build_receptor_similarity run would store them (it
counts each Unclassified receptor as a class of its own, by its own family node).

Patch run, after deploying the code:
    python manage.py migrate
    python manage.py build_classification_annotations
    python manage.py build_ligand_classification
    python manage.py patch_receptor_families          # --dry-run first to see what it will do
    python manage.py build_treenetwork                # after this command: it reads the classification rows cache
    python manage.py build_frontend_table_datasources
    python manage.py clear_cache
Re-run this command after any build_human_proteins run until the new build replaces it. Do not run
build_consensus_sequences for single slugs (--input-slug 011) on a patched database: it adds a second consensus
protein for the family, which breaks the family page. The stale Unclassified consensus is harmless.

For the new build, the classes in RECEPTOR_CLASS_PATCHES go into proteins_and_families.txt:
    Class G (GCR1-like) | gpcrdba  > Orphan receptors     > Orphan receptors   > GPR157
    Class L (Levodopa) | gpcrdba   > Amino acid receptors > Levodopa receptor  > GPR143
In alphabetical order (after Class F) they renumber the classes that follow; then update the class slugs in
common/class_colors.py (GPCR_CLASS_CODE_BY_SLUG) and classification/views.py (CLASS_VISUALIZATION_CONFIG,
ClassSimilarityDataMixin.CLASS_CODE_BY_NAME).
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

# PATCH: remove when proteins_and_families.txt is rebuilt as the source (early 2027).
# UniProt name -> (class slug, class name, ligand type, receptor family): two Unclassified receptors get classes of
# their own. The slugs follow the last class (011 Unclassified); common/class_colors.py maps them to G and L.
RECEPTOR_CLASS_PATCHES = OrderedDict([
    # GCR1-like; an orphan
    ('GP157', ('012', 'Class G (GCR1-like)', 'Orphan receptors', 'Orphan receptors')),
    # Its principal ligand is levodopa (L-DOPA), an amino acid
    ('GP143', ('013', 'Class L (Levodopa)', 'Amino acid receptors', 'Levodopa receptor')),
])

SPECIES_SUFFIX = '_human'
ROOT_SLUG = '000'
# Numbering scheme of the classes without one of their own; moving a receptor between them renumbers nothing
CLASS_MOVE_SCHEME = 'gpcrdba'


class Command(BaseCommand):
    help = ('PATCH: move the receptors in RECEPTOR_FAMILY_PATCHES to their new receptor family (same class) and those '
            'in RECEPTOR_CLASS_PATCHES to their new class.')

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', default=False,
                            help='Report what would change without writing to the database')

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        changed = False
        with transaction.atomic():
            for uniprot, (ligand_type_name, family_name) in RECEPTOR_FAMILY_PATCHES.items():
                changed |= self.patch_receptor(uniprot, ligand_type_name, family_name)
            for uniprot, (class_slug, class_name, ligand_type_name, family_name) in RECEPTOR_CLASS_PATCHES.items():
                changed |= self.patch_receptor(uniprot, ligand_type_name, family_name,
                                               target_class=(class_slug, class_name))
            if dry_run:
                transaction.set_rollback(True)
        if dry_run:
            self.stdout.write('Dry run: nothing written.')
        elif changed:
            self.clear_classification_caches()
        else:
            self.stdout.write('Nothing to do: every receptor is already in place.')

    def patch_receptor(self, uniprot, ligand_type_name, family_name, target_class=None):
        """Move the receptor's family node under class / ligand_type_name / family_name, the class being its own or
        target_class = (slug, name). True if it moved."""
        entry_name = uniprot.lower() + SPECIES_SUFFIX
        try:
            protein = Protein.objects.get(entry_name=entry_name)
        except Protein.DoesNotExist:
            raise CommandError('%s: no protein %s' % (uniprot, entry_name))
        leaf = protein.family
        old_family = leaf.parent
        old_ligand_type = old_family.parent
        old_class = old_ligand_type.parent
        if len(old_class.slug) != 3:    # class level: "001"; its receptors' nodes are "001_xxx_yyy_zzz"
            raise CommandError('%s: unexpected family tree depth (%s)' % (uniprot, leaf.slug))
        receptor_class = self.class_node(*target_class) if target_class else old_class
        if (receptor_class == old_class and old_ligand_type.name == ligand_type_name
                and old_family.name == family_name):
            self.stdout.write('%s: already in %s / %s / %s (%s)' % (
                uniprot, receptor_class.name, ligand_type_name, family_name, leaf.slug))
            return False
        if receptor_class != old_class:
            self.check_numbering_scheme(uniprot, leaf)

        ligand_type = self.child_family(receptor_class, ligand_type_name)
        family = self.child_family(ligand_type, family_name)
        old_path = '%s / %s / %s (%s)' % (old_class.name, old_ligand_type.name, old_family.name, leaf.slug)
        leaf.parent = family
        leaf.slug = self.next_slug(family)
        leaf.save()
        self.stdout.write('%s: moved from %s to %s / %s / %s (%s)' % (
            uniprot, old_path, receptor_class.name, ligand_type_name, family_name, leaf.slug))
        if receptor_class != old_class:
            self.repoint_similarity_classes(leaf, receptor_class)

        for node in (old_family, old_ligand_type):
            self.delete_if_empty(node)
        return True

    def class_node(self, slug, name):
        """The class `name` (a child of the root family) with the slug `slug`, created if missing."""
        if not (len(slug) == 3 and slug.isdigit() and slug < '100'):    # 100 and up: G proteins, arrestins
            raise CommandError('%s: not a GPCR class slug' % slug)
        root = ProteinFamily.objects.get(slug=ROOT_SLUG)
        node = ProteinFamily.objects.filter(slug=slug).first()
        if node and (node.parent_id != root.id or node.name != name):
            raise CommandError('Class slug %s is already used by %s' % (slug, node.name))
        same_name = ProteinFamily.objects.filter(parent=root, name=name).exclude(slug=slug).first()
        if same_name:
            raise CommandError('Class %s already exists with slug %s' % (name, same_name.slug))
        if node:
            return node
        node = ProteinFamily.objects.create(parent=root, name=name, slug=slug)
        self.stdout.write('  created class %s (%s)' % (name, slug))
        return node

    @staticmethod
    def check_numbering_scheme(uniprot, leaf):
        """A class change must not change the residue numbering: every protein of the receptor (all species) has to
        use CLASS_MOVE_SCHEME already."""
        schemes = set(Protein.objects.filter(family=leaf).values_list('residue_numbering_scheme__slug', flat=True))
        if schemes != {CLASS_MOVE_SCHEME}:
            raise CommandError('%s: not moved to another class, its proteins use the numbering schemes %s, not only '
                               '%s' % (uniprot, sorted(str(scheme) for scheme in schemes), CLASS_MOVE_SCHEME))

    def repoint_similarity_classes(self, leaf, receptor_class):
        """Point the receptor's ReceptorSimilarity rows at its new class (build_receptor_similarity stores the class
        of each receptor in the pair; for an Unclassified receptor that is its own family node)."""
        from classification.models import ReceptorSimilarity
        as_ref = ReceptorSimilarity.objects.filter(protein_ref__family=leaf).update(ref_class=receptor_class)
        as_target = ReceptorSimilarity.objects.filter(protein_target__family=leaf).update(target_class=receptor_class)
        self.stdout.write('  receptor similarity rows now in %s: %d' % (receptor_class.name, as_ref + as_target))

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
