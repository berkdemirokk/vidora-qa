import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Button,
  Face,
  Icon,
  MaxScale,
  Press,
  Radius,
  Space,
  Theme,
  chipStyle,
  tap,
  useAnnounce,
  useT,
} from "../ui";
import {
  captionLangs,
  captionText,
  writeCaption,
  type Caption,
  type CaptionLang,
} from "../caption";
import type { ListingAvailability } from "../listing";
import { copyText } from "../product";
import type { ListingInput } from "./listing-sheet";

const LANG_LABEL: Readonly<Record<CaptionLang, string>> = {
  tr: "Türkçe",
  en: "English",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  it: "Italiano",
  "pt-BR": "Português",
};

/**
 * "Açıklama yaz": an Instagram caption (hook line, short text, 3 to 5
 * hashtags) for the finished video, in the app language and Turkish, with
 * "Hepsini kopyala" and "Etiketleri kopyala". Written on the phone when Apple
 * Intelligence is there, from a ready text per product category otherwise.
 */
export function CaptionSheet({
  visible,
  input,
  availability,
  appLang,
  onClose,
}: {
  visible: boolean;
  input: ListingInput;
  /** What the model offers; null while unknown (the ready texts are used). */
  availability: ListingAvailability | null;
  appLang: string;
  onClose: () => void;
}) {
  const t = useT(),
    insets = useSafeAreaInsets();
  // Every chip has a ready text in the offline bank, so each one works with or without the model.
  const langs = captionLangs(appLang);
  const [lang, setLang] = useState<CaptionLang>(langs[0]);
  const [texts, setTexts] = useState<
    Partial<Record<CaptionLang, Caption & { source: "device" | "offline" }>>
  >({});
  // What the seller typed over the suggestion, per language ("edit it before you post").
  const [edits, setEdits] = useState<Partial<Record<CaptionLang, string>>>({});
  const [busy, setBusy] = useState(false);
  // Plain padding from the keyboard height (as the editor does): the copy buttons stay above it.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardWillShow", (event) =>
      setKeyboard(event.endCoordinates.height),
    );
    const hide = Keyboard.addListener("keyboardWillHide", () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const [copied, setCopied] = useState<"all" | "tags" | null>(null);
  useAnnounce(copied ? t("Kopyalandı", "Copied") : "");
  const request = useRef(0);
  const loadedKey = useRef<string | null>(null);
  // The model's languages are part of the key: a caption asked before they were known is asked again.
  const key = `${input.name}|${input.category}|${input.price}|${
    availability ? availability.write.join(",") + "/" + availability.translate.join(",") : "-"
  }`;
  const availRef = useRef(availability);
  availRef.current = availability;

  async function load(next: CaptionLang) {
    const id = ++request.current;
    setLang(next);
    setBusy(true);
    try {
      const result = await writeCaption({ ...input, lang: next }, availRef.current);
      if (id === request.current) {
        setTexts((all) => ({ ...all, [next]: result }));
        // A new suggestion replaces what was typed over the old one.
        setEdits((all) => ({ ...all, [next]: undefined }));
      }
    } finally {
      if (id === request.current) setBusy(false);
    }
  }
  const loadRef = useRef(load);
  loadRef.current = load;

  // A new product starts over; reopening for the same one keeps the text.
  useEffect(() => {
    if (!visible || loadedKey.current === key) return;
    loadedKey.current = key;
    setTexts({});
    setEdits({});
    // The app's own language first: a seller who reads English never opens on Turkish.
    void loadRef.current(captionLangs(appLang)[0]);
  }, [visible, key, appLang]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy(which: "all" | "tags", value: string) {
    if (!value) return;
    tap("action");
    if (await copyText(value)) return setCopied(which);
    try {
      await Share.share({ message: value });
    } catch {
      // Closing the share sheet is not an error.
    }
  }

  const caption = texts[lang];
  // The text in the field: the seller's edit, else the suggestion.
  const shownText = edits[lang] ?? (caption ? captionText(caption) : "");
  const copyLabel = t("Hepsini kopyala", "Copy all");
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.root,
          {
            paddingBottom:
              keyboard > 0 ? keyboard + Space.s : Math.max(insets.bottom, Space.l),
          },
        ]}
      >
        <View style={styles.head}>
          <Text
            accessibilityRole="header"
            style={styles.title}
            maxFontSizeMultiplier={MaxScale.chrome}
          >
            {t("Paylaşım açıklaması", "Post caption")}
          </Text>
          <Pressable
            testID="caption-close"
            accessibilityRole="button"
            accessibilityLabel={t("Kapat", "Close")}
            onPress={onClose}
            style={styles.close}
          >
            <Icon name="xmark" size={15} color={Theme.muted} />
          </Pressable>
        </View>
        <Text style={styles.note}>
          {caption?.source === "device"
            ? t(
                "Telefonunda yazıldı, hiçbir yere gönderilmedi. Paylaşmadan önce oku.",
                "Written on your phone, never sent anywhere. Read it before you post.",
              )
            : t(
                "Hazır bir öneri. Paylaşmadan önce kendine göre düzenle.",
                "A ready suggestion. Edit it to sound like you before you post.",
              )}
        </Text>
        {langs.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            accessibilityRole="radiogroup"
            accessibilityLabel={t("Dil", "Language")}
            contentContainerStyle={styles.chips}
          >
            {langs.map((l) => {
              const selected = l === lang;
              return (
                <Pressable
                  key={l}
                  testID={"caption-lang-" + l}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, disabled: busy }}
                  disabled={busy}
                  onPress={() => {
                    tap("select");
                    if (texts[l]) setLang(l);
                    else void load(l);
                  }}
                  style={({ pressed }) => [
                    chipStyle.chip,
                    selected && chipStyle.chipSelected,
                    pressed && !selected && Press.filled,
                  ]}
                >
                  <Text
                    maxFontSizeMultiplier={MaxScale.chrome}
                    style={[chipStyle.chipText, selected && { color: Theme.accent }]}
                  >
                    {LANG_LABEL[l]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        {/* The text takes the free height; the two copy buttons are pinned to the bottom
            safe area (QA run 46: they sat mid-screen over an empty half). */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.fields}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          {busy || !caption ? (
            <View style={styles.busy} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={Theme.muted} />
              <Text style={styles.status}>{t("Yazılıyor…", "Writing…")}</Text>
            </View>
          ) : (
            <View style={styles.field}>
              <TextInput
                testID="caption-text"
                accessibilityLabel={t("Paylaşım açıklaması", "Post caption")}
                multiline
                scrollEnabled={false}
                value={shownText}
                onChangeText={(text) =>
                  setEdits((all) => ({ ...all, [lang]: text }))
                }
                maxLength={2200}
                selectionColor={Theme.accent}
                style={styles.value}
              />
            </View>
          )}
        </ScrollView>
        {!busy && caption ? (
          <View style={styles.buttons}>
            <Button
              primary
              testID="caption-copy"
              label={copied === "all" ? t("Kopyalandı", "Copied") : copyLabel}
              onPress={() => void copy("all", shownText)}
            />
            <Button
              plain
              testID="caption-copy-tags"
              label={
                copied === "tags"
                  ? t("Kopyalandı", "Copied")
                  : t("Etiketleri kopyala", "Copy hashtags")
              }
              onPress={() =>
                // The hashtags as they stand in the edited text; the suggestion's when none is left.
                void copy(
                  "tags",
                  (shownText.match(/#[\p{L}\p{N}_]+/gu) ?? caption.hashtags).join(" "),
                )
              }
            />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Theme.bg,
    paddingTop: Space.l,
    gap: Space.m,
  },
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
  note: {
    fontSize: 13,
    lineHeight: 18,
    color: Theme.muted,
    paddingHorizontal: Space.gutter,
  },
  chips: { gap: Space.s, paddingHorizontal: Space.gutter },
  scroll: { flex: 1 },
  fields: { paddingHorizontal: Space.gutter, paddingBottom: Space.l },
  busy: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.s,
    paddingVertical: Space.l,
  },
  status: { flexShrink: 1, fontSize: 14, lineHeight: 19, color: Theme.muted },
  field: {
    gap: Space.m,
    padding: Space.m,
    borderRadius: Radius.m,
    backgroundColor: Theme.surface,
  },
  value: {
    fontFamily: Face.bold,
    fontSize: 15,
    lineHeight: 22,
    color: Theme.text,
    padding: 0,
    minHeight: 110,
    textAlignVertical: "top",
  },
  buttons: { gap: Space.s, paddingHorizontal: Space.gutter },
});
