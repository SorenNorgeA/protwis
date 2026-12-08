// The class-similarity hover card ("flyout"): the receptor pairs behind one class-pair value, as a
// DataTables list. It opens on hover and is pinned on click (a grey overlay dims the plot; clicking
// the overlay or pressing Esc closes it), and has its own Download menu. Used by the Matrix tab
// (matrix.js) and the Class similarities tab (class_similarities.js); each creates its own card
// over its own elements. Styles: static/home/css/classification/similarity_flyout.css.
(function (window) {
  "use strict";
  const { escapeHtml } = window.ClassificationCore;

  const FLY_MAX_WIDTH_PX = 780;
  const DEFAULT_ORDER = [[0,'desc'], [1,'desc'], [3,'asc']];

  // Identity and similarity ranges over the given groups. The matrix holds identity above the
  // diagonal and similarity below it, each pair once: under (min,max) and (max,min).
  function computeHeatRanges(matrix, indices){
    var idMin=Infinity,idMax=-Infinity, simMin=Infinity,simMax=-Infinity;
    function readVal(i,j,isUpper){
      var a=isUpper?Math.min(i,j):Math.max(i,j);
      var b=isUpper?Math.max(i,j):Math.min(i,j);
      var cell=(matrix[a]&&matrix[a][b])||{}; return cell.value;
    }
    for (var r=0;r<indices.length;r++){
      for (var c=0;c<indices.length;c++){
        if (r===c) continue;
        var i=indices[r], j=indices[c], isU=r<c, v=readVal(i,j,isU);
        if (v==null) continue;
        if (isU){ idMin=Math.min(idMin,v); idMax=Math.max(idMax,v); }
        else    { simMin=Math.min(simMin,v); simMax=Math.max(simMax,v); }
      }
    }
    if (idMin===Infinity){ idMin=null; idMax=null; }
    if (simMin===Infinity){ simMin=null; simMax=null; }
    return { id:{min:idMin,max:idMax}, sim:{min:simMin,max:simMax} };
  }

  // Colour of a value within its range: green for identity, blue for similarity.
  function shade(val, range, kind){
    if (val==null || !range || range.min==null || range.max==null) return null;
    var t = (range.max===range.min)?0.6:(val-range.min)/(range.max-range.min);
    t = Math.max(0, Math.min(1,t));
    var hue = (kind==='id')?130:210, sat=60, L_hi=96, L_lo=70;
    var L = L_hi - t*(L_hi-L_lo);
    return 'hsl('+hue+','+sat+'%,'+L+'%)';
  }

  // opts: wrap (the positioning container: position:relative, holds the card), fly, table,
  // overlay, downloadButton, menuId (id of the Download menu it creates), exportName (download
  // file name base), gpcrdbIconUrl, getRanges() (the current computeHeatRanges result, to colour
  // the metric cells), onHide() (called whenever the card closes) and keepInsideWrap (keep the
  // card from running past the bottom of the wrap, where an overflow:hidden tab would cut it).
  function create(opts){
    var axisWrap = opts.wrap;
    var ccsFly   = opts.fly;
    var flyTable = opts.table;
    var overlay  = opts.overlay;
    var flyDlBtn = opts.downloadButton;
    var exportName = opts.exportName || 'GPCRdb_Flyout';
    var GPCRDB_ICON_URL = opts.gpcrdbIconUrl || '';
    var getRanges = opts.getRanges || function(){ return null; };
    var onHide = opts.onHide || function(){};
    var keepInsideWrap = !!opts.keepInsideWrap;

    var ccsDT = null;
    var flyAnchor = null;
    var isLocked  = false;
    var lastFlyIdFirst = null;

    /* ========= Flyout helpers ========= */
    function esc(s){ return escapeHtml(s); }
    function allowSubsOnly(htmlish){ return esc(htmlish||'').replace(/&lt;(\/?)sub&gt;/gi,'<$1sub>'); }
    function linkOrDash(url,label){ return url?('<a href="'+esc(url)+'" target="_blank" rel="noopener">'+esc(label)+'</a>'):'<span class="muted">—</span>'; }
    function linkGtoPdbHtml(url,labelHtml){ return url?('<a href="'+esc(url)+'" target="_blank" rel="noopener">'+allowSubsOnly(labelHtml)+'</a>'):'<span class="muted">—</span>'; }
    function valOrDash(s){ return s?esc(s):'<span class="muted">—</span>'; }
    function iconLinkOrDash(url){ return url?('<a class="ccs-ico" href="'+esc(url)+'" target="_blank" rel="noopener" title="Open in GPCRdb"><img src="'+esc(GPCRDB_ICON_URL)+'" alt="GPCRdb"></a>'):'<span class="muted">—</span>'; }

    function initFlyDTIfPossible(){
      if (!window.jQuery || !jQuery.fn || !jQuery.fn.dataTable) return false;
      if (jQuery.fn.dataTable.isDataTable(flyTable)) {
        ccsDT = jQuery(flyTable).DataTable();
        return true;
      }
      ccsDT = jQuery(flyTable).DataTable({
        dom:'t', paging:false, ordering:true, searching:false, info:false,
        autoWidth:false, deferRender:true, orderClasses:false,
        order: DEFAULT_ORDER,
        columnDefs: [
          { targets:[0,1],
            render:function(data, type){
              if (type === 'sort' || type === 'type') {
                var n = (data === '' || data == null) ? NaN : parseFloat(data);
                return isNaN(n) ? -Infinity : n;
              }
              return data;
            }
          },
          { targets: 1, className: 'divider' },
          { targets: 5, className: 'divider' }
        ]
      });
      jQuery(flyTable).on('draw.dt', function(){
        if (lastFlyIdFirst != null) colorFlyMetrics(lastFlyIdFirst);
      });
      return true;
    }

    // To the right of the anchor if it fits, else to its left, else below it (placeBelow) or
    // above it; always kept inside the viewport.
    function positionFlyout(cellEl, placeBelow){
      var wrap = axisWrap.getBoundingClientRect();
      var cell = cellEl.getBoundingClientRect();
      var viewportW = window.innerWidth || document.documentElement.clientWidth || 0;
      var viewportH = window.innerHeight || document.documentElement.clientHeight || 0;

      var W = Math.min(FLY_MAX_WIDTH_PX, Math.max(280, viewportW - 24));
      ccsFly.style.width = W + 'px';

      var rightSpace = viewportW - cell.right;
      var leftSpace  = cell.left;

      var place;
      if (rightSpace >= W + 12) place = 'right';
      else if (leftSpace >= W + 12) place = 'left';
      else place = placeBelow ? 'bottom' : 'top';

      var top, left;
      if (place==='right'){
        top  = cell.top - 6;
        left = cell.right + 8;
      } else if (place==='left'){
        top  = cell.top - 6;
        left = cell.left - 8 - W;
      } else if (place==='top'){
        top  = cell.top - 8 - ccsFly.offsetHeight;
        left = (cell.left + cell.right)/2 - W/2;
      } else { // bottom
        top  = cell.bottom + 8;
        left = (cell.left + cell.right)/2 - W/2;
      }

      var minLeft = 8, maxLeft = viewportW - 8 - W;
      left = Math.max(minLeft, Math.min(maxLeft, left));

      var h = ccsFly.offsetHeight;
      var minTop = 8, maxTop = viewportH - 8 - h;
      if (keepInsideWrap) maxTop = Math.min(maxTop, wrap.bottom - 8 - h);
      top = Math.max(minTop, Math.min(maxTop, top));

      ccsFly.style.left = (left - wrap.left) + 'px';
      ccsFly.style.top = (top - wrap.top) + 'px';
    }

    function onEscClose(e){ if (e.key === 'Escape') unlockFlyout(); }
    function showOverlay(){ if (overlay) overlay.classList.add('active'); }
    function hideOverlay(){ if (overlay) overlay.classList.remove('active'); }

    // ===== Flyout Download button + menu =====
    var flyMenu  = null;

    function ensureFlyMenu() {
      if (flyMenu) return flyMenu;
      flyMenu = document.createElement('div');
      flyMenu.id = opts.menuId;
      flyMenu.className = 'dropdown-menu';
      flyMenu.innerHTML = `
        <div class="dropdown-item-text text-muted" style="font-weight:600; font-size:12px; text-align:center; pointer-events:none; padding:2px 0 6px;">
          — Flyout —
        </div>
        <button type="button" class="btn btn-primary btn-block" data-fly-format="jpg">JPG</button>
        <button type="button" class="btn btn-primary btn-block" data-fly-format="png">PNG</button>
        <button type="button" class="btn btn-primary btn-block" data-fly-format="svg">SVG</button>
      `;
      axisWrap.appendChild(flyMenu);

      var flySelector = '#' + ccsFly.id;
      var tableSelector = '#' + flyTable.id;

      // Export: JPG
      flyMenu.querySelector('[data-fly-format="jpg"]').addEventListener('click', () => {
        DataTablesImage.export(flySelector, 'ccs-fly', {
          format: 'jpg', scale: 3, quality: 0.95, background: '#ffffff',
          filename: exportName + '.jpg'
        });
        hideFlyMenu();
      });
      // Export: PNG
      flyMenu.querySelector('[data-fly-format="png"]').addEventListener('click', () => {
        DataTablesImage.export(flySelector, 'ccs-fly', {
          format: 'png', scale: 3, background: '#ffffff',
          filename: exportName + '.png'
        });
        hideFlyMenu();
      });
      // SVG (vector) — flyout
      flyMenu.querySelector('[data-fly-format="svg"]').addEventListener('click', async () => {
        hideFlyMenu();
        try {
          await DataTablesSVG.exportFlyout(flySelector, tableSelector, exportName, {
            filename: exportName + '.svg'
          });
        } catch (e) {
          console.error('Flyout SVG export failed (vector). Falling back to raster-in-SVG.', e);
          // Fallback: rasterize then wrap in <svg>
          try {
            const canvas = await DataTablesImage.render(flySelector, { scale: 3, background: '#ffffff' });
            const w = canvas.width, h = canvas.height;
            const url = canvas.toDataURL('image/png');
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
              <image href="${url}" x="0" y="0" width="${w}" height="${h}"/>
            </svg>`;
            const blob = new Blob([svg], { type: 'image/svg+xml' });
            const dl  = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = dl; a.download = exportName + '.svg';
            document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(dl);
          } catch (e2) {
            console.error('Flyout SVG raster fallback failed:', e2);
          }
        }
      });

      return flyMenu;
    }

    function positionFlyDownloadBtn(){
      if (!flyDlBtn || !ccsFly || !axisWrap) return;

      const flyVisible = ccsFly.style.display !== 'none';
      if (!flyVisible) { flyDlBtn.style.display = 'none'; return; }

      // measure button
      flyDlBtn.style.visibility = 'hidden';
      flyDlBtn.style.display = 'block';

      const wrapRect = axisWrap.getBoundingClientRect();
      const flyRect  = ccsFly.getBoundingClientRect();
      const gap = 8;

      let left = (flyRect.right - wrapRect.left) - flyDlBtn.offsetWidth;
      let top  = (flyRect.top   - wrapRect.top)  - flyDlBtn.offsetHeight - gap;

      left = Math.max(8, left);
      top  = Math.max(8, top);

      flyDlBtn.style.left = left + 'px';
      flyDlBtn.style.top  = top  + 'px';

      flyDlBtn.style.visibility = isLocked ? 'visible' : 'hidden';
      if (!isLocked) flyDlBtn.style.display = 'none';
    }

    function showFlyMenu() {
      const btn  = flyDlBtn;
      const menu = ensureFlyMenu();
      if (!btn || !menu) return;

      menu.style.display = 'block';
      menu.style.visibility = 'hidden';

      const wrapRect = axisWrap.getBoundingClientRect();
      const btnRect  = btn.getBoundingClientRect();

      const left = (btnRect.left - wrapRect.left) - menu.offsetWidth - 8; // open to the LEFT
      const top  = (btnRect.top  - wrapRect.top) + (btn.offsetHeight - menu.offsetHeight) / 2;

      menu.style.left = Math.max(8, left) + 'px';
      menu.style.top  = Math.max(8, top)  + 'px';
      menu.style.visibility = 'visible';
    }
    function hideFlyMenu(){ if (flyMenu) flyMenu.style.display = 'none'; }

    if (flyDlBtn && !flyDlBtn._wired){
      flyDlBtn.addEventListener('click', function(e){
        e.stopPropagation();
        const isOpen = flyMenu && flyMenu.style.display === 'block';
        hideFlyMenu();
        if (!isOpen) showFlyMenu();
      });
      flyDlBtn._wired = true;
    }
    // close the mini menu on outside click / Esc
    document.addEventListener('click', (e) => {
      if (!flyMenu || flyMenu.style.display !== 'block') return;
      if (flyMenu.contains(e.target) || (flyDlBtn && flyDlBtn.contains(e.target))) return;
      hideFlyMenu();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideFlyMenu(); });

    /* ===== Lock / unlock flyout (incl. button+menu lifecycle) ===== */
    function lockFlyout(){
      if (!ccsFly) return;
      isLocked = true;
      ccsFly.classList.add('locked');
      showOverlay();
      flyAnchor = null;
      document.addEventListener('keydown', onEscClose);
      if (flyDlBtn){
        flyDlBtn.style.display = 'block';
        positionFlyDownloadBtn();
      }
    }
    function unlockFlyout(){
      isLocked = false;
      if (ccsFly) ccsFly.classList.remove('locked');
      hideOverlay();
      document.removeEventListener('keydown', onEscClose);
      hideFlyout(true);
      if (flyDlBtn) flyDlBtn.style.display = 'none';
      hideFlyMenu();
    }
    function hideFlyout(force){
      if (!ccsFly) return;
      if (isLocked && !force) return;
      ccsFly.style.display = 'none';
      flyAnchor = null;
      if (flyDlBtn) flyDlBtn.style.display = 'none';
      hideFlyMenu();
      onHide();
    }

    // grey overlay click closes again
    if (overlay && !overlay._wired){
      overlay.addEventListener('click', unlockFlyout);
      overlay._wired = true;
    }

    function hideFlyoutIfAnchor(el){ if (flyAnchor === el) hideFlyout(); }

    /* ========= Populate flyout ========= */
    function rowsFromItems(items, idFirst){
      return items.map(function(it){
        var L = it.ref || {}, R = it.target || {};
        var sim = (typeof it.similarity === 'number') ? it.similarity : '';
        var idn = (typeof it.identity   === 'number') ? it.identity   : '';
        var m0 = idFirst ? idn : sim;
        var m1 = idFirst ? sim : idn;
        return [
          m0, m1,
          iconLinkOrDash(L.gpcrdb_link),
          linkGtoPdbHtml(L.gtopdb_link, L.display_name || 'Open'),
          linkOrDash(L.uniprot_link, L.uniprot || 'Open'),
          valOrDash(L.gene),
          iconLinkOrDash(R.gpcrdb_link),
          linkGtoPdbHtml(R.gtopdb_link, R.display_name || 'Open'),
          linkOrDash(R.uniprot_link, R.uniprot || 'Open'),
          valOrDash(R.gene)
        ];
      });
    }

    function setFlyHeaders(leftLabel, rightLabel, idFirst){
      var thead = flyTable.querySelector('thead');
      if (!thead) return;
      var L = esc(leftLabel);
      var R = esc(rightLabel);
      var m0Title = idFirst ? 'ID'  : 'SIM';
      var m1Title = idFirst ? 'SIM' : 'ID';
      var superRow =
        '<tr class="ccs-super">' +
          '<th class="metric-cap">' + m0Title + '</th>' +
          '<th class="metric-cap">' + m1Title + '</th>' +
          '<th class="group-cap" colspan="4">' + L + '</th>' +
          '<th class="group-cap" colspan="4">' + R + '</th>' +
        '</tr>';
      var baseRow =
        '<tr class="metric-row">' +
          '<th class="metric-unit">(%)</th>' +
          '<th class="metric-unit">(%)</th>' +
          '<th>GPCRdb</th><th>GtoPdb</th><th>UniProt</th><th>Gene</th>' +
          '<th>GPCRdb</th><th>GtoPdb</th><th>UniProt</th><th>Gene</th>' +
        '</tr>';
      thead.innerHTML = superRow + baseRow;
    }

    // items: [{ref, target, identity, similarity}], ref being the left group's receptor.
    // o: idFirst (ID before SIM), leftLabel, rightLabel (the two groups' headers) and placeBelow
    // (where the card goes if it fits neither right nor left of the anchor).
    function openFlyout(cellEl, items, o){
      if (!ccsFly) return;

      var idFirst    = !!(o && o.idFirst);
      var leftTitle  = (o && o.leftLabel)  || '';
      var rightTitle = (o && o.rightLabel) || '';

      setFlyHeaders(leftTitle, rightTitle, idFirst);

      if (!ccsDT) initFlyDTIfPossible();

      if (ccsDT){
        ccsDT.clear().rows.add(rowsFromItems(items, idFirst));
        ccsDT.order(DEFAULT_ORDER).draw(false);
        lastFlyIdFirst = idFirst;
        colorFlyMetrics(idFirst);
      } else {
        var sorted = items.slice().sort(function(a,b){
          var a0 = idFirst ? Number(a.identity)   : Number(a.similarity);
          var b0 = idFirst ? Number(b.identity)   : Number(b.similarity);
          if ((b0||-Infinity) !== (a0||-Infinity)) return (b0||-Infinity) - (a0||-Infinity);
          var a1 = idFirst ? Number(a.similarity) : Number(a.identity);
          var b1 = idFirst ? Number(b.similarity) : Number(b.identity);
          if ((b1||-Infinity) !== (a1||-Infinity)) return (b1||-Infinity) - (a1||-Infinity);
          var la = (a && a.ref && a.ref.display_name) ? a.ref.display_name : '';
          var lb = (b && b.ref && b.ref.display_name) ? b.ref.display_name : '';
          return la.localeCompare(lb, undefined, { numeric:true, sensitivity:'base' });
        });
        var tb = flyTable.querySelector('tbody');
        tb.innerHTML = sorted.map(function(it){
          var row = rowsFromItems([it], idFirst)[0];
          return '<tr>' + row.map(function(c,i){
            var cls = (i===1 || i===5) ? ' class="divider"' : '';
            return '<td'+cls+'>' + c + '</td>';
          }).join('') + '</tr>';
        }).join('');
        lastFlyIdFirst = idFirst;
        colorFlyMetrics(idFirst);
      }

      flyAnchor = cellEl;
      ccsFly.style.display = 'block';
      positionFlyout(cellEl, !!(o && o.placeBelow));
      positionFlyDownloadBtn();
    }

    function colorFlyMetrics(idFirst){
      var ranges = getRanges();
      if (!ranges) return;
      var tb = flyTable.querySelector('tbody');
      if (!tb) return;

      var kind0 = idFirst ? 'id'  : 'sim';
      var kind1 = idFirst ? 'sim' : 'id';

      Array.prototype.forEach.call(tb.rows, function(tr){
        var c0 = tr.cells[0], c1 = tr.cells[1];
        if (!c0 || !c1) return;

        var v0 = parseFloat((c0.textContent || '').replace(/[^\d.+-]/g,''));
        var v1 = parseFloat((c1.textContent || '').replace(/[^\d.+-]/g,''));

        var bg0 = isNaN(v0) ? null : shade(v0, ranges[kind0], kind0);
        var bg1 = isNaN(v1) ? null : shade(v1, ranges[kind1], kind1);

        c0.style.background = bg0 || '';
        c1.style.background = bg1 || '';
      });
    }

    return {
      open: openFlyout,
      lock: lockFlyout,
      unlock: unlockFlyout,
      hide: hideFlyout,
      hideIfAnchor: hideFlyoutIfAnchor,
      repositionDownloadButton: positionFlyDownloadBtn,
      isLocked: function(){ return isLocked; }
    };
  }

  window.ClassSimilarityFlyout = {
    create: create,
    computeHeatRanges: computeHeatRanges,
    shade: shade
  };
})(window);
