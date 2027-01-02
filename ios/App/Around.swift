import MapKit
import UIKit

/// The planes around you and the gates at the airport you are looking at, drawn only when the map is close enough to read them
@MainActor final class Around {
    private weak var map: MKMapView?
    private var jets: [String: Jet] = [:], gates: [Spot] = [], busy = false, last = Date.distantPast, quiet = Date.distantPast, good = Date.distantPast, where_ = MKMapPoint(), timer: Timer?, soon: DispatchWorkItem?
    private struct Place { let at: CLLocationCoordinate2D; let name: String; let stand: Bool }
    private var spots: [Int: [Place]] = [:]
    var on = true { didSet { if on != oldValue { on ? ask() : clear(); if !on { says?(nil) } } } }
    /// Registration of the flight on show, which is already drawn larger
    var own: String?
    /// The gates of the flight on show
    var mine: [FlightMap.Scene.Gate] = [] { didSet { if mine != oldValue { drawGates(again: true) } } }
    var awake = true { didSet { if awake && !oldValue { ask() } } }

    init(_ m: MKMapView) {
        map = m
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.ask() } }
        DispatchQueue.global(qos: .utility).async {
            _ = Routes.shared
            guard let u = Bundle.main.url(forResource: "gates", withExtension: "csv", subdirectory: "Web"), let t = try? String(contentsOf: u, encoding: .utf8) else { return }
            var d: [Int: [Place]] = [:]
            for l in t.split(whereSeparator: \.isNewline) {
                let p = l.split(separator: ",", maxSplits: 3)
                guard p.count == 4, let a = Double(p[0]), let o = Double(p[1]), abs(a) < 85, abs(o) <= 180 else { continue }
                d[Self.cell(a, o), default: []].append(Place(at: .init(latitude: a, longitude: o), name: String(p[3]), stand: p[2] == "s"))
            }
            DispatchQueue.main.async { [d] in self.spots = d; self.drawGates(again: true) }
        }
    }
    private nonisolated static func cell(_ a: Double, _ o: Double) -> Int { Int(floor((a + 90) * 10)) * 4000 + Int(floor((o + 180) * 10)) }

    /// Centre of the view and the distance from it to a corner, in km. Nothing when the globe is too far away to say
    private func view() -> (CLLocationCoordinate2D, Double)? {
        guard let map, map.bounds.height > 0 else { return nil }
        let r = map.visibleMapRect, c = MKMapPoint(x: r.midX, y: r.midY)
        guard !r.isNull, r.width.isFinite, r.width > 0, r.width < MKMapSize.world.width / 20 else { return nil }
        let km = c.distance(to: MKMapPoint(x: r.minX, y: r.minY)) / 1000, at = c.coordinate
        return km.isFinite && CLLocationCoordinate2DIsValid(at) ? (at, km) : nil
    }
    /// Called all the while the map moves, so what belongs in view is there before it stops
    func moving() {
        let now = Date.now
        guard now.timeIntervalSince(drawn) > 0.12 else { return }
        drawn = now; drawGates(); ground()
        if now.timeIntervalSince(last) > 1.5 { ask(moved: true) }
    }
    func moved() {
        drawGates(); ground()
        soon?.cancel(); let w = DispatchWorkItem { [weak self] in self?.ask(moved: true) }; soon = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2, execute: w)
    }
    private var asked: [Date] = [], misses = 0
    /// A few words for the top of the map, or nothing
    var says: ((String?) -> Void)?
    private var drawn = Date.distantPast, low = false, latest: [Plane] = [], reach = 0.0, again = false
    /// Planes on the ground come and go with the zoom, from the answer already here
    private func ground() {
        let l = (view()?.1 ?? 999) < 12
        guard l != low else { return }
        low = l
        TouchWindow.whenClear("planes") { [weak self] in if let self, self.on, !self.latest.isEmpty { self.draw(self.latest, near: self.where_.coordinate, ground: self.low) } }
    }

    // MARK: planes, straight from adsb.lol, which is free and uses none of the flight data allowance
    private var link: CADisplayLink?, picked: Jet?, way: [MKPolyline] = [], ends: [Mark] = []
    private func clear() {
        let gone = jets.values.filter { $0 !== picked }
        map?.removeAnnotations(gone); gone.forEach { jets[$0.plane.hex] = nil }
        if jets.isEmpty { link?.invalidate(); link = nil }
    }
    /// The answer's code, how long it asks us to wait, and what it said
    private static func get(_ path: String) async -> (Int, Double?, Data) {
        var q = URLRequest(url: URL(string: "https://api.adsb.lol" + path)!, timeoutInterval: 9)
        q.setValue("Airsock iPhone app (+https://github.com/Acc0untnam3/windsock-play)", forHTTPHeaderField: "User-Agent")
        let a = try? await URLSession.shared.data(for: q)
        let h = a?.1 as? HTTPURLResponse
        return (h?.statusCode ?? 0, h?.value(forHTTPHeaderField: "Retry-After").flatMap(Double.init), a?.0 ?? Data())
    }
    private func ask(moved: Bool = false) {
        guard on, awake, map != nil else { return }
        let now = Date.now, v = view().flatMap { $0.1 < 130 ? $0 : nil }
        if v == nil || now.timeIntervalSince(good) > 90 { clear() }
        if v == nil { says?(nil) }
        guard v != nil || picked != nil else { return }
        // Little moves wait for the next turn
        let km = v?.1 ?? 999, gap = now.timeIntervalSince(last)
        if busy { if moved { again = true }; return }
        // The last answer reached past the edges, so most moves need no new one
        let new = v.map { MKMapPoint($0.0).distance(to: where_) / 1000 + $0.1 >= reach } ?? false
        if now < quiet || gap < (new ? 1.4 : km < 20 ? 6.5 : 9.5) { return }
        // The feed is free and shared: never more than six questions in half a minute
        asked.removeAll { now.timeIntervalSince($0) > 30 }
        if asked.count >= 6 { return }
        asked.append(now)
        busy = true; last = now
        // Zoomed right out with a plane chosen, only that one is followed
        let path: String
        if let (c, km) = v {
            let nm = min(80, max(8, Int((km * 1.7 / 1.852).rounded(.up)) + 1))
            where_ = MKMapPoint(c); reach = Double(nm) * 1.852
            path = String(format: "/v2/lat/%.3f/lon/%.3f/dist/%d", locale: Locale(identifier: "en_US_POSIX"), c.latitude, c.longitude, nm)
        } else { reach = 0; path = "/v2/hex/" + (picked!.plane.hex.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "") }
        Task { [weak self] in
            let (code, wait, data) = await Self.get(path), a = code == 200 ? try? JSONDecoder().decode(Answer.self, from: data) : nil
            guard let self else { return }
            self.busy = false
            #if DEBUG
            print("planes: answer", code, "planes", a?.ac?.count ?? -1, path)
            #endif
            guard let a else {
                // Ask less often each time it says no, and say so rather than show an empty sky
                self.misses += 1; self.quiet = .now + (code == 429 ? min(60, max(wait ?? 0, 8 * Double(min(self.misses, 4)))) : 6)
                if self.jets.isEmpty || self.misses > 2 { self.says?("Waiting for plane positions") }
                return
            }
            self.misses = 0; self.says?(nil); self.good = .now
            let l = a.ac ?? []; l.forEach { $0.heard = .now - min(60, $0.seen_pos ?? 0) }
            self.latest = v == nil ? [] : l
            TouchWindow.whenClear("planes") { [weak self] in if let self, self.on { self.low = (self.view()?.1 ?? 999) < 12; self.draw(l, near: v?.0, ground: self.low) } }
            if self.again { self.again = false; self.moved() }
        }
    }
    private func draw(_ l: [Plane], near c: CLLocationCoordinate2D?, ground: Bool) {
        guard let map else { return }
        let mid = c.map { MKMapPoint($0) }, me = own?.replacingOccurrences(of: "-", with: "").uppercased()
        var keep: [(Double, Plane, CLLocationCoordinate2D)] = []
        for p in l {
            guard let a = p.lat, let o = p.lon, (p.seen_pos ?? 0) < 60 else { continue }
            let at = CLLocationCoordinate2D(latitude: a, longitude: o)
            guard CLLocationCoordinate2DIsValid(at), me == nil || p.r?.replacingOccurrences(of: "-", with: "").uppercased() != me else { continue }
            if p.down && (!ground || p.van) && p.hex != picked?.plane.hex { continue } // airport vans and masts report too
            keep.append((mid.map { MKMapPoint(at).distance(to: $0) } ?? 0, p, at))
        }
        keep.sort { $0.0 < $1.0 }
        var left = jets, new: [Jet] = []
        for (_, p, at) in keep.prefix(160) {
            if let j = left.removeValue(forKey: p.hex) { j.hear(p, at); (map.view(for: j) as? JetView)?.draw(j) }
            else { let j = Jet(p, at); jets[p.hex] = j; new.append(j) }
        }
        // One missed answer isn't a reason to blink out
        let gone = left.values.filter { $0 !== picked && ($0.plane.heard.timeIntervalSinceNow < -25 || ($0.plane.down && !ground)) }
        for j in gone { jets[j.plane.hex] = nil }
        map.removeAnnotations(gone); map.addAnnotations(new)
        if picked != nil { drawWay() }
        if link == nil, !jets.isEmpty {
            let k = CADisplayLink(target: Turn(self), selector: #selector(Turn.go)); k.preferredFrameRateRange = .init(minimum: 8, maximum: 30, preferred: 30); k.add(to: .main, forMode: .common); link = k
        }
    }
    /// Every plane flies on from its last report at its own speed and turn, so it never stops between answers, or while the map zooms
    fileprivate func fly() {
        guard awake, let map, !jets.isEmpty else { return }
        let r = map.visibleMapRect, metres = r.width / max(1, MKMapPointsPerMeterAtLatitude(MKMapPoint(x: r.midX, y: r.midY).coordinate.latitude))
        guard metres.isFinite, metres > 0 else { return }
        let least = metres / max(1, map.bounds.width) * 0.3, now = Date.now // about a third of a point on screen
        UIView.performWithoutAnimation {
            for j in jets.values { let to = j.spot(now); if MKMapPoint(to).distance(to: MKMapPoint(j.coordinate)) > least { j.coordinate = to } }
        }
    }

    // MARK: where the chosen plane came from and is going
    func pick(_ j: Jet) {
        picked = j; drawWay()
        guard j.route == nil else { return }
        // Only a route that passes near the plane is believed
        j.route = j.plane.flight.flatMap { Routes.shared.find($0, near: j.coordinate) } ?? Route(stops: [])
        #if DEBUG
        print("planes: route", j.plane.flight ?? "-", j.route!.stops.map(\.words))
        #endif
        (map?.view(for: j) as? JetView)?.draw(j)
        drawWay()
    }
    func drop(_ j: Jet) { if picked === j { picked = nil; TouchWindow.whenClear("way") { [weak self] in self?.drawWay() } } }
    private func drawWay() {
        guard let map else { return }
        map.removeOverlays(way); way = []
        let l = picked?.route?.stops ?? []
        guard let j = picked, l.count == 2 else { map.removeAnnotations(ends); ends = []; return }
        for (k, a, b) in [("came", l[0].at, j.coordinate), ("goes", j.coordinate, l[1].at)] { var c = [a, b]; let p = MKGeodesicPolyline(coordinates: &c, count: 2); p.title = k; way.append(p) }
        map.addOverlays(way, level: .aboveRoads)
        if ends.map(\.title) != l.map({ $0.code }) {
            map.removeAnnotations(ends)
            ends = l.map { Mark($0.at, .pin(.init(at: [$0.at.longitude, $0.at.latitude], t: $0.code, n: nil, kind: "near"))) }
            map.addAnnotations(ends)
        }
    }

    // MARK: gates, from OpenStreetMap, kept inside the app so they work in the air
    private func drawGates(again: Bool = false) {
        guard let map else { return }
        var want: [Spot] = []
        let had = Dictionary(gates.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        if let (c, km) = view(), km < 12 {
            let v = map.visibleMapRect, r = v.insetBy(dx: -v.width * 0.3, dy: -v.height * 0.2), points = map.bounds.width / v.width
            let a = Int(floor((c.latitude + 90) * 10)), o = Int(floor((c.longitude + 180) * 10))
            var l: [(Int, Spot)] = []
            for i in -1...1 { for j in -1...1 { for s in spots[(a + i) * 4000 + o + j] ?? [] where r.contains(MKMapPoint(s.at)) {
                let hot = !s.stand && mine.contains { $0.fits(s.name, s.at) }
                guard hot || km < (s.stand ? 0.35 : 1.8) else { continue } // parking stands only when looking closely
                let n = Spot(s.at, s.name, hot, s.stand)
                l.append((hot ? 0 : (s.stand ? 3 : 1) + (had[n.key] == nil ? 1 : 0), n))
            } } }
            // Yours first, then gates, then stands. One that would sit on another waits until there is room
            l.sort { $0.0 < $1.0 }
            var used: [Int: [(Double, Double, Double)]] = [:]
            for (_, s) in l where want.count < 260 {
                let p = MKMapPoint(s.coordinate), x = (p.x - v.minX) * points, y = (p.y - v.minY) * points, w = s.hot ? 44.0 : 5 + Double(s.name.count) * 3.6, gx = Int(floor(x / 60)), gy = Int(floor(y / 60))
                let full = (-1...1).contains { i in (-1...1).contains { j in (used[(gx + i) * 1000 + gy + j] ?? []).contains { abs($0.0 - x) < $0.2 + w && abs($0.1 - y) < 17 } } }
                if full && !s.hot { continue }
                used[gx * 1000 + gy, default: []].append((x, y, w)); want.append(s)
            }
        }
        let need = Set(want.map(\.key)), new = Dictionary(want.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a }).filter { had[$0.key] == nil }
        if !new.isEmpty { map.addAnnotations(Array(new.values)) }
        gates = Array(had.values) + new.values
        // Nothing is taken away while a finger is down
        TouchWindow.whenClear("gates") { [weak self] in
            guard let self else { return }
            let gone = self.gates.filter { !need.contains($0.key) }
            if !gone.isEmpty { self.map?.removeAnnotations(gone); self.gates.removeAll { !need.contains($0.key) } }
        }
    }
}

private final class Turn: NSObject {
    weak var to: Around?
    init(_ a: Around) { to = a }
    @objc func go() { MainActor.assumeIsolated { to?.fly() } }
}
private struct Answer: Decodable { var ac: [Plane]? }
/// The leg a plane is on. Empty when it isn't known
struct Route {
    struct Stop {
        let code: String
        let city: String
        let at: CLLocationCoordinate2D
        var words: String { city.isEmpty ? code : "\(city) (\(code))" }
    }
    let stops: [Stop]
}
/// Where flights usually go, by callsign, from Virtual Radar Server's open data. It is kept inside the app, so it works in the air
final class Routes {
    static let shared = Routes()
    private let list: Data, ports: [String: Route.Stop]
    private init() {
        func file(_ n: String) -> Data { Bundle.main.url(forResource: n, withExtension: "txt", subdirectory: "Web").flatMap { try? Data(contentsOf: $0, options: .mappedIfSafe) } ?? Data() }
        list = file("routes")
        var d: [String: Route.Stop] = [:]
        for l in String(decoding: file("stops"), as: UTF8.self).split(separator: "\n") {
            let p = l.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
            if p.count == 5, let a = Double(p[3]), let o = Double(p[4]) { d[p[0]] = Route.Stop(code: p[1].isEmpty ? p[0] : p[1], city: p[2], at: .init(latitude: a, longitude: o)) }
        }
        ports = d
    }
    /// The lines are in order, so halve the list until the right one is left
    private func line(_ k: String) -> String? {
        let want = Array((k + ",").utf8)
        return list.withUnsafeBytes { (b: UnsafeRawBufferPointer) -> String? in
            var lo = 0, hi = b.count
            while lo < hi {
                var s = (lo + hi) / 2; while s > lo, b[s - 1] != 10 { s -= 1 }
                var e = s; while e < hi, b[e] != 10 { e += 1 }
                let row = b[s..<e]
                if row.starts(with: want) { return String(decoding: row.dropFirst(want.count), as: UTF8.self) }
                if row.lexicographicallyPrecedes(want) { lo = min(e + 1, hi) } else { hi = s }
            }
            return nil
        }
    }
    func find(_ callsign: String, near c: CLLocationCoordinate2D) -> Route? {
        // EVA031 on the radio is listed as EVA31
        let plain = callsign.replacingOccurrences(of: "^([A-Z]{3})0+(?=[0-9])", with: "$1", options: .regularExpression)
        guard let s = (line(callsign) ?? line(plain))?.split(separator: "-").compactMap({ ports[String($0)] }), s.count > 1 else { return nil }
        func km(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) -> Double { CLLocation(latitude: a.latitude, longitude: a.longitude).distance(from: CLLocation(latitude: b.latitude, longitude: b.longitude)) / 1000 }
        // On a flight with a stop, the leg it is least out of the way for
        let legs = (0..<(s.count - 1)).map { i -> (Double, Double, Int) in let l = km(s[i].at, s[i + 1].at); return (km(s[i].at, c) + km(c, s[i + 1].at) - l, l, i) }
        guard let (extra, length, i) = legs.min(by: { $0.0 < $1.0 }), extra < 120 + length * 0.25 else { return nil }
        return Route(stops: [s[i], s[i + 1]])
    }
}
final class Plane: Decodable {
    let hex: String, flight: String?, r: String?, t: String?, lat: Double?, lon: Double?, gs: Double?, track: Double?, true_heading: Double?, track_rate: Double?, baro_rate: Double?, seen_pos: Double?, category: String?
    let alt: Double?, down: Bool
    var heard = Date.now
    enum CodingKeys: String, CodingKey { case hex, flight, r, t, lat, lon, gs, track, true_heading, track_rate, baro_rate, seen_pos, category, alt_baro }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        func n(_ k: CodingKeys) -> Double? { (try? c.decodeIfPresent(Double.self, forKey: k)) ?? nil }
        func s(_ k: CodingKeys) -> String? { ((try? c.decodeIfPresent(String.self, forKey: k)) ?? nil)?.trimmingCharacters(in: .whitespaces) }
        hex = s(.hex) ?? UUID().uuidString; flight = s(.flight); r = s(.r); t = s(.t)?.uppercased(); category = s(.category)
        lat = n(.lat); lon = n(.lon); gs = n(.gs); track = n(.track); true_heading = n(.true_heading); track_rate = n(.track_rate); baro_rate = n(.baro_rate); seen_pos = n(.seen_pos)
        alt = n(.alt_baro); down = s(.alt_baro) == "ground"
    }
    var van: Bool { t == nil || ["GND", "TWR", "SERV"].contains(t!) || category?.hasPrefix("C") == true }
    var name: String { flight.flatMap { $0.isEmpty ? nil : $0 } ?? r ?? "Unknown" }
    var about: String {
        let what = [t, r].compactMap { $0 }.filter { !$0.isEmpty && $0 != name }.joined(separator: ", ")
        let up = baro_rate ?? 0, move = down ? "On the ground" : [alt.map { "\(Int($0).formatted()) ft" }, gs.map { "\(Int($0)) kt" }, up > 400 ? "climbing" : up < -400 ? "descending" : nil].compactMap { $0 }.joined(separator: ", ")
        return [what, move].filter { !$0.isEmpty }.joined(separator: "\n")
    }
    private static let huge: Set = ["A388", "A124", "A225", "B741", "B742", "B743", "B744", "B748", "B74S", "B74D", "BLCF", "C5M"]
    private static let wide: Set = ["A306", "A30B", "A310", "A332", "A333", "A337", "A338", "A339", "A342", "A343", "A345", "A346", "A359", "A35K", "A3ST", "A400", "B762", "B763", "B764", "B772", "B773", "B778", "B779", "B77L", "B77W", "B788", "B789", "B78X", "C17", "DC10", "IL76", "IL86", "IL96", "K35R", "L101", "MD11"]
    private static let single: Set = ["A318", "A319", "A320", "A321", "A19N", "A20N", "A21N", "B37M", "B38M", "B39M", "B3XM", "B731", "B732", "B733", "B734", "B735", "B736", "B737", "B738", "B739", "B752", "B753", "B712", "BCS1", "BCS3", "C919", "MC23", "MD82", "MD83", "MD88", "MD90", "T204", "P8", "E290", "E295", "E195", "E190"]
    /// How big to draw it, by what it is: a 787 larger than an A320, an A320 larger than a Cessna
    var size: CGFloat {
        let k = t ?? ""
        if Self.huge.contains(k) { return 30 }; if Self.wide.contains(k) { return 25 }; if Self.single.contains(k) { return 17 }
        switch category { case "A5": return 25; case "A4", "A3": return 17; case "A1", "B1", "B4", "A7": return 10; default: return k.isEmpty ? 15 : 13 }
    }
}
final class Jet: NSObject, MKAnnotation {
    @objc dynamic var coordinate: CLLocationCoordinate2D
    private(set) var plane: Plane
    var route: Route?
    private var base: CLLocationCoordinate2D, off = (0.0, 0.0), since = Date.now
    init(_ p: Plane, _ c: CLLocationCoordinate2D) { plane = p; base = c; coordinate = c; super.init(); coordinate = spot(.now) }
    var title: String? { plane.name }
    func hear(_ p: Plane, _ c: CLLocationCoordinate2D) {
        if p.flight != plane.flight { route = nil }
        // An answer older than what is known would pull it backwards
        if p.heard < plane.heard - 0.5 { return }
        let was = coordinate; plane = p; base = c; off = (0, 0)
        let to = spot(.now); off = (was.latitude - to.latitude, was.longitude - to.longitude); since = .now
        if abs(off.1) > 1 { off = (0, 0) }
    }
    /// Where it should be by now. Any difference from where it was drawn is eased away over a couple of seconds
    func spot(_ now: Date) -> CLLocationCoordinate2D {
        var c = base
        if let v = plane.gs, v > 2, let w = plane.track ?? plane.true_heading {
            let s = min(75, max(0, now.timeIntervalSince(plane.heard))), turn = min(20, s), r = (w + (plane.down ? 0 : plane.track_rate ?? 0) * (turn - turn * turn / max(0.1, 2 * s))) * .pi / 180, m = v * 0.51444 * (plane.down ? min(12, s) : s)
            c.latitude += m * cos(r) / 111_320; c.longitude += m * sin(r) / (111_320 * max(0.1, cos(c.latitude * .pi / 180)))
        }
        let k = exp(-now.timeIntervalSince(since) / 1.2); c.latitude += off.0 * k; c.longitude += off.1 * k
        return CLLocationCoordinate2DIsValid(c) ? c : base
    }
}
final class JetView: MKAnnotationView {
    private static var kept: [String: UIImage] = [:]
    private static func picture(_ z: CGFloat, _ down: Bool, _ sure: Bool) -> UIImage? {
        let k = "\(z) \(down) \(sure)"; if let i = kept[k] { return i }
        // With a dark edge, so it can't be taken for a plane in the satellite picture
        guard let s = UIImage(systemName: sure ? "airplane" : "airplane.circle.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: z, weight: .bold)) else { return nil }
        let e = z < 12 ? 1.5 : 2.0, box = CGSize(width: s.size.width + e * 2 + 2, height: s.size.height + e * 2 + 2), at = CGPoint(x: e + 1, y: e + 1)
        let dark = s.withTintColor(.black, renderingMode: .alwaysOriginal), light = s.withTintColor(down ? .white : UIColor(red: 1, green: 225 / 255, blue: 130 / 255, alpha: 1), renderingMode: .alwaysOriginal)
        let i = UIGraphicsImageRenderer(size: box).image { _ in
            for n in 0..<16 { let a = Double(n) * .pi / 8; dark.draw(at: CGPoint(x: at.x + e * cos(a), y: at.y + e * sin(a))) }
            light.draw(at: at)
        }
        kept[k] = i; return i
    }
    private let icon = UIImageView(), note = UILabel()
    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        frame.size = CGSize(width: 36, height: 36); icon.frame = bounds; icon.contentMode = .center; addSubview(icon)
        note.numberOfLines = 4; note.font = .preferredFont(forTextStyle: .footnote); note.textColor = .secondaryLabel; note.adjustsFontSizeToFitWidth = true; note.minimumScaleFactor = 0.7
        note.translatesAutoresizingMaskIntoConstraints = false; note.widthAnchor.constraint(equalToConstant: 215).isActive = true
        canShowCallout = true; detailCalloutAccessoryView = note; displayPriority = .required; collisionMode = .none
    }
    required init?(coder: NSCoder) { fatalError() }
    func draw(_ j: Jet) {
        let p = j.plane, z = p.size
        let way_ = p.down ? p.true_heading ?? p.track : p.track ?? p.true_heading
        icon.image = Self.picture(z, p.down, way_ != nil); zPriority = .init(Float(200 + z))
        let l = j.route?.stops ?? [], way = l.count == 2 ? "From \(l[0].words)\nTo \(l[1].words)" : j.route == nil ? " \n " : "Route not known"
        note.text = way + "\n" + p.about
        icon.transform = CGAffineTransform(rotationAngle: (way_ ?? 90) * .pi / 180 - .pi / 2)
        accessibilityLabel = "Plane \(p.name)"
    }
}
final class Spot: NSObject, MKAnnotation {
    let coordinate: CLLocationCoordinate2D, name: String, hot: Bool, stand: Bool, key: String
    init(_ c: CLLocationCoordinate2D, _ n: String, _ h: Bool, _ s: Bool) { coordinate = c; name = n; hot = h; stand = s; key = "\(n) \(c.latitude) \(c.longitude) \(h)" }
}
final class GateView: MKAnnotationView {
    private let text = UILabel()
    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        text.textAlignment = .center; text.clipsToBounds = true; addSubview(text); canShowCallout = false; isEnabled = false; collisionMode = .none; displayPriority = .required
    }
    required init?(coder: NSCoder) { fatalError() }
    func draw(_ s: Spot) {
        text.text = s.hot ? "Gate \(s.name)" : s.name; text.font = UIFont(name: "Archivo-SemiBold", size: s.hot ? 17 : 11) ?? .boldSystemFont(ofSize: s.hot ? 17 : 11)
        text.textColor = s.stand ? .white : UIColor(red: 6 / 255, green: 24 / 255, blue: 42 / 255, alpha: 1); text.backgroundColor = s.stand ? UIColor(red: 6 / 255, green: 24 / 255, blue: 42 / 255, alpha: 0.72) : s.hot ? UIColor(red: 1, green: 200 / 255, blue: 46 / 255, alpha: 1) : UIColor(white: 1, alpha: 0.9)
        text.sizeToFit(); let z = CGSize(width: text.bounds.width + (s.hot ? 16 : 8), height: text.bounds.height + (s.hot ? 8 : 3))
        frame.size = z; text.frame = CGRect(origin: .zero, size: z); text.layer.cornerRadius = s.hot ? 6 : 4
        zPriority = .init(s.hot ? 800 : s.stand ? 90 : 100); accessibilityLabel = s.stand ? "Stand \(s.name)" : "Gate \(s.name)"
    }
}
