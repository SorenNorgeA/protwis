// TEMPORARY -- the "Overview" tab of /classification/levels_and_terms (its first tab, opened on load
// by this file): two one-off manuscript figures, each in its own sub-tab, both black and outlined.
//
// "Classification overview" (key "abstract", the graphical abstract): three curved ladder trees side by side, top and bottom aligned, under the title
// TITLE, each with its own column headers and with DETAIL_LINES (lines with labels) underneath.
//   1) homology:          GPCR superfamily -> class (the page's Classes table) -> receptor families of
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
// "Detailed overview" (key "figure1", the manuscript's Figure 1): one integrated, mirrored tree. Left: GPCR superfamily -> class -> family -> receptors
// (FIGURE1's and FIGURE1_EXTRA's receptors; classes without any stay unexpanded). Right, mirrored:
// physiological ligands -> modality (low level) -> GPCR ligandome, the root at the far right. Straight
// dotted lines join each receptor to its ligand (FIGURE1_EXTRA's have none). Always in SIDE_PAINT: the
// homology-based levels green (superfamily, classes, HOMOLOGY_FAMILY_CLASSES' families), the
// ligand-based ones purple (every other family, the receptors and the whole right tree), with
// UNCOLORED_FAMILY_CLASSES' families and UNCOLORED_RECEPTOR_CLASSES' receptors white; the two bases
// named by FIGURE1_TOP_LINES over the headers, FIGURE1_BOTTOM_ARROW under the plot. Each sensory
// class, or sensory family of a non-sensory class, carries a light grey tag with its sense (SENSES)
// under its pill, keyed by SENSE_KEY over the GPCR ligandome root.
//
// Deliberately self-contained (no tree.js, no backend changes): it reads the JSON the page already
// embeds (#classesRowsJson, #rfRowsJson, #ligandTypeRowsJson) and the /allgpcrs table rows. To remove
// it: delete this file and the three "GRAPHICAL ABSTRACT" blocks in
// classification/templates/classification/Classification.html.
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
  // Figure 1: receptors not in the /allgpcrs table (it's human only): [class code, family, receptor
  // label], drawn after that class's FIGURE1 families, without a ligand or dotted line (user,
  // 2026-12-07). Class E stays unexpanded, a class pill without a family or receptor (user, 2026-12-07).
  const FIGURE1_EXTRA = [
    ["D1", "STE2-like", "Ste2"],
    ["D2", "STE3-like", "Ste3"],
  ];
  // Figure 1: classes whose receptor families are homology-based (drawn green like the classes); every
  // other family is ligand-based (purple, like the receptors) (user, 2026-12-07) ...
  const HOMOLOGY_FAMILY_CLASSES = ["B2", "O1", "O2"];
  // ... except these classes' families, and receptors, drawn uncoloured (UNCOLORED: white, outlined
  // and linked in INK) (user, 2026-12-07).
  const UNCOLORED_FAMILY_CLASSES = ["D1", "D2", "T2"];
  const UNCOLORED_RECEPTOR_CLASSES = ["B2", "D1", "D2", "O1", "O2", "T2"];
  // Figure 1: lines above the column headers, each from the left pill edge of column `from` to the
  // right pill edge of column `to` (keys), its label centred over it (the abstract's DETAIL_LINES
  // turned upside down) (user, 2026-12-07; they replaced a colour legend). Rows (`row`, top down)
  // TOP_LINE_STEP apart: both lines span the families, so the ligand-based one is a row lower (its
  // label clears the homology-based line sideways, so that's all the room it needs). Each line and its
  // label in its `side`'s SIDE_PAINT stroke, the label bold in TOP_LINE_FONT_SIZE, but not in capitals
  // (user, 2026-12-08).
  const FIGURE1_TOP_LINES = [
    { row: 0, from: "class", to: "family", side: "homology", label: "Homology-based classification" },
    { row: 1, from: "family", to: "modality", side: "ligand", label: "Physiological ligand-based classification" },
  ];
  // Figure 1: an illustrative dashed arrow, from just under the `from` pill ([column key, label]) down
  // to BOTTOM_ARROW_GAP under the plot, along the bottom, and up to just under the `to` pill (VN1R2
  // standing for the receptors), ARROW_PAD clear of both; its label over the bottom stretch (user,
  // 2026-12-07).
  const FIGURE1_BOTTOM_ARROW = {
    from: ["modality", "Small mol – Other"],
    to: ["receptors", "VN1R2"],
    label: "Modality applies also to receptors",
  };
  // Figure 1's key to the sense tags, as the GPCR ligandome column's header: a blank white pill as wide
  // as the column with a sense tag reading SENSE_KEY (in the headers' font, on their baseline) (user,
  // 2026-12-07).
  const SENSE_KEY = "SENSE";
  // Figure 1: the senses tagged, as the table rows' `sense` spells them ("Non-sensory" and "Unknown"
  // are left out). A class gets the tag if all its receptors share the sense (O1, O2, T2, V1), otherwise
  // a family of it does if all of the family's do (A's opsins, C's Taste 1).
  const SENSES = ["Olfaction", "Pheromone-sensing", "Sight", "Taste"];

  const SUPERFAMILY_ROOT = ["GPCR", "superfamily"];
  const LIGANDOME_ROOT = ["GPCR", "ligandome"];
  const ELLIPSIS = "…";
  // Abstract: lines under the trees, one row per `row` (top to bottom), each from the left pill edge of
  // tree `from` (or of its column `fromColumn`, by key) to the right pill edge of tree `to` (or of its
  // column `toColumn`) (trees 0-2), its label centred under it. "Homology-based" starts at the classes,
  // not the superfamily root, as only the classes and families are homology-based; the superfamily's
  // own basis, "7TM & helix 8", is under the root (user, 2026-12-07). (The second row, "Applies to
  // receptors" under trees 1+2 and "Applies to ligands and receptors" under tree 3, was removed on
  // 2026-12-06.)
  const DETAIL_LINES = [
    { row: 0, from: 0, fromColumn: "superfamily", to: 0, toColumn: "superfamily", label: "7TM & helix 8" },
    { row: 0, from: 0, fromColumn: "class", to: 0, label: "Homology-based" },
    { row: 0, from: 1, to: 2, label: "Physiological ligand-based" },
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
  };
  // The abstract's subheaders, each under its column's header (and pill) in the labels' FONT_SIZE,
  // italic, INK: per tree (0-2), by column key (user, 2026-12-07).
  const SUBHEADERS = [
    { class: "Sensory", family: "Sensory" },
    { family: "Non-sensory" },
    { modality: "Non-sensory" },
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

  const TOP_LINE_DY = 9;        // px, Figure 1's top lines (and bottom arrow): from a label's baseline down to its line ...
  const TOP_LINE_STEP = 8;      // ... between two rows of lines ...
  const TOP_HEADER_GAP = 24;    // ... and from the lowest line down to the headers' baseline
  const TOP_LINE_FONT_SIZE = 17;  // px, their labels (bold; 2 px over the headers', which are in capitals)
  const BOTTOM_ARROW_GAP = 28;  // px, Figure 1's bottom arrow: from the lowest pill down to its bottom stretch
  const ARROW_PAD = 6;          // px between its ends and their pills
  const ARROW_HEAD = 10;        // px, its arrowhead's length (and 0.9 of that wide)
  const ARROW_DASH = "8 5";     // its dashes (dash, gap)
  const DETAIL_TOP = 34;        // px from the plot's lowest pill down to the first row of lines
  const DETAIL_STEP = 36;       // px between two rows of lines (room for the labels under the upper one)
  const DETAIL_LABEL_DY = 18;   // px from a line down to its label's baseline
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

  // The page's Classes table rows still drawn, in its order.
  function shownClasses() {
    return readJson("classesRowsJson").filter(function (cls) {
      return HIDDEN_CLASSES.indexOf(cls.code) === -1;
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

  // Abstract 1) GPCR superfamily -> classes -> receptor families of EXPANDED_CLASSES. The classes spread
  // evenly over the height, and so do the families (one group per class).
  function buildHomology() {
    const s = makeSection(0, ["superfamily", "class", "family"]);
    const families = familiesByClass();
    const root = s.add(0, SUPERFAMILY_ROOT, { root: true });
    const familyGroups = [];
    shownClasses().forEach(function (cls) {
      const classNode = s.add(1, [classLabel(cls)]);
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
    shownClasses().forEach(function (cls) {
      const classNode = s.add(1, [classLabel(cls)], { sense: senseOf(cls.code) });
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
  // is added later by drawPillBox, once the column's pill width is known).
  function drawLabel(parent, n, sectionIndex) {
    const g = parent.append("g")
      .attr("class", "ga_node")
      .attr("data-section", sectionIndex + 1)
      .attr("data-column", n.column.key);
    const text = g.append("text")
      .attr("text-anchor", "middle")
      .style("font-family", FONT)
      .style("font-size", (n.root ? ROOT_FONT_SIZE : FONT_SIZE) + "px")
      .style("font-weight", n.root ? "bold" : "normal")
      .style("fill", INK);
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

    n.g = g;
    n.bb = text.node().getBBox();
    n.labelWidth = n.bb.width + 2 * PAD_X;
    n.height = n.bb.height + 2 * PAD_Y;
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

  // A section's node by [column key, label] (its lines joined by spaces, tags stripped).
  function nodeOf(section, ref) {
    return section.nodes.filter(function (n) {
      return n.column.key === ref[0] && plainText(n.lines.join(" ")) === ref[1];
    })[0] || null;
  }

  // Horizontal cubic curve (flat at both ends), as in tree.js's "Tree - Organic" layout.
  function curve(sx, sy, tx, ty) {
    const mx = (sx + tx) / 2;
    return "M" + sx + "," + sy + "C" + mx + "," + sy + " " + mx + "," + ty + " " + tx + "," + ty;
  }

  // ---------- Render ----------
  // Draw `sections` (side by side, left to right) into `host` as one SVG. `opts`: svgId, title (drawn
  // over the headers if set), blueHeaders (classification-level headers in HEADER_BLUE, else INK),
  // headerPills (the title and the blue headers on pills, see HEADER_PILL_BLUE), details (DETAIL_LINES
  // under the plot), sideColors (pills and links in their node's or column's SIDE_PAINT), size ([width,
  // height]: the SVG's size, the rows spread out to fill its aspect ratio; else the plot's own size),
  // subheaders (SUBHEADERS: per tree, by column key, under the headers), topLines (FIGURE1_TOP_LINES,
  // over the headers), bottomArrow (FIGURE1_BOTTOM_ARROW, under the plot), senseKey (a column key:
  // drawSenseKey as that column's header). Nodes with a `sense` get a tag.
  function render(host, sections, opts) {
    // getBBox needs a visible pane (the fetch may finish after the pane was left; it's redrawn on the
    // next show).
    if (!host || !window.d3 || host.offsetParent === null) return;
    host.innerHTML = "";

    // A node's pill paint: its own or its column's side colours with sideColors, else none (white and
    // INK).
    function paintOf(n) {
      return (opts.sideColors && SIDE_PAINT[n.side || n.column.side]) || null;
    }
    // A header pill's paint with headerPills: its column's HEADER_PILL_PAINT, else (the title, or a
    // column without one) HEADER_PILL_BLUE with a HEADER_TINT fill.
    const bluePill = { stroke: HEADER_PILL_BLUE, fill: d3.interpolateRgb("#fff", HEADER_PILL_BLUE)(HEADER_TINT) };
    function headerPaint(col) {
      return (col && HEADER_PILL_PAINT[col.key]) || bluePill;
    }
    let hasSubheaders = false;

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
    sections.forEach(function (s) {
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
        if (sub) hasSubheaders = true;
      });
      s.nodes.forEach(function (n) {
        n.column.width = Math.max(n.column.width, n.labelWidth);
        if (n.lines.length === 1 && !n.root) pillH = Math.max(pillH, n.height);
      });
      s.nodes.forEach(function (n) {
        drawPillBox(n, n.column.width, paintOf(n));
        if (n.sense) drawSenseTag(n, paintOf(n));
      });
    });

    // 2) Column centres, left to right across the sections: COLUMN_GAP (or the column's gapBefore)
    // apart inside a section, SECTION_GAP between sections (pill edge to pill edge). A header may be
    // wider than its pills and overhang the gaps (also into the previous section, above its pills), but
    // is kept HEADER_MIN_GAP clear of the previous header and inside the margin.
    let pillsEnd = MARGIN.left - SECTION_GAP;  // right pill edge so far
    let headerEnd = -Infinity;                  // right header edge so far
    sections.forEach(function (s) {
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
      s.left = s.columns[0].x - s.columns[0].width / 2;
      s.right = pillsEnd;
    });
    const rightEnd = Math.max(pillsEnd, headerEnd);

    // 3) Rows: every row set over the same span, ROW_PITCH per row of the one with the most rows. With
    // opts.size, a larger span if the plot is too wide for its aspect ratio: the one that makes the
    // plot's height (lowest pill, the detail lines under it, the margin) width / aspect.
    // From the top: the title, the top lines' labels (their baseline where the headers' would be),
    // the top lines, the headers.
    const pillRoom = opts.headerPills ? HEADER_PILL_ROOM : 0;
    const titleY = MARGIN.top + pillRoom;
    const topLabelY = opts.title ? titleY + TITLE_GAP + pillRoom : MARGIN.top + pillRoom;
    const topRows = (opts.topLines || []).reduce(function (max, line) { return Math.max(max, line.row || 0); }, 0);
    function topLineY(row) {
      return topLabelY + TOP_LINE_DY + (row || 0) * TOP_LINE_STEP;
    }
    const headerY = opts.topLines ? topLineY(topRows) + TOP_HEADER_GAP : topLabelY;
    const nRows = sections.reduce(function (max, s) {
      return s.rowSets.reduce(function (m, groups) { return Math.max(m, rowUnits(groups)); }, max);
    }, 0);
    const top = headerY + HEADER_GAP + (hasSubheaders ? SUBHEADER_ROOM : 0) + pillH / 2;
    const width = Math.ceil(rightEnd + MARGIN.right);
    let span = nRows * ROW_PITCH;
    function placeAll() {
      sections.forEach(function (s) { placeRows(s, top, span); });
    }
    placeAll();
    if (opts.size && span > 0) {
      // Every row is top + (a fixed share of) span, so the plot's height is a rising function of span.
      const nodes = [].concat.apply([], sections.map(function (s) { return s.nodes; }));
      const shares = nodes.map(function (n) { return (n.y - top) / span; });
      const below = (opts.details ? detailsDepth() : 0) + MARGIN.bottom;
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
    sections.forEach(function (s) {
      s.nodes.forEach(function (n) {
        n.x = n.column.x - (n.leftEdge + n.rightEdge) / 2;  // pill centred on its column
        n.g.attr("transform", "translate(" + n.x + "," + n.y + ")");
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

    // 5) Headers, centred over their column (subheaders under them); the title, centred over the plot.
    sections.forEach(function (s) {
      s.columns.forEach(function (col) {
        if (!col.headerEl) return;
        col.headerEl.el.attr("x", col.x).attr("y", headerY);
        if (col.headerEl.pill) drawHeadingPill(col.headerEl);
        if (col.subEl) placeSubheading(col);
      });
    });
    if (opts.title) {
      const title = drawHeading(gHeaders, opts.title, opts.headerPills ? INK : HEADER_BLUE, TITLE_FONT_SIZE,
        "ga_title", opts.headerPills ? headerPaint(null) : null);
      title.el.attr("x", (MARGIN.left + rightEnd) / 2).attr("y", titleY);
      if (title.pill) drawHeadingPill(title);
    }

    // 6) Lines above the headers (opts.topLines, the first section's columns) and the sense key over
    // its column (opts.senseKey: that column's key, in the last section).
    if (opts.topLines) {
      const gTop = svg.append("g").attr("class", "ga_top_lines");
      opts.topLines.forEach(function (line) {
        const from = columnOf(sections[0], line.from);
        const to = columnOf(sections[0], line.to);
        if (!from || !to) return;
        const y = topLineY(line.row);
        const paint = SIDE_PAINT[line.side];
        drawLabelledLine(gTop, from.x - from.width / 2, to.x + to.width / 2, y, line.label, y - TOP_LINE_DY,
          { color: paint ? paint.stroke : INK, bold: true, size: TOP_LINE_FONT_SIZE });
      });
    }
    if (opts.senseKey) {
      const col = columnOf(sections[sections.length - 1], opts.senseKey);
      if (col) drawSenseKey(gHeaders, col.x + col.width / 2, col.width, pillH, headerY);
    }

    // 7) The bottom arrow (opts.bottomArrow, the first section's columns) and DETAIL_LINES under the
    // trees.
    let bottom = 0;
    sections.forEach(function (s) {
      s.nodes.forEach(function (n) { bottom = Math.max(bottom, n.y + n.bottomEdge); });
    });
    if (opts.bottomArrow) {
      const from = nodeOf(sections[0], opts.bottomArrow.from);
      const to = nodeOf(sections[0], opts.bottomArrow.to);
      if (from && to) {
        const y = bottom + BOTTOM_ARROW_GAP;
        // Pills are centred on their column; n.bottomEdge is relative to the node's row.
        bottom = drawArrow(svg.append("g").attr("class", "ga_bottom_arrow"), [
          [from.column.x, from.y + from.bottomEdge + ARROW_PAD],
          [from.column.x, y],
          [to.column.x, y],
          [to.column.x, to.y + to.bottomEdge + ARROW_PAD],
        ], opts.bottomArrow.label);
      }
    }
    if (opts.details) {
      bottom = drawDetails(svg.append("g").attr("class", "ga_details"), sections, bottom);
    }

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
  // label's, default DETAIL_FONT_SIZE).
  function drawLabelledLine(g, x1, x2, y, label, labelY, style) {
    const color = (style && style.color) || INK;
    g.append("line")
      .attr("x1", x1).attr("y1", y)
      .attr("x2", x2).attr("y2", y)
      .style("stroke", color)
      .style("stroke-width", DETAIL_LINE_WIDTH + "px")
      .style("stroke-linecap", "round");
    if (label) drawLineLabel(g, (x1 + x2) / 2, labelY, label, style);
  }

  // A line's label, centred on x with its baseline at y. `style` as drawLabelledLine's.
  function drawLineLabel(g, x, y, label, style) {
    g.append("text")
      .attr("x", x)
      .attr("y", y)
      .attr("text-anchor", "middle")
      .style("font-family", FONT)
      .style("font-size", ((style && style.size) || DETAIL_FONT_SIZE) + "px")
      .style("font-weight", style && style.bold ? "bold" : null)
      .style("fill", (style && style.color) || INK)
      .text(label);
  }

  // A dashed (ARROW_DASH) arrow along `points` ([x, y], tail first; horizontal and vertical stretches),
  // with a filled ARROW_HEAD at the last point, pointing along the last stretch, and its label centred
  // over the longest horizontal stretch (TOP_LINE_DY above it, as the top lines'). Returns the arrow's
  // bottom.
  function drawArrow(g, points, label) {
    const tip = points[points.length - 1];
    const prev = points[points.length - 2];
    const len = Math.hypot(tip[0] - prev[0], tip[1] - prev[1]) || 1;
    const ux = (tip[0] - prev[0]) / len;
    const uy = (tip[1] - prev[1]) / len;
    const base = [tip[0] - ux * ARROW_HEAD, tip[1] - uy * ARROW_HEAD];
    const half = 0.45 * ARROW_HEAD;
    // Drawn from the head's base back to the tail, so the dashes start whole at the head.
    const line = [base].concat(points.slice(0, -1).reverse());
    g.append("path")
      .attr("d", "M" + line.map(function (p) { return p[0] + "," + p[1]; }).join("L"))
      .style("fill", "none")
      .style("stroke", INK)
      .style("stroke-width", DETAIL_LINE_WIDTH + "px")
      .style("stroke-dasharray", ARROW_DASH);
    g.append("path")
      .attr("d", "M" + tip[0] + "," + tip[1] +
        "L" + (base[0] - uy * half) + "," + (base[1] + ux * half) +
        "L" + (base[0] + uy * half) + "," + (base[1] - ux * half) + "Z")
      .style("fill", INK)
      .style("stroke", "none");
    let widest = null;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (a[1] === b[1] && (!widest || Math.abs(b[0] - a[0]) > widest.w)) {
        widest = { w: Math.abs(b[0] - a[0]), x: (a[0] + b[0]) / 2, y: a[1] };
      }
    }
    if (label && widest) drawLineLabel(g, widest.x, widest.y - TOP_LINE_DY, label);
    return Math.max.apply(null, points.map(function (p) { return p[1]; })) + DETAIL_LINE_WIDTH / 2;
  }

  // The room DETAIL_LINES take under the plot's lowest pill (down to their lowest label), as
  // drawDetails draws them.
  function detailsDepth() {
    const rows = DETAIL_LINES.reduce(function (max, line) { return Math.max(max, line.row); }, -1);
    return rows < 0 ? 0 : DETAIL_TOP + rows * DETAIL_STEP + DETAIL_LABEL_DY + 0.3 * DETAIL_FONT_SIZE;
  }

  // DETAIL_LINES below `plotBottom`: each from the left pill edge of tree `from` (or of its column
  // `fromColumn`) to the right pill edge of tree `to` (or of its column `toColumn`), with its label
  // centred under it; returns the new bottom (under the lowest label).
  function drawDetails(g, sections, plotBottom) {
    let bottom = plotBottom;
    DETAIL_LINES.forEach(function (line) {
      const from = sections[line.from];
      const to = sections[line.to];
      if (!from || !to) return;
      const startColumn = columnOf(from, line.fromColumn);
      const endColumn = columnOf(to, line.toColumn);
      const x1 = startColumn ? startColumn.x - startColumn.width / 2 : from.left;
      const x2 = endColumn ? endColumn.x + endColumn.width / 2 : to.right;
      const y = plotBottom + DETAIL_TOP + line.row * DETAIL_STEP;
      drawLabelledLine(g, x1, x2, y, line.label, y + DETAIL_LABEL_DY);
      bottom = Math.max(bottom, y + DETAIL_LABEL_DY + 0.3 * DETAIL_FONT_SIZE);
    });
    return bottom;
  }

  // ---------- Figures ----------
  // One entry per sub-tab (data-ga-figure in the template): its plot div, SVG id, file name, parts and
  // render options. The abstract always has its headers on pills (headerPills; false would draw them as
  // blue text, no longer offered since 2026-12-08). Figure 1 is always in colour (its "Black" option was
  // dropped on 2026-12-07).
  const FIGURES = {
    abstract: {
      host: "ga_plot_abstract",
      svgId: "ga_svg_abstract",
      file: "classification_overview",
      title: TITLE,
      blueHeaders: true,
      headerPills: true,
      details: true,
      size: ABSTRACT_SIZE,
      subheaders: SUBHEADERS,
      build: function (rows) { return [buildHomology(), buildLigand(rows), buildModality()]; },
    },
    figure1: {
      host: "ga_plot_figure1",
      svgId: "ga_svg_figure1",
      file: "detailed_overview",
      title: "",
      blueHeaders: false,
      details: false,
      sideColors: true,
      topLines: FIGURE1_TOP_LINES,
      bottomArrow: FIGURE1_BOTTOM_ARROW,
      senseKey: "ligandome",
      build: function (rows) { return [buildFigure1(rows)]; },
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
    // first tab ("Overview"), so open it on load (done here rather than with class="active" in the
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
      if ($(this).attr("data-ga-download") === "png") {
        window.GPCRomeSvgExport.downloadSvgAsPng(svg, figure.file + ".png", PNG_SCALE);
      } else {
        window.GPCRomeSvgExport.downloadSvg(svg, figure.file + ".svg");
      }
    });
  });
})(window, document);
