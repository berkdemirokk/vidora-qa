import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { File, Paths } from "expo-file-system";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  LocalizedError,
  addFileToPhotos,
  describeError,
  remove as removeClip,
  type Clip,
} from "../src/media";
import { QA_COVER_CONTROL, QA_MASK, QA_SLOW_RENDER } from "../src/config";
import { offerAfterPurchase, offerFreeExport } from "../src/pro";
import {
  createRenderWatchdog,
  monotonicNow,
  stallBudgetMs,
} from "../src/render-watchdog";
import { diag } from "../src/diag";
import { musicFile } from "../src/music";
import { usePro } from "../src/pro-context";
import {
  cancelProductRender,
  cutOut,
  discardSubjectMask,
  ensureSubjectMask,
  hasSubjectMask,
  imageInfo,
  makeSubjectMask,
  renderProductVideo,
  saveStill,
  type Cutout,
  type SubjectInfo,
} from "../src/product";
import {
  COVER_DURATION,
  COVER_STILL_TIME,
  PLAIN_EDGE_MIN,
  buildCoverSpec,
  coverTitle,
  type CoverInput,
  type CoverMode,
  type CoverWarning,
} from "../src/recipes/dergi-kapagi";
import { openPaywall } from "../src/studio/open-editor";
import { ensurePhotosAccess } from "../src/studio/still";
import {
  Button,
  Choice,
  Field,
  Icon,
  Notice,
  ProgressBar,
  Screen,
  Space,
  Theme,
  Txt,
  useBottomInset,
  useT,
} from "../src/ui";

/** The photo Home picked: a file in the app's cache (never a path with ".."), else null. */
function coverPhoto(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const prefix = Paths.cache.uri;
  return typeof raw === "string" &&
    raw.startsWith(prefix) &&
    raw.length > prefix.length &&
    !raw.includes("..")
    ? raw
    : null;
}

const STILL_PREVIEW_WIDTH = 540;

/**
 * Dergi kapağı (magazine cover): one photo, a huge title behind the person or product, a 4:5 still
 * for the feed and an 8 s Reel. The subject is separated on the phone (nothing is uploaded); the
 * layout comes from src/recipes/dergi-kapagi.ts. Needs the native build with `subjectMask`:
 * without it Home never shows the card and this screen only says the app must be updated.
 */
export default function CoverScreen() {
  const params = useLocalSearchParams<{ photo?: string }>(),
    router = useRouter(),
    t = useT(),
    { isPro } = usePro(),
    { width, height } = useWindowDimensions(),
    bottomInset = useBottomInset();
  const supported = hasSubjectMask();
  const photo = coverPhoto(params.photo);
  const [stage, setStage] = useState<"mask" | "ready" | "failed">("mask"),
    [subject, setSubject] = useState<SubjectInfo | null>(null),
    [cutout, setCutout] = useState<Cutout | null>(null),
    [photoSize, setPhotoSize] = useState<{ width: number; height: number } | null>(null),
    [mode, setMode] = useState<CoverMode>("photo"),
    [title, setTitle] = useState(""),
    [kicker, setKicker] = useState(""),
    [price, setPrice] = useState(""),
    [cta, setCta] = useState(""),
    [reelRatio, setReelRatio] = useState<"9:16" | "4:5">("9:16"),
    [expanded, setExpanded] = useState(false),
    [working, setWorking] = useState(false),
    [busy, setBusy] = useState<"still" | "reel" | null>(null),
    [progress, setProgress] = useState(0),
    [cancelling, setCancelling] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const alive = useRef(true),
    subjectNow = useRef<SubjectInfo | null>(null),
    cutoutNow = useRef<Cutout | null>(null),
    previewNow = useRef<string | null>(null),
    previewRound = useRef(0),
    busyNow = useRef<"still" | "reel" | null>(null),
    cancelledRef = useRef(false),
    stalledRef = useRef(false),
    today = useRef(new Date());
  const [watchdog] = useState(() =>
    createRenderWatchdog({ now: monotonicNow, cancelAfterMs: stallBudgetMs(QA_SLOW_RENDER) }),
  );
  subjectNow.current = subject;
  cutoutNow.current = cutout;
  busyNow.current = busy;

  // Separate the subject once. A product on a plain backdrop also gets its cut-out (Ürün mode).
  useEffect(() => {
    alive.current = true;
    if (!supported || !photo) return;
    void (async () => {
      try {
        const info = await imageInfo(photo).catch(() => null);
        if (alive.current && info) setPhotoSize({ width: info.width, height: info.height });
        const found = await makeSubjectMask(photo, QA_MASK ?? "auto");
        if (!alive.current) {
          discardSubjectMask(found);
          return;
        }
        setSubject(found);
        if (found && found.method !== "person" && found.plainEdge >= PLAIN_EDGE_MIN) {
          try {
            const made = await cutOut(photo);
            if (alive.current) {
              setCutout(made);
              setMode("product");
            } else removeFile(made.uri);
          } catch (e) {
            diag("cover cut-out failed", { error: e });
          }
        }
        if (alive.current) setStage("ready");
      } catch (e) {
        if (alive.current) {
          setError(describeError(e, t));
          setStage("failed");
        }
      }
    })();
    return () => {
      alive.current = false;
      discardSubjectMask(subjectNow.current);
      if (cutoutNow.current) removeFile(cutoutNow.current.uri);
      if (previewNow.current) removeFile(previewNow.current);
      if (busyNow.current === "reel") {
        cancelledRef.current = true;
        cancelProductRender();
      }
    };
    // Once per photo; `t` only words an error.
  }, [supported, photo]);

  const input = useMemo<CoverInput | null>(
    () =>
      photo
        ? {
            photo,
            cutout: cutout?.uri ?? null,
            ...(photoSize ? { photoSize } : {}),
            ...(cutout ? { cutoutSize: { width: cutout.width, height: cutout.height } } : {}),
            title,
            kicker,
            price,
            cta,
            ratio: "4:5",
            mode,
            date: today.current,
            quality: "1080p",
            watermark: !isPro,
          }
        : null,
    [photo, cutout, photoSize, title, kicker, price, cta, mode, isPro],
  );
  /** The 4:5 still as it would be saved now; also tells which notes to show. */
  const still = useMemo(
    () =>
      supported && input && stage === "ready"
        ? buildCoverSpec(input, subject, { motion: false })
        : null,
    [supported, input, subject, stage],
  );

  const [frame, setFrame] = useState<{ uri: string; still: typeof still } | null>(null);
  const preview = frame?.uri ?? null;
  const closePreview = () => setExpanded(false);

  // A small preview of the still, redrawn shortly after each change.
  useEffect(() => {
    if (!still || busy) return;
    const round = ++previewRound.current;
    const timer = setTimeout(() => {
      setWorking(true);
      void saveStill(still.spec, {
        time: COVER_STILL_TIME,
        format: "jpg",
        width: STILL_PREVIEW_WIDTH,
      })
        .then((made) => {
          if (!alive.current || round !== previewRound.current) {
            removeFile(made.uri);
            return;
          }
          const old = previewNow.current;
          previewNow.current = made.uri;
          setFrame({ uri: made.uri, still });
          if (old) removeFile(old);
        })
        .catch((e: unknown) => {
          if (alive.current && round === previewRound.current)
            diag("cover preview failed", { error: e });
        })
        .finally(() => {
          if (alive.current && round === previewRound.current) setWorking(false);
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [still, busy]);

  /** The mask, made again when its file is gone (cache cleared); null when nothing separates. */
  const currentSubject = useCallback(async (): Promise<SubjectInfo | null> => {
    if (!photo || !subjectNow.current) return subjectNow.current;
    const fresh = await ensureSubjectMask(photo, subjectNow.current);
    if (fresh && fresh !== subjectNow.current) setSubject(fresh);
    return fresh;
  }, [photo]);

  const pickMode = useCallback(
    async (next: CoverMode) => {
      setError("");
      if (next === "product" && !cutoutNow.current && photo) {
        setWorking(true);
        try {
          const made = await cutOut(photo);
          if (!alive.current) {
            removeFile(made.uri);
            return;
          }
          setCutout(made);
        } catch (e) {
          if (alive.current) {
            setError(describeError(e, t));
            setWorking(false);
          }
          return;
        }
      }
      if (alive.current) setMode(next);
    },
    [photo, t],
  );

  // A render that sends no sign of life is cancelled (same rule as the editor, src/render-watchdog).
  useEffect(() => {
    if (busy !== "reel") return;
    const timer = setInterval(() => {
      if (watchdog.check().cancel) {
        stalledRef.current = true;
        cancelProductRender();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [busy, watchdog]);

  async function saveCover() {
    if (!input || busy) return;
    setBusy("still");
    setError("");
    setMessage("");
    try {
      await ensurePhotosAccess();
      const fresh = await currentSubject();
      const built = buildCoverSpec(input, fresh, { motion: false });
      const made = await saveStill(built.spec, {
        time: COVER_STILL_TIME,
        format: "jpg",
        width: 1080,
      });
      try {
        await addFileToPhotos(made.uri);
      } finally {
        removeFile(made.uri);
      }
      // QA only: the same cover with the title in front, to diff against the behind layout.
      if (QA_COVER_CONTROL && built.spec.texts.some((x) => x.behind)) {
        const control = await saveStill(
          { ...built.spec, texts: built.spec.texts.map((x) => ({ ...x, behind: false })) },
          { time: COVER_STILL_TIME, format: "jpg", width: 1080 },
        );
        try {
          await addFileToPhotos(control.uri);
        } finally {
          removeFile(control.uri);
        }
      }
      if (alive.current)
        setMessage(t("Kapak Fotoğraflar'a kaydedildi.", "Cover saved to Photos."));
    } catch (e) {
      if (alive.current) setError(describeError(e, t));
    } finally {
      if (alive.current) setBusy(null);
    }
  }

  async function makeReel() {
    if (!input || busy) return;
    setBusy("reel");
    setProgress(0);
    setCancelling(false);
    cancelledRef.current = false;
    stalledRef.current = false;
    watchdog.start();
    setError("");
    setMessage("");
    try {
      const fresh = await currentSubject();
      // Calm procedural music (src/music); a failure only means a silent video.
      const song = await musicFile("chill", 84, COVER_DURATION, { mood: "calm" }).catch(
        () => null,
      );
      const built = buildCoverSpec(
        {
          ...input,
          ratio: reelRatio,
          music: song ? { uri: song, volume: 0.8 } : null,
        },
        fresh,
        { motion: true },
      );
      const clip: Clip = await renderProductVideo(
        built.spec,
        t("Dergi kapağı", "Magazine cover"),
        (p) => {
          watchdog.feed();
          if (alive.current) setProgress(p);
        },
      );
      // Cancelled (or left, or stalled) while the last frames were written: the new video goes.
      if (cancelledRef.current || stalledRef.current || !alive.current) {
        try {
          removeClip(clip);
        } catch {
          // It can be deleted in the library.
        }
        if (alive.current) reelStopped(t);
        return;
      }
      router.replace({ pathname: "/video", params: { id: clip.id } });
    } catch (e) {
      if (alive.current) {
        if (cancelledRef.current || stalledRef.current) reelStopped(t);
        else setError(describeError(e, t));
      }
    } finally {
      watchdog.finish();
      if (alive.current) {
        setBusy(null);
        setCancelling(false);
      }
    }
  }

  /** A render that was cancelled says so; one the watchdog gave up on is a normal failure. */
  function reelStopped(tr: (a: string, b: string) => string) {
    if (stalledRef.current)
      setError(
        describeError(
          new LocalizedError(
            "Video hazırlanamadı. Tekrar dene.",
            "The video could not be made. Please try again.",
          ),
          tr,
        ),
      );
    else setMessage(tr("Video iptal edildi.", "Video cancelled."));
  }

  // Same gate as the editor: the preview is free, saving the cover or making the Reel needs Pro.
  const saveLatest = useRef(saveCover),
    reelLatest = useRef(makeReel);
  saveLatest.current = saveCover;
  reelLatest.current = makeReel;
  function gated(kind: "image" | "video") {
    if (isPro) return void (kind === "image" ? saveCover() : makeReel());
    offerFreeExport(null);
    offerAfterPurchase(() => void (kind === "image" ? saveLatest : reelLatest).current());
    openPaywall(router, kind, { frame: frame?.still === still ? preview : null, ratio: "4:5" });
  }

  // At most 40 % of the window height (0.8 = 4:5), so the fields start on the first screen (QA run 46).
  const frameWidth = Math.max(160, Math.min(width - 2 * Space.gutter, 420, height * 0.4 * 0.8));

  if (!supported || !photo)
    return (
      <Screen back title={t("Dergi kapağı", "Magazine cover")}>
        <Notice
          text={
            supported
              ? t("Fotoğraf açılamadı.", "Could not open the photo.")
              : t(
                  "Dergi kapağı için uygulamanın yeni sürümü gerekir.",
                  "The magazine cover needs the latest version of the app.",
                )
          }
        />
      </Screen>
    );

  const warnings = still ? coverNotes(still.warnings, t) : [];
  // Pinned under the form: on every iPhone the preview and the four fields fill more than one
  // screen, so the two actions (and what they report) must not sit below the fold.
  const actions =
    stage === "ready" ? (
      <View style={[styles.actions, { paddingBottom: bottomInset + Space.s }]}>
        {!!message && <Notice text={message} icon="checkmark.circle" />}
        {!!error && <Notice text={error} />}
        {busy === "reel" ? (
          <View style={{ gap: Space.s }}>
            <ProgressBar progress={progress} label={t("Video hazırlanıyor…", "Rendering the video…")} />
            <Txt muted small>
              {t(
                "%" + Math.round(progress * 100) + " · Bitene kadar açık kalsın",
                Math.round(progress * 100) + "% · Keep Vidora open",
              )}
            </Txt>
            <Button
              plain
              testID="cover-cancel"
              label={t("İptal", "Cancel")}
              disabled={cancelling}
              onPress={() => {
                cancelledRef.current = true;
                watchdog.cancelPressed();
                setCancelling(true);
                cancelProductRender();
              }}
            />
          </View>
        ) : (
          <View style={{ gap: Space.s }}>
            <Button
              primary
              testID="cover-save"
              label={t("Kapağı kaydet (4:5)", "Save the cover (4:5)")}
              busy={busy === "still"}
              disabled={!!busy}
              onPress={() => gated("image")}
            />
            <Button
              testID="cover-reel"
              label={t("Reels videosu yap (8 sn)", "Make a Reels video (8 s)")}
              disabled={!!busy}
              onPress={() => gated("video")}
            />
          </View>
        )}
      </View>
    ) : null;
  return (
    <Screen back title={t("Dergi kapağı", "Magazine cover")} footer={actions}>
      <Txt muted>
        {t(
          "Dev başlık, kişinin ya da ürünün arkasına geçer. 4:5 fotoğraf ve 8 sn Reels.",
          "A huge title passes behind the person or product. A 4:5 photo and an 8 s Reel.",
        )}
      </Txt>
      <View
        testID="cover-preview"
        style={[styles.frame, { width: frameWidth, height: (frameWidth * 5) / 4 }]}
      >
        {preview ? (
          <Image
            accessibilityIgnoresInvertColors
            accessibilityLabel={t("Dergi kapağı", "Magazine cover")}
            source={{ uri: preview }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {(stage === "mask" || working) && (
          <View style={styles.spinner}>
            <ActivityIndicator color={Theme.muted} />
          </View>
        )}
        {preview && frame?.still === still && !busy && !working && (
          <Pressable
            testID="cover-expand"
            accessibilityRole="button"
            accessibilityLabel={t("Önizlemeyi büyüt", "Enlarge preview")}
            onPress={() => setExpanded(true)}
            style={({ pressed }) => [styles.expand, { opacity: pressed ? 0.65 : 1 }]}
          >
            <View style={styles.badge}>
              <Icon name="arrow.up.left.and.arrow.down.right" />
            </View>
          </Pressable>
        )}
      </View>
      {expanded && preview && (
        <Modal animationType="none" onRequestClose={closePreview}>
          <StatusBar style="light" />
          <SafeAreaView style={{ flex: 1, backgroundColor: Theme.text }} onAccessibilityEscape={closePreview}>
            <Pressable
              style={{ flex: 1 }}
              accessibilityRole="button"
              accessibilityLabel={t("Dergi kapağı", "Magazine cover") + ". " + t("Kapat", "Close")}
              onPress={closePreview}
            >
              <Image accessibilityIgnoresInvertColors source={{ uri: preview }} resizeMode="contain" style={StyleSheet.absoluteFill} />
            </Pressable>
            <Button onInk plain testID="cover-close-preview" label={t("Kapat", "Close")} onPress={closePreview} />
          </SafeAreaView>
        </Modal>
      )}
      {stage === "failed" && !!error && <Notice text={error} />}
      {stage === "ready" && (
        <>
          {warnings.map((text) => (
            <Notice key={text} text={text} icon="info.circle" />
          ))}
          <Choice<CoverMode>
            label={t("Kaynak", "Source")}
            value={mode}
            disabled={!!busy}
            options={[
              { value: "photo", label: t("Fotoğrafın kendisi", "The photo itself") },
              { value: "product", label: t("Dekupe ürün", "Cut-out product") },
            ]}
            onChange={(next) => void pickMode(next)}
          />
          <Field
            testID="cover-title"
            label={t("Başlık", "Title")}
            value={title}
            maxLength={24}
            // What the renderer draws while the field is empty, not another word.
            placeholder={coverTitle({ title: "" })}
            autoCapitalize="characters"
            onChangeText={setTitle}
          />
          <Txt muted small>
            {t("Kendi markanı ya da ürün adını yaz.", "Write your own brand or product name.")}
          </Txt>
          <Field
            testID="cover-kicker"
            label={t("Küçük başlık", "Kicker")}
            value={kicker}
            maxLength={30}
            placeholder={t("Yeni sezon", "New season")}
            onChangeText={setKicker}
          />
          <Field
            testID="cover-price"
            label={t("Fiyat", "Price")}
            value={price}
            maxLength={16}
            onChangeText={setPrice}
          />
          <Field
            testID="cover-cta"
            label={t("Buton yazısı", "Button text")}
            value={cta}
            maxLength={24}
            onChangeText={setCta}
          />
          <Choice<"9:16" | "4:5">
            label={t("Reels boyutu", "Reel size")}
            value={reelRatio}
            disabled={!!busy}
            options={[
              { value: "9:16", label: "9:16" },
              { value: "4:5", label: "4:5" },
            ]}
            onChange={setReelRatio}
          />
        </>
      )}
    </Screen>
  );
}

/** Notes for the editor (spec section 7); "front" is left out when nothing was separated at all. */
function coverNotes(warnings: CoverWarning[], t: (tr: string, en: string) => string): string[] {
  const copy: Record<CoverWarning, string> = {
    multi: t(
      "Birden fazla kişi var; başlık en büyük kişiye göre yerleşti.",
      "There is more than one person; the title was placed for the largest one.",
    ),
    lowRes: t(
      "Fotoğraf küçük; kapak biraz yumuşak görünebilir.",
      "The photo is small; the cover may look a little soft.",
    ),
    softEdges: t(
      "Kenarlar yumuşak olabilir; saç kenarına yakından bak.",
      "Edges may be soft; look closely at the hair line.",
    ),
    front: t(
      "Başlık bu fotoğrafta öne alındı.",
      "The title was moved to the front on this photo.",
    ),
    noSubject: t(
      "Fotoğrafta ayrılacak kişi ya da ürün bulunamadı; başlık önde kalacak.",
      "No person or product could be separated; the title stays in front.",
    ),
  };
  return warnings
    .filter((w) => !(w === "front" && warnings.includes("noSubject")))
    .map((w) => copy[w]);
}

function removeFile(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Only a leftover file in the cache.
  }
}

const styles = StyleSheet.create({
  frame: {
    alignSelf: "center",
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  expand: {
    ...StyleSheet.absoluteFill,
    alignItems: "flex-end",
    justifyContent: "flex-end",
    padding: Space.s,
  },
  badge: {
    padding: Space.s,
    borderRadius: 24,
    backgroundColor: Theme.bg,
  },
  spinner: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: {
    gap: Space.s,
    paddingHorizontal: Space.gutter,
    paddingTop: Space.s,
    backgroundColor: Theme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Theme.line,
  },
});
