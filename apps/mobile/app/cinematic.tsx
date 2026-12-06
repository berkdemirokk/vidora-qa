import { useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, TextInput, View } from "react-native";
import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { Redirect, useRouter } from "expo-router";
import soundtrack from "../assets/music/dark-reveal.m4a";
import sampleCutout from "../assets/sample-product-cutout.png";
import { describeError, LocalizedError } from "../src/media";
import {
  cancelProductRender,
  cutOut,
  darkRevealAvailable,
  imageInfo,
  pickProductPhoto,
  exportStill,
  renderProductVideo,
  type Cutout,
} from "../src/product";
import { usePro } from "../src/pro-context";
import { LAVENDER_CUTOUT } from "../src/sample-products";
import { isWholePhotoCutout } from "../src/product-templates";
import { buildDarkReveal, DARK_REVEAL } from "../src/recipes/dark-reveal";
import { Button, Notice, Radius, Screen, Space, Theme, useT } from "../src/ui";

type Source = { uri: string; sample: boolean };

function deletePreviewFiles(uris: string[]) {
  for (const uri of uris) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // Best effort for cache files.
    }
  }
}

export default function CinematicScreen() {
  const router = useRouter();
  const t = useT();
  const { isPro, loading: proLoading } = usePro();
  const alive = useRef(true);
  const operation = useRef<"picker" | "cutout" | "render" | null>(null);
  const [photo, setPhoto] = useState<Source | null>(null);
  const [title, setTitle] = useState("");
  const [frames, setFrames] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => () => deletePreviewFiles(frames), [frames]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (operation.current === "render") cancelProductRender();
    };
  }, []);

  async function choosePhoto(sample = false) {
    if (operation.current) return;
    operation.current = "picker";
    setBusy(true);
    setError("");
    try {
      const uri = sample
        ? (await Asset.loadAsync(sampleCutout))[0]?.localUri
        : await pickProductPhoto();
      if (uri && alive.current) {
        setPhoto({ uri, sample });
        setFrames([]);
      }
    } catch (cause) {
      if (alive.current) setError(describeError(cause, t));
    } finally {
      operation.current = null;
      if (alive.current) setBusy(false);
    }
  }

  async function generate(preview = false) {
    if (operation.current || proLoading || !photo || !darkRevealAvailable()) return;
    operation.current = "cutout";
    setBusy(true);
    setError("");
    let mask: Cutout | null = null;
    try {
      let cutout: Cutout = { uri: photo.uri, ...LAVENDER_CUTOUT };
      if (!photo.sample) {
        const source = await imageInfo(photo.uri);
        if (!alive.current) return;
        mask = await cutOut(photo.uri);
        if (!alive.current) return;
        if (!source || isWholePhotoCutout(mask, source))
          throw new LocalizedError(
            "Ürün arka plandan ayrılamadı. Şişenin etrafında boşluk olan bir fotoğraf seç.",
            "The product could not be separated. Choose a photo with space around the bottle.",
          );
        cutout = mask;
      }

      const [audio] = await Asset.loadAsync(soundtrack);
      if (!alive.current) return;
      if (!audio?.localUri)
        throw new LocalizedError(
          "Dark Reveal ses dosyası açılamadı.",
          "The Dark Reveal soundtrack could not be opened.",
        );

      const spec = buildDarkReveal({
        cutout,
        audioUri: audio.localUri,
        title,
        watermark: !isPro,
      });
      if (preview) {
        const shots: string[] = [];
        try {
          for (const time of DARK_REVEAL.previewSeconds) {
            shots.push(await exportStill(spec, time, "jpg", 540));
            if (!alive.current) return;
          }
          setFrames(shots);
        } finally {
          if (shots.length !== DARK_REVEAL.previewSeconds.length || !alive.current)
            deletePreviewFiles(shots);
        }
        return;
      }
      operation.current = "render";
      setProgress(0);
      const clip = await renderProductVideo(spec, DARK_REVEAL.title, (value) => {
        if (alive.current) setProgress(value);
      });
      operation.current = null;
      if (alive.current) router.replace({ pathname: "/video", params: { id: clip.id } });
    } catch (cause) {
      if (alive.current) setError(describeError(cause, t));
    } finally {
      operation.current = null;
      if (mask) {
        try {
          new File(mask.uri).delete();
        } catch {
          // Cache cleanup cannot invalidate a registered export.
        }
      }
      if (alive.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  }

  if (!darkRevealAvailable()) return <Redirect href="/" />;

  return (
    <Screen title={DARK_REVEAL.title} back>
      <View style={styles.stage}>
        {photo ? (
          <Image
            source={{ uri: photo.uri }}
            resizeMode="contain"
            style={styles.photo}
            accessibilityLabel={t("Seçilen parfüm fotoğrafı", "Selected perfume photo")}
          />
        ) : (
          <Text style={styles.stageText}>
            {t("Parfüm fotoğrafını seç", "Choose a perfume photo")}
          </Text>
        )}
      </View>
      <Text style={styles.detail}>9:16 · 1080p · 10 {t("sn", "sec")}</Text>
      <Button
        label={photo ? t("Fotoğrafı değiştir", "Change photo") : t("Fotoğraf seç", "Choose photo")}
        onPress={() => void choosePhoto()}
        disabled={busy}
        primary={!photo}
        icon="photo"
        testID="dark-reveal-photo"
      />
      {!photo && (
        <Button
          label={t("Hazır maskeli QA örneği", "QA sample with prepared mask")}
          plain
          onPress={() => void choosePhoto(true)}
          disabled={busy}
          testID="dark-reveal-sample"
        />
      )}
      {photo && (
        <>
          <TextInput
            value={title}
            onChangeText={(value) => {
              setTitle(value);
              setFrames([]);
            }}
            editable={!busy}
            placeholder={t("Kapanış metni (isteğe bağlı)", "Closing text (optional)")}
            placeholderTextColor={Theme.muted}
            accessibilityLabel={t("Kapanış metni", "Closing text")}
            maxLength={42}
            style={styles.titleInput}
          />
          <Button
            label={t("Planları önizle", "Preview shots")}
            onPress={() => void generate(true)}
            disabled={busy || proLoading}
            testID="dark-reveal-preview-shots"
          />
          {frames.length > 0 && (
            <View style={styles.shots}>
              {frames.map((uri, index) => (
                <View key={uri} style={styles.shot}>
                  <Image source={{ uri }} style={styles.shotImage} resizeMode="contain" />
                  <Text style={styles.detail} testID={`dark-reveal-preview-frame-${index}`}>
                    {[t("Ürün", "Product"), t("Detay", "Detail"), t("Kapanış", "Closing")][index]}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <Button
            primary
            busy={busy}
            disabled={busy || proLoading}
            label={
              progress === null
                ? t("Videoyu oluştur", "Create video")
                : t(`% ${Math.floor(progress * 100)}`, `${Math.floor(progress * 100)}%`)
            }
            onPress={() => void generate()}
            testID="dark-reveal-render"
          />
        </>
      )}
      {error ? <Notice text={error} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: {
    aspectRatio: 4 / 5,
    width: "100%",
    borderRadius: Radius.l,
    backgroundColor: Theme.text,
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
  },
  stageText: {
    color: Theme.onMedia,
    fontSize: 17,
    padding: Space.l,
    textAlign: "center",
  },
  photo: { width: "100%", height: "100%" },
  detail: { color: Theme.muted, textAlign: "center", fontVariant: ["tabular-nums"] },
  shots: { flexDirection: "row", gap: Space.s },
  shot: { flex: 1, gap: Space.xs },
  shotImage: { aspectRatio: 9 / 16, width: "100%", backgroundColor: Theme.text },
  titleInput: {
    color: Theme.text,
    borderColor: Theme.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.m,
    padding: Space.m,
    fontSize: 16,
  },
});
