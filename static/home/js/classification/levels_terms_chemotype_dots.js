// The class matrix of ONE plot only: Levels & terms -> "Modality" -> Tree
// (/classification/levels_and_terms, plot LevelsTerms:Chemotypes, built by
// Classification_tree.build_levels_terms_tree_context). Not a general feature of the classification
// tree: tree.js's ladder layout only knows it as a named decorator (meta.leafDecorator =
// "chemotypeClassDots"), and only Classification.html loads this file.
//
// Right of the modality (DB chemotype) pills: one column per class (meta.chemotypeClassDots.columns, in
// class-table order), headed by its code; each modality's row has a dot in the class's colour in the
// column of every class it's found in (leaf.classKeys, the page's "Found in classes"). No legend: the
// codes head the columns.
(function (window) {
  "use strict";

  const { CLASS_COLORS } = window.ClassificationCore;

  const DOT_R = 5;          // px, dot radius
  const DOT_STROKE = 0.8;   // px, dot outline (black)
  const MATRIX_GAP = 30;    // px from the modality pills' right edge to the first column's centre
  const COL_STEP = 24;      // px between two columns' centres
  const HEADER_GAP = 10;    // px from the column codes' baseline down to the first row's pill top

  // `layout` (from custom_draw_ladder): leaves (with _y, _right and classKeys), top (the first row's
  // centre), pillH, fontFamily, fontSize. Drawn into the ladder's SVG, which then grows to fit.
  function drawMatrix(svg, layout, meta) {
    const columns = ((meta && meta.chemotypeClassDots) || {}).columns || [];
    if (!columns.length || !layout.leaves.length) return;
    const x0 = layout.leaves.reduce(function (max, n) { return Math.max(max, n._right || 0); }, 0) + MATRIX_GAP;
    const g = svg.append("g").attr("class", "chemotype-class-matrix");

    const headerY = layout.top - layout.pillH / 2 - HEADER_GAP;
    columns.forEach(function (key, i) {
      g.append("text")
        .attr("class", "chemotype-class-code")
        .attr("x", x0 + i * COL_STEP)
        .attr("y", headerY)
        .attr("text-anchor", "middle")
        .style("font-family", layout.fontFamily)
        .style("font-size", layout.fontSize + "px")
        .style("font-weight", "bold")
        .style("fill", "#111")
        .text(key);
    });

    layout.leaves.forEach(function (leaf) {
      (leaf.classKeys || []).forEach(function (key) {
        const i = columns.indexOf(key);
        if (i === -1) return;
        g.append("circle")
          .attr("class", "chemotype-class-dot")
          .attr("cx", x0 + i * COL_STEP)
          .attr("cy", leaf._y)
          .attr("r", DOT_R)
          .style("fill", CLASS_COLORS[key] || "#ccc")
          .style("stroke", "#000")
          .style("stroke-width", DOT_STROKE + "px");
      });
    });
  }

  window.ClassificationTreeDecorators = window.ClassificationTreeDecorators || {};
  window.ClassificationTreeDecorators.chemotypeClassDots = { ladder: drawMatrix };
})(window);
