import Foundation
import ImageIO
import Vision

let arguments = CommandLine.arguments.dropFirst()
let language = arguments.first ?? "auto"
let texts = arguments.dropFirst().map { path -> String in
    let url = URL(fileURLWithPath: path)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        return ""
    }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let rawOrientation = properties?[kCGImagePropertyOrientation] as? UInt32 ?? 1
    let orientation = CGImagePropertyOrientation(rawValue: rawOrientation) ?? .up
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    let preferred = language == "zh" ? "zh-Hans" : language
    let supported = (try? request.supportedRecognitionLanguages()) ?? []
    let languageCode = preferred.split(separator: "-").first
    if let match = supported.first(where: { $0.caseInsensitiveCompare(preferred) == .orderedSame })
        ?? supported.first(where: { $0.split(separator: "-").first == languageCode }) {
        request.recognitionLanguages = [match]
    } else {
        request.automaticallyDetectsLanguage = true
    }
    do {
        try VNImageRequestHandler(cgImage: image, orientation: orientation).perform([request])
        return (request.results ?? [])
            .compactMap { $0.topCandidates(1).first?.string }
            .joined(separator: "\n")
    } catch {
        return ""
    }
}

FileHandle.standardOutput.write(try JSONEncoder().encode(texts))
