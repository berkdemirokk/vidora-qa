import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { baseLang } from "../src/i18n/lang";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { randomUUID } from "expo-crypto";
import { Button, Field, Language, MaxScale, Radius, Row, Space, Theme, s, useT, tap } from "../src/ui";
import { usePro } from "../src/pro-context";
import { offerAfterPurchase, offerFreeExport } from "../src/pro";
import { openPaywall } from "../src/studio/open-editor";
import { FEATURES, QA_DIAG } from "../src/config";
import { describeError } from "../src/media";
import {
  BATCH_LIMIT,
  BATCH_NAME_MAX,
  BATCH_PRICE_MAX,
  addPhotos,
  batchProgress,
  createBatch,
  patchItem,
  resumeBatch,
  retryFailed,
  runBatch,
  type BatchItem,
  type BatchQueue,
} from "../src/batch-queue";
import {
  clearBatchQueue,
  discardEditorFile,
  importBatchPhoto,
  loadBatchQueue,
  saveBatchQueue,
  saveEdit,
} from "../src/draft-store";
import { maskMeasurements, type EditState } from "../src/drafts";
import { cancelProductRender, photoPixelSize, prepareProductPhoto, pickProductPhotos, renderProductVideo, type Cutout } from "../src/product";
import { samplePhotoUri } from "../src/sample-photo";
import { SAMPLE_COPY, sampleEditorCutout } from "../src/sample-frames";
import { CATEGORY_BACKDROP } from "../src/backdrops";
import {
  buildEditorialSpec,
  cutById,
  cutDuration,
} from "../src/recipes/editorial";
import { musicFile, musicOptionsForCut } from "../src/music";
import { resolveMusicPattern } from "../src/editor-media";
import { cutLabels } from "../src/cut-ux";
import { brandAccent, brandLogoUri, loadBrandKit, type BrandKit } from "../src/brand-kit";
import { withLogo } from "../src/native-gate";
import { BATCH_CUTS, withKitFont } from "../src/batch-cuts";
import { recordSuccessfulSave } from "../src/review-prompt";

/** Stands for the bundled sample product (the photo picker hangs on CI). */
const SAMPLE_PHOTO = "sample:product";

/** The look every batch video gets: the single flow's default design. */
function defaultState(
  cutout: Cutout,
  photoSize: EditState["photoSize"] | null,
  lang: "tr" | "en",
  sample: boolean,
  cutId: string,
  kit: BrandKit | null,
  photo: string | null,
  /** The seller's own name and price for this photo (the sample brings its copy). */
  own: { name: string; price: string },
): EditState {
  const copy = SAMPLE_COPY[lang];
  return {
    template: "campaign",
    palette: "blush",
    category: "cosmetics",
    styleChosen: false,
    headline: own.name || (sample ? copy.headline : ""),
    price: own.price || (sample ? copy.price : ""),
    badge: sample ? copy.badge : "",
    cta: lang === "en" ? "Order now" : "Hemen sipariş ver",
    store: "",
    music: null,
    preset: "reels",
    quality: "1080p",
    scene: null,
    backdrop: CATEGORY_BACKDROP.cosmetics,
    ownBackdrop: null,
    ownActive: false,
    ratio: "9:16",
    // Brand kit as the single flow stores it (create.tsx).
    fontStyle: kit?.font ?? null,
    oldPrice: sample ? copy.oldPrice : "",
    priceTag: null,
    brandAccent: brandAccent(kit),
    cutout: maskMeasurements(cutout),
    ...(photoSize ? { photoSize } : {}),
    editorial: true,
    aiShots: [],
    editorialCut: cutId,
    ...(photo ? { photo } : {}),
  };
}

/** Toplu video: up to 10 photos, one video each, one at a time. */
export default function Batch() {
  const t = useT(),
    router = useRouter(),
    { lang } = useContext(Language),
    lng = baseLang(lang),
    { isPro, loading: proLoading } = usePro();
  const [queue, setQueue] = useState<BatchQueue | null>(null),
    [running, setRunning] = useState(false),
    [message, setMessage] = useState(""),
    [cutId, setCutId] = useState(BATCH_CUTS[0].id);
  const live = useRef<BatchQueue | null>(null),
    cancelled = useRef(false),
    mounted = useRef(true),
    inRender = useRef(false),
    busy = useRef(false);
  const langRef = useRef<"tr" | "en">(lng);
  langRef.current = lng;
  const cutRef = useRef(cutId);
  cutRef.current = cutId;
  const kitRef = useRef<BrandKit | null>(null);

  const store = useCallback((next: BatchQueue | null) => {
    live.current = next;
    if (mounted.current) setQueue(next);
  }, []);

  // An unfinished queue from an earlier launch comes back (not started).
  useEffect(() => {
    mounted.current = true;
    void loadBrandKit().then((kit) => {
      kitRef.current = kit;
    });
    const saved = loadBatchQueue();
    if (saved) store(resumeBatch(saved));
    return () => {
      mounted.current = false;
      if (busy.current) stop();
    };
  }, [store]);

  const room = BATCH_LIMIT - (queue?.items.length ?? 0);
  const progress = queue ? batchProgress(queue) : null;

  function addToQueue(photos: string[]) {
    const current = live.current;
    const next = current
      ? addPhotos(current, photos, randomUUID)
      : createBatch(randomUUID(), photos, randomUUID);
    try {
      saveBatchQueue(next);
    } catch {
      // Still usable this session.
    }
    store(next);
  }

  async function pick() {
    if (busy.current || running || room <= 0) return;
    busy.current = true;
    try {
      const picked = await pickProductPhotos(room);
      if (!mounted.current || picked.length === 0) return;
      addToQueue(picked.slice(0, room).map((uri) => importBatchPhoto(uri)));
    } catch (error) {
      setMessage(describeError(error, t));
    } finally {
      busy.current = false;
    }
  }

  async function process(item: BatchItem): Promise<string> {
    const sample = item.photo === SAMPLE_PHOTO;
    const photo = sample ? await samplePhotoUri() : item.photo;
    const { cutout: cut, size, whole } = sample
      ? { cutout: await sampleEditorCutout(), size: photo ? await photoPixelSize(photo) : null, whole: false }
      : await prepareProductPhoto(item.photo, true);
    try {
      const kit = kitRef.current ?? (await loadBrandKit());
      const state = defaultState(
        cut,
        size,
        langRef.current,
        sample,
        cutRef.current,
        kit,
        photo === cut.uri ? null : photo,
        { name: (item.name ?? "").trim(), price: (item.price ?? "").trim() },
      );
      const index = (live.current?.items.findIndex((i) => i.id === item.id) ?? 0) + 1;
      const logo = await brandLogoUri(kit);
      const cutUsed = withKitFont(cutById(cutRef.current), kit);
      // The beat the single editor adds (withBeat): the editorial default pattern at the cut's
      // tempo and mood. A beat that cannot be made leaves a silent video, never a failed one.
      const pattern = resolveMusicPattern(null, true);
      const beat = pattern
        ? await musicFile(pattern, cutUsed.bpm, cutDuration(cutUsed), musicOptionsForCut(cutUsed)).catch(() => null)
        : null;
      const spec = withLogo(buildEditorialSpec(
        {
          ai: [null, null, null],
          photos: [photo ?? cut.uri],
          cutouts: [whole ? null : cut.uri],
          sizes: { photos: [size], cutout: state.cutout },
          name: state.headline,
          price: state.price,
          palette: state.palette,
          music: beat ? { uri: beat, volume: 0.8 } : null,
          watermark: false,
          quality: "1080p",
          ratio: "9:16",
          labels: cutLabels(t),
          cta: state.cta,
          lang,
          brandAccent: kit?.accent ?? null,
          logo: !!logo,
        },
        cutUsed,
      ), logo, kit?.logoSize);
      if (cancelled.current) throw new Error("batch-cancelled");
      inRender.current = true;
      const clip = await renderProductVideo(
        spec,
        (state.headline || t("Video", "Video")) + " · " + index + ".mp4",
        () => {},
      );
      try {
        saveEdit(clip.id, state, cut.uri);
      } catch {
        // The video is in the Library; only Düzenle is lost.
      }
      return clip.id;
    } finally {
      inRender.current = false;
      if (cut.uri !== item.photo) discardEditorFile(cut.uri);
    }
  }

  async function start() {
    const current = live.current;
    if (!mounted.current || !current || busy.current) return;
    busy.current = true;
    cancelled.current = false;
    setRunning(true);
    setMessage("");
    try {
      const done = await runBatch(current, {
        process,
        save: saveBatchQueue,
        onChange: store,
        isCancelled: () => cancelled.current,
        describe: (error) => ({
          tr: describeError(error, (tr) => tr),
          en: describeError(error, (_tr, en) => en),
        }),
      });
      store(done);
      if (batchProgress(done).done > 0) {
        tap("action");
        void recordSuccessfulSave();
      }
    } finally {
      busy.current = false;
      if (mounted.current) setRunning(false);
    }
  }
  const startLatest = useRef(start);
  startLatest.current = start;

  /** One Pro gate for the whole batch, up front. */
  function pressStart() {
    if (isPro) return void start();
    offerFreeExport(null);
    offerAfterPurchase(() => void startLatest.current());
    openPaywall(router, "video");
  }

  function stop() {
    cancelled.current = true;
    if (inRender.current) cancelProductRender();
  }

  function clear() {
    if (running) return;
    clearBatchQueue();
    store(null);
  }

  /** A photo's name or price: shown at once, written when the field is left. */
  function editItem(id: string, patch: Pick<BatchItem, "name" | "price">) {
    if (live.current && !running) store(patchItem(live.current, id, patch));
  }
  function persist() {
    if (!live.current) return;
    try {
      saveBatchQueue(live.current);
    } catch {
      // Session only.
    }
  }

  function retry() {
    if (!live.current || running) return;
    const next = retryFailed(live.current);
    try {
      saveBatchQueue(next);
    } catch {
      // Session only.
    }
    store(next);
  }

  function statusText(item: BatchItem): string {
    switch (item.status) {
      case "done":
        return t("Hazır, Kitaplık'ta", "Done, in your Library");
      case "working":
        return t("Hazırlanıyor…", "Working…");
      case "failed":
        // The Turkish text is the dictionary key: every app language reads its own.
        return item.error ? t(item.error.tr, item.error.en) : t("Olmadı", "Failed");
      default:
        return t("Sırada", "Waiting");
    }
  }

  const finished = !!progress && progress.pending === 0 && progress.total > 0;
  return (
    <View style={styles.root}>
      <Stack.Screen
        options={{
          title: t("Toplu video", "Batch"),
          headerLargeTitleEnabled: false,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
      >
        <Text style={s.footnote}>
          {t(
            `En fazla ${BATCH_LIMIT} fotoğraf seç. Her biri sırayla arka plandan ayrılır ve kendi videosu olarak Kitaplık'a kaydedilir. İşlem bitene kadar Vidora'yı açık tut.`,
            `Choose up to ${BATCH_LIMIT} photos. Each is cut out in turn and saved to your Library as its own video. Keep Vidora open until it finishes.`,
          )}
        </Text>
        {!!message && (
          <Text accessibilityLiveRegion="polite" style={s.footnote}>
            {message}
          </Text>
        )}
        {progress && (
          <Text
            testID="batch-progress"
            accessibilityLiveRegion="polite"
            style={s.footnote}
          >
            {t(
              `${progress.done}/${progress.total} hazır` +
                (progress.failed ? `, ${progress.failed} olmadı` : ""),
              `${progress.done}/${progress.total} done` +
                (progress.failed ? `, ${progress.failed} failed` : ""),
            )}
          </Text>
        )}
        <Text style={s.footnote}>{t("Kurgu", "Cut")}</Text>
        <ScrollView
          testID="batch-cuts"
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cuts}
          accessibilityRole="radiogroup"
          accessibilityLabel={t("Kurgu", "Cut")}
        >
          {BATCH_CUTS.map((c) => {
            const on = c.id === cutId;
            return (
              <Pressable
                key={c.id}
                testID={"batch-cut-" + c.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled: running }}
                disabled={running}
                onPress={() => {
                  if (!on) tap("select");
                  setCutId(c.id);
                }}
                style={[styles.cut, on && styles.cutOn]}
              >
                <Text
                  style={[styles.cutText, on && styles.cutTextOn]}
                  maxFontSizeMultiplier={MaxScale.chrome}
                >
                  {t(c.tr, c.en)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={styles.list}>
          {queue?.items.map((item, index) => (
            <View key={item.id}>
              <Row
                testID={"batch-item-" + (index + 1)}
                first={index === 0}
                leading={
                  item.photo === SAMPLE_PHOTO ? undefined : (
                    <Image
                      accessible={false}
                      accessibilityIgnoresInvertColors
                      source={{ uri: item.photo }}
                      resizeMode="cover"
                      style={styles.thumb}
                    />
                  )
                }
                label={item.name?.trim() || t(`Fotoğraf ${index + 1}`, `Photo ${index + 1}`)}
                detail={statusText(item)}
                chevron={false}
              />
              {(item.status === "pending" || item.status === "failed") && !running && (
                // Optional: with them the video opens on the name and closes on name and price.
                <View style={styles.fields}>
                  <View style={styles.nameField}>
                    <Field
                      testID={"batch-name-" + (index + 1)}
                      label={t("Ürün adı", "Product name")}
                      value={item.name ?? ""}
                      maxLength={BATCH_NAME_MAX}
                      returnKeyType="done"
                      onChangeText={(name) => editItem(item.id, { name })}
                      onEndEditing={persist}
                    />
                  </View>
                  <View style={styles.priceField}>
                    <Field
                      testID={"batch-price-" + (index + 1)}
                      label={t("Fiyat", "Price")}
                      value={item.price ?? ""}
                      maxLength={BATCH_PRICE_MAX}
                      returnKeyType="done"
                      onChangeText={(price) => editItem(item.id, { price })}
                      onEndEditing={persist}
                    />
                  </View>
                </View>
              )}
            </View>
          ))}
        </View>
        <View style={styles.buttons}>
          <Button
            testID="batch-pick"
            icon="photo"
            label={t("Fotoğraf seç", "Choose photos")}
            disabled={running || room <= 0 || proLoading}
            onPress={() => void pick()}
          />
          {!!progress && progress.failed > 0 && !running && (
            <Button
              testID="batch-retry"
              label={t("Olmayanları tekrar dene", "Retry the failed ones")}
              onPress={retry}
            />
          )}
          {running ? (
            <Button
              testID="batch-cancel"
              label={t("Durdur", "Stop")}
              onPress={stop}
            />
          ) : (
            <Button
              primary
              testID="batch-start"
              label={
                finished
                  ? t("Bitti", "Finished")
                  : t("Videoları oluştur", "Create videos")
              }
              badge={!isPro && !proLoading ? "PRO" : undefined}
              disabled={!progress || progress.pending === 0 || proLoading}
              onPress={pressStart}
            />
          )}
          {finished && !running && (
            <Button
              testID="batch-clear"
              label={t("Listeyi temizle", "Clear the list")}
              onPress={clear}
            />
          )}
        </View>
      </ScrollView>
      {(FEATURES.screenshotMode || QA_DIAG) && (
        // QA only: the photo picker hangs on the simulator, so this adds the
        // bundled sample product. Invisible, still a 44 pt touch target.
        <Pressable
          testID="batch-add-sample"
          accessibilityRole="button"
          accessibilityLabel="Add sample"
          disabled={running || room <= 0}
          onPress={() => addToQueue([SAMPLE_PHOTO])}
          style={styles.hidden}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Theme.bg },
  content: { padding: Space.gutter, gap: Space.m },
  list: { gap: 0 },
  thumb: { width: 40, height: 40, borderRadius: Radius.s, backgroundColor: Theme.surface },
  fields: { flexDirection: "row", gap: Space.m, paddingBottom: Space.m },
  nameField: { flex: 2 },
  priceField: { flex: 1 },
  cuts: { gap: Space.s },
  cut: {
    minHeight: 44,
    paddingHorizontal: Space.m,
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: Theme.surface,
  },
  cutOn: { backgroundColor: Theme.text },
  cutText: { color: Theme.text, fontSize: 15 },
  cutTextOn: { color: Theme.bg },
  buttons: { gap: Space.s },
  hidden: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    opacity: 0.02,
  },
});
