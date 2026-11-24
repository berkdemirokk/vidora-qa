/**
 * Home's "Örnek ürünler" row: six licensed product photos (sample-products.ts)
 * so a first-time seller can try a product like theirs without a photo of their
 * own. A tile opens the editor on that product with its cut (sample=<id>).
 */
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { sampleProductThumb } from "../sample-product-files";
import {
  SAMPLE_PRODUCTS,
  sampleProductName,
  sampleProductPrices,
  type SampleProduct,
} from "../sample-products";
import {
  Face,
  Language,
  MaxScale,
  Press,
  Radius,
  Space,
  Theme,
  Type,
  tap,
  useT,
} from "../ui";
import { useContext } from "react";
import { FILL } from "./controls";

const TILE = 104;

function Tile({
  product,
  onPress,
}: {
  product: SampleProduct;
  onPress: (product: SampleProduct) => void;
}) {
  const { lang } = useContext(Language);
  const name = sampleProductName(product, lang);
  const prices = sampleProductPrices(product, lang);
  const source = sampleProductThumb(product.id);
  return (
    <Pressable
      testID={"sample-product-" + product.id}
      accessibilityRole="button"
      accessibilityLabel={name + ", " + sampleProductPrices(product, lang).price}
      onPress={() => {
        tap("select");
        onPress(product);
      }}
      style={({ pressed }) => [styles.tile, pressed && Press.media]}
    >
      <View style={styles.photo}>
        {source ? (
          <Image
            accessible={false}
            accessibilityIgnoresInvertColors
            source={source}
            resizeMode="cover"
            // FILL, not absoluteFill: a bundled asset keeps its own 1280x1600
            // size and showed only its top-left corner (QA run 46).
            style={FILL}
          />
        ) : null}
      </View>
      <Text
        numberOfLines={2}
        maxFontSizeMultiplier={MaxScale.chrome}
        style={styles.name}
      >
        {name}
      </Text>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MaxScale.chrome}
        style={styles.price}
      >
        {prices.price}
      </Text>
    </Pressable>
  );
}

export function SampleProductsRow({
  onSample,
}: {
  onSample: (product: SampleProduct) => void;
}) {
  const t = useT();
  return (
    <View testID="sample-products" style={styles.row}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={MaxScale.chrome}
        style={styles.title}
      >
        {t("Örnek ürünler", "Sample products")}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tiles}
      >
        {SAMPLE_PRODUCTS.map((product) => (
          <Tile key={product.id} product={product} onPress={onSample} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: Space.s, paddingTop: Space.l, backgroundColor: Theme.bg },
  title: { ...Type.title, paddingHorizontal: Space.gutter },
  tiles: { paddingHorizontal: Space.gutter, gap: Space.s },
  tile: { width: TILE, gap: 2 },
  photo: {
    width: TILE,
    height: Math.round((TILE * 5) / 4),
    borderRadius: Radius.m,
    overflow: "hidden",
    backgroundColor: Theme.surface,
  },
  name: {
    fontFamily: Face.bold,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 16,
    color: Theme.text,
    marginTop: Space.xs - 2,
  },
  price: { fontSize: 13, lineHeight: 16, color: Theme.muted },
});
