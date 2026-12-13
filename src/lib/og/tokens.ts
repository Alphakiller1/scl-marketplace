/** Dark-frame palette for Open Graph cards (matches scl-ink-950 theme). */
export const OG = {
  bg: "#07090F",
  card: "#121A28",
  line: "#243045",
  text: "#EDF1F7",
  muted: "#7E8AA0",
  mutedData: "#AAB6C9",
  blue: "#105FD9",
  blueInk: "#F1F9FF",
  win: "#2FBF7B",
  loss: "#E5484D",
  /* Loss red on its own 20%-tint cell measures 3.67:1 - below AA, and well
     under the 5.21:1 the win pairing gets, so losing days read fainter than
     winning ones. This lighter red restores the balance at 5.31:1. */
  lossOnTint: "#F4777A",
  /* Brand identity. Pink is conviction, blue is chrome, and the pink->blue
     ramp is the wordmark/trophy gradient - the only gradient the design
     contract allows. Values track the dark theme in globals.css. */
  pink: "#BA008E",
  pinkText: "#FF74C8",
  pinkInk: "#FFF3FC",
  ink900: "#0C111B",
  ink700: "#1B2536",
  push: "#8B97AB",
} as const;

export type CapperOgPayload = {
  handle: string;
  verified: boolean;
  record: { w: number; l: number; p: number };
  units: number;
  roi: number;
  topSport: string;
  settledPicks: number;
  performanceTrend: number[];
  /**
   * Scope the figures describe, e.g. "Last 30 Days". Absent on the default
   * all-time card, which needs no qualifier.
   */
  periodLabel?: string;
};

/** Opaque calendar surfaces keep the neon art out of the figures. */
export const RECAP_CALENDAR = {
  backdrop: "#060B18",
  outline: "#34425C",
  emptyCell: "#080E1B",
  winCell: "#0B3023",
  lossCell: "#391822",
  pushCell: "#17263D",
} as const;
