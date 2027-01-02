import SwiftUI
import WidgetKit

extension Color {
    init(_ hex: UInt32, _ a: Double = 1) { self.init(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255, opacity: a) }
    static let sky = Color(0x0F58A3), deep = Color(0x0B2136), orange1 = Color(0xFF5C26), sign = Color(0xFFC72C), ink = Color(0x0B1C2C)
}
extension Font {
    static func board(_ s: CGFloat, _ w: Font.Weight = .bold) -> Font { .custom("Archivo-SemiBold", fixedSize: s).weight(w) }
    static func geist(_ s: CGFloat, _ w: Font.Weight = .medium) -> Font { .custom("Geist-Regular", fixedSize: s).weight(w) }
}

/// The colour follows the flight: blue by day, deep blue by night, orange when it is time to go, red when cancelled, green once down
struct Paint {
    var top: Color, end: Color
    init(_ f: Flight?, _ now: Date) {
        guard let f else { top = .sky; end = Color(0x0A4684); return }
        func hour(_ z: TimeZone) -> Int { var c = Calendar(identifier: .gregorian); c.timeZone = z; return c.component(.hour, from: now) }
        switch f.phase(now) {
        case .cancelled: top = Color(0xB3261E); end = Color(0x7A1712)
        case .landed: top = Color(0x0F7A5A); end = Color(0x0A5640)
        case .air:
            let h = hour(f.progress(now) < 0.5 ? f.zoneA : f.zoneB)
            if h < 6 || h >= 20 { top = Color(0x0B1F4B); end = Color(0x27408B) } else if h < 8 || h >= 18 { top = Color(0x1C4E9C); end = Color(0xC2562F) } else { top = Color(0x0F6BC4); end = Color(0x2E93DE) }
        default:
            let go = f.leave.map { $0.date.timeIntervalSince(now) } ?? f.leaves.timeIntervalSince(now) - 2 * 3600
            if go < 3600 { top = Color(0xC9430F); end = Color(0x8F2C07) } else { top = .sky; end = Color(0x0A4684) }
        }
    }
    var fill: LinearGradient { LinearGradient(colors: [top, end], startPoint: .top, endPoint: .bottom) }
}

/// Departure-board tiles. Letters such as h and m stand between them without a tile
struct Flaps: View {
    var text: String, size: CGFloat, ink = Color.white
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: size * 0.05) {
            ForEach(Array(text.enumerated()), id: \.offset) { _, c in
                if c.isNumber || c.isUppercase {
                    Text(String(c)).font(.board(size)).foregroundStyle(ink).frame(width: size * 0.62, height: size * 1.12)
                        .background { ZStack { RoundedRectangle(cornerRadius: size * 0.1).fill(Color(0x0A1A2B)); VStack(spacing: 0) { Color.white.opacity(0.09); Color.clear }.clipShape(RoundedRectangle(cornerRadius: size * 0.1)) } }
                        .overlay { Rectangle().fill(Color.black.opacity(0.55)).frame(height: max(1, size * 0.03)) }
                } else if c == " " { Spacer().frame(width: size * 0.08) } else {
                    Text(String(c)).font(.board(c == ":" ? size : size * 0.62)).foregroundStyle(.white.opacity(0.92))
                }
            }
        }
        .fixedSize().accessibilityElement().accessibilityLabel(text)
    }
}

/// The windsock that fills a stripe at a time as you fly
struct Sock: View {
    var p: Double
    var body: some View {
        Canvas { g, z in
            let s = z.width / 200, y = z.height / 2
            func x(_ t: Double) -> Double { 9 + t * 184 }; func w(_ t: Double) -> Double { 17 - t * 9 }
            func at(_ t: Double, _ k: Double) -> CGPoint { CGPoint(x: x(t) * s, y: y + w(t) * k * s) }
            func cut(_ a: Double, _ b: Double) -> Path {
                var q = Path(); q.move(to: at(a, -1)); q.addLine(to: at(b, -1))
                q.addQuadCurve(to: at(b, 1), control: CGPoint(x: (x(b) + w(b) * 0.66) * s, y: y)); q.addLine(to: at(a, 1))
                q.addQuadCurve(to: at(a, -1), control: CGPoint(x: (x(a) + w(a) * 0.66) * s, y: y)); q.closeSubpath(); return q
            }
            for i in 0..<5 {
                let a = Double(i) / 5, b = a + 0.2, f = max(a, min(b, p))
                g.fill(cut(a, b), with: .color(.white.opacity(i % 2 == 0 ? 0.32 : 0.14)))
                if f > a + 0.004 { g.fill(cut(a, f), with: .color(i % 2 == 0 ? .orange1 : .white)) }
            }
            let m = Path(ellipseIn: CGRect(x: 3.2 * s, y: y - 17 * s, width: 11.6 * s, height: 34 * s))
            g.fill(m, with: .color(Color(0x08305F))); g.stroke(m, with: .color(.white), lineWidth: 2.4 * s)
        }
        .aspectRatio(200.0 / 40, contentMode: .fit).accessibilityHidden(true)
    }
}

struct Pill: View {
    var text: String, mood: Mood, size: CGFloat = 12
    var body: some View {
        Text(text).font(.geist(size, .semibold)).lineLimit(1).foregroundStyle(mood == .bad ? Color.ink : .white)
            .padding(.horizontal, size * 0.7).padding(.vertical, size * 0.25)
            .background(Capsule().fill(mood == .bad ? Color.sign : .white.opacity(0.2))).fixedSize()
    }
}

struct KeyView: View {
    var k: Key, size: CGFloat
    var body: some View {
        VStack(alignment: .leading, spacing: size * 0.12) {
            Text(k.name).font(.geist(size * 0.6)).foregroundStyle(Color(0xA3B7C8)).lineLimit(1)
            if k.sign {
                Text(k.value).font(.board(size)).foregroundStyle(Color.ink).lineLimit(1).padding(.horizontal, size * 0.32)
                    .background(RoundedRectangle(cornerRadius: size * 0.2).fill(Color.sign))
            } else { Text(k.value).font(.board(size)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.7).privacySensitive(k.hide) }
        }
    }
}

/// The line where a boarding card tears
struct Tear: View {
    var bite: CGFloat = 7
    var body: some View {
        GeometryReader { g in
            Path { p in p.move(to: CGPoint(x: bite * 1.6, y: g.size.height / 2)); p.addLine(to: CGPoint(x: g.size.width - bite * 1.6, y: g.size.height / 2)) }
                .stroke(.white.opacity(0.35), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
        }.frame(height: 1.5)
    }
}

func symbol(_ s: Flight.Sky) -> String {
    switch s.k {
    case 0...1: return s.day ? "sun.max.fill" : "moon.stars.fill"
    case 2: return s.day ? "cloud.sun.fill" : "cloud.moon.fill"
    case 3: return "cloud.fill"
    case 4..<50: return "cloud.fog.fill"
    case 70..<80, 85, 86: return "cloud.snow.fill"
    case 95...: return "cloud.bolt.rain.fill"
    default: return "cloud.rain.fill"
    }
}
