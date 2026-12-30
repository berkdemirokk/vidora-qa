import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { baseLang } from "../../../src/i18n/lang";
import {
  Animated,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  list,
  listSync,
  thumbnailUri,
  uri as clipUri,
  type Clip,
} from "../../../src/media";
import { FEATURES, QA_COVER, QA_DIAG, SINGLE_FLOW } from "../../../src/config";
import sampleBottle from "../../../assets/sample-product-cutout.png";
import sampleProduct from "../../../assets/sample-product.jpg";
import {
  editRatio,
  listDrafts,
  type DraftSummary,
} from "../../../src/draft-store";
import { templateById, type TemplateId } from "../../../src/product-templates";
import type { BackdropId } from "../../../src/backdrops";
import {
  HOME_POSTER_COPY,
  POSTER_BACKDROP,
  usePosterDiag,
  useTemplatePoster,
} from "../../../src/sample-frames";
import { compactHeroLayout, missingPhotos } from "../../../src/gallery";
import { draftTitle } from "../../../src/drafts";
import { openEditor } from "../../../src/studio/open-editor";
import { TemplateGallery } from "../../../src/studio/template-gallery";
import {
  CutChooser,
  CutSheet,
  VariantSheet,
  type VariantChoice,
} from "../../../src/studio/cut-sheet";
import type { GalleryCard } from "../../../src/gallery";
import { SIGNATURE, cutById, cutMinPhotos } from "../../../src/recipes/editorial";
import { CutPicture } from "../../../src/studio/cut-loop";
import { usePro } from "../../../src/pro-context";
import { photosMissing } from "../../../src/cut-ux";
import { File, Paths } from "expo-file-system";
import { editorialSample } from "../../../src/editorial-sample";
import { SampleProductsRow } from "../../../src/studio/sample-products-row";
import {
  type SampleProduct,
} from "../../../src/sample-products";
import { posterProductForCut } from "../../../src/gallery-posters";
import { darkRevealAvailable, pickProductPhotos } from "../../../src/product";
import type { RecipeVariant } from "../../../src/recipes";
import { diag } from "../../../src/diag";
import { useReduceMotion } from "../../../src/studio/controls";
import {
  Button,
  EdgeFacts,
  HeaderText,
  Icon,
  Notice,
  Pill,
  Press,
  MaxScale,
  Radius,
  Row,
  Screen,
  Section,
  Space,
  Face,
  Language,
  Theme,
  Txt,
  Type,
  displayBox,
  displayMetrics,
  useTabBarInset,
  deskOpenGuard,
  displayName,
  formatClock,
  ratioWords,
  spokenDuration,
  useAnnounce,
  useT,
} from "../../../src/ui";

const exportsOf = (clips: Clip[]) =>
  clips
    .filter((clip) => clip.kind === "export")
    .sort((a, b) => b.created - a.created);

/** Every readable draft is a project. Never guess that a user's image is a sample. */
function readWorkspaceDrafts(): DraftSummary[] {
  return listDrafts();
}

/** The frame shape of an export ("9:16" when unknown). */
function clipRatio(clip: Clip): string {
  try {
    return editRatio(clip.id) ?? "9:16";
  } catch {
    return "9:16";
  }
}
const RATIO_ASPECT: Record<string, number> = {
  "9:16": 9 / 16,
  "4:5": 4 / 5,
  "1:1": 1,
  "2:3": 2 / 3,
};

/** Local projects are discoverable, with distinct imagery and exact draft IDs. */
function StudioWorkspace({
  drafts, expanded, onToggle, onOpen, onRefresh, failure, refreshing,
}: {
  drafts: DraftSummary[];
  expanded: boolean;
  onToggle: () => void;
  onOpen: (draft: DraftSummary) => void;
  onRefresh: () => void;
  failure: boolean;
  refreshing: boolean;
}) {
  const t = useT();
  const shown = expanded ? drafts : drafts.slice(0, 3);
  return (
    <View style={styles.workspace} testID="home-workspace">
      <View style={styles.workspaceHeader}>
        <Text accessibilityRole="header" style={styles.workspaceTitle}>{t("Taslaklar", "Drafts")}</Text>
        <View style={styles.workspaceCount}>
          <Text style={styles.workspaceCountText}>{drafts.length}</Text>
        </View>
      </View>
      {failure ? (
        <Notice text={t("Projeler güncellenemedi.", "Could not refresh projects.")}
          action={{ label: t("Tekrar dene", "Try again"), onPress: onRefresh, disabled: refreshing }} />
      ) : null}
      {shown.length === 0 && !failure && (
        <Text style={styles.workspaceDetail} accessibilityLiveRegion="polite">
          {refreshing ? t("Yükleniyor…", "Loading…") : t("İlk taslağın burada görünecek.", "Your first draft will appear here.")}
        </Text>
      )}
      {shown.map((draft) => (
        <Pressable key={draft.id} testID={`workspace-draft-${draft.id}`}
          accessibilityRole="button" onPress={() => onOpen(draft)}
          style={({ pressed }) => [styles.workspaceRow, pressed && Press.media]}>
          <Image accessible={false} source={{ uri: draft.thumbnail }} resizeMode="cover" style={styles.workspaceThumb} />
          <View style={styles.workspaceCopy}>
            <Text style={styles.workspaceName}>{draftTitle(draft, t("Taslak", "Draft"))}</Text>
            <Text style={styles.workspaceDetail}>{draft.ratio}</Text>
          </View>
          <Icon name="chevron.right" size={16} color={Theme.text} />
        </Pressable>
      ))}
      {drafts.length > 3 && (
        <Button plain label={expanded ? t("Daha az göster", "Show less") : t("Tüm taslaklar", "All drafts")} onPress={onToggle} />
      )}
    </View>
  );
}

/** Name and one detail under the hero video, never on top of it. */
function Caption({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.caption}>
      <Text style={styles.captionTitle}>{title}</Text>
      {!!detail && <Text style={styles.captionDetail}>{detail}</Text>}
    </View>
  );
}

/**
 * The latest video, whole (contain) at its real shape, muted and looping
 * while Home is visible. Under Reduce Motion it shows a still.
 */
function Showcase({ clip, onPress }: { clip: Clip; onPress: () => void }) {
  const t = useT(),
    window = useWindowDimensions(),
    reduceMotion = useReduceMotion();
  const [aspect, setAspect] = useState(
    () => RATIO_ASPECT[clipRatio(clip)] ?? 9 / 16,
  );
  const player = useVideoPlayer(clipUri(clip), (created) => {
    created.loop = true;
    created.muted = true;
  });
  useFocusEffect(
    useCallback(() => {
      const subscription = player.addListener("sourceLoad", (event) => {
        const size = event.availableVideoTracks[0]?.size;
        if (size && size.width > 0 && size.height > 0)
          setAspect(size.width / size.height);
      });
      if (!reduceMotion) player.play();
      return () => {
        subscription.remove();
        player.pause();
      };
    }, [player, reduceMotion]),
  );
  const h = Math.round(
    Math.min((window.width - 2 * Space.gutter) / aspect, window.height * 0.5),
  );
  const w = Math.round(h * aspect);
  const still = reduceMotion ? thumbnailUri(clip) : null;
  return (
    <Pressable
      testID="home-hero"
      accessibilityRole="button"
      accessibilityLabel={t(
        `Son video: ${displayName(clip.name)}, ${spokenDuration(t, clip.duration)}. Aç`,
        `Latest video: ${displayName(clip.name)}, ${spokenDuration(t, clip.duration)}. Open`,
      )}
      onPress={onPress}
      style={({ pressed }) => [
        styles.heroBlock,
        { width: w },
        pressed && Press.media,
      ]}
    >
      <View style={[styles.hero, { width: w, height: h }]}>
        {still ? (
          <Image
            accessible={false}
            accessibilityIgnoresInvertColors
            source={{ uri: still }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <VideoView
            style={StyleSheet.absoluteFill}
            player={player}
            nativeControls={false}
            contentFit="contain"
          />
        )}
      </View>
      <Caption
        title={displayName(clip.name)}
        detail={formatClock(clip.duration)}
      />
    </Pressable>
  );
}

/** Dynamic Type cap of the Anton texts here; their padding is derived at it. */
const POSTER_SCALE = 1.2;
/** The closed chooser's photo list (one array, so its tiles never see a new prop). */
const NO_PHOTOS: readonly string[] = [];

/**
 * Home before the first video: the engine's own Kampanya frame of the sample
 * fills the screen from the top edge; a paper sheet with the headline and the
 * two ways in sits over its lower part. The ad content is the engine's.
 */
/** Fades an image in once it has decoded (no fade under Reduce Motion). */
function useImageFade(ready: boolean) {
  const reduceMotion = useReduceMotion();
  const fade = useRef(new Animated.Value(0)).current;
  const [decoded, setDecoded] = useState(false);
  useEffect(() => {
    if (!ready || !decoded) return;
    if (reduceMotion) fade.setValue(1);
    else
      Animated.timing(fade, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }).start();
  }, [ready, decoded, reduceMotion, fade]);
  return { fade, onLoad: () => setDecoded(true) };
}

/**
 * The bundled sample photo is the first paint, so the hero is never blank; the
 * signature cut's poster comes over it once drawn, and its short loop plays
 * while `playing` (a still under Reduce Motion): a new user sees a result
 * that moves, not the price flyer. If the poster never arrives (no renderer,
 * cut-out failed) the photo simply stays. The photo is sized to the hero area
 * above the sheet (`photo`, in the hero's own coordinates, see photoFrame) so
 * its whole bottle shows on every screen.
 */
function PosterMedia({
  width,
  height,
  photo,
  diagTop,
  playing,
}: {
  width: number;
  height: number;
  photo: { top: number; left: number; width: number; height: number };
  /** Moves the QA marker back to the window's top edge. */
  diagTop: number;
  /** False while the hero is out of view, Home is covered or a sheet is up. */
  playing: boolean;
}) {
  return (
    <>
      <Image
        accessible={false}
        accessibilityIgnoresInvertColors
        source={sampleProduct}
        resizeMode="cover"
        style={[styles.homePoster, photo]}
      />
      <View testID="home-hero-loop" style={[styles.homePoster, { width, height }]}>
        <CutPicture cut={SIGNATURE} playing={playing} />
      </View>
      {QA_DIAG ? <PosterDiag top={diagTop} /> : null}
    </>
  );
}

/**
 * QA builds only: still draws the campaign poster (the engine's first poster)
 * and reports it in a 4 px, nearly transparent element whose label a UI test
 * reads from the accessibility tree. It sits at the corner and takes no
 * touches, so nothing moves or is covered.
 */
function PosterDiag({ top }: { top: number }) {
  const { lang } = useContext(Language);
  useTemplatePoster("campaign", null, undefined, {
    backdrop: POSTER_BACKDROP.campaign,
    ratio: "9:16",
    copy: HOME_POSTER_COPY[baseLang(lang)],
  });
  const diagLine = usePosterDiag("campaign");
  return diagLine ? (
    <View
      testID="poster-diag"
      accessible
      accessibilityLabel={diagLine}
      pointerEvents="none"
      style={[styles.posterDiag, { top }]}
    />
  ) : null;
}

/**
 * The latest video in the same frame: its still fades in, the muted looping
 * video plays over it while Home is focused (a still under Reduce Motion).
 */
function ClipMedia({
  clip,
  width,
  height,
  playing,
}: {
  clip: Clip;
  width: number;
  height: number;
  /** False while the hero is scrolled out of view: the video pauses. */
  playing: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const still = thumbnailUri(clip);
  const { fade, onLoad } = useImageFade(!!still);
  const fit = clipRatio(clip) === "9:16" ? "cover" : "contain";
  const videoFade = useRef(new Animated.Value(0)).current;
  const showVideo = () =>
    Animated.timing(videoFade, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  const player = useVideoPlayer(clipUri(clip), (created) => {
    created.loop = true;
    created.muted = true;
  });
  useFocusEffect(
    useCallback(() => {
      if (!reduceMotion && playing) player.play();
      return () => {
        player.pause();
      };
    }, [player, reduceMotion, playing]),
  );
  return (
    <View
      style={[
        styles.homePoster,
        { width, height, backgroundColor: Theme.surface },
      ]}
    >
      {still ? (
        <Animated.Image
          accessible={false}
          accessibilityIgnoresInvertColors
          source={{ uri: still }}
          onLoad={onLoad}
          resizeMode={fit}
          style={[StyleSheet.absoluteFill, { opacity: fade }]}
        />
      ) : null}
      {!reduceMotion && (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: videoFade }]}
        >
          <VideoView
            style={StyleSheet.absoluteFill}
            player={player}
            nativeControls={false}
            contentFit={fit}
            onFirstFrameRender={showVideo}
          />
        </Animated.View>
      )}
    </View>
  );
}

/**
 * Home's hero, compact so the template gallery shows on the first screen
 * (fix round 1): the engine's sample poster (or the latest video) as a 9:16
 * picture on the left, with the VIDORA badge, and the approved headline,
 * "Fotoğraf seç", the sample / resume links and the claim on the right. At
 * most 45 % of the window height (compactHeroLayout); the column may grow
 * past it at large text sizes.
 */
function CompactHero({
  clip,
  onOpen,
  onCreate,
  onSample,
  onResume,
  playing,
}: {
  clip?: Clip;
  onOpen?: () => void;
  onCreate: () => void;
  onSample: () => void;
  /** Set only when a real draft exists; replaces the sample link. */
  onResume?: () => void;
  /** False while the hero is scrolled out of view. */
  playing: boolean;
}) {
  const t = useT(),
    window = useWindowDimensions(),
    insets = useSafeAreaInsets();
  const { isPro } = usePro();
  const layout = compactHeroLayout({
    width: window.width,
    height: window.height,
    safeTop: insets.top,
    fontScale: window.fontScale,
  });
  const pw = layout.posterWidth,
    ph = layout.posterHeight;
  // Give buttons the full row when the poster leaves too little room for text.
  const { wideActions } = layout;
  // Keep both lines at the same size before the native translation fit pass.
  const headline = displayMetrics(Math.max(18, Math.min(30, Math.floor(layout.columnWidth / 5.6))), POSTER_SCALE);
  const actions = (
    <View style={styles.compactActions}>
      <Button
        primary
        testID="home-create"
        label={t("Fotoğraf seç", "Choose a photo")}
        onPress={onCreate}
      />
      {/* A real draft replaces the sample link; else the sample starts. */}
      {onResume ? (
        <>
          <Button
            plain
            testID="home-resume-draft"
            label={t("Taslağına devam et", "Resume your draft")}
            onPress={onResume}
          />
          <Button
            plain
            testID="home-sample"
            label={t("Örnekle dene", "Try a sample")}
            onPress={onSample}
          />
        </>
      ) : (
        <Button
          plain
          testID="sample-try"
          label={t("Örnekle dene", "Try a sample")}
          onPress={onSample}
        />
      )}
    </View>
  );
  const hero = (
    <View
      style={[
        styles.compact,
        { paddingTop: layout.top, minHeight: layout.heroHeight },
      ]}
    >
      <View style={[styles.compactPoster, { width: pw, height: ph }]}>
        {clip ? (
          <ClipMedia
            key={clip.id}
            clip={clip}
            width={pw}
            height={ph}
            playing={playing}
          />
        ) : (
          <PosterMedia
            width={pw}
            height={ph}
            photo={{ top: 0, left: 0, width: pw, height: ph }}
            diagTop={0}
            playing={playing}
          />
        )}
        {clip && onOpen ? (
          <Pressable
            testID="home-hero"
            accessibilityRole="button"
            accessibilityLabel={t(
              `Son video: ${displayName(clip.name)}, ${spokenDuration(t, clip.duration)}. Aç`,
              `Latest video: ${displayName(clip.name)}, ${spokenDuration(t, clip.duration)}. Open`,
            )}
            onPress={onOpen}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <Pressable
            testID="home-hero-sample"
            accessibilityRole="button"
            accessibilityLabel={t("Örnekle dene", "Try a sample")}
            onPress={onSample}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View
          accessible={false}
          pointerEvents="none"
          style={styles.compactBadge}
        >
          <Text maxFontSizeMultiplier={POSTER_SCALE} style={styles.compactBadgeText}>
            {clip ? t("SON VİDEON", "LATEST") : "VIDORA"}
          </Text>
        </View>
      </View>
      {/* As tall as the poster: the headline on top, the two promises in the middle, the
          actions on the poster's bottom edge (QA run 46: 45 % of the column was blank). */}
      <View style={[styles.compactColumn, { minHeight: ph }, wideActions && { justifyContent: "center" }]}>
        <View accessible accessibilityRole="header">
          <Text style={styles.workspaceEyebrow}>{t("Video Stüdyosu", "Video Studio")}</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={POSTER_SCALE}
            style={[styles.compactHeadline, headline]}
          >
            {t("BİR FOTOĞRAF.", "ONE PHOTO.")}
          </Text>
          <View style={styles.compactBlock}>
            <View pointerEvents="none" style={styles.compactBlockFill} />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={POSTER_SCALE}
              style={[styles.compactHeadline, headline]}
            >
              {t("BİR REKLAM.", "ONE AD.")}
            </Text>
          </View>
        </View>
        <Text
          testID="home-claim"
          maxFontSizeMultiplier={1.3}
          style={styles.compactClaim}
        >
          <Text style={styles.compactClaimBold}>
            {t("Kurguları karşılaştır.", "Compare video styles.")}
          </Text>
          {"\n"}
          {isPro
            ? t("En fazla 8 fotoğraf seç, metni ve müziği düzenle.", "Choose up to 8 photos, then edit the text and music.")
            : t(
                "Önizleme ücretsiz. Dışa aktarmak için Vidora Pro gerekir.",
                "The preview is free. Exporting needs Vidora Pro.",
              )}
        </Text>
        {!wideActions && actions}
      </View>
    </View>
  );
  return (
    <>
      {hero}
      {wideActions && <View style={styles.wideActions}>{actions}</View>}
    </>
  );
}

type Intent = {
  id: string;
  template: TemplateId;
  ratio: "9x16" | "4x5" | "1x1";
  goal?: "image";
  backdrop?: BackdropId;
  tr: string;
  en: string;
};

/** Ways in by what the seller wants to make; /create reads these params. */
const INTENTS: readonly Intent[] = [
  {
    id: "marketplace",
    template: "showcase",
    ratio: "9x16",
    // Not white marble: that poster is already the proof frame above.
    backdrop: "concrete",
    tr: "Pazaryeri videosu",
    en: "Marketplace video",
  },
  {
    id: "discount",
    template: "discount",
    ratio: "1x1",
    tr: "İndirim duyurusu",
    en: "Sale announcement",
  },
  {
    id: "image",
    template: "editorial",
    ratio: "4x5",
    goal: "image",
    tr: "Kampanya görseli",
    en: "Campaign image",
  },
  {
    id: "store",
    template: "store",
    ratio: "9x16",
    tr: "Mağaza tanıtımı",
    en: "Store intro",
  },
];

/** An engine poster of the intent's template, name and length under it. */
function IntentTile({
  intent,
  width,
  radius,
  onPress,
}: {
  intent: Intent;
  width: number;
  radius: number;
  onPress: () => void;
}) {
  const t = useT();
  const uri = useTemplatePoster(intent.template, null, undefined, {
    ratio: "4:5",
    backdrop: intent.backdrop,
  });
  const name = t(intent.tr, intent.en);
  const seconds = templateById(intent.template).duration;
  const detail =
    intent.goal === "image" ? t("Görsel", "Image") : t(`${seconds} sn`, `${seconds} s`);
  const spoken =
    intent.goal === "image"
      ? t("görsel", "image")
      : t(`${seconds} saniyelik video`, `${seconds}-second video`);
  return (
    <Pressable
      testID={"intent-" + intent.id}
      accessibilityRole="button"
      accessibilityLabel={name + ", " + spoken}
      onPress={onPress}
      style={({ pressed }) => [
        styles.intent,
        { width },
        pressed && Press.media,
      ]}
    >
      <View style={[styles.intentPicture, { borderRadius: radius }]}>
        {uri && (
          <Image
            accessible={false}
            accessibilityIgnoresInvertColors
            source={{ uri }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        )}
      </View>
      <View style={{ gap: 2 }}>
        <Text style={styles.intentName}>{name}</Text>
        <Text style={styles.intentDetail}>{detail}</Text>
      </View>
    </Pressable>
  );
}

/** The "Fiyat afişi" shelf: the classic price templates (the old way in). */
function ClassicShelf({
  bottomInset,
  onPick,
}: {
  bottomInset: number;
  onPick: (intent: Intent) => void;
}) {
  const t = useT();
  const tile = 132;
  return (
    <View
      testID="shelf-classic"
      style={{ gap: Space.s, paddingTop: Space.xl, paddingBottom: bottomInset }}
    >
      <Text accessibilityRole="header" style={styles.shelfTitle}>
        {t("Fiyat afişi", "Price banner")}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: Space.gutter, gap: Space.m }}
      >
        {INTENTS.filter((intent) => intent.goal !== "image").map((intent) => (
          <IntentTile
            key={intent.id}
            intent={intent}
            width={tile}
            radius={Radius.m}
            onPress={() => onPick(intent)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/** Inline row (no alert) for a recipe or a cut that needs more photos than were picked. */
function MissingPhotos({
  pickError,
  bottom,
  missing,
  onAdd,
  onCancel,
}: {
  pickError: boolean;
  bottom: number;
  missing: number;
  onAdd: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const needed = t(
    `Bu şablon için ${missing} fotoğraf daha lazım.`,
    `Photos still needed for this template: ${missing}.`,
  );
  const text = pickError ? t("Fotoğraf açılamadı.", "Could not open the photo.") + " " + needed : needed;
  // The old Alert was announced by itself; this inline row has to be.
  useAnnounce(text);
  return (
    <View
      testID="missing-photos"
      accessibilityLiveRegion="polite"
      style={[styles.missing, { bottom }]}
    >
      <Text style={styles.missingText} maxFontSizeMultiplier={MaxScale.chrome}>
        {text}
      </Text>
      <Button
        primary
        testID="missing-photos-add"
        label={t(`+${missing} fotoğraf ekle`, `Add photos (+${missing})`)}
        onPress={onAdd}
      />
      <Button
        plain
        testID="missing-photos-cancel"
        label={t("Vazgeç", "Cancel")}
        onPress={onCancel}
      />
    </View>
  );
}

/** Title on the left, one text action on the right. */
function SectionHeader({
  title,
  action,
  onAction,
  testID,
}: {
  title: string;
  action: string;
  onAction: () => void;
  testID?: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={{ flex: 1 }}>
        <Txt title>{title}</Txt>
      </View>
      <HeaderText
        label={action}
        accessibilityLabel={action + ": " + title}
        testID={testID}
        onPress={onAction}
      />
    </View>
  );
}

const GRID_GAP = 6;

export default function Studio() {
  const router = useRouter(),
    t = useT(),
    { width, fontScale } = useWindowDimensions();
  // Read synchronously, so Home opens in its final layout.
  const [recent, setRecent] = useState<Clip[]>(() => {
    try {
      return exportsOf(listSync());
    } catch {
      return [];
    }
  });
  const [workspace, setWorkspace] = useState(() => {
    try { return { drafts: readWorkspaceDrafts(), failure: false }; }
    catch { return { drafts: [] as DraftSummary[], failure: true }; }
  });
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshRun = useRef(0);
  const refreshWorkspace = useCallback(async () => {
    const run = ++refreshRun.current;
    setRefreshing(true);
    let failure = false;
    try {
      const drafts = readWorkspaceDrafts();
      if (run === refreshRun.current) setWorkspace({ drafts, failure: false });
    } catch { failure = true; }
    try {
      const clips = await list();
      if (run === refreshRun.current) setRecent(exportsOf(clips));
    } catch { failure = true; }
    if (run === refreshRun.current) {
      setWorkspace((old) => ({ ...old, failure }));
      setRefreshing(false);
    }
  }, []);
  useFocusEffect(useCallback(() => {
    void refreshWorkspace();
    return () => { refreshRun.current++; };
  }, [refreshWorkspace]));
  const draft = workspace.drafts[0] ?? null;
  useAnnounce(workspace.failure && !refreshing ? t("Projeler güncellenemedi.", "Could not refresh projects.") : null);

  const [latest, ...older] = recent;
  const empty = recent.length === 0;
  // "Fotoğraf seç" is the front door to our best output: up to 8 photos,
  // then the editor on the editorial signature cut (no cut = the default).
  // pickEditorial holds its own one-picker-at-a-time guard.
  const create = () => void pickEditorial("");
  // The cut preview sheet (a cut id), the chooser (the picked photos), and
  // the recipe that still needs photos (an inline row, not an alert).
  const [sheetCut, setSheetCut] = useState<string | null>(null);
  // A recipe card's preview sheet (the card and the sample product on its poster).
  const [sheetVariant, setSheetVariant] = useState<VariantChoice | null>(null);
  const [chooser, setChooser] = useState<string[] | null>(null);
  const [missing, setMissing] = useState<{
    /** Fewest and most photos of the recipe or cut, and how the editor starts once there are enough. */
    min: number;
    max: number;
    start: NonNullable<Parameters<typeof openEditor>[1]["start"]>;
    photos: string[];
  } | null>(null);
  // Loops move only while Home is on screen, near the top, and no sheet is up.
  const [focused, setFocused] = useState(true);
  const [nearTop, setNearTop] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  // The same editor, started on the bundled sample (create.tsx reads
  // `sample`). openEditor has no such param, so a short guard stops a double
  // tap from pushing two editors.
  const sampleTapped = useRef(0);
  // A sample product (Örnek ürünler): its photo, cut-out and own cut.
  const openSampleProduct = (product: SampleProduct) => {
    const now = Date.now();
    if (now - sampleTapped.current < 1000) return;
    sampleTapped.current = now;
    router.push({
      pathname: "/create",
      params: { sample: product.id, editorial: "1", cut: product.cut },
    });
  };
  const sample = () => {
    const now = Date.now();
    if (now - sampleTapped.current < 1000) return;
    sampleTapped.current = now;
    // The hero plays the signature editorial cut, so its sample opens that video
    // (same as vidora://create?sample=1&editorial=1); the classic editor keeps the link without `editorial`.
    router.push({ pathname: "/create", params: { sample: "1", editorial: "1" } });
  };
  // The gallery under the compact hero is on the first screen: its first
  // shelf draws posters right after mount, the others once the seller
  // scrolls (`armed`). The hero video pauses while scrolled out of view.
  const window = useWindowDimensions(),
    insets = useSafeAreaInsets(),
    tabInset = useTabBarInset();
  const heroBottom = compactHeroLayout({
    width: window.width,
    height: window.height,
    safeTop: insets.top,
  }).heroHeight;
  const [armed, setArmed] = useState(false);
  const [heroVisible, setHeroVisible] = useState(true);
  // Stable callbacks (through refs), so the memoised gallery never redraws
  // its 30 cards when Home re-renders.
  const routerNow = useRef(router);
  routerNow.current = router;
  // A card opens the photo library for as many photos as its recipe uses;
  // nothing picked keeps Home. A recipe that needs more (Önce/Sonra: 2) asks
  // for the rest and never starts short. One picker at a time.
  const picking = useRef(false);
  const [pickError, setPickError] = useState(false);
  // Recover the exact user intent (including cut, season or variant) after a picker error.
  const retryPick = useRef<(() => Promise<unknown>) | null>(null);
  useAnnounce(pickError && !missing ? t("Fotoğraf açılamadı.", "Could not open the photo.") : null);
  const pickVariant = useCallback(
    async (variant: RecipeVariant): Promise<boolean | undefined> => {
      if (picking.current) return;
      picking.current = true;
      retryPick.current = null;
      setPickError(false);
      try {
        const photos = await pickProductPhotos(variant.recipe.maxPhotos);
        if (photos.length === 0) return;
        // Too few for this recipe: an inline row asks for the rest (never a
        // blocking alert); the editor never starts short.
        if (missingPhotos(variant.recipe, photos.length) > 0)
          setMissing({
            min: variant.recipe.minPhotos,
            max: variant.recipe.maxPhotos,
            start: { variant: variant.id },
            photos,
          });
        else
          openEditor(routerNow.current, {
            start: { variant: variant.id },
            photos,
          });
        // Photos were picked (the preview sheet closes only then).
        return true;
      } catch (error) {
        diag("gallery photo pick failed", { error });
        retryPick.current = () => pickVariant(variant);
        setPickError(true);
        setSheetVariant(null);
        setSheetCut(null);
      } finally {
        picking.current = false;
      }
    },
    [],
  );
  // A recipe card opens its preview sheet; "Bu şablonu kullan" there starts the photo pick.
  const onPickVariant = useCallback(
    (card: GalleryCard, product: SampleProduct | null) =>
      setSheetVariant({ card, product }),
    [],
  );
  // "+N fotoğraf ekle": the rest of the photos, then the editor.
  const addMissing = async () => {
    if (!missing || picking.current) return;
    picking.current = true;
    setPickError(false);
    try {
      const { min, max, start, photos } = missing;
      const added = await pickProductPhotos(photosMissing(min, photos.length));
      if (added.length === 0) return;
      const all = photos
        .concat(added.filter((uri) => !photos.includes(uri)))
        .slice(0, max);
      if (photosMissing(min, all.length) > 0)
        setMissing({ ...missing, photos: all });
      else {
        setMissing(null);
        openEditor(routerNow.current, { start, photos: all });
      }
    } catch (error) {
      diag("gallery photo pick failed", { error });
      setPickError(true);
      setSheetVariant(null);
      setSheetCut(null);
    } finally {
      picking.current = false;
    }
  };
  // "Örnekle dene" in a card's sheet: the same variant on the product its poster shows
  // (a sample product's id, or "1" for the lavender set).
  const sampleVariant = useCallback((variant: RecipeVariant, product?: SampleProduct | null) => {
    const now = Date.now();
    if (now - sampleTapped.current < 1000) return;
    sampleTapped.current = now;
    routerNow.current.push({
      pathname: "/create",
      params: { sample: product?.id ?? "1", variant: variant.id },
    });
  }, []);
  // An Editoryal card: up to 8 photos, then the editor in editorial mode
  // with that cut. Dismissing the picker keeps Home.
  const pickEditorial = useCallback(async (cut: string, season?: string): Promise<boolean> => {
    if (picking.current) return false;
    picking.current = true;
    retryPick.current = null;
    setPickError(false);
    try {
      const photos = await pickProductPhotos(8);
      if (photos.length === 0) return false;
      const start = { editorial: "1", cut, ...(season ? { season } : {}) };
      // "Fotoğraf seç" (no cut, no season): show only cuts these photos can make.
      if (!cut && !season) setChooser(photos);
      // Use only real sources for the first preview, including for Pro.
      else if (photosMissing(cutMinPhotos(cutById(cut)), photos.length) > 0)
        setMissing({ min: cutMinPhotos(cutById(cut)), max: 8, start, photos });
      else openEditor(routerNow.current, { start, photos });
      return true;
    } catch (error) {
      diag("gallery photo pick failed", { error });
      retryPick.current = () => pickEditorial(cut, season);
      setPickError(true);
      setSheetVariant(null);
      setSheetCut(null);
      return false;
    } finally {
      picking.current = false;
    }
  }, []);
  // A gallery card opens that cut's preview sheet; "Bu kurguyu kullan" picks
  // the photos (the sheet stays under the picker, so cancelling keeps it).
  const onPickEditorial = useCallback((cut: string) => setSheetCut(cut), []);
  const startSheetCut = async (cut: string) => {
    // Only a real pick closes the sheet; cancelling keeps it.
    if (await pickEditorial(cut)) setSheetCut(null);
  };
  const chooseCut = (cut: string) => {
    const photos = chooser;
    setChooser(null);
    if (photos)
      openEditor(routerNow.current, {
        start: { editorial: "1", cut },
        photos,
      });
  };
  // A Sezon card: its cut with the pack dressing, and its sample.
  const onPickSeason = useCallback(
    (cut: string, season: string) => void pickEditorial(cut, season),
    [pickEditorial],
  );
  const sampleSeason = useCallback((cut: string, season: string) => {
    const now = Date.now();
    if (now - sampleTapped.current < 1000) return;
    sampleTapped.current = now;
    routerNow.current.push({
      pathname: "/create",
      params: {
        sample: posterProductForCut(cutById(cut))?.id ?? "1",
        editorial: "1",
        cut,
        season,
      },
    });
  }, []);
  // Its "Örnekle dene": that cut on the bundled sample shots.
  const sampleEditorial = useCallback((cut: string) => {
    const now = Date.now();
    if (now - sampleTapped.current < 1000) return;
    sampleTapped.current = now;
    routerNow.current.push({
      pathname: "/create",
      params: {
        sample: posterProductForCut(cutById(cut))?.id ?? "1",
        editorial: "1",
        cut,
      },
    });
  }, []);
  // The Dergi kapağı card: one photo, then the cover screen (it separates the subject on the phone).
  const pickCover = useCallback(async (): Promise<void> => {
    if (picking.current) return;
    picking.current = true;
    retryPick.current = null;
    setPickError(false);
    try {
      let photo: string | undefined;
      if (QA_COVER) {
        // QA build: a bundled sample photo copied into the cache (the cover screen only takes cache files).
        const sample = (await editorialSample()).photos[QA_COVER - 1];
        const dest = new File(Paths.cache, "vidora-qa-cover.jpg");
        if (dest.exists) dest.delete();
        new File(sample).copy(dest);
        photo = dest.uri;
      } else [photo] = await pickProductPhotos(1);
      if (!photo) return;
      routerNow.current.push({ pathname: "/cover", params: { photo } });
    } catch (error) {
      diag("cover photo pick failed", { error });
      retryPick.current = () => pickCover();
      setPickError(true);
    } finally {
      picking.current = false;
    }
  }, []);
  const onCover = useCallback(() => void pickCover(), [pickCover]);
  const openClip = (clip: Clip) => {
    if (deskOpenGuard("video:" + clip.id))
      router.push({ pathname: "/video", params: { id: clip.id } });
  };
  // Three columns inside the gutters.
  const cell = Math.floor((width - 2 * Space.gutter - 2 * GRID_GAP) / 3);
  // Four small intent tiles in one row; two at large text sizes.
  const columns = fontScale > 1.2 ? 2 : 4;
  const intentGap = columns === 4 ? Space.s : Space.m;
  const intentWidth = Math.floor(
    (width - 2 * Space.gutter - (columns - 1) * intentGap) / columns,
  );

  // One layout: the compact hero (the approved ad and its two ways in; once
  // there are videos, the latest one) and right under it the template
  // gallery's shelves, the first one on the first screen.
  if (SINGLE_FLOW)
    return (
      <View style={[styles.scroll, { paddingBottom: tabInset }]}>
      <ScrollView
        testID="home-scroll"
        style={styles.scroll}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator
        scrollEventThrottle={200}
        onScroll={(event) => {
          const y = event.nativeEvent.contentOffset.y;
          // Same values bail out in React: no re-render while scrolling.
          if (y > 24) setArmed(true);
          setHeroVisible(y < heroBottom);
          // The Editoryal shelf sits under the hero and the sample row (~180 pt).
          setNearTop(y < heroBottom + 600);
        }}
      >
        <CompactHero
          clip={latest}
          onOpen={latest ? () => openClip(latest) : undefined}
          onCreate={create}
          onSample={sample}
          // The signature loop shares the three loop places: it stops under a sheet or another screen.
          playing={heroVisible && focused && !sheetCut && !sheetVariant && !chooser}
          onResume={
            draft
              ? () =>
                  openEditor(router, {
                    draft: { id: draft.id, sourceClip: draft.sourceClip },
                  })
              : undefined
          }
        />
        {(workspace.drafts.length > 0 || workspace.failure) && (
        <StudioWorkspace drafts={workspace.drafts} expanded={expanded}
          onToggle={() => setExpanded((v) => !v)}
          onOpen={(item) => openEditor(router, { draft: { id: item.id, sourceClip: item.sourceClip } })}
          onRefresh={() => void refreshWorkspace()} failure={workspace.failure} refreshing={refreshing} />
        )}
        {darkRevealAvailable() && (
          <Pressable
            accessibilityRole="button"
            onPress={() => { if (deskOpenGuard("cinematic")) router.push("/cinematic"); }}
            testID="home-dark-reveal"
            style={({ pressed }) => [styles.cinema, pressed && Press.media]}
          >
            <Image source={sampleBottle} resizeMode="contain" accessible={false} style={styles.bottle} />
            <View style={{ flex: 1, gap: Space.xs }}>
              <Text style={styles.cinemaTitle}>Dark Reveal</Text>
              <Text style={styles.cinemaDetail}>
                {t("Parfüm", "Perfume")}   ·   10 {t("sn", "sec")}   ·   1080p
              </Text>
            </View>
            <Icon name="chevron.right" color={Theme.accent} size={18} />
          </Pressable>
        )}
        <SampleProductsRow onSample={openSampleProduct} />
        <TemplateGallery
          armed={armed}
          bottomInset={0}
          loops={focused && nearTop && !sheetCut && !sheetVariant && !chooser}
          onPick={onPickVariant}
          onEditorial={onPickEditorial}
          onCover={onCover}
          onSeason={onPickSeason}
          onSeasonSample={sampleSeason}
        />
        {workspace.drafts.length === 0 && !workspace.failure && (
        <StudioWorkspace drafts={workspace.drafts} expanded={expanded}
          onToggle={() => setExpanded((v) => !v)}
          onOpen={(item) => openEditor(router, { draft: { id: item.id, sourceClip: item.sourceClip } })}
          onRefresh={() => void refreshWorkspace()} failure={workspace.failure} refreshing={refreshing} />
        )}
        {/* The classic price banners, after the shelves (drawn once the seller scrolls). */}
        {armed && (
          <ClassicShelf
            bottomInset={Space.l}
            onPick={(intent) =>
              openEditor(router, {
                start: {
                  template: intent.template,
                  ratio: intent.ratio,
                  goal: intent.goal,
                },
              })
            }
          />
        )}
        {!armed && <View style={{ height: Space.l }} />}
      </ScrollView>
      {!missing && pickError && (
        <View style={[styles.pickError, { paddingBottom: Space.l }]}>
          <View accessibilityLiveRegion="polite">
            <Notice text={t("Fotoğraf açılamadı.", "Could not open the photo.")}
              action={{ label: t("Tekrar dene", "Try again"), onPress: () => void retryPick.current?.(), disabled: retryPick.current === null }} />
          </View>
          <Button plain label={t("Kapat", "Close")} onPress={() => { retryPick.current = null; setPickError(false); }} />
        </View>
      )}
      {missing && (
        <MissingPhotos
          pickError={pickError}
          bottom={tabInset - Space.l + Space.s}
          missing={photosMissing(missing.min, missing.photos.length)}
          onAdd={() => void addMissing()}
          onCancel={() => { setMissing(null); setPickError(false); }}
        />
      )}
      <CutSheet
        cut={sheetCut ? cutById(sheetCut) : null}
        onClose={() => setSheetCut(null)}
        onUse={(cut) => void startSheetCut(cut)}
        onSample={(cut) => {
          setSheetCut(null);
          sampleEditorial(cut);
        }}
      />
      <VariantSheet
        choice={sheetVariant}
        onClose={() => setSheetVariant(null)}
        onUse={({ card }) =>
          // Only a real pick closes the sheet; cancelling keeps it (as the cut sheet does).
          void pickVariant(card.variant).then((picked) => {
            if (picked) setSheetVariant(null);
          })
        }
        onSample={({ card, product }) => {
          setSheetVariant(null);
          sampleVariant(card.variant, product);
        }}
      />
      <CutChooser
        visible={chooser !== null}
        photos={chooser ?? NO_PHOTOS}
        onChoose={chooseCut}
        onClose={() => setChooser(null)}
      />
      </View>
    );

  return (
    <Screen title={t("Stüdyo", "Studio")}>
      {latest ? (
        <Showcase
          key={latest.id}
          clip={latest}
          onPress={() => openClip(latest)}
        />
      ) : null}

      <View style={styles.cta}>
        <Button
          primary
          testID="home-create"
          icon={SINGLE_FLOW ? undefined : "video.badge.plus"}
          label={t("Ürün videosu oluştur", "Create a product video")}
          onPress={create}
        />
        {/* Part of the pitch: gone once the seller has made a video. */}
        {empty && !FEATURES.aiStudio && !SINGLE_FLOW && <EdgeFacts />}
      </View>

      <StudioWorkspace drafts={workspace.drafts} expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
        onOpen={(item) => openEditor(router, { draft: { id: item.id, sourceClip: item.sourceClip } })}
        onRefresh={() => void refreshWorkspace()} failure={workspace.failure} refreshing={refreshing} />

      {!SINGLE_FLOW && (
        <View style={styles.section}>
          <SectionHeader
            title={t("Ne yapmak istiyorsun?", "What do you want to make?")}
            action={t("Tüm şablonlar", "All templates")}
            testID="home-all-templates"
            onAction={() =>
              router.push({
                pathname: "/create",
                params: { browse: "templates" },
              })
            }
          />
          <View
            style={[styles.intents, { columnGap: intentGap, rowGap: Space.xl }]}
          >
            {INTENTS.map((intent) => (
              <IntentTile
                key={intent.id}
                intent={intent}
                width={intentWidth}
                radius={columns === 4 ? Radius.s : Radius.m}
                onPress={() =>
                  openEditor(router, {
                    start: {
                      template: intent.template,
                      ratio: intent.ratio,
                      goal: intent.goal,
                    },
                  })
                }
              />
            ))}
          </View>
        </View>
      )}

      {!SINGLE_FLOW && older.length > 0 && (
        <View style={styles.section}>
          <SectionHeader
            title={t("Son videolar", "Recent videos")}
            action={t("Tümü", "All")}
            testID="home-all-videos"
            onAction={() => router.push("/library")}
          />
          <View style={styles.grid}>
            {older.slice(0, 6).map((clip) => {
              const thumb = thumbnailUri(clip);
              const ratio = clipRatio(clip);
              return (
                <Pressable
                  key={clip.id}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    displayName(clip.name),
                    ratioWords(t, ratio),
                    spokenDuration(t, clip.duration),
                  ].join(", ")}
                  onPress={() => openClip(clip)}
                  style={({ pressed }) => [
                    styles.gridCell,
                    { width: cell },
                    pressed && Press.media,
                  ]}
                >
                  {thumb && (
                    <Image
                      accessible={false}
                      accessibilityIgnoresInvertColors
                      source={{ uri: thumb }}
                      resizeMode="cover"
                      style={StyleSheet.absoluteFill}
                    />
                  )}
                  <View style={styles.duration}>
                    <Pill
                      label={
                        ratio !== "9:16"
                          ? `${ratio} · ${formatClock(clip.duration)}`
                          : formatClock(clip.duration)
                      }
                    />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {!SINGLE_FLOW && (
        <View style={styles.section}>
          <Section>
            <Row
              first
              icon="film.stack"
              label={t("Kurgu masası", "Editing desk")}
              detail={t(
                "Kendi videolarını kırp, birleştir, altyazı ekle.",
                "Trim and join your own clips, add captions.",
              )}
              onPress={() => {
                if (deskOpenGuard("desk:new")) router.push("/editor");
              }}
            />
            {FEATURES.aiStudio && (
              <Row
                icon="photo.on.rectangle.angled"
                label={t("AI Stüdyo", "AI Studio")}
                onPress={() => router.push("/engine")}
              />
            )}
          </Section>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: Theme.bg },
  workspace: {
    marginHorizontal: Space.gutter, marginTop: Space.m, marginBottom: Space.xl,
    padding: Space.l, gap: Space.m, borderRadius: Radius.xl,
    backgroundColor: Theme.surface, borderWidth: 1, borderColor: Theme.line,
  },
  workspaceHeader: { flexDirection: "row", alignItems: "center", gap: Space.s },
  workspaceTitle: { ...Type.title, flex: 1, color: Theme.text },
  workspaceCount: { minWidth: 36, minHeight: 36, borderRadius: 18, backgroundColor: Theme.text, alignItems: "center", justifyContent: "center", paddingHorizontal: Space.s },
  workspaceCountText: { ...Type.numeric, fontSize: 15, color: Theme.accent },
  workspaceRow: { flexDirection: "row", alignItems: "center", gap: Space.m, minHeight: 64, backgroundColor: Theme.bg, padding: Space.s, borderRadius: Radius.m },
  workspaceThumb: { width: 48, height: 56, borderRadius: Radius.s, backgroundColor: Theme.raised },
  workspaceCopy: { flex: 1, minWidth: 0, gap: Space.xs },
  workspaceName: { ...Type.body, fontWeight: "700" },
  workspaceDetail: { fontFamily: Face.medium, fontSize: 14, lineHeight: 20, color: Theme.muted },
  workspaceEyebrow: { ...Type.label, color: Theme.muted, marginBottom: Space.s },
  shelfTitle: { ...Type.title, paddingHorizontal: Space.gutter },
  missing: {
    position: "absolute",
    left: Space.gutter,
    right: Space.gutter,
    gap: Space.xs,
    padding: Space.m,
    borderRadius: Radius.m,
    backgroundColor: Theme.surface,
  },
  missingText: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 14,
    lineHeight: 19,
    color: Theme.text,
  },
  pickError: { paddingHorizontal: Space.gutter, paddingTop: Space.m, backgroundColor: Theme.bg },
  cinema: {
    marginHorizontal: Space.gutter, marginVertical: Space.s, paddingHorizontal: Space.l,
    paddingVertical: Space.s, flexDirection: "row", alignItems: "center",
    gap: Space.m, borderRadius: Radius.l, backgroundColor: Theme.text,
    minHeight: 64,
  },
  bottle: { width: 36, height: 48 },
  cinemaTitle: { fontFamily: Face.extra, fontWeight: "800", fontSize: 20, color: Theme.onMedia },
  cinemaDetail: { fontFamily: Face.bold, fontWeight: "700", fontSize: 13, color: Theme.accent },
  compact: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 16,
    paddingHorizontal: Space.gutter,
    paddingBottom: 12,
    backgroundColor: Theme.bg,
  },
  compactPoster: {
    borderRadius: Radius.xl,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  compactBadge: {
    position: "absolute",
    top: 10,
    right: 10,
    backgroundColor: Theme.text,
    borderRadius: Radius.s,
    paddingHorizontal: 7,
    paddingTop: 3,
    paddingBottom: 2,
  },
  compactBadgeText: {
    ...Type.display,
    // 14/17 and 3 pt above line 1; the padding for the marks of İ is added
    // on top of it (and taken back by marginTop), as for the big badge.
    ...displayBox(14, 17, 3, POSTER_SCALE),
    letterSpacing: 0.8,
    color: Theme.bg,
  },
  compactColumn: { flex: 1, gap: Space.m, justifyContent: "space-between" },
  compactClaim: { fontFamily: Face.medium, fontSize: 14, lineHeight: 20, color: Theme.muted },
  compactClaimBold: { fontFamily: Face.bold, fontWeight: "700", color: Theme.text },
  compactActions: { gap: 4, alignItems: "stretch" },
  wideActions: { paddingHorizontal: Space.gutter, paddingBottom: 12 },
  compactHeadline: { ...Type.display, maxWidth: "100%" },
  compactBlock: { alignSelf: "flex-start", maxWidth: "100%", marginTop: 4 },
  compactBlockFill: {
    position: "absolute",
    height: "38%",
    bottom: 0,
    left: -2,
    right: -2,
    backgroundColor: Theme.accent,
  },
  home: { flex: 1, backgroundColor: Theme.surface },
  homePoster: { position: "absolute", top: 0, left: 0 },
  // QA only (poster-diag): tiny and nearly transparent, still in the tree.
  posterDiag: {
    position: "absolute",
    top: 0,
    left: 0,
    width: 4,
    height: 4,
    opacity: 0.08,
    backgroundColor: Theme.text,
  },
  badge: {
    position: "absolute",
    right: Space.gutter,
    backgroundColor: Theme.text,
    borderRadius: Radius.s,
    paddingHorizontal: 11,
    paddingTop: 5,
    paddingBottom: 4,
  },
  badgeText: {
    ...Type.display,
    // 22/26 and 5 pt above line 1 as laid out; the padding for the marks of
    // İ is added on top of it (and taken back by marginTop).
    ...displayBox(22, 26, 5, POSTER_SCALE),
    letterSpacing: 1.3,
    color: Theme.bg,
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Theme.bg,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingTop: Space.xl - 12,
    paddingHorizontal: Space.gutter,
  },
  headline: { ...Type.display, ...displayMetrics(41, POSTER_SCALE) },
  // The accent sits behind the text (never clips it): the block is a
  // padded absolute layer, the text keeps its full line box. Like the mock's
  // inline background it is the font's content area (1.177 em above the
  // baseline of line 2 down to 0.33 em below it), so the dot of the İ sits
  // inside the band. Line 1's baseline is 1.3 pt above the band's top edge.
  block: { alignSelf: "flex-start", marginTop: -3 },
  blockFill: {
    position: "absolute",
    top: -9,
    bottom: 0,
    left: -6,
    right: -6,
    backgroundColor: Theme.accent,
  },
  sheetButton: { marginTop: Space.l },
  sheetLink: { alignItems: "center", marginTop: 6 },
  sheetSample: { marginTop: Space.s },
  claim: {
    ...Type.body,
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 17,
    color: Theme.muted,
    textAlign: "center",
  },
  heroBlock: { gap: Space.s, alignSelf: "center" },
  hero: {
    borderRadius: Radius.xl,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  caption: { gap: 2 },
  captionTitle: {
    color: Theme.text,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "600",
  },
  captionDetail: {
    color: Theme.muted,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
  },
  cta: { gap: Space.m, marginTop: SINGLE_FLOW ? Space.l : Space.s },
  section: { gap: Space.m, marginTop: Space.l },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.m,
  },
  intents: { flexDirection: "row", flexWrap: "wrap" },
  intent: { gap: Space.s },
  intentPicture: {
    width: "100%",
    aspectRatio: 4 / 5,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  intentName: { fontSize: 15, lineHeight: 20, color: Theme.text },
  intentDetail: {
    fontSize: 13,
    lineHeight: 18,
    color: Theme.muted,
    fontVariant: ["tabular-nums"],
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  gridCell: {
    aspectRatio: 3 / 4,
    borderRadius: Radius.s,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  duration: { position: "absolute", right: 6, bottom: 6 },
});
