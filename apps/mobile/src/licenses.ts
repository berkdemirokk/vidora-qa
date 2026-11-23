// Third-party content shipped inside the app binary, shown on the Licenses screen.
import type { LicenseTextId } from "./license-texts";

export { LICENSE_TEXTS, type LicenseTextId } from "./license-texts";

export type License = {
  /** Stable key for lists. */
  id: string;
  /** Plain name, or a two-language title for grouped entries. */
  name: string | { tr: string; en: string };
  /** What the component does in Vidora, in both languages. */
  use: { tr: string; en: string };
  /** One copyright line; grouped entries list theirs in `items`. */
  copyright?: string;
  /** Several components under one licence (e.g. the bundled fonts). */
  items?: readonly { name: string; copyright: string }[];
  license: string;
  /** Short plain-language summary of the license terms. */
  summary: { tr: string; en: string };
  /** Where the component can be found. */
  source?: string;
  /** The bundled full licence text (works offline). */
  text: LicenseTextId;
};

const APACHE_SUMMARY = {
  tr: 'Apache Lisansı 2.0 kapsamında lisanslanmıştır. Kullanım, değiştirme ve dağıtım serbesttir; telif ve lisans bildirimleri korunmalı, değiştirilen dosyalar belirtilmelidir. Yazılım "OLDUĞU GİBİ", hiçbir garanti olmadan sunulur.',
  en: 'Licensed under the Apache License, Version 2.0. Use, modification and distribution are permitted; copyright and license notices must be kept and modified files must be marked. Provided "AS IS", without warranties or conditions of any kind.',
};

const MIT_SUMMARY = {
  tr: 'MIT Lisansı kapsamında lisanslanmıştır. Telif ve izin bildirimi korunduğu sürece kullanım, kopyalama, değiştirme ve dağıtım serbesttir. Yazılım "OLDUĞU GİBİ", hiçbir garanti olmadan sunulur.',
  en: 'Licensed under the MIT License. Use, copying, modification and distribution are permitted as long as the copyright and permission notice is kept. Provided "AS IS", without warranty of any kind.',
};

const OFL_SUMMARY = {
  tr: 'SIL Open Font License 1.1 kapsamında lisanslanmıştır. Yazı tipi uygulamalarla birlikte serbestçe kullanılabilir ve dağıtılabilir; tek başına satılamaz ve telif bildirimi korunmalıdır. "OLDUĞU GİBİ", hiçbir garanti olmadan sunulur.',
  en: 'Licensed under the SIL Open Font License 1.1. The font may be used and distributed freely with software; it may not be sold on its own and the copyright notice must be kept. Provided "AS IS", without warranty of any kind.',
};
/** Fonts bundled in modules/karevia-editor/ios/fonts (OFL-*.txt next to them). */
const FONTS: License = {
  id: "fonts-ofl",
  name: { tr: "Videodaki yazı tipleri", en: "Typefaces in the video" },
  use: {
    tr: "Videodaki başlık, fiyat ve buton yazıları için yazı tipleri.",
    en: "Typefaces for the headline, price and button text in the video.",
  },
  items: [
    {
      name: "Manrope (Medium, Bold, ExtraBold)",
      copyright:
        "Copyright 2018 The Manrope Project Authors (https://github.com/googlefonts/manrope)",
    },
    {
      name: "Playfair Display (Medium, Medium Italic, Bold)",
      copyright:
        'Copyright 2017 The Playfair Display Project Authors (https://github.com/clauseggers/Playfair-Display), with Reserved Font Name "Playfair Display"',
    },
    {
      name: "Cormorant Garamond (Medium, Bold)",
      copyright:
        "Copyright 2015 the Cormorant Project Authors (github.com/CatharsisFonts/Cormorant)",
    },
    {
      name: "Anton",
      copyright:
        "Copyright 2020 The Anton Project Authors (https://github.com/googlefonts/AntonFont.git)",
    },
    {
      name: "Archivo Black",
      copyright:
        "Copyright 2017 The Archivo Black Project Authors (https://github.com/Omnibus-Type/ArchivoBlack)",
    },
    {
      name: "Dancing Script",
      copyright:
        'Copyright 2016 The Dancing Script Project Authors (https://github.com/googlefonts/DancingScript), with Reserved Font Name "Dancing Script"',
    },
  ],
  license: "SIL Open Font License 1.1",
  summary: OFL_SUMMARY,
  source: "https://openfontlicense.org",
  text: "ofl-1.1",
};

const UNSPLASH_SUMMARY = {
  tr: "Unsplash Lisansı kapsamındadır. Fotoğraflar ticari kullanım dahil ücretsiz kullanılabilir; izin almak ya da fotoğrafçıyı anmak gerekmez, yine de burada belirtilmiştir.",
  en: "Covered by the Unsplash License. The photos are free to use, including commercially; permission and credit are not required, but credit is given here.",
};
const PEXELS_SUMMARY = {
  tr: "Pexels Lisansı kapsamındadır. Fotoğraflar ticari kullanım dahil ücretsiz kullanılabilir; anma zorunlu değildir, yine de burada belirtilmiştir.",
  en: "Covered by the Pexels License. The photos are free to use, including commercially; attribution is not required, but credit is given here.",
};
const SAMPLE_USE = {
  tr: "Ana ekrandaki Örnek ürünler ve galeri kapaklarında görünen ürün fotoğrafları.",
  en: "Product photos shown in Home's sample products and the gallery posters.",
};
/** The sample product photos in assets/samples (docs/samples/products/LICENSES.md has the source pages). */
const SAMPLE_PHOTOS_UNSPLASH: License = {
  id: "sample-photos-unsplash",
  name: { tr: "Örnek ürün fotoğrafları (Unsplash)", en: "Sample product photos (Unsplash)" },
  use: SAMPLE_USE,
  items: [
    {
      name: "Deri çanta / Leather tote",
      copyright:
        "Photo by Irene Kredenets, https://unsplash.com/photos/brown-leather-handbag-on-white-surface-tcVH_BwHtrc",
    },
    {
      name: "Nemlendirici krem / Moisturizer",
      copyright:
        "Photo by pmv chamara, https://unsplash.com/photos/a-jar-of-honey-with-a-gold-lid-kHuQ0_7Y0Mk (label retouched)",
    },
    {
      name: "Filtre kahve / Filter coffee",
      copyright:
        "Photo by With Mahdy, https://unsplash.com/photos/a-brown-paper-bag-sitting-on-top-of-a-white-table-wizWrRZJXSg",
    },
    {
      name: "Gümüş yüzük / Silver ring",
      copyright:
        "Photo by Peaky Frames, https://unsplash.com/photos/a-silver-ring-sitting-on-top-of-a-white-surface-Wcj6PVLiipQ",
    },
  ],
  license: "Unsplash License",
  summary: UNSPLASH_SUMMARY,
  source: "https://unsplash.com/license",
  text: "unsplash",
};
const SAMPLE_PHOTOS_PEXELS: License = {
  id: "sample-photos-pexels",
  name: { tr: "Örnek ürün fotoğrafları (Pexels)", en: "Sample product photos (Pexels)" },
  use: SAMPLE_USE,
  items: [
    {
      name: "Kırmızı stiletto / Red stiletto",
      copyright:
        "Photo by Valentin Ivantsov, https://www.pexels.com/photo/bright-red-high-heels-on-white-background-39316280/",
    },
    {
      name: "Kokulu mum / Scented candle",
      copyright:
        "Photo by Katrin Bolovtsova, https://www.pexels.com/photo/white-candle-in-gray-background-6311976/",
    },
  ],
  license: "Pexels License",
  summary: PEXELS_SUMMARY,
  source: "https://www.pexels.com/license/",
  text: "pexels",
};

export const LICENSES: readonly License[] = [
  {
    id: "depth-anything-v2-small",
    name: "Depth Anything V2 Small (Core ML)",
    use: {
      tr: "Stüdyo ışığı için ürün fotoğrafından cihaz üzerinde derinlik tahmini.",
      en: "On-device depth estimation from the product photo for the studio light.",
    },
    copyright:
      "Core ML model © Apple Inc. Original model © Lihe Yang, Bingyi Kang, Zilong Huang, Zhen Zhao, Xiaogang Xu, Jiashi Feng, Hengshuang Zhao (Depth Anything V2).",
    license: "Apache License 2.0",
    summary: APACHE_SUMMARY,
    source: "https://huggingface.co/apple/coreml-depth-anything-v2-small",
    text: "apache-2.0",
  },
  {
    id: "open-source-javascript",
    name: "React Native, Expo",
    use: {
      tr: "Uygulamanın arayüzü ve altyapısı, bunlara bağlı açık kaynak JavaScript kitaplıklarıyla birlikte.",
      en: "The app's interface and runtime, together with the open-source JavaScript libraries they depend on.",
    },
    copyright:
      "© Meta Platforms, Inc. and affiliates (React Native); © 650 Industries, Inc. (Expo); and the respective authors of each library.",
    license: "MIT License",
    summary: MIT_SUMMARY,
    source: "https://github.com/facebook/react-native",
    text: "mit",
  },
  FONTS,
  SAMPLE_PHOTOS_UNSPLASH,
  SAMPLE_PHOTOS_PEXELS,
];
