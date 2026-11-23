import { File, Paths } from "expo-file-system";
import { renderLoop, type MusicOptions, type PatternId } from "./synth.ts";
import { encodeWav } from "./wav.ts";

export {
  renderLoop,
  PATTERN_IDS,
  TARGET_LUFS,
  planSections,
  type PatternId,
  type MusicOptions,
} from "./synth.ts";
export { encodeWav } from "./wav.ts";
export {
  MOODS,
  MOOD_IDS,
  moodForCut,
  climaxFromShots,
  musicOptionsForCut,
  type MoodId,
} from "./moods.ts";
export { integratedLufs } from "./loudness.ts";

/** Bump when the synthesis changes so stale cached loops are not reused. */
const MUSIC_VERSION = 2;
const SAMPLE_RATE = 44100;

/**
 * Render a track once and keep it in the cache folder; returns the file uri.
 * The name carries pattern, bpm, seconds, mood, climax and version. Without
 * `options` the mood follows the pattern and the drop lands at 62%.
 */
export async function musicFile(
  pattern: PatternId,
  bpm: number,
  seconds: number,
  options: MusicOptions = {},
): Promise<string> {
  const tag = `${options.mood ?? "auto"}-${Math.round((options.climax ?? -1) * 100)}`;
  const name = `vidora-music-v${MUSIC_VERSION}-${pattern}-${Math.round(bpm * 100)}-${Math.round(seconds * 1000)}-${tag}.wav`;
  const file = new File(Paths.cache, name);
  if (file.exists && file.size > 44) return file.uri;
  const wav = encodeWav(
    renderLoop(pattern, bpm, seconds, SAMPLE_RATE, options),
    SAMPLE_RATE,
  );
  if (file.exists) file.delete();
  file.create();
  file.write(wav);
  return file.uri;
}
