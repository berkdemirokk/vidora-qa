import AVFoundation
import CoreImage
import CoreML
import CoreText
import ExpoModulesCore
import ImageIO
import UIKit
import Vision
#if canImport(FoundationModels)
import FoundationModels
#endif
#if canImport(Translation)
import Translation
#endif

// Product videos: cut a product out of a photo and render a template video
// from it entirely on the device. Templates are plain keyframe data built in
// TypeScript (src/product-templates.ts); this file only interpolates and draws.

// MARK: - Errors

private enum ProductFailure: LocalizedError {
  case invalid(String)
  case coded(String, String)
  case busy
  case cancelled
  case unavailable
  /// A newer preview request (or a render) replaced this preview pass.
  case stalePreview
  /// The app went to the background, where iOS takes the encoder away.
  case backgrounded

  var errorDescription: String? {
    switch self {
    case .invalid(let reason): return reason
    case .coded(let code, let reason): return "\(code): \(reason)"
    case .busy: return "Another product video is already rendering."
    case .cancelled: return "The product video was cancelled."
    case .stalePreview: return "product-preview-stale: A newer preview replaced this one."
    case .backgrounded:
      return "product-backgrounded: The video was stopped because the app went to the background. Keep Vidora open while it renders."
    case .unavailable: return "The system could not encode this video."
    }
  }

  static let noSpace = ProductFailure.coded("product-no-space", "The device is out of storage.")
}

/// True when `error` (or an error under it) means the disk is full:
/// Cocoa 640 (NSFileWriteOutOfSpaceError), POSIX 28 (ENOSPC) or
/// AVFoundation -11807 (AVError.diskFull).
private func isOutOfSpace(_ error: Error) -> Bool {
  var current: NSError? = error as NSError
  var depth = 0
  while let e = current, depth < 8 {
    if (e.domain == NSCocoaErrorDomain && e.code == NSFileWriteOutOfSpaceError)
      || (e.domain == NSPOSIXErrorDomain && e.code == Int(ENOSPC))
      || (e.domain == AVFoundationErrorDomain && e.code == AVError.Code.diskFull.rawValue) {
      return true
    }
    current = e.userInfo[NSUnderlyingErrorKey] as? NSError
    depth += 1
  }
  return false
}

/// Writes `data`, reporting a full disk as "product-no-space".
private func writeFile(_ data: Data, to url: URL, options: Data.WritingOptions = []) throws {
  do {
    try data.write(to: url, options: options)
  } catch {
    throw isOutOfSpace(error) ? ProductFailure.noSpace : error
  }
}

// MARK: - App in the background

/// Whether the app is in the background, and how many times it went there.
/// iOS takes the GPU away in the background, so Core Image work (previews,
/// stills, cut-outs) started or finished there may come out degraded.
private enum AppActivity {
  private static let lock = NSLock()
  private static var background = false
  private static var epoch: UInt64 = 0
  private static var observers: [NSObjectProtocol] = []

  /// Starts observing; call once when the module is created.
  static func start() {
    lock.lock()
    defer { lock.unlock() }
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    observers.append(center.addObserver(
      forName: Notification.Name("UIApplicationDidEnterBackgroundNotification"), object: nil, queue: nil
    ) { _ in
      AppActivity.lock.lock()
      AppActivity.background = true
      AppActivity.epoch &+= 1
      AppActivity.lock.unlock()
    })
    observers.append(center.addObserver(
      forName: Notification.Name("UIApplicationDidBecomeActiveNotification"), object: nil, queue: nil
    ) { _ in
      AppActivity.lock.lock()
      AppActivity.background = false
      AppActivity.lock.unlock()
    })
  }

  /// A mark to compare with later: nil while the app is in the background.
  static func mark() -> UInt64? {
    lock.lock()
    defer { lock.unlock() }
    return background ? nil : epoch
  }

  /// True when the app is in the foreground and has not left it since `mark`.
  static func unchanged(since mark: UInt64?) -> Bool {
    guard let mark else { return false }
    lock.lock()
    defer { lock.unlock() }
    return !background && epoch == mark
  }
}

// MARK: - JS records

struct ProductKeySpec: Record {
  init() {}
  @Field var t: Double = 0
  @Field var x: Double = 0.5
  @Field var y: Double = 0.5
  @Field var scale: Double = 0.5
  @Field var rotation: Double = 0
  @Field var opacity: Double = 1
  /// Turn around the vertical axis in degrees (perspective), -35...35.
  @Field var yaw: Double = 0
  @Field var ease: String = "inOut"
}

struct ProductTextSpec: Record {
  init() {}
  @Field var text: String = ""
  @Field var start: Double = 0
  @Field var end: Double = 0
  @Field var y: Double = 0.5
  @Field var size: Double = 0.06
  @Field var weight: String = "bold"
  @Field var color: String = "#FFFFFF"
  @Field var fill: String = ""
  @Field var animation: String = "fade"
  /// How the text leaves when it ends before the video; "" = mirror of `animation`.
  @Field var exit: String = ""
  /// Struck through (old price).
  @Field var strike: Bool = false
  /// Type family: system, modern, elegant, editorial, impact, poster, script or italic.
  @Field var font: String = "system"
  /// Extra letter spacing in ems.
  @Field var tracking: Double = 0
  /// 0...1 soft dark shadow behind the glyphs; 0 = the default light shadow.
  @Field var shadow: Double = 0
  /// Horizontal centre as a fraction of the frame width (0...1); 0.5 = centred.
  @Field var x: Double = 0.5
  /// End-lockup text in a scenes video: the band behind it is measured each frame and, under 4.5:1
  /// contrast, the text switches to dark ink or gets a soft local scrim. false = rendered as before.
  @Field var lockup: Bool = false
  /// Drawn between the background and the subject mask (cover template). Needs scenes.count <= 1.
  @Field var behind: Bool = false
  /// Degrees clockwise, -90...90 (spine line: -90 reads bottom to top).
  @Field var rotation: Double = 0
  /// > 0: one line, shrunk until it is at most this fraction of the frame width (0.3...0.96).
  @Field var fitWidth: Double = 0
  /// LOOK V2 "textTiming": entrance length in seconds (0...1); 0.5 = as before.
  @Field var enter: Double = 0.5
  /// LOOK V2 "textTiming": exit length in seconds (0...2); 0 = a third of the text's life (0.15...0.4), as before.
  @Field var exitDuration: Double = 0
  /// LOOK V2 "textTiming": no default drop shadow under a plain text (dark type on a light ground).
  @Field var noShadow: Bool = false
  /// LOOK V2 "shake": > 0 with `strike`: the strike is a bar that grows from its left end over this many seconds (one-line texts).
  @Field var strikeIn: Double = 0
}

struct ProductBackgroundSpec: Record {
  init() {}
  @Field var top: String = "#222222"
  @Field var bottom: String = "#000000"
  @Field var glow: String = "#444444"
  @Field var floor: Bool = false
  /// Local scene image drawn instead of the gradient; empty = none.
  @Field var image: String = ""
  /// Horizontal part of the image to use (fractions of its width).
  @Field var imageX: Double = 0
  @Field var imageWidth: Double = 1
  /// Vertical part of the image to use (fractions of its height, from the top).
  @Field var imageY: Double = 0
  @Field var imageHeight: Double = 1
  /// 0...1 strength of the top/bottom darkening over the image.
  @Field var shade: Double = 1
  /// 0 < split < 1: hard two-colour split instead of the gradient; `top` fills
  /// x < split * width, `bottom` the rest. 0 = the top-to-bottom gradient.
  @Field var split: Double = 0
  /// LOOK V2 "shapes": 0 < panel < 1: hard horizontal edge instead of the gradient; `top` fills
  /// y < panel * height (from the top), `bottom` the rest; no glow. 0 = as before.
  @Field var panel: Double = 0
}

struct ProductCameraSpec: Record {
  init() {}
  @Field var zoomFrom: Double = 1
  @Field var zoomTo: Double = 1
}

struct ProductSweepSpec: Record {
  init() {}
  @Field var start: Double = 0
  @Field var duration: Double = 1
}

struct ProductSparkleSpec: Record {
  init() {}
  @Field var count: Int = 0
  @Field var color: String = "#FFFFFF"
  @Field var seed: Int = 1
}

/// A camera cut: from `t` the camera zooms by `zoom` onto a point given as
/// offsets from the product centre in product widths/heights.
struct ProductShotSpec: Record {
  init() {}
  @Field var t: Double = 0
  @Field var zoom: Double = 1
  @Field var focusX: Double = 0
  @Field var focusY: Double = 0
}

/// Finishing strengths, each 0...1.
struct ProductLookSpec: Record {
  init() {}
  @Field var grain: Double = 0.35
  @Field var vignette: Double = 0.3
  @Field var sceneBlur: Double = 0.4
  @Field var parallax: Double = 0.4
  @Field var harmonize: Double = 0.4
  /// 0...1 strength of the cut-out edge refinement (erode + feather); 0 = off.
  @Field var edge: Double = 1
  /// 0...1 strength of the floor reflection when `reflection` is on (1 = 0.32 alpha).
  @Field var reflectionStrength: Double = 1
  /// 0...1 opt-in film grain over the finished frame of a multi-scene video (cover template); 0 = off.
  /// Not tied to `grain`, which is baked into the single-product background only. Ignored (no error)
  /// on the single-product path: only multi-scene videos read it.
  @Field var filmGrain: Double = 0
}

struct ProductMusicSpec: Record {
  init() {}
  @Field var uri: String = ""
  @Field var volume: Double = 1
}

/// How a scene enters: "cut", "push", "wipe", "zoom" or "blur" over `duration`
/// seconds, or "flash" (hard cut with one white frame; duration ignored), or
/// "whip": both scenes slide along `direction` ("left", "right", "up", "down")
/// with motion blur peaking mid-transition.
struct SceneTransitionSpec: Record {
  init() {}
  @Field var kind: String = "cut"
  @Field var duration: Double = 0
  @Field var direction: String = "left"
}

/// A warm light leak over the finished frame from `start` to `end` seconds.
struct LightLeakSpec: Record {
  init() {}
  @Field var start: Double = 0
  @Field var end: Double = 0
  /// 0...1.
  @Field var strength: Double = 0.6
  /// "#RRGGBB" tint; "" = the warm film burn. A tint also adds a full-frame screen wash.
  @Field var color: String = ""
}

/// A small rounded photo card over the whole finished frame (after grade, leaks, flash and
/// vignette, under the texts) from `start` to `end` seconds. `x`/`y` are the card centre and
/// `width` its width, all as fractions of the frame; `rotation` degrees clockwise, `corner`
/// a fraction of the card width, `shadow` 0...1.
struct InsetCardSpec: Record {
  init() {}
  @Field var uri: String = ""
  @Field var start: Double = 0
  @Field var end: Double = 0
  @Field var x: Double = 0.5
  @Field var y: Double = 0.5
  @Field var width: Double = 0.2
  @Field var rotation: Double = 0
  @Field var corner: Double = 0.06
  @Field var shadow: Double = 0.5
}

/// Colour grade of a multi-scene video, applied after the scenes and before
/// the texts; each value -1...1, all 0 = no grade.
struct ProductGradeSpec: Record {
  init() {}
  @Field var warmth: Double = 0
  @Field var saturation: Double = 0
  @Field var contrast: Double = 0
  /// Positive lifts the blacks toward a warm grey; negative deepens them.
  @Field var fade: Double = 0
  /// 0...1 opt-in: gamma-space black-point lift (1 = blacks at about 0.12). 0 = off.
  @Field var blackPoint: Double = 0
  /// 0...1 opt-in: exposure plus a small chroma bias of each photo/depth scene toward the cut's mean. 0 = off.
  @Field var match: Double = 0
  /// 0...1 opt-in: Lanczos resample plus a mild luminance sharpen of photo/depth scenes. 0 = off.
  @Field var sharpen: Double = 0
}

/// One scene of a multi-scene video. `keys` and `shots` are relative to `start`.
/// "cutout": drawn like the single-product spec with `image` as the product.
/// "photo": `image` cover-fills the frame; the keys' scale is a zoom (1 = exact
/// fill, values below 1 count as 1, at most 3), x/y the photo point
/// (fractions) put at the frame centre, as far as the photo still covers it,
/// and rotation a camera roll (degrees, clockwise, clamped to ±8).
/// "depth": the photo split into depth layers (Depth Anything) for a 2.5D
/// camera move; scale = dolly (1...1.4), x/y = camera offset (-1...1),
/// rotation = roll as in photo; yaw and opacity are ignored. Without depth it
/// is drawn as a photo scene.
/// "cards": 2 to 4 of `images` as rounded, bordered cards over the background,
/// each rotated a few degrees (`rotations`, clamped to ±12), entering one
/// after the other and then drifting slowly; keys and shots are ignored.
struct ProductSceneSpec: Record {
  init() {}
  @Field var start: Double = 0
  @Field var image: String = ""
  @Field var mode: String = "cutout"
  @Field var keys: [ProductKeySpec] = []
  /// Cut-out scenes only; nil uses the video's background.
  @Field var background: ProductBackgroundSpec? = nil
  @Field var shots: [ProductShotSpec] = []
  @Field var transition: SceneTransitionSpec = SceneTransitionSpec()
  /// 0...1 black over a photo scene, for text.
  @Field var shade: Double = 0
  /// Cards scenes only: the card photos (2 to 4).
  @Field var images: [String] = []
  /// Cards scenes only: degrees clockwise per card; missing = alternating about ±5.
  @Field var rotations: [Double] = []
  /// Cards scenes only: "staggered" (2 to 4 cards) or "carousel" (3 to 8 cards sliding along a
  /// diagonal, one slot per `step` seconds, looping; rotations[0] tilts all, default -8).
  @Field var layout: String = "staggered"
  /// Carousel only: seconds per slot (0.3...2).
  @Field var step: Double = 0.7143
  /// Photo scenes only: file URI of a subject mask (white = subject) made by subjectMask.
  @Field var mask: String = ""
  /// Carousel only, opt-in: 2 = karusel v2 (slots -1.3...2.6, at most 4 cards visible, positions keep advancing, no loop). 1 = the old layout.
  @Field var carouselVersion: Int = 1
  /// "split" (before/after) scenes: `images` = [before, after]; the divider sweeps left to right from `dividerAt` over `dividerDuration` seconds.
  @Field var dividerAt: Double = 0.6
  @Field var dividerDuration: Double = 1.2
  /// Where the sweep stops, fraction of the width (0...1, default 1 = full sweep); the left side shows the "after" photo.
  @Field var dividerTo: Double = 1
  @Field var dividerLine: Bool = true
  /// "grid" scenes: `images` = 4 to 9 photos; gap and corner as fractions of the frame / cell width, stagger = seconds between cells scaling in.
  @Field var gridGap: Double = 0.02
  @Field var gridCorner: Double = 0.05
  @Field var gridStagger: Double = 0
  /// LOOK V2 "fade": cut-out scenes only: the product may run past the frame's sides (no 0.9 W fit),
  /// up to 1.5 frame pixels per source pixel.
  @Field var bleed: Bool = false
  /// LOOK V2 "productCrop": cut-out scenes only: normalized [x, y, w, h] of the image that is the product
  /// (the rest is dropped before the product is placed). nil = the whole image.
  @Field var productCrop: [Double]? = nil
  /// LOOK V2 "photo3d": depth scenes only: play the photo as a 3D shot (camera arc + push around the
  /// product, cut-out separated, hole filled, backdrop extended). nil = today's depth scene. If the
  /// shot cannot be prepared the scene is drawn as a depth scene with its `keys` (never fails).
  @Field var shot3d: ProductShot3DSpec? = nil
}

/// LOOK V2 "photo3d". All values are validated in prepareScenes (`shot3dValid`); defaults = the PC proof
/// plus the judge's fixes. The scene's `keys` are used only by the fallback; the shot ignores them.
struct ProductShot3DSpec: Record {
  init() {}
  /// File URI of the cut-out made from the scene's `image` (ProductCutout output). Required.
  @Field var cutout: String = ""
  /// Total camera arc in degrees around the product's vertical axis; the sign is the direction
  /// (positive: the camera travels to the right). |arc| 4...16.
  @Field var arc: Double = 12
  /// End camera distance / start distance (push-in). 0.75...1 (1 = no push).
  @Field var push: Double = 0.86
  /// "inOut" | "out" | "linear" (ProductRenderer.ease).
  @Field var ease: String = "inOut"
  /// Product box width as a fraction of the frame width at the start of the move. 0.3...0.85.
  @Field var size: Double = 0.58
  /// Product box centre height as a fraction of the frame height. 0.3...0.7.
  @Field var y: Double = 0.54
  /// Depth of field strength (backdrop blur away from the product). 0...1, 0 = all sharp.
  @Field var focus: Double = 0.6
  /// Contact shadow darkness under the base. 0...0.6, 0 = none.
  @Field var shadow: Double = 0.35
  /// Light sweep peak over the product. 0...0.6, 0 = none.
  @Field var sweep: Double = 0.4
}

/// LOOK V2 "shapes": a flat shape over the finished scene and the inset cards, under the texts.
/// `kind` "rect" or "disc"; `x`/`y` the centre and `width` as fractions of the frame, `height` a
/// fraction of the frame height (a disc uses `width` for both); `rotation` degrees clockwise;
/// `corner` 0...0.5 of the shorter side; `animation` "cut", "pop", "stamp" or "wipe" (grows from
/// its left end) over `enter` seconds.
struct ProductShapeSpec: Record {
  init() {}
  @Field var kind: String = "rect"
  @Field var x: Double = 0.5
  @Field var y: Double = 0.5
  @Field var width: Double = 0.5
  @Field var height: Double = 0.1
  @Field var rotation: Double = 0
  @Field var corner: Double = 0
  @Field var color: String = "#FFFFFF"
  @Field var opacity: Double = 1
  @Field var start: Double = 0
  @Field var end: Double = 0
  @Field var animation: String = "cut"
  @Field var enter: Double = 0.27
}

/// LOOK V2 "shake": the whole frame (not the watermark) jolts vertically for 5/30 s from `t`;
/// `amount` is the first offset as a fraction of the frame width (0...0.05).
struct ProductShakeSpec: Record {
  init() {}
  @Field var t: Double = 0
  @Field var amount: Double = 0.015
}

/// A brand logo over the finished frame (multi-scene videos): `corner` "tl" | "tr" | "bl" | "br",
/// `size` its width as a fraction of the frame width, drawn like the watermark with the PNG's alpha.
struct ProductLogoSpec: Record {
  init() {}
  @Field var uri: String = ""
  @Field var corner: String = "tr"
  @Field var size: Double = 0.14
  @Field var opacity: Double = 1
}

/// Falling particles over the scenes (multi-scene videos): "snow", "confetti" or "sparkle", a pure
/// function of (seed, index, time). `speed` and `size` are multipliers.
struct ProductParticleSpec: Record {
  init() {}
  @Field var kind: String = "snow"
  @Field var count: Int = 40
  @Field var color: String = "#FFFFFF"
  @Field var seed: Int = 1
  @Field var speed: Double = 1
  @Field var size: Double = 1
}

struct ProductCinematicSpec: Record {
  init() {}
  @Field var preset: String = ""
  @Field var beam: Double = 1
  @Field var rearFog: Double = 1
  @Field var frontFog: Double = 1
  @Field var dust: Double = 1
}

struct ProductVideoSpec: Record {
  init() {}
  @Field var product: String = ""
  @Field var quality: String = "720p"
  @Field var duration: Double = 8
  @Field var fps: Int = 30
  /// "compact" keeps marketplace uploads small; "high" for social apps.
  @Field var bitrate: String = "high"
  @Field var background: ProductBackgroundSpec = ProductBackgroundSpec()
  @Field var camera: ProductCameraSpec = ProductCameraSpec()
  @Field var keys: [ProductKeySpec] = []
  @Field var shadow: Bool = true
  @Field var reflection: Bool = false
  @Field var sweeps: [ProductSweepSpec] = []
  @Field var sparkles: ProductSparkleSpec? = nil
  @Field var texts: [ProductTextSpec] = []
  @Field var watermark: Bool = true
  @Field var music: ProductMusicSpec? = nil
  /// 0...1 strength of the depth-based relief light; 0 turns it off.
  @Field var relief: Double = 0
  /// Frame shape: "9:16", "4:5", "1:1" or "2:3".
  @Field var ratio: String = "9:16"
  /// "full": cast shadow plus contact shadow; "contact": only the soft occlusion under the base.
  @Field var shadowStyle: String = "full"
  /// Texts the template builder left out ("cta", "badge"); informational only.
  @Field var dropped: [String] = []
  /// Camera cuts; empty = one continuous shot.
  @Field var shots: [ProductShotSpec] = []
  /// Composite finishing; nil uses the defaults of ProductLookSpec.
  @Field var look: ProductLookSpec? = nil
  /// Multi-scene video; empty = the single-product path.
  @Field var scenes: [ProductSceneSpec] = []
  /// Multi-scene videos only: colour grade; nil or all 0 = none.
  @Field var grade: ProductGradeSpec? = nil
  /// Multi-scene videos only: warm light leaks over the finished frame.
  @Field var leaks: [LightLeakSpec] = []
  /// Multi-scene videos only: small photo cards over the finished frame (at most 4).
  @Field var insets: [InsetCardSpec] = []
  /// Multi-scene videos only: a brand logo, above the texts, under the watermark; nil = none.
  @Field var logo: ProductLogoSpec? = nil
  /// Multi-scene videos only: falling particles over the scenes, under the texts; nil = none.
  @Field var particles: ProductParticleSpec? = nil
  /// LOOK V2 "shapes": multi-scene videos only: flat shapes under the texts (at most 12).
  @Field var shapes: [ProductShapeSpec] = []
  /// LOOK V2 "shake": multi-scene videos only: frame jolts (at most 8).
  @Field var shakes: [ProductShakeSpec] = []
  /// LOOK V2 "fade": set by sceneSpec from the scene's `bleed`; not read from JS.
  @Field var bleed: Bool = false
  /// LOOK V2 "productCrop": set by sceneSpec from the scene's `productCrop`; not read from JS.
  @Field var productCrop: [Double]? = nil
  /// Optional effects on the single-product path. Older projects omit this field.
  @Field var cinematic: ProductCinematicSpec? = nil
}

// MARK: - One render at a time

private final class RenderState {
  private let lock = NSLock()
  private var active = false
  private var cancelled = false
  private var backgrounded = false
  private var task: Task<String, Error>?

  func begin() throws {
    lock.lock()
    defer { lock.unlock() }
    if active { throw ProductFailure.busy }
    active = true
    cancelled = false
    backgrounded = false
    task = nil
  }

  /// Cancels because the app left the foreground; `wasBackgrounded` then reports it.
  func cancelForBackground() {
    lock.lock()
    if active { backgrounded = true }
    lock.unlock()
    cancel()
  }

  var wasBackgrounded: Bool {
    lock.lock()
    defer { lock.unlock() }
    return backgrounded
  }

  func end() {
    lock.lock()
    defer { lock.unlock() }
    active = false
    task = nil
  }

  func attach(_ newTask: Task<String, Error>) {
    lock.lock()
    let shouldCancel = cancelled
    if active { task = newTask }
    lock.unlock()
    if shouldCancel { newTask.cancel() }
  }

  var isCancelled: Bool {
    lock.lock()
    defer { lock.unlock() }
    return cancelled
  }

  func cancel() {
    lock.lock()
    guard active else {
      lock.unlock()
      return
    }
    cancelled = true
    let current = task
    lock.unlock()
    current?.cancel()
  }
}

// MARK: - Previews: one at a time, newest wins

/// Preview passes run one after another on a serial queue. Every request
/// (and every render) takes a new generation; a pass whose generation is no
/// longer current stops before preparing and between frames.
private final class PreviewGate: @unchecked Sendable {
  private let lock = NSLock()
  private var generation: UInt64 = 0
  private let queue = DispatchQueue(label: "app.vidora.product.preview", qos: .userInitiated)

  /// Makes every queued or running preview pass stale.
  @discardableResult
  func invalidate() -> UInt64 {
    lock.lock()
    defer { lock.unlock() }
    generation &+= 1
    return generation
  }

  func isCurrent(_ token: UInt64) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return generation == token
  }

  /// Runs `work` on the preview queue; it gets a check that is false once a
  /// newer request arrived or the app went to the background (then the pass
  /// ends as stale: nothing drawn in the background is handed out).
  func run<T>(_ work: @escaping (_ isCurrent: @escaping () -> Bool) throws -> T) async throws -> T {
    let token = invalidate()
    let mark = AppActivity.mark()
    return try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<T, Error>) in
      queue.async {
        do {
          let current = { self.isCurrent(token) && AppActivity.unchanged(since: mark) }
          guard current() else { throw ProductFailure.stalePreview }
          let result = try work(current)
          // A pass that ran into the background may hold degraded frames.
          guard current() else { throw ProductFailure.stalePreview }
          continuation.resume(returning: result)
        } catch {
          continuation.resume(throwing: error)
        }
      }
    }
  }
}

extension PreviewGate {
  /// The async twin of `run` for the preview proxy: it takes a new token and an `AppActivity` mark,
  /// checks before starting, hands `work` a check that is false once a newer call arrived or the app
  /// went to the background, and checks again at the end. A stale pass ends with `.stalePreview`.
  /// The JS queue runs one preview call at a time, so no serial queue is needed.
  func runAsync<T>(_ work: @escaping (_ isCurrent: @escaping () -> Bool) async throws -> T) async throws -> T {
    let token = invalidate()
    let mark = AppActivity.mark()
    let current: () -> Bool = { self.isCurrent(token) && AppActivity.unchanged(since: mark) }
    guard current() else { throw ProductFailure.stalePreview }
    do {
      let result = try await work(current)
      guard current() else { throw ProductFailure.stalePreview }
      return result
    } catch {
      // A pass cut short because it went stale reports that, not the cancel it caused inside.
      if !current() { throw ProductFailure.stalePreview }
      throw error
    }
  }
}

// MARK: - Shared screen-lock counter

/// One idle-timer counter for the product render and the editor export, so one finishing never
/// turns the other's screen-lock guard off. The preview proxy never uses it.
@MainActor
enum IdleTimerCounter {
  private static var users = 0

  static func acquire() {
    users += 1
    UIApplication.shared.isIdleTimerDisabled = true
  }

  static func release() {
    users = max(0, users - 1)
    if users == 0 { UIApplication.shared.isIdleTimerDisabled = false }
  }
}

// MARK: - Long renders: keep the screen on, ask for background time

/// Ends the background task exactly once, whether time runs out or the render finishes.
@MainActor
private final class ProductBackgroundTicket {
  var task = UIBackgroundTaskIdentifier.invalid

  func finish() {
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}

@MainActor
private enum ProductWorkGuard {
  /// `onExpire` runs if iOS takes the background time away; the render is then cancelled.
  static func begin(onExpire: @escaping () -> Void) -> ProductBackgroundTicket {
    IdleTimerCounter.acquire()
    let ticket = ProductBackgroundTicket()
    ticket.task = UIApplication.shared.beginBackgroundTask(withName: "Vidora product video") {
      onExpire()
      ticket.finish()
    }
    return ticket
  }

  static func end(_ ticket: ProductBackgroundTicket) {
    IdleTimerCounter.release()
    ticket.finish()
  }
}

// MARK: - Module

public class KareviaProductModule: Module {
  private let renderState = RenderState()
  private let previewGate = PreviewGate()

  public func definition() -> ModuleDefinition {
    Name("KareviaProduct")

    Events("onRenderProgress")

    OnCreate {
      AppActivity.start()
      // The app's font chips draw in these faces before any video text does.
      ProductFonts.registerOnce()
    }

    /// Cuts the main subject out of a photo and writes it as a PNG with
    /// transparency, cropped to the subject. Requires iOS 17.
    AsyncFunction("cutout") { (source: URL, dest: URL) async throws -> [String: Any] in
      guard source.isFileURL, dest.isFileURL else {
        throw ProductFailure.invalid("Only local files are supported.")
      }
      guard !FileManager.default.fileExists(atPath: dest.path) else {
        throw ProductFailure.invalid("The destination file already exists.")
      }
      // Vision and Core Image need the GPU, which iOS takes away in the background.
      let mark = AppActivity.mark()
      guard mark != nil else { throw ProductCutout.backgrounded }
      // The module's deployment target is iOS 17, so the cut-out is always available.
      let work = Task.detached(priority: .userInitiated) { () throws -> [String: Any] in
        try ProductCutout.run(source: source, dest: dest)
      }
      let result: [String: Any]
      do {
        result = try await work.value
      } catch {
        if !AppActivity.unchanged(since: mark) { throw ProductCutout.backgrounded }
        throw error
      }
      // A result made while the app was away may be degraded: drop it.
      guard AppActivity.unchanged(since: mark) else {
        try? FileManager.default.removeItem(at: dest)
        throw ProductCutout.backgrounded
      }
      return result
    }

    /// The full-frame subject mask of a photo for the magazine cover template (a PNG, white =
    /// subject) with its measurements. `method` is "auto" (the app) or one of "instance",
    /// "person", "depth", "color" (QA). Throws "product-subject-none" when nothing is found.
    AsyncFunction("subjectMask") { (source: URL, dest: URL, method: String) async throws -> [String: Any] in
      guard source.isFileURL, dest.isFileURL else {
        throw ProductFailure.invalid("Only local files are supported.")
      }
      guard !FileManager.default.fileExists(atPath: dest.path) else {
        throw ProductFailure.invalid("The destination file already exists.")
      }
      guard ProductSubject.methods.contains(method) else {
        throw ProductFailure.invalid("Unsupported subject method.")
      }
      // Vision and Core Image need the GPU, which iOS takes away in the background.
      let mark = AppActivity.mark()
      guard mark != nil else { throw ProductCutout.backgrounded }
      let work = Task.detached(priority: .userInitiated) { () throws -> [String: Any] in
        try ProductSubject.run(source: source, dest: dest, method: method)
      }
      let result: [String: Any]
      do {
        result = try await work.value
      } catch {
        if !AppActivity.unchanged(since: mark) { throw ProductCutout.backgrounded }
        throw error
      }
      // A result made while the app was away may be degraded: drop it.
      guard AppActivity.unchanged(since: mark) else {
        try? FileManager.default.removeItem(at: dest)
        throw ProductCutout.backgrounded
      }
      return result
    }

    /// LOOK V2 "palette": the six raw colours of a cut-out PNG (luma bands 0-5, 5-25, 40-60, 75-95,
    /// 95-100 % and the saturated cluster) as "#RRGGBB"; JS makes the film's palette from them.
    AsyncFunction("productPalette") { (source: URL) async throws -> [String] in
      guard source.isFileURL else {
        throw ProductFailure.invalid("Only local files are supported.")
      }
      let work = Task.detached(priority: .userInitiated) { () throws -> [String] in
        try ProductRenderer.productPalette(source)
      }
      return try await work.value
    }

    AsyncFunction("render") { (spec: ProductVideoSpec, dest: URL) async throws -> String in
      try self.renderState.begin()
      defer { self.renderState.end() }
      // The render gets the device to itself: pending preview passes stop.
      self.previewGate.invalidate()
      // Keep the screen awake and ask for background time, as the editor export does.
      let state = self.renderState
      let ticket = await ProductWorkGuard.begin(onExpire: { state.cancel() })
      defer { Task { @MainActor in ProductWorkGuard.end(ticket) } }
      // In the background iOS revokes the hardware encoder and the GPU: stop
      // right away with a clear error instead of failing somewhere inside.
      let observer = NotificationCenter.default.addObserver(
        forName: Notification.Name("UIApplicationDidEnterBackgroundNotification"), object: nil, queue: nil
      ) { _ in state.cancelForBackground() }
      defer { NotificationCenter.default.removeObserver(observer) }
      guard dest.isFileURL else { throw ProductFailure.invalid("The destination must be a local file.") }
      guard !FileManager.default.fileExists(atPath: dest.path) else {
        throw ProductFailure.invalid("The destination file already exists.")
      }
      let emit: (Double) -> Void = { [weak self] value in
        let clamped = max(0, min(1, value.isFinite ? value : 0))
        self?.sendEvent("onRenderProgress", ["progress": clamped])
      }
      let work = Task<String, Error> {
        try await ProductRenderer.run(spec: spec, dest: dest, state: state, emit: emit)
      }
      state.attach(work)
      do {
        return try await work.value
      } catch {
        try? FileManager.default.removeItem(at: dest)
        if state.wasBackgrounded { throw ProductFailure.backgrounded }
        if state.isCancelled || error is CancellationError { throw ProductFailure.cancelled }
        if isOutOfSpace(error) { throw ProductFailure.noSpace }
        throw error
      }
    }

    Function("cinematicFeatures") { () -> [String] in
      ["dark-reveal"]
    }

    Function("cancelRender") {
      self.renderState.cancel()
    }

    /// Physical RAM in bytes, for choosing the render quality on older phones.
    Function("deviceMemory") { () -> Double in
      return Double(ProcessInfo.processInfo.physicalMemory)
    }

    /// True in builds that render split and grid scenes, karusel v2, logo and particles
    /// (and accept 12 texts, 4 insets); JS gates those opt-ins on it.
    Function("sprint4Features") { () -> Bool in
      return true
    }

    /// LOOK V2 additions this build draws; JS gates each on its name.
    Function("look2Features") { () -> [String] in
      return ["textTiming", "shapes", "shake", "palette", "fade", "productCrop", "photo3d"]
    }

    /// Short ad copy from Apple's on-device model (iOS 26, Apple Intelligence).
    /// Returns {available: false} when the model or language is unavailable;
    /// otherwise {available: true, text}, parsed in TypeScript.
    AsyncFunction("suggestCopy") { (category: String, product: String, lang: String) async throws -> [String: Any] in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        return try await ProductCopywriter.suggest(category: category, product: product, lang: lang)
      }
      #endif
      return ["available": false]
    }

    /// Whether suggestCopy can run for `lang`, without generating anything:
    /// {available, reason} with reason "device" (not eligible), "off" (Apple
    /// Intelligence turned off), "notReady" (model still downloading),
    /// "language" (not offered in this language) or "os" (before iOS 26).
    AsyncFunction("copyAvailability") { (lang: String) -> [String: Any] in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        return ProductCopywriter.availability(lang: lang)
      }
      #endif
      return ["available": false, "reason": "os"]
    }

    /// Marketplace listing text (title, description, bullets, keywords) from
    /// Apple's on-device model as raw text; the prompt asks for JSON, parsed in
    /// TypeScript (src/listing.ts). Throws "product-listing-unavailable" when
    /// the model or the language cannot be used.
    AsyncFunction("listingText") { (name: String, category: String, price: String, lang: String) async throws -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        return try await ProductCopywriter.listing(name: name, category: category, price: price, lang: lang)
      }
      #endif
      throw ProductCopyErrors.listingUnavailable
    }

    /// The texts translated on the device (Translation framework, iOS 26
    /// session without UI), in order. Any failure, including languages that
    /// are not downloaded yet, throws "product-translate-unavailable".
    AsyncFunction("translateTexts") { (texts: [String], source: String, target: String) async throws -> [String] in
      #if canImport(Translation)
      if #available(iOS 26.0, *) {
        return try await ProductTranslator.translate(texts, source: source, target: target)
      }
      #endif
      throw ProductCopyErrors.translateUnavailable
    }

    /// Which languages listing text can be written in ("tr", "en", "de") and
    /// translated into: {write: [...], translate: [...]}. Translation targets
    /// are only checked when something can be written.
    AsyncFunction("textAvailability") { () async -> [String: Any] in
      var write: [String] = []
      var translate: [String] = []
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        write = ProductCopywriter.listingLanguages()
      }
      #endif
      #if canImport(Translation)
      if #available(iOS 26.0, *) {
        translate = await ProductTranslator.availableTargets(from: write)
      }
      #endif
      return ["write": write, "translate": translate]
    }

    /// Puts `text` on the general pasteboard ("Kopyala" in the listing sheet).
    AsyncFunction("copyText") { (text: String) async throws -> Bool in
      await MainActor.run {
        UIPasteboard.general.string = text
      }
      return true
    }

    /// One frame of the video as a JPEG, for previews. Runs on the preview
    /// queue; a newer preview request or a render makes it fail with
    /// "product-preview-stale".
    AsyncFunction("frame") { (spec: ProductVideoSpec, time: Double, dest: URL) async throws -> String in
      guard dest.isFileURL else { throw ProductFailure.invalid("The destination must be a local file.") }
      guard time.isFinite, time >= 0 else { throw ProductFailure.invalid("Invalid preview time.") }
      return try await self.previewGate.run { isCurrent in
        try ProductRenderer.previewFrame(spec: spec, time: time, dest: dest, isCurrent: isCurrent)
      }
    }

    /// One frame as an image ("Görsel olarak kaydet", marketplace images):
    /// PNG when `dest` ends in .png, otherwise JPEG. `width` 0 gives the video
    /// size; otherwise that width (500...4096) in the spec's shape.
    AsyncFunction("still") { (spec: ProductVideoSpec, time: Double, dest: URL, width: Double, maxBytes: Double) async throws -> [String: Any] in
      guard dest.isFileURL else { throw ProductFailure.invalid("The destination must be a local file.") }
      guard time.isFinite, time >= 0 else { throw ProductFailure.invalid("Invalid still time.") }
      guard width.isFinite, width == 0 || (width >= 500 && width <= 4096) else {
        throw ProductFailure.invalid("Unsupported image size.")
      }
      guard maxBytes.isFinite, maxBytes >= 0, maxBytes <= 1e10 else { throw ProductFailure.invalid("Invalid file size limit.") }
      let stillBackgrounded = ProductFailure.coded(
        "product-still-backgrounded", "The app went to the background while the image was drawn.")
      let mark = AppActivity.mark()
      guard mark != nil else { throw stillBackgrounded }
      let work = Task.detached(priority: .userInitiated) { () throws -> [String: Any] in
        try ProductRenderer.still(spec: spec, time: time, dest: dest, width: width, maxBytes: Int(maxBytes))
      }
      let result: [String: Any]
      do {
        result = try await work.value
      } catch {
        if !AppActivity.unchanged(since: mark) { throw stillBackgrounded }
        throw error
      }
      // Drawn (partly) in the background: Core Image may have returned a degraded image.
      guard AppActivity.unchanged(since: mark) else {
        try? FileManager.default.removeItem(at: dest)
        throw stillBackgrounded
      }
      return result
    }

    /// Size and brightness of a photo used as a scene: upright pixel size,
    /// mean luma, and the mean luma of the text bands of its centred 9:16 part.
    AsyncFunction("imageInfo") { (source: URL) async throws -> [String: Any] in
      guard source.isFileURL else { throw ProductFailure.invalid("Only local files are supported.") }
      let work = Task.detached(priority: .userInitiated) { () throws -> [String: Any] in
        try ProductImages.info(source)
      }
      return try await work.value
    }

    /// Many small frames for the playing preview. The scene is prepared once,
    /// then each time in `times` is drawn `width` px wide (240...1080, default
    /// 360; height by ratio) into `destDir` as frame-000.jpg, frame-001.jpg, …
    /// Returns the file URLs in order.
    AsyncFunction("frames") { (spec: ProductVideoSpec, times: [Double], destDir: URL, width: Double?) async throws -> [String] in
      let w: CGFloat = width.map { $0.isFinite ? CGFloat(min(1080, max(240, $0.rounded()))) : 360 } ?? 360
      guard destDir.isFileURL else { throw ProductFailure.invalid("The destination must be a local folder.") }
      guard !times.isEmpty, times.count <= 240 else { throw ProductFailure.invalid("Invalid preview times.") }
      guard times.allSatisfy({ $0.isFinite && $0 >= 0 }) else { throw ProductFailure.invalid("Invalid preview time.") }
      return try await self.previewGate.run { isCurrent in
        try ProductRenderer.previewFrames(spec: spec, times: times, destDir: destDir, width: w, isCurrent: isCurrent)
      }
    }

    /// The editor's preview as a real low-resolution MP4 (music muxed in) plus a poster JPEG next to it
    /// (`dest` with .jpg). `width` is clamped to 360...720 and made even; `fps` is 24 or 30. Runs under
    /// the preview gate (never under the render state): a newer preview call, a render or the background
    /// makes it fail with "product-preview-stale". Returns {uri, poster, width, height, fps, ms, thermal}.
    AsyncFunction("proxy") { (spec: ProductVideoSpec, dest: URL, width: Double, fps: Int, posterTime: Double) async throws -> [String: Any] in
      guard dest.isFileURL else { throw ProductFailure.invalid("The destination must be a local file.") }
      guard !FileManager.default.fileExists(atPath: dest.path) else {
        throw ProductFailure.invalid("The destination file already exists.")
      }
      guard width.isFinite else { throw ProductFailure.invalid("Invalid preview width.") }
      guard fps == 24 || fps == 30 else { throw ProductFailure.invalid("Unsupported preview frame rate.") }
      guard posterTime.isFinite, posterTime >= 0 else { throw ProductFailure.invalid("Invalid poster time.") }
      try ProductRenderer.validate(spec)
      let w = CGFloat((min(720, max(360, width)) / 2).rounded() * 2)
      let poster = dest.deletingPathExtension().appendingPathExtension("jpg")
      return try await self.previewGate.runAsync { isCurrent in
        try await ProductRenderer.proxy(
          spec: spec, dest: dest, poster: poster, width: w, fps: fps, posterTime: posterTime, isCurrent: isCurrent)
      }
    }

    /// Makes the running preview pass (frames or proxy) stale at once, so it stops between frames.
    Function("cancelPreview") {
      _ = self.previewGate.invalidate()
    }
  }
}

// MARK: - On-device copywriting

#if canImport(FoundationModels)
@available(iOS 26.0, *)
private enum ProductCopywriter {
  static func availability(lang: String) -> [String: Any] {
    let model = SystemLanguageModel.default
    switch model.availability {
    case .available:
      let code = lang == "tr" ? "tr" : "en"
      guard model.supportedLanguages.contains(where: { $0.languageCode?.identifier == code }) else {
        return ["available": false, "reason": "language"]
      }
      return ["available": true, "reason": ""]
    case .unavailable(.deviceNotEligible):
      return ["available": false, "reason": "device"]
    case .unavailable(.appleIntelligenceNotEnabled):
      return ["available": false, "reason": "off"]
    case .unavailable(.modelNotReady):
      return ["available": false, "reason": "notReady"]
    default:
      // A reason added in a later iOS: treat as temporary, the app asks again.
      return ["available": false, "reason": "notReady"]
    }
  }

  static func suggest(category: String, product: String, lang: String) async throws -> [String: Any] {
    let model = SystemLanguageModel.default
    guard case .available = model.availability else { return ["available": false] }
    let code = lang == "tr" ? "tr" : "en"
    guard model.supportedLanguages.contains(where: { $0.languageCode?.identifier == code }) else {
      return ["available": false]
    }
    let name = String(product.prefix(60))
    let kind = String(category.prefix(40))
    let instructions: String
    let prompt: String
    if code == "tr" {
      instructions = """
        Sen bir e-ticaret reklam metin yazarısın. Kısa, doğal ve abartısız Türkçe yazarsın. \
        Sağlık, indirim ya da garanti gibi doğrulanamayan iddialar uydurmazsın. Emoji kullanmazsın.
        """
      prompt = """
        Ürün kategorisi: \(kind). Ürün: \(name.isEmpty ? "belirtilmedi" : name).
        Dikey ürün videosu için 3 başlık (en fazla 5 kelime) ve 3 harekete geçirici çağrı (en fazla 4 kelime) yaz.
        Her başlığı "B: " ile, her çağrıyı "Ç: " ile başlayan ayrı bir satıra yaz. Başka bir şey yazma.
        """
    } else {
      instructions = """
        You are an e-commerce ad copywriter. You write short, natural, understated English. \
        You never invent unverifiable claims such as health benefits, discounts or warranties. No emoji.
        """
      prompt = """
        Product category: \(kind). Product: \(name.isEmpty ? "not given" : name).
        Write 3 headlines (at most 5 words) and 3 calls to action (at most 4 words) for a vertical product video.
        Put each headline on its own line starting with "B: " and each call to action on its own line starting with "C: ". Nothing else.
        """
    }
    let session = LanguageModelSession(instructions: instructions)
    let response = try await session.respond(to: prompt)
    return ["available": true, "text": response.content]
  }

  /// Listing languages the model can write in now, in a fixed order; empty
  /// when the model cannot run (not eligible, turned off, downloading).
  static func listingLanguages() -> [String] {
    let model = SystemLanguageModel.default
    guard case .available = model.availability else { return [] }
    return ["tr", "en", "de"].filter { code in
      model.supportedLanguages.contains(where: { $0.languageCode?.identifier == code })
    }
  }

  /// Raw model text for a marketplace listing; the prompt asks for one JSON object.
  static func listing(name: String, category: String, price: String, lang: String) async throws -> String {
    let model = SystemLanguageModel.default
    guard case .available = model.availability else { throw ProductCopyErrors.listingUnavailable }
    let code = ["tr", "en", "de"].contains(lang) ? lang : "en"
    guard model.supportedLanguages.contains(where: { $0.languageCode?.identifier == code }) else {
      throw ProductCopyErrors.listingUnavailable
    }
    let product = String(name.prefix(80))
    let kind = String(category.prefix(40))
    let cost = String(price.prefix(30))
    let language: String
    let locale: String
    if code == "tr" {
      language = "Turkish"
      locale = "tr_TR"
    } else if code == "de" {
      language = "German"
      locale = "de_DE"
    } else {
      language = "English"
      locale = "en_US"
    }
    let instructions = """
      You write product listings for online marketplaces. The person's locale is \(locale). \
      You MUST respond in \(language). Write plain, natural, understated text. \
      Never invent unverifiable claims such as health benefits, discounts, warranties or certifications. \
      Never invent materials, sizes or features that are not given. No emoji. \
      Answer with one JSON object only, no other text.
      """
    let prompt = """
      Product: \(product.isEmpty ? "not given" : product)
      Category: \(kind)
      Price: \(cost.isEmpty ? "not given" : cost)
      Write a marketplace listing in \(language) as one JSON object with exactly these keys:
      "title": a product title of at most 90 characters,
      "description": 2 or 3 short sentences,
      "bullets": an array of 3 to 5 short feature lines,
      "keywords": an array of 8 to 15 search keywords.
      Do not mention the price unless it is given.
      """
    let session = LanguageModelSession(instructions: instructions)
    let response = try await session.respond(to: prompt)
    return response.content
  }
}
#endif

/// Coded errors of the listing text and translation functions, usable on every iOS version.
private enum ProductCopyErrors {
  static let listingUnavailable = ProductFailure.coded(
    "product-listing-unavailable", "Listing text is not available on this device.")
  static let translateUnavailable = ProductFailure.coded(
    "product-translate-unavailable", "Translation is not available on this device right now.")
}

// MARK: - On-device translation

#if canImport(Translation)
@available(iOS 26.0, *)
private enum ProductTranslator {
  /// Languages a listing can be translated into.
  static let targetCodes = ["en", "de", "fr", "es", "ar", "ru"]
  /// Source languages (the listing's own language).
  static let sourceCodes = ["tr", "en", "de"]
  static let maxTexts = 40
  static let maxLength = 4000

  /// True only for a pair that is installed: the session without UI cannot
  /// download languages, so ".supported" (downloadable) would always fail.
  static func usable(_ status: LanguageAvailability.Status) -> Bool {
    switch status {
    case .installed:
      return true
    default:
      return false
    }
  }

  /// Targets that every one of `sources` can be translated into; empty when
  /// there is no source. Main actor: the framework's isolation is not relied on.
  @MainActor
  static func availableTargets(from sources: [String]) async -> [String] {
    guard !sources.isEmpty else { return [] }
    let availability = LanguageAvailability()
    var result: [String] = []
    for target in targetCodes {
      var ok = true
      for source in sources where source != target {
        let status = await availability.status(
          from: Locale.Language(identifier: source), to: Locale.Language(identifier: target))
        if !usable(status) {
          ok = false
          break
        }
      }
      if ok { result.append(target) }
    }
    return result
  }

  /// `texts` translated from `source` into `target`, in order; empty texts stay empty.
  /// Main actor: creating and using the session never depends on its isolation.
  @MainActor
  static func translate(_ texts: [String], source: String, target: String) async throws -> [String] {
    guard sourceCodes.contains(source), targetCodes.contains(target), source != target,
          texts.count <= maxTexts else {
      throw ProductCopyErrors.translateUnavailable
    }
    var output: [String] = []
    output.reserveCapacity(texts.count)
    do {
      // `try` keeps this compiling should the initialiser ever throw (otherwise only a warning).
      let session = try TranslationSession(
        installedSource: Locale.Language(identifier: source), target: Locale.Language(identifier: target))
      for text in texts {
        let trimmed = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(maxLength))
        if trimmed.isEmpty {
          output.append("")
          continue
        }
        let response = try await session.translate(trimmed)
        output.append(response.targetText)
      }
    } catch {
      NSLog("[VidoraTranslate] translation failed: %@", String(describing: error))
      throw ProductCopyErrors.translateUnavailable
    }
    return output
  }
}
#endif

// MARK: - Photos (scenes, photo check)

private enum ProductImages {
  /// Upright pixel size of the image at `url` (EXIF orientations 5...8 swap the sides).
  static func pixelSize(_ url: URL) -> CGSize? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let w = (props[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue,
          let h = (props[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue,
          w > 0, h > 0 else { return nil }
    let orientation = (props[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
    return orientation >= 5 && orientation <= 8 ? CGSize(width: h, height: w) : CGSize(width: w, height: h)
  }

  /// The image turned upright (EXIF) with its longer side at most `maxSide` (never enlarged).
  static func upright(_ url: URL, maxSide: CGFloat) -> CGImage? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    let longest = pixelSize(url).map { max($0.width, $0.height) } ?? maxSide
    let side = max(16, min(maxSide, longest))
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: Int(side.rounded()),
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  /// RGBA pixels (premultiplied, rows top to bottom) of `image` drawn at `size`.
  static func pixels(_ image: CGImage, size: CGSize) -> (data: [UInt8], width: Int, height: Int)? {
    let w = max(1, Int(size.width.rounded())), h = max(1, Int(size.height.rounded()))
    var data = [UInt8](repeating: 0, count: w * h * 4)
    let drawn: Bool = data.withUnsafeMutableBytes { buffer in
      guard let ctx = CGContext(
        data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
      ctx.interpolationQuality = .medium
      ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
      return true
    }
    return drawn ? (data, w, h) : nil
  }

  /// Rec. 709 luma (0...255) of an opaque or premultiplied pixel at byte `i`.
  @inline(__always) static func luma(_ d: [UInt8], _ i: Int) -> Double {
    0.2126 * Double(d[i]) + 0.7152 * Double(d[i + 1]) + 0.0722 * Double(d[i + 2])
  }

  /// Mean luma (0...1) of rows `top..<bottom` and columns `left..<right`.
  static func meanLuma(_ p: (data: [UInt8], width: Int, height: Int),
                       left: Int, right: Int, top: Int, bottom: Int) -> Double {
    let x0 = max(0, left), x1 = min(p.width, right), y0 = max(0, top), y1 = min(p.height, bottom)
    guard x0 < x1, y0 < y1 else { return 0 }
    var sum = 0.0, count = 0
    for y in y0..<y1 {
      for x in x0..<x1 {
        sum += luma(p.data, (y * p.width + x) * 4)
        count += 1
      }
    }
    return count > 0 ? sum / Double(count) / 255 : 0
  }

  static func info(_ url: URL) throws -> [String: Any] {
    guard let size = pixelSize(url), let image = upright(url, maxSide: 256) else {
      throw ProductFailure.coded("product-unreadable", "The photo could not be read.")
    }
    guard let p = pixels(image, size: CGSize(width: image.width, height: image.height)) else {
      throw ProductFailure.unavailable
    }
    // The centred 9:16 part (what sceneCrop takes) and its text bands.
    let aspect = Double(p.width) / Double(max(1, p.height))
    var left = 0, right = p.width, top = 0, bottom = p.height
    if aspect >= 9.0 / 16.0 {
      let w = Int((Double(p.height) * 9 / 16).rounded())
      left = (p.width - w) / 2
      right = left + w
    } else {
      let h = Int((Double(p.width) * 16 / 9).rounded())
      top = (p.height - h) / 2
      bottom = top + h
    }
    let band = Double(bottom - top)
    func row(_ f: Double) -> Int { top + Int((band * f).rounded()) }
    return [
      "width": Int(size.width.rounded()),
      "height": Int(size.height.rounded()),
      "meanLuma": meanLuma(p, left: 0, right: p.width, top: 0, bottom: p.height),
      "topLuma": meanLuma(p, left: left, right: right, top: row(0.05), bottom: row(0.28)),
      "bottomLuma": meanLuma(p, left: left, right: right, top: row(0.7), bottom: row(0.97)),
    ]
  }

  /// Photo check for a cut-out: variance of the Laplacian of the product's
  /// luma (at most 512 px on the long side, only where the product and its
  /// four neighbours are opaque; -1 if too few such pixels) and the mean luma
  /// (0...1) of the whole photo.
  static func quality(cutout: CGImage, photo: CGImage) -> [String: Double] {
    var sharpness = -1.0
    var fill: Double?
    let longest = CGFloat(max(cutout.width, cutout.height))
    let scale = min(1, 512 / max(1, longest))
    if let p = pixels(cutout, size: CGSize(width: CGFloat(cutout.width) * scale, height: CGFloat(cutout.height) * scale)),
       p.width >= 3, p.height >= 3 {
      let d = p.data, w = p.width
      var opaque = 0
      for i in stride(from: 3, to: w * p.height * 4, by: 4) where d[i] >= 128 { opaque += 1 }
      fill = Double(opaque) / Double(w * p.height)
      var sum = 0.0, sumSq = 0.0, count = 0
      for y in 1..<(p.height - 1) {
        for x in 1..<(w - 1) {
          let i = (y * w + x) * 4
          let up = i - w * 4, down = i + w * 4, l = i - 4, r = i + 4
          guard d[i + 3] >= 242, d[up + 3] >= 242, d[down + 3] >= 242, d[l + 3] >= 242, d[r + 3] >= 242 else { continue }
          let lap = 4 * luma(d, i) - luma(d, up) - luma(d, down) - luma(d, l) - luma(d, r)
          sum += lap
          sumSq += lap * lap
          count += 1
        }
      }
      if count >= 500 {
        let mean = sum / Double(count)
        sharpness = max(0, sumSq / Double(count) - mean * mean)
      }
    }
    // Alpha-weighted mean: transparent pixels of a PNG that is already cut
    // out do not count as black (same value as before for opaque photos).
    var brightness = 0.5
    let photoScale = min(1, 128 / CGFloat(max(1, max(photo.width, photo.height))))
    if let p = pixels(photo, size: CGSize(width: CGFloat(photo.width) * photoScale, height: CGFloat(photo.height) * photoScale)) {
      var lumaSum = 0.0, alphaSum = 0.0
      for i in stride(from: 0, to: p.width * p.height * 4, by: 4) {
        lumaSum += luma(p.data, i)  // premultiplied: luma x alpha / 255
        alphaSum += Double(p.data[i + 3])
      }
      // Almost nothing opaque: no meaningful brightness, so no hint.
      if alphaSum / (255 * Double(max(1, p.width * p.height))) >= 0.05 {
        brightness = lumaSum / alphaSum
      }
    }
    var info = ["sharpness": sharpness, "brightness": brightness]
    info["fill"] = fill
    return info
  }
}

// MARK: - Cutout

@available(iOS 17.0, *)
private enum ProductCutout {
  static let maxSide: CGFloat = 2048
  static let noSubject = ProductFailure.coded("product-no-subject", "No product was found in the photo.")
  static let backgrounded = ProductFailure.coded(
    "product-cutout-backgrounded", "The app went to the background while the product was cut out.")

  /// What Vision's subject lifting gave.
  enum VisionResult {
    case found(CGImage, CGRect?)
    /// No subject, or one too small to use: the photo may really have none.
    case empty
    /// The request itself failed; says nothing about the photo.
    case failed(Error)
  }

  static func run(source: URL, dest: URL) throws -> [String: Any] {
    // Decoded straight at the working size (EXIF applied): a 48 MP photo is
    // never decoded in full. The UIImage path stays as a fallback.
    let upright: CGImage
    if let thumb = ProductImages.upright(source, maxSide: maxSide) {
      upright = thumb
    } else if let image = UIImage(contentsOfFile: source.path) {
      upright = try uprightImage(image)
    } else {
      throw ProductFailure.coded("product-unreadable", "The photo could not be read.")
    }
    let cg: CGImage
    let center: CGPoint?
    switch visionCutout(upright) {
    case .found(let image, let bounds):
      cg = image
      center = bounds.map { CGPoint(x: $0.midX, y: $0.midY) }
    case .empty:
      // Vision found nothing: try separating a plain background by colour.
      guard let plain = plainBackgroundCutout(upright) else { throw noSubject }
      cg = plain.image
      center = plain.center
    case .failed(let error):
      NSLog("[VidoraCutout] Vision failed: %@", String(describing: error))
      #if targetEnvironment(simulator)
      // The simulator has no subject lifting; QA runs use the colour cut-out.
      guard let plain = plainBackgroundCutout(upright) else { throw noSubject }
      cg = plain.image
      center = plain.center
      #else
      // Not the photo's fault: no reshoot hint, no colour-flood guess.
      throw ProductFailure.coded("product-cutout-failed", "The product could not be cut out. Try again.")
      #endif
    }
    guard cg.width >= 32, cg.height >= 32, let png = UIImage(cgImage: cg).pngData() else { throw noSubject }
    try writeFile(png, to: dest, options: [.withoutOverwriting])
    var quality = ProductImages.quality(cutout: cg, photo: upright)
    var result: [String: Any] = ["uri": dest.absoluteString, "width": cg.width, "height": cg.height]
    result["fill"] = quality.removeValue(forKey: "fill")
    result["quality"] = quality
    if let center {
      result["x"] = Double(center.x)
      result["y"] = Double(center.y)
    }
    return result
  }

  /// Apple's subject lifting (the same as in Photos).
  static func visionCutout(_ upright: CGImage) -> VisionResult {
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: upright, options: [:])
    do {
      try handler.perform([request])
      guard let observation = request.results?.first, !observation.allInstances.isEmpty else { return .empty }
      let masked = try observation.generateMaskedImage(
        ofInstances: observation.allInstances,
        from: handler,
        croppedToInstancesExtent: true)
      let ciImage = CIImage(cvPixelBuffer: masked)
      guard let cg = ProductRenderer.ciContext.createCGImage(ciImage, from: ciImage.extent) else {
        return .failed(ProductFailure.unavailable)
      }
      guard cg.width >= 32, cg.height >= 32 else { return .empty }
      return .found(cg, SubjectMasks.instanceBounds(observation, largestOnly: false))
    } catch {
      return .failed(error)
    }
  }

  /// For product shots on a plain background: everything reachable from the
  /// photo's edges through small colour steps is background; the largest
  /// remaining region is the product. Works on a 512 px copy and gives the
  /// softened mask at the photo's size (before any crop) and the product's
  /// box (Core Image space, bottom-left origin, padded). The cut-out and the
  /// cover template's subject mask both build on it.
  static func plainBackgroundMask(_ image: CGImage) -> (mask: CIImage, box: CGRect)? {
    let scale = min(1.0, 512.0 / Double(max(image.width, image.height)))
    let w = max(16, Int(Double(image.width) * scale)), h = max(16, Int(Double(image.height) * scale))
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let ctx = CGContext(
      data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
      let base = ctx.data else { return nil }
    ctx.interpolationQuality = .medium
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    let px = Array(UnsafeBufferPointer(start: base.assumingMemoryBound(to: UInt8.self), count: w * h * 4))
    let count = w * h

    func step(_ a: Int, _ b: Int) -> Int {
      abs(Int(px[a * 4]) - Int(px[b * 4])) + abs(Int(px[a * 4 + 1]) - Int(px[b * 4 + 1]))
        + abs(Int(px[a * 4 + 2]) - Int(px[b * 4 + 2]))
    }

    // 1. Background: flood fill from every edge pixel through small colour steps.
    var background = [Bool](repeating: false, count: count)
    var queue = [Int]()
    queue.reserveCapacity(count)
    for x in 0..<w {
      for i in [x, (h - 1) * w + x] where !background[i] { background[i] = true; queue.append(i) }
    }
    for y in 0..<h {
      for i in [y * w, y * w + w - 1] where !background[i] { background[i] = true; queue.append(i) }
    }
    var head = 0
    while head < queue.count {
      let i = queue[head]
      head += 1
      let x = i % w, y = i / w
      for n in [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
      where n >= 0 && !background[n] && step(i, n) < 30 {
        background[n] = true
        queue.append(n)
      }
    }

    // 2. Product: the largest region that is not background.
    var label = [Int32](repeating: 0, count: count)
    var bestLabel: Int32 = 0, bestSize = 0, next: Int32 = 0
    for start in 0..<count where !background[start] && label[start] == 0 {
      next += 1
      label[start] = next
      var region = [start]
      var k = 0
      while k < region.count {
        let i = region[k]
        k += 1
        let x = i % w, y = i / w
        for n in [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
        where n >= 0 && !background[n] && label[n] == 0 {
          label[n] = next
          region.append(n)
        }
      }
      if region.count > bestSize { bestSize = region.count; bestLabel = next }
    }
    let share = Double(bestSize) / Double(count)
    guard bestLabel > 0, share > 0.02, share < 0.9 else { return nil }

    // 3. Mask and bounding box (rows top to bottom).
    var mask = [UInt8](repeating: 0, count: count)
    var minX = w, minY = h, maxX = 0, maxY = 0
    for i in 0..<count where label[i] == bestLabel {
      mask[i] = 255
      let x = i % w, y = i / w
      minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
    }
    guard let provider = CGDataProvider(data: Data(mask) as CFData),
          let maskImage = CGImage(
            width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: w,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
            provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    else { return nil }

    // 4. The softened mask at the full photo's size, and the product's box.
    let full = CIImage(cgImage: image)
    let sx = CGFloat(image.width) / CGFloat(w), sy = CGFloat(image.height) / CGFloat(h)
    let softMask = CIImage(cgImage: maskImage)
      .transformed(by: CGAffineTransform(scaleX: sx, y: sy))
      .clampedToExtent()
      .applyingGaussianBlur(sigma: 1.5)
      .cropped(to: full.extent)
    // Core Image's origin is bottom-left, so flip the top-down box.
    let pad: CGFloat = 4
    let box = CGRect(
      x: CGFloat(minX) * sx - pad,
      y: CGFloat(h - 1 - maxY) * sy - pad,
      width: CGFloat(maxX - minX + 1) * sx + pad * 2,
      height: CGFloat(maxY - minY + 1) * sy + pad * 2
    ).intersection(full.extent).integral
    guard box.width >= 32, box.height >= 32 else { return nil }
    return (softMask, box)
  }

  /// The product of a plain-background photo with transparency, cropped to the product.
  static func plainBackgroundCutout(_ image: CGImage) -> (image: CGImage, center: CGPoint)? {
    guard let found = plainBackgroundMask(image) else { return nil }
    let full = CIImage(cgImage: image)
    guard let blend = CIFilter(name: "CIBlendWithMask") else { return nil }
    blend.setValue(full, forKey: kCIInputImageKey)
    blend.setValue(CIImage.empty(), forKey: kCIInputBackgroundImageKey)
    blend.setValue(found.mask, forKey: kCIInputMaskImageKey)
    guard let output = blend.outputImage else { return nil }
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let cutout = ProductRenderer.ciContext.createCGImage(output, from: found.box, format: .RGBA8, colorSpace: space)
    else { return nil }
    // Core Image uses y up. The editor locates the subject from the top.
    return (cutout, CGPoint(x: found.box.midX / full.extent.width, y: 1 - found.box.midY / full.extent.height))
  }

  /// Applies the EXIF orientation and caps the longest side.
  static func uprightImage(_ image: UIImage) throws -> CGImage {
    let size = image.size
    guard size.width > 0, size.height > 0 else {
      throw ProductFailure.coded("product-unreadable", "The photo could not be read.")
    }
    let scale = min(1, maxSide / max(size.width, size.height))
    let target = CGSize(
      width: max(1, (size.width * scale).rounded()), height: max(1, (size.height * scale).rounded()))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    let rendered = UIGraphicsImageRenderer(size: target, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: target))
    }
    guard let cg = rendered.cgImage else {
      throw ProductFailure.coded("product-unreadable", "The photo could not be read.")
    }
    return cg
  }
}

// MARK: - Subject mask (cover template)

/// The cover template's subject: the mask of a whole photo (not cropped), tried by Vision's subject
/// lifting, person segmentation, Depth Anything, then the plain-background flood. The Vision and
/// Core Image parts are in KareviaSubject.swift (pure CGImage/CIImage); this file adds the depth and
/// colour methods, which need the private depth model and cut-out code.
@available(iOS 17.0, *)
private enum ProductSubject {
  static let maxSide: CGFloat = 2048
  static let methods: Set<String> = ["auto", "instance", "person", "depth", "color"]
  static let none = ProductFailure.coded(
    "product-subject-none", "No person or product could be separated; the title stays in front.")

  static func run(source: URL, dest: URL, method: String) throws -> [String: Any] {
    // The same decode (EXIF applied) as prepareScenes, so the mask and the photo share an aspect ratio.
    guard let upright = ProductImages.upright(source, maxSide: maxSide) else {
      throw ProductFailure.coded("product-unreadable", "The photo could not be read.")
    }
    let order = method == "auto" ? ["instance", "person", "depth", "color"] : [method]
    var found: SubjectMaskResult?
    // How plain the backdrop is, reported for every method (the JS picks Ürün mode from it).
    let plainEdge = plainEdgeShare(upright)
    for name in order {
      switch name {
      case "instance":
        found = SubjectMasks.instance(upright)
      case "person":
        found = SubjectMasks.person(upright)
      case "depth":
        if let mask = depthMask(upright, key: "subject|" + source.path) {
          found = SubjectMaskResult(mask: mask, method: "depth", instances: 1, largest: nil)
        }
      default:
        if let plain = ProductCutout.plainBackgroundMask(upright) {
          found = SubjectMaskResult(mask: plain.mask, method: "color", instances: 1, largest: nil)
        }
      }
      if found != nil { break }
    }
    guard let result = found else { throw none }
    let size = CGSize(width: upright.width, height: upright.height)
    guard let refined = SubjectMasks.refine(result.mask, size: size),
          let png = UIImage(cgImage: refined).pngData() else { throw none }
    try writeFile(png, to: dest, options: [.withoutOverwriting])
    var info = SubjectMasks.measure(mask: refined, photo: upright, largest: result.largest)
    info["uri"] = dest.absoluteString
    info["width"] = refined.width
    info["height"] = refined.height
    info["method"] = result.method
    info["plainEdge"] = (plainEdge * 100).rounded() / 100
    info["instances"] = result.instances
    return info
  }

  /// Share (0...1) of the photo's border pixels close to the border's median colour: how plain the
  /// backdrop is. Measured on a 128 px copy, over a 2 px ring.
  static func plainEdgeShare(_ image: CGImage) -> Double {
    let scale = min(1.0, 128.0 / Double(max(image.width, image.height)))
    let size = CGSize(width: max(8, Double(image.width) * scale), height: max(8, Double(image.height) * scale))
    guard let p = ProductImages.pixels(image, size: size) else { return 0 }
    var ring: [Int] = []
    for y in 0..<p.height {
      for x in 0..<p.width where x < 2 || y < 2 || x >= p.width - 2 || y >= p.height - 2 {
        ring.append((y * p.width + x) * 4)
      }
    }
    guard !ring.isEmpty else { return 0 }
    func median(_ channel: Int) -> Int {
      let values = ring.map { Int(p.data[$0 + channel]) }.sorted()
      return values[values.count / 2]
    }
    let r = median(0), g = median(1), b = median(2)
    let near = ring.filter { i in
      abs(Int(p.data[i]) - r) + abs(Int(p.data[i + 1]) - g) + abs(Int(p.data[i + 2]) - b) < 45
    }.count
    return Double(near) / Double(ring.count)
  }

  /// The nearest depth cluster (Otsu on the depth histogram), its largest connected part, feathered
  /// like the depth layers, scaled to the photo's size. nil when there is no depth or no usable region.
  static func depthMask(_ photo: CGImage, key: String) -> CIImage? {
    guard let field = ProductDepth.field(for: photo, key: key) else { return nil }
    let gw = field.width, gh = field.height
    let values = field.depth
    guard gw > 1, gh > 1, values.count == gw * gh else { return nil }
    // Otsu threshold over 64 bins.
    let bins = 64
    var histogram = [Double](repeating: 0, count: bins)
    for v in values { histogram[max(0, min(bins - 1, Int(v * Float(bins))))] += 1 }
    let total = Double(values.count)
    var sumAll = 0.0
    for i in 0..<bins { sumAll += Double(i) * histogram[i] }
    var weightBack = 0.0, sumBack = 0.0, bestVariance = -1.0, bestBin = bins / 2
    for i in 0..<bins {
      weightBack += histogram[i]
      if weightBack == 0 { continue }
      let weightFront = total - weightBack
      if weightFront == 0 { break }
      sumBack += Double(i) * histogram[i]
      let meanBack = sumBack / weightBack, meanFront = (sumAll - sumBack) / weightFront
      let variance = weightBack * weightFront * (meanBack - meanFront) * (meanBack - meanFront)
      if variance > bestVariance { bestVariance = variance; bestBin = i }
    }
    let threshold = Float(bestBin + 1) / Float(bins)
    // Largest connected component of the near pixels.
    var label = [Int32](repeating: 0, count: values.count)
    var bestLabel: Int32 = 0, bestSize = 0, next: Int32 = 0
    for start in 0..<values.count where values[start] > threshold && label[start] == 0 {
      next += 1
      label[start] = next
      var region = [start]
      var k = 0
      while k < region.count {
        let i = region[k]
        k += 1
        let x = i % gw, y = i / gw
        for n in [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1]
        where n >= 0 && values[n] > threshold && label[n] == 0 {
          label[n] = next
          region.append(n)
        }
      }
      if region.count > bestSize { bestSize = region.count; bestLabel = next }
    }
    let share = Double(bestSize) / total
    guard bestLabel > 0, share > 0.02, share < 0.9 else { return nil }
    var pixels = [UInt8](repeating: 0, count: values.count)
    for i in 0..<values.count where label[i] == bestLabel {
      let u = max(0, min(1, (values[i] - threshold) / ProductRenderer.depthFeather + 0.5))
      pixels[i] = UInt8(max(0, min(255, u * u * (3 - 2 * u) * 255)))
    }
    guard let provider = CGDataProvider(data: Data(pixels) as CFData),
          let gray = CGImage(
            width: gw, height: gh, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: gw,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
            provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    else { return nil }
    let full = CGRect(x: 0, y: 0, width: photo.width, height: photo.height)
    // No colour management: the values are alpha, not colour.
    return CIImage(cgImage: gray, options: [.colorSpace: NSNull()])
      .transformed(by: CGAffineTransform(scaleX: CGFloat(photo.width) / CGFloat(gw),
                                         y: CGFloat(photo.height) / CGFloat(gh)))
      .clampedToExtent()
      .cropped(to: full)
  }
}

// MARK: - Depth (Depth Anything V2 Small, on device)

/// Relative depth of the product on a small grid (1 = nearest), with its
/// surface slopes, used to light the product as if it had real relief.
private final class DepthField {
  let width: Int
  let height: Int
  /// The relative depth itself (0 = farthest, 1 = nearest), rows top to bottom.
  let depth: [Float]
  private let alpha: [Float]
  private let nx: [Float]
  private let ny: [Float]
  private let nz: [Float]

  init(width: Int, height: Int, depth: [Float], alpha: [Float]) {
    self.width = width
    self.height = height
    self.depth = depth
    self.alpha = alpha
    var nx = [Float](repeating: 0, count: depth.count)
    var ny = nx
    var nz = [Float](repeating: 1, count: depth.count)
    let relief: Float = 6  // how strongly slopes tilt the surface
    for y in 0..<height {
      for x in 0..<width {
        let i = y * width + x
        let l = depth[y * width + max(0, x - 1)], r = depth[y * width + min(width - 1, x + 1)]
        let u = depth[max(0, y - 1) * width + x], d = depth[min(height - 1, y + 1) * width + x]
        let gx = (r - l) * relief, gy = (d - u) * relief
        let length = (gx * gx + gy * gy + 1).squareRoot()
        nx[i] = -gx / length
        ny[i] = -gy / length
        nz[i] = 1 / length
      }
    }
    self.nx = nx
    self.ny = ny
    self.nz = nz
  }

  /// White highlights and soft shading for a light at `angle` (radians,
  /// image coordinates, y down) as a premultiplied RGBA image of grid size.
  func lightOverlay(angle: Double, strength: Double) -> CGImage? {
    var lx = Float(cos(angle)), ly = Float(sin(angle)), lz: Float = 0.7
    let ll = (lx * lx + ly * ly + lz * lz).squareRoot()
    lx /= ll; ly /= ll; lz /= ll
    // Half vector between the light and a viewer looking straight on.
    var hx = lx, hy = ly, hz = lz + 1
    let hl = (hx * hx + hy * hy + hz * hz).squareRoot()
    hx /= hl; hy /= hl; hz /= hl
    let k = Float(max(0, min(1, strength)))
    var pixels = [UInt8](repeating: 0, count: width * height * 4)
    for i in 0..<(width * height) where alpha[i] > 0.02 {
      let diffuse = max(0, nx[i] * lx + ny[i] * ly + nz[i] * lz)
      let specular = pow(max(0, nx[i] * hx + ny[i] * hy + nz[i] * hz), 28)
      let light = specular * 0.85 - (1 - diffuse) * 0.35
      let a = min(1, abs(light) * k) * alpha[i]
      let value: UInt8 = light > 0 ? UInt8(a * 255) : 0  // premultiplied white or black
      let o = i * 4
      // BGRA little-endian premultiplied-first layout.
      pixels[o] = value
      pixels[o + 1] = value
      pixels[o + 2] = value
      pixels[o + 3] = UInt8(a * 255)
    }
    let data = Data(pixels) as CFData
    guard let provider = CGDataProvider(data: data) else { return nil }
    return CGImage(
      width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
      space: CGColorSpace(name: CGColorSpace.sRGB)!,
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
      provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
  }
}

private enum ProductDepth {
  static let modelName = "DepthAnythingV2SmallF16P8"
  static let grid = 160
  /// After a real load failure, relief stays off for this long, then loading is tried again.
  static let retryDelay: TimeInterval = 60
  private static let lock = NSLock()
  private static var model: VNCoreMLModel?
  private static var failedAt: Date?
  /// The bundled package cannot be compiled (e.g. unreadable): relief stays
  /// off for the rest of the process instead of recompiling on every preview.
  private static var compileFailed = false
  private static var cache: [String: DepthField] = [:]

  /// Storing the compiled model failed (low storage, app suspended...): tried
  /// again after `retryDelay`.
  private struct TransientFailure: Error {
    let underlying: Error
  }

  /// MLModel.compileModel rejected the bundled package: not retried.
  private struct CompileFailure: Error {
    let underlying: Error
  }

  /// Depth for a product image, cached per file. Nil if the model is missing
  /// or fails; the video is then rendered without relief light.
  static func field(for product: CGImage, key: String) -> DepthField? {
    lock.lock()
    if let hit = cache[key] {
      lock.unlock()
      return hit
    }
    lock.unlock()
    guard let model = loadModel(), let field = estimate(product, model: model) else { return nil }
    lock.lock()
    if cache.count >= 16 { cache.removeAll() }
    cache[key] = field
    lock.unlock()
    return field
  }

  private static func loadModel() -> VNCoreMLModel? {
    lock.lock()
    defer { lock.unlock() }
    if let model { return model }
    if compileFailed { return nil }
    if let failedAt, Date().timeIntervalSince(failedAt) < retryDelay { return nil }
    var source: (url: URL, removable: Bool)?
    do {
      let found = try compiledModelURL()
      source = found
      let configuration = MLModelConfiguration()
      configuration.computeUnits = .all
      let loaded = try MLModel(contentsOf: found.url, configuration: configuration)
      let vision = try VNCoreMLModel(for: loaded)
      model = vision
      failedAt = nil
      NSLog("[VidoraDepth] model loaded from %@", found.url.lastPathComponent)
      return vision
    } catch let failure as TransientFailure {
      NSLog("[VidoraDepth] model not ready (retry in %.0f s): %@", retryDelay, String(describing: failure.underlying))
      failedAt = Date()
      return nil
    } catch let failure as CompileFailure {
      NSLog("[VidoraDepth] model package cannot be compiled, relief off until the next launch: %@",
            String(describing: failure.underlying))
      compileFailed = true
      return nil
    } catch {
      NSLog("[VidoraDepth] model load failed: %@", String(describing: error))
      // A compiled copy we made ourselves may be damaged: drop it so the
      // next attempt compiles a fresh one.
      if let source, source.removable { try? FileManager.default.removeItem(at: source.url) }
      failedAt = Date()
      return nil
    }
  }

  /// Uses a model compiled at build time if present; otherwise compiles the
  /// bundled .mlpackage once and keeps it in Application Support.
  /// `removable` is true for that Application Support copy.
  private static func compiledModelURL() throws -> (url: URL, removable: Bool) {
    let bundles = [Bundle.main, Bundle(for: KareviaProductModule.self)]
    for bundle in bundles {
      if let url = bundle.url(forResource: modelName, withExtension: "mlmodelc") { return (url, false) }
    }
    let fm = FileManager.default
    let folder: URL
    do {
      folder = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("VidoraModels", isDirectory: true)
    } catch {
      throw TransientFailure(underlying: error)
    }
    let cached = folder.appendingPathComponent(modelName + ".mlmodelc", isDirectory: true)
    if fm.fileExists(atPath: cached.path) { return (cached, true) }
    for bundle in bundles {
      guard let package = bundle.url(forResource: modelName, withExtension: "mlpackage") else { continue }
      let compiled: URL
      do {
        compiled = try MLModel.compileModel(at: package)
      } catch {
        // A full disk is worth another try; anything else is the package itself.
        if isOutOfSpace(error) { throw TransientFailure(underlying: error) }
        throw CompileFailure(underlying: error)
      }
      do {
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        try? fm.removeItem(at: cached)
        try fm.moveItem(at: compiled, to: cached)
      } catch {
        throw TransientFailure(underlying: error)
      }
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      var target = cached
      try? target.setResourceValues(values)
      return (cached, true)
    }
    // Neither a compiled model nor a package is in the app: a real failure.
    throw ProductFailure.unavailable
  }

  private static func estimate(_ product: CGImage, model: VNCoreMLModel) -> DepthField? {
    let aspect = Double(product.width) / Double(max(1, product.height))
    let gw = aspect >= 1 ? grid : max(8, Int((Double(grid) * aspect).rounded()))
    let gh = aspect >= 1 ? max(8, Int((Double(grid) / aspect).rounded())) : grid
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let info = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue

    // The model sees the product on neutral grey, so the background reads flat.
    let size = CGSize(width: product.width, height: product.height)
    guard let flat = CGContext(data: nil, width: product.width, height: product.height, bitsPerComponent: 8,
                               bytesPerRow: 0, space: space, bitmapInfo: info) else { return nil }
    flat.setFillColor(CGColor(srgbRed: 0.5, green: 0.5, blue: 0.5, alpha: 1))
    flat.fill(CGRect(origin: .zero, size: size))
    flat.draw(product, in: CGRect(origin: .zero, size: size))
    guard let flattened = flat.makeImage() else { return nil }

    let request = VNCoreMLRequest(model: model)
    request.imageCropAndScaleOption = .scaleFill
    do {
      try VNImageRequestHandler(cgImage: flattened, options: [:]).perform([request])
    } catch {
      NSLog("[VidoraDepth] request failed: %@", String(describing: error))
      return nil
    }
    guard let observation = request.results?.first as? VNPixelBufferObservation else {
      NSLog("[VidoraDepth] no pixel buffer in the result (%@)", String(describing: request.results?.first))
      return nil
    }
    let buffer = observation.pixelBuffer
    let format = CVPixelBufferGetPixelFormatType(buffer)
    // The format as its four characters (e.g. "L00h" = one-component half float).
    let fourCC = String(bytes: [24, 16, 8, 0].map { UInt8((format >> UInt32($0)) & 0xFF) }, encoding: .ascii) ?? "\(format)"
    guard let depthGrid = sampleDepth(buffer, width: gw, height: gh) else {
      NSLog("[VidoraDepth] unreadable depth buffer %ldx%ld format %@",
            CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer), fourCC)
      return nil
    }

    // The product's alpha on the same grid (bitmap rows run top to bottom, like the pixel buffer).
    guard let ctx = CGContext(data: nil, width: gw, height: gh, bitsPerComponent: 8, bytesPerRow: gw * 4,
                              space: space, bitmapInfo: info) else { return nil }
    ctx.interpolationQuality = .medium
    ctx.draw(product, in: CGRect(x: 0, y: 0, width: gw, height: gh))
    guard let raw = ctx.data else { return nil }
    let productPixels = Array(UnsafeBufferPointer(start: raw.assumingMemoryBound(to: UInt8.self), count: gw * gh * 4))

    var alpha = [Float](repeating: 0, count: gw * gh)
    var depth = [Float](repeating: 0, count: gw * gh)
    var low: Float = .greatestFiniteMagnitude, high: Float = -.greatestFiniteMagnitude
    for i in 0..<(gw * gh) {
      alpha[i] = Float(productPixels[i * 4 + 3]) / 255
      let value = depthGrid[i]
      depth[i] = value
      if alpha[i] > 0.5 {
        low = min(low, value)
        high = max(high, value)
      }
    }
    NSLog("[VidoraDepth] depth %ldx%ld format %@ -> grid %ldx%ld, raw min %.4f max %.4f inside the product",
          CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer), fourCC, gw, gh,
          Double(low), Double(high))
    guard high > low else {
      NSLog("[VidoraDepth] flat depth inside the product: relief off")
      return nil
    }
    for i in 0..<depth.count {
      depth[i] = alpha[i] > 0.02 ? (depth[i] - low) / (high - low) : 0
    }
    // One light blur pass removes blockiness from the small grid.
    var smooth = depth
    for y in 1..<(gh - 1) {
      for x in 1..<(gw - 1) {
        let i = y * gw + x
        smooth[i] = (depth[i] * 4 + depth[i - 1] + depth[i + 1] + depth[i - gw] + depth[i + gw]) / 8
      }
    }
    return DepthField(width: gw, height: gh, depth: smooth, alpha: alpha)
  }

  /// IEEE half float bits to Float (no Float16, which x86_64 simulators lack).
  private static func halfToFloat(_ h: UInt16) -> Float {
    let sign: Float = (h & 0x8000) != 0 ? -1 : 1
    let exponent = Int((h >> 10) & 0x1F)
    let mantissa = Float(h & 0x3FF)
    if exponent == 0 { return sign * mantissa * Float(pow(2.0, -24.0)) }  // zero or subnormal
    if exponent == 31 { return mantissa == 0 ? sign * .infinity : .nan }
    return sign * (1 + mantissa / 1024) * Float(pow(2.0, Double(exponent - 15)))
  }

  /// The model's raw output resampled (bilinear) onto a `gw` x `gh` grid,
  /// rows top to bottom. Reads the pixel buffer directly: Core Image treats a
  /// one-component buffer as red-only, so going through an RGBA image loses it.
  /// Nil for an unknown pixel format or non-finite values.
  private static func sampleDepth(_ buffer: CVPixelBuffer, width gw: Int, height gh: Int) -> [Float]? {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
    let bw = CVPixelBufferGetWidth(buffer), bh = CVPixelBufferGetHeight(buffer)
    let rowBytes = CVPixelBufferGetBytesPerRow(buffer)
    guard bw > 1, bh > 1, gw > 0, gh > 0 else { return nil }
    let read: (Int, Int) -> Float
    switch CVPixelBufferGetPixelFormatType(buffer) {
    case kCVPixelFormatType_OneComponent16Half, kCVPixelFormatType_DepthFloat16, kCVPixelFormatType_DisparityFloat16:
      read = { x, y in ProductDepth.halfToFloat(base.advanced(by: y * rowBytes).assumingMemoryBound(to: UInt16.self)[x]) }
    case kCVPixelFormatType_OneComponent32Float, kCVPixelFormatType_DepthFloat32, kCVPixelFormatType_DisparityFloat32:
      read = { x, y in base.advanced(by: y * rowBytes).assumingMemoryBound(to: Float.self)[x] }
    case kCVPixelFormatType_OneComponent16:
      read = { x, y in Float(base.advanced(by: y * rowBytes).assumingMemoryBound(to: UInt16.self)[x]) }
    case kCVPixelFormatType_OneComponent8:
      read = { x, y in Float(base.advanced(by: y * rowBytes).assumingMemoryBound(to: UInt8.self)[x]) }
    case kCVPixelFormatType_32BGRA, kCVPixelFormatType_32ARGB:
      // Grey image output: any colour channel (byte 1 is G in BGRA, R in ARGB).
      read = { x, y in Float(base.advanced(by: y * rowBytes).assumingMemoryBound(to: UInt8.self)[x * 4 + 1]) }
    default:
      return nil
    }
    var out = [Float](repeating: 0, count: gw * gh)
    for gy in 0..<gh {
      let sy = max(0, min(Float(bh - 1), (Float(gy) + 0.5) * Float(bh) / Float(gh) - 0.5))
      let y0 = Int(sy), y1 = min(bh - 1, y0 + 1), fy = sy - Float(y0)
      for gx in 0..<gw {
        let sx = max(0, min(Float(bw - 1), (Float(gx) + 0.5) * Float(bw) / Float(gw) - 0.5))
        let x0 = Int(sx), x1 = min(bw - 1, x0 + 1), fx = sx - Float(x0)
        let top = read(x0, y0) * (1 - fx) + read(x1, y0) * fx
        let bottom = read(x0, y1) * (1 - fx) + read(x1, y1) * fx
        let value = top * (1 - fy) + bottom * fy
        guard value.isFinite else { return nil }
        out[gy * gw + gx] = value
      }
    }
    return out
  }
}

// MARK: - Rendering

/// A small deterministic random generator so sparkles look the same in every render.
private struct SeededRandom {
  private var state: UInt64
  init(seed: Int) { state = UInt64(truncatingIfNeeded: seed) &* 0x9E3779B97F4A7C15 | 1 }
  mutating func next() -> Double {
    state ^= state << 13
    state ^= state >> 7
    state ^= state << 17
    return Double(state % 1_000_000) / 1_000_000
  }
}

private struct Sparkle {
  let dx: Double      // offset from product centre, fraction of product width
  let dy: Double      // fraction of product height
  let size: Double    // fraction of frame width
  let phase: Double
  let period: Double
}

private struct PreparedText {
  let image: CGImage
  let size: CGSize
  let spec: ProductTextSpec
  /// Lockup texts: the same text in dark ink, for light backdrops.
  var alt: CGImage? = nil
  /// LOOK V2 "shake": a text with `strikeIn`: the strike bar's full width and thickness in pixels; 0 = none.
  var strikeWidth: CGFloat = 0
  var strikeThick: CGFloat = 0
}

private struct ProductPose {
  var x: Double
  var y: Double
  var scale: Double
  var rotation: Double
  var opacity: Double
  var yaw: Double = 0
}

/// Finishing strengths resolved from ProductLookSpec, each clamped to 0...1.
private struct ProductFinish {
  let grain: Double
  let vignette: Double
  let sceneBlur: Double
  let parallax: Double
  let harmonize: Double
  let edge: Double
  let reflectionStrength: Double

  init(_ spec: ProductLookSpec?) {
    let look = spec ?? ProductLookSpec()
    func unit(_ v: Double) -> Double { v.isFinite ? max(0, min(1, v)) : 0 }
    grain = unit(look.grain)
    vignette = unit(look.vignette)
    sceneBlur = unit(look.sceneBlur)
    parallax = unit(look.parallax)
    harmonize = unit(look.harmonize)
    edge = unit(look.edge)
    reflectionStrength = unit(look.reflectionStrength)
  }
}

/// A soft cast shadow made from the product's silhouette, lying on the floor
/// behind the product. Sizes are in units of the product image's height.
private struct ShadowSprite {
  let image: CGImage
  let size: CGSize
  /// Where the product's base sits, measured from the sprite's top-left.
  let anchor: CGPoint
  /// Footprint of the base, as offsets from the image centre in image widths.
  let footLeft: CGFloat
  let footRight: CGFloat
  /// Transparent margin under the base, in image heights.
  let baseLift: CGFloat
}

/// Everything that is drawn the same way on every frame.
private struct PreparedScene {
  let size: CGSize
  /// Slightly larger than the frame so it can drift (parallax).
  let background: CGImage
  let backgroundScale: CGFloat
  /// The cut-out after colour match, defringe and light wrap.
  let product: CGImage
  /// One factor for every pose so wide products fit the frame at their largest key.
  let fit: CGFloat
  let shadow: ShadowSprite?
  let reflection: CGImage?
  let sparkles: [Sparkle]
  let texts: [PreparedText]
  let watermark: PreparedText?
  /// Depth of the product, when relief light is on and the model is available.
  let depth: DepthField?
  let finish: ProductFinish
  let vignette: CGGradient?
  let cinematic: KareviaDarkReveal?
}

/// A multi-scene video, prepared once. The per-scene arrays run parallel to
/// `scenes`; scenes that share an image (and, for cut-outs, keys and
/// background) share the same prepared images.
/// The lockup treatment of each text, decided once (at the first fully visible frame) so it cannot flicker.
private final class LockupLatch {
  var treatments: [Int: ProductRenderer.LockupTreatment]? = nil
}

private struct PreparedScenes {
  let lockupLatch = LockupLatch()
  let size: CGSize
  let scenes: [ProductSceneSpec]
  /// The single-product spec a cut-out scene is drawn with; nil for photo scenes.
  let specs: [ProductVideoSpec?]
  /// The prepared cut-out scene (no texts, watermark or vignette); nil for photo scenes.
  let prepared: [PreparedScene?]
  /// The photo decoded at frame size; nil for cut-out scenes.
  let photos: [CGImage?]
  /// Depth scenes: feathered masks of the nearer depth layers (far to near);
  /// nil for other scenes and for a depth scene without depth (drawn as a photo).
  let depthMasks: [[CGImage]?]
  /// A depth scene without depth: the photo-scene keys it is drawn with; nil otherwise.
  let photoKeys: [[ProductKeySpec]?]
  /// LOOK V2 "photo3d": depth scenes with a prepared 3D shot; nil = drawn as a depth scene (or photo scene).
  let shots3d: [PreparedShot3DScene?]
  /// Cards scenes: the decoded cards; nil for other scenes.
  let cards: [PreparedCards?]
  /// Drawn once per frame over whichever scenes are showing.
  let texts: [PreparedText]
  let watermark: PreparedText?
  let vignette: CGGradient?
  /// Colour grade over the scenes (before texts); nil = none.
  let grade: PreparedGrade?
  /// Inset cards, drawn after the grade, leaks, flash and vignette and before the texts.
  let insets: [PreparedInset]
  /// Per scene: the decoded subject mask (DeviceGray); nil without one.
  let subjectMasks: [CGImage?]
  /// Film grain over the finished frame; nil unless the spec opts in with look.filmGrain > 0.
  let grain: CGImage?
  let grainAlpha: CGFloat
  /// Brand logo (drawn above the texts, under the watermark); nil = none.
  let logo: PreparedLogo?
  /// Falling particles over the scenes; nil = none.
  let particles: ProductParticleSpec?
}

/// A prepared 3D shot with what only this film decides: the scene's length and its ease.
private struct PreparedShot3DScene {
  let shot: PreparedShot3D
  let length: Double
  let ease: String
  /// Per-scene values kept out of the prepare cache key (render-time only).
  let arc: Double
  let sweep: Double
}

/// A logo: its spec and the PNG decoded at most 40% of the frame's longer side (alpha kept).
private struct PreparedLogo {
  let spec: ProductLogoSpec
  let image: CGImage
}

/// The cards of one "cards" scene: photos at card size, rotations in degrees, backdrop colours.
private struct PreparedCards {
  let images: [CGImage]
  let rotations: [Double]
  let top: CGColor
  let bottom: CGColor
  /// Carousel layout (3 to 8 cards, one slot per `step` seconds) instead of the staggered collage.
  let carousel: Bool
  let step: Double
  /** "cards" (staggered or carousel), "split" (before/after) or "grid" (collage). */
  var kind: String = "cards"
  /** Carousel v2: slots -1.3...2.6, at most 4 visible, no loop. */
  var carouselV2: Bool = false
  var dividerAt: Double = 0.6
  var dividerDuration: Double = 1.2
  var dividerTo: Double = 1
  var dividerLine: Bool = true
  var gridGap: Double = 0.02
  var gridCorner: Double = 0.05
  var gridStagger: Double = 0
  var shade: Double = 0
}

/// An inset card: its spec and the photo decoded at half the frame's longer side.
private struct PreparedInset {
  let spec: InsetCardSpec
  let image: CGImage
}

/// A colour grade with every value clamped to -1...1 and at least one not 0.
private struct PreparedGrade {
  let warmth: Double
  let saturation: Double
  let contrast: Double
  let fade: Double
  let blackPoint: Double
}

/// What a render draws from: the single-product scene or a multi-scene video.
private enum PreparedVideo {
  case single(PreparedScene)
  case scenes(PreparedScenes)
}

// MARK: - Video fonts (bundled, SIL OFL)

private enum ProductFonts {
  private static let lock = NSLock()
  private static var registered = false
  private static let files = [
    "Manrope_500Medium", "Manrope_700Bold", "Manrope_800ExtraBold",
    "PlayfairDisplay_500Medium", "PlayfairDisplay_700Bold",
    "CormorantGaramond_500Medium", "CormorantGaramond_700Bold",
    "Anton_400Regular", "ArchivoBlack_400Regular",
    "DancingScript-Variable",
    "PlayfairDisplay_500Medium_Italic",
  ]

  /// Registers the bundled fonts for this process once. A font that is
  /// missing or already registered is skipped; texts then use the system font.
  static func registerOnce() {
    lock.lock()
    defer { lock.unlock() }
    guard !registered else { return }
    registered = true
    let bundles = [Bundle.main, Bundle(for: KareviaProductModule.self)]
    for file in files {
      let url = bundles.lazy.compactMap { bundle in
        bundle.url(forResource: file, withExtension: "ttf")
          ?? bundle.url(forResource: file, withExtension: "ttf", subdirectory: "fonts")
      }.first
      guard let url else { continue }
      var error: Unmanaged<CFError>?
      // False with "already registered" is fine; any other failure falls back to the system font.
      _ = CTFontManagerRegisterFontsForURL(url as CFURL, .process, &error)
      error?.release()
    }
  }

  static func postScriptName(family: String, weight: String) -> String? {
    let strong = weight == "heavy" || weight == "bold"
    switch family {
    case "modern": return weight == "heavy" ? "Manrope-ExtraBold" : weight == "bold" ? "Manrope-Bold" : "Manrope-Medium"
    case "elegant": return strong ? "PlayfairDisplay-Bold" : "PlayfairDisplay-Medium"
    case "editorial": return strong ? "CormorantGaramond-Bold" : "CormorantGaramond-Medium"
    case "impact": return "Anton-Regular"
    case "poster": return "ArchivoBlack-Regular"
    case "script": return "DancingScript-Regular"  // variable font, default instance (wght 400)
    case "italic": return "PlayfairDisplay-MediumItalic"
    default: return nil
    }
  }

  /// Letter spacing (ems) and line height per family. Sizes are already
  /// adjusted per family in TypeScript (FONT_SIZE_FACTOR).
  static func metrics(family: String, weight: String) -> (kern: Double, lineHeight: CGFloat) {
    switch family {
    case "modern": return (weight == "heavy" ? 0.005 : 0, 1)
    case "elegant": return (0, 0.95)
    case "editorial": return (0.01, 0.9)
    case "impact": return (0.04, 0.92)  // condensed caps need air
    case "poster": return (0.01, 0.95)
    case "script": return (0, 1.03)  // connected letters: never any spacing
    case "italic": return (0, 0.95)
    default: return (weight == "heavy" ? 0.01 : 0, 1)
    }
  }
}

// MARK: - Composite (prepared once per render)

private enum ProductComposite {
  /// Box blur of a single channel, `passes` times (two passes look Gaussian).
  /// Pixels outside the image count as 0.
  static func boxBlur(_ source: [Float], width: Int, height: Int, radius: Int, passes: Int = 2) -> [Float] {
    guard radius > 0, width > 0, height > 0, source.count == width * height else { return source }
    var a = source
    var b = [Float](repeating: 0, count: source.count)
    let norm = 1 / Float(radius * 2 + 1)
    for _ in 0..<passes {
      a.withUnsafeBufferPointer { s in
        b.withUnsafeMutableBufferPointer { d in
          for y in 0..<height {
            let row = y * width
            var sum: Float = 0
            for x in 0...min(radius, width - 1) { sum += s[row + x] }
            for x in 0..<width {
              d[row + x] = sum * norm
              let add = x + radius + 1, sub = x - radius
              if add < width { sum += s[row + add] }
              if sub >= 0 { sum -= s[row + sub] }
            }
          }
        }
      }
      b.withUnsafeBufferPointer { s in
        a.withUnsafeMutableBufferPointer { d in
          for x in 0..<width {
            var sum: Float = 0
            for y in 0...min(radius, height - 1) { sum += s[y * width + x] }
            for y in 0..<height {
              d[y * width + x] = sum * norm
              let add = y + radius + 1, sub = y - radius
              if add < height { sum += s[add * width + x] }
              if sub >= 0 { sum -= s[sub * width + x] }
            }
          }
        }
      }
    }
    return a
  }

  /// Makes the cut-out sit in the scene without changing what the product
  /// looks like: (1) semi-transparent edge pixels take the colour of their
  /// more opaque neighbours (removes the old background's fringe) and a light
  /// alpha choke drops the faint halo; (2) a capped white balance and
  /// exposure step towards the light around the product (a few percent at
  /// most); (3) a thin light wrap: the blurred scene glows into the band just
  /// inside the outline. `rest` is the product's resting rect in `background`
  /// pixels (top-left origin). Nil when the image cannot be processed; the
  /// original is then used.
  static func harmonize(_ product: CGImage, background: CGImage, rest: CGRect, strength: Double) -> CGImage? {
    let w = product.width, h = product.height
    guard w >= 8, h >= 8, w * h <= 4_500_000, rest.width >= 1, rest.height >= 1 else { return nil }
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let info = CGImageAlphaInfo.premultipliedLast.rawValue
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                              space: space, bitmapInfo: info),
          let raw = ctx.data else { return nil }
    ctx.draw(product, in: CGRect(x: 0, y: 0, width: w, height: h))
    // Bitmap rows run top to bottom; RGBA, premultiplied.
    let px = raw.assumingMemoryBound(to: UInt8.self)
    let count = w * h
    let source = Array(UnsafeBufferPointer(start: px, count: count * 4))
    var alpha = [Float](repeating: 0, count: count)
    for i in 0..<count { alpha[i] = Float(source[i * 4 + 3]) / 255 }

    // The scene around the resting product on a small blurred grid.
    let n = 32
    let bw = CGFloat(background.width), bh = CGFloat(background.height)
    var region = rest.insetBy(dx: -rest.width * 0.25, dy: -rest.height * 0.15)
      .intersection(CGRect(x: 0, y: 0, width: bw, height: bh))
    if region.isNull || region.width < 4 || region.height < 4 {
      region = CGRect(x: 0, y: 0, width: bw, height: bh)
    }
    guard let gctx = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
                               space: space, bitmapInfo: info),
          let graw = gctx.data else { return nil }
    gctx.interpolationQuality = .high
    let sx = CGFloat(n) / region.width, sy = CGFloat(n) / region.height
    // CoreGraphics draws bottom-up: this puts the region's top edge at the grid's top row.
    gctx.draw(background, in: CGRect(x: -region.minX * sx, y: -(bh - region.maxY) * sy, width: bw * sx, height: bh * sy))
    let gpx = graw.assumingMemoryBound(to: UInt8.self)
    var channels = [[Float]](repeating: [Float](repeating: 0, count: n * n), count: 3)
    for i in 0..<(n * n) {
      for c in 0..<3 { channels[c][i] = Float(gpx[i * 4 + c]) / 255 }
    }
    // Normalised blur so the grid's border does not darken.
    let coverage = boxBlur([Float](repeating: 1, count: n * n), width: n, height: n, radius: 4)
    channels = channels.map { channel in
      let blurred = boxBlur(channel, width: n, height: n, radius: 4)
      return (0..<(n * n)).map { blurred[$0] / max(0.001, coverage[$0]) }
    }
    let cells = Float(n * n)
    let sceneR = channels[0].reduce(0, +) / cells
    let sceneG = channels[1].reduce(0, +) / cells
    let sceneB = channels[2].reduce(0, +) / cells

    // The product's own average colour (opaque pixels, sampled).
    var pr: Float = 0, pg: Float = 0, pb: Float = 0, pn: Float = 0
    var k = 0
    while k < count {
      let a = alpha[k]
      if a > 0.5 {
        let o = k * 4
        pr += min(1, Float(source[o]) / 255 / a)
        pg += min(1, Float(source[o + 1]) / 255 / a)
        pb += min(1, Float(source[o + 2]) / 255 / a)
        pn += 1
      }
      k += 7
    }
    guard pn > 0 else { return nil }
    pr /= pn
    pg /= pn
    pb /= pn

    func luma(_ r: Float, _ g: Float, _ b: Float) -> Float { 0.2126 * r + 0.7152 * g + 0.0722 * b }
    let s = Float(max(0, min(1, strength)))
    let sceneLuma = max(0.02, luma(sceneR, sceneG, sceneB))
    let productLuma = max(0.02, luma(pr, pg, pb))
    // White balance leans towards the scene's tint, capped at 5% x strength per channel.
    let cap = 0.05 * s
    func balance(_ v: Float) -> Float { 1 + max(-cap, min(cap, (v / sceneLuma - 1) * 0.25 * s)) }
    let exposure = max(1 - 0.06 * s, min(1 + 0.04 * s, pow(sceneLuma / productLuma, 0.1 * s)))
    let gainR = balance(sceneR) * exposure
    let gainG = balance(sceneG) * exposure
    let gainB = balance(sceneB) * exposure

    let radius = max(2, Int((Double(max(w, h)) * 0.012).rounded()))
    let soft = boxBlur(alpha, width: w, height: h, radius: radius)
    let wrap = 0.45 * s
    // Product pixel -> grid position, with the product at rest.
    let gx0 = Float((rest.minX - region.minX) * sx), gxStep = Float(rest.width * sx) / Float(w)
    let gy0 = Float((rest.minY - region.minY) * sy), gyStep = Float(rest.height * sy) / Float(h)
    func sample(_ c: [Float], _ gx: Float, _ gy: Float) -> Float {
      let x = max(0, min(Float(n - 1), gx)), y = max(0, min(Float(n - 1), gy))
      let x0 = Int(x), y0 = Int(y)
      let x1 = min(n - 1, x0 + 1), y1 = min(n - 1, y0 + 1)
      let fx = x - Float(x0), fy = y - Float(y0)
      let top = c[y0 * n + x0] * (1 - fx) + c[y0 * n + x1] * fx
      let bottom = c[y1 * n + x0] * (1 - fx) + c[y1 * n + x1] * fx
      return top * (1 - fy) + bottom * fy
    }

    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        let a = alpha[i]
        let o = i * 4
        if a < 0.004 {
          px[o] = 0
          px[o + 1] = 0
          px[o + 2] = 0
          px[o + 3] = 0
          continue
        }
        var r = min(1, Float(source[o]) / 255 / a)
        var g = min(1, Float(source[o + 1]) / 255 / a)
        var b = min(1, Float(source[o + 2]) / 255 / a)
        // 1. Defringe: edge pixels borrow the colour of more opaque neighbours.
        if a < 0.98 {
          var sr: Float = 0, sg: Float = 0, sb: Float = 0, sw: Float = 0
          for dy in -1...1 {
            let ny = y + dy
            if ny < 0 || ny >= h { continue }
            for dx in -1...1 {
              let nx = x + dx
              if nx < 0 || nx >= w { continue }
              let j = ny * w + nx
              let na = alpha[j]
              if na <= a { continue }
              let jo = j * 4
              // Weight na^3 on the unpremultiplied colour = premultiplied x na^2.
              let weight = na * na
              sr += Float(source[jo]) / 255 * weight
              sg += Float(source[jo + 1]) / 255 * weight
              sb += Float(source[jo + 2]) / 255 * weight
              sw += weight * na
            }
          }
          if sw > 0 {
            let mix = 0.8 * (1 - a)
            r += (min(1, sr / sw) - r) * mix
            g += (min(1, sg / sw) - g) * mix
            b += (min(1, sb / sw) - b) * mix
          }
        }
        // 2. Gentle colour match.
        r = min(1, r * gainR)
        g = min(1, g * gainG)
        b = min(1, b * gainB)
        // 3. Light wrap (screen) in the band just inside the outline.
        let edge = a * max(0, 1 - soft[i])
        if wrap > 0, edge > 0.003 {
          let gx = gx0 + (Float(x) + 0.5) * gxStep - 0.5
          let gy = gy0 + (Float(y) + 0.5) * gyStep - 0.5
          let amount = min(1, edge * 2) * wrap
          r += (1 - r) * sample(channels[0], gx, gy) * amount
          g += (1 - g) * sample(channels[1], gx, gy) * amount
          b += (1 - b) * sample(channels[2], gx, gy) * amount
        }
        // A light choke removes the faint halo outside the edge.
        let outA = max(0, min(1, (a - 0.05) / 0.95))
        px[o] = UInt8(max(0, min(255, r * outA * 255 + 0.5)))
        px[o + 1] = UInt8(max(0, min(255, g * outA * 255 + 0.5)))
        px[o + 2] = UInt8(max(0, min(255, b * outA * 255 + 0.5)))
        px[o + 3] = UInt8(max(0, min(255, outA * 255 + 0.5)))
      }
    }
    return ctx.makeImage()
  }

  private static let refinedCache = NSCache<NSString, CGImage>()

  /// Cleans the Vision cut-out's outline once: a 1-2 px erode (drops the
  /// background halo) and a small feather on the alpha. Colours inside are
  /// untouched. Cached by `key`; nil leaves the original in use.
  static func refineEdges(_ product: CGImage, strength: Double, key: String) -> CGImage? {
    guard strength > 0.01, product.width >= 16, product.height >= 16,
          product.width * product.height <= 4_500_000 else { return nil }
    let cacheKey = "\(key)|\(product.width)x\(product.height)|\(Int((strength * 10).rounded()))" as NSString
    if let hit = refinedCache.object(forKey: cacheKey) { return hit }
    let side = Double(max(product.width, product.height))
    let radius = max(1.0, min(2.0, (side * 0.0012 * strength).rounded()))
    let sigma = max(0.5, min(1.5, side * 0.0012 * strength))
    let input = CIImage(cgImage: product)
    let extent = input.extent
    guard let eroded = CIFilter(name: "CIMorphologyMinimum", parameters: [
            kCIInputImageKey: input.clampedToExtent(),
            kCIInputRadiusKey: radius,
          ])?.outputImage else { return nil }
    // The eroded, blurred copy only serves as an alpha mask for the original.
    let mask = eroded.applyingGaussianBlur(sigma: sigma).cropped(to: extent)
    guard let refined = CIFilter(name: "CIBlendWithAlphaMask", parameters: [
            kCIInputImageKey: input,
            kCIInputBackgroundImageKey: CIImage.empty(),
            kCIInputMaskImageKey: mask,
          ])?.outputImage,
          let image = ProductRenderer.ciContext.createCGImage(refined.cropped(to: extent), from: extent)
    else { return nil }
    refinedCache.setObject(image, forKey: cacheKey)
    return image
  }

  /// The cast shadow: the silhouette squashed onto the floor and skewed away
  /// from a light at the front left, sharp at the base and softer and fainter
  /// with distance. Built once from a small copy.
  static func shadowSprite(_ product: CGImage) -> ShadowSprite? {
    let side: CGFloat = 256
    let scale = min(1, side / CGFloat(max(product.width, product.height)))
    let sw = max(8, Int((CGFloat(product.width) * scale).rounded()))
    let sh = max(8, Int((CGFloat(product.height) * scale).rounded()))
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let ctx = CGContext(data: nil, width: sw, height: sh, bitsPerComponent: 8, bytesPerRow: sw * 4,
                              space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
          let raw = ctx.data else { return nil }
    ctx.interpolationQuality = .medium
    ctx.draw(product, in: CGRect(x: 0, y: 0, width: sw, height: sh))
    let px = raw.assumingMemoryBound(to: UInt8.self)
    // Lowest row with solid pixels (rows run top to bottom), then the base's width.
    var bottomRow = -1
    for y in stride(from: sh - 1, through: 0, by: -1) {
      var solid = false
      for x in 0..<sw where px[(y * sw + x) * 4 + 3] > 128 {
        solid = true
        break
      }
      if solid {
        bottomRow = y
        break
      }
    }
    guard bottomRow >= 0 else { return nil }
    let band = max(1, Int(Double(sh) * 0.04))
    var minX = sw, maxX = -1
    for y in max(0, bottomRow - band)...bottomRow {
      for x in 0..<sw where px[(y * sw + x) * 4 + 3] > 128 {
        minX = min(minX, x)
        maxX = max(maxX, x)
      }
    }
    guard maxX >= minX else { return nil }
    // Black silhouette with the product's alpha.
    ctx.setBlendMode(.sourceIn)
    ctx.setFillColor(CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: sw, height: sh))
    guard let silhouette = ctx.makeImage() else { return nil }

    // Core Image is bottom-up: put the base centre at the origin, then squash
    // (height x0.28) and skew (the top moves right by 0.3 x the product height).
    let reference = CGFloat(sh)
    let baseY = CGFloat(sh - 1 - bottomRow)
    let footCentre = CGFloat(minX + maxX + 1) / 2
    let cast = CIImage(cgImage: silhouette)
      .transformed(by: CGAffineTransform(translationX: -footCentre, y: -baseY))
      .transformed(by: CGAffineTransform(a: 1, b: 0, c: 0.3, d: 0.28, tx: 0, ty: 0))
    let far = max(1, cast.extent.maxY)
    let sharp = cast.applyingGaussianBlur(sigma: Double(reference) * 0.006)
    let blurry = cast.applyingGaussianBlur(sigma: Double(reference) * 0.045)
    guard let blurMask = CIFilter(name: "CILinearGradient", parameters: [
            "inputPoint0": CIVector(x: 0, y: 0),
            "inputPoint1": CIVector(x: 0, y: far),
            "inputColor0": CIColor(red: 0, green: 0, blue: 0),
            "inputColor1": CIColor(red: 1, green: 1, blue: 1),
          ])?.outputImage,
          let fadeMask = CIFilter(name: "CILinearGradient", parameters: [
            "inputPoint0": CIVector(x: 0, y: 0),
            "inputPoint1": CIVector(x: 0, y: far),
            "inputColor0": CIColor(red: 1, green: 1, blue: 1),
            "inputColor1": CIColor(red: 0.12, green: 0.12, blue: 0.12),
          ])?.outputImage,
          let mixed = CIFilter(name: "CIBlendWithMask", parameters: [
            kCIInputImageKey: blurry,
            kCIInputBackgroundImageKey: sharp,
            kCIInputMaskImageKey: blurMask,
          ])?.outputImage,
          let faded = CIFilter(name: "CIBlendWithMask", parameters: [
            kCIInputImageKey: mixed,
            kCIInputBackgroundImageKey: CIImage.empty(),
            kCIInputMaskImageKey: fadeMask,
          ])?.outputImage
    else { return nil }
    let pad = reference * 0.15
    let rect = cast.extent.insetBy(dx: -pad, dy: -pad).integral
    guard rect.width >= 2, rect.height >= 2,
          let image = ProductRenderer.ciContext.createCGImage(faded, from: rect) else { return nil }
    return ShadowSprite(
      image: image,
      size: CGSize(width: rect.width / reference, height: rect.height / reference),
      // In Core Image the base is at y = 0 and the sprite's top edge at rect.maxY.
      anchor: CGPoint(x: -rect.minX / reference, y: rect.maxY / reference),
      footLeft: CGFloat(minX) / CGFloat(sw) - 0.5,
      footRight: CGFloat(maxX + 1) / CGFloat(sw) - 0.5,
      baseLift: baseY / reference)
  }
}

private enum ProductRenderer {
  static let maxDuration = 30.0
  static let minDuration = 8.0

  static func color(_ raw: String, alpha: CGFloat = 1) -> CGColor {
    var hex = raw.trimmingCharacters(in: .whitespaces)
    if hex.hasPrefix("#") { hex.removeFirst() }
    guard hex.count == 6, let value = UInt32(hex, radix: 16) else {
      return CGColor(srgbRed: 1, green: 1, blue: 1, alpha: alpha)
    }
    return CGColor(
      srgbRed: CGFloat((value >> 16) & 0xFF) / 255,
      green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255,
      alpha: alpha)
  }

  static func ease(_ name: String, _ u: Double) -> Double {
    let v = max(0, min(1, u))
    switch name {
    case "linear": return v
    case "out": return 1 - pow(1 - v, 3)
    case "back":
      let c1 = 1.70158, c3 = c1 + 1
      return 1 + c3 * pow(v - 1, 3) + c1 * pow(v - 1, 2)
    default:  // inOut
      return v < 0.5 ? 4 * v * v * v : 1 - pow(-2 * v + 2, 3) / 2
    }
  }

  static func pose(at t: Double, keys: [ProductKeySpec]) -> ProductPose {
    guard let first = keys.first else { return ProductPose(x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1) }
    func make(_ k: ProductKeySpec) -> ProductPose {
      ProductPose(x: k.x, y: k.y, scale: k.scale, rotation: k.rotation, opacity: k.opacity, yaw: k.yaw)
    }
    if t <= first.t { return make(first) }
    for index in 1..<max(1, keys.count) where index < keys.count {
      let a = keys[index - 1], b = keys[index]
      if t <= b.t {
        let span = max(0.0001, b.t - a.t)
        let e = ease(b.ease, (t - a.t) / span)
        func mix(_ p: Double, _ q: Double) -> Double { p + (q - p) * e }
        return ProductPose(
          x: mix(a.x, b.x), y: mix(a.y, b.y), scale: mix(a.scale, b.scale),
          rotation: mix(a.rotation, b.rotation),
          opacity: max(0, min(1, mix(a.opacity, b.opacity))),
          yaw: mix(a.yaw, b.yaw))
      }
    }
    return make(keys[keys.count - 1])
  }

  static func validate(_ spec: ProductVideoSpec) throws {
    guard spec.duration.isFinite, spec.duration >= minDuration, spec.duration <= maxDuration else {
      throw ProductFailure.invalid("The video length must be between 8 and 30 seconds.")
    }
    guard spec.fps == 30 || spec.fps == 60 else { throw ProductFailure.invalid("Unsupported frame rate.") }
    guard spec.quality == "720p" || spec.quality == "1080p" else { throw ProductFailure.invalid("Unsupported quality.") }
    guard !spec.keys.isEmpty, spec.keys.count <= 12 else { throw ProductFailure.invalid("Invalid product animation.") }
    if let cinematic = spec.cinematic {
      let layers = [cinematic.beam, cinematic.rearFog, cinematic.frontFog, cinematic.dust]
      guard cinematic.preset == "dark-reveal", spec.scenes.isEmpty, spec.duration == 10,
            spec.keys.allSatisfy({ $0.yaw == 0 && abs($0.rotation) <= 3 }),
            layers.allSatisfy({ $0.isFinite && (0...1).contains($0) }) else {
        throw ProductFailure.invalid("Invalid cinematic template.")
      }
    }
    if let crop = spec.productCrop {
      guard crop.count == 4, crop.allSatisfy({ $0.isFinite }), crop[2] >= 0.05, crop[3] >= 0.05 else {
        throw ProductFailure.invalid("Invalid product crop.")
      }
    }
    var last = -1.0
    for key in spec.keys {
      guard [key.t, key.x, key.y, key.scale, key.rotation, key.opacity, key.yaw].allSatisfy({ $0.isFinite }),
            key.t > last, key.scale > 0, key.scale <= 1.5, abs(key.yaw) <= 35 else {
        throw ProductFailure.invalid("Invalid product animation.")
      }
      last = key.t
    }
    guard spec.texts.count <= 24, spec.sweeps.count <= 6, (spec.sparkles?.count ?? 0) <= 80 else {
      throw ProductFailure.invalid("The template has too many elements.")
    }
    for text in spec.texts {
      guard text.text.count <= 60, text.start.isFinite, text.end.isFinite, text.start < text.end,
            text.size.isFinite, text.size > 0,
            text.size <= (text.animation == "cut" && text.end - text.start <= 0.1 ? 1.0 : (text.fitWidth > 0 ? 0.45 : 0.2)),
            text.y.isFinite, text.y >= 0, text.y <= 1,
            text.x.isFinite, text.x >= 0, text.x <= 1,
            text.rotation.isFinite, abs(text.rotation) <= 90,
            text.fitWidth.isFinite, text.fitWidth == 0 || (0.3...0.96).contains(text.fitWidth) else {
        throw ProductFailure.invalid("A text in the template is invalid.")
      }
      // LOOK V2 timing fields.
      guard text.enter.isFinite, text.enter >= 0, text.enter <= 1,
            text.exitDuration.isFinite, text.exitDuration >= 0, text.exitDuration <= 2,
            text.strikeIn.isFinite, text.strikeIn >= 0, text.strikeIn <= 2 else {
        throw ProductFailure.invalid("A text in the template is invalid.")
      }
    }
    // Behind texts (cover template) go between one photo and its subject: never across several scenes.
    if spec.texts.contains(where: { $0.behind }), spec.scenes.count > 1 {
      throw ProductFailure.invalid("The template has too many elements.")
    }
    for sweep in spec.sweeps {
      guard sweep.start.isFinite, sweep.duration.isFinite, sweep.start >= 0, sweep.duration > 0 else {
        throw ProductFailure.invalid("A light sweep in the template is invalid.")
      }
    }
    guard [spec.camera.zoomFrom, spec.camera.zoomTo].allSatisfy({ $0.isFinite && $0 >= 1 && $0 <= 1.5 }) else {
      throw ProductFailure.invalid("Invalid camera movement.")
    }
    guard ["9:16", "4:5", "1:1", "2:3"].contains(spec.ratio) else {
      throw ProductFailure.invalid("Unsupported frame shape.")
    }
    guard spec.shots.count <= 8 else { throw ProductFailure.invalid("The template has too many camera cuts.") }
    var lastShot = -1.0
    for shot in spec.shots {
      guard [shot.t, shot.zoom, shot.focusX, shot.focusY].allSatisfy({ $0.isFinite }),
            shot.t >= 0, shot.t > lastShot, shot.zoom >= 1, shot.zoom <= 2.5,
            abs(shot.focusX) <= 1, abs(shot.focusY) <= 1 else {
        throw ProductFailure.invalid("Invalid camera cut.")
      }
      lastShot = shot.t
    }
  }

  /// Pixel size of the video for the spec's ratio and quality; with `width`,
  /// the same shape at that width (previews).
  static func frameSize(_ spec: ProductVideoSpec, width: CGFloat? = nil) -> CGSize {
    let hd = spec.quality == "1080p"
    let full: CGSize
    switch spec.ratio {
    case "1:1": full = hd ? CGSize(width: 1080, height: 1080) : CGSize(width: 720, height: 720)
    case "4:5": full = hd ? CGSize(width: 1080, height: 1350) : CGSize(width: 864, height: 1080)
    case "2:3": full = hd ? CGSize(width: 1080, height: 1620) : CGSize(width: 720, height: 1080)
    default: full = hd ? CGSize(width: 1080, height: 1920) : CGSize(width: 720, height: 1280)
    }
    guard let width else { return full }
    return CGSize(width: width, height: (width * full.height / full.width).rounded())
  }

  /// The camera cut active at `t` (shots are in time order), nil before the first.
  static func activeShot(at t: Double, shots: [ProductShotSpec]) -> ProductShotSpec? {
    var current: ProductShotSpec?
    for shot in shots where shot.t <= t + 1e-6 { current = shot }
    return current
  }

  static func fileURL(_ raw: String) throws -> URL {
    let candidate: URL? = raw.hasPrefix("/") ? URL(fileURLWithPath: raw) : URL(string: raw)
    guard let url = candidate, url.isFileURL, FileManager.default.fileExists(atPath: url.path) else {
      throw ProductFailure.invalid("A source file is missing or is not a local file.")
    }
    return url
  }

  // MARK: Prepared images

  static func makeContext(_ size: CGSize) -> CGContext? {
    CGContext(
      data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8, bytesPerRow: 0,
      space: CGColorSpace(name: CGColorSpace.sRGB)!,
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
  }

  /// A scene photo with depth of field: sharp around `sharpY` (the product's
  /// base, fraction from the top), increasingly blurred towards the top.
  static func depthBlurred(_ image: CGImage, amount: Double, sharpY: CGFloat) -> CGImage? {
    let input = CIImage(cgImage: image)
    let extent = input.extent
    let sigma = Double(extent.width) * 0.012 * amount
    guard sigma > 0.3 else { return nil }
    let blurred = input.clampedToExtent().applyingGaussianBlur(sigma: sigma).cropped(to: extent)
    // Core Image is bottom-up: full blur at the top edge, a quarter at the base line and below.
    let baseY = extent.height * (1 - max(0.3, min(0.95, sharpY)))
    guard let mask = CIFilter(name: "CILinearGradient", parameters: [
            "inputPoint0": CIVector(x: 0, y: extent.height),
            "inputPoint1": CIVector(x: 0, y: baseY),
            "inputColor0": CIColor(red: 1, green: 1, blue: 1),
            "inputColor1": CIColor(red: 0.25, green: 0.25, blue: 0.25),
          ])?.outputImage?.cropped(to: extent),
          let output = CIFilter(name: "CIBlendWithMask", parameters: [
            kCIInputImageKey: blurred,
            kCIInputBackgroundImageKey: input,
            kCIInputMaskImageKey: mask,
          ])?.outputImage
    else { return nil }
    return ciContext.createCGImage(output, from: extent)
  }

  /// A small tile of mid-grey noise for film grain (overlay blend).
  static func grainTile() -> CGImage? {
    let n = 128
    var random = SeededRandom(seed: 17)
    var pixels = [UInt8](repeating: 128, count: n * n)
    for i in 0..<(n * n) {
      // Sum of two uniforms: a soft triangular spread around mid grey.
      let v = (random.next() + random.next() - 1) * 0.5
      pixels[i] = UInt8(max(0, min(255, 128 + v * 255)))
    }
    guard let provider = CGDataProvider(data: Data(pixels) as CFData) else { return nil }
    return CGImage(
      width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: n,
      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
      provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
  }

  /// The background with its finish (scene depth blur, grain) baked in.
  static func backgroundImage(_ bg: ProductBackgroundSpec, size: CGSize, finish: ProductFinish, sharpY: CGFloat) throws -> CGImage {
    guard let ctx = makeContext(size) else { throw ProductFailure.unavailable }
    try paintBackground(bg, size: size, ctx: ctx, finish: finish, sharpY: sharpY)
    if finish.grain > 0.01, let tile = grainTile() {
      ctx.saveGState()
      ctx.setBlendMode(.overlay)
      ctx.setAlpha(CGFloat(finish.grain) * 0.22)
      ctx.interpolationQuality = .none
      ctx.draw(tile, in: CGRect(x: 0, y: 0, width: tile.width, height: tile.height), byTiling: true)
      ctx.restoreGState()
    }
    guard let image = ctx.makeImage() else { throw ProductFailure.unavailable }
    return image
  }

  static func paintBackground(_ bg: ProductBackgroundSpec, size: CGSize, ctx: CGContext, finish: ProductFinish, sharpY: CGFloat) throws {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    if !bg.image.isEmpty {
      // Scene photo: take the requested column and fill the frame (aspect fill).
      let url = try fileURL(bg.image)
      let fx = max(0, min(1, bg.imageX)), fw = max(0.05, min(1 - fx, bg.imageWidth))
      // Any photo works: it is turned upright (EXIF) and decoded only as large
      // as the frame needs, so a 48 MP photo never lands in memory whole.
      guard let pixels = ProductImages.pixelSize(url) else {
        throw ProductFailure.coded("product-unreadable", "The scene image could not be read.")
      }
      let bandH = bg.imageHeight.isFinite ? max(0.05, min(1, bg.imageHeight)) : 1
      let need = max(size.width / (pixels.width * CGFloat(fw)), size.height / (pixels.height * CGFloat(bandH)))
      let side = min(4096, max(pixels.width, pixels.height) * min(1, need * 1.05))
      guard let scene = ProductImages.upright(url, maxSide: side) else {
        throw ProductFailure.coded("product-unreadable", "The scene image could not be read.")
      }
      let column = CGRect(
        x: CGFloat(scene.width) * CGFloat(fx), y: 0,
        width: CGFloat(scene.width) * CGFloat(fw), height: CGFloat(scene.height)).integral
      let source = scene.cropping(to: column) ?? scene
      // Vertical band (fractions from the top): it fills the frame; the full
      // column is drawn so nothing is cropped in pixel space.
      let fy = bg.imageY.isFinite ? max(0, min(0.95, bg.imageY)) : 0
      let fh = bg.imageHeight.isFinite ? max(0.05, min(1 - fy, bg.imageHeight)) : 1 - fy
      let srcW = CGFloat(source.width), srcH = CGFloat(source.height)
      let scale = max(size.width / srcW, size.height / (srcH * CGFloat(fh)))
      let w = srcW * scale, h = srcH * scale
      // CoreGraphics is bottom-up: the image's top is at y0 + h, so its point
      // at fraction f from the top is at y0 + h * (1 - f). Centre the band.
      var y0 = size.height / 2 - h * (1 - CGFloat(fy) - CGFloat(fh) / 2)
      y0 = min(0, max(size.height - h, y0))  // always cover the frame
      ctx.interpolationQuality = .high
      ctx.draw(source, in: CGRect(x: (size.width - w) / 2, y: y0, width: w, height: h))
      // Depth of field: the product is in focus, the room behind it is not.
      if finish.sceneBlur > 0.01, let drawn = ctx.makeImage(),
         let blurred = depthBlurred(drawn, amount: finish.sceneBlur, sharpY: sharpY) {
        ctx.draw(blurred, in: CGRect(origin: .zero, size: size))
      }
      // A soft darkening at the top and bottom keeps texts readable. The
      // gradient runs bottom-up (location 0 = bottom edge): slightly stronger
      // at the top, where the headline sits.
      let strength = CGFloat(bg.shade.isFinite ? max(0, min(1, bg.shade)) : 1)
      if strength > 0.001, let shade = CGGradient(
        colorsSpace: space,
        colors: [color("#000000", alpha: 0.3 * strength), color("#000000", alpha: 0),
                 color("#000000", alpha: 0), color("#000000", alpha: 0.38 * strength)] as CFArray,
        locations: [0, 0.3, 0.72, 1]) {
        ctx.drawLinearGradient(shade, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
      }
      return
    }
    // LOOK V2 "shapes": a horizontal two-colour ground.
    let panelOn: Bool = bg.panel.isFinite && bg.panel > 0 && bg.panel < 1
    if panelOn {
      // "top" above the edge, "bottom" below it. CoreGraphics is bottom-up: the lower part starts at y = 0.
      let lower: CGFloat = (size.height * CGFloat(1 - bg.panel)).rounded()
      ctx.setFillColor(color(bg.top))
      ctx.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height))
      ctx.setFillColor(color(bg.bottom))
      ctx.fill(CGRect(x: 0, y: 0, width: size.width, height: lower))
    } else if bg.split.isFinite && bg.split > 0 && bg.split < 1 {
      // Hard two-colour split, no gradient: "top" left of the edge, "bottom" right of it.
      let edge = (size.width * CGFloat(bg.split)).rounded()
      ctx.setFillColor(color(bg.bottom))
      ctx.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height))
      ctx.setFillColor(color(bg.top))
      ctx.fill(CGRect(x: 0, y: 0, width: edge, height: size.height))
    } else if let gradient = CGGradient(colorsSpace: space, colors: [color(bg.bottom), color(bg.top)] as CFArray, locations: [0, 1]) {
      // CoreGraphics origin is bottom-left: "top" colour goes at maxY.
      ctx.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
    }
    if bg.floor {
      // Floor: the lower 40% darkens slightly towards the viewer, with a soft horizon.
      let horizon = size.height * 0.4
      if let floor = CGGradient(
        colorsSpace: space,
        colors: [color("#000000", alpha: 0.28), color("#000000", alpha: 0.0)] as CFArray,
        locations: [0, 1]) {
        ctx.drawLinearGradient(floor, start: .zero, end: CGPoint(x: 0, y: horizon), options: [])
      }
      ctx.setFillColor(color("#FFFFFF", alpha: 0.06))
      ctx.fill(CGRect(x: 0, y: horizon - 1, width: size.width, height: 2))
    }
    // (a panel ground stays flat: a glow would smear the edge)
    if !panelOn, let glow = CGGradient(
      colorsSpace: space,
      colors: [color(bg.glow, alpha: 0.85), color(bg.glow, alpha: 0)] as CFArray,
      locations: [0, 1]) {
      let center = CGPoint(x: size.width / 2, y: size.height * 0.55)
      ctx.drawRadialGradient(glow, startCenter: center, startRadius: 0, endCenter: center,
                             endRadius: size.width * 0.75, options: [])
    }
  }

  /// The product mirrored vertically and faded out, drawn under it as a floor reflection.
  static func reflectionImage(_ product: CGImage, strength: Double = 1) -> CGImage? {
    let size = CGSize(width: product.width, height: product.height)
    guard let ctx = makeContext(size) else { return nil }
    ctx.translateBy(x: 0, y: size.height)
    ctx.scaleBy(x: 1, y: -1)
    ctx.draw(product, in: CGRect(origin: .zero, size: size))
    ctx.scaleBy(x: 1, y: -1)
    ctx.translateBy(x: 0, y: -size.height)
    ctx.setBlendMode(.destinationIn)
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    if let fade = CGGradient(
      colorsSpace: space,
      colors: [color("#000000", alpha: 0), color("#000000", alpha: 0.32 * CGFloat(max(0, min(1, strength))))] as CFArray,
      locations: [0.55, 1]) {
      ctx.drawLinearGradient(fade, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
    }
    return ctx.makeImage()
  }

  static func font(_ weight: String, size: CGFloat, family: String = "system") -> UIFont {
    ProductFonts.registerOnce()
    if let name = ProductFonts.postScriptName(family: family, weight: weight),
       let bundled = UIFont(name: name, size: size) {
      if family == "script", weight == "bold" || weight == "heavy" {
        // Variable font: bold 600, heavy 700 on the wght axis ('wght' = 0x77676874).
        let variation: [NSNumber: NSNumber] = [NSNumber(value: 0x77676874): NSNumber(value: weight == "heavy" ? 700.0 : 600.0)]
        let descriptor = bundled.fontDescriptor.addingAttributes([
          UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): variation
        ])
        return UIFont(descriptor: descriptor, size: size)
      }
      return bundled
    }
    // System font (also the fallback when a bundled font cannot be created).
    let w: UIFont.Weight = weight == "heavy" ? .heavy : weight == "bold" ? .bold : .medium
    let base = UIFont.systemFont(ofSize: size, weight: w)
    if let rounded = base.fontDescriptor.withDesign(.rounded), weight == "heavy" {
      return UIFont(descriptor: rounded, size: size)
    }
    return base
  }

  static func textImage(_ text: ProductTextSpec, frame: CGSize, ink: String? = nil) -> PreparedText? {
    let inkColor = ink ?? text.color
    var fontSize = CGFloat(text.size) * frame.width
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = .center
    paragraph.lineBreakMode = .byWordWrapping
    let metrics = ProductFonts.metrics(family: text.font, weight: text.weight)
    paragraph.lineHeightMultiple = metrics.lineHeight
    var tracking = text.tracking.isFinite ? max(-0.05, min(0.3, text.tracking)) : 0
    if text.font == "script" { tracking = 0 }  // no letter spacing in connected script
    // Fit width (cover title): one line, shrunk until it is at most `fitWidth` of the frame width.
    if text.fitWidth.isFinite, text.fitWidth > 0 {
      let target = CGFloat(min(0.96, max(0.3, text.fitWidth))) * frame.width
      let probe = NSAttributedString(string: text.text, attributes: [
        .font: font(text.weight, size: fontSize, family: text.font),
        .kern: fontSize * CGFloat(metrics.kern + tracking),
      ])
      let natural = probe.boundingRect(
        with: CGSize(width: frame.width * 8, height: .greatestFiniteMagnitude),
        options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil).width
      if natural > target { fontSize *= target / natural }
    }
    var attributes: [NSAttributedString.Key: Any] = [
      .font: font(text.weight, size: fontSize, family: text.font),
      .foregroundColor: UIColor(cgColor: color(inkColor)),
      .paragraphStyle: paragraph,
      .kern: fontSize * CGFloat(metrics.kern + tracking),
    ]
    // LOOK V2 "shake": with `strikeIn` the strike is drawn per frame as a growing bar (drawStrikeBar).
    let drawOnStrike: Bool = text.strike && text.strikeIn.isFinite && text.strikeIn > 0
    if text.strike && !drawOnStrike {
      // Old price: a thick line through every line of the text, in its colour.
      attributes[.strikethroughStyle] = NSUnderlineStyle.thick.rawValue
      attributes[.strikethroughColor] = UIColor(cgColor: color(inkColor))
    }
    // Editorial shadow: centred soft blur, drawn by the text itself (plain texts only).
    let shadowStrength = text.shadow.isFinite ? max(0, min(1, text.shadow)) : 0
    // Dark-ink variant (ink set) gets no black shadow: it would smudge dark type on a light backdrop.
    let softShadow = shadowStrength > 0 && text.fill.isEmpty && ink == nil
    if softShadow {
      let nsShadow = NSShadow()
      nsShadow.shadowOffset = .zero
      // Starts from the default shadow (alpha 0.35, blur 0.25) and only adds to it, so it is never weaker.
      nsShadow.shadowBlurRadius = fontSize * (0.25 + 0.1 * CGFloat(shadowStrength))
      nsShadow.shadowColor = UIColor.black.withAlphaComponent(0.35 + 0.4 * CGFloat(shadowStrength))
      attributes[.shadow] = nsShadow
    }
    let string = NSMutableAttributedString(string: text.text, attributes: attributes)
    // Letter spacing after the last character would push centred text left.
    let length = (text.text as NSString).length
    if length > 0 {
      let last = (text.text as NSString).rangeOfComposedCharacterSequence(at: length - 1)
      string.addAttribute(.kern, value: CGFloat(0), range: last)
    }
    // Giant letters (size over 0.2, only valid for 1-frame "cut" texts) and fit texts never wrap; the frame crops them.
    // A text turned 45 degrees or more runs along the frame's height instead of its width.
    let maxWidth: CGFloat = text.size > 0.2 || text.fitWidth > 0
      ? frame.width * 8
      : abs(text.rotation) >= 45 ? frame.height * 0.86 : frame.width * (text.fill.isEmpty ? 0.86 : 0.78)
    let bounds = string.boundingRect(
      with: CGSize(width: maxWidth, height: .greatestFiniteMagnitude),
      options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil).integral
    // Script strokes overhang their advance box, so give it side room.
    let padX: CGFloat = !text.fill.isEmpty ? fontSize * 0.7 : text.font == "script" ? max(4, fontSize * 0.15) : 4
    // Plain texts get room above and below for accents (İ, Ş) that tight line heights push out.
    let padY: CGFloat = text.fill.isEmpty ? max(2, fontSize * 0.15) : fontSize * 0.35
    // Room for the blur on every side; the image is placed by its centre, so the text stays put.
    let blurPad: CGFloat = softShadow ? ceil(fontSize * 0.35 * 1.5) : 0
    let size = CGSize(width: bounds.width + (padX + blurPad) * 2, height: bounds.height + (padY + blurPad) * 2)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
      let cg = context.cgContext
      if !text.fill.isEmpty {
        cg.setFillColor(color(text.fill))
        let pill = UIBezierPath(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: min(size.height / 2, fontSize))
        cg.addPath(pill.cgPath)
        cg.fillPath()
      } else if !softShadow && ink == nil && !text.noShadow {
        // Soft shadow so plain text stays readable on bright backgrounds.
        cg.setShadow(offset: CGSize(width: 0, height: fontSize * 0.04), blur: fontSize * 0.25,
                     color: color("#000000", alpha: 0.35))
      }
      string.draw(with: CGRect(x: padX + blurPad, y: padY + blurPad, width: bounds.width, height: bounds.height),
                  options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
    }
    guard let cg = image.cgImage else { return nil }
    var prepared = PreparedText(image: cg, size: size, spec: text)
    if drawOnStrike {
      prepared.strikeWidth = bounds.width * 1.06
      prepared.strikeThick = max(1, fontSize * 0.1)
    }
    return prepared
  }

  /// LOOK V2 "shake": the strike of a text with `strikeIn`: a bar in the text's colour through the text's
  /// centre, growing from its left end over `strikeIn` seconds from the text's start. Top-left space;
  /// `center`, `alpha` and `scale` are the text's own for this frame, so the bar moves and turns with it.
  static func drawStrikeBar(_ text: PreparedText, center: CGPoint, alpha: CGFloat, scale: CGFloat, t: Double, ctx: CGContext) {
    guard text.strikeWidth > 0, text.strikeThick > 0 else { return }
    let length: Double = max(1.0 / 60, text.spec.strikeIn)
    let grown: CGFloat = CGFloat(ease("out", (t - text.spec.start) / length))
    let full: CGFloat = text.strikeWidth * scale
    let thick: CGFloat = text.strikeThick * scale
    guard grown > 0.001, alpha > 0.005 else { return }
    ctx.saveGState()
    ctx.translateBy(x: center.x, y: center.y)
    ctx.rotate(by: CGFloat(text.spec.rotation) * CGFloat.pi / 180)
    ctx.setFillColor(color(text.spec.color, alpha: alpha))
    ctx.fill(CGRect(x: -full / 2, y: -thick / 2, width: full * grown, height: thick))
    ctx.restoreGState()
  }

  /// LOOK V2 "shapes": one flat shape at `t` (top-left space).
  static func drawShape(_ shape: ProductShapeSpec, t: Double, size: CGSize, ctx: CGContext) {
    let disc: Bool = shape.kind == "disc"
    let w: CGFloat = CGFloat(shape.width) * size.width
    let h: CGFloat = disc ? w : CGFloat(shape.height) * size.height
    guard w > 0.5, h > 0.5 else { return }
    let length: Double = max(1.0 / 60, min(1, shape.enter))
    let u: Double = max(0, min(1, (t - shape.start) / length))
    var alpha: CGFloat = CGFloat(max(0, min(1, shape.opacity)))
    var scale: CGFloat = 1
    var grown: CGFloat = 1
    switch shape.animation {
    case "pop":
      alpha *= CGFloat(min(1, u * 2.5))
      scale = CGFloat(0.6 + 0.4 * ease("back", u))
    case "stamp":
      scale = CGFloat(1.75 - 0.75 * u * u * u)
    case "wipe":
      grown = CGFloat(ease("out", u))
    default: break
    }
    guard alpha > 0.005, grown > 0.001 else { return }
    let rect = CGRect(x: -w / 2, y: -h / 2, width: w * grown, height: h)
    let shorter: CGFloat = min(rect.width, rect.height)
    let radius: CGFloat = disc ? shorter / 2 : shorter * CGFloat(max(0, min(0.5, shape.corner)))
    ctx.saveGState()
    ctx.translateBy(x: CGFloat(shape.x) * size.width, y: CGFloat(shape.y) * size.height)
    ctx.rotate(by: CGFloat(shape.rotation) * CGFloat.pi / 180)
    ctx.scaleBy(x: scale, y: scale)
    ctx.setFillColor(color(shape.color, alpha: alpha))
    ctx.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
    ctx.fillPath()
    ctx.restoreGState()
  }

  /// LOOK V2 "shake": the frame's vertical offset at `t` as a fraction of the frame width: five steps
  /// of 1/30 s after each hit, the first `amount`, then back and forth to rest.
  static func shakeOffset(_ shakes: [ProductShakeSpec], t: Double) -> Double {
    let steps: [Double] = [1, -0.62, 0.38, -0.19, 0]
    for shake in shakes {
      let since: Double = t - shake.t
      guard since >= -1e-6, since < 5.0 / 30 else { continue }
      let index: Int = Int((since * 30 + 1e-6).rounded(.down))
      guard index >= 0, index < steps.count else { continue }
      return shake.amount * steps[index]
    }
    return 0
  }

  /// LOOK V2 "palette": six raw colours of a cut-out, as docs/look-v2/tools/palette_bands.py measures
  /// them: the image drawn into 64 x 64, the pixels with alpha 250 or more sorted by Rec. 709 luma, the
  /// means of the bands 0-5, 5-25, 40-60, 75-95 and 95-100 %, and the mean of the 15 % most saturated
  /// (S x V) among the brightest 40 %.
  static func productPalette(_ source: URL) throws -> [String] {
    guard let ui = UIImage(contentsOfFile: source.path), let image = ui.cgImage else {
      throw ProductFailure.coded("product-unreadable", "The product image could not be read.")
    }
    let n: Int = 64
    var raw = [UInt8](repeating: 0, count: n * n * 4)
    let drawn: Bool = raw.withUnsafeMutableBytes { (buffer: UnsafeMutableRawBufferPointer) -> Bool in
      guard let ctx = CGContext(
        data: buffer.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
      ctx.interpolationQuality = .medium
      ctx.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
      return true
    }
    guard drawn else { throw ProductFailure.unavailable }
    struct Sample {
      let luma: Double
      let r: Double
      let g: Double
      let b: Double
    }
    var samples: [Sample] = []
    samples.reserveCapacity(n * n)
    for i in 0..<(n * n) {
      let a: Double = Double(raw[i * 4 + 3])
      guard a >= 250 else { continue }
      // Premultiplied bytes back to straight colour.
      let r: Double = min(255, Double(raw[i * 4]) * 255 / a)
      let g: Double = min(255, Double(raw[i * 4 + 1]) * 255 / a)
      let b: Double = min(255, Double(raw[i * 4 + 2]) * 255 / a)
      samples.append(Sample(luma: 0.2126 * r + 0.7152 * g + 0.0722 * b, r: r, g: g, b: b))
    }
    guard !samples.isEmpty else {
      throw ProductFailure.coded("product-unreadable", "The product image has no opaque pixels.")
    }
    samples.sort { (first: Sample, second: Sample) -> Bool in first.luma < second.luma }
    let count: Int = samples.count
    func mean(_ list: ArraySlice<Sample>) -> String {
      var r: Double = 0
      var g: Double = 0
      var b: Double = 0
      for sample in list {
        r += sample.r
        g += sample.g
        b += sample.b
      }
      let k: Double = Double(max(1, list.count))
      return String(format: "#%02X%02X%02X", Int((r / k).rounded()), Int((g / k).rounded()), Int((b / k).rounded()))
    }
    func band(_ from: Double, _ to: Double) -> String {
      let lo: Int = min(count - 1, Int(from * Double(count)))
      let hi: Int = min(count, max(lo + 1, Int(to * Double(count))))
      return mean(samples[lo..<hi])
    }
    func saturation(_ sample: Sample) -> Double {
      let hi: Double = max(sample.r, max(sample.g, sample.b))
      let lo: Double = min(sample.r, min(sample.g, sample.b))
      return (hi - lo) / max(hi, 1) * (hi / 255)
    }
    let upperStart: Int = min(count - 1, Int(0.6 * Double(count)))
    var upper: [Sample] = Array(samples[upperStart..<count])
    upper.sort { (first: Sample, second: Sample) -> Bool in saturation(first) < saturation(second) }
    let keep: Int = max(1, upper.count * 15 / 100)
    let vivid: String = mean(upper[(upper.count - keep)..<upper.count])
    return [band(0, 0.05), band(0.05, 0.25), band(0.4, 0.6), band(0.75, 0.95), band(0.95, 1), vivid]
  }

  static func watermarkImage(frame: CGSize) -> PreparedText? {
    var spec = ProductTextSpec()
    spec.text = "Vidora"
    spec.size = 0.034
    spec.weight = "heavy"
    spec.color = "#FFFFFF"
    spec.fill = ""
    return textImage(spec, frame: frame)
  }

  // MARK: Drawing (top-left coordinates; images are flipped on draw)

  static func draw(_ image: CGImage, in rect: CGRect, ctx: CGContext, alpha: CGFloat = 1) {
    ctx.saveGState()
    ctx.setAlpha(alpha)
    ctx.translateBy(x: rect.minX, y: rect.maxY)
    ctx.scaleBy(x: 1, y: -1)
    ctx.draw(image, in: CGRect(origin: .zero, size: rect.size))
    ctx.restoreGState()
  }

  /// The product with a light band crossing it; `p` runs 0...1 over the sweep.
  /// Draws the low-resolution light overlay over the product, inside its outline.
  static func relitProduct(_ product: CGImage, overlay: CGImage) -> CGImage? {
    let size = CGSize(width: product.width, height: product.height)
    guard let ctx = makeContext(size) else { return nil }
    ctx.interpolationQuality = .high
    ctx.draw(product, in: CGRect(origin: .zero, size: size))
    ctx.setBlendMode(.sourceAtop)
    ctx.draw(overlay, in: CGRect(origin: .zero, size: size))
    return ctx.makeImage()
  }

  static func litProduct(_ product: CGImage, p: Double) -> CGImage? {
    let size = CGSize(width: product.width, height: product.height)
    guard let ctx = makeContext(size) else { return nil }
    ctx.draw(product, in: CGRect(origin: .zero, size: size))
    ctx.setBlendMode(.sourceAtop)
    let band = size.width * 0.45
    let travel = size.width + size.height + band * 2
    let offset = -band - size.height + CGFloat(p) * travel
    let strength = sin(Double.pi * p) * 0.55
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    if let gradient = CGGradient(
      colorsSpace: space,
      colors: [color("#FFFFFF", alpha: 0), color("#FFFFFF", alpha: CGFloat(strength)), color("#FFFFFF", alpha: 0)] as CFArray,
      locations: [0, 0.5, 1]) {
      // Diagonal band from lower-left to upper-right.
      ctx.drawLinearGradient(
        gradient,
        start: CGPoint(x: offset, y: 0),
        end: CGPoint(x: offset + band, y: band * 0.6),
        options: [])
    }
    return ctx.makeImage()
  }

  /// `frameStep` is the proxy's frame length (1/fps) and only matters below 30 fps: a text then shows on
  /// frame `t` when it overlaps [t, t + frameStep), so a one-frame text is not skipped between frames.
  /// At 30 and 60 fps (and nil) the comparison is the old inclusive one, unchanged.
  static func textAppearance(_ text: PreparedText, t rawT: Double, total: Double, frameStep: Double? = nil) -> (alpha: CGFloat, dx: CGFloat, dy: CGFloat, scale: CGFloat)? {
    let spec = text.spec
    var t = rawT
    if let step = frameStep, step > 1.0 / 30 + 1e-9 {
      guard rawT + step > spec.start, rawT <= spec.end else { return nil }
      t = max(rawT, spec.start)
    } else {
      guard t >= spec.start, t <= spec.end else { return nil }
    }
    // LOOK V2 "textTiming": `enter` seconds (0.5 unless the spec says otherwise).
    let inDuration: Double = max(1.0 / 60, min(1, spec.enter.isFinite ? spec.enter : 0.5))
    let u = min(1, (t - spec.start) / inDuration)
    var alpha = ease("out", u)
    // "cut": no entrance fade (a 1-frame text would never show).
    if spec.animation == "cut" { alpha = 1 }
    var dx = 0.0, dy = 0.0, scale = 1.0
    switch spec.animation {
    case "rise": dy = (1 - ease("out", u)) * 0.035
    case "pop":
      alpha *= min(1, u * 2.5)
      scale = 0.6 + 0.4 * ease("back", u)
    case "slide": dx = (ease("out", u) - 1) * 0.12
    case "stamp":
      // LOOK V2 "textTiming": lands from large, accelerating; opaque from the first frame.
      alpha = 1
      scale = 1.75 - 0.75 * u * u * u
    case "drift":
      // Slow constant slide across the text's whole life (cover title passing behind the subject).
      let p = max(0, min(1, (t - spec.start) / max(0.5, spec.end - spec.start)))
      dx = 0.08 * (1 - 2 * p)
    default: break
    }
    // A text that ends before the video leaves with its exit animation.
    let exitKind = spec.exit.isEmpty ? spec.animation : spec.exit
    if spec.end < total - 0.01 && exitKind != "cut" {
      let ownLength: Double = max(0.15, min(0.4, (spec.end - spec.start) / 3))
      let length: Double = spec.exitDuration.isFinite && spec.exitDuration > 0 ? min(2, spec.exitDuration) : ownLength
      let k = ease("inOut", 1 - max(0, min(1, (spec.end - t) / length)))
      if k > 0 {
        alpha *= 1 - k
        let kind = exitKind
        switch kind {
        case "rise": dy -= k * 0.03
        case "pop": scale *= 1 - 0.3 * k
        case "slide": dx += k * 0.12
        default: break
        }
      }
    }
    return (CGFloat(alpha), CGFloat(dx), CGFloat(dy), CGFloat(scale))
  }

  static let ciContext = CIContext(options: [.cacheIntermediates: false])

  /// The product turned around its vertical axis with a light perspective:
  /// the far edge gets shorter, the near edge taller. Returns the image and its
  /// height relative to the input.
  static func turned(_ image: CGImage, yaw: Double) -> (image: CGImage, heightFactor: CGFloat)? {
    let w = CGFloat(image.width), h = CGFloat(image.height)
    let rad = yaw * Double.pi / 180
    let cw = w * CGFloat(cos(rad))
    let s = CGFloat(sin(abs(rad))) * 0.18
    let left = (w - cw) / 2, right = (w + cw) / 2
    let leftH = h * (yaw > 0 ? 1 + s : 1 - s)
    let rightH = h * (yaw > 0 ? 1 - s : 1 + s)
    let mid = h / 2
    guard let filter = CIFilter(name: "CIPerspectiveTransform") else { return nil }
    filter.setValue(CIImage(cgImage: image), forKey: kCIInputImageKey)
    filter.setValue(CIVector(x: left, y: mid + leftH / 2), forKey: "inputTopLeft")
    filter.setValue(CIVector(x: right, y: mid + rightH / 2), forKey: "inputTopRight")
    filter.setValue(CIVector(x: right, y: mid - rightH / 2), forKey: "inputBottomRight")
    filter.setValue(CIVector(x: left, y: mid - leftH / 2), forKey: "inputBottomLeft")
    guard let output = filter.outputImage else { return nil }
    let factor = 1 + s
    let crop = CGRect(x: 0, y: mid - h * factor / 2, width: w, height: h * factor)
    guard let cg = ciContext.createCGImage(output, from: crop) else { return nil }
    return (cg, factor)
  }

  /// Camera transform for a layer: `zoom` around `focus`, which lands in the frame centre.
  static func applyCamera(_ ctx: CGContext, zoom: CGFloat, focus: CGPoint, frame: CGSize) {
    ctx.translateBy(x: frame.width / 2, y: frame.height / 2)
    ctx.scaleBy(x: zoom, y: zoom)
    ctx.translateBy(x: -focus.x, y: -focus.y)
  }

  /// Moves `focus` just enough that a layer covering `cover` still fills the frame at `zoom`.
  static func clampedFocus(_ focus: CGPoint, zoom: CGFloat, cover: CGRect, frame: CGSize) -> CGPoint {
    let halfW = frame.width / (2 * zoom), halfH = frame.height / (2 * zoom)
    let lowX = cover.minX + halfW, highX = cover.maxX - halfW
    let lowY = cover.minY + halfH, highY = cover.maxY - halfH
    return CGPoint(
      x: lowX <= highX ? min(max(focus.x, lowX), highX) : cover.midX,
      y: lowY <= highY ? min(max(focus.y, lowY), highY) : cover.midY)
  }

  /// Silhouette cast shadow, soft ambient occlusion and a thin dark contact
  /// line where the product meets the floor. Follows rotation and yaw.
  static func drawShadow(ctx: CGContext, scene: PreparedScene, pose: ProductPose, cx: CGFloat, cy: CGFloat,
                         w: CGFloat, h: CGFloat, opacity: CGFloat, cast: Bool = true) {
    let sprite = scene.shadow
    let turn = CGFloat(abs(cos(pose.yaw * Double.pi / 180)))
    let rad = CGFloat(pose.rotation * Double.pi / 180)
    let footLeft = sprite?.footLeft ?? -0.42, footRight = sprite?.footRight ?? 0.42
    // The base centre in the product's own frame, then rotated with it (y down).
    let localX = (footLeft + footRight) / 2 * w * turn
    let localY = h / 2 - (sprite?.baseLift ?? 0) * h
    let bx = cx + localX * cos(rad) - localY * sin(rad)
    let by = cy + localX * sin(rad) + localY * cos(rad)
    if cast, let sprite {
      let unitX = h * turn, unitY = h
      draw(sprite.image,
           in: CGRect(x: bx - sprite.anchor.x * unitX, y: by - sprite.anchor.y * unitY,
                      width: sprite.size.width * unitX, height: sprite.size.height * unitY),
           ctx: ctx, alpha: 0.55 * opacity)
    }
    let footWidth = max(4, (footRight - footLeft) * w * turn)
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    // An elliptical gradient blob centred under the base. `core` (0...1) is how
    // far out the darkness holds before it fades, so a blob can be dark in the
    // middle and still soft at its rim.
    func blob(width: CGFloat, height: CGFloat, alpha: CGFloat, lift: CGFloat, core: CGFloat = 0) {
      guard width > 0, height > 0, alpha > 0.001, let gradient = CGGradient(
        colorsSpace: space,
        colors: [color("#000000", alpha: alpha), color("#000000", alpha: alpha * 0.8),
                 color("#000000", alpha: 0)] as CFArray,
        locations: [0, max(0.01, min(0.9, core)), 1]) else { return }
      ctx.saveGState()
      ctx.translateBy(x: bx, y: by - lift)
      ctx.scaleBy(x: 1, y: height / width)
      ctx.drawRadialGradient(gradient, startCenter: .zero, startRadius: 0, endCenter: .zero,
                             endRadius: width / 2, options: [])
      ctx.restoreGState()
    }
    // Wide, faint ambient occlusion on the floor around the footprint.
    blob(width: footWidth * 1.35, height: max(3, h * 0.06), alpha: 0.3 * opacity, lift: 0, core: 0.2)
    // Narrow, dark occlusion right under the base, so the product sits on the surface.
    blob(width: footWidth * 1.08, height: max(3, h * 0.03), alpha: 0.55 * opacity, lift: 0, core: 0.45)
    // Contact line where the base touches the floor.
    blob(width: footWidth * 0.98, height: max(2, h * 0.012), alpha: 0.8 * opacity, lift: h * 0.001, core: 0.6)
  }

  static func drawFrame(ctx: CGContext, t: Double, spec: ProductVideoSpec, scene: PreparedScene, frameStep: Double? = nil) {
    let size = scene.size, product = scene.product, reflection = scene.reflection
    let sparkles = scene.sparkles, texts = scene.texts, watermark = scene.watermark
    let W = size.width, H = size.height
    // Flip to top-left origin.
    ctx.saveGState()
    ctx.translateBy(x: 0, y: H)
    ctx.scaleBy(x: 1, y: -1)

    // The product's place before the camera.
    let pose = ProductRenderer.pose(at: t, keys: spec.keys)
    let aspect = CGFloat(product.width) / CGFloat(max(1, product.height))
    let h = CGFloat(pose.scale) * H * scene.fit
    let w = h * aspect
    let cx = CGFloat(pose.x) * W, cy = CGFloat(pose.y) * H
    let opacity = CGFloat(pose.opacity)

    // Camera: the slow move from `camera` times the current cut's zoom onto
    // its focus point (which follows the product).
    let progress = max(0, min(1, t / spec.duration))
    var zoom = CGFloat(spec.camera.zoomFrom + (spec.camera.zoomTo - spec.camera.zoomFrom) * ease("inOut", progress))
    var focus = CGPoint(x: W / 2, y: H / 2)
    if let shot = activeShot(at: t, shots: spec.shots) {
      zoom *= CGFloat(shot.zoom)
      if shot.zoom > 1.0001 {
        focus = CGPoint(x: cx + CGFloat(shot.focusX) * w, y: cy + CGFloat(shot.focusY) * h)
        if scene.cinematic != nil {
          // Move from the neck toward the label during the detail shot.
          let travel = ease("inOut", max(0, min(1, (t - shot.t) / 2)))
          focus.y += h * CGFloat(travel) * 0.085
        }
      }
    }
    // The background is a little larger than the frame, zooms less than the
    // product and drifts sideways: depth without moving the product.
    let finish = scene.finish
    let backgroundZoom = 1 + (zoom - 1) * CGFloat(1 - 0.4 * finish.parallax)
    let bgW = W * scene.backgroundScale, bgH = H * scene.backgroundScale
    let pan = (CGFloat(progress) - 0.5) * (bgW - W) * 0.8
    let bgRect = CGRect(x: (W - bgW) / 2 + pan, y: (H - bgH) / 2, width: bgW, height: bgH)
    // One focus for both layers, kept where the background still fills the frame.
    focus = clampedFocus(focus, zoom: backgroundZoom, cover: bgRect, frame: size)

    ctx.saveGState()
    applyCamera(ctx, zoom: backgroundZoom, focus: focus, frame: size)
    draw(scene.background, in: bgRect, ctx: ctx)
    ctx.restoreGState()
    scene.cinematic?.drawRear(in: ctx, size: size, at: t)

    // Cover template: the title sits between the backdrop and the product, outside both camera
    // moves; the product's own alpha hides part of it. Nothing without `behind` texts.
    drawTexts(texts.filter { $0.spec.behind }, t: t, total: spec.duration, size: size, ctx: ctx, frameStep: frameStep)

    ctx.saveGState()
    applyCamera(ctx, zoom: zoom, focus: focus, frame: size)

    if let cinematic = scene.cinematic {
      let floorY = cy + h * (0.5 - (scene.shadow?.baseLift ?? 0))
      cinematic.drawPlinth(in: ctx, size: size, anchor: CGPoint(x: cx, y: floorY), productWidth: w, at: t)
    }

    if spec.shadow, opacity > 0.01 {
      // Marketplace main images keep only a softer contact shadow.
      let contactOnly = spec.shadowStyle == "contact"
      drawShadow(ctx: ctx, scene: scene, pose: pose, cx: cx, cy: cy, w: w, h: h,
                 opacity: contactOnly ? opacity * 0.75 : opacity, cast: !contactOnly)
    }

    // Product (with an optional light sweep) and its reflection share one transform.
    var image = product
    for sweep in spec.sweeps where scene.cinematic == nil && t >= sweep.start && t <= sweep.start + sweep.duration {
      if let lit = litProduct(product, p: (t - sweep.start) / sweep.duration) { image = lit }
      break
    }
    if let depth = scene.depth, spec.relief > 0.01 {
      // The light circles the product and follows its turn, so highlights
      // slide over the relief like a real studio light.
      let angle = t * 2 * Double.pi / 5 + pose.yaw * Double.pi / 180 * 1.5
      if let overlay = depth.lightOverlay(angle: angle, strength: spec.relief),
         let relit = relitProduct(image, overlay: overlay) {
        image = relit
      }
    }
    var drawHeight = h
    var reflectionWidth = w
    if abs(pose.yaw) > 0.3, let turn = turned(image, yaw: pose.yaw) {
      image = turn.image
      drawHeight = h * turn.heightFactor
      reflectionWidth = w * CGFloat(cos(pose.yaw * Double.pi / 180))
    }
    ctx.saveGState()
    ctx.translateBy(x: cx, y: cy)
    ctx.rotate(by: CGFloat(pose.rotation * Double.pi / 180))
    let shade = scene.cinematic?.productShade(at: t) ?? 0
    if spec.reflection, let reflection {
      draw(reflection, in: CGRect(x: -reflectionWidth / 2, y: h / 2, width: reflectionWidth, height: h),
           ctx: ctx, alpha: opacity * (1 - shade))
    }
    let productRect = CGRect(x: -w / 2, y: -drawHeight / 2, width: w, height: drawHeight)
    if shade > 0.001 {
      // Apply the silhouette shade only to product pixels, retaining their alpha
      // and keeping foreground effects, floor and original label separate.
      ctx.beginTransparencyLayer(in: productRect, auxiliaryInfo: nil)
      draw(image, in: productRect, ctx: ctx, alpha: opacity)
      ctx.setBlendMode(.sourceAtop)
      ctx.setFillColor(CGColor(srgbRed: 0.015, green: 0.016, blue: 0.019, alpha: shade))
      ctx.fill(productRect)
      ctx.endTransparencyLayer()
    } else {
      draw(image, in: productRect, ctx: ctx, alpha: opacity)
    }
    ctx.restoreGState()

    // Sparkles twinkle around the product, added on top with light blending.
    if !sparkles.isEmpty, let sparkleSpec = spec.sparkles {
      ctx.saveGState()
      ctx.setBlendMode(.plusLighter)
      for s in sparkles {
        let wave = sin((t / s.period + s.phase) * 2 * Double.pi)
        let a = max(0, wave) * Double(opacity)
        guard a > 0.02 else { continue }
        let r = CGFloat(s.size) * W * CGFloat(0.6 + 0.4 * a)
        let px = cx + CGFloat(s.dx) * w, py = cy + CGFloat(s.dy) * h
        ctx.setFillColor(color(sparkleSpec.color, alpha: CGFloat(a)))
        // Four-point star: two thin crossed ellipses and a core.
        ctx.fillEllipse(in: CGRect(x: px - r, y: py - r * 0.12, width: r * 2, height: r * 0.24))
        ctx.fillEllipse(in: CGRect(x: px - r * 0.12, y: py - r, width: r * 0.24, height: r * 2))
        ctx.fillEllipse(in: CGRect(x: px - r * 0.25, y: py - r * 0.25, width: r * 0.5, height: r * 0.5))
      }
      ctx.restoreGState()
    }
    ctx.restoreGState()  // product camera
    if let cinematic = scene.cinematic {
      let labelCenter = CGPoint(x: W / 2 + (cx - focus.x) * zoom, y: H / 2 + (cy - focus.y) * zoom)
      let labelRect = CGRect(x: labelCenter.x - w * zoom / 2, y: labelCenter.y - h * zoom * 0.32,
                             width: w * zoom, height: h * zoom * 0.64)
      cinematic.drawFront(in: ctx, size: size,
                          labelSafeRect: labelRect, at: t)
    }

    // Vignette belongs to the lens: fixed to the frame, under the texts.
    if let vignette = scene.vignette {
      ctx.saveGState()
      ctx.translateBy(x: W / 2, y: H / 2)
      ctx.scaleBy(x: 1, y: H / W)
      ctx.drawRadialGradient(vignette, startCenter: .zero, startRadius: W * 0.36, endCenter: .zero,
                             endRadius: W * 0.72, options: [.drawsAfterEndLocation])
      ctx.restoreGState()
    }

    // Texts sit above the camera move so they stay sharp and in place.
    drawTexts(texts.filter { !$0.spec.behind }, t: t, total: spec.duration, size: size, ctx: ctx, frameStep: frameStep)
    if let watermark {
      let margin = W * 0.045
      draw(watermark.image,
           in: CGRect(x: W - margin - watermark.size.width, y: H - margin * 2.4 - watermark.size.height,
                      width: watermark.size.width, height: watermark.size.height),
           ctx: ctx, alpha: 0.75)
    }
    ctx.restoreGState()
  }

  // MARK: Multi-scene drawing

  /// One frame of a prepared video: the single-product path unchanged, or the scenes.
  /// `frameStep` (1/fps) is passed only by the preview proxy; nil for every other caller (see `textAppearance`).
  static func drawVideoFrame(ctx: CGContext, t: Double, spec: ProductVideoSpec, video: PreparedVideo, frameStep: Double? = nil) {
    switch video {
    case .single(let scene):
      drawFrame(ctx: ctx, t: t, spec: spec, scene: scene, frameStep: frameStep)
    case .scenes(let scenes):
      drawScenesFrame(ctx: ctx, t: t, spec: spec, video: scenes, frameStep: frameStep)
    }
  }

  /// Largest camera roll of a photo or depth scene, in degrees.
  static let sceneRollLimit: Double = 8

  /// A photo/depth scene key's `rotation` (degrees, clockwise) as radians,
  /// clamped to ±sceneRollLimit; 0 when not finite.
  static func sceneRoll(degrees: Double) -> CGFloat {
    guard degrees.isFinite else { return 0 }
    let clamped = max(-sceneRollLimit, min(sceneRollLimit, degrees))
    return CGFloat(clamped * Double.pi / 180)
  }

  /// The box, centred on the frame and axis-aligned in the rolled drawing,
  /// that the photo must cover so no frame corner shows background once the
  /// drawing turns by `roll` about the frame centre (2 px extra against edge
  /// seams). Exactly `size` when there is no roll.
  static func sceneCoverBox(roll: CGFloat, size: CGSize) -> CGSize {
    guard roll != 0 else { return size }
    let angle = Double(roll)
    let c = CGFloat(abs(cos(angle))), s = CGFloat(abs(sin(angle)))
    return CGSize(width: size.width * c + size.height * s + 2,
                  height: size.width * s + size.height * c + 2)
  }

  /// Turns the drawing by `roll` about the frame centre (clockwise on screen
  /// in the flipped, top-left-origin context, like the product's rotation).
  static func applySceneRoll(_ ctx: CGContext, roll: CGFloat, size: CGSize) {
    guard roll != 0 else { return }
    ctx.translateBy(x: size.width / 2, y: size.height / 2)
    ctx.rotate(by: roll)
    ctx.translateBy(x: -size.width / 2, y: -size.height / 2)
  }

  /// Where a photo scene draws `image` at `t` (top-left space) and the camera roll (radians): the
  /// photo cover-fills the frame (the turned bounding box when rolled), the keys pan and zoom it.
  /// Shared by the background pass and the cover template's subject pass, so they never drift apart.
  static func photoPlacement(t: Double, image: CGImage, keys: [ProductKeySpec], size: CGSize) -> (rect: CGRect, roll: CGFloat) {
    let W = size.width, H = size.height
    let pose = ProductRenderer.pose(at: t, keys: keys)
    let zoom = CGFloat(pose.scale.isFinite ? max(1, min(3, pose.scale)) : 1)
    let roll = sceneRoll(degrees: pose.rotation)
    // Rolled, the photo covers the frame's turned bounding box instead of the frame.
    let cover = sceneCoverBox(roll: roll, size: size)
    let iw = CGFloat(max(1, image.width)), ih = CGFloat(max(1, image.height))
    let fill = max(cover.width / iw, cover.height / ih) * zoom
    let w = iw * fill, h = ih * fill
    // The photo point (x, y) goes to the frame centre, kept where the photo still covers the box.
    let fx = CGFloat(pose.x.isFinite ? max(0, min(1, pose.x)) : 0.5)
    let fy = CGFloat(pose.y.isFinite ? max(0, min(1, pose.y)) : 0.5)
    let bx = (W - cover.width) / 2, by = (H - cover.height) / 2
    let x0 = min(bx, max(bx + cover.width - w, W / 2 - fx * w))
    let y0 = min(by, max(by + cover.height - h, H / 2 - fy * h))
    return (CGRect(x: x0, y: y0, width: w, height: h), roll)
  }

  /// A photo scene: the photo cover-fills the frame, the keys pan, zoom and
  /// roll it (Ken Burns; rotation in degrees, clockwise, at most ±8), then
  /// black at `shade` opacity keeps texts readable.
  static func drawPhotoScene(ctx: CGContext, t: Double, image: CGImage, keys: [ProductKeySpec], shade: Double, size: CGSize) {
    let H = size.height
    let placed = photoPlacement(t: t, image: image, keys: keys, size: size)
    // Flip to top-left origin, as drawFrame does.
    ctx.saveGState()
    ctx.translateBy(x: 0, y: H)
    ctx.scaleBy(x: 1, y: -1)
    ctx.setFillColor(color("#000000"))
    ctx.fill(CGRect(origin: .zero, size: size))
    ctx.saveGState()
    applySceneRoll(ctx, roll: placed.roll, size: size)
    draw(image, in: placed.rect, ctx: ctx)
    ctx.restoreGState()
    let strength = CGFloat(shade.isFinite ? max(0, min(1, shade)) : 0)
    if strength > 0.001 {
      ctx.setFillColor(color("#000000", alpha: strength))
      ctx.fill(CGRect(origin: .zero, size: size))
    }
    ctx.restoreGState()
  }

  /// The subject of a photo scene again, clipped to its mask (white = subject), with the same
  /// placement, roll and shade as drawPhotoScene. Drawn over the cover template's behind texts.
  static func drawPhotoForeground(ctx: CGContext, t: Double, image: CGImage, mask: CGImage,
                                  keys: [ProductKeySpec], shade: Double, size: CGSize) {
    let H = size.height
    let placed = photoPlacement(t: t, image: image, keys: keys, size: size)
    ctx.saveGState()
    // The same flip as drawPhotoScene, then its camera roll.
    ctx.translateBy(x: 0, y: H)
    ctx.scaleBy(x: 1, y: -1)
    applySceneRoll(ctx, roll: placed.roll, size: size)
    // Same local flip as the depth layers (`drawDepthScene`), so the mask lines up with the photo.
    let rect = placed.rect
    ctx.translateBy(x: rect.minX, y: rect.maxY)
    ctx.scaleBy(x: 1, y: -1)
    let local = CGRect(origin: .zero, size: rect.size)
    ctx.clip(to: local, mask: mask)
    ctx.draw(image, in: local)
    let strength = CGFloat(shade.isFinite ? max(0, min(1, shade)) : 0)
    if strength > 0.001 {
      // Inside the same clip, so the subject matches the shaded background.
      ctx.setFillColor(color("#000000", alpha: strength))
      ctx.fill(local)
    }
    ctx.restoreGState()
  }

  /// `image` drawn centred on `center`, turned `degrees` clockwise (top-left space).
  static func drawPlaced(_ image: CGImage, center: CGPoint, size: CGSize, degrees: Double, alpha: CGFloat, ctx: CGContext) {
    ctx.saveGState()
    ctx.translateBy(x: center.x, y: center.y)
    ctx.rotate(by: CGFloat(degrees) * .pi / 180)
    draw(image, in: CGRect(x: -size.width / 2, y: -size.height / 2, width: size.width, height: size.height),
         ctx: ctx, alpha: alpha)
    ctx.restoreGState()
  }

  /// Prepared texts in top-left space (shared by the behind pass, the front pass and drawFrame).
  /// Lockup treatment is not applied here: it stays in drawScenesFrame's front loop.
  static func drawTexts(_ texts: [PreparedText], t: Double, total: Double, size: CGSize, ctx: CGContext, frameStep: Double? = nil) {
    let W = size.width, H = size.height
    for text in texts {
      guard let look = textAppearance(text, t: t, total: total, frameStep: frameStep), look.alpha > 0.005 else { continue }
      let sw = text.size.width * look.scale, sh = text.size.height * look.scale
      let centerX = CGFloat(text.spec.x) * W + look.dx * W
      let centerY = CGFloat(text.spec.y) * H + look.dy * H
      if text.spec.rotation != 0 {
        drawPlaced(text.image, center: CGPoint(x: centerX, y: centerY), size: CGSize(width: sw, height: sh),
                   degrees: text.spec.rotation, alpha: look.alpha, ctx: ctx)
      } else {
        draw(text.image, in: CGRect(x: centerX - sw / 2, y: centerY - sh / 2, width: sw, height: sh),
             ctx: ctx, alpha: look.alpha)
      }
      if text.strikeWidth > 0 {
        drawStrikeBar(text, center: CGPoint(x: centerX, y: centerY), alpha: look.alpha, scale: look.scale, t: t, ctx: ctx)
      }
    }
  }

  /// The 128 px grain tile tiled over the frame in overlay blend, shifted every 1/24 s so it
  /// crawls like film. Orientation does not matter (the tile is noise).
  static func drawGrain(_ tile: CGImage, alpha: CGFloat, t: Double, size: CGSize, ctx: CGContext) {
    let frame = Int(max(0, t) * 24)
    func shift(_ n: Int) -> CGFloat {
      var x = UInt64(truncatingIfNeeded: n) &* 0x9E37_79B9_7F4A_7C15
      x ^= x >> 29
      x = x &* 0xBF58_476D_1CE4_E5B9
      x ^= x >> 32
      return CGFloat(x % 128)
    }
    ctx.saveGState()
    ctx.clip(to: CGRect(origin: .zero, size: size))
    ctx.setBlendMode(.overlay)
    ctx.setAlpha(alpha)
    ctx.interpolationQuality = .none
    ctx.translateBy(x: -shift(frame), y: -shift(frame &* 7))
    // Starts 128 px up and left of the origin so the shift never leaves a bare edge.
    ctx.draw(tile, in: CGRect(x: -128, y: -128, width: tile.width, height: tile.height), byTiling: true)
    ctx.restoreGState()
  }

  /// Depth at which the nearer layers begin (0 = farthest, 1 = nearest); the
  /// far layer is the whole photo, so it fills whatever a nearer layer uncovers.
  static let depthThresholds: [Float] = [0.25, 0.5, 0.75]
  /// Width of the soft edge of a depth layer, in depth units.
  static let depthFeather: Float = 0.12

  /// A depth scene: the photo as 4 depth layers drawn far to near, each moved
  /// by the camera. Keys: scale = dolly (1...1.4), x/y = camera offset
  /// (-1...1, y down), rotation = camera roll (degrees, clockwise, at most
  /// ±8); near layers move and grow more than far ones. No keys = camera at
  /// rest. Then black at `shade` opacity, as in a photo scene.
  static func drawDepthScene(ctx: CGContext, t: Double, image: CGImage, masks: [CGImage], keys: [ProductKeySpec], shade: Double, size: CGSize) {
    let W = size.width, H = size.height
    var orbitX: CGFloat = 0
    var orbitY: CGFloat = 0
    var dolly: CGFloat = 1
    var roll: CGFloat = 0
    if !keys.isEmpty {
      let pose = ProductRenderer.pose(at: t, keys: keys)
      orbitX = CGFloat(pose.x.isFinite ? max(-1, min(1, pose.x)) : 0)
      orbitY = CGFloat(pose.y.isFinite ? max(-1, min(1, pose.y)) : 0)
      dolly = CGFloat(pose.scale.isFinite ? max(1, min(1.4, pose.scale)) : 1)
      roll = sceneRoll(degrees: pose.rotation)
    }
    let iw = CGFloat(max(1, image.width)), ih = CGFloat(max(1, image.height))
    // Cover-fill (of the turned frame's box when rolled) plus 6 % overscan:
    // the far layer still covers the frame when it shifts.
    let cover = sceneCoverBox(roll: roll, size: size)
    let fill = max(cover.width / iw, cover.height / ih) * 1.06
    let travel = W * 0.035
    let layerCount = masks.count + 1
    // Flip to top-left origin, as drawPhotoScene does.
    ctx.saveGState()
    ctx.translateBy(x: 0, y: H)
    ctx.scaleBy(x: 1, y: -1)
    ctx.setFillColor(color("#000000"))
    ctx.fill(CGRect(origin: .zero, size: size))
    // The whole camera rolls: every layer turns about the frame centre.
    ctx.saveGState()
    applySceneRoll(ctx, roll: roll, size: size)
    for layer in 0..<layerCount {
      // 0 = far ... 1 = near.
      let near = CGFloat(layer) / CGFloat(max(1, layerCount - 1))
      let grow = 1 + (dolly - 1) * (0.5 + 0.5 * near)
      let w = iw * fill * grow
      let h = ih * fill * grow
      // The camera moves by (x, y): near layers shift against it, the far layer slightly with it.
      let lean = (near - 0.25) * travel
      let x0 = (W - w) / 2 - orbitX * lean
      let y0 = (H - h) / 2 - orbitY * lean
      let rect = CGRect(x: x0, y: y0, width: w, height: h)
      if layer == 0 {
        draw(image, in: rect, ctx: ctx)
      } else {
        // Same flip as `draw`, so the mask lines up with the photo.
        ctx.saveGState()
        ctx.translateBy(x: rect.minX, y: rect.maxY)
        ctx.scaleBy(x: 1, y: -1)
        let local = CGRect(origin: .zero, size: rect.size)
        ctx.clip(to: local, mask: masks[layer - 1])
        ctx.draw(image, in: local)
        ctx.restoreGState()
      }
    }
    ctx.restoreGState()  // camera roll
    let strength = CGFloat(shade.isFinite ? max(0, min(1, shade)) : 0)
    if strength > 0.001 {
      ctx.setFillColor(color("#000000", alpha: strength))
      ctx.fill(CGRect(origin: .zero, size: size))
    }
    ctx.restoreGState()
  }

  /// Feathered grey masks (white = drawn) of the nearer depth layers, one per
  /// threshold, at 3x the depth grid. Nil if the grid is unusable.
  static func depthMasks(_ field: DepthField) -> [CGImage]? {
    let gw = field.width, gh = field.height
    let source = field.depth
    guard gw > 1, gh > 1, source.count == gw * gh else { return nil }
    let up = 3
    let mw = gw * up, mh = gh * up
    // Depth resampled (bilinear) at mask size once, then thresholded per layer.
    var values = [Float](repeating: 0, count: mw * mh)
    for my in 0..<mh {
      let sy = max(0, min(Float(gh - 1), (Float(my) + 0.5) / Float(up) - 0.5))
      let y0 = Int(sy)
      let y1 = min(gh - 1, y0 + 1)
      let fy = sy - Float(y0)
      for mx in 0..<mw {
        let sx = max(0, min(Float(gw - 1), (Float(mx) + 0.5) / Float(up) - 0.5))
        let x0 = Int(sx)
        let x1 = min(gw - 1, x0 + 1)
        let fx = sx - Float(x0)
        let a = source[y0 * gw + x0], b = source[y0 * gw + x1]
        let c = source[y1 * gw + x0], d = source[y1 * gw + x1]
        let top = a + (b - a) * fx
        let bottom = c + (d - c) * fx
        values[my * mw + mx] = top + (bottom - top) * fy
      }
    }
    var masks: [CGImage] = []
    for threshold in depthThresholds {
      var pixels = [UInt8](repeating: 0, count: mw * mh)
      for i in 0..<(mw * mh) {
        let u = max(0, min(1, (values[i] - threshold) / depthFeather + 0.5))
        let soft = u * u * (3 - 2 * u)
        pixels[i] = UInt8(max(0, min(255, soft * 255)))
      }
      guard let provider = CGDataProvider(data: Data(pixels) as CFData),
            let mask = CGImage(
              width: mw, height: mh, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: mw,
              space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
              provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
      else { return nil }
      masks.append(mask)
    }
    return masks
  }

  /// Keys for a depth scene drawn as a photo scene (no depth): the dolly
  /// becomes the zoom, the camera offset a small pan around the centre.
  /// New records, because copies of a record share their fields.
  static func photoKeys(fromDepth keys: [ProductKeySpec]) -> [ProductKeySpec] {
    return keys.map { (key: ProductKeySpec) -> ProductKeySpec in
      var out = ProductKeySpec()
      let x = key.x.isFinite ? max(-1, min(1, key.x)) : 0
      let y = key.y.isFinite ? max(-1, min(1, key.y)) : 0
      out.t = key.t
      out.x = 0.5 + 0.08 * x
      out.y = 0.5 + 0.08 * y
      out.scale = key.scale.isFinite ? max(1, min(1.4, key.scale)) : 1
      // The roll carries over (drawPhotoScene clamps it like drawDepthScene).
      out.rotation = key.rotation
      out.ease = key.ease
      return out
    }
  }

  // MARK: LOOK V2 "photo3d"

  /// A `shot3d` scene's numbers are inside the contract's ranges (see ProductShot3DSpec).
  static func shot3dValid(_ scene: ProductSceneSpec) -> Bool {
    guard let s = scene.shot3d else { return true }
    guard scene.mode == "depth", !s.cutout.isEmpty else { return false }
    let numbers: [Double] = [s.arc, s.push, s.size, s.y, s.focus, s.shadow, s.sweep]
    guard numbers.allSatisfy({ (v: Double) -> Bool in v.isFinite }) else { return false }
    guard abs(s.arc) >= 4, abs(s.arc) <= 16, s.push >= 0.75, s.push <= 1 else { return false }
    guard s.ease == "inOut" || s.ease == "out" || s.ease == "linear" else { return false }
    guard s.size >= 0.3, s.size <= 0.85, s.y >= 0.3, s.y <= 0.7 else { return false }
    guard s.focus >= 0, s.focus <= 1, s.shadow >= 0, s.shadow <= 0.6, s.sweep >= 0, s.sweep <= 0.6 else { return false }
    return true
  }

  /// The last prepared shot (one entry): previews and renders of the same film reuse it.
  private static var shot3dCache: (key: String, shot: PreparedShot3D)? = nil
  private static let shot3dLock = NSLock()

  /// The 3D shot of a depth scene, or nil (logged as `[Vidora3D] fallback: ...`): the scene is then
  /// drawn as a depth scene with its own keys, so a render never fails because of the shot.
  static func prepareShotScene(spec3: ProductShot3DSpec, photoURL: URL, length: Double, size: CGSize,
                               graded: CGImage? = nil, gradeTag: String = "") -> PreparedShot3DScene? {
    #if DEBUG
    assert(Shot3D.selfCheck(), "Shot3D self-check failed")
    #endif
    guard length.isFinite, length > 0.2 else {
      NSLog("[Vidora3D] fallback: scene too short")
      return nil
    }
    guard let cutoutURL = try? fileURL(spec3.cutout) else {
      NSLog("[Vidora3D] fallback: cut-out file missing")
      return nil
    }
    let frameW = Int(size.width), frameH = Int(size.height)
    let numbers = "\(spec3.size),\(spec3.y),\(spec3.focus),\(spec3.shadow),\(spec3.push)|" + (graded == nil ? "raw" : "graded\(graded!.width)x\(graded!.height)\(gradeTag)")
    let key = photoURL.path + "|" + cutoutURL.path + "|\(frameW)x\(frameH)|" + numbers
    var cached: PreparedShot3D? = nil
    shot3dLock.lock()
    if let entry = shot3dCache, entry.key == key { cached = entry.shot }
    shot3dLock.unlock()
    if let cached { return PreparedShot3DScene(shot: cached, length: length, ease: spec3.ease, arc: spec3.arc, sweep: spec3.sweep) }
    let made: PreparedShot3D? = autoreleasepool { () -> PreparedShot3D? in
      guard let photo = ProductImages.upright(photoURL, maxSide: 2048),
            let cut = ProductImages.upright(cutoutURL, maxSide: 2048),
            let photoPixels = ProductImages.pixels(photo, size: CGSize(width: photo.width, height: photo.height)),
            let cutPixels = ProductImages.pixels(cut, size: CGSize(width: cut.width, height: cut.height)) else {
        NSLog("[Vidora3D] fallback: image unreadable")
        return nil
      }
      // The same depth the depth scene uses (cached under the same key).
      guard let field = ProductDepth.field(for: photo, key: "scene-depth|" + photoURL.path) else {
        NSLog("[Vidora3D] fallback: no depth")
        return nil
      }
      var input = Shot3DInput()
      input.photo = photoPixels.data
      input.photoW = photoPixels.width
      input.photoH = photoPixels.height
      if let graded, let gp = ProductImages.pixels(graded, size: CGSize(width: photo.width, height: photo.height)),
         gp.width == photoPixels.width, gp.height == photoPixels.height {
        input.photoColor = gp.data
      }
      input.cutout = cutPixels.data
      input.cutW = cutPixels.width
      input.cutH = cutPixels.height
      input.depth = field.depth
      input.depthW = field.width
      input.depthH = field.height
      // The colour flood-fill foreground (the one the cut-out fallback uses) lets the shot repair a part
      // the cut-out missed; a busy background just gives no repair.
      if let found = ProductCutout.plainBackgroundMask(photo) {
        let k = min(1, 512 / CGFloat(max(photo.width, photo.height)))
        let small = found.mask.transformed(by: CGAffineTransform(scaleX: k, y: k))
        if let cg = ciContext.createCGImage(small, from: small.extent.integral, format: .RGBA8,
                                            colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!),
           let px = ProductImages.pixels(cg, size: CGSize(width: cg.width, height: cg.height)) {
          var bytes = [UInt8](repeating: 0, count: px.width * px.height)
          for i in 0..<(px.width * px.height) { bytes[i] = px.data[i * 4] }
          input.foreground = bytes
          input.fgW = px.width
          input.fgH = px.height
        }
      }
      var params = Shot3DParams()
      params.arc = spec3.arc
      params.push = spec3.push
      params.size = spec3.size
      params.y = spec3.y
      params.focus = spec3.focus
      params.shadow = spec3.shadow
      params.sweep = spec3.sweep
      let result = Shot3D.prepare(input, params: params, frame: (w: frameW, h: frameH))
      if result.shot == nil {
        NSLog("[Vidora3D] fallback: %@", result.note)
      } else {
        NSLog("[Vidora3D] ready %@", result.note)
      }
      return result.shot
    }
    guard let made else { return nil }
    shot3dLock.lock()
    shot3dCache = (key: key, shot: made)
    shot3dLock.unlock()
    return PreparedShot3DScene(shot: made, length: length, ease: spec3.ease, arc: spec3.arc, sweep: spec3.sweep)
  }

  /// One frame of a 3D shot: the CPU reprojection writes a frame-size image drawn like a photo scene
  /// (so push, wipe and the other transitions keep working), then black at `shade`.
  static func drawShot3D(ctx: CGContext, t: Double, entry: PreparedShot3DScene, shade: Double, size: CGSize) {
    let shot = entry.shot
    let W = shot.width, H = shot.height
    let bytes = W * H * 4
    guard W > 0, H > 0, let raw = malloc(bytes) else { return }
    let u: Double = entry.length > 0.001 && t.isFinite ? max(0, min(1, t / entry.length)) : 0
    Shot3D.render(shot, into: raw.assumingMemoryBound(to: UInt8.self), s: ease(entry.ease, u), u: u, arc: entry.arc, sweep: entry.sweep)
    guard let provider = CGDataProvider(dataInfo: nil, data: raw, size: bytes, releaseData: { (_, data, _) in
      free(UnsafeMutableRawPointer(mutating: data))
    }) else {
      free(raw)
      return
    }
    guard let image = CGImage(
      width: W, height: H, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: W * 4,
      space: CGColorSpace(name: CGColorSpace.sRGB)!,
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
      provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent) else { return }
    ctx.saveGState()
    // Rows run top to bottom, so the image is drawn at the context's base (bottom-up) transform.
    ctx.draw(image, in: CGRect(origin: .zero, size: size))
    let strength = CGFloat(shade.isFinite ? max(0, min(1, shade)) : 0)
    if strength > 0.001 {
      ctx.setFillColor(color("#000000", alpha: strength))
      ctx.fill(CGRect(origin: .zero, size: size))
    }
    ctx.restoreGState()
  }

  /// The previous scene of a "blur" entrance: drawn off-screen at its own time,
  /// then Gaussian-blurred by `radius` pixels (Core Image). Upright, frame size.
  /// With `motionAngle` (radians, 0 = horizontal) the blur is a Core Image motion blur
  /// (CIMotionBlur) of `radius` pixels along that angle instead of a Gaussian one.
  static func blurredScene(ctx: CGContext, index: Int, t: Double, radius: CGFloat, video: PreparedScenes, motionAngle: Double? = nil) -> CGImage? {
    guard let offscreen = makeContext(video.size) else { return nil }
    offscreen.interpolationQuality = ctx.interpolationQuality
    drawScene(ctx: offscreen, index: index, t: t, video: video)
    guard let sharp = offscreen.makeImage() else { return nil }
    guard radius > 0.3 else { return sharp }
    let input = CIImage(cgImage: sharp)
    let extent = input.extent
    let blurred: CIImage
    if let motionAngle {
      blurred = input.clampedToExtent().applyingFilter("CIMotionBlur", parameters: [
        kCIInputRadiusKey: Double(radius),
        kCIInputAngleKey: motionAngle,
      ]).cropped(to: extent)
    } else {
      blurred = input.clampedToExtent().applyingGaussianBlur(sigma: Double(radius)).cropped(to: extent)
    }
    return ciContext.createCGImage(blurred, from: extent) ?? sharp
  }

  /// A "cards" scene at its local time: the backdrop gradient, then each card (rounded,
  /// thin white border, soft shadow, rotated) sliding up and scaling in 0.12 s after the
  /// one before (0.35 s each), then drifting slowly.
  static func drawCardsScene(ctx: CGContext, t: Double, cards: PreparedCards, size: CGSize) {
    let W = size.width, H = size.height
    if let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                                 colors: [cards.top, cards.bottom] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: H), end: CGPoint(x: 0, y: 0), options: [])
    }
    let n = cards.images.count
    guard n >= 2, n <= 4 else { return }
    // Card centres as fractions of the frame (from the top): a zigzag down the frame.
    let layouts: [[[CGFloat]]] = [
      [[0.40, 0.34], [0.60, 0.64]],
      [[0.38, 0.28], [0.62, 0.50], [0.42, 0.74]],
      [[0.36, 0.26], [0.64, 0.42], [0.36, 0.60], [0.64, 0.78]],
    ]
    let widths: [CGFloat] = [0.58, 0.52, 0.46]
    let layout = layouts[n - 2]
    let cardW = W * widths[n - 2]
    let cardH = cardW * 1.25
    let corner = W * 0.04
    let border = W * 0.008
    let defaults: [Double] = [-5, 4, -6, 5]
    for i in 0..<n {
      let appear = (t - Double(i) * 0.12) / 0.35
      guard appear > 0 else { continue }
      let p = CGFloat(ease("out", appear))
      let angle: Double = i < cards.rotations.count ? cards.rotations[i] : defaults[i]
      let drift = CGFloat(t)
      let phase = CGFloat(i)
      let cx = layout[i][0] * W + sin(drift * 0.5 + phase * 1.7) * W * 0.006
      let cy = layout[i][1] * H + cos(drift * 0.4 + phase * 1.1) * H * 0.004 + (1 - p) * H * 0.12
      let scale = (0.85 + 0.15 * p) * (1 + 0.01 * min(drift, 4) / 4)
      let wobble = sin(drift * 0.3 + phase) * 0.6
      ctx.saveGState()
      ctx.setAlpha(min(1, p * 1.5))
      // CoreGraphics is bottom-up here: flip the centre; a clockwise roll is a negative angle.
      ctx.translateBy(x: cx, y: H - cy)
      ctx.rotate(by: -(CGFloat(angle) + wobble) * CGFloat.pi / 180)
      ctx.scaleBy(x: scale, y: scale)
      let outer = CGRect(x: -cardW / 2, y: -cardH / 2, width: cardW, height: cardH)
      ctx.saveGState()
      ctx.setShadow(offset: CGSize(width: 0, height: -cardW * 0.03), blur: cardW * 0.07,
                    color: color("#000000", alpha: 0.35))
      ctx.setFillColor(color("#FFFFFF"))
      ctx.addPath(CGPath(roundedRect: outer, cornerWidth: corner, cornerHeight: corner, transform: nil))
      ctx.fillPath()
      ctx.restoreGState()
      let inner = outer.insetBy(dx: border, dy: border)
      ctx.saveGState()
      ctx.addPath(CGPath(roundedRect: inner, cornerWidth: corner - border, cornerHeight: corner - border, transform: nil))
      ctx.clip()
      let image = cards.images[i]
      let fill = max(inner.width / CGFloat(image.width), inner.height / CGFloat(image.height))
      let dw = CGFloat(image.width) * fill, dh = CGFloat(image.height) * fill
      ctx.draw(image, in: CGRect(x: inner.midX - dw / 2, y: inner.midY - dh / 2, width: dw, height: dh))
      ctx.restoreGState()
      ctx.restoreGState()
    }
  }

  /// A "cards" scene in carousel layout: cards ride a diagonal (slot centre x 0.22 + 0.19 s,
  /// y 0.20 + 0.17 s of the frame, from the top), advancing one slot per `step` seconds: a slide
  /// over the first 59 % of the step, then a hold. Card i sits at slot (i - k) mod n, so the one
  /// at slot 0 leaves off the top-left and the loop is seamless when the duration is a whole
  /// multiple of n steps. The bottom of the frame fades into the backdrop colour.
  static func drawCarouselScene(ctx: CGContext, t: Double, cards: PreparedCards, size: CGSize) {
    let W = size.width, H = size.height
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    if let gradient = CGGradient(colorsSpace: space, colors: [cards.top, cards.bottom] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: H), end: CGPoint(x: 0, y: 0), options: [])
    }
    let n = cards.images.count
    guard n >= 3, n <= 8, cards.step.isFinite, cards.step > 0.01 else { return }
    let progress = t / cards.step
    let whole = floor(progress)
    let k = whole + ease("inOut", min(1, (progress - whole) / 0.59))
    let count = Double(n)
    var visible: [(index: Int, slot: Double)] = []
    for i in 0..<n {
      var p = (Double(i) - k).truncatingRemainder(dividingBy: count)
      if p < 0 { p += count }
      let slot = p > count - 2.3 ? p - count : p
      if slot >= -2.3 && slot <= 4.6 { visible.append((index: i, slot: slot)) }
    }
    // Bottom-right first, top-left on top.
    visible.sort { (a: (index: Int, slot: Double), b: (index: Int, slot: Double)) -> Bool in a.slot > b.slot }
    let cardW = W * 0.34
    let cardH = min(cardW * 1.7, H * 0.38)
    let corner = W * 0.035
    let angle = CGFloat(cards.rotations.first ?? -8)
    for item in visible {
      let cx = CGFloat(0.22 + 0.19 * item.slot) * W
      let cy = CGFloat(0.20 + 0.17 * item.slot) * H
      let scale = CGFloat(1 - 0.04 * item.slot)
      ctx.saveGState()
      // Fade out over 0.6 slot at both ends of the visible range so no card pops.
      ctx.setAlpha(CGFloat(max(0, min(1, (item.slot + 2.3) / 0.6, (min(4.6, count - 2.3) - item.slot) / 0.6))))
      // CoreGraphics is bottom-up here: flip the centre; a clockwise roll is a negative angle.
      ctx.translateBy(x: cx, y: H - cy)
      ctx.rotate(by: -angle * CGFloat.pi / 180)
      ctx.scaleBy(x: scale, y: scale)
      let rect = CGRect(x: -cardW / 2, y: -cardH / 2, width: cardW, height: cardH)
      let path = CGPath(roundedRect: rect, cornerWidth: corner, cornerHeight: corner, transform: nil)
      ctx.saveGState()
      ctx.setShadow(offset: CGSize(width: 0, height: -cardW * 0.03), blur: cardW * 0.07,
                    color: color("#000000", alpha: 0.35))
      ctx.setFillColor(color("#000000"))
      ctx.addPath(path)
      ctx.fillPath()
      ctx.restoreGState()
      ctx.saveGState()
      ctx.addPath(path)
      ctx.clip()
      let image = cards.images[item.index]
      let fill = max(rect.width / CGFloat(image.width), rect.height / CGFloat(image.height))
      let dw = CGFloat(image.width) * fill, dh = CGFloat(image.height) * fill
      ctx.draw(image, in: CGRect(x: rect.midX - dw / 2, y: rect.midY - dh / 2, width: dw, height: dh))
      ctx.restoreGState()
      ctx.restoreGState()
    }
    // Bottom fade: clear at 0.62 H from the top, solid from 0.92 H down (bottom-up y: 0.38 H to 0.08 H).
    let clear = cards.bottom.copy(alpha: 0) ?? color("#000000", alpha: 0)
    if let fade = CGGradient(colorsSpace: space, colors: [clear, cards.bottom] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(fade, start: CGPoint(x: 0, y: H * 0.38), end: CGPoint(x: 0, y: H * 0.08),
                             options: [.drawsAfterEndLocation])
    }
  }

  /// `image` cover-filled into `rect` (bottom-up space, like the cards scenes), clipped to `rect`.
  static func drawCoverFill(ctx: CGContext, image: CGImage, rect: CGRect) {
    let fill = max(rect.width / CGFloat(max(1, image.width)), rect.height / CGFloat(max(1, image.height)))
    let dw = CGFloat(image.width) * fill, dh = CGFloat(image.height) * fill
    ctx.saveGState()
    ctx.clip(to: rect)
    ctx.draw(image, in: CGRect(x: rect.midX - dw / 2, y: rect.midY - dh / 2, width: dw, height: dh))
    ctx.restoreGState()
  }

  /// A "split" (before/after) scene at its local time: images[0] (before) fills the frame, images[1]
  /// (after) is revealed from the left by a divider that sweeps to the right edge from `dividerAt` over
  /// `dividerDuration` seconds (the wipe maths: inOut ease), with an optional thin white line and handle.
  static func drawSplitScene(ctx: CGContext, t: Double, cards: PreparedCards, size: CGSize) {
    let W = size.width, H = size.height
    let frame = CGRect(origin: .zero, size: size)
    guard cards.images.count == 2, cards.dividerDuration.isFinite, cards.dividerDuration > 0.01 else { return }
    drawCoverFill(ctx: ctx, image: cards.images[0], rect: frame)
    let p = CGFloat(ease("inOut", (t - cards.dividerAt) / cards.dividerDuration))
    let x = W * p * CGFloat(max(0, min(1, cards.dividerTo)))
    if x > 0 {
      // Clip to the revealed strip, fit to the whole frame: the photo stays put while the divider moves.
      ctx.saveGState()
      ctx.clip(to: CGRect(x: 0, y: 0, width: x, height: H))
      drawCoverFill(ctx: ctx, image: cards.images[1], rect: frame)
      ctx.restoreGState()
    }
    if cards.shade > 0.001 {
      ctx.setFillColor(color("#000000", alpha: CGFloat(min(1, cards.shade))))
      ctx.fill(frame)
    }
    if cards.dividerLine && x > W * 0.001 && x < W * 0.999 {
      let line = max(2, W * 0.004)
      ctx.saveGState()
      ctx.setShadow(offset: .zero, blur: W * 0.012, color: color("#000000", alpha: 0.35))
      ctx.setFillColor(color("#FFFFFF", alpha: 0.95))
      ctx.fill(CGRect(x: x - line / 2, y: 0, width: line, height: H))
      let handle = W * 0.045
      ctx.fillEllipse(in: CGRect(x: x - handle / 2, y: H / 2 - handle / 2, width: handle, height: handle))
      ctx.restoreGState()
    }
  }

  /// A "grid" scene at its local time: the backdrop gradient, then 4 to 9 photos in a collage (2 columns
  /// up to 4 photos, else 3; a short last row is centred), `gridGap` apart and from the frame edge,
  /// rounded by `gridCorner`. With `gridStagger` > 0 cell i scales in (0.88 -> 1, fading in over 0.35 s)
  /// `i * gridStagger` seconds after the scene start.
  static func drawGridScene(ctx: CGContext, t: Double, cards: PreparedCards, size: CGSize) {
    let W = size.width, H = size.height
    if let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                                 colors: [cards.top, cards.bottom] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: H), end: CGPoint(x: 0, y: 0), options: [])
    }
    let n = cards.images.count
    guard n >= 4, n <= 9 else { return }
    let cols = n <= 4 ? 2 : 3
    let rows = (n + cols - 1) / cols
    let gap = W * CGFloat(max(0, min(0.08, cards.gridGap)))
    let cellW = (W - gap * CGFloat(cols + 1)) / CGFloat(cols)
    let cellH = (H - gap * CGFloat(rows + 1)) / CGFloat(rows)
    guard cellW > 8, cellH > 8 else { return }
    let radius = min(cellW, cellH) * CGFloat(max(0, min(0.3, cards.gridCorner)))
    for i in 0..<n {
      let row = i / cols, col = i % cols
      let inRow = min(cols, n - row * cols)
      let shift = CGFloat(cols - inRow) * (cellW + gap) / 2
      let left = gap + shift + CGFloat(col) * (cellW + gap)
      let top = gap + CGFloat(row) * (cellH + gap)
      var progress = 1.0
      if cards.gridStagger > 0.001 {
        let appear = (t - Double(i) * cards.gridStagger) / 0.35
        guard appear > 0 else { continue }
        progress = ease("out", appear)
      }
      let rect = CGRect(x: left, y: H - top - cellH, width: cellW, height: cellH)
      ctx.saveGState()
      ctx.setAlpha(CGFloat(min(1, progress * 1.5)))
      let scale = CGFloat(0.88 + 0.12 * progress)
      ctx.translateBy(x: rect.midX, y: rect.midY)
      ctx.scaleBy(x: scale, y: scale)
      let local = CGRect(x: -cellW / 2, y: -cellH / 2, width: cellW, height: cellH)
      ctx.addPath(CGPath(roundedRect: local, cornerWidth: radius, cornerHeight: radius, transform: nil))
      ctx.clip()
      drawCoverFill(ctx: ctx, image: cards.images[i], rect: local)
      ctx.restoreGState()
    }
    if cards.shade > 0.001 {
      ctx.setFillColor(color("#000000", alpha: CGFloat(min(1, cards.shade))))
      ctx.fill(CGRect(origin: .zero, size: size))
    }
  }

  /// Karusel v2: cards ride the diagonal at slots -1.3...2.6 (slot centre x 0.14 + 0.26 s of the frame
  /// width, y 0.18 + 0.20 s of the height, from the top), cards 0.40 W wide, at most 4 visible. One slot
  /// per `step` seconds (a slide over the first 90 %, then a short hold). The slot of card j is j - k with k
  /// growing for the whole scene; card j shows images[j mod n].
  static func drawCarouselV2Scene(ctx: CGContext, t: Double, cards: PreparedCards, size: CGSize) {
    let W = size.width, H = size.height
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    if let gradient = CGGradient(colorsSpace: space, colors: [cards.top, cards.bottom] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: H), end: CGPoint(x: 0, y: 0), options: [])
    }
    let n = cards.images.count
    guard n >= 3, n <= 8, cards.step.isFinite, cards.step > 0.01 else { return }
    let lo = -1.3, hi = 2.6
    let progress = max(0, t) / cards.step
    let whole = floor(progress)
    let k = whole + ease("inOut", min(1, (progress - whole) / 0.9))
    var visible: [(index: Int, slot: Double)] = []
    var j = Int(floor(k + lo))
    while Double(j) - k <= hi {
      let slot = Double(j) - k
      if slot >= lo {
        // The JS card list already keeps neighbours apart at the seam; a lap shift would break that.
        visible.append((index: ((j % n) + n) % n, slot: slot))
      }
      j += 1
    }
    // Bottom-right first, top-left on top.
    visible.sort { (a: (index: Int, slot: Double), b: (index: Int, slot: Double)) -> Bool in a.slot > b.slot }
    let cardW = W * 0.40
    let cardH = min(cardW * 1.5, H * 0.36)
    let corner = W * 0.035
    let angle = CGFloat(cards.rotations.first ?? -8)
    for item in visible {
      let cx = CGFloat(0.14 + 0.26 * item.slot) * W
      let cy = CGFloat(0.18 + 0.20 * item.slot) * H
      let scale = CGFloat(1 - 0.04 * item.slot)
      ctx.saveGState()
      // Fade over 0.4 slot at both ends of the range so no card pops.
      ctx.setAlpha(CGFloat(max(0, min(1, (item.slot - lo) / 0.4, (hi - item.slot) / 0.4))))
      ctx.translateBy(x: cx, y: H - cy)
      ctx.rotate(by: -angle * CGFloat.pi / 180)
      ctx.scaleBy(x: scale, y: scale)
      let rect = CGRect(x: -cardW / 2, y: -cardH / 2, width: cardW, height: cardH)
      let path = CGPath(roundedRect: rect, cornerWidth: corner, cornerHeight: corner, transform: nil)
      ctx.saveGState()
      ctx.setShadow(offset: CGSize(width: 0, height: -cardW * 0.03), blur: cardW * 0.07,
                    color: color("#000000", alpha: 0.35))
      ctx.setFillColor(color("#000000"))
      ctx.addPath(path)
      ctx.fillPath()
      ctx.restoreGState()
      ctx.saveGState()
      ctx.addPath(path)
      ctx.clip()
      let image = cards.images[item.index]
      let fill = max(rect.width / CGFloat(image.width), rect.height / CGFloat(image.height))
      let dw = CGFloat(image.width) * fill, dh = CGFloat(image.height) * fill
      ctx.draw(image, in: CGRect(x: rect.midX - dw / 2, y: rect.midY - dh / 2, width: dw, height: dh))
      ctx.restoreGState()
      ctx.restoreGState()
    }
    let clear = cards.bottom.copy(alpha: 0) ?? color("#000000", alpha: 0)
    if let fade = CGGradient(colorsSpace: space, colors: [clear, cards.bottom] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(fade, start: CGPoint(x: 0, y: H * 0.38), end: CGPoint(x: 0, y: H * 0.08),
                             options: [.drawsAfterEndLocation])
    }
  }

  /// Falling particles over the scenes (top-left space). Every particle is a pure function of the seed,
  /// its index and `t` (parameters come from one SeededRandom pass, positions from closed-form motion),
  /// so a frame looks the same in the preview, the proxy and the final render.
  static func drawParticles(ctx: CGContext, t: Double, spec: ProductParticleSpec, size: CGSize) {
    let W = size.width, H = size.height
    let count = max(0, min(120, spec.count))
    guard count > 0, t.isFinite else { return }
    let speed = spec.speed.isFinite ? max(0.3, min(2, spec.speed)) : 1
    let scale = spec.size.isFinite ? max(0.5, min(2, spec.size)) : 1
    let tau = 2 * Double.pi
    func fract(_ v: Double) -> Double { v - floor(v) }
    let base = color(spec.color)
    let comps = base.components ?? [1, 1, 1, 1]
    // A tone of the main colour: k > 0 mixes toward white, k < 0 darkens.
    func tone(_ k: Double, alpha: CGFloat) -> CGColor {
      guard comps.count >= 3 else { return color(spec.color, alpha: alpha) }
      let m = CGFloat(abs(k))
      func ch(_ c: CGFloat) -> CGFloat { k >= 0 ? c + (1 - c) * m : c * (1 - m) }
      return CGColor(srgbRed: ch(comps[0]), green: ch(comps[1]), blue: ch(comps[2]), alpha: alpha)
    }
    var rng = SeededRandom(seed: spec.seed)
    ctx.saveGState()
    if spec.kind == "sparkle" { ctx.setBlendMode(.plusLighter) }
    for _ in 0..<count {
      let x0 = rng.next(), phase = rng.next(), r1 = rng.next(), r2 = rng.next(), r3 = rng.next()
      switch spec.kind {
      case "confetti":
        let fall = (0.14 + 0.14 * r1) * speed
        let y = CGFloat((fract(phase + t * fall) * 1.12 - 0.06)) * H
        let x = CGFloat(x0 + sin(t * (1 + 1.5 * r2) + phase * tau) * 0.04) * W
        let angle = t * (2 + 4 * r3) + phase * tau
        let flip = CGFloat(max(0.12, abs(cos(t * (3 + 3 * r2) + phase * 9))))
        let w = W * CGFloat((0.012 + 0.010 * r3) * Double(scale))
        let h = w * 0.55 * flip
        ctx.saveGState()
        ctx.translateBy(x: x, y: y)
        ctx.rotate(by: CGFloat(angle))
        ctx.setFillColor(tone(-0.25 + 0.7 * r3, alpha: CGFloat(0.75 + 0.25 * r2)))
        ctx.fill(CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
        ctx.restoreGState()
      case "sparkle":
        let y = CGFloat(fract(x0 * 0.37 + phase + t * 0.02 * speed) * 1.1 - 0.05) * H
        let x = CGFloat(x0 + sin(t * 0.4 + phase * tau) * 0.01) * W
        let a = max(0, sin((t * (0.5 + r2) + phase) * tau))
        guard a > 0.02 else { continue }
        let r = W * CGFloat((0.008 + 0.012 * r3) * Double(scale) * (0.6 + 0.4 * a))
        ctx.setFillColor(color(spec.color, alpha: CGFloat(a)))
        ctx.fillEllipse(in: CGRect(x: x - r, y: y - r * 0.12, width: r * 2, height: r * 0.24))
        ctx.fillEllipse(in: CGRect(x: x - r * 0.12, y: y - r, width: r * 0.24, height: r * 2))
        ctx.fillEllipse(in: CGRect(x: x - r * 0.25, y: y - r * 0.25, width: r * 0.5, height: r * 0.5))
      default:  // snow
        let fall = (0.09 + 0.10 * r1) * speed
        let y = CGFloat(fract(phase + t * fall) * 1.1 - 0.05) * H
        let x = CGFloat(x0 + sin(t * (0.5 + r2) + phase * tau) * 0.025) * W
        let r = W * CGFloat((0.003 + 0.006 * r3) * Double(scale))
        let a = 0.45 + 0.5 * r2
        ctx.setFillColor(color(spec.color, alpha: CGFloat(a * 0.25)))
        ctx.fillEllipse(in: CGRect(x: x - r * 2, y: y - r * 2, width: r * 4, height: r * 4))
        ctx.setFillColor(color(spec.color, alpha: CGFloat(a)))
        ctx.fillEllipse(in: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2))
      }
    }
    ctx.restoreGState()
  }

  /// A procedural film burn over the frame: warm radial glows (screen blend) drifting
  /// across while the leak fades in and out (sine) between its start and end.
  static func drawLightLeak(ctx: CGContext, t: Double, leak: LightLeakSpec, size: CGSize) {
    guard leak.start.isFinite, leak.end.isFinite, leak.strength.isFinite, leak.end > leak.start,
          t >= leak.start, t <= leak.end else { return }
    let W = size.width, H = size.height
    let u = (t - leak.start) / (leak.end - leak.start)
    let level = CGFloat(max(0, min(1, leak.strength)) * sin(Double.pi * u))
    guard level > 0.002 else { return }
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let f = CGFloat(u)
    // Centre x and y (fractions from the top), radius in widths, rgb, alpha at the core.
    var blobs: [[CGFloat]] = [
      [0.10 + 0.70 * f, 0.22 + 0.10 * sin(f * 3), 0.95, 1.0, 0.58, 0.16, 0.60],
      [0.18 + 0.50 * f, 0.30 + 0.06 * sin(f * 3), 0.45, 1.0, 0.82, 0.45, 0.55],
      [0.95 - 0.55 * f, 0.85 - 0.12 * f, 0.70, 1.0, 0.36, 0.14, 0.35],
    ]
    // A tint replaces the three blob colours (tint, tint toward white, tint x 0.7) and adds a wash.
    var tint: [CGFloat]? = nil
    if !leak.color.isEmpty,
       let converted = color(leak.color).converted(to: space, intent: .defaultIntent, options: nil),
       let parts = converted.components, parts.count >= 3 {
      tint = [parts[0], parts[1], parts[2]]
    }
    if let tint {
      let rgbs: [[CGFloat]] = [
        tint,
        tint.map { (v: CGFloat) -> CGFloat in v + (1 - v) * 0.5 },
        tint.map { (v: CGFloat) -> CGFloat in v * 0.7 },
      ]
      for i in 0..<3 {
        blobs[i][3] = rgbs[i][0]
        blobs[i][4] = rgbs[i][1]
        blobs[i][5] = rgbs[i][2]
      }
    }
    ctx.saveGState()
    ctx.setBlendMode(.screen)
    if let tint {
      ctx.setFillColor(CGColor(srgbRed: tint[0], green: tint[1], blue: tint[2], alpha: 0.45 * level))
      ctx.fill(CGRect(origin: .zero, size: size))
    }
    for blob in blobs {
      let core = CGColor(srgbRed: blob[3], green: blob[4], blue: blob[5], alpha: blob[6] * level)
      let edge = CGColor(srgbRed: blob[3], green: blob[4], blue: blob[5], alpha: 0)
      guard let gradient = CGGradient(colorsSpace: space, colors: [core, edge] as CFArray, locations: [0, 1]) else { continue }
      let centre = CGPoint(x: blob[0] * W, y: H - blob[1] * H)
      ctx.drawRadialGradient(gradient, startCenter: centre, startRadius: 0, endCenter: centre,
                             endRadius: blob[2] * W, options: [])
    }
    ctx.restoreGState()
  }

  /// `body` applied to `image` in sRGB gamma (Core Image works in linear light); unchanged if a filter is missing.
  static func inGamma(_ image: CIImage, _ body: (CIImage) -> CIImage) -> CIImage {
    guard let toGamma = CIFilter(name: "CILinearToSRGBToneCurve", parameters: [kCIInputImageKey: image])?.outputImage
    else { return image }
    let edited = body(toGamma)
    return CIFilter(name: "CISRGBToneCurveToLinear", parameters: [kCIInputImageKey: edited])?.outputImage ?? image
  }

  /// Colour grade of the composed frame (Core Image, linear light): saturation
  /// and contrast (CIColorControls), then warmth (red up, blue down) and fade
  /// (mix toward a warm grey; negative stretches the blacks down) in one CIColorMatrix.
  static func applyGrade(ctx: CGContext, size: CGSize, grade: PreparedGrade) {
    guard let frameImage = ctx.makeImage() else { return }
    var image = CIImage(cgImage: frameImage)
    let extent = image.extent
    if abs(grade.saturation) > 0.001 || abs(grade.contrast) > 0.001 {
      let saturation: Double = 1 + grade.saturation
      let contrast: Double = 1 + grade.contrast * 0.5
      if let controlled = CIFilter(name: "CIColorControls", parameters: [
           kCIInputImageKey: image,
           "inputSaturation": saturation,
           "inputContrast": contrast,
         ])?.outputImage {
        image = controlled
      }
    }
    if grade.blackPoint > 0.001 {
      // Moderate gamma-space curve: blacks to b, shadows eased up, highlights untouched (no milky blacks).
      let b = CGFloat(grade.blackPoint * 0.12)
      image = inGamma(image) { (g: CIImage) -> CIImage in
        CIFilter(name: "CIToneCurve", parameters: [
          kCIInputImageKey: g,
          "inputPoint0": CIVector(x: 0, y: b),
          "inputPoint1": CIVector(x: 0.25, y: 0.25 + 0.5 * b),
          "inputPoint2": CIVector(x: 0.5, y: 0.5 + 0.15 * b),
          "inputPoint3": CIVector(x: 0.75, y: 0.75),
          "inputPoint4": CIVector(x: 1, y: 1),
        ])?.outputImage ?? g
      }
    }
    let warm: Double = grade.warmth * 0.1
    let lift: Double = max(0, grade.fade) * 0.25
    let crush: Double = max(0, -grade.fade) * 0.15
    if abs(warm) > 0.0005 || lift > 0.0005 || crush > 0.0005 {
      let keep: Double = (1 - lift) * (1 + crush)
      let r = CGFloat((1 + warm) * keep)
      let g = CGFloat((1 + warm * 0.25) * keep)
      let b = CGFloat((1 - warm) * keep)
      // Warm grey in linear light (about sRGB 0.33, 0.30, 0.26).
      let biasR = CGFloat(lift * 0.09 - crush)
      let biasG = CGFloat(lift * 0.072 - crush)
      let biasB = CGFloat(lift * 0.055 - crush)
      if let matrixed = CIFilter(name: "CIColorMatrix", parameters: [
           kCIInputImageKey: image,
           "inputRVector": CIVector(x: r, y: 0, z: 0, w: 0),
           "inputGVector": CIVector(x: 0, y: g, z: 0, w: 0),
           "inputBVector": CIVector(x: 0, y: 0, z: b, w: 0),
           "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
           "inputBiasVector": CIVector(x: biasR, y: biasG, z: biasB, w: 0),
         ])?.outputImage {
        image = matrixed
      }
    }
    guard let graded = ciContext.createCGImage(image.cropped(to: extent), from: extent) else { return }
    // The frame is opaque, so the graded copy replaces it; drawn at the base (bottom-up) transform.
    ctx.draw(graded, in: CGRect(origin: .zero, size: size))
  }

  /// Scene `index` at its own local time `t`, without the global texts.
  static func drawScene(ctx: CGContext, index: Int, t: Double, video: PreparedScenes) {
    let scene = video.scenes[index]
    if let cards = video.cards[index] {
      if cards.kind == "split" {
        drawSplitScene(ctx: ctx, t: t, cards: cards, size: video.size)
      } else if cards.kind == "grid" {
        drawGridScene(ctx: ctx, t: t, cards: cards, size: video.size)
      } else if cards.carousel && cards.carouselV2 {
        drawCarouselV2Scene(ctx: ctx, t: t, cards: cards, size: video.size)
      } else if cards.carousel {
        drawCarouselScene(ctx: ctx, t: t, cards: cards, size: video.size)
      } else {
        drawCardsScene(ctx: ctx, t: t, cards: cards, size: video.size)
      }
    } else if let photo = video.photos[index] {
      if let shot = video.shots3d[index] {
        drawShot3D(ctx: ctx, t: t, entry: shot, shade: scene.shade, size: video.size)
      } else if let masks = video.depthMasks[index] {
        drawDepthScene(ctx: ctx, t: t, image: photo, masks: masks, keys: scene.keys, shade: scene.shade, size: video.size)
      } else {
        let keys = video.photoKeys[index] ?? scene.keys
        drawPhotoScene(ctx: ctx, t: t, image: photo, keys: keys, shade: scene.shade, size: video.size)
      }
    } else if let prepared = video.prepared[index], let cutoutSpec = video.specs[index] {
      drawFrame(ctx: ctx, t: t, spec: cutoutSpec, scene: prepared)
    }
  }

  /// The active scene (the last one started by `t`) and, during its entrance,
  /// the previous scene combined with it; then the global vignette, texts and
  /// watermark on top.
  static func drawScenesFrame(ctx: CGContext, t: Double, spec: ProductVideoSpec, video: PreparedScenes, frameStep: Double? = nil) {
    let size = video.size
    let W = size.width, H = size.height
    let frame = CGRect(origin: .zero, size: size)
    var index = 0
    for (i, scene) in video.scenes.enumerated() where scene.start <= t + 1e-6 { index = i }
    let current = video.scenes[index]
    let local = max(0, t - current.start)
    let kind = current.transition.kind
    let span = current.transition.duration
    let animated = kind == "push" || kind == "wipe" || kind == "zoom" || kind == "blur" || kind == "whip" || kind == "fade"
    let entering = index > 0 && animated && span.isFinite && span > 0.0001 && local < span
    if entering {
      let previousLocal = max(0, t - video.scenes[index - 1].start)
      let e = CGFloat(ease("inOut", local / span))
      // CoreGraphics is bottom-up here: +y moves a layer up on screen.
      if kind == "push" {
        // The previous scene slides up and out, the new one comes in from below.
        ctx.saveGState()
        ctx.translateBy(x: 0, y: e * H)
        ctx.clip(to: frame)
        drawScene(ctx: ctx, index: index - 1, t: previousLocal, video: video)
        ctx.restoreGState()
        ctx.saveGState()
        ctx.translateBy(x: 0, y: (e - 1) * H)
        ctx.clip(to: frame)
        drawScene(ctx: ctx, index: index, t: local, video: video)
        ctx.restoreGState()
      } else if kind == "wipe" {
        // The new scene is revealed from left to right.
        drawScene(ctx: ctx, index: index - 1, t: previousLocal, video: video)
        ctx.saveGState()
        ctx.clip(to: CGRect(x: 0, y: 0, width: W * e, height: H))
        drawScene(ctx: ctx, index: index, t: local, video: video)
        ctx.restoreGState()
      } else if kind == "whip" {
        // whip: both scenes travel along the direction (the new one enters from the far side)
        // with motion blur along it, radius 0 -> peak -> 0 (linear progress, sine) over the span.
        let direction = current.transition.direction
        let vertical = direction == "up" || direction == "down"
        let dx: CGFloat = vertical ? 0 : (direction == "right" ? 1 : -1)
        let dy: CGFloat = direction == "up" ? 1 : (direction == "down" ? -1 : 0)
        let angle: Double = vertical ? Double.pi / 2 : 0
        let radius = 70 * CGFloat(sin(Double.pi * min(1, max(0, local / span)))) * W / 1080
        let layers: [(index: Int, time: Double, ox: CGFloat, oy: CGFloat)] = [
          (index - 1, previousLocal, dx * e * W, dy * e * H),
          (index, local, dx * (e - 1) * W, dy * (e - 1) * H),
        ]
        for layer in layers {
          ctx.saveGState()
          ctx.clip(to: frame)
          if let image = blurredScene(ctx: ctx, index: layer.index, t: layer.time, radius: radius, video: video, motionAngle: angle) {
            ctx.draw(image, in: CGRect(x: layer.ox, y: layer.oy, width: W, height: H))
          } else {
            ctx.translateBy(x: layer.ox, y: layer.oy)
            drawScene(ctx: ctx, index: layer.index, t: layer.time, video: video)
          }
          ctx.restoreGState()
        }
      } else if kind == "blur" {
        // blur: the new scene sharp underneath; the previous one grows 1 -> 1.12,
        // blurs (radius 0 -> 24 px at 1080 wide) and fades out with 3 ghost copies.
        drawScene(ctx: ctx, index: index, t: local, video: video)
        let radius = 24 * e * W / 1080
        if let previous = blurredScene(ctx: ctx, index: index - 1, t: previousLocal, radius: radius, video: video) {
          let grow = 1 + 0.12 * e
          let ghostSteps: [CGFloat] = [0, 0.07, 0.14, 0.22]
          let ghostAlphas: [CGFloat] = [1, 0.5, 0.32, 0.2]
          ctx.saveGState()
          ctx.setAlpha(1 - e)
          ctx.beginTransparencyLayer(auxiliaryInfo: nil)
          for g in 0..<ghostSteps.count {
            let scale = grow * (1 + ghostSteps[g] * e)
            let w = W * scale
            let h = H * scale
            ctx.saveGState()
            ctx.setAlpha(ghostAlphas[g])
            // The off-screen image is upright in this bottom-up context; centred, so no flip needed.
            ctx.draw(previous, in: CGRect(x: (W - w) / 2, y: (H - h) / 2, width: w, height: h))
            ctx.restoreGState()
          }
          ctx.endTransparencyLayer()
          ctx.restoreGState()
        }
      } else if kind == "fade" {
        // LOOK V2 "fade": a plain cross-dissolve, the new scene over the previous one.
        drawScene(ctx: ctx, index: index - 1, t: previousLocal, video: video)
        ctx.saveGState()
        ctx.setAlpha(e)
        ctx.beginTransparencyLayer(auxiliaryInfo: nil)
        drawScene(ctx: ctx, index: index, t: local, video: video)
        ctx.endTransparencyLayer()
        ctx.restoreGState()
      } else {
        // zoom: the previous scene grows 1 -> 1.15 and fades out over the new one.
        drawScene(ctx: ctx, index: index, t: local, video: video)
        ctx.saveGState()
        ctx.setAlpha(1 - e)
        ctx.beginTransparencyLayer(auxiliaryInfo: nil)
        let grow = 1 + 0.15 * e
        ctx.translateBy(x: W / 2, y: H / 2)
        ctx.scaleBy(x: grow, y: grow)
        ctx.translateBy(x: -W / 2, y: -H / 2)
        drawScene(ctx: ctx, index: index - 1, t: previousLocal, video: video)
        ctx.endTransparencyLayer()
        ctx.restoreGState()
      }
    } else {
      drawScene(ctx: ctx, index: index, t: local, video: video)
    }
    // Cover: the behind texts, then the subject on top of them (bottom-up space here, so flip like
    // the global layer). A missing mask or a transition frame draws the title in front, never hidden.
    var behindInFront = false
    if video.texts.contains(where: { $0.spec.behind }) {
      if !entering, let mask = video.subjectMasks[index], let photo = video.photos[index] {
        ctx.saveGState()
        ctx.translateBy(x: 0, y: H)
        ctx.scaleBy(x: 1, y: -1)
        drawTexts(video.texts.filter { $0.spec.behind }, t: t, total: spec.duration, size: size, ctx: ctx, frameStep: frameStep)
        ctx.restoreGState()
        drawPhotoForeground(ctx: ctx, t: local, image: photo, mask: mask,
                            keys: video.photoKeys[index] ?? current.keys, shade: current.shade, size: size)
      } else {
        behindInFront = true
      }
    }
    // The grade, leaks and flash now also cover the title and the subject: the film look is one piece.
    if let grade = video.grade {
      applyGrade(ctx: ctx, size: size, grade: grade)
    }
    for leak in spec.leaks {
      drawLightLeak(ctx: ctx, t: t, leak: leak, size: size)
    }
    // flash: white at 0.9 over the first 1/30 s of the scene (one frame at 30 fps, two at 60).
    // Proxy below 30 fps: the window is one proxy frame long, so no flash falls between two frames.
    if kind == "flash" && index > 0 && local < max(1.0 / 30, frameStep ?? 0) - 1e-6 {
      ctx.setFillColor(color("#FFFFFF", alpha: 0.9))
      ctx.fill(frame)
    }

    // Global layer, as at the end of drawFrame (top-left origin).
    ctx.saveGState()
    ctx.translateBy(x: 0, y: H)
    ctx.scaleBy(x: 1, y: -1)
    if let vignette = video.vignette {
      ctx.saveGState()
      ctx.translateBy(x: W / 2, y: H / 2)
      ctx.scaleBy(x: 1, y: H / W)
      ctx.drawRadialGradient(vignette, startCenter: .zero, startRadius: W * 0.36, endCenter: .zero,
                             endRadius: W * 0.72, options: [.drawsAfterEndLocation])
      ctx.restoreGState()
    }
    // Particles: over the scenes and the vignette, under the insets and texts (top-left space).
    if let particles = video.particles {
      drawParticles(ctx: ctx, t: t, spec: particles, size: size)
    }
    // Inset cards: above the grade, leaks, flash and vignette, under the texts (top-left space).
    for inset in video.insets where t >= inset.spec.start && t <= inset.spec.end {
      let w = CGFloat(inset.spec.width) * W
      let h = w * CGFloat(inset.image.height) / CGFloat(max(1, inset.image.width))
      let shadow = CGFloat(max(0, min(1, inset.spec.shadow)))
      let radius = min(w, h) * CGFloat(max(0, min(0.5, inset.spec.corner)))
      ctx.saveGState()
      ctx.translateBy(x: CGFloat(inset.spec.x) * W, y: CGFloat(inset.spec.y) * H)
      ctx.rotate(by: CGFloat(inset.spec.rotation) * CGFloat.pi / 180)
      let rect = CGRect(x: -w / 2, y: -h / 2, width: w, height: h)
      let path = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
      ctx.saveGState()
      // Shadow offsets are in base space (bottom-up): negative height = down on screen.
      ctx.setShadow(offset: CGSize(width: 0, height: -0.02 * w), blur: 0.08 * w,
                    color: color("#000000", alpha: 0.45 * shadow))
      ctx.setFillColor(color("#000000"))
      ctx.addPath(path)
      ctx.fillPath()
      ctx.restoreGState()
      ctx.addPath(path)
      ctx.clip()
      draw(inset.image, in: rect, ctx: ctx)
      ctx.restoreGState()
    }
    // LOOK V2 "shapes": flat shapes over the scene and the insets, under the texts (top-left space).
    for shape in spec.shapes where t >= shape.start && t <= shape.end {
      drawShape(shape, t: t, size: size, ctx: ctx)
    }
    // Lockup treatment: measured once over the union of the lockup boxes (before any text is drawn over
    // them), then kept for the whole video, so it cannot flicker and the lockup reads as one piece.
    typealias Look = (alpha: CGFloat, dx: CGFloat, dy: CGFloat, scale: CGFloat)
    var boxes: [CGRect?] = []
    var looks: [Look?] = []
    for text in video.texts {
      guard let look = textAppearance(text, t: t, total: spec.duration, frameStep: frameStep), look.alpha > 0.005 else {
        boxes.append(nil); looks.append(nil); continue
      }
      let sw = text.size.width * look.scale, sh = text.size.height * look.scale
      let centerX = CGFloat(text.spec.x) * W + look.dx * W
      let centerY = CGFloat(text.spec.y) * H + look.dy * H
      boxes.append(CGRect(x: centerX - sw / 2, y: centerY - sh / 2, width: sw, height: sh))
      looks.append(look)
    }
    var treatments = video.lockupLatch.treatments
    if treatments == nil {
      var union: CGRect? = nil
      var settled = false
      for (i, text) in video.texts.enumerated() where text.spec.lockup && !text.spec.behind && text.spec.fill.isEmpty {
        guard let box = boxes[i], let look = looks[i] else { continue }
        union = union.map { $0.union(box) } ?? box
        if look.alpha >= 0.95 { settled = true }
      }
      if let union, let backdrop = backdropLuminance(ctx: ctx, rect: union) {
        var decided: [Int: LockupTreatment] = [:]
        for (i, text) in video.texts.enumerated() where text.spec.lockup && !text.spec.behind && text.spec.fill.isEmpty {
          decided[i] = lockupTreatment(text: text, backdrop: backdrop)
        }
        treatments = decided
        if settled { video.lockupLatch.treatments = decided }
      }
    }
    // A behind text never gets a lockup scrim (it would be drawn over the subject).
    for (i, text) in video.texts.enumerated() where !text.spec.behind {
      guard let box = boxes[i], let look = looks[i] else { continue }
      switch treatments?[i] {
      case .darkScrim?: drawLockupScrim(ctx: ctx, rect: box, darkInk: false, alpha: look.alpha)
      case .lightScrim?: drawLockupScrim(ctx: ctx, rect: box, darkInk: true, alpha: look.alpha)
      default: break
      }
    }
    // Front texts; `behind` texts were drawn under the subject unless there was no mask.
    for (i, text) in video.texts.enumerated() where !text.spec.behind || behindInFront {
      guard let box = boxes[i], let look = looks[i] else { continue }
      var image = text.image
      if treatments?[i] == .dark, let alt = text.alt { image = alt }
      if text.spec.rotation != 0 {
        drawPlaced(image, center: CGPoint(x: box.midX, y: box.midY), size: box.size,
                   degrees: text.spec.rotation, alpha: look.alpha, ctx: ctx)
      } else {
        draw(image, in: box, ctx: ctx, alpha: look.alpha)
      }
      if text.strikeWidth > 0 {
        drawStrikeBar(text, center: CGPoint(x: box.midX, y: box.midY), alpha: look.alpha, scale: look.scale, t: t, ctx: ctx)
      }
    }
    // Film grain over everything except the watermark (the cover's print look).
    if let grain = video.grain {
      drawGrain(grain, alpha: video.grainAlpha, t: t, size: size, ctx: ctx)
    }
    // Logo: above the texts and the grain, under the watermark; PNG alpha is kept (no fill behind it).
    if let logo = video.logo {
      let margin = W * 0.045
      // Keep clear of the feed bands (Reels header at the top, side gutters).
      let edgeX = max(margin, W * 0.06), edgeY = max(margin, H * 0.08)
      var w = CGFloat(logo.spec.size) * W
      var h = w * CGFloat(logo.image.height) / CGFloat(max(1, logo.image.width))
      if h > H * 0.25 {
        w *= H * 0.25 / h
        h = H * 0.25
      }
      let left = logo.spec.corner == "tl" || logo.spec.corner == "bl"
      let top = logo.spec.corner == "tl" || logo.spec.corner == "tr"
      // Same bottom offset as the watermark; a bottom-right logo sits above it.
      let lift = (!top && !left && video.watermark != nil) ? (video.watermark?.size.height ?? 0) + margin * 0.5 : 0
      draw(logo.image,
           in: CGRect(x: left ? edgeX : W - edgeX - w,
                      y: top ? edgeY : H - margin * 2.4 - lift - h,
                      width: w, height: h),
           ctx: ctx, alpha: CGFloat(max(0, min(1, logo.spec.opacity))))
    }
    ctx.restoreGState()
    // LOOK V2 "shake": the finished frame (everything but the watermark) drawn again, moved vertically
    // and grown about the centre by what the move uncovers, so no empty strip shows at an edge.
    // Base space here (bottom-up): a positive jolt moves the picture down on screen.
    let jolt: CGFloat = CGFloat(shakeOffset(spec.shakes, t: t)) * W
    if abs(jolt) > 0.01, let snapshot = ctx.makeImage() {
      let grow: CGFloat = 1 + 2 * abs(jolt) / H + 0.004
      ctx.saveGState()
      ctx.interpolationQuality = .high
      ctx.draw(snapshot, in: CGRect(x: (W - W * grow) / 2, y: (H - H * grow) / 2 - jolt, width: W * grow, height: H * grow))
      ctx.restoreGState()
    }
    if let watermark = video.watermark {
      let margin = W * 0.045
      // Top-left space, as in the global layer above.
      ctx.saveGState()
      ctx.translateBy(x: 0, y: H)
      ctx.scaleBy(x: 1, y: -1)
      draw(watermark.image,
           in: CGRect(x: W - margin - watermark.size.width, y: H - margin * 2.4 - watermark.size.height,
                      width: watermark.size.width, height: watermark.size.height),
           ctx: ctx, alpha: 0.75)
      ctx.restoreGState()
    }
  }

  /// `image` scaled down so its height is `height` (never up).
  static func downscaled(_ image: CGImage, height: CGFloat) -> CGImage? {
    let scale = max(16, height) / CGFloat(max(1, image.height))
    guard scale < 1 else { return image }
    let size = CGSize(width: max(1, (CGFloat(image.width) * scale).rounded()),
                      height: max(1, (CGFloat(image.height) * scale).rounded()))
    guard let ctx = makeContext(size) else { return nil }
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(origin: .zero, size: size))
    return ctx.makeImage()
  }

  // MARK: Encoding

  static func prepare(_ spec: ProductVideoSpec, size: CGSize) throws -> PreparedScene {
    try validate(spec)
    let productURL = try fileURL(spec.product)
    guard let productUI = UIImage(contentsOfFile: productURL.path), let whole = productUI.cgImage else {
      throw ProductFailure.coded("product-unreadable", "The product image could not be read.")
    }
    // LOOK V2 "productCrop": the product is the cropped region (clamped to the image); the cache keys carry the crop.
    var original = whole
    var cacheKey = productURL.path
    if let crop = spec.productCrop {
      let x0 = max(0, min(1, crop[0])), y0 = max(0, min(1, crop[1]))
      let x1 = max(x0, min(1, crop[0] + crop[2])), y1 = max(y0, min(1, crop[1] + crop[3]))
      let rect = CGRect(x: (x0 * CGFloat(whole.width)).rounded(), y: (y0 * CGFloat(whole.height)).rounded(),
                        width: ((x1 - x0) * CGFloat(whole.width)).rounded(), height: ((y1 - y0) * CGFloat(whole.height)).rounded())
      if rect.width >= 2, rect.height >= 2, let part = whole.cropping(to: rect) {
        original = part
        cacheKey += "|crop\(crop)"
      }
    }
    let finish = ProductFinish(spec.look)
    let cinematic = spec.cinematic.map {
      KareviaDarkReveal(beam: $0.beam, rearFog: $0.rearFog, frontFog: $0.frontFog, dust: $0.dust)
    }
    if cinematic != nil {
      // Identity lock needs actual separation from the plate. A flat photo or
      // an empty mask cannot yield a valid cinematic composition.
      guard let sample = ProductImages.pixels(original, size: CGSize(width: 64, height: 64)) else {
        throw ProductFailure.unavailable
      }
      var clear = 0, solid = 0
      for index in stride(from: 3, to: sample.data.count, by: 4) {
        if sample.data[index] <= 16 { clear += 1 }
        if sample.data[index] >= 230 { solid += 1 }
      }
      guard clear >= 16, solid >= 32 else {
        throw ProductFailure.coded("product-no-subject", "Dark Reveal needs a product separated from its background.")
      }
    }
    let W = size.width, H = size.height

    // One fit factor for the whole animation: wide products are scaled so
    // their largest key fits 90% of the frame width; camera close-ups may
    // still go past the edges.
    let aspect = CGFloat(original.width) / CGFloat(max(1, original.height))
    let maxScale = CGFloat(spec.keys.map { $0.scale }.max() ?? 0.5)
    let fitWide: CGFloat = min(1, W * 0.9 / max(1, maxScale * H * aspect))
    // LOOK V2 "fade": a bleed scene may run past the frame's sides, up to 1.5 frame pixels per source pixel.
    let fitBleed: CGFloat = min(1, 1.5 * CGFloat(original.height) / max(1, maxScale * H))
    let fit: CGFloat = spec.bleed ? fitBleed : fitWide
    // No more pixels than the largest close-up needs (previews prepare much faster).
    let maxZoom = CGFloat(max(spec.camera.zoomFrom, spec.camera.zoomTo)) * CGFloat(spec.shots.map { $0.zoom }.max() ?? 1)
    let needed = maxScale * H * fit * max(1, maxZoom) * 1.15
    let working = needed < CGFloat(original.height) * 0.8 ? (downscaled(original, height: needed) ?? original) : original

    // The product at rest (last key), in frame pixels, top-left origin.
    let rest = spec.keys[spec.keys.count - 1]
    let restH = CGFloat(rest.scale) * H * fit, restW = restH * aspect
    let restRect = CGRect(x: CGFloat(rest.x) * W - restW / 2, y: CGFloat(rest.y) * H - restH / 2, width: restW, height: restH)

    let backgroundScale = 1 + 0.06 * CGFloat(finish.parallax)
    let bgSize = CGSize(width: (W * backgroundScale).rounded(), height: (H * backgroundScale).rounded())
    let offset = CGPoint(x: (bgSize.width - W) / 2, y: (bgSize.height - H) / 2)
    let background = try backgroundImage(
      spec.background, size: bgSize, finish: finish,
      sharpY: (restRect.maxY + offset.y) / bgSize.height)
    // Outline cleanup first (cached), then colour match: same path for preview and final.
    let product: CGImage
    if cinematic != nil {
      product = working
    } else {
      let refined = ProductComposite.refineEdges(working, strength: finish.edge, key: cacheKey) ?? working
      product = ProductComposite.harmonize(
        refined, background: background, rest: restRect.offsetBy(dx: offset.x, dy: offset.y),
        strength: finish.harmonize) ?? refined
    }

    var sparkles: [Sparkle] = []
    // Sparkles read as dust on photographic scenes, so they only go on gradients.
    if let s = spec.sparkles, s.count > 0, spec.background.image.isEmpty {
      var random = SeededRandom(seed: s.seed)
      for _ in 0..<s.count {
        let angle = random.next() * 2 * Double.pi
        let radius = 0.45 + random.next() * 0.35
        sparkles.append(Sparkle(
          dx: cos(angle) * radius, dy: sin(angle) * radius * 0.8,
          size: 0.008 + random.next() * 0.016,
          phase: random.next(), period: 1.2 + random.next() * 1.8))
      }
    }
    var vignette: CGGradient?
    if finish.vignette > 0.01 {
      vignette = CGGradient(
        colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
        colors: [color("#000000", alpha: 0), color("#000000", alpha: CGFloat(finish.vignette) * 0.45)] as CFArray,
        locations: [0, 1])
    }
    return PreparedScene(
      size: size,
      background: background,
      backgroundScale: bgSize.width / W,
      product: product,
      fit: fit,
      shadow: spec.shadow ? ProductComposite.shadowSprite(product) : nil,
      reflection: spec.reflection ? reflectionImage(product, strength: finish.reflectionStrength) : nil,
      sparkles: sparkles,
      texts: spec.texts.compactMap { textImage($0, frame: size) },
      watermark: spec.watermark ? watermarkImage(frame: size) : nil,
      depth: cinematic == nil && spec.relief > 0.01 ? ProductDepth.field(for: original, key: cacheKey) : nil,
      finish: finish,
      vignette: vignette,
      cinematic: cinematic)
  }

  // MARK: Multi-scene preparation

  /// The single-product path when `scenes` is empty (exactly `prepare`), else the scenes.
  static func prepareVideo(_ spec: ProductVideoSpec, size: CGSize) throws -> PreparedVideo {
    if spec.scenes.isEmpty {
      let scene = try prepare(spec, size: size)
      return .single(scene)
    }
    let scenes = try prepareScenes(spec, size: size)
    return .scenes(scenes)
  }

  /// The single-product spec one cut-out scene is prepared and drawn with: its
  /// image, keys, shots and background; no texts or watermark (drawn once over
  /// all scenes). A new record, because copies of a record share their fields.
  static func sceneSpec(_ spec: ProductVideoSpec, scene: ProductSceneSpec, sweeps: [ProductSweepSpec]) -> ProductVideoSpec {
    var out = ProductVideoSpec()
    out.product = scene.image
    out.quality = spec.quality
    out.duration = spec.duration
    out.fps = spec.fps
    out.bitrate = spec.bitrate
    out.background = scene.background ?? spec.background
    out.camera = spec.camera
    out.keys = scene.keys.isEmpty ? spec.keys : scene.keys
    out.shadow = spec.shadow
    out.reflection = spec.reflection
    out.sweeps = sweeps
    out.sparkles = spec.sparkles
    out.texts = []
    out.watermark = false
    out.music = nil
    out.relief = spec.relief
    out.ratio = spec.ratio
    out.shadowStyle = spec.shadowStyle
    out.shots = scene.shots
    out.look = spec.look
    out.bleed = scene.bleed
    out.productCrop = scene.productCrop
    return out
  }

  /// Everything `prepare` reads from a cut-out scene spec that differs between
  /// scenes: scenes with the same key share one prepared scene.
  static func cutoutKey(_ s: ProductVideoSpec) -> String {
    let bg = s.background
    var parts: [String] = [s.product, bg.top, bg.bottom, bg.glow, bg.floor ? "floor" : "flat", bg.image]
    parts.append("\(bg.imageX),\(bg.imageWidth),\(bg.imageY),\(bg.imageHeight),\(bg.shade),\(bg.split)")
    for key in s.keys { parts.append("\(key.x),\(key.y),\(key.scale)") }
    for shot in s.shots { parts.append("\(shot.zoom)") }
    // LOOK V2: two scenes that differ only in the panel or the bleed must not share a prepared product.
    parts.append("\(bg.panel),\(s.bleed),\(s.productCrop.map { "\($0)" } ?? "")")
    return parts.joined(separator: "|")
  }

  /// Prepares every scene once: each photo decoded at frame size, each cut-out
  /// through `prepare`, shared between scenes with the same image; the
  /// caches live only for this call, the result holds what the frames need.
  static func prepareScenes(_ spec: ProductVideoSpec, size: CGSize) throws -> PreparedScenes {
    try validate(spec)
    let scenes = spec.scenes
    let distinctImages = Set(
      scenes.flatMap { (s: ProductSceneSpec) -> [String] in
        var all: [String] = [s.image] + s.images
        if let shot = s.shot3d { all.append(shot.cutout) }
        return all
      } + spec.insets.map { (i: InsetCardSpec) -> String in i.uri }
    ).count
    guard scenes.count <= 16, distinctImages <= 16, spec.insets.count <= 4 else {
      throw ProductFailure.invalid("The template has too many elements.")
    }
    for inset in spec.insets {
      let fields: [Double] = [inset.start, inset.end, inset.x, inset.y, inset.width, inset.rotation, inset.corner, inset.shadow]
      guard !inset.uri.isEmpty, fields.allSatisfy({ (v: Double) -> Bool in v.isFinite }),
            inset.start >= 0, inset.end > inset.start, inset.end <= spec.duration,
            inset.x >= 0, inset.x <= 1, inset.y >= 0, inset.y <= 1,
            inset.width >= 0.05, inset.width <= 0.6, abs(inset.rotation) <= 12,
            inset.corner >= 0, inset.corner <= 0.5, inset.shadow >= 0, inset.shadow <= 1 else {
        throw ProductFailure.invalid("An inset card in the template is invalid.")
      }
    }
    // LOOK V2 "shapes" and "shake".
    guard spec.shapes.count <= 12, spec.shakes.count <= 8 else {
      throw ProductFailure.invalid("The template has too many elements.")
    }
    for shape in spec.shapes {
      let fields: [Double] = [shape.x, shape.y, shape.width, shape.height, shape.rotation, shape.corner, shape.opacity, shape.start, shape.end, shape.enter]
      guard fields.allSatisfy({ (v: Double) -> Bool in v.isFinite }),
            shape.kind == "rect" || shape.kind == "disc",
            shape.width > 0, shape.width <= 2, shape.height > 0, shape.height <= 2,
            shape.start >= 0, shape.end > shape.start, shape.enter >= 0, shape.enter <= 1 else {
        throw ProductFailure.invalid("A shape in the template is invalid.")
      }
    }
    for shake in spec.shakes {
      guard shake.t.isFinite, shake.t >= 0, shake.amount.isFinite, abs(shake.amount) <= 0.05 else {
        throw ProductFailure.invalid("A shake in the template is invalid.")
      }
    }
    if let logo = spec.logo {
      guard !logo.uri.isEmpty, ["tl", "tr", "bl", "br"].contains(logo.corner),
            logo.size.isFinite, logo.size >= 0.05, logo.size <= 0.4,
            logo.opacity.isFinite, logo.opacity >= 0, logo.opacity <= 1 else {
        throw ProductFailure.invalid("The logo in the template is invalid.")
      }
    }
    if let particles = spec.particles {
      guard ["snow", "confetti", "sparkle"].contains(particles.kind), (1...120).contains(particles.count),
            particles.speed.isFinite, particles.speed >= 0.3, particles.speed <= 2,
            particles.size.isFinite, particles.size >= 0.5, particles.size <= 2 else {
        throw ProductFailure.invalid("The particles in the template are invalid.")
      }
    }
    // LOOK V2 "photo3d": at most 2 shot scenes and one distinct (image, cut-out) pair.
    let shotScenes = scenes.filter { (s: ProductSceneSpec) -> Bool in s.shot3d != nil }
    let shotPairs = Set(shotScenes.map { (s: ProductSceneSpec) -> String in s.image + "\n" + (s.shot3d?.cutout ?? "") })
    guard shotScenes.count <= 2, shotPairs.count <= 1 else {
      throw ProductFailure.invalid("A scene in the template is invalid.")
    }
    var lastStart = -1.0
    for scene in scenes {
      let knownMode = scene.mode == "cutout" || scene.mode == "photo" || scene.mode == "depth" || scene.mode == "cards"
        || scene.mode == "split" || scene.mode == "grid"
      let carousel = scene.layout == "carousel"
      let cardsOK = scene.mode != "cards" || (
        (carousel ? (3...8) : (2...4)).contains(scene.images.count)
          && scene.rotations.count <= (carousel ? 1 : 4)
          && (!carousel || (scene.step.isFinite && scene.step >= 0.3 && scene.step <= 2))
          && (scene.carouselVersion == 1 || (carousel && scene.carouselVersion == 2)))
      let splitOK = scene.mode != "split" || (
        scene.images.count == 2
          && scene.dividerAt.isFinite && scene.dividerAt >= 0 && scene.dividerAt <= 10
          && scene.dividerDuration.isFinite && scene.dividerDuration >= 0.2 && scene.dividerDuration <= 6
          && scene.dividerTo.isFinite && scene.dividerTo >= 0 && scene.dividerTo <= 1)
      let gridOK = scene.mode != "grid" || (
        (4...9).contains(scene.images.count)
          && scene.gridGap.isFinite && scene.gridGap >= 0 && scene.gridGap <= 0.08
          && scene.gridCorner.isFinite && scene.gridCorner >= 0 && scene.gridCorner <= 0.3
          && scene.gridStagger.isFinite && scene.gridStagger >= 0 && scene.gridStagger <= 0.5)
      // A subject mask belongs to a photo scene only.
      let maskOK = scene.mask.isEmpty || scene.mode == "photo"
      let shotOK = shot3dValid(scene)
      guard scene.start.isFinite, scene.start > lastStart, scene.transition.duration.isFinite,
            scene.shade.isFinite, knownMode, cardsOK, splitOK, gridOK, maskOK, shotOK else {
        throw ProductFailure.invalid("A scene in the template is invalid.")
      }
      lastStart = scene.start
    }
    let missing = ProductFailure.coded("product-scene-image", "A photo used in the video could not be opened.")
    let longest = max(size.width, size.height)
    // Zoomed photo/depth images decode larger (the highest key scale any scene uses
    // with that image, 1...2, at most 4096 px) so close crops stay sharp.
    var photoScale: [String: Double] = [:]
    for scene in scenes where scene.mode == "photo" || scene.mode == "depth" {
      var highest: Double = photoScale[scene.image] ?? 1
      for key in scene.keys where key.scale.isFinite {
        highest = max(highest, key.scale)
      }
      photoScale[scene.image] = highest
    }
    var photoCache: [String: CGImage] = [:]
    var cutoutCache: [String: PreparedScene] = [:]
    var specs: [ProductVideoSpec?] = []
    var prepared: [PreparedScene?] = []
    var photos: [CGImage?] = []
    // Depth scenes: masks per image, images without usable depth, one log line per render.
    var depthCache: [String: [CGImage]] = [:]
    var noDepth = Set<String>()
    var loggedNoDepth = false
    var depthMasksList: [[CGImage]?] = []
    // Photo scenes: the decoded subject mask (cover template); one entry per scene, nil without one.
    var subjectMasksList: [CGImage?] = []
    var maskCache: [String: CGImage] = [:]
    var photoKeysList: [[ProductKeySpec]?] = []
    var shots3dList: [PreparedShot3DScene?] = []
    var pendingShots: [(index: Int, spec: ProductShot3DSpec, url: URL, length: Double)] = []
    var cardsList: [PreparedCards?] = []
    var cardCache: [String: CGImage] = [:]
    for (sceneIndex, scene) in scenes.enumerated() {
      guard let url = try? fileURL(scene.image), ProductImages.pixelSize(url) != nil else { throw missing }
      if scene.mode == "cards" || scene.mode == "split" || scene.mode == "grid" {
        // Cards decode to at most 70% of the frame's longer side (a card is under 60% of its width);
        // a split scene's two photos fill the frame, so they decode at full frame size.
        let cardSide = scene.mode == "split" ? longest : longest * 0.7
        var decodedCards: [CGImage] = []
        for uri in scene.images {
          if let hit = cardCache[scene.mode == "split" ? "split|" + uri : uri] {
            decodedCards.append(hit)
            continue
          }
          guard let cardURL = try? fileURL(uri) else { throw missing }
          let decodedImage: CGImage? = autoreleasepool { () -> CGImage? in
            ProductImages.upright(cardURL, maxSide: cardSide)
          }
          guard let decoded = decodedImage else { throw missing }
          cardCache[scene.mode == "split" ? "split|" + uri : uri] = decoded
          decodedCards.append(decoded)
        }
        let backdrop = scene.background ?? spec.background
        let angles: [Double] = scene.rotations.map { (r: Double) -> Double in r.isFinite ? max(-12, min(12, r)) : 0 }
        cardsList.append(PreparedCards(
          images: decodedCards, rotations: angles, top: color(backdrop.top), bottom: color(backdrop.bottom),
          carousel: scene.mode == "cards" && scene.layout == "carousel", step: scene.step,
          kind: scene.mode, carouselV2: scene.carouselVersion == 2,
          dividerAt: scene.dividerAt, dividerDuration: scene.dividerDuration, dividerTo: scene.dividerTo, dividerLine: scene.dividerLine,
          gridGap: scene.gridGap, gridCorner: scene.gridCorner, gridStagger: scene.gridStagger,
          shade: scene.shade))
        specs.append(nil)
        prepared.append(nil)
        photos.append(nil)
        depthMasksList.append(nil)
        subjectMasksList.append(nil)
        photoKeysList.append(nil)
        shots3dList.append(nil)
        continue
      }
      if scene.mode == "photo" || scene.mode == "depth" {
        let photo: CGImage
        if let hit = photoCache[scene.image] {
          photo = hit
        } else {
          let factor = CGFloat(min(2, max(1, photoScale[scene.image] ?? 1)))
          let side = min(4096, longest * factor)
          let decodedImage: CGImage? = autoreleasepool { () -> CGImage? in
            ProductImages.upright(url, maxSide: side)
          }
          guard let decoded = decodedImage else { throw missing }
          photoCache[scene.image] = decoded
          photo = decoded
        }
        var masks: [CGImage]? = nil
        if scene.mode == "depth" {
          if let hit = depthCache[scene.image] {
            masks = hit
          } else if !noDepth.contains(scene.image) {
            // The model runs once per image (ProductDepth also caches it across renders);
            // its buffers are freed before the next scene. Never fails the render.
            let depthKey = "scene-depth|" + url.path
            let made: [CGImage]? = autoreleasepool { () -> [CGImage]? in
              guard let field = ProductDepth.field(for: photo, key: depthKey) else { return nil }
              return depthMasks(field)
            }
            if let made {
              depthCache[scene.image] = made
              masks = made
            } else {
              noDepth.insert(scene.image)
            }
          }
          if masks == nil && !loggedNoDepth {
            loggedNoDepth = true
            NSLog("[VidoraDepth] depth scene without depth: drawn as a photo")
          }
        }
        // The cover's subject mask: decoded once at most as large as the photo. A missing or
        // unreadable file never fails the render; the behind texts are then drawn in front.
        var subjectMask: CGImage? = nil
        if scene.mode == "photo", !scene.mask.isEmpty {
          if let hit = maskCache[scene.mask] {
            subjectMask = hit
          } else {
            subjectMask = autoreleasepool { () -> CGImage? in
              subjectMaskImage(scene.mask, maxSide: CGFloat(max(photo.width, photo.height)))
            }
            if let made = subjectMask {
              maskCache[scene.mask] = made
            } else {
              NSLog("[VidoraCover] mask missing: behind texts drawn in front")
            }
          }
        }
        if scene.mode == "depth", let shotSpec = scene.shot3d {
          // Prepared after the loop, from the graded photo (grade.match / grade.sharpen), like every other scene.
          let end = sceneIndex + 1 < scenes.count ? scenes[sceneIndex + 1].start : spec.duration
          pendingShots.append((index: shots3dList.count, spec: shotSpec, url: url, length: end - scene.start))
        }
        shots3dList.append(nil)
        specs.append(nil)
        prepared.append(nil)
        photos.append(photo)
        cardsList.append(nil)
        depthMasksList.append(masks)
        subjectMasksList.append(subjectMask)
        if scene.mode == "depth" && masks == nil {
          photoKeysList.append(photoKeys(fromDepth: scene.keys))
        } else {
          photoKeysList.append(nil)
        }
        continue
      }
      // Global sweeps keep their video time: shifted into the scene's local time.
      let shifted: [ProductSweepSpec] = spec.sweeps.map { (sweep: ProductSweepSpec) -> ProductSweepSpec in
        var moved = ProductSweepSpec()
        moved.start = sweep.start - scene.start
        moved.duration = sweep.duration
        return moved
      }
      // `prepare` validates its spec (sweeps must start at 0 or later) and never reads sweeps.
      let prepareSpec = sceneSpec(spec, scene: scene, sweeps: [])
      let key = cutoutKey(prepareSpec)
      let ready: PreparedScene
      if let hit = cutoutCache[key] {
        ready = hit
      } else {
        let base: PreparedScene
        do {
          // Each scene's decode and Core Image intermediates are freed before the next one.
          base = try autoreleasepool { () throws -> PreparedScene in
            try prepare(prepareSpec, size: size)
          }
        } catch let failure as ProductFailure {
          if case .coded(let code, _) = failure, code == "product-unreadable" { throw missing }
          throw failure
        }
        // The vignette belongs to the global layer, drawn once over the scenes.
        ready = PreparedScene(
          size: base.size,
          background: base.background,
          backgroundScale: base.backgroundScale,
          product: base.product,
          fit: base.fit,
          shadow: base.shadow,
          reflection: base.reflection,
          sparkles: base.sparkles,
          texts: [],
          watermark: nil,
          depth: base.depth,
          finish: base.finish,
          vignette: nil,
          cinematic: nil)
        cutoutCache[key] = ready
      }
      specs.append(sceneSpec(spec, scene: scene, sweeps: shifted))
      prepared.append(ready)
      photos.append(nil)
      cardsList.append(nil)
      depthMasksList.append(nil)
      subjectMasksList.append(nil)
      photoKeysList.append(nil)
      shots3dList.append(nil)
    }
    var insetList: [PreparedInset] = []
    for inset in spec.insets {
      guard let insetURL = try? fileURL(inset.uri) else { throw missing }
      let decodedInset: CGImage? = cardCache[inset.uri] ?? photoCache[inset.uri] ?? autoreleasepool { () -> CGImage? in
        ProductImages.upright(insetURL, maxSide: longest * 0.5)
      }
      guard let decoded = decodedInset else { throw missing }
      insetList.append(PreparedInset(spec: inset, image: decoded))
    }
    var preparedLogo: PreparedLogo? = nil
    if let logo = spec.logo {
      // A missing or undecodable logo only drops the logo; the video still renders.
      if let logoURL = try? fileURL(logo.uri),
         let decoded = autoreleasepool(invoking: { () -> CGImage? in ProductImages.upright(logoURL, maxSide: longest * 0.4) }) {
        preparedLogo = PreparedLogo(spec: logo, image: decoded)
      } else {
        NSLog("karevia: brand logo could not be opened, drawing without it")
      }
    }
    let finish = ProductFinish(spec.look)
    var vignette: CGGradient?
    if finish.vignette > 0.01 {
      vignette = CGGradient(
        colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
        colors: [color("#000000", alpha: 0), color("#000000", alpha: CGFloat(finish.vignette) * 0.45)] as CFArray,
        locations: [0, 1])
    }
    // Film grain is an explicit opt-in (look.filmGrain), not the single-product `look.grain`: no existing
    // spec gets a crawling grain layer over its texts and photos.
    let filmGrain = unit(spec.look?.filmGrain ?? 0)
    let gradedPhotos = enhancedPhotos(photos, scenes: scenes, grade: spec.grade, size: size, photoScale: photoScale)
    let gradeTag = spec.grade.map { "|\($0.match),\($0.sharpen)" } ?? ""
    for pending in pendingShots {
      let graded = gradedPhotos.indices.contains(pending.index) ? gradedPhotos[pending.index] : nil
      let raw = photos.indices.contains(pending.index) ? photos[pending.index] : nil
      shots3dList[pending.index] = prepareShotScene(
        spec3: pending.spec, photoURL: pending.url, length: pending.length, size: size,
        graded: (graded != nil && graded !== raw) ? graded : nil, gradeTag: gradeTag)
    }
    return PreparedScenes(
      size: size,
      scenes: scenes,
      specs: specs,
      prepared: prepared,
      photos: gradedPhotos,
      depthMasks: depthMasksList,
      photoKeys: photoKeysList,
      shots3d: shots3dList,
      cards: cardsList,
      texts: spec.texts.compactMap { (t: ProductTextSpec) -> PreparedText? in
        guard var prepared = textImage(t, frame: size) else { return nil }
        if t.lockup && t.fill.isEmpty { prepared.alt = textImage(t, frame: size, ink: lockupDarkInk)?.image }
        return prepared
      },
      watermark: spec.watermark ? watermarkImage(frame: size) : nil,
      vignette: vignette,
      grade: preparedGrade(spec.grade),
      insets: insetList,
      subjectMasks: subjectMasksList,
      grain: filmGrain > 0.01 ? grainTile() : nil,
      grainAlpha: CGFloat(filmGrain) * 0.22,
      logo: preparedLogo,
      particles: spec.particles)
  }

  /// A subject mask file (white = subject) as an 8-bit DeviceGray image with no alpha, decoded at
  /// most `maxSide` px on its longer side (EXIF applied, like the photo). nil when it cannot be read.
  static func subjectMaskImage(_ uri: String, maxSide: CGFloat) -> CGImage? {
    guard let url = try? fileURL(uri),
          let decoded = ProductImages.upright(url, maxSide: max(16, maxSide)) else { return nil }
    let w = decoded.width, h = decoded.height
    guard w > 0, h > 0, let ctx = CGContext(
      data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w,
      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
    ctx.interpolationQuality = .high
    ctx.draw(decoded, in: CGRect(x: 0, y: 0, width: w, height: h))
    return ctx.makeImage()
  }

  // MARK: Picture quality (opt-in per spec: grade.match, grade.sharpen)

  static func unit(_ v: Double) -> Double { v.isFinite ? max(0, min(1, v)) : 0 }

  /// Mean sRGB (0...1) of a photo, measured on a 48 px wide copy.
  static func meanRGB(_ image: CGImage) -> (r: Double, g: Double, b: Double)? {
    let w = 48
    let h = max(1, Int((Double(w) * Double(image.height) / Double(max(1, image.width))).rounded()))
    guard let p = ProductImages.pixels(image, size: CGSize(width: w, height: h)) else { return nil }
    var r = 0.0, g = 0.0, b = 0.0
    let n = p.width * p.height
    for i in 0..<n {
      r += Double(p.data[i * 4]); g += Double(p.data[i * 4 + 1]); b += Double(p.data[i * 4 + 2])
    }
    let d = Double(max(1, n)) * 255
    return (r / d, g / d, b / d)
  }

  /// Photo and depth scenes after exposure/chroma match toward the cut's mean and, when sharpening,
  /// a mild luminance sharpen at source resolution then a Lanczos resample toward cover size times
  /// min(zoom, 1.3), only for sources upscaled by more than 1.2x. Cut-out and cards scenes are untouched. Without grade.match/sharpen
  /// the photos come back unchanged.
  static func enhancedPhotos(_ photos: [CGImage?], scenes: [ProductSceneSpec], grade: ProductGradeSpec?,
                             size: CGSize, photoScale: [String: Double]) -> [CGImage?] {
    guard let grade else { return photos }
    let match = unit(grade.match), sharpen = unit(grade.sharpen)
    guard match > 0.001 || sharpen > 0.001 else { return photos }
    var means: [Int: (r: Double, g: Double, b: Double)] = [:]
    if match > 0.001 {
      for (i, photo) in photos.enumerated() {
        if let photo, let m = meanRGB(photo) { means[i] = m }
      }
    }
    var cut = (r: 0.0, g: 0.0, b: 0.0)
    for m in means.values { cut.r += m.r; cut.g += m.g; cut.b += m.b }
    let count = Double(max(1, means.count))
    cut = (cut.r / count, cut.g / count, cut.b / count)
    func lumaOf(_ m: (r: Double, g: Double, b: Double)) -> Double { 0.2126 * m.r + 0.7152 * m.g + 0.0722 * m.b }
    var out: [CGImage?] = []
    var cache: [String: CGImage] = [:]
    for (i, photo) in photos.enumerated() {
      guard let photo else { out.append(nil); continue }
      // Scenes sharing a photo and the same look share one result.
      let cacheKey = scenes[i].image + "|" + String(format: "%.3f", means[i].map { lumaOf($0) } ?? 0)
      if let hit = cache[cacheKey] { out.append(hit); continue }
      var gains: [CGFloat] = [1, 1, 1]
      if match > 0.001, let m = means[i], means.count > 1 {
        let ls = lumaOf(m), lc = lumaOf(cut)
        // Exposure toward the cut's luma (partial, clamped), then a small per-channel chroma bias.
        var gain = ls > 0.02 ? lc / ls : 1
        gain = max(0.95, min(1.15, 1 + (gain - 1) * 0.6 * match))
        let scene = [m.r - ls, m.g - ls, m.b - ls], target = [cut.r - lc, cut.g - lc, cut.b - lc]
        for c in 0..<3 {
          let bias = max(-0.02, min(0.02, (target[c] - scene[c]) * 0.25 * match / max(0.1, ls)))
          // Midtone gain; applied as a curve that keeps 0 and 1 fixed (no clipped highlights, no tinted blacks or whites).
          gains[c] = CGFloat(gain * (1 + bias))
        }
      }
      let identity = gains.allSatisfy { (g: CGFloat) -> Bool in abs(g - 1) < 0.002 }
      let iw = CGFloat(max(1, photo.width)), ih = CGFloat(max(1, photo.height))
      var scale: CGFloat = 1
      var sharpenNow = false
      if sharpen > 0.001 {
        // Upscale target: cover size times at most 1.3 (a bigger zoom is drawn from this by the frame draw),
        // longest side at most twice the frame's, to bound memory.
        let zoom = CGFloat(min(1.3, max(1, photoScale[scenes[i].image] ?? 1)))
        let want = max(size.width / iw, size.height / ih) * zoom
        // Never shrink: a large seller photo stays at its decoded size (the decode is already capped).
        scale = max(1, min(want, min(4096, 2 * max(size.width, size.height)) / max(iw, ih)))
        if abs(scale - 1) < 0.02 { scale = 1 }
        // Sharpen only sources that are really upscaled; photos at or near frame size are already sharp.
        sharpenNow = scale > 1.2
      }
      if identity && scale == 1 && !sharpenNow { out.append(photo); continue }
      let made: CGImage? = autoreleasepool { () -> CGImage? in
        var image = CIImage(cgImage: photo)
        if !identity {
          // Midtone curve per channel: y = x + k x (1 - x), k = 2 (gain - 1); 0 and 1 stay put.
          image = inGamma(image) { (g: CIImage) -> CIImage in
            func curve(_ gain: CGFloat) -> CIVector {
              let k = max(-0.5, min(0.5, 2 * (gain - 1)))
              return CIVector(x: 0, y: 1 + k, z: -k, w: 0)
            }
            return CIFilter(name: "CIColorPolynomial", parameters: [
              kCIInputImageKey: g,
              "inputRedCoefficients": curve(gains[0]),
              "inputGreenCoefficients": curve(gains[1]),
              "inputBlueCoefficients": curve(gains[2]),
            ])?.outputImage ?? g
          }
        }
        if sharpenNow || scale != 1 { image = image.clampedToExtent() }  // no transparent fringe at the edges
        // Sharpen at source resolution (about 1 source pixel), before the upscale spreads it.
        if sharpenNow,
           let sharp = CIFilter(name: "CISharpenLuminance", parameters: [
             kCIInputImageKey: image,
             "inputSharpness": min(0.5, 0.2 + 0.3 * sharpen),  // mild: no halos
             "inputRadius": 1.0,
           ])?.outputImage {
          image = sharp
        }
        if scale != 1,
           let scaled = CIFilter(name: "CILanczosScaleTransform", parameters: [
             kCIInputImageKey: image, "inputScale": scale, "inputAspectRatio": 1.0,
           ])?.outputImage {
          image = scaled
        }
        let box = scale == 1
          ? CGRect(x: 0, y: 0, width: iw, height: ih)
          : CGRect(x: 0, y: 0, width: (iw * scale).rounded(.down), height: (ih * scale).rounded(.down))
        guard box.width >= 1, box.height >= 1, box.width <= 8192, box.height <= 8192 else { return nil }
        image = image.cropped(to: box)
        return ProductRenderer.ciContext.createCGImage(
          image, from: box, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
      }
      let result = made ?? photo
      cache[cacheKey] = result
      out.append(result)
    }
    return out
  }

  // MARK: End-lockup contrast

  static let lockupDarkInk = "#141414"

  /// WCAG relative luminance (0...1) of sRGB components 0...1.
  static func relativeLuminance(_ r: Double, _ g: Double, _ b: Double) -> Double {
    func lin(_ c: Double) -> Double { c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  }

  static func contrastRatio(_ a: Double, _ b: Double) -> Double { (max(a, b) + 0.05) / (min(a, b) + 0.05) }

  /// Relative luminance of the 10th and 90th percentile of the frame inside `rect` (top-left pixels), or nil.
  static func backdropLuminance(ctx: CGContext, rect: CGRect) -> (low: Double, high: Double)? {
    guard let frame = ctx.makeImage() else { return nil }
    let box = rect.integral.intersection(CGRect(x: 0, y: 0, width: frame.width, height: frame.height))
    guard box.width >= 2, box.height >= 2, let crop = frame.cropping(to: box),
          let p = ProductImages.pixels(crop, size: CGSize(width: 24, height: 12)) else { return nil }
    var values: [Double] = []
    for i in stride(from: 0, to: p.data.count, by: 4) {
      values.append(relativeLuminance(Double(p.data[i]) / 255, Double(p.data[i + 1]) / 255, Double(p.data[i + 2]) / 255))
    }
    values.sort()
    return (values[values.count / 10], values[values.count * 9 / 10])
  }

  enum LockupTreatment { case keep, dark, darkScrim, lightScrim }

  /// How a lockup text must be drawn to read at 4.5:1 over what is behind it: as it is, in dark ink,
  /// or with a scrim. The light side of the backdrop (90th percentile) counts for light ink, the dark side for dark ink.
  static func lockupTreatment(text: PreparedText, backdrop: (low: Double, high: Double)) -> LockupTreatment {
    var comps: [CGFloat] = [1, 1, 1]
    if let cg = color(text.spec.color).converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil),
       let c = cg.components, c.count >= 3 {
      comps = [c[0], c[1], c[2]]
    }
    let ink = relativeLuminance(Double(comps[0]), Double(comps[1]), Double(comps[2]))
    // Worst side of the backdrop for this ink, whatever its brightness (mid-tone inks fail on either side).
    let worst = min(contrastRatio(ink, backdrop.low), contrastRatio(ink, backdrop.high))
    if worst >= 4.5 { return .keep }
    if text.alt != nil, contrastRatio(0.007, backdrop.low) >= 4.5 { return .dark }
    // Scrim on the side the ink contrasts with most: black under light-ish ink, white under dark-ish ink.
    return contrastRatio(ink, 0) >= contrastRatio(ink, 1) ? .darkScrim : .lightScrim
  }

  /// Soft elliptical scrim behind a text box (top-left space): dark behind light ink, light behind dark ink.
  static func drawLockupScrim(ctx: CGContext, rect: CGRect, darkInk: Bool, alpha: CGFloat) {
    let base = darkInk ? "#FFFFFF" : "#000000"
    guard let gradient = CGGradient(
      colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
      // Run 45 (neden): 0.7 flat out to 0.6 read as a grey oval on the sky. A lower centre and an eased
      // falloff keep the lift under the glyphs without a visible edge; the text shadow does the rest.
      colors: [color(base, alpha: 0.5), color(base, alpha: 0.4), color(base, alpha: 0.16), color(base, alpha: 0)] as CFArray,
      locations: [0, 0.4, 0.72, 1]) else { return }
    // Full alpha out to 0.54 x width, past the glyph ends at 0.5.
    let rx = rect.width * 0.9
    let ry = max(rect.height * 1.2, rect.width * 0.12)
    ctx.saveGState()
    ctx.setAlpha(alpha)
    ctx.translateBy(x: rect.midX, y: rect.midY)
    ctx.scaleBy(x: 1, y: ry / rx)
    ctx.drawRadialGradient(gradient, startCenter: .zero, startRadius: 0, endCenter: .zero, endRadius: rx, options: [])
    ctx.restoreGState()
  }

  /// The grade with its values clamped to -1...1; nil when absent or all 0 (no per-frame work).
  static func preparedGrade(_ spec: ProductGradeSpec?) -> PreparedGrade? {
    guard let spec else { return nil }
    let raw: [Double] = [spec.warmth, spec.saturation, spec.contrast, spec.fade]
    let values: [Double] = raw.map { (v: Double) -> Double in v.isFinite ? max(-1, min(1, v)) : 0 }
    let blackPoint: Double = spec.blackPoint.isFinite ? max(0, min(1, spec.blackPoint)) : 0
    guard values.contains(where: { (v: Double) -> Bool in abs(v) > 0.001 }) || blackPoint > 0.001 else { return nil }
    return PreparedGrade(warmth: values[0], saturation: values[1], contrast: values[2], fade: values[3],
                         blackPoint: blackPoint)
  }

  /// A half-resolution JPEG of the frame at `time` (540 px wide).
  static func previewFrame(spec: ProductVideoSpec, time: Double, dest: URL, isCurrent: () -> Bool) throws -> String {
    let size = frameSize(spec, width: 540)
    let video = try prepareVideo(spec, size: size)
    guard isCurrent() else { throw ProductFailure.stalePreview }
    guard let ctx = makeContext(size) else { throw ProductFailure.unavailable }
    ctx.interpolationQuality = .high
    drawVideoFrame(ctx: ctx, t: min(time, spec.duration), spec: spec, video: video)
    guard let image = ctx.makeImage(),
          let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.82) else {
      throw ProductFailure.unavailable
    }
    try? FileManager.default.removeItem(at: dest)
    try writeFile(data, to: dest)
    return dest.absoluteString
  }

  /// One frame at the video's full resolution: PNG for a .png destination, else JPEG.
  /// `maxBytes` > 0 re-encodes a JPEG with lower quality (0.93 down to 0.6)
  /// until it fits; at 0.6 it is written even if still larger. Returns the
  /// file URI, its size in bytes, its pixel size and the quality used.
  static func still(spec: ProductVideoSpec, time: Double, dest: URL, width: Double = 0,
                    maxBytes: Int = 0) throws -> [String: Any] {
    let size = width > 0 ? frameSize(spec, width: CGFloat(width.rounded())) : frameSize(spec)
    guard size.width >= 1, size.height >= 1, size.width <= 4096, size.height <= 4096 else {
      throw ProductFailure.invalid("Unsupported image size.")
    }
    let video = try prepareVideo(spec, size: size)
    guard let ctx = makeContext(size) else { throw ProductFailure.unavailable }
    ctx.interpolationQuality = .high
    drawVideoFrame(ctx: ctx, t: min(time, spec.duration), spec: spec, video: video)
    guard let image = ctx.makeImage() else { throw ProductFailure.unavailable }
    let picture = UIImage(cgImage: image)
    var quality: CGFloat = 1
    var encoded: Data?
    if dest.pathExtension.lowercased() == "png" {
      encoded = picture.pngData()
    } else {
      quality = 0.93
      encoded = picture.jpegData(compressionQuality: quality)
      while maxBytes > 0, let current = encoded, current.count > maxBytes, quality > 0.6 + 0.001 {
        quality = max(0.6, quality - 0.05)
        encoded = picture.jpegData(compressionQuality: quality)
      }
    }
    guard let data = encoded else { throw ProductFailure.unavailable }
    try writeFile(data, to: dest, options: .atomic)
    return [
      "uri": dest.absoluteString,
      "bytes": data.count,
      "width": Int(size.width),
      "height": Int(size.height),
      "quality": Double(quality),
    ]
  }

  /// JPEGs of the frames at `times`, drawn from one prepared scene, `width` px wide.
  static func previewFrames(spec: ProductVideoSpec, times: [Double], destDir: URL, width: CGFloat = 360,
                            isCurrent: () -> Bool) throws -> [String] {
    let size = frameSize(spec, width: width)
    let video = try prepareVideo(spec, size: size)
    guard let ctx = makeContext(size) else { throw ProductFailure.unavailable }
    ctx.interpolationQuality = width > 360 ? .high : .medium
    try FileManager.default.createDirectory(at: destDir, withIntermediateDirectories: true)
    var uris: [String] = []
    uris.reserveCapacity(times.count)
    for (index, time) in times.enumerated() {
      // A newer request replaced this pass: stop instead of drawing frames nobody shows.
      guard isCurrent() else { throw ProductFailure.stalePreview }
      let uri: String = try autoreleasepool {
        ctx.clear(CGRect(origin: .zero, size: size))
        drawVideoFrame(ctx: ctx, t: min(time, spec.duration), spec: spec, video: video)
        guard let image = ctx.makeImage(),
              let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.85) else {
          throw ProductFailure.unavailable
        }
        let dest = destDir.appendingPathComponent(String(format: "frame-%03d.jpg", index))
        try writeFile(data, to: dest, options: .atomic)
        return dest.absoluteString
      }
      uris.append(uri)
    }
    return uris
  }

  /// Opens and checks the music before any encoding starts.
  static func loadMusic(_ music: ProductMusicSpec) async throws -> ProductMusicSource {
    let musicURL = try fileURL(music.uri)
    guard music.volume.isFinite, music.volume >= 0, music.volume <= 1 else {
      throw ProductFailure.invalid("Music volume must be between 0 and 1.")
    }
    let asset = AVURLAsset(url: musicURL)
    guard let track = try await asset.loadTracks(withMediaType: .audio).first else {
      throw ProductFailure.invalid("The music file has no audio.")
    }
    let length = try await asset.load(.duration)
    guard length.seconds.isFinite, length.seconds > 0.5 else {
      throw ProductFailure.invalid("The music file is too short.")
    }
    return ProductMusicSource(asset: asset, track: track, volume: Float(music.volume))
  }

  /// Stops the render when it was cancelled or the writer or the music failed.
  static func ensureRunning(_ shouldStop: () -> Bool, _ writer: AVAssetWriter, _ feeder: ProductMusicFeeder?) throws {
    if shouldStop() { throw ProductFailure.cancelled }
    try Task.checkCancellation()
    if writer.status == .failed { throw writer.error ?? ProductFailure.unavailable }
    if let error = feeder?.failure { throw error }
  }

  static func run(spec: ProductVideoSpec, dest: URL, state: RenderState, emit: @escaping (Double) -> Void) async throws -> String {
    let size = frameSize(spec)
    let video = try prepareVideo(spec, size: size)
    if case .single(let scene) = video {
      NSLog("[VidoraDepth] render: relief strength %.2f, depth %@", spec.relief,
            scene.depth == nil ? "missing (no relief)" : "ready")
    }
    // Bitrates are set for 9:16; smaller frames (4:5, 1:1) get proportionally less.
    let nominalPixels: CGFloat = spec.quality == "1080p" ? 1080 * 1920 : 720 * 1280
    let pixelShare = Double(max(0.55, min(1, size.width * size.height / nominalPixels)))
    let nominalBitrate = spec.bitrate == "compact"
      ? (spec.quality == "1080p" ? 4_500_000.0 : 2_500_000.0)
      : (spec.quality == "1080p" ? 10_000_000.0 : 5_000_000.0)
    let bitrate = Int(nominalBitrate * pixelShare)
    try await encode(
      spec: spec, video: video, size: size, fps: Int32(spec.fps), bitrate: bitrate, keyframeEvery: nil,
      interpolation: .high, dest: dest, shouldStop: { state.isCancelled }, emit: emit)
    return dest.absoluteString
  }

  /// The editor's preview video: the same engine and writer as the final render at a low size, with the
  /// music muxed in, plus a poster JPEG next to it (`poster`). `spec.fps` is not touched (validate only
  /// accepts 30/60): the proxy rate (24 or 30) goes to `encode` and to the drawing as `frameStep`.
  static func proxy(spec: ProductVideoSpec, dest: URL, poster: URL, width: CGFloat, fps: Int, posterTime: Double,
                    isCurrent: @escaping () -> Bool) async throws -> [String: Any] {
    let started = Date()
    // H.264 4:2:0 needs even sizes: frameSize gives 540x675 for 4:5, so the height is rounded here only.
    let base = frameSize(spec, width: width)
    let size = CGSize(width: base.width, height: (base.height / 2).rounded() * 2)
    let video = try prepareVideo(spec, size: size)
    guard isCurrent() else { throw ProductFailure.stalePreview }
    // About 1.4 Mbps at 540x960, scaled by pixel count.
    let bitrate = Int(1_400_000.0 * Double(size.width * size.height) / Double(540 * 960))
    do {
      try await encode(
        spec: spec, video: video, size: size, fps: Int32(fps), bitrate: bitrate, keyframeEvery: fps,
        interpolation: .medium, frameStep: 1.0 / Double(fps), dest: dest,
        shouldStop: { !isCurrent() }, emit: { _ in })
      guard isCurrent() else { throw ProductFailure.stalePreview }
      guard let ctx = makeContext(size) else { throw ProductFailure.unavailable }
      ctx.interpolationQuality = .medium
      drawVideoFrame(ctx: ctx, t: min(posterTime, spec.duration), spec: spec, video: video)
      guard let image = ctx.makeImage(),
            let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.82) else {
        throw ProductFailure.unavailable
      }
      try? FileManager.default.removeItem(at: poster)
      try writeFile(data, to: poster)
      // A pass that went stale while writing the poster deletes both files below.
      guard isCurrent() else { throw ProductFailure.stalePreview }
    } catch {
      try? FileManager.default.removeItem(at: dest)
      try? FileManager.default.removeItem(at: poster)
      throw error
    }
    #if DEBUG
    // A log line only, never an error: the file must have the requested rate and size.
    let asset = AVURLAsset(url: dest)
    if let track = try? await asset.loadTracks(withMediaType: .video).first,
       let rate = try? await track.load(.nominalFrameRate),
       let natural = try? await track.load(.naturalSize) {
      if abs(Double(rate) - Double(fps)) > 0.5 || Int(natural.width) != Int(size.width) || Int(natural.height) != Int(size.height) {
        NSLog("%@", "[VidoraProxy] warning: wrote \(Double(rate)) fps at \(Int(natural.width))x\(Int(natural.height)), asked \(fps) fps at \(Int(size.width))x\(Int(size.height))")
      }
    }
    #endif
    return [
      "uri": dest.absoluteString,
      "poster": poster.absoluteString,
      "width": Int(size.width),
      "height": Int(size.height),
      "fps": fps,
      "ms": Int(Date().timeIntervalSince(started) * 1000),
      "thermal": ProcessInfo.processInfo.thermalState.rawValue,
    ]
  }

  /// Kill switch for parallel frame drawing; false renders strictly one frame at a time.
  static let parallelFrameDraw = true
  /// Frames drawn at once (memory bound: this many 720p BGRA buffers plus their scratch images).
  static let maxFrameBatch = 6

  /// True when drawing the frame at `t` may read or write the lockup latch (a lockup text is visible
  /// and the latch is not set yet). Those frames are drawn alone, in order, as in the serial loop.
  static func touchesLockupLatch(video: PreparedVideo, spec: ProductVideoSpec, t: Double, frameStep: Double?) -> Bool {
    guard case .scenes(let scenes) = video, scenes.lockupLatch.treatments == nil else { return false }
    for text in scenes.texts where text.spec.lockup && !text.spec.behind && text.spec.fill.isEmpty {
      if let look = textAppearance(text, t: t, total: spec.duration, frameStep: frameStep), look.alpha > 0.005 { return true }
    }
    return false
  }

  /// The writer setup, frame loop, music feeder and `finishWriting` that `run` used to hold inline,
  /// with the frame rate, bitrate and interpolation as arguments so the preview proxy shares the path.
  /// `keyframeEvery` nil: the encoder's defaults (final render). Set: that max key frame interval and
  /// no B-frames (fast seeks in the preview). `frameStep` nil for the final render (see `textAppearance`).
  /// `shouldStop` true ends the encode with `.cancelled`; the file is not removed here (callers do).
  static func encode(spec: ProductVideoSpec, video: PreparedVideo, size: CGSize, fps: Int32, bitrate: Int,
                     keyframeEvery: Int?, interpolation: CGInterpolationQuality, frameStep: Double? = nil,
                     dest: URL, shouldStop: @escaping () -> Bool, emit: @escaping (Double) -> Void) async throws {
    let frames = Int((spec.duration * Double(fps)).rounded())

    let music: ProductMusicSource?
    if let musicSpec = spec.music, !musicSpec.uri.isEmpty {
      music = try await loadMusic(musicSpec)
    } else {
      music = nil
    }
    if shouldStop() { throw ProductFailure.cancelled }

    // Video and music go through one writer straight into `dest`, so the
    // video is encoded once and keeps its bitrate.
    let writer = try AVAssetWriter(outputURL: dest, fileType: .mp4)
    var compression: [String: Any] = [
      AVVideoAverageBitRateKey: bitrate,
      AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
      AVVideoExpectedSourceFrameRateKey: Int(fps),
    ]
    if let keyframeEvery {
      compression[AVVideoMaxKeyFrameIntervalKey] = keyframeEvery
      compression[AVVideoAllowFrameReorderingKey] = false
    }
    let settings: [String: Any] = [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: Int(size.width),
      AVVideoHeightKey: Int(size.height),
      AVVideoCompressionPropertiesKey: compression,
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: input,
      sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: Int(size.width),
        kCVPixelBufferHeightKey as String: Int(size.height),
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
        kCVPixelBufferCGImageCompatibilityKey as String: true,
      ])
    guard writer.canAdd(input) else { throw ProductFailure.unavailable }
    writer.add(input)

    let feeder: ProductMusicFeeder?
    if let music {
      let audioInput = AVAssetWriterInput(mediaType: .audio, outputSettings: ProductMusicFeeder.writerSettings)
      audioInput.expectsMediaDataInRealTime = false
      guard writer.canAdd(audioInput) else { throw ProductFailure.unavailable }
      writer.add(audioInput)
      feeder = ProductMusicFeeder(
        source: music, input: audioInput, writer: writer, seconds: Double(frames) / Double(fps))
    } else {
      feeder = nil
    }

    guard writer.startWriting() else { throw writer.error ?? ProductFailure.unavailable }
    writer.startSession(atSourceTime: .zero)
    // The music is fed on its own queue while the frames are drawn here, so
    // the writer can interleave both and never waits on a starved input.
    feeder?.start()

    do {
      var index = 0
      while index < frames {
        try ensureRunning(shouldStop, writer, feeder)
        // Frames in a batch are drawn in parallel and appended in order. A frame that reads or writes
        // the lockup latch is never batched (see `touchesLockupLatch`), so every frame equals the
        // serial result. `parallelFrameDraw = false` forces one frame at a time.
        var count = 1
        if parallelFrameDraw {
          // 1080p frames hold ~8 MB per scratch image; keep the batch smaller there to bound memory.
          let sizeCap = size.width * size.height > 1_000_000 ? 3 : maxFrameBatch
          let cap = max(1, min(sizeCap, ProcessInfo.processInfo.activeProcessorCount))
          let limit = min(cap, frames - index)
          if limit > 1, !touchesLockupLatch(video: video, spec: spec, t: Double(index) / Double(fps), frameStep: frameStep) {
            while count < limit,
                  !touchesLockupLatch(video: video, spec: spec, t: Double(index + count) / Double(fps), frameStep: frameStep) {
              count += 1
            }
          }
        }
        while !input.isReadyForMoreMediaData {
          try ensureRunning(shouldStop, writer, feeder)
          try await Task.sleep(nanoseconds: 2_000_000)
        }
        guard let pool = adaptor.pixelBufferPool else { throw writer.error ?? ProductFailure.unavailable }
        var buffers: [CVPixelBuffer] = []
        for _ in 0..<count {
          var buffer: CVPixelBuffer?
          CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
          guard let pixels = buffer else { throw ProductFailure.unavailable }
          buffers.append(pixels)
        }
        let first = index
        let drawSlot: (Int) -> Bool = { slot in
          let pixels = buffers[slot]
          CVPixelBufferLockBaseAddress(pixels, [])
          defer { CVPixelBufferUnlockBaseAddress(pixels, []) }
          return autoreleasepool {
            guard let ctx = CGContext(
              data: CVPixelBufferGetBaseAddress(pixels),
              width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
              bytesPerRow: CVPixelBufferGetBytesPerRow(pixels),
              space: CGColorSpace(name: CGColorSpace.sRGB)!,
              bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
            else { return false }
            ctx.interpolationQuality = interpolation
            // Pool buffers are recycled; clear so uncovered pixels never carry an older frame.
            ctx.clear(CGRect(origin: .zero, size: size))
            drawVideoFrame(ctx: ctx, t: Double(first + slot) / Double(fps), spec: spec, video: video, frameStep: frameStep)
            return true
          }
        }
        var ok = [Bool](repeating: false, count: count)
        if count == 1 {
          ok[0] = drawSlot(0)
        } else {
          ok.withUnsafeMutableBufferPointer { flags in
            let base = flags.baseAddress!
            DispatchQueue.concurrentPerform(iterations: count) { slot in base[slot] = drawSlot(slot) }
          }
        }
        for slot in 0..<count {
          guard ok[slot] else { throw ProductFailure.unavailable }
          while !input.isReadyForMoreMediaData {
            try ensureRunning(shouldStop, writer, feeder)
            try await Task.sleep(nanoseconds: 2_000_000)
          }
          let frame = first + slot
          guard adaptor.append(buffers[slot], withPresentationTime: CMTime(value: CMTimeValue(frame), timescale: fps)) else {
            throw writer.error ?? ProductFailure.unavailable
          }
          if frame % 6 == 0 { emit(Double(frame) / Double(frames)) }
        }
        index += count
      }
      input.markAsFinished()
      // Wait for the music to be fully written before closing the file.
      if let feeder {
        try await withTaskCancellationHandler {
          try await feeder.wait()
        } onCancel: {
          feeder.stop()
        }
      }
      if shouldStop() { throw ProductFailure.cancelled }
      try Task.checkCancellation()
    } catch {
      feeder?.stop()
      writer.cancelWriting()
      throw error
    }
    // Give the last frame its full duration so the file is exactly `frames / fps` long.
    writer.endSession(atSourceTime: CMTime(value: CMTimeValue(frames), timescale: fps))
    await writer.finishWriting()
    guard writer.status == .completed else { throw writer.error ?? ProductFailure.unavailable }
    if shouldStop() { throw ProductFailure.cancelled }
    emit(1)
  }
}

// MARK: - Music

/// Music checked and ready to be laid under the video.
private struct ProductMusicSource {
  let asset: AVURLAsset
  let track: AVAssetTrack
  let volume: Float
}

/// Decodes the music to 16-bit PCM, loops it until the video is filled,
/// applies the volume and a fade-out, and appends it to the writer's AAC
/// input. Everything except `start`, `stop`, `wait` and `failure` runs on
/// `queue`.
private final class ProductMusicFeeder: @unchecked Sendable {
  static let sampleRate = 44_100.0

  /// What the reader decodes to: 16-bit interleaved PCM, 44.1 kHz stereo.
  static var readerSettings: [String: Any] {
    [
      AVFormatIDKey: kAudioFormatLinearPCM,
      AVSampleRateKey: sampleRate,
      AVNumberOfChannelsKey: 2,
      AVLinearPCMBitDepthKey: 16,
      AVLinearPCMIsFloatKey: false,
      AVLinearPCMIsBigEndianKey: false,
      AVLinearPCMIsNonInterleaved: false,
    ]
  }

  /// What lands in the file: AAC, 44.1 kHz stereo, 128 kbps.
  static var writerSettings: [String: Any] {
    var layout = AudioChannelLayout()
    layout.mChannelLayoutTag = kAudioChannelLayoutTag_Stereo
    let layoutData = withUnsafeBytes(of: &layout) { Data($0) }
    return [
      AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: sampleRate,
      AVNumberOfChannelsKey: 2,
      AVEncoderBitRateKey: 128_000,
      AVChannelLayoutKey: layoutData,
    ]
  }

  private let source: ProductMusicSource
  private let input: AVAssetWriterInput
  private let writer: AVAssetWriter
  private let seconds: Double
  private let totalFrames: Int64
  private let fadeStart: Double
  private let fadeLength: Double
  private let queue = DispatchQueue(label: "app.vidora.product.music")

  private let flagLock = NSLock()
  private var cancelledFlag = false
  private var failureValue: Error?

  // Queue only.
  private var reader: AVAssetReader?
  private var output: AVAssetReaderTrackOutput?
  private var writtenFrames: Int64 = 0
  private var passFrames = 0
  private var result: Result<Void, Error>?
  private var continuation: CheckedContinuation<Void, Error>?

  init(source: ProductMusicSource, input: AVAssetWriterInput, writer: AVAssetWriter, seconds: Double) {
    self.source = source
    self.input = input
    self.writer = writer
    self.seconds = seconds
    self.totalFrames = Int64((seconds * Self.sampleRate).rounded())
    let fade = max(0.01, min(1.2, seconds / 4))
    self.fadeLength = fade
    self.fadeStart = seconds - fade
  }

  /// Set when the music failed (or was stopped); the video loop checks it.
  var failure: Error? {
    flagLock.lock()
    defer { flagLock.unlock() }
    return failureValue
  }

  private var isCancelled: Bool {
    flagLock.lock()
    defer { flagLock.unlock() }
    return cancelledFlag
  }

  func start() {
    input.requestMediaDataWhenReady(on: queue) { [weak self] in
      self?.feed()
    }
    watchWriter()
  }

  /// The input stops asking for data once the writer fails, so a waiter
  /// could otherwise wait forever. Checks the writer every 0.1 s until done.
  private func watchWriter() {
    queue.asyncAfter(deadline: .now() + 0.1) { [weak self] in
      guard let self, self.result == nil else { return }
      if self.writer.status == .failed || self.writer.status == .cancelled {
        self.finish(.failure(self.writer.error ?? ProductFailure.unavailable))
      } else if self.isCancelled {
        self.finish(.failure(ProductFailure.cancelled))
      } else {
        self.watchWriter()
      }
    }
  }

  /// Stops feeding and releases anyone waiting. Safe to call more than once.
  /// Never call it from `queue`.
  func stop() {
    flagLock.lock()
    cancelledFlag = true
    flagLock.unlock()
    queue.sync {
      self.finish(.failure(ProductFailure.cancelled))
    }
  }

  /// Returns once all music is appended and the input is marked finished.
  func wait() async throws {
    try await withCheckedThrowingContinuation { (waiter: CheckedContinuation<Void, Error>) in
      self.queue.async {
        if let result = self.result {
          waiter.resume(with: result)
        } else {
          self.continuation = waiter
        }
      }
    }
  }

  private func feed() {
    guard result == nil else { return }
    while input.isReadyForMoreMediaData {
      if isCancelled {
        finish(.failure(ProductFailure.cancelled))
        return
      }
      do {
        guard let buffer = try nextBuffer() else {
          input.markAsFinished()
          finish(.success(()))
          return
        }
        guard input.append(buffer) else {
          throw writer.error ?? ProductFailure.unavailable
        }
      } catch {
        finish(.failure(error))
        return
      }
    }
  }

  private func finish(_ outcome: Result<Void, Error>) {
    guard result == nil else { return }
    result = outcome
    if case .failure(let error) = outcome {
      flagLock.lock()
      failureValue = error
      flagLock.unlock()
    }
    reader?.cancelReading()
    reader = nil
    output = nil
    continuation?.resume(with: outcome)
    continuation = nil
  }

  private func startPass() throws {
    let newReader = try AVAssetReader(asset: source.asset)
    let newOutput = AVAssetReaderTrackOutput(track: source.track, outputSettings: Self.readerSettings)
    newOutput.alwaysCopiesSampleData = false
    guard newReader.canAdd(newOutput) else { throw ProductFailure.unavailable }
    newReader.add(newOutput)
    guard newReader.startReading() else { throw newReader.error ?? ProductFailure.unavailable }
    reader = newReader
    output = newOutput
    passFrames = 0
  }

  /// The next buffer to append, or nil once the video length is filled.
  private func nextBuffer() throws -> CMSampleBuffer? {
    while writtenFrames < totalFrames {
      if output == nil { try startPass() }
      guard let currentReader = reader, let currentOutput = output else { throw ProductFailure.unavailable }
      if let sample = currentOutput.copyNextSampleBuffer() {
        if let built = try rebuild(sample) { return built }
        continue
      }
      if currentReader.status == .failed { throw currentReader.error ?? ProductFailure.unavailable }
      // End of this pass: loop the music with a fresh reader.
      reader = nil
      output = nil
      // A pass without any sound would loop forever.
      guard passFrames > 0 else { throw ProductFailure.invalid("The music file has no audio.") }
    }
    reader?.cancelReading()
    reader = nil
    output = nil
    return nil
  }

  /// Copies the PCM samples, scales them by volume and fade, cuts them at
  /// the end of the video and stamps them at the running offset.
  private func rebuild(_ sample: CMSampleBuffer) throws -> CMSampleBuffer? {
    guard let block = CMSampleBufferGetDataBuffer(sample),
          let format = CMSampleBufferGetFormatDescription(sample),
          let description = CMAudioFormatDescriptionGetStreamBasicDescription(format)?.pointee else {
      return nil
    }
    guard description.mFormatID == kAudioFormatLinearPCM, description.mBitsPerChannel == 16,
          abs(description.mSampleRate - Self.sampleRate) < 1 else {
      throw ProductFailure.unavailable
    }
    let channels = max(1, Int(description.mChannelsPerFrame))
    let bytesPerFrame = channels * MemoryLayout<Int16>.size
    let available = min(CMSampleBufferGetNumSamples(sample), CMBlockBufferGetDataLength(block) / bytesPerFrame)
    let remaining = Int(totalFrames - writtenFrames)
    let frameCount = min(available, remaining)
    guard frameCount > 0 else { return nil }
    let byteCount = frameCount * bytesPerFrame

    var samples = [Int16](repeating: 0, count: frameCount * channels)
    let copied = samples.withUnsafeMutableBytes { raw -> OSStatus in
      guard let base = raw.baseAddress else { return -1 }
      return CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: byteCount, destination: base)
    }
    guard copied == 0 else { throw ProductFailure.unavailable }

    let rate = Self.sampleRate
    let firstFrame = writtenFrames
    let volume = source.volume
    let fadeStart = self.fadeStart, fadeLength = self.fadeLength, seconds = self.seconds
    samples.withUnsafeMutableBufferPointer { values in
      for frame in 0..<frameCount {
        let t = Double(firstFrame + Int64(frame)) / rate
        var gain = volume
        if t > fadeStart {
          gain *= Float(max(0, min(1, (seconds - t) / fadeLength)))
        }
        if gain >= 0.9999 { continue }
        let base = frame * channels
        for channel in 0..<channels {
          let scaled = (Float(values[base + channel]) * gain).rounded()
          values[base + channel] = Int16(max(-32768, min(32767, scaled)))
        }
      }
    }

    var newBlock: CMBlockBuffer?
    var status = CMBlockBufferCreateWithMemoryBlock(
      allocator: kCFAllocatorDefault,
      memoryBlock: nil,
      blockLength: byteCount,
      blockAllocator: kCFAllocatorDefault,
      customBlockSource: nil,
      offsetToData: 0,
      dataLength: byteCount,
      flags: kCMBlockBufferAssureMemoryNowFlag,
      blockBufferOut: &newBlock)
    guard status == 0, let filled = newBlock else { throw ProductFailure.unavailable }
    status = samples.withUnsafeBytes { raw -> OSStatus in
      guard let base = raw.baseAddress else { return -1 }
      return CMBlockBufferReplaceDataBytes(
        with: base, blockBuffer: filled, offsetIntoDestination: 0, dataLength: byteCount)
    }
    guard status == 0 else { throw ProductFailure.unavailable }

    var rebuilt: CMSampleBuffer?
    status = CMAudioSampleBufferCreateReadyWithPacketDescriptions(
      allocator: kCFAllocatorDefault,
      dataBuffer: filled,
      formatDescription: format,
      sampleCount: frameCount,
      presentationTimeStamp: CMTime(value: CMTimeValue(firstFrame), timescale: CMTimeScale(rate)),
      packetDescriptions: nil,
      sampleBufferOut: &rebuilt)
    guard status == 0, let stamped = rebuilt else { throw ProductFailure.unavailable }
    writtenFrames += Int64(frameCount)
    passFrames += frameCount
    return stamped
  }
}
