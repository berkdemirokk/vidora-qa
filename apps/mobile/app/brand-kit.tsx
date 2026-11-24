import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import {
  BRAND_FONTS,
  BRAND_SWATCHES,
  EMPTY_BRAND_KIT,
  brandAccent,
  brandLogoUri,
  loadBrandKit,
  removeBrandLogo,
  saveBrandKit,
  type BrandKit,
  type LogoSize,
} from "../src/brand-kit";
import { hasSubjectMask, pickProductPhoto } from "../src/product";
import { sprint4Native } from "../src/native-gate";
import { useTemplatePoster } from "../src/sample-frames";
import {
  Button,
  MaxScale,
  Radius,
  Screen,
  Section,
  Space,
  Theme,
  Txt,
  s,
  tap,
  useT,
} from "../src/ui";

/** The picked logo's pixel size, for withLogo's corner check; undefined when it cannot be read. */
const imageSize = (uri: string) =>
  new Promise<LogoSize | undefined>((resolve) =>
    Image.getSize(
      uri,
      (width, height) => resolve(width > 0 && height > 0 ? { width, height } : undefined),
      () => resolve(undefined),
    ),
  );

/**
 * Brand kit: the logo, accent colour and type family new videos start with.
 * Colour and font apply at editor start; the logo is stored for now (the
 * video engine cannot draw an image over the video yet) and says so.
 */
export default function BrandKitScreen() {
  const t = useT(),
    live = useRef(true),
    [kit, setKit] = useState<BrandKit>(EMPTY_BRAND_KIT),
    // A logo picked now, copied into app storage on save.
    [picked, setPicked] = useState<string | null>(null),
    [logoUri, setLogoUri] = useState<string | null>(null),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  // What the choices do: the Fiyat afişi template on the sample product, in the kit's type and accent.
  const preview = useTemplatePoster("campaign", null, undefined, {
    fontStyle: kit.font ?? undefined,
    brandAccent: brandAccent(kit),
    priority: "low",
  });

  useEffect(() => {
    live.current = true;
    void (async () => {
      const stored = await loadBrandKit();
      const uri = await brandLogoUri(stored);
      if (!live.current) return;
      if (stored) setKit(stored);
      setLogoUri(uri);
    })();
    return () => {
      live.current = false;
    };
  }, []);

  const edit = useCallback((patch: Partial<BrandKit>) => {
    setSaved(false);
    setError(null);
    setKit((current) => ({ ...current, ...patch }));
  }, []);

  async function pickLogo() {
    if (busy) return;
    setBusy(true);
    try {
      const uri = await pickProductPhoto();
      // Measured before the state changes; an old logo's size never stays on a new one.
      const logoSize = uri ? await imageSize(uri) : undefined;
      if (uri && live.current) {
        setPicked(uri);
        setLogoUri(uri);
        edit({ logo: kit.logo ?? "logo.png", logoSize });
      }
    } catch {
      if (live.current)
        setError(t("Fotoğraf açılamadı.", "Could not open the photo."));
    } finally {
      if (live.current) setBusy(false);
    }
  }

  // Removing is stored at once (file and kit entry), so no video draws a logo the screen no longer shows.
  async function removeLogo() {
    if (busy) return; // never beside a save: both write the kit file
    setBusy(true);
    setPicked(null);
    setLogoUri(null);
    edit({ logo: null, logoSize: undefined });
    try {
      await removeBrandLogo();
    } catch {
      if (live.current)
        setError(t("Kaydedilemedi, tekrar dene.", "Could not save, try again."));
    } finally {
      if (live.current) setBusy(false);
    }
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const next = await saveBrandKit(kit, picked);
      if (!live.current) return;
      setKit(next);
      setPicked(null);
      setSaved(true);
    } catch {
      if (live.current)
        setError(t("Kaydedilemedi, tekrar dene.", "Could not save, try again."));
    } finally {
      if (live.current) setBusy(false);
    }
  }

  return (
    <Screen back title={t("Marka kiti", "Brand kit")}>
      <Txt muted>
        {t(
          "Yeni videolar bu yazı tipiyle başlar. Vurgu rengi Fiyat afişi şablonlarında kullanılır.",
          "New videos start with this type. The accent colour is used in the Price banner templates.",
        )}
      </Txt>

      <Section
        title={t("Logo", "Logo")}
        footer={
          sprint4Native()
            ? t(
                "Logo cihazında saklanır. Köşe boşsa editoryal videolarda sol altta görünür. Şeffaf arka planlı PNG en temiz görünür.",
                "The logo is stored on your device. It appears bottom-left in editorial videos when that corner is free. A PNG with a transparent background looks cleanest.",
              )
            : t(
                "Logo cihazında saklanır. Videoda görünmesi sonraki güncellemede gelecek.",
                "The logo is stored on your device. Showing it in the video comes in a later update.",
              )
        }
      >
        <View style={styles.logoRow}>
          <View style={styles.logoBox}>
            {logoUri ? (
              <Image
                source={{ uri: logoUri }}
                accessibilityLabel={t("Seçili logo", "Chosen logo")}
                resizeMode="contain"
                style={styles.logoImage}
              />
            ) : (
              <Text style={s.footnote}>{t("Logo yok", "No logo")}</Text>
            )}
          </View>
          <View style={{ flex: 1, gap: Space.s }}>
            <Button
              testID="brandkit-logo-pick"
              label={logoUri ? t("Logoyu değiştir", "Change logo") : t("Logo seç", "Choose logo")}
              disabled={busy}
              onPress={() => void pickLogo()}
            />
            {!!logoUri && (
              <Button
                plain
                testID="brandkit-logo-remove"
                label={t("Logoyu kaldır", "Remove logo")}
                disabled={busy}
                onPress={() => void removeLogo()}
              />
            )}
          </View>
        </View>
      </Section>

      <Section title={t("Vurgu rengi", "Accent colour")}>
        <View style={styles.swatches}>
          <Pressable
            testID="brandkit-color-none"
            accessibilityRole="button"
            accessibilityLabel={t("Şablonun rengi", "Template colour")}
            accessibilityState={{ selected: kit.accent === null }}
            onPress={() => {
              tap("select");
              edit({ accent: null });
            }}
            style={[styles.swatch, styles.swatchNone, kit.accent === null && styles.swatchOn]}
          >
            <Text maxFontSizeMultiplier={MaxScale.chrome} style={s.footnote}>
              {t("Yok", "None")}
            </Text>
          </Pressable>
          {BRAND_SWATCHES.map((swatch) => (
            <Pressable
              key={swatch.id}
              testID={"brandkit-color-" + swatch.id}
              accessibilityRole="button"
              accessibilityLabel={t(swatch.tr, swatch.en)}
              accessibilityState={{ selected: kit.accent === swatch.hex }}
              onPress={() => {
                tap("select");
                edit({ accent: swatch.hex });
              }}
              style={[
                styles.swatch,
                { backgroundColor: swatch.hex },
                kit.accent === swatch.hex && styles.swatchOn,
              ]}
            />
          ))}
        </View>
      </Section>

      <Section title={t("Yazı tipi", "Type")}>
        <View style={styles.fonts}>
          <FontChip
            testID="brandkit-font-none"
            label={t("Şablonun", "Template")}
            selected={kit.font === null}
            onPress={() => edit({ font: null })}
          />
          {BRAND_FONTS.filter((font) => font.id !== "italic" || hasSubjectMask()).map((font) => (
            <FontChip
              key={font.id}
              testID={"brandkit-font-" + font.id}
              label={t(font.tr, font.en)}
              selected={kit.font === font.id}
              onPress={() => edit({ font: font.id })}
            />
          ))}
        </View>
      </Section>

      {/* One small live poster: each tap on a colour or a type shows its result (QA run 46). */}
      <View
        testID="brandkit-preview"
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("Önizleme", "Preview")}
        style={styles.preview}
      >
        {preview ? (
          <Image
            accessible={false}
            accessibilityIgnoresInvertColors
            source={{ uri: preview }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </View>

      {!!error && (
        <Text accessibilityLiveRegion="polite" style={[s.footnote, { color: Theme.danger }]}>
          {error}
        </Text>
      )}
      <Button
        primary
        testID="brandkit-save"
        label={saved ? t("Kaydedildi", "Saved") : t("Kaydet", "Save")}
        busy={busy}
        disabled={busy}
        onPress={() => void save()}
      />
    </Screen>
  );
}

function FontChip({
  testID,
  label,
  selected,
  onPress,
}: {
  testID: string;
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={() => {
        tap("select");
        onPress();
      }}
      style={[s.chip, selected && s.chipSelected]}
    >
      <Text
        maxFontSizeMultiplier={MaxScale.chrome}
        style={[s.chipText, selected && { color: Theme.accent }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Section bleeds to the screen edges (ui.tsx s.group, made for self-padded rows):
  // free content pads itself, or it touches and crosses the edges (QA run 46).
  logoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.l,
    paddingHorizontal: Space.gutter,
  },
  logoBox: {
    width: 96,
    height: 96,
    borderRadius: 16,
    backgroundColor: Theme.surface,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  logoImage: { width: "100%", height: "100%" },
  swatches: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.m,
    paddingHorizontal: Space.gutter,
  },
  swatch: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: Theme.line,
    alignItems: "center",
    justifyContent: "center",
  },
  swatchNone: { backgroundColor: Theme.bg },
  swatchOn: { borderColor: Theme.text, borderWidth: 3 },
  fonts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.s,
    paddingHorizontal: Space.gutter,
  },
  preview: {
    alignSelf: "center",
    width: 124,
    height: Math.round((124 * 16) / 9),
    borderRadius: Radius.m,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
});
