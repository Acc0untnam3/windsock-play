import SwiftUI
import WidgetKit

/// Every size of the widget. Kept apart from the widget itself so the app can draw them too
struct Face: View {
    let f: Flight?
    let then: Flight?
    let now: Date
    let family: WidgetFamily
    init(f: Flight?, then: Flight?, now: Date, family: WidgetFamily) { self.f = f; self.then = then; self.now = now; self.family = family }
    var body: some View {
        switch family {
        case .accessoryInline: Inline(f: f, now: now)
        case .accessoryCircular: Ring(f: f, now: now)
        case .accessoryRectangular: Strip(f: f, now: now)
        default:
            if let f {
                // Drawn at the size of the biggest phones, then scaled to fit this one
                let z: CGSize = family == .systemSmall ? .init(width: 170, height: 170) : family == .systemMedium ? .init(width: 364, height: 170) : .init(width: 364, height: 382)
                GeometryReader { g in
                    full(f).frame(width: z.width, height: z.height).scaleEffect(x: g.size.width / z.width, y: g.size.height / z.height, anchor: .topLeading)
                }
            } else { Empty() }
        }
    }
}

extension Face {
    @ViewBuilder func full(_ f: Flight) -> some View {
        switch family {
        case .systemSmall: Small(f: f, now: now)
        case .systemMedium: Medium(f: f, now: now)
        default: Large(f: f, then: then, now: now)
        }
    }
}

private struct Empty: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Sock(p: 1).frame(maxWidth: 120)
            Spacer(minLength: 0)
            Text("Nothing booked").font(.board(24)).foregroundStyle(.white)
            Text("Add a flight in Airsock").font(.geist(13)).foregroundStyle(.white.opacity(0.8))
        }.padding(16).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

private struct Name: View {
    var f: Flight, now: Date, size: CGFloat, long = false
    var body: some View {
        HStack(spacing: 6) {
            Text(f.num).font(.geist(size, .semibold)).foregroundStyle(.white).lineLimit(1).layoutPriority(1)
            if long, let a = f.airline { Text(a).font(.geist(size)).foregroundStyle(.white.opacity(0.75)).lineLimit(1) }
            Spacer(minLength: 4)
            let s = f.state(now); Pill(text: s.0, mood: s.1, size: size - 2)
        }
    }
}

private struct Count: View {
    var f: Flight, now: Date, size: CGFloat
    var body: some View {
        let h = f.headline(now)
        VStack(alignment: .leading, spacing: size * 0.1) {
            if !h.0.isEmpty { Text(h.0).font(.geist(size * 0.36)).foregroundStyle(.white.opacity(0.82)).lineLimit(1).minimumScaleFactor(0.8) }
            if f.phase(now) == .cancelled { Text(h.1).font(.board(size)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.6) } else { Flaps(text: h.1, size: h.1 == "LANDED" ? size * 0.86 : size) }
        }
    }
}

private struct Small: View {
    var f: Flight, now: Date
    var body: some View {
        let p = f.phase(now), k = f.keys(now).first { $0.value != "Not shown yet" }, out = p == .air || p == .cancelled
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                let s = f.state(now)
                HStack(spacing: 4) { Text(f.num).font(.geist(13, .semibold)).foregroundStyle(.white).lineLimit(1); Spacer(minLength: 2); Pill(text: s.0, mood: s.1, size: 10.5) }
                Spacer(minLength: 2)
                Count(f: f, now: now, size: 31)
                Spacer(minLength: 2)
                if p == .air { Sock(p: f.progress(now)).frame(height: 14) } else { Text("\(f.fromCity) to \(f.toCity)").font(.geist(13)).foregroundStyle(.white.opacity(0.9)).lineLimit(1).minimumScaleFactor(0.75) }
            }.padding(EdgeInsets(top: 13, leading: 14, bottom: 7, trailing: 12))
            Tear()
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(out ? f.from : f.to).font(.geist(11, .semibold)).foregroundStyle(Color(0xA3B7C8))
                    Text(out ? clock(f.leaves, f.zoneA) : clock(f.lands, f.zoneB)).font(.board(19)).foregroundStyle((out ? f.lateD : f.lateA) >= 5 ? Color.sign : .white)
                }
                Spacer(minLength: 4)
                if let k { KeyView(k: k, size: 18) }
            }.padding(EdgeInsets(top: 5, leading: 14, bottom: 11, trailing: 14)).background(Color.deep)
        }
    }
}

/// Both ends of the flight, like a line on a departure board
private struct Line: View {
    var f: Flight, now: Date, size: CGFloat, full = false
    var body: some View {
        HStack(alignment: .center, spacing: full ? 9 : 8) {
            end(true)
            VStack(spacing: 3) {
                Sock(p: f.progress(now))
                Text(f.phase(now) == .air ? "\(span(now.timeIntervalSince(f.leaves))) flown" : span(f.lands.timeIntervalSince(f.leaves))).font(.geist(full ? 12 : 11)).foregroundStyle(.white.opacity(0.8)).lineLimit(1).minimumScaleFactor(0.7)
            }.frame(maxWidth: .infinity)
            end(false)
        }
    }
    private func word(_ out: Bool) -> String {
        let p = f.phase(now)
        if out { return p == .air || p == .landed ? "Left" : p == .waiting ? "Waiting to leave" : f.guess ? "Likely to leave" : "Departs" }
        return p == .landed ? "Landed" : "Lands"
    }
    private func end(_ out: Bool) -> some View {
        let late = out ? f.lateD : f.lateA, z = out ? f.zoneA : f.zoneB, t = out ? f.leaves : f.lands, side: HorizontalAlignment = out ? .leading : .trailing, when = f.on(t, z, now)
        return VStack(alignment: side, spacing: full ? 4 : 2) {
            if full {
                Text(out ? f.from : f.to).font(.board(27)).foregroundStyle(.white)
                Text(out ? f.fromCity : f.toCity).font(.geist(13)).foregroundStyle(.white.opacity(0.85)).lineLimit(1).minimumScaleFactor(0.7)
                Spacer().frame(height: 3)
            }
            Text(word(out)).font(.geist(12)).foregroundStyle(.white.opacity(0.82)).lineLimit(1)
            Flaps(text: clock(t, z), size: size, ink: late >= 5 ? Color(0xFFD23F) : .white)
            HStack(spacing: 5) {
                if !full { Text(out ? f.from : f.to).font(.geist(13, .semibold)).foregroundStyle(.white) }
                if abs(late) >= 1 { Text(clock((out ? f.sd : f.sa).date, z)).strikethrough().font(.geist(12)).foregroundStyle(.white.opacity(0.75)) }
                if !when.isEmpty && (full || abs(late) < 1) { Text(when.trimmingCharacters(in: .whitespaces)).font(.geist(12)).foregroundStyle(.white.opacity(0.8)).lineLimit(1) }
                else if !full, abs(late) < 1, let x = out ? f.dt : f.at { Text(x.replacingOccurrences(of: "Terminal ", with: "T")).font(.geist(12)).foregroundStyle(.white.opacity(0.85)).lineLimit(1) }
            }
            if full, let x = out ? f.dt : f.at { Text(x.count < 3 ? "Terminal \(x)" : x).font(.geist(12)).foregroundStyle(.white.opacity(0.85)).lineLimit(1) }
        }.fixedSize()
    }
}

private struct Medium: View {
    var f: Flight, now: Date
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                Name(f: f, now: now, size: 14, long: true)
                Spacer(minLength: 2)
                if f.cancelled { Count(f: f, now: now, size: 33) } else { Line(f: f, now: now, size: 29) }
                Spacer(minLength: 2)
            }.padding(EdgeInsets(top: 12, leading: 16, bottom: 5, trailing: 14))
            Tear()
            HStack(alignment: .top, spacing: 20) {
                let l = Array(f.keys(now).prefix(4))
                if l.isEmpty { Text(f.cancelled ? "Ask the airline to move you to another flight." : "\(f.fromCity) to \(f.toCity), \(day(f.leaves, f.zoneA))").font(.geist(13)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8) }
                ForEach(l, id: \.self) { KeyView(k: $0, size: 19) }
                Spacer(minLength: 0)
            }.padding(EdgeInsets(top: 6, leading: 16, bottom: 10, trailing: 16)).frame(minHeight: 48).background(Color.deep)
        }
    }
}

private struct Large: View {
    let f: Flight
    let then: Flight?
    let now: Date
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                Name(f: f, now: now, size: 15, long: true)
                Spacer(minLength: 4)
                if f.cancelled { Count(f: f, now: now, size: 38); Spacer(minLength: 4) }
                Line(f: f, now: now, size: f.cancelled ? 30 : 41, full: !f.cancelled)
                Spacer(minLength: 4)
            }.padding(EdgeInsets(top: 14, leading: 18, bottom: 9, trailing: 16))
            Tear()
            VStack(alignment: .leading, spacing: 6) {
                if f.cancelled { Text("Ask the airline to move you to another flight.").font(.geist(14)).foregroundStyle(.white) }
                let l = f.keys(now, all: true)
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10, alignment: .topLeading), count: 3), alignment: .leading, spacing: 7) { ForEach(l.prefix(6), id: \.self) { KeyView(k: $0, size: 18.5) } }
                if f.wa != nil || f.wb != nil || then != nil { Rectangle().fill(.white.opacity(0.14)).frame(height: 1) }
                HStack(spacing: 14) {
                    if let a = f.wa, f.phase(now) != .landed { Sky(s: a, code: f.from) }
                    if let b = f.wb { Sky(s: b, code: f.to) }
                    Spacer(minLength: 0)
                    if let then { VStack(alignment: .trailing, spacing: 1) {
                        Text("Then \(then.num)").font(.geist(12, .semibold)).foregroundStyle(.white)
                        Text("\(then.from) to \(then.to), \(day(then.leaves, then.zoneA))").font(.geist(12)).foregroundStyle(Color(0xA3B7C8))
                    }.lineLimit(1).minimumScaleFactor(0.8) }
                }
            }.padding(EdgeInsets(top: 9, leading: 18, bottom: 13, trailing: 16)).frame(maxWidth: .infinity, alignment: .leading).background(Color.deep)
        }
    }
}
private struct Sky: View {
    var s: Flight.Sky, code: String
    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: symbol(s)).symbolRenderingMode(.multicolor).font(.system(size: 17))
            VStack(alignment: .leading, spacing: 0) { Text("\(s.t)°").font(.board(16)).foregroundStyle(.white); Text(code).font(.geist(11)).foregroundStyle(Color(0xA3B7C8)) }
        }
    }
}

// ---- Lock Screen, where the phone chooses the colours
private struct Inline: View {
    let f: Flight?
    let now: Date
    var body: some View {
        if let f { let h = f.headline(now); Label(h.0.isEmpty ? "\(f.num) \(h.1.lowercased())" : "\(f.num) \(h.0.lowercased()) \(h.1)", systemImage: "airplane") } else { Label("No flights", systemImage: "airplane") }
    }
}
private struct Ring: View {
    let f: Flight?
    let now: Date
    var body: some View {
        if let f {
            let air = f.phase(now) == .air, left = f.leaves.timeIntervalSince(now)
            Gauge(value: air ? f.progress(now) : f.phase(now) == .landed ? 1 : max(0, 1 - left / 86400)) { Image(systemName: "airplane") } currentValueLabel: {
                Text(f.phase(now) == .cancelled ? "Off" : f.phase(now) == .landed ? "Here" : air ? clock(f.lands, f.zoneB) : left > 86400 ? day(f.leaves, f.zoneA).split(separator: " ").dropFirst().joined(separator: " ") : clock(f.leaves, f.zoneA)).font(.board(17)).minimumScaleFactor(0.5).lineLimit(1)
            }.gaugeStyle(.accessoryCircular)
        } else { ZStack { AccessoryWidgetBackground(); Image(systemName: "airplane").font(.title3) } }
    }
}
private struct Strip: View {
    let f: Flight?
    let now: Date
    var body: some View {
        if let f {
            let h = f.headline(now), s = f.state(now), k = f.keys(now).first { $0.value != "Not shown yet" && !$0.hide }
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) { Image(systemName: "airplane").font(.system(size: 11)); Text(f.num).font(.geist(14, .semibold)); Text(s.0).font(.geist(13)).opacity(0.8) }.widgetAccentable()
                Text(h.0.isEmpty ? h.1.capitalized : "\(h.0) \(h.1)").font(.board(17)).lineLimit(1).minimumScaleFactor(0.7)
                Text("\(f.from) to \(f.to)\(f.phase(now) == .air ? "" : " \(clock(f.lands, f.zoneB))")\(k.map { ", \($0.name.lowercased()) \($0.value)" } ?? "")").font(.geist(13)).lineLimit(1).minimumScaleFactor(0.7)
            }.frame(maxWidth: .infinity, alignment: .leading)
        } else { VStack(alignment: .leading) { Text("Airsock").font(.geist(14, .semibold)); Text("Nothing booked").font(.board(17)) }.frame(maxWidth: .infinity, alignment: .leading) }
    }
}

extension Flight {
    /// A made-up flight, for the widget gallery and for checking the drawings
    static func sample(_ now: Date, leavesIn h: Double = 3.2, late: Double = 0, cancelled: Bool = false, landed: Bool = false, far: Bool = false) -> Flight {
        let ms = (now.timeIntervalSince1970 / 60).rounded() * 60_000, sd = ms + (h * 60).rounded() * 60_000, l = late * 60_000, len = 195.0 * 60_000
        return Flight(id: "x", k: "x", num: "WS214", airline: "Airsock Air", from: "LHR", to: "LIS", fromCity: "London", toCity: "Lisbon", fromTZ: "Europe/London", toTZ: "Europe/Lisbon",
                      sd: sd, sa: sd + len, d: sd + l, e: sd + len + l * 0.8, cancelled: cancelled, real: h < 0, guess: false, on: landed ? ms - 8 * 60_000 : nil, checked: ms,
                      dt: "Terminal 5", dg: far ? nil : "B36", at: "Terminal 1", ag: h < 0 ? "14" : nil, belt: landed ? "7" : nil, seat: "12A", ref: "ABC123", cabin: "Economy", aircraft: "Airbus A320", reg: "G-WIND",
                      leave: far ? nil : sd - 150 * 60_000, wa: .init(t: 7, k: 61, day: true), wb: .init(t: 17, k: 1, day: true), next: nil)
    }
}
