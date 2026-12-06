/** Product switches for this release. */
export const FEATURES = {
  /** AI video generation through a paired workstation; not part of v1. */
  aiStudio: false,
  /**
   * AI Sahne: the product photo placed in an AI scene by the cloud worker
   * (cloud.ts). Also needs EXPO_PUBLIC_CLOUD_URL at build time, so a build
   * without the worker keeps the feature hidden.
   */
  aiScene: true,
  /**
   * Store screenshot builds only (CI simulator, `EXPO_PUBLIC_SCREENSHOT_MODE=1`
   * at bundle time): shows Pro features without a purchase. Never set for
   * App Store / TestFlight builds, so it is always false there.
   */
  screenshotMode: process.env.EXPO_PUBLIC_SCREENSHOT_MODE === "1",
  testerPro: process.env.EXPO_PUBLIC_TESTER_PRO === "1",
  accounts: process.env.EXPO_PUBLIC_ACCOUNTS === "1",
} as const;

/**
 * QA diagnostics for the simulator run only (`EXPO_PUBLIC_QA_DIAG=1` at bundle
 * time): Home exposes the sample poster pipeline's state as a hidden element
 * (testID "poster-diag"). Never set for App Store / TestFlight builds, so it
 * is always false there and nothing extra is rendered or tracked.
 */
export const QA_DIAG = process.env.EXPO_PUBLIC_QA_DIAG === "1";

/**
 * QA only (`EXPO_PUBLIC_QA_QUALITY=720p|1080p` at bundle time): the editor
 * renders at this quality whatever the plan or preset says, so a slow
 * simulator can run 720p. Anything else (unset, empty, a typo) is null, and
 * then nothing changes. Never set for App Store / TestFlight builds.
 */
const qaQualityRaw = process.env.EXPO_PUBLIC_QA_QUALITY;
export const QA_QUALITY: "720p" | "1080p" | null =
  qaQualityRaw === "720p" || qaQualityRaw === "1080p" ? qaQualityRaw : null;

/**
 * QA only (`EXPO_PUBLIC_QA_RECIPE=1` at bundle time): an override that makes
 * the editor render the "Yeni Koleksiyon" recipe when no gallery variant was
 * chosen, so the simulator run can show the multi-scene renderer from any
 * entry. Production reaches recipes through Home's template gallery (the
 * `variant` route param, src/gallery.ts). Never set for App Store /
 * TestFlight builds (not in any eas.json profile), so it is always false there.
 */
export const QA_RECIPE = process.env.EXPO_PUBLIC_QA_RECIPE === "1";

/**
 * QA only (`EXPO_PUBLIC_QA_EDITORIAL=1` at bundle time): the plain sample
 * link (`vidora://create?sample=1`, the classic editor) opens the editorial
 * video on its bundled sample too. Home's "Örnekle dene" and the Editoryal
 * cards open it in every build (`editorial` route param). Never set for App Store /
 * TestFlight builds (not in any eas.json profile), so it is always false there.
 */
export const QA_EDITORIAL = process.env.EXPO_PUBLIC_QA_EDITORIAL === "1";

/**
 * QA only (`EXPO_PUBLIC_QA_LOCK=1` at bundle time): the editorial sample's three AI shots are
 * made on the device (one exactly where the product stands, one shifted inside the search window,
 * one outside) and run through the paste-back (src/product-lock.ts), so the simulator log shows
 * locked / locked / ai. Never set for App Store / TestFlight builds (not in any eas.json profile).
 */
export const QA_LOCK = process.env.EXPO_PUBLIC_QA_LOCK === "1";

/**
 * QA only (`EXPO_PUBLIC_QA_COVER=1|2|3` at bundle time): the Dergi kapağı card skips the photo
 * picker and opens /cover on one of the bundled sample photos (assets/editorial: 1 flatlay,
 * 2 refSpa, 3 vanity), so the simulator run can build a cover. 0 = off. Never set for store builds.
 */
const qaCoverRaw = process.env.EXPO_PUBLIC_QA_COVER;
export const QA_COVER: 0 | 1 | 2 | 3 =
  qaCoverRaw === "1" ? 1 : qaCoverRaw === "2" ? 2 : qaCoverRaw === "3" ? 3 : 0;

/**
 * QA only (`EXPO_PUBLIC_QA_MASK=instance|person|depth|color`): forces the cover's subject-mask
 * method; null (unset or anything else) keeps "auto". Never set for store builds.
 */
const qaMaskRaw = process.env.EXPO_PUBLIC_QA_MASK;
export const QA_MASK: "instance" | "person" | "depth" | "color" | null =
  qaMaskRaw === "instance" ||
  qaMaskRaw === "person" ||
  qaMaskRaw === "depth" ||
  qaMaskRaw === "color"
    ? qaMaskRaw
    : null;

/**
 * QA only (`EXPO_PUBLIC_QA_COVER_CONTROL=1`): saving the cover also saves a control still with the
 * title in front, so the behind layout can be compared with it. Never set for store builds.
 */
export const QA_COVER_CONTROL = process.env.EXPO_PUBLIC_QA_COVER_CONTROL === "1";

/**
 * True in the simulator QA build (either QA switch above): a slow machine, so
 * the render stall watchdog waits longer. Always false in store builds.
 */
export const QA_SLOW_RENDER = QA_DIAG || QA_QUALITY !== null;

/**
 * One flow only: photo > editor > video > save. Rows and tools outside it are
 * hidden, not deleted; set to false to bring them all back.
 */
export const SINGLE_FLOW = true;

/**
 * Templates offered in the single flow's Şablon tool, in tile order. The
 * others stay in the code (hidden), never deleted.
 */
export const SINGLE_FLOW_TEMPLATES = ["campaign", "discount", "showcase"] as const;

/** Dark Reveal is available only in opt-in QA bundles and compatible native builds. */
export const QA_CINEMATIC = process.env.EXPO_PUBLIC_QA_CINEMATIC === "1";
