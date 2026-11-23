import CoreGraphics
import CoreImage
import Foundation
import ImageIO
import UIKit
import Vision

// Paste-back of the seller's real product over an AI shot (spec 2026-11-24-urun-degismez.md).
// measure(): where did the model leave the product (Vision mask, or edges in the simulator)?
// apply(): composite the cut-out at a rect, lit and graded like the scene. Nothing here decides
// anything: src/product-lock.ts reads the numbers and picks locked / bbox / ai.
// Own CIContext, own decoder and own error type: the product module's helpers are private.
// All rects are fractions of the image (top-left origin) unless a name says Q (quarter-size pixels).

struct LockFailure: LocalizedError {
  let code: String
  let detail: String
  var errorDescription: String? { "\(code): \(detail)" }
}

@available(iOS 17.0, *)
enum ProductLock {
  // Work in sRGB (not linear) half floats: the gain, lift and grain numbers come from sRGB statistics,
  // and shading above 1 must survive between filters.
  static let context = CIContext(options: [
    .cacheIntermediates: false,
    .workingColorSpace: sRGB,
    .workingFormat: NSNumber(value: CIFormat.RGBAh.rawValue),
  ])
  static let sRGB = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()

  /// One-time QA log: CIDivideBlendMode operand order (0.5 / 0.25 = 2.0 expected), values above 1
  /// surviving, and which bitmap row render(toBitmap:) writes first (255 = row 0 is the top).
  private static let probeOnce: Void = {
    func one(_ v: CGFloat) -> CIImage {
      CIImage(color: CIColor(red: v, green: v, blue: v)).cropped(to: CGRect(x: 0, y: 0, width: 1, height: 1))
    }
    var px = [Float](repeating: 0, count: 4)
    context.render(
      divide(one(0.5), one(0.25)), toBitmap: &px, rowBytes: 16, bounds: CGRect(x: 0, y: 0, width: 1, height: 1),
      format: .RGBAf, colorSpace: nil)
    var rows = [UInt8](repeating: 0, count: 2 * 4)
    let ramp = CIImage(color: CIColor(red: 1, green: 1, blue: 1)).cropped(to: CGRect(x: 0, y: 1, width: 1, height: 1))
      .composited(over: CIImage(color: CIColor(red: 0, green: 0, blue: 0)).cropped(to: CGRect(x: 0, y: 0, width: 1, height: 2)))
    context.render(ramp, toBitmap: &rows, rowBytes: 4, bounds: CGRect(x: 0, y: 0, width: 1, height: 2), format: .RGBA8, colorSpace: nil)
    NSLog("[VidoraLock] probe divide=%.3f row0=%d (255 = row 0 is the top)", px[0], Int(rows[0]))
  }()

  /// Search grid of the alignment: +-6 % of the rect size in 1 % steps, scale 0.94...1.06 in 0.02 steps.
  static let steps = 6
  static let scaleSteps = 3

  /// The cut-out reduced to a rect's size: alpha, luma over mid grey (edges path), straight luma.
  struct Template {
    let w: Int
    let h: Int
    let alpha: [UInt8]
    let luma: [Float]
    let straightLuma: [Float]
    let solidX: [Int]
    let solidY: [Int]
  }

  struct Aligned {
    var rectQ: CGRect
    var score: Double
    var atEdge: Bool
    var iouExpected: Double
  }

  struct RingStats {
    var light: SIMD3<Double>
    var mean: SIMD3<Double>
    var p5: Double
    var spread: Double
    var noise: Double
    var lumaMean: Double
  }

  // MARK: - Decode

  /// Upright pixels of an image file (EXIF applied), never enlarged.
  static func load(_ url: URL) throws -> CGImage {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
      throw LockFailure(code: "product-lock-read", detail: "The image could not be opened.")
    }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let pw = (properties?[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 4096
    let ph = (properties?[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 4096
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: max(pw, ph),
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw LockFailure(code: "product-lock-read", detail: "The image could not be decoded.")
    }
    return image
  }

  /// `img` drawn into an RGBA8 premultiplied buffer of w x h (row 0 = top).
  static func rgba(_ img: CGImage, _ w: Int, _ h: Int) -> [UInt8] {
    var data = [UInt8](repeating: 0, count: w * h * 4)
    data.withUnsafeMutableBytes { raw in
      guard let ctx = CGContext(
        data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return }
      ctx.interpolationQuality = .high
      ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    }
    return data
  }

  static func lumaOf(_ r: Double, _ g: Double, _ b: Double) -> Double { 0.2126 * r + 0.7152 * g + 0.0722 * b }

  static func template(_ cut: CGImage, w: Int, h: Int) -> Template {
    let tw = max(4, w), th = max(4, h)
    let px = rgba(cut, tw, th)
    var alpha = [UInt8](repeating: 0, count: tw * th)
    var luma = [Float](repeating: 0.5, count: tw * th)
    var straight = [Float](repeating: -1, count: tw * th)
    var sx: [Int] = [], sy: [Int] = []
    for i in 0..<(tw * th) {
      let a = Double(px[i * 4 + 3]) / 255
      alpha[i] = px[i * 4 + 3]
      let y = lumaOf(Double(px[i * 4]), Double(px[i * 4 + 1]), Double(px[i * 4 + 2])) / 255
      luma[i] = Float(y + 0.5 * (1 - a))
      if a >= 0.78 { straight[i] = Float(min(1, y / a)) }
      if px[i * 4 + 3] > 127 {
        sx.append(i % tw)
        sy.append(i / tw)
      }
    }
    return Template(w: tw, h: th, alpha: alpha, luma: luma, straightLuma: straight, solidX: sx, solidY: sy)
  }

  // MARK: - Geometry

  /// Same rule as ProductRenderer.drawFrame + fit (single key, yaw 0), as fractions of `frame`.
  static func expectedRect(x: Double, y: Double, scale: Double, cutAspect: Double, frame: CGSize) -> CGRect {
    let W = Double(frame.width), H = Double(frame.height)
    let aspect = max(1e-6, cutAspect)
    let fit = min(1, W * 0.9 / max(1, scale * H * aspect))
    let h = scale * H * fit
    let w = h * aspect
    return CGRect(x: (x * W - w / 2) / W, y: (y * H - h / 2) / H, width: w / W, height: h / H)
  }

  /// Contain-fit in a box (aspect in fraction units): bottom-aligned, centred for "hand".
  static func fitRect(box: CGRect, aspect: Double, kind: String) -> CGRect {
    let a = aspect > 0 ? aspect : 1
    var w = Double(box.width), h = w / a
    if h > Double(box.height) {
      h = Double(box.height)
      w = h * a
    }
    let x = Double(box.minX) + (Double(box.width) - w) / 2
    let y = kind == "hand"
      ? Double(box.minY) + (Double(box.height) - h) / 2
      : Double(box.maxY) - h
    return CGRect(x: x, y: y, width: w, height: h)
  }

  static func quarterRect(_ r: CGRect, qw: Int, qh: Int) -> CGRect {
    CGRect(x: r.minX * Double(qw), y: r.minY * Double(qh), width: r.width * Double(qw), height: r.height * Double(qh))
  }

  // MARK: - Masks

  /// Vision foreground instance mask: the instance with most overlap with `near`, as 0/255 bytes at
  /// quarter size plus its bounding box. nil on failure, always in the simulator.
  static func foregroundMask(_ scene: CGImage, near: CGRect, qw: Int, qh: Int) -> (mask: [UInt8], bbox: CGRect)? {
    #if targetEnvironment(simulator)
    return nil
    #else
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: scene, options: [:])
    do {
      try handler.perform([request])
    } catch {
      NSLog("[VidoraLock] foreground mask failed: %@", String(describing: error))
      return nil
    }
    guard let observation = request.results?.first, !observation.allInstances.isEmpty else { return nil }
    let buffer = observation.instanceMask
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
    let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    guard w > 0, h > 0 else { return nil }
    let ids = observation.allInstances
    let x0 = max(0, Int(Double(near.minX) * Double(w))), x1 = min(w, Int(Double(near.maxX) * Double(w)) + 1)
    let y0 = max(0, Int(Double(near.minY) * Double(h))), y1 = min(h, Int(Double(near.maxY) * Double(h)) + 1)
    var overlap: [Int: Int] = [:]
    if x1 > x0, y1 > y0 {
      for y in y0..<y1 {
        let row = base.advanced(by: y * stride).assumingMemoryBound(to: UInt8.self)
        for x in x0..<x1 {
          let id = Int(row[x])
          if id > 0, ids.contains(id) { overlap[id, default: 0] += 1 }
        }
      }
    }
    guard let best = overlap.max(by: { $0.value < $1.value })?.key else { return nil }
    var mask = [UInt8](repeating: 0, count: qw * qh)
    for qy in 0..<qh {
      let row = base.advanced(by: min(h - 1, qy * h / qh) * stride).assumingMemoryBound(to: UInt8.self)
      for qx in 0..<qw where Int(row[min(w - 1, qx * w / qw)]) == best { mask[qy * qw + qx] = 255 }
    }
    guard let box = boundingBox(mask, qw: qw, qh: qh) else { return nil }
    return (mask, box)
    #endif
  }

  /// Bounding box (fractions) of the mask's rows and columns with at least max(2, 1 % of the width) pixels.
  static func boundingBox(_ mask: [UInt8], qw: Int, qh: Int) -> CGRect? {
    var rows = [Int](repeating: 0, count: qh), cols = [Int](repeating: 0, count: qw)
    for y in 0..<qh {
      for x in 0..<qw where mask[y * qw + x] != 0 {
        rows[y] += 1
        cols[x] += 1
      }
    }
    let need = max(2, Int((0.01 * Double(qw)).rounded(.up)))
    guard let top = rows.firstIndex(where: { $0 >= need }), let bottom = rows.lastIndex(where: { $0 >= need }),
          let left = cols.firstIndex(where: { $0 >= need }), let right = cols.lastIndex(where: { $0 >= need })
    else { return nil }
    return CGRect(
      x: Double(left) / Double(qw), y: Double(top) / Double(qh),
      width: Double(right - left + 1) / Double(qw), height: Double(bottom - top + 1) / Double(qh))
  }

  /// Person segmentation (.balanced) inside `rect`, gated by a YCbCr skin range: 0/255 bytes at
  /// quarter size. nil when it fails or finds nothing (not verified in the simulator).
  static func occluderMask(_ scene: CGImage, sceneQ: [UInt8], rect: CGRect, qw: Int, qh: Int) -> [UInt8]? {
    let request = VNGeneratePersonSegmentationRequest()
    request.qualityLevel = .balanced
    request.outputPixelFormat = kCVPixelFormatType_OneComponent8
    let handler = VNImageRequestHandler(cgImage: scene, options: [:])
    do {
      try handler.perform([request])
    } catch {
      NSLog("[VidoraLock] person mask failed: %@", String(describing: error))
      return nil
    }
    guard let buffer = request.results?.first?.pixelBuffer else { return nil }
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
    let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    guard w > 0, h > 0 else { return nil }
    let box = quarterRect(rect, qw: qw, qh: qh)
    let x0 = max(0, Int(box.minX)), x1 = min(qw, Int(box.maxX) + 1)
    let y0 = max(0, Int(box.minY)), y1 = min(qh, Int(box.maxY) + 1)
    var out = [UInt8](repeating: 0, count: qw * qh)
    var any = false
    guard x1 > x0, y1 > y0 else { return nil }
    for qy in y0..<y1 {
      let row = base.advanced(by: min(h - 1, qy * h / qh) * stride).assumingMemoryBound(to: UInt8.self)
      for qx in x0..<x1 where row[min(w - 1, qx * w / qw)] > 127 {
        let i = (qy * qw + qx) * 4
        let r = Double(sceneQ[i]), g = Double(sceneQ[i + 1]), b = Double(sceneQ[i + 2])
        let cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
        let cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
        if cb >= 77, cb <= 127, cr >= 133, cr <= 173 {
          out[qy * qw + qx] = 255
          any = true
        }
      }
    }
    return any ? out : nil
  }

  static func subtract(_ mask: [UInt8], _ other: [UInt8]?) -> [UInt8] {
    guard let other else { return mask }
    var out = mask
    for i in 0..<out.count where other[i] != 0 { out[i] = 0 }
    return out
  }

  /// 3 x 3 maximum.
  static func dilate(_ m: [UInt8], qw: Int, qh: Int) -> [UInt8] {
    var out = m
    for y in 0..<qh {
      for x in 0..<qw where m[y * qw + x] == 0 {
        var hit = false
        for dy in -1...1 where !hit {
          for dx in -1...1 {
            let nx = x + dx, ny = y + dy
            if nx >= 0, nx < qw, ny >= 0, ny < qh, m[ny * qw + nx] != 0 {
              hit = true
              break
            }
          }
        }
        if hit { out[y * qw + x] = 255 }
      }
    }
    return out
  }

  /// Summed-area table of a 0/255 mask: (qw + 1) x (qh + 1).
  static func integral(_ m: [UInt8], qw: Int, qh: Int) -> [Int32] {
    var t = [Int32](repeating: 0, count: (qw + 1) * (qh + 1))
    for y in 0..<qh {
      var rowSum: Int32 = 0
      for x in 0..<qw {
        if m[y * qw + x] != 0 { rowSum += 1 }
        t[(y + 1) * (qw + 1) + x + 1] = t[y * (qw + 1) + x + 1] + rowSum
      }
    }
    return t
  }

  static func boxSum(_ t: [Int32], qw: Int, qh: Int, x0: Int, y0: Int, x1: Int, y1: Int) -> Int {
    let ax = max(0, min(qw, x0)), bx = max(0, min(qw, x1))
    let ay = max(0, min(qh, y0)), by = max(0, min(qh, y1))
    guard bx > ax, by > ay else { return 0 }
    let s = Int(t[by * (qw + 1) + bx]) - Int(t[ay * (qw + 1) + bx]) - Int(t[by * (qw + 1) + ax]) + Int(t[ay * (qw + 1) + ax])
    return s
  }

  // MARK: - Alignment

  /// Share of `alpha` covered by the mask, with the template's origin at (x0, y0).
  static func coverage(_ tpl: Template, x0: Int, y0: Int, mask: [UInt8], qw: Int, qh: Int) -> Double {
    guard !tpl.solidX.isEmpty else { return 0 }
    var hit = 0
    for k in 0..<tpl.solidX.count {
      let px = x0 + tpl.solidX[k], py = y0 + tpl.solidY[k]
      if px >= 0, px < qw, py >= 0, py < qh, mask[py * qw + px] != 0 { hit += 1 }
    }
    return Double(hit) / Double(tpl.solidX.count)
  }

  /// IoU of the template's alpha and the mask; the mask is counted inside the rect grown by 25 %.
  static func iou(_ tpl: Template, x0: Int, y0: Int, mask: [UInt8], table: [Int32], qw: Int, qh: Int) -> Double {
    let inter = Int((coverage(tpl, x0: x0, y0: y0, mask: mask, qw: qw, qh: qh) * Double(tpl.solidX.count)).rounded())
    let gx = tpl.w / 4, gy = tpl.h / 4
    let total = boxSum(table, qw: qw, qh: qh, x0: x0 - gx, y0: y0 - gy, x1: x0 + tpl.w + gx, y1: y0 + tpl.h + gy)
    let union = tpl.solidX.count + total - inter
    return union > 0 ? Double(inter) / Double(union) : 0
  }

  /// Sobel-free gradient magnitude (central differences) of a luma plane.
  static func gradient(_ l: [Float], w: Int, h: Int) -> [Float] {
    var g = [Float](repeating: 0, count: w * h)
    guard w > 2, h > 2 else { return g }
    for y in 1..<(h - 1) {
      for x in 1..<(w - 1) {
        let gx = l[y * w + x + 1] - l[y * w + x - 1]
        let gy = l[(y + 1) * w + x] - l[(y - 1) * w + x]
        g[y * w + x] = (gx * gx + gy * gy).squareRoot()
      }
    }
    return g
  }

  static func sceneLuma(_ sceneQ: [UInt8], qw: Int, qh: Int) -> [Float] {
    var l = [Float](repeating: 0, count: qw * qh)
    for i in 0..<(qw * qh) {
      l[i] = Float(lumaOf(Double(sceneQ[i * 4]), Double(sceneQ[i * 4 + 1]), Double(sceneQ[i * 4 + 2])) / 255)
    }
    return l
  }

  /// IoU search (mask given: maximise coverage, break ties by IoU) or gradient NCC search (no mask),
  /// at quarter size. `around` and the result are in quarter pixels.
  static func align(
    sceneQ: [UInt8], cutout: CGImage, around: CGRect, mask: [UInt8]?, qw: Int, qh: Int
  ) -> Aligned {
    let span = 2 * steps + 1
    let scaleCount = 2 * scaleSteps + 1
    let cx0 = Double(around.midX), cy0 = Double(around.midY)
    var templates: [Template] = []
    for si in 0..<scaleCount {
      let s = 1 + Double(si - scaleSteps) * 0.02
      templates.append(template(cutout, w: Int((Double(around.width) * s).rounded()), h: Int((Double(around.height) * s).rounded())))
    }
    func origin(_ tpl: Template, _ dxi: Int, _ dyi: Int) -> (Int, Int) {
      let cx = cx0 + Double(dxi) * 0.01 * Double(around.width)
      let cy = cy0 + Double(dyi) * 0.01 * Double(around.height)
      return (Int((cx - Double(tpl.w) / 2).rounded()), Int((cy - Double(tpl.h) / 2).rounded()))
    }
    func edgeCase(_ dxi: Int, _ dyi: Int, _ si: Int) -> Bool {
      abs(dxi) == steps || abs(dyi) == steps || si == 0 || si == scaleCount - 1
    }
    let centre = scaleSteps
    var best = (dx: 0, dy: 0, si: centre, score: -1.0)
    var iouExpected = 0.0

    if let mask {
      let table = integral(mask, qw: qw, qh: qh)
      var cov = [Double](repeating: 0, count: span * span * scaleCount)
      var top = 0.0
      for si in 0..<scaleCount {
        for dyi in -steps...steps {
          for dxi in -steps...steps {
            let (x0, y0) = origin(templates[si], dxi, dyi)
            let c = coverage(templates[si], x0: x0, y0: y0, mask: mask, qw: qw, qh: qh)
            cov[(si * span + dyi + steps) * span + dxi + steps] = c
            top = max(top, c)
          }
        }
      }
      for si in 0..<scaleCount {
        for dyi in -steps...steps {
          for dxi in -steps...steps where cov[(si * span + dyi + steps) * span + dxi + steps] >= top - 0.005 {
            let (x0, y0) = origin(templates[si], dxi, dyi)
            let v = iou(templates[si], x0: x0, y0: y0, mask: mask, table: table, qw: qw, qh: qh)
            // Equal IoU: the candidate nearest the expected rect wins.
            let nearer = abs(dxi) + abs(dyi) + abs(si - centre) < abs(best.dx) + abs(best.dy) + abs(best.si - centre)
            if v > best.score + 1e-9 || (abs(v - best.score) <= 1e-9 && nearer) {
              best = (dxi, dyi, si, v)
            }
          }
        }
      }
      let (ex, ey) = origin(templates[centre], 0, 0)
      iouExpected = iou(templates[centre], x0: ex, y0: ey, mask: mask, table: table, qw: qw, qh: qh)
    } else {
      let grad = gradient(sceneLuma(sceneQ, qw: qw, qh: qh), w: qw, h: qh)
      for si in 0..<scaleCount {
        let tpl = templates[si]
        let tg = gradient(tpl.luma, w: tpl.w, h: tpl.h)
        let n = Double(tpl.w * tpl.h)
        var st = 0.0, stt = 0.0
        for v in tg {
          st += Double(v)
          stt += Double(v) * Double(v)
        }
        let tVar = stt - st * st / n
        for dyi in -steps...steps {
          for dxi in -steps...steps {
            let (x0, y0) = origin(tpl, dxi, dyi)
            guard x0 >= 0, y0 >= 0, x0 + tpl.w <= qw, y0 + tpl.h <= qh, tVar > 1e-9 else { continue }
            var sg = 0.0, sgg = 0.0, sgt = 0.0
            for y in 0..<tpl.h {
              for x in 0..<tpl.w {
                let g = Double(grad[(y0 + y) * qw + x0 + x]), t = Double(tg[y * tpl.w + x])
                sg += g
                sgg += g * g
                sgt += g * t
              }
            }
            let gVar = sgg - sg * sg / n
            guard gVar > 1e-9 else { continue }
            let ncc = (sgt - sg * st / n) / (gVar * tVar).squareRoot()
            if ncc > best.score { best = (dxi, dyi, si, ncc) }
            if dxi == 0, dyi == 0, si == centre { iouExpected = ncc }
          }
        }
      }
    }
    let tpl = templates[best.si]
    let (bx, by) = origin(tpl, best.dx, best.dy)
    return Aligned(
      rectQ: CGRect(x: bx, y: by, width: tpl.w, height: tpl.h), score: max(0, best.score),
      atEdge: best.score < 0 || edgeCase(best.dx, best.dy, best.si), iouExpected: iouExpected)
  }

  /// Share of the template's area where the dilated model mask lies outside the pasted alpha.
  static func ghostShare(dilatedMask: [UInt8], tpl: Template, x0: Int, y0: Int, qw: Int, qh: Int) -> Double {
    var ghost = 0
    for y in 0..<tpl.h {
      for x in 0..<tpl.w where tpl.alpha[y * tpl.w + x] < 128 {
        let px = x0 + x, py = y0 + y
        if px >= 0, px < qw, py >= 0, py < qh, dilatedMask[py * qw + px] != 0 { ghost += 1 }
      }
    }
    return Double(ghost) / Double(tpl.w * tpl.h)
  }

  /// Edges path on a device build: share of the 1 px strip around the alpha that has a strong edge
  /// (the model's own product outline showing next to the paste). A rough estimate.
  static func lumaGhost(sceneQ: [UInt8], tpl: Template, x0: Int, y0: Int, qw: Int, qh: Int) -> Double {
    let grad = gradient(sceneLuma(sceneQ, qw: qw, qh: qh), w: qw, h: qh)
    var strip = 0, strong = 0
    guard tpl.h > 6, tpl.w > 6 else { return 0 }
    // A strip 2-3 quarter px outside the alpha: beyond the gradient support of an edge that sits on it.
    for y in 3..<(tpl.h - 3) {
      for x in 3..<(tpl.w - 3) where tpl.alpha[y * tpl.w + x] < 128 {
        var near = false, touching = false
        for dy in -3...3 {
          for dx in -3...3 where tpl.alpha[(y + dy) * tpl.w + x + dx] >= 128 {
            near = true
            if abs(dy) <= 1, abs(dx) <= 1 { touching = true }
          }
        }
        guard near, !touching else { continue }
        let px = x0 + x, py = y0 + y
        guard px >= 0, px < qw, py >= 0, py < qh else { continue }
        strip += 1
        if grad[py * qw + px] > 0.2 { strong += 1 }
      }
    }
    return strip > 0 ? Double(strong) / Double(strip) : 0
  }

  // MARK: - Light statistics

  /// The annulus 1.05x...1.6x around the rect minus the model's mask: its brightest 20 % approximate the
  /// light colour, the 5th percentile the black point, neighbour differences the noise.
  static func ringStats(sceneQ: [UInt8], rect: CGRect, exclude: [UInt8]?, qw: Int, qh: Int) -> RingStats {
    let inner = quarterRect(rect, qw: qw, qh: qh)
    func grown(_ k: Double) -> CGRect {
      CGRect(
        x: Double(inner.midX) - Double(inner.width) * k / 2, y: Double(inner.midY) - Double(inner.height) * k / 2,
        width: Double(inner.width) * k, height: Double(inner.height) * k)
    }
    let a = grown(1.05), b = grown(1.6)
    var samples: [(y: Double, c: SIMD3<Double>)] = []
    var diffs = 0.0, diffCount = 0
    let x0 = max(0, Int(b.minX)), x1 = min(qw, Int(b.maxX) + 1), y0 = max(0, Int(b.minY)), y1 = min(qh, Int(b.maxY) + 1)
    if x1 > x0, y1 > y0 {
      for y in y0..<y1 {
        var previous: Double?
        for x in x0..<x1 {
          let fx = Double(x) + 0.5, fy = Double(y) + 0.5
          let inside = fx >= Double(a.minX) && fx <= Double(a.maxX) && fy >= Double(a.minY) && fy <= Double(a.maxY)
          if inside || (exclude?[y * qw + x] ?? 0) != 0 {
            previous = nil
            continue
          }
          let i = (y * qw + x) * 4
          let c = SIMD3<Double>(Double(sceneQ[i]), Double(sceneQ[i + 1]), Double(sceneQ[i + 2])) / 255
          let l = lumaOf(c.x, c.y, c.z)
          samples.append((l, c))
          if let p = previous {
            diffs += (l - p) * (l - p)
            diffCount += 1
          }
          previous = l
        }
      }
    }
    guard !samples.isEmpty else {
      return RingStats(light: SIMD3(1, 1, 1), mean: SIMD3(0.5, 0.5, 0.5), p5: 0, spread: 0, noise: 0, lumaMean: 0.5)
    }
    let sorted = samples.sorted { $0.y < $1.y }
    let n = sorted.count
    let top = sorted[Int(Double(n) * 0.8)..<n]
    var light = SIMD3<Double>(0, 0, 0), mean = SIMD3<Double>(0, 0, 0)
    for s in top { light += s.c }
    light /= Double(top.count)
    for s in sorted { mean += s.c }
    mean /= Double(n)
    let p5 = sorted[Int(Double(n - 1) * 0.05)].y, p95 = sorted[Int(Double(n - 1) * 0.95)].y
    let noise = diffCount > 0 ? (diffs / Double(diffCount) / 2).squareRoot() : 0
    return RingStats(light: light, mean: mean, p5: p5, spread: p95 - p5, noise: noise, lumaMean: lumaOf(mean.x, mean.y, mean.z))
  }

  /// 5th percentile of the cut-out's luma and its horizontal-neighbour noise (same definition as the ring's).
  static func cutStats(_ tpl: Template) -> (p5: Double, noise: Double) {
    var values: [Double] = []
    var diffs = 0.0, diffCount = 0
    for y in 0..<tpl.h {
      var previous: Double?
      for x in 0..<tpl.w {
        let v = Double(tpl.straightLuma[y * tpl.w + x])
        if v < 0 {
          previous = nil
          continue
        }
        values.append(v)
        if let p = previous {
          diffs += (v - p) * (v - p)
          diffCount += 1
        }
        previous = v
      }
    }
    guard !values.isEmpty else { return (0, 0) }
    values.sort()
    return (values[Int(Double(values.count - 1) * 0.05)], diffCount > 0 ? (diffs / Double(diffCount) / 2).squareRoot() : 0)
  }

  /// The model's contact shadow is present when the band 0-3 % of the rect height under the alpha's
  /// base is darker than the ring at the same rows outside 1.2x the base width (ratio below 0.92).
  static func hasContactShadow(sceneQ: [UInt8], tpl: Template, x0: Int, y0: Int, qw: Int, qh: Int) -> Bool {
    guard let base = baseSpan(tpl) else { return false }
    let luma = sceneLuma(sceneQ, qw: qw, qh: qh)
    let rows = max(1, Int((0.03 * Double(tpl.h)).rounded()))
    let bottom = y0 + tpl.h
    let baseCentre = Double(x0) + (base.lo + base.hi) / 2
    let halfBase = (base.hi - base.lo) / 2
    var under = 0.0, underN = 0, ring = 0.0, ringN = 0
    for y in bottom..<(bottom + rows) where y >= 0 && y < qh {
      for x in 0..<qw {
        let d = abs(Double(x) + 0.5 - baseCentre)
        if d <= halfBase {
          under += Double(luma[y * qw + x])
          underN += 1
        } else if d > halfBase * 1.2, d <= halfBase * 1.2 + Double(tpl.w) * 0.3 {
          ring += Double(luma[y * qw + x])
          ringN += 1
        }
      }
    }
    guard underN > 0, ringN > 0, ring > 0 else { return false }
    return (under / Double(underN)) / (ring / Double(ringN)) < 0.92
  }

  /// First and last solid column of the lowest rows of the alpha (template pixels).
  static func baseSpan(_ tpl: Template) -> (lo: Double, hi: Double)? {
    for y in stride(from: tpl.h - 1, through: 0, by: -1) {
      var lo = tpl.w, hi = -1
      for x in 0..<tpl.w where tpl.alpha[y * tpl.w + x] > 127 {
        lo = min(lo, x)
        hi = max(hi, x)
      }
      if hi - lo >= 2 { return (Double(lo), Double(hi + 1)) }
    }
    return nil
  }

  // MARK: - measure

  static func rectDictionary(_ r: CGRect) -> [String: Double] {
    ["x": Double(r.minX), "y": Double(r.minY), "width": Double(r.width), "height": Double(r.height)]
  }

  static func measure(_ r: LockMeasureRequest) throws -> [String: Any] {
    let started = Date()
    _ = probeOnce
    let scene = try load(r.scene)
    let cut = try load(r.cutout)
    let W = scene.width, H = scene.height
    let qw = max(16, W / 4), qh = max(16, H / 4)
    let cutAspect = Double(cut.width) / Double(max(1, cut.height))
    let expected = expectedRect(
      x: r.x, y: r.y, scale: r.scale, cutAspect: cutAspect, frame: CGSize(width: W, height: H))
    let sceneQ = rgba(scene, qw, qh)

    var rawMask: [UInt8]?
    var bbox: CGRect?
    if let found = foregroundMask(scene, near: expected, qw: qw, qh: qh) {
      rawMask = found.mask
      bbox = found.bbox
    }
    let grownBox = expected.insetBy(dx: -0.2 * expected.width, dy: -0.2 * expected.height)
    let occluder = r.kind == "hand" && rawMask != nil
      ? occluderMask(scene, sceneQ: sceneQ, rect: grownBox, qw: qw, qh: qh) : nil
    let mask = rawMask.map { subtract($0, occluder) }

    let aligned = align(
      sceneQ: sceneQ, cutout: cut, around: quarterRect(expected, qw: qw, qh: qh), mask: mask, qw: qw, qh: qh)
    let rq = aligned.rectQ
    let refined = CGRect(
      x: Double(rq.minX) / Double(qw), y: Double(rq.minY) / Double(qh),
      width: Double(rq.width) / Double(qw), height: Double(rq.height) / Double(qh))
    let tpl = template(cut, w: Int(rq.width), h: Int(rq.height))

    var ghost = 0.0, ghostBbox = 0.0, iouBbox = 0.0, aspectDelta = 1.0, occluderShare = 0.0
    var bboxValue: Any = NSNull()
    if let rawMask, let mask {
      // Hand: fingers merged into the instance are not ghost; measure on the occluder-subtracted mask.
      let dilated = dilate(r.kind == "hand" ? mask : rawMask, qw: qw, qh: qh)
      ghost = ghostShare(dilatedMask: dilated, tpl: tpl, x0: Int(rq.minX), y0: Int(rq.minY), qw: qw, qh: qh)
      if let bbox {
        bboxValue = rectDictionary(bbox)
        aspectDelta = abs(Double(bbox.width) * Double(W) / (Double(bbox.height) * Double(H)) / max(1e-6, cutAspect) - 1)
        let fitted = fitRect(box: bbox, aspect: cutAspect * Double(H) / Double(W), kind: r.kind)
        let fq = quarterRect(fitted, qw: qw, qh: qh)
        let fitTpl = template(cut, w: Int(fq.width.rounded()), h: Int(fq.height.rounded()))
        let table = integral(mask, qw: qw, qh: qh)
        iouBbox = iou(fitTpl, x0: Int(fq.minX.rounded()), y0: Int(fq.minY.rounded()), mask: mask, table: table, qw: qw, qh: qh)
        ghostBbox = ghostShare(dilatedMask: dilated, tpl: fitTpl, x0: Int(fq.minX.rounded()), y0: Int(fq.minY.rounded()), qw: qw, qh: qh)
      }
      if let occluder, !tpl.solidX.isEmpty {
        var covered = 0
        for k in 0..<tpl.solidX.count {
          let px = Int(rq.minX) + tpl.solidX[k], py = Int(rq.minY) + tpl.solidY[k]
          if px >= 0, px < qw, py >= 0, py < qh, occluder[py * qw + px] != 0 { covered += 1 }
        }
        occluderShare = Double(covered) / Double(tpl.solidX.count)
      }
    }
    var device = false
    #if !targetEnvironment(simulator)
    device = true
    if mask == nil {
      ghost = lumaGhost(sceneQ: sceneQ, tpl: tpl, x0: Int(rq.minX), y0: Int(rq.minY), qw: qw, qh: qh)
    }
    #endif

    let ms = Int(Date().timeIntervalSince(started) * 1000)
    NSLog(
      "[VidoraLock] src=%@ score=%.3f iou0=%.3f ghost=%.3f ms=%ld", mask == nil ? "edges" : "vision",
      aligned.score, aligned.iouExpected, ghost, ms)
    return [
      "maskSource": mask == nil ? "edges" : "vision",
      "expected": rectDictionary(expected),
      "refined": rectDictionary(refined),
      "score": aligned.score,
      "iouExpected": aligned.iouExpected,
      "bbox": bboxValue,
      "iouBbox": iouBbox,
      "aspectDelta": aspectDelta,
      "ghost": ghost,
      "ghostBbox": ghostBbox,
      "occluder": occluderShare,
      "ms": ms,
      "refinedAtEdge": aligned.atEdge,
      "device": device,
    ]
  }

  // MARK: - Core Image helpers

  static func filter(_ name: String, _ image: CIImage, _ params: [String: Any] = [:]) -> CIImage {
    image.applyingFilter(name, parameters: params)
  }

  static func matrix(
    _ image: CIImage, r: [CGFloat], g: [CGFloat], b: [CGFloat], a: [CGFloat], bias: [CGFloat]
  ) -> CIImage {
    filter("CIColorMatrix", image, [
      "inputRVector": CIVector(values: r, count: 4), "inputGVector": CIVector(values: g, count: 4),
      "inputBVector": CIVector(values: b, count: 4), "inputAVector": CIVector(values: a, count: 4),
      "inputBiasVector": CIVector(values: bias, count: 4),
    ])
  }

  /// Luma as an opaque grey, times `scale`.
  static func gray(_ image: CIImage, scale: CGFloat = 1) -> CIImage {
    let row: [CGFloat] = [0.2126 * scale, 0.7152 * scale, 0.0722 * scale, 0]
    return matrix(image, r: row, g: row, b: row, a: [0, 0, 0, 0], bias: [0, 0, 0, 1])
  }

  /// The alpha channel as an opaque grey.
  static func alphaGray(_ image: CIImage) -> CIImage {
    let row: [CGFloat] = [0, 0, 0, 1]
    return matrix(image, r: row, g: row, b: row, a: [0, 0, 0, 0], bias: [0, 0, 0, 1])
  }

  static func scaleGray(_ image: CIImage, _ k: CGFloat) -> CIImage {
    matrix(image, r: [k, 0, 0, 0], g: [0, k, 0, 0], b: [0, 0, k, 0], a: [0, 0, 0, 0], bias: [0, 0, 0, 1])
  }

  static func blur(_ image: CIImage, _ radius: CGFloat, in extent: CGRect) -> CIImage {
    filter("CIGaussianBlur", image.clampedToExtent(), [kCIInputRadiusKey: radius]).cropped(to: extent)
  }

  static func morph(_ name: String, _ image: CIImage, _ radius: CGFloat, in extent: CGRect) -> CIImage {
    filter(name, image.clampedToExtent(), [kCIInputRadiusKey: radius]).cropped(to: extent)
  }

  static func mul(_ a: CIImage, _ b: CIImage) -> CIImage {
    a.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: b])
  }

  /// numerator / denominator (CIDivideBlendMode: background divided by the source).
  static func divide(_ numerator: CIImage, _ denominator: CIImage) -> CIImage {
    denominator.applyingFilter("CIDivideBlendMode", parameters: [kCIInputBackgroundImageKey: numerator])
  }

  static func invert(_ image: CIImage) -> CIImage { filter("CIColorInvert", image) }

  static func clamp(_ image: CIImage, _ lo: CGFloat, _ hi: CGFloat) -> CIImage {
    filter("CIColorClamp", image, [
      "inputMinComponents": CIVector(x: lo, y: lo, z: lo, w: 0),
      "inputMaxComponents": CIVector(x: hi, y: hi, z: hi, w: 1),
    ])
  }

  static func blend(_ top: CIImage, over background: CIImage, mask: CIImage) -> CIImage {
    top.applyingFilter("CIBlendWithMask", parameters: [kCIInputBackgroundImageKey: background, kCIInputMaskImageKey: mask])
  }

  static func lanczos(_ image: CIImage, scale: CGFloat, aspect: CGFloat) -> CIImage {
    filter("CILanczosScaleTransform", image, [kCIInputScaleKey: scale, kCIInputAspectRatioKey: aspect])
  }

  /// 0/255 bytes (quarter size) as an opaque grey CIImage scaled to `size`; raw values, no colour management.
  static func maskImage(_ bytes: [UInt8], qw: Int, qh: Int, size: CGSize) -> CIImage? {
    guard let provider = CGDataProvider(data: Data(bytes) as CFData),
          let cg = CGImage(
            width: qw, height: qh, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: qw,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
            provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    else { return nil }
    let ci = CIImage(cgImage: cg, options: [.colorSpace: NSNull()])
    let scaled = ci.transformed(by: CGAffineTransform(scaleX: size.width / CGFloat(qw), y: size.height / CGFloat(qh)))
    return scaled.cropped(to: CGRect(origin: .zero, size: size))
  }

  /// Normalised convolution of the surroundings (spec 3.3 step 3), push-pull over growing radii:
  /// where `known` is 1 the image is kept; the hole takes blur(image * known) / blur(known).
  static func rimFill(_ scene: CIImage, known: CIImage, extent: CGRect, scale: CGFloat) -> CIImage {
    var filled = scene
    for radius in [96, 32, 8] as [CGFloat] {
      let r = radius * scale
      let num = blur(mul(scene, known), r, in: extent)
      let den = blur(known, r, in: extent)
      let weight = clamp(scaleGray(den, 10), 0, 1)
      let value = divide(num, clamp(den, 0.02, 1))
      filled = blend(value, over: filled, mask: weight)
    }
    return filled
  }

  /// Light direction d = (right third - left third, top third - bottom third) of the shading over the alpha;
  /// below 0.03 counts as overhead (zero vector). y up.
  static func lightDirection(_ shading: CIImage, alpha: CIImage, rect: CGRect) -> CGVector {
    let k = min(1, 48 / max(1, rect.width))
    let w = max(3, Int((rect.width * k).rounded())), h = max(3, Int((rect.height * k).rounded()))
    func render(_ image: CIImage, scale: CGFloat) -> [UInt8] {
      var buf = [UInt8](repeating: 0, count: w * h * 4)
      let small = scaleGray(image, scale)
        .transformed(by: CGAffineTransform(translationX: -rect.minX, y: -rect.minY).concatenating(CGAffineTransform(scaleX: k, y: k)))
      context.render(small, toBitmap: &buf, rowBytes: w * 4, bounds: CGRect(x: 0, y: 0, width: w, height: h), format: .RGBA8, colorSpace: nil)
      return buf
    }
    let s = render(shading, scale: 0.5), a = render(alpha, scale: 1)
    var sums = [Double](repeating: 0, count: 4), counts = [Double](repeating: 0, count: 4)
    for y in 0..<h {
      for x in 0..<w {
        let weight = Double(a[(y * w + x) * 4]) / 255
        guard weight > 0.5 else { continue }
        let v = Double(s[(y * w + x) * 4]) / 255 * 2
        // Row 0 of the bitmap is the bottom of the rect (CI origin bottom-left).
        let third = x * 3 / w
        let band = y * 3 / h
        if third == 0 { sums[0] += v; counts[0] += 1 }
        if third == 2 { sums[1] += v; counts[1] += 1 }
        if band == 0 { sums[2] += v; counts[2] += 1 }
        if band == 2 { sums[3] += v; counts[3] += 1 }
      }
    }
    func mean(_ i: Int) -> Double { counts[i] > 0 ? sums[i] / counts[i] : 1 }
    let dx = mean(1) - mean(0)
    let dy = mean(3) - mean(2)
    return (dx * dx + dy * dy).squareRoot() < 0.03 ? .zero : CGVector(dx: dx, dy: dy)
  }

  /// A white multiply layer with two soft ellipses under the product's base (core + wide), tinted with
  /// the ring colour. `rect` is in Core Image coordinates (y up) at `size`.
  static func contactShadow(
    rect: CGRect, baseWidth: CGFloat, light: CGVector, tint: SIMD3<Double>, opacity: Double, size: CGSize
  ) -> CIImage? {
    let w = Int(size.width), h = Int(size.height)
    guard let ctx = CGContext(
      data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { return nil }
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    let colour = (red: CGFloat(tint.x * 0.35), green: CGFloat(tint.y * 0.35), blue: CGFloat(tint.z * 0.35))
    // Shadow falls away from the light: offset -d * 0.06 * width.
    let cx = rect.midX - light.dx * 0.06 * rect.width
    let cy = rect.minY - light.dy * 0.06 * rect.width
    func blob(rx: CGFloat, ry: CGFloat, alpha: CGFloat, centreY: CGFloat) {
      let stops = [
        CGColor(red: colour.red, green: colour.green, blue: colour.blue, alpha: alpha),
        CGColor(red: colour.red, green: colour.green, blue: colour.blue, alpha: 0),
      ] as CFArray
      guard let gradient = CGGradient(colorsSpace: sRGB, colors: stops, locations: [0, 1]) else { return }
      ctx.saveGState()
      ctx.translateBy(x: cx, y: centreY)
      ctx.scaleBy(x: rx, y: ry)
      ctx.drawRadialGradient(
        gradient, startCenter: .zero, startRadius: 0, endCenter: .zero, endRadius: 1, options: [])
      ctx.restoreGState()
    }
    let o = CGFloat(min(1, max(0, 0.55 * opacity)))
    blob(rx: baseWidth * 0.75, ry: rect.height * 0.05, alpha: o * 0.6, centreY: cy)
    blob(rx: baseWidth * 0.49, ry: rect.height * 0.018, alpha: o, centreY: cy + rect.height * 0.004)
    guard let image = ctx.makeImage() else { return nil }
    return CIImage(cgImage: image)
  }

  // MARK: - apply

  static func apply(_ r: LockApplyRequest) throws -> [String: Any] {
    let started = Date()
    guard let fx = r.rect["x"], let fy = r.rect["y"], let fw = r.rect["width"], let fh = r.rect["height"],
          fw > 0.01, fh > 0.01, fx > -0.5, fy > -0.5, fx + fw < 1.5, fy + fh < 1.5
    else { throw LockFailure(code: "product-lock-invalid", detail: "The rect is missing or out of range.") }
    let scene = try load(r.scene)
    let cut = try load(r.cutout)
    let sw = Double(scene.width), sh = Double(scene.height)
    let qw = max(16, scene.width / 4), qh = max(16, scene.height / 4)
    let rectFrac = CGRect(x: fx, y: fy, width: fw, height: fh)

    // 1. Output size: never past the cut-out's own detail.
    let outScale = CGFloat(max(1, min(r.maxScale, Double(cut.height) / max(1, fh * sh))))
    let size = CGSize(width: (CGFloat(sw) * outScale).rounded(), height: (CGFloat(sh) * outScale).rounded())
    let extent = CGRect(origin: .zero, size: size)
    guard size.width <= 4096, size.height <= 4096 else {
      throw LockFailure(code: "product-lock-size", detail: "The output would be too large.")
    }
    let scene0 = CIImage(cgImage: scene)
    let base = outScale == 1 ? scene0 : lanczos(scene0, scale: outScale, aspect: 1).cropped(to: extent)
    // Core Image origin is bottom-left.
    let R = CGRect(
      x: CGFloat(fx) * size.width, y: size.height - CGFloat(fy + fh) * size.height,
      width: CGFloat(fw) * size.width, height: CGFloat(fh) * size.height)

    // Model product mask and occluder (recomputed: measure and apply are separate calls).
    let sceneQ = rgba(scene, qw, qh)
    let found = foregroundMask(scene, near: rectFrac, qw: qw, qh: qh)
    let occBytes = r.kind == "hand" && found != nil
      ? occluderMask(
        scene, sceneQ: sceneQ, rect: rectFrac.insetBy(dx: -0.2 * rectFrac.width, dy: -0.2 * rectFrac.height), qw: qw, qh: qh)
      : nil
    let aiMask = found.flatMap { maskImage($0.mask, qw: qw, qh: qh, size: size) }
    let occ = occBytes.flatMap { maskImage($0, qw: qw, qh: qh, size: size) }

    // 2. Product pixels at the rect, and their alpha: eroded 1 px, feathered 1 px, fingers in front.
    let cut0 = CIImage(cgImage: cut)
    let sx = R.width / CGFloat(cut.width), sy = R.height / CGFloat(cut.height)
    let placed = lanczos(cut0, scale: sy, aspect: sx / sy).transformed(by: CGAffineTransform(translationX: R.minX, y: R.minY))
    let black = CIImage(color: CIColor(red: 0, green: 0, blue: 0)).cropped(to: extent)
    var alpha = alphaGray(placed).composited(over: black).cropped(to: extent)
    alpha = morph("CIMorphologyMinimum", alpha, outScale, in: extent)
    alpha = blur(alpha, outScale, in: extent)
    if let occ { alpha = mul(alpha, invert(blur(occ, 1.5 * outScale, in: extent))) }
    // The cut-out's colour with the alpha dropped; edge colours run on outside the rect (alpha hides them).
    let product0 = placed.unpremultiplyingAlpha().settingAlphaOne(in: R).clampedToExtent().cropped(to: extent)

    // 3. Rim fill: ghost pixels (locked) or the whole model product (bbox) from the surroundings.
    var filledBase = base
    if let aiMask {
      let grown = morph("CIMorphologyMaximum", aiMask, 2 * outScale, in: extent)
      var hole = r.mode == "bbox" ? grown : mul(grown, invert(alpha))
      // Only what the gate measured: inside the rect (bbox mode: the instance box), never a hand or prop merged in.
      let box = r.mode == "bbox" ? (found?.bbox ?? rectFrac) : rectFrac
      let region = CGRect(
        x: (box.minX - 0.05 * box.width) * size.width,
        y: size.height - (box.maxY + 0.05 * box.height) * size.height,
        width: box.width * 1.1 * size.width, height: box.height * 1.1 * size.height)
      let inRegion = CIImage(color: CIColor(red: 1, green: 1, blue: 1)).cropped(to: region)
        .composited(over: CIImage(color: CIColor(red: 0, green: 0, blue: 0)).cropped(to: extent)).cropped(to: extent)
      hole = mul(hole, inRegion)
      if let occ { hole = mul(hole, invert(occ)) }
      let filled = rimFill(base, known: invert(grown), extent: extent, scale: outScale)
      filledBase = blend(filled, over: base, mask: hole)
    }

    // 4. Shading transfer (low frequency only): the model's light falloff, not its label detail.
    var valid = alpha
    if let aiMask { valid = mul(valid, aiMask) }
    if let occ { valid = mul(valid, invert(occ)) }
    let sigma = 0.04 * R.height
    let numerator = blur(mul(gray(base), valid), sigma, in: extent)
    let denominator = blur(mul(gray(product0), valid), sigma, in: extent)
    let shading = clamp(divide(numerator, clamp(denominator, 0.02, 1)), 0.6, 1.6)
    var product = mul(product0, shading)

    // 5. Light colour: gentle per-channel gain from the ring's brightest pixels.
    let ring = ringStats(sceneQ: sceneQ, rect: rectFrac, exclude: found?.mask, qw: qw, qh: qh)
    let lightLuma = max(0.05, lumaOf(ring.light.x, ring.light.y, ring.light.z))
    func gain(_ c: Double) -> CGFloat { CGFloat(min(1.08, max(0.92, 1 + 0.25 * (c / lightLuma - 1)))) }
    // 7. Black point and grain (matched to the ring), done in the same matrix as the gain.
    let rq = quarterRect(rectFrac, qw: qw, qh: qh)
    let tpl = template(cut, w: Int(rq.width.rounded()), h: Int(rq.height.rounded()))
    let own = cutStats(tpl)
    let lift = CGFloat(min(0.06, 0.5 * max(0, ring.p5 - own.p5)))
    let k = 1 - lift
    product = matrix(
      product, r: [gain(ring.light.x) * k, 0, 0, 0], g: [0, gain(ring.light.y) * k, 0, 0],
      b: [0, 0, gain(ring.light.z) * k, 0], a: [0, 0, 0, 1], bias: [lift, lift, lift, 0])
    let grain = CGFloat(min(0.02, max(0, ring.noise - own.noise)))
    if grain > 0.0005, let noise = CIFilter(name: "CIRandomGenerator")?.outputImage {
      let mono = gray(noise.cropped(to: extent))
      let width = grain * 3.46
      let signed = matrix(
        mono, r: [width, 0, 0, 0], g: [0, width, 0, 0], b: [0, 0, width, 0], a: [0, 0, 0, 1],
        bias: [-width / 2, -width / 2, -width / 2, 0])
      product = signed.applyingFilter("CIAdditionCompositing", parameters: [kCIInputBackgroundImageKey: product])
    }

    // 6. + 8. Light direction and contact shadow (never for held products).
    let direction = lightDirection(shading, alpha: alpha, rect: R)
    var lit = filledBase
    if r.kind != "hand" {
      let present = hasContactShadow(sceneQ: sceneQ, tpl: tpl, x0: Int(rq.minX.rounded()), y0: Int(rq.minY.rounded()), qw: qw, qh: qh)
      if !present, let span = baseSpan(tpl) {
        let baseWidth = CGFloat(span.hi - span.lo) / CGFloat(tpl.w) * R.width
        let contrast = min(1, max(0.3, ring.spread * 2 + 0.3))
        if let shadow = contactShadow(
          rect: R, baseWidth: baseWidth, light: direction, tint: ring.mean, opacity: contrast, size: size)
        {
          lit = mul(shadow, lit)
        }
      }
    }

    // 9. Light wrap: 30 % of the blurred surroundings screened onto a 2.5 px rim.
    let inner = morph("CIMorphologyMinimum", alpha, 2.5 * outScale, in: extent)
    let rim = scaleGray(inner.applyingFilter("CIDifferenceBlendMode", parameters: [kCIInputBackgroundImageKey: alpha]), 0.3)
    let surround = blur(filledBase, 6 * outScale, in: extent)
    let wrapped = surround.applyingFilter("CIScreenBlendMode", parameters: [kCIInputBackgroundImageKey: product])
    product = blend(wrapped, over: product, mask: rim)

    // 10. Out = product * alpha + scene * (1 - alpha), JPEG 0.9, sRGB.
    let out = blend(product.cropped(to: extent), over: lit.cropped(to: extent), mask: alpha).cropped(to: extent)
    guard let cgOut = context.createCGImage(out, from: extent, format: .RGBA8, colorSpace: sRGB) else {
      throw LockFailure(code: "product-lock-render", detail: "The composite could not be rendered.")
    }
    guard let destination = CGImageDestinationCreateWithURL(r.dest as CFURL, "public.jpeg" as CFString, 1, nil) else {
      throw LockFailure(code: "product-lock-write", detail: "The output file could not be created.")
    }
    CGImageDestinationAddImage(destination, cgOut, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
    guard CGImageDestinationFinalize(destination) else {
      throw LockFailure(code: "product-lock-write", detail: "The output file could not be written.")
    }
    let ms = Int(Date().timeIntervalSince(started) * 1000)
    NSLog("[VidoraLock] apply mode=%@ kind=%@ out=%ldx%ld ms=%ld", r.mode, r.kind, cgOut.width, cgOut.height, ms)
    return ["uri": r.dest.absoluteString, "width": cgOut.width, "height": cgOut.height]
  }
}
