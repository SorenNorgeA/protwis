// TEMPORARY -- the "All categories" tab of /classification/levels_and_terms (its first tab, opened on
// load by this file; "Overview" until 2026-12-09): three one-off manuscript figures, each in its own
// sub-tab.
//
// "Graphical abstract" (key "abstract"; "Classification overview" until 2026-12-09): three curved ladder trees side by side, top and bottom aligned, under the title
// TITLE, each with its own column headers and with DETAIL_LINES (lines with labels) underneath.
//   1) homology:          GPCR superfamily -> class (the page's Classes table, plus the figure-only
//                         ABSTRACT_EXTRA_CLASSES; each pill's code left-aligned, its descriptor
//                         centred in the rest, drawSplitLabel) -> receptor families of
//                         EXPANDED_CLASSES only (at most MAX_FAMILIES pills each, the last one "…");
//                         the classes and the families each spread evenly over the height, the
//                         families with a small gap (GROUP_GAP) between two classes' families
//   2) physiological ligand (LIGAND_CLASS as the example): GPCR ligandome -> each family's principal
//                         physiological ligand -> its receptors (at most MAX_RECEPTORS pills) -> the family
//   3) modality:          GPCR ligandome -> REPRESENTATIVE_LIGANDS -> modality (low level)
//   In 1) every link runs from a parent to its children; in 2) and 3) the right-hand columns gather
//   (receptors into their family, ligands into their modality). Headers as tinted pills (the title on
//   a blue pill, the blue headers on HEADER_PILL_PAINT ones; the "Blue text" alternative's toggle was
//   dropped on 2026-12-08), with SUBHEADERS under some headers. Drawn at ABSTRACT_SIZE: the rows spread out until the plot has
//   that aspect ratio, then it's scaled to fit.
//
// "Unified" (key "figure1", the manuscript's Figure 1; "Detailed overview" until 2026-12-09): one integrated, mirrored tree. Left: GPCR superfamily -> class -> family -> receptors
// (FIGURE1's and FIGURE1_EXTRA's receptors; classes without any stay unexpanded; FIGURE1_HIDDEN_CLASSES
// left out). Right, mirrored:
// physiological ligands -> modality (low level) -> GPCR ligandome, the root at the far right. Straight
// dotted lines join each receptor to its ligand (FIGURE1_EXTRA's have none). Always in SIDE_PAINT: the
// homology-based levels green (superfamily, classes, HOMOLOGY_FAMILY_CLASSES' families), the
// ligand-based ones purple (every other family, the receptors and the whole right tree), with
// UNCOLORED_FAMILY_CLASSES' families and UNCOLORED_RECEPTOR_CLASSES' receptors white; the two bases
// named by FIGURE1_TOP_LINES over the headers, FIGURE1_BOTTOM_ARROW under the plot. Each sensory
// class, or sensory family of a non-sensory class, carries a light grey tag with its sense (SENSES,
// or the class's SENSE_OVERRIDES) under its pill, keyed by SENSE_KEY over the GPCR ligandome root.
//
// "Side-by-side" (key "side", user 2026-12-09): the abstract's trees in a 2x2 grid, two rows of trees
// ("bands", see render), each row with its own headers, without the title or detail lines (user,
// 2026-12-09), and with SIDE_TOP_LINES over the headers (user, 2026-12-10):
//   top:    1) homology tree | sense tree (buildSense: GPCR superfamily -> sense -> class -> receptor
//           family)
//   bottom: 2) physiological-ligand tree | 3) modality tree
// Both rows start at the left margin. (Lining up the receptor-family columns of trees 1 and 2, and
// detail lines per row, were tried on 2026-12-09 and dropped by the user.)
//
// Deliberately self-contained (no tree.js): it reads the JSON the page embeds (#rfRowsJson,
// #ligandTypeRowsJson, and #classesRowsJson and #abstractSenseRowsJson, which are there for these
// figures only) and the /allgpcrs table rows. To remove it: delete this file, the three "GRAPHICAL
// ABSTRACT" blocks in classification/templates/classification/Classification.html and the one in
// Classification.get_context_data (classification/views.py, with ABSTRACT_NON_HUMAN_CLASS_KEYS).
(function (window, document) {
  "use strict";

  // ---------- Tunables ----------
  // Both figures.
  const HIDDEN_CLASSES = ["U", "V2"];           // rows of the page's Classes table left out, by class code
  // Receptor pills: "name" = GPCRdb protein name without " receptor" (mGlu1), "gene" = gene name (GRM1).
  const RECEPTOR_LABEL = "name";

  // Abstract, 1) homology tree.
  const EXPANDED_CLASSES = ["B2", "O1", "O2"];  // classes shown with their receptor families
  const MAX_FAMILIES = 6;                       // pills per expanded class, the last one ELLIPSIS if there are more
  // Non-human classes drawn in this tree only (not in the DB or the page's Classes table), each right
  // after the class `after` (code), as a bare class pill "code (name)". The codes are ranges, en dash
  // (user, 2026-12-09). `sense`: their sense in the side-by-side's sense tree (the Sense table lists
  // "N", and O1/O2 only).
  const ABSTRACT_EXTRA_CLASSES = [
    { after: "L", code: "N1–4", name: "Nematode chemoreceptors", sense: "Chemosensing" },
    { after: "O2", code: "O3–8", name: "Olfactory", sense: "Olfaction" },
  ];

  // Abstract, 2) physiological-ligand tree.
  const LIGAND_CLASS = "C";
  const MAX_RECEPTORS = 4;                      // pills per ligand, the last one ELLIPSIS if there are more
  const FAMILIES_LAST = ["Orphan receptors"];   // families moved to the bottom (otherwise the page's table order)
  // Principal physiological ligand of each LIGAND_CLASS family (labels may use <sub>/<sup>/<i>); a
  // family left out isn't drawn. Ca2+, GABA and L-glutamic acid are the curated principal ligands of
  // the families' receptors (ligand_physiological_status, checked 2026-12-02). Glycine and sugars are
  // set by hand: the ligand table has no physiological ligand for MGLYR or the Taste 1 receptors.
  const PRINCIPAL_LIGANDS = {
    "Calcium-sensing receptors": "Ca<sup>2+</sup>",
    "GABA<sub>B</sub> receptors": "GABA",
    "Metabotropic glutamate receptors": "L-glutamic acid",
    "Metabotropic glycine receptors": "glycine",
    "Taste 1 receptors": "sugars",
    "Orphan receptors": "Unknown",
  };

  // Abstract, 3) modality tree: 1-2 representative physiological ligands per low-level modality, keyed
  // by the exact term (en dash), 15 in all so the tree has as many rows as tree 1's families. Principal
  // ligands of the receptors carrying that term (curated statuses in ligand_physiological_status,
  // 2026-12-04), except heparan sulfate (ADGRG1/ADGRA2), which isn't in GPCRdb's ligand data. Dropped
  // on 2026-12-04 to shrink the tree, if any should come back: GLP-1, FSH, chondroitin sulfate, Zn2+,
  // H+ (GPR4/65/68/132), levodopa, anandamide, adrenaline, melatonin. A term left out is drawn without
  // ligands.
  const REPRESENTATIVE_LIGANDS = {
    "Peptide": ["angiotensin II", "oxytocin"],
    "Protein": ["CCL2", "Wnt-5a"],
    "Polysaccharide": ["heparan sulfate"],
    "Small mol – Amino acid": ["L-glutamic acid", "GABA"],
    "Small mol – Lipid": ["S1P", "PGE<sub>2</sub>"],
    "Small mol – Monoamine": ["serotonin", "dopamine"],
    "Small mol – Monoatomic ion": ["Ca<sup>2+</sup>"],
    "Small mol – Other": ["adenosine", "ATP"],
    "Unknown": ["Unknown"],  // the modality was "Orphan" until 2026-12-08
  };
  // Low-level modalities moved to the top of their high-level group (otherwise the page's table order).
  const LOW_FIRST = ["Small mol – Monoatomic ion"];

  // Figure 1: [receptor gene name, its physiological ligand (label), the ligand's low-level modality
  // (exact term, en dash)]. 1-3 families per class, two receptors per family where the family has two,
  // covering every low-level modality. The receptor's label, family and class come from the /allgpcrs
  // table rows (a gene not found there is left out); families and receptors are drawn in this order
  // within the page's class order. A ligand listed for several receptors is drawn once. Chondroitin
  // sulfate (ADGRE2) and CD55 (ADGRE5) are from the literature, not GPCRdb's ligand data; odorants,
  // the tastants and chemoattractants stand for their receptors' many ligands. The opsins' "photons" is set
  // by hand too (the ligand table has no physiological ligand for any opsin); it replaced
  // 11-cis-retinal, their chromophore (user, 2026-12-07). Its modality is the opsins' DB chemotype.
  // The opsins are Class A's last family: their ligand's modality (Small mol – Other, mostly sensory
  // receptors further down) is drawn at the bottom, so that crosses the fewest dotted lines.
  const FIGURE1 = [
    // The DB's name of the 5-HT receptors' principal ligand (and the receptors' namesake), not "serotonin".
    ["HTR1A", "5-hydroxytryptamine", "Small mol – Monoamine"],
    ["HTR2A", "5-hydroxytryptamine", "Small mol – Monoamine"],
    ["S1PR1", "S1P", "Small mol – Lipid"],
    ["S1PR2", "S1P", "Small mol – Lipid"],
    ["RHO", "photons", "Small mol – Other"],             // replaced the angiotensin receptors (user, 2026-12-07)
    ["OPN1SW", "photons", "Small mol – Other"],
    ["GLP1R", "GLP-1", "Peptide"],
    ["GCGR", "glucagon", "Peptide"],
    ["ADGRE2", "chondroitin sulfate", "Polysaccharide"],
    ["ADGRE5", "CD55", "Protein"],
    ["CASR", "Ca<sup>2+</sup>", "Small mol – Monoatomic ion"],  // the family's only receptor
    ["GRM1", "L-glutamic acid", "Small mol – Amino acid"],
    ["GRM5", "L-glutamic acid", "Small mol – Amino acid"],
    ["TAS1R2", "sweet/umami tastants", "Small mol – Other"],  // was "sugars", then "sweet and umami tastants" (user, 2026-12-07/08)
    ["TAS1R3", "sweet/umami tastants", "Small mol – Other"],
    ["FZD1", "Wnt-5a", "Protein"],
    ["FZD2", "Wnt-5a", "Protein"],
    ["GPR157", "unknown", "Unknown"],                     // Class G's only receptor; lowercase as the other labels (user, 2026-12-08)
    ["GPR143", "levodopa", "Small mol – Amino acid"],    // Class L's only receptor
    ["OR51E1", "odorants", "Small mol – Other"],
    ["OR51E2", "odorants", "Small mol – Other"],
    ["OR1A1", "odorants", "Small mol – Other"],
    ["OR1A2", "odorants", "Small mol – Other"],
    ["TAS2R14", "bitter tastants", "Small mol – Other"],          // was "bitter compounds" (user, 2026-12-07)
    ["TAS2R38", "bitter tastants", "Small mol – Other"],
    ["VN1R1", "chemoattractants", "Small mol – Other"],  // was "pheromones" (user, 2026-12-08)
    ["VN1R2", "chemoattractants", "Small mol – Other"],
  ];
  // Figure 1: classes of the page's Classes table left out, with their families and receptors, on top
  // of HIDDEN_CLASSES (user, 2026-12-09).
  const FIGURE1_HIDDEN_CLASSES = ["D1", "D2", "E"];
  // Figure 1: receptors not in the /allgpcrs table (it's human only): [class code, family, receptor
  // label], drawn after that class's FIGURE1 families, without a ligand or dotted line (user,
  // 2026-12-07). Empty since 2026-12-09: it held D1's STE2-like -> Ste2 and D2's STE3-like -> Ste3,
  // which went with their classes (FIGURE1_HIDDEN_CLASSES).
  const FIGURE1_EXTRA = [];
  // Figure 1: classes whose receptor families are homology-based (drawn green like the classes); every
  // other family is ligand-based (purple, like the receptors) (user, 2026-12-07) ...
  const HOMOLOGY_FAMILY_CLASSES = ["B2", "O1", "O2"];
  // ... except these classes' families, and receptors, drawn uncoloured (UNCOLORED: white, outlined
  // and linked in INK) (user, 2026-12-07; D1 and D2 dropped with their classes on 2026-12-09).
  const UNCOLORED_FAMILY_CLASSES = ["T2"];
  const UNCOLORED_RECEPTOR_CLASSES = ["B2", "O1", "O2", "T2"];
  // Figure 1: lines above the column headers (its band's `topLines`, see render), each from the left
  // pill edge of column `fromColumn` to the right pill edge of column `toColumn` (keys), its label
  // centred over it (the abstract's DETAIL_LINES turned upside down) (user, 2026-12-07; they replaced a
  // colour legend). Rows (`row`, top down) TOP_LINE_STEP apart: both lines span the families, so the
  // ligand-based one is a row lower (its label clears the homology-based line sideways, so that's all
  // the room it needs). Each line and its label in its `side`'s SIDE_PAINT stroke, the label bold in
  // TOP_LINE_FONT_SIZE (the figure's topLineFont), but not in capitals (user, 2026-12-08).
  const FIGURE1_TOP_LINES = [
    { row: 0, fromColumn: "class", toColumn: "family", side: "homology", label: "Homology-based classification" },
    { row: 1, fromColumn: "family", toColumn: "modality", side: "ligand", label: "Physiological ligand-based classification" },
  ];
  // Figure 1: an illustrative dashed arrow between two solid bars with end ticks, "|---->|" (user,
  // 2026-12-09). The bars sit ARROW_BAR_GAP under the plot's lowest pill, one under column `from` and
  // one under column `to` (keys). Each is as wide as the straight bottom edge of its column's pills
  // (without their rounded ends) and has LINE_TICK ends, like the top lines. The arrow runs from the
  // `from` bar down to BOTTOM_ARROW_GAP under the plot, along the bottom, and up into the `to` bar. Its
  // label sits over the bottom stretch. Bars, arrow and label are in `side`'s SIDE_PAINT stroke, with
  // the top lines' line width and bold TOP_LINE_FONT_SIZE label. History: on 2026-12-07 it ran from
  // under the Small mol – Other pill to under VN1R2; on 2026-12-09 it went to a solid bar under the
  // modality pills, then to dashed bars under MODALITY and RECEPTOR FAMILY, then to these.
  const FIGURE1_BOTTOM_ARROW = {
    from: "modality",
    to: "receptors",
    side: "ligand",
    label: "Modality classification also applies to receptors",  // was "Modality applies also to receptors" (user, 2026-12-09)
  };
  // Figure 1's key to the sense tags, as the GPCR ligandome column's header: a blank white pill as wide
  // as the column with a sense tag reading SENSE_KEY (in the headers' font, on their baseline) (user,
  // 2026-12-07).
  const SENSE_KEY = "SENSE";
  // Figure 1: the senses tagged, as the table rows' `sense` spells them ("Non-sensory" and "Unknown"
  // are left out). A class gets the tag if all its receptors share the sense (O1, O2, T2, V1), otherwise
  // a family of it does if all of the family's do (A's opsins, C's Taste 1).
  const SENSES = ["Olfaction", "Pheromone-sensing", "Sight", "Taste"];
  // Figure 1: a class's sense tag set by hand, by class code, in place of the one from its rows (V1's
  // rows say "Pheromone-sensing") (user, 2026-12-09).
  const SENSE_OVERRIDES = { V1: "Chemosensing" };

  const SUPERFAMILY_ROOT = ["GPCR", "superfamily"];
  const LIGANDOME_ROOT = ["GPCR", "ligandome"];
  const ELLIPSIS = "…";
  // Abstract: lines under the trees, one row per `row` (top to bottom), each from the left pill edge of
  // tree `from` (or of its column `fromColumn`, by key) to the right pill edge of tree `to` (or of its
  // column `toColumn`) (trees 0-2), with end ticks, its label centred under it (a line too short for its
  // label runs on to the right, see drawDetails). "Homology-based" starts at the classes,
  // not the superfamily root, as only the classes and families are homology-based; the superfamily's
  // own basis, "Has 7TM & helix 8", is under the root (user, 2026-12-07). (The second row, "Applies to
  // receptors" under trees 1+2 and "Applies to ligands and receptors" under tree 3, was removed on
  // 2026-12-06.)
  const DETAIL_LINES = [
    // runOn: on to SECTION_GAP before "Homology-based", as far as that one is from "Physiological
    // ligand-based" (user, 2026-12-09).
    { row: 0, from: 0, fromColumn: "superfamily", to: 0, toColumn: "superfamily", runOn: true, label: "Has 7TM & helix 8" },  // was "7TM & helix 8" (user, 2026-12-09)
    { row: 0, from: 0, fromColumn: "class", to: 0, label: "Homology-based" },
    { row: 0, from: 1, to: 2, label: "Physiological ligand-based" },
  ];
  // Side-by-side: the sense tree's first sense (then SENSE_TABLE_DATA's order, which ends with its
  // trees-only "Unknown" -> G since 2026-12-10).
  const NON_SENSORY = "Non-sensory";
  // Side-by-side sense tree: text added after a class pill's descriptor where the class sits under a
  // sense (not where it's repeated for a family), by sense and class code: the receptors of A and C
  // that other senses take (Opsin (sight), Taste 1, V2) (user, 2026-12-10).
  const SENSE_TREE_CLASS_NOTES = {
    "Non-sensory": { A: "(excl. Opsins)", C: "(excl. T1 & V2)" },
  };
  // Side-by-side: lines with end ticks over the headers, one list per row of trees (top, bottom), as
  // Figure 1's top lines but spanning trees as DETAIL_LINES do (`from`/`to`: trees of the row, 0-1;
  // `fromColumn`/`toColumn`), in INK and DETAIL_FONT_SIZE like the abstract's (the figure's
  // topLineFont) (user, 2026-12-10). Each starts where the abstract's does: "Homology-based" at the
  // classes, "Sense-based" at the senses (both past their GPCR superfamily root), "Physiological
  // ligand-based" across both its trees.
  const SIDE_TOP_LINES = [
    [
      { row: 0, from: 0, fromColumn: "class", to: 0, label: "Homology-based" },
      { row: 0, from: 1, fromColumn: "sense", to: 1, label: "Sense-based" },
    ],
    [
      { row: 0, from: 0, to: 1, label: "Physiological ligand-based" },
    ],
  ];
  // The abstract's title, and the column headers by column key (the roots have none): all in capitals;
  // in the abstract the classification levels ("blue") are in HEADER_BLUE (or on pills, see
  // HEADER_PILL_BLUE) and the things classified (receptors, ligands) in INK, in Figure 1 all of them in
  // INK (the figure's blueHeaders).
  const TITLE = "GPCR CLASSIFICATION";
  const HEADERS = {
    class: { text: "CLASS", blue: true },
    family: { text: "RECEPTOR FAMILY", blue: true },
    modality: { text: "MODALITY", blue: true },
    receptors: { text: "RECEPTORS" },
    ligands: { text: "PHYSIOLOGICAL LIGANDS" },
    sense: { text: "SENSE", blue: true },  // the side-by-side's sense tree; its pill HEADER_PILL_BLUE, as none is in HEADER_PILL_PAINT
  };
  // The abstract's subheaders, each under its column's header (and pill) in the labels' FONT_SIZE,
  // italic, INK: per tree (0-2, and 3 the side-by-side's sense tree), by column key (user, 2026-12-07;
  // tree 3's 2026-12-09).
  const SUBHEADERS = [
    { class: "Sensory", family: "Sensory" },
    { family: "Non-sensory" },
    { modality: "Non-sensory" },
    { class: "Sensory", family: "Sensory" },
  ];

  const FONT = "'Palatino Linotype', Georgia, 'Times New Roman', serif";  // same stack as tree.js
  const FONT_SIZE = 13;         // px, node labels
  const ROOT_FONT_SIZE = 16;    // px, the root labels
  const HEADER_FONT_SIZE = 15;  // px, column headers
  const TITLE_FONT_SIZE = 22;   // px, the abstract's title
  const LINE_HEIGHT = 1.15;     // em, multi-line labels (roots, families)

  const ROW_PITCH = 28;         // px between neighbouring rows of the row set with the most rows; the others spread over the same span
  const GROUP_GAP = 0.6;        // extra room between two groups of a row set (classes' or families' rows), in rows
  const COLUMN_GAP = 55;        // px from one column's widest pill to the next one's
  const DOT_GAP = 180;          // px, Figure 1: from the receptors' pills to the ligands' (the dotted lines)
  const SECTION_GAP = 20;       // px between two trees' pills (headers stay HEADER_MIN_GAP apart)
  const BAND_GAP = 60;          // px, side-by-side: from a row of trees' bottom (its lowest pill, or its detail lines' labels if any) down to the next row's headers' baseline
  const HEADER_MIN_GAP = 16;    // px, least room between neighbouring column headers (a header may overhang its pills)
  const HEADER_GAP = 34;        // px from a header's baseline down to its first row's centre
  const TITLE_GAP = 38;         // px from the title's baseline down to the headers' baseline
  const MARGIN = { top: 30, right: 20, bottom: 30, left: 20 };

  const PAD_X = 8;              // pill padding around the label
  const PAD_Y = 3;
  const PILL_RX = 10;
  const PILL_STROKE = 1.5;
  const ROOT_PILL_STROKE = 2;
  const LINK_WIDTH = 2;
  const DOT_WIDTH = 2;          // px, Figure 1's dotted lines: round dots this wide ...
  const DOT_SPACING = 6;        // ... this far apart (centre to centre)

  const INK = "#000";           // pill outlines and labels, links, dotted lines, black headers, detail lines
  const PILL_FILL = "#fff";
  const HEADER_BLUE = "#22508e";  // the title and the classification-level headers (the class blue of the figures page)
  // The abstract's header pills (headerPills), the text INK: the title on a pill outlined in
  // HEADER_PILL_BLUE (brighter than HEADER_BLUE) and filled with HEADER_TINT of it (the rest white); a
  // blue header on a pill in HEADER_PILL_PAINT (user, 2026-12-07).
  const HEADER_PILL_BLUE = "#2f7ed8";
  const HEADER_TINT = 0.25;
  const HEADER_PAD_X = 10;      // px, header pill padding around the text
  const HEADER_PAD_Y = 4;
  const HEADER_PILL_ROOM = 8;   // px of extra room above the title and between it and the headers, for the pills
  // Figure 1's colours, by side (a column's `side`, or a node's own): homology-based green, ligand-based
  // purple. Each pill outlined in `stroke` and filled with `fill`, each link in its child's `stroke`;
  // labels, headers and dotted lines stay INK. ColorBrewer's PRGn palette (made to go together and
  // colour-blind safe): its darkest green and purple, and its lightest ones as the tints.
  const SIDE_PAINT = {
    homology: { stroke: "#1b7837", fill: "#d9f0d3" },
    ligand: { stroke: "#762a83", fill: "#e7d4e8" },
  };
  const UNCOLORED = "none";     // a node `side` with no SIDE_PAINT: white pill, INK outline and links
  // The abstract's header pills by column key: CLASS green and MODALITY purple, as in Figure 1, and
  // RECEPTOR FAMILY (both trees) a colour of its own, the dark orange and light tint of ColorBrewer's
  // PuOr (the sister palette of PRGn, made to go with the same purple) (user, 2026-12-07).
  const HEADER_PILL_PAINT = {
    class: SIDE_PAINT.homology,
    family: { stroke: "#b35806", fill: "#fee0b6" },
    modality: SIDE_PAINT.ligand,
  };
  const SUBHEADER_GAP = 2;      // px from a header (its pill, if any) down to its subheader
  const SUBHEADER_ROOM = 18;    // px more from the headers down to the first row, with subheaders
  // Figure 1's sense tags: a SENSE_FILL pill (label size and padding as the other pills) outlined like
  // its host, right-aligned under it and overlapping its bottom edge by SENSE_TUCK px, drawn over the
  // host's pill but under its label, so the two read as one (user, 2026-12-07). At 0 the tag's top
  // outline lies on the host's bottom outline; 4 let it cut through the host label's descenders (the
  // "p" of "pleiotropic"). The very light grey sets them apart from the white (uncoloured) pills.
  const SENSE_TUCK = 2;
  const SENSE_FILL = "#f0f0f0";

  const TOP_LINE_DY = 9;        // px, the top lines (Figure 1's, the side-by-side's; and Figure 1's bottom arrow): from a label's baseline down to its line ...
  const TOP_LINE_STEP = 8;      // ... between two rows of lines ...
  const TOP_HEADER_GAP = 24;    // ... and from the lowest line down to the headers' baseline (HEADER_PILL_ROOM more with header pills)
  const TOP_LINE_FONT_SIZE = 17;  // px, their labels (bold; 2 px over the headers', which are in capitals)
  const LINE_TICK = 4;          // px, Figure 1's top lines and bottom bars and the abstract's DETAIL_LINES: their end ticks reach this far above and below the line (user, 2026-12-09)
  const BOTTOM_ARROW_GAP = 40;  // px, Figure 1's bottom arrow: from the lowest pill down to its bottom stretch (room for its label under the bars)
  const ARROW_BAR_GAP = 6;      // px from the lowest pill down to its two bars
  const ARROW_HEAD = 10;        // px, its arrowhead's length (and 0.9 of that wide)
  const ARROW_CORNER = 24;      // px, radius of its rounded corners, like the trees' curved links (0: square corners; user, 2026-12-09)
  const CORNER_K = 0.55;        // a rounded corner's cubic control points, as a share of its radius (0.55: about a quarter circle)
  const ARROW_DASH = [8, 5];    // its dashes (dash, gap), stretched a little so both ends are whole dashes
  const DETAIL_TOP = 34;        // px from the plot's lowest pill down to the first row of lines
  const DETAIL_STEP = 36;       // px between two rows of lines (room for the labels under the upper one)
  const DETAIL_LABEL_DY = 18;   // px from a line down to its label's baseline
  const DETAIL_LABEL_PAD = 6;   // px, least room from a label's end to its line's end (the line runs on to the right if need be)
  const DETAIL_FONT_SIZE = 14;
  const DETAIL_LINE_WIDTH = 2;

  const PNG_SCALE = 4;
  // The abstract's size, [width, height] in px: the journal's graphical-abstract size (at least 1328 x
  // 531, or larger in proportion; user, 2026-12-07). The SVG is this size, the PNG PNG_SCALE times it.
  const ABSTRACT_SIZE = [1328, 531];

  const SVG_NS = "http://www.w3.org/2000/svg";

  // ---------- Data ----------
  function readJson(id) {
    const el = document.getElementById(id);
    try {
      return JSON.parse((el && el.textContent) || "[]");
    } catch (err) {
      return [];
    }
  }

  // Short class code from a class display name: "Class C (Glutamate)" -> "C", "Unclassified" -> "U".
  // Only the stable "Class X" prefix is used (as tree.js's classColorFromName does), never the
  // renamable part in parentheses.
  function classCodeFromName(name) {
    const text = String(name || "").trim();
    const m = /^Class\s+([A-Za-z0-9]+)/.exec(text);
    if (m) return m[1];
    return /^unclassified/i.test(text) ? "U" : "";
  }

  // The page's Classes table rows still drawn, in its order: without HIDDEN_CLASSES, nor the codes in
  // `extraHidden` (optional).
  function shownClasses(extraHidden) {
    const hidden = HIDDEN_CLASSES.concat(extraHidden || []);
    return readJson("classesRowsJson").filter(function (cls) {
      return hidden.indexOf(cls.code) === -1;
    });
  }

  function classLabel(cls) {
    return cls.code + " (" + cls.name + ")";
  }

  function plainText(label) {
    return decodeEntities(String(label || "").replace(/<[^>]+>/g, ""));
  }

  function naturalCompare(a, b) {
    return plainText(a).localeCompare(plainText(b), undefined, { numeric: true, sensitivity: "base" });
  }

  // A family label over two lines, " receptors" on the second, to keep the family column narrow:
  // "Metabotropic glutamate receptors" -> ["Metabotropic glutamate", "receptors"].
  function familyLines(family) {
    const m = /^(.*\S)\s+(receptors)$/i.exec(family);
    return m ? [m[1], m[2]] : [family];
  }

  function receptorLabel(row) {
    if (RECEPTOR_LABEL === "gene") return row.gene_name || "";
    const name = (row.protein && row.protein.anchor_html) || row.gene_name || "";
    return name.replace(/\s+receptor$/i, "");
  }

  // Receptor labels of each LIGAND_CLASS family, in natural order (mGlu1 ... mGlu8).
  function receptorsByFamily(receptorRows) {
    const out = {};
    receptorRows.forEach(function (row) {
      if (classCodeFromName(row.receptor_class) !== LIGAND_CLASS || !row.receptor_family) return;
      (out[row.receptor_family] = out[row.receptor_family] || []).push(receptorLabel(row));
    });
    Object.keys(out).forEach(function (family) { out[family].sort(naturalCompare); });
    return out;
  }

  // Receptor families of each class code, in the page's Receptor families table order.
  function familiesByClass() {
    const out = {};
    readJson("rfRowsJson").forEach(function (row) {
      const list = out[row.class_symbol] = out[row.class_symbol] || [];
      if (row.receptor_family && list.indexOf(row.receptor_family) === -1) list.push(row.receptor_family);
    });
    return out;
  }

  // At most `max` labels, the last one ELLIPSIS if some were cut.
  function truncate(labels, max) {
    return labels.length > max ? labels.slice(0, max - 1).concat([ELLIPSIS]) : labels;
  }

  function mean(values) {
    return values.reduce(function (sum, v) { return sum + v; }, 0) / (values.length || 1);
  }

  // Figure 1: the `sense` shared by all receptors of a class (key: its code) or of a family (key: code
  // + "|" + family name), null where they differ.
  function sharedSenses(receptorRows) {
    const out = {};
    function note(key, sense) {
      out[key] = key in out && out[key] !== sense ? null : sense;
    }
    receptorRows.forEach(function (row) {
      const code = classCodeFromName(row.receptor_class);
      note(code, row.sense || null);
      note(code + "|" + row.receptor_family, row.sense || null);
    });
    return out;
  }

  // ---------- Model ----------
  // A tree ("section"): its columns (left to right; each {key, header, side?, gapBefore?}, a string meaning
  // just the key), nodes, links ({from, to}, always from a column to the next one to its right), dots
  // ({from, to}: Figure 1's dotted lines, receptor -> ligand) and its `rowSets`: the nodes spread evenly
  // over the whole height, each set a list of groups (top to bottom, GROUP_GAP apart). Every other node
  // is centred on its `centreOn` nodes (first to last).
  function makeSection(index, columns) {
    const s = {
      index: index,
      columns: columns.map(function (c) {
        const col = typeof c === "string" ? { key: c } : Object.assign({}, c);
        col.header = HEADERS[col.key] || null;
        return col;
      }),
      nodes: [],
      links: [],
      dots: [],
      rowSets: [],
      // A node in column number `col`.
      add: function (col, lines, extra) {
        const n = Object.assign({ lines: lines, column: s.columns[col], centreOn: [] }, extra || {});
        s.nodes.push(n);
        return n;
      },
      link: function (from, to) {
        s.links.push({ from: from, to: to });
      },
      dot: function (from, to) {
        s.dots.push({ from: from, to: to });
      },
    };
    return s;
  }

  // Tree 1's classes ({code, name, sense?}), top to bottom: the page's Classes table rows still drawn
  // (shownClasses), each followed by the ABSTRACT_EXTRA_CLASSES placed after it.
  function homologyClasses() {
    const classes = [];
    shownClasses().forEach(function (cls) {
      classes.push(cls);
      ABSTRACT_EXTRA_CLASSES.forEach(function (extra) {
        if (extra.after === cls.code) classes.push({ code: extra.code, name: extra.name, sense: extra.sense });
      });
    });
    return classes;
  }

  // Abstract 1) GPCR superfamily -> classes (with ABSTRACT_EXTRA_CLASSES) -> receptor families of
  // EXPANDED_CLASSES. The classes spread evenly over the height, and so do the families (one group per
  // class).
  function buildHomology() {
    const s = makeSection(0, ["superfamily", "class", "family"]);
    const families = familiesByClass();
    const root = s.add(0, SUPERFAMILY_ROOT, { root: true });
    const familyGroups = [];
    homologyClasses().forEach(function (cls) {
      // Code left-aligned, descriptor centred, without parentheses (drawSplitLabel; user, 2026-12-09).
      const classNode = s.add(1, [classLabel(cls)], { split: [cls.code, cls.name] });
      s.link(root, classNode);
      root.centreOn.push(classNode);
      if (EXPANDED_CLASSES.indexOf(cls.code) === -1) return;
      const group = truncate(families[cls.code] || [], MAX_FAMILIES).map(function (family) {
        const familyNode = s.add(2, familyLines(family));
        s.link(classNode, familyNode);
        return familyNode;
      });
      if (group.length) familyGroups.push(group);
    });
    s.rowSets = [[root.centreOn], familyGroups];
    return s;
  }

  // Side-by-side, top right: GPCR superfamily -> sense -> classes -> receptor family (user, 2026-12-10;
  // until then the senses were the right-most column, gathering their classes), from the page's
  // SENSE_TABLE_DATA (#abstractSenseRowsJson, its trees-only rows included): NON_SENSORY first, then its
  // order. One group of rows per sense: its classes, of tree 1's (homologyClasses) in that order (a
  // class code in the sense's `classes`, or an ABSTRACT_EXTRA_CLASSES `sense` naming it;
  // SENSE_TREE_CLASS_NOTES after their descriptor); then, for each of its `families`, that family's
  // class pill again (A and C appear more than once; user, 2026-12-09) with the family's pill on its
  // row. A class no sense names, and a sense with nothing to draw, are left out.
  function buildSense() {
    const s = makeSection(3, ["superfamily", "sense", "class", "family"]);
    const classes = homologyClasses();
    const table = readJson("abstractSenseRowsJson");
    const senses = table.filter(function (row) { return row.sense === NON_SENSORY; })
      .concat(table.filter(function (row) { return row.sense !== NON_SENSORY; }));
    const root = s.add(0, SUPERFAMILY_ROOT, { root: true });
    const groups = [];
    senses.forEach(function (row) {
      const own = classes.filter(function (cls) {
        return cls.sense ? cls.sense === row.sense : (row.classes || []).indexOf(cls.code) !== -1;
      });
      const viaFamily = (row.families || []).map(function (family) {
        const cls = classes.filter(function (c) { return c.code === family.class; })[0];
        return cls ? { family: family, cls: cls } : null;
      }).filter(Boolean);
      if (!own.length && !viaFamily.length) return;
      const senseNode = s.add(1, [row.sense]);
      s.link(root, senseNode);
      root.centreOn.push(senseNode);
      const group = [];
      // `note` (optional): SENSE_TREE_CLASS_NOTES' text after the descriptor.
      function addClass(cls, note) {
        // Code left-aligned, descriptor centred, as in tree 1 (drawSplitLabel).
        const name = note ? cls.name + " " + note : cls.name;
        const classNode = s.add(2, [classLabel({ code: cls.code, name: name })], { split: [cls.code, name] });
        s.link(senseNode, classNode);
        senseNode.centreOn.push(classNode);
        group.push(classNode);
        return classNode;
      }
      const notes = SENSE_TREE_CLASS_NOTES[row.sense] || {};
      own.forEach(function (cls) { addClass(cls, notes[cls.code]); });
      viaFamily.forEach(function (entry) {
        const classNode = addClass(entry.cls);
        const familyNode = s.add(3, familyLines(entry.family.tree), { centreOn: [classNode] });
        s.link(classNode, familyNode);
      });
      groups.push(group);
    });
    s.rowSets = [groups];
    return s;
  }

  // Abstract 2) GPCR ligandome -> LIGAND_CLASS families' principal ligands -> their receptors -> the
  // families (receptors fan out from their ligand and gather into their family).
  function buildLigand(receptorRows) {
    const s = makeSection(1, ["ligandome", "ligands", "receptors", "family"]);
    const names = familiesByClass()[LIGAND_CLASS] || [];
    const ordered = names
      .filter(function (family) { return FAMILIES_LAST.indexOf(family) === -1; })
      .concat(FAMILIES_LAST.filter(function (family) { return names.indexOf(family) !== -1; }));
    const receptors = receptorsByFamily(receptorRows);
    const root = s.add(0, LIGANDOME_ROOT, { root: true });
    const rows = [];
    const ligandByLabel = {};
    ordered.forEach(function (family) {
      const label = PRINCIPAL_LIGANDS[family];
      if (!label) return;
      let ligand = ligandByLabel[label];
      if (!ligand) {
        ligand = ligandByLabel[label] = s.add(1, [label]);
        s.link(root, ligand);
        root.centreOn.push(ligand);
      }
      const familyNode = s.add(3, familyLines(family));
      const labels = truncate(receptors[family] || [], MAX_RECEPTORS);
      labels.forEach(function (receptor) {
        const receptorNode = s.add(2, [receptor]);
        s.link(ligand, receptorNode);
        s.link(receptorNode, familyNode);
        ligand.centreOn.push(receptorNode);
        familyNode.centreOn.push(receptorNode);
        rows.push(receptorNode);
      });
      if (!labels.length) {
        // No receptor rows (shouldn't happen): the family sits on its own row, linked to its ligand.
        s.link(ligand, familyNode);
        ligand.centreOn.push(familyNode);
        rows.push(familyNode);
      }
    });
    s.rowSets = [[rows]];
    return s;
  }

  // Abstract 3) GPCR ligandome -> REPRESENTATIVE_LIGANDS -> low-level modality, in the page's Modality
  // table order (grouped by high-level modality, LOW_FIRST first in their group).
  function buildModality() {
    const s = makeSection(2, ["ligandome", "ligands", "modality"]);
    const groups = [];
    const groupByName = {};
    readJson("ligandTypeRowsJson").forEach(function (row) {
      let group = groupByName[row.ligand_group];
      if (!group) {
        group = groupByName[row.ligand_group] = { name: row.ligand_group, lows: [] };
        groups.push(group);
      }
      if (group.lows.indexOf(row.ligand_type) === -1) group.lows.push(row.ligand_type);
    });
    const root = s.add(0, LIGANDOME_ROOT, { root: true });
    const rows = [];
    groups.forEach(function (group) {
      const lows = group.lows.filter(function (low) { return LOW_FIRST.indexOf(low) !== -1; })
        .concat(group.lows.filter(function (low) { return LOW_FIRST.indexOf(low) === -1; }));
      lows.forEach(function (lowName) {
        const low = s.add(2, [lowName]);
        (REPRESENTATIVE_LIGANDS[lowName] || []).forEach(function (label) {
          const ligand = s.add(1, [label]);
          s.link(root, ligand);
          s.link(ligand, low);
          root.centreOn.push(ligand);
          low.centreOn.push(ligand);
          rows.push(ligand);
        });
        if (!low.centreOn.length) rows.push(low);
      });
    });
    s.rowSets = [[rows]];
    return s;
  }

  // Figure 1's right-hand order (modalities top to bottom, each with its ligands), improved in place by
  // swapping neighbours (two modalities, or two ligands of one) while that lowers the number of dotted
  // lines that cross: two cross if their receptors and their ligands are in opposite orders.
  function fewerCrossings(modalities) {
    function crossings() {
      const lines = [];  // [receptor row, ligand rank]
      let rank = 0;
      modalities.forEach(function (modality) {
        modality.ligands.forEach(function (ligand) {
          ligand.receptors.forEach(function (r) { lines.push([r.pos, rank]); });
          rank += 1;
        });
      });
      let n = 0;
      lines.forEach(function (a, i) {
        lines.slice(i + 1).forEach(function (b) {
          if ((a[0] - b[0]) * (a[1] - b[1]) < 0) n += 1;
        });
      });
      return n;
    }
    function swap(list, i) {
      const t = list[i];
      list[i] = list[i + 1];
      list[i + 1] = t;
    }
    const lists = [modalities].concat(modalities.map(function (m) { return m.ligands; }));
    let best = crossings();
    let improved = true;
    while (improved) {
      improved = false;
      lists.forEach(function (list) {
        for (let i = 0; i + 1 < list.length; i++) {
          swap(list, i);
          const n = crossings();
          if (n < best) {
            best = n;
            improved = true;
          } else {
            swap(list, i);
          }
        }
      });
    }
  }

  // Figure 1: GPCR superfamily -> classes -> FIGURE1's families -> their receptors, then (mirrored, the
  // root on the right) ligands -> modalities -> GPCR ligandome, with a dotted line from each receptor
  // to its ligand. Left row set: one group per family (its receptors) and per unexpanded class; right
  // row set: one group per modality (its ligands), modalities and ligands ordered by the mean row of
  // their receptors, then by fewerCrossings, so the dotted lines cross as little as possible.
  function buildFigure1(receptorRows) {
    // Each column's `side` (or a node's own) picks its SIDE_PAINT.
    const s = makeSection(0, [
      { key: "superfamily", side: "homology" },
      { key: "class", side: "homology" },
      { key: "family", side: "ligand" },  // HOMOLOGY_FAMILY_CLASSES' families: "homology" (and see UNCOLORED)
      { key: "receptors", side: "ligand" },
      { key: "ligands", side: "ligand", gapBefore: DOT_GAP },
      { key: "modality", side: "ligand" },
      { key: "ligandome", side: "ligand" },
    ]);
    const senses = sharedSenses(receptorRows);
    function senseOf(key) {
      return SENSES.indexOf(senses[key]) !== -1 ? senses[key] : null;
    }
    const rowByGene = {};
    receptorRows.forEach(function (row) {
      if (row.gene_name && !rowByGene[row.gene_name]) rowByGene[row.gene_name] = row;
    });

    // Class code -> its families ({name, entries: [{label, ligand, low}]}), in FIGURE1 then
    // FIGURE1_EXTRA order. Family names repeat across classes ("Orphan receptors"), so they're only
    // ever looked up within a class.
    const familiesByCode = {};
    function addEntry(code, familyName, entry) {
      const families = familiesByCode[code] = familiesByCode[code] || [];
      let family = families.filter(function (f) { return f.name === familyName; })[0];
      if (!family) {
        family = { name: familyName, entries: [] };
        families.push(family);
      }
      family.entries.push(entry);
    }
    FIGURE1.forEach(function (entry) {
      const row = rowByGene[entry[0]];
      if (!row) return;
      addEntry(classCodeFromName(row.receptor_class), row.receptor_family,
        { label: receptorLabel(row), ligand: entry[1], low: entry[2] });
    });
    FIGURE1_EXTRA.forEach(function (extra) {
      addEntry(extra[0], extra[1], { label: extra[2], ligand: null, low: null });
    });

    // Left tree.
    const superfamily = s.add(0, SUPERFAMILY_ROOT, { root: true });
    const leftGroups = [];
    const receptors = [];  // receptor nodes, top to bottom
    shownClasses(FIGURE1_HIDDEN_CLASSES).forEach(function (cls) {
      // Code left-aligned, descriptor centred, as in the abstract (drawSplitLabel; user, 2026-12-09).
      const classNode = s.add(1, [classLabel(cls)], {
        split: [cls.code, cls.name],
        sense: SENSE_OVERRIDES[cls.code] || senseOf(cls.code),
      });
      s.link(superfamily, classNode);
      superfamily.centreOn.push(classNode);
      const families = familiesByCode[cls.code] || [];
      if (!families.length) {
        leftGroups.push([classNode]);  // unexpanded: the class is a row of its own
        return;
      }
      // A null side is the column's ("ligand").
      const familySide = HOMOLOGY_FAMILY_CLASSES.indexOf(cls.code) !== -1 ? "homology"
        : UNCOLORED_FAMILY_CLASSES.indexOf(cls.code) !== -1 ? UNCOLORED : null;
      const receptorSide = UNCOLORED_RECEPTOR_CLASSES.indexOf(cls.code) !== -1 ? UNCOLORED : null;
      families.forEach(function (family) {
        const familyNode = s.add(2, familyLines(family.name), {
          side: familySide,
          sense: classNode.sense ? null : senseOf(cls.code + "|" + family.name),  // the class's tag wins
        });
        s.link(classNode, familyNode);
        classNode.centreOn.push(familyNode);
        leftGroups.push(family.entries.map(function (entry) {
          const receptor = s.add(3, [entry.label], { side: receptorSide, ligand: entry.ligand, low: entry.low });
          s.link(familyNode, receptor);
          familyNode.centreOn.push(receptor);
          receptors.push(receptor);
          return receptor;
        }));
      });
    });
    // Each left row's position in rows (as placeRows will count it), to order the right-hand side.
    let pos = 0;
    leftGroups.forEach(function (group, i) {
      if (i) pos += GROUP_GAP;
      group.forEach(function (n) { n.pos = pos; pos += 1; });
    });

    // Right tree: ligands (each once) grouped by modality; receptors without one (FIGURE1_EXTRA) have
    // no dotted line.
    const ligands = [];
    const ligandByLabel = {};
    receptors.forEach(function (receptor) {
      if (!receptor.ligand) return;
      let ligand = ligandByLabel[receptor.ligand];
      if (!ligand) {
        ligand = ligandByLabel[receptor.ligand] = { label: receptor.ligand, low: receptor.low, receptors: [] };
        ligands.push(ligand);
      }
      ligand.receptors.push(receptor);
    });
    const modalities = [];
    const modalityByName = {};
    ligands.forEach(function (ligand) {
      ligand.pos = mean(ligand.receptors.map(function (r) { return r.pos; }));
      let modality = modalityByName[ligand.low];
      if (!modality) {
        modality = modalityByName[ligand.low] = { name: ligand.low, ligands: [], positions: [] };
        modalities.push(modality);
      }
      modality.ligands.push(ligand);
      ligand.receptors.forEach(function (r) { modality.positions.push(r.pos); });
    });
    function byPos(a, b) { return a.pos - b.pos; }
    modalities.forEach(function (modality) {
      modality.pos = mean(modality.positions);
      modality.ligands.sort(byPos);
    });
    modalities.sort(byPos);
    fewerCrossings(modalities);

    const ligandome = s.add(6, LIGANDOME_ROOT, { root: true });
    const rightGroups = modalities.map(function (modality) {
      const modalityNode = s.add(5, [modality.name]);
      s.link(modalityNode, ligandome);
      ligandome.centreOn.push(modalityNode);
      return modality.ligands.map(function (ligand) {
        const ligandNode = s.add(4, [ligand.label]);
        s.link(ligandNode, modalityNode);
        modalityNode.centreOn.push(ligandNode);
        ligand.receptors.forEach(function (receptor) { s.dot(receptor, ligandNode); });
        return ligandNode;
      });
    });

    s.rowSets = [leftGroups, rightGroups];
    return s;
  }

  // ---------- Labels ----------
  // Copied from tree.js's custom_decodeHtmlEntities (kept separate so this file can be deleted alone).
  function decodeEntities(text) {
    return String(text || "").replace(/&[A-Za-z0-9#]+;/g, function (entity) {
      const el = document.createElement("textarea");
      el.innerHTML = entity;
      return el.value || entity;
    });
  }

  // Fill an SVG <text>/<tspan> with tspans: plain runs, <sub>/<sup> runs shifted and smaller, <i>
  // italic. Built with DOM calls (not innerHTML), so stray "<" or "&" in a label can't break the markup.
  function setLabel(textEl, label) {
    let style = null;
    decodeEntities(label).split(/(<\/?(?:sub|sup|i)>)/).forEach(function (part) {
      const tag = /^<(\/?)(sub|sup|i)>$/.exec(part);
      if (tag) {
        style = tag[1] ? null : tag[2];
        return;
      }
      if (!part) return;
      const tspan = document.createElementNS(SVG_NS, "tspan");
      tspan.textContent = part;
      if (style === "sub" || style === "sup") {
        tspan.setAttribute("baseline-shift", style === "sub" ? "-0.18em" : "0.35em");
        tspan.setAttribute("font-size", "70%");
      } else if (style === "i") {
        tspan.setAttribute("font-style", "italic");
      }
      textEl.appendChild(tspan);
    });
  }

  // A pill's label (one or more lines), centred on its node's <g>; records its bbox on `n` (the box
  // is added later by drawPillBox, once the column's pill width is known). A node with `split`
  // ([code, descriptor]) gets two texts instead, placed by drawPillBox: see drawSplitLabel.
  function drawLabel(parent, n, sectionIndex) {
    const g = parent.append("g")
      .attr("class", "ga_node")
      .attr("data-section", sectionIndex + 1)
      .attr("data-column", n.column.key);
    function labelText(anchor) {
      return g.append("text")
        .attr("text-anchor", anchor)
        .style("font-family", FONT)
        .style("font-size", (n.root ? ROOT_FONT_SIZE : FONT_SIZE) + "px")
        .style("font-weight", n.root ? "bold" : "normal")
        .style("fill", INK);
    }
    n.g = g;
    if (n.split) {
      drawSplitLabel(n, labelText("start"), labelText("middle"));
      return;
    }
    const text = labelText("middle");
    if (n.lines.length === 1) {
      text.attr("dy", "0.35em");
      setLabel(text.node(), n.lines[0]);
    } else {
      const firstDy = 0.35 - (n.lines.length - 1) * LINE_HEIGHT / 2;
      n.lines.forEach(function (line, i) {
        const tspan = text.append("tspan")
          .attr("x", 0)
          .attr("dy", (i === 0 ? firstDy : LINE_HEIGHT) + "em");
        setLabel(tspan.node(), line);
      });
    }

    n.bb = text.node().getBBox();
    n.labelWidth = n.bb.width + 2 * PAD_X;
    n.height = n.bb.height + 2 * PAD_Y;
  }

  // A one-line label in two parts (both figures' classes, user 2026-12-09): the code left-aligned in
  // the pill, the descriptor centred between the column's widest code and the pill's right edge.
  // Measures both (codeWidth, descWidth); the pill is centred on the node (bb.x 0), and its width
  // (labelWidth) is set by render once the column's widest code is known (splitWidth).
  function drawSplitLabel(n, code, desc) {
    code.attr("dy", "0.35em");
    desc.attr("dy", "0.35em");
    setLabel(code.node(), n.split[0]);
    setLabel(desc.node(), n.split[1]);
    const cb = code.node().getBBox();
    const db = desc.node().getBBox();
    const top = Math.min(cb.y, db.y);
    const bottom = Math.max(cb.y + cb.height, db.y + db.height);
    n.codeEl = code;
    n.descEl = desc;
    n.codeWidth = cb.width;
    n.descWidth = db.width;
    n.bb = { x: 0, y: top, width: 0, height: bottom - top };
    n.height = n.bb.height + 2 * PAD_Y;
  }

  // A split label's pill width, given its column's widest code: PAD_X, the code area, then the
  // descriptor with PAD_X either side.
  function splitWidth(n, codeWidth) {
    return 3 * PAD_X + codeWidth + n.descWidth;
  }

  // The rounded box behind a label, `width` wide and centred on the label: filled and outlined with
  // `paint` ({fill, stroke}; white and INK if none). Records the pill's edges (relative to the node's
  // position) on `n`.
  function drawPillBox(n, width, paint) {
    const cx = n.bb.x + n.bb.width / 2;
    const h = n.height;
    n.g.insert("rect", "text")
      .attr("x", cx - width / 2)
      .attr("y", n.bb.y - PAD_Y)
      .attr("width", width)
      .attr("height", h)
      .attr("rx", Math.min(PILL_RX, h / 2))
      .attr("ry", Math.min(PILL_RX, h / 2))
      .style("fill", paint ? paint.fill : PILL_FILL)
      .style("stroke", paint ? paint.stroke : INK)
      .style("stroke-width", (n.root ? ROOT_PILL_STROKE : PILL_STROKE) + "px");
    n.width = width;
    n.leftEdge = cx - width / 2;
    n.rightEdge = cx + width / 2;
    n.bottomEdge = n.bb.y + n.bb.height + PAD_Y;
    if (n.split) {
      // The code at the left padding, the descriptor centred from the column's widest code to the edge.
      const codeEnd = n.leftEdge + PAD_X + n.column.codeWidth;
      n.codeEl.attr("x", n.leftEdge + PAD_X);
      n.descEl.attr("x", (codeEnd + n.rightEdge) / 2);
    }
  }

  // Figure 1: node `n`'s sense tag (see SENSE_TUCK), outlined in its host's `paint` stroke (INK if
  // none). Goes into the node's own group, between its pill and its label (so call it after
  // drawPillBox), in the node's coordinates. Moves n.bottomEdge down to the tag's.
  function drawSenseTag(n, paint) {
    const g = n.g.insert("g", "text").attr("class", "ga_sense");
    const text = g.append("text")
      .attr("text-anchor", "end")
      .attr("dy", "0.35em")
      .style("font-family", FONT)
      .style("font-size", FONT_SIZE + "px")
      .style("fill", INK)
      .text(n.sense);
    const bb = text.node().getBBox();
    const w = bb.width + 2 * PAD_X;
    const h = bb.height + 2 * PAD_Y;
    const top = n.bottomEdge - SENSE_TUCK;
    drawPillRect(g, n.rightEdge - w, top, w, h, SENSE_FILL, paint ? paint.stroke : INK);
    // The text's box (measured at 0,0) moved inside the pill's padding.
    text.attr("x", n.rightEdge - PAD_X - (bb.x + bb.width))
      .attr("y", top + PAD_Y - bb.y);
    n.bottomEdge = top + h;
  }

  // A plain pill (rounded rect) in `g`, under its text if it has one already.
  function drawPillRect(g, x, y, w, h, fill, stroke) {
    return g.insert("rect", "text")
      .attr("x", x)
      .attr("y", y)
      .attr("width", w)
      .attr("height", h)
      .attr("rx", Math.min(PILL_RX, h / 2))
      .attr("ry", Math.min(PILL_RX, h / 2))
      .style("fill", fill)
      .style("stroke", stroke)
      .style("stroke-width", PILL_STROKE + "px");
  }

  // Figure 1's key to the sense tags (SENSE_KEY): a blank white pill `width` wide and `pillH` high, its
  // right edge at `right`, with a sense tag reading SENSE_KEY under it as on a node, the tag's text in
  // the headers' font on `baseline` (the headers').
  function drawSenseKey(g, right, width, pillH, baseline) {
    const key = g.append("g").attr("class", "ga_sense_key");
    const tag = key.append("g").attr("class", "ga_sense");
    const text = tag.append("text")
      .style("font-family", FONT)
      .style("font-size", HEADER_FONT_SIZE + "px")
      .style("font-weight", "bold")
      .style("fill", INK)
      .text(SENSE_KEY);
    const bb = text.node().getBBox();  // at 0,0: bb.y is the top's offset from the baseline
    const w = bb.width + 2 * PAD_X;
    const h = bb.height + 2 * PAD_Y;
    const top = baseline + bb.y - PAD_Y;
    text.attr("x", right - PAD_X - (bb.x + bb.width)).attr("y", baseline);
    drawPillRect(tag, right - w, top, w, h, SENSE_FILL, INK);
    key.insert("rect", "g")
      .attr("x", right - width)
      .attr("y", top + SENSE_TUCK - pillH)
      .attr("width", width)
      .attr("height", pillH)
      .attr("rx", Math.min(PILL_RX, pillH / 2))
      .attr("ry", Math.min(PILL_RX, pillH / 2))
      .style("fill", PILL_FILL)
      .style("stroke", INK)
      .style("stroke-width", PILL_STROKE + "px");
  }

  // A bold, centred text (placed later): a column header ({text, blue}) or the title; returns its
  // selection, its pill's paint ({fill, stroke}, or null for none; drawn by drawHeadingPill once
  // placed) and its width (the pill's, if it has one).
  function drawHeading(parent, text, color, size, cls, pillPaint) {
    const el = parent.append("text")
      .attr("class", cls)
      .attr("text-anchor", "middle")
      .style("font-family", FONT)
      .style("font-size", size + "px")
      .style("font-weight", "bold")
      .style("fill", color)
      .text(text);
    const width = el.node().getBBox().width + (pillPaint ? 2 * HEADER_PAD_X : 0);
    return { el: el, pill: pillPaint || null, width: width };
  }

  // A subheader (placed later by placeSubheading): FONT_SIZE italic INK text; returns its selection and
  // width.
  function drawSubheading(parent, text) {
    const el = parent.append("text")
      .attr("class", "ga_subheader")
      .attr("text-anchor", "middle")
      .style("font-family", FONT)
      .style("font-size", FONT_SIZE + "px")
      .style("font-style", "italic")
      .style("fill", INK)
      .text(text);
    return { el: el, width: el.node().getBBox().width };
  }

  // Column `col`'s subheader, centred under its placed header: SUBHEADER_GAP below the header text, or
  // below its pill.
  function placeSubheading(col) {
    const hb = col.headerEl.el.node().getBBox();
    const below = hb.y + hb.height + (col.headerEl.pill ? HEADER_PAD_Y : 0) + SUBHEADER_GAP;
    const sb = col.subEl.el.node().getBBox();  // still at y 0, so sb.y is the top's offset from the baseline
    col.subEl.el.attr("x", col.x).attr("y", below - sb.y);
  }

  // The pill behind a placed heading, in its paint, inserted just before its text.
  function drawHeadingPill(heading) {
    const text = heading.el.node();
    const bb = text.getBBox();
    const h = bb.height + 2 * HEADER_PAD_Y;
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("class", "ga_header_pill");
    rect.setAttribute("x", bb.x - HEADER_PAD_X);
    rect.setAttribute("y", bb.y - HEADER_PAD_Y);
    rect.setAttribute("width", bb.width + 2 * HEADER_PAD_X);
    rect.setAttribute("height", h);
    rect.setAttribute("rx", Math.min(PILL_RX, h / 2));
    rect.setAttribute("ry", Math.min(PILL_RX, h / 2));
    rect.style.fill = heading.pill.fill;
    rect.style.stroke = heading.pill.stroke;
    rect.style.strokeWidth = PILL_STROKE + "px";
    text.parentNode.insertBefore(rect, text);
  }

  // ---------- Layout ----------
  // A node's row: a row-set node's is set by placeRows; any other node sits midway between the first
  // and last of its `centreOn` nodes (a parent on its children, a family on its receptors, a modality
  // on its ligands).
  function rowOf(n) {
    if (n.y === undefined) {
      const c = n.centreOn;
      n.y = c.length ? (rowOf(c[0]) + rowOf(c[c.length - 1])) / 2 : 0;
    }
    return n.y;
  }

  // The rows a row set takes: one per node, GROUP_GAP more between two groups, minus one.
  function rowUnits(groups) {
    const filled = groups.filter(function (group) { return group.length; });
    const n = filled.reduce(function (sum, group) { return sum + group.length; }, 0);
    return Math.max(n - 1, 0) + Math.max(filled.length - 1, 0) * GROUP_GAP;
  }

  // Each of a section's row sets evenly over [top, top + span] (GROUP_GAP between its groups), then
  // every other node on its row (any earlier placement dropped first).
  function placeRows(s, top, span) {
    s.nodes.forEach(function (n) { n.y = undefined; });
    s.rowSets.forEach(function (groups) {
      const units = rowUnits(groups);
      const step = units ? span / units : 0;
      let pos = 0;
      groups.filter(function (group) { return group.length; }).forEach(function (group, i) {
        if (i) pos += GROUP_GAP;
        group.forEach(function (n) {
          n.y = top + (units ? pos * step : span / 2);
          pos += 1;
        });
      });
    });
    s.nodes.forEach(rowOf);
  }

  // A section's column by key (none for no key).
  function columnOf(section, key) {
    return key ? section.columns.filter(function (col) { return col.key === key; })[0] : null;
  }

  // Horizontal cubic curve (flat at both ends), as in tree.js's "Tree - Organic" layout.
  function curve(sx, sy, tx, ty) {
    const mx = (sx + tx) / 2;
    return "M" + sx + "," + sy + "C" + mx + "," + sy + " " + mx + "," + ty + " " + tx + "," + ty;
  }

  // A line's ends over a row of trees `sections` (DETAIL_LINES' and the top lines' `from`/`to`: trees
  // counted within the row, `from` 0 if unset, `to` the same as `from` if unset): from the left pill edge
  // of tree `from`'s column `fromColumn` (by key; its first column if unset) to the right pill edge of
  // tree `to`'s column `toColumn` (its last if unset). With `overHeaders` (the top lines, which sit
  // right over the headers), an end column's header (or header pill) wider than its pills sets that
  // end instead (user, 2026-12-10: the side-by-side's RECEPTOR FAMILY pills stuck out past the ticks).
  // Null if a tree is missing.
  function lineSpan(sections, line, overHeaders) {
    const from = sections[line.from || 0];
    const to = sections[line.to === undefined ? line.from || 0 : line.to];
    if (!from || !to) return null;
    const start = columnOf(from, line.fromColumn) || from.columns[0];
    const end = columnOf(to, line.toColumn) || to.columns[to.columns.length - 1];
    function half(col) {
      return Math.max(col.width, overHeaders && col.headerEl ? col.headerEl.width : 0) / 2;
    }
    return { x1: start.x - half(start), x2: end.x + half(end) };
  }

  // ---------- Render ----------
  // Draw `bands` into `host` as one SVG: each band ({sections, topLines, details}) a row of trees
  // ("sections") side by side, left to right, with its own headers and rows, its `topLines` (as
  // FIGURE1_TOP_LINES or SIDE_TOP_LINES, trees counted within the band; none if unset) over its headers
  // and its `details` (lines as DETAIL_LINES, likewise) under it; the bands stacked top to bottom,
  // BAND_GAP apart. `opts`: svgId, title (drawn over the first band's headers if set), blueHeaders
  // (classification-level headers in HEADER_BLUE, else INK), headerPills (the title and the blue headers
  // on pills, see HEADER_PILL_BLUE), sideColors (pills and links in their node's or column's SIDE_PAINT),
  // headerColors (pills and links in their column's header pill paint, as sideColors; the
  // side-by-side's toggle),
  // size ([width, height]: the SVG's size, the rows spread out to fill its aspect ratio (one band only);
  // else the plot's own size), subheaders (SUBHEADERS: per tree, by column key, under the headers),
  // topLineFont (the top lines' labels: {size, bold}), bottomArrow (FIGURE1_BOTTOM_ARROW, under the last
  // band's plot), senseKey (a column key: drawSenseKey as that column's header, in the last tree). Nodes
  // with a `sense` get a tag.
  function render(host, bands, opts) {
    // getBBox needs a visible pane (the fetch may finish after the pane was left; it's redrawn on the
    // next show).
    if (!host || !window.d3 || host.offsetParent === null) return;
    host.innerHTML = "";

    // A node's pill paint: its own or its column's side colours with sideColors; its column's header
    // pill paint with headerColors (none if the header has no pill); else none (white and INK).
    function paintOf(n) {
      if (opts.headerColors) return (n.column.headerEl && n.column.headerEl.pill) || null;
      return (opts.sideColors && SIDE_PAINT[n.side || n.column.side]) || null;
    }
    // A header pill's paint with headerPills: its column's HEADER_PILL_PAINT, else (the title, or a
    // column without one) HEADER_PILL_BLUE with a HEADER_TINT fill.
    const bluePill = { stroke: HEADER_PILL_BLUE, fill: d3.interpolateRgb("#fff", HEADER_PILL_BLUE)(HEADER_TINT) };
    function headerPaint(col) {
      return (col && HEADER_PILL_PAINT[col.key]) || bluePill;
    }
    const sections = [].concat.apply([], bands.map(function (band) { return band.sections; }));

    const svg = d3.select(host).append("svg")
      .attr("id", opts.svgId)
      .attr("xmlns", SVG_NS);
    const gLinks = svg.append("g").attr("class", "ga_links");
    const gDots = svg.append("g").attr("class", "ga_dots");
    const gNodes = svg.append("g").attr("class", "ga_nodes");
    const gHeaders = svg.append("g").attr("class", "ga_headers");

    // 1) Labels and headers first (unplaced), to measure them; then the boxes, every pill as wide as
    // the widest label in its column.
    let pillH = 0;  // a one-line pill's height (not counting the larger root font)
    bands.forEach(function (band) {
      band.hasSubheaders = false;
      band.sections.forEach(function (s) {
        s.nodes.forEach(function (n) { drawLabel(gNodes, n, s.index); });
        s.columns.forEach(function (col) {
          col.width = 0;
          // A blue header: HEADER_BLUE text, or with headerPills INK text on a pill (headerPaint).
          const blue = !!(col.header && col.header.blue && opts.blueHeaders);
          col.headerEl = col.header
            ? drawHeading(gHeaders, col.header.text, blue && !opts.headerPills ? HEADER_BLUE : INK,
              HEADER_FONT_SIZE, "ga_header", blue && opts.headerPills ? headerPaint(col) : null)
            : null;
          const sub = col.headerEl && opts.subheaders && (opts.subheaders[s.index] || {})[col.key];
          col.subEl = sub ? drawSubheading(gHeaders, sub) : null;
          if (sub) band.hasSubheaders = true;
        });
        // Split labels (drawSplitLabel) need their column's widest code before their width is known.
        s.nodes.forEach(function (n) {
          if (n.split) n.column.codeWidth = Math.max(n.column.codeWidth || 0, n.codeWidth);
        });
        s.nodes.forEach(function (n) {
          if (n.split) n.labelWidth = splitWidth(n, n.column.codeWidth);
        });
        s.nodes.forEach(function (n) {
          n.column.width = Math.max(n.column.width, n.labelWidth);
          if (n.lines.length === 1 && !n.root) pillH = Math.max(pillH, n.height);
        });
      });
    });
    sections.forEach(function (s) {
      s.nodes.forEach(function (n) {
        drawPillBox(n, n.column.width, paintOf(n));
        if (n.sense) drawSenseTag(n, paintOf(n));
      });
    });

    // 2) Column centres, per band left to right across its sections: COLUMN_GAP (or the column's
    // gapBefore) apart inside a section, SECTION_GAP between sections (pill edge to pill edge). A header
    // may be wider than its pills and overhang the gaps (also into the previous section, above its
    // pills), but is kept HEADER_MIN_GAP clear of the previous header and inside the margin.
    bands.forEach(function (band) {
      let pillsEnd = MARGIN.left - SECTION_GAP;  // right pill edge so far
      let headerEnd = -Infinity;                  // right header edge so far
      band.sections.forEach(function (s) {
        s.columns.forEach(function (col, i) {
          const w = col.width;
          const hw = Math.max(col.headerEl ? col.headerEl.width : 0, col.subEl ? col.subEl.width : 0);
          const gap = i ? (col.gapBefore || COLUMN_GAP) : SECTION_GAP;
          let x = Math.max(pillsEnd + gap + w / 2, MARGIN.left + Math.max(w, hw) / 2);
          if (hw) x = Math.max(x, headerEnd + HEADER_MIN_GAP + hw / 2);
          col.x = x;
          pillsEnd = x + w / 2;
          if (hw) headerEnd = x + hw / 2;
        });
      });
      band.right = Math.max(pillsEnd, headerEnd);
    });
    const rightEnd = bands.reduce(function (max, band) { return Math.max(max, band.right); }, -Infinity);

    // 3) Rows, per band: every row set over the same span, ROW_PITCH per row of the one with the most
    // rows. With opts.size (one band), a larger span if the plot is too wide for its aspect ratio: the
    // one that makes the plot's height (lowest pill, the detail lines under it, the margin) width /
    // aspect. From the top: the title, then per band its top lines' labels (their baseline where the
    // headers' would be), its top lines, its headers, its rows; each later band's first line (top-line
    // labels or headers) BAND_GAP under the band above's bottom (its lowest pill, then its detail lines).
    const pillRoom = opts.headerPills ? HEADER_PILL_ROOM : 0;
    const titleY = MARGIN.top + pillRoom;
    function topLineY(band, row) {
      return band.topLabelY + TOP_LINE_DY + (row || 0) * TOP_LINE_STEP;
    }
    const width = Math.ceil(rightEnd + MARGIN.right);
    bands.forEach(function (band, b) {
      const above = bands[b - 1];
      // The band's first baseline: its top lines' labels if it has any (no pill above them), else its
      // headers'.
      band.topLabelY = above ? above.plotBottom + detailsDepth(above.details) + BAND_GAP
        : opts.title ? titleY + TITLE_GAP + pillRoom
        : MARGIN.top + (band.topLines ? 0 : pillRoom);
      const topRows = (band.topLines || []).reduce(function (max, line) { return Math.max(max, line.row || 0); }, 0);
      const headerY = band.topLines ? topLineY(band, topRows) + TOP_HEADER_GAP + pillRoom : band.topLabelY;
      const nRows = band.sections.reduce(function (max, s) {
        return s.rowSets.reduce(function (m, groups) { return Math.max(m, rowUnits(groups)); }, max);
      }, 0);
      const top = headerY + HEADER_GAP + (band.hasSubheaders ? SUBHEADER_ROOM : 0) + pillH / 2;
      let span = nRows * ROW_PITCH;
      function placeAll() {
        band.sections.forEach(function (s) { placeRows(s, top, span); });
      }
      placeAll();
      if (opts.size && bands.length === 1 && span > 0) {
        // Every row is top + (a fixed share of) span, so the plot's height is a rising function of span.
        const nodes = [].concat.apply([], band.sections.map(function (s) { return s.nodes; }));
        const shares = nodes.map(function (n) { return (n.y - top) / span; });
        const below = detailsDepth(band.details) + MARGIN.bottom;
        const heightAt = function (sp) {
          return nodes.reduce(function (h, n, i) { return Math.max(h, top + shares[i] * sp + n.bottomEdge); }, 0) + below;
        };
        const wanted = width * opts.size[1] / opts.size[0];
        if (heightAt(span) < wanted) {
          let lo = span;
          let hi = span + wanted;  // the last rows move 1:1 with span, so this is always too tall
          for (let k = 0; k < 40; k++) {
            const mid = (lo + hi) / 2;
            if (heightAt(mid) < wanted) lo = mid; else hi = mid;
          }
          span = lo;
          placeAll();
        }
      }
      band.headerY = headerY;
      band.plotBottom = 0;  // the lowest pill's bottom edge
      band.sections.forEach(function (s) {
        s.nodes.forEach(function (n) {
          n.x = n.column.x - (n.leftEdge + n.rightEdge) / 2;  // pill centred on its column
          n.g.attr("transform", "translate(" + n.x + "," + n.y + ")");
          band.plotBottom = Math.max(band.plotBottom, n.y + n.bottomEdge);
        });
      });
    });

    // 4) Curved links (each in its child's pill outline colour) and straight dotted lines (always INK),
    // edge to edge, under the pills.
    sections.forEach(function (s) {
      s.links.forEach(function (link) {
        const paint = paintOf(link.to);
        gLinks.append("path")
          .attr("d", curve(link.from.x + link.from.rightEdge, link.from.y, link.to.x + link.to.leftEdge, link.to.y))
          .style("fill", "none")
          .style("stroke", paint ? paint.stroke : INK)
          .style("stroke-width", LINK_WIDTH + "px");
      });
      s.dots.forEach(function (dot) {
        gDots.append("line")
          .attr("x1", dot.from.x + dot.from.rightEdge).attr("y1", dot.from.y)
          .attr("x2", dot.to.x + dot.to.leftEdge).attr("y2", dot.to.y)
          .style("stroke", INK)
          .style("stroke-width", DOT_WIDTH + "px")
          .style("stroke-linecap", "round")
          .style("stroke-dasharray", "0 " + DOT_SPACING);
      });
    });

    // 5) Headers, centred over their column (subheaders under them) on their band's header line; the
    // title, centred over the plot.
    bands.forEach(function (band) {
      band.sections.forEach(function (s) {
        s.columns.forEach(function (col) {
          if (!col.headerEl) return;
          col.headerEl.el.attr("x", col.x).attr("y", band.headerY);
          if (col.headerEl.pill) drawHeadingPill(col.headerEl);
          if (col.subEl) placeSubheading(col);
        });
      });
    });
    if (opts.title) {
      const title = drawHeading(gHeaders, opts.title, opts.headerPills ? INK : HEADER_BLUE, TITLE_FONT_SIZE,
        "ga_title", opts.headerPills ? headerPaint(null) : null);
      title.el.attr("x", (MARGIN.left + rightEnd) / 2).attr("y", titleY);
      if (title.pill) drawHeadingPill(title);
    }

    // 6) Each band's lines above its headers (band.topLines, with end ticks, over the end columns'
    // headers too, see lineSpan; a line in its `side`'s SIDE_PAINT stroke, else INK; labels in
    // opts.topLineFont) and the sense key over its column
    // (opts.senseKey: that column's key, in the last section, so in the last band).
    const last = bands[bands.length - 1];
    bands.forEach(function (band) {
      if (!band.topLines) return;
      const gTop = svg.append("g").attr("class", "ga_top_lines");
      band.topLines.forEach(function (line) {
        const span = lineSpan(band.sections, line, true);
        if (!span) return;
        const y = topLineY(band, line.row);
        const paint = SIDE_PAINT[line.side];
        drawLabelledLine(gTop, span.x1, span.x2, y, line.label, y - TOP_LINE_DY,
          Object.assign({ color: paint ? paint.stroke : INK, ticks: LINE_TICK }, opts.topLineFont));
      });
    });
    if (opts.senseKey) {
      const col = columnOf(sections[sections.length - 1], opts.senseKey);
      if (col) drawSenseKey(gHeaders, col.x + col.width / 2, col.width, pillH, last.headerY);
    }

    // 7) The bottom arrow (opts.bottomArrow, the last band's first section's columns) and each band's
    // detail lines under its trees (the last band's under the arrow).
    let bottom = last.plotBottom;
    if (opts.bottomArrow) {
      const from = columnOf(last.sections[0], opts.bottomArrow.from);
      const to = columnOf(last.sections[0], opts.bottomArrow.to);
      if (from && to) {
        const y = bottom + BOTTOM_ARROW_GAP;
        const barY = bottom + ARROW_BAR_GAP;
        const paint = SIDE_PAINT[opts.bottomArrow.side];
        const color = paint ? paint.stroke : INK;
        const g = svg.append("g").attr("class", "ga_bottom_arrow");
        drawArrowBar(g, from, barY, color);
        drawArrowBar(g, to, barY, color);
        // The label centred in the room between the two bars (on the bottom stretch's middle it would
        // run under a bar's tick).
        const left = from.x < to.x ? from : to;
        const right = left === from ? to : from;
        const labelX = (left.x + arrowBarHalf(left) + right.x - arrowBarHalf(right)) / 2;
        // The head's tip on the `to` bar's underside.
        bottom = drawArrow(g, [
          [from.x, barY],
          [from.x, y],
          [to.x, y],
          [to.x, barY + DETAIL_LINE_WIDTH / 2],
        ], opts.bottomArrow.label, { color: color, bold: true, size: TOP_LINE_FONT_SIZE }, labelX);
      }
    }
    bands.forEach(function (band) {
      if (!band.details) return;
      const g = svg.append("g").attr("class", "ga_details");
      if (band === last) bottom = drawDetails(g, band.sections, bottom, band.details);
      else drawDetails(g, band.sections, band.plotBottom, band.details);
    });

    // 8) Size (used by the exports) + viewBox (lets the page CSS shrink it to fit): the plot's own,
    // or opts.size with the plot scaled to fit it (centred across if it's still too tall).
    const height = Math.ceil(bottom + MARGIN.bottom);
    if (opts.size) {
      // (Unrounded height here: rounded up, it would leave a sliver either side.)
      const aspect = opts.size[0] / opts.size[1];
      const boxWidth = Math.max(width, (bottom + MARGIN.bottom) * aspect);
      const box = [(width - boxWidth) / 2, 0, boxWidth, boxWidth / aspect];
      svg.attr("width", opts.size[0])
        .attr("height", opts.size[1])
        .attr("viewBox", box.map(function (v) { return Math.round(v * 100) / 100; }).join(" "));
    } else {
      svg.attr("width", width)
        .attr("height", height)
        .attr("viewBox", "0 0 " + width + " " + height);
    }
  }

  // A labelled line from x1 to x2 at `y` (DETAIL_LINE_WIDTH), its label centred on baseline `labelY`,
  // over or under it. `style` (optional): color (line and label, default INK), bold and size (the
  // label's, default DETAIL_FONT_SIZE), ticks (end ticks reaching that far above and below; none if 0).
  function drawLabelledLine(g, x1, x2, y, label, labelY, style) {
    const color = (style && style.color) || INK;
    g.append("line")
      .attr("x1", x1).attr("y1", y)
      .attr("x2", x2).attr("y2", y)
      .style("stroke", color)
      .style("stroke-width", DETAIL_LINE_WIDTH + "px")
      .style("stroke-linecap", "round");
    // style.ticks: an end tick at each end, that far above and below the line ("|---|", an interval).
    if (style && style.ticks) {
      [x1, x2].forEach(function (x) {
        g.append("line")
          .attr("class", "ga_line_tick")
          .attr("x1", x).attr("y1", y - style.ticks)
          .attr("x2", x).attr("y2", y + style.ticks)
          .style("stroke", color)
          .style("stroke-width", DETAIL_LINE_WIDTH + "px");
      });
    }
    if (label) drawLineLabel(g, (x1 + x2) / 2, labelY, label, style);
  }

  // A line's label, centred on x with its baseline at y. `style` as drawLabelledLine's. Returns it.
  function drawLineLabel(g, x, y, label, style) {
    return g.append("text")
      .attr("x", x)
      .attr("y", y)
      .attr("text-anchor", "middle")
      .style("font-family", FONT)
      .style("font-size", ((style && style.size) || DETAIL_FONT_SIZE) + "px")
      .style("font-weight", style && style.bold ? "bold" : null)
      .style("fill", (style && style.color) || INK)
      .text(label);
  }

  // The stroke-dasharray for a dashed line `length` long: ARROW_DASH stretched (or squeezed) a little so
  // the line starts and ends with a whole dash (k dashes and gaps, then a last dash).
  function wholeDashes(length) {
    const period = ARROW_DASH[0] + ARROW_DASH[1];
    const k = Math.max(0, Math.round((length - ARROW_DASH[0]) / period));
    const scale = length / (k * period + ARROW_DASH[0]);
    return ARROW_DASH.map(function (v) { return Math.round(v * scale * 100) / 100; }).join(" ");
  }

  // Half the width of the bottom arrow's bar under column `col`: the straight bottom edge of the
  // column's pills (their width minus the rounded ends).
  function arrowBarHalf(col) {
    return col.width / 2 - PILL_RX;
  }

  // The bottom arrow's bar under column `col` at `y`: solid, arrowBarHalf either side of the column's
  // centre, with LINE_TICK ends; in `color`.
  function drawArrowBar(g, col, y, color) {
    const half = arrowBarHalf(col);
    drawLabelledLine(g, col.x - half, col.x + half, y, null, 0, { color: color, ticks: LINE_TICK });
  }

  // An SVG path along `points` ([x, y]) with each corner rounded: a cubic curve (control points
  // CORNER_K of the radius along each stretch, as round as a quarter circle; the trees' links are cubic
  // curves too) from `radius` before the corner to `radius` after it. The radius is cut down where a
  // stretch is too short: an end stretch gives all its length to its one corner, a middle stretch half
  // to each.
  function roundedPath(points, radius) {
    const n = points.length;
    function stretch(i) {  // from points[i] to points[i + 1]: its length and unit vector
      const dx = points[i + 1][0] - points[i][0];
      const dy = points[i + 1][1] - points[i][1];
      const len = Math.hypot(dx, dy) || 1;
      return { len: len, ux: dx / len, uy: dy / len };
    }
    let d = "M" + points[0][0] + "," + points[0][1];
    for (let i = 1; i + 1 < n; i++) {
      const a = stretch(i - 1);
      const b = stretch(i);
      const r = Math.min(radius, i === 1 ? a.len : a.len / 2, i + 2 === n ? b.len : b.len / 2);
      const v = points[i];
      const p = [v[0] - a.ux * r, v[1] - a.uy * r];
      const q = [v[0] + b.ux * r, v[1] + b.uy * r];
      const k = CORNER_K * r;
      d += "L" + p[0] + "," + p[1] +
        "C" + (p[0] + a.ux * k) + "," + (p[1] + a.uy * k) + " " +
        (q[0] - b.ux * k) + "," + (q[1] - b.uy * k) + " " + q[0] + "," + q[1];
    }
    return d + "L" + points[n - 1][0] + "," + points[n - 1][1];
  }

  // A dashed (ARROW_DASH) arrow along `points` ([x, y], tail first; horizontal and vertical stretches,
  // the corners rounded by ARROW_CORNER), with a filled ARROW_HEAD at the last point, pointing along
  // the last stretch (straight: the rounding stops at the head's base), and its label centred
  // over the longest horizontal stretch (TOP_LINE_DY above it, as the top lines'), or centred on
  // `labelX` if given. `style` as drawLabelledLine's (color for the arrow and its label, bold and size
  // for the label). Returns the arrow's bottom.
  function drawArrow(g, points, label, style, labelX) {
    const color = (style && style.color) || INK;
    const tip = points[points.length - 1];
    const prev = points[points.length - 2];
    const len = Math.hypot(tip[0] - prev[0], tip[1] - prev[1]) || 1;
    const ux = (tip[0] - prev[0]) / len;
    const uy = (tip[1] - prev[1]) / len;
    const base = [tip[0] - ux * ARROW_HEAD, tip[1] - uy * ARROW_HEAD];
    const half = 0.45 * ARROW_HEAD;
    // Drawn from the head's base back to the tail, its corners rounded (roundedPath), whole dashes at
    // both ends (wholeDashes, from the path's own length).
    const line = [base].concat(points.slice(0, -1).reverse());
    const path = g.append("path")
      .attr("d", roundedPath(line, ARROW_CORNER))
      .style("fill", "none")
      .style("stroke", color)
      .style("stroke-width", DETAIL_LINE_WIDTH + "px");
    path.style("stroke-dasharray", wholeDashes(path.node().getTotalLength()));
    g.append("path")
      .attr("d", "M" + tip[0] + "," + tip[1] +
        "L" + (base[0] - uy * half) + "," + (base[1] + ux * half) +
        "L" + (base[0] + uy * half) + "," + (base[1] - ux * half) + "Z")
      .style("fill", color)
      .style("stroke", "none");
    let widest = null;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (a[1] === b[1] && (!widest || Math.abs(b[0] - a[0]) > widest.w)) {
        widest = { w: Math.abs(b[0] - a[0]), x: (a[0] + b[0]) / 2, y: a[1] };
      }
    }
    if (label && widest) drawLineLabel(g, labelX === undefined ? widest.x : labelX, widest.y - TOP_LINE_DY, label, style);
    return Math.max.apply(null, points.map(function (p) { return p[1]; })) + DETAIL_LINE_WIDTH / 2;
  }

  // The room detail `lines` (as DETAIL_LINES; none if unset) take under the plot's lowest pill (down
  // to their lowest label), as drawDetails draws them.
  function detailsDepth(lines) {
    const rows = (lines || []).reduce(function (max, line) { return Math.max(max, line.row); }, -1);
    return rows < 0 ? 0 : DETAIL_TOP + rows * DETAIL_STEP + DETAIL_LABEL_DY + 0.3 * DETAIL_FONT_SIZE;
  }

  // Detail `lines` (DETAIL_LINES) below `plotBottom`, `from`/`to` counting `sections`: each from the left pill edge of tree `from` (or of its column
  // `fromColumn`) to the right pill edge of tree `to` (or of its column `toColumn`), with LINE_TICK ends
  // and its label centred under it. A line with `runOn` runs on to the right up to SECTION_GAP (the
  // gap between two trees, so between two lines that end at them) before the next line of its row. A
  // line still shorter than its label plus DETAIL_LABEL_PAD either side runs on until the label fits
  // (user, 2026-12-09: "Has 7TM & helix 8" stuck out of the superfamily root's line). Returns the new
  // bottom (under the lowest label).
  function drawDetails(g, sections, plotBottom, lines) {
    let bottom = plotBottom;
    const placed = [];
    lines.forEach(function (line) {
      const span = lineSpan(sections, line);
      if (!span) return;
      placed.push({ line: line, x1: span.x1, x2: span.x2, y: plotBottom + DETAIL_TOP + line.row * DETAIL_STEP });
    });
    placed.forEach(function (p) {
      if (p.line.runOn) {
        const next = placed.reduce(function (min, q) {
          return q.line.row === p.line.row && q.x1 > p.x1 ? Math.min(min, q.x1) : min;
        }, Infinity);
        if (next < Infinity) p.x2 = Math.max(p.x2, next - SECTION_GAP);
      }
      const label = drawLineLabel(g, 0, p.y + DETAIL_LABEL_DY, p.line.label);
      p.x2 = Math.max(p.x2, p.x1 + label.node().getBBox().width + 2 * DETAIL_LABEL_PAD);
      label.attr("x", (p.x1 + p.x2) / 2);
      drawLabelledLine(g, p.x1, p.x2, p.y, null, 0, { ticks: LINE_TICK });
      bottom = Math.max(bottom, p.y + DETAIL_LABEL_DY + 0.3 * DETAIL_FONT_SIZE);
    });
    return bottom;
  }

  // ---------- Figures ----------
  // One entry per sub-tab (data-ga-figure in the template): its plot div, SVG id, export file name
  // (after the sub-tab's name since 2026-12-09; were classification_overview and detailed_overview),
  // render options and parts (`build`: its bands, see render). The abstract always has its headers on
  // pills (headerPills; false would draw them as blue text, no longer offered since 2026-12-08). Figure 1
  // is always in colour (its "Black" option was dropped on 2026-12-07).
  const FIGURES = {
    abstract: {
      host: "ga_plot_abstract",
      svgId: "ga_svg_abstract",
      file: "graphical_abstract",
      title: TITLE,
      blueHeaders: true,
      headerPills: true,
      size: ABSTRACT_SIZE,
      subheaders: SUBHEADERS,
      build: function (rows) {
        return [{ sections: [buildHomology(), buildLigand(rows), buildModality()], details: DETAIL_LINES }];
      },
    },
    figure1: {
      host: "ga_plot_figure1",
      svgId: "ga_svg_figure1",
      file: "unified",
      title: "",
      blueHeaders: false,
      sideColors: true,
      topLineFont: { bold: true, size: TOP_LINE_FONT_SIZE },
      bottomArrow: FIGURE1_BOTTOM_ARROW,
      senseKey: "ligandome",
      build: function (rows) { return [{ sections: [buildFigure1(rows)], topLines: FIGURE1_TOP_LINES }]; },
    },
    // The abstract's trees and the sense tree in a 2x2 grid, at the plot's own size, without the title
    // or detail lines (user, 2026-12-09), with SIDE_TOP_LINES over each row's headers (user, 2026-12-10).
    // headerColors is set by the sub-tab's "Colours" toggle (data-ga-colors; off on load), and the
    // downloads are then named file + "_header_colours".
    side: {
      host: "ga_plot_side",
      svgId: "ga_svg_side",
      file: "side_by_side",
      title: "",
      blueHeaders: true,
      headerPills: true,
      subheaders: SUBHEADERS,
      topLineFont: { size: DETAIL_FONT_SIZE },
      build: function (rows) {
        return [
          { sections: [buildHomology(), buildSense()], topLines: SIDE_TOP_LINES[0] },
          { sections: [buildLigand(rows), buildModality()], topLines: SIDE_TOP_LINES[1] },
        ];
      },
    },
  };

  // The /allgpcrs table rows (one per human receptor, with its primary classification), fetched once
  // from the URL the template puts on the tab pane (data-receptors-url).
  let receptorRowsPromise = null;
  function loadReceptorRows(pane) {
    if (!receptorRowsPromise) {
      receptorRowsPromise = fetch(pane.getAttribute("data-receptors-url"))
        .then(function (response) {
          if (!response.ok) throw new Error("HTTP " + response.status);
          return response.json();
        })
        .then(function (payload) { return (payload && payload.data) || []; });
      receptorRowsPromise.catch(function () { receptorRowsPromise = null; });  // retry on the next show
    }
    return receptorRowsPromise;
  }

  function showFigure(key) {
    const figure = FIGURES[key];
    const pane = document.getElementById("tab-graphical-abstract");
    const host = figure && document.getElementById(figure.host);
    if (!pane || !host) return;
    loadReceptorRows(pane).then(function (rows) {
      render(host, figure.build(rows), figure);
    }, function (err) {
      host.innerHTML = '<div class="alert alert-danger">Could not load the receptor data for the ' +
        "figure (" + String(err && err.message || err) + ").</div>";
    });
  }

  // The figure of the active sub-tab.
  function showActive() {
    const link = $("#tab-graphical-abstract .nav-pills li.active a[data-ga-figure]");
    showFigure(link.attr("data-ga-figure") || "abstract");
  }

  // ---------- Wiring ----------
  $(function () {
    // getBBox needs a visible pane, so (re)draw whenever the tab or a sub-tab is shown. It's the page's
    // first tab ("All categories"), so open it on load (done here rather than with class="active" in the
    // template, so deleting this file leaves the page's own first tab active again).
    const tabLink = $('a[href="#tab-graphical-abstract"]');
    tabLink.on("shown.bs.tab", showActive);
    $('#tab-graphical-abstract .nav-pills a[data-toggle="tab"]').on("shown.bs.tab", function () {
      showFigure($(this).attr("data-ga-figure"));
    });
    tabLink.tab("show");

    $("#tab-graphical-abstract").on("click", "button[data-ga-download]", function () {
      const figure = FIGURES[$(this).attr("data-ga-figure")];
      const svg = figure && document.getElementById(figure.svgId);
      if (!svg || !window.GPCRomeSvgExport) return;
      const file = figure.file + (figure.headerColors ? "_header_colours" : "");
      if ($(this).attr("data-ga-download") === "png") {
        window.GPCRomeSvgExport.downloadSvgAsPng(svg, file + ".png", PNG_SCALE);
      } else {
        window.GPCRomeSvgExport.downloadSvg(svg, file + ".svg");
      }
    });

    // A figure's "Colours" toggle (user, 2026-12-10, the side-by-side's): "on" draws its pills and
    // links in their column's header colours (render's headerColors).
    $("#tab-graphical-abstract").on("click", "button[data-ga-colors]", function () {
      const key = $(this).attr("data-ga-figure");
      if (!FIGURES[key]) return;
      FIGURES[key].headerColors = $(this).attr("data-ga-colors") === "on";
      $(this).addClass("active").siblings("button[data-ga-colors]").removeClass("active");
      showFigure(key);
    });
  });
})(window, document);
