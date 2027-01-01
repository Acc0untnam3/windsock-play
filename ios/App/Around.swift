import MapKit
import UIKit

/// The planes around you and the gates at the airport you are looking at, drawn only when the map is close enough to read them
@MainActor final class Around {
    private weak var map: MKMapView?
    private var jets: [String: Jet] = [:], gates: [Spot] = [], busy = false, last = Date.distantPast, quiet = Date.distantPast, good = Date.distantPast, where_ = MKMapPoint(), timer: Timer?, soon: DispatchWorkItem?
    private var spots: [Int: [(CLLocationCoordinate2D, String)]] = [:]
    var on = true { didSet { if on != oldValue { on ? ask() : clear() } } }
    /// Registration of the flight on show, which is already drawn larger
    var own: String?
    /// The gates of the flight on show
    var mine: [FlightMap.Scene.Gate] = [] { didSet { if mine != oldValue { drawGates(again: true) } } }
    var awake = true { didSet { if awake && !oldValue { ask() } } }

    init(_ m: MKMapView) {
        map = m
        timer = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.ask() } }
        DispatchQueue.global(qos: .utility).async {
            guard let u = Bundle.main.url(forResource: "gates", withExtension: "csv", subdirectory: "Web"), let t = try? String(contentsOf: u, encoding: .utf8) else { return }
            var d: [Int: [(CLLocationCoordinate2D, String)]] = [:]
            for l in t.split(whereSeparator: \.isNewline) {
                let p = l.split(separator: ",", maxSplits: 2)
                guard p.count == 3, let a = Double(p[0]), let o = Double(p[1]), abs(a) < 85, abs(o) <= 180, p[2].count < 7 else { continue }
                d[Self.cell(a, o), default: []].append((.init(latitude: a, longitude: o), p[2].replacingOccurrences(of: "\"", with: "")))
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
    func moved() {
        TouchWindow.whenClear("gates") { [weak self] in self?.drawGates() }
        soon?.cancel(); let w = DispatchWorkItem { [weak self] in self?.ask(moved: true) }; soon = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: w)
    }

    // MARK: planes, straight from adsb.lol, which is free and uses none of the flight data allowance
    private func clear() { map?.removeAnnotations(Array(jets.values)); jets = [:] }
    private func ask(moved: Bool = false) {
        guard on, awake, let map else { return }
        guard let (c, km) = view(), km < 130 else { return clear() }
        let now = Date.now
        if now.timeIntervalSince(good) > 60 { clear() }
        // Little moves wait for the next turn
        if busy || now < quiet || now.timeIntervalSince(last) < (moved ? 2 : 8) { return }
        if moved, MKMapPoint(c).distance(to: where_) < km * 250, now.timeIntervalSince(last) < 8 { return }
        busy = true; last = now; where_ = MKMapPoint(c)
        let nm = min(75, max(3, Int((km / 1.852).rounded(.up)) + 1))
        var q = URLRequest(url: URL(string: String(format: "https://api.adsb.lol/v2/lat/%.3f/lon/%.3f/dist/%d", locale: Locale(identifier: "en_US_POSIX"), c.latitude, c.longitude, nm))!, timeoutInterval: 9)
        q.setValue("Airsock iPhone app (+https://github.com/Acc0untnam3/windsock-play)", forHTTPHeaderField: "User-Agent")
        Task { [weak self] in
            let a = try? await URLSession.shared.data(for: q), code = (a?.1 as? HTTPURLResponse)?.statusCode ?? 0
            let l = code == 200 ? a.flatMap { try? JSONDecoder().decode(Answer.self, from: $0.0) }?.ac ?? [] : []
            guard let self else { return }
            self.busy = false
            #if DEBUG
            print("planes: answer", code, "planes", l.count, "within", nm, "nm")
            #endif
            if code == 200 { self.good = .now; TouchWindow.whenClear("planes") { if self.on { self.draw(l, near: c, ground: km < 12, on: map) } } } else { self.quiet = .now + (code == 429 ? 60 : 15) }
        }
    }
    private func draw(_ l: [Plane], near c: CLLocationCoordinate2D, ground: Bool, on map: MKMapView) {
        let mid = MKMapPoint(c), me = own?.replacingOccurrences(of: "-", with: "").uppercased()
        var keep: [(Double, Plane, CLLocationCoordinate2D)] = []
        for p in l {
            guard let a = p.lat, let o = p.lon, (p.seen_pos ?? 0) < 60 else { continue }
            let at = CLLocationCoordinate2D(latitude: a, longitude: o)
            guard CLLocationCoordinate2DIsValid(at), me == nil || p.r?.replacingOccurrences(of: "-", with: "").uppercased() != me else { continue }
            if p.down && (!ground || p.t == nil || p.category?.hasPrefix("C") == true) { continue } // airport vans report too
            keep.append((MKMapPoint(at).distance(to: mid), p, at))
        }
        keep.sort { $0.0 < $1.0 }
        var left = jets, new: [Jet] = []
        for (_, p, at) in keep.prefix(160) {
            // Where it will be by the next answer, so it glides instead of jumping
            let way = p.track ?? p.true_heading ?? 0, go = (p.gs ?? 0) * 0.5144 * (10 + min(15, p.seen_pos ?? 0)), to = (p.gs ?? 0) > 2 ? ahead(at, way, go) : at
            if let j = left.removeValue(forKey: p.hex) {
                j.plane = p; (map.view(for: j) as? JetView)?.draw(j)
                UIView.animate(withDuration: 10, delay: 0, options: [.curveLinear, .beginFromCurrentState, .allowUserInteraction]) { j.coordinate = to }
            } else { let j = Jet(p, at); jets[p.hex] = j; new.append(j) }
        }
        for k in left.keys { jets[k] = nil }
        map.removeAnnotations(Array(left.values)); map.addAnnotations(new)
    }
    private func ahead(_ a: CLLocationCoordinate2D, _ way: Double, _ m: Double) -> CLLocationCoordinate2D {
        let r = way * .pi / 180, k = 111_320.0
        let b = CLLocationCoordinate2D(latitude: a.latitude + m * cos(r) / k, longitude: a.longitude + m * sin(r) / (k * max(0.1, cos(a.latitude * .pi / 180))))
        return CLLocationCoordinate2DIsValid(b) ? b : a
    }

    // MARK: gates, from OpenStreetMap, kept inside the app so they work in the air
    private func drawGates(again: Bool = false) {
        guard let map else { return }
        var want: [Spot] = []
        if let (c, km) = view(), km < 12 {
            let r = map.visibleMapRect, a = Int(floor((c.latitude + 90) * 10)), o = Int(floor((c.longitude + 180) * 10))
            for i in -1...1 { for j in -1...1 { for (at, n) in spots[(a + i) * 4000 + o + j] ?? [] where r.contains(MKMapPoint(at)) {
                let hot = mine.contains { $0.fits(n, at) }
                if hot || km < 2.2 { want.append(Spot(at, n, hot)) }
            } } }
            if want.count > 220 { want = Array(want.filter(\.hot) + want.filter { !$0.hot }.prefix(220)) }
        }
        let had = Dictionary(gates.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a }), need = Set(want.map(\.key))
        map.removeAnnotations(gates.filter { !need.contains($0.key) })
        let new = Dictionary(want.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a }).filter { had[$0.key] == nil }
        map.addAnnotations(Array(new.values))
        gates = had.values.filter { need.contains($0.key) } + new.values
    }
}

private struct Answer: Decodable { var ac: [Plane]? }
struct Plane: Decodable {
    var hex: String, flight: String?, r: String?, t: String?, lat: Double?, lon: Double?, gs: Double?, track: Double?, true_heading: Double?, baro_rate: Double?, seen_pos: Double?, category: String?
    var alt: Double?, down = false
    enum CodingKeys: String, CodingKey { case hex, flight, r, t, lat, lon, gs, track, true_heading, baro_rate, seen_pos, category, alt_baro }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        func n(_ k: CodingKeys) -> Double? { try? c.decodeIfPresent(Double.self, forKey: k) }
        func s(_ k: CodingKeys) -> String? { (try? c.decodeIfPresent(String.self, forKey: k))?.trimmingCharacters(in: .whitespaces) }
        hex = s(.hex) ?? UUID().uuidString; flight = s(.flight); r = s(.r); t = s(.t); category = s(.category)
        lat = n(.lat); lon = n(.lon); gs = n(.gs); track = n(.track); true_heading = n(.true_heading); baro_rate = n(.baro_rate); seen_pos = n(.seen_pos)
        alt = n(.alt_baro); down = s(.alt_baro) == "ground"
    }
    var name: String { flight.flatMap { $0.isEmpty ? nil : $0 } ?? r ?? "Unknown" }
    var about: String {
        let what = [t, r].compactMap { $0 }.filter { !$0.isEmpty && $0 != name }.joined(separator: ", ")
        let up = baro_rate ?? 0, move = down ? "On the ground" : [alt.map { "\(Int($0).formatted()) ft" }, gs.map { "\(Int($0)) kt" }, up > 400 ? "climbing" : up < -400 ? "descending" : nil].compactMap { $0 }.joined(separator: ", ")
        return [what, move].filter { !$0.isEmpty }.joined(separator: "\n")
    }
}
final class Jet: NSObject, MKAnnotation {
    @objc dynamic var coordinate: CLLocationCoordinate2D
    var plane: Plane
    init(_ p: Plane, _ c: CLLocationCoordinate2D) { plane = p; coordinate = c }
    var title: String? { plane.name }
}
final class JetView: MKAnnotationView {
    private static func picture(_ z: CGFloat, _ c: UIColor) -> UIImage? { UIImage(systemName: "airplane", withConfiguration: UIImage.SymbolConfiguration(pointSize: z, weight: .bold))?.withTintColor(c, renderingMode: .alwaysOriginal) }
    private static let high = picture(17, UIColor(red: 1, green: 225 / 255, blue: 130 / 255, alpha: 1)), low = picture(13, .white)
    private let icon = UIImageView(), note = UILabel()
    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        frame.size = CGSize(width: 32, height: 32); icon.frame = bounds; icon.contentMode = .center; addSubview(icon)
        icon.layer.shadowColor = UIColor.black.cgColor; icon.layer.shadowOpacity = 0.8; icon.layer.shadowRadius = 2; icon.layer.shadowOffset = .zero
        note.numberOfLines = 0; note.font = .preferredFont(forTextStyle: .footnote); note.textColor = .secondaryLabel
        canShowCallout = true; detailCalloutAccessoryView = note; displayPriority = .required; collisionMode = .none; zPriority = .init(200)
    }
    required init?(coder: NSCoder) { fatalError() }
    func draw(_ j: Jet) {
        icon.image = j.plane.down ? Self.low : Self.high; note.text = j.plane.about
        icon.transform = CGAffineTransform(rotationAngle: ((j.plane.down ? j.plane.true_heading ?? j.plane.track : j.plane.track) ?? 90) * .pi / 180 - .pi / 2)
        accessibilityLabel = "Plane \(j.plane.name)"
    }
}
final class Spot: NSObject, MKAnnotation {
    let coordinate: CLLocationCoordinate2D, name: String, hot: Bool
    init(_ c: CLLocationCoordinate2D, _ n: String, _ h: Bool) { coordinate = c; name = n; hot = h }
    var key: String { "\(name) \(coordinate.latitude) \(coordinate.longitude) \(hot)" }
}
final class GateView: MKAnnotationView {
    private let text = UILabel()
    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        text.textAlignment = .center; text.clipsToBounds = true; addSubview(text); canShowCallout = false; isEnabled = false; collisionMode = .rectangle
    }
    required init?(coder: NSCoder) { fatalError() }
    func draw(_ s: Spot) {
        text.text = s.hot ? "Gate \(s.name)" : s.name; text.font = UIFont(name: "Archivo-SemiBold", size: s.hot ? 17 : 11) ?? .boldSystemFont(ofSize: s.hot ? 17 : 11)
        text.textColor = UIColor(red: 6 / 255, green: 24 / 255, blue: 42 / 255, alpha: 1); text.backgroundColor = s.hot ? UIColor(red: 1, green: 200 / 255, blue: 46 / 255, alpha: 1) : UIColor(white: 1, alpha: 0.9)
        text.sizeToFit(); let z = CGSize(width: text.bounds.width + (s.hot ? 16 : 8), height: text.bounds.height + (s.hot ? 8 : 3))
        frame.size = z; text.frame = CGRect(origin: .zero, size: z); text.layer.cornerRadius = s.hot ? 6 : 4
        displayPriority = s.hot ? .required : .defaultLow; zPriority = .init(s.hot ? 800 : 100); accessibilityLabel = "Gate \(s.name)"
    }
}
