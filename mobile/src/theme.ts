export const c = {
  ivory: "#faf7f2", paper: "#ffffff", ink: "#1b1816", stone: "#6f6760", line: "#e4ddd3",
  sand: "#efe8dd", clay: "#9a5b45", sage: "#5d6b5a", danger: "#a23b2c",
  /** Home / discovery accents: deep forest green (primary brand) and muted gold. */
  forest: "#2f4a3a", forestSoft: "#e3e9e1", gold: "#b39a5f",
};
export const serif = "Georgia"; // system serif on iOS/Android fallback; swap for a loaded font later
export const TONES: [string, string][] = [["#d9c4b0", "#a98c77"], ["#e6d5c6", "#b9957d"], ["#cfd3c4", "#8e9a86"], ["#dccfc8", "#9d8279"], ["#e9ddd0", "#c3a58c"], ["#d4cbc2", "#8b7d72"]];

/** AI Studio palette: soft blush / ivory / rose, used only by the studio screens. */
export const s = {
  blush: "#f6e6e2", blushDeep: "#ecd0ca", cream: "#fdf9f4", rose: "#b8667a", roseDeep: "#8f4659", roseSoft: "#f3d9de",
  ink: "#2a1f22", muted: "#7d6a6d", line: "#ead9d4", card: "#ffffff",
};
/** Swatches for the colour picker (labels are what the prompt receives). */
export const SWATCHES: { name: string; hex: string }[] = [
  { name: "nude pink", hex: "#e8c4b8" }, { name: "milky white", hex: "#f5efe6" }, { name: "rose", hex: "#d98c9b" }, { name: "red", hex: "#b3262e" },
  { name: "burgundy", hex: "#6e1f33" }, { name: "lilac", hex: "#c5b0dc" }, { name: "baby blue", hex: "#b7d3ec" }, { name: "sage green", hex: "#a5b49b" },
  { name: "gold", hex: "#d4b05a" }, { name: "silver chrome", hex: "#c4c7cc" }, { name: "black", hex: "#1b1816" }, { name: "champagne", hex: "#ead7b7" },
];

/** UNIFAI palette (cream / warm white / charcoal / muted olive), used by the UNIFAI screens. */
export const u = {
  cream: "#f6f1e7", card: "#fdfbf7", charcoal: "#26241f", muted: "#77716a", olive: "#6b7552", oliveDark: "#565f41", oliveSoft: "#e9ecdf", edge: "#e3dccd", danger: "#a23b2c",
};
