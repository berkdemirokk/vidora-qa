/**
 * A cut's picture that moves: the poster, and while `playing` a muted loop of
 * frames drawn once on the phone from the bundled sample (cutLoopFrames) and
 * cached. Only a few loops run at once (play places), none under Reduce
 * Motion, and a loop that cannot be drawn leaves the poster.
 */
import { useContext, useEffect, useRef, useState } from "react";
import { Image, StyleSheet } from "react-native";
import { LOOP_FPS, createSlots, loopFrame } from "../cut-ux";
import { cutLoopFrames, useEditorialPoster } from "../gallery-posters";
import type { EditorialCut } from "../recipes/editorial";
import { Language } from "../ui";
import { useReduceMotion } from "./controls";

/** Three loops at most animate together (the gallery asks for two). */
const slots = createSlots(3);
let instances = 0;

/** The frame URI to show while the loop plays; null when it is not playing. */
export function useCutLoop(cut: EditorialCut, playing: boolean): string | null {
  // The loop is drawn in the app language, like its poster.
  const { lang } = useContext(Language);
  const reduce = useReduceMotion();
  const [frame, setFrame] = useState<string | null>(null);
  const id = useRef("loop-" + ++instances).current;
  useEffect(() => {
    if (!playing || reduce || !slots.claim(id)) {
      setFrame(null);
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    void cutLoopFrames(cut, lang).then((frames) => {
      if (!live || !frames || frames.length === 0) return;
      const start = Date.now();
      const show = () =>
        setFrame(frames[loopFrame(Date.now() - start, frames.length)] ?? null);
      show();
      timer = setInterval(show, 1000 / LOOP_FPS);
    });
    return () => {
      live = false;
      if (timer) clearInterval(timer);
      slots.release(id);
      setFrame(null);
    };
    // cut and lang are fixed per tile.
  }, [playing, reduce, cut.id, lang]);
  return frame;
}

/** Fills its parent: the poster (drawn when `draw`), replaced by the loop while `playing`. */
export function CutPicture({
  cut,
  draw = true,
  playing = false,
}: {
  cut: EditorialCut;
  draw?: boolean;
  playing?: boolean;
}) {
  const poster = useEditorialPoster(cut, draw);
  const frame = useCutLoop(cut, playing);
  const uri = frame ?? poster;
  return uri ? (
    <Image
      accessible={false}
      accessibilityIgnoresInvertColors
      source={{ uri }}
      resizeMode="cover"
      style={StyleSheet.absoluteFill}
    />
  ) : null;
}
