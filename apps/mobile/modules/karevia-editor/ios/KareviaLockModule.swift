import ExpoModulesCore
import Foundation

// "The product never changes": on-device paste-back of the seller's real product over an AI shot
// (spec docs/superpowers/specs/2026-11-24-urun-degismez.md). This module only measures where the
// model left the product and composites; the decision (locked / bbox / ai) is made in
// src/product-lock.ts. Own file and own types: KareviaProductModule.swift's helpers are private.

struct LockMeasureRequest: Record {
  init() {}
  @Field var scene: URL = URL(fileURLWithPath: "/")
  @Field var cutout: URL = URL(fileURLWithPath: "/")
  @Field var x: Double = 0.5
  @Field var y: Double = 0.5
  @Field var scale: Double = 0.3
  @Field var kind: String = "context"
}

struct LockApplyRequest: Record {
  init() {}
  @Field var scene: URL = URL(fileURLWithPath: "/")
  @Field var cutout: URL = URL(fileURLWithPath: "/")
  @Field var dest: URL = URL(fileURLWithPath: "/")
  /// x, y, width, height: fractions of the scene (top-left origin).
  @Field var rect: [String: Double] = [:]
  @Field var kind: String = "context"
  @Field var mode: String = "locked"
  @Field var maxScale: Double = 1.5
}

public class KareviaLockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KareviaLock")

    AsyncFunction("measureLock") { (r: LockMeasureRequest) async throws -> [String: Any] in
      guard r.scene.isFileURL, r.cutout.isFileURL else {
        throw LockFailure(code: "product-lock-invalid", detail: "Only local files are supported.")
      }
      guard r.x.isFinite, r.y.isFinite, r.scale.isFinite, r.scale > 0, r.scale <= 2 else {
        throw LockFailure(code: "product-lock-invalid", detail: "The placement is out of range.")
      }
      return try await Task.detached(priority: .userInitiated) { try ProductLock.measure(r) }.value
    }

    AsyncFunction("applyLock") { (r: LockApplyRequest) async throws -> [String: Any] in
      guard r.scene.isFileURL, r.cutout.isFileURL, r.dest.isFileURL else {
        throw LockFailure(code: "product-lock-invalid", detail: "Only local files are supported.")
      }
      return try await Task.detached(priority: .userInitiated) { try ProductLock.apply(r) }.value
    }
  }
}
