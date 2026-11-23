/**
 * Two sheets for the editorial cuts (WP7): the preview a gallery card opens
 * ("Bu kurguyu kullan" starts the photo pick) and "Senin için 3 kurgu", the
 * chooser shown after the photos are picked from "Fotoğraf seç". Both play
 * the cut's own short loop (no AI); the chooser tiles play side by side.
 */
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CHOOSER_CUTS, moodWords } from "../cut-ux";
import {
  SIGNATURE,
  cutById,
  cutDuration,
  cutMinPhotos,
  type EditorialCut,
} from "../recipes/editorial";
import {
  Button,
  Face,
  Icon,
  MaxScale,
  Press,
  Radius,
  Space,
  Theme,
  spokenDuration,
  useT,
} from "../ui";
import { CutPicture } from "./cut-loop";
import { clockLabel } from "./flipbook";

/** The test-id ending of a cut: the signature cut keeps the card's first ids. */
export const cutSuffix = (cut: EditorialCut) =>
  cut.id === SIGNATURE.id ? "" : "-" + cut.id;

function Head({
  title,
  closeId,
  onClose,
}: {
  title: string;
  closeId: string;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <View style={styles.head}>
      <Text
        accessibilityRole="header"
        style={styles.title}
        maxFontSizeMultiplier={MaxScale.chrome}
      >
        {title}
      </Text>
      <Pressable
        testID={closeId}
        accessibilityRole="button"
        accessibilityLabel={t("Kapat", "Close")}
        onPress={onClose}
        style={styles.close}
      >
        <Icon name="xmark" size={15} color={Theme.muted} />
      </Pressable>
    </View>
  );
}

/** The preview of one cut: its loop, name, mood, length, and the two ways on. */
export function CutSheet({
  cut,
  onClose,
  onUse,
  onSample,
}: {
  /** The cut shown; null keeps the sheet closed. */
  cut: EditorialCut | null;
  onClose: () => void;
  onUse: (cut: string) => void;
  onSample: (cut: string) => void;
}) {
  const t = useT(),
    insets = useSafeAreaInsets(),
    { height } = useWindowDimensions();
  // Keep the last cut while the sheet slides out.
  const shown = cut ?? SIGNATURE;
  const seconds = cutDuration(shown);
  // The cut's own minimum (a carousel or grid 3, a split 2): never "1-8" for a cut one photo cannot make.
  const min = cutMinPhotos(shown);
  const name = t(shown.tr, shown.en),
    mood = moodWords(shown.id, shown.bpm),
    detail =
      t(`${min}-8 fotoğraf`, `${min}-8 photos`) +
      " · " +
      clockLabel(seconds) +
      " · " +
      t(mood.tr, mood.en);
  const pictureHeight = Math.min(Math.round(height * 0.42), 420);
  return (
    <Modal
      visible={cut !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        testID="cut-sheet"
        style={[styles.root, { paddingBottom: Math.max(insets.bottom, Space.l) }]}
      >
        <Head title={name} closeId="cut-sheet-close" onClose={onClose} />
        <ScrollView contentContainerStyle={styles.body}>
          <View
            accessible
            accessibilityLabel={[
              name,
              spokenDuration(t, seconds),
              t(mood.tr, mood.en),
            ].join(", ")}
            style={[
              styles.picture,
              { height: pictureHeight, width: Math.round((pictureHeight * 9) / 16) },
            ]}
          >
            <CutPicture cut={shown} playing={cut !== null} />
          </View>
          <Text style={styles.detail} maxFontSizeMultiplier={MaxScale.chrome}>
            {detail}
          </Text>
          <Text style={styles.about} maxFontSizeMultiplier={MaxScale.chrome}>
            {t(shown.about.tr, shown.about.en)}
          </Text>
          {shown.inset && (
            // The photo card alternates two AI shots; without them the signature cut is drawn.
            <Text testID="cut-sheet-needs-shots" style={styles.about} maxFontSizeMultiplier={MaxScale.chrome}>
              {t("Yapay zekâ çekimi gerekir.", "Needs AI shots.")}
            </Text>
          )}
          <View style={styles.buttons}>
            <Button
              primary
              testID="cut-sheet-use"
              label={t("Bu kurguyu kullan", "Use this cut")}
              onPress={() => onUse(shown.id)}
            />
            <Button
              plain
              testID={"gallery-sample-editorial" + cutSuffix(shown)}
              label={t("Örnekle dene", "Try a sample")}
              accessibilityLabel={t("Örnekle dene", "Try a sample") + ": " + name}
              onPress={() => onSample(shown.id)}
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

/** "Senin için 3 kurgu": three cuts side by side after the photos are picked. */
export function CutChooser({
  visible,
  count,
  onChoose,
  onClose,
}: {
  visible: boolean;
  /** How many photos were picked (shown in the note). */
  count: number;
  onChoose: (cut: string) => void;
  onClose: () => void;
}) {
  const t = useT(),
    insets = useSafeAreaInsets(),
    { width } = useWindowDimensions();
  const gap = Space.s;
  const tile = Math.floor((width - 2 * Space.gutter - 2 * gap) / 3);
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        testID="chooser"
        style={[styles.root, { paddingBottom: Math.max(insets.bottom, Space.l) }]}
      >
        <Head
          title={t("Senin için 3 kurgu", "3 cuts for you")}
          closeId="chooser-close"
          onClose={onClose}
        />
        <Text style={styles.note} maxFontSizeMultiplier={MaxScale.chrome}>
          {t(
            `${count} fotoğraf seçtin. Bir kurgu seç, sonra değiştirebilirsin.`,
            `Photos picked: ${count}. Pick a cut; you can change it later.`,
          )}
        </Text>
        <View style={[styles.tiles, { gap }]}>
          {CHOOSER_CUTS.map((id) => {
            const cut = cutById(id);
            const name = t(cut.tr, cut.en),
              mood = moodWords(cut.id, cut.bpm),
              seconds = cutDuration(cut);
            return (
              <Pressable
                key={id}
                testID={"chooser-" + id}
                accessibilityRole="button"
                accessibilityLabel={[
                  name,
                  t(mood.tr, mood.en),
                  spokenDuration(t, seconds),
                ].join(", ")}
                onPress={() => onChoose(id)}
                style={({ pressed }) => [
                  { width: tile, gap: Space.xs },
                  pressed && Press.media,
                ]}
              >
                <View
                  style={[
                    styles.tilePicture,
                    { width: tile, height: Math.round((tile * 16) / 9) },
                  ]}
                >
                  <CutPicture cut={cut} playing={visible} />
                </View>
                <Text
                  numberOfLines={2}
                  maxFontSizeMultiplier={MaxScale.chrome}
                  style={styles.tileName}
                >
                  {name}
                </Text>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={MaxScale.chrome}
                  style={styles.tileDetail}
                >
                  {clockLabel(seconds) + " · " + t(mood.tr, mood.en)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Theme.bg, paddingTop: Space.l, gap: Space.m },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Space.gutter,
  },
  title: {
    flexShrink: 1,
    fontFamily: Face.extra,
    fontSize: 20,
    fontWeight: "800",
    color: Theme.text,
  },
  close: {
    width: 44,
    height: 44,
    margin: -Space.s,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { alignItems: "center", gap: Space.m, paddingHorizontal: Space.gutter },
  picture: { borderRadius: Radius.m, overflow: "hidden", backgroundColor: Theme.surface },
  detail: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 15,
    lineHeight: 20,
    color: Theme.text,
    fontVariant: ["tabular-nums"],
  },
  about: { fontSize: 14, lineHeight: 20, color: Theme.muted, textAlign: "center" },
  buttons: { alignSelf: "stretch", gap: Space.s },
  note: {
    fontSize: 13,
    lineHeight: 18,
    color: Theme.muted,
    paddingHorizontal: Space.gutter,
  },
  tiles: { flexDirection: "row", paddingHorizontal: Space.gutter },
  tilePicture: { borderRadius: Radius.m, overflow: "hidden", backgroundColor: Theme.surface },
  tileName: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 14,
    lineHeight: 18,
    color: Theme.text,
  },
  tileDetail: {
    fontFamily: Face.medium,
    fontWeight: "500",
    fontSize: 12,
    lineHeight: 16,
    color: Theme.muted,
    fontVariant: ["tabular-nums"],
  },
});
