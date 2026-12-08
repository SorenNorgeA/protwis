// Cross-class similarity matrix (heatmap) — used by the Detail page that inlines
// the matrix content. Reads its data from window.CLASSIFICATION_MATRIX_DATA,
// window.ClassificationCore for shared helpers and window.ClassSimilarityFlyout for the
// hover card (similarity_flyout.js).

(function () {
  const { escapeHtml } = window.ClassificationCore;
  const { computeHeatRanges: heatRanges, shade } = window.ClassSimilarityFlyout;
  const MATRIX_DATA = window.CLASSIFICATION_MATRIX_DATA || {};
  var classes = MATRIX_DATA.classes || [];
  var matrix  = MATRIX_DATA.matrix || [];
  /* ========= DOM cache ========= */
  var axisWrap    = document.querySelector('.ccs-axis-wrap');
  var empty       = document.getElementById('ccsEmpty');
  var table       = document.getElementById('ccsTable');
  var thead       = table.querySelector('thead');
  var tbody       = table.querySelector('tbody');
  var scroller    = document.querySelector('.ccs-scroller');
  var scopeToggle = document.getElementById('ccsScopeToggle');

  var currentRanges = null;  // { id:{min,max}, sim:{min,max} }

  var currentScope = 'human';
  var showDashInBlanks = true;

  var flyout = window.ClassSimilarityFlyout.create({
    wrap: axisWrap,
    fly: document.getElementById('ccsFly'),
    table: document.getElementById('ccsFlyTable'),
    overlay: document.getElementById('ccsOverlay'),
    downloadButton: document.getElementById('ccsFlyDownloadBtn'),
    menuId: 'ccsFlyDownloadMenu',
    exportName: 'GPCRdb_CrossClass_Flyout',
    gpcrdbIconUrl: MATRIX_DATA.gpcrdbIconUrl || '',
    getRanges: function(){ return currentRanges; }
  });

  /* ========= Utilities ========= */
  function clearTable(){
    thead.innerHTML=''; tbody.innerHTML='';
    var cg=table.querySelector('colgroup'); if(cg) cg.remove();
  }
  function displayClassLabel(raw){
    return String(raw || '');
  }
  function symbolClassLabel(raw){
    var s = displayClassLabel(raw).replace(/^\s*class\s+/i, '').trim();
    var m = s.match(/^([A-Za-z0-9-]+)/);
    return m ? m[1] : s;
  }
  function twoLineLabel(raw){
    return symbolClassLabel(raw);
  }
  function isUnclassified(name){ return /\(Unclassified\)\s*$/i.test(name); }
  function flatClassLabel(raw){ return symbolClassLabel(raw); }

  // No "(Unclassified)" rows (the server leaves them out while class U is hidden, see HIDDEN_CLASS_KEYS in
  // classification/views.py): hide the include/exclude toggle and its how-to line.
  if (!(Array.isArray(classes) ? classes : []).some(function(name){ return isUnclassified(name); })) {
    if (scopeToggle) scopeToggle.style.display = 'none';
    var howToScopeItem = document.getElementById('ccsHowToScopeItem');
    if (howToScopeItem) howToScopeItem.style.display = 'none';
  }

  var baseOrder = Array.from({length: classes.length}, (_, i) => i);

  function computeHeatRanges(indices){ return heatRanges(matrix, indices); }

  /* ========= Main toolbar dropdown (table/badges) ========= */
  (function(){
    var toggle = document.getElementById('DownloadDropdownToggle');
    var menu   = document.getElementById('DownloadDropdownMenu');

    function closeMenu(){ menu.style.display = 'none'; }
    function openMenu(){ menu.style.display = 'block'; }

    toggle.addEventListener('click', function(e){
      e.stopPropagation();
      if (menu.style.display === 'block') closeMenu(); else openMenu();
    });
    document.addEventListener('click', function(e){
      if (!document.getElementById('ccsDownloadDropdown').contains(e.target)) closeMenu();
    });
    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape') closeMenu();
    });
  })();

  /* ========= Flyout (similarity_flyout.js) ========= */
  function esc(s){ return escapeHtml(s); }

  // Below a cell in the top half of the table, above one in the bottom half, when the card fits
  // neither right nor left of it
  function cellInTopHalf(cellEl, rowsCount){
    var tr  = cellEl.closest('tr');
    var tbd = tr && tr.parentNode;
    var idx = tbd ? Array.prototype.indexOf.call(tbd.children, tr) : 0;
    var mid = Math.floor(((rowsCount||1)-1)/2);
    return idx <= mid;
  }

  function openFlyoutForCell(cellEl, items, rowsCount, opts){
    flyout.open(cellEl, items, {
      idFirst: opts.idFirst,
      leftLabel: opts.leftLabel,
      rightLabel: opts.rightLabel,
      placeBelow: cellInTopHalf(cellEl, rowsCount)
    });
  }

  /* ========= Scope + badges ========= */
  function applyScopeWidth(scope){
    axisWrap.classList.remove('scope-human', 'scope-human-unclassified');
    if (scope === 'human') axisWrap.classList.add('scope-human');
    else if (scope === 'human-unclassified') axisWrap.classList.add('scope-human-unclassified');
  }
  function indicesForScope(scope){
    var allowed=[]; baseOrder.forEach(function(i){
      var name=classes[i], isUnclassifiedClass=isUnclassified(name);
      if (scope==='human'){ if (!isUnclassifiedClass) allowed.push(i); }
      else if (scope==='human-unclassified'){ allowed.push(i); }
    });
    return allowed;
  }
  function positionBadges(){
    var container = document.querySelector('.ccs-axis-wrap');
    var scroller  = document.querySelector('.ccs-scroller');
    var xWrap = document.querySelector('.axis-label-x');
    var yWrap = document.querySelector('.axis-label-y');
    if (!container || !scroller || !xWrap || !yWrap) return;

    var xBadge = xWrap.querySelector('.ccs-axis-badge');
    var yBadge = yWrap.querySelector('.ccs-axis-badge');
    if (!xBadge || !yBadge) return;

    var cRect = container.getBoundingClientRect();
    var sRect = scroller.getBoundingClientRect();

    var sLeft = sRect.left - cRect.left;
    var sTop  = sRect.top  - cRect.top;

    var gapX = 8;
    xWrap.style.left = sLeft + 'px';
    xWrap.style.top  = (sTop - xBadge.offsetHeight - gapX) + 'px';
    xWrap.style.width = scroller.offsetWidth + 'px';
    xWrap.style.textAlign = 'center';

    var gapY = 10;
    var yH = yBadge.offsetHeight;
    yWrap.style.top  = (sTop + (scroller.offsetHeight - yH)/2) + 'px';
    yWrap.style.left = (sLeft - yBadge.offsetWidth - gapY) + 'px';
  }

  scopeToggle.addEventListener('click', function(){
    currentScope = (currentScope === 'human') ? 'human-unclassified' : 'human';
    // Label shows the action you can take next (not the current state)
    scopeToggle.textContent = (currentScope === 'human') ? 'Include unclassified receptors' : 'Exclude unclassified receptors';
    applyScopeWidth(currentScope);
    renderTable(indicesForScope(currentScope));
    positionBadges();
  });

  (scroller || window).addEventListener('scroll', function(){
    flyout.hide();
    flyout.repositionDownloadButton();
  }, { passive:true });
  window.addEventListener('resize', function(){
    flyout.hide();
    positionBadges();
    flyout.repositionDownloadButton();
  }, { passive:true });

  /* ========= Render heatmap ========= */
  if (!Array.isArray(classes) || !Array.isArray(matrix) || !classes.length) {
    if (axisWrap) axisWrap.style.display='none';
    if (empty) empty.style.display='';
    window.gpcrdbCrossClassSimilarityRefreshLayout = function(){};
    return;
  }

  // Upper triangle = identity, lower = similarity; both stored once under (min,max)/(max,min).
  function lookupCell(origI, origJ, isUpper){
    var lookI = isUpper ? Math.min(origI, origJ) : Math.max(origI, origJ);
    var lookJ = isUpper ? Math.max(origI, origJ) : Math.min(origI, origJ);
    return (matrix[lookI] && matrix[lookI][lookJ]) || {};
  }

  function renderTable(indices){
    clearTable();
    flyout.hide();

    if (!indices.length) { axisWrap.style.display='none'; empty.style.display=''; return; }
    axisWrap.style.display=''; empty.style.display='none';

    var ranges = computeHeatRanges(indices);
    currentRanges = ranges;

    // colgroup: corner + N
    var totalCols = 1 + indices.length;
    var cg = document.createElement('colgroup');
    var col0 = document.createElement('col');
    col0.style.width = 'var(--ccs-row-header-w)'; cg.appendChild(col0);
    for (var i = 1; i < totalCols; i++){
      var col = document.createElement('col');
      col.style.width = 'var(--ccs-cell)'; cg.appendChild(col);
    }
    table.insertBefore(cg, table.firstChild);

    // THEAD
    var trHead = document.createElement('tr');
    var thCorner = document.createElement('th'); trHead.appendChild(thCorner);
    indices.forEach(function(j){
      var th = document.createElement('th');
      th.innerHTML = '<span class="ccs-col-label">' + esc(twoLineLabel(classes[j])) + '</span>';
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);

    // TBODY
    indices.forEach(function(origI, rIdx){
      var tr = document.createElement('tr');

      var thRow = document.createElement('th');
      thRow.innerHTML = esc(twoLineLabel(classes[origI]));
      tr.appendChild(thRow);

      indices.forEach(function(origJ, cIdx){
        var td = document.createElement('td');

        if (rIdx === cIdx){
          td.className = 'cell-empty cell-diagonal';
          td.textContent = '';
        } else {
          var isUpper = rIdx < cIdx;
          var cell = lookupCell(origI, origJ, isUpper);
          var val  = cell.value;

          if (val == null){
            td.className = 'cell-empty';
            td.textContent = showDashInBlanks ? '—' : '';
          } else {
            td.textContent = val;
            td.className   = isUpper ? 'cell-id' : 'cell-sim';
            var color = shade(val, isUpper ? ranges.id : ranges.sim, isUpper ? 'id' : 'sim');
            if (color) td.style.setProperty('--ccs-bg', color);

            if (Array.isArray(cell.items) && cell.items.length){
              (function(tdRef, itemsRef, isUpperRef, labI, labJ){
                var leftHeader  = isUpperRef ? labI : labJ;
                var rightHeader = isUpperRef ? labJ : labI;
                var opts = {
                  idFirst:    !!isUpperRef,
                  leftLabel:  flatClassLabel(leftHeader),
                  rightLabel: flatClassLabel(rightHeader)
                };
                tdRef.addEventListener('mouseenter', function(){
                  openFlyoutForCell(tdRef, itemsRef, indices.length, opts);
                });
                tdRef.addEventListener('mouseleave', function(){ flyout.hideIfAnchor(tdRef); });
                tdRef.addEventListener('click', function(e){
                  openFlyoutForCell(tdRef, itemsRef, indices.length, opts);
                  flyout.lock();
                  e.stopPropagation();
                });
              })(td, cell.items, isUpper, classes[origI], classes[origJ]);
            }
          }
        }

        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });

    positionBadges();
    flyout.repositionDownloadButton();
  }

    /* ========= How-to modal ========= */
    var howToBtn   = document.getElementById('ccsHowToBtn');
    var howToModal = document.getElementById('ccsHowToModal');
    var howToBack  = document.getElementById('ccsHowToBackdrop');
    var howToClose = howToModal && howToModal.querySelector('.ccs-modal-close');
    var howToOk    = document.getElementById('ccsHowToOk');

    function openHowTo(){
      if (!howToModal || !howToBack) return;
      howToModal.style.display = 'block';
      howToBack.style.display  = 'block';
      howToModal.setAttribute('aria-hidden','false');
      howToBack.setAttribute('aria-hidden','false');
      // optional: prevent background scroll
      document.documentElement.style.overflow = 'hidden';
    }
    function closeHowTo(){
      if (!howToModal || !howToBack) return;
      howToModal.style.display = 'none';
      howToBack.style.display  = 'none';
      howToModal.setAttribute('aria-hidden','true');
      howToBack.setAttribute('aria-hidden','true');
      document.documentElement.style.overflow = '';
    }

    if (howToBtn)   howToBtn.addEventListener('click', openHowTo);
    if (howToBack)  howToBack.addEventListener('click', closeHowTo);
    if (howToClose) howToClose.addEventListener('click', closeHowTo);
    if (howToOk)    howToOk.addEventListener('click', closeHowTo);
    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape' && howToModal && howToModal.style.display === 'block') closeHowTo();
    });


  /* ========= Heatmap download (SVG + PNG) =========
   * Built from the matrix data (not scraped from the table DOM), so the file shows exactly the
   * heatmap -- no extra corner label or header borders. The PNG is this same SVG rasterized
   * (the approach the wheel/tree/cluster exports use), so SVG and PNG always match, badges
   * included. */
  var EXPORT_BG = '#ffffff';
  var EXPORT_GRID = '#dddddd';
  var EXPORT_DIAGONAL = '#eeeeee';
  var EXPORT_PAD = 16;
  var EXPORT_PNG_SCALE = 3;
  var EXPORT_BADGE = { fontSize: 18, padX: 10, padY: 6, radius: 12, stroke: '#bbbbbb', gapX: 8, gapY: 10 };

  function xmlEsc(s){
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  // shade() returns hsl(); hex keeps the SVG portable to editors that don't parse hsl().
  function hslToHex(hsl){
    var m = /hsl\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)/i.exec(String(hsl || ''));
    if (!m) return hsl;
    var h = Number(m[1]) / 360, s = Number(m[2]) / 100, l = Number(m[3]) / 100;
    function hue2rgb(p, q, t){
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return '#' + [h + 1/3, h, h - 1/3].map(function(t){
      return ('0' + Math.round(hue2rgb(p, q, t) * 255).toString(16)).slice(-2);
    }).join('');
  }

  var exportMeasureCtx = null;
  function measureText(str, font){
    try {
      if (!exportMeasureCtx) exportMeasureCtx = document.createElement('canvas').getContext('2d');
      exportMeasureCtx.font = font;
      return exportMeasureCtx.measureText(String(str || '')).width;
    } catch (e) {
      return String(str || '').length * 12;
    }
  }

  function readPxVar(el, name, fallback){
    var v = parseFloat(getComputedStyle(el).getPropertyValue(name));
    return isFinite(v) && v > 0 ? v : fallback;
  }

  function buildMatrixSvg(withBadges){
    var indices = indicesForScope(currentScope);
    var ranges = computeHeatRanges(indices);
    var n = indices.length;

    var cell = readPxVar(axisWrap, '--ccs-cell', 50);
    var numFs = readPxVar(axisWrap, '--ccs-num-fs', 20);
    var headFs = readPxVar(axisWrap, '--ccs-head1-fs', 20);
    var numFw = getComputedStyle(axisWrap).getPropertyValue('--ccs-num-fw').trim() || '550';
    var fontFamily = getComputedStyle(table).fontFamily || 'Helvetica, Arial, sans-serif';
    var headFont = '700 ' + headFs + 'px ' + fontFamily;

    var labels = indices.map(function(i){ return twoLineLabel(classes[i]); });
    var maxLabelW = labels.reduce(function(m, l){ return Math.max(m, measureText(l, headFont)); }, 0);
    // Same rule the page applies: column labels too wide for a cell are rotated to vertical.
    var rotateCols = maxLabelW > cell - 6;
    var rowHeaderW = Math.max(cell, Math.ceil(maxLabelW) + 8);
    var colHeaderH = rotateCols ? Math.max(cell, Math.ceil(maxLabelW) + 14) : cell;

    var badgeFont = '400 ' + EXPORT_BADGE.fontSize + 'px ' + fontFamily;
    var badgeH = Math.round(EXPORT_BADGE.fontSize * 1.1 + EXPORT_BADGE.padY * 2 + 2);
    function badgeModel(sel){
      var el = axisWrap.querySelector(sel);
      if (!el) return null;
      var txt = (el.textContent || '').trim();
      return {
        text: txt,
        fill: getComputedStyle(el).backgroundColor || '#ffffff',
        w: Math.ceil(measureText(txt, badgeFont)) + EXPORT_BADGE.padX * 2 + 2,
      };
    }
    var xb = withBadges ? badgeModel('.axis-label-x .ccs-axis-badge') : null;
    var yb = withBadges ? badgeModel('.axis-label-y .ccs-axis-badge') : null;

    var gridW = n * cell, gridH = n * cell;
    var x0 = EXPORT_PAD + (yb ? badgeH + EXPORT_BADGE.gapY : 0) + rowHeaderW;
    var y0 = EXPORT_PAD + (xb ? badgeH + EXPORT_BADGE.gapX : 0) + colHeaderH;
    var W = Math.ceil(x0 + gridW + EXPORT_PAD);
    var H = Math.ceil(y0 + gridH + EXPORT_PAD);

    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="' + xmlEsc(fontFamily) + '">');
    out.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="' + EXPORT_BG + '"/>');

    // Cells
    indices.forEach(function(origI, r){
      indices.forEach(function(origJ, c){
        var x = x0 + c * cell, y = y0 + r * cell;
        var fill = EXPORT_BG, label = '', color = '#000000';
        if (r === c) {
          fill = EXPORT_DIAGONAL;
        } else {
          var isUpper = r < c;
          var val = lookupCell(origI, origJ, isUpper).value;
          if (val == null) {
            if (showDashInBlanks) { label = '—'; color = '#888888'; }
          } else {
            label = String(val);
            fill = hslToHex(shade(val, isUpper ? ranges.id : ranges.sim, isUpper ? 'id' : 'sim')) || EXPORT_BG;
          }
        }
        out.push('<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell + '" fill="' + fill + '"/>');
        if (label) {
          out.push('<text x="' + (x + cell / 2) + '" y="' + (y + cell / 2) + '" dy="0.35em" text-anchor="middle" font-size="' + numFs + '" font-weight="' + xmlEsc(numFw) + '" fill="' + color + '">' + xmlEsc(label) + '</text>');
        }
      });
    });

    // Grid: one 1px line between cells (the page's separate-border table doubles them up).
    var grid = [];
    for (var k = 0; k <= n; k++) {
      grid.push('M' + x0 + ' ' + (y0 + k * cell + 0.5) + 'H' + (x0 + gridW));
      grid.push('M' + (x0 + k * cell + 0.5) + ' ' + y0 + 'V' + (y0 + gridH));
    }
    out.push('<path d="' + grid.join('') + '" stroke="' + EXPORT_GRID + '" stroke-width="1" fill="none" shape-rendering="crispEdges"/>');

    // Row headers (right-aligned, like the page) and column headers (bottom-aligned / rotated).
    out.push('<g font-size="' + headFs + '" font-weight="700" fill="#000000">');
    labels.forEach(function(lab, k){
      out.push('<text x="' + (x0 - 4) + '" y="' + (y0 + k * cell + cell / 2) + '" dy="0.35em" text-anchor="end">' + xmlEsc(lab) + '</text>');
      var cx = x0 + k * cell + cell / 2;
      if (rotateCols) {
        out.push('<text transform="translate(' + cx + ',' + (y0 - 8) + ') rotate(-90)" dy="0.35em" text-anchor="start">' + xmlEsc(lab) + '</text>');
      } else {
        out.push('<text x="' + cx + '" y="' + (y0 - 8) + '" text-anchor="middle">' + xmlEsc(lab) + '</text>');
      }
    });
    out.push('</g>');

    // Axis badges: Identity above the grid, Similarity rotated left of the row labels.
    function badgeSvg(b, cx, cy, rotate){
      var t = 'translate(' + cx + ',' + cy + ')' + (rotate ? ' rotate(-90)' : '');
      return '<g transform="' + t + '">' +
        '<rect x="' + (-b.w / 2) + '" y="' + (-badgeH / 2) + '" width="' + b.w + '" height="' + badgeH + '" rx="' + EXPORT_BADGE.radius + '" ry="' + EXPORT_BADGE.radius + '" fill="' + xmlEsc(b.fill) + '" stroke="' + EXPORT_BADGE.stroke + '" stroke-width="1"/>' +
        '<text x="0" y="0" dy="0.35em" text-anchor="middle" font-size="' + EXPORT_BADGE.fontSize + '" fill="#000000">' + xmlEsc(b.text) + '</text>' +
        '</g>';
    }
    if (xb) out.push(badgeSvg(xb, x0 + gridW / 2, EXPORT_PAD + badgeH / 2, false));
    if (yb) out.push(badgeSvg(yb, EXPORT_PAD + badgeH / 2, y0 + gridH / 2, true));

    out.push('</svg>');
    return { svg: out.join(''), width: W, height: H };
  }

  function downloadBlobAs(blob, filename){
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);
  }

  function svgToPngBlob(svg, w, h, scale){
    return new Promise(function(resolve, reject){
      var url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      var img = new Image();
      img.onload = function(){
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = EXPORT_BG;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(resolve, 'image/png');
      };
      img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('Could not render the SVG to PNG.')); };
      img.src = url;
    });
  }

  // format: 'svg' | 'png'; withBadges: include the Identity/Similarity axis badges.
  async function downloadMatrix(format, withBadges){
    try {
      var out = buildMatrixSvg(!!withBadges);
      var base = 'GPCRdb_CrossClass_' + (withBadges ? 'WithBadges' : 'TableOnly');
      if (format === 'svg') {
        downloadBlobAs(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + out.svg], { type: 'image/svg+xml;charset=utf-8' }), base + '.svg');
      } else {
        var blob = await svgToPngBlob(out.svg, out.width, out.height, EXPORT_PNG_SCALE);
        if (!blob) throw new Error('PNG encoding failed.');
        downloadBlobAs(blob, base + '.png');
      }
    } catch (e) {
      console.error('Matrix export failed', e);
      alert('Export failed: ' + (e && e.message ? e.message : String(e)));
    }
  }
  window.CCSMatrixExport = { download: downloadMatrix };

  /* ========= Initial render ========= */
  applyScopeWidth(currentScope);
  renderTable(indicesForScope(currentScope));
  positionBadges();

  // Exposed so a parent page can re-run layout once this content becomes
  // visible (e.g. after switching into its tab from display:none).
  window.gpcrdbCrossClassSimilarityRefreshLayout = function(){
    positionBadges();
    flyout.repositionDownloadButton();
  };
})();
