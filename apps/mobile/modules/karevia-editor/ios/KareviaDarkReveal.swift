import CoreFoundation
import CoreGraphics
import Foundation

/// Dark Reveal's atmosphere uses small, immutable light and fog plates.
/// Positions are functions of timeline time so export and every preview agree.
struct KareviaDarkReveal {
  private let beam: CGFloat
  private let rearFog: CGFloat
  private let frontFog: CGFloat
  private let dust: CGFloat

  init(beam: Double, rearFog: Double, frontFog: Double, dust: Double) {
    self.beam = CGFloat(beam)
    self.rearFog = CGFloat(rearFog)
    self.frontFog = CGFloat(frontFog)
    self.dust = CGFloat(dust)
  }

  private static let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
  private static let beamPlate = makePlate(width: 192, height: 256, tint: (0.85, 0.73, 0.54)) { x, y in
    let center = 0.20 + 0.56 * y
    let spread = 0.024 + 0.13 * y
    let distance = (x - center) / spread
    let cone = exp(-0.5 * distance * distance)
    let shaft = 0.84 + 0.16 * cos(distance * 6 + y * 3)
    return cone * shaft * smooth(0, 0.08, y) * (1 - smooth(0.58, 1, y))
  }
  private static let fogPlate = makePlate(width: 192, height: 96, tint: (0.53, 0.59, 0.65)) { x, y in
    // Low-frequency bands with different directions break up the sheet as it drifts.
    let bend = 0.05 * sin(15 * x) + 0.045 * sin(29 * x + 1.1)
    let row = (y - 0.53 + bend) * 3
    let envelope = smooth(0, 0.25, x) * (1 - smooth(0.72, 1, x))
    let strands = 0.68 + 0.16 * sin(28 * x + 11 * y) + 0.13 * sin(55 * x - y * 17)
    return pow(max(0, 1 - row * row), 2) * envelope * strands
  }
  private static let backdropLight = CGGradient(
    colorsSpace: colorSpace,
    colors: [
      CGColor(srgbRed: 0.16, green: 0.30, blue: 0.37, alpha: 0.88),
      CGColor(srgbRed: 0.10, green: 0.21, blue: 0.27, alpha: 0.48),
      CGColor(srgbRed: 0.06, green: 0.12, blue: 0.16, alpha: 0),
    ] as CFArray,
    locations: [0, 0.46, 1]
  )
  private static let floorGlow = CGGradient(
    colorsSpace: colorSpace,
    colors: [
      CGColor(srgbRed: 0.56, green: 0.51, blue: 0.44, alpha: 0.24),
      CGColor(srgbRed: 0.36, green: 0.39, blue: 0.42, alpha: 0.14),
      CGColor(srgbRed: 0.20, green: 0.23, blue: 0.28, alpha: 0),
    ] as CFArray,
    locations: [0, 0.43, 1]
  )
  private static let dustGlow = CGGradient(
    colorsSpace: colorSpace,
    colors: [
      CGColor(srgbRed: 0.88, green: 0.80, blue: 0.65, alpha: 0.85),
      CGColor(srgbRed: 0.77, green: 0.71, blue: 0.60, alpha: 0.18),
      CGColor(srgbRed: 0.67, green: 0.60, blue: 0.50, alpha: 0),
    ] as CFArray,
    locations: [0, 0.38, 1]
  )

  /// Lights the scene in stages while leaving the product pixels alone at full exposure.
  func productShade(at time: Double) -> CGFloat {
    CGFloat(0.87 - 0.26 * Self.smooth(0.12, 1.48, time) - 0.61 * Self.smooth(1.48, 3.46, time))
  }

  func drawRear(in ctx: CGContext, size: CGSize, at time: Double) {
    let reveal = Self.smooth(1.46, 3.25, time)
    let close = Self.smooth(7.6, 9.65, time)
    let pulse = 0.94 + 0.06 * sin(time * 0.83 + 0.5)
    let width = size.width, height = size.height
    if let light = Self.backdropLight {
      ctx.saveGState()
      ctx.setBlendMode(.screen)
      ctx.setAlpha(beam * CGFloat(0.28 + 0.44 * reveal - 0.20 * close))
      ctx.translateBy(x: width * CGFloat(0.57 - 0.12 * reveal), y: height * 0.48)
      ctx.scaleBy(x: 1, y: 1.4)
      ctx.drawRadialGradient(light, startCenter: .zero, startRadius: 0,
                             endCenter: .zero, endRadius: width * 0.62, options: [])
      ctx.restoreGState()
    }
    if let plate = Self.beamPlate {
      let pan = CGFloat(-0.11 + 0.13 * reveal - 0.04 * close)
      drawPlate(plate, in: CGRect(x: pan * width, y: -0.12 * height,
                                 width: 1.13 * width, height: 0.98 * height),
                alpha: beam * CGFloat((0.12 + 0.27 * reveal - 0.15 * close) * pulse), ctx: ctx)
    }
    if let fog = Self.fogPlate {
      drawPlate(fog, in: CGRect(x: width * CGFloat(-0.54 + 0.045 * time), y: height * 0.31,
                               width: width * 1.76, height: height * 0.38),
                alpha: rearFog * CGFloat(0.35 + reveal * 0.19 - close * 0.23), ctx: ctx)
      drawPlate(fog, in: CGRect(x: width * CGFloat(-0.12 - 0.029 * time), y: height * 0.48,
                               width: width * 1.63, height: height * 0.27),
                alpha: rearFog * CGFloat(0.32 - close * 0.13), ctx: ctx)
    }
  }

  private static let plinthFace = CGGradient(
    colorsSpace: colorSpace,
    colors: [
      CGColor(srgbRed: 0.13, green: 0.17, blue: 0.19, alpha: 1),
      CGColor(srgbRed: 0.055, green: 0.073, blue: 0.082, alpha: 1),
      CGColor(srgbRed: 0.025, green: 0.031, blue: 0.038, alpha: 1),
    ] as CFArray,
    locations: [0, 0.38, 1]
  )

  /// The product, contact shadow and plinth share the same camera transform.
  func drawPlinth(in ctx: CGContext, size: CGSize, anchor: CGPoint, productWidth: CGFloat, at time: Double) {
    let reveal = CGFloat(Self.smooth(1.18, 2.84, time))
    let width = min(size.width * 0.86, max(size.width * 0.55, productWidth * 1.34))
    let depth = size.height * 0.055
    let thickness = size.height * 0.074
    let x = anchor.x - width / 2
    let top = CGRect(x: x, y: anchor.y - depth / 2, width: width, height: depth)
    ctx.saveGState()
    ctx.setAlpha(0.24 + 0.76 * reveal)

    let wall = CGRect(x: x, y: anchor.y, width: width, height: thickness)
    let base = top.offsetBy(dx: 0, dy: thickness)
    ctx.saveGState()
    ctx.addEllipse(in: base)
    ctx.addRect(wall)
    ctx.clip()
    if let gradient = Self.plinthFace {
      ctx.drawLinearGradient(gradient, start: CGPoint(x: wall.minX, y: wall.midY),
                             end: CGPoint(x: wall.maxX, y: wall.midY), options: [])
    }
    ctx.restoreGState()

    ctx.setFillColor(CGColor(srgbRed: 0.085, green: 0.11, blue: 0.13, alpha: 1))
    ctx.fillEllipse(in: top)
    if let glow = Self.floorGlow {
      ctx.saveGState()
      ctx.addEllipse(in: top)
      ctx.clip()
      ctx.translateBy(x: anchor.x - width * 0.21, y: anchor.y - depth * 0.24)
      ctx.scaleBy(x: 1, y: 0.18)
      ctx.drawRadialGradient(glow, startCenter: .zero, startRadius: 0,
                             endCenter: .zero, endRadius: width * 0.51, options: [])
      ctx.restoreGState()
    }
    ctx.setStrokeColor(CGColor(srgbRed: 0.55, green: 0.45, blue: 0.33, alpha: 0.38 * reveal))
    ctx.setLineWidth(max(0.6, size.width * 0.0014))
    ctx.strokeEllipse(in: top)
    ctx.restoreGState()
  }

  func drawFront(in ctx: CGContext, size: CGSize, labelSafeRect: CGRect, at time: Double) {
    let width = size.width, height = size.height
    let reveal = Self.smooth(1.2, 3.1, time)
    let close = Self.smooth(7.75, 9.2, time)
    if let fog = Self.fogPlate {
      drawPlate(fog, in: CGRect(x: width * CGFloat(-0.52 + 0.046 * time),
                               y: max(height * 0.63, labelSafeRect.maxY + height * 0.035),
                               width: width * 1.56, height: height * 0.27),
                alpha: frontFog * CGFloat(0.41 - close * 0.22), ctx: ctx)
    }
    guard dust > 0.001, let glow = Self.dustGlow else { return }
    ctx.saveGState()
    ctx.setBlendMode(.screen)
    let dustEnvelope = (0.31 + 0.69 * reveal) * (1 - 0.66 * close)
    for i in 0..<19 {
      let index = Double(i)
      let phase = Self.noise(index + 7)
      let rise = phase + time * (0.019 + 0.019 * Self.noise(index + 17))
      let cycle = rise - floor(rise)
      let fade = Self.smooth(0, 0.13, cycle) * (1 - Self.smooth(0.87, 1, cycle))
      let offset = 0.035 + 0.19 * Self.noise(index + 29) + 0.023 * sin(time * 0.52 + 8 * phase)
      let x = CGFloat(i.isMultiple(of: 2) ? offset : 1 - offset) * width
      let y = CGFloat(0.79 - cycle * 0.62) * height
      let radius = CGFloat(0.0008 + 0.0038 * pow(Self.noise(index + 47), 3)) * width
      let center = CGPoint(x: x, y: y)
      let distanceX = max(labelSafeRect.minX - x, x - labelSafeRect.maxX)
      let distanceY = max(labelSafeRect.minY - y, y - labelSafeRect.maxY)
      let labelClearance = Self.smooth(0.006, 0.048, Double(max(distanceX, distanceY) / width))
      ctx.setAlpha(dust * CGFloat(fade * dustEnvelope * labelClearance * (0.10 + 0.44 * Self.noise(index + 59))))
      ctx.drawRadialGradient(glow, startCenter: center, startRadius: 0,
                             endCenter: center, endRadius: radius, options: [])
    }
    ctx.restoreGState()
  }

  private func drawPlate(_ plate: CGImage, in rect: CGRect, alpha: CGFloat, ctx: CGContext) {
    guard alpha > 0.001 else { return }
    ctx.saveGState()
    ctx.setBlendMode(.screen)
    ctx.setAlpha(alpha)
    ctx.translateBy(x: rect.minX, y: rect.maxY)
    ctx.scaleBy(x: 1, y: -1)
    ctx.draw(plate, in: CGRect(origin: .zero, size: rect.size))
    ctx.restoreGState()
  }

  private static func makePlate(width: Int, height: Int, tint: (Double, Double, Double),
                                opacity: (Double, Double) -> Double) -> CGImage? {
    var rgba = [UInt8](repeating: 0, count: width * height * 4)
    for row in 0..<height {
      for column in 0..<width {
        let index = (row * width + column) * 4
        let alpha = 255 * min(1, max(0, opacity(Double(column) / Double(width - 1),
                                                Double(row) / Double(height - 1))))
        rgba[index] = UInt8((tint.0 * alpha).rounded())
        rgba[index + 1] = UInt8((tint.1 * alpha).rounded())
        rgba[index + 2] = UInt8((tint.2 * alpha).rounded())
        rgba[index + 3] = UInt8(alpha.rounded())
      }
    }
    guard let provider = CGDataProvider(data: Data(rgba) as CFData) else { return nil }
    let bitmap = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue)
    return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32,
                   bytesPerRow: width * 4, space: colorSpace, bitmapInfo: bitmap,
                   provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
  }

  private static func smooth(_ start: Double, _ end: Double, _ value: Double) -> Double {
    let x = min(1, max(0, (value - start) / (end - start)))
    return x * x * (3 - 2 * x)
  }

  private static func noise(_ seed: Double) -> Double {
    let x = sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - floor(x)
  }
}
