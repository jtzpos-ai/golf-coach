// Dev tool: sample a video at N fps with Apple Vision body pose and dump JSON.
// Usage: swift tools/scan-pose.swift <video> <fps> <out.json> [startSec] [endSec]
import AVFoundation
import Vision

let args = CommandLine.arguments
let url = URL(fileURLWithPath: args[1])
let fps = Double(args[2])!
let outPath = args[3]
let asset = AVURLAsset(url: url)
let names: [(String, VNHumanBodyPoseObservation.JointName)] = [
  ("nose", .nose), ("lShoulder", .leftShoulder), ("rShoulder", .rightShoulder),
  ("lElbow", .leftElbow), ("rElbow", .rightElbow), ("lWrist", .leftWrist), ("rWrist", .rightWrist),
  ("lHip", .leftHip), ("rHip", .rightHip), ("lKnee", .leftKnee), ("rKnee", .rightKnee),
  ("lAnkle", .leftAnkle), ("rAnkle", .rightAnkle),
]
let sema = DispatchSemaphore(value: 0)
Task {
  let dur = try await asset.load(.duration).seconds
  let start = args.count > 4 ? Double(args[4])! : 0
  let end = args.count > 5 ? Double(args[5])! : dur
  let gen = AVAssetImageGenerator(asset: asset)
  gen.appliesPreferredTrackTransform = true
  gen.maximumSize = CGSize(width: 540, height: 960)
  gen.requestedTimeToleranceBefore = .zero
  gen.requestedTimeToleranceAfter = .zero
  var frames: [[String: Any]] = []
  var t = start
  while t < end {
    let (img, actual) = try await gen.image(at: CMTime(seconds: t, preferredTimescale: 6000))
    let req = VNDetectHumanBodyPoseRequest()
    try VNImageRequestHandler(cgImage: img).perform([req])
    var people: [[String: [Double]]] = []
    for obs in req.results ?? [] {
      var kp: [String: [Double]] = [:]
      for (k, j) in names {
        if let p = try? obs.recognizedPoint(j), p.confidence > 0.1 {
          kp[k] = [Double(p.location.x), Double(1 - p.location.y), Double(p.confidence)]
        }
      }
      people.append(kp)
    }
    frames.append(["t": actual.seconds, "people": people])
    t += 1 / fps
  }
  let data = try JSONSerialization.data(withJSONObject: ["fps": fps, "frames": frames])
  try data.write(to: URL(fileURLWithPath: outPath))
  print("frames=\(frames.count)")
  sema.signal()
}
sema.wait()
