import ActivityKit
import SwiftUI

/// What a Live Activity knows about a flight. The server writes the same names in server/src/live.js, so change both together
struct Trip: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var p: String, d: Double, e: Double
        var g: String?, dt: String?, ag: String?, at: String?, belt: String?, line: String?
        var mood: String, on: Double?, prog: Double, c: Double?
    }
    var k: String, num: String, from: String, to: String, fromCity: String, toCity: String, fromTZ: String, toTZ: String
    var sd: Double, sa: Double
}

extension Trip {
    var url: URL? { URL(string: "windsock-app://flight/" + (k.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")) }
    /// As a flight, so the drawings of the widgets can be used
    func flight(_ s: ContentState) -> Flight {
        Flight(id: k, k: k, num: num, airline: nil, from: from, to: to, fromCity: fromCity, toCity: toCity, fromTZ: fromTZ, toTZ: toTZ, sd: sd, sa: sa, d: s.d, e: s.e,
               cancelled: s.p == "cancelled", real: s.p == "air" || s.p == "taxi" || s.p == "landed", guess: false, on: s.on, checked: s.c ?? Date.now.timeIntervalSince1970 * 1000,
               dt: s.dt, dg: s.g, at: s.at, ag: s.ag, belt: s.belt, seat: Book.read().flights.first { $0.k == k }?.seat)
    }
    init(_ f: Flight) { self.init(k: f.k, num: f.num, from: f.from, to: f.to, fromCity: f.fromCity, toCity: f.toCity, fromTZ: f.fromTZ, toTZ: f.toTZ, sd: f.sd, sa: f.sa) }
}
extension Trip.ContentState {
    func saying(_ t: Trip, old: Bool) -> Flight.Saying {
        if old && p != "landed" { return .init(t: "No news for a while. Times may be old", mood: "") }
        return .init(t: line ?? "\(t.fromCity) to \(t.toCity)", mood: line == nil ? "" : mood)
    }
    init(_ f: Flight, _ now: Date) {
        let p = f.phase(now), name: String = switch p { case .before: "before"; case .waiting: "waiting"; case .taxi: "taxi"; case .air: "air"; case .landed: "landed"; case .cancelled: "cancelled" }
        self.init(p: name, d: f.d, e: f.e, g: f.dg, dt: f.dt, ag: f.ag, at: f.at, belt: f.belt, line: f.line?.t, mood: f.line?.mood ?? "", on: f.on, prog: (f.progress(now) * 50).rounded() / 50, c: f.checked)
    }
}
extension Flight {
    /// The one thing worth a glance from here: the gate, then the belt
    func glance(_ now: Date) -> Key? { keys(now).first { $0.value != "Not shown yet" && $0.name != "Leave by" && $0.name != "Time there" && !$0.hide } }
}
private func tone(_ m: String) -> Color { m == "bad" ? .sign : m == "good" ? Color(0x8BE3B4) : .white }

/// On the Lock Screen
struct LiveCard: View {
    var f: Flight, line: Flight.Saying, now: Date
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 5) {
                Name(f: f, now: now, size: 14)
                Line(f: f, now: now, size: 27)
            }.padding(EdgeInsets(top: 11, leading: 16, bottom: 7, trailing: 14)).background(Paint(f, now).fill)
            HStack(spacing: 12) {
                Text(line.t).font(.geist(14, .semibold)).foregroundStyle(tone(line.mood)).lineLimit(2).minimumScaleFactor(0.85)
                Spacer(minLength: 0)
                if let k = f.glance(now) { KeyView(k: k, size: 18) }
            }.padding(EdgeInsets(top: 6, leading: 16, bottom: 8, trailing: 16)).frame(minHeight: 46).background(Color.deep)
        }
    }
}

// In the Dynamic Island, which is always black
struct IslandEnd: View {
    var f: Flight, out: Bool, now: Date
    var body: some View {
        let late = out ? f.lateD : f.lateA
        VStack(alignment: out ? .leading : .trailing, spacing: 1) {
            Text(out ? f.from : f.to).font(.geist(13, .semibold)).foregroundStyle(.white.opacity(0.8))
            Text(out ? clock(f.leaves, f.zoneA) : clock(f.lands, f.zoneB)).font(.board(25)).foregroundStyle(late >= 5 ? Color.sign : .white)
        }.fixedSize().padding(.horizontal, 6)
    }
}
struct IslandMiddle: View {
    var f: Flight, now: Date
    var body: some View {
        let s = f.state(now)
        VStack(spacing: 4) { Text(f.num).font(.geist(13, .semibold)).foregroundStyle(.white); Pill(text: s.0, mood: s.1, size: 11) }
    }
}
struct IslandFoot: View {
    var f: Flight, line: Flight.Saying, now: Date
    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Sock(p: f.progress(now)).frame(height: 17)
                Text(line.t).font(.geist(14, .semibold)).foregroundStyle(tone(line.mood)).lineLimit(1).minimumScaleFactor(0.75)
            }
            Spacer(minLength: 0)
            if let k = f.glance(now) { KeyView(k: k, size: 19) }
        }.padding(.horizontal, 6).padding(.top, 4)
    }
}
struct IslandLeft: View {
    var f: Flight, now: Date
    var body: some View {
        let p = f.phase(now)
        HStack(spacing: 3) {
            Image(systemName: "airplane").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.orange1)
            Text(p == .before || p == .waiting || p == .taxi ? clock(f.leaves, f.zoneA) : f.to).font(.board(15)).foregroundStyle(f.lateD >= 5 && p == .before ? Color.sign : .white)
        }.fixedSize().padding(.leading, 2)
    }
}
struct IslandRight: View {
    var f: Flight, now: Date
    var body: some View {
        Group {
            switch f.phase(now) {
            case .cancelled: Text("Off").font(.board(15)).foregroundStyle(Color.sign)
            case .air: Text(clock(f.lands, f.zoneB)).font(.board(15)).foregroundStyle(f.lateA >= 5 ? Color.sign : .white)
            case .landed: tile(f.belt, or: "Landed")
            default: tile(f.dg, or: f.to)
            }
        }.fixedSize().padding(.trailing, 2)
    }
    @ViewBuilder private func tile(_ t: String?, or s: String) -> some View {
        if let t { Text(t).font(.board(14)).foregroundStyle(Color.ink).padding(.horizontal, 5).padding(.vertical, 1).background(RoundedRectangle(cornerRadius: 4).fill(Color.sign)) } else { Text(s).font(.board(15)).foregroundStyle(.white) }
    }
}
struct IslandDot: View {
    var f: Flight, now: Date
    var body: some View {
        if f.phase(now) == .air { ZStack { Circle().stroke(.white.opacity(0.25), lineWidth: 2.5); Circle().trim(from: 0, to: f.progress(now)).stroke(Color.orange1, style: .init(lineWidth: 2.5, lineCap: .round)).rotationEffect(.degrees(-90)); Image(systemName: "airplane").font(.system(size: 9, weight: .bold)).foregroundStyle(.white) }.padding(2) }
        else if let g = f.phase(now) == .landed ? f.belt : f.dg { Text(g).font(.board(13)).foregroundStyle(Color.sign).minimumScaleFactor(0.6).lineLimit(1) }
        else { Image(systemName: "airplane").font(.system(size: 13, weight: .bold)).foregroundStyle(Color.orange1) }
    }
}
