// Dev tool: grab frames at given times into a single contact-sheet JPEG.
// Usage: swift tools/frames.swift <video> <out.jpg> <t1> <t2> ...
import AVFoundation
import AppKit
let a = CommandLine.arguments
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))
let times = a.dropFirst(3).map { Double($0)! }
let sema = DispatchSemaphore(value: 0)
Task {
  let gen = AVAssetImageGenerator(asset: asset)
  gen.appliesPreferredTrackTransform = true
  gen.maximumSize = CGSize(width: 180, height: 320)
  gen.requestedTimeToleranceBefore = .zero; gen.requestedTimeToleranceAfter = .zero
  let cols = min(times.count, 8), rows = (times.count + cols - 1) / cols
  let W = 180, H = 320
  let ctx = CGContext(data: nil, width: cols*W, height: rows*H, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  for (i, t) in times.enumerated() {
    let (img, _) = try await gen.image(at: CMTime(seconds: t, preferredTimescale: 6000))
    let x = (i % cols) * W, y = (rows - 1 - i / cols) * H
    ctx.draw(img, in: CGRect(x: x, y: y, width: W, height: H))
    let label = NSAttributedString(string: String(format: "%.1f", t), attributes: [.font: NSFont.boldSystemFont(ofSize: 18), .foregroundColor: NSColor.yellow])
    let g = NSGraphicsContext(cgContext: ctx, flipped: false); NSGraphicsContext.current = g
    label.draw(at: NSPoint(x: x + 4, y: y + H - 24))
  }
  let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
  try rep.representation(using: .jpeg, properties: [.compressionFactor: 0.75])!.write(to: URL(fileURLWithPath: a[2]))
  sema.signal()
}
sema.wait()
