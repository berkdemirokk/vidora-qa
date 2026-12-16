import CoreGraphics
import CoreImage
import CoreVideo
import Foundation
import Vision

// Subject masks for the magazine cover template ("Dergi kapağı"): a mask of a whole photo (never
// cropped) so a title can sit behind the person or product. Pure CGImage / CIImage work, so it has
// no dependency on the product module's private types; KareviaProductModule.swift's ProductSubject
// adds the depth and colour methods and writes the file.

/// One subject mask and what found it.
struct SubjectMaskResult {
  /// White = subject, at the photo's size (extent origin at zero).
  let mask: CIImage
  /// "instance", "person", "depth" or "color".
  let method: String
  /// People or objects in the mask (1 for person, depth and colour).
  let instances: Int
  /// The largest instance as fractions of the photo (y down); nil when not known.
  let largest: CGRect?
}

@available(iOS 17.0, *)
enum SubjectMasks {
  // Masks are alpha, not colour: no colour management in or out, so 0.5 stays 0.5.
  static let ciContext = CIContext(options: [
    .cacheIntermediates: false, .workingColorSpace: NSNull(), .outputColorSpace: NSNull(),
  ])

  /// Vision's subject lifting (iOS 17, like Photos): every instance in one mask at the image's size,
  /// not cropped (unlike the cut-out). nil when nothing is found or the request fails (always on the
  /// simulator).
  static func instance(_ image: CGImage) -> SubjectMaskResult? {
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    do {
      try handler.perform([request])
      guard let observation = request.results?.first, !observation.allInstances.isEmpty else { return nil }
      let buffer = try observation.generateScaledMaskForImage(
        forInstances: observation.allInstances, from: handler)
      return SubjectMaskResult(
        mask: CIImage(cvPixelBuffer: buffer), method: "instance",
        instances: observation.allInstances.count, largest: instanceBounds(observation, largestOnly: true))
    } catch {
      NSLog("[VidoraCover] instance mask failed: %@", String(describing: error))
      return nil
    }
  }

  /// The largest instance or all lifted instances, as fractions of the image (y down). The label buffer is small
  /// (UInt8, one label per pixel); rows and columns need at least max(3, 1 % of the width) pixels.
  static func instanceBounds(_ observation: VNInstanceMaskObservation, largestOnly: Bool) -> CGRect? {
    let buffer = observation.instanceMask
    guard CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_OneComponent8,
          CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else { return nil }
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
    let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    guard w > 0, h > 0 else { return nil }
    var best = 0
    if largestOnly {
      let ids = observation.allInstances
      var counts: [Int: Int] = [:]
      for y in 0..<h {
        let row = base.advanced(by: y * stride).assumingMemoryBound(to: UInt8.self)
        for x in 0..<w {
          let id = Int(row[x])
          if id > 0, ids.contains(id) { counts[id, default: 0] += 1 }
        }
      }
      guard let label = counts.max(by: { $0.value < $1.value })?.key else { return nil }
      best = label
    }
    var rows = [Int](repeating: 0, count: h), cols = [Int](repeating: 0, count: w)
    for y in 0..<h {
      let row = base.advanced(by: y * stride).assumingMemoryBound(to: UInt8.self)
      for x in 0..<w where row[x] != 0 && (!largestOnly || Int(row[x]) == best) {
        rows[y] += 1
        cols[x] += 1
      }
    }
    let need = max(3, Int((0.01 * Double(w)).rounded(.up)))
    guard let top = rows.firstIndex(where: { $0 >= need }), let bottom = rows.lastIndex(where: { $0 >= need }),
          let left = cols.firstIndex(where: { $0 >= need }), let right = cols.lastIndex(where: { $0 >= need })
    else { return nil }
    return CGRect(
      x: CGFloat(left) / CGFloat(w), y: CGFloat(top) / CGFloat(h),
      width: CGFloat(right - left + 1) / CGFloat(w), height: CGFloat(bottom - top + 1) / CGFloat(h))
  }

  /// Person segmentation (.accurate), scaled to the image's size. Only for people; nil when it finds
  /// (almost) none or fails.
  static func person(_ image: CGImage) -> SubjectMaskResult? {
    let request = VNGeneratePersonSegmentationRequest()
    request.qualityLevel = .accurate
    request.outputPixelFormat = kCVPixelFormatType_OneComponent8
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    do {
      try handler.perform([request])
      guard let buffer = request.results?.first?.pixelBuffer, share(buffer) > 0.005 else { return nil }
      let raw = CIImage(cvPixelBuffer: buffer)
      guard raw.extent.width > 0, raw.extent.height > 0 else { return nil }
      let sx = CGFloat(image.width) / raw.extent.width, sy = CGFloat(image.height) / raw.extent.height
      var scaled = raw.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
      if let lanczos = CIFilter(name: "CILanczosScaleTransform") {
        lanczos.setValue(raw, forKey: kCIInputImageKey)
        lanczos.setValue(sy, forKey: kCIInputScaleKey)
        lanczos.setValue(sx / sy, forKey: kCIInputAspectRatioKey)
        if let output = lanczos.outputImage { scaled = output }
      }
      let full = CGRect(x: 0, y: 0, width: image.width, height: image.height)
      return SubjectMaskResult(mask: scaled.cropped(to: full), method: "person", instances: 1, largest: nil)
    } catch {
      NSLog("[VidoraCover] person mask failed: %@", String(describing: error))
      return nil
    }
  }

  /// Share (0...1) of an 8-bit one-component buffer above half.
  private static func share(_ buffer: CVPixelBuffer) -> Double {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return 0 }
    let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    guard w > 0, h > 0 else { return 0 }
    var on = 0
    for y in 0..<h {
      let row = base.advanced(by: y * stride).assumingMemoryBound(to: UInt8.self)
      for x in 0..<w where row[x] > 127 { on += 1 }
    }
    return Double(on) / Double(w * h)
  }

  /// The mask after refinement: eroded by 1 px per 1080 px of width (background pixels around the
  /// edge must not bite into the letters), then blurred (sigma 1.2 px per 1080 px, so hair stays
  /// semi-transparent over the text). 8-bit DeviceGray, no alpha, white = subject, at `size`.
  static func refine(_ mask: CIImage, size: CGSize) -> CGImage? {
    let extent = CGRect(origin: .zero, size: size)
    let k = max(0.25, size.width / 1080)
    var image = mask.clampedToExtent()
    if let eroded = CIFilter(name: "CIMorphologyMinimum", parameters: [
      kCIInputImageKey: image,
      kCIInputRadiusKey: max(1, (k).rounded()),
    ])?.outputImage {
      image = eroded
    }
    let blurred = image.applyingGaussianBlur(sigma: 1.2 * Double(k)).cropped(to: extent)
    // Straight to 8-bit gray with a documented colour space (no RGBA pass, no second context).
    return ciContext.createCGImage(
      blurred, from: extent, format: .L8, colorSpace: CGColorSpaceCreateDeviceGray())
  }

  /// `image` as 8-bit gray, `width` x `height`, rows top to bottom (a colour image gives its luma).
  static func gray(_ image: CGImage, width: Int, height: Int) -> [UInt8]? {
    var data = [UInt8](repeating: 0, count: width * height)
    let drawn: Bool = data.withUnsafeMutableBytes { buffer in
      guard let ctx = CGContext(
        data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
      ctx.interpolationQuality = .medium
      ctx.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      return true
    }
    return drawn ? data : nil
  }

  /// What JS needs to place a title without a second native call, measured on a 256 px copy of the
  /// refined mask: top/bottom/left/right of the subject (the largest instance when known; else the
  /// first and last rows and columns with at least max(3, 1 % of the width) subject pixels), the
  /// share of the photo it covers, and a 16 x 20 grid (row-major) of each cell's subject share and
  /// the mean luma of its non-subject pixels (-1 when the cell is all subject).
  static func measure(mask: CGImage, photo: CGImage, largest: CGRect?) -> [String: Any] {
    let cols = 16, rows = 20
    let scale = min(1.0, 256.0 / Double(max(mask.width, mask.height)))
    let w = max(cols, Int((Double(mask.width) * scale).rounded()))
    let h = max(rows, Int((Double(mask.height) * scale).rounded()))
    func round2(_ v: Double) -> Double { (v * 100).rounded() / 100 }
    func round3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
    guard let m = gray(mask, width: w, height: h), let p = gray(photo, width: w, height: h) else {
      return ["top": 0.0, "bottom": 1.0, "left": 0.0, "right": 1.0, "coverage": 0.0,
              "grid": [Double](repeating: 0, count: cols * rows),
              "luma": [Double](repeating: -1, count: cols * rows)]
    }
    var rowCount = [Int](repeating: 0, count: h), colCount = [Int](repeating: 0, count: w)
    var total = 0.0
    for y in 0..<h {
      for x in 0..<w {
        let v = m[y * w + x]
        total += Double(v)
        if v >= 128 {
          rowCount[y] += 1
          colCount[x] += 1
        }
      }
    }
    let need = max(3, Int((0.01 * Double(w)).rounded(.up)))
    var top = 0.0, bottom = 1.0, left = 0.0, right = 1.0
    if let largest {
      top = Double(largest.minY); bottom = Double(largest.maxY)
      left = Double(largest.minX); right = Double(largest.maxX)
    } else if let t = rowCount.firstIndex(where: { $0 >= need }), let b = rowCount.lastIndex(where: { $0 >= need }),
              let l = colCount.firstIndex(where: { $0 >= need }), let r = colCount.lastIndex(where: { $0 >= need }) {
      top = Double(t) / Double(h); bottom = Double(b + 1) / Double(h)
      left = Double(l) / Double(w); right = Double(r + 1) / Double(w)
    }
    var grid = [Double](repeating: 0, count: cols * rows)
    var luma = [Double](repeating: -1, count: cols * rows)
    for row in 0..<rows {
      let y0 = row * h / rows, y1 = max(y0 + 1, (row + 1) * h / rows)
      for col in 0..<cols {
        let x0 = col * w / cols, x1 = max(x0 + 1, (col + 1) * w / cols)
        var subject = 0.0, free = 0.0, lumaSum = 0.0, count = 0.0
        for y in y0..<min(h, y1) {
          for x in x0..<min(w, x1) {
            let a = Double(m[y * w + x]) / 255
            subject += a
            free += 1 - a
            lumaSum += Double(p[y * w + x]) / 255 * (1 - a)
            count += 1
          }
        }
        grid[row * cols + col] = count > 0 ? round2(subject / count) : 0
        luma[row * cols + col] = free >= 1 ? round2(lumaSum / free) : -1
      }
    }
    return [
      "top": round3(top), "bottom": round3(bottom), "left": round3(left), "right": round3(right),
      "coverage": round3(total / (255 * Double(w * h))),
      "grid": grid, "luma": luma,
    ]
  }
}
