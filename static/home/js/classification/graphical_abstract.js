// TEMPORARY -- the "Overview" tab of /classification/levels_and_terms (its first tab, opened on load
// by this file), a one-off graphical-abstract figure: two mirrored curved trees that meet in the middle.
//   left:   GPCR superfamily -> class (all rows of the page's Classes table) -> receptor families of
//           EXPANDED_CLASS only (-> one pill per family listing its receptors, if the Receptors
//           toggle is on); below the root, the page's Sense terms as unconnected pills
//   middle: each family's principal physiological ligand (PRINCIPAL_LIGANDS)
//   right:  RIGHT_ROOT -> modality (high level) -> modality (low level)
//   dotted: family (or its receptors pill) -> its ligand -> the family's principal low-level modality
// Versions: "Simple" (the above); "Detailed" adds DETAIL_LINES (lines with labels) under the plot.
// Deliberately self-contained (no tree.js, no backend changes): it reads the JSON the page already
// embeds (#classesRowsJson, #rfRowsJson, #ligandTypeRowsJson, #senseRowsJson), the /allgpcrs table
// rows and the colour globals from home/base.html. To remove it: delete this file and the three
// "GRAPHICAL ABSTRACT" blocks in classification/templates/classification/Classification.html.
(function (window, document) {
  "use strict";

  // ---------- Tunables ----------
  const EXPANDED_CLASS = "C";
  // Row-order tweaks so the dotted lines don't cross (otherwise the page's table order is kept):
  // low-level modalities moved to the top of their high-level group, and families moved to the bottom.
  const LOW_FIRST = ["Small mol – Monoatomic ion"];
  const FAMILIES_LAST = ["Orphan receptors"];
  // Principal physiological ligand of each expanded-class family (labels may use <sub>/<sup>/<i>).
  // Ca2+, GABA and L-glutamic acid are the curated principal ligands of the families' receptors
  // (ligand_physiological_status, checked 2026-12-02). Glycine and sugars are set by hand: the ligand
  // table has no physiological ligand for MGLYR or the Taste 1 receptors; "Unknown" for the orphans.
  // A family left out gets no ligand pill; its dotted line runs straight on to its modality.
  const PRINCIPAL_LIGANDS = {
    "Calcium-sensing receptors": "Ca<sup>2+</sup>",
    "GABA<sub>B</sub> receptors": "GABA",
    "Metabotropic glutamate receptors": "L-glutamic acid",
    "Metabotropic glycine receptors": "glycine",
    "Taste 1 receptors": "sugars",
    "Orphan receptors": "Unknown",
  };
  // Receptors pill: "name" = GPCRdb protein name without " receptor" (mGlu1), "gene" = gene name (GRM1).
  const RECEPTOR_LABEL = "name";
  const LEFT_ROOT = ["GPCR", "superfamily"];
  // By version: the detailed one's lines under the plot already say what the ligands are for.
  const RIGHT_ROOT = {
    simple: ["GPCR", "physiological", "ligands", "and their", "receptors"],
    detailed: ["Physiological", "ligands"],
  };
  const SENSE_HEADER = "Sense";
  // Column headers by column id (see columnOrder); none over the two roots.
  const HEADERS = {
    class: "Class",
    family: "Receptor family",
    receptors: "Receptors",
    ligand: "Physiological ligands",
    low: "Modality (low)",
    high: "Modality (high)",
  };

  const FONT = "'Palatino Linotype', Georgia, 'Times New Roman', serif";  // same stack as tree.js
  const FONT_SIZE = 13;         // px, node labels
  const ROOT_FONT_SIZE = 16;    // px, the two root labels
  const HEADER_FONT_SIZE = 15;  // px, column headers and the Sense header
  const LINE_HEIGHT = 1.15;     // em, multi-line labels (roots, families, receptors pills)

  const ROW_PITCH = 36;         // px between neighbouring classes (and Sense pills); the right tree is spread over the same span
  const FAMILY_SPAN = 0.9;      // share of that span the expanded class's families spread over (centred on the class)
  const STACK_GAP = 10;         // px, least room between two families' receptors pills (the figure grows taller if needed)
  // A ligand's row: LIGAND_PULL of the way from its family's row to its modality's row (0 = level
  // with the family, 1 = level with the modality), kept LIGAND_PITCH px from its neighbours.
  const LIGAND_PULL = 0;
  const LIGAND_PITCH = 36;
  // px from the previous column's widest pill to this column's, by column id. With the ligands level
  // with their families, the curves (and so the room) are between the ligands and the modalities.
  const GAP_BEFORE = { class: 80, family: 60, receptors: 40, ligand: 50, low: 90, high: 50, root_r: 50 };
  const HEADER_MIN_GAP = 16;    // px, least room between neighbouring column headers (a header may overhang its pills)
  const HEADER_GAP = 34;        // px from a header's baseline down to its first row's centre
  const MARGIN = { top: 30, right: 20, bottom: 30, left: 20 };

  const PAD_X = 8;              // pill padding around the label ("outline" and "tinted" colouring)
  const PAD_Y = 3;
  // "tinted" colouring: the colour's share of the fill, the rest white (= that opacity on white); the
  // toolbar's slider starts here. The roots and the Sense pills stay white.
  const TINT = 0.5;
  // "filled" colouring: the label on a white inner pill (INNER_PAD around the text), framed by at
  // least FILL_FRAME px of the colour; the text stays black in every colouring.
  const INNER_PAD = { x: 4, y: 1 };
  const FILL_FRAME = 4;
  const PILL_RX = 10;
  const PILL_STROKE = 1.5;
  const ROOT_PILL_STROKE = 2;
  const LINK_WIDTH = 2;
  const DOT_WIDTH = 2.2;
  const DOT_DASH = "0.1,5";     // with round caps: a row of dots
  const ROOT_COLOR = "#333";
  const SENSE_COLOR = "#666";
  const FALLBACK_COLOR = "#9e9e9e";  // a class or modality term missing from common/class_colors.py / modality_colors.py
  const TEXT_COLOR = "#111";

  // Detailed version: lines under the plot, one row per `level` (top to bottom), each from the left
  // pill edge of column `from` to the right pill edge of column `to` ("familyEnd" = the receptors
  // column if shown, else the family column), with its label centred under it and its optional small
  // `tag` on top of its right end.
  const DETAIL_LINES = [
    { level: 0, from: "root_l", to: "root_l", label: "Sense-based" },
    { level: 0, from: "class", to: "familyEnd", label: "Homology-based", tag: "Sensory" },
    { level: 1, from: "family", to: "high", label: "Physiological ligand-based", tag: "Non-sensory" },
    { level: 2, from: "root_l", to: "familyEnd", label: "Applied to receptors" },
    { level: 3, from: "family", to: "high", label: "Applied to ligands and receptors" },
  ];
  const DETAIL_TOP = 34;        // px from the plot's lowest pill down to the first row of lines
  const DETAIL_STEP = 36;       // px between two rows of lines (room for the labels under the upper one)
  const DETAIL_LABEL_DY = 18;   // px from a line down to its label's baseline
  const DETAIL_TAG_DY = 5;      // px from a line up to its tag's baseline
  const DETAIL_FONT_SIZE = 14;
  const DETAIL_TAG_FONT_SIZE = 11;
  const DETAIL_LINE_WIDTH = 2;
  const DETAIL_COLOR = "#333";

  const FILE_NAME = "graphical_abstract";
  const PNG_SCALE = 4;

  const SVG_NS = "http://www.w3.org/2000/svg";
  const CLASS_COLORS = window.GPCR_CLASS_COLORS || {};
  const MODALITY_LOW_COLORS = window.GPCR_MODALITY_LOW_COLORS || {};
  const MODALITY_HIGH_COLORS = window.GPCR_MODALITY_HIGH_COLORS || {};

  // Toolbar state: the version ("simple" / "detailed"), the pill colouring ("outline" / "tinted" /
  // "filled") with the tint's share (slider), and the "Receptors" toggle.
  const state = { version: "simple", coloring: "outline", tint: TINT, receptors: false };

  // Column ids, left to right.
  function columnOrder(showReceptors) {
    return ["root_l", "class", "family"]
      .concat(showReceptors ? ["receptors"] : [])
      .concat(["ligand", "low", "high", "root_r"]);
  }

  // ---------- Data ----------
  function readJson(id) {
    const el = document.getElementById(id);
    try {
      return JSON.parse((el && el.textContent) || "[]");
    } catch (err) {
      return [];
    }
  }

  function node(lines, color, extra) {
    return Object.assign({ lines: lines, color: color, children: [] }, extra || {});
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

  // Principal low-level modality of each expanded-class family: the primary tag (chemotype order 1)
  // that most of its human receptors have, or every tied one on a tie. E.g. CaSR -> "Small mol –
  // Monoatomic ion" only, and Class C "Orphan receptors" -> "Orphan" (6 receptors; GPRC6A's amino acid
  // is outvoted). `receptorRows` are the /allgpcrs table rows (one per receptor, its primary row).
  function principalPairs(receptorRows) {
    const counts = {};  // family -> {low-level modality: number of receptors}
    receptorRows.forEach(function (row) {
      if (classCodeFromName(row.receptor_class) !== EXPANDED_CLASS) return;
      if (!row.receptor_family || !row.chemotype) return;
      const family = counts[row.receptor_family] = counts[row.receptor_family] || {};
      family[row.chemotype] = (family[row.chemotype] || 0) + 1;
    });
    const pairs = [];
    Object.keys(counts).forEach(function (family) {
      const lows = counts[family];
      const max = Math.max.apply(null, Object.keys(lows).map(function (low) { return lows[low]; }));
      Object.keys(lows).forEach(function (low) {
        if (lows[low] === max) pairs.push({ family: family, low: low });
      });
    });
    return pairs;
  }

  function plainText(label) {
    return decodeEntities(String(label || "").replace(/<[^>]+>/g, ""));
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

  // Receptor labels of each expanded-class family, in natural order (mGlu1 ... mGlu8).
  function receptorsByFamily(receptorRows) {
    const out = {};
    receptorRows.forEach(function (row) {
      if (classCodeFromName(row.receptor_class) !== EXPANDED_CLASS || !row.receptor_family) return;
      (out[row.receptor_family] = out[row.receptor_family] || []).push(receptorLabel(row));
    });
    Object.keys(out).forEach(function (family) {
      out[family].sort(function (a, b) {
        return plainText(a).localeCompare(plainText(b), undefined, { numeric: true, sensitivity: "base" });
      });
    });
    return out;
  }

  // {left, right, senses, families, ligands}: the two trees (nested node objects), the unconnected
  // Sense pills, the expanded class's family nodes (each with its principal low-level modalities
  // `lows`, its `ligand` node and, with the Receptors toggle on, its `receptorsNode`), and the ligand
  // nodes (each with its `families` and `lows`).
  function buildModel(receptorRows) {
    const classes = readJson("classesRowsJson");
    const rfRows = readJson("rfRowsJson");
    const modalityRows = readJson("ligandTypeRowsJson");
    const senseRows = readJson("senseRowsJson");

    const familyNames = [];
    rfRows.forEach(function (row) {
      if (row.class_symbol !== EXPANDED_CLASS || !row.receptor_family) return;
      if (familyNames.indexOf(row.receptor_family) === -1) familyNames.push(row.receptor_family);
    });
    const orderedFamilies = familyNames
      .filter(function (family) { return FAMILIES_LAST.indexOf(family) === -1; })
      .concat(FAMILIES_LAST.filter(function (family) { return familyNames.indexOf(family) !== -1; }));
    const receptors = receptorsByFamily(receptorRows);
    const lowsByFamily = {};
    principalPairs(receptorRows).forEach(function (pair) {
      (lowsByFamily[pair.family] = lowsByFamily[pair.family] || []).push(pair.low);
    });

    // Left tree.
    const families = [];
    const left = node(LEFT_ROOT, ROOT_COLOR, { root: true, col: "root_l" });
    classes.forEach(function (cls) {
      const color = CLASS_COLORS[cls.code] || FALLBACK_COLOR;
      const classNode = node([cls.code + " (" + cls.name + ")"], color, { col: "class" });
      if (cls.code === EXPANDED_CLASS) {
        classNode.children = orderedFamilies.map(function (family) {
          const familyNode = node(familyLines(family), color, { col: "family", key: family, lows: lowsByFamily[family] || [] });
          if (state.receptors && (receptors[family] || []).length) {
            familyNode.receptorsNode = node(receptors[family], color, { col: "receptors" });
            familyNode.children.push(familyNode.receptorsNode);
          }
          families.push(familyNode);
          return familyNode;
        });
      }
      left.children.push(classNode);
    });

    const senses = senseRows.map(function (row) {
      return node([row.sense], SENSE_COLOR, { col: "root_l", sense: true });
    });

    // Ligands, one pill per distinct label (shared by every family that names it).
    const ligands = [];
    const ligandByLabel = {};
    families.forEach(function (family) {
      const label = PRINCIPAL_LIGANDS[family.key];
      if (!label) return;
      let ligand = ligandByLabel[label];
      if (!ligand) {
        ligand = ligandByLabel[label] = node([label], FALLBACK_COLOR, { col: "ligand", families: [], lows: [] });
        ligands.push(ligand);
      }
      ligand.families.push(family);
      family.lows.forEach(function (low) {
        if (ligand.lows.indexOf(low) === -1) ligand.lows.push(low);
      });
      family.ligand = ligand;
    });
    ligands.forEach(function (ligand) {
      ligand.color = MODALITY_LOW_COLORS[ligand.lows[0]] || FALLBACK_COLOR;
    });

    // Right tree.
    const right = node(RIGHT_ROOT[state.version] || RIGHT_ROOT.simple, ROOT_COLOR, { root: true, col: "root_r" });
    const highByName = {};
    modalityRows.forEach(function (row) {
      let high = highByName[row.ligand_group];
      if (!high) {
        high = highByName[row.ligand_group] = node([row.ligand_group], MODALITY_HIGH_COLORS[row.ligand_group] || FALLBACK_COLOR, { col: "high" });
        right.children.push(high);
      }
      high.children.push(node([row.ligand_type], MODALITY_LOW_COLORS[row.ligand_type] || FALLBACK_COLOR, { col: "low", key: row.ligand_type }));
    });
    right.children.forEach(function (high) {
      const first = high.children.filter(function (low) { return LOW_FIRST.indexOf(low.key) !== -1; });
      const rest = high.children.filter(function (low) { return LOW_FIRST.indexOf(low.key) === -1; });
      high.children = first.concat(rest);
    });

    return { left: left, right: right, senses: senses, families: families, ligands: ligands };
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
  function drawLabel(parent, n) {
    const g = parent.append("g").attr("class", "ga_node");
    const text = g.append("text")
      .attr("text-anchor", "middle")
      .style("font-family", FONT)
      .style("font-size", (n.root ? ROOT_FONT_SIZE : FONT_SIZE) + "px")
      .style("font-weight", n.root ? "bold" : "normal")
      .style("fill", TEXT_COLOR);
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
    n.pad = pillPad();
    n.labelWidth = n.bb.width + 2 * n.pad.x;
    n.height = n.bb.height + 2 * n.pad.y;
  }

  // Pill padding around a label, for the current colouring.
  function pillPad() {
    return state.coloring === "filled"
      ? { x: INNER_PAD.x + FILL_FRAME, y: INNER_PAD.y + FILL_FRAME }
      : { x: PAD_X, y: PAD_Y };
  }

  // The rounded box behind a label, `width` wide and centred on the label, styled by the colouring
  // ("outline": white with a coloured border; "tinted": the slider's share of the colour, except the
  // roots and Sense pills, which stay white; "filled": the colour, with the label on a white inner
  // pill); records the pill's edges (relative to the node's position) on `n`.
  function drawPillBox(n, width) {
    const cx = n.bb.x + n.bb.width / 2;
    const h = n.height;
    const fill = state.coloring === "filled" ? n.color
      : state.coloring === "tinted" && !n.root && !n.sense ? d3.interpolateRgb("#fff", n.color)(state.tint)
      : "#fff";
    n.g.insert("rect", "text")
      .attr("x", cx - width / 2)
      .attr("y", n.bb.y - n.pad.y)
      .attr("width", width)
      .attr("height", h)
      .attr("rx", Math.min(PILL_RX, h / 2))
      .attr("ry", Math.min(PILL_RX, h / 2))
      .style("fill", fill)
      .style("stroke", n.color)
      .style("stroke-width", (n.root ? ROOT_PILL_STROKE : PILL_STROKE) + "px");
    if (state.coloring === "filled") {
      const ih = n.bb.height + 2 * INNER_PAD.y;
      const irx = Math.min(Math.max(PILL_RX - FILL_FRAME, 2), ih / 2);
      n.g.insert("rect", "text")
        .attr("x", n.bb.x - INNER_PAD.x)
        .attr("y", n.bb.y - INNER_PAD.y)
        .attr("width", n.bb.width + 2 * INNER_PAD.x)
        .attr("height", ih)
        .attr("rx", irx)
        .attr("ry", irx)
        .style("fill", "#fff");
    }
    n.width = width;
    n.leftEdge = cx - width / 2;
    n.rightEdge = cx + width / 2;
    n.bottomEdge = n.bb.y + n.bb.height + n.pad.y;
  }

  // A bold header text (placed later); returns its selection and width.
  function drawHeader(parent, label) {
    const el = parent.append("text")
      .attr("text-anchor", "middle")
      .style("font-family", FONT)
      .style("font-size", HEADER_FONT_SIZE + "px")
      .style("font-weight", "bold")
      .style("fill", TEXT_COLOR)
      .text(label);
    return { el: el, width: el.node().getBBox().width };
  }

  // ---------- Layout ----------
  function walk(n, fn, depth) {
    depth = depth || 0;
    fn(n, depth);
    n.children.forEach(function (child) { walk(child, fn, depth + 1); });
  }

  function leaves(n) {
    if (!n.children.length) return [n];
    return n.children.reduce(function (out, child) { return out.concat(leaves(child)); }, []);
  }

  // Leaves evenly over [top, top + span]; every inner node centred on its first and last child.
  function placeRows(root, top, span) {
    const rowLeaves = leaves(root);
    const step = rowLeaves.length > 1 ? span / (rowLeaves.length - 1) : 0;
    rowLeaves.forEach(function (leaf, i) { leaf.y = top + i * step; });
    (function place(n) {
      if (!n.children.length) return n.y;
      n.children.forEach(place);
      n.y = (n.children[0].y + n.children[n.children.length - 1].y) / 2;
      return n.y;
    })(root);
  }

  // A family's row height: its pill, or its receptors pill if that's taller.
  function slotHeight(family) {
    return family.receptorsNode ? Math.max(family.height, family.receptorsNode.height) : family.height;
  }

  // The height the families take (outer pill edge to outer pill edge) and the room between
  // neighbours: a FAMILY_SPAN share of the span, or more if their pills don't fit with STACK_GAP.
  function familyBand(families, span, pillH) {
    const total = families.reduce(function (sum, family) { return sum + slotHeight(family); }, 0);
    if (families.length < 2) return { outer: total, gap: 0 };
    let outer = FAMILY_SPAN * span + pillH;
    let gap = (outer - total) / (families.length - 1);
    if (gap < STACK_GAP) {
      gap = STACK_GAP;
      outer = total + gap * (families.length - 1);
    }
    return { outer: outer, gap: gap };
  }

  // Left tree: the classes evenly over the whole span (no gap around the expanded class); the
  // expanded class's families stacked over `band`, centred on their class but kept inside the span.
  function placeLeftRows(root, band, top, span, pillH) {
    const classes = root.children;
    const step = classes.length > 1 ? span / (classes.length - 1) : 0;
    classes.forEach(function (cls, i) {
      cls.y = top + i * step;
      if (!cls.children.length) return;
      let edge = Math.min(Math.max(cls.y - band.outer / 2, top - pillH / 2), top + span + pillH / 2 - band.outer);
      cls.children.forEach(function (family) {
        const h = slotHeight(family);
        family.y = edge + h / 2;
        if (family.receptorsNode) family.receptorsNode.y = family.y;
        edge += h + band.gap;
      });
    });
    root.y = top + span / 2;
  }

  // Nodes (kept in their order) as near their target rows as `pitch` between neighbours allows: runs
  // of nodes that would overlap are merged into blocks, each centred on its members' targets
  // (least-squares), then the whole column is kept inside [top, top + span].
  function spreadRows(nodes, targets, pitch, top, span) {
    const blocks = [];
    nodes.forEach(function (n, i) {
      // sum = sum over the block's members of (target - offset from the block's first row)
      let block = { nodes: [n], sum: targets[i], start: targets[i] };
      while (blocks.length) {
        const prev = blocks[blocks.length - 1];
        if (prev.start + prev.nodes.length * pitch <= block.start) break;
        blocks.pop();
        const sum = prev.sum + block.sum - block.nodes.length * prev.nodes.length * pitch;
        const merged = prev.nodes.concat(block.nodes);
        block = { nodes: merged, sum: sum, start: sum / merged.length };
      }
      blocks.push(block);
    });
    blocks.forEach(function (block) {
      block.nodes.forEach(function (n, j) { n.y = block.start + j * pitch; });
    });
    if (!nodes.length) return;
    const first = nodes[0].y;
    const last = nodes[nodes.length - 1].y;
    const shift = first < top ? top - first : (last > top + span ? top + span - last : 0);
    nodes.forEach(function (n) { n.y += shift; });
  }

  // Horizontal cubic curve (flat at both ends), as in tree.js's "Tree - Organic" layout.
  function curve(sx, sy, tx, ty) {
    const mx = (sx + tx) / 2;
    return "M" + sx + "," + sy + "C" + mx + "," + sy + " " + mx + "," + ty + " " + tx + "," + ty;
  }

  // ---------- Render ----------
  function render(receptorRows) {
    const host = document.getElementById("ga_plot");
    // getBBox needs a visible tab (the fetch below may finish after the tab was left; it's redrawn on
    // the next show).
    if (!host || !window.d3 || host.offsetParent === null) return;
    host.innerHTML = "";

    const model = buildModel(receptorRows);
    const cols = columnOrder(state.receptors);
    const svg = d3.select(host).append("svg")
      .attr("id", "ga_svg")
      .attr("xmlns", SVG_NS);
    const gLinks = svg.append("g").attr("class", "ga_links");
    const gDots = svg.append("g").attr("class", "ga_dots");
    const gNodes = svg.append("g").attr("class", "ga_nodes");
    const gHeaders = svg.append("g").attr("class", "ga_headers");

    // 1) Labels and headers first (unplaced), to measure them.
    const allNodes = [];
    [model.left, model.right].forEach(function (root) {
      walk(root, function (n) { allNodes.push(n); });
    });
    model.senses.concat(model.ligands).forEach(function (n) { allNodes.push(n); });
    allNodes.forEach(function (n) { drawLabel(gNodes, n); });

    const headers = {};
    cols.forEach(function (col) {
      if (HEADERS[col]) headers[col] = drawHeader(gHeaders, HEADERS[col]);
    });
    const senseHeader = model.senses.length ? drawHeader(gHeaders, SENSE_HEADER) : null;

    // Then the boxes: every pill as wide as the widest label in its column.
    const colWidth = {};
    cols.forEach(function (col) { colWidth[col] = 0; });
    let pillH = 0;  // a one-line pill's height
    allNodes.forEach(function (n) {
      colWidth[n.col] = Math.max(colWidth[n.col], n.labelWidth);
      if (n.lines.length === 1) pillH = Math.max(pillH, n.height);
    });
    allNodes.forEach(function (n) { drawPillBox(n, colWidth[n.col]); });

    // 2) Column centres, GAP_BEFORE apart (pill edge to pill edge). A header may be wider than its
    // pills and overhang the gaps, but is kept HEADER_MIN_GAP clear of the previous header.
    const colX = {};
    let pillsEnd = MARGIN.left;
    let headerEnd = -Infinity;
    cols.forEach(function (col, i) {
      const w = colWidth[col];
      const hw = headers[col] ? headers[col].width : 0;
      let x = pillsEnd + (i ? GAP_BEFORE[col] : 0) + w / 2;
      if (hw) x = Math.max(x, headerEnd + HEADER_MIN_GAP + hw / 2);
      colX[col] = x;
      pillsEnd = x + w / 2;
      if (hw) headerEnd = x + hw / 2;
    });
    const rightEnd = Math.max(pillsEnd, headerEnd);

    // 3) Rows: both trees over the same vertical span, set by the number of classes or of low-level
    // modalities, whichever is larger (taller if the receptors pills need it).
    const nRows = Math.max(model.left.children.length, leaves(model.right).length);
    const top = MARGIN.top + HEADER_GAP + pillH / 2;
    let span = Math.max(nRows - 1, 0) * ROW_PITCH;
    const band = familyBand(model.families, span, pillH);
    span = Math.max(span, band.outer - pillH);
    placeLeftRows(model.left, band, top, span, pillH);
    placeRows(model.right, top, span);

    // The Sense pills at the bottom of the root's column, on the class rows' pitch, under their
    // header; the root moves up, centred between the first row and that header.
    let senseHeaderY = null;
    if (model.senses.length) {
      const last = model.senses.length - 1;
      model.senses.forEach(function (sense, i) { sense.y = top + span - (last - i) * ROW_PITCH; });
      senseHeaderY = model.senses[0].y - HEADER_GAP - pillH / 2;
      model.left.y = (top - pillH / 2 + senseHeaderY - HEADER_FONT_SIZE) / 2;
    }
    // The ligands (in family order) LIGAND_PULL of the way from their family's row to their
    // modality's, kept LIGAND_PITCH apart.
    const lowRow = {};
    walk(model.right, function (n) { if (n.key) lowRow[n.key] = n.y; });
    const ligandTargets = model.ligands.map(function (ligand) {
      const familyY = ligand.families.reduce(function (sum, family) { return sum + family.y; }, 0) / ligand.families.length;
      const rows = ligand.lows.filter(function (low) { return low in lowRow; });
      if (!rows.length) return familyY;
      const lowY = rows.reduce(function (sum, low) { return sum + lowRow[low]; }, 0) / rows.length;
      return familyY + LIGAND_PULL * (lowY - familyY);
    });
    spreadRows(model.ligands, ligandTargets, LIGAND_PITCH, top, span);

    allNodes.forEach(function (n) {
      n.x = colX[n.col] - (n.leftEdge + n.rightEdge) / 2;  // pill centred on its column
      n.g.attr("transform", "translate(" + n.x + "," + n.y + ")");
    });

    // 4) Curved links, edge to edge, under the pills. Left tree runs rightwards, right tree leftwards;
    // each link takes its child's colour.
    function drawLinks(root, rightwards) {
      walk(root, function (n) {
        n.children.forEach(function (child) {
          const sx = n.x + (rightwards ? n.rightEdge : n.leftEdge);
          const tx = child.x + (rightwards ? child.leftEdge : child.rightEdge);
          gLinks.append("path")
            .attr("d", curve(sx, n.y, tx, child.y))
            .style("fill", "none")
            .style("stroke", child.color)
            .style("stroke-width", LINK_WIDTH + "px");
        });
      });
    }
    drawLinks(model.left, true);
    drawLinks(model.right, false);

    // 5) Dotted lines, in the low-level modality's colour: family (or its receptors pill) -> its
    // ligand -> the family's principal low-level modalities; a family without a ligand straight on
    // to its modalities.
    const lowByKey = {};
    walk(model.right, function (n) { if (n.key) lowByKey[n.key] = n; });
    function dotted(from, to, color) {
      gDots.append("path")
        .attr("d", curve(from.x + from.rightEdge, from.y, to.x + to.leftEdge, to.y))
        .style("fill", "none")
        .style("stroke", color)
        .style("stroke-width", DOT_WIDTH + "px")
        .style("stroke-linecap", "round")
        .style("stroke-dasharray", DOT_DASH);
    }
    model.families.forEach(function (family) {
      const from = family.receptorsNode || family;
      if (family.ligand) {
        dotted(from, family.ligand, family.ligand.color);
        return;
      }
      family.lows.forEach(function (low) {
        if (lowByKey[low]) dotted(from, lowByKey[low], lowByKey[low].color);
      });
    });
    model.ligands.forEach(function (ligand) {
      ligand.lows.forEach(function (low) {
        if (lowByKey[low]) dotted(ligand, lowByKey[low], lowByKey[low].color);
      });
    });

    // 6) Headers, centred over their column; the Sense header over the Sense pills.
    Object.keys(headers).forEach(function (col) {
      headers[col].el.attr("x", colX[col]).attr("y", MARGIN.top);
    });
    if (senseHeader) senseHeader.el.attr("x", colX.root_l).attr("y", senseHeaderY);

    // 7) Detailed version: the lines and labels under the plot.
    let bottom = allNodes.reduce(function (max, n) { return Math.max(max, n.y + n.bottomEdge); }, 0);
    if (state.version === "detailed") {
      bottom = drawDetails(svg.append("g").attr("class", "ga_details"), cols, colX, colWidth, bottom);
    }

    // 8) Natural size (used by the exports) + viewBox (lets the page CSS shrink it to fit).
    const width = Math.ceil(rightEnd + MARGIN.right);
    const height = Math.ceil(bottom + MARGIN.bottom);
    svg.attr("width", width)
      .attr("height", height)
      .attr("viewBox", "0 0 " + width + " " + height);
  }

  // DETAIL_LINES below `plotBottom`, into `g`; returns the new bottom (under the lowest label).
  function drawDetails(g, cols, colX, colWidth, plotBottom) {
    function edge(col, side) {
      if (col === "familyEnd") col = cols.indexOf("receptors") !== -1 ? "receptors" : "family";
      return colX[col] + side * colWidth[col] / 2;
    }
    function text(x, y, label, size, anchor) {
      g.append("text")
        .attr("x", x)
        .attr("y", y)
        .attr("text-anchor", anchor)
        .style("font-family", FONT)
        .style("font-size", size + "px")
        .style("fill", TEXT_COLOR)
        .text(label);
    }
    let bottom = plotBottom;
    DETAIL_LINES.forEach(function (line) {
      const x1 = edge(line.from, -1);
      const x2 = edge(line.to, 1);
      const y = plotBottom + DETAIL_TOP + line.level * DETAIL_STEP;
      g.append("line")
        .attr("x1", x1).attr("y1", y)
        .attr("x2", x2).attr("y2", y)
        .style("stroke", DETAIL_COLOR)
        .style("stroke-width", DETAIL_LINE_WIDTH + "px")
        .style("stroke-linecap", "round");
      if (line.label) text((x1 + x2) / 2, y + DETAIL_LABEL_DY, line.label, DETAIL_FONT_SIZE, "middle");
      if (line.tag) text(x2, y - DETAIL_TAG_DY, line.tag, DETAIL_TAG_FONT_SIZE, "end");
      bottom = Math.max(bottom, y + DETAIL_LABEL_DY + 0.3 * DETAIL_FONT_SIZE);
    });
    return bottom;
  }

  // The /allgpcrs table rows (one per human receptor, with its primary classification), fetched once
  // from the URL the template puts on #ga_plot (data-receptors-url).
  let receptorRowsPromise = null;
  function loadReceptorRows(host) {
    if (!receptorRowsPromise) {
      receptorRowsPromise = fetch(host.getAttribute("data-receptors-url"))
        .then(function (response) {
          if (!response.ok) throw new Error("HTTP " + response.status);
          return response.json();
        })
        .then(function (payload) { return (payload && payload.data) || []; });
      receptorRowsPromise.catch(function () { receptorRowsPromise = null; });  // retry on the next show
    }
    return receptorRowsPromise;
  }

  function show() {
    const host = document.getElementById("ga_plot");
    if (!host) return;
    loadReceptorRows(host).then(render, function (err) {
      host.innerHTML = '<div class="alert alert-danger">Could not load the receptor data for the ' +
        "graphical abstract (" + String(err && err.message || err) + ").</div>";
    });
  }

  function fileName() {
    const coloring = state.coloring === "outline" ? ""
      : "_" + state.coloring + (state.coloring === "tinted" ? Math.round(state.tint * 100) : "");
    return FILE_NAME + "_" + state.version + (state.receptors ? "_receptors" : "") + coloring;
  }

  // ---------- Wiring ----------
  $(function () {
    // getBBox needs a visible tab, so (re)draw whenever the tab is shown. It's the page's first tab
    // ("Overview"), so open it on load (done here rather than with class="active" in the template, so
    // deleting this file leaves the page's own first tab active again).
    const tabLink = $('a[href="#tab-graphical-abstract"]');
    tabLink.on("shown.bs.tab", show);
    tabLink.tab("show");

    // The tint slider only applies to the "tinted" colouring.
    function syncTintSlider() {
      $("#ga_tint_slider").prop("disabled", state.coloring !== "tinted");
      $("#ga_tint_value").text(Math.round(state.tint * 100) + "%");
    }
    $("#ga_tint_slider").val(Math.round(state.tint * 100)).on("input", function () {
      state.tint = Number(this.value) / 100;
      syncTintSlider();
      show();
    });
    syncTintSlider();

    // Button groups: the clicked button's data-value becomes state[key].
    function bindGroup(selector, key) {
      $(selector).on("click", "button:not([disabled])", function () {
        state[key] = $(this).attr("data-value");
        $(this).addClass("btn-primary active").removeClass("btn-default")
          .siblings().removeClass("btn-primary active").addClass("btn-default");
        syncTintSlider();
        show();
      });
    }
    bindGroup("#ga_version_group", "version");
    bindGroup("#ga_coloring_group", "coloring");

    $("#ga_receptors_toggle").on("click", function () {
      state.receptors = !state.receptors;
      $(this).toggleClass("btn-primary", state.receptors)
        .toggleClass("btn-default", !state.receptors)
        .attr("aria-pressed", String(state.receptors));
      show();
    });

    $("#ga_download_svg").on("click", function () {
      const svg = document.getElementById("ga_svg");
      if (svg && window.GPCRomeSvgExport) window.GPCRomeSvgExport.downloadSvg(svg, fileName() + ".svg");
    });
    $("#ga_download_png").on("click", function () {
      const svg = document.getElementById("ga_svg");
      if (svg && window.GPCRomeSvgExport) window.GPCRomeSvgExport.downloadSvgAsPng(svg, fileName() + ".png", PNG_SCALE);
    });
  });
})(window, document);
