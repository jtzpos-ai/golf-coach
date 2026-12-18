// Dev tool: passthrough-cut a time range. Usage: swift tools/cut.swift <in> <out.mov> <start> <end>
import AVFoundation
let a = CommandLine.arguments
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))
let out = URL(fileURLWithPath: a[2])
try? FileManager.default.removeItem(at: out)
let s = Double(a[3])!, e = Double(a[4])!
let ex = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetPassthrough)!
ex.timeRange = CMTimeRange(start: CMTime(seconds: s, preferredTimescale: 600), end: CMTime(seconds: e, preferredTimescale: 600))
let sema = DispatchSemaphore(value: 0)
Task { try await ex.export(to: out, as: .mov); sema.signal() }
sema.wait()
print("ok")
