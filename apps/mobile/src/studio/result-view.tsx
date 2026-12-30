import {
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  findNodeHandle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  Button,
  Face,
  Icon,
  MaxScale,
  Press,
  Radius,
  SaveShareRow,
  Space,
  Theme,
  useT,
  useUpper,
} from "../ui";
import { SINGLE_FLOW } from "../config";
import { CHROME_SCALE, useReduceMotion } from "./controls";
import { clockLabel } from "./flipbook";
import { ListingSheet, type ListingInput } from "./listing-sheet";
import { CaptionSheet } from "./caption-sheet";
import {
  hasListing,
  listingAvailability,
  type ListingAvailability,
} from "../listing";

/**
 * The finished video over the editor. Single flow (Vitrin): the video plays
 * at full width from the top with a thin progress line and a "HAZIR · 0:12"
 * chip; an ink action bar with rounded top corners holds Save, Share and
 * "Bitti". Otherwise: a row with Save and Share, "Görsel olarak kaydet…" and
 * a status line.
 */
export function ResultView({
  uri,
  busy,
  busyLabel,
  saved = false,
  error,
  errorAction,
  onSave,
  onShare,
  onSaveStill,
  autoPlay = true,
  note,
  aspect = 9 / 16,
  duration,
  onDone,
  onEdit,
  listing,
  lang = "tr",
}: {
  uri: string;
  busy: boolean;
  /** Busy work started here ("Kaydediliyor…"), shown in the status line. */
  busyLabel?: string | null;
  /** Saved to Photos: the save button says so and Share leads. */
  saved?: boolean;
  /** A problem, shown in the status line with an icon. */
  error?: string | null;
  /** e.g. "Ayarları aç" next to a permission problem. */
  errorAction?: ReactNode;
  onSave: () => void;
  onShare: () => void;
  /** Opens the still choices; left out when the build cannot save stills. */
  onSaveStill?: () => void;
  /** False with Reduce Motion: the video waits for the play button. */
  autoPlay?: boolean;
  /** What happened in the library (added, or replaced the earlier one). */
  note?: string;
  /** Width / height of the video (9:16, 4:5 or 1:1). */
  aspect?: number;
  /** Length of the video in seconds, for the "HAZIR · 0:12" chip. */
  duration?: number;
  /** "Bitti" in the action bar (single flow): leaves to Home. */
  onDone?: () => void;
  /** "Düzenle" in the action bar (single flow): back to the editor. */
  onEdit?: () => void;
  /**
   * The product, for "İlan metni" (marketplace listing text). The button
   * shows only when the device can write listing text in some language.
   */
  listing?: ListingInput;
  /** The app language, preferred for the listing text. */
  lang?: string;
}) {
  const exportRatioLabel = (value: number) => {
    const formats = [[9/16, "9:16"], [4/5, "4:5"], [1, "1:1"], [2/3, "2:3"]] as const;
    return formats.find(([ratio]) => Math.abs(value-ratio) < 0.005)?.[1] ?? "";
  };
  const t = useT(),
    insets = useSafeAreaInsets(),
    reduceMotion = useReduceMotion(),
    upper = useUpper();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const compactActions = windowWidth < 360 || fontScale > 1.3;
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [stage, setStage] = useState({ width: 0, height: 0 });
  // Height of the single flow's action bar (measured).
  const [barHeight, setBarHeight] = useState(0);
  // As large as the stage allows, in the video's own shape.
  const height = Math.min(stage.height, stage.width / aspect),
    box = { width: height * aspect, height };
  const player = useVideoPlayer(uri, (created) => {
    created.loop = true;
    if (autoPlay) created.play();
  });

  // Single flow: progress line and tap on the video to pause / play.
  const [progress, setProgress] = useState(0);
  const [length, setLength] = useState(duration ?? 0);
  const [paused, setPaused] = useState(!autoPlay);
  useEffect(() => {
    if (!SINGLE_FLOW) return;
    player.timeUpdateEventInterval = 0.25;
    const sub = player.addListener("timeUpdate", (event) => {
      const total = player.duration > 0 ? player.duration : (duration ?? 0);
      if (player.duration > 0) setLength(player.duration);
      if (total > 0) setProgress(Math.min(1, event.currentTime / total));
    });
    return () => sub.remove();
  }, [player, duration]);
  function toggle() {
    if (player.playing) {
      player.pause();
      setPaused(true);
    } else {
      player.play();
      setPaused(false);
    }
  }

  // The bar pulses once when the save lands (off under Reduce Motion).
  const pulse = useRef(new Animated.Value(0)).current;
  const wasSaved = useRef(saved);
  useEffect(() => {
    if (saved && !wasSaved.current && !reduceMotion) {
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 140,
          useNativeDriver: true,
        }),
        Animated.spring(pulse, { toValue: 0, useNativeDriver: true }),
      ]).start();
    }
    wasSaved.current = saved;
  }, [saved, reduceMotion, pulse]);

  // VoiceOver lands on the status line when the result appears.
  const statusRef = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const node = statusRef.current ? findNodeHandle(statusRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 400);
    return () => clearTimeout(timer);
  }, []);

  // "İlan metni": asked once; hidden on devices without Apple Intelligence.
  const [listingAv, setListingAv] = useState<ListingAvailability | null>(null);
  const [listingOpen, setListingOpen] = useState(false);
  const wantsListing = !!listing;
  useEffect(() => {
    if (!wantsListing) return;
    let alive = true;
    void listingAvailability().then((av) => {
      if (alive) setListingAv(av);
    });
    return () => {
      alive = false;
    };
  }, [wantsListing]);
  const showListing = !!listing && !!listingAv && hasListing(listingAv);
  // Caption: always offered (ready texts when the model is missing).
  const [captionOpen, setCaptionOpen] = useState(false);
  const showCaption = !!listing;
  const captionSheet =
    showCaption && listing ? (
      <CaptionSheet
        visible={captionOpen}
        input={listing}
        availability={listingAv}
        appLang={lang}
        onClose={() => setCaptionOpen(false)}
      />
    ) : null;
  const listingSheet =
    showListing && listing && listingAv ? (
      <ListingSheet
        visible={listingOpen}
        input={listing}
        availability={listingAv}
        preferred={lang}
        onClose={() => setListingOpen(false)}
      />
    ) : null;

  // The spinner shows only when the work takes a moment.
  const [showBusy, setShowBusy] = useState(false);
  useEffect(() => {
    if (!busyLabel) {
      setShowBusy(false);
      return;
    }
    const timer = setTimeout(() => setShowBusy(true), 300);
    return () => clearTimeout(timer);
  }, [busyLabel]);

  // Single flow: the line says where the video is, before and after saving.
  const status = SINGLE_FLOW
    ? saved
      ? t(
          "Fotoğraflar'a kaydedildi. Paylaşabilirsin.",
          "Saved to Photos. Ready to share.",
        )
      : note ||
        t(
          "Kitaplık’ta hazır. Doğrudan paylaşabilir veya Fotoğraflar’a kaydedebilirsin.",
          "Ready in your Library. Share directly or save to Photos.",
        )
    : note || t("Kitaplık'a eklendi.", "Added to your Library.");

  if (SINGLE_FLOW) {
    const chip =
      upper(t("Hazır", "Ready")) + " · " + clockLabel(duration ?? length);
    // The video is a rounded card on the ink stage, between the status bar and
    // the action bar (never under the clock; QA run 46). It shows whole
    // (contain), centred, as wide as its shape and that height allow.
    const navTop = insets.top + Space.xs;
    // Reserve navigation outside the video: a portrait can be far narrower than the screen.
    const top = navTop + (onEdit || onDone ? 44 + Space.s : 0);
    const space =
      barHeight > 0 ? Math.max(0, frame.height - barHeight - top - Space.s) : 0;
    const videoHeight = Math.min(space, frame.width / aspect);
    const videoWidth = Math.min(frame.width, videoHeight * aspect);
    const videoTop = top + (space - videoHeight) / 2;
    const videoLeft = (frame.width - videoWidth) / 2;
    return (
      <View
        style={styles.root}
        onLayout={(event) => {
          const { width, height: h } = event.nativeEvent.layout;
          setFrame({ width, height: h });
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            paused
              ? t("Videoyu oynat", "Play video")
              : t("Videoyu duraklat", "Pause video")
          }
          onPress={toggle}
          style={[
            styles.heroVideo,
            {
              width: videoWidth,
              height: videoHeight,
              top: videoTop,
              left: videoLeft,
            },
          ]}
        >
          <VideoView
            style={StyleSheet.absoluteFill}
            player={player}
            nativeControls={false}
            contentFit="contain"
          />
        </Pressable>
        <View
          pointerEvents="none"
          style={[
            styles.track,
            {
              top: videoTop + Space.s,
              left: videoLeft + Space.l,
              width: Math.max(0, videoWidth - 2 * Space.l),
            },
          ]}
        >
          <View
            style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]}
          />
        </View>
        {videoHeight > 0 && (
          <View
            style={[
              styles.chip,
              {
                bottom: frame.height - videoTop - videoHeight + Space.m,
                left: videoLeft + Space.m,
              },
            ]}
            pointerEvents="none"
          >
            <Text style={styles.chipText} maxFontSizeMultiplier={1.2}>
              {chip}
            </Text>
          </View>
        )}
        {/* Full-width navigation has its own safe-area row, even for a narrow portrait. */}
        <View
          testID="result-navigation"
          pointerEvents="box-none"
          style={[
            styles.topRow,
            { top: navTop, left: Space.l, right: Space.l },
          ]}
        >
          {onEdit ? (
            <Pressable
              accessibilityRole="button"
              testID="result-edit"
              onPress={onEdit}
              disabled={busy}
              accessibilityState={{ disabled: busy }}
              hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
              style={({ pressed }) => [styles.overPill, pressed && Press.text, busy && { opacity: 0.4 }]}
            >
              <Icon name="chevron.left" size={14} color={Theme.onMedia} />
              <Text
                style={styles.overText}
                numberOfLines={1}
                maxFontSizeMultiplier={MaxScale.chrome}
              >
                {t("Düzenle", "Edit")}
              </Text>
            </Pressable>
          ) : (
            <View />
          )}
          {onDone ? (
            <Pressable
              accessibilityRole="button"
              testID="result-bar-done"
              onPress={onDone}
              disabled={busy}
              accessibilityState={{ disabled: busy }}
              hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
              style={({ pressed }) => [styles.overPill, pressed && Press.text, busy && { opacity: 0.4 }]}
            >
              <Text
                style={styles.overText}
                numberOfLines={1}
                maxFontSizeMultiplier={MaxScale.chrome}
              >
                {t("Bitti", "Done")}
              </Text>
            </Pressable>
          ) : (
            <View />
          )}
        </View>
        <Animated.View
          onLayout={(event) => setBarHeight(event.nativeEvent.layout.height)}
          style={[
            styles.bar,
            {
              paddingBottom: Math.max(insets.bottom, Space.l),
              transform: [
                {
                  translateY: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, -6],
                  }),
                },
              ],
            },
          ]}
        >
          <View testID="result-export-summary" style={styles.exportSummary}>
            <Text accessibilityRole="header" style={styles.exportTitle}>{t("Videon hazır", "Your video is ready")}</Text>
            <Text style={styles.exportMeta}>{[exportRatioLabel(aspect), clockLabel(duration ?? length)].filter(Boolean).join(" · ")}</Text>
          </View>
          <View testID="result-actions" style={[styles.saveRow, compactActions && styles.stackRow]}>
            <View style={compactActions ? undefined : styles.saveGrow}>
              {saved ? (
                <Button
                  onInk
                  done
                  large
                  icon="checkmark"
                  label={t("Kaydedildi", "Saved")}
                  accessibilityLabel={t(
                    "Fotoğraflar'a kaydedildi",
                    "Saved to Photos",
                  )}
                  testID="save-photos"
                  onPress={() => {}}
                />
              ) : (
                <Button
                  onInk
                  primary
                  large
                  busy={busy}
                  label={t("Fotoğraflar'a kaydet", "Save to Photos")}
                  testID="save-photos"
                  maxFontSizeMultiplier={MaxScale.chrome}
                  onPress={onSave}
                />
              )}
            </View>
            <View>
              <Button
                onInk
                large
                primary={saved}
                disabled={busy}
                label={t("Paylaş", "Share")}
                testID="share"
                maxFontSizeMultiplier={MaxScale.chrome}
                onPress={onShare}
              />
            </View>
          </View>
          {(showListing || showCaption) && (
            <View testID="result-tools" style={[styles.toolRow, compactActions && styles.stackRow]}>
              {showCaption && (
                <Pressable
                  accessibilityRole="button"
                  testID="caption-open"
                  disabled={busy}
                  accessibilityState={{ disabled: busy }}
                  onPress={() => setCaptionOpen(true)}
                  style={({ pressed }) => [
                    styles.tool,
                    compactActions && { flex: 0 },
                    pressed && Press.text,
                    busy && { opacity: 0.4 },
                  ]}
                >
                  <Icon name="text.alignleft" size={15} color={Theme.raised} />
                  <Text
                    style={styles.toolText}
                    maxFontSizeMultiplier={MaxScale.chrome}
                  >
                    {t("Açıklama yaz", "Write caption")}
                  </Text>
                </Pressable>
              )}
              {showListing && (
                <Pressable
                  accessibilityRole="button"
                  testID="result-listing"
                  disabled={busy}
                  accessibilityState={{ disabled: busy }}
                  onPress={() => setListingOpen(true)}
                  style={({ pressed }) => [
                    styles.tool,
                    compactActions && { flex: 0 },
                    pressed && Press.text,
                    busy && { opacity: 0.4 },
                  ]}
                >
                  <Icon name="tag" size={15} color={Theme.raised} />
                  <Text
                    style={styles.toolText}
                    maxFontSizeMultiplier={MaxScale.chrome}
                  >
                    {t("İlan metni", "Listing text")}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
          <View style={styles.statusBox}>
            {error ? (
              <View style={styles.errorLine}>
                <Icon
                  name="exclamationmark.circle"
                  size={15}
                  color={Theme.raised}
                />
                <Text
                  style={styles.statusOnInk}
                  accessibilityLiveRegion="polite"
                  maxFontSizeMultiplier={CHROME_SCALE}
                >
                  {error}
                </Text>
              </View>
            ) : (
              <Text
                ref={statusRef}
                testID="result-status"
                style={styles.statusOnInk}
                accessibilityLiveRegion="polite"
                maxFontSizeMultiplier={CHROME_SCALE}
              >
                {status}
              </Text>
            )}
            {error ? errorAction : null}
            {showBusy && !!busyLabel && (
              <View style={styles.busyOnInk} pointerEvents="none">
                <ActivityIndicator size="small" color={Theme.raised} />
                <Text
                  style={styles.statusOnInk}
                  maxFontSizeMultiplier={CHROME_SCALE}
                >
                  {busyLabel}
                </Text>
              </View>
            )}
          </View>
        </Animated.View>
        {listingSheet}
        {captionSheet}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View
        style={styles.stage}
        onLayout={(event) => {
          const { width, height: h } = event.nativeEvent.layout;
          setStage({
            width: width - 2 * Space.gutter,
            height: h - Space.s,
          });
        }}
      >
        <View style={[styles.video, box]}>
          <VideoView
            style={StyleSheet.absoluteFill}
            player={player}
            nativeControls
            contentFit="contain"
          />
        </View>
      </View>
      <View
        style={[
          styles.actions,
          { paddingBottom: Math.max(insets.bottom, Space.l) },
        ]}
      >
        <SaveShareRow
          busy={busy}
          saved={saved}
          onSave={onSave}
          onShare={onShare}
          saveTestID="save-photos"
          shareTestID="share"
        />
        {onSaveStill && (
          <View style={styles.center}>
            <Button
              plain
              testID="result-image"
              label={t("Görsel olarak kaydet…", "Save as image…")}
              disabled={busy}
              onPress={onSaveStill}
            />
          </View>
        )}
        {showCaption && (
          <View style={styles.center}>
            <Button
              plain
              testID="caption-open"
              label={t("Açıklama yaz", "Write caption")}
              disabled={busy}
              onPress={() => setCaptionOpen(true)}
            />
          </View>
        )}
        {showListing && (
          <View style={styles.center}>
            <Button
              plain
              testID="result-listing"
              label={t("İlan metni", "Listing text")}
              disabled={busy}
              onPress={() => setListingOpen(true)}
            />
          </View>
        )}
        <View style={styles.statusBox}>
          {error ? (
            <View style={styles.errorLine}>
              <Icon
                name="exclamationmark.circle"
                size={15}
                color={Theme.text}
              />
              <Text
                style={styles.status}
                accessibilityLiveRegion="polite"
                maxFontSizeMultiplier={CHROME_SCALE}
              >
                {error}
              </Text>
            </View>
          ) : (
            <Text
              ref={statusRef}
              testID="result-status"
              style={styles.status}
              accessibilityLiveRegion="polite"
              maxFontSizeMultiplier={CHROME_SCALE}
            >
              {status}
            </Text>
          )}
          {error ? errorAction : null}
          {showBusy && !!busyLabel && (
            <View style={styles.busyLine} pointerEvents="none">
              <ActivityIndicator size="small" color={Theme.muted} />
              <Text style={styles.status} maxFontSizeMultiplier={CHROME_SCALE}>
                {busyLabel}
              </Text>
            </View>
          )}
        </View>
      </View>
      {listingSheet}
      {captionSheet}
    </View>
  );
}

/** Rounded top corners of the single flow's action bar. */
const BAR_RADIUS = 26;

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // Single flow: ink, so the gutters beside the video merge with the bar.
    backgroundColor: SINGLE_FLOW ? Theme.text : Theme.bg,
  },
  heroVideo: {
    position: "absolute",
    overflow: "hidden",
    borderRadius: Radius.xl,
  },
  // Scrim track with a paper fill: readable on light and on dark videos.
  track: {
    position: "absolute",
    height: 3,
    borderRadius: 2,
    backgroundColor: Theme.scrim,
    overflow: "hidden",
  },
  fill: { height: 3, borderRadius: 2, backgroundColor: Theme.bg },
  topRow: {
    position: "absolute",
    gap: Space.s,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  overPill: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs,
    minHeight: 44,
    paddingHorizontal: Space.m,
    borderRadius: 18,
    backgroundColor: Theme.scrim,
  },
  overText: {
    flexShrink: 1,
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 15,
    color: Theme.onMedia,
  },
  chip: {
    position: "absolute",
    backgroundColor: Theme.text,
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 11,
  },
  chipText: {
    fontFamily: Face.extra,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 1.1,
    color: Theme.accent,
  },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Theme.text,
    borderTopLeftRadius: BAR_RADIUS,
    borderTopRightRadius: BAR_RADIUS,
    paddingTop: 14,
    paddingHorizontal: Space.l,
    gap: 10,
  },
  exportSummary: { gap: Space.xs, paddingBottom: Space.xs, borderBottomWidth: 1, borderBottomColor: Theme.muted },
  exportTitle: { fontFamily: Face.extra, fontSize: 21, fontWeight: "800", color: Theme.onMedia },
  exportMeta: { fontFamily: Face.bold, fontSize: 13, color: Theme.raised },
  saveRow: { flexDirection: "row", gap: Space.s },
  saveGrow: { flex: 1 },
  stackRow: { flexDirection: "column" },
  toolRow: { flexDirection: "row", gap: Space.s },
  // Outlined on ink: a tool, not navigation (those sit over the stage).
  tool: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Space.s,
    minHeight: 44,
    paddingHorizontal: Space.m,
    borderRadius: Radius.button,
    borderWidth: 1.5,
    borderColor: Theme.muted,
  },
  toolText: {
    flexShrink: 1,
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 15,
    color: Theme.raised,
  },
  statusOnInk: {
    flexShrink: 1,
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 18,
    color: Theme.raised,
    textAlign: "center",
  },
  busyOnInk: {
    ...StyleSheet.absoluteFill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Space.s,
    backgroundColor: Theme.text,
  },
  stage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Space.gutter,
    paddingTop: Space.s,
  },
  video: {
    borderRadius: Radius.xl,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  actions: {
    gap: Space.m,
    paddingHorizontal: Space.gutter,
    paddingTop: Space.l,
  },
  center: { flexDirection: "row", justifyContent: "center" },
  statusBox: {
    minHeight: SINGLE_FLOW ? 24 : 36,
    alignItems: "center",
    gap: Space.s,
  },
  status: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    color: Theme.muted,
    textAlign: "center",
  },
  errorLine: { flexDirection: "row", alignItems: "center", gap: Space.s },
  busyLine: {
    ...StyleSheet.absoluteFill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Space.s,
    backgroundColor: Theme.bg,
  },
});
