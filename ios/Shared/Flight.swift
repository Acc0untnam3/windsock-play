import Foundation

/// One flight, as the page hands it over. Times are milliseconds since 1970, like the page's own.
struct Flight: Codable, Identifiable, Hashable {
    struct Saying: Codable, Hashable { var t: String; var mood: String }
    struct Sky: Codable, Hashable { var t: Int; var k: Int; var day: Bool }
    var id: String, k: String, num: String
    var airline: String?
    var from: String, to: String, fromCity: String, toCity: String, fromTZ: String, toTZ: String
    var sd: Double, sa: Double, d: Double, e: Double
    var cancelled = false, real = false, guess = false
    var on: Double?, checked: Double?
    var dt: String?, dg: String?, at: String?, ag: String?, belt: String?
    var seat: String?, ref: String?, cabin: String?, aircraft: String?, reg: String?
    var leave: Double?, wa: Sky?, wb: Sky?, next: Double?
    var line: Saying?
}

enum Phase { case before, waiting, taxi, air, landed, cancelled }

extension Double { var date: Date { Date(timeIntervalSince1970: self / 1000) } }

extension Flight {
    var leaves: Date { d.date }
    var lands: Date { e.date }
    /// Minutes late leaving and arriving. Early is negative.
    var lateD: Int { Int(((d - sd) / 60_000).rounded()) }
    var lateA: Int { Int(((e - sa) / 60_000).rounded()) }

    func phase(_ now: Date) -> Phase {
        if cancelled { return .cancelled }
        if let on, now >= on.date { return .landed }
        if now < leaves { return .before }
        // Nobody has said it left. Say so for an hour, then take it that it did
        if !real && now < leaves.addingTimeInterval(3600) && (checked ?? 0) >= d { return .waiting }
        return now < lands ? .air : .landed
    }
    func progress(_ now: Date) -> Double {
        switch phase(now) {
        case .landed: return 1
        case .air: return min(1, max(0, now.timeIntervalSince(leaves) / max(1, lands.timeIntervalSince(leaves))))
        default: return 0
        }
    }
    /// It stays up for an hour after landing, for the belt and the gate
    func over(_ now: Date) -> Bool { cancelled ? now > lands : now > max(lands, on?.date ?? .distantPast).addingTimeInterval(3600) }
    var zoneA: TimeZone { TimeZone(identifier: fromTZ) ?? .current }
    var zoneB: TimeZone { TimeZone(identifier: toTZ) ?? .current }

    /// The words above the big figures, and the figures
    func headline(_ now: Date) -> (String, String) {
        switch phase(now) {
        case .cancelled: return ("", "Cancelled")
        case .waiting: return ("Waiting to leave", clock(d.date, zoneA))
        case .before, .taxi: return ((guess ? "Likely to leave" : "Departs") + on(leaves, zoneA, now), clock(leaves, zoneA))
        case .air: return ("Lands", clock(lands, zoneB))
        case .landed: return ("", "LANDED")
        }
    }
    /// The day, unless it is today there
    func on(_ d: Date, _ z: TimeZone, _ now: Date) -> String { day(d, z) == day(now, z) ? "" : " \(day(d, z))" }
    /// Short word on how it is going, and whether that is good news
    func state(_ now: Date) -> (String, Mood) {
        let p = phase(now), late = p == .before || p == .waiting ? max(lateD, 0) : lateA
        if p == .cancelled { return ("Cancelled", .bad) }
        if late >= 5 { return ("\(span(Double(late) * 60)) late", .bad) }
        if lateA <= -5 && p != .before { return ("\(span(Double(-lateA) * 60)) early", .good) }
        if p == .landed { return ("Landed", .good) }
        return checked != nil || real ? ("On time", .good) : ("Scheduled", .plain)
    }
    /// What matters most at this point, in order
    func keys(_ now: Date, all: Bool = false) -> [Key] {
        var l: [Key] = []
        func add(_ name: String, _ v: String?, sign: Bool = false, hide: Bool = false) { if let v, !v.isEmpty, !l.contains(where: { $0.name == name }) { l.append(Key(name: name, value: v, sign: sign, hide: hide)) } }
        switch phase(now) {
        case .cancelled: break
        case .before, .waiting, .taxi:
            let soon = leaves.timeIntervalSince(now) < 30 * 3600
            if soon { if let leave, leave.date > now { add("Leave by", clock(leave.date, zoneA)) }; add("Gate", dg ?? "Not shown yet", sign: dg != nil) }
            add("Seat", seat); add("Booking", ref, hide: true)
        case .air: add("Time there", clock(now, zoneB)); add("Arrival gate", ag, sign: true); add("Belt", belt, sign: true); add("Seat", seat)
        case .landed: add("Belt", belt ?? "Not shown yet", sign: belt != nil); add("Gate", ag, sign: true); add("Time there", clock(now, zoneB))
        }
        if all { add("Seat", seat); add("Booking", ref, hide: true); add("Class", cabin); add("Aircraft", aircraft) }
        return l
    }
}

struct Key: Hashable { var name: String, value: String, sign: Bool, hide: Bool }
enum Mood { case good, bad, plain }

func span(_ s: TimeInterval) -> String {
    let m = max(0, Int((s / 60).rounded())), d = m / 1440, h = m % 1440 / 60
    return d > 0 ? "\(d)d \(h)h" : h > 0 ? "\(h)h \(m % 60)m" : "\(m)m"
}
private let form: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_GB"); return f }()
func clock(_ d: Date, _ z: TimeZone) -> String { form.timeZone = z; form.dateFormat = "HH:mm"; return form.string(from: d) }
func day(_ d: Date, _ z: TimeZone) -> String { form.timeZone = z; form.dateFormat = "EEE d MMM"; return form.string(from: d) }

/// What the app leaves for the widget
struct Book: Codable {
    var device: String?
    var flights: [Flight] = []
    static let group = "group.app.windsock.flights"
    private static var file: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("flights.json") }
    static func read() -> Book { file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(Book.self, from: $0) } ?? Book() }
    func save() { if let f = Self.file, let d = try? JSONEncoder().encode(self) { try? d.write(to: f, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) } }
    /// The flight to show: the first that isn't finished
    func current(_ now: Date) -> Flight? { flights.first { !$0.over(now) } }
    func after(_ f: Flight?, _ now: Date) -> Flight? { flights.first { !$0.over(now) && $0.id != f?.id } }

    /// The latest from Windsock's server. It costs nothing, because the server has already looked
    func fresh() async -> Book {
        guard let device, let u = URL(string: "https://windsock-play.tombayles91.workers.dev/now") else { return self }
        var q = URLRequest(url: u, timeoutInterval: 12); q.setValue(device, forHTTPHeaderField: "x-windsock-device")
        guard let (data, r) = try? await URLSession.shared.data(for: q), (r as? HTTPURLResponse)?.statusCode == 200, let n = try? JSONDecoder().decode(News.self, from: data) else { return self }
        var b = self
        for (i, f) in flights.enumerated() {
            guard let x = n.flights.first(where: { $0.k == f.k }), let seen = x.seen, seen > (f.checked ?? 0) else { continue }
            b.flights[i].checked = seen; b.flights[i].real = x.real; b.flights[i].guess = x.guess ?? false
            b.flights[i].cancelled = x.phase == "cancelled"; b.flights[i].on = x.on ?? f.on
            if x.phase != "waiting" { b.flights[i].d = x.d; b.flights[i].e = x.e }
            b.flights[i].dg = x.dg ?? f.dg; b.flights[i].ag = x.ag ?? f.ag; b.flights[i].belt = x.belt ?? f.belt; b.flights[i].leave = x.leave ?? f.leave
        }
        return b
    }
    private struct News: Decodable {
        struct One: Decodable { var k: String, d: Double, e: Double, phase: String, real: Bool, guess: Bool?, on: Double?, dg: String?, ag: String?, belt: String?, leave: Double?, seen: Double? }
        var flights: [One]
    }
}
