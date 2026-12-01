// Shared helpers used by more than one classification visualization (wheel/tree/matrix/cluster).
// Keep this file small: only things proven identical (or safely unifiable) across pages belong
// here — anything with real per-visualization behavior stays in its own file.
(function (window) {
  "use strict";

  // Normalize a value to a trimmed string, treating missing/NaN-ish values as "".
  function normKey(v) {
    if (v === undefined || v === null) return "";
    const s = String(v).trim();
    if (!s || s.toLowerCase() === "nan") return "";
    return s;
  }

  // FNV-1a 32-bit hash, used to deterministically pick a fallback color for a key.
  function fnv1a32(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h >>> 0;
  }

  function stableColorForKey(key, palette) {
    const k = normKey(key);
    if (!k) return "#cccccc";
    const idx = fnv1a32(k.toLowerCase()) % palette.length;
    return palette[idx];
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Class-symbol -> color. Defined once in common/class_colors.py, exposed by home/base.html.
  const CLASS_COLORS = window.GPCR_CLASS_COLORS || {};

  // Modality colors, defined once in common/modality_colors.py and exposed by home/base.html:
  // CHEMOTYPE_COLORS = modality (low level), the DB chemotype; MODALITY_COLORS = modality (high
  // level), the DB modality (the four MODALITY_GROUP_LABELS in classification/views.py). Never
  // re-add a copy here; unknown terms fall back to CHEMOTYPE_FALLBACK_PALETTE.
  const CHEMOTYPE_COLORS = window.GPCR_MODALITY_LOW_COLORS || {};
  const MODALITY_COLORS = window.GPCR_MODALITY_HIGH_COLORS || {};

  const CHEMOTYPE_FALLBACK_PALETTE = [
    "#a6cee3", "#1f78b4", "#b2df8a", "#33a02c", "#fb9a99", "#e31a1c",
    "#fdbf6f", "#ff7f00", "#cab2d6", "#6a3d9a", "#ffff99", "#b15928",
    "#66c2a5", "#fc8d62",
  ];

  function getChemotypeColor(chemotype) {
    const k = normKey(chemotype);
    if (!k) return "#cccccc";
    if (CHEMOTYPE_COLORS[k]) return CHEMOTYPE_COLORS[k];
    return stableColorForKey(k, CHEMOTYPE_FALLBACK_PALETTE);
  }

  window.ClassificationCore = {
    normKey,
    fnv1a32,
    stableColorForKey,
    escapeHtml,
    CLASS_COLORS,
    CHEMOTYPE_COLORS,
    MODALITY_COLORS,
    CHEMOTYPE_FALLBACK_PALETTE,
    getChemotypeColor,
  };
})(window);
