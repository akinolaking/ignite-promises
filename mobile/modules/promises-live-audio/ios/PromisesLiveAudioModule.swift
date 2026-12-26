import Foundation
import AVFoundation
import ExpoModulesCore

public class PromisesLiveAudioModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PromisesLiveAudio")
    AsyncFunction("decode") { (uri: String) -> [String: Any] in
      let limit: Int64 = 209715200
      let cache = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: false).resolvingSymlinksInPath()
      guard let input = URL(string: uri)?.resolvingSymlinksInPath(), input.isFileURL,
            input.path.hasPrefix(cache.path + "/"),
            let size = try input.resourceValues(forKeys: [.fileSizeKey]).fileSize,
            size > 0, Int64(size) <= limit else {
        throw NSError(domain: "PromisesLiveAudio", code: 1)
      }
      let file = try AVAudioFile(forReading: input, commonFormat: .pcmFormatFloat32, interleaved: false)
      let format = file.processingFormat
      let rate = Int(format.sampleRate)
      let channels = Int(format.channelCount)
      guard (8000...96000).contains(rate), (1...8).contains(channels), file.length > 0,
            file.length <= limit / 2,
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096) else {
        throw NSError(domain: "PromisesLiveAudio", code: 2)
      }
      let output = cache.appendingPathComponent("promises-live-" + UUID().uuidString + ".pcm")
      _ = FileManager.default.createFile(atPath: output.path, contents: nil)
      do {
        let writer = try FileHandle(forWritingTo: output)
        defer { try? writer.close() }
        let deadline = ProcessInfo.processInfo.systemUptime + 120
        var bytes: Int64 = 0
        while file.framePosition < file.length {
          guard ProcessInfo.processInfo.systemUptime < deadline else {
            throw NSError(domain: "PromisesLiveAudio", code: 3)
          }
          try file.read(into: buffer)
          let frames = Int(buffer.frameLength)
          guard frames > 0, let samples = buffer.floatChannelData, bytes + Int64(frames * 2) <= limit else {
            throw NSError(domain: "PromisesLiveAudio", code: 4)
          }
          var data = Data(capacity: frames * 2)
          for frame in 0..<frames {
            var total: Float = 0
            for channel in 0..<channels { total += samples[channel][frame] }
            let value = total.isFinite ? max(-1, min(1, total / Float(channels))) : 0
            var sample = Int16((value * 32767).rounded()).littleEndian
            withUnsafeBytes(of: &sample) { data.append(contentsOf: $0) }
          }
          try writer.write(contentsOf: data)
          bytes += Int64(data.count)
        }
        guard bytes > 0 else { throw NSError(domain: "PromisesLiveAudio", code: 5) }
        return ["uri": output.absoluteString, "sampleRate": rate, "byteLength": Double(bytes)]
      } catch {
        try? FileManager.default.removeItem(at: output)
        throw error
      }
    }
  }
}
