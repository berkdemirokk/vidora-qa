/**
 * The editor's Şablon panel in editorial mode: the cuts (switching one keeps
 * the photos, shots and texts), the three AI shots (context, hand, macro) the
 * video uses, a line on what the video is made from, and "Yeniden çek" (new
 * shots from the cloud; each one counts against today's allowance). Without
 * the cloud there is no button.
 */
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { moodWords } from "../cut-ux";
import { CutPicture } from "./cut-loop";
import {
  availableCuts,
  cutDuration,
  SIGNATURE,
  type EditorialCut,
} from "../recipes/editorial";
import { usePanelSpace } from "./controls";
import { clockLabel } from "./flipbook";
import {
  Button,
  Face,
  MaxScale,
  Press,
  Radius,
  Space,
  Theme,
  tap,
  useT,
} from "../ui";

// Cut tiles are 96 x 170 pt (was 64 x 114): big enough to read the motion;
// the selected one plays its short loop. The AI shot thumbnails below use SHOT.
const THUMB = 96;
const SHOT = 56;

/** One cut: its poster (the loop while selected), name, length and mood. */
function CutTile({
  cut,
  selected,
  disabled,
  onPress,
}: {
  cut: EditorialCut;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const name = t(cut.tr, cut.en),
    mood = moodWords(cut.id, cut.bpm);
  return (
    <Pressable
      testID={"editorial-cut-" + cut.id}
      accessibilityRole="radio"
      accessibilityLabel={
        name +
        ", " +
        clockLabel(cutDuration(cut)) +
        ", " +
        t(mood.tr, mood.en) +
        ", " +
        t(cut.about.tr, cut.about.en)
      }
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cut,
        pressed && Press.media,
        disabled && { opacity: 0.4 },
      ]}
    >
      <View style={styles.thumb}>
        <CutPicture cut={cut} playing={selected} />
        {selected && <View style={styles.ring} />}
      </View>
      <Text
        numberOfLines={2}
        maxFontSizeMultiplier={MaxScale.chrome}
        style={[styles.cutName, selected && styles.cutNameOn]}
      >
        {name}
      </Text>
      <Text
        maxFontSizeMultiplier={MaxScale.chrome}
        style={[styles.cutClock, selected && styles.cutNameOn]}
      >
        {clockLabel(cutDuration(cut)) + " · " + t(mood.tr, mood.en)}
      </Text>
    </Pressable>
  );
}

/** What the cut lacks and which cut is drawn instead (cutShortfall), as one sentence. */
export function cutShortNote(
  t: (tr: string, en: string) => string,
  short: { need: "images" | "shots"; count: number },
): string {
  const sig = t(SIGNATURE.tr, SIGNATURE.en),
    sigEn = SIGNATURE.en;
  return short.need === "images"
    ? t(
        `Bu kurgu için en az ${short.count} farklı fotoğraf gerekiyor; şimdilik "${sig}" kurgusu kullanılıyor.`,
        `This cut needs at least ${short.count} different photos; the "${sigEn}" cut is used for now.`,
      )
    : t(
        `Bu kurgu için en az ${short.count} çekim gerekiyor; şimdilik "${sig}" kurgusu kullanılıyor.`,
        `This cut needs at least ${short.count} shots; the "${sigEn}" cut is used for now.`,
      );
}

export function EditorialPanel({
  shots,
  cut,
  onCut,
  onReshoot,
  reshootBadge,
  disabled,
  short,
}: {
  shots: readonly (string | null)[];
  /** The cut in use (an EDITORIAL_CUTS id) and the switch to another. */
  cut: string;
  onCut: (id: string) => void;
  /** Asks the cloud again; undefined hides the button (no cloud). */
  onReshoot?: () => void;
  /** "PRO" on the shots button for a seller without Pro (the tap opens the paywall). */
  reshootBadge?: string;
  disabled: boolean;
  /** What the cut in use lacks (cutShortfall): the signature cut is drawn instead, and the panel says so. */
  short?: { need: "images" | "shots"; count: number } | null;
}) {
  const t = useT();
  const space = usePanelSpace();
  const labels = [
    t("Mekân", "Setting"),
    t("El", "Hand"),
    t("Yakın", "Close-up"),
  ];
  const made = shots.some(Boolean);
  return (
    // Scrolls inside the sheet's height budget, so the taller tiles never take the preview's room.
    <ScrollView
      testID="editorial-panel"
      style={space === undefined ? undefined : { maxHeight: space }}
      contentContainerStyle={styles.panel}
    >
      <ScrollView
        testID="editorial-cuts"
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.cutsBleed}
        contentContainerStyle={styles.cuts}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("Kurgu", "Cut")}
      >
        {availableCuts().map((c) => (
          <CutTile
            key={c.id}
            cut={c}
            selected={c.id === cut}
            disabled={disabled}
            onPress={() => {
              if (c.id !== cut) tap("select");
              onCut(c.id);
            }}
          />
        ))}
      </ScrollView>
      {short && (
        <Text
          testID="editorial-cut-short"
          maxFontSizeMultiplier={1.3}
          style={styles.note}
        >
          {cutShortNote(t, short)}
        </Text>
      )}
      {/* Only the shots that exist: no empty boxes before the first shoot or for a slot the photo fills. */}
      {made && (
        <View testID="editorial-shots" style={styles.row}>
          {labels.map((label, i) => {
            const uri = shots[i];
            if (!uri) return null;
            return (
              <View key={label} style={styles.shot}>
                <View style={styles.shotThumb}>
                  <Image
                    accessible={false}
                    accessibilityIgnoresInvertColors
                    source={{ uri }}
                    resizeMode="cover"
                    style={StyleSheet.absoluteFill}
                  />
                </View>
                <Text maxFontSizeMultiplier={1.3} style={styles.label}>
                  {label}
                </Text>
              </View>
            );
          })}
        </View>
      )}
      <Text maxFontSizeMultiplier={1.3} style={styles.note}>
        {made
          ? t(
              "Yapay zekâ çekimleri senin fotoğraflarınla birlikte kullanılır.",
              "The AI shots are used together with your photos.",
            )
          : t(
              "Bu video senin fotoğraflarınla hazırlanıyor.",
              "This video is made from your photos.",
            )}
      </Text>
      {onReshoot && (
        <Button
          testID="editorial-reshoot"
          icon="camera"
          label={
            made
              ? t("Yeniden çek", "Shoot again")
              : t("Yapay zekâ çekimi ekle", "Add AI shots")
          }
          badge={reshootBadge}
          disabled={disabled}
          onPress={onReshoot}
        />
      )}
      {onReshoot && (
        <Text maxFontSizeMultiplier={1.3} style={styles.note}>
          {t(
            "Her çekim günlük yapay zekâ hakkından düşer.",
            "Each shot counts against today's AI allowance.",
          )}
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: Space.s,
    paddingHorizontal: Space.gutter,
    paddingTop: Space.s,
    paddingBottom: Space.l,
  },
  // The row runs to the screen edges so the next tile peeks in: 10 cuts never
  // fit, and a row that ends flush at the gutter hides that it scrolls.
  cutsBleed: { marginHorizontal: -Space.gutter },
  cuts: { gap: Space.s, paddingHorizontal: Space.gutter },
  cut: { width: THUMB + Space.s, gap: Space.xs, alignItems: "center" },
  ring: {
    ...StyleSheet.absoluteFill,
    borderRadius: Radius.s,
    borderWidth: 2,
    borderColor: Theme.text,
  },
  cutName: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 16,
    color: Theme.muted,
    textAlign: "center",
  },
  cutClock: {
    fontFamily: Face.medium,
    fontWeight: "500",
    fontSize: 12,
    lineHeight: 14,
    color: Theme.muted,
    fontVariant: ["tabular-nums"],
  },
  cutNameOn: { color: Theme.text, fontWeight: "800" },
  row: { flexDirection: "row", gap: Space.m },
  shot: { alignItems: "center", gap: Space.xs },
  shotThumb: {
    width: SHOT,
    height: Math.round((SHOT * 16) / 9),
    borderRadius: Radius.s,
    overflow: "hidden",
    backgroundColor: Theme.raised,
  },
  thumb: {
    width: THUMB,
    height: Math.round((THUMB * 16) / 9),
    borderRadius: Radius.s,
    overflow: "hidden",
    backgroundColor: Theme.raised,
  },
  label: {
    fontFamily: Face.medium,
    fontWeight: "500",
    fontSize: 13,
    lineHeight: 16,
    color: Theme.muted,
  },
  note: { fontSize: 13, lineHeight: 18, color: Theme.muted },
});
