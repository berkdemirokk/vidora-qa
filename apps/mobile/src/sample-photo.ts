import { Asset } from "expo-asset";
import sampleProduct from "../assets/sample-product.jpg";

/** File uri of the bundled sample photo (the full-frame photo of a sample, not the cut-out). */
export async function samplePhotoUri(): Promise<string | null> {
  const asset = await Asset.fromModule(sampleProduct).downloadAsync();
  return asset.localUri ?? asset.uri ?? null;
}
