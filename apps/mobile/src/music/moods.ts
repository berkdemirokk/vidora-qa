/**
 * Mood presets: how a pattern is arranged (what plays in the intro, how hard
 * the drop hits) and which mood and climax time an editorial cut gets.
 */
export type MoodId = "calm" | "balanced" | "energetic";
export const MOOD_IDS: readonly MoodId[] = ["calm", "balanced", "energetic"];

export type Mood = {
  /** Scale of kick, snare and clap. */
  drums: number;
  hats: number;
  /** Kick only on beats 1 and 3. */
  thinKick: boolean;
  /** Snare roll in the last two beats before the drop. */
  roll: boolean;
  riser: number;
  /** Boom and crash on the drop. */
  impact: number;
  /** Arpeggio during the drop. */
  arp: number;
  pad: number;
  /** Level of the intro against the drop (1). */
  lvlIntro: number;
  /** Intro length as a share of the time before the drop. */
  introFrac: number;
};

export const MOODS: Record<MoodId, Mood> = {
  calm: {
    drums: 0.7,
    hats: 0.6,
    thinKick: true,
    roll: false,
    riser: 0.5,
    impact: 0.6,
    arp: 0,
    pad: 1.5,
    lvlIntro: 0.5,
    introFrac: 0.35,
  },
  balanced: {
    drums: 0.9,
    hats: 1,
    thinKick: false,
    roll: true,
    riser: 0.8,
    impact: 0.8,
    arp: 0.6,
    pad: 1.15,
    lvlIntro: 0.42,
    introFrac: 0.3,
  },
  energetic: {
    drums: 1,
    hats: 1.15,
    thinKick: false,
    roll: true,
    riser: 1,
    impact: 1,
    arp: 1,
    pad: 1,
    lvlIntro: 0.38,
    introFrac: 0.25,
  },
};

/** Mood a pattern had before moods existed (musicFile without options). */
export const PATTERN_MOOD = {
  pulse: "energetic",
  house: "energetic",
  pop: "balanced",
  chill: "calm",
} as const;

/** Per-cut mood; unknown cuts fall back to bpm (slow = calm). */
const CUT_MOOD: Record<string, MoodId> = {
  "sakin-luks": "calm",
  karusel: "calm",
  doruk: "energetic",
  ritim: "energetic",
  kutu: "energetic",
  pop: "energetic",
  signature: "balanced",
  detay: "balanced",
  lookbook: "balanced",
  kanit: "balanced",
  renk: "energetic",
  neden: "balanced",
  fiyat: "balanced",
  stok: "energetic",
  kargo: "calm",
  yorum: "calm",
  kaydirma: "calm",
  vitrin: "balanced",
};

export function moodForCut(id: string, bpm: number): MoodId {
  return (
    CUT_MOOD[id] ?? (bpm <= 96 ? "calm" : bpm >= 120 ? "energetic" : "balanced")
  );
}

type CutLike = {
  id: string;
  bpm: number;
  shots: { start: number; end: number; transition?: { kind: string } }[];
};

/**
 * Climax time of a cut: its last flash that is not in the closing 15%, else
 * 62% of the length.
 */
export function climaxFromShots(shots: CutLike["shots"]): number {
  const total = shots[shots.length - 1].end;
  let at = 0.62 * total;
  for (const s of shots)
    if (s.transition?.kind === "flash" && s.start <= 0.85 * total) at = s.start;
  return at;
}

/** `musicFile(pattern, bpm, seconds, musicOptionsForCut(cut))`. */
export function musicOptionsForCut(cut: CutLike): {
  mood: MoodId;
  climax: number;
} {
  return {
    mood: moodForCut(cut.id, cut.bpm),
    climax: climaxFromShots(cut.shots),
  };
}
