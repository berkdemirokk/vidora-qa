import { useReduceMotion } from "./controls";
/**
 * Three sheets of Home: the preview a gallery card opens (an Editoryal cut:
 * "Bu kurguyu kullan" starts the photo pick; a recipe look: "Bu şablonu
 * kullan"), and "Kurgunu seç", the chooser shown after the photos are
 * picked from "Fotoğraf seç". The cut preview plays the cut's own short loop
 * (no AI); the chooser draws each page of three cuts from the seller's own photos.
 *
 * Layout (QA run 46: content in the top half, white below, the button
 * mid-screen): the picture takes the free height, the actions are pinned to
 * the bottom safe area.
 */
import { useState, type ReactNode } from "react";
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chooserCuts, chooserPageLayout, cutLabels, moodWords } from "../cut-ux";
import type { GalleryCard } from "../gallery";
import {
  materialKey,
  useGalleryPoster,
  type CutMaterial,
} from "../gallery-posters";
import {
  SIGNATURE,
  cutDuration,
  cutMinPhotos,
  type EditorialCut,
} from "../recipes/editorial";
import type { SampleProduct } from "../sample-products";
import {
  Button,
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

/** The height of a flexible box, measured; 0 before the first layout. */
function useMeasuredHeight(): [number, (e: { nativeEvent: { layout: { height: number } } }) => void] {
  const [height, setHeight] = useState(0);
  return [height, (e) => setHeight(Math.round(e.nativeEvent.layout.height))];
}

/**
 * A preview sheet: head, a 9:16 picture that takes the free height, the lines
 * under it, and the actions pinned to the bottom safe area.
 */
function PreviewSheet({
  visible,
  testID,
  title,
  closeId,
  onClose,
  pictureLabel,
  picture,
  lines,
  actions,
}: {
  visible: boolean;
  testID: string;
  title: string;
  closeId: string;
  onClose: () => void;
  /** What VoiceOver says for the picture. */
  pictureLabel: string;
  picture: ReactNode;
  lines: ReactNode;
  actions: ReactNode;
}) {
  const insets = useSafeAreaInsets(),
    { width } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [room, onRoom] = useMeasuredHeight();
  // As tall as the free room, as wide as the sheet allows.
  const pictureHeight = Math.max(
    0,
    Math.min(room, Math.floor(((width - 2 * Space.gutter) * 16) / 9)),
  );
  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        testID={testID}
        style={[styles.root, { paddingBottom: Math.max(insets.bottom, Space.l) }]}
      >
        <Head title={title} closeId={closeId} onClose={onClose} />
        <View style={styles.stage} onLayout={onRoom}>
          {pictureHeight > 0 && (
            <View
              accessible
              accessibilityLabel={pictureLabel}
              style={[
                styles.picture,
                {
                  height: pictureHeight,
                  width: Math.round((pictureHeight * 9) / 16),
                },
              ]}
            >
              {picture}
            </View>
          )}
        </View>
        <View style={styles.lines}>{lines}</View>
        <View style={styles.buttons}>{actions}</View>
      </View>
    </Modal>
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
  const t = useT();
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
  return (
    <PreviewSheet
      visible={cut !== null}
      testID="cut-sheet"
      title={name}
      closeId="cut-sheet-close"
      onClose={onClose}
      pictureLabel={[
        name,
        spokenDuration(t, seconds),
        t(mood.tr, mood.en),
      ].join(", ")}
      picture={<CutPicture cut={shown} playing={cut !== null} />}
      lines={
        <>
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
        </>
      }
      actions={
        <>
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
        </>
      }
    />
  );
}

/** A recipe card of Home and the sample product its poster shows (null = the lavender set). */
export type VariantChoice = { card: GalleryCard; product: SampleProduct | null };

/**
 * The preview of one recipe look (Home's Yeni / İndirim / Tanıtım cards): its
 * poster, what it needs, "Bu şablonu kullan" (the photo pick) and one "Örnekle
 * dene" (the product on the poster), instead of a link under every card.
 */
export function VariantSheet({
  choice,
  onClose,
  onUse,
  onSample,
}: {
  /** The card shown; null keeps the sheet closed. */
  choice: VariantChoice | null;
  onClose: () => void;
  onUse: (choice: VariantChoice) => void;
  onSample: (choice: VariantChoice) => void;
}) {
  // Keep the last card while the sheet slides out.
  const [last, setLast] = useState(choice);
  if (choice && choice !== last) setLast(choice);
  const shown = choice ?? last;
  return shown ? (
    <VariantSheetBody
      shown={shown}
      visible={choice !== null}
      onClose={onClose}
      onUse={onUse}
      onSample={onSample}
    />
  ) : null;
}

function VariantSheetBody({
  shown,
  visible,
  onClose,
  onUse,
  onSample,
}: {
  shown: VariantChoice;
  visible: boolean;
  onClose: () => void;
  onUse: (choice: VariantChoice) => void;
  onSample: (choice: VariantChoice) => void;
}) {
  const t = useT();
  const { card, product } = shown;
  const uri = useGalleryPoster(card.variant, visible, product);
  const name = t(card.recipe.tr, card.recipe.en),
    look = t(card.variant.tr, card.variant.en),
    photos =
      card.minPhotos === card.maxPhotos
        ? t(`${card.minPhotos} fotoğraf`, `${card.minPhotos} photos`)
        : t(
            `${card.minPhotos}-${card.maxPhotos} fotoğraf`,
            `${card.minPhotos}-${card.maxPhotos} photos`,
          );
  return (
    <PreviewSheet
      visible={visible}
      testID="variant-sheet"
      title={name}
      closeId="variant-sheet-close"
      onClose={onClose}
      pictureLabel={[name, look, spokenDuration(t, card.seconds)].join(", ")}
      picture={
        uri ? (
          <Image
            accessible={false}
            accessibilityIgnoresInvertColors
            source={{ uri }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        ) : null
      }
      lines={
        <Text style={styles.detail} maxFontSizeMultiplier={MaxScale.chrome}>
          {look + " · " + photos + " · " + card.clock}
        </Text>
      }
      actions={
        <>
          <Button
            primary
            testID="variant-sheet-use"
            label={t("Bu şablonu kullan", "Use this template")}
            onPress={() => onUse(shown)}
          />
          {/* A recipe that needs 2 photos (Önce/Sonra) never starts on the one sample photo. */}
          {card.minPhotos <= 1 ? (
            <Button
              plain
              testID={"gallery-sample-" + card.variant.id}
              label={t("Örnekle dene", "Try a sample")}
              accessibilityLabel={
                t("Örnekle dene", "Try a sample") + ": " + name + ", " + look
              }
              onPress={() => onSample(shown)}
            />
          ) : null}
        </>
      }
    />
  );
}

/** Height of the picked-photo strip's thumbnails (4:5), at most. */
const STRIP_MAX = 260;

/**
 * "Kurgunu seç": after the photos are picked. The seller's photos large
 * on top (what the video is made from), compatible cuts drawn from those photos
 * at the bottom, in the thumb's reach.
 */
export function CutChooser({
  visible,
  photos: picked,
  onChoose,
  onClose,
}: {
  visible: boolean;
  /** The picked photos (file URIs), in order. */
  photos: readonly string[];
  onChoose: (cut: string) => void;
  onClose: () => void;
}) {
  // Keep the last photos while the sheet slides out (the tiles never fall back to a sample product).
  const [kept, setKept] = useState(picked);
  if (picked.length > 0 && picked !== kept) setKept(picked);
  const photos = picked.length > 0 ? picked : kept;
  const t = useT(),
    insets = useSafeAreaInsets(),
    { width, height, fontScale } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [room, onRoom] = useMeasuredHeight();
  const gap = Space.s;
  const count = photos.length;
  const cuts = chooserCuts(photos);
  const [page, setPage] = useState(0);
  const {columns, tile, poster, pages, current, start, end} = chooserPageLayout(width, height, fontScale, Space.gutter, gap, cuts.length, page);
  const stripHeight = Math.max(0, Math.min(room, STRIP_MAX));
  // The tiles show these photos in each cut, never a sample product (QA run 46).
  const own: CutMaterial | null =
    count > 0
      ? {
          key: materialKey("chooser-2", ...photos),
          input: {
            ai: [null, null, null],
            photos: [...photos],
            cutouts: photos.map(() => null),
            name: "",
            price: "",
            palette: "blush",
            music: null,
            watermark: false,
            quality: "720p",
            labels: cutLabels(t),
          },
        }
      : null;
  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="pageSheet"
      onDismiss={() => setPage(0)}
      onRequestClose={onClose}
    >
      <View
        testID="chooser"
        style={[styles.root, { paddingBottom: Math.max(insets.bottom, Space.l) }]}
      >
        <Head
          title={t("Kurgunu seç", "Choose your edit")}
          closeId="chooser-close"
          onClose={onClose}
        />
        <Text style={styles.note} maxFontSizeMultiplier={MaxScale.chrome}>
          {t(
            `${count} fotoğraf seçtin. Bir kurgu seç, sonra değiştirebilirsin.`,
            `Photos picked: ${count}. Pick a cut; you can change it later.`,
          )}
        </Text>
        <View style={styles.stage} onLayout={onRoom}>
          {stripHeight >= 72 && (
            <ScrollView
              testID="chooser-photos"
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0, alignSelf: "stretch", height: stripHeight }}
              contentContainerStyle={styles.strip}
            >
              {photos.map((uri, index) => (
                <Image
                  key={uri + index}
                  accessible={false}
                  accessibilityIgnoresInvertColors
                  source={{ uri }}
                  resizeMode={count === 1 ? "contain" : "cover"}
                  style={[
                    styles.stripPhoto,
                    {
                      height: stripHeight,
                      width: count === 1 ? width - 2 * Space.gutter : Math.round(stripHeight * 0.8),
                    },
                  ]}
                />
              ))}
            </ScrollView>
          )}
        </View>
        {pages > 1 && (
          <View style={styles.head}>
            <Pressable accessibilityRole="button" accessibilityLabel={t("Önceki kurgular", "Previous edits")}
              testID="chooser-prev" disabled={!current} accessibilityState={{ disabled: !current }}
              onPress={() => setPage(current - 1)} style={[styles.pager, !current && styles.dim]}>
              <Icon name="chevron.left" size={16} />
            </Pressable>
            <Text style={styles.detail} accessibilityLiveRegion="polite">
              {start + 1}–{end} / {cuts.length}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t("Sonraki kurgular", "Next edits")}
              testID="chooser-next" disabled={current + 1 >= pages} accessibilityState={{ disabled: current + 1 >= pages }}
              onPress={() => setPage(current + 1)} style={[styles.pager, current + 1 >= pages && styles.dim]}>
              <Icon name="chevron.right" size={16} />
            </Pressable>
          </View>
        )}
        <View style={[styles.tiles, { gap }]}>
          {cuts.slice(start, end).map((cut) => {
            const id = cut.id;
            const name = t(cut.tr, cut.en),
              mood = moodWords(cut.id, cut.bpm),
              seconds = cutDuration(cut);
            const recommended = id === cuts[0]?.id;
            const recommendation = recommended ? t("Önerilen kurgu", "Recommended edit") : undefined;
            return (
              <Pressable
                key={id}
                testID={"chooser-" + id}
                accessibilityRole="button"
                accessibilityLabel={[
                  recommendation,
                  name,
                  t(mood.tr, mood.en),
                  spokenDuration(t, seconds),
                ].filter(Boolean).join(", ")}
                onPress={() => onChoose(id)}
                style={({ pressed }) => [
                  { width: tile, gap: Space.xs, alignItems: columns === 1 ? "center" : "stretch", flexDirection: columns === 1 ? "row" : "column" },
                  pressed && Press.media,
                ]}
              >
                <View
                  style={[
                    styles.tilePicture,
                    { width: poster, height: Math.round((poster * 16) / 9), alignSelf: "center" },
                  ]}
                >
                  <CutPicture cut={cut} draw={visible} playing={visible} own={own} />
                </View>
                <View style={{ flex: columns === 1 ? 1 : undefined, gap: Space.xs }}>
                {recommendation && <Text style={styles.tileName}>{recommendation}</Text>}
                <Text
                  numberOfLines={columns === 3 ? 2 : undefined}
                  maxFontSizeMultiplier={columns === 3 ? MaxScale.chrome : undefined}
                  style={styles.tileName}
                >
                  {name}
                </Text>
                <Text
                  numberOfLines={columns === 3 ? 1 : undefined}
                  maxFontSizeMultiplier={columns === 3 ? MaxScale.chrome : undefined}
                  style={styles.tileDetail}
                >
                  {clockLabel(seconds) + " · " + t(mood.tr, mood.en)}
                </Text>
                </View>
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
    fontSize: 20,
    fontWeight: "600",
    color: Theme.text,
  },
  close: {
    width: 44,
    height: 44,
    margin: -Space.s,
    alignItems: "center",
    justifyContent: "center",
  },
  // The flexible middle: whatever the head, the lines and the actions leave.
  stage: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center" },
  picture: { borderRadius: Radius.m, overflow: "hidden", backgroundColor: Theme.surface },
  lines: { alignItems: "center", gap: Space.xs, paddingHorizontal: Space.gutter },
  detail: {
    fontWeight: "600",
    fontSize: 15,
    lineHeight: 20,
    color: Theme.text,
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  about: { fontSize: 14, lineHeight: 20, color: Theme.muted, textAlign: "center" },
  buttons: { alignSelf: "stretch", gap: Space.s, paddingHorizontal: Space.gutter },
  note: {
    fontSize: 13,
    lineHeight: 18,
    color: Theme.muted,
    paddingHorizontal: Space.gutter,
  },
  strip: { flexGrow: 1, justifyContent: "center", gap: Space.s, paddingHorizontal: Space.gutter },
  stripPhoto: { borderRadius: Radius.m, backgroundColor: Theme.surface },
  pager: { height: 44, width: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: Theme.surface },
  dim: { opacity: 0.35 },
  tiles: { flexDirection: "row", paddingHorizontal: Space.gutter },
  tilePicture: { borderRadius: Radius.m, overflow: "hidden", backgroundColor: Theme.surface },
  tileName: {
    fontWeight: "600",
    fontSize: 14,
    lineHeight: 18,
    color: Theme.text,
  },
  tileDetail: {
    fontWeight: "500",
    fontSize: 13,
    lineHeight: 16,
    color: Theme.muted,
    fontVariant: ["tabular-nums"],
  },
});
