import MapKit

/// Soft shade where it is night, drawn on the phone from the height of the sun. It fades out as you come closer
final class Night: MKTileOverlay {
    private let dec: Double, lon: Double, n = 128
    let made = Date.now
    init() {
        let r = Double.pi / 180, d = Date.now.timeIntervalSince1970 / 86400 - 10957.5, g = (357.528 + 0.9856003 * d) * r
        let l = (280.46 + 0.9856474 * d + 1.915 * sin(g) + 0.02 * sin(2 * g)) * r, e = 23.439 * r
        dec = asin(sin(e) * sin(l)); lon = atan2(cos(e) * sin(l), cos(l)) - (280.46062 + 360.98564737 * d).truncatingRemainder(dividingBy: 360) * r
        super.init(urlTemplate: nil)
        minimumZ = 0; maximumZ = 9; canReplaceMapContent = false
    }
    override func loadTile(at p: MKTileOverlayPath, result: @escaping (Data?, Error?) -> Void) {
        let z = Double(1 << p.z), most = p.z < 7 ? 0.5 : 0.5 * Double(10 - p.z) / 4
        var px = [UInt8](repeating: 0, count: n * n * 4), any = false
        var cols = [Double](repeating: 0, count: n)
        for x in 0..<n {
            let at: Double = Double(p.x) + (Double(x) + 0.5) / Double(n), east: Double = (at / z * 2 - 1) * Double.pi
            cols[x] = cos(east - lon)
        }
        for y in 0..<n {
            let at: Double = (Double(p.y) + (Double(y) + 0.5) / Double(n)) / z
            let lat: Double = atan(sinh(Double.pi * (1 - 2 * at)))
            let a: Double = sin(lat) * sin(dec), b: Double = cos(lat) * cos(dec)
            for x in 0..<n {
                let up: Double = max(-1, min(1, a + b * cols[x])), h: Double = asin(up) * 180 / Double.pi
                let t: Double = max(0, min(1, (1 - h) / 15)), k: Double = t * t * (3 - 2 * t) * most
                guard k > 0.002 else { continue }
                any = true; let i = (y * n + x) * 4
                px[i] = UInt8(3 * k); px[i + 1] = UInt8(10 * k); px[i + 2] = UInt8(32 * k); px[i + 3] = UInt8(255 * k)
            }
        }
        guard any else { return result(Self.clear, nil) }
        let img = px.withUnsafeMutableBytes { m in CGContext(data: m.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?.makeImage() }
        result(img.flatMap { UIImage(cgImage: $0).pngData() }, nil)
    }
    private static let clear: Data? = { let f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = false; return UIGraphicsImageRenderer(size: CGSize(width: 1, height: 1), format: f).pngData { _ in } }()
}
