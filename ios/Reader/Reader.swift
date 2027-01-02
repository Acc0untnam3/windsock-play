import Foundation
import ImageIO
import PDFKit
import UIKit
import Vision

/// Reads the words and boarding-pass codes in a picture or PDF. Everything happens on the phone
enum Reader {
    struct Found: Codable { var text = "", codes: [String] = []; var isEmpty: Bool { codes.isEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } }

    static func picture(_ d: Data) -> Found {
        // No bigger than it needs to be: the share sheet allows little memory
        guard let s = CGImageSourceCreateWithData(d as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let i = CGImageSourceCreateThumbnailAtIndex(s, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 2800] as CFDictionary) else { return Found() }
        return look(i, words: true)
    }
    static func pdf(_ d: Data) -> Found {
        guard let doc = PDFDocument(data: d) else { return Found() }
        var f = Found()
        for n in 0..<min(doc.pageCount, 6) {
            autoreleasepool {
                guard let p = doc.page(at: n) else { return }
                let t = p.string ?? "", b = p.bounds(for: .mediaBox), z = min(2.5, 2400 / max(b.width, b.height, 1))
                f.text += t + "\n"
                let none = t.trimmingCharacters(in: .whitespacesAndNewlines).count < 20 // a scan
                if let i = p.thumbnail(of: CGSize(width: b.width * z, height: b.height * z), for: .mediaBox).cgImage { let g = look(i, words: none); f.text += g.text + "\n"; f.codes += g.codes }
            }
        }
        return f
    }
    private static func look(_ i: CGImage, words: Bool) -> Found {
        let codes = VNDetectBarcodesRequest(), text = VNRecognizeTextRequest(), h = VNImageRequestHandler(cgImage: i)
        codes.symbologies = [.aztec, .pdf417, .qr, .dataMatrix]
        text.recognitionLevel = .accurate; text.usesLanguageCorrection = false; text.automaticallyDetectsLanguage = true
        try? h.perform([codes])
        if words { try? h.perform([text]) }
        return Found(text: rows(text.results ?? []), codes: (codes.results ?? []).compactMap(\.payloadStringValue))
    }
    /// Words side by side belong to one line, such as both ends of a flight
    private static func rows(_ l: [VNRecognizedTextObservation]) -> String {
        var out: [[VNRecognizedTextObservation]] = []
        for o in l.sorted(by: { $0.boundingBox.midY > $1.boundingBox.midY }) {
            if let p = out.last?.first, abs(p.boundingBox.midY - o.boundingBox.midY) < min(p.boundingBox.height, o.boundingBox.height) * 0.5 { out[out.count - 1].append(o) } else { out.append([o]) }
        }
        return out.map { $0.sorted { $0.boundingBox.minX < $1.boundingBox.minX }.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "  ") }.joined(separator: "\n")
    }
}

/// Where the share sheet leaves things for the app. The app empties it as soon as it opens
enum Inbox {
    private static var file: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.windsock.flights")?.appendingPathComponent("shared.json") }
    static func add(_ f: Reader.Found) -> Bool {
        var all = f
        if let old = peek() { all.text = String((old.text + "\n\n" + f.text).suffix(40_000)); all.codes = old.codes + f.codes }
        guard let file, let d = try? JSONEncoder().encode(all) else { return false }
        return (try? d.write(to: file, options: [.atomic, .completeFileProtection])) != nil
    }
    private static func peek() -> Reader.Found? {
        guard let file, let at = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate, at.timeIntervalSinceNow > -86400 else { return nil }
        return (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Reader.Found.self, from: $0) }
    }
    static func take() -> Reader.Found? { let f = peek(); if let file { try? FileManager.default.removeItem(at: file) }; return f }
}
