// Class similarities tab of the GPCR superfamily page: a column per class, with the other classes
// placed down it at their similarity to it, the highest sequence similarity of any receptor pair
// across the two classes (the Matrix tab's lower triangle). A column reads as that class's
// similarity ranking. Same data and hover card as the Matrix tab (window.CLASSIFICATION_MATRIX_DATA,
// similarity_flyout.js).
//
// Each class is drawn as its code at its value, centred under the column header. Classes that tie
// share a line ("B1, O2, T2"), each code still its own hover target. All columns are one width. The
// axis covers only the range of the data, rounded out to 10s, with a gridline and a label on every
// unit.
(function () {
  "use strict";
  const { CLASS_COLORS } = window.ClassificationCore;
  const Flyout = window.ClassSimilarityFlyout;
  const DATA = window.CLASSIFICATION_MATRIX_DATA || {};
  const names = DATA.classes || [];
  const codes = DATA.codes || [];
  const matrix = DATA.matrix || [];

  const wrap = document.getElementById('ccspWrap');
  const plotEl = document.getElementById('ccspPlot');
  const scroller = document.getElementById('ccspScroller');
  const emptyEl = document.getElementById('ccspEmpty');
  if (!wrap || !plotEl) return;

  /* ========= Layout (px) ========= */
  // Right: room for the axis labels repeated on that side
  const MARGIN = { top: 62, right: 32, bottom: 18, left: 70 };
  const HEAD_R = 16, HEAD_FONT = 14;
  const CODE_FONT_FAMILY = 'Source Code Pro, monospace';
  const TEXT_FONT_FAMILY = 'Helvetica, Arial, sans-serif';
  // px per axis unit, which sets the plot height. At 15 px the codes of neighbouring values have a
  // little room between them.
  const UNIT = 15;
  // The class codes. gap: extra room around the comma between tied classes, half on each side
  // (narrower than a monospace space). pad: from the column edge to the widest line of codes.
  // hlPadX: how far the hover pill reaches past each side of its code. knockPadX: the same for the
  // box that hides the gridline behind a line of codes.
  const LABEL = { font: 12, gap: 3, pad: 5, hlPadX: 3, knockPadX: 4 };
  // The plot background and the band on every other column
  const BG_FILL = '#ffffff', BAND_FILL = '#f4f7fb';
  function colFill(ci) { return ci % 2 ? BAND_FILL : BG_FILL; }
  const AXIS_TITLE = { text: 'Similarity (%)', fontSize: 14, fill: '#3f5368' };

  /* ========= Data ========= */
  // The classes, in display order; the unclassified receptors (code "U") are not a class
  const classIdx = names.map(function (_, i) { return i; }).filter(function (i) {
    return codes[i] && codes[i] !== 'U';
  });

  function codeOf(i) { return codes[i] || ''; }
  function colorOf(i) { return CLASS_COLORS[codes[i]] || '#808080'; }

  // Similarity sits below the diagonal: under (max, min)
  function simCell(a, b) {
    var row = matrix[Math.max(a, b)];
    return (row && row[Math.min(a, b)]) || null;
  }

  // Per column: its cells (one per other class, in display order) and its rows (the values, highest
  // first, each with the classes at it in display order)
  const columns = classIdx.map(function (c) {
    var cells = [], cellByCls = {}, byValue = {};
    classIdx.forEach(function (o) {
      if (o === c) return;
      var cell = simCell(c, o);
      if (!cell || cell.value == null) return;
      var entry = { cls: o, value: Number(cell.value), items: cell.items || [] };
      cells.push(entry);
      cellByCls[o] = entry;
      (byValue[entry.value] = byValue[entry.value] || []).push(o);
    });
    var rows = Object.keys(byValue).map(Number).sort(function (a, b) { return b - a; })
      .map(function (v) { return { value: v, members: byValue[v] }; });
    return { cls: c, cells: cells, cellByCls: cellByCls, rows: rows };
  });
  const colIndexByCls = {};
  columns.forEach(function (col, ci) { colIndexByCls[col.cls] = ci; });

  const values = [];
  columns.forEach(function (col) { col.cells.forEach(function (d) { values.push(d.value); }); });
  if (!values.length) {
    wrap.style.display = 'none';
    if (emptyEl) emptyEl.style.display = '';
    return;
  }

  // The axis runs from the lowest value rounded down to 10 to the highest value rounded up to 10
  const Y_MAX = Math.max(10, Math.ceil(Math.max.apply(null, values) / 10) * 10);
  const Y_MIN = Math.min(Y_MAX - 10, Math.floor(Math.min.apply(null, values) / 10) * 10);
  const PLOT_H = UNIT * (Y_MAX - Y_MIN);
  function yOf(v) { return MARGIN.top + (Y_MAX - v) * UNIT; }

  // Shades the card's SIM and ID cells, as on the Matrix tab
  const ranges = Flyout.computeHeatRanges(matrix, classIdx);

  /* ========= Text ========= */
  function fmt(n) { return Math.round(n * 10) / 10; }
  function xmlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var measureCtx = null;
  function textWidth(text, fontSize, bold, family) {
    try {
      if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
      measureCtx.font = (bold ? 'bold ' : '') + fontSize + 'px ' + (family || TEXT_FONT_FAMILY);
      return measureCtx.measureText(text).width;
    } catch (e) {
      return text.length * (family === CODE_FONT_FAMILY ? 0.6 : bold ? 0.62 : 0.55) * fontSize;
    }
  }
  function codeWidth(text) { return textWidth(text, LABEL.font, true, CODE_FONT_FAMILY); }

  /* ========= Column geometry ========= */
  // Each row's codes laid out left to right from 0 (x, w per code). The row's width is the whole
  // line, separators included. A separator is the comma and a small gap.
  const SEP_W = codeWidth(',') + LABEL.gap;
  var widest = 0;
  columns.forEach(function (col) {
    col.rows.forEach(function (row) {
      var x = 0;
      row.codes = row.members.map(function (cls, k) {
        if (k) x += SEP_W;
        var part = { cls: cls, x: x, w: codeWidth(codeOf(cls)) };
        x += part.w;
        return part;
      });
      row.width = x;
      widest = Math.max(widest, x);
    });
  });
  // Every column as wide as the widest line of codes in any of them
  const COL_W = Math.ceil(Math.max(widest + 2 * LABEL.pad, 2 * (HEAD_R + 6)));
  const COL_X = columns.map(function (_, ci) { return MARGIN.left + ci * COL_W; });
  const PLOT_RIGHT = MARGIN.left + columns.length * COL_W;

  /* ========= SVG pieces ========= */
  // A class code, centred on (x, y); without them, on the origin
  function codeText(cls, fontSize, x, y) {
    return '<text' + (x == null ? '' : ' x="' + fmt(x) + '" y="' + fmt(y) + '"') +
      ' dy="0.35em" text-anchor="middle" font-family="' + CODE_FONT_FAMILY + '" font-size="' + fontSize +
      '" font-weight="700" fill="#111111">' + xmlEsc(codeOf(cls)) + '</text>';
  }

  // A column header: the class colour, the class code in it
  function headSvg(cls, x, y, ci) {
    return '<g class="ccsp-head" data-col="' + ci + '" transform="translate(' + fmt(x) + ',' + fmt(y) + ')">' +
      '<circle r="' + HEAD_R + '" fill="' + colorOf(cls) + '" stroke="#222222" stroke-width="1"/>' +
      codeText(cls, HEAD_FONT) + '</g>';
  }

  function gridLine(left, right, y, color) {
    return '<line x1="' + left + '" x2="' + right + '" y1="' + y + '" y2="' + y + '" stroke="' + color +
      '" stroke-width="1" shape-rendering="crispEdges"/>';
  }

  function tickLabel(x, y, anchor, text, size, color, weight) {
    return '<text x="' + x + '" y="' + y + '" dy="0.35em" text-anchor="' + anchor + '" font-size="' + size +
      '" font-weight="' + weight + '" fill="' + color + '">' + text + '</text>';
  }

  // A gridline on every unit, stronger every 5 and 10%, labelled on both sides
  function unitGrid(out) {
    for (var v = Y_MIN; v <= Y_MAX; v++) {
      var gy = fmt(yOf(v));
      var ten = v % 10 === 0, five = v % 5 === 0;
      out.push(gridLine(MARGIN.left, PLOT_RIGHT, gy,
        v === Y_MIN ? '#9aa5b1' : ten ? '#bfcad6' : five ? '#d3dbe4' : '#e6ebf1'));
      var size = ten ? 13 : five ? 12 : 10, color = five ? '#3f5368' : '#9aa5b1', weight = ten ? 700 : 400;
      out.push(tickLabel(MARGIN.left - 8, gy, 'end', v, size, color, weight));
      out.push(tickLabel(PLOT_RIGHT + 8, gy, 'start', v, size, color, weight));
    }
  }

  // The class codes, one hoverable mark each. Each line of codes sits on a box in its column's own
  // background colour, which hides the gridline behind the letters but does not show as a box. In
  // the page, a mark also gets an invisible hover area that reaches halfway into the separators
  // beside it, and a pill in the class colour that shows only while the code is hovered. Downloads
  // leave both of those out.
  function drawLabels(out, forExport) {
    var hlH = UNIT - 2;
    columns.forEach(function (col, ci) {
      var mid = COL_X[ci] + COL_W / 2;
      col.rows.forEach(function (row) {
        var y = yOf(row.value), x0 = mid - row.width / 2;
        out.push('<rect class="ccsp-knock" x="' + fmt(x0 - LABEL.knockPadX) + '" y="' + fmt(y - hlH / 2) +
          '" width="' + fmt(row.width + 2 * LABEL.knockPadX) + '" height="' + hlH + '" fill="' + colFill(ci) + '"/>');
        row.codes.forEach(function (part, k) {
          var x = x0 + part.x;
          // The comma, centred between the two codes
          if (k) {
            out.push('<text class="ccsp-sep" x="' + fmt(x - SEP_W / 2) + '" y="' + fmt(y) + '" dy="0.35em"' +
              ' text-anchor="middle" font-family="' + CODE_FONT_FAMILY + '" font-size="' + LABEL.font +
              '" font-weight="700" fill="#111111">,</text>');
          }
          out.push('<g class="ccsp-mark" data-col="' + ci + '" data-cls="' + part.cls + '">' +
            (forExport ? '' :
              '<rect x="' + fmt(x - SEP_W / 2) + '" y="' + fmt(y - UNIT / 2) + '" width="' + fmt(part.w + SEP_W) +
              '" height="' + UNIT + '" fill="none" pointer-events="all"/>' +
              '<rect class="ccsp-hl" x="' + fmt(x - LABEL.hlPadX) + '" y="' + fmt(y - hlH / 2) + '" width="' +
              fmt(part.w + 2 * LABEL.hlPadX) + '" height="' + hlH + '" rx="3" ry="3" fill="' + colorOf(part.cls) + '"/>') +
            codeText(part.cls, LABEL.font, x + part.w / 2, y) + '</g>');
        });
      });
    });
  }

  function buildSvg(forExport) {
    var plotTop = MARGIN.top, plotBottom = MARGIN.top + PLOT_H;
    var W = Math.ceil(PLOT_RIGHT + MARGIN.right), H = plotBottom + MARGIN.bottom;
    var headY = MARGIN.top / 2 - 4;
    var out = [];

    out.push('<svg xmlns="http://www.w3.org/2000/svg" class="ccsp-svg" width="' + W + '" height="' + H +
      '" viewBox="0 0 ' + W + ' ' + H + '" font-family="' + TEXT_FONT_FAMILY + '">');
    out.push('<rect width="' + W + '" height="' + H + '" fill="' + BG_FILL + '"/>');

    // Every other column on a light band, header included
    columns.forEach(function (col, ci) {
      if (ci % 2) {
        out.push('<rect x="' + fmt(COL_X[ci]) + '" y="2" width="' + COL_W + '" height="' +
          (plotBottom + 6) + '" fill="' + BAND_FILL + '"/>');
      }
    });

    unitGrid(out);

    // Axis title, upright along the axis
    out.push('<text transform="translate(22,' + fmt(plotTop + PLOT_H / 2) + ') rotate(-90)" dy="0.35em"' +
      ' text-anchor="middle" font-size="' + AXIS_TITLE.fontSize + '" fill="' + AXIS_TITLE.fill + '">' +
      xmlEsc(AXIS_TITLE.text) + '</text>');

    // Column headers: the column's own class
    columns.forEach(function (col, ci) {
      out.push(headSvg(col.cls, COL_X[ci] + COL_W / 2, headY, ci));
    });

    drawLabels(out, forExport);

    out.push('</svg>');
    return out.join('');
  }

  /* ========= Interaction ========= */
  var svgEl = null, markEls = [], marksByCol = [], headEls = [];

  function clearHighlight() {
    markEls.forEach(function (el) { el.classList.remove('is-active', 'is-mirror'); });
    headEls.forEach(function (el) { el.classList.remove('is-ref'); });
  }

  // Card pairs list the earlier class (display order) first; for a column of the later class
  // they are turned, so the column's class is always on the left
  function orient(items, colCls, otherCls) {
    if (colCls < otherCls) return items;
    return items.map(function (it) {
      return { ref: it.target, target: it.ref, identity: it.identity, similarity: it.similarity };
    });
  }

  // The same pair in the other class's column: the code there for this column's class
  function mirrorOf(cls, colCls) {
    var marks = marksByCol[colIndexByCls[cls]] || [];
    for (var i = 0; i < marks.length; i++) {
      if (marks[i]._ccspCls === colCls) return marks[i];
    }
    return null;
  }

  function inTopHalf(el) {
    var r = el.getBoundingClientRect(), p = plotEl.getBoundingClientRect();
    return (r.top + r.bottom) / 2 <= (p.top + p.bottom) / 2;
  }

  const flyout = Flyout.create({
    wrap: wrap,
    fly: document.getElementById('ccspFly'),
    table: document.getElementById('ccspFlyTable'),
    overlay: document.getElementById('ccspOverlay'),
    downloadButton: document.getElementById('ccspFlyDownloadBtn'),
    menuId: 'ccspFlyDownloadMenu',
    exportName: 'GPCRdb_ClassSimilarities_Flyout',
    gpcrdbIconUrl: DATA.gpcrdbIconUrl || '',
    getRanges: function () { return ranges; },
    onHide: clearHighlight,
    keepInsideWrap: true
  });

  // The hovered code gets its pill, the same pair in the other class's column a dashed one, and the
  // hovered class's column header a thick ring
  function openFor(el) {
    var col = columns[el._ccspCol], cls = el._ccspCls;
    clearHighlight();
    el.classList.add('is-active');
    var mirror = mirrorOf(cls, col.cls);
    if (mirror) mirror.classList.add('is-mirror');
    var head = headEls[colIndexByCls[cls]];
    if (head) head.classList.add('is-ref');
    var cell = col.cellByCls[cls];
    flyout.open(el, cell ? orient(cell.items, col.cls, cls) : [], {
      idFirst: false,
      leftLabel: codeOf(col.cls),
      rightLabel: codeOf(cls),
      placeBelow: inTopHalf(el)
    });
  }

  // Hovering a column header picks out that class in every other column
  function focusClass(cls) {
    if (!svgEl) return;
    svgEl.classList.toggle('ccsp-focus', cls !== null);
    markEls.forEach(function (el) {
      el.classList.toggle('is-match', cls !== null && el._ccspCls === cls);
    });
  }

  function render() {
    flyout.unlock();
    plotEl.innerHTML = buildSvg(false);
    svgEl = plotEl.querySelector('svg');
    markEls = Array.prototype.slice.call(plotEl.querySelectorAll('.ccsp-mark'));
    marksByCol = columns.map(function () { return []; });
    headEls = [];
    markEls.forEach(function (el) {
      el._ccspCol = Number(el.getAttribute('data-col'));
      el._ccspCls = Number(el.getAttribute('data-cls'));
      marksByCol[el._ccspCol].push(el);
      el.addEventListener('mouseenter', function () { openFor(el); });
      el.addEventListener('mouseleave', function () { flyout.hideIfAnchor(el); });
      el.addEventListener('click', function (e) {
        openFor(el);
        flyout.lock();
        e.stopPropagation();
      });
    });
    Array.prototype.forEach.call(plotEl.querySelectorAll('.ccsp-head'), function (el) {
      var ci = Number(el.getAttribute('data-col'));
      headEls[ci] = el;
      el.addEventListener('mouseenter', function () { focusClass(columns[ci].cls); });
      el.addEventListener('mouseleave', function () { focusClass(null); });
    });
  }

  // Download: the plot as drawn, without hover state
  Array.prototype.forEach.call(wrap.querySelectorAll('.ccsp-download-btn'), function (btn) {
    btn.addEventListener('click', function () {
      var svg = new DOMParser().parseFromString(buildSvg(true), 'image/svg+xml').documentElement;
      var base = 'GPCRdb_ClassSimilarities';
      if (btn.getAttribute('data-format') === 'png') {
        GPCRomeSvgExport.downloadSvgAsPng(svg, base + '.png', 3);
      } else {
        GPCRomeSvgExport.downloadSvg(svg, base + '.svg');
      }
    });
  });

  if (scroller) {
    scroller.addEventListener('scroll', function () {
      flyout.hide();
      flyout.repositionDownloadButton();
    }, { passive: true });
  }
  window.addEventListener('resize', function () {
    flyout.hide();
    flyout.repositionDownloadButton();
  }, { passive: true });

  // A pinned card does not stay behind when another tab is opened
  if (window.jQuery) {
    jQuery('a[href="#cv-superfamily-similarities-tab"]').on('hide.bs.tab', function () { flyout.unlock(); });
  }

  render();
})();
