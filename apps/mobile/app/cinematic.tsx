import { useEffect, useRef, useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { Redirect, useRouter } from "expo-router";
import soundtrack from "../assets/music/dark-reveal.m4a";
import sampleCutout from "../assets/sample-product-cutout.png";
import { describeError, LocalizedError, remove as removeClip } from "../src/media";
import {
  cancelProductRender,
  filmCutout,
  darkRevealAvailable,
  imageInfo,
  pickProductPhoto,
  exportStill,
  renderProductVideo,
  type Cutout,
} from "../src/product";
import { usePro } from "../src/pro-context";
import { offerAfterPurchase, offerFreeExport } from "../src/pro";
import { openPaywall } from "../src/studio/open-editor";
import { LAVENDER_CUTOUT } from "../src/sample-products";
import {
  isWholePhotoCutout,
  type ProductVideoSpec,
} from "../src/product-templates";
import { cutoutTrusted } from "../src/recipes/stage";
import { buildDarkReveal, DARK_REVEAL } from "../src/recipes/dark-reveal";
import {
  Button,
  Choice,
  Face,
  Notice,
  ProgressBar,
  Radius,
  Screen,
  Space,
  Theme,
  useT,
} from "../src/ui";

type Source = { uri: string; sample: boolean };
type Preview = { spec: ProductVideoSpec; frames: string[]; mask?: string };
type Mode = "studio" | "original";
type PreviewWork = {stage: "source" | "mask"} | {stage: "frames"; completed: number; total: number};

function PreviewWorkStatus({work, t}: {work: PreviewWork; t: ReturnType<typeof useT>}) {
  const label = work.stage === "frames"
    ? t(`Çekimler hazırlanıyor ${work.completed}/${work.total}…`, `Preparing shots ${work.completed}/${work.total}…`)
    : work.stage === "mask"
      ? t("Ürün arka plandan ayrılıyor…", "Cutting out the product…")
      : t("Fotoğraf hazırlanıyor…", "Preparing the photo…");
  return (
    <View style={styles.status} testID="dark-reveal-preview-status">
      <Text style={styles.label} accessibilityLiveRegion="polite" accessibilityRole="text">{label}</Text>
      {work.stage === "frames" && <View style={{ flexDirection: "row", gap: Space.xs }}>
        {Array.from({length: work.total}, (_, index) => <View key={index} style={{flex: 1, height: 4, borderRadius: 2, backgroundColor: index < work.completed ? Theme.text : Theme.line}} />)}
      </View>}
    </View>
  );
}

function discard(uris: string[]) {
  for (const uri of uris) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // Only temporary frames and masks created on this screen.
    }
  }
}

export default function CinematicScreen() {
  const router = useRouter();
  const t = useT();
  const { height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const { isPro, loading: proLoading } = usePro();
  const alive = useRef(true);
  const operation = useRef<"picker" | "preview" | "render" | null>(null);
  const [photo, setPhoto] = useState<Source | null>(null);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<Mode>("studio");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const cancelled = useRef(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [previewWork, setPreviewWork] = useState<PreviewWork | null>(null);
  const [fallback, setFallback] = useState(false);
  const renderLatest = useRef<() => void>(() => {});

  useEffect(
    () => () => {
      if (preview)
        discard(
          preview.mask ? [...preview.frames, preview.mask] : preview.frames,
        );
    },
    [preview],
  );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (operation.current === "render") {
        cancelled.current = true;
        cancelProductRender();
      }
    };
  }, []);

  function finish() {
    operation.current = null;
    if (alive.current) {
      setBusy(false);
      setCancelling(false);
      setProgress(null);
      setPreviewWork(null);
    }
  }

  async function choosePhoto(sample = false) {
    if (operation.current) return;
    operation.current = "picker";
    setBusy(true);
    setError("");
    try {
      const uri = sample
        ? (await Asset.loadAsync(sampleCutout))[0]?.localUri
        : await pickProductPhoto();
      if (sample && !uri) throw new LocalizedError("Fotoğraf açılamadı.", "Could not open the photo.");
      if (uri && alive.current) {
        // A different photo may be another product; do not reuse its old title.
        if (photo && (photo.uri !== uri || photo.sample !== sample)) setTitle("");
        setPhoto({ uri, sample });
        setMode("studio");
        setFallback(false);
        setPreview(null);
      }
    } catch (cause) {
      if (alive.current) setError(describeError(cause, t));
    } finally {
      finish();
    }
  }

  async function previewShots() {
    if (operation.current || !photo) return;
    operation.current = "preview";
    setBusy(true);
    setError("");
    setPreviewWork({stage:"source"});
    if (mode === "studio") setFallback(false);
    const shots: string[] = [];
    let mask: Cutout | null = null;
    let retained = false;
    try {
      const source = photo.sample
        ? LAVENDER_CUTOUT
        : await imageInfo(photo.uri);
      if (!alive.current) return;
      if (!source)
        throw new LocalizedError(
          "Fotoğraf açılamadı.",
          "Could not open the photo.",
        );
      const [audio] = await Asset.loadAsync(soundtrack);
      if (!alive.current) return;
      if (!audio?.localUri)
        throw new LocalizedError(
          "Dark Reveal ses dosyası açılamadı.",
          "The Dark Reveal soundtrack could not be opened.",
        );

      const draw = async (cutout: Cutout, original: boolean) => {
        const spec = buildDarkReveal({
          cutout,
          audioUri: audio.localUri!,
          title,
          watermark: false,
          original,
        });
        const total = DARK_REVEAL.previewSeconds.length;
        setPreviewWork({stage:"frames",completed:0,total});
        for (const time of DARK_REVEAL.previewSeconds) {
          shots.push(await exportStill(spec, time, "jpg", 540));
          if (!alive.current) return;
          setPreviewWork({stage:"frames",completed:shots.length,total});
        }
        setPreview({
          spec,
          frames: shots,
          mask: original ? undefined : mask?.uri,
        });
        retained = true;
      };
      const full = { uri: photo.uri, ...source };
      if (photo.sample) return await draw(full, false);
      if (mode === "studio") {
        setPreviewWork({stage:"mask"});
        mask = await filmCutout(photo.uri);
        if (!alive.current) return;
        if (mask && !isWholePhotoCutout(mask, source) && cutoutTrusted(mask, source))
          return await draw(mask, false);
        if (mask) discard([mask.uri]);
        mask = null;
        setMode("original");
        setFallback(true);
      }
      await draw(full, true);
    } catch (cause) {
      if (alive.current) setError(describeError(cause, t));
    } finally {
      if (!retained) discard(mask ? [...shots, mask.uri] : shots);
      finish();
    }
  }

  async function render() {
    if (!alive.current || operation.current || !preview || proLoading) return;
    if (!isPro) {
      offerFreeExport(null);
      offerAfterPurchase(() => renderLatest.current());
      openPaywall(router, "video", { frame: preview.frames[0], ratio: "9:16" });
      return;
    }
    operation.current = "render";
    cancelled.current = false;
    setBusy(true);
    setError("");
    setProgress(0);
    try {
      const clip = await renderProductVideo(
        preview.spec,
        title.trim() || DARK_REVEAL.title,
        (value) => {
          if (alive.current) setProgress(value);
        },
      );
      if (cancelled.current) {
        // A cancel can race the final native progress event. Only discard this new export.
        removeClip(clip);
      } else if (alive.current) {
        operation.current = null;
        router.replace({ pathname: "/video", params: { id: clip.id } });
      }
    } catch (cause) {
      if (alive.current && !cancelled.current) setError(describeError(cause, t));
    } finally {
      if (alive.current && cancelled.current)
        setError(t("Video iptal edildi.", "Video cancelled."));
      finish();
    }
  }
  renderLatest.current = () => void render();

  if (!darkRevealAvailable()) return <Redirect href="/" />;

  const labels = [
    t("Ürün", "Product"),
    t("Detay", "Detail"),
    t("Kapanış", "Closing"),
  ];
  const actions = (
    <View style={[styles.actions, { paddingBottom: bottom + Space.s }]}>
      {!!error && <Notice text={error} />}
      {previewWork && <PreviewWorkStatus work={previewWork} t={t} />}
      {progress !== null ? (
        <>
          <ProgressBar
            progress={progress}
            label={t("Video hazırlanıyor…", "Rendering the video…")}
          />
          <Button
            plain
            label={cancelling ? t("İptal ediliyor…", "Cancelling…") : t("İptal", "Cancel")}
            testID="dark-reveal-cancel"
            disabled={cancelling}
            onPress={() => {
              cancelled.current = true;
              setCancelling(true);
              cancelProductRender();
            }}
          />
        </>
      ) : !photo ? (
        <>
          <Button
            primary
            label={t("Fotoğraf seç", "Choose a photo")}
            onPress={() => void choosePhoto()}
            disabled={busy}
            icon="photo"
            testID="dark-reveal-photo"
          />
          <Button
            plain
            label={t("Örnekle dene", "Try a sample")}
            onPress={() => void choosePhoto(true)}
            disabled={busy}
            testID="dark-reveal-sample"
          />
        </>
      ) : preview ? (
        <Button
          primary
          label={t("Videoyu oluştur", "Create video")}
          badge={isPro ? undefined : "PRO"}
          onPress={() => void render()}
          disabled={busy || proLoading}
          testID="dark-reveal-render"
        />
      ) : (
        <Button
          primary
          busy={busy}
          label={
            busy
              ? t("Hazırlanıyor…", "Preparing…")
              : t("Planları önizle", "Preview shots")
          }
          onPress={() => void previewShots()}
          testID="dark-reveal-preview-shots"
        />
      )}
    </View>
  );

  return (
    <Screen title={DARK_REVEAL.title} back footer={actions}>
      {preview ? (
        <View style={styles.shots}>
          {preview.frames.map((uri, index) => (
            <Pressable
              key={uri}
              style={styles.shot}
              onPress={() => setZoom(index)}
              accessibilityRole="button"
              accessibilityLabel={labels[index] + ". " + t("Büyüt", "Larger")}
              testID={`dark-reveal-preview-frame-${index}`}
            >
              <Image
                source={{ uri }}
                style={styles.shotImage}
                resizeMode="contain"
                accessible={false}
              />
              <Text style={styles.label}>{labels[index]}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <View
          style={[
            styles.stage,
            { height: Math.min(348, height * (photo ? 0.29 : 0.39)) },
          ]}
        >
          <Image
            source={photo ? { uri: photo.uri } : sampleCutout}
            resizeMode="contain"
            style={styles.photo}
            accessibilityLabel={
              photo
                ? t("Seçilen parfüm fotoğrafı", "Selected perfume photo")
                : t("Örnek ürün fotoğrafı", "Sample product photo")
            }
          />
        </View>
      )}
      {preview && zoom !== null && (
        <Modal animationType="fade" onRequestClose={() => setZoom(null)}>
          <StatusBar style="light" />
          <View style={{ flex: 1, paddingTop: top, paddingBottom: bottom + Space.s, backgroundColor: Theme.text }}>
            <Pressable
              style={{ flex: 1 }}
              onPress={() => setZoom(null)}
              accessibilityLabel={labels[zoom] + ". " + t("Kapat", "Close")}
              accessibilityRole="button"
              onAccessibilityEscape={() => setZoom(null)}
            >
              <Image source={{ uri: preview.frames[zoom] }} style={styles.photo} resizeMode="contain" />
            </Pressable>
            <Button onInk plain label={t("Kapat", "Close")} testID="dark-reveal-close-frame" onPress={() => setZoom(null)} />
          </View>
        </Modal>
      )}
      <Text style={styles.label}>9:16 · 1080p · 10 {t("sn", "sec")}</Text>
      {!photo ? (
        <Text style={styles.detail}>
          {t(
            "Sade bir zeminde tek bir şişe seç. Işık, yakın plan ve müzik hazır.",
            "Choose one bottle on a plain background. Lighting, close-ups and music are ready.",
          )}
        </Text>
      ) : (
        <>
          <Button
            label={t("Fotoğrafı değiştir", "Change photo")}
            onPress={() => void choosePhoto()}
            disabled={busy}
            icon="photo"
            testID="dark-reveal-photo"
          />
          {!photo.sample && (
            <Choice<Mode>
              label={t("Arka plan", "Background")}
              value={mode}
              disabled={busy}
              options={[
                { value: "studio", label: t("Stüdyo ışığı", "Studio light") },
                {
                  value: "original",
                  label: t("Fotoğrafın kendisi", "The photo itself"),
                },
              ]}
              onChange={(value) => {
                setMode(value);
                setFallback(false);
                setPreview(null);
                setError("");
              }}
            />
          )}
          {mode === "original" && (
            <Text style={styles.detail} testID="dark-reveal-original">
              {fallback ? t("Ürün güvenilir biçimde ayrılamadı. Orijinal fotoğraf kullanılıyor.", "The product could not be isolated reliably. Using the original photo.") : t(
                "Bu kurguda fotoğrafın arka planı korunur.",
                "This edit keeps the original photo background.",
              )}
            </Text>
          )}
          <TextInput
            testID="dark-reveal-title"
            value={title}
            onChangeText={(value) => {
              setTitle(value);
              setPreview(null);
              setError("");
            }}
            editable={!busy}
            placeholder={t(
              "Kapanış metni (isteğe bağlı)",
              "Closing text (optional)",
            )}
            placeholderTextColor={Theme.muted}
            accessibilityLabel={t("Kapanış metni", "Closing text")}
            maxLength={42}
            style={styles.titleInput}
            returnKeyType="done"
          />
        </>
      )}
      {!isPro && !proLoading && (
        <Text style={styles.detail}>
          {t(
            "Önizleme ücretsiz. Dışa aktarmak için Vidora Pro gerekir.",
            "The preview is free. Exporting needs Vidora Pro.",
          )}
        </Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { gap: Space.s, borderRadius: Radius.m, backgroundColor: Theme.surface, padding: Space.m },
  stage: {
    borderRadius: Radius.l,
    backgroundColor: Theme.text,
    overflow: "hidden",
    padding: Space.xl,
  },
  photo: { width: "100%", height: "100%" },
  detail: {
    color: Theme.muted,
    fontFamily: Face.medium,
    fontSize: 15,
    lineHeight: 21,
    textAlign: "center",
  },
  label: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 14,
    color: Theme.text,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  shots: { flexDirection: "row", gap: Space.s },
  shot: { flex: 1, gap: Space.s },
  shotImage: {
    aspectRatio: 9 / 16,
    width: "100%",
    borderRadius: Radius.m,
    backgroundColor: Theme.text,
  },
  titleInput: {
    color: Theme.text,
    borderColor: Theme.line,
    borderWidth: 1,
    borderRadius: Radius.m,
    padding: Space.m,
    fontFamily: Face.medium,
    fontSize: 16,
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
