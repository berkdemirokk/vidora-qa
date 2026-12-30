/**
 * The template gallery: Home's shelves ("Yeni", "İndirim", "Tanıtım") of
 * recipe variant cards, and the editor's Şablon panel in recipe mode (the
 * variants of the same recipe plus the way back to the classic templates).
 *
 * Cards are plain Pressables (never Link asChild: its Slot drops function
 * styles and the tile ends up 0x0, docs/qa/DERSLER.md). Posters are drawn
 * lazily: nothing until Home says the gallery may draw (`armed`), then only
 * the cards a shelf has scrolled near, one frame at a time in the shared
 * renderer queue. A neutral surface shows until a poster is there.
 */
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import {
  GALLERY_CARD,
  galleryShelves,
  variantsOfRecipe,
  type GalleryCard,
} from "../gallery";
import {
  posterProductAt,
  pruneGalleryPosters,
  useGalleryPoster,
  useSeasonPoster,
} from "../gallery-posters";
import type { SampleProduct } from "../sample-products";
import coverSample from "../../assets/cover-sample.jpg";
import { centredCards } from "../cut-ux";
import { CutPicture } from "./cut-loop";
import { clockLabel } from "./flipbook";
import { EDITORIAL_NAME } from "../editorial-flow";
import { hasSubjectMask } from "../product";
import { COVER_DURATION } from "../recipes/dergi-kapagi";
import {
  availableCuts,
  SIGNATURE,
  cutDuration,
  type EditorialCut,
} from "../recipes/editorial";
import { seasonShelf, type SeasonPack } from "../seasons";
import { FILL, usePanelSpace } from "./controls";
import type { RecipeVariant } from "../recipes";
import {
  Face,
  MaxScale,
  Press,
  Radius,
  Space,
  Theme,
  Type,
  spokenDuration,
  tap,
  useT,
} from "../ui";

/** Card width on Home; the poster is 9:16 above the texts. */
const CARD_WIDTH = GALLERY_CARD.width;
const CARD_GAP = GALLERY_CARD.gap;
/** Cards past the last visible one that may already draw their poster. */
const LOOK_AHEAD = 2;

/** "1-5 fotoğraf", or "2 fotoğraf" when both limits are the same. */
function usePhotoRange() {
  const t = useT();
  return useCallback(
    (min: number, max: number) =>
      min === max
        ? t(`${min} fotoğraf`, `${min} photos`)
        : t(`${min}-${max} fotoğraf`, `${min}-${max} photos`),
    [t],
  );
}

const GalleryCardView = memo(function GalleryCardView({
  card,
  draw,
  product,
  single,
  onPick,
}: {
  card: GalleryCard;
  /** True once this card may draw its poster. */
  draw: boolean;
  /** The sample product on the poster (null = the lavender set): the shelf goes round them. */
  product: SampleProduct | null;
  /** The shelf holds one recipe: its title already names it, the card says only the look. */
  single: boolean;
  onPick: (card: GalleryCard, product: SampleProduct | null) => void;
}) {
  const t = useT(),
    photoRange = usePhotoRange();
  const { variant, recipe } = card;
  const uri = useGalleryPoster(variant, draw, product);
  const name = t(recipe.tr, recipe.en),
    look = t(variant.tr, variant.en),
    photos = photoRange(card.minPhotos, card.maxPhotos);
  return (
    <View style={styles.card}>
      <Pressable
        testID={"gallery-" + variant.id}
        accessibilityRole="button"
        accessibilityLabel={[
          name,
          look,
          photos,
          spokenDuration(t, card.seconds),
        ].join(", ")}
        accessibilityHint={t(
          "Şablonun önizlemesini aç.",
          "Open a preview of this template.",
        )}
        onPress={() => onPick(card, product)}
        style={({ pressed }) => [styles.cardPress, pressed && Press.media]}
      >
        <View style={styles.poster}>
          {uri ? (
            <Image
              accessible={false}
              accessibilityIgnoresInvertColors
              source={{ uri }}
              resizeMode="cover"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
        </View>
        {/* The look leads: the recipe's name three times in a row said nothing (QA run 46).
            The sample link lives in the preview sheet the card opens, once. */}
        <View style={styles.texts}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.name}
          >
            {look}
          </Text>
          {single ? null : (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={MaxScale.chrome}
              style={styles.detail}
            >
              {name}
            </Text>
          )}
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.detail}
          >
            {photos + " · " + card.clock}
          </Text>
        </View>
      </Pressable>
    </View>
  );
});

/**
 * How many cards of a shelf may draw: the ones on screen plus a few ahead.
 * It only grows, so a poster once asked for is never dropped.
 */
function useShelfReach(): [
  number,
  (event: NativeSyntheticEvent<NativeScrollEvent>) => void,
] {
  const { width } = useWindowDimensions();
  const step = CARD_WIDTH + CARD_GAP;
  const [reach, setReach] = useState(
    () => Math.ceil(width / step) + LOOK_AHEAD - 1,
  );
  const reachNow = useRef(reach);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = event.nativeEvent.contentOffset.x;
    const next = Math.ceil((x + width) / step) + LOOK_AHEAD - 1;
    if (next > reachNow.current) {
      reachNow.current = next;
      setReach(next);
    }
  };
  return [reach, onScroll];
}

function Shelf({
  title,
  cards,
  armed,
  onPick,
}: {
  title: string;
  cards: GalleryCard[];
  armed: boolean;
  onPick: (card: GalleryCard, product: SampleProduct | null) => void;
}) {
  const [reach, onScroll] = useShelfReach();
  const single = cards.every((c) => c.recipe.id === cards[0]?.recipe.id);
  return (
    <View style={styles.shelf}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={MaxScale.chrome}
        style={styles.shelfTitle}
      >
        {title}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        onScroll={onScroll}
        scrollEventThrottle={100}
      >
        {cards.map((card, i) => (
          <GalleryCardView
            key={card.variant.id}
            card={card}
            draw={armed && i < reach}
            product={posterProductAt(i)}
            single={single}
            onPick={onPick}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * One Editoryal card: a cut of the editorial video. A tap opens the cut's
 * preview sheet (which has "Bu kurguyu kullan" and "Örnekle dene"); the
 * centred cards play a short muted loop.
 */
const EditorialCardView = memo(function EditorialCardView({
  cut,
  draw,
  playing,
  onPick,
}: {
  cut: EditorialCut;
  draw: boolean;
  /** One of the centred cards: its short loop moves. */
  playing: boolean;
  onPick: (cut: string) => void;
}) {
  const t = useT(),
    photoRange = usePhotoRange();
  const seconds = cutDuration(cut);
  const name = t(cut.tr, cut.en),
    about = t(cut.about.tr, cut.about.en),
    photos = photoRange(1, 8);
  // The signature cut keeps the card's first test ids.
  const suffix = cut.id === SIGNATURE.id ? "" : "-" + cut.id;
  return (
    <View style={styles.card}>
      <Pressable
        testID={"gallery-editorial" + suffix}
        accessibilityRole="button"
        accessibilityLabel={[
          name,
          about,
          photos,
          spokenDuration(t, seconds),
        ].join(", ")}
        accessibilityHint={t(
          "Kurgunun önizlemesini aç.",
          "Open a preview of this cut.",
        )}
        onPress={() => onPick(cut.id)}
        style={({ pressed }) => [styles.cardPress, pressed && Press.media]}
      >
        <View style={styles.poster}>
          <CutPicture cut={cut} draw={draw} playing={playing} />
        </View>
        <View style={styles.texts}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.name}
          >
            {name}
          </Text>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.detail}
          >
            {photos + " · " + clockLabel(seconds)}
          </Text>
        </View>
      </Pressable>
    </View>
  );
});

/**
 * The first shelf, "Editoryal": the editorial video's cuts (AI shots + the
 * seller's photos). A card opens that cut's preview sheet (cut-sheet.tsx),
 * which starts the photo pick (up to 8) or the bundled sample. Its posters
 * draw right away; the two cards nearest the middle play a short loop.
 */
function EditorialShelf({
  loops,
  onPick,
  onCover,
}: {
  /** False while Home is covered or scrolled away: nothing moves. */
  loops: boolean;
  onPick: (cut: string) => void;
  /** The Dergi kapağı card; absent on a build that cannot separate a subject. */
  onCover?: () => void;
}) {
  const t = useT(),
    { width } = useWindowDimensions();
  const [reach, onReach] = useShelfReach();
  // The cover card takes the third place: on the first screen of every iPhone
  // (the QA flows look for it by scrolling down only), never a shelf of its own.
  const coverAt = onCover ? Math.min(COVER_PLACE, availableCuts().length) : -1;
  const count = availableCuts().length + (onCover ? 1 : 0);
  const [centre, setCentre] = useState(() =>
    centredCards(0, width, CARD_WIDTH, CARD_GAP, Space.gutter, count),
  );
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    onReach(event);
    const next = centredCards(
      event.nativeEvent.contentOffset.x,
      width,
      CARD_WIDTH,
      CARD_GAP,
      Space.gutter,
      count,
    );
    // Same cards: no re-render while scrolling.
    setCentre((now) =>
      now.length === next.length && now.every((v, i) => v === next[i])
        ? now
        : next,
    );
  };
  return (
    <View style={styles.shelf}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={MaxScale.chrome}
        style={styles.shelfTitle}
      >
        {t(EDITORIAL_NAME.tr, EDITORIAL_NAME.en)}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        onScroll={onScroll}
        scrollEventThrottle={100}
      >
        {availableCuts().map((cut, i) => {
          // Its place in the row, the cover card counted.
          const place = coverAt >= 0 && i >= coverAt ? i + 1 : i;
          return [
            i === coverAt && onCover ? (
              <CoverCard key="cover" onPick={onCover} />
            ) : null,
            <EditorialCardView
              key={cut.id}
              cut={cut}
              draw={place < reach}
              playing={loops && centre.includes(place)}
              onPick={onPick}
            />,
          ];
        })}
      </ScrollView>
    </View>
  );
}

/** One Sezon card: the pack's colours and hook; opens that cut with the pack dressing. */
function SeasonCardView({
  pack,
  active,
  draw,
  testID,
  onPick,
  onSample,
}: {
  pack: SeasonPack;
  active: boolean;
  /** True once the card may draw its poster. */
  draw: boolean;
  testID: string;
  onPick: (cut: string, season: string) => void;
  onSample: (cut: string, season: string) => void;
}) {
  const t = useT(),
    photoRange = usePhotoRange();
  const name = t(pack.tr, pack.en),
    hook = t(pack.hook.tr, pack.hook.en);
  // The pack's cut on its sample product, dressed (what "Örnekle dene" opens).
  const uri = useSeasonPoster(pack, draw);
  return (
    <View style={styles.card}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={[name, hook, photoRange(1, 8)].join(", ")}
        accessibilityHint={t(
          "Fotoğraflarını seç, video hazırlansın.",
          "Choose your photos to make the video.",
        )}
        onPress={() => onPick(pack.cut, pack.id)}
        style={({ pressed }) => [styles.cardPress, pressed && Press.media]}
      >
        <View style={[styles.poster, { backgroundColor: pack.backdrop.bottom }]}>
          {uri ? (
            <Image
              accessible={false}
              accessibilityIgnoresInvertColors
              source={{ uri }}
              resizeMode="cover"
              style={StyleSheet.absoluteFill}
            />
          ) : (
            // Until the poster is drawn (or when it cannot be): the pack's colours, the
            // hook whole inside the top half in an ink that reads on it (never on the seam).
            <View style={[styles.seasonTop, { backgroundColor: pack.backdrop.top }]}>
              <Text
                maxFontSizeMultiplier={MaxScale.chrome}
                style={[styles.seasonHook, { color: readableOn(pack.backdrop.top) }]}
              >
                {hook}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.texts}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.name}
          >
            {name}
          </Text>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.detail}
          >
            {active ? t("Tam zamanı", "In season now") : photoRange(1, 8)}
          </Text>
        </View>
      </Pressable>
      <Pressable
        testID={"season-sample-" + pack.id}
        accessibilityRole="button"
        accessibilityLabel={t("Örnekle dene", "Try a sample") + ": " + name}
        onPress={() => onSample(pack.cut, pack.id)}
        hitSlop={{ top: 4, bottom: 4 }}
        style={({ pressed }) => [styles.sample, pressed && Press.text]}
      >
        <Text maxFontSizeMultiplier={MaxScale.chrome} style={styles.sampleText}>
          {t("Örnekle dene", "Try a sample")}
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * The "Sezon" shelf: the six seasonal packs, always browsable; the pack whose
 * date window contains today (device calendar) comes first.
 */
function SeasonShelf({
  armed,
  onPick,
  onSample,
}: {
  /** The seller has scrolled: the posters may draw. */
  armed: boolean;
  onPick: (cut: string, season: string) => void;
  onSample: (cut: string, season: string) => void;
}) {
  const t = useT();
  // Read once per mount: the order only changes with the date.
  const cards = useMemo(() => seasonShelf(new Date()), []);
  return (
    <View testID="shelf-season" style={styles.shelf}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={MaxScale.chrome}
        style={styles.shelfTitle}
      >
        {t("Sezon", "Seasons")}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {cards.map((c) => (
          <SeasonCardView
            key={c.pack.id}
            pack={c.pack}
            active={c.active}
            draw={armed}
            testID={c.testID}
            onPick={onPick}
            onSample={onSample}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/** The cover card's place in the Editoryal shelf (0-based). */
const COVER_PLACE = 2;

/** Ink or paper, whichever reads on `hex` ("#RRGGBB"); ink when it cannot be read. */
function readableOn(hex: string): string {
  const n = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0xffffff;
  const luma =
    (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return luma > 0.55 ? Theme.text : Theme.onMedia;
}

/**
 * The "Dergi kapağı" card (magazine cover) in the Editoryal shelf: opens the photo library for one
 * photo, then the cover screen. Only drawn on builds that can separate a subject (`hasSubjectMask()`),
 * so an old native build never offers it. The poster is a bundled cover the engine drew from the
 * lavender sample (assets/cover-sample.jpg, 4:5, shown whole).
 */
function CoverCard({ onPick }: { onPick: () => void }) {
  const t = useT(),
    photoRange = usePhotoRange();
  const name = t("Dergi kapağı", "Magazine cover"),
    detail =
      photoRange(1, 1) + " · 0:" + String(COVER_DURATION).padStart(2, "0");
  return (
    <View style={styles.card}>
      <Pressable
        testID="gallery-cover"
        accessibilityRole="button"
        accessibilityLabel={[name, detail].join(", ")}
        accessibilityHint={t(
          "Bir fotoğraf seç, kapak ve Reels hazırlansın.",
          "Choose a photo to make the cover and Reel.",
        )}
        onPress={onPick}
        style={({ pressed }) => [styles.cardPress, pressed && Press.media]}
      >
        <View style={[styles.poster, styles.coverPoster]}>
          <Image
            accessible={false}
            accessibilityIgnoresInvertColors
            source={coverSample}
            resizeMode="cover"
            // FILL plus numbers: a bundled asset's own size never leaks in (controls.tsx).
            style={[FILL, styles.coverImage]}
          />
        </View>
        <View style={styles.texts}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.name}
          >
            {name}
          </Text>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MaxScale.chrome}
            style={styles.detail}
          >
            {detail}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

/**
 * Home's shelves. The first shelf is on Home's first screen and draws its
 * posters right after mount; `armed` lets the other shelves draw (Home turns
 * it on when the seller scrolls). `bottomInset` keeps the last shelf clear of
 * the tab bar. Memoised: Home re-renders never redraw the 30 cards (the
 * callbacks Home passes are stable).
 */
export const TemplateGallery = memo(function TemplateGallery({
  armed,
  bottomInset,
  loops,
  onPick,
  onEditorial,
  onCover,
  onSeason,
  onSeasonSample,
}: {
  armed: boolean;
  bottomInset: number;
  /** The centred Editoryal cards may play their loops. */
  loops: boolean;
  /** A recipe card (opens its preview sheet), with the sample product its poster shows. */
  onPick: (card: GalleryCard, product: SampleProduct | null) => void;
  /** An Editoryal card (opens that cut's preview sheet), with the cut id. */
  onEditorial: (cut: string) => void;
  /** The Dergi kapağı card (one photo, then the cover screen). */
  onCover: () => void;
  /** A Sezon card and its "Örnekle dene": the cut id and the pack id. */
  onSeason: (cut: string, season: string) => void;
  onSeasonSample: (cut: string, season: string) => void;
}) {
  const t = useT();
  const [goal, setGoal] = useState<"all" | "editorial" | "season" | "new" | "sale" | "intro">("all");
  const goals = [
    { id: "all" as const, label: t("Tümü", "All") },
    { id: "editorial" as const, label: t(EDITORIAL_NAME.tr, EDITORIAL_NAME.en) },
    { id: "new" as const, label: t("Yeni", "New") },
    { id: "sale" as const, label: t("İndirim", "Sale") },
    { id: "intro" as const, label: t("Tanıtım", "Showcase") },
    { id: "season" as const, label: t("Sezon", "Seasons") },
  ];
  // Older posters go once the gallery is on screen (never during render).
  useEffect(() => {
    pruneGalleryPosters();
  }, []);
  return (
    <View
      testID="template-gallery"
      style={[styles.gallery, { paddingBottom: bottomInset }]}
    >
      <View style={styles.discovery}>
        <Text accessibilityRole="header" style={styles.discoveryTitle}>{t("Şablonlar", "Templates")}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} accessibilityRole="tablist">
          {goals.map((item) => (
            <Pressable key={item.id} testID={`gallery-filter-${item.id}`}
              accessibilityRole="tab" accessibilityState={{ selected: goal === item.id }}
              onPress={() => setGoal(item.id)}
              style={({ pressed }) => [styles.filter, goal === item.id && styles.filterOn, pressed && Press.media]}>
              <Text style={[styles.filterText, goal === item.id && styles.filterTextOn]}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      {(goal === "all" || goal === "editorial") && (
        <EditorialShelf
          loops={loops}
          onPick={onEditorial}
          onCover={hasSubjectMask() ? onCover : undefined}
        />
      )}
      {(goal === "all" || goal === "season") && <SeasonShelf armed={armed || goal === "season"} onPick={onSeason} onSample={onSeasonSample} />}
      {galleryShelves().filter((shelf) => goal === "all" || shelf.id === goal).map((shelf, i) => (
        <Shelf
          key={shelf.id}
          title={t(shelf.tr, shelf.en)}
          cards={shelf.cards}
          armed={i === 0 || armed}
          onPick={onPick}
        />
      ))}
    </View>
  );
});

/** Height of the editor panel's switch row ("Klasik şablonlar"). */
export const VARIANT_SWITCH_HEIGHT = 44 + Space.xs;

/**
 * The Şablon panel in recipe mode: the five looks (palette and type) of the
 * same recipe, and "Klasik şablonlar" to go back to the three templates.
 */
export function VariantChoicePanel({
  variant,
  onVariant,
  onClassic,
  disabled,
  header,
  headerHeight = 0,
}: {
  variant: RecipeVariant;
  onVariant: (id: string) => void;
  onClassic: () => void;
  disabled: boolean;
  /** The photo strip, shown above the looks; `headerHeight` is its height. */
  header?: ReactNode;
  headerHeight?: number;
}) {
  const t = useT(),
    space = usePanelSpace(),
    { fontScale } = useWindowDimensions();
  const looks = variantsOfRecipe(variant.recipe.id);
  // The tiles shrink so strip, looks and the switch row fit the panel.
  const caption = 16 * Math.min(fontScale, MaxScale.chrome) + Space.xs,
    room =
      space === undefined
        ? undefined
        : space - headerHeight - VARIANT_SWITCH_HEIGHT - caption - Space.m,
    width =
      room === undefined
        ? LOOK_WIDTH
        : Math.max(40, Math.min(LOOK_WIDTH, Math.floor((room * 9) / 16)));
  return (
    <View>
      {header}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.looks}
        accessibilityRole="radiogroup"
        accessibilityLabel={t(variant.recipe.tr, variant.recipe.en)}
      >
        {looks.map((look) => (
          <LookTile
            key={look.id}
            look={look}
            width={width}
            selected={look.id === variant.id}
            disabled={disabled}
            onPress={() => {
              if (look.id !== variant.id) tap("select");
              onVariant(look.id);
            }}
          />
        ))}
      </ScrollView>
      <Pressable
        testID="template-classic"
        accessibilityRole="button"
        disabled={disabled}
        onPress={onClassic}
        style={({ pressed }) => [
          styles.switchRow,
          pressed && Press.text,
          disabled && { opacity: 0.4 },
        ]}
      >
        <Text maxFontSizeMultiplier={MaxScale.chrome} style={styles.switchText}>
          {t("Klasik şablonlar", "Classic templates")}
        </Text>
      </Pressable>
    </View>
  );
}

/** The editor's way back from a classic template to the recipe it came from. */
export function RecipeReturn({
  variant,
  onPress,
  disabled,
}: {
  variant: RecipeVariant;
  onPress: () => void;
  disabled: boolean;
}) {
  const t = useT();
  const name = t(variant.recipe.tr, variant.recipe.en);
  return (
    <Pressable
      testID="template-recipe-return"
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.switchRow,
        pressed && Press.text,
        disabled && { opacity: 0.4 },
      ]}
    >
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MaxScale.chrome}
        style={styles.switchText}
      >
        {t(`${name} şablonuna dön`, `Back to ${name}`)}
      </Text>
    </Pressable>
  );
}

const LOOK_WIDTH = 72;

function LookTile({
  look,
  width,
  selected,
  disabled,
  onPress,
}: {
  look: RecipeVariant;
  width: number;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useT();
  // Sample posters of this look (the gallery's cached ones).
  const uri = useGalleryPoster(look, true);
  const name = t(look.tr, look.en);
  return (
    <Pressable
      testID={"variant-" + look.id}
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.look,
        { width },
        pressed && Press.media,
        disabled && { opacity: 0.4 },
      ]}
    >
      <View
        style={[
          styles.lookPoster,
          { width, height: Math.round((width * 16) / 9) },
        ]}
      >
        {uri ? (
          <Image
            accessible={false}
            accessibilityIgnoresInvertColors
            source={{ uri }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {selected && <View style={styles.ring} />}
      </View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MaxScale.chrome}
        style={[styles.lookName, selected && styles.lookNameOn]}
      >
        {name}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  discovery: { gap: Space.m, paddingTop: Space.s },
  discoveryTitle: { ...Type.display, paddingHorizontal: Space.gutter, fontSize: 26, lineHeight: 34 },
  filters: { gap: Space.s, paddingHorizontal: Space.gutter, paddingBottom: Space.xs },
  filter: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: Space.l, paddingVertical: Space.s, backgroundColor: Theme.surface, borderRadius: Radius.m, borderWidth: 1, borderColor: Theme.line },
  filterOn: { backgroundColor: Theme.text, borderColor: Theme.text },
  filterText: { fontFamily: Face.bold, fontSize: 14, fontWeight: "700", color: Theme.text },
  filterTextOn: { color: Theme.accent },
  gallery: {
    backgroundColor: Theme.bg,
    paddingTop: Space.l,
    gap: Space.xl,
  },
  shelf: { gap: Space.s },
  shelfTitle: { ...Type.title, paddingHorizontal: Space.gutter },
  row: { paddingHorizontal: Space.gutter, gap: CARD_GAP },
  card: { width: CARD_WIDTH },
  cardPress: { width: CARD_WIDTH, gap: Space.s },
  poster: {
    width: CARD_WIDTH,
    height: Math.round((CARD_WIDTH * 16) / 9),
    borderRadius: Radius.m,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  coverPoster: { backgroundColor: Theme.text },
  // The 4:5 cover whole, centred in the 9:16 poster (ink above and below, like a magazine on a dark table).
  coverImage: {
    top: Math.round((Math.round((CARD_WIDTH * 16) / 9) - (CARD_WIDTH * 5) / 4) / 2),
    width: CARD_WIDTH,
    height: Math.round((CARD_WIDTH * 5) / 4),
  },
  seasonTop: {
    height: "50%",
    alignItems: "center",
    justifyContent: "center",
  },
  seasonHook: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 16,
    lineHeight: 21,
    textAlign: "center",
    paddingHorizontal: 10,
  },
  texts: { gap: 1 },
  name: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 15,
    lineHeight: 20,
    color: Theme.text,
  },
  detail: {
    fontFamily: Face.medium,
    fontWeight: "500",
    fontSize: 13,
    lineHeight: 18,
    color: Theme.muted,
    fontVariant: ["tabular-nums"],
  },
  sample: { minHeight: 44, justifyContent: "center" },
  sampleText: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 18,
    color: Theme.text,
    textDecorationLine: "underline",
  },
  looks: {
    flexDirection: "row",
    gap: Space.s,
    paddingHorizontal: Space.gutter,
    paddingTop: Space.xs,
    paddingBottom: Space.s,
  },
  look: { gap: Space.xs, alignItems: "center" },
  lookPoster: {
    borderRadius: Radius.s,
    overflow: "hidden",
    backgroundColor: Theme.raised,
  },
  ring: {
    ...StyleSheet.absoluteFill,
    borderRadius: Radius.s,
    borderWidth: 2,
    borderColor: Theme.text,
  },
  lookName: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 16,
    color: Theme.muted,
    textAlign: "center",
  },
  lookNameOn: { color: Theme.text, fontWeight: "800" },
  switchRow: {
    minHeight: 44,
    marginBottom: Space.xs,
    justifyContent: "center",
    alignItems: "center",
  },
  switchText: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 15,
    lineHeight: 20,
    color: Theme.text,
    textDecorationLine: "underline",
  },
});
