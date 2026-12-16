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
  useWindowDimensions,
} from "react-native";
import { photoStripHeight } from "./photo-strip";
import { moodWords } from "../cut-ux";
import type { CutMaterial } from "../gallery-posters";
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
  Type,
  tap,
  useT,
} from "../ui";

// Cut tiles are at most 96 x 170 pt: big enough to read the motion. They shrink (never
// under MIN_THUMB) so the cuts and the shots row fit the sheet's height without a row
// cut through by the render button (QA run 46). The AI shot thumbnails use SHOT.
const THUMB = 96;
const MIN_THUMB = 48;
const SHOT = 28;
/** Height of the shots row: a SHOT thumbnail, or the 44 pt shots button. */
const SHOTS_ROW = Math.round((SHOT * 16) / 9);
/** Under this width the tile's second line is the length only (the mood word no longer fits). */
const MOOD_FROM = 72;

/** One cut: its poster (the loop while selected), name, length and mood. */
function CutTile({
  cut,
  width,
  own,
  selected,
  disabled,
  onPress,
}: {
  cut: EditorialCut;
  /** The picture's width (9:16). */
  width: number;
  /** The seller's material: the tile shows this cut on their own photos. */
  own?: CutMaterial | null;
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
        { width: width + Space.s },
        pressed && Press.media,
        disabled && { opacity: 0.4 },
      ]}
    >
      <View
        style={[styles.thumb, { width, height: Math.round((width * 16) / 9) }]}
      >
        <CutPicture cut={cut} playing={selected} own={own} />
        {selected && <View style={styles.ring} />}
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        maxFontSizeMultiplier={MaxScale.chrome}
        style={[styles.cutName, selected && styles.cutNameOn]}
      >
        {name}
      </Text>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MaxScale.chrome}
        style={[styles.cutClock, selected && styles.cutNameOn]}
      >
        {clockLabel(cutDuration(cut)) +
          (width >= MOOD_FROM ? " · " + t(mood.tr, mood.en) : "")}
      </Text>
    </Pressable>
  );
}

/**
 * What the cut lacks and what is drawn instead (cutShortfall), as one sentence: the signature cut,
 * or, with one or two pictures (`plain`), the cut's own one-photo film.
 */
export function cutShortNote(
  t: (tr: string, en: string) => string,
  short: { need: "images" | "shots"; count: number; plain?: boolean },
): string {
  const sig = t(SIGNATURE.tr, SIGNATURE.en),
    sigEn = SIGNATURE.en;
  if (short.plain)
    return short.need === "images"
      ? t(
          `Bu kurgu için en az ${short.count} farklı fotoğraf gerekiyor; şimdilik tek fotoğraflı hali kullanılıyor.`,
          `This cut needs at least ${short.count} different photos; its one-photo version is used for now.`,
        )
      : t(
          `Bu kurgu için en az ${short.count} çekim gerekiyor; şimdilik tek fotoğraflı hali kullanılıyor.`,
          `This cut needs at least ${short.count} shots; its one-photo version is used for now.`,
        );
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
  photoStrip,
  shots,
  cut,
  onCut,
  onReshoot,
  reshootBadge,
  disabled,
  short,
  shortPlain,
  hint,
  own,
}: {
  /** One line about the cut in use, under the tiles (neden: it wants three key points). */
  hint?: string;
  /** The seller's photos and texts: the cut tiles are drawn from them, never from a sample product. */
  own?: CutMaterial | null;
  photoStrip: React.ReactNode;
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
  /** With one or two pictures the cut's own one-photo film is drawn instead (LOOK V2), and the note says that. */
  shortPlain?: boolean;
}) {
  const t = useT();
  const space = usePanelSpace(),
    { fontScale } = useWindowDimensions();
  const labels = [
    t("Mekân", "Setting"),
    t("El", "Hand"),
    t("Yakın", "Close-up"),
  ];
  const made = shots.some(Boolean);
  // The tiles shrink so the cuts and the shots row fit the panel (as VariantChoicePanel does):
  // top padding, the tile's two caption lines, then the heading and the shots row.
  const scale = Math.min(fontScale, MaxScale.chrome),
    captions = (16 + 14) * scale + 2 * Space.xs,
    shotsRoom =
      made || onReshoot
        ? Space.s + (made ? 14 * scale + Space.xs : 0) + Math.max(SHOTS_ROW, 44)
        : 0,
    room =
      space === undefined
        ? undefined
        : space - Space.s - captions - shotsRoom - photoStripHeight(false) - Space.s,
    thumb =
      room === undefined
        ? THUMB
        : Math.max(MIN_THUMB, Math.min(THUMB, Math.floor((room * 9) / 16)));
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
            width={thumb}
            own={own}
            selected={c.id === cut}
            disabled={disabled}
            onPress={() => {
              if (c.id !== cut) tap("select");
              onCut(c.id);
            }}
          />
        ))}
      </ScrollView>
      {photoStrip}
      {short && (
        <Text
          testID="editorial-cut-short"
          maxFontSizeMultiplier={1.3}
          style={styles.note}
        >
          {cutShortNote(t, { ...short, plain: shortPlain })}
        </Text>
      )}
      {!short && !!hint && (
        <Text
          testID="editorial-cut-hint"
          maxFontSizeMultiplier={1.3}
          style={styles.note}
        >
          {hint}
        </Text>
      )}
      {/* Only the shots that exist: no empty boxes before the first shoot or for a slot the photo fills.
          The shots button sits in the same row, so it is on screen without scrolling. */}
      {made && (
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={MaxScale.chrome}
          style={styles.heading}
        >
          {t("Yapay zekâ çekimleri", "AI shots")}
        </Text>
      )}
      {(made || onReshoot) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.cutsBleed}
          contentContainerStyle={styles.row}
        >
          {made && (
            <View testID="editorial-shots" style={styles.shots}>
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
          {onReshoot && (
            <Button
              plain={made}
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
        </ScrollView>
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
  cut: { gap: Space.xs, alignItems: "center" },
  heading: { ...Type.label },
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
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.l,
    minHeight: Math.max(SHOTS_ROW, 44),
    paddingHorizontal: Space.gutter,
  },
  shots: { flexDirection: "row", alignItems: "center", gap: Space.m },
  // The label beside its thumbnail: the row stays one thumbnail high.
  shot: { flexDirection: "row", alignItems: "center", gap: Space.xs },
  shotThumb: {
    width: SHOT,
    height: SHOTS_ROW,
    borderRadius: Radius.s,
    overflow: "hidden",
    backgroundColor: Theme.raised,
  },
  thumb: {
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
