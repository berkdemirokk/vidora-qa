import Foundation
import AVFoundation
import AppKit

let movie = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
let reader = AVAssetImageGenerator(asset: movie)
reader.appliesPreferredTrackTransform = true
reader.requestedTimeToleranceBefore = .zero
reader.requestedTimeToleranceAfter = .zero
let seconds = CMTimeGetSeconds(movie.duration)
precondition(seconds.isFinite && seconds > 1)
print("video seconds", seconds)
for (label,time) in [("opening",0.35),("middle",seconds*0.5),("offer",seconds*0.8),("final",seconds-0.3)] {
    var actual = CMTime.zero
    let frame = try reader.copyCGImage(at: CMTime(seconds:time,preferredTimescale:600),actualTime:&actual)
    print(label,CMTimeGetSeconds(actual),frame.width,frame.height)
    let png = NSBitmapImageRep(cgImage:frame).representation(using:.png,properties:[:])!
    try png.write(to:URL(fileURLWithPath:"evidence/frame-"+label+".png"))
}
