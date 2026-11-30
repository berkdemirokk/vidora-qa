import Foundation

// LOOK V2 "photo3d": the pixel maths of the 3D photo shot. Foundation only (no CoreGraphics), so the same
// code compiles on a PC for tests. KareviaProductModule.swift decodes the images, calls `Shot3D.prepare`
// and draws the BGRA frame `PreparedShot3D.render` writes. See docs/photo3d/DESIGN.md.
//
// The model (a software mesh render, as the PC proof's scene.py): camera0 looks down +Z with y down. The
// backdrop is a surface z(U,V) over a canvas that is the frame plus a margin; the product is a second
// surface over its own box. Each output pixel is found on each surface by 3 fixed-point steps of a ray from
// the moving camera. The camera orbits the product's pivot point P (a point at distance 1 on the ray through
// the product box centre) and pushes in, so the product box centre stays on the same pixel.

/// Validated spec values (same names and ranges as ProductShot3DSpec).
struct Shot3DParams {
  var arc = 12.0
  var push = 0.86
  var size = 0.58
  var y = 0.54
  var focus = 0.6
  var shadow = 0.35
  var sweep = 0.4
}

/// Decoded inputs. `photo` is RGBA (4 bytes per pixel, opaque) at the 2048 decode; `cutout` RGBA
/// premultiplied (the file the app made from that photo); `depth` the app's depth grid over the whole
/// photo (0 far ... 1 near); `foreground` an optional full-photo flood-fill mask (255 = not backdrop).
struct Shot3DInput {
  var photo: [UInt8] = []
  var photoW = 0
  var photoH = 0
  /// The film's graded photo (grade.match / grade.sharpen) at the same size: colours come from it, the
  /// cut-out search from `photo`. nil = the photo as decoded.
  var photoColor: [UInt8]? = nil
  var cutout: [UInt8] = []
  var cutW = 0
  var cutH = 0
  var depth: [Float] = []
  var depthW = 0
  var depthH = 0
  var foreground: [UInt8]? = nil
  var fgW = 0
  var fgH = 0
}

/// A shot ready to play: textures and depth surfaces, immutable after `Shot3D.prepare`.
final class PreparedShot3D {
  var width = 0
  var height = 0
  var params = Shot3DParams()
  var canvasW = 0
  var canvasH = 0
  var focal: Float = 1
  var pivotY: Float = 0
  var backdrop: [UInt8] = []
  var backdropBlur: [UInt8] = []
  var blurW = 0
  var blurH = 0
  var reliefConf: Float = 1
  var backdropZ: [Float] = []
  var backdropZW = 0
  var backdropZH = 0
  var product: [UInt8] = []
  var productW = 0
  var productH = 0
  var productZ: [Float] = []
  var productZW = 0
  var productZH = 0
  var rectX: Float = 0
  var rectY: Float = 0
  var rectW: Float = 1
  var rectH: Float = 1
  var summary = ""
  init() {}
}

enum Shot3D {
  static let zp: Float = 1
  /// Distance of the far end of the depth range, as a multiple of `zp` (scene.py FAR).
  static let farFactor: Float = 1.8
  /// Focal length over canvas width: scene.py's 50 mm lens on a 36 mm sensor. The canvas is 1.3 frames
  /// wide, so the focal length is 1.8 frame widths, the proof's 65 mm render lens.
  static let lensFactor: Float = 1.39
  static let marginX: Float = 0.15
  static let marginY: Float = 0.10
  static let step = 8
  static let fieldScale = 4
  /// Camera rise per unit of turn (render: phi = theta * craneRatio).
  static let craneRatio = 0.6
  /// Round 7: product relief depth as a fraction of the box width (was 0.35), and the largest texture
  /// stretch (relative) the relief may cause at the end of the turn.
  static let reliefGain: Float = 0.6
  static let stretchBudget: Float = 0.2
  /// Focus pull: the share of the background blur at the start of the shot; it grows to `focusEnd` at the end.
  static let focusStart: Float = 0.35
  static let focusEnd: Float = 1.25

  // MARK: Pure maths (small, so they can be checked by hand)

  /// Camera angle (radians; positive = the camera is to the right of the product) and distance factor
  /// at eased progress `s` (0...1).
  static func camera(s: Double, arc: Double, push: Double) -> (theta: Double, dist: Double) {
    let e = max(0, min(1, s))
    return ((-arc / 2 + arc * e) * Double.pi / 180, 1 + (push - 1) * e)
  }

  /// Distance of a backdrop point of relative depth `n` (0 far ... 1 near) when the floor at the product's
  /// base (depth `nBase`) is exactly `zp` away: scene.py's 1/(A + B n), rescaled so the base is `zp` even
  /// when `nBase` is below the 0.15 floor of the model, then clamped to 0.45...2.2.
  static func backdropDistance(n: Float, nBase: Float) -> Float {
    let a = 1 / (zp * farFactor)
    let b = (1 / zp - a) / max(nBase, 0.15)
    let raw = 1 / (a + b * n)
    let atBase = 1 / (a + b * nBase)
    return min(2.2, max(0.45, raw * zp / atBase))
  }

  /// Product surface distance: the base row is exactly `zp`, nearer relief comes forward.
  static func productDistance(r: Float, rBase: Float, ext: Float) -> Float {
    zp - ext * (r - rBase)
  }

  /// Contact shadow ellipse (canvas px): centre x, centre y, radii. It starts under the base so no light
  /// line can open between the base and the shadow.
  static func shadowEllipse(baseCenterX: Float, baseRow: Float, bandWidth: Float, boxWidth: Float)
    -> (cx: Float, cy: Float, rx: Float, ry: Float) {
    let rx = 0.55 * bandWidth
    let ry = 0.025 * boxWidth
    return (baseCenterX, baseRow + 0.1 * ry, rx, ry)
  }

  /// Circle of confusion 0...1 of a backdrop point at distance `z` (the product plane is in focus).
  static func confusion(z: Float) -> Float {
    min(1, max(0, abs(1 / z - 1 / zp) * 2.2))
  }

  // MARK: Plane helpers (single-channel Float planes, rows top to bottom)

  static func planeFromBytes(_ d: [UInt8], count: Int, stride: Int, offset: Int) -> [Float] {
    var out = [Float](repeating: 0, count: count)
    d.withUnsafeBufferPointer { s in
      out.withUnsafeMutableBufferPointer { o in
        for i in 0..<count { o[i] = Float(s[i * stride + offset]) }
      }
    }
    return out
  }

  /// Block average by an integer factor.
  static func boxDown(_ a: [Float], _ w: Int, _ h: Int, _ f: Int) -> (a: [Float], w: Int, h: Int) {
    let ow = (w + f - 1) / f, oh = (h + f - 1) / f
    var out = [Float](repeating: 0, count: ow * oh)
    a.withUnsafeBufferPointer { s in
      out.withUnsafeMutableBufferPointer { o in
        for oy in 0..<oh {
          let y0 = oy * f, y1 = min(h, y0 + f)
          for ox in 0..<ow {
            let x0 = ox * f, x1 = min(w, x0 + f)
            var sum: Float = 0
            for y in y0..<y1 { for x in x0..<x1 { sum += s[y * w + x] } }
            o[oy * ow + ox] = sum / Float((y1 - y0) * (x1 - x0))
          }
        }
      }
    }
    return (out, ow, oh)
  }

  @inline(__always)
  static func bilerp(_ p: UnsafePointer<Float>, _ w: Int, _ h: Int, _ x: Float, _ y: Float) -> Float {
    let fx = min(max(x, 0), Float(w - 1)), fy = min(max(y, 0), Float(h - 1))
    let x0 = Int(fx), y0 = Int(fy)
    let x1 = min(x0 + 1, w - 1), y1 = min(y0 + 1, h - 1)
    let tx = fx - Float(x0), ty = fy - Float(y0)
    let a = p[y0 * w + x0], b = p[y0 * w + x1], c = p[y1 * w + x0], d = p[y1 * w + x1]
    let top = a + (b - a) * tx, bottom = c + (d - c) * tx
    return top + (bottom - top) * ty
  }

  /// Area-filtered resize (block average, then bilinear) of one plane.
  static func resample(_ a: [Float], _ sw: Int, _ sh: Int, _ dw: Int, _ dh: Int) -> [Float] {
    if dw == sw && dh == sh { return a }
    var src = a, w = sw, h = sh
    let f = max(1, min(sw / max(1, dw), sh / max(1, dh)))
    if f > 1 {
      let down = boxDown(a, sw, sh, f)
      src = down.a; w = down.w; h = down.h
    }
    var out = [Float](repeating: 0, count: dw * dh)
    let rx = Float(w) / Float(dw), ry = Float(h) / Float(dh)
    src.withUnsafeBufferPointer { s in
      out.withUnsafeMutableBufferPointer { o in
        for y in 0..<dh {
          let sy = (Float(y) + 0.5) * ry - 0.5
          for x in 0..<dw {
            o[y * dw + x] = bilerp(s.baseAddress!, w, h, (Float(x) + 0.5) * rx - 0.5, sy)
          }
        }
      }
    }
    return out
  }

  static func boxH(_ src: [Float], _ w: Int, _ h: Int, _ r: Int) -> [Float] {
    var out = [Float](repeating: 0, count: w * h)
    let inv = 1 / Float(2 * r + 1)
    src.withUnsafeBufferPointer { s in
      out.withUnsafeMutableBufferPointer { o in
        for y in 0..<h {
          let row = y * w
          var sum: Float = 0
          for i in -r...r { sum += s[row + min(w - 1, max(0, i))] }
          for x in 0..<w {
            o[row + x] = sum * inv
            sum += s[row + min(w - 1, x + r + 1)] - s[row + max(0, x - r)]
          }
        }
      }
    }
    return out
  }

  static func boxV(_ src: [Float], _ w: Int, _ h: Int, _ r: Int) -> [Float] {
    var out = [Float](repeating: 0, count: w * h)
    let inv = 1 / Float(2 * r + 1)
    var sums = [Float](repeating: 0, count: w)
    src.withUnsafeBufferPointer { s in
      out.withUnsafeMutableBufferPointer { o in
        for i in -r...r {
          let row = min(h - 1, max(0, i)) * w
          for x in 0..<w { sums[x] += s[row + x] }
        }
        for y in 0..<h {
          let add = min(h - 1, y + r + 1) * w, sub = max(0, y - r) * w
          for x in 0..<w {
            o[y * w + x] = sums[x] * inv
            sums[x] += s[add + x] - s[sub + x]
          }
        }
      }
    }
    return out
  }

  /// Gaussian blur as three box passes per axis (edge clamp).
  static func blur(_ a: [Float], _ w: Int, _ h: Int, sigma: Float) -> [Float] {
    guard sigma > 0.3, w > 2, h > 2 else { return a }
    let r = max(1, Int(((-1 + (1 + 4 * sigma * sigma).squareRoot()) / 2).rounded()))
    var out = a
    for _ in 0..<3 { out = boxH(out, w, h, r) }
    for _ in 0..<3 { out = boxV(out, w, h, r) }
    return out
  }

  /// 1-D Gaussian smoothing of an interleaved profile (`channels` values per sample), edge clamp.
  static func smooth1D(_ a: [Float], channels: Int, sigma: Float) -> [Float] {
    let n = a.count / channels
    guard sigma > 0.5, n > 2 else { return a }
    let r = Int((sigma * 2.5).rounded(.up))
    var k = [Float](repeating: 0, count: 2 * r + 1)
    var total: Float = 0
    for i in -r...r { let v = exp(-Float(i * i) / (2 * sigma * sigma)); k[i + r] = v; total += v }
    var out = [Float](repeating: 0, count: a.count)
    for i in 0..<n {
      for c in 0..<channels {
        var sum: Float = 0
        for j in -r...r { sum += k[j + r] * a[min(n - 1, max(0, i + j)) * channels + c] }
        out[i * channels + c] = sum / total
      }
    }
    return out
  }

  /// Sum over a (2r+1) square window; cells outside the plane count as `outside`.
  static func windowSum(_ a: [Float], _ w: Int, _ h: Int, _ r: Int, outside: Float) -> [Float] {
    var tmp = [Float](repeating: 0, count: w * h)
    var pre = [Float](repeating: 0, count: max(w, h) + 1)
    let span = Float(2 * r + 1)
    for y in 0..<h {
      for x in 0..<w { pre[x + 1] = pre[x] + a[y * w + x] }
      for x in 0..<w {
        let lo = max(0, x - r), hi = min(w - 1, x + r)
        tmp[y * w + x] = pre[hi + 1] - pre[lo] + outside * (span - Float(hi - lo + 1))
      }
    }
    var res = [Float](repeating: 0, count: w * h)
    for x in 0..<w {
      for y in 0..<h { pre[y + 1] = pre[y] + tmp[y * w + x] }
      for y in 0..<h {
        let lo = max(0, y - r), hi = min(h - 1, y + r)
        res[y * w + x] = pre[hi + 1] - pre[lo] + outside * span * (span - Float(hi - lo + 1))
      }
    }
    return res
  }

  /// 0/1 plane grown by a square of radius r.
  static func dilate(_ a: [Float], _ w: Int, _ h: Int, _ r: Int) -> [Float] {
    windowSum(a, w, h, r, outside: 0).map { $0 > 0.5 ? 1 : 0 }
  }

  static func median(_ values: [Float]) -> Float {
    guard !values.isEmpty else { return 0 }
    let s = values.sorted()
    return s[s.count / 2]
  }

  static func percentile(_ values: [Float], _ q: Float) -> Float {
    guard !values.isEmpty else { return 0 }
    let s = values.sorted()
    return s[min(s.count - 1, max(0, Int(q * Float(s.count - 1))))]
  }

  // MARK: Locating the cut-out inside the photo (it has no stored offset)

  struct Match {
    var scale: Float
    var x: Int
    var y: Int
    /// Mean absolute luma difference (0...255) over the cut-out's solid pixels.
    var error: Float
  }

  private struct Template {
    var gray: [Float]
    var w: Int
    var h: Int
    var idx: [Int32]
  }

  private static func template(_ gray: [Float], _ alpha: [Float], _ cw: Int, _ ch: Int,
                               scale: Float, ds: Float, maxSamples: Int) -> Template? {
    let tw = Int((Float(cw) * scale * ds).rounded()), th = Int((Float(ch) * scale * ds).rounded())
    guard tw >= 6, th >= 6 else { return nil }
    // Alpha-weighted grey: transparent pixels (grey 0) must not pull the edge cells toward black.
    let a = resample(alpha, cw, ch, tw, th)
    var g = resample(zip(gray, alpha).map { $0 * $1 }, cw, ch, tw, th)
    for i in 0..<g.count { g[i] = a[i] > 0.02 ? g[i] / a[i] : 0 }
    var idx: [Int32] = []
    idx.reserveCapacity(tw * th)
    for i in 0..<(tw * th) where a[i] > 0.9 { idx.append(Int32(i)) }
    guard idx.count >= 16 else { return nil }
    if idx.count > maxSamples {
      let every = idx.count / maxSamples
      idx = stride(from: 0, to: idx.count, by: every).map { idx[$0] }
    }
    return Template(gray: g, w: tw, h: th, idx: idx)
  }

  private static func sad(_ photo: UnsafePointer<Float>, _ pw: Int, _ t: Template, _ ox: Int, _ oy: Int, limit: Float) -> Float {
    var sum: Float = 0
    let n = t.idx.count
    let cap = limit * Float(n)
    return t.idx.withUnsafeBufferPointer { ix in
      t.gray.withUnsafeBufferPointer { g in
        var i = 0
        while i < n {
          let end = min(n, i + 64)
          while i < end {
            let p = Int(ix[i])
            let ty = p / t.w, tx = p - ty * t.w
            sum += abs(photo[(oy + ty) * pw + ox + tx] - g[p])
            i += 1
          }
          if sum > cap { return Float.greatestFiniteMagnitude }
        }
        return sum / Float(n)
      }
    }
  }

  private static func search(_ photo: [Float], _ pw: Int, _ ph: Int, cutGray: [Float], cutAlpha: [Float],
                             cw: Int, ch: Int, ds: Float, scales: [Float], around: (x: Int, y: Int)?,
                             radius: Int, samples: Int) -> Match? {
    var best: Match? = nil
    for s in scales {
      guard let t = template(cutGray, cutAlpha, cw, ch, scale: s, ds: ds, maxSamples: samples),
            t.w <= pw, t.h <= ph else { continue }
      var xLow = 0, xHigh = pw - t.w, yLow = 0, yHigh = ph - t.h
      if let c = around {
        xLow = max(0, c.x - radius)
        xHigh = min(pw - t.w, c.x + radius)
        yLow = max(0, c.y - radius)
        yHigh = min(ph - t.h, c.y + radius)
      }
      if xLow > xHigh || yLow > yHigh { continue }
      photo.withUnsafeBufferPointer { p in
        for oy in yLow...yHigh {
          for ox in xLow...xHigh {
            let limit = best?.error ?? Float.greatestFiniteMagnitude
            let e = sad(p.baseAddress!, pw, t, ox, oy, limit: limit)
            if e < limit { best = Match(scale: s, x: ox, y: oy, error: e) }
          }
        }
      }
    }
    return best
  }

  /// Finds the cut-out (any scale 0.5...2) in the photo: coarse over every scale and offset at about
  /// 96 px, then refined at 256 px and at full size. Nil if nothing matches within 6 (scale 1) or 12
  /// (other scales; a resized crop is blurrier than the photo) luma levels.
  static func locate(photoGray: [Float], pw: Int, ph: Int, cutGray: [Float], cutAlpha: [Float], cw: Int, ch: Int) -> Match? {
    let long = Float(max(pw, ph))
    let ds0 = min(1, 96 / long), ds1 = min(1, 256 / long)
    let w0 = max(8, Int(Float(pw) * ds0)), h0 = max(8, Int(Float(ph) * ds0))
    let p0 = resample(photoGray, pw, ph, w0, h0)
    let w1 = max(8, Int(Float(pw) * ds1)), h1 = max(8, Int(Float(ph) * ds1))
    let p1 = resample(photoGray, pw, ph, w1, h1)
    let rad1 = Int((ds1 / ds0).rounded(.up)) + 3, rad2 = Int((1 / ds1).rounded(.up)) + 2
    // Scale 1 first: a cut-out made from this very photo is exactly its pixels (limit 6).
    if let s0 = search(p0, w0, h0, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch, ds: ds0,
                       scales: [1], around: nil, radius: 0, samples: 1500) {
      let a1 = (x: Int((Float(s0.x) / ds0 * ds1).rounded()), y: Int((Float(s0.y) / ds0 * ds1).rounded()))
      if let s1 = search(p1, w1, h1, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch, ds: ds1,
                         scales: [1], around: a1, radius: rad1, samples: 3000),
         let s2 = search(photoGray, pw, ph, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch, ds: 1,
                         scales: [1], around: (x: Int((Float(s1.x) / ds1).rounded()), y: Int((Float(s1.y) / ds1).rounded())),
                         radius: max(3, rad2), samples: 12000),
         s2.error < 6 { return s2 }
    }
    // Resized crop (bundled samples): every scale 0.5...2 coarse, then refine.
    let scales0 = stride(from: Float(0.5), through: 2.0, by: 0.02).map { $0 }
    guard let c0 = search(p0, w0, h0, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch, ds: ds0,
                          scales: scales0, around: nil, radius: 0, samples: 1500) else { return nil }
    let scales1 = stride(from: c0.scale - 0.04, through: c0.scale + 0.04, by: 0.01).map { $0 }
    let at1 = (x: Int((Float(c0.x) / ds0 * ds1).rounded()), y: Int((Float(c0.y) / ds0 * ds1).rounded()))
    guard let c1 = search(p1, w1, h1, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch, ds: ds1,
                          scales: scales1, around: at1, radius: rad1, samples: 3000) else { return nil }
    let scales2 = stride(from: c1.scale - 0.008, through: c1.scale + 0.008, by: 0.002).map { $0 }
    let at2 = (x: Int((Float(c1.x) / ds1).rounded()), y: Int((Float(c1.y) / ds1).rounded()))
    guard var c2 = search(photoGray, pw, ph, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch, ds: 1,
                          scales: scales2, around: at2, radius: rad2, samples: 12000) else { return nil }
    // Exactly the photo's own pixels (an unscaled cut-out): snap the scale to 1.
    if abs(c2.scale - 1) <= 0.004,
       let t = template(cutGray, cutAlpha, cw, ch, scale: 1, ds: 1, maxSamples: 12000), t.w <= pw, t.h <= ph {
      let around = (x: c2.x, y: c2.y)
      if let snapped = search(photoGray, pw, ph, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch, ds: 1,
                              scales: [1], around: around, radius: 2, samples: 12000), snapped.error < 6 {
        c2 = snapped
      }
    }
    return c2.error < 12 ? c2 : nil
  }

  // MARK: Mask repair (a cut-out can miss a part, e.g. a lid)

  /// Extra product alpha (0...1 plane, same size) for parts the cut-out missed: foreground, near in depth,
  /// touching the cut-out, above the base row, inside the box grown 25 % up / 15 % sideways. Accepted only
  /// when it adds 2...35 % of the cut-out's area. Nil = no repair.
  static func repair(alpha: [Float], depth: [Float], foreground: [Float], w: Int, h: Int) -> (add: [Float], fraction: Float)? {
    var x0 = w, x1 = 0, y0 = h, y1 = 0
    var area = 0
    var inside: [Float] = []
    for y in 0..<h {
      for x in 0..<w where alpha[y * w + x] > 0.5 {
        x0 = min(x0, x); x1 = max(x1, x + 1); y0 = min(y0, y); y1 = max(y1, y + 1)
        area += 1
        inside.append(depth[y * w + x])
      }
    }
    guard area > 100 else { return nil }
    let wall = median(Array(depth[0..<(w * max(1, h / 5))]))
    let prod = median(inside)
    guard prod - wall > 0.1 else { return nil }
    let cut = wall + 0.5 * (prod - wall)
    let bw = Float(x1 - x0), bh = Float(y1 - y0)
    let rx0 = max(0, x0 - Int(0.15 * bw)), rx1 = min(w, x1 + Int(0.15 * bw))
    let ry0 = max(0, y0 - Int(0.25 * bh)), ry1 = min(h, y1)
    let baseLimit = y1 - Int(0.015 * Float(h))
    var cand = [Bool](repeating: false, count: w * h)
    for y in ry0..<ry1 where y < baseLimit {
      for x in rx0..<rx1 {
        let i = y * w + x
        cand[i] = alpha[i] <= 0.5 && foreground[i] > 0.5 && depth[i] > cut
      }
    }
    // Connected to the cut-out: flood from candidates within 2 % of the short side of it.
    let touch = dilate(alpha.map { $0 > 0.5 ? 1 : 0 }, w, h, max(2, Int(0.02 * Float(min(w, h)))))
    var seen = [Bool](repeating: false, count: w * h)
    var queue: [Int] = []
    for i in 0..<(w * h) where cand[i] && touch[i] > 0.5 { seen[i] = true; queue.append(i) }
    var head = 0
    while head < queue.count {
      let i = queue[head]; head += 1
      let x = i % w, y = i / w
      if x > 0, cand[i - 1], !seen[i - 1] { seen[i - 1] = true; queue.append(i - 1) }
      if x < w - 1, cand[i + 1], !seen[i + 1] { seen[i + 1] = true; queue.append(i + 1) }
      if y > 0, cand[i - w], !seen[i - w] { seen[i - w] = true; queue.append(i - w) }
      if y < h - 1, cand[i + w], !seen[i + w] { seen[i + w] = true; queue.append(i + w) }
    }
    let fraction = Float(queue.count) / Float(area)
    guard fraction >= 0.02, fraction <= 0.35 else { return nil }
    var add = [Float](repeating: 0, count: w * h)
    for i in queue { add[i] = 1 }
    return (blur(add, w, h, sigma: 0.7), fraction)
  }

  // MARK: Hole fill (cheap push-pull; no model)

  /// Fills the unknown pixels (known == 0) of three colour planes by push-pull: a pyramid of the mean of the
  /// known pixels, then each unknown pixel takes the up-sampled coarser level.
  static func pushPull(_ planes: [[Float]], known: [Float], _ w: Int, _ h: Int) -> [[Float]] {
    struct Level {
      var w: Int
      var h: Int
      var sum: [[Float]]
      var weight: [Float]
    }
    var first: [[Float]] = []
    for c in 0..<3 {
      var plane = [Float](repeating: 0, count: w * h)
      for i in 0..<(w * h) { plane[i] = planes[c][i] * known[i] }
      first.append(plane)
    }
    var levels: [Level] = [Level(w: w, h: h, sum: first, weight: known)]
    while min(levels[levels.count - 1].w, levels[levels.count - 1].h) > 8 {
      let l = levels[levels.count - 1]
      let nw = (l.w + 1) / 2, nh = (l.h + 1) / 2
      var s = [[Float]](repeating: [Float](repeating: 0, count: nw * nh), count: 3)
      var wt = [Float](repeating: 0, count: nw * nh)
      for y in 0..<l.h {
        for x in 0..<l.w {
          let i = y * l.w + x, o = (y / 2) * nw + x / 2
          wt[o] += l.weight[i]
          for c in 0..<3 { s[c][o] += l.sum[c][i] }
        }
      }
      levels.append(Level(w: nw, h: nh, sum: s, weight: wt))
    }
    // Coarsest: a plain mean (mid grey if nothing is known).
    var result = [[Float]](repeating: [], count: 3)
    let top = levels[levels.count - 1]
    var total: Float = 0
    for v in top.weight { total += v }
    for c in 0..<3 {
      var sum: Float = 0
      for v in top.sum[c] { sum += v }
      let mean: Float = total > 0 ? sum / total : 128
      var plane = [Float](repeating: mean, count: top.w * top.h)
      for i in 0..<(top.w * top.h) where top.weight[i] > 0 { plane[i] = top.sum[c][i] / top.weight[i] }
      result[c] = plane
    }
    if levels.count >= 2 {
      for li in stride(from: levels.count - 2, through: 0, by: -1) {
        let l = levels[li], coarse = levels[li + 1]
        var next = [[Float]](repeating: [Float](repeating: 0, count: l.w * l.h), count: 3)
        for c in 0..<3 {
          let up = resample(result[c], coarse.w, coarse.h, l.w, l.h)
          for i in 0..<(l.w * l.h) {
            next[c][i] = l.weight[i] > 0 ? l.sum[c][i] / l.weight[i] : up[i]
          }
        }
        result = next
      }
    }
    return result
  }

  // MARK: Edge extension of the backdrop

  /// One side's edge profile: per position along the edge the median (not mean: no product or shadow
  /// pixel pulls it grey) of the outermost 4 % band, skipping the 3 outermost rows (JPEG border lines),
  /// plus the band's brightness trend per pixel going outward.
  struct EdgeProfile {
    var values: [Float]
    var slope: Float
    /// The same profile smoothed wide (15 % of the canvas): far from the edge the extension takes this,
    /// so column-to-column tone in the last photo rows does not run on as stripes.
    var wide: [Float] = []
  }

  /// `along`: samples along the edge; `depthIn`: rows available inward; `at(c, i, j)`: channel c at
  /// position i along the edge, j rows inward from the outermost row.
  static func edgeProfile(along: Int, depthIn: Int, at: (Int, Int, Int) -> Float) -> EdgeProfile {
    let skip = 3
    let band = max(4, Int(0.04 * Float(depthIn)))
    var values = [Float](repeating: 0, count: along * 3)
    var rowMean = [Float](repeating: 0, count: band)
    var column = [Float](repeating: 0, count: band)
    for i in 0..<along {
      for c in 0..<3 {
        for j in 0..<band { column[j] = at(c, i, min(depthIn - 1, skip + j)) }
        values[i * 3 + c] = median(column)
      }
    }
    for j in 0..<band {
      var sum: Float = 0
      for i in stride(from: 0, to: along, by: max(1, along / 64)) {
        sum += 0.2126 * at(0, i, min(depthIn - 1, skip + j)) + 0.7152 * at(1, i, min(depthIn - 1, skip + j))
          + 0.0722 * at(2, i, min(depthIn - 1, skip + j))
      }
      rowMean[j] = sum / Float((along + max(1, along / 64) - 1) / max(1, along / 64))
    }
    // Least squares of luma on the inward row index; going outward the sign flips.
    let n = Float(band)
    let mj = (n - 1) / 2
    let mv = rowMean.reduce(0, +) / n
    var num: Float = 0, den: Float = 0
    for j in 0..<band { num += (Float(j) - mj) * (rowMean[j] - mv); den += (Float(j) - mj) * (Float(j) - mj) }
    return EdgeProfile(values: values, slope: den > 0 ? -num / den : 0)
  }

  /// The extension colour `d` plate pixels outside an edge: the profile plus its trend, which saturates
  /// (tanh over `scale`, 10 % of the canvas) and is clamped to +-6 % luminance: a floor that gets
  /// lighter towards the camera keeps doing so; nothing drifts to grey.
  @inline(__always)
  static func extend(_ p: EdgeProfile, along: Float, c: Int, d: Float, scale: Float) -> Float {
    let n = p.values.count / 3
    let f = min(max(along, 0), Float(n - 1))
    let i0 = Int(f), i1 = min(n - 1, i0 + 1)
    let t = f - Float(i0)
    var base = p.values[i0 * 3 + c] * (1 - t) + p.values[i1 * 3 + c] * t
    if p.wide.count == p.values.count {
      let wideBase = p.wide[i0 * 3 + c] * (1 - t) + p.wide[i1 * 3 + c] * t
      base += (wideBase - base) * smoothstep(0, 0.4 * scale, d)
    }
    // The trend dies away again (d e^(-d/scale) peaks at scale/e): no flat offset panel far out.
    let drift = min(6, max(-6, p.slope * d * exp(-d / scale)))
    return base + drift
  }

  @inline(__always)
  static func smoothstep(_ a: Float, _ b: Float, _ x: Float) -> Float {
    let t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }

  /// Lipschitz limit of a grid: no neighbouring cells differ by more than `maxStep` (4-neighbour chamfer,
  /// lower then upper envelope). Keeps relief cliffs from stretching the texture.
  static func limitSlope(_ z: inout [Float], _ w: Int, _ h: Int, maxStep: Float) {
    guard maxStep > 0, w > 1, h > 1 else { return }
    for sign: Float in [1, -1] {
      var a = z.map { $0 * sign }
      for y in 0..<h { for x in 0..<w {
        let i = y * w + x
        if x > 0 { a[i] = min(a[i], a[i - 1] + maxStep) }
        if y > 0 { a[i] = min(a[i], a[i - w] + maxStep) }
      } }
      for y in stride(from: h - 1, through: 0, by: -1) { for x in stride(from: w - 1, through: 0, by: -1) {
        let i = y * w + x
        if x < w - 1 { a[i] = min(a[i], a[i + 1] + maxStep) }
        if y < h - 1 { a[i] = min(a[i], a[i + w] + maxStep) }
      } }
      z = a.map { $0 * sign }
    }
  }

  /// Background blur gain at eased progress s: shallow at the start, deeper as the camera pushes in.
  static func focusGain(s: Double) -> Float {
    focusStart + (focusEnd - focusStart) * smoothstep(0, 1, Float(max(0, min(1, s))))
  }

  // MARK: Prepare

  static func prepare(_ input: Shot3DInput, params: Shot3DParams, frame: (w: Int, h: Int)) -> (shot: PreparedShot3D?, note: String) {
    let t0 = Date()
    let pw = input.photoW, ph = input.photoH
    guard pw >= 64, ph >= 64, input.photo.count >= pw * ph * 4, input.cutW >= 16, input.cutH >= 16,
          input.cutout.count >= input.cutW * input.cutH * 4, input.depth.count == input.depthW * input.depthH,
          input.depthW >= 8, input.depthH >= 8, frame.w >= 64, frame.h >= 64 else {
      return (nil, "bad input")
    }
    let W = frame.w, H = frame.h
    let colorBytes: [UInt8] = (input.photoColor?.count ?? 0) >= pw * ph * 4 ? input.photoColor! : input.photo
    let cw = input.cutW, ch = input.cutH

    // 1. Where is the cut-out in the photo?
    let photoGray: [Float] = {
      let r = planeFromBytes(input.photo, count: pw * ph, stride: 4, offset: 0)
      let g = planeFromBytes(input.photo, count: pw * ph, stride: 4, offset: 1)
      let b = planeFromBytes(input.photo, count: pw * ph, stride: 4, offset: 2)
      var out = [Float](repeating: 0, count: pw * ph)
      for i in 0..<(pw * ph) { out[i] = 0.2126 * r[i] + 0.7152 * g[i] + 0.0722 * b[i] }
      return out
    }()
    var cutAlpha = planeFromBytes(input.cutout, count: cw * ch, stride: 4, offset: 3)
    for i in 0..<cutAlpha.count { cutAlpha[i] /= 255 }
    var cutGray = [Float](repeating: 0, count: cw * ch)
    for i in 0..<(cw * ch) {
      let a = max(cutAlpha[i], 0.01)
      let r = Float(input.cutout[i * 4]) / a, g = Float(input.cutout[i * 4 + 1]) / a, b = Float(input.cutout[i * 4 + 2]) / a
      cutGray[i] = min(255, 0.2126 * r + 0.7152 * g + 0.0722 * b)
    }
    guard let match = locate(photoGray: photoGray, pw: pw, ph: ph, cutGray: cutGray, cutAlpha: cutAlpha, cw: cw, ch: ch) else {
      return (nil, "cutout not located")
    }
    var alpha = [Float](repeating: 0, count: pw * ph)
    do {
      let tw = Int((Float(cw) * match.scale).rounded()), th = Int((Float(ch) * match.scale).rounded())
      let scaled = resample(cutAlpha, cw, ch, tw, th)
      for y in 0..<th where y + match.y < ph {
        for x in 0..<tw where x + match.x < pw { alpha[(y + match.y) * pw + x + match.x] = scaled[y * tw + x] }
      }
    }

    // 2. Plate: everything at 1024 px long side.
    let q = min(1, 1024 / Float(max(pw, ph)))
    let lw = max(16, Int((Float(pw) * q).rounded())), lh = max(16, Int((Float(ph) * q).rounded()))
    var plate: [[Float]] = (0..<3).map { c in
      resample(planeFromBytes(colorBytes, count: pw * ph, stride: 4, offset: c), pw, ph, lw, lh)
    }
    var depthP = [Float](repeating: 0, count: lw * lh)
    input.depth.withUnsafeBufferPointer { d in
      for y in 0..<lh {
        let sy = (Float(y) + 0.5) / Float(lh) * Float(input.depthH) - 0.5
        for x in 0..<lw {
          depthP[y * lw + x] = bilerp(d.baseAddress!, input.depthW, input.depthH, (Float(x) + 0.5) / Float(lw) * Float(input.depthW) - 0.5, sy)
        }
      }
    }
    var alphaP = resample(alpha, pw, ph, lw, lh)

    // 3. Mask repair.
    var repairFraction: Float = 0
    if let fg = input.foreground, input.fgW >= 16, input.fgH >= 16, fg.count >= input.fgW * input.fgH {
      let fgP = resample(fg.map { Float($0) / 255 }, input.fgW, input.fgH, lw, lh)
      if let fix = repair(alpha: alphaP, depth: depthP, foreground: fgP, w: lw, h: lh) {
        repairFraction = fix.fraction
        let up = resample(fix.add, lw, lh, pw, ph)
        for i in 0..<(pw * ph) { alpha[i] = max(alpha[i], up[i]) }
        alphaP = resample(alpha, pw, ph, lw, lh)
      }
    }

    // 4. Box and guards.
    var bx0 = pw, bx1 = 0, by0 = ph, by1 = 0
    for y in 0..<ph { for x in 0..<pw where alpha[y * pw + x] > 0.5 { bx0 = min(bx0, x); bx1 = max(bx1, x + 1); by0 = min(by0, y); by1 = max(by1, y + 1) } }
    guard bx1 - bx0 >= 32, by1 - by0 >= 32 else { return (nil, "cutout empty") }
    let edgeX = Int(0.01 * Float(pw)), edgeY = Int(0.01 * Float(ph))
    guard bx0 > edgeX, by0 > edgeY, pw - bx1 > edgeX, ph - by1 > edgeY else { return (nil, "product cut by the frame") }
    let boxW = Float(bx1 - bx0), boxH = Float(by1 - by0)

    // 5. Hole and clean plate.
    let sp = min(lw, lh)
    var lx0 = lw, lx1 = 0, ly0 = lh, ly1 = 0
    for y in 0..<lh { for x in 0..<lw where alphaP[y * lw + x] > 0.5 { lx0 = min(lx0, x); lx1 = max(lx1, x + 1); ly0 = min(ly0, y); ly1 = max(ly1, y + 1) } }
    let bin = alphaP.map { $0 > 0.03 ? Float(1) : 0 }
    let holeBig = dilate(bin, lw, lh, max(2, Int((0.015 * Float(sp)).rounded())))
    let holeSmall = dilate(bin, lw, lh, 2)
    let cutRow = ly1 - Int(0.04 * Float(ly1 - ly0))
    var hole = [Float](repeating: 0, count: lw * lh)
    for y in 0..<lh { for x in 0..<lw { hole[y * lw + x] = y >= cutRow ? holeSmall[y * lw + x] : holeBig[y * lw + x] } }
    // Plainness of the ring above the base (a room or a pattern would show the smear). Rows at and below
    // the base row hold the photo's own contact shadow, so they are skipped; the spread is a robust one
    // (median absolute deviation) so a few shadow or reflection pixels do not fail a studio photo.
    do {
      let ringOuter = dilate(hole, lw, lh, max(2, Int((0.03 * Float(sp)).rounded())))
      var ls: [Float] = []
      for y in 0..<min(cutRow, lh) {
        for x in 0..<lw where ringOuter[y * lw + x] > 0.5 && hole[y * lw + x] < 0.5 {
          let i = y * lw + x
          ls.append((0.2126 * plate[0][i] + 0.7152 * plate[1][i] + 0.0722 * plate[2][i]) / 255)
        }
      }
      if ls.count > 50 {
        let m = median(ls)
        let spread = 1.4826 * median(ls.map { abs($0 - m) })
        if spread > 0.07 { return (nil, String(format: "backdrop not plain (spread %.3f)", Double(spread))) }
      }
    }
    let known = hole.map { 1 - $0 }
    var filled = pushPull(plate, known: known, lw, lh)
    // Rows with backdrop on both sides of the hole: straight line between the two (smoothed) edge colours,
    // so a wall/table horizon stays a line instead of the push-pull blob. One-sided rows keep push-pull.
    do {
      let kw = blur(known, lw, lh, sigma: 2)
      let sm: [[Float]] = (0..<3).map { c in
        let v = blur(zip(plate[c], known).map { $0 * $1 }, lw, lh, sigma: 2)
        return (0..<(lw * lh)).map { v[$0] / max(kw[$0], 1e-3) }
      }
      for y in 0..<lh {
        var x = 0
        while x < lw {
          if hole[y * lw + x] < 0.5 { x += 1; continue }
          let a = x
          while x < lw, hole[y * lw + x] >= 0.5 { x += 1 }
          let xl = a - 1, xr = x
          guard xl >= 0, xr < lw else { continue }
          for xi in a..<xr {
            let t = Float(xi - xl) / Float(xr - xl)
            for c in 0..<3 { filled[c][y * lw + xi] = sm[c][y * lw + xl] * (1 - t) + sm[c][y * lw + xr] * t }
          }
        }
      }
    }
    let feather = blur(hole, lw, lh, sigma: 1.5)
    var clean = plate
    for c in 0..<3 {
      for i in 0..<(lw * lh) {
        let b = max(hole[i], feather[i])
        clean[c][i] = plate[c][i] * (1 - b) + filled[c][i] * b
      }
    }
    plate = []

    // 6. Backdrop depth: photo depth, hole rows filled by the row's median, smoothed, re-normalised.
    var nPlate = depthP
    for y in 0..<lh {
      var visible: [Float] = []
      for x in 0..<lw where hole[y * lw + x] < 0.5 { visible.append(depthP[y * lw + x]) }
      if !visible.isEmpty {
        let m = median(visible)
        for x in 0..<lw where hole[y * lw + x] > 0.5 { nPlate[y * lw + x] = m }
      }
    }
    nPlate = blur(nPlate, lw, lh, sigma: 3)
    let lo = percentile(nPlate, 0.02), hi = percentile(nPlate, 0.98)
    let span = max(hi - lo, 0.05)
    for i in 0..<(lw * lh) { nPlate[i] = min(1, max(0, (nPlate[i] - lo) / span)) }

    // 7. Canvas geometry.
    let cvW = Int((Float(W) * (1 + 2 * marginX)).rounded()), cvH = Int((Float(H) * (1 + 2 * marginY)).rounded())
    let my = Float(cvH - H) / 2
    let kRaw = Float(params.size) * Float(W) / boxW
    // Tall products: the box stays inside 70 % of the frame height at the end of the push.
    let k = min(2, kRaw, 0.70 * Float(H) * Float(params.push) / boxH)
    let bcx = Float(bx0 + bx1) / 2, bcy = Float(by0 + by1) / 2
    let ccx = Float(cvW) / 2, ccy = my + Float(params.y) * Float(H)
    let focal = lensFactor * Float(cvW)
    // canvas -> photo -> plate
    @inline(__always) func plateX(_ X: Float) -> Float { ((X + 0.5 - ccx) / k + bcx) * q - 0.5 }
    @inline(__always) func plateY(_ Y: Float) -> Float { ((Y + 0.5 - ccy) / k + bcy) * q - 0.5 }

    // 8. Backdrop texture with extended edges.
    let canvasInPlateX = Float(cvW) / k * q, canvasInPlateY = Float(cvH) / k * q
    let sigmaAlong = max(1, 0.03 * canvasInPlateX)
    func profile(_ side: Int) -> EdgeProfile {
      // 0 top, 1 bottom, 2 left, 3 right
      var out: EdgeProfile
      switch side {
      case 0: out = edgeProfile(along: lw, depthIn: lh) { c, i, j in clean[c][j * lw + i] }
      case 1: out = edgeProfile(along: lw, depthIn: lh) { c, i, j in clean[c][(lh - 1 - j) * lw + i] }
      case 2: out = edgeProfile(along: lh, depthIn: lw) { c, i, j in clean[c][i * lw + j] }
      default: out = edgeProfile(along: lh, depthIn: lw) { c, i, j in clean[c][i * lw + lw - 1 - j] }
      }
      let wideSigma = 0.15 * (side < 2 ? canvasInPlateX : canvasInPlateY)
      out.wide = smooth1D(out.values, channels: 3, sigma: wideSigma)
      out.values = smooth1D(out.values, channels: 3, sigma: sigmaAlong)
      return out
    }
    let profTop = profile(0), profBottom = profile(1), profLeft = profile(2), profRight = profile(3)
    var backdrop = [UInt8](repeating: 255, count: cvW * cvH * 4)
    let bands = (cvH + 15) / 16
    let lwF = Float(lw - 1), lhF = Float(lh - 1)
    // Low-pass plate and its fine detail: outside the photo the low part runs from the edge pixel into the
    // edge profile, and the detail is mirrored across the edge and fades out over 15 % of the canvas.
    let low: [[Float]] = (0..<3).map { blur(clean[$0], lw, lh, sigma: max(1, 0.015 * canvasInPlateX)) }
    // Only texture is mirrored: no detail near the product (its own shadow line would echo below the
    // photo) and no strong edges (clamped to +-8 levels).
    let nearProduct = blur(dilate(hole, lw, lh, max(2, Int((0.04 * Float(sp)).rounded()))), lw, lh, sigma: 0.01 * Float(sp))
    let detail: [[Float]] = (0..<3).map { c in
      (0..<(lw * lh)).map { min(8, max(-8, clean[c][$0] - low[c][$0])) * (1 - nearProduct[$0]) }
    }
    let seamX = 0.02 * canvasInPlateX, seamY = 0.02 * canvasInPlateY
    let fadeX = 0.15 * canvasInPlateX, fadeY = 0.15 * canvasInPlateY
    let inset: Float = 3, rightIn = lwF - 3, bottomIn = lhF - 3
    clean[0].withUnsafeBufferPointer { cr in clean[1].withUnsafeBufferPointer { cg in clean[2].withUnsafeBufferPointer { cb in
    low[0].withUnsafeBufferPointer { l0 in low[1].withUnsafeBufferPointer { l1 in low[2].withUnsafeBufferPointer { l2 in
    detail[0].withUnsafeBufferPointer { d0 in detail[1].withUnsafeBufferPointer { d1 in detail[2].withUnsafeBufferPointer { d2 in
      backdrop.withUnsafeMutableBufferPointer { out in
        let outBase = out.baseAddress!
        let lows = [l0.baseAddress!, l1.baseAddress!, l2.baseAddress!]
        let details = [d0.baseAddress!, d1.baseAddress!, d2.baseAddress!]
        DispatchQueue.concurrentPerform(iterations: bands) { band in
          for Y in (band * 16)..<min(cvH, band * 16 + 16) {
            let py = plateY(Float(Y))
            for X in 0..<cvW {
              let px = plateX(Float(X))
              var rgb: (Float, Float, Float)
              // The photo counts from 3 px inside its border: the outermost rows are JPEG border lines.
              if px >= inset, px <= rightIn, py >= inset, py <= bottomIn {
                rgb = (bilerp(cr.baseAddress!, lw, lh, px, py), bilerp(cg.baseAddress!, lw, lh, px, py), bilerp(cb.baseAddress!, lw, lh, px, py))
              } else {
                let dx = px < inset ? inset - px : (px > rightIn ? px - rightIn : 0)
                let dy = py < inset ? inset - py : (py > bottomIn ? py - bottomIn : 0)
                let ex = min(max(px, inset), rightIn), ey = min(max(py, inset), bottomIn)
                let mxr = min(max(px < inset ? inset + dx : (px > rightIn ? rightIn - dx : px), 0), lwF)
                let myr = min(max(py < inset ? inset + dy : (py > bottomIn ? bottomIn - dy : py), 0), lhF)
                let sx = smoothstep(0, seamX, dx), sy = smoothstep(0, seamY, dy)
                let fade = max(0, 1 - dx / fadeX) * max(0, 1 - dy / fadeY)
                // Corner: vertical weight 1 next to the column below/above the photo (dx = 0), horizontal
                // weight 1 next to its rows (dy = 0), so both seams are continuous.
                let wv: Float = dx > 0 && dy > 0 ? dy / (dx + dy) : (dx > 0 ? 0 : 1)
                @inline(__always) func channel(_ c: Int) -> Float {
                  let edge = bilerp(lows[c], lw, lh, ex, ey)
                  var h: Float = 0, v: Float = 0
                  if wv < 1 {
                    let p = px < 0 ? extend(profLeft, along: py, c: c, d: dx, scale: 0.1 * canvasInPlateX)
                      : extend(profRight, along: py, c: c, d: dx, scale: 0.1 * canvasInPlateX)
                    h = edge + (p - edge) * sx
                  }
                  if wv > 0 {
                    let p = py < 0 ? extend(profTop, along: px, c: c, d: dy, scale: 0.1 * canvasInPlateY)
                      : extend(profBottom, along: px, c: c, d: dy, scale: 0.1 * canvasInPlateY)
                    v = edge + (p - edge) * sy
                  }
                  return h * (1 - wv) + v * wv + (fade > 0 ? bilerp(details[c], lw, lh, mxr, myr) * fade : 0)
                }
                rgb = (channel(0), channel(1), channel(2))
              }
              let o = (Y * cvW + X) * 4
              outBase[o] = UInt8(max(0, min(255, rgb.2 + 0.5)))
              outBase[o + 1] = UInt8(max(0, min(255, rgb.1 + 0.5)))
              outBase[o + 2] = UInt8(max(0, min(255, rgb.0 + 0.5)))
            }
          }
        }
      }
    } } } } } } } } }

    // 9. Backdrop depth grid (nodes every 4 canvas px), blurred, with the floor at the base exactly zp.
    let gw = cvW / fieldScale + 2, gh = cvH / fieldScale + 2
    var nGrid = [Float](repeating: 0, count: gw * gh)
    nPlate.withUnsafeBufferPointer { n in
      for gy in 0..<gh {
        let py = plateY(Float(gy * fieldScale) - 0.5)
        for gx in 0..<gw { nGrid[gy * gw + gx] = bilerp(n.baseAddress!, lw, lh, plateX(Float(gx * fieldScale) - 0.5), py) }
      }
    }
    nGrid = blur(nGrid, gw, gh, sigma: 0.02 * Float(cvW) / Float(fieldScale))
    let baseRowCanvas = ccy + (Float(by1) - bcy) * k
    let baseNode = (x: Int(ccx) / fieldScale, y: min(gh - 1, Int(baseRowCanvas + 0.012 * Float(cvH)) / fieldScale))
    var baseSamples: [Float] = []
    for dx in -3...3 { baseSamples.append(nGrid[baseNode.y * gw + min(gw - 1, max(0, baseNode.x + dx))]) }
    let nBase = median(baseSamples)
    var zGrid = [Float](repeating: 0, count: gw * gh)
    for i in 0..<(gw * gh) { zGrid[i] = backdropDistance(n: nGrid[i], nBase: nBase) }
    // 9b. Floor attach (round 6): under every part of the product the floor keeps the base distance zp for a
    // short stretch (12 % of the box height below the part's lowest solid pixel, 5 % above it), so the sole, the
    // photo's cast shadow and the contact shadow ride with the product instead of stretching away from it.
    do {
      let boxHC = Float(by1 - by0) * k
      let down = 0.12 * boxHC, up = 0.05 * boxHC
      var colY = [Float](repeating: .nan, count: gw)
      for gx in 0..<gw {
        let px = Int(((Float(gx * fieldScale) - ccx) / k + bcx).rounded())
        if px < bx0 || px >= bx1 { continue }
        var y = by1 - 1
        while y >= by0, alpha[y * pw + px] <= 0.5 { y -= 1 }
        if y >= by0 { colY[gx] = ccy + (Float(y) + 1 - bcy) * k }
      }
      var attach = [Float](repeating: 0, count: gw * gh)
      for gy in 0..<gh {
        let Y = Float(gy * fieldScale)
        for gx in 0..<gw where !colY[gx].isNaN {
          let dy = Y - colY[gx]
          attach[gy * gw + gx] = dy >= 0 ? 1 - smoothstep(0, down, dy) : 1 - smoothstep(0, up, -dy)
        }
      }
      attach = blur(attach, gw, gh, sigma: 1.2)
      for i in 0..<(gw * gh) { zGrid[i] = zp + (zGrid[i] - zp) * (1 - attach[i]) }
    }

    // 10. Contact shadow (baked into the backdrop; it rides with the floor).
    let baseRowsStart = by1 - max(2, Int(0.03 * boxH))
    var bandMin = pw, bandMax = 0
    for y in baseRowsStart..<by1 { for x in bx0..<bx1 where alpha[y * pw + x] > 0.5 { bandMin = min(bandMin, x); bandMax = max(bandMax, x) } }
    let ellipse = shadowEllipse(baseCenterX: ccx + (Float(bandMin + bandMax + 1) / 2 - bcx) * k, baseRow: baseRowCanvas,
                                bandWidth: Float(bandMax - bandMin + 1) * k, boxWidth: boxW * k)
    let darkness = Float(params.shadow)
    if darkness > 0.001, ellipse.rx > 2, ellipse.ry > 1 {
      // Core contact line plus a wider, softer ambient ellipse a little in front of the base.
      let arx = ellipse.rx * 0.65 / 0.55, ary = ellipse.ry * 0.07 / 0.025, acy = baseRowCanvas + 0.3 * ary
      // Core: a small Gaussian under the lowest solid pixel of every column that reaches the bottom 5 %
      // of the box, so each touching part (both shoes, a ring's two sides) gets its own contact.
      let sx = 0.02 * boxW * k, sy = 0.012 * boxW * k
      let contactBand = max(2, Int(0.05 * boxH))
      var contacts: [(x: Float, y: Float, w: Float)] = []
      for x in bx0..<bx1 {
        var y = by1 - 1
        while y >= by1 - contactBand, alpha[y * pw + x] <= 0.5 { y -= 1 }
        if y < by1 - contactBand { continue }
        let wgt = 1 - smoothstep(0, Float(contactBand), Float(by1 - 1 - y))
        contacts.append((ccx + (Float(x) + 0.5 - bcx) * k, ccy + (Float(y) + 1 - bcy) * k + 0.3 * sy, wgt))
      }
      // A continuous contact line sums to sqrt(2 pi) sx / spacing: that is 1.
      let lineNorm = k / ((2 * Float.pi).squareRoot() * sx)
      let x0 = max(0, min(Int(ellipse.cx - 3 * arx), Int(ccx + (Float(bx0) - bcx) * k - 3 * sx)))
      let x1 = min(cvW, max(Int(ellipse.cx + 3 * arx), Int(ccx + (Float(bx1) - bcx) * k + 3 * sx)))
      let y0 = max(0, Int(ccy + (Float(by1 - contactBand) - bcy) * k - 3 * sy)), y1 = min(cvH, Int(acy + 3 * ary))
      if x0 < x1, y0 < y1 {
        var core = [Float](repeating: 0, count: (x1 - x0) * (y1 - y0))
        let rx3 = Int(3 * sx) + 1, ry3 = Int(3 * sy) + 1
        for p in contacts {
          let px = Int(p.x), py = Int(p.y)
          for Y in max(y0, py - ry3)..<min(y1, py + ry3) {
            let ey = (Float(Y) + 0.5 - p.y) / sy
            let fy = p.w * exp(-0.5 * ey * ey)
            for X in max(x0, px - rx3)..<min(x1, px + rx3) {
              let ex = (Float(X) + 0.5 - p.x) / sx
              core[(Y - y0) * (x1 - x0) + X - x0] += fy * exp(-0.5 * ex * ex)
            }
          }
        }
        // Round 6: a photo that already shows a shadow here (a dark wedge under the toe) gets less of the baked one,
        // so the two do not stack into a hard dark blob: the darkening fades with how dark the floor already is
        // against the lit floor of this band (its 90th percentile).
        var lumas: [Float] = []
        for Y in stride(from: y0, to: y1, by: 3) {
          for X in stride(from: x0, to: x1, by: 3) {
            let o = (Y * cvW + X) * 4
            lumas.append(Float(Int(backdrop[o]) + Int(backdrop[o + 1]) + Int(backdrop[o + 2])) / 3)
          }
        }
        let lit90 = max(1, percentile(lumas, 0.9))
        for Y in y0..<y1 {
          for X in x0..<x1 {
            let e1 = min(1, core[(Y - y0) * (x1 - x0) + X - x0] * lineNorm)
            let ax = (Float(X) + 0.5 - ellipse.cx) / arx, ay = (Float(Y) + 0.5 - acy) / ary
            let e2 = ax * ax + ay * ay
            let o = (Y * cvW + X) * 4
            let luma = Float(Int(backdrop[o]) + Int(backdrop[o + 1]) + Int(backdrop[o + 2])) / 3
            let lit = smoothstep(0.45, 0.85, luma / lit90)
            let mult = 1 - (1 - (1 - darkness * e1) * (1 - 0.5 * darkness * exp(-2 * e2))) * lit
            for c in 0..<3 { backdrop[o + c] = UInt8(max(0, min(255, Float(backdrop[o + c]) * mult + 0.5))) }
          }
        }
      }
    }

    // 11. Depth of field (round 7): the backdrop stays sharp; a half-size blurred copy is kept and `render`
    // mixes it in by circle of confusion x the focus pull (the background softens as the camera pushes in).
    var backdropBlur: [UInt8] = []
    let blurW = cvW / 2, blurH = cvH / 2
    let blurRadius = Float(params.focus) * 0.012 * Float(W)
    if blurRadius > 0.8 {
      var half: [[Float]] = (0..<3).map { _ in [Float](repeating: 0, count: blurW * blurH) }
      for y in 0..<blurH {
        for x in 0..<blurW {
          for c in 0..<3 {
            let a = Int(backdrop[((2 * y) * cvW + 2 * x) * 4 + c]), b = Int(backdrop[((2 * y) * cvW + 2 * x + 1) * 4 + c])
            let d = Int(backdrop[((2 * y + 1) * cvW + 2 * x) * 4 + c]), e = Int(backdrop[((2 * y + 1) * cvW + 2 * x + 1) * 4 + c])
            half[c][y * blurW + x] = Float(a + b + d + e) / 4
          }
        }
      }
      for c in 0..<3 { half[c] = blur(half[c], blurW, blurH, sigma: blurRadius / 2) }
      backdropBlur = [UInt8](repeating: 255, count: blurW * blurH * 4)
      for i in 0..<(blurW * blurH) {
        for c in 0..<3 { backdropBlur[i * 4 + c] = UInt8(max(0, min(255, half[c][i] + 0.5))) }
      }
    }

    // 12. Product: crop with margin, edge clean-up (erode 1 px, blur 0.7, colour decontamination).
    let m = 6
    // The crop holds every visible alpha (> 0.04), not only the solid box: no square cut through soft edges.
    var ax0 = bx0, ax1 = bx1, ay0 = by0, ay1 = by1
    for y in 0..<ph { for x in 0..<pw where alpha[y * pw + x] > 0.04 { ax0 = min(ax0, x); ax1 = max(ax1, x + 1); ay0 = min(ay0, y); ay1 = max(ay1, y + 1) } }
    let cx0 = max(0, ax0 - m), cy0 = max(0, ay0 - m), cx1 = min(pw, ax1 + m), cy1 = min(ph, ay1 + m)
    let cropW = cx1 - cx0, cropH = cy1 - cy0
    var crop = [Float](repeating: 0, count: cropW * cropH)
    for y in 0..<cropH { for x in 0..<cropW { crop[y * cropW + x] = alpha[(cy0 + y) * pw + cx0 + x] } }
    var eroded = crop
    for y in 0..<cropH {
      for x in 0..<cropW {
        var v: Float = 1
        for dy in -1...1 { for dx in -1...1 {
          v = min(v, crop[min(cropH - 1, max(0, y + dy)) * cropW + min(cropW - 1, max(0, x + dx))])
        } }
        eroded[y * cropW + x] = v
      }
    }
    var cleanAlpha = blur(eroded, cropW, cropH, sigma: 0.7)
    for i in 0..<cleanAlpha.count where cleanAlpha[i] <= 0.04 { cleanAlpha[i] = 0 }
    // Busy backdrop (no flood-fill mask): in the bottom 20 % of the box, pixels that look like the clean
    // plate (the floor seen through glass) become see-through, so parallax cannot drag a floor patch along.
    if input.foreground == nil {
      let fromRow = max(cy0, by1 - Int(0.2 * boxH))
      clean[0].withUnsafeBufferPointer { b0 in clean[1].withUnsafeBufferPointer { b1 in clean[2].withUnsafeBufferPointer { b2 in
        for py in fromRow..<cy1 {
          let qy = Float(py) * q + 0.5 * q - 0.5
          for px in cx0..<cx1 {
            let i = (py - cy0) * cropW + px - cx0
            if cleanAlpha[i] <= 0 { continue }
            let qx = Float(px) * q + 0.5 * q - 0.5
            let o = (py * pw + px) * 4
            let dr = Float(colorBytes[o]) - bilerp(b0.baseAddress!, lw, lh, qx, qy)
            let dg = Float(colorBytes[o + 1]) - bilerp(b1.baseAddress!, lw, lh, qx, qy)
            let db = Float(colorBytes[o + 2]) - bilerp(b2.baseAddress!, lw, lh, qx, qy)
            cleanAlpha[i] *= smoothstep(6, 24, (dr * dr + dg * dg + db * db).squareRoot())
          }
        }
      } } }
    }
    // Base contact, any input: in the bottom 6 % of the box, soft pixels that are the floor itself (bits of
    // cloth or floor the cut-out kept) go; with no mask the bottom 4 % is feathered (no straight alpha cut).
    do {
      let soft = blur(cleanAlpha, cropW, cropH, sigma: 1.5)
      let fromRow = max(cy0, by1 - Int(0.06 * boxH)), featherRow = by1 - Int(0.04 * boxH)
      clean[0].withUnsafeBufferPointer { b0 in clean[1].withUnsafeBufferPointer { b1 in clean[2].withUnsafeBufferPointer { b2 in
        for py in fromRow..<cy1 {
          let qy = Float(py) * q + 0.5 * q - 0.5
          for px in cx0..<cx1 {
            let i = (py - cy0) * cropW + px - cx0
            if input.foreground == nil && py >= featherRow {
              cleanAlpha[i] = min(cleanAlpha[i], soft[i]) * 0.5 + cleanAlpha[i] * 0.5
            }
            if cleanAlpha[i] <= 0 || cleanAlpha[i] >= 0.9 { continue }
            let qx = Float(px) * q + 0.5 * q - 0.5
            let o = (py * pw + px) * 4
            let dr = Float(colorBytes[o]) - bilerp(b0.baseAddress!, lw, lh, qx, qy)
            let dg = Float(colorBytes[o + 1]) - bilerp(b1.baseAddress!, lw, lh, qx, qy)
            let db = Float(colorBytes[o + 2]) - bilerp(b2.baseAddress!, lw, lh, qx, qy)
            cleanAlpha[i] *= smoothstep(4, 10, (dr * dr + dg * dg + db * db).squareRoot())
          }
        }
      } } }
    }
    var premult = [[Float]](repeating: [Float](repeating: 0, count: cropW * cropH), count: 4)
    for c in 0..<3 {
      let channel = planeFromBytes(colorBytes, count: pw * ph, stride: 4, offset: c)
      clean[c].withUnsafeBufferPointer { bgp in
        for y in 0..<cropH {
          let py = Float(cy0 + y) * q + 0.5 * q - 0.5
          for x in 0..<cropW {
            let i = y * cropW + x
            let a = cleanAlpha[i]
            if a <= 0 { continue }
            let C = channel[(cy0 + y) * pw + cx0 + x]
            var F = C
            if a < 0.97 {
              let B = bilerp(bgp.baseAddress!, lw, lh, Float(cx0 + x) * q + 0.5 * q - 0.5, py)
              F = min(255, max(0, (C - (1 - a) * B) / a))
            }
            premult[c][i] = F * a
          }
        }
      }
    }
    for i in 0..<(cropW * cropH) { premult[3][i] = cleanAlpha[i] * 255 }
    let tp = min(1, k / Float(params.push))
    let tw = max(8, Int((Float(cropW) * tp).rounded())), th = max(8, Int((Float(cropH) * tp).rounded()))
    var texture = [UInt8](repeating: 0, count: tw * th * 4)
    for c in 0..<4 {
      let r = resample(premult[c], cropW, cropH, tw, th)
      let target = c == 3 ? 3 : 2 - c   // BGRA bytes
      for i in 0..<(tw * th) { texture[i * 4 + target] = UInt8(max(0, min(255, r[i] + 0.5))) }
    }
    // Premultiplied colour never exceeds alpha.
    for i in 0..<(tw * th) {
      let a = texture[i * 4 + 3]
      for c in 0..<3 where texture[i * 4 + c] > a { texture[i * 4 + c] = a }
    }
    premult = []

    // 13. Product relief grid over the crop rectangle.
    let pgw = max(8, tw / fieldScale), pgh = max(8, th / fieldScale)
    var relief = [Float](repeating: 0, count: pgw * pgh)
    var coverage = resample(cleanAlpha, cropW, cropH, pgw, pgh)
    input.depth.withUnsafeBufferPointer { d in
      for y in 0..<pgh {
        let phy = Float(cy0) + (Float(y) + 0.5) / Float(pgh) * Float(cropH)
        for x in 0..<pgw {
          let phx = Float(cx0) + (Float(x) + 0.5) / Float(pgw) * Float(cropW)
          relief[y * pgw + x] = bilerp(d.baseAddress!, input.depthW, input.depthH,
                                       phx / Float(pw) * Float(input.depthW) - 0.5, phy / Float(ph) * Float(input.depthH) - 0.5)
        }
      }
    }
    var core = coverage.map { $0 > 0.5 ? Float(1) : 0 }
    do {
      // erode the core by one cell
      let grown = windowSum(core, pgw, pgh, 1, outside: 1)
      core = grown.map { $0 > 8.5 ? Float(1) : 0 }
    }
    var insideValues: [Float] = []
    for i in 0..<(pgw * pgh) where core[i] > 0.5 { insideValues.append(relief[i]) }
    var r = [Float](repeating: 0.5, count: pgw * pgh)
    if insideValues.count > 8 {
      let p2 = percentile(insideValues, 0.02), p98 = percentile(insideValues, 0.98)
      if p98 - p2 > 1e-3 {
        var rn = relief.map { min(1, max(0, ($0 - p2) / (p98 - p2))) }
        let sigma = 0.025 * Float(pgw)
        let wsum = blur(core, pgw, pgh, sigma: sigma)
        let vsum = blur(zip(rn, core).map { $0 * $1 }, pgw, pgh, sigma: sigma)
        for i in 0..<(pgw * pgh) where core[i] < 0.5 { rn[i] = vsum[i] / max(wsum[i], 1e-3) }
        rn = blur(rn, pgw, pgh, sigma: 0.5)
        let low = blur(rn, pgw, pgh, sigma: 0.04 * Float(pgw))
        for i in 0..<(pgw * pgh) { r[i] = low[i] + 0.5 * (rn[i] - low[i]) }
      }
    }
    // Relief at the base row: median over the lowest 3 % rows of the solid pixels.
    var rows: [Int] = []
    for y in 0..<pgh { for x in 0..<pgw where coverage[y * pgw + x] > 0.5 { rows.append(y); break } }
    var baseValues: [Float] = []
    if let last = rows.last {
      let from = max(0, last - max(1, Int(0.03 * Float(pgh))))
      for y in from...last { for x in 0..<pgw where coverage[y * pgw + x] > 0.5 { baseValues.append(r[y * pgw + x]) } }
    }
    let rBase = median(baseValues)
    // Base lock (round 6): a column that reaches the base keeps its bottom on the floor plane, so the product
    // moves as a rigid card at its base. The lock is 1 from the column's lowest solid cell down (the sole's soft
    // edge and the cells under it) and fades out over `lockBand` cells above it (14 % of the product's height).
    var lock = [Float](repeating: 0, count: pgw * pgh)
    if let last = rows.last, let first = rows.first {
      let span = last - first + 1
      let lockBand = Float(max(2, Int((0.14 * Float(span)).rounded())))
      let reach = max(1, Int((0.12 * Float(span)).rounded()))
      for x in 0..<pgw {
        var b = -1
        for y in stride(from: pgh - 1, through: 0, by: -1) where coverage[y * pgw + x] > 0.5 { b = y; break }
        if b < 0 || last - b > reach { continue }
        for y in 0..<pgh {
          let t = min(1, max(0, Float(b - y) / lockBand))
          lock[y * pgw + x] = 1 - t * t * (3 - 2 * t)
        }
      }
      lock = blur(lock, pgw, pgh, sigma: 1.5)
    }
    coverage = []
    // Product width in world units at the pivot distance, as the proof's pw_world.
    let boxWidthCanvas = boxW * k
    // Round 7: stronger relief (0.35 -> reliefGain), scaled by the depth map's confidence (how much depth the
    // model found inside the product: a flat-looking estimate is not amplified), and the surface slope is
    // limited so that the texture stretches by at most `stretchBudget` at the turn's end (no rubber skin).
    var conf: Float = 1
    if insideValues.count > 8 {
      conf = min(1, max(0.3, (percentile(insideValues, 0.98) - percentile(insideValues, 0.02)) / 0.3))
    }
    let extent = reliefGain * (0.5 + 0.5 * conf) * boxWidthCanvas / focal * zp
    var zProd = [Float](repeating: zp, count: pgw * pgh)
    for i in 0..<(pgw * pgh) { zProd[i] = zp + (productDistance(r: r[i], rBase: rBase, ext: extent) - zp) * (1 - lock[i]) }
    let cellWorld = (Float(cropW) * k / Float(pgw)) / focal * zp
    let halfTurn = abs(params.arc) / 2 * Double.pi / 180
    let slopeMax = stretchBudget / Float(tan(halfTurn * (1 + Double(craneRatio) * Double(craneRatio)).squareRoot()))
    limitSlope(&zProd, pgw, pgh, maxStep: slopeMax * cellWorld)

    // 14. Assemble.
    let shot = PreparedShot3D()
    shot.width = W
    shot.height = H
    shot.params = params
    shot.canvasW = cvW
    shot.canvasH = cvH
    shot.focal = focal
    shot.pivotY = zp * (Float(params.y) * Float(H) - Float(H) / 2) / focal
    shot.backdrop = backdrop
    shot.backdropBlur = backdropBlur
    shot.blurW = blurW
    shot.blurH = blurH
    shot.reliefConf = conf
    shot.backdropZ = zGrid
    shot.backdropZW = gw
    shot.backdropZH = gh
    shot.product = texture
    shot.productW = tw
    shot.productH = th
    shot.productZ = zProd
    shot.productZW = pgw
    shot.productZH = pgh
    shot.rectX = ccx + (Float(cx0) - bcx) * k
    shot.rectY = ccy + (Float(cy0) - bcy) * k
    shot.rectW = Float(cropW) * k
    shot.rectH = Float(cropH) * k
    let ms = Int(Date().timeIntervalSince(t0) * 1000)
    shot.summary = String(format: "match=%.1f scale=%.3f repairAdd=%.3f canvas=%ldx%ld k=%.2f%@ nBase=%.2f ms=%ld",
                          Double(match.error), Double(match.scale), Double(repairFraction), cvW, cvH, Double(k),
                          kRaw > 2 ? " (capped)" : "", Double(nBase), ms)
    return (shot, shot.summary)
  }

  // MARK: Render one frame

  @inline(__always)
  static func blend4(_ a: UInt8, _ b: UInt8, _ c: UInt8, _ d: UInt8, _ wa: Float, _ wb: Float, _ wc: Float, _ wd: Float) -> Float {
    let top = Float(a) * wa + Float(b) * wb
    let bottom = Float(c) * wc + Float(d) * wd
    return top + bottom
  }

  /// Writes the frame (BGRA, premultiplied, opaque, rows top to bottom, W x H x 4 bytes) at eased
  /// progress `s` (camera) and linear progress `u` (light sweep).
  static func render(_ shot: PreparedShot3D, into out: UnsafeMutablePointer<UInt8>, s: Double, u: Double, arc: Double, sweep: Double) {
    let W = shot.width, H = shot.height
    let cam = camera(s: s, arc: arc, push: shot.params.push)
    let c = Float(cos(cam.theta)), sn = Float(sin(cam.theta)), d = Float(cam.dist)
    // The orbit also rises by half the turn (a diagonal crane): on a plain wall-and-table photo the
    // sideways shift of the wall is invisible, the horizon moving against the product is what reads.
    let phi = cam.theta * craneRatio
    let cp = Float(cos(phi)), sp = Float(sin(phi))
    // C = P - d R P, P = (0, pivotY, zp); R = Ry(theta) Rx(phi), Ry rows (c,0,-s) (0,1,0) (s,0,c),
    // Rx rows (1,0,0) (0,cp,sp) (0,-sp,cp) (phi > 0: the camera is above); the camera turns by R.
    let Px: Float = 0, Py = shot.pivotY, Pz = zp
    let rpy = cp * Py + sp * Pz, rpz = -sp * Py + cp * Pz
    let Cx = Px - d * (c * Px - sn * rpz), Cy = Py - d * rpy, Cz = Pz - d * (sn * Px + c * rpz)
    let F = shot.focal
    let cvW = shot.canvasW, cvH = shot.canvasH
    let ppx = Float(cvW) / 2, ppy = (Float(cvH) - Float(H)) / 2 + Float(H) / 2
    let gw = (W - 1) / step + 2, gh = (H - 1) / step + 2
    var bU = [Float](repeating: 0, count: gw * gh)
    var bV = bU
    var pU = bU
    var pV = bU
    var cocG = bU
    let rx = shot.rectX, ry = shot.rectY, rw = shot.rectW, rh = shot.rectH
    shot.backdropZ.withUnsafeBufferPointer { zb in
      shot.productZ.withUnsafeBufferPointer { zq in
        for gy in 0..<gh {
          let yp = Float(gy * step) + 0.5
          let dy = (yp - Float(H) / 2) / F
          for gx in 0..<gw {
            let xp = Float(gx * step) + 0.5
            let dx = (xp - Float(W) / 2) / F
            let vy = cp * dy + sp, vz = -sp * dy + cp
            let dirx = c * dx - sn * vz, diry = vy, dirz = sn * dx + c * vz
            var zg = zp
            var U: Float = 0, V: Float = 0
            for it in 0..<4 {
              let t = (zg - Cz) / dirz
              U = F * (Cx + t * dirx) / zg + ppx
              V = F * (Cy + t * diry) / zg + ppy
              if it < 3 { zg = bilerp(zb.baseAddress!, shot.backdropZW, shot.backdropZH, U / Float(fieldScale), V / Float(fieldScale)) }
            }
            bU[gy * gw + gx] = U; bV[gy * gw + gx] = V
            cocG[gy * gw + gx] = confusion(z: bilerp(zb.baseAddress!, shot.backdropZW, shot.backdropZH, U / Float(fieldScale), V / Float(fieldScale)))
            zg = zp
            for it in 0..<4 {
              let t = (zg - Cz) / dirz
              U = F * (Cx + t * dirx) / zg + ppx
              V = F * (Cy + t * diry) / zg + ppy
              if it < 3 {
                zg = bilerp(zq.baseAddress!, shot.productZW, shot.productZH,
                            (U - rx) / rw * Float(shot.productZW - 1), (V - ry) / rh * Float(shot.productZH - 1))
              }
            }
            pU[gy * gw + gx] = U; pV[gy * gw + gx] = V
          }
        }
      }
    }
    // Cells that can show the product.
    var active = [Bool](repeating: false, count: gw * gh)
    let slack: Float = 8
    let corners: [Int] = [0, 1, gw, gw + 1]
    for gy in 0..<(gh - 1) {
      for gx in 0..<(gw - 1) {
        var hit = false
        for offset in corners {
          let i = gy * gw + gx + offset
          if pU[i] >= rx - slack, pU[i] <= rx + rw + slack, pV[i] >= ry - slack, pV[i] <= ry + rh + slack { hit = true }
        }
        active[gy * gw + gx] = hit
      }
    }
    let pull = shot.backdropBlur.isEmpty ? 0 : focusGain(s: s)
    let sweepOffset = Float(-0.6 + 2.5 * max(0, min(1, u)))
    let sweepAmount = Float(sweep)
    let tw = shot.productW, th = shot.productH
    let bands = (H + 15) / 16
    let blurW = shot.blurW, blurH = shot.blurH
    shot.backdrop.withUnsafeBufferPointer { bgBuf in
     shot.backdropBlur.withUnsafeBufferPointer { blBuf in
      shot.product.withUnsafeBufferPointer { prBuf in
        let bg = bgBuf.baseAddress!, pr = prBuf.baseAddress!
        DispatchQueue.concurrentPerform(iterations: bands) { band in
          for y in (band * 16)..<min(H, band * 16 + 16) {
            let gy = y / step
            let fy = Float(y - gy * step) / Float(step)
            for x in 0..<W {
              let gx = x / step
              let fx = Float(x - gx * step) / Float(step)
              let i00 = gy * gw + gx, i10 = i00 + 1, i01 = i00 + gw, i11 = i01 + 1
              let w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy
              let U = bU[i00] * w00 + bU[i10] * w10 + bU[i01] * w01 + bU[i11] * w11
              let V = bV[i00] * w00 + bV[i10] * w10 + bV[i01] * w01 + bV[i11] * w11
              // Backdrop: bilinear, edge clamp.
              let sx = min(max(U - 0.5, 0), Float(cvW - 1)), sy = min(max(V - 0.5, 0), Float(cvH - 1))
              let x0 = Int(sx), y0 = Int(sy)
              let x1 = min(x0 + 1, cvW - 1), y1 = min(y0 + 1, cvH - 1)
              let tx = sx - Float(x0), ty = sy - Float(y0)
              let o00 = (y0 * cvW + x0) * 4, o10 = (y0 * cvW + x1) * 4, o01 = (y1 * cvW + x0) * 4, o11 = (y1 * cvW + x1) * 4
              var cb: Float = 0, cg: Float = 0, cr: Float = 0
              do {
                let k00 = (1 - tx) * (1 - ty), k10 = tx * (1 - ty), k01 = (1 - tx) * ty, k11 = tx * ty
                cb = blend4(bg[o00], bg[o10], bg[o01], bg[o11], k00, k10, k01, k11)
                cg = blend4(bg[o00 + 1], bg[o10 + 1], bg[o01 + 1], bg[o11 + 1], k00, k10, k01, k11)
                cr = blend4(bg[o00 + 2], bg[o10 + 2], bg[o01 + 2], bg[o11 + 2], k00, k10, k01, k11)
              }
              let coc = min(1, (cocG[i00] * w00 + cocG[i10] * w10 + cocG[i01] * w01 + cocG[i11] * w11) * pull)
              if coc > 0.01, let bl = blBuf.baseAddress {
                // Background softened by the focus pull: half-size blurred copy, bilinear.
                let hx = min(max(U * 0.5 - 0.5, 0), Float(blurW - 1)), hy = min(max(V * 0.5 - 0.5, 0), Float(blurH - 1))
                let a0 = Int(hx), b0 = Int(hy), a1 = min(a0 + 1, blurW - 1), b1 = min(b0 + 1, blurH - 1)
                let fx2 = hx - Float(a0), fy2 = hy - Float(b0)
                let q00 = (b0 * blurW + a0) * 4, q10 = (b0 * blurW + a1) * 4, q01 = (b1 * blurW + a0) * 4, q11 = (b1 * blurW + a1) * 4
                let k00 = (1 - fx2) * (1 - fy2), k10 = fx2 * (1 - fy2), k01 = (1 - fx2) * fy2, k11 = fx2 * fy2
                cb += (blend4(bl[q00], bl[q10], bl[q01], bl[q11], k00, k10, k01, k11) - cb) * coc
                cg += (blend4(bl[q00 + 1], bl[q10 + 1], bl[q01 + 1], bl[q11 + 1], k00, k10, k01, k11) - cg) * coc
                cr += (blend4(bl[q00 + 2], bl[q10 + 2], bl[q01 + 2], bl[q11 + 2], k00, k10, k01, k11) - cr) * coc
              }
              if active[i00] {
                let PU = pU[i00] * w00 + pU[i10] * w10 + pU[i01] * w01 + pU[i11] * w11
                let PV = pV[i00] * w00 + pV[i10] * w10 + pV[i01] * w01 + pV[i11] * w11
                let uu = (PU - rx) / rw, vv = (PV - ry) / rh
                if uu >= 0, uu <= 1, vv >= 0, vv <= 1 {
                  let qx = min(max(uu * Float(tw) - 0.5, 0), Float(tw - 1)), qy = min(max(vv * Float(th) - 0.5, 0), Float(th - 1))
                  let a0 = Int(qx), b0 = Int(qy)
                  let a1 = min(a0 + 1, tw - 1), b1 = min(b0 + 1, th - 1)
                  let ux = qx - Float(a0), uy = qy - Float(b0)
                  let n00 = (b0 * tw + a0) * 4, n10 = (b0 * tw + a1) * 4, n01 = (b1 * tw + a0) * 4, n11 = (b1 * tw + a1) * 4
                  let m00 = (1 - ux) * (1 - uy), m10 = ux * (1 - uy), m01 = (1 - ux) * uy, m11 = ux * uy
                  let pa = blend4(pr[n00 + 3], pr[n10 + 3], pr[n01 + 3], pr[n11 + 3], m00, m10, m01, m11)
                  if pa > 0.5 {
                    var pb = blend4(pr[n00], pr[n10], pr[n01], pr[n11], m00, m10, m01, m11)
                    var pg = blend4(pr[n00 + 1], pr[n10 + 1], pr[n01 + 1], pr[n11 + 1], m00, m10, m01, m11)
                    var prr = blend4(pr[n00 + 2], pr[n10 + 2], pr[n01 + 2], pr[n11 + 2], m00, m10, m01, m11)
                    if sweepAmount > 0.001, pa > 230 {
                      let z = (0.45 * vv + uu - sweepOffset) / 0.07
                      if abs(z) < 3 {
                        // Narrow additive highlight scaled by the pixel's own brightness: bright parts glint,
                        // dark parts keep their contrast; the solid core only, so edges do not halo.
                        // Already-bright parts get little (1 - luma), capped at 18 levels and tinted by the pixel's
                        // own colour; nothing new reaches within 3 levels of white, so kraft or wax never goes flat.
                        let g = sweepAmount * exp(-z * z) * min(1, (pa - 230) / 25)
                        let maxc = max(pb, pg, prr, 1)
                        let lum = 0.2126 * prr + 0.7152 * pg + 0.0722 * pb
                        let add = min(18, g * 0.30 * maxc * max(0, 1 - lum / pa))
                        let top = 252 * pa / 255
                        pb = max(pb, min(top, pb + add * pb / maxc))
                        pg = max(pg, min(top, pg + add * pg / maxc))
                        prr = max(prr, min(top, prr + add * prr / maxc))
                      }
                    }
                    let rest = 1 - pa / 255
                    cb = pb + rest * cb; cg = pg + rest * cg; cr = prr + rest * cr
                  }
                }
              }
              let o = (y * W + x) * 4
              out[o] = UInt8(max(0, min(255, cb + 0.5)))
              out[o + 1] = UInt8(max(0, min(255, cg + 0.5)))
              out[o + 2] = UInt8(max(0, min(255, cr + 0.5)))
              out[o + 3] = 255
            }
          }
        }
      }
     }
    }
  }

  /// DEBUG self-check of the pure maths (called once from the module).
  static func selfCheck() -> Bool {
    let mid = camera(s: 0.5, arc: 12, push: 0.86)
    guard abs(mid.theta) < 1e-12, abs(mid.dist - 0.93) < 1e-9 else { return false }
    for nBase: Float in [0.05, 0.15, 0.4, 0.9] {
      if abs(backdropDistance(n: nBase, nBase: nBase) - zp) > 1e-4 { return false }
    }
    return abs(productDistance(r: 0.3, rBase: 0.3, ext: 0.1) - zp) < 1e-6
  }
}
